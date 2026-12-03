// Headless check: a blind autopilot must reach the rock garden without leaving the road
// (it may flip inside the garden: that part is meant to be hard).
// Run: npm test
import RAPIER from '@dimforge/rapier3d-compat';
import assert from 'node:assert/strict';
import { createSim, DT } from '../src/sim.js';

await RAPIER.init();
const sim = createSim(RAPIER, { chosen: ['bottles', 'cooler', 'box', 'surf'], strapped: ['surf'] });
const pts = sim.track.points;

// Settle: cargo must stay in the bed and the car must rest on its wheels.
for (let i = 0; i < 90; i++) sim.step();
assert.equal(sim.state.phase, 'drive');
assert.ok(sim.cargo.every((c) => !c.lost), 'cargo fell while parked');
const rest = sim.chassis.translation();
assert.ok(Math.abs(rest.y - pts[4].y) < 1.5, `car not resting on the road (dy=${(rest.y - pts[4].y).toFixed(2)})`);

let maxIdx = 0;
for (let i = 0; i < 60 * 400 && sim.state.phase === 'drive'; i++) {
  const p = sim.chassis.translation();
  const target = pts[Math.min(pts.length - 1, sim.state.pathIndex + 7)];
  const q = sim.chassis.rotation();
  const fwdYaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)); // yaw of +x
  const want = Math.atan2(-(target.z - p.z), target.x - p.x);
  let d = want - fwdYaw;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, d * 2.5));
  const throttle = sim.state.speed < 6 - Math.abs(steer) * 3 ? 1 : 0;
  sim.step({ throttle, steer, brake: false });
  maxIdx = Math.max(maxIdx, sim.state.pathIndex);
  if (i % 1200 === 0) console.log(`t=${(i * DT).toFixed(0)}s idx=${sim.state.pathIndex}/${pts.length} ${sim.state.section.id} v=${sim.state.speed.toFixed(1)} lost=${sim.cargo.filter((c) => c.lost).length}`);
}
console.log('end:', sim.state.phase, sim.state.reason, `idx=${maxIdx}`, `time=${sim.state.time.toFixed(0)}s`, sim.score());
assert.ok(maxIdx > 0.89 * pts.length, `autopilot stuck: ${sim.state.reason} at ${maxIdx}/${pts.length}`);
assert.notEqual(sim.state.reason, 'Te saliste del camino');
console.log('ok');
