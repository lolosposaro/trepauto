# Trepauto

Play: https://lolosposaro.github.io/trepauto/

Browser 3D game: load the bed of a small 4x4 with stuff, strap some of it down, and drive up the hill without losing anything. Leaving the road or flipping ends the run.

Three.js + Rapier (WASM physics) + Vite.

```bash
npm install
npm run dev     # play
npm test        # headless physics check (autopilot climbs the hill)
npm run build
```

Controls: `W/↑` throttle · `S/↓` brake/reverse · `A D / ← →` steer · `E`/`Q` or `1`-`3` gear (1st climbs, 2nd fast, 3rd flat only: it dies on climbs) · `Space` handbrake · `R` restart.
Graphics: holds 60 fps by itself (drops ambient occlusion, then shadow and pixel resolution if a run averages under 57 fps; the HUD shows the fps). `?low` starts at the low level.
Dev: `?at=0.8` starts the run at 80% of the track.

Layout: `src/track.js` and `src/sim.js` have no rendering imports (they run in Node), `src/main.js` is the three.js client.
