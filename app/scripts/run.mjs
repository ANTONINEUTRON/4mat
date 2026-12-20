// Runs a TypeScript script against the app's own code: node scripts/run.mjs scripts/deploy.ts
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
const [entry, ...args] = process.argv.slice(2);
const outfile = `node_modules/.cache/4mat/${entry.replace(/\W/g, "_")}.mjs`;
await build({ entryPoints: [entry], outfile, bundle: true, platform: "node", external: ["playwright"], format: "esm", logLevel: "error",
  banner: { js: "import { createRequire } from \"node:module\"; const require = createRequire(import.meta.url);" } });
process.exit(spawnSync(process.execPath, [outfile, ...args], { stdio: "inherit" }).status ?? 1);
