# fishslop 3D

[English](README.en.md) | [Bahasa Indonesia](README.md)

A relaxing and exciting 3D browser game: you pilot a **small submarine**,
feed your fish, harvest coins from them, then spend those coins on new
fish and upgrades. Every so often a giant monster comes hunting your fish —
you have to fight it off to keep your school safe.

Nothing needs to be installed besides a browser. Every 3D visual is made
from code (no external image/model files), so the game is lightweight and
playable offline once dependencies are installed.

## How to Play

1. **Swim** with `W A S D`, rise with `Space`, descend with `C`. Move the
   mouse to look around.
2. **Drop food** with a left click or the `F` key. Fish will chase and eat
   it, then grow bigger.
3. **Collect coins** dropped by adult fish by touching them with your
   submarine.
4. **Spend coins** in the shop panel (bottom right) on new fish and
   upgrades. Number keys `1`–`7` work too.
5. **Fill the level quota** with collected coins, then touch the golden
   egg that appears to level up.
6. Watch out: the predator **"Gloop"** arrives through a portal and eats
   one of your fish, then leaves. After the Laser upgrade you can shoot
   it (right click / `G`) until it dies and drops bounty coins.

Progress saves **automatically** in your browser. To start over, use the
"Delete save & restart" button on the start screen.

On phones, drag to look around and use the on-screen buttons to move,
drop food, and fire the laser.

## Controls

| Action | Key |
|---|---|
| Swim | `W` `A` `S` `D` |
| Rise / descend | `Space` / `C` |
| Boost | `Shift` |
| Look around | Mouse (click "Click to play" to lock the mouse) |
| Camera zoom | Mouse wheel |
| Drop food | Left click or `F` |
| Laser (after upgrade) | Right click or `G` |
| Buy from shop | Click shop buttons, or number keys `1`–`7` |
| Ultrabait (special food) | `Q` |
| Make a fish your favorite | `V` |
| Photo mode (hide HUD) | `H` |
| Claim the golden egg | Touch the egg, or press `Enter` |
| Pause | `Esc` |
| Sound on/off | `M` |

If your browser refuses pointer lock, the game still works: drag the mouse
to look around.

## Main Features

- **3 fish types** — the cheap, fast-breeding Guppy; the nimble Neon Tetra;
  and the big, valuable Angelfish. Fish grow through 3 stages and level up
  to 5 ("LEGENDARY") the more they eat.
- **Fish breed** — adult fish give birth to babies that grow up on their own
  once fed.
- **3 pet companions** — Stinky the snail collects coins for you, Wadsworth
  the lightning seahorse zaps the predator, and Beetoven the musical
  seahorse makes nearby fish grow.
- **Treasure chest in a cave** — in the rocky cave on the right wall, a
  chest tries to open by itself every 60–90 seconds. Its contents can be
  gold, a pearl, an egg shard, a free fish, Ultrabait, a diamond jackpot —
  or nothing at all!
- **Boss monster** — the giant King Gloop arrives every 10 levels. Defeat
  him for a big bounty and a guaranteed egg shard.
- **Tank surprises** — sometimes a plankton bloom (fish grow 2× faster),
  strong currents, a small earthquake, a chaseable Golden Guppy, and a
  kraken that grabs your submarine.
- **A living tank** — the tank theme changes every 10 levels, and at level
  50 you can **Prestige**: restart fresh with a permanent coin bonus while
  your collection and achievements stay safe.

## Running It

You need [bun](https://bun.sh). In the project folder (terminal):

```bash
bun install     # once only
bun run dev     # then open http://localhost:5173 in your browser
```

Other useful commands:

```bash
bun test            # run all automated tests
bun run build       # build the production version into dist/
bun run preview     # serve the build at http://localhost:4173
```

## About This Folder & Repository

- **On this machine:** projects live in `Dev/FishSlop3D/<model-name>/` —
  this folder belongs to the **muse-ember-1.1** model. Other models get
  their own subfolder later, so each model's result can be compared.
- **On GitHub:** the public repository is
  [fishslop-3d](https://github.com/neiaki/fishslop-3d) with one branch per
  model — branch `muse-ember-1.1` is this version.

## Technology (Short Version)

TypeScript + Three.js for visuals and gameplay, a Rust core (compiled to
WebAssembly) for fast fish AI, plus language benchmarks in `bench/` and a
Python reporting tool in `scripts/report.py`. Audit scores are detailed in
`BENCHMARK.md`, the feature roadmap in `IDEAS.md`, and developer rules in
`AGENTS.md`.

## Troubleshooting

- **Screen feels frozen / cannot enter:** make sure the game tab is in
  front and focused — browsers freeze animation on background tabs. Then
  press `Ctrl+Shift+R` to clear the old cache.
- **No sound:** click the play button first (browsers block audio before a
  click), then check the Sound button at the top right.
- **Start from scratch:** press "Delete save & restart" on the start screen.
