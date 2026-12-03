import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildTrack, buildTerrain, buildRoad, roadOffset, pointAt, ROAD_LIFT, SECTIONS, rng } from './track.js';
import { createSim, DT, icoPoints } from './sim.js';
import { ITEMS, MAX_ITEMS, MAX_STRAPS } from './items.js';
import { buildCar, CAR_COLORS } from './car.js';
import { createAudio } from './audio.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mergeGeometries as mergeRaw } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const mergeGeometries = (gs) => mergeRaw(gs.map((g) => (g.index ? g.toNonIndexed() : g)));

const $ = (id) => document.getElementById(id);
await RAPIER.init();

// ---------- World (built once) ----------
const track = buildTrack();
const terrain = buildTerrain(track);
const road = buildRoad(track);
const lowGfx = new URLSearchParams(location.search).has('low');
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: lowGfx, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, lowGfx ? 1 : 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

// Sunset palette: low orange sun, sky melting from gold to pink to violet to indigo.
const SKY_TOP = new THREE.Color(0x2b2a6e), HORIZON = new THREE.Color(0xffb070);
const SUN_DIR = new THREE.Vector3(-0.75, 0.2, 0.62).normalize(); // faces the start slope, visible ahead-left on the first leg
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe8968c, 55, 420);
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 2500);
scene.add(new THREE.HemisphereLight(0xb79be8, 0x9a6a70, 1.7));
const sun = new THREE.DirectionalLight(0xffa463, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(lowGfx ? 1024 : 4096, lowGfx ? 1024 : 4096);
Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 300 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

// Sky dome: vertical gradient + sun disc and glow.
{
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(2000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: SKY_TOP }, horizon: { value: HORIZON }, sunDir: { value: SUN_DIR } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float az = atan(d.z, d.x);
          // Wavy offsets make the color bands look like they are melting.
          float h = d.y + 0.03 * sin(az * 3.0 + d.y * 18.0) + 0.018 * sin(az * 8.0 - d.y * 40.0);
          vec3 gold = horizon, coral = vec3(1.0, 0.48, 0.48), pink = vec3(0.88, 0.38, 0.62), violet = vec3(0.52, 0.34, 0.76);
          vec3 c = gold;
          c = mix(c, coral, smoothstep(0.0, 0.08, h));
          c = mix(c, pink, smoothstep(0.06, 0.2, h));
          c = mix(c, violet, smoothstep(0.18, 0.42, h));
          c = mix(c, top, smoothstep(0.4, 0.85, h));
          c = mix(c, gold * 0.8, smoothstep(0.0, -0.15, d.y)); // below the horizon
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(1.0, 0.62, 0.3) * (pow(s, 6.0) * 0.45 + pow(s, 60.0) * 0.6) + vec3(1.0, 0.85, 0.6) * pow(s, 700.0) * 4.0;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  sky.onBeforeRender = (_r, _s, cam) => sky.position.copy(cam.position);
}

// Post: soft ambient occlusion (the "Over the Hill" look) + warm grade and vignette.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2.0, scale: 1.25, samples: 12 });
gtao.blendIntensity = 1.0;
composer.addPass(gtao);
composer.addPass(new OutputPass());
composer.addPass(
  new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 1.15);                 // a bit more saturation
        c *= vec3(1.04, 0.97, 1.03);               // sunset: warm highlights, magenta lean
        float v = smoothstep(0.95, 0.35, length(vUv - 0.5)); // vignette
        c *= mix(0.78, 1.0, v);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }),
);

const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });
// Smooth value noise for big color patches on the meadows.
const patch = (x, z) => Math.sin(x * 0.045 + Math.sin(z * 0.03) * 2) * 0.5 + Math.sin(z * 0.05 + x * 0.02) * 0.35 + Math.sin((x + z) * 0.11) * 0.15;


