// Suzuki Samurai-style pickup, procedural low poly. Local frame: +x forward, +y up, z sideways.
import * as THREE from 'three';
import { CAR } from './sim.js';

export const CAR_COLORS = [
  { name: 'Rojo', hex: 0xc8322b },
  { name: 'Blanco', hex: 0xeeeae0 },
  { name: 'Amarillo', hex: 0xf2c12e },
  { name: 'Verde militar', hex: 0x5f6e3c },
  { name: 'Azul', hex: 0x2f5d9e },
  { name: 'Arena', hex: 0xd8c39a },
  { name: 'Naranja', hex: 0xe8742a },
  { name: 'Negro', hex: 0x2c2c2e },
];

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, ...o });

// Extrude a side silhouette (x,y) across z, centered on z0.
function extrude(points, depth, z0, material, bevel = 0.025) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8 });
  geo.translate(0, 0, z0 - depth / 2);
  return new THREE.Mesh(geo, material);
}

// Side panel outline with wheel arch cutouts.
function sideOutline() {
  const pts = [];
  const bottom = -0.2;
  const arch = (cx, r) => {
    const dy = bottom - CAR.wheelCenterY;
    const half = Math.sqrt(r * r - dy * dy);
    const a0 = Math.atan2(dy, -half), a1 = Math.atan2(dy, half); // ~154deg -> ~26deg, over the top
    for (let i = 0; i <= 10; i++) {
      const ang = a0 + ((a1 - a0) * i) / 10;
      pts.push([cx + Math.cos(ang) * r, CAR.wheelCenterY + Math.sin(ang) * r]);
    }
  };
  pts.push([-1.72, bottom]);
  arch(CAR.wheels[2].x / CAR.scale.x, 0.5);
  arch(CAR.wheels[0].x / CAR.scale.x, 0.5);
  pts.push([1.72, bottom], [1.75, 0.3], [1.7, 0.4], [0.45, 0.43], [0.3, 0.43], [-1.72, 0.43]);
  return pts;
}

