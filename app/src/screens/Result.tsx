import { useEffect, useSyncExternalStore } from "react";
import { other, value, winnings } from "../engine/rules";
import type { MatchEngine } from "../engine/types";
import { useScene } from "../scene/store";
import { Coin } from "../ui/bits";
import { sfx } from "../ui/sound";

export function Result({ engine, onAgain, onHome }: { engine: MatchEngine; onAgain: () => void; onHome: () => void }) {
  const v = useSyncExternalStore((f) => engine.subscribe(f), () => engine.view());
  const { board, me, opponent, chain } = v, { winner, reason } = board.outcome!;
  const won = winner === me, slots = winnings(board), paid = chain?.step === "paid";
  // The slots that change hands belong to the loser, valued by their stake.
  const lost = board.values[winner === null ? other(me) : other(winner)];
  useEffect(() => {
    useScene.getState().set({ shot: "calm", hand: null, head: null });
    if (winner !== null) won ? sfx.won() : sfx.lost();
  }, []);

  const title = reason === "void" ? "Match called off" : winner === null ? "Draw" : won ? "You win" : chain ? "You lose" : `${opponent} wins`;
  const who = won ? "You" : chain ? "They" : opponent;
  const story =
    reason === "void" ? "It never got going, so every token goes back."
    : winner === null ? "Ten turns and nothing between you. Every token goes back."
    : reason === "turns" ? `Ten turns are up. ${who} took more value.`
    : reason === "forfeit" ? (won ? "They ran out of time, so you get two tokens." : "You ran out of time, so they get two tokens.")
    : `${who} took two tokens.`;
  return (
    <main className="screen result">
      <div className="panel">
        <h2>{title}</h2>
        <p>{story}</p>
        {slots.length > 0 && <div className="haul">{slots.map((s) => <Coin key={s} slot={s} value={lost[s]} />)}<b>{won ? "+" : "−"}${value(slots, lost)}</b></div>}
        {chain ? (
          <p aria-live="polite">
            {paid ? <>{winner === null ? "Your tokens are back in your wallet." : "Paid out on Solana devnet."} {chain.receipt && <a href={chain.receipt} target="_blank" rel="noreferrer">See it on Solana</a>}</>
              : chain.step === "paying" ? "Paying out…" : "Bringing the result back to Solana…"}
          </p>
        ) : <p className="quiet">These are practice tokens, with no real value.</p>}
        {chain?.problem && <p className="problem" role="alert">{chain.problem}</p>}
        <button className="button primary" disabled={!!chain && !paid} onClick={onAgain}>Play again</button>
        <button className="button" onClick={onHome}>Home</button>
      </div>
    </main>
  );
}