// Terrain: flat-shaded, colored per face by height / slope / distance to road.
{
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(terrain.positions, 3));
  geo.setIndex(new THREE.BufferAttribute(terrain.indices, 1));
  const ni = geo.toNonIndexed();
  const pos = ni.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const idx = terrain.indices;
  const r = rng(3);
  const c = new THREE.Color();
  const grassA = new THREE.Color(0x8fcf5a), grassB = new THREE.Color(0x4f9d48), dry = new THREE.Color(0xd8c070), rock = new THREE.Color(0xa39588), dirt = new THREE.Color(0xc7955f);
  for (let f = 0; f < pos.count / 3; f++) {
    const a = idx[f * 3], b = idx[f * 3 + 1], d = idx[f * 3 + 2];
    const rd = Math.min(terrain.roadDist[a], terrain.roadDist[b], terrain.roadDist[d]);
    const ys = [pos.getY(f * 3), pos.getY(f * 3 + 1), pos.getY(f * 3 + 2)];
    const h = (ys[0] + ys[1] + ys[2]) / 3;
    const slope = (Math.max(...ys) - Math.min(...ys)) / terrain.cell;
    if (rd < 2) c.copy(dirt).offsetHSL(0, 0, (r() - 0.5) * 0.05);
    else if (slope > 0.75) c.copy(rock).offsetHSL(0, 0, (r() - 0.5) * 0.06);
    else {
      const cx = pos.getX(f * 3), cz = pos.getZ(f * 3);
      c.copy(grassA).lerp(grassB, 0.5 + patch(cx, cz) * 0.5 + (r() - 0.5) * 0.15);
      c.lerp(dry, Math.min(0.7, Math.max(0, (h - 40) / 70) + Math.max(0, patch(cz, cx)) * 0.25));
      if (rd < 3.5) c.lerp(dirt, 0.35);
    }
    for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (f * 3 + k) * 3);
  }
  ni.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ni.computeVertexNormals();
  const mesh = new THREE.Mesh(ni, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  mesh.receiveShadow = true;
  scene.add(mesh);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2400, 32), flat(0x79b851));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.3;
  scene.add(ground);
}

// Road surface (same mesh as the physics collider): section colors, ruts, potholes, shoulders.
{
  const pts = track.points;
  const { positions, indices, kinds, sections, cols } = road;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  const ni = geo.toNonIndexed();
  const colors = new Float32Array(ni.attributes.position.count * 3);
  const c = new THREE.Color();
  const shoulder = new THREE.Color(0xb98a5c), rutDark = new THREE.Color(0x4a3426), holeDark = new THREE.Color(0x2e2018), wet = new THREE.Color(0x3a4a5a);
  const bySection = Object.fromEntries(SECTIONS.map((sec) => [sec.id, new THREE.Color().setRGB(...sec.color)]));
  const r = rng(11);
  for (let f = 0; f < indices.length / 3; f++) {
    const vs = [indices[f * 3], indices[f * 3 + 1], indices[f * 3 + 2]];
    const row = Math.floor(vs[0] / cols);
    const sec = sections[row];
    const edge = vs.some((v) => v % cols === 0 || v % cols === cols - 1 || v % cols === 1 || v % cols === cols - 2);
    const kind = Math.max(...vs.map((v) => kinds[v]));
    c.copy(edge ? shoulder : bySection[sec]);
    if (sec === 'trail' || sec === 'wall') c.offsetHSL(0, -0.05, (r() - 0.5) * 0.12); // gravel: speckled
    else c.offsetHSL(0, 0, (r() - 0.5) * 0.04);
    if (kind === 1) c.lerp(rutDark, sec === 'mud' ? 0.65 : 0.55);
    if (kind === 2) c.lerp(sec === 'mud' ? wet : holeDark, 0.75); // mud potholes hold water
    for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (f * 3 + k) * 3);
  }
  ni.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ni.computeVertexNormals();
  const roadMesh = new THREE.Mesh(ni, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Gravel: thousands of tiny stones on the "ripio", a few in the mud (visual only).
  const rp = rng(31);
  const stoneColors = [0x9d9282, 0xb9ad9b, 0x7d7468, 0xd6ccbb, 0x8a7a66].map((h) => new THREE.Color(h));
  const N = 14000;
  const pebbles = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), flat(0xffffff), N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), e = new THREE.Euler();
  const ranges = SECTIONS.reduce((acc, sec, k) => ({ ...acc, [sec.id]: [(k ? SECTIONS[k - 1].until : 0) * track.length, Math.min(1, sec.until) * track.length] }), {});
  let n = 0;
  for (let i = 0; i < N; i++) {
    const pick = rp();
    const [s0, s1] = pick < 0.8 ? ranges.trail : pick < 0.88 ? ranges.mud : ranges.wall; // the final wall is loose gravel too
    const sArc = s0 + rp() * (s1 - s0);
    const p = pointAt(track, sArc);
    const hw = p.section.halfWidth;
    const u = (rp() * 2 - 1) * (hw + 0.3);
    const size = 0.02 + rp() * rp() * 0.07;
    const y = p.y - 0.2 + roadOffset(track, sArc, u).h + size * 0.35;
    q.setFromEuler(e.set(rp() * 3, rp() * 3, rp() * 3));
    pebbles.setMatrixAt(n, m.compose(pos.set(p.x + p.tz * u, y, p.z - p.tx * u), q, sc.set(size, size * 0.7, size * (0.8 + rp() * 0.5))));
    pebbles.setColorAt(n, stoneColors[Math.floor(rp() * stoneColors.length)]);
    n++;
  }
  pebbles.count = n;
  pebbles.receiveShadow = true;
  scene.add(pebbles);

  // Painted lines on asphalt (instanced thin boxes)
  const lines = [];
  pts.forEach((p, i) => {
    if (p.section.id !== 'asphalt' || i % 2) return;
    const yaw = Math.atan2(-p.tz, p.tx);
    const y = p.y - 0.2 + ROAD_LIFT + 0.01;
    if (i % 8 < 4) lines.push([p.x, y, p.z, yaw]);
    for (const s of [-1, 1]) lines.push([p.x + p.tz * s * (p.section.halfWidth - 0.3), y, p.z - p.tx * s * (p.section.halfWidth - 0.3), yaw]);
  });
  const lm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.05, 0.02, 0.15), new THREE.MeshBasicMaterial({ color: 0xf5f0e0 }), lines.length);
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  lines.forEach(([x, y, z, yaw], i) => lm.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), one)));
  scene.add(lm);

  // Section signs + finish flag
  SECTIONS.forEach((s, k) => {
    const i = Math.min(pts.length - 1, Math.floor((k === 0 ? 0.004 : SECTIONS[k - 1].until) * (pts.length - 1)) + 3);
    scene.add(sign(pts[i], s.name));
  });
  const end = pts[pts.length - 1];
  const flag = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6, 6), flat(0xeeeeee));
  pole.position.y = 3;
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 0.05), flat(0xd9541e));
  cloth.position.set(1.1, 5.3, 0);
  flag.add(pole, cloth);
  flag.position.set(end.x + end.tz * 4, end.y - 0.2, end.z - end.tx * 4);
  scene.add(flag);
}

