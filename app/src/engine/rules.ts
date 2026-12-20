// Pure game rules. programs/fourmat/src/rules.rs must behave identically:
// both are checked against shared/rules-cases.json.

export const DIRS = ["up", "right", "down", "left"] as const;
export type Dir = 0 | 1 | 2 | 3;
export type Slot = 0 | 1 | 2 | 3;
export type Player = 0 | 1;
/** layout[direction] = slot hidden there */
export type Layout = [Slot, Slot, Slot, Slot];

export const SLOT_VALUE = [5, 3, 2, 1] as const;
export const MAX_TURNS = 10;
export const HITS_TO_WIN = 2;

export type EndReason = "two-tokens" | "turns" | "forfeit" | "void";
export interface Outcome {
  winner: Player | null;
  reason: EndReason;
}

export interface Board {
  turn: number; // completed turns
  pointer: Player;
  closed: [number, number]; // bitmask per player's own board
  taken: [Slot[], Slot[]]; // taken[p] = opponent slots captured by p
  outcome: Outcome | null;
}

export interface TurnResult {
  board: Board;
  hit: boolean;
  slot: Slot | null;
}

export const other = (p: Player): Player => (p === 0 ? 1 : 0);
export const isOpen = (mask: number, d: Dir) => (mask & (1 << d)) === 0;
export const openDirs = (mask: number) => ([0, 1, 2, 3] as Dir[]).filter((d) => isOpen(mask, d));
export const value = (slots: readonly Slot[]) => slots.reduce<number>((s, x) => s + SLOT_VALUE[x], 0);
export const isLayout = (l: readonly (Slot | null)[]): l is Layout =>
  l.length === 4 && new Set(l).size === 4 && l.every((s) => s !== null && s >= 0 && s <= 3);

export const newBoard = (first: Player): Board => ({
  turn: 0,
  pointer: first,
  closed: [0, 0],
  taken: [[], []],
  outcome: null,
});

export function playTurn(b: Board, layouts: readonly [Layout, Layout], point: Dir, look: Dir): TurnResult {
  if (b.outcome) throw new Error("match is over");
  const looker = other(b.pointer);
  if (!isOpen(b.closed[looker], point) || !isOpen(b.closed[looker], look)) throw new Error("direction is closed");

  const hit = point === look;
  const slot = hit ? layouts[looker][look] : null;
  const closed: [number, number] = [...b.closed];
  const taken: [Slot[], Slot[]] = [[...b.taken[0]], [...b.taken[1]]];
  if (slot !== null) {
    closed[looker] |= 1 << look;
    taken[b.pointer].push(slot);
  }
  const turn = b.turn + 1;

  let outcome: Outcome | null = null;
  if (taken[b.pointer].length >= HITS_TO_WIN) outcome = { winner: b.pointer, reason: "two-tokens" };
  else if (turn >= MAX_TURNS) {
    const [a, c] = [value(taken[0]), value(taken[1])];
    outcome = { winner: a === c ? null : a > c ? 0 : 1, reason: "turns" };
  }
  return { board: { turn, pointer: hit ? b.pointer : looker, closed, taken, outcome }, hit, slot };
}

/** Slots the opponent keeps when `quitter` drops out: what they took, topped up to two with the best left. */
export function forfeitSlots(taken: readonly [Slot[], Slot[]], quitter: Player): Slot[] {
  const keeps = [...taken[other(quitter)]];
  for (const s of [0, 1, 2, 3] as Slot[]) {
    if (keeps.length >= HITS_TO_WIN) break;
    if (!keeps.includes(s)) keeps.push(s);
  }
  return keeps.sort();
}

/** Opponent slots the winner walks away with. The loser's captures always go back. */
export const winnings = (b: Board): Slot[] =>
  !b.outcome || b.outcome.winner === null
    ? []
    : b.outcome.reason === "forfeit"
      ? forfeitSlots(b.taken, other(b.outcome.winner))
      : [...b.taken[b.outcome.winner]];
