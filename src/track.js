// Pure track/terrain math: no three.js, no physics. Shared by the browser and (later) a server.

export const HILL_HEIGHT = 80;
const HILL_SIGMA = 80;
export const hill = (x, z) => HILL_HEIGHT * Math.exp(-(x * x + z * z) / (2 * HILL_SIGMA * HILL_SIGMA));

// Sections by fraction of total path length.
export const SECTIONS = [
  { id: 'asphalt', name: 'Asfalto y horquillas', until: 0.38, halfWidth: 4.0, grip: 1.0, color: [0.36, 0.37, 0.42] },
  { id: 'trail', name: 'Ripio y huellas', until: 0.64, halfWidth: 2.6, grip: 0.85, color: [0.6, 0.57, 0.52] },
  { id: 'mud', name: 'Barrial', until: 0.78, halfWidth: 3.0, grip: 0.45, color: [0.42, 0.29, 0.18] },
  { id: 'rocks', name: 'Piedras sueltas', until: 0.89, halfWidth: 3.0, grip: 0.8, color: [0.62, 0.55, 0.47] },
  { id: 'garden', name: 'Rock garden', until: 0.94, halfWidth: 3.4, grip: 0.9, color: [0.55, 0.5, 0.46] },
  { id: 'wall', name: 'Trepada final', until: 0.985, halfWidth: 3.0, grip: 0.72, color: [0.66, 0.6, 0.5] }, // loose gravel, very steep
  { id: 'summit', name: 'Cima', until: 1.01, halfWidth: 3.4, grip: 1.0, color: [0.55, 0.5, 0.46] },
];
export const WALL_RISE = 12; // m gained inside the 'wall' section, on top of the hill (~18% average, ~27% peak)
export const sectionAt = (f) => SECTIONS.find((s) => f < s.until) ?? SECTIONS[SECTIONS.length - 1];

const polar = (deg, r) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];

function buildCenterline() {
  const pts = [];
  // Switchback legs on the south face, then a spiral to the summit.
  const legs = [
    [-150, 40, 180, 160], // long run-up across the face
    [40, -40, 145, 137],
    [-40, 40, 122, 114],
    [40, -40, 100, 93],
  ];
  const D = -90; // rotate everything so the start faces the default camera
  legs.forEach(([a0, a1, r0, r1], li) => {
    const steps = Math.max(8, Math.round(Math.abs(a1 - a0) / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push(polar(D + a0 + (a1 - a0) * t, r0 + (r1 - r0) * t));
    }
    const next = legs[li + 1];
    if (!next) return;
    // Hairpin: half circle from the end of this leg to the start of the next, bulging forward.
    const P = pts[pts.length - 1];
    const Q = polar(D + next[0], next[2]);
    const C = [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2];
    const rad = Math.hypot(P[0] - C[0], P[1] - C[1]);
    const dir = Math.sign(a1 - a0);
    const ang = ((D + a1) * Math.PI) / 180;
    const tan = [-Math.sin(ang) * dir, Math.cos(ang) * dir]; // direction of travel
    for (let i = 1; i < 12; i++) {
      const phi = (i / 12) * Math.PI;
      pts.push([
        C[0] + Math.cos(phi) * (P[0] - C[0]) + Math.sin(phi) * tan[0] * rad * 1.3,
        C[1] + Math.cos(phi) * (P[1] - C[1]) + Math.sin(phi) * tan[1] * rad * 1.3,
      ]);
    }
  });
  // Spiral: keep turning clockwise (decreasing angle) from -40 to -400, r 93 -> 18.
  const steps = 180;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    pts.push(polar(D - 40 - 360 * t, 93 - 75 * Math.pow(t, 0.9)));
  }
  return pts;
}

// Chaikin smoothing, then resample every `step` meters.
function smooth(pts, iterations = 3) {
  for (let k = 0; k < iterations; k++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
      out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let d = step - carry;
    while (d <= len) {
      const t = d / len;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      d += step;
    }
    carry = len - (d - step);
  }
  return out;
}

export function buildTrack() {
  const STEP = 1;
  const xz = resample(smooth(buildCenterline()), STEP);
  const n = xz.length;
  const length = (n - 1) * STEP;
  // Height follows the hill, smoothed along the path so the grade is even.
  let y = xz.map(([x, z]) => hill(x, z));
  const W = 25; // moving average +-25 m, three passes: hairpins climb gently instead of in a wall
  for (let k = 0; k < 3; k++) {
    const src = y;
    y = src.map((_, i) => {
      const a = Math.max(0, i - W), b = Math.min(n - 1, i + W);
      let sum = 0;
      for (let j = a; j <= b; j++) sum += src[j];
      return sum / (b - a + 1);
    });
  }
  // Final wall: added after the smoothing so it stays steep instead of being averaged out.
  const wi = SECTIONS.findIndex((s) => s.id === 'wall');
  const w0 = SECTIONS[wi - 1].until, w1 = SECTIONS[wi].until;
  y = y.map((v, i) => v + WALL_RISE * smooth01(w0, w1, i / (n - 1)));
  const points = xz.map(([x, z], i) => {
    const f = i / (n - 1);
    const s = sectionAt(f);
    return { x, y: y[i] + 0.2, z, s: i * STEP, f, section: s };
  });
  // Tangents (xz)
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.tx = (b.x - a.x) / l;
    p.tz = (b.z - a.z) / l;
  });
  return { points, length };
}

