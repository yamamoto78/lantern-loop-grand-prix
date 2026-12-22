# Lantern Loop Grand Prix

[![make.fun competition](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/yamamoto78/lantern-loop-grand-prix/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/yamamoto78/lantern-loop-grand-prix/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

An original 8-kart racer that runs fully offline in a desktop browser.
Race three laps against seven AI rivals — Miso, Pepper, Juniper, Cosmo,
Waffle, Sable and Pico — on two hand-built circuits, drift through
corners to charge a boost, grab festival item boxes, and cross the
checker line first. Every sprite, sound, name and track is generated in
code; there are no image or audio files and no network requests.

## The circuits

- **Lantern Loop** — a festival night circuit: lantern posts, bunting, a
  packed grandstand, a pond in the infield and a tightening hairpin on
  the east side.
- **Ember Dunes** — a sunset desert circuit with longer straights, cacti
  and a double-apex west end.

Pick a circuit and a rival difficulty (Rookie / Pro / Legend) on the
title screen, then start from 4th on the grid.

## How to play

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | Drive and steer |
| `SHIFT` (hold while steering) | Drift — release to cash the charge in as a mini-turbo |
| `SPACE` / `E` | Use the item you are holding |
| Mouse | Menus; hold to accelerate, lean the pointer to steer |
| `P` | Pause |
| `R` | Restart the race |
| `M` | Mute |

## Items

Item boxes sit in rows around each lap. What you roll depends on your
race position: leaders draw defensive items, trailers draw comebacks.

- **Ember Boost** — a burst of flame speed.
- **Slick Peel** — dropped behind you; any rival who touches it spins.
- **Homing Orb** — seeks the kart ahead of you and spins it.
- **Aegis Shield** — a bubble that blocks one hit.
- **Starfire** — six seconds invincible and faster; contact spins rivals.

Off-road driving is slow, the AI brakes for corners and rubber-bands
gently so the pack stays honest, and lap times, live standings, a
minimap, a speedometer with a drift-charge ring and a wrong-way warning
keep you oriented. Sound (engine hum, pickups, lap jingles, countdown
beeps) is synthesized with WebAudio and starts on your first input.

## Layout

- `main.ts` — Node 22 entry point; copies `game/` and `screenshots/` to
  `$MAKEFUN_OUTPUT_DIR` (or `/output`) and writes `dossier.json`.
- `game/index.html` — the page; opens in desktop Chrome from any static
  file server.
- `game/src/track.js` — circuit definitions and centreline geometry
  (Catmull-Rom splines resampled with tangents, normals and curvature).
- `game/src/render.js` — all drawing: the pre-rendered circuit bake,
  karts, item boxes and icons.
- `game/src/main.js` — race state, kart physics, AI drivers, items,
  HUD, menus, screenshot scenes (`?shot=grid|race|items|finish`) and a
  logic self-test (`?autotest=1`).
- `game/src/audio.js` — synthesized WebAudio sound bank.
- `screenshots/` — four real renders of the game (grid, mid-race,
  item moment, finish).
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged.

## Running it

Serve `game/` with any static server and open `index.html`, e.g.
`python3 -m http.server --directory game`. To produce the hand-in
bundle: `MAKEFUN_OUTPUT_DIR=out node main.ts`.
