// Deploys or upgrades the program on devnet: node scripts/run.mjs scripts/deploy.ts
// Solana CLI 3.1 can't read version 3 programs, and devnet accepts nothing older, so this talks to the loader directly.
// A failed upload resumes where it stopped.
import { PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { readFileSync, rmSync } from "node:fs";
import { base, send, sleep } from "../src/chain/client";
import { HOME, load, loadOrCreate } from "./wallets";

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const CHUNK = 1000, BUFFER_HEADER = 37;
const payer = load("deployer"), program = load("program"), buffer = loadOrCreate("buffer");
const code = readFileSync(`${HOME}/4mat-build/target/deploy/fourmat.so`);
const key = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const loader = (data: Buffer, keys: ReturnType<typeof key>[]) => new TransactionInstruction({ programId: LOADER, keys, data });
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

if ((await base.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("This is not devnet");
console.log("Balance", (await base.getBalance(payer.publicKey)) / 1e9, "SOL. Program", code.length, "bytes");

if (!(await base.getAccountInfo(buffer.publicKey))) {
  const space = BUFFER_HEADER + code.length;
  await send(base, [
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buffer.publicKey, programId: LOADER, space, lamports: await base.getMinimumBalanceForRentExemption(space) }),
    loader(u32(0), [key(buffer.publicKey, true), key(payer.publicKey)]),
  ], [payer, buffer]);
}

const missing = async () => {
  const have = (await base.getAccountInfo(buffer.publicKey, "confirmed"))!.data.subarray(BUFFER_HEADER);
  if (have.length < code.length) throw new Error("The old upload account is too small. Close it and start again.");
  return Array.from({ length: Math.ceil(code.length / CHUNK) }, (_, i) => i * CHUNK).filter((o) => !have.subarray(o, Math.min(o + CHUNK, code.length)).equals(code.subarray(o, o + CHUNK)));
};
for (let todo = await missing(), round = 1; todo.length; todo = await missing(), round++) {
  if (round > 25) throw new Error("Upload isn't finishing. Run this again to resume.");
  console.log("Round", round, "pieces left", todo.length);
  const { blockhash } = await base.getLatestBlockhash("confirmed");
  for (let i = 0; i < todo.length; i += 10) {
    await Promise.all(todo.slice(i, i + 10).map(async (offset) => {
      const bytes = code.subarray(offset, offset + CHUNK);
      const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: blockhash })
        .add(loader(Buffer.concat([u32(1), u32(offset), u64(bytes.length), bytes]), [key(buffer.publicKey, true), key(payer.publicKey, false, true)]));
      tx.sign(payer);
      await base.sendRawTransaction(tx.serialize(), { skipPreflight: true }).catch(() => {});
    }));
    await sleep(300);
  }
  await sleep(4000);
}
console.log("Uploaded and checked");

const data = PublicKey.findProgramAddressSync([program.publicKey.toBytes()], LOADER)[0];
const tail = [key(SYSVAR_RENT_PUBKEY), key(SYSVAR_CLOCK_PUBKEY)];
let ixs, signers;
if (await base.getAccountInfo(program.publicKey)) {
  ixs = [loader(u32(3), [key(data, true), key(program.publicKey, true), key(buffer.publicKey, true), key(payer.publicKey, true), ...tail, key(payer.publicKey, false, true)])];
  signers = [payer];
} else {
  const room = Math.ceil(code.length * 1.1); // lets an upgrade grow a little
  ixs = [
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: program.publicKey, programId: LOADER, space: 36, lamports: await base.getMinimumBalanceForRentExemption(36) }),
    loader(Buffer.concat([u32(2), u64(room)]), [key(payer.publicKey, true, true), key(data, true), key(program.publicKey, true), key(buffer.publicKey, true), ...tail, key(SystemProgram.programId), key(payer.publicKey, false, true)]),
  ];
  signers = [payer, program];
}
const tx = new Transaction().add(...ixs);
tx.feePayer = payer.publicKey;
const sim = await base.simulateTransaction(tx, signers);
if (sim.value.err) { console.log(sim.value.logs?.join("\n")); throw new Error("Devnet refused the program"); }
console.log("Deployed", program.publicKey.toBase58(), await send(base, ixs, signers));
rmSync(`${HOME}/4mat-keys/buffer.json`);
console.log("Balance", (await base.getBalance(payer.publicKey, "confirmed")) / 1e9, "SOL");