function sign(p, text) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 160;
  const g = cv.getContext('2d');
  g.fillStyle = '#8b5a2b';
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#fff6e0';
  g.font = 'bold 54px system-ui';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 82);
  const grp = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1, 0.1), [flat(0x8b5a2b), flat(0x8b5a2b), flat(0x8b5a2b), flat(0x8b5a2b), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv) }), flat(0x8b5a2b)]);
  board.position.y = 2.2;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.2, 0.15), flat(0x6b4423));
  post.position.y = 1.1;
  grp.add(board, post);
  const side = p.section.halfWidth + 1.8;
  grp.position.set(p.x + p.tz * side, p.y - 0.2, p.z - p.tx * side);
  grp.rotation.y = Math.atan2(-p.tz, p.tx) - Math.PI / 2;
  grp.traverse((o) => (o.castShadow = true));
  return grp;
}

// Vegetation (all instanced): pines, round trees, bushes, grass tufts, flowers, loose stones. Kept off the road.
{
  const r = rng(5);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const sample = (minRoad, maxRoad = 1e9) => {
    for (let t = 0; t < 40; t++) {
      const gi = Math.floor(r() * terrain.res), gj = Math.floor(r() * terrain.res);
      const vi = gj * (terrain.res + 1) + gi;
      const rd = terrain.roadDist[vi];
      if (rd < minRoad || rd > maxRoad) continue;
      const j = terrain.cell;
      return [terrain.positions[vi * 3] + (r() - 0.5) * j, terrain.positions[vi * 3 + 1], terrain.positions[vi * 3 + 2] + (r() - 0.5) * j];
    }
    return null;
  };
  const scatter = (geo, mat, n, minRoad, maxRoad, place, colors, shadow = true) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const at = sample(minRoad, maxRoad);
      if (!at) continue;
      const [x, y, z] = at;
      const sc = place(s);
      q.setFromAxisAngle(Y, r() * 6.3);
      im.setMatrixAt(k, m.compose(p.set(x, y + sc.yOff, z), q, s));
      if (colors) im.setColorAt(k, colors[Math.floor(r() * colors.length)]);
      k++;
    }
    im.count = k;
    im.castShadow = shadow;
    im.receiveShadow = true;
    scene.add(im);
    return im;
  };
  const C = (...hex) => hex.map((h) => new THREE.Color(h));
  const white = flat(0xffffff);
  // Pines: two stacked cones
  const pine = new THREE.ConeGeometry(1.6, 3.6, 7);
  pine.translate(0, 1.8, 0);
  const pine2 = new THREE.ConeGeometry(1.15, 2.6, 7);
  pine2.translate(0, 3.6, 0);
  const pineGeo = mergeGeometries([pine, pine2]);
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.28, 1.4, 5);
  trunkGeo.translate(0, 0.7, 0);
  scatter(pineGeo, white, 900, 5, 1e9, (sv) => {
    const k = 0.7 + r() * 0.9;
    sv.set(k, k * (0.9 + r() * 0.3), k);
    return { yOff: 1.1 * k };
  }, C(0x2f8f4e, 0x3c9c55, 0x267a45, 0x4fa64c, 0x5f9e3a));
  // Round deciduous trees
  const canopy = new THREE.IcosahedronGeometry(1.7, 0);
  canopy.translate(0, 3.1, 0);
  const roundGeo = mergeGeometries([canopy, trunkGeo.clone().scale(1.2, 1.7, 1.2)]);
  const roundColors = C(0x7cbf4a, 0x9acb4e, 0xe0a43a, 0xd9773a, 0x6aae44);
  scatter(roundGeo, white, 450, 5, 1e9, (sv) => {
    const k = 0.7 + r() * 0.7;
    sv.set(k, k, k);
    return { yOff: -0.1 };
  }, roundColors);
  // Pine trunks: reuse pine positions by drawing short trunks under each pine
  {
    const im = new THREE.InstancedMesh(trunkGeo, flat(0x7a5232), 900);
    scene.children.filter((o) => o.isInstancedMesh && o.geometry === pineGeo).forEach((pm) => {
      for (let i = 0; i < pm.count; i++) {
        pm.getMatrixAt(i, m);
        m.decompose(p, q, s);
        im.setMatrixAt(i, m.compose(p.set(p.x, p.y - 1.1 * s.x, p.z), q, s));
      }
      im.count = pm.count;
    });
    im.castShadow = true;
    scene.add(im);
  }
  // Bushes
  scatter(new THREE.IcosahedronGeometry(0.9, 0), white, 900, 2.5, 60, (sv) => {
    const k = 0.5 + r() * 0.9;
    sv.set(k * 1.3, k * 0.8, k);
    return { yOff: 0.25 * k };
  }, C(0x4f9d48, 0x5fae4a, 0x3e8a40, 0x8bbf4a));
  // Grass tufts (no shadows: too many, too small)
  const tuft = mergeGeometries([0, 1, 2].map((i) => {
    const g = new THREE.ConeGeometry(0.09, 0.55, 3);
    g.translate(0, 0.27, 0);
    g.rotateZ((i - 1) * 0.35);
    g.translate((i - 1) * 0.08, 0, 0);
    return g;
  }));
  scatter(tuft, white, 9000, 1.2, 45, (sv) => {
    const k = 0.6 + r() * 0.9;
    sv.set(k, k, k);
    return { yOff: 0 };
  }, C(0x6fbf4a, 0x8ccf55, 0x5aa83f, 0xb8c45a), false);
  // Flowers
  scatter(new THREE.IcosahedronGeometry(0.11, 0), flat(0xffffff, { emissive: 0x222222 }), 2500, 1.5, 40, (sv) => {
    sv.set(1, 1, 1);
    return { yOff: 0.28 };
  }, C(0xffe14d, 0xffffff, 0xff8fb1, 0xb38cff, 0xff6b4a), false);
  // Loose decorative stones
  scatter(new THREE.DodecahedronGeometry(0.5, 0), flat(0xa39588), 500, 2, 1e9, (sv) => {
    const k = 0.4 + r() * 1.4;
    sv.set(k, k * 0.6, k * (0.8 + r() * 0.4));
    return { yOff: 0.05 };
  }, C(0x9a8f84, 0xb0a596, 0x8a8178));
}

