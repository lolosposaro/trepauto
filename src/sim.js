// Physics simulation: Rapier only, no rendering. Runs in the browser and in Node (tests / future server).
import { buildTrack, buildTerrain, buildRocks, buildRoad, nearest, rng } from './track.js';
import { ITEMS } from './items.js';

export const DT = 1 / 60;
const g = (member, filter = 0xffff) => ((member << 16) | filter) >>> 0;
const GROUP_TERRAIN = g(0x1);
const GROUP_CAR = g(0x2);
const GROUP_CARGO = g(0x4);
const RAY_GROUPS = g(0xffff, 0x1); // wheel rays only see terrain and rocks

// Vehicles. Local frame: +x forward, +y up, z = axle, bed floor at y=0.
// parts = chassis colliders [hx, hy, hz, x, y, z, density] in meters; bed = cargo area used by the auto-pack.

// Suzuki Samurai-style pickup. Bed is the rear 1.28 m.
// The body is modelled at Samurai proportions and then scaled: shorter and wider = boxier.
const SX = 0.92, SZ = 1.16;
const scaled = ([hx, hy, hz, x, y, z, d]) => [hx * SX, hy, hz * SZ, x * SX, y, z * SZ, d];
export const CAR = {
  id: 'samurai',
  scale: { x: SX, z: SZ },
  floorTop: 0,
  bed: { x0: -1.7 * SX, x1: -0.45 * SX, z: 0.66 * SZ },
  wheels: [
    { x: 1.0 * SX, z: 0.64 * SZ, front: true },
    { x: 1.0 * SX, z: -0.64 * SZ, front: true },
    { x: -1.03 * SX, z: 0.64 * SZ, front: false },
    { x: -1.03 * SX, z: -0.64 * SZ, front: false },
  ],
  wheelRadius: 0.36,
  restLength: 0.75, // lifted: long, soft springs
  susp: { stiffness: 11, compression: 0.9, relaxation: 1.1, travel: 0.55 }, // low damping = wobbly, boat-like
  steer: { max: 0.48, rate: 2.2 }, // slow, lazy steering (understeer)
  connectY: -0.12,
  wheelCenterY: -0.5, // visual only: wheel arch height (wheels hang lower: lifted look)
  power: 1,
  parts: [
    [1.72, 0.11, 0.72, 0, -0.11, 0, 800], // chassis tub, floor top at y=0 (most of the mass, kept low)
    [0.64, 0.2, 0.72, 1.08, 0.2, 0, 20], // hood
    [0.03, 0.31, 0.7, -0.42, 0.31, 0, 20], // bulkhead behind the seats
    [0.04, 0.4, 0.04, -0.4, 0.78, 0.62, 5], // roll bar posts
    [0.04, 0.4, 0.04, -0.4, 0.78, -0.62, 5],
    [0.625, 0.21, 0.03, -1.075, 0.21, 0.71, 10], // bed walls
    [0.625, 0.21, 0.03, -1.075, 0.21, -0.71, 10],
    [0.05, 0.15, 0.7, -1.76, 0.15, 0, 10], // low tailgate (top 0.30, matches the model)
  ].map(scaled),
  // Bed interior: front = bulkhead back face, rear = tailgate inner face. Long things ride on the bulkhead, between the roll bar posts.
  bed: { front: (-0.42 - 0.03) * SX, rear: (-1.76 + 0.05) * SX, lane: 0.38 * SZ, longX: -1.05 * SX, longTop: 0.66 },
  keep: { x0: -3, x1: 2.4, z: 1.4 }, // cargo counts as lost outside this box (chassis space)
};

