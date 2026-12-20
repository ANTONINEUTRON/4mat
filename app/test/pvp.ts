// Two phone-sized browsers play each other on devnet. node scripts/run.mjs test/pvp.ts <url> <screenshot dir>
import { Transaction } from "@solana/web3.js";
import { base } from "../src/chain/client";
import { chromium, type Page } from "playwright";
import { fund, loadOrCreate } from "../scripts/wallets";
const [url, out] = process.argv.slice(2);
// "video": both players share video and play the Looker with a rendered face (needs the dev server, for test/fake-face.js).
const VIDEO = process.argv[4] === "video";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: VIDEO ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] : [] });
const TURN: Record<string, [number, number]> = { up: [0, 22], right: [-28, 0], down: [0, -22], left: [28, 0] };
const face = (p: Page, [yaw, pitch]: [number, number]) => p.evaluate((f) => { (window as any).fakeFace = f; }, { yaw, pitch });
const passes: string[] = [];
const problems: string[] = [], approvals = [0, 0], t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

async function phone(i: 0 | 1, address: string): Promise<Page> {
  const key = loadOrCreate(`player${i}`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on("response", (r) => { if (r.url().includes("/api/video-pass")) passes.push(`phone ${i}: ${r.status()}`); });
  page.on("pageerror", (e) => problems.push(`phone ${i}: ${e.message}`));
  page.on("console", (m) => (m.type() === "error" || m.text().startsWith("4mat")) && !m.text().startsWith("INFO:") && problems.push(`phone ${i}: ${m.text().replace(/access_token=[^\s'"]+/, "access_token=…").slice(0, 300)}`));
  // A stand-in wallet app. The key stays out here; the page only gets signatures.
  await page.exposeFunction("signForTest", (bytes: number[]) => {
    approvals[i]++;
    const tx = Transaction.from(Uint8Array.from(bytes));
    tx.partialSign(key);
    return [...tx.serialize()];
  });
  await page.addInitScript(({ pubkey, address }) => {
    const account = { address, publicKey: Uint8Array.from(pubkey), chains: ["solana:devnet"], features: ["solana:signTransaction"] };
    const wallet = {
      version: "1.0.0", name: "Test Wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", chains: ["solana:devnet"], accounts: [account],
      features: {
        "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
        "standard:events": { version: "1.0.0", on: () => () => {} },
        "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy"],
          signTransaction: async (x: { transaction: Uint8Array }) => [{ signedTransaction: Uint8Array.from(await (window as any).signForTest([...x.transaction])) }] },
      },
    };
    const add = (api: any) => api.register(wallet);
    window.addEventListener("wallet-standard:app-ready", (e: any) => add(e.detail));
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: add }));
  }, { pubkey: [...key.publicKey.toBytes()], address: key.publicKey.toBase58() });
  if (VIDEO) await page.addInitScript({ content: `navigator.mediaDevices.getUserMedia = async () => (await import("/test/fake-face.js")).stream();` });
  await page.goto(address);
  await page.waitForTimeout(2500);
  return page;
}
const shot = (p: Page, n: string) => p.screenshot({ path: `${out}/pvp-${n}.png` });
async function enter(p: Page, name: RegExp) {
  await p.getByRole("button", { name }).click();
  if (!VIDEO) return p.getByRole("button", { name: "Play by swiping" }).click();
  await p.getByRole("button", { name: "Turn on camera and share video" }).click();
  for (const d of ["left", "right", "up", "down"]) {
    await p.getByText(`Turn ${d}`).waitFor({ timeout: 90000 });
    await face(p, TURN[d]);
    await p.getByText("Back to the middle").waitFor({ timeout: 30000 });
    await face(p, [0, 0]);
  }
}