// Clouds: soft flat-bottomed puffs
{
  const r = rng(9);
  const mat = flat(0xffc2d4, { roughness: 1, emissive: 0x6a2f56 }); // pink sunset clouds
  for (let i = 0; i < 26; i++) {
    const g = new THREE.Group();
    const n = 4 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(5 + r() * 6, 1), mat);
      b.position.set(k * 7 - n * 3.5, r() * 3, (r() - 0.5) * 8);
      b.scale.y = 0.6;
      g.add(b);
    }
    const a = r() * Math.PI * 2, d = 200 + r() * 600;
    g.position.set(Math.cos(a) * d, 110 + r() * 80, Math.sin(a) * d);
    g.rotation.y = r() * 3;
    scene.add(g);
  }
}

// ---------- Cargo meshes (rebuilt each run) ----------

function cargoMesh(item) {
  const [x, y, z] = item.size;
  const geo =
    item.shape === 'ball' ? new THREE.IcosahedronGeometry(x / 2, 1)
    : item.shape === 'cyl' ? new THREE.CylinderGeometry(x / 2, x / 2, y, 10)
    : new THREE.BoxGeometry(x, y, z);
  const m = new THREE.Mesh(geo, flat(item.color));
  if (item.id === 'plant') {
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), flat(0x3fa35a));
    leaves.position.y = 0.4;
    m.add(leaves);
  }
  if (item.id === 'melon') m.scale.set(1.25, 1, 1);
  m.castShadow = true;
  return m;
}

