# Where each file came from

Code from Jibran's older apps, run as Trillion tools. The app files are copied byte for byte; nothing in them was changed.

| File here | Copied from | Repo commit | BLAKE3 (same on both sides) |
|---|---|---|---|
| tools/grasshop-comprehension-level/comprehension.ts | /Users/brianakhtar/dev/grasshop-app/lib/utils/comprehension.ts | 2214a630da1bcfe6a55725ece78a8ee4edc88628 | 817e83ed8a62fce751e3c3c3a89fb3e9b62e377367c4b9e03fd8da9c6cd189d3 |
| tools/scorefast-find-checkout-session/stripe.ts | /Users/brianakhtar/dev/app_scorefast/libs/stripe.ts | feb8719c8808c4c065c0f0fd8cd567802d4a5b94 | 03a0305122b6245c15e3a5290d802702ede65f0dcfad9198ac2a1f8400928ddb |
| tools/local-poker/server/index.mjs | /Users/brianakhtar/dev/local-poker/server/index.mjs | a7120672a2af4f571f8f44da86cd8f049f6bec17 | 4a8357bccc8131368b53e381a01978dcfabb3a28b40336f515223388f554aa57 |
| tools/local-poker/vite.config.ts | /Users/brianakhtar/dev/local-poker/vite.config.ts | a7120672a2af4f571f8f44da86cd8f049f6bec17 | 647380d64c80e41768b83a20aaef55c514e2cd64e998bf5588ad676d24fd4356 |
| tools/local-poker/package.json | /Users/brianakhtar/dev/local-poker/package.json | a7120672a2af4f571f8f44da86cd8f049f6bec17 | 3e3f1ff0c6705a535edbec6bbbc4f929916014903872bfbf05b55cc7d5e188da |

npm packages are not copied. `pinned-files.json` pins each one the tools need, read from the app's own lockfile
(app_scorefast/package-lock.json for stripe 13.11.0; local-poker/package-lock.json for vite, ws and @vitejs/plugin-react),
at the registry address the lockfile names, checked against its sha512 and pinned by BLAKE3. The engine fetches them at the run.
`make-pinned-files.mjs` writes those pins and each card's package list, with the Workshop's own lockfile code.

Not copied: local-poker's screen (src/, index.html). The Mac's UI guard refused copying the screen's TSX into a new folder.

Added for Trillion (new files, not app code):

- `tools/*/run.mjs`, `tools/local-poker/play-one-hand.mjs`, `tools/local-poker/start-the-table.mjs`: read the input JSON on stdin, call the app's code, print JSON.
- `tools/*/tool-rows.json`: the cards.
- `package-files.json`: the cards' files again, keyed by tool id.
- `pinned-files.json`: node (copied from github.com/kngf222/try-a-plain-tool-with-a-key) and the npm packages.
- `make-pinned-files.mjs`: makes the npm pins.
