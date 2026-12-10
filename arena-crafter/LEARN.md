# Arena Crafter: how it works

A foam-dart arena. Robots pour in through four gates in 10 waves. Fight them with your
blaster and, at the same time, build walls, bounce pads and turrets to control the fight.

**Skills it trains:** multitasking (aim + move + build), positioning, and changing plans fast
(the bots react to what you build).

## Controls

| Input | Action |
|-------|--------|
| W A S D | move |
| Mouse | aim · hold left-click to fire |
| Space | dash (can't be hit while dashing) |
| 1 / 2 / 3 or wheel | pick wall / bounce pad / turret |
| Right-click | build on the highlighted cell (hold and drag to paint walls) |
| R | turn the bounce pad's arrow |
| F | recycle the piece under the cursor (half the foam back) |
| Enter | skip the build break · P pause · M mute |

## Pieces

| Piece | Foam | What it does |
|-------|------|--------------|
| Wall | 20 | Blocks bots and their foam balls. Your own darts fly through. Gets chewed down. |
| Bounce pad | 25 | Launches anyone who steps on it 10 m in the arrow's direction. Bots land stunned. |
| Turret | 45 | Shoots the nearest bot it can see (14 m). Max 4. |

Foam refills over time (twice as fast between waves) and popped bots drop more.

## Read the code in this order

1. **`src/grid.js`**: the arena is a 24×24 grid. One Dijkstra search from the player builds a
   **flow field**, so every bot just walks "downhill". Two fields: *hard* (walls block) and
   *soft* (walls cost extra), which is how tanks smash through and how bots get you if you
   wall yourself in completely.
2. **`src/bots.js`**: three tiny behaviours (rusher, blaster, tank) and the wave list.
3. **`src/main.js`**: input, building rules, projectiles (drawn with `InstancedMesh`, so
   hundreds of darts cost one draw call), turrets, pickups, camera and HUD.

All path-finding, line-of-sight and bot rules are covered by `test/arena.test.js`.

## Things to try changing

- `PIECES` costs in `src/main.js`: cheap turrets make a very different game.
- `waveList()` in `src/bots.js`: design your own waves.
- `BOT_TYPES`: give blasters more range than turrets and see how your building changes.
