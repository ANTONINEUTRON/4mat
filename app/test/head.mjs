// Drives calibration and a match using only head turns. Needs the dev server. Usage: node test/head.mjs <url> <screenshot dir>
import { chromium } from "playwright";
const [url, out] = process.argv.slice(2);
const TURN = { up: [0, 22], right: [-28, 0], down: [0, -22], left: [28, 0] };
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("console", (m) => m.type() === "error" && !/INFO:/.test(m.text()) && problems.push(m.text()));
await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => (await import("/test/fake-face.js")).stream(); });
const face = ([yaw, pitch]) => page.evaluate((p) => { window.fakeFace = p; }, { yaw, pitch });
const title = () => page.locator("h2").first().textContent({ timeout: 1000 }).catch(() => "");
await page.goto(url);
await page.getByRole("button", { name: /Single player/ }).click();
await page.getByRole("button", { name: "Turn on camera" }).click();
for (const d of ["left", "right", "up", "down"]) {
  await page.getByText(`Turn ${d}`).waitFor({ timeout: 90000 });
  await page.screenshot({ path: `${out}/head-cal-${d}.png` });
  await face(TURN[d]);
  await page.getByText("Back to the middle").waitFor({ timeout: 30000 });
  await face([0, 0]);
}
console.log("calibrated");
await page.getByRole("button", { name: "Shuffle" }).waitFor({ timeout: 30000 });
let right = 0, wrong = 0, shots = 0;
for (let m = 0; m < 4 && right + wrong < 12; m++) {
  await page.getByRole("button", { name: "Shuffle" }).click();
  await page.getByRole("button", { name: "Lock them in" }).click();
  while (!(await page.locator(".result").count())) {
    const ring = await page.locator(".ring").waitFor({ timeout: 1500 }).then(() => true, () => false);
    if (!ring) continue;
    if (await page.locator(".score.active b").textContent() === "You") { await page.keyboard.press(["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"][Math.floor(Math.random() * 4)]); await page.waitForTimeout(300); continue; }
    const open = await page.locator(".mark:not(.shut)").evaluateAll((e) => e.map((x) => Number(x.className.match(/mark-(\d)/)[1])));
    const want = open[Math.floor(Math.random() * open.length)];
    if (!shots) await page.screenshot({ path: `${out}/head-1-waiting.png` });
    await face(TURN[["up", "right", "down", "left"][want]]);
    const got = await page.locator(".looked").first().evaluate((x) => Number(x.className.match(/mark-(\d)/)[1]), null, { timeout: 12000 }).catch(() => -1);
    if (!shots++) { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/head-2-reveal.png` }); }
    got === want ? right++ : wrong++;
    console.log("turned", want, "read", got);
    await face([0, 0]);
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: "Play again" }).click();
}
console.log({ right, wrong, problems, last: await title() });
await browser.close();
