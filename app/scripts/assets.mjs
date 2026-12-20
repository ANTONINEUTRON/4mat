// Serve MediaPipe's runtime from our own origin, so solo play never calls a third party.
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/mediapipe", { recursive: true });
for (const n of ["vision_wasm_internal", "vision_wasm_module_internal"])
  for (const e of ["js", "wasm"])
    cpSync(`node_modules/@mediapipe/tasks-vision/wasm/${n}.${e}`, `public/mediapipe/${n}.${e}`);
