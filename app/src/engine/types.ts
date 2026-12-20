import type { Board, Dir, Layout, Player, Slot } from "./rules";

export interface Reveal {
  pointer: Player;
  point: Dir;
  look: Dir;
  hit: boolean;
  slot: Slot | null;
}

/** Where an on-chain match is. Solo matches don't have one. */
export interface ChainStatus {
  step: "loading" | "lost" | "open" | "starting" | "ready" | "returning" | "paying" | "paid";
  /** "lost" means this player's stake never made it into the match. Otherwise: something the player should know; the engine keeps trying */
  problem: string | null;
  /** Solana Explorer link for the payout */
  receipt: string | null;
}

export interface MatchView {
  phase: "hide" | "play" | "reveal" | "over";
  me: Player;
  opponent: string;
  board: Board;
  /** my own layout; the opponent's is never exposed */
  layout: Layout | null;
  /** directions both players may use this turn */
  open: Dir[];
  locked: boolean;
  /** null until both moves are locked */
  reveal: Reveal | null;
  /** when this turn is forfeited, in ms since 1970; null when there is no limit */
  deadline: number | null;
  chain: ChainStatus | null;
}

/** Screens talk only to this. LocalEngine is solo, ChainEngine is PvP. */
export interface MatchEngine {
  view(): MatchView;
  subscribe(fn: () => void): () => void;
  hide(layout: Layout): void;
  lockMove(dir: Dir): void;
  /** leave the reveal and continue */
  next(): void;
  /** stop watching; the match itself carries on */
  stop?(): void;
}
