# Gravity Glider: how it works

A hover-board run down a square tube of floating sky-ruins. Each of the four sides is a
platform you can ride. Flip gravity to jump to another side and dodge walls, gaps and rocks.

**Skills it trains:** quick hand-eye reactions, predicting a 3D arc (where will I land?), and
split-second choices (which side is safe?).

## Controls

| Key | Action |
|-----|--------|
| ← → / A D | steer |
| Space / W / ↑ | flip to the opposite side |
| Q / E | flip to the wall on your left / right |
| ↓ / S | spin trick while in the air (+100 per 360) |
| P / Esc | pause · M mute |

Touch: hold the left or right half to steer, swipe up to flip across, swipe left or right to
flip to a wall, swipe down to spin.

## Read the code in this order

1. **`src/frame.js`**: the whole game is a 2D square seen end-on. Each side has an `up` and a
   `right` vector. Riding the ceiling is just riding the floor with different vectors.
2. **`src/player.js`**: forward distance `d` and cross-section position `p` are kept apart.
   A flip points gravity at another side and adds a hop, then plain physics
   (`v += g·dt; p += v·dt`) carries you across. Flips to a wall get a bigger hop so you arc
   up the wall instead of sliding into the corner.
3. **`src/track.js`**: a seeded generator builds 24 m segments with gaps, obstacles, pads and
   rings. The first 13 segments are a scripted tutorial. Difficulty rises with distance.
4. **`src/world.js`**: each segment gets four "surface frames", groups rotated 0/90/180/270°.
   Inside a frame everything is placed as if it were on the floor.
5. **`src/main.js`**: the loop, input, collisions, scoring, camera and UI.

## Game-feel tricks used (from the `game-feel` skill)

- **Camera roll** follows gravity with a slight lag, so a flip feels like the world turning.
- **Hit-stop**: the game freezes for 0.09 s on a crash so the hit lands.
- **Trauma shake**: crashes add trauma and the shake is trauma², so small bumps stay small.
- **FOV kick + speed lines + green vignette** when boosting.
- **Rising chimes**: ring sounds climb a pentatonic scale as your combo grows.
- **Landing shadow**: a blob shadow on the side you're falling toward shows where you'll land.

## Fairness rules (checked by `npm test`)

- Every segment keeps at least two sides with no gap and no full-width wall.
- No obstacle row blocks all three lanes.
- Rings never sit inside an obstacle.

## Things to try changing

- `stats` in `src/boards.js`: make a board with huge gravity and tiny steering.
- `gapChance` in `src/track.js`: more gaps = more flipping.
- `HALF` in `src/frame.js`: a wider tube means longer flights.
