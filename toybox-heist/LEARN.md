# Toybox Heist: how it works

You're a 20 cm action figure. Your toys were confiscated and scattered around a giant bedroom.
Sneak past the robot vacuums, the cat and the drone, grab every toy, and bring them back to the
toybox.

**Skills it trains:** reading movement patterns, waiting for the right moment, and using space
(cover, height, shadows) to stay out of sight.

## Controls

| Key | Action |
|-----|--------|
| W A S D | move (relative to the camera) |
| Shift | run (fast but **noisy**: guards come to look) |
| C / Ctrl | sneak (slow; guards only spot you at 60% of their range) |
| Space | jump |
| E | suction-cup grapple onto the highlighted furniture top |
| Q | throw a wind-up decoy (guards go check the noise) |
| mouse drag / ← → | turn the camera · wheel zooms |
| P / Esc | pause · M mute |

## The rules of being seen

- **Vision cones** are drawn on the floor. The bright inner part is how far they see you while
  sneaking; the faint outer part is their full range. Cones stop at furniture.
- Cone colour = guard state: yellow patrolling, orange investigating, red **spotted you**.
- Being spotted fills the eye meter. Full meter = caught: you go back to the toybox but **keep
  your toys**. Fewer catches = more stars.
- **Under furniture** (desk, chairs) you're hidden unless a guard is right next to you.
- Robot vacuums can't see up onto furniture. The cat can see onto low things. The drone sees
  everything inside its searchlight circle.

## Read the code in this order

1. **`src/levels.js`**: the room layout and the three nights, as plain data.
2. **`src/guards.js`**: each guard is a small **state machine** (patrol → look → investigate →
   alert, plus sleep for the cat). `sees()` is the vision test: distance, cone angle, height,
   then a line-of-sight ray. Unit-tested in `test/heist.test.js`.
3. **`src/room.js`**: collision uses **rays against the real furniture meshes**: down for
   ground height, up for "am I under something?", eye-to-chest for line of sight.
4. **`src/hero.js`**: a character controller: accelerate toward input, push out of furniture
   with 8 short rays, step up low ledges (the rug, books), gravity and jumping, grapple arc.
5. **`src/main.js`**: the loop, camera, cones, decoys, noise rings, toys and UI.

## Game-design ideas used (from the skill pack)

- **Readable AI**: every state has its own look and sound ("!", "?", "Zzz", cone colour).
- **Adaptive music**: the bass line plays all the time; hi-hats fade in as the eye meter fills.
- **Forgiving failure**: getting caught costs time and stars, never your progress.
- **Visible noise**: running and decoys draw a ring that shows how far the sound carries.

## Things to try changing

- `TYPES` in `src/guards.js`: give robots a wider cone or longer range.
- Add a 4th night in `src/levels.js`: just more data.
- `SPEEDS` in `src/hero.js`: a faster sprint makes the game easier but noisier.
