import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isLayout, type Dir, type Layout, type Slot } from "../engine/rules";
import type { MatchEngine } from "../engine/types";
import { useScene } from "../scene/store";
import { Arrow, Coin, DIR_NAME, TimeLeft } from "../ui/bits";
import { sfx } from "../ui/sound";

const ALL = [0, 1, 2, 3] as const;

export function Hide({ engine, onLock }: { engine: MatchEngine; onLock: (l: Layout) => void }) {
  const v = useSyncExternalStore((f) => engine.subscribe(f), () => engine.view());
  const mine = v.board.values[v.me];
  const [placed, setPlaced] = useState<(Slot | null)[]>([null, null, null, null]);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [ghost, setGhost] = useState<{ slot: Slot; x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false); // swallow the click that follows a drag
  useEffect(() => useScene.getState().set({ shot: "calm", hand: null, head: null }), []);

  const put = (slot: Slot, d: Dir) => {
    sfx.tap();
    setPlaced((p) => {
      const n = [...p], from = n.indexOf(slot);
      if (from >= 0) n[from] = n[d]; // swap
      n[d] = slot;
      return n;
    });
    setPicked(null);
  };
  const choose = (s: Slot) => { sfx.tap(); setPicked(picked === s ? null : s); };
  const click = (f: () => void) => () => { if (dragged.current) dragged.current = false; else f(); };

  const grip = (slot: Slot) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragged.current = false;
      drag.current = { x: e.clientX, y: e.clientY, moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = drag.current;
      if (!g) return;
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 8) g.moved = true;
      if (g.moved) setGhost({ slot, x: e.clientX, y: e.clientY });
    },
    onPointerUp: (e: React.PointerEvent) => {
      const moved = drag.current?.moved;
      drag.current = null;
      setGhost(null);
      if (!moved) return;
      dragged.current = true;
      const gate = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest<HTMLElement>("[data-gate]")).find(Boolean);
      if (gate) put(slot, Number(gate.dataset.gate) as Dir);
    },
    onPointerCancel: () => { drag.current = null; setGhost(null); },
  });

  const shuffle = () => {
    sfx.tap();
    setPicked(null);
    setPlaced(ALL.map((s) => [Math.random(), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]));
  };
  return (
    <main className="screen hide">
      <header><h2>Hide your tokens</h2><p>One in each direction. If you look where they point, they take what’s there.</p>{v.deadline && <p className="urgent"><TimeLeft until={v.deadline} below={60} text={(s) => `${s}s left to hide them`} /></p>}</header>
      <div className="board">
        {ALL.map((d) => {
          const s = placed[d];
          return (
            <button key={d} data-gate={d} className={`slot slot-${d} ${picked !== null ? "target" : ""} ${s !== null && picked === s ? "picked" : ""}`}
              aria-label={`${DIR_NAME[d]}: ${s === null ? "empty" : `$${mine[s]} token`}`} {...(s !== null ? grip(s) : {})}
              onClick={click(() => (picked !== null ? put(picked, d) : s !== null ? choose(s) : undefined))}>
              {s === null ? <Arrow dir={d} /> : <Coin slot={s} value={mine[s]} />}
            </button>
          );
        })}
      </div>
      <div className="tray">
        {ALL.map((s) => placed.includes(s) ? <span key={s} className="gap" /> : (
          <button key={s} className={`grip ${picked === s ? "picked" : ""}`} {...grip(s)} onClick={click(() => choose(s))}><Coin slot={s} value={mine[s]} /></button>
        ))}
      </div>
      <footer>
        <button className="button" onClick={shuffle}>Shuffle</button>
        <button className="button primary" disabled={!isLayout(placed)} onClick={() => isLayout(placed) && onLock(placed)}>Lock them in</button>
      </footer>
      {ghost && <div className="ghost" style={{ left: ghost.x, top: ghost.y }}><Coin slot={ghost.slot} value={mine[ghost.slot]} /></div>}
    </main>
  );
}
