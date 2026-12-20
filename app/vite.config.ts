import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
// @ts-expect-error plain JavaScript, shared with the deployed function
import { issuePass } from "./functions/pass.js";

/** Answers /api/video-pass on this computer, as the Firebase function does once published. The secret stays on the server side. */
const videoPass = (env: Record<string, string>): Plugin => {
  const use = (s: { middlewares: { use: (path: string, f: (req: any, res: any) => void) => void } }) => {
    s.middlewares.use("/api/video-pass", async (req, res) => {
      let text = "";
      for await (const part of req) text += part;
      const [status, body] = await issuePass(JSON.parse(text || "{}"), env).catch((e: unknown) => [502, { error: String(e) }]);
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    });
  };
  return { name: "video-pass", configureServer: use, configurePreviewServer: use };
};
export default defineConfig(({ mode }) => ({
  plugins: [react(), videoPass(loadEnv(mode, process.cwd(), "LIVEKIT_"))],
  build: { chunkSizeWarningLimit: 1500 },
}));