// Rocks (static)
{
  const s = createSim(RAPIER, { track, terrain, road }); // only to read rock layout; cheap and freed right away
  const mats = [flat(0x8d857b), flat(0x9e958a), flat(0x7a7268)];
  s.rocks.forEach((r, i) => {
    const pts = icoPoints(r.size, r.seed);
    const v = [];
    for (let k = 0; k < pts.length; k += 3) v.push(new THREE.Vector3(pts[k], pts[k + 1], pts[k + 2]));
    const m = new THREE.Mesh(new ConvexGeometry(v), mats[i % 3]);
    m.position.set(r.x, r.y, r.z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  });
  s.free();
}

// ---------- Game state ----------
const prefs = { vehicle: 'samurai', chosen: ['bottles', 'cooler', 'box', 'surf'], strapped: ['surf'], color: CAR_COLORS[0].hex, ...JSON.parse(localStorage.getItem('trepauto-prefs') ?? localStorage.getItem('ca-prefs') ?? '{}') };
let gear = 1;
let audio = null; // created on the first click (browsers block audio until a user gesture)
let sim = null, carView = null, cargoViews = [], strapLines = [];
// Dev helper: ?at=0.7 starts the run at 70% of the track.
const startIndex = Math.max(4, Math.floor((+new URLSearchParams(location.search).get('at') || 0) * (track.points.length - 1)));
let mode = 'menu'; // menu | play | end
const keys = new Set();

function startRun() {
  sim?.free();
  if (carView) scene.remove(carView.car);
  cargoViews.forEach((m) => scene.remove(m));
  strapLines.forEach((l) => scene.remove(l));
  sim = createSim(RAPIER, { vehicle: prefs.vehicle, chosen: prefs.chosen, strapped: prefs.strapped, track, terrain, road, startIndex });
  carView = buildCar(prefs.vehicle, prefs.color);
  gear = 1;
  scene.add(carView.car);
  cargoViews = sim.cargo.map((c) => {
    const m = cargoMesh(c.item);
    scene.add(m);
    return m;
  });
  strapLines = sim.cargo.map((c) => {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xff7a00 }));
    l.visible = c.strapped;
    l.frustumCulled = false;
    scene.add(l);
    return l;
  });
  lostSeen = new Set();
  brokeSeen = new Set();
  lugTime = 0;
  camState.init = false;
  prev = curr = null;
  renderCargoList();
}

// ---------- Menu ----------
function renderMenu() {
  $('vehicles').innerHTML = [
    ['samurai', 'Suzuki Samurai pickup', '4x4 liviana, caja abierta'],
    ['camino', 'Chevrolet El Camino', 'V8 larga y baja, suspensión dura: pica en las piedras'],
    [null, 'Moto trail', 'Próximamente'],
  ].map(([id, n, d]) => {
    const on = id === prefs.vehicle;
    return `<button class="opt ${on ? 'on' : ''} ${id ? '' : 'locked'}" ${id ? `data-vehicle="${id}"` : ''}><span class="name">${n}</span><span class="mark">${on ? '✓' : ''}</span><small>${d}</small></button>`;
  }).join('');
  $('colors').innerHTML = CAR_COLORS.map((c) => `<button class="swatch ${c.hex === prefs.color ? 'on' : ''}" data-color="${c.hex}" title="${c.name}" style="background:#${c.hex.toString(16).padStart(6, '0')}"></button>`).join('');
  $('tracks').innerHTML = `<button class="opt on"><span class="name">El Cerro</span><span class="mark">✓</span><small>1,5 km · asfalto → barro → rocas</small></button><button class="opt locked"><span class="name">Más pistas</span><span></span><small>Próximamente</small></button>`;
  $('items').innerHTML = ITEMS.map((it) => {
    const on = prefs.chosen.includes(it.id), st = prefs.strapped.includes(it.id);
    return `<div class="opt item ${on ? 'on' : ''}" data-id="${it.id}"><span class="name">${it.emoji} ${it.name}</span><span class="meta">${on ? `<button class="strap ${st ? 'on' : ''}" data-strap="${it.id}" title="Atar con pulpo">${st ? '◆ atado' : '◇ atar'}</button> ` : ''}${it.points} pts</span><small>${it.mass} kg · ${it.tip}</small></div>`;
  }).join('');
  const total = prefs.chosen.reduce((a, id) => a + ITEMS.find((i) => i.id === id).points, 0);
  $('loadInfo').textContent = `${prefs.chosen.length}/${MAX_ITEMS} ítems · ${prefs.strapped.length}/${MAX_STRAPS} pulpos · ${total} pts base`;
  $('start').disabled = prefs.chosen.length === 0;
  localStorage.setItem('trepauto-prefs', JSON.stringify(prefs));
}
$('vehicles').addEventListener('click', (e) => {
  const id = e.target.closest('[data-vehicle]')?.dataset.vehicle;
  if (!id || id === prefs.vehicle) return;
  prefs.vehicle = id;
  renderMenu();
  startRun(); // swap the parked car in the menu
});
$('colors').addEventListener('click', (e) => {
  const hex = +e.target.dataset.color;
  if (!hex && hex !== 0) return;
  prefs.color = hex;
  carView.paint.color.setHex(hex);
  renderMenu();
});
$('items').addEventListener('click', (e) => {
  const strap = e.target.closest('[data-strap]')?.dataset.strap;
  if (strap) {
    const i = prefs.strapped.indexOf(strap);
    if (i >= 0) prefs.strapped.splice(i, 1);
    else if (prefs.strapped.length < MAX_STRAPS) prefs.strapped.push(strap);
  } else {
    const id = e.target.closest('.item')?.dataset.id;
    if (!id) return;
    const i = prefs.chosen.indexOf(id);
    if (i >= 0) {
      prefs.chosen.splice(i, 1);
      prefs.strapped = prefs.strapped.filter((s) => s !== id);
    } else if (prefs.chosen.length < MAX_ITEMS) prefs.chosen.push(id);
  }
  renderMenu();
  startRun(); // live preview of the load on the parked car
});
const show = (m) => {
  mode = m;
  $('menu').hidden = m !== 'menu';
  $('hud').hidden = m !== 'play';
  $('end').hidden = m !== 'end';
};
$('start').onclick = () => {
  audio ??= createAudio();
  startRun();
  show('play');
};
$('again').onclick = () => {
  audio ??= createAudio();
  startRun();
  show('play');
};
$('back').onclick = () => {
  startRun();
  show('menu');
};