const keys = [loadOrCreate("player0"), loadOrCreate("player1")];
for (const k of keys) await fund(k);
const sol = () => Promise.all(keys.map((k) => base.getBalance(k.publicKey, "confirmed")));
const before = await sol();
const a = await phone(0, url);
await enter(a, /PvP/);
await a.getByRole("button", { name: "Test Wallet" }).click();
await shot(a, "1-stake");
await a.getByRole("button", { name: "Stake and invite" }).click();
await a.getByText("Waiting for a rival").waitFor({ timeout: 60000 });
await shot(a, "2-invite");
if (process.argv[4] === "cancel") {
  await a.getByRole("button", { name: /Cancel/ }).click();
  await a.getByText("See it on Solana").waitFor({ timeout: 60000 });
  await shot(a, "8-cancelled");
  log(await a.locator(".panel").innerText(), problems);
  await browser.close();
  process.exit(problems.length);
}
const link = url.replace(/\/$/, "") + "/#m=" + (await a.evaluate(() => JSON.parse(localStorage.getItem("4mat-match")!).id));
log("invited", link);

const b = await phone(1, link);
await shot(b, "3-challenged");
await enter(b, /Accept/);
await b.getByRole("button", { name: "Test Wallet" }).click();
await b.waitForTimeout(800);
await shot(b, "4-join");
await b.getByRole("button", { name: "Stake and join" }).click();
for (const p of [a, b]) {
  await p.getByRole("button", { name: "Shuffle" }).click({ timeout: 60000 });
  await p.getByRole("button", { name: "Lock them in" }).click();
}
log("both hid their tokens");
await b.waitForTimeout(1000);
await shot(b, "5-hidden");

const KEYS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];
let refreshed = !!VIDEO, stop = false;
const pages: Page[] = [];
/**
 * What the other phone is showing of this one, as a small grey picture. Taken from a screenshot with the game drawn on
 * top hidden for an instant, because headless Chrome won't hand over a WebRTC video's pixels directly.
 */
async function frame(p: Page): Promise<number[] | null> {
  if (!(await p.locator(".camera video").count())) return null;
  await p.addStyleTag({ content: ".bare .stage, .bare .screen, .bare .sound { visibility: hidden !important }" });
  await p.evaluate(() => document.body.classList.add("bare"));
  const png = await p.screenshot().finally(() => p.evaluate(() => document.body.classList.remove("bare")));
  return p.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = Object.assign(document.createElement("canvas"), { width: 48, height: 36 }), x = c.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(img, 0, img.height * 0.15, img.width, img.height * 0.5, 0, 0, 48, 36); // the face, not the edges
    const d = x.getImageData(0, 0, 48, 36).data, g: number[] = [];
    for (let i = 0; i < d.length; i += 4) g.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    return g;
  }, png.toString("base64"));
}
const apart = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
const frameShot = (p: Page, name: string) => p.locator(".camera video").screenshot({ path: `${out}/pvp-video-${name}.png` }).catch(() => {});
const videoChecks = { turnsWatched: 0, leaked: 0, sawTurnAfter: 0, faceShown: 0, closest: [] as string[] };
/** The Looker turns their head; meanwhile the Pointer's screen must not change until the reveal. */
async function watchFor(pointer: number, looker: Page, dir: number) {
  const watcher = pages[pointer];
  const shown = await watcher.locator(".camera video").count();
  if (shown) videoChecks.faceShown++;
  await watcher.waitForTimeout(700); // frames already on their way when the countdown began
  const before = await frame(watcher), turn = videoChecks.turnsWatched;
  await frameShot(watcher, `${turn}-a-frozen`);
  const state = (p: Page) => p.evaluate(() => (window as any).__live?.debug());
  console.log("turn", turn, "pointer", JSON.stringify(await state(watcher)), "looker", JSON.stringify(await state(looker)));
  await face(looker, TURN[["up", "right", "down", "left"][dir]]);
  const seen: number[][] = [];
  for (let i = 0; i < 14 && !(await watcher.locator(".mark.looked").count()); i++) {
    const f = await frame(watcher);
    if (f) seen.push(f);
    if (i === 5) await frameShot(watcher, `${turn}-b-locked`);
    await watcher.waitForTimeout(110);
  }
  await watcher.waitForTimeout(1600);
  console.log("  after reveal: pointer", JSON.stringify(await state(watcher)), "looker", JSON.stringify(await state(looker)));
  const after = await frame(watcher);
  await frameShot(watcher, `${turn}-c-after-reveal`);
  if (shown && before && after) {
    videoChecks.turnsWatched++;
    const change = apart(before, after);
    if (change > 4) videoChecks.sawTurnAfter++;
    // Before the reveal, every frame must still look like the frozen picture rather than the turned head.
    const worst = Math.max(0, ...seen.map((f) => apart(f, before)));
    videoChecks.closest.push(`moved ${worst.toFixed(1)} of ${change.toFixed(1)} before reveal`);
    if (worst > change * 0.35) videoChecks.leaked++;
  }
  await face(looker, [0, 0]);
  await looker.waitForTimeout(1200);
}
async function play(p: Page, n: number) {
  for (let last = ""; !stop && !(await p.locator(".result").count()); await p.waitForTimeout(150)) {
    const h = (await p.locator(".call h2").first().textContent({ timeout: 500 }).catch(() => "")) ?? "";
    if (h !== last && /Got|Caught|Missed|Safe|Locked/.test(h)) { log("phone", n, h); if (/Got|Caught|Locked|Missed|Safe/.test(h)) await shot(p, `6-${n}-${h.replace(/\W/g, "")}`); }
    last = h;
    if (await p.locator(".ring").count()) {
      if (n === 0 && !refreshed) {
        refreshed = true;
        log("phone 0 refreshes mid-turn");
        await p.reload();
        await enter(p, /Back to your match/);
        continue;
      }
      // Aim for one shared direction, so matches end quickly.
      const open = await p.evaluate(() => [0, 1, 2, 3].filter((d) => !document.querySelector(`.mark-${d}.shut`)));
      const d = open[Math.random() < 0.75 ? 0 : open.length - 1];
      const pointing = (await p.locator(".score.active b").textContent()) === "You";
      if (VIDEO && !pointing) {
        await watchFor(1 - n, p, d);
        continue;
      }
      await p.keyboard.press(KEYS[d]);
    }
  }
}
pages.push(a, b);
await shot(a, "5b-start");
await Promise.race([Promise.all([play(a, 0), play(b, 1)]), new Promise((_, no) => setTimeout(() => no(new Error("match took too long")), VIDEO ? 420000 : 240000))])
  .catch(async (e) => { stop = true; problems.push(String(e)); await shot(a, "stuck-0"); await shot(b, "stuck-1"); });
