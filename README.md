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

Controls: `W/↑` throttle · `S/↓` brake/reverse · `A D / ← →` steer · `E`/`Q` gear up/down (1st soft, 2nd fast) · `Space` handbrake · `R` restart.
Graphics: `?low` disables ambient occlusion and post-processing.
Dev: `?at=0.8` starts the run at 80% of the track.

Layout: `src/track.js` and `src/sim.js` have no rendering imports (they run in Node), `src/main.js` is the three.js client.
