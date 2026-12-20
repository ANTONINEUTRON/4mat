import { Room, RoomEvent, Track, type RemoteTrack } from "livekit-client";
import nacl from "tweetnacl";
import type { Player } from "../chain/client";
import { DelayedCamera } from "./delayed";

/** Live video between the two players. Picture only, never recorded. If it fails, the match goes on with the daruma. */
export class LiveVideo {
  /** the opponent */
  readonly screen = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true });
  readonly sending: DelayedCamera | null;
  private room = new Room({ adaptiveStream: false, dynacast: false });
  private seen = false;
  private stopped = false;
  private listeners = new Set<() => void>();

  /** `camera` is null when this player chose not to share. */
  constructor(private player: Player, camera: HTMLVideoElement | null) {
    this.sending = camera && new DelayedCamera(camera);
    this.screen.setAttribute("playsinline", "");
    const show = (on: boolean) => { if (on !== this.seen) { this.seen = on; this.listeners.forEach((f) => f()); } };
    this.screen.addEventListener("playing", () => show(true));
    this.room
      .on(RoomEvent.TrackSubscribed, (t: RemoteTrack) => { if (t.kind === Track.Kind.Video) t.attach(this.screen); })
      .on(RoomEvent.TrackUnsubscribed, (t: RemoteTrack) => { t.detach(this.screen); show(false); })
      .on(RoomEvent.Disconnected, () => { show(false); if (!this.stopped) setTimeout(() => void this.connect(), 3000); });
    void this.connect();
    if (import.meta.env.DEV) (window as { __live?: unknown }).__live = this;
  }
  /** For tests on the development server. */
  debug() {
    return { sending: this.sending?.debug() ?? null, seen: this.seen, screenTime: this.screen.currentTime, screenPaused: this.screen.paused, frames: this.screen.getVideoPlaybackQuality?.().totalVideoFrames ?? -1, inPage: this.screen.isConnected };
  }

  /** True while the opponent's picture is arriving. */
  visible = () => this.seen;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn); };

  private async connect(tries = 0): Promise<void> {
    if (this.stopped) return;
    try {
      const { game, seat, session } = this.player, time = Date.now(), id = game.toBase58();
      const signature = nacl.sign.detached(new TextEncoder().encode(`4mat video ${id} ${seat} ${time}`), session.secretKey);
      const r = await fetch("/api/video-pass", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ game: id, seat, time, signature: btoa(String.fromCharCode(...signature)) }),
      });
      if (!r.ok) throw new Error(`video pass ${r.status}`);
      const { url, token } = await r.json();
      await this.room.connect(url, token);
      if (this.stopped) return void this.room.disconnect();
      if (this.sending) await this.room.localParticipant.publishTrack(this.sending.track, {
        source: Track.Source.Camera, simulcast: false, videoCodec: "vp8", videoEncoding: { maxBitrate: 500_000, maxFramerate: 15 },
      });
    } catch (e) {
      console.warn("Live video isn't connecting", e);
      if (tries < 4) setTimeout(() => void this.connect(tries + 1), 2000 * (tries + 1));
    }
  }
  stop() {
    this.stopped = true;
    this.sending?.stop();
    void this.room.disconnect();
    this.screen.srcObject = null;
  }
}
