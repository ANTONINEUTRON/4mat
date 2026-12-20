// Plays a full solo match in Chrome at phone size. Usage: node test/play.mjs <url> <screenshot dir> [fake camera file]
import { chromium } from "playwright";
const [url, out, cam] = process.argv.slice(2);
const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"];
if (cam) args.push(`--use-file-for-fake-video-capture=${cam}`);
const browser = await chromium.launch({ channel: "chrome", headless: true, args });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const problems = [];
page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
await page.goto(url);
await page.waitForTimeout(3500);
await shot(cam ? "cam-0" : "1-home");
await page.getByRole("button", { name: /Single player/ }).click();
if (cam) {
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await page.getByText("Turn left").waitFor({ timeout: 60000 }).catch(() => problems.push("never got past 'look straight'"));
  await page.waitForTimeout(400);
  await shot("cam-1-calibrate");
} else {
  await shot("2-setup");
  await page.getByRole("button", { name: "Play by swiping" }).click();
  await page.waitForTimeout(800);
  // place one by tapping, one by dragging, then shuffle the rest
  await page.locator(".tray .grip").first().click();
  await page.locator('[data-gate="0"]').click();
  const a = await page.locator(".tray .grip").first().boundingBox(), b = await page.locator('[data-gate="1"]').boundingBox();
  await page.mouse.move(a.x + 30, a.y + 30); await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + 40, { steps: 8 }); await page.mouse.up();
  console.log("placed", await page.locator(".slot .coin").count());
  await shot("3-hide");
  await page.getByRole("button", { name: "Shuffle" }).click();
  await page.getByRole("button", { name: "Lock them in" }).click();
  const seen = new Set();
  let n = 0;
  while (!(await page.locator(".result").count()) && n++ < 15) {
    const role = (await page.locator(".call h2").first().textContent({ timeout: 8000 }).catch(() => "")) ?? "";
    if (role.startsWith("You") && !seen.has(role)) { seen.add(role); await page.waitForTimeout(500); await shot(`4-${role.replaceAll(" ", "-")}`); }
    await page.locator(".ring").waitFor({ timeout: 15000 });
    if (n === 1) { await page.waitForTimeout(1900); await shot("5-count"); }
    const keys = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];
    for (const k of keys.sort(() => Math.random() - 0.5)) { if (await page.locator(".ring").count()) await page.keyboard.press(k); }
    await page.waitForTimeout(900); // the reveal holds for 2s
    const r = await page.locator(".call h2").first().textContent().catch(() => "");
    console.log(n, role, "->", r);
    if (r && !seen.has(r)) { seen.add(r); await shot(`6-${r.replace(/\W/g, "")}`); }
    await page.waitForFunction(() => document.querySelector(".result, .ring") || /^You (point|look)/.test(document.querySelector(".call h2")?.textContent ?? ""), null, { timeout: 8000 });
  }
  await page.waitForTimeout(400);
  await shot("7-result");
  console.log("result:", await page.locator(".panel h2").textContent());
}
console.log("problems:", problems);
await browser.close();
