import { create } from "zustand";
import type { Dir } from "../engine/rules";

/** What the 3D stage is showing. The "camera" shots leave room for the live selfie view behind it. */
export type Shot = "home" | "calm" | "pointer" | "pointer-camera" | "looker" | "looker-camera" | "camera-only";
interface SceneState {
  shot: Shot;
  hand: Dir | null;
  head: Dir | null;
  set(p: Partial<Omit<SceneState, "set">>): void;
}
export const useScene = create<SceneState>((set) => ({ shot: "home", hand: null, head: null, set }));