// ---------- HUD ----------
$('progressFill').style.background = `linear-gradient(90deg, ${SECTIONS.map((s, i) => {
  const c = `rgb(${s.color.map((v) => Math.round(v * 255)).join(',')})`;
  return `${c} ${(i ? SECTIONS[i - 1].until : 0) * 100}%, ${c} ${Math.min(1, s.until) * 100}%`;
}).join(',')})`;
function renderCargoList() {
  $('cargoList').innerHTML = sim.cargo.map((c) => `<div class="${c.lost ? 'lost' : ''}">${c.lost ? '<span class="red">✗</span>' : c.joint ? '<span class="aqua">◆</span>' : '<span class="dim">·</span>'} ${c.item.emoji} ${c.item.name}</div>`).join('');
}
let lostSeen = new Set(), brokeSeen = new Set(), lugTime = 0;
function toast(msg, cls = '') {
  const t = document.createElement('div');
  t.className = `toast ${cls}`;
  t.textContent = msg;
  $('toasts').append(t);
  setTimeout(() => t.remove(), 3000);
}

function endRun() {
  const s = sim.score();
  const won = sim.state.phase === 'won';
  $('endTitle').textContent =  won ? ' ✓ llegaste a la cima ' : ' ✗ run perdida ';
  $('end').classList.toggle('won', won);
  $('endReason').textContent = won ? `${s.kept}/${sim.cargo.length} ítems a salvo en ${sim.state.time.toFixed(1)} s` : `${sim.state.reason} · ${(sim.state.progress * 100).toFixed(0)}% del recorrido`;
  const total = won ? s.total : 0;
  $('scoreTable').innerHTML = won
    ? `<tr><td>Carga entregada</td><td>${s.cargoPts}</td></tr><tr><td>Bonus de tiempo</td><td>+${s.timeBonus}</td></tr><tr><td>Ítems perdidos</td><td>−${s.lostPenalty}</td></tr><tr class="total"><td>Total</td><td>${total}</td></tr>`
    : `<tr class="total"><td>Total</td><td>0</td></tr>`;
  const best = Math.max(total, +(localStorage.getItem('trepauto-best') ?? localStorage.getItem('ca-best')) || 0); // ca-*: keys from the old name
  localStorage.setItem('trepauto-best', best);
  $('best').textContent = `récord: ${best}`;
  show('end');
}

