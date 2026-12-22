// Pure game rules. programs/fourmat/src/rules.rs must behave identically:
// both are checked against shared/rules-cases.json.

export const DIRS = ["up", "right", "down", "left"] as const;
export type Dir = 0 | 1 | 2 | 3;
export type Slot = 0 | 1 | 2 | 3;
export type Player = 0 | 1;
/** layout[direction] = slot hidden there */
export type Layout = [Slot, Slot, Slot, Slot];

/** values[slot] = dollars a player staked in that slot, chosen by them. */
export type Values = [number, number, number, number];
/** Solo practice, and the stake screen's starting split. */
export const CLASSIC: Values = [5, 3, 2, 1];
export const MIN_SLOT = 1;
export const MAX_TOTAL = 40;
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
  values: [Values, Values]; // values[p] = what p staked in each slot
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
/** Dollars in these slots, valued by their owner's stake. */
export const value = (slots: readonly Slot[], values: readonly number[]) => slots.reduce<number>((s, x) => s + values[x], 0);
export const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
export const isStake = (v: readonly number[]) => v.length === 4 && v.every((x) => Number.isInteger(x) && x >= MIN_SLOT) && total(v) <= MAX_TOTAL;
export const isLayout = (l: readonly (Slot | null)[]): l is Layout =>
  l.length === 4 && new Set(l).size === 4 && l.every((s) => s !== null && s >= 0 && s <= 3);

export const newBoard = (first: Player, values: [Values, Values] = [CLASSIC, CLASSIC]): Board => ({
  turn: 0,
  pointer: first,
  closed: [0, 0],
  taken: [[], []],
  values,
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
    // What player 0 took is player 1's stake, and the other way round.
    const [a, c] = [value(taken[0], b.values[1]), value(taken[1], b.values[0])];
    outcome = { winner: a === c ? null : a > c ? 0 : 1, reason: "turns" };
  }
  return { board: { turn, pointer: hit ? b.pointer : looker, closed, taken, values: b.values, outcome }, hit, slot };
}

/** Slots the opponent keeps when `quitter` drops out: what they took, topped up to two with the quitter's most valuable
 * slots left (the lower slot first on a tie). */
export function forfeitSlots(taken: readonly [Slot[], Slot[]], quitter: Player, quitterValues: readonly number[]): Slot[] {
  const keeps = [...taken[other(quitter)]];
  const order = ([0, 1, 2, 3] as Slot[]).sort((a, b) => quitterValues[b] - quitterValues[a] || a - b);
  for (const s of order) {
    if (keeps.length >= HITS_TO_WIN) break;
    if (!keeps.includes(s)) keeps.push(s);
  }
  return keeps.sort((a, b) => a - b);
}

/** Opponent slots the winner walks away with. The loser's captures always go back. */
export const winnings = (b: Board): Slot[] =>
  !b.outcome || b.outcome.winner === null
    ? []
    : b.outcome.reason === "forfeit"
      ? forfeitSlots(b.taken, other(b.outcome.winner), b.values[other(b.outcome.winner)])
      : [...b.taken[b.outcome.winner]];
