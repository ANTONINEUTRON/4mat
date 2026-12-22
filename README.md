# 4mat

A one-on-one bluffing game on Solana, inspired by Acchi Muite Hoi. Hide four tokens, one per direction. One player points, the other looks away. Look where they point and they take what you hid there. First to two tokens wins.

## Status

- **Single player:** playable, with head tracking or swiping. Not yet tried on a real phone.
- **PvP on Solana devnet:** playable in the browser with test tokens. One wallet approval per match. Each player chooses what to risk in each direction ($1 or more each, up to $40 in all). The rival stakes the same total, split their own way. Solo practice uses $5, $3, $2 and $1.
- **Live video:** the Pointer sees the Looker through LiveKit. The Looker's phone freezes its picture when the countdown starts and sends the recorded turn only after the reveal. Without video, a 3D head stands in.
- Live at https://4mat-game.web.app
- The program has not been audited. Devnet only.

## Run it

```
cd app
npm install
npm run dev
```

PvP needs a Solana wallet set to devnet with about 0.05 devnet SOL (free at faucet.solana.com). The game hands out the test tokens itself. Phone cameras only work over https.

## How it works

| Part | Where |
|---|---|
| Stakes, result and payout | Solana program `D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3` (`programs/fourmat`) |
| Hidden layouts and moves | One private account per player in MagicBlock's private rollup, wiped before it returns to Solana |
| Who points first | MagicBlock VRF |
| No wallet prompts during play | MagicBlock session keys, limited to this game and two hours |
| Live video | `app/src/video`; passes come from `app/functions/pass.js`, only for the two session keys named in the match |
| Everything the app sends | `app/src/chain/client.ts`, driven by `app/src/chain/engine.ts` |

Rules exist twice, in `programs/fourmat/src/rules.rs` and `app/src/engine/rules.ts`. Both are tested against `shared/rules-cases.json`.

A move's contents are hidden in the rollup but its signature is visible, so every secret instruction ends in random bytes. Without them, the four possible moves could be checked against the signature. Keep this in any new client.

## Test

From `app`:

| Command | Checks |
|---|---|
| `npm test` | Rules and head-turn reading |
| `node test/play.mjs <url> <screenshot dir>` | A solo match in Chrome |
| `node test/head.mjs <url> <screenshot dir>` | Calibration and matches by head turns, using a rendered face |
| `node test/angles.mjs <url>` | Raw tracker readings, for tuning `src/camera/pose.ts` |
| `node scripts/run.mjs test/pvp.ts <url> <screenshot dir> [cancel]` | Two browsers play each other on devnet, with a refresh mid-match |
| `node scripts/run.mjs test/pvp.ts http://localhost:5173 <screenshot dir> video` | The same with live video and rendered faces, checking no head turn shows before the reveal (dev server only) |
| `node scripts/run.mjs scripts/devnet-match.ts` | A devnet match while an opponent and a stranger try to read the hidden moves |

From Windows, the program builds and tests inside WSL:

```
wsl -e bash scripts/build-program.sh test    # rules
wsl -e bash scripts/build-program.sh build   # program and interface files
wsl -e bash scripts/build-program.sh svm     # whole matches, cheating and timeouts, in-process
```

## Deploy (devnet)

From `app`: `node scripts/run.mjs scripts/deploy.ts`, then `scripts/setup.ts` the first time. Keys are read from `~/4mat-keys` in WSL and must never be committed. Devnet only accepts programs built for bytecode version 3, which the build script handles.

## Publish the app

From `app`:

```
npm run build
firebase deploy --only functions:fourmat,hosting:4mat-game --project formation-cbf24
```

Always name `functions:fourmat` and `hosting:4mat-game`: the project also runs other sites and functions.

Live video reads `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from `app/.env.local` on the dev server, and from Google Secret Manager once published. Never prefix them with `VITE_`, which would put them in the public app.

## Credits

- `app/test/canonical_face_model.obj`: from [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0
- Parts of the private rollup sign-in and delegation flow follow MagicBlock's [Rock Paper Scissors example](https://github.com/magicblock-labs/magicblock-engine-examples), MIT
