import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { poseFromLandmarks, type Pose } from "./pose";

export type CameraError = "denied" | "missing" | "busy" | "insecure" | "tracker";

/** Owns the camera stream and face tracking. Frames are processed here and never leave the device. */
export class HeadTracker {
  readonly video = document.createElement("video");
  private stream: MediaStream | null = null;
  private landmarker: FaceLandmarker | null = null;
  private raf = 0;
  private lastTime = -1;
  private listeners = new Set<(p: Pose | null) => void>();

  async start(): Promise<void> {
    if (this.landmarker) return;
    if (!navigator.mediaDevices?.getUserMedia) throw "insecure" satisfies CameraError;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    } catch (e) {
      const n = (e as DOMException).name;
      throw (n === "NotAllowedError" ? "denied" : n === "NotFoundError" ? "missing" : "busy") satisfies CameraError;
    }
    try {
      Object.assign(this.video, { srcObject: this.stream, muted: true, playsInline: true });
      this.video.setAttribute("playsinline", "");
      await this.video.play();
      const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const files = await FilesetResolver.forVisionTasks("/mediapipe");
      const make = (delegate: "GPU" | "CPU") =>
        FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: "/models/face_landmarker.task", delegate },
          runningMode: "VIDEO",
          numFaces: 1,
        });
      this.landmarker = await make("GPU").catch(() => make("CPU"));
    } catch (e) {
      console.error("head tracking failed to load", e);
      this.stop();
      throw "tracker" satisfies CameraError;
    }
    this.loop();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastTime || !this.listeners.size) return;
    this.lastTime = v.currentTime;
    const face = this.landmarker.detectForVideo(v, performance.now()).faceLandmarks[0];
    const pose = face ? poseFromLandmarks(face, v.videoWidth / v.videoHeight) : null;
    this.listeners.forEach((f) => f(pose));
  };

  /** Called once per camera frame; null means no face in view. */
  onPose(fn: (p: Pose | null) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.landmarker?.close();
    this.stream = this.landmarker = null;
    this.video.srcObject = null;
  }
}
