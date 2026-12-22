// Plays a whole match on devnet with session keys, while an opponent and a stranger try to read the hidden moves.
// node scripts/run.mjs scripts/devnet-match.ts
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import BN from "bn.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import * as c from "../src/chain/client";
import { fund, loadOrCreate } from "./wallets";

const wallets = [loadOrCreate("player0"), loadOrCreate("player1")];
let failures = 0;
const check = (ok: boolean, what: string) => { console.log(ok ? "  pass" : "  FAIL", what); if (!ok) failures++; };
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
async function until<T>(what: string, f: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await c.sleep(400)) { const v = await f().catch(() => null); if (v) return v; }
  throw new Error("Timed out waiting for " + what);
}

for (const w of wallets) await fund(w);
const start = await Promise.all(wallets.map((w) => c.base.getBalance(w.publicKey, "confirmed")));
const config = await c.readConfig();
const id = new BN(Keypair.generate().publicKey.toBytes().slice(0, 8));
const sessions = [Keypair.generate(), Keypair.generate()];
const players = [0, 1].map((i) => new c.Player(wallets[i].publicKey, sessions[i], id, i as c.Seat)) as [c.Player, c.Player];
const [p0] = players, game = p0.game;
const before = await Promise.all(wallets.map((w) => c.tokenBalances(w.publicKey, config)));
log("match", game.toBase58());

// ---- stake: one wallet signature each. Same $20 total, split differently ----
const VALUES = [[12, 4, 2, 2], [1, 3, 5, 11]];
for (const i of [0, 1]) {
  const ixs = await c.stakeInstructions({ wallet: wallets[i].publicKey, session: sessions[i].publicKey, id, join: i === 1, mints: i ? [3, 2, 1, 0] : [0, 1, 2, 3], values: VALUES[i], config, balances: before[i], now: Math.floor(Date.now() / 1000) });
  const size = (await c.stakeInstructions({ wallet: wallets[i].publicKey, session: sessions[i].publicKey, id, join: i === 1, mints: [0, 1, 2, 3], values: VALUES[i], config, balances: [0n, 0n, 0n, 0n], now: 0 }));
  const t = new Transaction().add(...size); t.feePayer = wallets[i].publicKey; t.recentBlockhash = PublicKey.default.toBase58();
  let bytes = 0; try { bytes = t.serializeMessage().length + 1 + 128; } catch (e) { console.log(String(e)); }
  check(bytes > 0 && bytes <= 1232, `largest stake transaction fits (${bytes} of 1232 bytes)`);
  log("staked", i, await c.send(c.base, ixs, [wallets[i], sessions[i]]));
}
const staked = await Promise.all(wallets.map((w) => c.tokenBalances(w.publicKey, config)));

// ---- start ----
log("VRF requested", await players[1].requestFirstPointer());
await until("VRF", async () => c.stageOf((await c.readMatch(c.base, game))!.match) === "ready");
log("first pointer drawn");
log("lent to the rollup", await players[1].enterRollup());
const stranger = Keypair.generate();
const [r0, r1, spy] = await Promise.all([players[0].rollup(), players[1].rollup(), c.privateConnection(stranger)]);
const nobody = new Connection(c.PRIVATE_RPC, "confirmed");
log("both signed in with session keys");
await until("accounts in rollup", async () => (await r0.getAccountInfo(game)) && (await r0.getMultipleAccountsInfo(p0.secrets)).every(Boolean), 90_000);
log("accounts are in the rollup");
await Promise.all(players.map((p) => p.makePrivate()));
log("secrets made private");

