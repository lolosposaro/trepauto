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

// Final wall: 1st gear climbs it, 3rd gear dies on it (it lugs below its `lug` speed).
const wallStart = pts.findIndex((p) => p.section.id === 'wall');
assert.ok(wallStart > 0, 'track has no final wall');
function climb(gear) {
  const s = createSim(RAPIER, { startIndex: wallStart - 10 });
  for (let i = 0; i < 90; i++) s.step();
  for (let i = 0; i < 60 * 30 && s.state.phase === 'drive'; i++) {
    const p = s.chassis.translation(), target = pts[Math.min(pts.length - 1, s.state.pathIndex + 7)], q = s.chassis.rotation();
    let d = Math.atan2(-(target.z - p.z), target.x - p.x) - Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
    d = Math.atan2(Math.sin(d), Math.cos(d));
    s.step({ throttle: 1, steer: Math.max(-1, Math.min(1, d * 2.5)), brake: false, gear });
  }
  const out = { phase: s.state.phase, gained: s.state.pathIndex - wallStart };
  s.free();
  return out;
}
const first = climb(1), third = climb(3);
console.log('wall: 1st', first, '3rd', third);
assert.equal(first.phase, 'won', '1st gear should climb the final wall');
assert.ok(third.phase !== 'won' && third.gained < 30, '3rd gear should not climb the final wall');
console.log('wall ok');

// El Camino: loads the same cargo, rests on its wheels, keeps it in the bed while parked, and bounces more than the Samurai.
function shake(vehicle) {
  const s = createSim(RAPIER, { vehicle, chosen: ['bottles', 'cooler', 'box', 'surf'], strapped: ['surf'], startIndex: Math.floor(0.82 * pts.length) });
  for (let i = 0; i < 90; i++) s.step();
  const parkedOk = s.state.phase === 'drive' && s.cargo.every((c) => !c.lost);
  let sum = 0;
  for (let i = 0; i < 60 * 15 && s.state.phase === 'drive'; i++) {
    const p = s.chassis.translation(), target = pts[Math.min(pts.length - 1, s.state.pathIndex + 7)], q = s.chassis.rotation();
    let d = Math.atan2(-(target.z - p.z), target.x - p.x) - Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
    d = Math.atan2(Math.sin(d), Math.cos(d));
    s.step({ throttle: s.state.speed < 4 ? 1 : 0, steer: Math.max(-1, Math.min(1, d * 2.5)), brake: false, gear: 1 });
    const av = s.chassis.angvel();
    sum += Math.hypot(av.x, av.z);
  }
  s.free();
  return { parkedOk, shake: sum };
}
const sam = shake('samurai'), cam = shake('camino');
console.log('shake samurai', sam.shake.toFixed(0), 'camino', cam.shake.toFixed(0));
assert.ok(cam.parkedOk, 'El Camino lost cargo while parked');
assert.ok(cam.shake > sam.shake * 1.2, 'El Camino should bounce more than the Samurai on rocks');
console.log('camino ok');
