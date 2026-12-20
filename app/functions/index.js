import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { issuePass } from "./pass.js";

const names = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"];
export const fourmatVideoPass = onRequest(
  { region: "us-central1", memory: "256MiB", maxInstances: 2, timeoutSeconds: 20, invoker: "public", secrets: names.map((n) => defineSecret(n)) },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return void res.status(405).json({ error: "POST only" });
    try {
      const [status, body] = await issuePass(req.body, process.env);
      res.status(status).json(body);
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: "try again" });
    }
  },
);
