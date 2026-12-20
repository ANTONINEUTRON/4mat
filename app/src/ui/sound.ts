let ctx: AudioContext | null = null;
let muted = localStorage.getItem("4mat-muted") === "1";
export const isMuted = () => muted;
export const setMuted = (m: boolean) => { muted = m; localStorage.setItem("4mat-muted", m ? "1" : "0"); };
/** Browsers only allow sound after a tap, so call this from one. */
export const unlockSound = () => { ctx ??= new AudioContext(); void ctx.resume(); };

function hit(freq: number, length: number, gain: number, type: OscillatorType = "sine", bend = 0.4, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * bend), t + length);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + length);
}
export const sfx = {
  tap: () => hit(520, 0.07, 0.1, "triangle", 0.7),
  beat: () => hit(150, 0.28, 0.55),
  hoi: () => { hit(210, 0.5, 0.9); hit(1400, 0.06, 0.2, "square", 0.3); },
  won: () => [523, 659, 784, 1047].forEach((f, i) => hit(f, 0.3, 0.16, "triangle", 1, i * 0.08)),
  lost: () => [330, 262, 196].forEach((f, i) => hit(f, 0.35, 0.16, "triangle", 0.9, i * 0.12)),
};
export const buzz = (p: number | number[]) => { if (!muted) navigator.vibrate?.(p); };