// Chevrolet El Camino-style coupe utility, late 70s / early 80s: long, low, heavy, V8, stiff springs.
// Under-damped stiff suspension on purpose: it bounces ("pica") off every rock instead of soaking it up.
export const CAMINO = {
  id: 'camino',
  scale: { x: 1, z: 1 },
  floorTop: 0,
  wheels: [
    { x: 1.42, z: 0.74, front: true },
    { x: 1.42, z: -0.74, front: true },
    { x: -1.22, z: 0.74, front: false },
    { x: -1.22, z: -0.74, front: false },
  ],
  wheelRadius: 0.34,
  restLength: 0.36, // sits low: less ground clearance than the Samurai
  susp: { stiffness: 34, compression: 0.55, relaxation: 0.45, travel: 0.22 },
  steer: { max: 0.42, rate: 2.0 }, // long wheelbase: turns wider
  connectY: -0.1,
  wheelCenterY: -0.4,
  power: 1.3, // V8: more pull, but it also weighs more
  parts: [
    [2.15, 0.11, 0.8, 0, -0.11, 0, 700], // frame + floor
    [0.75, 0.22, 0.8, 1.4, 0.22, 0, 60], // long hood / engine
    [0.62, 0.47, 0.78, 0.03, 0.47, 0, 12], // cab
    [0.76, 0.24, 0.03, -1.37, 0.24, 0.77, 10], // bed walls (shallow)
    [0.76, 0.24, 0.03, -1.37, 0.24, -0.77, 10],
    [0.05, 0.22, 0.77, -2.11, 0.22, 0, 10], // tailgate
  ],
  bed: { front: -0.62, rear: -2.06, lane: 0.4, longX: -1.62, longTop: 0.5 },
  keep: { x0: -3.4, x1: 2.6, z: 1.5 },
};
export const VEHICLES = { samurai: CAR, camino: CAMINO };

// Gearbox: 1st is slow and strong with a soft throttle, 2nd is fast but weak at low speed (lugs on climbs),
// 3rd is for flat fast stretches only: below `lug` it has almost no pull, so it dies on any real climb.
export const GEARS = {
  1: { label: '1', maxSpeed: 6.5, force: 1150, ramp: 1.6 },
  2: { label: '2', maxSpeed: 17, force: 650, ramp: 3.5, lug: 4, lugMin: 0.35 },
  3: { label: '3', maxSpeed: 26, force: 420, ramp: 4, lug: 10, lugMin: 0.12 },
};

export function icoPoints(size, seed) {
  const r = rng(Math.floor(seed * 1e6));
  const p = (1 + Math.sqrt(5)) / 2;
  const base = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]];
  const out = new Float32Array(base.length * 3);
  base.forEach((v, i) => {
    const l = Math.hypot(...v);
    const k = (size / l) * (0.75 + r() * 0.5);
    out.set([v[0] * k, v[1] * k * 0.7, v[2] * k], i * 3);
  });
  return out;
}

const Q90 = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }; // compact items lie across the bed (it is wider than long)

// Auto-pack chosen items into the bed: heavy compact things on the floor, long things on top.
function packCargo(chosen, { floorTop, bed }) {
  const items = chosen.map((id) => ITEMS.find((i) => i.id === id)).filter(Boolean);
  const long = items.filter((i) => i.size[0] > 1.2);
  const compact = items.filter((i) => i.size[0] <= 1.2).sort((a, b) => b.mass - a.mass);
  const gap = 0.03;
  const lanes = [-bed.lane, bed.lane];
  const placed = [];
  const layerTop = new Map(); // slot index -> current top y
  compact.forEach((item, k) => {
    const s = k % 4;
    const depth = item.size[2]; // along x once rotated 90 degrees
    const x = s < 2 ? bed.front - gap - depth / 2 : bed.rear + gap + depth / 2;
    const base = layerTop.get(s) ?? floorTop;
    const y = base + item.size[1] / 2 + gap;
    layerTop.set(s, y + item.size[1] / 2);
    placed.push({ item, local: { x, y, z: lanes[s % 2] }, turn: true });
  });
  let top = Math.max(floorTop, bed.longTop, ...layerTop.values());
  long.forEach((item) => {
    const y = top + item.size[1] / 2 + 0.05;
    top = y + item.size[1] / 2;
    placed.push({ item, local: { x: bed.longX, y, z: 0 }, turn: false });
  });
  return placed;
}

const mul = (a, b) => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
const rotate = (q, v) => {
  // v' = q * v * q^-1
  const { x, y, z, w } = q;
  const ix = w * v.x + y * v.z - z * v.y, iy = w * v.y + z * v.x - x * v.z, iz = w * v.z + x * v.y - y * v.x, iw = -x * v.x - y * v.y - z * v.z;
  return { x: ix * w + iw * -x + iy * -z - iz * -y, y: iy * w + iw * -y + iz * -x - ix * -z, z: iz * w + iw * -z + ix * -y - iy * -x };
};
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

