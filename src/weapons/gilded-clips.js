/**
 * GILDED EDGE kunai: its first-person motions. Same key format as
 * knife-clips.js (see there), with what the kunai changes:
 *
 *   - the pivot is the finger ring's centre: `p` is where the RING is, and
 *     the knife turns about it (round the index finger through it)
 *   - held in a forward grip, the index through the ring, both hands at rest
 *     (the left one cupped over the right fist)
 *   - a spin on the finger is keyed as the knife's own turn (`r`), the hand
 *     held still by `hr` (the hand holds as if the knife were at hr): the
 *     ring stays on the finger whichever way the knife points
 *
 * Every key was read off the three reference clips (right click: the stab
 * and its spinning return; left click once, twice and three times, each
 * with its return; the draw three times over),
 * frame by frame on a 10 % grid: where the ring sits on screen and which
 * way the tip points (screen angle, 0 right, 90 up, counted on through
 * whole turns so a spin keeps its sense), or where the tip is seen. Times are
 * the clips' own.
 *
 * Pure data and arithmetic (no three.js), so tools can load it in Node.
 */
import { scr, aim } from './knife-clips.js';

const TAN = Math.tan(Math.PI / 6);
const ASPECT = 16 / 9;
const LEN = 0.2376; // ring centre -> tip (m)
const D = 0.42; // the ring's usual depth

const nrm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** `v` made square to the unit vector `t`. */
const perp = (v, t) => {
  const d = dot(v, t);
  return nrm([v[0] - d * t[0], v[1] - d * t[1], v[2] - d * t[2]]);
};

/** Knife orientation: the tip along `dir`, the ring's axis (toward the back of the hand) along `axis`. */
const lie = (dir, axis) => {
  const t = nrm(dir);
  return aim(t, cross(t, perp(axis, t)));
};

/**
 * The tip's direction for a ring at (u, v, d) whose tip is seen at (tu, tv):
 * the point on that line of sight LEN from the ring (the farther one: the
 * tip reaches away from the eye unless `near`).
 */
function toward(u, v, d, tu, tv, near = false) {
  const R = scr(u, v, d);
  const w = scr(tu, tv, 1);
  const a = dot(w, w), b = -2 * dot(w, R), c = dot(R, R) - LEN * LEN;
  const disc = b * b - 4 * a * c;
  const lam = disc < 0 ? -b / (2 * a) : (-b + (near ? -1 : 1) * Math.sqrt(disc)) / (2 * a);
  return nrm([w[0] * lam - R[0], w[1] * lam - R[1], w[2] * lam - R[2]]);
}

/** A direction in the plane square to `axis` that is seen at screen angle `deg`. */
function onScreen(deg, axis) {
  const n = nrm(axis);
  const a = (deg * Math.PI) / 180;
  const e = [Math.cos(a), Math.sin(a), 0];
  if (Math.abs(n[2]) < 0.2) return perp(e, n); // a plane seen edge on: as near that way as it goes
  const lam = -dot(e, n) / n[2];
  return nrm([e[0], e[1], lam]);
}

// ---- the hand's holds (knife orientations whose fist is the hand wanted) ----
// at rest: the ring low in the middle, the blade forward and to the left,
// the back of the right hand up toward the eye
const IDLE_AT = [0.48, 0.68, D];
const IDLE_T = toward(0.48, 0.68, D, 0.3, 0.61);
const IDLE_N = perp([0.1, 0.75, 0.65], IDLE_T); // the ring's axis at rest
const IDLE_DEG = 168; // the blade on screen at rest
export const IDLE = { p: scr(...IDLE_AT), r: lie(IDLE_T, IDLE_N) };
// palm to us, fingers up (the back away): the knife turns flat to the eye
const FACE_N = [0.05, 0.12, -0.99];
const FACE = lie([1, 0, 0.05], FACE_N);
// palm down, the arm out from the right, fingers to the left: the knife
// hangs under the hand and turns in a plane tipped back toward the eye
const PALM_N = [0, 0.6, 0.8];
const PALM = lie([0, -0.8, 0.6], PALM_N);

const k = (t, p, r, o = 0, ease = 'smooth', x = null) => ({ t, p, r, s: 0, l: 1, o, ease, ...x });
/** A fist key: the ring at `at` ([u, v, d]), the tip seen at `tip` ([u, v]), the ring's axis. */
const F = (t, at, tip, axis = IDLE_N, ease = 'smooth', near = false) =>
  k(t, scr(...at), lie(toward(...at, ...tip, near), axis), 0, ease);
