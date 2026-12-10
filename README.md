# Kid Games

Six small games for ages 8–12 that train a skill while being fun. The 3D games use three.js
and Polyfork models; the 2D games use Phaser.

```
npm install
npm run dev       # launcher with all games
npm run glider    # straight into Gravity Glider
npm run heist     # straight into Toybox Heist
npm run arena     # straight into Arena Crafter
npm test          # logic tests
npm run build     # static build in dist/
```

| Game | Status | Trains |
|------|--------|--------|
| Gravity Glider (3D) | done | reflexes, predicting 3D arcs |
| Toybox Heist (3D) | done | reading patrol patterns, timing |
| Arena Crafter (3D) | done | multitasking, positioning |
| Cyber-Dash Rhythm (2D) | next | rhythm timing, pattern spotting |
| Slime-Slingers (2D) | planned | angles, chain reactions |
| Keystroke Knight (2D) | planned | typing speed, prioritising |

Each game folder has `LEARN.md` (how it works) and `CREDITS.md` (asset licences).
The gamedev skill pack is installed project-scoped in `.claude/skills`.
