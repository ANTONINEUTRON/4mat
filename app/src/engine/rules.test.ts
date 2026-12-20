import { describe, expect, it } from "vitest";
import shared from "../../../shared/rules-cases.json";
import { forfeitSlots, newBoard, playTurn, value, winnings, type Dir, type Layout, type Player, type Slot } from "./rules";
import { LocalEngine } from "./local";

describe("shared rules cases", () => {
  for (const c of shared.cases)
    it(c.name, () => {
      let b = newBoard(c.first as Player);
      for (const [p, l] of c.turns) b = playTurn(b, c.layouts as [Layout, Layout], p as Dir, l as Dir).board;
      expect(b.pointer).toBe(c.pointer);
      expect(b.closed).toEqual(c.closed);
      expect(b.outcome !== null).toBe(c.over);
      expect(b.outcome?.winner ?? -1).toBe(c.winner);
      expect([value(b.taken[0]), value(b.taken[1])]).toEqual(c.won);
    });
  for (const f of shared.forfeits)
    it(`forfeit: ${f.name}`, () => {
      expect(forfeitSlots(f.taken as [Slot[], Slot[]], f.quitter as Player)).toEqual(f.keeps);
    });
  it("rejects closed directions", () => {
    const l: Layout = [0, 1, 2, 3];
    const b = playTurn(newBoard(0), [l, l], 0, 0).board;
    expect(() => playTurn(b, [l, l], 0, 1)).toThrow();
    expect(() => playTurn(b, [l, l], 1, 0)).toThrow();
  });
});

describe("LocalEngine", () => {
  it("always finishes, and never shows the system's move before mine is locked", () => {
    for (let i = 0; i < 300; i++) {
      const e = new LocalEngine();
      e.hide([0, 1, 2, 3]);
      for (let n = 0; n < 11 && e.view().phase !== "over"; n++) {
        const v = e.view();
        expect(v.phase).toBe("play");
        expect(v.reveal).toBeNull();
        e.lockMove(v.open[0]);
        expect(e.view().phase).toBe("reveal");
        e.next();
      }
      const v = e.view();
      expect(v.phase).toBe("over");
      expect(winnings(v.board).length).toBeLessThanOrEqual(2);
    }
  });
});