/** A turn on the finger: the ring at `at`, the blade at screen angle `deg` in the plane of `hold`'s ring axis. */
const T = (t, at, deg, hold, ease = 'linear', o = 1) =>
  k(t, scr(...at), lie(onScreen(deg, hold.n), hold.n), o, ease, { hr: hold.r });
const HOLD = {
  idle: { r: IDLE.r, n: IDLE_N },
  face: { r: FACE, n: FACE_N },
  palm: { r: PALM, n: PALM_N },
};
const idle = (t, ease = 'smooth') => k(t, IDLE.p, IDLE.r, 0, ease);
/** The catch every motion ends on: the blade swung up, over to the left, into the fist (and the ring flashes). */
const CATCH = (t0, at, turns = 0) => [
  T(t0, at, 90 + 360 * turns, HOLD.idle),
  T(t0 + 0.033, [0.53, 0.67, D], 128 + 360 * turns, HOLD.idle),
  T(t0 + 0.067, [0.49, 0.68, D], IDLE_DEG - 4 + 360 * turns, HOLD.idle, 'linear', 0),
];

// ---- the left hand: on the right fist, open low at the left, reaching in ----
const LEFT = {
  // out of the way, low at the left: the wrist below the corner, the fingers up and in
  low: { p: scr(0.03, 1.05, 0.36), f: [0.6, 0.55, -0.58], b: [-0.55, 0.1, 0.83] },
  // on its way in to the right wrist
  // the heavy's two-handed hold: under the right fist, wrapped round it
  clasp: { p: scr(0.52, 1.0, 0.27), f: [0.5, 0.75, -0.45], b: [-0.75, 0.2, 0.65] },
  reach: { p: scr(0.2, 1.0, 0.36), f: [0.8, 0.45, -0.4], b: [-0.35, 0.45, 0.82] },
};
// at rest (from the right hand): the wrist low at the left, the back to the
// eye, the fingers across to the right wrist (rides with the right hand)
const CUP = { p: [-0.188, -0.085, -0.072], f: [0.85, 0.4, -0.35], b: [-0.3, 0.55, 0.78] };
const L = (t, at, pose) => ({ t, at, ...(pose ? { pose } : {}) });
// the spins turn ~90 degrees between keys: the bake's smoothing kept narrow
const withLeft = (keys, left, extra = {}) => Object.assign(keys, { left, sigma: 0.012 }, extra);

// =========================================================================
// draw: up from the bottom right on the open hand, a turn and a half on the
// index (anticlockwise, the hand drifting left), out and over palm down,
// caught two-handed
// =========================================================================
function draw() {
  const f = HOLD.face, pd = HOLD.palm;
  const keys = [
    T(0, [0.95, 1.2, D], 60, f, 'out'),
    T(0.04, [0.88, 0.75, D], 80, f),
    T(0.067, [0.84, 0.53, D], 90, f),
    T(0.1, [0.81, 0.51, D], 163, f),
    T(0.133, [0.79, 0.53, D], 215, f),
    T(0.15, [0.76, 0.55, D], 262, f),
    T(0.183, [0.67, 0.61, D], 300, f),
    T(0.217, [0.62, 0.62, D], 355, f),
    T(0.267, [0.57, 0.62, D], 390, f),
    T(0.3, [0.56, 0.62, D], 405, f),
    T(0.333, [0.56, 0.63, D], 425, f),
    T(0.366, [0.58, 0.66, 0.44], 450, f),
    // out forward palm down, the knife under it pointing left
    T(0.383, [0.6, 0.58, 0.58], 540, pd),
    T(0.416, [0.57, 0.72, 0.46], 550, pd),
    T(0.45, [0.6, 0.66, 0.43], 555, pd),
    T(0.483, [0.52, 0.62, 0.42], 520, pd),
    // the hands meet, blade up; over to the left into the fist
    ...CATCH(0.516, [0.5, 0.63, D], 1),
    idle(0.7, 'out'),
    idle(0.9),
  ];
  keys.spline = true;
  return withLeft(keys, [
    L(0, 'off', 'open'), L(0.33, 'off'), L(0.383, 'low'), L(0.45, 'reach'), L(0.53, 'cup', 'cup'),
  ], { flash: [[0.59, 'ring']], trail: [[0.06, 0.37], [0.5, 0.6]] });
}

