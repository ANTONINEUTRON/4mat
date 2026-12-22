// Every instruction the game sends, and the two connections it sends them over.
// Used by the app and by scripts/devnet-match.ts, so the script tests the code players run.
// Parts of the private sign-in and delegation flow follow MagicBlock's Rock Paper Scissors example (MIT).
import { Program, type IdlAccounts } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
} from "@solana/web3.js";
import {
  DELEGATION_PROGRAM_ID, EPHEMERAL_VAULT_ID, MAGIC_CONTEXT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID,
  delegateBufferPdaFromDelegatedAccountAndOwnerProgram as bufferPda, delegationMetadataPdaFromDelegatedAccount as metadataPda,
  delegationRecordPdaFromDelegatedAccount as recordPda, getAuthToken, permissionPdaFromAccount,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import BN from "bn.js";
import { Buffer } from "buffer";
import nacl from "tweetnacl";
import idl from "../idl/fourmat.json";
import type { Fourmat } from "../idl/fourmat";

export const BASE_RPC = "https://rpc.magicblock.app/devnet";
export const PRIVATE_RPC = "https://devnet-tee.magicblock.app";
export const PROGRAM_ID = new PublicKey(idl.address);
export const SESSION_PROGRAM_ID = new PublicKey("KeyspM2ssCJbqUhQ4k7sveSiY4WjnYsrXkC8oDbwde5");
export const VRF_QUEUE = new PublicKey("Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh");
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/** Covers a whole match's network fees and account deposits. What is left goes back to the wallet. */
export const SESSION_TOP_UP = 20_000_000;
const SESSION_SECONDS = 2 * 60 * 60;

export type MatchAccount = IdlAccounts<Fourmat>["match"];
export type SecretAccount = IdlAccounts<Fourmat>["secret"];
export type ConfigAccount = IdlAccounts<Fourmat>["config"];
export type Seat = 0 | 1;
export type StageName = "open" | "drawing" | "ready" | "hiding" | "playing" | "finished";

const enc = (s: string) => new TextEncoder().encode(s);
const pda = (seeds: Uint8Array[], program = PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const configPda = pda([enc("config")]);
export const vaultPda = pda([enc("vault")]);
export const matchPda = (id: BN) => pda([enc("match"), id.toArrayLike(Uint8Array as never, "le", 8) as Uint8Array]);
export const secretPda = (game: PublicKey, seat: Seat) => pda([enc("secret"), game.toBytes(), Uint8Array.of(seat)]);
export const ataOf = (owner: PublicKey, mint: PublicKey) => pda([owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()], ATA_PROGRAM_ID);
export const sessionTokenPda = (session: PublicKey, wallet: PublicKey) =>
  pda([enc("session_token_v2"), PROGRAM_ID.toBytes(), session.toBytes(), wallet.toBytes()], SESSION_PROGRAM_ID);

export const stageOf = (m: MatchAccount) => Object.keys(m.stage)[0] as StageName;
/** Same rule as Match::receives in the program. */
export const receiverOf = (m: MatchAccount, owner: number, slot: number) =>
  m.winner !== 255 && m.winner !== owner && m.winnings & (1 << slot) ? m.winner : owner;

const reader = new Program<Fourmat>(idl as unknown as Fourmat, { connection: new Connection(BASE_RPC, "confirmed") });
const ix = reader.methods;
const decode = <T>(name: "match" | "secret" | "config", data: Uint8Array) => reader.coder.accounts.decode(name, data as never) as T;

/** A transaction that the chain refused, with the program's own error name when it has one. */
export class TxError extends Error {
  code: string;
  constructor(readonly detail: unknown, readonly signature?: string) {
    const n = Number(JSON.stringify(detail ?? null).match(/"Custom":(\d+)/)?.[1] ?? NaN);
    const code = idl.errors.find((e) => e.code === n)?.name ?? JSON.stringify(detail);
    super(code);
    this.code = code;
  }
}

/** Send and wait. Polls over HTTP, because phones drop idle sockets. */
export async function send(conn: Connection, ixs: TransactionInstruction[], signers: Keypair[], timeout = 60_000) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(...signers);
  return submit(conn, tx.serialize(), timeout);
}

export async function submit(conn: Connection, raw: Uint8Array, timeout = 60_000): Promise<string> {
  const signature = await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 });
  const end = Date.now() + timeout;
  let wait = 150;
  for (let n = 1; Date.now() < end; n++) {
    await sleep(wait);
    wait = Math.min(wait * 1.4, 1000);
    const s = (await conn.getSignatureStatuses([signature]).catch(() => null))?.value[0];
    if (s?.err) throw new TxError(s.err, signature);
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return signature;
    if (n % 4 === 0) await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
  }
  throw new TxError("Timed out", signature);
}

