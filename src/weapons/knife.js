/**
 * MELEE — the combat knife: its model (built in Blender, tools/blender/knife.py,
 * stored as src/weapons/models/knife.json), its first-person motions and its
 * hits.
 *
 *   3 / KNIFE button     take the knife out (1: secondary, 2: primary, swap or
 *                        the KNIFE button again: back to the gun)
 *   FIRE (left click)    light combo of four: diagonal down, backhand across,
 *                        rising thrust, diagonal down (then round again)
 *   ADS (right click)    heavy: flip to a reverse grip, thrust, hold, flip back
 *   R / Y                inspect: twirl, both faces, the spine, up close
 *
 * The motions (src/weapons/knife-clips.js) follow the reference clips frame by
 * frame. Only the knife hand is shown: no arm, no free hand.
 *
 * Hits are judged here (a short fan of rays from the eye at the moment the
 * blade crosses the middle of the screen) and reported like a bullet would be:
 * `weapon:fire` (melee: true, so no flash, no gunshot) then `damage:dealt` per
 * actor struck. The duel / party code claims those hits from the host, which
 * checks them against KNIFE (damage cap, swing rate, reach).
 *
 *   melee.active         the knife is out
 *   melee.equip(on)
 *   melee.view(on)       killcam: show it without taking it (no input, no hits)
 *   melee.swing(kind)    'light' | 'heavy' (killcam replays them)
 */
import * as THREE from 'three';
import KNIFE_MODEL from './models/knife.json';
import KARAMBIT_MODEL from './models/karambit.json';
import BUTTERFLY_MODEL from './models/butterfly.json';
import { Arm } from './hands.js';
import { KNIFE_CLIPS, STRIKE, TRAIL, COMBO, CHAIN_AT } from './knife-clips.js';
import { KARAMBIT_SET } from './karambit-clips.js';
import { BUTTERFLY_SET } from './butterfly-clips.js';

export { KNIFE_CLIPS };

/** The combat knife's motions (a forward grip, spun about the middle of the grip). */
const KNIFE_SET = { clips: KNIFE_CLIPS, strike: STRIKE, trail: TRAIL, combo: COMBO, chainAt: CHAIN_AT };

export const KNIFE = {
  id: 'knife',
  label: 'KNIFE',
  light: 50, // two light hits kill
  heavy: 100, // one heavy hit kills
  damage: 100, // the host's cap per hit
  cycleTime: 0.42, // the light combo chains every 0.45 s
  reach: 2.1, // m from the eye
  maxClaim: 3.2, // the host refuses farther claims (lag slack included)
};

const PART_MATS = {
  blade: [0x8d9399, 0.34, 0.9],
  edge: [0xeef1f4, 0.16, 1.0],
  guard: [0x1c1e21, 0.45, 0.7],
  grip: [0x2a2d30, 0.8, 0.05],
  dark: [0x1b1c1e, 0.9, 0.0], // the lanyard cord
  glow: [0x3df2ff, 0.4, 0.0, 0x3df2ff], // the karambit's inlays (emissive)
};

/**
 * Knife looks (cosmetic: the same reach and damage). Each: its model, a turn
 * about X that lays its handle along the fist, and where its tip and the
 * middle of its edge are (model space, before the turn). Optional: `mats`
 * (per-part [color, roughness, metalness]) and `smooth` (parts drawn with
 * smooth normals; the rest is flat-shaded), `set` (its own motions), `pivot`
 * (model space: the point its clips place and spin it about), `grip` (the
 * hand's finger and back-of-hand directions in knife space, and where the pivot
 * sits in the hand) and `poses` (hand poses for o = 0 / 1).
 */
export const KNIFE_SKINS = {
  combat: { label: 'COMBAT', model: KNIFE_MODEL, tilt: 0, tip: [0, -0.01, -0.234], mid: [0, 0, -0.14] },
  // tools/blender/karambit.py: hard-edged metal (flat-shaded), a soft leather
  // grip (smooth); the handle runs 15° down toward the ring
  karambit: {
    label: 'KARAMBIT', model: KARAMBIT_MODEL, smooth: ['dark'], tilt: -0.26, tip: [0, -0.036, -0.128], mid: [0, -0.03, -0.09],
    // reverse grip: the index finger through the ring (its centre is the
    // pivot), the handle down through the fist, the claw under the little finger
    set: KARAMBIT_SET,
    pivot: [0, -0.036, 0.044],
    grip: { finger: [0, -1, 0], back: [1, 0, 0], at: [-0.028, -0.042, -0.095] },
    poses: ['fist', 'ring'],
    mats: {
      blade: [0x9da3a9, 0.38, 0.9],
      edge: [0xc9ced3, 0.26, 1.0],
      grip: [0x3b3f45, 0.42, 0.85], // gunmetal
      guard: [0x2b2e33, 0.4, 0.85],
      plate: [0xa9afb6, 0.3, 0.9], // the silver plate behind the guard
      dark: [0x1d1e21, 0.88, 0.0], // leather and its cords
    },
  },
  // tools/blender/butterfly.py: a balisong in three parts that move on their
  // own: the blade (with its tang and kicker) and two skeletonised handles,
  // each hinged on its own pin. `parts` names the moving parts; a handle's
  // angle (rad, about the knife's X through its pin) opens it.
  butterfly: {
    label: 'BUTTERFLY', model: BUTTERFLY_MODEL, parts: ['blade', 'a', 'b'], tilt: 0,
    // forward grip on handle a; the motions swing the blade round pin a
    set: BUTTERFLY_SET,
    pivot: BUTTERFLY_MODEL.pins.a, size: 1.5, hold: [0, 0, 0.03], // big and held low on the handles, as the reference
    tip: [0, -0.0095, -0.1837], mid: [0, -0.02, -0.12],
    mats: {
      'blade.body': [0xc4c8cc, 0.26, 0.95], // satin steel
      'blade.edge': [0x6b7076, 0.3, 0.95], // the darker grind
      'a.body': [0x34373b, 0.5, 0.8], // gunmetal handles
      'b.body': [0x34373b, 0.5, 0.8],
      'a.slot': [0x151618, 0.6, 0.6],
      'b.slot': [0x151618, 0.6, 0.6],
      'a.pin': [0x1d1f22, 0.4, 0.85],
      'b.pin': [0x1d1f22, 0.4, 0.85],
    },
  },
};