// =========================================================================
// heavy: drop out of sight, rise two-handed and drive the point into the
// middle; hold, a roll of the wrist, out palm down to the left with the knife
// turning under the hand, back across to the right, caught
// =========================================================================
function heavy() {
  const pd = HOLD.palm;
  const back = { r: lie([-1, 0, 0.1], [0, 0.15, 0.99]), n: [0, 0.15, 0.99] }; // back of the hand to us, fingers up
  const keys = [
    idle(0),
    F(0.067, [0.92, 1.02, D], [0.58, 0.78], IDLE_N, 'in'),
    F(0.117, [0.95, 1.1, D], [0.66, 0.85]),
    F(0.2, [0.95, 1.18, D], [0.7, 0.9], IDLE_N, 'out'),
    F(0.233, [0.74, 0.86, D], [0.58, 0.6]),
    F(0.267, [0.62, 0.72, 0.4], [0.48, 0.48], IDLE_N, 'in'),
    F(0.3, [0.62, 0.7, 0.45], [0.47, 0.38], IDLE_N, 'out'),
    F(0.35, [0.62, 0.71, 0.45], [0.47, 0.38]),
    F(0.483, [0.63, 0.75, 0.44], [0.5, 0.5]),
    // the wrist rolls: the knife edge on, then hidden behind the back of the hand
    F(0.517, [0.66, 0.68, D], [0.52, 0.55], [-0.9, 0.2, 0.4]),
    F(0.55, [0.6, 0.66, D], [0.53, 0.55], [-0.8, 0, 0.6]),
    T(0.567, [0.62, 0.62, D], 270, back),
    T(0.6, [0.6, 0.6, D], 250, back),
    T(0.633, [0.6, 0.62, D], 220, back),
    T(0.65, [0.63, 0.66, D], 190, back),
    // palm down, out to the left, the knife turning under the hand
    T(0.7, [0.6, 0.62, D], 20, pd),
    T(0.717, [0.53, 0.66, D], 10, pd),
    T(0.75, [0.45, 0.66, D], 20, pd),
    T(0.767, [0.45, 0.68, D], 30, pd),
    T(0.783, [0.42, 0.73, D], 110, pd),
    T(0.817, [0.42, 0.72, D], 115, pd),
    T(0.85, [0.4, 0.82, D], 135, pd),
    T(0.883, [0.38, 0.88, D], 175, pd),
    // back across to the right, the knife hanging, flicked round
    T(0.917, [0.58, 0.9, D], 210, pd),
    T(0.95, [0.7, 0.78, D], 225, pd),
    T(0.983, [0.78, 0.66, D], 255, pd),
    T(1.017, [0.8, 0.62, D], 265, pd),
    T(1.033, [0.8, 0.58, D], 345, pd),
    T(1.067, [0.72, 0.56, D], 375, pd),
    T(1.1, [0.7, 0.56, D], 420, pd),
    ...CATCH(1.133, [0.58, 0.62, D], 1),
    idle(1.32, 'out'),
    idle(1.45),
  ];
  keys.spline = true;
  return withLeft(keys, [
    L(0, 'cup', 'cup'), L(0.18, 'clasp', 'fist'), L(0.48, 'clasp'), L(0.56, 'off', 'open'), L(1.03, 'off'), L(1.07, 'low'), L(1.12, 'reach'), L(1.17, 'cup', 'cup'),
  ], { flash: [[0.3, 'tip'], [1.21, 'ring']] });
}

// =========================================================================
// the light combo, from the left-click clip (once, twice, three times, each
// let go after): every swing ends in its own return, and a click inside the
// next one's window cuts it short and goes on from where the knife is
//   1  yanked out right, thrust into the middle; held, then turned palm up
//      and spun on the index (anticlockwise), palm down, flicked, caught
//   2  dropped out of sight, cut up from below, shown upright; the hand opens,
//      a big clockwise spin out at the left, caught
//   3  out to the left side on, swept across and out to the right; rests low,
//      flicked up and spun under the hand, caught
// =========================================================================
const HELD = [0.76, 0.8, D];
const HELD_TIP = [0.6, 0.68];

