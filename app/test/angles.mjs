// Prints tracker readings over a range of head angles, to tune src/camera/pose.ts. Needs the dev server.
import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => (await import("/test/fake-face.js")).stream(); });
await page.goto(process.argv[2]);
console.log(await page.evaluate(async () => {
  const { HeadTracker } = await import("/src/camera/headTracker.ts");
  const t = new HeadTracker(); await t.start();
  let last = null; t.onPose((p) => (last = p));
  const rows = [];
  for (const [yaw, pitch] of [[0,0],[15,0],[28,0],[40,0],[-15,0],[-28,0],[-40,0],[0,10],[0,16],[0,22],[0,30],[0,-10],[0,-16],[0,-22],[0,-30],[20,10],[20,-10]]) {
    window.fakeFace = { yaw, pitch }; await new Promise((r) => setTimeout(r, 2500));
    rows.push(`yaw ${yaw} pitch ${pitch}: ${last ? `x ${last.x.toFixed(3)} y ${last.y.toFixed(3)}` : "no face"}`);
  }
  return rows.join("\n");
}));
await browser.close();
