import { useEffect } from "react";
import type { Dir } from "../engine/rules";
import { useScene } from "../scene/store";

const anyDir = () => Math.floor(Math.random() * 4) as Dir;

interface Props { onSolo: () => void; onPvp: () => void; invited: boolean; unfinished: boolean }
export function Home({ onSolo, onPvp, invited, unfinished }: Props) {
  useEffect(() => {
    // The title screen plays the game by itself.
    const set = useScene.getState().set;
    set({ shot: "home", hand: null, head: null });
    let release = 0;
    const id = setInterval(() => {
      set({ hand: anyDir(), head: anyDir() });
      release = window.setTimeout(() => set({ hand: null, head: null }), 1000);
    }, 2600);
    return () => { clearInterval(id); clearTimeout(release); };
  }, []);
  const online = invited || unfinished;
  return (
    <main className="screen home">
      <header>
        <h1>4mat</h1>
        <p>Hide four tokens. Then don’t look where they point.</p>
      </header>
      <nav>
        <button className={`choice ${online ? "" : "primary"}`} onClick={onSolo}>
          <strong>Single player</strong>
          <span>Practice against the daruma. Free, no wallet.</span>
        </button>
        <button className={`choice ${online ? "primary" : ""}`} onClick={onPvp}>
          <strong>{unfinished ? "Back to your match" : invited ? "Accept the challenge" : "PvP"}</strong>
          <span>{unfinished ? "Your tokens are still in play." : invited ? "Someone staked $11 in test tokens against you." : "Stake test tokens against another player."}</span>
        </button>
      </nav>
    </main>
  );
}
