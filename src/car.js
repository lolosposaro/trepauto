// Procedural low poly vehicles. Local frame: +x forward, +y up, z sideways.
import * as THREE from 'three';
import { CAR, CAMINO } from './sim.js';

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

// Wheel arch: points over the top of a circle of radius r centered at (cx, spec.wheelCenterY), cut at y = bottom.
function arch(pts, spec, cx, r, bottom) {
  const dy = bottom - spec.wheelCenterY;
  const half = Math.sqrt(r * r - dy * dy);
  const a0 = Math.atan2(dy, -half), a1 = Math.atan2(dy, half); // ~154deg -> ~26deg, over the top
  for (let i = 0; i <= 10; i++) {
    const ang = a0 + ((a1 - a0) * i) / 10;
    pts.push([cx + Math.cos(ang) * r, spec.wheelCenterY + Math.sin(ang) * r]);
  }
}

// Side panel outline with wheel arch cutouts.
function sideOutline() {
  const pts = [];
  const bottom = -0.2;
  pts.push([-1.72, bottom]);
  arch(pts, CAR, CAR.wheels[2].x / CAR.scale.x, 0.5, bottom);
  arch(pts, CAR, CAR.wheels[0].x / CAR.scale.x, 0.5, bottom);
  pts.push([1.72, bottom], [1.75, 0.3], [1.7, 0.4], [0.45, 0.43], [0.3, 0.43], [-1.72, 0.43]);
  return pts;
}

export const buildCar = (vehicle, colorHex = CAR_COLORS[0].hex) => (vehicle === 'camino' ? buildCamino(colorHex) : buildSamurai(colorHex));

function buildSamurai(colorHex) {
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
  const wheels = buildWheels(car, CAR, { lugs: 14, width: 0.27, rim: mat(0xeeeeee, { roughness: 0.4, metalness: 0.3 }), rimR: 0.19, cap: chrome });
  return { car, wheels, paint };
}

function buildWheels(car, spec, { lugs, width, rim: rimM, rimR, cap: capM, sidewall = 0 }) {
  const tireM = mat(0x262626, { roughness: 0.95 });
  const lugGeo = new THREE.BoxGeometry(0.09, 0.05, width + 0.02);
  const R = spec.wheelRadius;
  return spec.wheels.map(() => {
    const w = new THREE.Group();
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(R - (lugs ? 0.03 : 0), R - (lugs ? 0.03 : 0), width, 14), tireM);
    tire.rotation.x = Math.PI / 2;
    spin.add(tire);
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireM);
      lug.position.set(Math.cos(a) * (R - 0.02), Math.sin(a) * (R - 0.02), 0);
      lug.rotation.z = a + Math.PI / 2;
      spin.add(lug);
    }
    if (sidewall) {
      // raised white letters look: thin white ring on the outer sidewall
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R - 0.07, 0.012, 3, 18), mat(0xeeeae0));
      ring.position.z = width / 2;
      spin.add(ring);
      const ring2 = ring.clone();
      ring2.position.z = -width / 2;
      spin.add(ring2);
    }
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, width + 0.015, 10), rimM);
    rim.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, width + 0.03, 6), capM);
    cap.rotation.x = Math.PI / 2;
    spin.add(rim, cap);
    spin.traverse((o) => o.isMesh && (o.castShadow = true));
    w.add(spin);
    w.userData.spin = spin;
    car.add(w);
    return w;
  });
}