function slash1() {
  const f = HOLD.face, pd = HOLD.palm;
  const keys = [
    idle(0),
    F(0.017, [0.97, 0.82, D], [0.7, 0.8]),
    F(0.05, [1.08, 0.86, D], [0.8, 0.85]),
    F(0.1, [1.12, 0.8, D], [0.98, 0.72], IDLE_N, 'out'),
    F(0.15, [1.05, 0.55, D], [0.88, 0.6], IDLE_N, 'in'),
    F(0.183, [0.92, 0.5, 0.45], [0.6, 0.53]),
    F(0.217, [0.75, 0.53, 0.5], [0.55, 0.47], IDLE_N, 'out'),
    F(0.25, [0.8, 0.68, 0.45], [0.55, 0.52]),
    F(0.3, HELD, HELD_TIP, IDLE_N, 'out'),
    F(0.5, HELD, HELD_TIP),
    F(0.55, [0.78, 0.74, D], [0.63, 0.65], [0.3, 0.2, 0.93]),
    // palm up to the eye, spun on the index, anticlockwise
    T(0.583, [0.73, 0.56, D], 80, f),
    T(0.617, [0.62, 0.6, D], 355, f),
    T(0.65, [0.7, 0.6, D], 365, f),
    T(0.683, [0.7, 0.72, D], 405, f),
    T(0.717, [0.72, 0.75, D], 445, f),
    T(0.75, [0.72, 0.73, D], 530, f),
    T(0.783, [0.72, 0.7, D], 620, f),
    T(0.817, [0.72, 0.68, D], 720, f),
    T(0.85, [0.7, 0.68, D], 760, f),
    T(0.883, [0.68, 0.66, D], 768, f),
    T(0.917, [0.68, 0.66, D], 770, f),
    T(0.95, [0.68, 0.72, D], 805, f),
    T(0.983, [0.66, 0.75, D], 830, f),
    T(1.017, [0.62, 0.72, D], 900, f),
    T(1.05, [0.6, 0.74, D], 950, f),
    T(1.083, [0.63, 0.7, D], 990, f),
    T(1.117, [0.63, 0.72, D], 980, f),
    // palm down, flicked round under the hand
    T(1.15, [0.66, 0.66, 0.46], 1260, pd),
    T(1.167, [0.66, 0.69, 0.46], 1350, pd),
    T(1.183, [0.65, 0.72, 0.46], 1440, pd),
    T(1.217, [0.6, 0.68, D], 1470, pd),
    ...CATCH(1.25, [0.66, 0.65, D], 4),
    idle(1.45, 'out'),
    idle(1.6),
  ];
  keys.spline = true;
  return withLeft(keys, [L(0, 'cup', 'cup'), L(0.03, 'low', 'open'), L(1.2, 'low'), L(1.25, 'reach'), L(1.3, 'cup', 'cup')], {
    flash: [[0.217, 'tip'], [1.33, 'ring']],
    trail: [[0.13, 0.26], [0.6, 0.95], [1.15, 1.32]],
  });
}

