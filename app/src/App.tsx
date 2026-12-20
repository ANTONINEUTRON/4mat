import type { LiveVideo } from "./video/live";
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Calibration } from "./camera/pose";
import { HeadTracker } from "./camera/headTracker";
import { LocalEngine } from "./engine/local";
import type { MatchEngine } from "./engine/types";
import { useScene } from "./scene/store";
import { Hide } from "./screens/Hide";
import { Home } from "./screens/Home";
import { Match } from "./screens/Match";
import { Result } from "./screens/Result";
import { Setup } from "./screens/Setup";
import { CameraView } from "./ui/bits";
import { isMuted, setMuted, unlockSound } from "./ui/sound";

const Stage = lazy(() => import("./scene/Stage"));
const Pvp = lazy(() => import("./screens/Pvp")); // brings in the Solana libraries

const SAVED_KEY = "4mat-match"; // same key as chain/saved.ts, which is too heavy to load here
const invited = () => location.hash.match(/^#m=([0-9a-f]{1,16})$/)?.[1] ?? null;

/** The game stays playable without WebGL; only the scenery is lost. */
class Quiet extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() { return this.state.broken ? null : this.props.children; }
}

type Screen = "home" | "setup" | "lobby" | "hide" | "match" | "result";

export function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [engine, setEngine] = useState<MatchEngine>(() => new LocalEngine());
  const [pvp, setPvp] = useState(false);
  const [share, setShare] = useState(false);
  const [live, setLive] = useState<LiveVideo | null>(null);
  const at = useRef(screen);
  at.current = screen;
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [muted, mute] = useState(isMuted);
  const tracker = useMemo(() => new HeadTracker(), []);
  const shot = useScene((s) => s.shot);

  useEffect(() => {
    addEventListener("pointerdown", unlockSound);
    return () => { removeEventListener("pointerdown", unlockSound); tracker.stop(); };
  }, [tracker]);
  useEffect(() => engine.subscribe(() => {
    // The engine keeps reporting while it pays out, so only a match that is on screen may open the result.
    if (engine.view().phase === "over" && (at.current === "match" || at.current === "hide")) setScreen("result");
  }), [engine]);
  useEffect(() => () => live?.stop(), [live]);

  const leave = () => { engine.stop?.(); setLive(null); };
  const home = () => { leave(); tracker.stop(); setCalibration(null); setScreen("home"); };
  const fresh = () => {
    leave();
    if (pvp) return setScreen("lobby");
    setEngine(new LocalEngine());
    setScreen("hide");
  };
  const start = (online: boolean) => { setPvp(online); setScreen("setup"); };

  return (
    <>
      {(shot === "looker-camera" || shot === "camera-only") && <CameraView video={tracker.video} />}
      <Quiet><Suspense fallback={null}><Stage /></Suspense></Quiet>
      {screen === "home" && <Home onSolo={() => start(false)} onPvp={() => start(true)} invited={!!invited()} unfinished={!!localStorage.getItem(SAVED_KEY)} />}
      {screen === "setup" && <Setup tracker={tracker} pvp={pvp} onBack={home} onDone={(c, s) => { if (!c) tracker.stop(); setCalibration(c); setShare(s); fresh(); }} />}
      {screen === "lobby" && (
        <Suspense fallback={<main className="screen setup"><p>Loading…</p></main>}>
          <Pvp invite={invited()} onBack={home} onReady={(e) => { setEngine(e); void import("./video/live").then((m) => setLive(new m.LiveVideo(e.player, share ? tracker.video : null))); const v = e.view(); setScreen(v.phase === "over" ? "result" : v.layout ? "match" : "hide"); }} />
        </Suspense>
      )}
      {screen === "hide" && <Hide engine={engine} onLock={(l) => { engine.hide(l); setScreen("match"); }} />}
      {screen === "match" && <Match engine={engine} tracker={tracker} calibration={calibration} live={live} onQuit={home} />}
      {screen === "result" && <Result engine={engine} onAgain={fresh} onHome={home} />}
      <button className="sound" aria-label={muted ? "Turn sound on" : "Turn sound off"} onClick={() => { setMuted(!muted); mute(!muted); }}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" /><path d={muted ? "M16 9l5 6m0-6l-5 6" : "M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12"} /></svg>
      </button>
    </>
  );
}