function partMesh(sk, name, d, shadows) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(d.positions, 3));
  geo.setIndex(d.indices);
  geo.computeVertexNormals();
  const [color, roughness, metalness, emissive] = sk.mats?.[name] ?? PART_MATS[name] ?? PART_MATS.dark;
  // metal reads crisp flat-shaded; soft parts (leather) are listed in `smooth`
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: !sk.smooth?.includes(name) });
  if (emissive) {
    m.emissive.setHex(emissive);
    m.emissiveIntensity = 1.6;
  }
  m.name = `knife_${name}`;
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = `knife-${name}`;
  mesh.castShadow = shadows;
  return mesh;
}

/** The knife as a THREE.Group: origin in the palm, tip toward -Z, spine +Y. */
export function buildKnife({ shadows = false, skin = 'combat' } = {}) {
  const sk = KNIFE_SKINS[skin] ?? KNIFE_SKINS.combat;
  const g = new THREE.Group();
  g.name = 'knife';
  g.userData.skin = KNIFE_SKINS[skin] ? skin : 'combat';
  const body = new THREE.Group();
  body.rotation.x = sk.tilt;
  g.add(body);
  g.userData.handles = null;
  if (sk.parts) {
    // moving parts: a handle hangs off its pin (its group's origin), so
    // turning the group about X swings it open or shut
    g.userData.handles = {};
    for (const part of sk.parts) {
      let host = body;
      if (part !== 'blade') {
        const pin = sk.model.pins[part];
        host = new THREE.Group();
        host.name = `knife-handle-${part}`;
        host.position.fromArray(pin);
        body.add(host);
        g.userData.handles[part] = host;
      }
      for (const [mat, d] of Object.entries(sk.model[part])) {
        const mesh = partMesh(sk, `${part}.${mat}`, d, shadows);
        if (host !== body) mesh.position.set(-host.position.x, -host.position.y, -host.position.z);
        host.add(mesh);
      }
    }
  } else {
    for (const [part, d] of Object.entries(sk.model)) body.add(partMesh(sk, part, d, shadows));
  }
  const turn = new THREE.Euler(sk.tilt, 0, 0);
  g.userData.tip = new THREE.Vector3().fromArray(sk.tip).applyEuler(turn);
  g.userData.mid = new THREE.Vector3().fromArray(sk.mid).applyEuler(turn);
  g.userData.muzzle = g.userData.tip;
  g.userData.pivot = new THREE.Vector3().fromArray(sk.pivot ?? [0, 0, 0]).applyEuler(turn);
  // size: the whole knife scaled up (the pivot is an offset in the knife's turned frame, so it scales with it)
  if (sk.size) {
    g.scale.setScalar(sk.size);
    g.userData.pivot.multiplyScalar(sk.size);
  }
  return g;
}

const EASE = {
  linear: (u) => u,
  smooth: (u) => u * u * (3 - 2 * u),
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
};

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);

const _ha = new THREE.Quaternion();
const _hb = new THREE.Quaternion();

/**
 * Pose of `clip` at time t -> {p: Vector3, q: Quaternion (no spin), s, l, h}.
 * `h` is the hand's orientation: a key's own `h` (Euler YXZ, as `r`) when it
 * has one, else the knife's `r` turned by `gripQ` (the hand round the grip).
 */
