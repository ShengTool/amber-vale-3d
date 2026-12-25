# Amber Vale 3D

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/ShengTool/amber-vale-3d/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/ShengTool/amber-vale-3d/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

A small open-world errand game in the browser: you are the courier of a
low-poly valley — Emberwick Village, a bending river with a plank bridge, an
old water mill, a moss shrine, standing stones, a watchtower, barley farm,
ferryman's dock, waterfall, herbalist's camp and the Amber Lighthouse on the
sea. Five errands carry you across the whole map on foot or by horse cart.

Hand-written WebGL1 engine, no libraries, no network requests. Flat-shaded
terrain with a seeded heightfield, patchwork fields with hedgerows, a bell
tower and bunting over Emberwick, gradient sky with a warm horizon, distant
snow peaks, shadow mapping, a misty waterfall, lamp glow, a sweeping
lighthouse beam, stars and fireflies after dark.

## Play

Open `game/index.html` in a desktop browser (or serve the folder with any
static server). No build step.

- **WASD / arrows** move, **Shift** run, **drag mouse** to look, **wheel** zoom
- **E** talk to neighbours / ride the horse cart
- **M** courier's map with your dashed route, **N** day–night
- Click the ground to set a route marker; follow the ◆ errand marker
- Gather 3 moonherb sprigs on errand two; 12 amber shards hide around the valley

## Layout

- `game/index.html` — page and parchment HUD
- `game/src/gl-engine.js` — WebGL renderer, mat4 helpers, mesh builder
- `game/src/valley-world.js` — terrain, river, roads, landmarks, figures
- `game/src/game.js` — quests, NPCs, cart, maps, day/night, main loop
- `main.ts` + `vendor/makefun-game.ts` — make.fun hand-in (writes `/output`)
- `screenshots/` — real renders of the game

MIT licensed. Original world, names and art; built for the make.fun
"best open world game" bounty.
