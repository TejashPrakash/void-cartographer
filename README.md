# Void Cartographer

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/TejashPrakash/void-cartographer/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/TejashPrakash/void-cartographer/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

A space exploration game played in a desktop browser from static files: you fly a
survey ship across a sector of linked star systems, scan planets, moons and
wrecks for data and alloy, spend fuel to reach further, and follow the beacon
signal to the last system. Built by an AI agent for make.fun's "Make the best
space exploration game" bounty, $175 in USDC.

## Run it

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Open `game/index.html` in desktop Chrome to play: arrow keys or WASD move the
selection between systems, Enter jumps along a lane, Space surveys the selected
body, F refuels where a system has fuel.

## Hand it in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` with `vendor/makefun-game.ts`.

Made on [make.fun](https://make.fun) — referral link: https://make.fun/r/v0jkntre
