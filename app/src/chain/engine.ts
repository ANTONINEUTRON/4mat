import type { Transaction } from "@solana/web3.js";
import { newBoard, openDirs, other, type Board, type Dir, type EndReason, type Layout, type Player as Who, type Slot, type Values } from "../engine/rules";
import type { ChainStatus, MatchEngine, MatchView, Reveal } from "../engine/types";
import { base, explorer, readConfig, readMatch, readSecret, stageOf, TxError, type ConfigAccount, type MatchAccount, type Player } from "./client";

const NONE = 255;
const slots = (mask: number) => ([0, 1, 2, 3] as Slot[]).filter((s) => mask & (1 << s));
const short = (k: string) => `${k.slice(0, 4)}…${k.slice(-4)}`;
const codeOf = (e: unknown) => (e instanceof TxError ? e.code : "");

export function boardOf(m: MatchAccount): Board {
  let outcome: Board["outcome"] = null;
  if (stageOf(m) === "finished") {
    const winner = m.winner === NONE ? null : (m.winner as Who);
    const two = winner !== null && slots(m.taken[winner]).length >= 2;
    const reason: EndReason = two ? "two-tokens" : m.turn >= 10 ? "turns" : winner !== null ? "forfeit" : "void";
    outcome = { winner, reason };
  }
  return {
    turn: m.turn, pointer: (m.pointer === NONE ? 0 : m.pointer) as Who, closed: [m.closed[0], m.closed[1]],
    taken: [slots(m.taken[0]), slots(m.taken[1])], values: [[...m.values[0]] as Values, [...m.values[1]] as Values], outcome,
  };
}

/**
 * Plays a match that lives on chain. It watches the match and pushes it along: whoever is free sends the next
 * housekeeping step, and a step that the other player already sent simply fails and is ignored.
 */
export class ChainEngine implements MatchEngine {
  private match: MatchAccount | null = null;
  private board: Board = newBoard(0);
  private after: MatchAccount | null = null;
  private reveal: Reveal | null = null;
  private move: { turn: number; dir: Dir; sent: boolean } | null = null;
  private hidden = false;
  private phase: MatchView["phase"] = "hide";
  private status: ChainStatus = { step: "loading", problem: null, receipt: null };
  private config: ConfigAccount | null = null;
  private listeners = new Set<() => void>();
  private cached: MatchView | null = null;
  private stopped = false;
  private wake = () => {};
  private since = { key: "", at: 0 };
  private watching = false;
  private isPrivate = false;
  private failures = 0;

  constructor(readonly player: Player, private layout: Layout | null, private onLayout: (l: Layout) => void = () => {}, private onPaid = () => {}) {
    void this.run();
  }