// Home must work at once, even while the payout is still going (it used to bounce back to the result).
await a.locator(".result").waitFor({ timeout: 90000 });
await a.getByRole("button", { name: "Home" }).click();
await a.waitForTimeout(8000);
if (!(await a.locator(".home").count())) problems.push("Home didn't stay on the home screen");
await b.getByText("See it on Solana").waitFor({ timeout: 90000 }).catch(() => {});
await a.waitForTimeout(3000);
const leftover = await a.evaluate(() => localStorage.getItem("4mat-match"));
if (leftover) problems.push("the finished match is still offered as unfinished");
log("Home after the match works:", !problems.some((p) => /Home|unfinished/.test(p)));
for (const [p, n] of [[b, 1]] as const) {
  await p.getByText("See it on Solana").waitFor({ timeout: 90000 }).catch(() => problems.push(`phone ${n}: no payout link`));
  log("phone", n, (await p.locator(".panel h2").textContent().catch(() => "?")), "|", (await p.locator(".haul b").textContent({ timeout: 500 }).catch(() => "")), await p.locator(".panel a").getAttribute("href", { timeout: 500 }).catch(() => ""));
  await shot(p, `7-result-${n}`);
}
const now = await sol();
log("SOL spent", now.map((n, i) => (before[i] - n) / 1e9));
if (VIDEO) { log("video", videoChecks); if (videoChecks.leaked || !videoChecks.turnsWatched || !videoChecks.sawTurnAfter) problems.push("video check failed"); }
log("video passes", passes);
if (!passes.some((x) => x.endsWith("200"))) problems.push("no video pass was issued");
log("wallet approvals", approvals, "problems", problems);
await browser.close();
process.exit(problems.length || approvals.some((x) => x !== 1) ? 1 : 0);