export const base = new Connection(BASE_RPC, "confirmed");

/** A connection that the private rollup knows belongs to `who`. This is what lets a player read their own Secret. */
export async function privateConnection(who: Keypair): Promise<Connection> {
  const { token } = await getAuthToken(PRIVATE_RPC, who.publicKey, async (m) => nacl.sign.detached(m, who.secretKey));
  return new Connection(`${PRIVATE_RPC}?token=${token}`, {
    wsEndpoint: `${PRIVATE_RPC.replace("https", "wss")}?token=${token}`, commitment: "confirmed",
  });
}

export async function readConfig(): Promise<ConfigAccount> {
  const info = await base.getAccountInfo(configPda);
  if (!info) throw new Error("The game isn't set up on devnet yet");
  return decode("config", info.data);
}

/** The match, and whether it is on Solana right now (rather than lent to the rollup). */
export async function readMatch(conn: Connection, game: PublicKey): Promise<{ match: MatchAccount; home: boolean } | null> {
  const info = await conn.getAccountInfo(game);
  return info && info.data.length > 0 ? { match: decode("match", info.data), home: info.owner.equals(PROGRAM_ID) } : null;
}
export async function readSecret(conn: Connection, secret: PublicKey): Promise<SecretAccount | null> {
  const info = await conn.getAccountInfo(secret);
  return info && info.data.length > 0 ? decode("secret", info.data) : null;
}

export async function tokenBalances(wallet: PublicKey, config: ConfigAccount): Promise<bigint[]> {
  const infos = await base.getMultipleAccountsInfo(config.mints.map((m) => ataOf(wallet, m)));
  return infos.map((i) => (i ? new DataView(i.data.buffer, i.data.byteOffset).getBigUint64(64, true) : 0n));
}

// ---------- instructions ----------

const computeLimit = (units: number) => ComputeBudgetProgram.setComputeUnitLimit({ units });

export const createAta = (payer: PublicKey, owner: PublicKey, mint: PublicKey) =>
  new TransactionInstruction({
    programId: ATA_PROGRAM_ID, data: Uint8Array.of(1) as never, // create if missing
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true }, { pubkey: ataOf(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false }, { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
  });

// First 8 bytes of sha256("global:create_session_v2")
const SESSION_DISCRIMINATOR = [223, 233, 108, 7, 65, 194, 235, 38];

/** MagicBlock session token (V2): lets `session` act for `wallet` in this game only, for two hours. */
export function createSession(wallet: PublicKey, session: PublicKey, now: number): TransactionInstruction {
  const data = new Uint8Array(8 + 2 + 9 + 9);
  data.set(SESSION_DISCRIMINATOR);
  const v = new DataView(data.buffer);
  data.set([1, 1, 1], 8);
  v.setBigInt64(11, BigInt(now + SESSION_SECONDS), true);
  data[19] = 1;
  v.setBigUint64(20, BigInt(SESSION_TOP_UP), true);
  const key = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean) => ({ pubkey, isSigner, isWritable });
  return new TransactionInstruction({
    programId: SESSION_PROGRAM_ID, data: data as never,
    keys: [
      key(sessionTokenPda(session, wallet), false, true), key(session, true, true), key(wallet, true, true),
      key(wallet, true, false), key(PROGRAM_ID, false, false), key(SystemProgram.programId, false, false),
    ],
  });
}

export const faucet = (payer: PublicKey, wallet: PublicKey, config: ConfigAccount, mint: number) =>
  ix.faucet(mint).accountsPartial({ payer, config: configPda, vault: vaultPda, mint: config.mints[mint], wallet, to: ataOf(wallet, config.mints[mint]) }).instruction();

