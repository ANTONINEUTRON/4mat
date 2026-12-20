// Once per deployment: creates the four test tokens, the vault's accounts and the game's config.
// node scripts/run.mjs scripts/setup.ts
import { Keypair, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { base, configPda, createAta, initConfig, readConfig, send, TOKEN_PROGRAM_ID, vaultPda } from "../src/chain/client";
import { TOKENS } from "../src/chain/tokens";
import { load } from "./wallets";

const admin = load("deployer");
if (!(await base.getAccountInfo(configPda))) {
  const mints = TOKENS.map(() => Keypair.generate());
  const lamports = await base.getMinimumBalanceForRentExemption(82);
  const create = mints.flatMap((m, i) => [
    SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: m.publicKey, programId: TOKEN_PROGRAM_ID, space: 82, lamports }),
    // InitializeMint2: the vault is the only account that can mint, and nothing can freeze.
    new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, keys: [{ pubkey: m.publicKey, isSigner: false, isWritable: true }],
      data: Buffer.concat([Buffer.from([20, TOKENS[i].decimals]), vaultPda.toBuffer(), Buffer.from([0])]) }),
  ]);
  const ids = mints.map((m) => m.publicKey);
  console.log("tokens", await send(base, create, [admin, ...mints]));
  console.log("vault", await send(base, ids.map((m) => createAta(admin.publicKey, vaultPda, m)), [admin]));
  console.log("config", await send(base, [await initConfig(admin.publicKey, TOKENS.map((t) => t.perDollar), ids)], [admin]));
}
const c = await readConfig();
c.mints.forEach((m, i) => console.log(TOKENS[i].symbol, m.toBase58(), c.perDollar[i].toString()));