export function createSim(RAPIER, { chosen = [], strapped = [], track = buildTrack(), terrain = buildTerrain(track), road = buildRoad(track), startIndex = 4, vehicle: vehicleId = 'samurai' } = {}) {
  const car = VEHICLES[vehicleId] ?? CAR;
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  world.numSolverIterations = 8;

  // Terrain

  world.createCollider(
    RAPIER.ColliderDesc.trimesh(terrain.positions, terrain.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9).setCollisionGroups(GROUP_TERRAIN),
  );
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(road.positions, road.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9).setCollisionGroups(GROUP_TERRAIN),
  );
  const rocks = buildRocks(track);
  for (const r of rocks) {
    const desc = RAPIER.ColliderDesc.convexHull(icoPoints(r.size, r.seed));
    if (desc) world.createCollider(desc.setTranslation(r.x, r.y, r.z).setFriction(0.8).setCollisionGroups(GROUP_TERRAIN));
  }

  // Car
  const start = track.points[startIndex];
  const yaw = Math.atan2(-start.tz, start.tx);
  const rot = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const chassis = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(start.x, start.y + 1.3, start.z).setRotation(rot).setCanSleep(false).setAngularDamping(0.12),
  );
  for (const [hx, hy, hz, x, y, z, density] of car.parts)
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setDensity(density).setFriction(0.3).setCollisionGroups(GROUP_CAR), chassis);

  const vehicle = world.createVehicleController(chassis);
  car.wheels.forEach((w, i) => {
    vehicle.addWheel({ x: w.x, y: car.connectY, z: w.z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, car.restLength, car.wheelRadius);
    vehicle.setWheelSuspensionStiffness(i, car.susp.stiffness);
    vehicle.setWheelSuspensionCompression(i, car.susp.compression);
    vehicle.setWheelSuspensionRelaxation(i, car.susp.relaxation);
    vehicle.setWheelMaxSuspensionTravel(i, car.susp.travel);
    vehicle.setWheelMaxSuspensionForce(i, 40000);
    vehicle.setWheelSideFrictionStiffness(i, w.front ? 0.75 : 1.0); // front washes out first
  });

  // Cargo
  const strapSet = new Set(strapped);
  const cargo = packCargo(chosen, car).map(({ item, local, turn }) => {
    const w = rotate(rot, local);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(start.x + w.x, start.y + 1.3 + w.y, start.z + w.z)
        .setRotation(turn ? mul(rot, Q90) : rot)
        // no CCD: in Rapier 0.21 CCD on cargo riding a moving chassis made items tunnel out of the bed
        .setCanSleep(false),
    );
    const [lx, ly, lz] = item.size;
    const desc =
      item.shape === 'ball' ? RAPIER.ColliderDesc.ball(lx / 2)
      : item.shape === 'cyl' ? RAPIER.ColliderDesc.cylinder(ly / 2, lx / 2)
      : RAPIER.ColliderDesc.cuboid(lx / 2, ly / 2, lz / 2);
    const volume = lx * ly * lz;
    world.createCollider(desc.setDensity(item.mass / volume).setFriction(0.35).setRestitution(0.3).setCollisionGroups(GROUP_CARGO), body);
    let joint = null;
    if (strapSet.has(item.id)) {
      // Strap = short rope to the item's packed spot: it can rattle ~12 cm but not wander off.
      joint = world.createImpulseJoint(RAPIER.JointData.rope(0.12, { x: local.x, y: local.y, z: local.z }, { x: 0, y: 0, z: 0 }), chassis, body, true);
    }
    return { item, body, joint, strapped: !!joint, lost: false, broke: false };
  });

  const state = {
    time: 0,
    phase: 'settle', // settle -> drive -> won | lost
    settle: 1.2,
    pathIndex: startIndex,
    offRoad: 0,
    flipped: 0,
    reason: '',
    steer: 0,
    gear: 1,
    throttle: 0,
    rpm: 0,
    progress: 0,
    section: start.section,
    speed: 0,
    lugging: false, // throttle down but the gear is too tall for the speed
  };

  function step(input = { throttle: 0, steer: 0, brake: false }) {
    const s = state;
    const driving = s.phase === 'drive';
    if (s.phase === 'settle') {
      s.settle -= DT;
      if (s.settle <= 0) s.phase = 'drive';
    }
    const p = chassis.translation();
    const near = nearest(track, p.x, p.z, s.pathIndex);
    s.pathIndex = near.index;
    const here = track.points[near.index];
    s.section = here.section;
    s.progress = near.index / (track.points.length - 1);

    // Controls
    const speed = vehicle.currentVehicleSpeed();
    s.speed = speed;
    const steerTarget = (driving ? input.steer : 0) * (car.steer.max - Math.min(0.22, Math.abs(speed) * 0.018));
    s.steer += (steerTarget - s.steer) * Math.min(1, DT * car.steer.rate);
    const grip = here.section.grip;
    let engine = 0, brake = 0;
    if (driving) {
      if (input.gear && GEARS[input.gear]) s.gear = input.gear;
      const gear = GEARS[s.gear];
      const t = input.throttle;
      // Throttle eases in (soft in 1st), torque fades near the gear's top speed, 2nd lugs at low speed.
      s.throttle += (Math.max(0, t) - s.throttle) * Math.min(1, DT * gear.ramp);
      const fwd = Math.max(0, speed);
      let curve = Math.max(0, 1 - Math.pow(fwd / gear.maxSpeed, 3));
      s.lugging = t > 0 && !!gear.lug && fwd < gear.lug;
      if (s.lugging) curve *= gear.lugMin + (1 - gear.lugMin) * (fwd / gear.lug);
      s.rpm = Math.min(1.1, 0.12 + fwd / gear.maxSpeed);
      if (t > 0) engine = gear.force * car.power * s.throttle * curve;
      else if (t < 0) {
        if (speed > 0.6) brake = 25;
        else engine = speed > -5 ? 600 * t : 0;
      }
      if (input.brake) brake = 40;
    } else brake = 40;
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      vehicle.setWheelSteering(i, w.front ? s.steer : 0);
      vehicle.setWheelEngineForce(i, engine); // 4x4
      vehicle.setWheelBrake(i, brake);
      vehicle.setWheelFrictionSlip(i, 2.6 * grip);
    }
    chassis.setLinearDamping(here.section.id === 'mud' ? 0.35 : 0.02);
    vehicle.updateVehicle(DT, undefined, RAY_GROUPS);

    // Cargo: straps snap on hard jolts, items count as lost once they leave the bed area.
    const lv = chassis.linvel();
    const inv = conj(chassis.rotation());
    for (const c of cargo) {
      if (c.lost) continue;
      const cp = c.body.translation();
      const local = rotate(inv, { x: cp.x - p.x, y: cp.y - p.y, z: cp.z - p.z });
      if (c.joint) {
        const v = c.body.linvel();
        const rel = Math.hypot(v.x - lv.x, v.y - lv.y, v.z - lv.z);
        if (rel > 4.5) {
          world.removeImpulseJoint(c.joint, true);
          c.joint = null;
          c.broke = true;
        }
      }
      if (local.y < -0.35 || Math.abs(local.z) > car.keep.z || local.x < car.keep.x0 || local.x > car.keep.x1 || local.y > 3) c.lost = true;
    }

    world.step();

    if (driving) {
      s.time += DT;
      // Lose: off the road for a moment, or upside down.
      s.offRoad = near.dist > here.section.halfWidth + 2 ? s.offRoad + DT : 0; // dirt shoulder still counts, grass does not
      const up = rotate(chassis.rotation(), { x: 0, y: 1, z: 0 });
      s.flipped = up.y < 0.35 ? s.flipped + DT : 0;
      if (s.offRoad > 0.8) Object.assign(s, { phase: 'lost', reason: 'Te saliste del camino' });
      else if (s.flipped > 1.5) Object.assign(s, { phase: 'lost', reason: 'Volcaste' });
      else if (p.y < -20) Object.assign(s, { phase: 'lost', reason: 'Caída libre' });
      else if (near.index >= track.points.length - 4) s.phase = 'won';
    }
  }

  function score() {
    const kept = cargo.filter((c) => !c.lost);
    const cargoPts = kept.reduce((a, c) => a + c.item.points * (c.strapped ? 1 : 1.5), 0);
    const timeBonus = Math.max(0, Math.round((420 - state.time) * 0.5));
    const lostPenalty = (cargo.length - kept.length) * 15;
    return { cargoPts: Math.round(cargoPts), timeBonus, lostPenalty, total: Math.max(0, Math.round(cargoPts) + timeBonus - lostPenalty), kept: kept.length };
  }

  return { car, world, chassis, vehicle, cargo, track, terrain, rocks, state, step, score, free: () => world.free() };
}
