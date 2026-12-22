import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { TurnDetector, strongest, type Calibration, type Pose } from "../camera/pose";
import type { HeadTracker } from "../camera/headTracker";
import { HITS_TO_WIN, MAX_TURNS, isOpen, other, type Dir, type Slot } from "../engine/rules";
import type { MatchEngine } from "../engine/types";
import { useScene } from "../scene/store";
import type { LiveVideo } from "../video/live";
import { Arrow, CameraView, Coin, DIR_NAME, TimeLeft, useSwipe } from "../ui/bits";
import { buzz, sfx } from "../ui/sound";

const RING_MS = 3600, BEAT_MS = 800;
const CHANT = ["Acchi", "muite", "Hoi!"];
type Step = "intro" | "ready" | "count" | "again";
interface Props { engine: MatchEngine; tracker: HeadTracker; calibration: Calibration | null; live: LiveVideo | null; onQuit: () => void }

const never = () => () => {};

export function Match({ engine, tracker, calibration, live, onQuit }: Props) {
  const v = useSyncExternalStore((f) => engine.subscribe(f), () => engine.view());
  const playing = v.phase === "play" && !v.locked, r = v.reveal, board = v.board;
  const pointing = board.pointer === v.me;
  const useHead = !pointing && calibration !== null;
  const [step, setStep] = useState<Step>("intro");
  const [beat, setBeat] = useState(0);
  const [note, setNote] = useState("");
  const [landed, setLanded] = useState(false);
  const neutral = useRef<Pose | null>(null);

  const started = v.phase !== "hide";
  const face = useSyncExternalStore(live?.subscribe ?? never, () => live?.visible() ?? false) && started && pointing;

  // What the opponent may see of me. Runs before the countdown starts listening for a head turn.
  useLayoutEffect(() => {
    const cam = live?.sending;
    if (!cam) return;
    if (!started || pointing) return cam.set("off");
    if (r) return cam.reveal();
    if (v.locked) { cam.set("secret"); return cam.locked(); }
    cam.set(step === "count" ? "secret" : "live");
  }, [live, started, pointing, r, v.locked, step]);

  const lock = (d: Dir) => (v.open.includes(d) ? engine.lockMove(d) : setNote(`${DIR_NAME[d]} is closed`));

  // The finger and head only ever move from `reveal`, which exists once both moves are locked.
  useEffect(() => {
    useScene.getState().set({ shot: v.phase === "hide" ? "calm" : pointing ? (face ? "pointer-camera" : "pointer") : useHead ? "looker-camera" : "looker", hand: r?.point ?? null, head: r?.look ?? null });
  }, [pointing, useHead, r, started, face]);

  // Each turn: role banner, then (Looker) settle facing the screen, then countdowns until someone moves.
  useEffect(() => {
    if (!playing) return;
    setStep("intro"); setNote(""); setLanded(false);
    const t = setTimeout(() => setStep("ready"), 1600);
    return () => clearTimeout(t);
  }, [playing, board.turn]);

  useEffect(() => {
    if (step !== "ready" || !playing) return;
    if (!useHead) { setStep("count"); return; }
    let frames = 0, sum: Pose = { x: 0, y: 0 };
    return tracker.onPose((p) => {
      const off = !p ? "Bring your face into view" : strongest(p, calibration!).strength > 0.5 ? "Face the screen" : "";
      setNote(off);
      if (off || !p) { frames = 0; sum = { x: 0, y: 0 }; return; }
      sum = { x: sum.x + p.x, y: sum.y + p.y };
      if (++frames < 10) return;
      neutral.current = { x: sum.x / frames, y: sum.y / frames };
      setStep("count");
    });
  }, [step, playing, useHead]);

  useEffect(() => {
    if (step !== "count" || !playing) return;
    setBeat(0); sfx.beat();
    const timers = [
      setTimeout(() => { setBeat(1); sfx.beat(); }, BEAT_MS),
      setTimeout(() => { setBeat(2); sfx.hoi(); buzz(40); }, BEAT_MS * 2),
      setTimeout(() => { setStep("again"); setNote(useHead ? "Turn your head before the ring closes" : "Swipe before the ring closes"); }, RING_MS),
    ];
    return () => timers.forEach(clearTimeout);
  }, [step, playing]);

  useEffect(() => {
    if (step !== "again" || !playing) return;
    const t = setTimeout(() => { setNote(""); setStep("ready"); }, 1500);
    return () => clearTimeout(t);
  }, [step, playing]);

  useEffect(() => {
    if (step !== "count" || !playing || !useHead || !neutral.current) return;
    const det = new TurnDetector({ neutral: neutral.current, reach: calibration!.reach });
    return tracker.onPose((p) => {
      const d = p && det.push(p, performance.now());
      if (d !== null) lock(d);
    });
  }, [step, playing, useHead]);

  useSwipe(step === "count" && playing && !useHead, lock);

  useEffect(() => {
    if (!r) return;
    const good = r.hit === pointing;
    sfx.hoi(); buzz(60); setNote("");
    const wait = face ? 1700 : 0; // their recorded turn takes a moment to arrive
    const a = setTimeout(() => {
      setLanded(true);
      if (r.hit) { good ? sfx.won() : sfx.lost(); buzz(good ? [40, 40, 90] : 220); }
    }, 480 + wait);
    const b = setTimeout(() => engine.next(), (r.hit ? 3000 : 2200) + wait);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [r]);

  const looker = other(board.pointer);
  let headline = "", sub = "";
  if (r) {
    if (landed) {
      headline = r.hit ? (pointing ? "Got it!" : "Caught!") : pointing ? "Missed" : "Safe!";
      sub = r.hit ? (pointing ? "This one’s yours" : "They take this one") : pointing ? "Next, you look away" : "Next, you point";
    }
  } else if (v.phase === "hide") {
    headline = "Hidden";
    sub = v.chain?.step === "ready" ? "Waiting for them to hide theirs" : "Moving the match somewhere private";
  } else if (v.locked) {
    headline = "Locked";
    sub = "Waiting for their move";
  } else if (step === "intro") {
    headline = pointing ? "You point" : "You look away";
    sub = pointing ? "Swipe where you think they’ll look" : useHead ? "Turn your head. Don’t follow the finger" : "Swipe away. Don’t follow the finger";
  } else {
    if (step === "count") headline = CHANT[beat];
    sub = note;
  }
  const flash = r?.hit && landed ? (pointing ? "flash-good" : "flash-bad") : "";

  return (<>
    {face && <CameraView video={live!.screen} />}
    <main className={`screen match ${flash}`}>
      <div className="hud">
        <Score name="You" taken={board.taken[v.me]} values={board.values[other(v.me)]} active={started && pointing} />
        <div className="turn">Turn {Math.min(board.turn + 1, MAX_TURNS)}<small>of {MAX_TURNS}</small></div>
        <Score name={v.opponent} taken={board.taken[other(v.me)]} values={board.values[v.me]} active={started && !pointing} />
      </div>
      {([0, 1, 2, 3] as Dir[]).map((d) => {
        const open = isOpen(board.closed[looker], d);
        const mine = looker === v.me && v.layout ? v.layout[d] : null;
        const won = r?.hit && landed && r.look === d ? r.slot : null;
        return (
          <div key={d} className={`mark mark-${d} ${open ? "" : "shut"} ${r?.look === d ? "looked" : ""} ${r?.point === d ? "pointed" : ""} ${won !== null ? "taken" : ""}`}>
            {!open ? <span className="closed">closed</span> : won !== null ? <Coin slot={won} value={board.values[looker][won]} /> : mine !== null ? <Coin slot={mine} value={board.values[looker][mine]} size="small" /> : <Arrow dir={d} />}
          </div>
        );
      })}
      {step === "count" && playing && (
        <svg className="ring" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="46" className="track" />
          <circle cx="50" cy="50" r="46" className="fill" pathLength={1} style={{ animationDuration: `${RING_MS}ms` }} />
        </svg>
      )}
      <div className="call" aria-live="assertive">
        {headline && <h2 key={headline} className={headline === "Hoi!" ? "hoi" : ""}>{headline}</h2>}
        {sub && <p>{sub}</p>}
        {playing && v.deadline && <p className="urgent"><TimeLeft until={v.deadline} below={16} text={(s) => `Move in ${s}s or forfeit`} /></p>}
      </div>
      {v.chain?.problem && <p className="notice" role="alert">{v.chain.problem}</p>}
      <button className="link quit" onClick={onQuit}>{v.chain ? "Home" : "Leave match"}</button>
    </main>
  </>);
}

const Score = ({ name, taken, values, active }: { name: string; taken: Slot[]; values: readonly number[]; active: boolean }) => (
  <div className={`score ${active ? "active" : ""}`}>
    <b>{name}</b>
    <span>{Array.from({ length: HITS_TO_WIN }, (_, i) => taken[i] !== undefined ? <Coin key={i} slot={taken[i]} value={values[taken[i]]} size="small" /> : <i key={i} />)}</span>
  </div>
);
