/** "off" sends nothing new, "live" sends the camera, "secret" freezes the picture and keeps recording privately. */
export type Sending = "off" | "live" | "secret";

// Keeps the last 1.2s before the lock plus a moment after, and replays it at double speed so it lands while the reveal is on screen.
const W = 480, H = 360, FPS = 15, KEEP = Math.round(FPS * 1.6), AFTER_LOCK_MS = 400, REPLAY_STEP = 2;

/**
 * The picture that leaves this phone. While the player's head move is secret the opponent gets a frozen frame, and the
 * recorded turn is drawn only once the reveal is out. Doing this on the sender's side means a modified opponent app has
 * nothing to peek at.
 */
export class DelayedCamera {
  readonly track: MediaStreamTrack;
  private canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  private pen = this.canvas.getContext("2d", { alpha: false })!;
  private kept: HTMLCanvasElement[] = [];
  private spare: HTMLCanvasElement[] = [];
  private mode: Sending = "off";
  private lockedAt = 0;
  private replaying = false;
  private tick = 0;
  private timer: number;

  constructor(private camera: HTMLVideoElement) {
    this.pen.fillRect(0, 0, W, H);
    this.track = this.canvas.captureStream(FPS).getVideoTracks()[0];
    this.timer = window.setInterval(() => this.frame(), 1000 / FPS);
  }

  set(mode: Sending) {
    if (mode === this.mode) return;
    if (mode === "secret") { this.drop(); this.lockedAt = 0; this.replaying = false; }
    if (mode === "off") this.drop();
    // Leaving "secret" without a reveal means the countdown ran out with no move, so there is nothing to replay.
    if (mode === "live" && this.mode === "secret" && !this.replaying) this.drop();
    this.mode = mode;
  }
  /** The move is locked: record a moment longer so the turn is caught, then stop. */
  locked() { this.lockedAt ||= performance.now(); }
  /** Both moves are public now. Play the recorded turn, then hold its last frame. */
  reveal() { if (this.mode === "secret") this.replaying = true; }

  /** For tests on the development server. */
  debug() { return { mode: this.mode, kept: this.kept.length, replaying: this.replaying, camera: this.camera.readyState, cameraPaused: this.camera.paused }; }

  private drop() { this.spare.push(...this.kept.splice(0)); this.replaying = false; }
  private paint(source: CanvasImageSource, w: number, h: number, pen: CanvasRenderingContext2D) {
    const s = Math.max(W / w, H / h); // fill, like object-fit: cover
    pen.drawImage(source, (W - w * s) / 2, (H - h * s) / 2, w * s, h * s);
  }
  private frame() {
    const v = this.camera, ready = v.readyState >= 2 && v.videoWidth > 0;
    if (this.mode === "live" && ready) this.paint(v, v.videoWidth, v.videoHeight, this.pen);
    if (this.mode === "secret") {
      if (this.replaying) {
        const used = this.kept.splice(0, Math.min(REPLAY_STEP, this.kept.length));
        if (used.length) this.pen.drawImage(used[used.length - 1], 0, 0);
        this.spare.push(...used);
      } else if (ready && (!this.lockedAt || performance.now() - this.lockedAt < AFTER_LOCK_MS)) {
        const c = (this.kept.length >= KEEP ? this.kept.shift() : this.spare.pop()) ?? Object.assign(document.createElement("canvas"), { width: W, height: H });
        this.paint(v, v.videoWidth, v.videoHeight, c.getContext("2d", { alpha: false })!);
        this.kept.push(c);
      }
    }
    // A pixel that changes keeps the video flowing while the picture is frozen.
    this.pen.fillStyle = this.tick++ % 2 ? "#000" : "#010101";
    this.pen.fillRect(0, 0, 2, 2);
  }
  stop() { clearInterval(this.timer); this.track.stop(); this.kept = this.spare = []; }
}
