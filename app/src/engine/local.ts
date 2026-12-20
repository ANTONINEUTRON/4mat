import { newBoard, openDirs, other, playTurn, isLayout, type Board, type Dir, type Layout, type Player, type Slot } from "./rules";
import type { MatchEngine, MatchView, Reveal } from "./types";

const randomInt = (n: number) => {
  // rejection sampling keeps it uniform
  const a = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / n) * n;
  do crypto.getRandomValues(a);
  while (a[0] >= limit);
  return a[0] % n;
};

function shuffledLayout(): Layout {
  const l: Slot[] = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = randomInt(i + 1);
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l as Layout;
}

const ME: Player = 0;

export class LocalEngine implements MatchEngine {
  private board: Board = newBoard(randomInt(2) as Player);
  private after: Board | null = null;
  private mine: Layout | null = null;
  private readonly system = shuffledLayout();
  private systemMove: Dir | null = null;
  private reveal: Reveal | null = null;
  private phase: MatchView["phase"] = "hide";
  private listeners = new Set<() => void>();
  private cached: MatchView | null = null;

  view(): MatchView {
    return (this.cached ??= {
      phase: this.phase,
      me: ME,
      opponent: "Daruma",
      deadline: null,
      chain: null,
      board: this.board,
      layout: this.mine,
      open: openDirs(this.board.closed[other(this.board.pointer)]),
      locked: this.reveal !== null,
      reveal: this.reveal,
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

  hide(layout: Layout) {
    if (this.phase !== "hide" || !isLayout(layout)) return;
    this.mine = layout;
    this.startTurn();
  }

  private startTurn() {
    this.phase = "play";
    this.reveal = null;
    const open = openDirs(this.board.closed[other(this.board.pointer)]);
    // The system commits before the player moves, so it can't react to them.
    this.systemMove = open[randomInt(open.length)];
    this.emit();
  }

  lockMove(dir: Dir) {
    if (this.phase !== "play" || this.systemMove === null || !this.mine) return;
    if (!this.view().open.includes(dir)) return;
    const pointer = this.board.pointer;
    const [point, look] = pointer === ME ? [dir, this.systemMove] : [this.systemMove, dir];
    const r = playTurn(this.board, [this.mine, this.system], point, look);
    this.after = r.board;
    this.reveal = { pointer, point, look, hit: r.hit, slot: r.slot };
    this.phase = "reveal";
    this.emit();
  }

  next() {
    if (this.phase !== "reveal" || !this.after) return;
    this.board = this.after;
    this.after = null;
    if (this.board.outcome) {
      this.phase = "over";
      this.reveal = null;
      this.emit();
    } else this.startTurn();
  }
}
