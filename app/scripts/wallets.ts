// Devnet-only keys, kept in WSL's home folder and never in the project.
import { Keypair, SystemProgram } from "@solana/web3.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { base, send } from "../src/chain/client";
export const HOME = process.env.FOURMAT_HOME ?? "//wsl.localhost/Ubuntu/home/antoni";
const file = (name: string) => `${HOME}/4mat-keys/${name}.json`;
export const load = (name: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file(name), "utf8"))));
export function loadOrCreate(name: string) {
  // An unreachable folder (WSL asleep) must not look like a missing key.
  if (!existsSync(`${HOME}/4mat-keys`)) throw new Error(`Can't reach ${HOME}/4mat-keys. Start WSL (wsl -e true) and try again.`);
  if (!existsSync(file(name))) writeFileSync(file(name), JSON.stringify([...Keypair.generate().secretKey]));
  return load(name);
}

/** Test players pay real devnet fees, so keep them topped up from the deployer. */
export async function fund(who: Keypair) {
  const have = await base.getBalance(who.publicKey);
  if (have >= 60_000_000) return;
  const from = load("deployer");
  await send(base, [SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: who.publicKey, lamports: 100_000_000 - have })], [from]);
}