export function sampleClip(clip, t, out, gripQ = null) {
  let i = 0;
  while (i < clip.length - 2 && clip[i + 1].t <= t) i++;
  if (clip.spline) return sampleBaked(bakeClip(clip, gripQ), t, out);
  const a = clip[i], b = clip[Math.min(i + 1, clip.length - 1)];
  const span = b.t - a.t;
  const u = span > 0 ? EASE[b.ease ?? 'smooth'](Math.min(1, Math.max(0, (t - a.t) / span))) : 1;
  out.p.set(a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u);
  _qa.setFromEuler(_e.set(a.r[1], a.r[0], a.r[2], 'YXZ'));
  _qb.setFromEuler(_e.set(b.r[1], b.r[0], b.r[2], 'YXZ'));
  out.q.slerpQuaternions(_qa, _qb, u);
  if (out.h) {
    if (a.h) _ha.setFromEuler(_e.set(a.h[1], a.h[0], a.h[2], 'YXZ'));
    else _ha.copy(_qa).multiply(gripQ ?? _ha.identity());
    if (b.h) _hb.setFromEuler(_e.set(b.h[1], b.h[0], b.h[2], 'YXZ'));
    else _hb.copy(_qb).multiply(gripQ ?? _hb.identity());
    out.h.slerpQuaternions(_ha, _hb, u);
  }
  out.s = a.s + (b.s - a.s) * u;
  out.a = (a.a ?? 0) + ((b.a ?? 0) - (a.a ?? 0)) * u;
  out.b = (a.b ?? 0) + ((b.b ?? 0) - (a.b ?? 0)) * u;
  out.l = (a.l ?? 1) + ((b.l ?? 1) - (a.l ?? 1)) * u;
  out.o = (u < 0.5 ? a.o : b.o) ?? 0;
  return out;
}

const _q4 = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _h4 = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

/** Cubic Hermite through b and c (times tb, tc), tangents from the neighbours a and d (non-uniform Catmull-Rom). */
function hermite(a, b, c, d, ta, tb, tc, td, t) {
  const h = tc - tb;
  const u = h > 0 ? Math.min(1, Math.max(0, (t - tb) / h)) : 1;
  const mb = ((c - a) / Math.max(1e-6, tc - ta)) * h;
  const mc = ((d - b) / Math.max(1e-6, td - tb)) * h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b + (u3 - 2 * u2 + u) * mb + (-2 * u3 + 3 * u2) * c + (u3 - u2) * mc;
}

/** Quaternions of 4 keys on one hemisphere (so the curve takes the short way). */
function quats4(clip, ids, outQ, outH, gripQ) {
  for (let j = 0; j < 4; j++) {
    const key = clip[ids[j]];
    outQ[j].setFromEuler(_e.set(key.r[1], key.r[0], key.r[2], 'YXZ'));
    if (key.h) outH[j].setFromEuler(_e.set(key.h[1], key.h[0], key.h[2], 'YXZ'));
    // hr: the hand holds as if the knife were turned so (it stays put while the knife twirls on its finger)
    else if (key.hr) outH[j].setFromEuler(_e.set(key.hr[1], key.hr[0], key.hr[2], 'YXZ')).multiply(gripQ ?? _ha.identity());
    else outH[j].copy(outQ[j]).multiply(gripQ ?? _ha.identity());
  }
  for (const Q of [outQ, outH]) {
    for (const j of [0, 2]) if (Q[j].dot(Q[1]) < 0) Q[j].set(-Q[j].x, -Q[j].y, -Q[j].z, -Q[j].w);
    if (Q[3].dot(Q[2]) < 0) Q[3].set(-Q[3].x, -Q[3].y, -Q[3].z, -Q[3].w);
  }
}

/**
 * A clip marked `spline`: dense keys (taken off a reference frame by frame)
 * joined by a smooth curve through every key, position and both turns, so
 * the motion carries through a key instead of changing course at it. A key
 * with ease 'out' is a stop: the curve arrives there at rest.
 */
function sampleSpline(clip, i, t, out, gripQ) {
  const n = clip.length - 1;
  const ib = i, ic = Math.min(i + 1, n);
  const stopB = clip[ib].ease === 'out' || ib === 0, stopC = clip[ic].ease === 'out' || ic === n;
  const ia = stopB ? ib : Math.max(0, i - 1), id = stopC ? ic : Math.min(n, i + 2);
  const A = clip[ia], B = clip[ib], C = clip[ic], Dk = clip[id];
  // at a stop the curve's tangent is zero: use the key itself as its neighbour on that side
  const ta = stopB ? B.t - 1 : A.t, td = stopC ? C.t + 1 : Dk.t;
  const f = (sel) => hermite(stopB ? sel(B) : sel(A), sel(B), sel(C), stopC ? sel(C) : sel(Dk), ta, B.t, C.t, td, t);
  out.p.set(f((k) => k.p[0]), f((k) => k.p[1]), f((k) => k.p[2]));
  quats4(clip, [ia, ib, ic, id], _q4, _h4, gripQ);
  const fq = (Q, o) => {
    const g = (j) => (stopB && j === 0 ? Q[1] : stopC && j === 3 ? Q[2] : Q[j]);
    o.set(
      hermite(g(0).x, Q[1].x, Q[2].x, g(3).x, ta, B.t, C.t, td, t),
      hermite(g(0).y, Q[1].y, Q[2].y, g(3).y, ta, B.t, C.t, td, t),
      hermite(g(0).z, Q[1].z, Q[2].z, g(3).z, ta, B.t, C.t, td, t),
      hermite(g(0).w, Q[1].w, Q[2].w, g(3).w, ta, B.t, C.t, td, t),
    ).normalize();
  };
  fq(_q4, out.q);
  if (out.h) fq(_h4, out.h);
  out.s = f((k) => k.s);
  out.a = f((k) => k.a ?? 0);
  out.b = f((k) => k.b ?? 0);
  out.l = 1;
  const u = C.t > B.t ? (t - B.t) / (C.t - B.t) : 1;
  out.o = (u < 0.5 ? B.o : C.o) ?? 0;
  return out;
}

