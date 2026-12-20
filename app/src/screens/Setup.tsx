import { useEffect, useRef, useState } from "react";
import { DEFAULT_REACH, reachFrom, strongest, turnedEnough, type Calibration, type Pose } from "../camera/pose";
import type { CameraError, HeadTracker } from "../camera/headTracker";
import type { Dir } from "../engine/rules";
import { useScene } from "../scene/store";
import { Arrow, DIR_NAME } from "../ui/bits";
import { buzz, sfx } from "../ui/sound";

const PROBLEM: Record<CameraError, string> = {
  denied: "Camera access is blocked. Allow it in your browser’s site settings, then try again.",
  missing: "No camera was found on this device.",
  busy: "The camera is in use by another app. Close it, then try again.",
  insecure: "The camera only works on a secure (https) address.",
  tracker: "Head tracking couldn’t load. Check your connection, then try again.",
};
const ORDER: Dir[] = [3, 1, 0, 2];
const NEUTRAL_FRAMES = 14;
const HOLD_FRAMES = 6;

interface Props { tracker: HeadTracker; pvp: boolean; onDone: (c: Calibration | null, share: boolean) => void; onBack: () => void }

export function Setup({ tracker, pvp, onDone, onBack }: Props) {
  const [share, setShare] = useState(false);
  const [state, setState] = useState<"ask" | "loading" | "calibrate">("ask");
  const [error, setError] = useState<CameraError | null>(null);
  useEffect(() => {
    useScene.getState().set({ shot: state === "calibrate" ? "camera-only" : "calm", hand: null, head: null });
  }, [state]);

  const start = async (shared: boolean) => {
    setShare(shared);
    setState("loading");
    setError(null);
    try {
      await tracker.start();
      setState("calibrate");
    } catch (e) {
      setError(e as CameraError);
      setState("ask");
    }
  };

  if (state === "calibrate") return <Calibrate tracker={tracker} onDone={(c) => onDone(c, share)} />;
  return (
    <main className="screen setup">
      <div className="panel">
        <h2>You play with your head</h2>
        <p>A finger points at you. Turn your head before the ring closes, and hope it doesn’t point the same way.</p>
        <p className="quiet">{pvp
          ? "If you share your video, your opponent sees you while it’s your turn to look away. There’s no sound and we don’t record it. Head tracking itself stays on this device."
          : "Your camera stays on this device. Nothing is recorded or sent."}</p>
        {error && <p className="problem" role="alert">{PROBLEM[error]}</p>}
        <button className="button primary" disabled={state === "loading"} onClick={() => start(pvp)}>
          {state === "loading" ? "Starting camera…" : pvp ? "Turn on camera and share video" : "Turn on camera"}
        </button>
        {pvp && <button className="button" disabled={state === "loading"} onClick={() => start(false)}>Turn on camera, don’t share</button>}
        <button className="button" onClick={() => onDone(null, false)}>Play by swiping</button>
        <button className="link" onClick={onBack}>Back</button>
      </div>
    </main>
  );
}

function Calibrate({ tracker, onDone }: { tracker: HeadTracker; onDone: (c: Calibration) => void }) {
  const [step, setStep] = useState(-1); // -1 = look straight, 0..3 = ORDER
  const [returning, setReturning] = useState(false);
  const [seen, setSeen] = useState(true);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const reach: Calibration["reach"] = [...DEFAULT_REACH];
    let neutral: Pose | null = null;
    let at = 0, frames = 0, best = 0, back = false;
    let sum: Pose = { x: 0, y: 0 };
    return tracker.onPose((p) => {
      setSeen(p !== null);
      if (!p) { frames = 0; sum = { x: 0, y: 0 }; return; }
      if (!neutral) {
        sum = { x: sum.x + p.x, y: sum.y + p.y };
        if (++frames < NEUTRAL_FRAMES) return;
        neutral = { x: sum.x / frames, y: sum.y / frames };
        frames = 0;
        setStep(0);
        sfx.tap();
        return;
      }
      if (back) {
        if (strongest(p, { neutral, reach }).strength > 0.35) return;
        back = false;
        setReturning(false);
        if (++at >= ORDER.length) done.current({ neutral, reach });
        else setStep(at);
        return;
      }
      const d = ORDER[at];
      if (d === undefined) return;
      if (!turnedEnough(neutral, p, d)) { frames = 0; best = 0; return; }
      best = Math.max(best, reachFrom(neutral, p, d));
      if (++frames < HOLD_FRAMES) return;
      reach[d] = best;
      frames = 0;
      best = 0;
      back = true;
      setReturning(true);
      sfx.beat();
      buzz(30);
    });
  }, [tracker]);

  const dir = step >= 0 ? ORDER[step] : null;
  const title = !seen ? "Bring your face into view"
    : dir === null ? "Look straight at the screen"
    : returning ? "Back to the middle"
    : `Turn ${DIR_NAME[dir].toLowerCase()}`;
  return (
    <main className="screen calibrate">
      <div className="caption" aria-live="polite">
        <h2>{title}</h2>
        <div className="steps">{ORDER.map((d, i) => <i key={d} className={i < step || (i === step && returning) ? "on" : ""} />)}</div>
      </div>
      {seen && dir !== null && !returning && <div className={`cue cue-${dir}`}><Arrow dir={dir} /></div>}
    </main>
  );
}
