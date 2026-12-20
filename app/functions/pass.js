// Issues a short video pass to the two players of a match, and nobody else.
// A player proves who they are by signing with the session key that the match account on Solana names for their seat.
import { createHmac, createPublicKey, verify } from "node:crypto";

const RPC = "https://rpc.magicblock.app/devnet";
// The match is owned by the game, or by MagicBlock's delegation program while it is lent to the rollup.
const OWNERS = ["D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3", "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"];
const SESSIONS_AT = 8 + 8 + 64; // discriminator, id, two wallets
const b64 = (x) => Buffer.from(x).toString("base64url");

export const message = (game, seat, time) => `4mat video ${game} ${seat} ${time}`;

/** Returns [status, body]. `env` holds LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET. */
export async function issuePass(body, env) {
  const { game, seat, time, signature } = body ?? {};
  if (typeof game !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(game) || (seat !== 0 && seat !== 1) || !Number.isFinite(time) || typeof signature !== "string" || signature.length > 100)
    return [400, { error: "bad request" }];
  if (Math.abs(Date.now() - time) > 5 * 60_000) return [401, { error: "expired" }];

  const r = await fetch(RPC, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [game, { encoding: "base64", commitment: "confirmed" }] }),
  });
  const account = (await r.json()).result?.value;
  if (!account || !OWNERS.includes(account.owner)) return [404, { error: "no such match" }];
  const key = Buffer.from(account.data[0], "base64").subarray(SESSIONS_AT + seat * 32, SESSIONS_AT + seat * 32 + 32);
  if (key.length !== 32 || key.every((b) => b === 0)) return [403, { error: "not a player" }];
  const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key]), format: "der", type: "spki" });
  if (!verify(null, Buffer.from(message(game, seat, time)), publicKey, Buffer.from(signature, "base64"))) return [403, { error: "not a player" }];

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: env.LIVEKIT_API_KEY, sub: `seat-${seat}`, nbf: now - 30, exp: now + 45 * 60,
    video: { room: `4mat-${game}`, roomJoin: true, canSubscribe: true, canPublish: true, canPublishSources: ["camera"], canPublishData: false }, // no microphone
  };
  const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(claims))}`;
  // Accept the address however it was pasted: with or without wss://, even twice.
  const host = String(env.LIVEKIT_URL).trim().replace(/^((wss?|https?):?\/*)+/i, "").replace(/\/+$/, "");
  return [200, { url: `wss://${host}`, token: `${head}.${createHmac("sha256", env.LIVEKIT_API_SECRET).update(head).digest("base64url")}` }];
}