const BAKE_HZ = 60;
const BAKE_SIGMA = 0.035; // s: how much the baked motion is smoothed
const _bq = new THREE.Quaternion();
const _bo = { p: new THREE.Vector3(), q: new THREE.Quaternion(), h: new THREE.Quaternion(), s: 0, a: 0, b: 0, l: 1, o: 0 };

/**
 * A `spline` clip is baked once per hand grip: sampled on its curve at 60 Hz,
 * then smoothed in time (Gaussian, BAKE_SIGMA), so neither the knife nor the
 * hand changes course or speed abruptly at a key. Keys that are stops (ease
 * 'out') are left sharp: the smoothing does not reach across them.
 */
function bakeClip(clip, gripQ) {
  if (clip._bake && clip._bakeGrip === gripQ) return clip._bake;
  const T = clip[clip.length - 1].t;
  const n = Math.ceil(T * BAKE_HZ) + 1;
  const raw = { p: new Float32Array(n * 3), q: new Float32Array(n * 4), h: new Float32Array(n * 4), s: new Float32Array(n), a: new Float32Array(n), b: new Float32Array(n), o: new Uint8Array(n), seg: new Int32Array(n) };
  // segments split at stops: smoothing stays inside one
  const stops = clip.map((k, i) => (i === 0 || k.ease === 'out' ? k.t : null)).filter((x) => x != null);
  let prevQ = null, prevH = null;
  for (let j = 0; j < n; j++) {
    const t = Math.min(T, j / BAKE_HZ);
    let i = 0;
    while (i < clip.length - 2 && clip[i + 1].t <= t) i++;
    sampleSpline(clip, i, t, _bo, gripQ);
    if (prevQ && _bo.q.dot(prevQ) < 0) _bo.q.set(-_bo.q.x, -_bo.q.y, -_bo.q.z, -_bo.q.w);
    if (prevH && _bo.h.dot(prevH) < 0) _bo.h.set(-_bo.h.x, -_bo.h.y, -_bo.h.z, -_bo.h.w);
    _bo.p.toArray(raw.p, j * 3);
    _bo.q.toArray(raw.q, j * 4);
    _bo.h.toArray(raw.h, j * 4);
    raw.s[j] = _bo.s;
    raw.a[j] = _bo.a;
    raw.b[j] = _bo.b;
    raw.o[j] = _bo.o;
    raw.seg[j] = stops.filter((x) => x <= t + 1e-6).length;
    prevQ = (prevQ ?? new THREE.Quaternion()).copy(_bo.q);
    prevH = (prevH ?? new THREE.Quaternion()).copy(_bo.h);
  }
  // Gaussian smoothing within a segment
  const R = Math.ceil(BAKE_SIGMA * BAKE_HZ * 2.5);
  const w = [];
  for (let k = -R; k <= R; k++) w.push(Math.exp(-0.5 * (k / (BAKE_SIGMA * BAKE_HZ)) ** 2));
  const bake = { n, T, p: new Float32Array(n * 3), q: new Float32Array(n * 4), h: new Float32Array(n * 4), s: new Float32Array(n), a: new Float32Array(n), b: new Float32Array(n), o: raw.o };
  for (let j = 0; j < n; j++) {
    let W = 0;
    const acc = new Float64Array(14);
    for (let k = -R; k <= R; k++) {
      const m = j + k;
      if (m < 0 || m >= n || raw.seg[m] !== raw.seg[j]) continue;
      const wk = w[k + R];
      W += wk;
      for (let c = 0; c < 3; c++) acc[c] += raw.p[m * 3 + c] * wk;
      for (let c = 0; c < 4; c++) acc[3 + c] += raw.q[m * 4 + c] * wk;
      for (let c = 0; c < 4; c++) acc[7 + c] += raw.h[m * 4 + c] * wk;
      acc[11] += raw.s[m] * wk;
      acc[12] += raw.a[m] * wk;
      acc[13] += raw.b[m] * wk;
    }
    for (let c = 0; c < 3; c++) bake.p[j * 3 + c] = acc[c] / W;
    _bq.set(acc[3], acc[4], acc[5], acc[6]).normalize().toArray(bake.q, j * 4);
    _bq.set(acc[7], acc[8], acc[9], acc[10]).normalize().toArray(bake.h, j * 4);
    bake.s[j] = acc[11] / W;
    bake.a[j] = acc[12] / W;
    bake.b[j] = acc[13] / W;
  }
  clip._bake = bake;
  clip._bakeGrip = gripQ;
  return bake;
}