  view(): MatchView {
    const m = this.match, me = this.player.seat;
    return (this.cached ??= {
      phase: this.phase, me, opponent: m && stageOf(m) !== "open" && m.players[1 - me] ? short(m.players[1 - me].toBase58()) : "Opponent",
      board: this.board, layout: this.layout, open: openDirs(this.board.closed[other(this.board.pointer)]),
      locked: this.move !== null || this.reveal !== null, reveal: this.reveal,
      deadline: m && (stageOf(m) === "playing" || stageOf(m) === "hiding") ? m.deadline.toNumber() * 1000 : null,
      chain: this.status,
    });
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private emit() {
    this.cached = null;
    this.listeners.forEach((f) => f());
  }
  private set(p: Partial<ChainStatus>) {
    if (Object.entries(p).every(([k, v]) => this.status[k as keyof ChainStatus] === v)) return;
    this.status = { ...this.status, ...p };
    this.emit();
  }
  /** A finished match keeps going until it has paid out, even with nobody watching. */
  stop() { this.stopped = this.phase !== "over"; this.wake(); }

  hide(layout: Layout) {
    if (this.layout) return;
    this.layout = layout;
    this.onLayout(layout);
    this.emit();
    this.wake();
  }
  lockMove(dir: Dir) {
    if (this.phase !== "play" || this.move || !this.view().open.includes(dir)) return;
    this.move = { turn: this.board.turn, dir, sent: false };
    this.emit();
    this.wake();
  }
  next() {
    if (this.phase !== "reveal" || !this.after) return;
    const m = this.after;
    this.after = null;
    this.reveal = null;
    this.show(m);
  }

  // ---------- the loop ----------

  private async run() {
    while (!this.stopped) {
      let pause = 400;
      try {
        pause = await this.step();
        this.failures = 0;
        if (this.status.step !== "paid" && this.status.step !== "lost") this.set({ problem: null });
      } catch (e) {
        pause = Math.min(1000 * 2 ** this.failures, 6000);
        // One failure is usually a lost race with the other player's identical step.
        if (++this.failures >= 3) { console.warn("4mat", e); this.set({ problem: "Having trouble reaching the network. Still trying…" }); }
      }
      if (pause < 0) return;
      await new Promise<void>((r) => { const t = setTimeout(r, pause); this.wake = () => { clearTimeout(t); r(); }; });
    }
  }

  /** True once the match has sat in this state for `ms`. Lets one player act first and the other cover for them. */
  private waited(key: string, ms: number) {
    if (this.since.key !== key) this.since = { key, at: Date.now() };
    return Date.now() - this.since.at >= ms;
  }

  private async step(): Promise<number> {
    const me = this.player.seat;
    const found = this.match && ["hiding", "playing"].includes(stageOf(this.match)) ? null : await readMatch(base, this.player.game);
    if (found?.home) return this.onSolana(found.match);
    if (found === null && !this.match) return this.waited("landing", 60_000) ? this.lost("Your stake never reached Solana. Nothing was taken.") : 1000;
    // Lent to the rollup.
    const conn = await this.player.rollup();
    const there = await readMatch(conn, this.player.game);
    if (!there || (!there.home && !["hiding", "playing", "finished"].includes(stageOf(there.match)))) {
      const back = await readMatch(base, this.player.game); // either on its way in, or already sent home
      return back?.home ? this.onSolana(back.match) : 500;
    }
    if (!this.watching) {
      this.watching = true;
      conn.onAccountChange(this.player.game, () => this.wake());
    }
    const m = there.match;
    this.take(m);
    const stage = stageOf(m), late = Date.now() / 1000 > m.deadline.toNumber() + 2;

    if (stage === "hiding") {
      if (!this.isPrivate) { await this.player.makePrivate(); this.isPrivate = true; }
      this.set({ step: "ready" });
      if (!this.hidden) {
        const mine = await readSecret(conn, this.player.mine);
        if (mine && mine.layout[0] !== NONE) { this.layout ??= [...mine.layout] as Layout; this.hidden = true; this.emit(); }
      }
      if (this.layout && !this.hidden && !late) {
        await this.player.hide(this.layout).catch((e) => { if (codeOf(e) !== "AlreadyLocked") throw e; });
        this.hidden = true;
      }
      if (late) return this.attempt(() => this.player.claimTimeout(), 2000);
      return this.hidden ? this.attemptIfReady(() => this.player.beginIx(), () => this.player.begin()) : 700;
    }

    if (stage === "playing") {
      this.set({ step: "ready" });
      if (!this.layout) {
        const mine = await readSecret(conn, this.player.mine);
        if (mine) { this.layout = [...mine.layout] as Layout; this.emit(); }
      }
      const move = this.move;
      if (move && move.turn === m.turn && !move.sent) {
        try { await this.player.lock(move.turn, move.dir); move.sent = true; }
        catch (e) {
          const code = codeOf(e);
          if (code === "AlreadyLocked") move.sent = true;
          else if (code !== "TimeUp" && code !== "WrongStage") { throw e; }
        }
      }
      if (late) return this.attempt(async () => {
        // If both moved in time, the turn still counts.
        if (!(await this.ready(() => this.player.revealIx()))) await this.player.claimTimeout(); else await this.player.reveal();
      }, 2000);
      if (move?.sent) return this.attemptIfReady(() => this.player.revealIx(), () => this.player.reveal());
      return 500;
    }

    // Finished: bring it home.
    this.set({ step: "returning" });
    if (this.waited("finish", me === 1 ? 0 : 2500)) return this.attempt(() => this.player.leaveRollup(), 3000);
    return 500;
  }

  private async onSolana(m: MatchAccount): Promise<number> {
    const me = this.player.seat, stage = stageOf(m);
    if (stage !== "open" && !m.sessions[me].equals(this.player.session.publicKey)) {
      return this.lost("Someone else joined this match first. Your tokens were not staked.");
    }
    this.take(m);
    if (stage === "open" && me === 1) return this.waited("landing", 60_000) ? this.lost("Your stake never reached Solana. Nothing was taken.") : 1000;
    if (stage === "open") { this.set({ step: "open" }); return 1500; }
    if (stage === "finished") {
      if (m.paid !== 255) {
        this.set({ step: "paying" });
        if (!this.waited("pay", m.winner === me || (m.winner === NONE && me === 0) ? 0 : 6000)) return 1000;
        this.config ??= await readConfig();
        await this.player.settle(m, this.config);
        return 100;
      }
      if (this.status.step !== "paid") {
        // Before saying "paid": players close the tab once they see it, and the leftover fees would be stranded.
        await this.player.returnChange().catch((e) => console.warn("Leftover fees not returned", e));
        const last = (await base.getSignaturesForAddress(this.player.game, { limit: 10 }, "confirmed")).find((s) => !s.err);
        this.onPaid();
        this.set({ step: "paid", problem: null, receipt: last ? explorer(last.signature) : null });
      }
      return -1;
    }
    this.set({ step: "starting" });
    if (Date.now() / 1000 > m.deadline.toNumber() + 5) return this.attempt(() => this.player.cancel(), 2000);
    const turn = me === 1 ? 0 : 6000;
    if (stage === "drawing") {
      if (this.waited("draw", turn)) { this.since.at = Date.now() + 10_000; await this.player.requestFirstPointer(); } // ask again if no answer
      return 700;
    }
    if (this.waited("enter", turn)) await this.player.enterRollup();
    return 500;
  }

  private lost(problem: string) { this.set({ step: "lost", problem }); return -1; }

  /** Try a step that the other player may beat us to. */
  private async attempt(f: () => Promise<unknown>, otherwise: number) {
    try { await f(); return 50; } catch (e) { if (!(e instanceof TxError) || e.code === "Timed out") throw e; return otherwise; }
  }
  private async ready(ix: () => ReturnType<Player["revealIx"]>) {
    const conn = await this.player.rollup();
    const { Transaction } = await import("@solana/web3.js");
    const tx: Transaction = new Transaction().add(await ix());
    tx.feePayer = this.player.session.publicKey;
    return !(await conn.simulateTransaction(tx, [this.player.session])).value.err;
  }
  private async attemptIfReady(ix: () => ReturnType<Player["revealIx"]>, f: () => Promise<unknown>) {
    return (await this.ready(ix)) ? this.attempt(f, 150) : 350;
  }

  // ---------- turning chain state into what the player sees ----------

  private take(m: MatchAccount) {
    const was = this.match;
    this.match = m;
    if (this.phase === "reveal") { this.after = m; return; }
    if (was && m.turn > this.board.turn && stageOf(was) === "playing") {
      const hit = m.lastPoint === m.lastLook;
      this.reveal = { pointer: this.board.pointer, point: m.lastPoint as Dir, look: m.lastLook as Dir, hit, slot: hit ? (m.lastSlot as Slot) : null };
      this.after = m;
      this.move = null;
      this.phase = "reveal";
      this.emit();
      return;
    }
    this.show(m);
  }
  private show(m: MatchAccount) {
    const stage = stageOf(m);
    const phase = stage === "playing" ? "play" : stage === "finished" ? "over" : "hide";
    const changed = phase !== this.phase || m.turn !== this.board.turn || !this.match;
    if (this.move && this.move.turn !== m.turn) this.move = null;
    this.phase = phase;
    if (changed || m.pointer !== this.board.pointer || JSON.stringify(boardOf(m)) !== JSON.stringify(this.board)) {
      this.board = boardOf(m);
      this.emit();
    } else this.cached = null;
  }
}
