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
import { knifeModel } from './models/knifepacks.js';
import { loadSkinPack } from './skinpacks.js';
import { Arm } from './hands.js';
import { KNIFE_CLIPS, STRIKE, TRAIL, COMBO } from './knife-clips.js';
import { KARAMBIT_SET } from './karambit-clips.js';
import { BUTTERFLY_SET } from './butterfly-clips.js';
import { GILDED_SET } from './gilded-clips.js';

export { KNIFE_CLIPS };

/** The combat knife's motions (a forward grip, spun about the middle of the grip). */
const KNIFE_SET = { clips: KNIFE_CLIPS, strike: STRIKE, trail: TRAIL, combo: COMBO };

// clip time a balisong clip's own recording starts: the left-click returns
// (return start + 0.08) and the heavy's flourish after the thrust
const RET_SFX_AT = { stab1: [0.48, 'bf/ret'], stab2: [0.4, 'bf/ret'], stab3: [0.42, 'bf/ret'], heavy: [0.74, 'bf/heavy'] };

export const KNIFE = {
  id: 'knife',
  label: 'KNIFE',
  light: 50, // two light hits kill
  heavy: 100, // one heavy hit kills
  damage: 100, // the host's cap per hit
  cycleTime: 0.42, // the light swings chain every 0.42 s (the host's fire-rate check)
  // every look swings to the same clock: its motion is sped up or slowed down
  // until the blade lands at these moments (s after the click)
  hitLight: 0.15,
  hitHeavy: 0.26,
  heavyFree: 0.62, // the next swing may start this long after a heavy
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
  combat: {
    label: 'COMBAT', model: KNIFE_MODEL, tilt: 0, tip: [0, -0.01, -0.234], mid: [0, 0, -0.14],
    // a forward grip, held as the balisong is: the fingers wrap the handle's
    // edge side, the grip's middle on the axis the closed fingers wrap round,
    // and they close onto the handle (`wrap`: the parts they stop on)
    fist: { finger: [0, -0.94, -0.34], back: [1, 0, 0], hold: [0, 0, 0], palm: [0.02, -0.035, -0.078] },
    wrap: ['grip'],
  },
  // tools/blender/karambit.py: hard-edged metal (flat-shaded), a soft leather
  // grip (smooth); the handle runs 15° down toward the ring
  karambit: {
    label: 'KARAMBIT', model: KARAMBIT_MODEL, smooth: ['dark'], tilt: -0.26, tip: [0, -0.036, -0.128], mid: [0, -0.03, -0.09],
    // reverse grip: the index finger through the ring (its centre is the
    // pivot), the handle down through the fist, the claw under the little finger
    set: KARAMBIT_SET,
    pivot: [0, -0.036, 0.044],
    // the fist round the leather (model space, before the tilt): the ring at the
    // index end, the handle down through the fist to the little finger, the
    // fingers wrapping its edge side square to the handle
    fist: { finger: [0, -0.82, -0.58], back: [-1, 0, 0], hold: [0, -0.012, 0.01], palm: [0.02, -0.035, -0.078] },
    wrap: ['dark'],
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
    poses: ['bfGrip', 'bfFlick', 'bfSafe', 'bfTwirl'], // as butterfly_anim.py keys them (its 'fist' is bfGrip here)
    // a real balisong's proportions: the handles about one and a half palms
    // long, the open grip thin enough for the fingers to close round it
    pivot: BUTTERFLY_MODEL.pins.a, size: 1.15,
    // the fist round both handles (knife space, unscaled): the palm on the
    // handles' flat, the fingers wrapping the edge side, the handle across them
    // (pommel a little toward the wrist); where the grip's middle sits (low on
    // the handles), and the hand-space point the closed fingers wrap round
    fist: { finger: [0, -0.94, -0.34], back: [1, 0, 0], hold: [0, -0.001, 0.012], palm: [0.02, -0.035, -0.078] },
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
  },  // tools/blender/gilded_knife.py: GILDED EDGE, a gold kunai with a black grip
  // and a finger ring (a real hole, its centre the pivot: it spins on the
  // index through it). Its model is in a skin pack (`pack`): until it is here
  // the combat knife stands in, gold. Its own motions (gilded-clips.js).
  gilded: {
    label: 'GILDED EDGE', model: null, pack: 'gilded', tilt: 0, tip: [0, 0.0049, -0.2376], mid: [0, 0.003, -0.142],
    set: GILDED_SET,
    pivot: [0, 0, 0],
    // a forward grip: the index through the ring, the other fingers round
    // the black grip behind it, the pommel out under the little finger
    fist: { finger: [0, -0.5, -0.87], back: [1, 0, 0], hold: [0, 0.004, 0.085], palm: [0.02, -0.035, -0.078] },
    wrap: ['grip'],
    poses: ['fist', 'kunaiRing'],
    mats: {
      gold: [0xf2c25a, 0.27, 0.95],
      grip: [0x141518, 0.55, 0.35],
      steel: [0x8e9298, 0.32, 0.9],
      glow: [0xffd9a0, 0.4, 0.0, 0xff9a2e],
      // the stand-in (combat knife parts) in the same colours
      blade: [0xf2c25a, 0.27, 0.95],
      edge: [0xf2c25a, 0.27, 0.95],
      guard: [0xc99a45, 0.34, 1.0],
      dark: [0x141518, 0.8, 0.0],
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
/** A pack knife's model once downloaded (models/knifepacks.js), else null. */
const packModel = (sk) => (sk.pack ? knifeModel(sk.pack) : null);

/** Whether the knife look is all here (a pack knife's model downloaded). */
export const knifeReady = (skin) => !KNIFE_SKINS[skin]?.pack || !!packModel(KNIFE_SKINS[skin]);

/** Download a pack knife's model (and its skin's extras); resolves true once here. */
export const loadKnife = (skin) => (KNIFE_SKINS[skin]?.pack ? loadSkinPack('knife', skin) : Promise.resolve(true));

export function buildKnife({ shadows = false, skin = 'combat' } = {}) {
  let sk = KNIFE_SKINS[skin] ?? KNIFE_SKINS.combat;
  if (sk.pack) {
    // its own model once here; until then the combat knife's, in its colours
    const model = packModel(sk);
    sk = model ? { ...sk, model } : { ...KNIFE_SKINS.combat, mats: sk.mats };
  }
  const g = new THREE.Group();
  g.name = 'knife';
  g.userData.skin = KNIFE_SKINS[skin] ? skin : 'combat';
  g.userData.ready = knifeReady(g.userData.skin);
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
        mesh.userData.part = part;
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
const _e2 = new THREE.Euler();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const TWIRL_AXIS = new THREE.Vector3(-0.5, 0.22, -0.84).normalize(); // a balisong twirl's pin: forward, left, a little up (the wrist stays straight)
const TWIRL_CLIPS = new Set(['inspect', 'heavy', 'stab1', 'stab2', 'stab3']);
// the left hand: out of sight below, and on the right fist (from the right hand's
// place, in camera space: a little left of and under it, fingers wrapped over)
const L_OFF = { p: [-0.16, -0.5, -0.16], f: [0.2, 0.5, -0.85], b: [-1, 0, 0] };
const L_CUP = { p: [-0.06, -0.045, 0.005], f: [0.45, 0.55, -0.7], b: [-1, 0, 0] };
const _lpA = new THREE.Vector3();
const _lpB = new THREE.Vector3();
const _lqA = new THREE.Quaternion();
const _lqB = new THREE.Quaternion();
const TWIRL_IN = 0.18; // s into or out of a twirl's index grip
const TWIRL_SHIFT = new THREE.Vector3(0.02, -0.05, 0.12); // a twirl's hand: nearer the eye and lower (it rises as it turns)
const GHOST_AT = [0.25, 0.5, 0.75]; // motion blur copies: how far back toward last frame's pose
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
  if (clip.baked) {
    // keyed and baked in Blender (tools/blender/butterfly_anim.py): the hand holds the knife as it lies
    sampleBaked(clip.baked, t, out);
    if (out.h) out.h.copy(out.q).multiply(gripQ ?? _ha.identity());
    return out;
  }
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
  // Gaussian smoothing within a segment (a clip may ask for less: a spin of
  // ~90 degrees a frame averaged over BAKE_SIGMA's window turns to mush)
  const sig = Math.max(1e-3, clip.sigma ?? BAKE_SIGMA);
  const R = Math.ceil(sig * BAKE_HZ * 2.5);
  const w = [];
  for (let k = -R; k <= R; k++) w.push(Math.exp(-0.5 * (k / (sig * BAKE_HZ)) ** 2));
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
  if (out.h && B.h) out.h.fromArray(B.h, j * 4).slerp(_bq2.fromArray(B.h, j * 4 + 4), u);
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

let _flashTex = null;
/** A soft white star burst (made once, on a canvas). */
function flashTexture() {
  if (_flashTex || typeof document === 'undefined') return _flashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,240,220,0.7)');
  r.addColorStop(1, 'rgba(255,200,150,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.8)'; // the star's rays
  g.fillRect(0, 31, 64, 2);
  g.fillRect(31, 0, 2, 64);
  _flashTex = new THREE.CanvasTexture(c);
  return _flashTex;
}
let _raysTex = null;
/** Thin light rays out from a point (an energy knife's stab), white at the heart. */
function raysTexture() {
  if (_raysTex || typeof document === 'undefined') return _raysTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  const lens = [62, 34, 50, 28, 58, 30, 46, 36];
  for (let i = 0; i < 8; i++) {
    g.save();
    g.rotate((i / 8) * Math.PI * 2 + (i % 2 ? 0.12 : 0));
    const L = lens[i];
    const lg = g.createLinearGradient(0, 0, L, 0);
    lg.addColorStop(0, 'rgba(255,255,255,1)');
    lg.addColorStop(0.4, 'rgba(255,255,255,0.55)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(0, -2.2);
    g.lineTo(L, 0);
    g.lineTo(0, 2.2);
    g.fill();
    g.restore();
  }
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  r.addColorStop(0, 'rgba(255,255,255,0.9)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(-64, -64, 128, 128);
  _raysTex = new THREE.CanvasTexture(c);
  return _raysTex;
}
// a looping inspect (GILDED's spin on the finger): each press again spins it this much faster, up to the cap
const INSPECT_SPEED_STEP = 0.5;
const INSPECT_MAX_SPEED = 3;
const BLEND = 0.05; // s to blend into a new motion (short: swings should snap)
// the fingers' play while a knife spins on them: how much of it each joint takes (knuckle to tip)
const FPLAY_W = [1, 0.7, 0.45];

export class MeleeSystem {
  static id = 'melee';
  static deps = ['weapons', 'player', 'physics'];

  /** Swap the knife's look (settings: knifeSkin); keeps its pose. */
  setSkin(id) {
    const skin = KNIFE_SKINS[id] ? id : 'combat';
    if (this.knife?.userData.skin === skin && this.knife.userData.ready) return;
    if (!knifeReady(skin)) {
      // a pack knife: its stand-in now, its own model once downloaded
      loadKnife(skin).then((ok) => {
        if (ok && (this.ctx.settings?.knifeSkin ?? 'combat') === skin) this.setSkin(skin);
      });
      if (this.knife?.userData.skin === skin) return;
    }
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
    this._buildGhosts(skin);
    const sk = KNIFE_SKINS[skin];
    // what the fingers close on (and get out of the way of): each moving part's box
    this._cols = null;
    if (sk.wrap) {
      // a one-piece knife: the fingers stop on its handle
      const body = k.children[0];
      const box = new THREE.Box3();
      body.children.forEach((m) => {
        if (!m.isMesh || !sk.wrap.includes(m.name.slice(6))) return;
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox);
      });
      this._cols = [{ obj: body, box, inv: new THREE.Matrix4(), scale: 1, on: true, part: 'grip', last: null }];
    } else if (sk.parts) {
      const body = k.children[0];
      this._cols = sk.parts.map((part) => {
        const obj = part === 'blade' ? body : k.userData.handles[part];
        const box = new THREE.Box3();
        obj.children.forEach((m) => {
          if (!m.isMesh || m.userData.part !== part) return;
          m.geometry.computeBoundingBox();
          box.union(m.geometry.boundingBox.clone().translate(m.position));
        });
        return { obj, box, inv: new THREE.Matrix4(), scale: 1, on: true, part, last: null };
      });
    }
    this.set = sk.set ?? KNIFE_SET;
    if (this.trail) this.trail.material.uniforms.uC.value.setRGB(...(this.set.trailColor ?? [0.85, 0.92, 1.0]));
    if (this.trail) this.trail.material.uniforms.uE.value = this.set.trailStyle === 'energy' ? 1 : 0;
    this._applySetFx();
    // the blade lit up mid-swing (a look with `bladeGlow`): its metal parts take an emissive tint
    this._bladeMats = [];
    if (this.set.bladeGlow) {
      k.traverse((o) => {
        if (o.isMesh && /^knife_(gold|steel|blade|edge)$/.test(o.material.name)) {
          o.material.emissive.setRGB(...this.set.bladeGlow);
          o.material.emissiveIntensity = 0;
          this._bladeMats.push(o.material);
        }
      });
    }
    // the ring's glow, pulsed by a clip's flashes
    this._glowMats = [];
    k.traverse((o) => { if (o.isMesh && o.material.name === 'knife_glow') this._glowMats.push(o.material); });
    this._poses = sk.poses ?? ['fist', 'open'];
    if (this._clip && !this.set.clips[this._clipName]) this._clip = null;
    if (this._clip) this._clip = this.set.clips[this._clipName];
    // the hand round the grip (knife space)
    const g = sk.grip;
    if (sk.fist) {
      // a real fist: the handle runs across the four fingers and the grip's
      // middle sits on the axis the closed fingers wrap round (measured off
      // the fist pose in hands.js), not off to one side of the hand
      const F = sk.fist;
      const turn = _e2.set(sk.tilt ?? 0, 0, 0); // F is in model space; the hand holds the turned knife
      _v.fromArray(F.finger).applyEuler(turn);
      _v3.fromArray(F.back).applyEuler(turn);
      const [fx, fy, fz, bx, by, bz] = [_v.x, _v.y, _v.z, _v3.x, _v3.y, _v3.z];
      handBasis(this._gripQ, fx, fy, fz, bx, by, bz);
      const sz = sk.size ?? 1;
      _v.fromArray(F.hold).sub(_v2.fromArray(sk.pivot ?? [0, 0, 0])).applyEuler(turn).multiplyScalar(sz); // pivot -> where the fist closes
      _v.applyQuaternion(_qa.copy(this._gripQ).invert());
      this._gripAt.fromArray(F.palm).sub(_v);
    } else if (g) {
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
    this._flipEv = { kind: 'clack', v: 0 };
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
    this._tw = 0; // how far the hand has gone over to a balisong twirl's index grip
    this._twLin = 0;
    this._twDir = new THREE.Vector3(); // which way along the pin the twirl's index lies (kept while it lasts)
    this._twR = new THREE.Quaternion(); // the turn applied to the knife through a twirl (fixed as it starts)
    this._twBack = new THREE.Vector3(); // the twirl hand's back, kept from frame to frame
    this._h0 = new THREE.Quaternion();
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
      // the other hand, for the clips that use it (the balisong's heavy)
      this.armL = new Arm(-1, handMats, { scale: 0.97, shoulderX: 0.2, shoulderY: -0.22, shoulderZ: 0.02, pose: 'open' });
      this.armL.root.visible = false;
      this.anchor.add(this.armL.root);
      this._lP = new THREE.Vector3().fromArray(L_OFF.p);
      this._lQ = handBasis(new THREE.Quaternion(), ...L_OFF.f, ...L_OFF.b);
    }

    // ---- slash trail: a ribbon behind the blade, additive ----
    const tpos = new Float32Array(TRAIL_N * 2 * 3);
    const talpha = new Float32Array(TRAIL_N * 2);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
    tg.setAttribute('alpha', new THREE.BufferAttribute(talpha, 1));
    // across the ribbon: 0 at the blade's tip, 1 at its middle (an energy trail is white at the edge)
    const tside = new Float32Array(TRAIL_N * 2);
    for (let i = 0; i < TRAIL_N; i++) tside[i * 2 + 1] = 1;
    tg.setAttribute('side', new THREE.BufferAttribute(tside, 1));
    const idx = [];
    for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float alpha; attribute float side; varying float vA; varying float vS; void main(){ vA = alpha; vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      uniforms: { uC: { value: new THREE.Color(0.85, 0.92, 1.0) }, uE: { value: 0 } },
      // plain: one colour fading toward the middle; energy (uE 1): a white-hot
      // edge along the tip's path inside a wide glow of the colour
      fragmentShader: 'uniform vec3 uC; uniform float uE; varying float vA; varying float vS;'
        + ' void main(){'
        + '  float core = exp(-vS * 5.0); float glow = 1.0 - vS * vS;'
        + '  vec3 eC = min(mix(uC * 0.8, vec3(1.0), core), vec3(1.0));'
        + '  float eA = clamp(0.55 * glow + core, 0.0, 1.0);'
        + '  float pA = vA * mix(1.0, 0.15, vS);'
        + '  gl_FragColor = uE > 0.5 ? vec4(eC, eA * vA) : vec4(uC * pA, pA); }',
    }));
    this.trail.frustumCulled = false;
    this.trail.userData.owNoShadow = true;
    this.trail.userData.owNoPrepass = true;
    this.trail.renderOrder = 22;
    this.trail.visible = false;
    this._trail = [];
    this.anchor.add(this.trail);
    this.trail.material.uniforms.uC.value.setRGB(...(this.set.trailColor ?? [0.85, 0.92, 1.0]));
    this.trail.material.uniforms.uE.value = this.set.trailStyle === 'energy' ? 1 : 0;
    this._fPlay = new Float32Array(4);
    this._fPlayOn = false;
    this._slashGlow = 0;

    // a clip's flashes (`flash: [[t, 'ring' | 'tip'], ...]`): a white burst on the knife
    this._flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), color: 0xfff4e0, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this._flash.visible = false;
    this._flash.renderOrder = 23;
    this._flash.userData.owNoShadow = true;
    this.anchor.add(this._flash);
    // and an energy knife's stab: rays of light out from the tip
    this._rays = new THREE.Sprite(new THREE.SpriteMaterial({ map: raysTexture(), color: 0xc9b6ff, transparent: true, depthWrite: false, depthTest: false })); // drawn over: violet on a bright sky too
    this._rays.visible = false;
    this._rays.renderOrder = 23;
    this._rays.userData.owNoShadow = true;
    this.anchor.add(this._rays);
    this._applySetFx();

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
      this.ctx.events.emit('melee:equip', { skin: this.knife?.userData.skin });
      this._combo = 0;
      this._justEquipped = true;
      if (this.ctx.input?._adsToggled) this.ctx.input.toggleAds(false);
      this._adsPrev = !!this.ctx.input?.ads;
    } else {
      this._sfxOff();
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
    // the same for every look: the next light swing may cut a recovery short
    // after cycleTime, anything may cut a heavy's after heavyFree
    if (this.set.combo.includes(this._clipName)) return this._gt < KNIFE.cycleTime;
    if (this._clipName === 'heavy') return this._gt < KNIFE.heavyFree;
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
    // the inspect has its own recording: started with it, cut when it is cut
    this._sfxOff();
    this._retDone = false;
    if (name === 'inspect') this._sfxOn('bf/inspect');
    this._clip = this.set.clips[name];
    // a look with several inspects plays them in turn
    if (name === 'inspect' && this.set.inspects) {
      this._insp = ((this._insp ?? -1) + 1) % this.set.inspects.length;
      this._clip = this.set.inspects[this._insp];
    }
    this._clipName = name;
    this._t = 0;
    this._gt = 0;
    this._inspSpeed = this._inspRate = 1;
    this._struck = false;
  }

  /** When the blade lands in this look's own motion, and when every look lands it. */
  _hitTimes(name) {
    const own = this.set.strike[name];
    const shared = name === 'heavy' ? KNIFE.hitHeavy : this.set.combo.includes(name) ? KNIFE.hitLight : null;
    return own != null && shared != null ? [own, shared] : null;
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
        else if (input.actionPressed('reload') || input.pressed('KeyY') || input.pressed('KeyI')) {
          // R (reload) inspects too; an inspect that loops spins faster for each press
          if (this._clipName === 'inspect' && this._clip?.loop) this._inspSpeed = Math.min(INSPECT_MAX_SPEED, this._inspSpeed + INSPECT_SPEED_STEP);
          else this._play('inspect');
        }
      }
    }
    this._adsPrev = adsNow && !input._adsToggled;
    this._justEquipped = false;

    // ---- advance the clip; the strike lands at its moment ----
    const step = this.hold ? 0 : Math.min(0.1, Math.max(0, dt)); // hold: tests freeze a frame
    if (this._clip) {
      const lp = this._clip.loop;
      if (lp) {
        // a looping inspect: its lead-in at speed, then round its loop (quicker
        // for each press, eased up to it) until something else is played
        this._inspRate += (this._inspSpeed - this._inspRate) * Math.min(1, step * 6);
        this._gt += this._gt >= lp[0] ? step * this._inspRate : step;
        if (this._gt >= lp[1]) this._gt = lp[0] + ((this._gt - lp[0]) % (lp[1] - lp[0]));
      } else this._gt += step;
      // the motion runs to its own hit as fast as the shared clock needs, then at speed
      const ht = this._hitTimes(this._clipName);
      this._t = !ht ? this._gt : this._gt < ht[1] ? (this._gt * ht[0]) / ht[1] : ht[0] + this._gt - ht[1];
      const strikeAt = ht ? ht[1] : this.set.strike[this._clipName];
      if (strikeAt != null && !this._struck && this._gt >= strikeAt) {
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

  /**
   * Motion blur for a knife with moving parts (the balisong): a few faint
   * copies laid between last frame's pose and this one, shown only while a
   * part turns faster than the eye can follow from one frame to the next.
   */
  _buildGhosts(skin) {
    for (const gh of this._ghosts ?? []) {
      gh.g.removeFromParent();
      gh.g.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
    }
    this._ghosts = null;
    this._prevK = { p: new THREE.Vector3(), q: new THREE.Quaternion(), a: 0, b: 0, has: false };
    if (!KNIFE_SKINS[skin]?.parts) return;
    this._ghosts = GHOST_AT.map((f) => {
      const g = buildKnife({ skin });
      const mats = [];
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        o.userData.owNoShadow = true;
        o.material.transparent = true;
        o.material.depthWrite = false;
        o.material.opacity = 0;
        mats.push(o.material);
      });
      g.visible = false;
      this.anchor.add(g);
      return { g, f, mats, hd: g.userData.handles };
    });
  }

  /**
   * The balisong's sounds, read off its parts as they move: the blade (against
   * handle a) or handle b knocking on a stop (open or shut) clacks, louder the
   * faster it came; the whole knife spun fast on the fingers whirs.
   */
  _sfxOn(sfx) {
    this._sfx = true;
    this.ctx.events.emit('melee:inspect', { on: true, skin: this.knife?.userData.skin, sfx });
  }

  _sfxOff() {
    if (this._sfx) this.ctx.events.emit('melee:inspect', { on: false });
    this._sfx = false;
  }

  _flipSounds(P, dt) {
    // a combo's return flourish has its own recording (its last clack meets the final flick open)
    const ret = RET_SFX_AT[this._clipName];
    if (ret !== undefined && this._t >= ret[0] && !this._retDone) { this._retDone = true; this._sfxOn(ret[1]); }
    if (this._clipName === 'draw' || this._clipName === 'inspect' || (ret !== undefined && this._retDone)) {
      // the draw and the inspect have their own recordings; keep the state current only
      const st = this._snd;
      if (st) { st.a = P.a; st.b = P.b; st.s = P.s; st.va = st.vb = 0; st.armA = st.armB = false; }
      return;
    }
    const st = (this._snd ??= { a: P.a, b: P.b, s: P.s, va: 0, vb: 0, armA: false, armB: false, whir: 0 });
    const hitStop = (v, prev, vPrev, lo, hi, armed) => {
      const d = Math.min(Math.abs(v - lo), Math.abs(v - hi));
      if (d > 0.3) return 1; // away from the stops: arm
      if (armed && d < 0.07 && vPrev > 6) return 2; // came in fast: clack
      return armed ? 3 : 0;
    };
    const va = Math.abs(P.a - st.a) / dt;
    const vb = Math.abs(P.b - st.b) / dt;
    const ra = hitStop(P.a, st.a, Math.max(va, st.va), -Math.PI, 0, st.armA);
    const rb = hitStop(P.b, st.b, Math.max(vb, st.vb), 0, Math.PI, st.armB);
    const ev = this._flipEv;
    if (ra === 2 || rb === 2) {
      ev.kind = 'clack';
      ev.v = Math.min(1, Math.max(ra === 2 ? Math.max(va, st.va) : 0, rb === 2 ? Math.max(vb, st.vb) : 0) / 40);
      this.ctx.events.emit('melee:flip', ev);
    }
    st.armA = ra === 1 || ra === 3;
    st.armB = rb === 1 || rb === 3;
    // the whole knife spun on the fingers (its blade and handle a turning together)
    const vs = Math.abs(P.s - st.s) / dt;
    st.whir -= dt;
    if (vs > 14 && Math.abs(P.s + P.a - (st.s + st.a)) / dt > 14 && st.whir <= 0) {
      ev.kind = 'whir';
      ev.v = Math.min(1, vs / 60);
      this.ctx.events.emit('melee:flip', ev);
      st.whir = (2 * Math.PI) / vs; // one a turn
    }
    st.a = P.a; st.b = P.b; st.s = P.s; st.va = va; st.vb = vb;
  }

  /** A clip's flashes at clip time t: the burst on the ring or the tip, and the ring's glow turned up. */
  _flashes(t, clip) {
    let f = 0;
    let where = 'ring';
    for (const [ft, w] of clip.flash ?? []) {
      const d = t - ft;
      const v = d < -0.03 || d > 0.22 ? 0 : d < 0 ? 1 + d / 0.03 : 1 - d / 0.22;
      if (v > f) { f = v; where = w; }
    }
    for (const m of this._glowMats ?? []) m.emissiveIntensity = 1.6 + f * 5;
    const fl = this._flash;
    if (!fl) return;
    fl.visible = f > 0.01;
    const rays = this._rays;
    if (rays) rays.visible = fl.visible && where === 'tip' && !!this.set.flashRays;
    if (!fl.visible) return;
    this.knife.updateMatrix();
    fl.position.copy(where === 'tip' ? this.knife.userData.tip : this.knife.userData.pivot).applyMatrix4(this.knife.matrix);
    fl.scale.setScalar(0.03 + 0.07 * f);
    fl.material.opacity = Math.min(1, f * 1.4);
    if (rays?.visible) {
      // a burst that opens out and fades, turning a little as it goes
      rays.position.copy(fl.position);
      rays.scale.setScalar(0.05 + 0.13 * (1 - f * f) + 0.04 * f);
      rays.material.rotation = 0.3 + (1 - f) * 0.5;
      rays.material.opacity = Math.min(1, f * 1.6);
    }
  }

  /** The look's own colours for its flashes (flashColor) and rays. */
  _applySetFx() {
    // an energy trail is drawn over the scene (it shows on a bright sky too); a plain one adds light
    const tm = this.trail?.material;
    if (tm) {
      const energy = this.set?.trailStyle === 'energy';
      tm.uniforms.uE.value = energy ? 1 : 0;
      const bl = energy ? THREE.NormalBlending : THREE.AdditiveBlending;
      if (tm.blending !== bl) { tm.blending = bl; tm.needsUpdate = true; }
    }
    const c = this.set?.flashColor;
    if (this._flash) this._flash.material.color.setRGB(...(c ?? [1, 0.957, 0.878]));
    if (this._rays) this._rays.material.color.setRGB(...(this.set?.raysColor ?? [0.62, 0.48, 1]));
  }

  /** A key of the left hand's track as a place and a turn. */
  _leftAt(at, p, q) {
    const k = at === 'off' ? L_OFF : at === 'cup' ? (this.set.cup ?? L_CUP) : typeof at === 'string' ? (this.set.leftAt?.[at] ?? L_OFF) : at;
    p.fromArray(k.p);
    if (at === 'cup' || k.rel) p.add(this._handP);
    handBasis(q, ...k.f, ...k.b);
  }

  /** The left hand: follows the clip's `left` track, or goes away below. */
  _leftHand(dt) {
    const track = this._clip?.left;
    const L = this.armL;
    let pose = L.pose;
    let show;
    if (track) {
      const t = this._t;
      let i = 0;
      while (i < track.length - 2 && track[i + 1].t <= t) i++;
      const a = track[i];
      const b = track[i + 1];
      let u = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
      u = u * u * (3 - 2 * u);
      this._leftAt(a.at, _lpA, _lqA);
      this._leftAt(b.at, _lpB, _lqB);
      this._lP.lerpVectors(_lpA, _lpB, u);
      this._lQ.slerpQuaternions(_lqA, _lqB, u);
      for (const k of track) if (k.pose && k.t - 0.08 <= t) pose = k.pose;
      show = t >= b.t ? b.at !== 'off' : !(a.at === 'off' && b.at === 'off');
    } else {
      // no track: away below, or where this look keeps it at rest (on the right fist)
      const at = this.set.idleLeft ?? 'off';
      this._leftAt(at, _lpA, _lqA);
      const k = dt > 0 ? 1 - Math.exp(-dt / 0.06) : 1;
      this._lP.lerp(_lpA, k);
      this._lQ.slerp(_lqA, k);
      if (at !== 'off') pose = this.set.idleLeftPose ?? pose;
      show = at !== 'off' || (L.root.visible && this._lP.distanceTo(_lpA) > 0.02);
    }
    L.root.visible = show;
    if (!show) return;
    L.solve(this._lP, this._lQ);
    if (dt > 0) L.easePose(pose, 1 - Math.exp(-dt / 0.04));
    else if (L.pose !== pose) L.setPose(pose);
  }

  _blur(P, dt) {
    if (!(dt > 0)) return; // a frozen frame keeps the blur it had
    const pk = this._prevK;
    const k = this.knife;
    let sp = 0;
    if (pk.has) {
      sp = Math.max(2 * Math.acos(Math.min(1, Math.abs(k.quaternion.dot(pk.q)))), Math.abs(P.a - pk.a), Math.abs(P.b - pk.b));
      // per frame: so a slow frame rate smears more, as an eye or a camera would
    }
    const strength = Math.min(1, Math.max(0, (sp - 0.3) / 0.6));
    for (const gh of this._ghosts) {
      gh.g.visible = strength > 0;
      if (!gh.g.visible) continue;
      gh.g.position.lerpVectors(k.position, pk.p, gh.f);
      gh.g.quaternion.slerpQuaternions(k.quaternion, pk.q, gh.f);
      gh.g.scale.copy(k.scale);
      gh.hd.a.rotation.x = P.a + (pk.a - P.a) * gh.f;
      gh.hd.b.rotation.x = P.b + (pk.b - P.b) * gh.f;
      const op = 0.4 * (1 - gh.f) * strength;
      for (const m of gh.mats) m.opacity = op;
    }
    pk.p.copy(k.position);
    pk.q.copy(k.quaternion);
    pk.a = P.a;
    pk.b = P.b;
    pk.has = true;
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

  /**
   * Balisong physics. The hand holds handle a (the pose's frame); the blade
   * hangs on pin a and handle b on the blade, and both swing as the wrist
   * moves them: each is a pendulum on its pin, pushed by gravity less the
   * pin's own acceleration, and left behind when the wrist turns. As on a
   * real one, each part turns only half a turn against the one it hangs on
   * and stops there with a small knock:
   *   s  the blade against handle a: 0 open, π shut
   *   b  handle b against the blade: 0 open, π shut
   * A key's `lock` ('open' | 'shut') means the fist holds both handles (the
   * motion starts and ends that way); a key's `kick` / `kickB` (rad/s) is a
   * flick of the thumb or fingers that sets a part going as the clip passes it.
   */
  _flip(P, t, clip, dt) {
    const F = this._fs ?? (this._fs = { s: 0, sv: 0, b: 0, bv: 0, pv: new THREE.Vector3(), pp: new THREE.Vector3(), qp: new THREE.Quaternion(), w: 0, has: false, t: 0, clip: null });
    // the clip's own state at t: the last key's lock, the kicks passed since last frame
    let lock = 'open';
    for (const k of clip) {
      if (k.t > t + 1e-6) break;
      if (k.lock !== undefined) lock = k.lock;
    }
    const fresh = F.clip !== clip || t < F.t - 1e-6;
    if (fresh) F.t = t; // a new clip (or a seek back): kicks from here on
    for (const k of clip) if ((k.kick || k.kickB) && k.t > F.t && k.t <= t + 1e-6) {
      // a flick sets the blade going; handle b keeps its own way (so against the blade it goes the other way)
      F.sv += k.kick ?? 0;
      F.bv += (k.kickB ?? 0) - (k.kick ?? 0);
    }
    F.t = t;
    F.clip = clip;
    if (!(dt > 0) || this.hold) {
      // no time going by (the knife put on screen, tests holding a frame): no forces, just stay put
      if (!F.has) { F.s = F.b = lock === 'shut' ? Math.PI : 0; F.sv = F.bv = 0; }
      F.has = true;
      F.pp.copy(P.p); F.qp.copy(P.q); F.pv.set(0, 0, 0); F.w = 0;
    } else {
      const h = Math.min(dt, 1 / 30);
      if (!F.has) { F.pp.copy(P.p); F.qp.copy(P.q); F.has = true; }
      // the pin's acceleration and the wrist's turn about the pins (smoothed: the pose is a curve sampled per frame)
      const v = _v.copy(P.p).sub(F.pp).divideScalar(h);
      const acc = _v2.copy(v).sub(F.pv).divideScalar(h);
      F.pv.lerp(v, 0.6);
      _qb.copy(F.qp).invert().multiply(P.q);
      if (_qb.w < 0) _qb.set(-_qb.x, -_qb.y, -_qb.z, -_qb.w);
      const w = (2 * Math.atan2(_qb.x, _qb.w)) / h;
      const alpha = (w - F.w) / h;
      F.w += (w - F.w) * 0.6;
      F.pp.copy(P.p); F.qp.copy(P.q);
      // gravity less the pin's acceleration, in the hand's frame (only y, z matter: the pins run along x)
      _v3.set(0, -9.8, 0).sub(acc.clampLength(0, 80)).applyQuaternion(_qa.copy(P.q).invert());
      const gy = _v3.y, gz = _v3.z;
      const torque = (ang, base) => {
        // a part pointing `base` (+1 to the butt, -1 to the tip) turned by ang about x: its push about x
        const cy = -base * Math.sin(ang), cz = base * Math.cos(ang);
        return cy * gz - cz * gy;
      };
      const A = Math.max(-400, Math.min(400, alpha));
      const n = 4, st = h / n;
      for (let i = 0; i < n; i++) {
        // the blade (tip end, base -1) on pin a; handle b (butt end, base +1) on the blade
        const bladeAcc = 7 * torque(F.s, -1) - A;
        const bAcc = 8 * torque(F.s + F.b, 1) - A - bladeAcc;
        F.sv += (bladeAcc - 0.5 * F.sv) * st;
        F.bv += (bAcc - 0.5 * F.bv) * st;
        if (lock) {
          // held in the fist: pulled firmly to open or shut
          const goal = lock === 'shut' ? Math.PI : 0;
          F.sv += (-900 * (F.s - goal) - 55 * F.sv) * st;
          F.bv += (-900 * (F.b - goal) - 55 * F.bv) * st;
        }
        F.s += F.sv * st;
        F.b += F.bv * st;
        // the stops: half a turn each way, a small knock back. Handle b
        // rides on the blade but is not stopped with it: it carries on
        // round (that is what wraps it over the blade when a flip shuts)
        const sv0 = F.sv;
        if (F.s < 0) { F.s = 0; if (F.sv < 0) F.sv *= -0.18; }
        if (F.s > Math.PI) { F.s = Math.PI; if (F.sv > 0) F.sv *= -0.18; }
        F.bv += sv0 - F.sv;
        if (F.b < 0) { F.b = 0; if (F.bv < 0) F.bv *= -0.18; }
        if (F.b > Math.PI) { F.b = Math.PI; if (F.bv > 0) F.bv *= -0.18; }
      }
    }
    P.s = F.s;
    P.a = -F.s;
    P.b = F.b;
  }

  /** Tests: play a clip from its start to t in even 1/60 s steps (the flips are simulated), then hold there. */
  seek(name, t, variant) {
    this.hold = false;
    if (variant !== undefined) this._insp = variant - 1;
    this._play(name);
    this._blendT = BLEND;
    if (this._fs) this._fs.has = false;
    const clip = this._clip;
    const lock0 = clip[0].lock;
    this._applyPose(0, clip, 0);
    if (this._fs) { this._fs.s = this._fs.b = lock0 === 'shut' ? Math.PI : 0; this._fs.sv = this._fs.bv = 0; }
    const lp = clip.loop;
    const wrap = (x) => (lp && x >= lp[1] ? lp[0] + ((x - lp[0]) % (lp[1] - lp[0])) : x);
    for (let k = 1; k / 60 <= t + 1e-9; k++) {
      this._t = wrap(k / 60);
      this._applyPose(this._t, clip, 1 / 60);
    }
    this._t = this._gt = wrap(t);
    this.hold = true;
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

    // a balisong: the blade and the free handle swing on their own (see _flip)
    if (this.set.flip) this._flip(P, t, clip, dt);

    // a balisong twirl spins on the index (see below): the knife's plane is
    // turned so its pin points forward, left and a little up, where an index finger
    // reaching from the right hand can lie along it (pointed straight into the
    // screen, the forearm would come at the eye and hide the hand)
    if (this._cols) {
      // (the inspect and the heavy's flourish: the draw's twirl is liked as it is, on the fist)
      const on = TWIRL_CLIPS.has(this._clipName) && (this._poses[+P.o] ?? this._poses[0]) === 'bfTwirl';
      // eased in and out on an S curve over TWIRL_IN s: no first-frame lurch
      this._twLin = Math.max(0, Math.min(1, (this._twLin ?? 0) + (on ? 1 : -1) * (dt > 0 ? dt / TWIRL_IN : 1)));
      const u = this._twLin;
      this._tw = u * u * (3 - 2 * u);
      if (this._tw > 1e-3) {
        // The turn that brings the pin onto TWIRL_AXIS is worked out once, as
        // the twirl starts, and the whole twirl is turned by that same amount;
        // which way along the pin the index lies is kept from frame to frame.
        // (Re-aiming the moving pin at a fixed axis every frame has to jump
        // somewhere: the hand flipped over whenever the pin swung past it.)
        _v.set(1, 0, 0).applyQuaternion(P.q);
        if (this._twDir.lengthSq() === 0) {
          if (_v.dot(TWIRL_AXIS) < 0) _v.negate();
          this._twR.setFromUnitVectors(_v, TWIRL_AXIS);
        }
        this._h0.copy(P.h); // the hand as the bake has it (placement stays on it)
        P.q.premultiply(_qa.identity().slerp(this._twR, this._tw));
        P.h.premultiply(_qa);
        _v.set(1, 0, 0).applyQuaternion(P.q);
        if (this._twDir.lengthSq() === 0) {
          // start with the index the way the fingers already point, the back
          // of the hand the way it already faces: the hand turns the short way
          if (_v.dot(_v2.set(0, 0, -1).applyQuaternion(P.h)) < 0) _v.negate();
          if (_v.dot(TWIRL_AXIS) < -0.2) _v.negate(); // but never back at the eye
          this._twBack.set(0, 1, 0).applyQuaternion(P.h);
        } else if (_v.dot(this._twDir) < 0) _v.negate();
        this._twDir.copy(_v);
      } else {
        this._twDir.set(0, 0, 0);
        this._twBack.set(0, 0, 0);
      }
    } else this._tw = this._twLin = 0;

    // knife = pose + spin about its flat's normal through the pivot (the
    // middle of the grip, or the karambit's ring); the hand does not spin
    this.knife.quaternion.copy(P.q).multiply(_qa.setFromAxisAngle(X, P.s));
    this.knife.position.copy(this.knife.userData.pivot).applyQuaternion(this.knife.quaternion).negate().add(P.p);
    // a balisong's handles swing on their own pins (angles relative to the blade)
    const hd = this.knife.userData.handles;
    if (hd) {
      hd.a.rotation.x = P.a;
      hd.b.rotation.x = P.b;
      if (dt > 0 && this.anchor.visible && !this.hold) this._flipSounds(P, dt);
    }
    if (this._ghosts) this._blur(P, this.hold ? 0 : dt);
    this._flashes(t, clip);
    if (this.armR) {
      // the hand holds the pivot (the karambit's ring on its index)
      let grip = this._poses[+P.o] ?? this._poses[0]; // o: which of the skin's hand poses (0 the fist; 1 open, twirls ride on it)
      if (grip === 'bfTwirl' && this._tw > 0.5) grip = 'bfFan'; // the inspect's fans spin on a straight index
      // A balisong twirl spins on the index finger: the knife turns about its pin,
      // so the hand lets go of the handle and lays its index ALONG the pin's axis
      // (into the screen), the pin on the middle of the finger, the other fingers
      // curled away below it. Blended in and out over ~0.05 s.
      this._handQ.copy(P.h);
      if (this._tw > 1e-3) {
        // the index along the pin; the back of the hand up, or as near up as it
        // was last frame (straight "up" turns the hand over when the pin does)
        _v.copy(this._twDir);
        const bk = this._twBack;
        if (bk.lengthSq() === 0) bk.set(0, 1, 0);
        bk.addScaledVector(_v, -bk.dot(_v));
        if (bk.lengthSq() < 1e-6) bk.set(0, 1, 0).addScaledVector(_v, -_v.y);
        bk.normalize().lerp(_v2.set(0, 1, 0).addScaledVector(_v, -_v.y).normalize(), 0.08).normalize(); // drifts back toward up
        handBasis(_qb, _v.x, _v.y, _v.z, bk.x, bk.y, bk.z);
        this._handQ.slerp(_qb, this._tw);
      }
      // placed as the fist would be (turning to a twirl, the hand turns where it is)
      this._handP.copy(this._gripAt).applyQuaternion(this._tw > 1e-3 ? this._h0 : P.h).negate().add(P.p);
      if (this._tw > 1e-3) this._handP.addScaledVector(TWIRL_SHIFT, this._tw); // and a little nearer the eye
      this.armR.solve(this._handP, this._handQ);
      // the fingers open and close over ~0.06 s (no snap); held still (tests), straight there
      const F = this.armR.fingers;
      if (this._fPlayOn) {
        // take back last frame's play of the fingers before easing to the pose
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) F[i].joints[j].rotation.x += this._fPlay[i] * FPLAY_W[j];
        this._fPlayOn = false;
      }
      if (dt > 0) this.armR.easePose(grip, 1 - Math.exp(-dt / 0.03));
      else if (this.armR.pose !== grip) this.armR.setPose(grip);
      const lp = this._clip?.loop;
      if (lp && grip === 'kunaiRing') {
        // spinning on the finger: the index gives with each pull of the blade,
        // the others ripple after it (a beat behind, one after another)
        const ph = (2 * Math.PI * (this._t - lp[0])) / (lp[1] - lp[0]);
        for (let i = 0; i < 4; i++) {
          this._fPlay[i] = (i === 0 ? 0.14 : 0.07) * Math.sin(ph - i * 0.7);
          for (let j = 0; j < 3; j++) F[i].joints[j].rotation.x -= this._fPlay[i] * FPLAY_W[j];
        }
        this._fPlayOn = true;
      }
      if (this._tw > 1e-3) {
        // the hand stays about where the fist was; the knife comes to it, its
        // pin onto the middle of the index
        this.anchor.updateMatrixWorld(true);
        const j = this.armR.fingers[0].joints[1];
        j.localToWorld(_v2.set(0, 0, -this.armR._segLength[0][1] * 0.6));
        this.anchor.worldToLocal(_v2);
        this.knife.position.addScaledVector(_v2.sub(P.p), this._tw);
      }
      if (this._cols) {
        // the fingers close on the handles, and let a swinging part past
        this.anchor.updateMatrixWorld(true);
        for (const c of this._cols) {
          c.inv.copy(c.obj.matrixWorld).invert();
          c.scale = _v.setFromMatrixScale(c.obj.matrixWorld).x;
        }
        // the handle in the fist only pushes while it turns in the hand (a fan
        // spins it round the pin); held still, the fist is wrapped round it
        const ca = this._cols[1] ?? { on: false };
        ca.on = Math.abs(P.s + P.a - (this._heldA ?? P.s + P.a)) > 0.02;
        this._heldA = P.s + P.a;
        this.armR.yieldTo(this._cols);
      }
      if (this.armL) this._leftHand(dt);
    }

    // ---- trail: the blade's tip and middle, the last few frames of a slash ----
    const win = this._clip ? (this._clip.trail ?? this.set.trail[this._clipName]) : null;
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
    const energy = this.set.trailStyle === 'energy';
    if (this._bladeMats?.length) {
      // the blade lights up through the swing and dims after it
      const to = slashing ? 1 : 0;
      this._slashGlow += (to - this._slashGlow) * (dt > 0 ? Math.min(1, dt * (slashing ? 30 : 8)) : 1);
      for (const m of this._bladeMats) m.emissiveIntensity = this._slashGlow * 1.3;
    }
    if (this.trail.visible) {
      const pos = this.trail.geometry.attributes.position;
      const al = this.trail.geometry.attributes.alpha;
      for (let i = 0; i < TRAIL_N; i++) {
        const s = tr[Math.min(i, tr.length - 1)];
        if (energy) pos.setXYZ(i * 2, s[0].x * 1.12 - s[1].x * 0.12, s[0].y * 1.12 - s[1].y * 0.12, s[0].z * 1.12 - s[1].z * 0.12); // a little past the tip
        else pos.setXYZ(i * 2, s[0].x, s[0].y, s[0].z);
        pos.setXYZ(i * 2 + 1, s[1].x, s[1].y, s[1].z);
        const fade = 1 - i / tr.length;
        const a = i < tr.length ? (energy ? 0.9 * Math.sqrt(fade) : 0.55 * fade) : 0;
        al.setX(i * 2, a);
        al.setX(i * 2 + 1, a); // the shader fades it across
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