const _bq2 = new THREE.Quaternion();
function sampleBaked(B, t, out) {
  const x = Math.min(B.n - 1, Math.max(0, t * BAKE_HZ));
  const j = Math.min(B.n - 2, Math.floor(x));
  const u = x - j;
  out.p.set(
    B.p[j * 3] + (B.p[j * 3 + 3] - B.p[j * 3]) * u,
    B.p[j * 3 + 1] + (B.p[j * 3 + 4] - B.p[j * 3 + 1]) * u,
    B.p[j * 3 + 2] + (B.p[j * 3 + 5] - B.p[j * 3 + 2]) * u,
  );
  out.q.fromArray(B.q, j * 4).slerp(_bq2.fromArray(B.q, j * 4 + 4), u);
  if (out.h) out.h.fromArray(B.h, j * 4).slerp(_bq2.fromArray(B.h, j * 4 + 4), u);
  out.s = B.s[j] + (B.s[j + 1] - B.s[j]) * u;
  out.a = B.a[j] + (B.a[j + 1] - B.a[j]) * u;
  out.b = B.b[j] + (B.b[j + 1] - B.b[j]) * u;
  out.l = 1;
  out.o = B.o[u < 0.5 ? j : j + 1];
  return out;
}

/** Right-handed hand basis from a finger direction and a back-of-hand direction (as the viewmodel's). */
function handBasis(out, fx, fy, fz, bx, by, bz) {
  _v.set(-fx, -fy, -fz).normalize();
  _v2.set(bx, by, bz).addScaledVector(_v, -_v2.set(bx, by, bz).dot(_v)).normalize();
  _v3.crossVectors(_v2, _v).normalize();
  _m.makeBasis(_v3, _v2, _v);
  return out.setFromRotationMatrix(_m);
}

const TRAIL_N = 14;
const BLEND = 0.05; // s to blend into a new motion (short: swings should snap)

export class MeleeSystem {
  static id = 'melee';
  static deps = ['weapons', 'player', 'physics'];

