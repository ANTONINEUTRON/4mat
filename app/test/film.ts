// Films the demo: a solo match, then a two-player match on devnet with simulated faces and live video.
// Needs the dev server (for test/fake-face.js). node scripts/run.mjs test/film.ts <url> <output dir>
import { Transaction } from "@solana/web3.js";
import { chromium, type Page } from "playwright";
import { writeFileSync } from "node:fs";
import { fund, loadOrCreate } from "../scripts/wallets";
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const TURN: Record<string, [number, number]> = { up: [0, 22], right: [-28, 0], down: [0, -22], left: [28, 0] };
const DIRS = ["up", "right", "down", "left"], KEYS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];
const face = (p: Page, d: string | null) => p.evaluate((f) => { (window as any).fakeFace = f; }, d ? { yaw: TURN[d][0], pitch: TURN[d][1] } : { yaw: 0, pitch: 0 });
const events: { clip: string; t: number; what: string }[] = [];
const starts = new Map<Page, [string, number]>();
const mark = (p: Page, what: string) => { const [clip, t0] = starts.get(p)!; events.push({ clip, t: (Date.now() - t0) / 1000, what }); console.log(clip, ((Date.now() - t0) / 1000).toFixed(1), what); };
const pause = (p: Page, ms: number) => p.waitForTimeout(ms);
const approvals = [0, 0];

async function phone(clip: string, address: string, wallet?: 0 | 1): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, recordVideo: { dir: out, size: { width: 780, height: 1688 } } });
  const page = await ctx.newPage();
  starts.set(page, [clip, Date.now()]);
  page.on("pageerror", (e) => console.log(clip, "page error:", e.message));
  if (wallet !== undefined) {
    const key = loadOrCreate(`player${wallet}`);
    await page.exposeFunction("signForTest", (bytes: number[]) => {
      approvals[wallet]++;
      mark(page, "wallet approval");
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
  }
  await page.addInitScript({ content: `navigator.mediaDevices.getUserMedia = async () => (await import("/test/fake-face.js")).stream();` });
  await page.goto(address);
  await pause(page, 3000);
  return page;
}

async function camera(p: Page, button: string) {
  await p.getByRole("button", { name: button }).click();
  mark(p, "calibrate");
  for (const d of ["left", "right", "up", "down"]) {
    await p.getByText(`Turn ${d}`).waitFor({ timeout: 90000 });
    await pause(p, 500);
    await face(p, d);
    await p.getByText("Back to the middle").waitFor({ timeout: 30000 });
    await face(p, null);
  }
}

/** Places the tokens one at a time, so the viewer sees it, then locks them in. */
async function hide(p: Page, order: number[]) {
  await p.locator(".tray .grip").first().waitFor({ timeout: 90000 });
  mark(p, "hide");
  await pause(p, 1200);
  for (const gate of order) {
    await p.locator(".tray .grip").first().click();
    await p.locator(`[data-gate="${gate}"]`).click();
    await pause(p, 700);
  }
  await pause(p, 800);
  await p.getByRole("button", { name: "Lock them in" }).click();
  mark(p, "locked layout");
}

// Which turns end in a capture: a story with a near miss, then the win.
const CATCH = [false, true, false, false, true, true, false, true, true, true];
let turn = 0, plan: number | null = null, stop = false;
const open = (p: Page) => p.evaluate(() => [0, 1, 2, 3].filter((d) => !document.querySelector(`.mark-${d}.shut`)));

async function play(p: Page, solo: boolean, maxTurns = 99) {
  let last = "", turns = 0;
  for (; !stop && !(await p.locator(".result").count()); await p.waitForTimeout(120)) {
    const h = (await p.locator(".call h2").first().textContent({ timeout: 500 }).catch(() => "")) ?? "";
    if (h !== last && h) mark(p, `call: ${h}`);
    last = h;
    if (!(await p.locator(".ring").count())) continue;
    const pointing = (await p.locator(".score.active b").textContent().catch(() => "")) === "You";
    const dirs = await open(p);
    if (pointing) {
      const d = solo ? dirs[Math.floor(Math.random() * dirs.length)] : (plan ??= dirs[Math.floor(Math.random() * dirs.length)]);
      mark(p, `points ${DIRS[d]}`);
      await pause(p, 1100);
      await p.keyboard.press(KEYS[d]);
    } else {
      await pause(p, 300);
      let d: number;
      if (solo) d = dirs[Math.floor(Math.random() * dirs.length)];
      else {
        for (let i = 0; plan === null && i < 40; i++) await pause(p, 50);
        const hit = CATCH[turn % CATCH.length] && plan !== null && dirs.includes(plan);
        d = hit ? plan! : dirs.filter((x) => x !== plan)[0] ?? dirs[0];
      }
      await pause(p, 900);
      mark(p, `looks ${DIRS[d]}`);
      await face(p, DIRS[d]);
      await p.locator(".ring").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
      await pause(p, 2600);
      await face(p, null);
      if (!solo) { turn++; plan = null; }
    }
    await p.locator(".ring").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
    if (++turns >= maxTurns) return;
  }
}

// Closing a context that holds a live video call can be slow; the recording is only complete once it closes.
// Leave the page first so the camera and live video stop, then wait for the recording to be written.
const finish = async (p: Page) => {
  const path = await p.video()?.path();
  await p.goto("about:blank", { timeout: 15000 }).catch(() => {});
  const done = await Promise.race([p.context().close().then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 180000))]);
  if (!done) console.log("WARNING: recording may be incomplete", path);
  return path;
};
const save = () => writeFileSync(`${out}/film.json`, JSON.stringify({ clips, events, approvals, receipt }, null, 1));
const clips: Record<string, string | undefined> = {};
let receipt: string | null = null;