/**
 * The one transaction a player's wallet signs: session key, test tokens if they are short, and the stake.
 * `join` is the seat: false creates the match, true joins it.
 */
export async function stakeInstructions(o: {
  wallet: PublicKey; session: PublicKey; id: BN; join: boolean; mints: number[]; values: number[]; config: ConfigAccount; balances: bigint[]; now: number;
}): Promise<TransactionInstruction[]> {
  const game = matchPda(o.id);
  const need = [0n, 0n, 0n, 0n];
  o.mints.forEach((m, slot) => (need[m] += BigInt(o.values[slot]) * BigInt(o.config.perDollar[m].toString())));
  const used = [0, 1, 2, 3].filter((m) => need[m] > 0n);
  const rest = used.flatMap((m) => [ataOf(o.wallet, o.config.mints[m]), ataOf(vaultPda, o.config.mints[m])])
    .map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }));
  const accounts = {
    player: o.wallet, config: configPda, game, secret: secretPda(game, o.join ? 1 : 0), sessionToken: sessionTokenPda(o.session, o.wallet),
  };
  return [
    computeLimit(400_000),
    createSession(o.wallet, o.session, o.now),
    ...(await Promise.all(used.filter((m) => o.balances[m] < need[m]).map((m) => faucet(o.wallet, o.wallet, o.config, m)))),
    await (o.join ? ix.joinMatch(o.mints, o.values) : ix.createMatch(o.id, o.mints, o.values)).accountsPartial(accounts).remainingAccounts(rest).instruction(),
  ];
}

/**
 * The rollup hides a move's contents but still shows its signature. With only four directions, anyone could rebuild each
 * message and see which one the signature fits. Random bytes at the end (which the program ignores) make that impossible.
 */
function unguessable(i: TransactionInstruction): TransactionInstruction {
  i.data = Buffer.concat([i.data, crypto.getRandomValues(new Uint8Array(16))]);
  return i;
}

/** A player's own actions, all signed by the temporary session key. */
export class Player {
  readonly game: PublicKey;
  readonly secrets: [PublicKey, PublicKey];
  readonly mine: PublicKey;
  private conn: Promise<Connection> | null = null;

  constructor(readonly wallet: PublicKey, readonly session: Keypair, readonly id: BN, readonly seat: Seat) {
    this.game = matchPda(id);
    this.secrets = [secretPda(this.game, 0), secretPda(this.game, 1)];
    this.mine = this.secrets[seat];
  }

  /** The signed-in rollup connection. Signs in once, and again after a failure. */
  rollup(): Promise<Connection> {
    return (this.conn ??= privateConnection(this.session).catch((e) => {
      this.conn = null;
      throw e;
    }));
  }
  onBase(...ixs: TransactionInstruction[]) {
    return send(base, ixs, [this.session]);
  }
  async onRollup(...ixs: TransactionInstruction[]) {
    return send(await this.rollup(), ixs, [this.session], 20_000);
  }

  // ----- Solana -----