// ---------- Input ----------
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyM' && audio) toast(audio.toggleMute() ? 'sonido apagado [m]' : 'sonido prendido [m]');
  if (e.code === 'Enter' && mode === 'menu' && !$('start').disabled) $('start').click();
  if (e.code === 'KeyC' && mode === 'end') $('back').click();
  if (e.code === 'KeyR' && mode !== 'menu') {
    startRun();
    show('play');
  }
  if (mode === 'play') {
    if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) gear = +e.code.slice(5);
    if (['KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)) gear = Math.min(3, gear + 1);
    if (['KeyQ', 'ControlLeft'].includes(e.code)) gear = Math.max(1, gear - 1);
  }
  if (['ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
const input = () => ({
  throttle: (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
  steer: (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0),
  brake: keys.has('Space'),
  gear,
});

// ---------- Camera ----------
const camState = { init: false, pos: new THREE.Vector3(), look: new THREE.Vector3(), fwd: new THREE.Vector3(1, 0, 0), orbit: 0 };
const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();
function updateCamera(dt) {
  if (camState.frozen) return;
  const carPos = carView.car.position.clone();
  tmpQ.copy(carView.car.quaternion);
  const fwd = tmpV.set(1, 0, 0).applyQuaternion(tmpQ).setY(0).normalize();
  let wantPos, wantLook;
  if (mode === 'play') {
    camState.fwd.lerp(fwd, 1 - Math.exp(-dt * 2.5)).normalize();
    wantPos = carPos.clone().addScaledVector(camState.fwd, -9).add(new THREE.Vector3(0, 4.2, 0));
    wantLook = carPos.clone().addScaledVector(camState.fwd, 4).add(new THREE.Vector3(0, 0.8, 0));
  } else {
    // Menu / end: slow cinematic orbit around the parked car.
    camState.orbit += dt * 0.25;
    const r = mode === 'menu' ? 7.5 : 11;
    wantPos = carPos.clone().add(new THREE.Vector3(Math.cos(camState.orbit) * r, 2.8, Math.sin(camState.orbit) * r));
    wantLook = carPos.clone().add(new THREE.Vector3(mode === 'menu' ? 0 : 0, 0.6, 0));
  }
  if (!camState.init) {
    camState.pos.copy(wantPos);
    camState.look.copy(wantLook);
    camState.fwd.copy(fwd);
    camState.init = true;
  }
  camState.pos.lerp(wantPos, 1 - Math.exp(-dt * 3));
  camState.look.lerp(wantLook, 1 - Math.exp(-dt * 6));
  camera.position.copy(camState.pos);
  camera.lookAt(camState.look);
  sun.position.copy(carPos).addScaledVector(SUN_DIR, 150);
  sun.target.position.copy(carPos);
}

// ---------- Frame rate: keep 60 fps ----------
// If the last 1.5 s averaged under ~57 fps, drop one quality step (never back up: no flicker between levels).
const QUALITY = [
  () => (gtao.enabled = false), // ambient occlusion is the most expensive pass
  () => (setShadow(2048), renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25))),
  () => (setShadow(1024), renderer.setPixelRatio(1)),
  () => renderer.setPixelRatio(0.8),
];
function setShadow(n) {
  sun.shadow.mapSize.set(n, n);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
}
const fps = { level: lowGfx ? 3 : 0, sum: 0, frames: 0, shown: 0, warm: 60 }; // ?low already skips AO, big shadows and hi-dpi
function trackFps(dt) {
  if (fps.warm > 0) return fps.warm--; // ignore frames right after loading or a quality change
  fps.sum += dt;
  fps.frames++;
  if (fps.sum < 1.5) return;
  fps.shown = Math.round(fps.frames / fps.sum);
  $('fps').textContent = `${fps.shown} fps`;
  if (fps.shown < 57 && fps.level < QUALITY.length && !document.hidden) {
    QUALITY[fps.level++]();
    resize();
    fps.warm = 30;
  }
  fps.sum = fps.frames = 0;
}

// ---------- Loop ----------
// Physics runs at a fixed 60 Hz; rendering interpolates between the last two physics states so
// 120/144 Hz screens get smooth motion instead of repeated frames (the "vibration").
let acc = 0, last = performance.now();
const v3 = new THREE.Vector3();
const snap = () => ({
  bodies: [sim.chassis, ...sim.cargo.map((c) => c.body)].map((b) => {
    const t = b.translation(), r = b.rotation();
    return [new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion(r.x, r.y, r.z, r.w)];
  }),
  wheels: sim.car.wheels.map((_, i) => [sim.vehicle.wheelSuspensionLength(i) ?? sim.car.restLength, sim.vehicle.wheelRotation(i) ?? 0, sim.vehicle.wheelSteering(i) ?? 0]),
});
let prev = null, curr = null;
const lerpN = (a, b, t) => a + (b - a) * t;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  const inp = mode === 'play' ? input() : { throttle: 0, steer: 0, brake: true };
  if (!curr || curr.bodies.length !== sim.cargo.length + 1) prev = curr = snap();
  while (acc >= DT) {
    sim.step(inp);
    acc -= DT;
    prev = curr;
    curr = snap();
  }
  const alpha = acc / DT;

  // Sync meshes (interpolated)
  const [cp, cq] = curr.bodies[0], [pp, pq] = prev.bodies[0];
  carView.car.position.lerpVectors(pp, cp, alpha);
  carView.car.quaternion.slerpQuaternions(pq, cq, alpha);
  carView.wheels.forEach((w, i) => {
    const cw = sim.car.wheels[i], a = prev.wheels[i], b = curr.wheels[i];
    w.position.set(cw.x, sim.car.connectY - lerpN(a[0], b[0], alpha), cw.z);
    w.rotation.y = lerpN(a[2], b[2], alpha);
    w.userData.spin.rotation.z = -lerpN(a[1], b[1], alpha);
  });
  sim.cargo.forEach((c, i) => {
    const [bp, bq] = curr.bodies[i + 1], [ap, aq] = prev.bodies[i + 1];
    cargoViews[i].position.lerpVectors(ap, bp, alpha);
    cargoViews[i].quaternion.slerpQuaternions(aq, bq, alpha);
    const t = cargoViews[i].position;
    const line = strapLines[i];
    line.visible = !!c.joint;
    if (c.joint) {
      const a = c.joint.anchor1();
      v3.set(a.x, a.y, a.z).applyQuaternion(carView.car.quaternion).add(carView.car.position);
      line.geometry.attributes.position.setXYZ(0, v3.x, v3.y, v3.z);
      line.geometry.attributes.position.setXYZ(1, t.x, t.y, t.z);
      line.geometry.attributes.position.needsUpdate = true;
    }
  });
  updateCamera(dt);
  trackFps(dt);
  audio?.update(sim.state, Math.max(0, inp.throttle), dt, mode === 'play');
  if (audio) {
    let touching = 0, slam = 0;
    sim.car.wheels.forEach((_, i) => {
      if (sim.vehicle.wheelIsInContact(i)) touching++;
      slam = Math.max(slam, (prev.wheels[i][0] - curr.wheels[i][0]) / DT); // suspension compressing fast
    });
    audio.tires.update(sim.state.section.id, sim.state.speed, touching / 4, dt, mode === 'play');
    if (mode === 'play' && slam > 1.2) audio.tires.bump(Math.min(1, (slam - 1.2) / 3));
  }

  if (mode === 'play') {
    const st = sim.state;
    $('section').textContent = st.section.name;
    $('time').textContent = `${st.time.toFixed(1)}s`;
    $('speed').textContent = `${Math.abs(Math.round(st.speed * 3.6))} km/h`;
    $('marker').style.left = `calc(${st.progress * 100}% - 3px)`;
    $('warn').hidden = st.offRoad <= 0;
    $('gear').textContent = st.speed < -0.3 ? 'R' : st.gear;
    $('gear').classList.toggle('lug', st.lugging && st.gear === 3);
    lugTime = st.lugging && st.gear === 3 ? lugTime + dt : 0;
    if (lugTime > 1.5) (toast('▲ en 3ra no sube: bajá a 2da o 1ra', 'yellow'), (lugTime = -6)); // then stay quiet for a while
    $('rpmFill').style.width = `${Math.min(100, st.rpm * 90)}%`;
    $('rpmFill').classList.toggle('red', st.rpm > 1);
    $('rpmFill').classList.toggle('hot', st.rpm > 0.8);
    let changed = false;
    sim.cargo.forEach((c) => {
      if (c.lost && !lostSeen.has(c)) (lostSeen.add(c), toast(`✗ se cayó: ${c.item.emoji} ${c.item.name}`), audio?.thud(1), (changed = true));
      if (c.broke && !brokeSeen.has(c)) (brokeSeen.add(c), toast(`▲ se cortó el pulpo: ${c.item.emoji} ${c.item.name}`, 'yellow'), audio?.thud(0.7), (changed = true));
    });
    if (changed) renderCargoList();
    if (st.phase === 'won' || st.phase === 'lost') endRun();
  }
  if (lowGfx) renderer.render(scene, camera);
  else composer.render(dt);
  requestAnimationFrame(frame);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
if (new URLSearchParams(location.search).has('debug')) window.__trepauto = { THREE, scene, camera, sun, getSim: () => sim, getAudio: () => audio, freeze: (v) => (camState.frozen = v) };
resize();
renderMenu();
startRun();
show('menu');
$('loading').remove();
requestAnimationFrame(frame);