// 1. Solo: home, camera calibration, hiding, a few turns.
{
  const s = await phone("solo", url);
  mark(s, "home");
  await pause(s, 2500);
  await s.getByRole("button", { name: /Single player/ }).click();
  await pause(s, 1500);
  await camera(s, "Turn on camera");
  await hide(s, [0, 1, 2, 3]);
  mark(s, "playing");
  await play(s, true, 4);
  await pause(s, 2500);
  clips.solo = await finish(s);
}

// 2. PvP on devnet.
const keys = [loadOrCreate("player0"), loadOrCreate("player1")];
for (const k of keys) await fund(k);
const a = await phone("pvp-a", url, 0);
mark(a, "home");
await pause(a, 1500);
await a.getByRole("button", { name: /PvP/ }).click();
await camera(a, "Turn on camera and share video");
await a.getByRole("button", { name: "Test Wallet" }).click();
mark(a, "stake screen");
await pause(a, 1500);
// Raise the top slot from $5 to $10: a $16 stake.
for (let i = 0; i < 5; i++) { await a.getByRole("button", { name: "More in slot 1" }).click(); await pause(a, 300); }
mark(a, "chose values");
await pause(a, 2000);
await a.getByRole("button", { name: "Stake and invite" }).click();
await a.getByText("Waiting for a rival").waitFor({ timeout: 60000 });
mark(a, "invite");
await pause(a, 2000);
const link = url.replace(/\/$/, "") + "/#m=" + (await a.evaluate(() => JSON.parse(localStorage.getItem("4mat-match")!).id));
const b = await phone("pvp-b", link, 1);
mark(b, "challenged");
await pause(b, 1500);
await b.getByRole("button", { name: /Accept/ }).click();
await camera(b, "Turn on camera and share video");
await b.getByRole("button", { name: "Test Wallet" }).click();
mark(b, "stake screen");
await pause(b, 1500);
// Same $16, split their own way: $4/$4/$4/$4 becomes $1/$4/$4/$7.
for (let i = 0; i < 3; i++) { await b.getByRole("button", { name: "Less in slot 1" }).click(); await pause(b, 300); }
for (let i = 0; i < 3; i++) { await b.getByRole("button", { name: "More in slot 4" }).click(); await pause(b, 300); }
mark(b, "chose values");
await pause(b, 2000);
await b.getByRole("button", { name: "Stake and join" }).click();
await Promise.all([hide(a, [0, 1, 2, 3]), hide(b, [2, 0, 3, 1])]);
mark(a, "playing"); mark(b, "playing");
await Promise.race([Promise.all([play(a, false), play(b, false)]), new Promise((r) => setTimeout(r, 480000))]);
stop = true;
for (const p of [a, b]) mark(p, "result");
for (const p of [a, b]) {
  await p.getByText("See it on Solana").waitFor({ timeout: 120000 }).catch(() => console.log("no payout link"));
  mark(p, "paid");
  receipt ??= await p.locator(".panel a").getAttribute("href").catch(() => null);
}
await pause(a, 4000);
clips.a = await a.video()?.path();
clips.b = await b.video()?.path();
save();
await finish(a);
await finish(b);

// 3. The payout on Solana Explorer.
if (receipt) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2, recordVideo: { dir: out, size: { width: 1920, height: 1080 } } });
  const e = await ctx.newPage();
  starts.set(e, ["explorer", Date.now()]);
  await e.goto(receipt);
  await e.waitForTimeout(9000);
  mark(e, "loaded");
  for (let i = 0; i < 12; i++) { await e.mouse.wheel(0, 120); await e.waitForTimeout(250); }
  await e.waitForTimeout(4000);
  clips.explorer = await finish(e);
}
save();
console.log("approvals", approvals, "receipt", receipt);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 20000))]);
process.exit(0);