  /** Swap the knife's look (settings: knifeSkin); keeps its pose. */
  setSkin(id) {
    const skin = KNIFE_SKINS[id] ? id : 'combat';
    if (this.knife?.userData.skin === skin) return;
    const k = buildKnife({ skin });
    k.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        o.userData.owNoShadow = true;
      }
    });
    const old = this.knife;
    if (old) {
      k.position.copy(old.position);
      k.quaternion.copy(old.quaternion);
      k.visible = old.visible;
      old.removeFromParent();
      old.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
    }
    this.knife = k;
    this.anchor.add(k);
    const sk = KNIFE_SKINS[skin];
    this.set = sk.set ?? KNIFE_SET;
    this._poses = sk.poses ?? ['fist', 'open'];
    if (this._clip && !this.set.clips[this._clipName]) this._clip = null;
    if (this._clip) this._clip = this.set.clips[this._clipName];
    // the hand round the grip (knife space)
    const g = sk.grip;
    if (g) {
      handBasis(this._gripQ, ...g.finger, ...g.back);
      this._gripAt.fromArray(g.at);
    } else {
      // a fist round the handle: the handle runs diagonally across the palm,
      // so the hand's axis points half toward the tip, half toward the edge;
      // the back of the hand faces the knife's right flat. The wrist sits
      // where the handle's centre lands 88 mm down the palm, 30 mm below it.
      handBasis(this._gripQ, 0, -0.7, -0.7, 1, 0, 0);
      this._gripAt.set(0, -0.03, -0.088);
      // a pivot off the grip's middle (a balisong's pin): where it sits in the hand
      // hold: where along the knife the fist closes, if not the grip's middle
      if (sk.pivot || sk.hold) {
        _v.fromArray(sk.pivot ?? [0, 0, 0]);
        if (sk.hold) _v.sub(_v2.fromArray(sk.hold));
        this._gripAt.add(_v.multiplyScalar(sk.size ?? 1).applyQuaternion(_qa.copy(this._gripQ).invert()));
      }
    }
  }

  init(ctx) {
    this.ctx = ctx;
    this.active = false; // the knife is my weapon right now
    this.viewing = false; // shown for the killcam
    this.swings = 0; // how many swings (tests)
    this.hits = 0;
    this._clip = null;
    this._clipName = '';
    this._t = 0;
    this._struck = false;
    this._combo = 0; // which of the light combo's four comes next
    this._lastSwing = -9;
    this._pose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), h: new THREE.Quaternion(), s: 0, a: 0, b: 0, l: 1 };
    // a new motion starts from wherever the last one was, blended over BLEND
    this._from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), h: new THREE.Quaternion(), s: 0, a: 0, b: 0, l: 1 };
    this._blendT = BLEND;
    this._wasShown = false;
    this._fireEv = { weapon: { id: 'knife', label: 'KNIFE' }, melee: true, fx: false, kind: 'light', remote: false };
    this._hitPoint = new THREE.Vector3();
    this._sway = { x: 0, y: 0, yaw: 0, pitch: 0, has: false };
    this._bob = 0;

    // ---- first-person rig, in the gun's view scene ----
    this.anchor = new THREE.Object3D();
    this.anchor.name = 'knife-anchor';
    this.knife = null;
    this._handQ = new THREE.Quaternion();
    this._handP = new THREE.Vector3();
    this._gripQ = new THREE.Quaternion();
    this._gripAt = new THREE.Vector3(); // the pivot's place in the hand (hand space)
    this.setSkin(ctx.settings?.knifeSkin);
    const wp = ctx.peek('weapons');
    const mats = wp?.mats;
    if (mats) {
      const lite = !!ctx.config.q?.lite;
      const handMats = lite
        ? { glove: mats.get('lp_glove'), pad: mats.get('lp_grip'), seam: mats.get('lp_grip'), sleeve: mats.get('lp_sleeve') }
        : { glove: mats.get('glove'), pad: mats.get('glove_pad'), seam: mats.get('glove_seam'), sleeve: mats.get('sleeve') };
      // one hand, no arm: the knife hand alone
      this.armR = new Arm(1, handMats, { shoulderX: 0.205, shoulderY: -0.2, shoulderZ: 0.06, pose: 'fist' });
      this.anchor.add(this.armR.root);
    }

    // ---- slash trail: a ribbon behind the blade, additive ----
    const tpos = new Float32Array(TRAIL_N * 2 * 3);
    const talpha = new Float32Array(TRAIL_N * 2);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
    tg.setAttribute('alpha', new THREE.BufferAttribute(talpha, 1));
    const idx = [];
    for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * vA, vA); }',
    }));
    this.trail.frustumCulled = false;
    this.trail.userData.owNoShadow = true;
    this.trail.userData.owNoPrepass = true;
    this.trail.renderOrder = 22;
    this.trail.visible = false;
    this._trail = [];
    this.anchor.add(this.trail);

    ctx.viewScene.add(this.anchor);
    // posed (and visible) while loading so the renderer's warm-up compiles it; update() hides it
    const d0 = this.set.clips.draw;
    this._applyPose(d0[d0.length - 1].t, d0);

    if (typeof document !== 'undefined') {
      const st = document.createElement('style');
      st.textContent = '.ow-knife .ow-ammo-row, .ow-knife .ow-ammo-mode, .ow-knife .ow-ammo-pips { visibility: hidden; }';
      document.head.appendChild(st);
      this._style = st;
    }
    this._offDeath = ctx.events.on('player:death', () => this.equip(false));
  }

  /** Take the knife out (true) or put it away for the gun (false). */
  equip(on) {
    on = !!on;
    const wp = this.ctx.peek('weapons');
    if (on === this.active) return;
    this.active = on;
    if (wp) wp.holstered = on;
    if (typeof document !== 'undefined') document.body.classList.toggle('ow-knife', on);
    if (on) {
      this._play('draw');
      this._combo = 0;
      this._justEquipped = true;
      if (this.ctx.input?._adsToggled) this.ctx.input.toggleAds(false);
      this._adsPrev = !!this.ctx.input?.ads;
    } else {
      this._clip = null;
      if (wp?.viewmodel && !this.viewing) wp.viewmodel.play?.('draw');
    }
  }

  /** Killcam: show the knife (the killer's) without it being mine. */
  view(on) {
    this.viewing = !!on;
    const wp = this.ctx.peek('weapons');
    if (on) {
      if (wp?.viewmodel) wp.viewmodel.anchor.visible = false;
      this._play('draw');
    } else if (wp?.viewmodel) {
      wp.viewmodel.anchor.visible = !this.active;
    }
  }

  /** Play a swing's motion (killcam replays, or my own swing). */
  swing(kind) {
    this._mine = false;
    if (kind === 'heavy') this._play('heavy');
    else {
      if (this.ctx.time.raw - this._lastSwing > (this.set.comboGap ?? 0.9)) this._combo = 0; // a pause starts the combo over
      const combo = this.set.combo;
      this._combo %= combo.length;
      this._play(combo[this._combo]);
      this._combo = (this._combo + 1) % combo.length;
    }
    this._lastSwing = this.ctx.time.raw;
    this._trail.length = 0;
  }

  get busy() {
    if (!this._clip || this._clipName === 'inspect') return false;
    if (this.set.combo.includes(this._clipName)) return this._t < this.set.chainAt; // the next light swing may cut its recovery short
    // a set may free the knife before a long flourish ends (`free`: s into the clip)
    const free = this.set.free?.[this._clipName];
    if (free != null) return this._t < free;
    return this._t < this._clip[this._clip.length - 1].t - (this._clipName === 'draw' ? 0.15 : 0.08);
  }

  get clipName() {
    return this._clip ? this._clipName : '';
  }

  _play(name) {
    // blend from the pose on screen (not for the first frame the knife shows)
    if (this._wasShown) {
      this._from.p.copy(this._pose.p);
      this._from.q.copy(this._pose.q);
      this._from.h.copy(this._pose.h);
      this._from.s = this._pose.s;
      this._from.a = this._pose.a ?? 0;
      this._from.b = this._pose.b ?? 0;
      this._from.l = this._pose.l;
      this._blendT = 0;
    } else {
      this._blendT = BLEND;
    }
    this._clip = this.set.clips[name];
    this._clipName = name;
    this._t = 0;
    this._struck = false;
  }

  update(dt, ctx) {
    const wp = ctx.peek('weapons');
    const input0 = ctx.input;
    if (!this.active && !this.viewing && input0.actionPressed('knife')) {
      const pl0 = ctx.peek('player');
      if (wp?.state && !pl0?.dead && !input0.frozen && input0.enabled !== false && !ctx.peek('orbital')?.aiming) this.equip(true);
    }
    const shown = this.active || this.viewing;
    this.anchor.visible = shown;
    if (wp?.viewmodel) wp.viewmodel.anchor.visible = !shown;
    if (!shown) {
      this._wasShown = false;
      return;
    }

    const input = ctx.input;
    const pl = ctx.peek('player');
    const live = this.active && !this.viewing && !input.frozen && input.enabled !== false && !pl?.dead;
    const adsNow = !!input.ads;
    if (live) {
      // back to a gun: 1 the secondary, 2 the primary (fixed slots); swap, or
      // the touch KNIFE button again, the gun that was out. 3 keeps the knife.
      if (!this._justEquipped) {
        const slot = input.pressed('Digit1') ? 'secondary' : input.pressed('Digit2') ? 'primary' : null;
        if (slot || input.actionPressed('swapWeapon') || input.pressed('TouchKnife')) {
          // straight into that gun (its draw plays from the holster; no
          // holster-then-draw of the gun that was put away)
          const id = slot && wp?.loadout?.[slot];
          if (id && wp.activeId !== id) wp.setWeaponImmediate(id);
          this.equip(false);
          return;
        }
      }
      const heavyPress = adsNow && !this._adsPrev;
      if (heavyPress && input._adsToggled) input.toggleAds(false); // touch ADS latches: each tap is one stab
      if (!this.busy) {
        if (heavyPress) this._swingMine('heavy');
        else if (input.fire && !adsNow) this._swingMine('light');
        else if (input.actionPressed('reload') || input.pressed('KeyY') || input.pressed('KeyI')) this._play('inspect'); // R (reload) inspects too
      }
    }
    this._adsPrev = adsNow && !input._adsToggled;
    this._justEquipped = false;

    // ---- advance the clip; the strike lands at its moment ----
    const step = this.hold ? 0 : Math.min(0.1, Math.max(0, dt)); // hold: tests freeze a frame
    if (this._clip) {
      this._t += step;
      const strikeAt = this.set.strike[this._clipName];
      if (strikeAt != null && !this._struck && this._t >= strikeAt) {
        this._struck = true;
        if (this._mine) this._strike(this._clipName === 'heavy' ? 'heavy' : 'light');
      }
      if (this._t >= this._clip[this._clip.length - 1].t) {
        this._clip = null;
        this._mine = false;
      }
    }
    this._applyPose(this._t, this._clip ?? this.set.clips.draw, dt, pl);
    this._wasShown = true;
  }

  _swingMine(kind) {
    this.swing(kind);
    this._mine = true;
    this.swings++;
    // announced as a shot (the host books it; no flash, no gunshot: melee)
    this._fireEv.kind = kind;
    this.ctx.events.emit('weapon:fire', this._fireEv);
  }

  /** The blade crosses the middle: what is in reach takes the hit. */
  _strike(kind) {
    const ctx = this.ctx;
    const physics = ctx.peek('physics');
    const cam = ctx.camera;
    if (!physics) return;
    cam.updateMatrixWorld();
    const eye = _v.setFromMatrixPosition(cam.matrixWorld).clone();
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const right = new THREE.Vector3(1, 0, 0).transformDirection(cam.matrixWorld);
    // a slash sweeps: rays across; a stab is narrow
    const fan = kind === 'heavy' ? [[0, 0], [-0.08, 0], [0.08, 0], [0, -0.1]] : [[0, 0], [-0.2, 0.02], [0.2, -0.02], [-0.4, 0.05], [0.4, -0.05], [0, -0.15], [0, 0.12]];
    const mask = physics.MASK?.BULLET;
    const hitActors = new Set();
    for (const [a, b] of fan) {
      const dir = fwd.clone().addScaledVector(right, Math.tan(a)).addScaledVector(up, Math.tan(b)).normalize();
      const h = physics.raycast(eye, dir, KNIFE.reach, mask);
      if (!h.hit || !h.actor || hitActors.has(h.actor)) continue;
      hitActors.add(h.actor);
      this.hits++;
      ctx.events.emit('damage:dealt', {
        target: h.actor,
        amount: kind === 'heavy' ? KNIFE.heavy : KNIFE.light,
        headshot: false,
        killed: false,
        point: h.point.clone(),
        weapon: 'knife',
        melee: true,
      });
      break; // one target per swing
    }
    ctx.events.emit('melee:strike', { kind, hit: hitActors.size > 0 });
  }

  /** Knife, hands and trail for clip time t. */
  _applyPose(t, clip, dt = 0, pl = null) {
    const cam = this.ctx.camera;
    cam.updateMatrixWorld();
    this.anchor.position.setFromMatrixPosition(cam.matrixWorld);
    this.anchor.quaternion.setFromRotationMatrix(cam.matrixWorld);

    const P = sampleClip(clip, t, this._pose, this._gripQ);
    if (this._blendT < BLEND) {
      this._blendT += Math.max(0, dt);
      const F = this._from;
      const u = EASE.smooth(Math.min(1, this._blendT / BLEND));
      P.p.lerpVectors(F.p, _v.copy(P.p), u);
      P.q.copy(_qb.copy(F.q).slerp(P.q, u));
      P.h.copy(_qb.copy(F.h).slerp(P.h, u));
      const fs = F.s - 2 * Math.PI * Math.round((F.s - P.s) / (2 * Math.PI)); // no stray twirl
      P.s = fs + (P.s - fs) * u;
      // the handles the same way (whole turns are the same pose)
      const fa = F.a - 2 * Math.PI * Math.round((F.a - P.a) / (2 * Math.PI));
      const fb = F.b - 2 * Math.PI * Math.round((F.b - P.b) / (2 * Math.PI));
      P.a = fa + (P.a - fa) * u;
      P.b = fb + (P.b - fb) * u;
      P.l = F.l + (P.l - F.l) * u;
    }
    // sway: the knife lags a little behind the look, and bobs with the walk
    _e.setFromQuaternion(this.anchor.quaternion, 'YXZ');
    const sw = this._sway;
    if (sw.has && dt > 1e-4) {
      let dy = _e.y - sw.yaw;
      dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      const dp = _e.x - sw.pitch;
      sw.x += (Math.max(-0.03, Math.min(0.03, -dy * 0.25)) - sw.x) * Math.min(1, dt * 10);
      sw.y += (Math.max(-0.03, Math.min(0.03, -dp * 0.25)) - sw.y) * Math.min(1, dt * 10);
    }
    sw.yaw = _e.y;
    sw.pitch = _e.x;
    sw.has = true;
    const speed = pl?.horizontalSpeed ?? 0;
    this._bob += dt * (4 + speed * 0.9);
    const bobA = Math.min(1, speed / 6) * 0.009;
    P.p.x += sw.x + Math.sin(this._bob) * bobA;
    P.p.y += sw.y - Math.abs(Math.cos(this._bob)) * bobA;

    // knife = pose + spin about its flat's normal through the pivot (the
    // middle of the grip, or the karambit's ring); the hand does not spin
    this.knife.quaternion.copy(P.q).multiply(_qa.setFromAxisAngle(X, P.s));
    this.knife.position.copy(this.knife.userData.pivot).applyQuaternion(this.knife.quaternion).negate().add(P.p);
    // a balisong's handles swing on their own pins (angles relative to the blade)
    const hd = this.knife.userData.handles;
    if (hd) {
      hd.a.rotation.x = P.a;
      hd.b.rotation.x = P.b;
    }
    if (this.armR) {
      // the hand holds the pivot (the karambit's ring on its index)
      this._handQ.copy(P.h);
      this._handP.copy(this._gripAt).applyQuaternion(P.h).negate().add(P.p);
      this.armR.solve(this._handP, this._handQ);
      const grip = this._poses[P.o ? 1 : 0]; // twirls ride on open fingers
      // the fingers open and close over ~0.06 s (no snap); held still (tests), straight there
      if (dt > 0) this.armR.easePose(grip, 1 - Math.exp(-dt / 0.03));
      else if (this.armR.pose !== grip) this.armR.setPose(grip);
    }

    // ---- trail: the blade's tip and middle, the last few frames of a slash ----
    const win = this._clip ? this.set.trail[this._clipName] : null;
    const slashing = !!win && win.some(([a, b]) => this._t > a && this._t < b);
    const tr = this._trail;
    if (slashing) {
      this.knife.updateMatrix();
      tr.unshift([
        this.knife.userData.tip.clone().applyMatrix4(this.knife.matrix),
        this.knife.userData.mid.clone().applyMatrix4(this.knife.matrix),
      ]);
      if (tr.length > TRAIL_N) tr.length = TRAIL_N;
    } else if (tr.length) {
      tr.pop();
    }
    this.trail.visible = tr.length > 1;
    if (this.trail.visible) {
      const pos = this.trail.geometry.attributes.position;
      const al = this.trail.geometry.attributes.alpha;
      for (let i = 0; i < TRAIL_N; i++) {
        const s = tr[Math.min(i, tr.length - 1)];
        pos.setXYZ(i * 2, s[0].x, s[0].y, s[0].z);
        pos.setXYZ(i * 2 + 1, s[1].x, s[1].y, s[1].z);
        const a = i < tr.length ? 0.55 * (1 - i / tr.length) : 0;
        al.setX(i * 2, a);
        al.setX(i * 2 + 1, a * 0.15);
      }
      pos.needsUpdate = true;
      al.needsUpdate = true;
    }
  }

  dispose() {
    this._offDeath?.();
    this.anchor.removeFromParent();
    this._style?.remove();
  }
}