// ---- spying ----
const outsiders: [string, Connection][] = [["opponent", r1], ["stranger", spy], ["no sign-in", nobody]];
const heard: string[] = [];
let ownerHeard = 0;
r0.onAccountChange(p0.mine, () => ownerHeard++);
for (const [who, conn] of outsiders) {
  conn.onAccountChange(p0.mine, () => heard.push(`${who} got account updates`));
  conn.onLogs(p0.mine, (l) => { if (l.logs.length) heard.push(`${who} got logs`); });
}
await c.sleep(1500);
/** The signature is visible, so try rebuilding every possible message and checking which one it signs. */
async function guess(signature: string, blockhash: string): Promise<boolean> {
  const options = [...[0, 1, 2, 3].map((d) => p0.lockIx(0, d)), p0.hideIx(layouts[0])];
  for (const o of await Promise.all(options)) for (const strip of [true, false]) {
    if (strip) o.data = o.data.subarray(0, o.data.length - 16);
    const t = new Transaction().add(o); t.feePayer = p0.session.publicKey; t.recentBlockhash = blockhash;
    if (nacl.sign.detached.verify(t.serializeMessage(), bs58.decode(signature), p0.session.publicKey.toBytes())) return true;
  }
  return false;
}
const layouts = [[2, 0, 3, 1], [1, 3, 0, 2]];
async function spyOn(label: string, sigs: string[]) {
  const mine = await c.readSecret(r0, p0.mine);
  check(!!mine && mine.layout[0] !== 255, `${label}: the player can read their own`);
  for (const [who, conn] of outsiders) {
    const denied = async (f: () => Promise<unknown>) => { try { const v = await f(); return v == null || (Array.isArray(v) && v.every((x) => x == null)) ? true : JSON.stringify(v).slice(0, 300); } catch { return true; } };
    const t = async (what: string, f: () => Promise<unknown>) => { const r = await denied(f); check(r === true, `${label}: ${who} can't ${what}${r === true ? "" : " → " + r}`); };
    await t("read the secret", () => conn.getAccountInfo(p0.mine));
    await t("read it in a batch", () => conn.getMultipleAccountsInfo([p0.mine]));
    await t("find it by scanning the program", async () => (await conn.getProgramAccounts(c.PROGRAM_ID)).filter((a) => a.pubkey.equals(p0.mine)).map((a) => [...a.account.data]).find((d) => d.length > 0) ?? null);
    for (const s of sigs) {
      const tx = await conn.getTransaction(s, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
      const msg = tx?.transaction.message;
      const bare = !tx || (msg!.staticAccountKeys.length === 0 && msg!.compiledInstructions.length === 0 && !tx.meta?.logMessages?.length && !tx.meta?.innerInstructions?.length && !tx.meta?.preBalances.length && !tx.meta?.computeUnitsConsumed);
      check(bare, `${label}: ${who} sees nothing inside the move transaction`);
      if (tx) check(!(await guess(s, msg!.recentBlockhash)), `${label}: ${who} can't work out the move from its signature`);
    }
  }
}
const me = p0, foe = players[1];
const hideSig = await me.hide(layouts[0]);
log("player 0 hid", hideSig);
await spyOn("after hiding", [hideSig]);
await foe.hide(layouts[1]);
await me.begin();
log("play begins");

const match = async () => (await c.readMatch(r0, game))!.match;
let m = await match(), spied = false;
const times: number[] = [];
while (c.stageOf(m) === "playing") {
  const looker = 1 - m.pointer, open = [0, 1, 2, 3].filter((d) => !(m.closed[looker] & (1 << d)));
  const hit = m.turn > 0; // one miss, then hits
  const dirs = [open[0], open[hit ? 0 : 1]];
  const t = Date.now();
  const sig = await me.lock(m.turn, dirs[0]);
  if (!spied) {
    spied = true;
    log("player 0 locked", sig);
    await spyOn("after locking", [sig]);
    // The cheat that a separate reveal exists to stop: try each direction without committing.
    for (const d of open) {
      const tx = new Transaction().add(await foe.lockIx(m.turn, d), await foe.revealIx());
      const sim = await r1.simulateTransaction(tx, [foe.session]).catch((e) => ({ value: { err: String(e), logs: [] } }));
      check(!!sim.value.err && !/"?last/.test(JSON.stringify(sim.value)), `opponent can't preview direction ${d} (${JSON.stringify(sim.value.err)})`);
    }
    for (const [who, conn, signer] of [["opponent", r1, foe.session], ["stranger", spy, stranger]] as const) {
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: signer.publicKey, lamports: 0 }), ...(await Promise.all([foe.revealIx()])));
      tx.feePayer = signer.publicKey;
      const sim = await conn.simulateTransaction(tx, [signer], [p0.mine]).catch((e) => ({ value: { err: String(e), accounts: null } }));
      const leaked = (sim.value.accounts ?? []).find((a) => a && a.data?.[0]?.length);
      check(!leaked, `${who} can't read the secret through a simulation${leaked ? " → " + JSON.stringify(leaked).slice(0, 200) : ""}`);
    }
  }
  await foe.lock(m.turn, dirs[1]);
  const turn = m.turn;
  await until("reveal", async () => { try { await me.reveal(); return true; } catch (e) { if ((e as c.TxError).code !== "TooSoon") throw e; return false; } }, 10_000);
  m = await match();
  times.push(Date.now() - t);
  log(`turn ${turn}: point ${m.lastPoint} look ${m.lastLook} slot ${m.lastSlot} → ${c.stageOf(m)} (${times.at(-1)}ms)`);
}
check(m.winner < 2, "someone won");
await c.sleep(1500);
check(ownerHeard > 0, `the owner does get live updates (${ownerHeard})`);
check(heard.length === 0, "outsiders heard nothing live" + (heard.length ? " → " + [...new Set(heard)].join("; ") : ""));