// Nearest path index, searching only near `hint` when given (prevents "cutting" between hairpin legs).
export function nearest(track, x, z, hint = -1, window = 60) {
  const pts = track.points;
  const lo = hint < 0 ? 0 : Math.max(0, hint - window);
  const hi = hint < 0 ? pts.length - 1 : Math.min(pts.length - 1, hint + window);
  let best = lo;
  let bd = Infinity;
  for (let i = lo; i <= hi; i++) {
    const dx = pts[i].x - x;
    const dz = pts[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { index: best, dist: Math.sqrt(bd) };
}

// Seeded RNG so every run of a track is identical (replays, daily seeds, multiplayer later).
export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Terrain grid: base hill, flattened under the road. Returns positions, indices, per-vertex info.
export function buildTerrain(track, { size = 420, cell = 2 } = {}) {
  const res = Math.round(size / cell);
  const verts = (res + 1) * (res + 1);
  const positions = new Float32Array(verts * 3);
  const roadDist = new Float32Array(verts);
  const half = size / 2;
  const pts = track.points;
  // Coarse spatial bucket over path points for fast nearest queries.
  const B = 10;
  const buckets = new Map();
  pts.forEach((p, i) => {
    const k = `${Math.floor(p.x / B)},${Math.floor(p.z / B)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(i);
  });
  const R = 3; // search radius in buckets (30 m); beyond that the road has no influence
  const smoothstep = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j <= res; j++) {
    for (let i = 0; i <= res; i++) {
      const x = -half + i * cell;
      const z = -half + j * cell;
      let h = hill(x, z);
      // Two nearest path points that are far apart along the path (two different legs).
      let d1 = Infinity, i1 = -1, d2 = Infinity, i2 = -1;
      const bx = Math.floor(x / B), bz = Math.floor(z / B);
      for (let u = -R; u <= R; u++)
        for (let v = -R; v <= R; v++) {
          const list = buckets.get(`${bx + u},${bz + v}`);
          if (!list) continue;
          for (const k of list) {
            const d = Math.hypot(pts[k].x - x, pts[k].z - z);
            if (d < d1) {
              if (i1 >= 0 && Math.abs(pts[i1].s - pts[k].s) > 40) (d2 = d1), (i2 = i1);
              (d1 = d), (i1 = k);
            } else if (d < d2 && Math.abs(pts[i1].s - pts[k].s) > 40) (d2 = d), (i2 = k);
          }
        }
      const apply = (d, k) => {
        if (k < 0) return;
        const hw = pts[k].section.halfWidth;
        const a = 1 - smoothstep(hw + 1.5, hw + 9, d);
        h = h + (pts[k].y - 0.2 - h) * a;
      };
      apply(d2, i2);
      apply(d1, i1);
      const vi = j * (res + 1) + i;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = h;
      positions[vi * 3 + 2] = z;
      roadDist[vi] = i1 < 0 ? 999 : d1 - pts[i1].section.halfWidth;
    }
  }
  const indices = new Uint32Array(res * res * 6);
  let o = 0;
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const a = j * (res + 1) + i, b = a + 1, c = a + res + 1, d = c + 1;
      indices.set([a, c, b, b, c, d], o);
      o += 6;
    }
  return { positions, indices, roadDist, res, cell, size };
}

// Static rock obstacles on the road for the rocks / garden sections.
export function buildRocks(track, seed = 7) {
  const r = rng(seed);
  const rocks = [];
  for (const p of track.points) {
    const id = p.section.id;
    const chance = id === 'rocks' ? 0.12 : id === 'garden' ? 0.35 : id === 'wall' ? 0.2 : 0;
    if (!chance || r() > chance) continue;
    const big = id === 'garden';
    const off = (r() * 2 - 1) * (p.section.halfWidth - 0.6);
    const size = big ? 0.5 + r() * 0.55 : id === 'wall' ? 0.25 + r() * 0.25 : 0.3 + r() * 0.3;
    rocks.push({ x: p.x - p.tz * off, y: p.y - 0.2 + ROAD_LIFT - size * 0.15, z: p.z + p.tx * off, size, seed: r() });
  }
  return rocks;
}

// ---------- Road surface (its own collider, sits a little above the terrain) ----------
export const ROAD_LIFT = 0.18;
const smooth01 = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Potholes for gravel and mud, seeded. Sorted by s.
function holesFor(track) {
  if (track.holes) return track.holes;
  const r = rng(21);
  const holes = [];
  for (let s = 0; s < track.length; s += 3 + r() * 7) {
    const p = track.points[Math.round(s)];
    if (p.section.id !== 'trail' && p.section.id !== 'mud') continue;
    holes.push({ s, u: (r() * 2 - 1) * (p.section.halfWidth - 0.8), R: 0.45 + r() * 0.6, d: 0.1 + r() * 0.12 });
  }
  return (track.holes = holes);
}

// Height of the road surface relative to the flattened terrain (p.y - 0.2), at arc length s and
// lateral offset u. kind: 0 plain, 1 rut (tractor track), 2 pothole.
export function roadOffset(track, s, u) {
  const p = track.points[Math.max(0, Math.min(track.points.length - 1, Math.round(s)))];
  const id = p.section.id, hw = p.section.halfWidth, e = Math.abs(u);
  let h = ROAD_LIFT * (1 - smooth01(hw - 0.3, hw + 0.6, e)) - 0.06 * smooth01(hw, hw + 0.6, e);
  let kind = 0;
  const inside = 1 - smooth01(hw - 0.35, hw, e);
  if (id === 'trail' || id === 'mud') {
    const deep = id === 'mud' ? 0.16 : 0.11, wid = id === 'mud' ? 0.32 : 0.26;
    const wander = 0.25 * Math.sin(s * 0.045) + 0.1 * Math.sin(s * 0.13);
    const tread = Math.sin((s * Math.PI) / 0.3) > 0 ? 1 : 0.7; // tractor lugs in the rut bottom
    for (const side of [-1, 1]) {
      const du = (u - wander - side * 0.74) / wid;
      const g = Math.exp(-du * du);
      h -= deep * g * tread * inside;
      if (g > 0.45) kind = 1;
    }
    if (id === 'trail') h += 0.012 * Math.sin((s * 2 * Math.PI) / 0.7) * inside; // washboard ("serrucho")
    for (const hole of holesFor(track)) {
      if (hole.s < s - 1.2) continue;
      if (hole.s > s + 1.2) break;
      const dd = Math.hypot(s - hole.s, u - hole.u) / hole.R;
      if (dd < 1) {
        h -= hole.d * (1 - dd * dd) * inside;
        kind = 2;
      }
    }
  } else if (id === 'wall') h += (0.04 * Math.sin(s * 2.1 + u * 1.9) * Math.sin(s * 0.8 - u * 1.3) + 0.012 * Math.sin((s * 2 * Math.PI) / 0.6)) * inside; // loose, bumpy gravel
  else if (id === 'rocks' || id === 'garden') h += 0.03 * Math.sin(s * 1.7 + u * 2.3) * Math.sin(s * 0.6 - u) * inside;
  return { h, kind };
}

// Point on the centerline at fractional arc length s.
export function pointAt(track, s) {
  const pts = track.points;
  const i = Math.max(0, Math.min(pts.length - 2, Math.floor(s)));
  const t = Math.min(1, Math.max(0, s - i));
  const a = pts[i], b = pts[i + 1];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, tx: a.tx, tz: a.tz, section: a.section };
}

// Road grid: rows every `ds` meters, `cols` vertices across (including the shoulders).
export function buildRoad(track, { ds = 0.5, cols = 40 } = {}) {
  const rows = Math.floor(track.length / ds) + 1;
  const positions = new Float32Array(rows * cols * 3);
  const kinds = new Uint8Array(rows * cols);
  const sections = [];
  for (let j = 0; j < rows; j++) {
    const s = j * ds;
    const p = pointAt(track, s);
    const half = p.section.halfWidth + 0.6;
    sections.push(p.section.id);
    for (let c = 0; c < cols; c++) {
      const u = -half + (2 * half * c) / (cols - 1);
      const { h, kind } = roadOffset(track, s, u);
      const k = j * cols + c;
      positions.set([p.x + p.tz * u, p.y - 0.2 + h, p.z - p.tx * u], k * 3);
      kinds[k] = kind;
    }
  }
  const indices = new Uint32Array((rows - 1) * (cols - 1) * 6);
  let o = 0;
  for (let j = 0; j < rows - 1; j++)
    for (let c = 0; c < cols - 1; c++) {
      const a = j * cols + c, b = a + 1, d = a + cols, e = d + 1;
      indices.set([a, d, b, b, d, e], o); // counter-clockwise seen from above (normals up)
      o += 6;
    }
  return { positions, indices, kinds, sections, rows, cols };
}