  async requestFirstPointer() {
    return this.onBase(await ix.requestFirstPointer().accountsPartial({ payer: this.session.publicKey, game: this.game, oracleQueue: VRF_QUEUE }).instruction());
  }
  /** Lend both Secrets and the match to the private rollup. */
  async enterRollup() {
    const payer = this.session.publicKey, common = { payer, ownerProgram: PROGRAM_ID, delegationProgram: DELEGATION_PROGRAM_ID };
    const secrets = await Promise.all(this.secrets.map((s, i) =>
      ix.delegateSecret(i).accountsPartial({
        ...common, game: this.game, secret: s, bufferSecret: bufferPda(s, PROGRAM_ID), delegationRecordSecret: recordPda(s), delegationMetadataSecret: metadataPda(s),
      }).instruction()));
    const g = this.game;
    const match = await ix.delegateMatch(this.id).accountsPartial({
      ...common, game: g, secret0: this.secrets[0], secret1: this.secrets[1],
      bufferGame: bufferPda(g, PROGRAM_ID), delegationRecordGame: recordPda(g), delegationMetadataGame: metadataPda(g),
    }).instruction();
    return this.onBase(computeLimit(600_000), ...secrets, match);
  }
  async cancel() {
    return this.onBase(await ix.cancelMatch().accountsPartial({ signer: this.session.publicKey, game: this.game }).instruction());
  }
  /** Pay out everything still owed, to whoever the result says. Returns the settlement signature. */
  async settle(m: MatchAccount, config: ConfigAccount): Promise<string | null> {
    const payer = this.session.publicKey;
    const due = [0, 1].flatMap((owner) => [0, 1, 2, 3].map((slot) => ({ owner, slot }))).filter(({ owner, slot }) => !(m.paid & (1 << (owner * 4 + slot))));
    if (!due.length) return null;
    const pay = due.map(({ owner, slot }) => {
      const mint = config.mints[m.mints[owner][slot]], to = m.players[receiverOf(m, owner, slot)];
      return { owner, slot, mint, to, ata: ataOf(to, mint) };
    });
    // A winner may never have held the token they won.
    const atas = [...new Map(pay.map((p) => [p.ata.toBase58(), p])).values()];
    const found = await base.getMultipleAccountsInfo(atas.map((p) => p.ata));
    const missing = atas.filter((_, i) => !found[i]);
    if (missing.length) await this.onBase(...missing.map((p) => createAta(payer, p.to, p.mint)));
    return this.onBase(computeLimit(600_000), ...(await Promise.all(pay.map((p) =>
      ix.settle(p.owner, p.slot).accountsPartial({ payer, config: configPda, vault: vaultPda, game: this.game, from: ataOf(vaultPda, p.mint), to: p.ata }).instruction()))));
  }
  /** Give the wallet back what the session key didn't spend. */
  async returnChange() {
    const left = (await base.getBalance(this.session.publicKey, "confirmed")) - 5_000;
    if (left > 0) await this.onBase(SystemProgram.transfer({ fromPubkey: this.session.publicKey, toPubkey: this.wallet, lamports: left }));
  }

  // ----- private rollup -----

  private referee = () => ({ payer: this.session.publicKey, game: this.game, secret0: this.secrets[0], secret1: this.secrets[1] });
  private play = () => ({
    signer: this.session.publicKey, secret: this.mine, permission: permissionPdaFromAccount(this.mine), sessionToken: sessionTokenPda(this.session.publicKey, this.wallet),
  });

  async makePrivate(seat: Seat = this.seat) {
    const secret = this.secrets[seat];
    return this.onRollup(await ix.initSecretPermission().accountsPartial({
      payer: this.session.publicKey, secret, permission: permissionPdaFromAccount(secret),
      permissionProgram: PERMISSION_PROGRAM_ID, ephemeralVault: EPHEMERAL_VAULT_ID, magicProgram: MAGIC_PROGRAM_ID,
    }).instruction());
  }
  hideIx = (layout: number[]) => ix.hide(layout).accountsPartial(this.play()).instruction().then(unguessable);
  lockIx = (turn: number, dir: number) => ix.lockMove(turn, dir).accountsPartial(this.play()).instruction().then(unguessable);
  beginIx = () => ix.begin().accountsPartial(this.referee()).instruction();
  revealIx = () => ix.reveal().accountsPartial(this.referee()).instruction();
  async hide(layout: number[]) { return this.onRollup(await this.hideIx(layout)); }
  async lock(turn: number, dir: number) { return this.onRollup(await this.lockIx(turn, dir)); }
  async begin() { return this.onRollup(await this.beginIx()); }
  async reveal() { return this.onRollup(await this.revealIx()); }
  async claimTimeout() { return this.onRollup(await ix.claimTimeout().accountsPartial(this.referee()).instruction()); }
  /** Wipe the Secrets and send everything back to Solana. */
  async leaveRollup() {
    return this.onRollup(await ix.finish().accountsPartial({ ...this.referee(), magicProgram: MAGIC_PROGRAM_ID, magicContext: MAGIC_CONTEXT_ID }).instruction());
  }
}

export const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

export const initConfig = (admin: PublicKey, perDollar: number[], mints: PublicKey[]) =>
  ix.initConfig(perDollar.map((n) => new BN(n))).accountsPartial({ admin, config: configPda, vault: vaultPda })
    .remainingAccounts(mints.map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }))).instruction();
