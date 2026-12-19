/**
 * VOLTMAUL and KAGEBLADE models, in the pistol rig's weapon space (the right
 * hand closes on the pistol grip: weapons/models/pistol.js gripR).
 *
 * Both are built along a local frame where the handle runs up +Y and "ahead"
 * is -Z, then tipped back by the pistol grip's rake (GRIP_RAKE) and moved
 * onto the grip (GRIP_C), so the hand that holds a pistol holds these.
 *
 * VOLTMAUL: a hexagonal graphite head across the top of a long steel handle,
 * one flat striking face forward, two short lightning-rod prongs at the back,
 * three copper coil bands round the middle with cyan light in the grooves,
 * orange grip tape, a copper ring at the neck and a glowing capacitor capsule
 * at the pommel. No straps, no runes.
 *
 * KAGEBLADE: a black blade with a red edge line, a square dark guard, a long
 * wrapped handle, a little bell on a cord at the pommel.
 */
import * as THREE from 'three';
import { Assembly, box, rodZ } from '../geometry.js';

/** the pistol grip's rake (rad) and the point on its axis the hand closes round */
export const GRIP_RAKE = -0.32;
export const GRIP_C = [0, -0.04, 0.035];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/** the handle frame -> weapon space */
function gripMatrix(out = new THREE.Matrix4()) {
  _q.setFromEuler(_e.set(GRIP_RAKE, 0, 0));
  return out.compose(_p.fromArray(GRIP_C), _q, _s);
}
const GRIP_M = gripMatrix();

/** Add `geo` placed by `t` in the handle frame (y up the handle, -z ahead). */
function put(a, geo, mat, t = {}) {
  const g = geo.clone();
  _q.setFromEuler(_e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, 'XYZ'));
  _m.compose(_p.set(t.x ?? 0, t.y ?? 0, t.z ?? 0), _q, _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1));
  g.applyMatrix4(_m);
  g.applyMatrix4(GRIP_M);
  _s.set(1, 1, 1);
  a.add(g, mat);
  geo.dispose?.();
}

const rodY = (r0, r1, len, seg = 12) => new THREE.CylinderGeometry(r1, r0, len, seg);
const hexZ = (r, len) => {
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  g.rotateX(Math.PI / 2);
  g.rotateZ(Math.PI / 6); // a flat on top
  return g;
};
const ringZ = (r, tube, seg = 6) => new THREE.TorusGeometry(r, tube, 4, seg);

/** head centre up the handle, metres */
export const MAUL_HEAD_Y = 0.25;
export const MAUL_HEAD_LEN = 0.2;

/** The whole hammer (head, handle, pommel) as one part: it hides while thrown. */
export function maulPart(name = 'lp-maul') {
  const a = new Assembly(name);
  const hy = MAUL_HEAD_Y, L = MAUL_HEAD_LEN, R = 0.062;
  // handle: steel, from the pommel up into the head
  put(a, rodY(0.011, 0.011, 0.44, 10), 'lp_metal', { y: 0.03 });
  // orange grip tape where the hand closes, in wraps
  for (let i = 0; i < 6; i++) put(a, rodY(0.0135, 0.0135, 0.022, 10), 'lp_accent', { y: -0.07 + i * 0.026 });
  // copper ring at the neck, under the head
  put(a, rodY(0.016, 0.014, 0.02, 10), 'lp_copper', { y: hy - R - 0.012 });
  // the capacitor capsule at the pommel: a glowing cell in a dark cage
  put(a, rodY(0.017, 0.017, 0.045, 10), 'lp_glow', { y: -0.215 });
  put(a, rodY(0.02, 0.016, 0.012, 10), 'lp_dark', { y: -0.24 });
  put(a, rodY(0.016, 0.02, 0.012, 10), 'lp_dark', { y: -0.19 });
  for (let i = 0; i < 4; i++) {
    const r = (i / 4) * Math.PI * 2 + Math.PI / 4;
    put(a, box(0.004, 0.045, 0.004, 0), 'lp_dark', { x: Math.cos(r) * 0.018, y: -0.215, z: Math.sin(r) * 0.018 });
  }
  // the head: a hexagonal stone prism across the top
  put(a, hexZ(R, L), 'lp_body', { y: hy });
  // flat striking face, a step proud of the stone, forward
  put(a, hexZ(R * 1.06, 0.026), 'lp_dark', { y: hy, z: -L / 2 - 0.006 });
  put(a, hexZ(R * 0.7, 0.008), 'lp_metal', { y: hy, z: -L / 2 - 0.02 });
  // back end cap
  put(a, hexZ(R * 1.02, 0.02), 'lp_dark', { y: hy, z: L / 2 + 0.004 });
  // three copper coils round the middle, cyan light in the grooves between
  for (let i = -1; i <= 1; i++) put(a, hexZ(R * 1.1, 0.022), 'lp_copper', { y: hy, z: i * 0.042 });
  for (const z of [-0.021, 0.021]) put(a, hexZ(R * 1.02, 0.012), 'lp_glow', { y: hy, z });
  // two short lightning-rod prongs off the back, splayed a little
  for (const sx of [-1, 1]) {
    put(a, rodY(0.009, 0.004, 0.075, 6), 'lp_metal', { x: sx * 0.026, y: hy + 0.012, z: L / 2 + 0.04, rx: Math.PI / 2 + 0.35, rz: -sx * 0.18 });
    put(a, rodY(0.006, 0.006, 0.012, 6), 'lp_glow', { x: sx * 0.03, y: hy + 0.04, z: L / 2 + 0.075 });
  }
  return a;
}