export function buildCar(colorHex = CAR_COLORS[0].hex) {
  const car = new THREE.Group();
  const body = new THREE.Group(); // modelled at Samurai proportions, scaled boxier (see CAR.scale)
  body.scale.set(CAR.scale.x, 1, CAR.scale.z);
  car.add(body);
  const paint = mat(colorHex, { roughness: 0.45, metalness: 0.05 });
  const black = mat(0x232323, { roughness: 0.85 });
  const trim = mat(0x3a3a3a);
  const chrome = mat(0xd8d8d8, { roughness: 0.3, metalness: 0.6 });
  const glass = mat(0x9fc8e0, { roughness: 0.05, transparent: true, opacity: 0.35 });
  const seatM = mat(0x4a4038, { roughness: 1 });
  const add = (m, x = 0, y = 0, z = 0) => (m.position.set(x, y, z), body.add(m), m);
  const box = (w, h, d, m, x, y, z) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z);

  // Body sides (with arches) + floor tub + hood block
  const outline = sideOutline();
  for (const s of [-1, 1]) add(extrude(outline, 0.05, s * 0.71, paint));
  box(3.42, 0.2, 1.3, trim, 0, -0.11, 0); // underbody tub (inside the arches)
  add(extrude([[0.45, 0.0], [1.72, 0.0], [1.75, 0.3], [1.7, 0.41], [0.45, 0.44]], 1.38, 0, paint, 0.03)); // hood / engine bay
  box(1.28, 0.02, 1.36, mat(0x2e2e2e, { roughness: 1 }), -1.08, 0.01, 0); // bed liner
  box(0.05, 0.3, 1.38, paint, -1.72, 0.15, 0); // tailgate
  box(0.05, 0.62, 1.38, paint, -0.42, 0.31, 0); // bulkhead behind seats
  // Side stripe
  for (const s of [-1, 1]) box(3.2, 0.06, 0.012, mat(0xf2efe6, { roughness: 0.6 }), -0.05, 0.24, s * 0.765);

  // Front: grille with slats, square headlights, bumper, indicators
  box(0.04, 0.3, 0.9, black, 1.77, 0.18, 0);
  for (let i = 0; i < 5; i++) box(0.05, 0.025, 0.86, chrome, 1.785, 0.07 + i * 0.055, 0);
  for (const s of [-1, 1]) {
    box(0.05, 0.2, 0.22, chrome, 1.775, 0.19, s * 0.56);
    box(0.06, 0.15, 0.17, mat(0xfff7d6, { emissive: 0xfff0b0, emissiveIntensity: 0.6 }), 1.79, 0.19, s * 0.56);
    box(0.05, 0.06, 0.12, mat(0xff9a2e, { emissive: 0x803000, emissiveIntensity: 0.5 }), 1.78, 0.03, s * 0.6);
    box(0.06, 0.12, 0.1, mat(0xd22020, { emissive: 0x500000, emissiveIntensity: 0.6 }), -1.75, 0.3, s * 0.6); // tail lights
  }
  box(0.14, 0.16, 1.62, black, 1.86, -0.1, 0); // steel bumper
  box(0.1, 0.12, 1.5, black, -1.8, -0.12, 0); // rear bumper
  box(0.12, 0.04, 0.12, chrome, 1.95, -0.1, 0.3); // tow hook

  // Fender flares
  for (const w of CAR.wheels) {
    const flare = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 4, 10, Math.PI), black);
    flare.scale.set(1, 1, 1.8);
    add(flare, w.x / CAR.scale.x, CAR.wheelCenterY, Math.sign(w.z) * 0.75);
  }
  // Side steps
  for (const s of [-1, 1]) box(1.0, 0.04, 0.16, black, 0.02, -0.22, s * 0.78);

  // Open cab: seats, dash, steering wheel, windshield frame, roll bar
  for (const s of [-1, 1]) {
    box(0.42, 0.12, 0.44, seatM, -0.05, 0.16, s * 0.32);
    const back = box(0.1, 0.5, 0.44, seatM, -0.28, 0.42, s * 0.32);
    back.rotation.z = 0.12;
  }
  box(0.2, 0.22, 1.34, trim, 0.4, 0.5, 0); // dashboard
  const wheel = add(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 4, 10), black), 0.22, 0.66, 0.32);
  wheel.rotation.y = Math.PI / 2;
  wheel.rotation.x = 0.5;
  const ws = new THREE.Group();
  ws.position.set(0.5, 0.44, 0);
  ws.rotation.z = 0.32; // raked back
  body.add(ws);
  const frame = (w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint);
    m.position.set(x, y, z);
    ws.add(m);
  };
  frame(0.05, 0.62, 0.05, 0, 0.31, 0.68);
  frame(0.05, 0.62, 0.05, 0, 0.31, -0.68);
  frame(0.05, 0.06, 1.42, 0, 0.62, 0);
  const pane = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.56, 1.3), glass);
  pane.position.set(0, 0.31, 0);
  ws.add(pane);
  for (const s of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.14), black);
    mirror.position.set(0.02, 0.2, s * 0.8);
    ws.add(mirror);
  }
  const bar = mat(0x2a2a2a, { roughness: 0.5, metalness: 0.4 });
  for (const s of [-1, 1]) box(0.07, 0.75, 0.07, bar, -0.4, 0.78, s * 0.62);
  box(0.07, 0.07, 1.31, bar, -0.4, 1.15, 0);
  for (const s of [-1, 1]) {
    const diag = box(0.06, 0.62, 0.06, bar, -0.65, 0.68, s * 0.62);
    diag.rotation.z = 0.62; // braces down to the bed
  }
  // Snorkel on the right fender
  box(0.09, 0.85, 0.09, black, 0.62, 0.78, -0.76);
  box(0.16, 0.09, 0.09, black, 0.66, 1.2, -0.76);

  car.traverse((o) => {
    if (o.isMesh && o.material !== glass) o.castShadow = o.receiveShadow = true;
  });

  // Wheels: chunky tire with tread lugs + white steel rim
  const tireM = mat(0x262626, { roughness: 0.95 });
  const rimM = mat(0xeeeeee, { roughness: 0.4, metalness: 0.3 });
  const lugGeo = new THREE.BoxGeometry(0.09, 0.05, 0.29);
  const wheels = CAR.wheels.map((cw) => {
    const w = new THREE.Group();
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(CAR.wheelRadius - 0.03, CAR.wheelRadius - 0.03, 0.27, 14), tireM);
    tire.rotation.x = Math.PI / 2;
    spin.add(tire);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireM);
      lug.position.set(Math.cos(a) * (CAR.wheelRadius - 0.02), Math.sin(a) * (CAR.wheelRadius - 0.02), 0);
      lug.rotation.z = a + Math.PI / 2;
      spin.add(lug);
    }
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.285, 8), rimM);
    rim.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 6), chrome);
    cap.rotation.x = Math.PI / 2;
    spin.add(rim, cap);
    spin.traverse((o) => o.isMesh && (o.castShadow = true));
    w.add(spin);
    w.userData.spin = spin;
    car.add(w);
    return w;
  });
  return { car, wheels, paint };
}