// El Camino-style coupe utility, late 70s: long flat hood, quad square headlights, wide chrome grille,
// low cab with sloped "flying buttress" sail panels into a shallow bed, chrome bumpers, rally wheels.
function buildCamino(colorHex) {
  const car = new THREE.Group();
  const paint = mat(colorHex, { roughness: 0.35, metalness: 0.15 });
  const black = mat(0x1f1f1f, { roughness: 0.85 });
  const chrome = mat(0xe8e8e8, { roughness: 0.25, metalness: 0.35 }); // no env map: high metalness would read as dark grey
  const glass = mat(0x9fc8e0, { roughness: 0.05, transparent: true, opacity: 0.4 });
  const vinyl = mat(0x2a2522, { roughness: 0.6 }); // vinyl roof, very 70s
  const seatM = mat(0x6b4a33, { roughness: 1 });
  const add = (m, x = 0, y = 0, z = 0) => (m.position.set(x, y, z), car.add(m), m);
  const box = (w, h, d, m, x, y, z) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z);

  // Body sides: one long slab from nose to tail, beltline at bed-rail height, arches cut out
  const bottom = -0.18;
  const side = [[-2.15, bottom]];
  arch(side, CAMINO, CAMINO.wheels[2].x, 0.45, bottom);
  arch(side, CAMINO, CAMINO.wheels[0].x, 0.45, bottom);
  side.push([2.15, bottom], [2.2, 0.28], [2.16, 0.42], [0.65, 0.48], [-2.15, 0.48]);
  for (const s of [-1, 1]) add(extrude(side, 0.05, s * 0.79, paint));
  box(4.24, 0.2, 1.5, black, 0, -0.1, 0); // underbody
  add(extrude([[0.65, 0.0], [2.15, 0.0], [2.2, 0.28], [2.16, 0.42], [0.65, 0.48]], 1.56, 0, paint, 0.02)); // long hood
  box(1.4, 0.02, 0.5, mat(0x000000, { roughness: 0.5 }), 1.45, 0.465, 0).rotation.z = -0.03; // hood bulge shadow line
  box(1.4, 0.04, 0.46, paint, 1.45, 0.47, 0).rotation.z = -0.03; // power bulge
  box(1.42, 0.02, 1.5, mat(0x2e2e2e, { roughness: 1 }), -1.37, 0.01, 0); // bed floor
  box(0.05, 0.44, 1.56, paint, -2.12, 0.22, 0); // tailgate
  for (const s of [-1, 1]) box(1.5, 0.03, 0.08, chrome, -1.37, 0.5, s * 0.77); // bed rail caps
  // Chrome belt / rocker trim and a two-tone lower stripe
  for (const s of [-1, 1]) {
    box(4.2, 0.025, 0.012, chrome, 0, 0.42, s * 0.82);
    box(3.0, 0.09, 0.012, mat(0xf2efe6, { roughness: 0.6 }), -0.05, 0.05, s * 0.82);
  }

  // Cab: doors up to the beltline are the body sides; greenhouse on top
  const cab = new THREE.Group();
  cab.position.set(0, 0.48, 0);
  car.add(cab);
  const cabBox = (w, h, d, m, x, y, z) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    cab.add(b);
    return b;
  };
  cabBox(0.95, 0.05, 1.42, vinyl, -0.12, 0.48, 0); // roof
  const ws = cabBox(0.03, 0.55, 1.38, glass, 0.52, 0.24, 0); // windshield, raked
  ws.rotation.z = 0.75;
  ws.position.x = 0.5;
  for (const s of [-1, 1]) {
    const a = cabBox(0.05, 0.6, 0.05, paint, 0.5, 0.24, s * 0.7); // A pillars
    a.rotation.z = 0.75;
    cabBox(0.7, 0.42, 0.02, glass, -0.05, 0.25, s * 0.77); // side windows
    cabBox(0.05, 0.46, 0.05, paint, -0.42, 0.24, s * 0.74); // B pillar
    // Sail panel ("flying buttress"): roof edge sloping down onto the bed rail
    const sail = add(extrude([[-0.58, 0.96], [-0.58, 0.48], [-1.05, 0.48]], 0.05, s * 0.75, paint, 0.01));
    sail.castShadow = true;
  }
  cabBox(0.03, 0.4, 1.2, glass, -0.6, 0.24, 0); // rear window (vertical, between the sails)
  cabBox(0.05, 0.5, 1.5, paint, -0.6, 0.0, 0).position.y = -0.22; // cab back wall below the beltline
  box(0.05, 0.48, 1.5, paint, -0.62, 0.24, 0); // front wall of the bed
  // Interior: bench seat, dash, wheel
  box(0.4, 0.12, 1.3, seatM, -0.15, 0.32, 0);
  box(0.1, 0.45, 1.3, seatM, -0.38, 0.58, 0).rotation.z = 0.15;
  box(0.25, 0.18, 1.4, black, 0.4, 0.6, 0);
  const wheel = add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 4, 12), black), 0.25, 0.72, 0.35);
  wheel.rotation.y = Math.PI / 2;
  wheel.rotation.x = 0.4;

  // Front: wide grille in a chrome frame, quad square headlights, parking lights, chrome bumper
  box(0.04, 0.26, 1.3, black, 2.2, 0.19, 0);
  for (let i = 0; i < 6; i++) box(0.045, 0.02, 0.86, chrome, 2.215, 0.1 + i * 0.04, 0); // grille bars between the lamps
  box(0.05, 0.03, 1.36, chrome, 2.215, 0.33, 0);
  box(0.05, 0.03, 1.36, chrome, 2.215, 0.05, 0);
  const lamp = mat(0xfff7d6, { emissive: 0xfff0b0, emissiveIntensity: 0.6 });
  for (const s of [-1, 1]) {
    for (const k of [0, 1]) {
      box(0.05, 0.15, 0.15, chrome, 2.21, 0.19, s * (0.5 + k * 0.17));
      box(0.06, 0.11, 0.11, lamp, 2.225, 0.19, s * (0.5 + k * 0.17));
    }
    box(0.05, 0.05, 0.2, mat(0xff9a2e, { emissive: 0x803000, emissiveIntensity: 0.5 }), 2.22, -0.04, s * 0.55); // parking lights in the bumper
    // Wide horizontal tail lights in the rear panel
    box(0.05, 0.1, 0.42, mat(0xd22020, { emissive: 0x500000, emissiveIntensity: 0.6 }), -2.16, 0.3, s * 0.5);
    box(0.06, 0.05, 0.05, chrome, 0.35, 0.55, s * 0.82); // mirrors
  }
  box(0.14, 0.12, 1.72, chrome, 2.28, -0.08, 0); // front bumper
  box(0.12, 0.12, 1.7, chrome, -2.2, -0.08, 0); // rear bumper
  box(0.05, 0.08, 1.2, black, -2.19, -0.2, 0); // exhaust/valance shadow
  for (const s of [-1, 1]) {
    const pipe = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 6), chrome), -2.2, -0.2, s * 0.45);
    pipe.rotation.z = Math.PI / 2; // dual exhaust
  }

  car.traverse((o) => {
    if (o.isMesh && o.material !== glass) o.castShadow = o.receiveShadow = true;
  });
  // Rally wheels: body-color-ish silver rims, street tires with white letter rings
  const wheels = buildWheels(car, CAMINO, { lugs: 0, width: 0.25, rim: mat(0xb8b8b8, { roughness: 0.35, metalness: 0.6 }), rimR: 0.21, cap: chrome, sidewall: true });
  return { car, wheels, paint };
}