function slash2() {
  // the clip's 0.5 s on (the second click)
  const f = HOLD.face, pd = HOLD.palm;
  const keys = [
    F(0, [0.55, 1.02, D], [0.52, 0.75]),
    F(0.033, [0.45, 1.15, D], [0.42, 0.88]),
    F(0.1, [0.42, 1.25, D], [0.42, 1.0], IDLE_N, 'out'),
    F(0.133, [0.33, 1.05, D], [0.38, 0.7]),
    F(0.167, [0.42, 0.72, D], [0.48, 0.48], IDLE_N, 'in'),
    F(0.2, [0.48, 0.6, 0.48], [0.5, 0.42], IDLE_N, 'out'),
    F(0.233, [0.42, 0.76, D], [0.5, 0.48]),
    F(0.3, [0.42, 0.78, D], [0.47, 0.56], [0.2, 0.3, 0.93], 'out'),
    F(0.5, [0.45, 0.74, D], [0.5, 0.55], [0.2, 0.3, 0.93]),
    // the hand opens to the eye, the knife lying across the palm turns down
    // to the right, flips over clockwise and stands up low at the left
    T(0.533, [0.45, 0.72, D], 60, f),
    T(0.567, [0.46, 0.71, D], 30, f),
    T(0.6, [0.42, 0.75, D], 0, f),
    T(0.633, [0.37, 0.7, D], -15, f),
    T(0.667, [0.29, 0.82, D], -5, f),
    T(0.7, [0.22, 0.9, D], -160, f),
    T(0.733, [0.18, 0.89, D], -270, f),
    T(0.767, [0.13, 0.86, D], -270, f, 'out'),
    // up, and the big spin out at the left, clockwise
    T(0.8, [0.15, 0.6, D], -290, f),
    T(0.833, [0.17, 0.56, D], -375, f),
    T(0.867, [0.27, 0.54, D], -460, f),
    T(0.9, [0.24, 0.58, D], -462, f),
    T(0.933, [0.28, 0.56, D], -485, f),
    T(0.967, [0.28, 0.56, D], -505, f),
    T(1.0, [0.32, 0.57, D], -545, f),
    T(1.033, [0.3, 0.56, D], -585, f),
    T(1.067, [0.28, 0.59, D], -630, f),
    T(1.1, [0.27, 0.6, D], -640, f),
    T(1.133, [0.27, 0.6, D], -705, f),
    // palm down, it hangs under the hand, swings on round to the left, caught
    T(1.167, [0.28, 0.62, D], -840, pd),
    T(1.2, [0.27, 0.63, D], -820, pd),
    T(1.233, [0.27, 0.6, D], -835, pd),
    T(1.25, [0.28, 0.6, D], -830, pd),
    T(1.267, [0.35, 0.67, D], -885, HOLD.idle),
    T(1.3, [0.4, 0.68, D], -892, HOLD.idle),
    T(1.333, [0.47, 0.67, D], IDLE_DEG - 1080, HOLD.idle, 'linear', 0),
    idle(1.45, 'out'),
    idle(1.55),
  ];
  keys.spline = true;
  return withLeft(keys, [L(0, 'low', 'open'), L(1.2, 'low'), L(1.24, 'reach'), L(1.32, 'cup', 'cup')], {
    flash: [[0.2, 'tip'], [1.333, 'ring']],
    trail: [[0.13, 0.24], [0.69, 0.74], [0.8, 1.3]],
  });
}

function slash3() {
  // the clip's 1.0 s on (the third click)
  const pd = HOLD.palm;
  const side = [0, 0.3, 0.95]; // the flat to the eye
  const keys = [
    F(0, [0.42, 0.8, D], [0.48, 0.58], [0.2, 0.3, 0.93]),
    F(0.033, [0.42, 0.82, D], [0.45, 0.62], [0.2, 0.3, 0.93]),
    F(0.067, [0.4, 0.75, D], [0.38, 0.6], side),
    F(0.1, [0.36, 0.62, 0.45], [0.2, 0.45], side),
    F(0.133, [0.32, 0.65, 0.4], [0, 0.62], side, 'out'),
    F(0.167, [0.32, 0.7, 0.4], [0, 0.72], side),
    F(0.183, [0.38, 0.66, 0.4], [0.02, 0.82], side),
    F(0.2, [0.58, 0.48, 0.6], [0.35, 0.47], side, 'in'),
    F(0.233, [0.75, 0.58, 0.5], [0.68, 0.52], [0, 0.95, 0.3]),
    F(0.267, [1.02, 0.92, 0.42], [0.95, 0.6], IDLE_N, 'out'),
    // rests low at the right
    F(0.3, [1.0, 1.02, D], [0.85, 0.92]),
    F(0.367, [0.98, 1.02, D], [0.75, 0.86], IDLE_N, 'out'),
    F(0.567, [0.97, 1.0, D], [0.72, 0.82]),
    // flicked up; palm down, the knife turned over and spun under the hand
    F(0.6, [1.0, 0.9, D], [0.98, 0.75]),
    T(0.633, [0.92, 0.65, D], 180, pd),
    T(0.667, [0.88, 0.62, D], 150, pd),
    T(0.7, [0.76, 0.68, D], 180, pd),
    T(0.717, [0.75, 0.68, D], 180, pd),
    T(0.733, [0.74, 0.71, D], 200, pd),
    T(0.767, [0.74, 0.72, D], 260, pd),
    T(0.783, [0.74, 0.72, D], 265, pd),
    // flicked over the top (the trail arcs above the hand)
    T(0.792, [0.73, 0.72, D], 410, pd),
    T(0.8, [0.72, 0.72, D], 555, pd),
    T(0.833, [0.72, 0.72, D], 600, pd),
    T(0.867, [0.72, 0.73, D], 625, pd),
    T(0.9, [0.74, 0.73, D], 640, pd),
    T(0.917, [0.74, 0.72, D], 640, pd),
    T(0.933, [0.78, 0.65, D], 660, pd),
    T(0.967, [0.78, 0.64, D], 720, pd),
    T(1.0, [0.76, 0.63, D], 740, pd),
    T(1.033, [0.65, 0.64, D], 765, pd),
    ...CATCH(1.067, [0.6, 0.64, D], 2),
    idle(1.25, 'out'),
    idle(1.35),
  ];
  keys.spline = true;
  return withLeft(keys, [L(0, 'low', 'open'), L(1.03, 'low'), L(1.07, 'reach'), L(1.11, 'cup', 'cup')], {
    flash: [[1.14, 'ring']],
    trail: [[0.18, 0.3], [0.75, 1.12]],
  });
}