/** How long the blade is from the guard (m), and where the guard sits up the handle. */
export const BLADE_LEN = 0.66;
export const GUARD_Y = 0.1;

/** KAGEBLADE: one part, always in hand. */
export function bladeBody(name = 'lp-blade') {
  const a = new Assembly(name);
  // handle: a long dark wrap with orange diamonds peeking through, a dark cap
  put(a, rodY(0.0135, 0.0135, 0.23, 8), 'lp_dark', { y: -0.015 });
  for (let i = 0; i < 6; i++) put(a, box(0.02, 0.012, 0.02, 0.001), 'lp_accent', { y: -0.11 + i * 0.036, ry: Math.PI / 4 });
  put(a, rodY(0.016, 0.014, 0.02, 8), 'lp_metal', { y: -0.135 });
  // the little bell on its cord under the pommel
  put(a, box(0.003, 0.03, 0.003, 0), 'lp_accent', { y: -0.16, z: 0.004 });
  put(a, new THREE.SphereGeometry(0.011, 8, 6), 'lp_copper', { y: -0.18, z: 0.004 });
  // collar and a square guard with rounded corners
  put(a, rodY(0.016, 0.016, 0.016, 8), 'lp_copper', { y: GUARD_Y - 0.012 });
  put(a, box(0.074, 0.01, 0.06, 0.004), 'lp_metal', { y: GUARD_Y });
  // the blade: a long, slightly curved wedge, black with a red edge line along the front
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const u0 = i / segs, u1 = (i + 1) / segs;
    const len = BLADE_LEN / segs;
    const y = GUARD_Y + 0.008 + (u0 + u1) * 0.5 * BLADE_LEN;
    const curve = (u) => 0.045 * u * u; // sweeps back toward the tip
    const z = curve((u0 + u1) / 2);
    const w = 0.03 * (1 - 0.45 * u1) + 0.004;
    const tilt = Math.atan2(curve(u1) - curve(u0), len);
    put(a, box(0.006, len * 1.02, w, 0.0008), 'lp_body', { y, z, rx: tilt });
    put(a, box(0.0035, len * 1.02, 0.004, 0), 'lp_glow', { y, z: z - w / 2 - 0.0005, rx: tilt });
  }
  // the tip: a short point
  const tip = new THREE.ConeGeometry(0.012, 0.05, 4);
  tip.scale(0.4, 1, 1);
  put(a, tip, 'lp_body', { y: GUARD_Y + BLADE_LEN + 0.03, z: 0.045 - 0.006 });
  return a;
}

/** Nothing to hold: a speck inside the palm, for rig parts these have no use for. */
export function speck(name) {
  const a = new Assembly(name);
  a.add(box(0.002, 0.002, 0.002, 0), 'lp_dark', { x: 0.03, y: -0.01, z: 0.07 });
  return a;
}

/** Where the head's centre is, in weapon space (the muzzle node: throws leave from here). */
export function maulHeadPoint() {
  return new THREE.Vector3(0, MAUL_HEAD_Y, 0).applyMatrix4(GRIP_M).toArray();
}

/** The blade's middle, in weapon space. */
export function bladeMidPoint() {
  return new THREE.Vector3(0, GUARD_Y + BLADE_LEN * 0.6, 0.02).applyMatrix4(GRIP_M).toArray();
}

/**
 * The hammer for the world (thrown, stuck, someone else's): the same model,
 * centred on the head, `scale` times as big (it must read at range), with
 * plain materials. The handle trails along +Y.
 */
const WORLD_COL = {
  lp_body: [0x3b4049, 0.6, 0.2], lp_dark: [0x1c1f24, 0.55, 0.3], lp_metal: [0x9aa3ad, 0.35, 0.75],
  lp_copper: [0xc8743a, 0.35, 0.8], lp_accent: [0xff7a1f, 0.5, 0.1], lp_glow: [0x6ff4ff, 0.3, 0],
};
const _wm = new Map();
function worldMat(key) {
  if (!_wm.has(key)) {
    const c = WORLD_COL[key] ?? WORLD_COL.lp_body;
    const m = new THREE.MeshStandardMaterial({ color: c[0], roughness: c[1], metalness: c[2] });
    if (key === 'lp_glow') {
      m.emissive = new THREE.Color(c[0]);
      m.emissiveIntensity = 2.2;
    }
    m.name = `maul_${key}`;
    _wm.set(key, m);
  }
  return _wm.get(key);
}
export function glowMat() {
  return worldMat('lp_glow');
}

export function buildWorldMaul(scale = 1.7) {
  const g = new THREE.Group();
  g.name = 'voltmaul-world';
  const inner = new THREE.Group();
  const map = maulPart('lp-maul-world').build();
  const inv = new THREE.Matrix4().copy(GRIP_M).invert();
  // back into the handle frame, then centre on the head
  for (const [key, geo] of map) {
    geo.applyMatrix4(inv);
    geo.translate(0, -MAUL_HEAD_Y, 0);
    const mesh = new THREE.Mesh(geo, worldMat(key.startsWith('lp_accent') ? 'lp_accent' : key));
    mesh.castShadow = false;
    inner.add(mesh);
  }
  inner.scale.setScalar(scale);
  g.add(inner);
  return g;
}