// ---- home and pay ----
log("finished", await me.leaveRollup());
const home = await until("return to Solana", async () => { const r = await c.readMatch(c.base, game); return r?.home && c.stageOf(r.match) === "finished" ? r.match : null; }, 120_000);
log("back on Solana");
for (const s of p0.secrets) {
  const v = await until("secret home", async () => { const i = await c.base.getAccountInfo(s); return i?.owner.equals(c.PROGRAM_ID) ? c.readSecret(c.base, s) : null; }, 120_000);
  check(v.layout.every((x: number) => x === 255) && v.dir === 255, "secret is blank on Solana");
}
const paid = await me.settle(home, config);
log("settled", c.explorer(paid!));
const after = await Promise.all(wallets.map((w) => c.tokenBalances(w.publicKey, config)));
const value = (b: bigint[]) => b.reduce((s, x, i) => s + Number(x) / Number(config.perDollar[i].toString()), 0);
const gain = value(after[home.winner]) - value(staked[home.winner]) - 20;
const won = VALUES[1 - home.winner].filter((_, s) => home.winnings & (1 << s)).reduce((a, b) => a + b, 0);
check(Math.abs(gain - won) < 1e-6, `winner gained $${gain} (expected $${won})`);
check(Math.abs(value(after[0]) + value(after[1]) - value(staked[0]) - value(staked[1]) - 40) < 1e-6, "nothing created or lost");

// Anything about a layout in the public history?
for (const s of p0.secrets) {
  const sigs = await c.base.getSignaturesForAddress(s, { limit: 50 });
  const txs = await Promise.all(sigs.map((x) => c.base.getTransaction(x.signature, { maxSupportedTransactionVersion: 1 as never })));
  const dump = JSON.stringify(txs);
  const bytes = txs.flatMap((t) => t ? [...t.transaction.message.compiledInstructions.map((i) => Buffer.from(i.data)), ...(t.meta?.innerInstructions ?? []).flatMap((i) => i.instructions.map((x) => Buffer.from(x.data)))] : []);
  check(dump.length > 2 && !bytes.some((b) => layouts.some((l) => b.includes(Buffer.from(l)))), `no layout in the secret's ${sigs.length} public transactions`);
}
await Promise.all(players.map((p) => p.returnChange().catch((e) => console.log("change", String(e)))));
const end = await Promise.all(wallets.map((w) => c.base.getBalance(w.publicKey, "confirmed")));
log("SOL spent by each wallet", end.map((e, i) => (start[i] - e) / 1e9));
console.log(failures ? `${failures} CHECKS FAILED` : "ALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