// =========================================================================
// inspect: the hand up at the right, the palm to the eye, the index
// out through the ring, and the kunai spinning on it (anticlockwise, a turn
// every 0.3 s, a plane nearly square to the eye) for as long as it is left
// to; `loop` is the stretch that repeats, each press of inspect again spins
// it faster (knife.js)
// =========================================================================
const SPIN_AT = [0.715, 0.56, 0.55]; // the ring on the raised index
const SPIN_N = nrm([0.2, 0.3, 0.93]); // its axis: along the finger, nearly at the eye
// the hand: the palm to the eye, the fingers up and off to the left, the
// ring over the index (the hand holds as if the knife lay along them)
const SPIN = { r: lie([-0.7, 0.6, -0.3], [-0.3, -0.2, -0.93]), n: SPIN_N };
const BOB = 0.004; // m: the hand's bob with each turn
const SPIN_RATE = 1200; // degrees a second (18 frames a turn in the clip)
function inspect() {
  const t0 = 0.15, ramp = 0.15; // up into the hold, then up to speed
  const a0 = IDLE_DEG + 12;
  const angle = (tau) => a0 + (tau < ramp ? (SPIN_RATE * tau * tau) / (2 * ramp) : SPIN_RATE * (tau - ramp / 2));
  const lp0 = +(t0 + ramp + 0.05).toFixed(3);
  const lp1 = +(lp0 + 360 / SPIN_RATE).toFixed(3);
  const keys = [idle(0), F(0.07, [0.6, 0.62, 0.48], [0.42, 0.52], IDLE_N, 'out')];
  for (let f = 0; t0 + f / 60 <= lp1 + 0.12; f++) {
    const t = +(t0 + f / 60).toFixed(4);
    // the hand bobs with the turns: down as the blade swings down past it, up as it comes over
    const a = angle(f / 60);
    const key = T(t, SPIN_AT, a, SPIN);
    key.p = [key.p[0], key.p[1] + BOB * Math.sin((a * Math.PI) / 180) * Math.min(1, f / 60 / ramp), key.p[2]];
    keys.push(key);
  }
  keys.spline = true;
  return withLeft(keys, [L(0, 'cup', 'cup'), L(0.12, 'low', 'open'), L(0.3, 'off')], {
    loop: [lp0, lp1],
    trail: [[t0 + 0.06, 1e9]],
  });
}

export const GILDED_CLIPS = {
  draw: draw(),
  slash1: slash1(),
  slash2: slash2(),
  slash3: slash3(),
  heavy: heavy(),
  inspect: inspect(),
};

export const GILDED_SET = {
  clips: GILDED_CLIPS,
  combo: ['slash1', 'slash2', 'slash3'],
  strike: { slash1: 0.2, slash2: 0.19, slash3: 0.21, heavy: 0.3 },
  trail: {
    slash1: [[0.13, 0.26]],
    slash2: [[0.13, 0.24]],
    slash3: [[0.18, 0.3]],
    heavy: [[0.24, 0.36], [0.86, 1.2]],
  },
  trailColor: [0.72, 0.62, 1.0], // violet-white, as the reference's
  // the reference's swing: a white-hot edge in a violet glow, the blade lit violet, rays off the stab's tip
  trailStyle: 'energy',
  bladeGlow: [0.42, 0.28, 1.0],
  flashRays: true,
  flashColor: [0.93, 0.89, 1.0],
  idleLeft: 'cup',
  idleLeftPose: 'cup',
  cup: CUP,
  leftAt: LEFT,
};
