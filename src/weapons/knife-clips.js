/**
 * The knife's first-person motions, as keyframes. Timed and placed frame by
 * frame after the four reference clips (draw, light, heavy, inspect).
 *
 * Camera space: x right, y up, -z ahead. Each key:
 *   t     seconds into the clip
 *   p     the knife's origin (the middle of the grip, in the fist)
 *   r     its orientation, Euler YXZ as [yaw, pitch, roll]
 *   s     spin of the knife in the hand about its flat's normal (a flip:
 *         2π a full twirl, π a reverse grip); the hand does not spin
 *   o     1: the knife hand opens (the knife twirls on the fingers)
 *   ease  how this key is approached
 *
 * Positions are written as points on a 16:9 screen (u, v from the top left,
 * 0..1) at a depth d, with the view camera's 60° vertical field of view, so
 * they read straight off the reference frames. Orientations are written as the
 * direction the tip points and the direction the edge faces.
 *
 * Pure data and arithmetic (no three.js), so tools can load it in Node.
 */
const TAN = Math.tan(Math.PI / 6);
const ASPECT = 16 / 9;

/** A point on screen (u, v in 0..1 from the top left) at depth d, in camera space. */
export function scr(u, v, d) {
  return [(u * 2 - 1) * d * TAN * ASPECT, (1 - v * 2) * d * TAN, -d];
}

const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Orientation [yaw, pitch, roll] (Euler YXZ) that points the tip along `tip`
 * with the cutting edge facing `edge` (made square to the tip). The knife's
 * own frame: tip -Z, spine +Y, so the edge faces -Y.
 */
export function aim(tip, edge) {
  const z = norm(tip.map((c) => -c)); // tip is -Z
  let y = edge.map((c) => -c); // spine is opposite the edge
  const d = dot(y, z);
  y = norm([y[0] - d * z[0], y[1] - d * z[1], y[2] - d * z[2]]);
  const x = cross(y, z);
  // rotation matrix columns x, y, z -> Euler YXZ (as three.js does it)
  const m13 = z[0], m23 = z[1], m33 = z[2], m21 = x[1], m22 = y[1], m11 = x[0], m31 = x[2];
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m23)));
  if (Math.abs(m23) < 0.9999999) return [Math.atan2(m13, m33), pitch, Math.atan2(m21, m22)];
  return [Math.atan2(-m31, m11), pitch, 0];
}

const k = (t, p, r, s = 0, l = 1, ease = 'smooth') => ({ t, p, r, s, l, ease, o: 0 });
/** The same key with the knife hand open. */
const open = (key) => ({ ...key, o: 1 });

/** Resting pose: low right, the point up and to the left across the screen, the back of the fist to us. */
export const IDLE = { p: scr(0.74, 0.8, 0.36), r: aim([-0.55, 0.68, -0.48], [-0.78, -0.55, 0.1]), s: 0 };
const idle = (t, s = 0, l = 1, ease = 'smooth') => k(t, IDLE.p, IDLE.r, s, l, ease);

// a few orientations used more than once
const BLADE_UP_FACE = aim([0, 1, 0.05], [-1, 0, 0]); // upright, flat to the camera
const OVERHEAD = aim([0.25, 0.85, 0.45], [-0.75, -0.6, 0]); // cocked over the right shoulder, edge toward the bottom left
const CUT_DOWN = aim([0.55, 0.65, -0.5], [-0.7, -0.6, -0.2]); // mid cut: the point trails up right
const DOWN_LEFT = aim([-0.92, -0.15, -0.35], [0, -0.6, -0.8]); // after the cut, low left, point to the left

/**
 * A light swing, built to feel hard rather than floaty: a short wind-up that
 * decelerates into the cock ('out'), a cut that ACCELERATES through the middle
 * of the screen ('in', so the blade is fastest where it connects), a follow-
 * through that stops dead ('out'), and a quick, plain return. Three moving keys,
 * no wandering in between.
 */
const swing = (cock, cut, follow, back = 0.48) => [
  idle(0),
  k(0.08, cock[0], cock[1], 0, 1, 'out'),
  k(0.15, cut[0], cut[1], 0, 1, 'in'),
  k(0.21, follow[0], follow[1], 0, 1, 'out'),
  k(0.29, follow[0], follow[1], 0, 1),
  idle(back),
];

export const KNIFE_CLIPS = {
  // up from below on the right, a full twirl in the open hand, upright, then down to rest
  draw: [
    k(0, scr(0.88, 1.3, 0.42), BLADE_UP_FACE, 0, 0),
    open(k(0.09, scr(0.77, 0.73, 0.42), BLADE_UP_FACE, 0, 0, 'out')),
    open(k(0.37, scr(0.76, 0.71, 0.42), BLADE_UP_FACE, 2 * Math.PI, 0, 'linear')),
    k(0.5, scr(0.75, 0.7, 0.41), aim([-0.25, 0.95, -0.15], [-0.95, -0.25, 0]), 2 * Math.PI, 0.2),
    idle(0.85, 2 * Math.PI, 1),
  ],

  // the light combo: 1 diagonal down, 2 backhand across, 3 rising thrust, 4 diagonal down again
  slash1: swing(
    [scr(0.88, 0.22, 0.34), OVERHEAD],
    [scr(0.55, 0.58, 0.42), CUT_DOWN],
    [scr(0.2, 0.98, 0.36), DOWN_LEFT],
  ),
  slash2: swing(
    [scr(0.22, 0.86, 0.34), aim([-0.85, 0.35, 0.4], [0.4, 0.05, 0.9])], // cocked low left, point back over the left
    [scr(0.52, 0.66, 0.44), aim([-0.35, 0.12, -0.93], [0.93, -0.05, -0.35])], // across the middle, edge leading right
    [scr(0.98, 0.66, 0.38), aim([0.45, 0.15, -0.88], [0.88, -0.1, 0.45])], // out to the right
  ),
  slash3: swing(
    [scr(0.6, 1.08, 0.3), aim([0.05, 0.75, -0.66], [0, -0.66, -0.75])], // pulled back low, point up
    [scr(0.5, 0.62, 0.48), aim([0, 0.3, -0.95], [0, -0.95, -0.3])], // driven forward and up
    [scr(0.5, 0.56, 0.52), aim([0, 0.35, -0.94], [0, -0.94, -0.35])], // full reach
  ),
  slash4: swing(
    [scr(0.95, 0.35, 0.34), aim([0.35, 0.9, 0.25], [-0.85, 0.2, 0.45])], // cocked high right, flatter
    [scr(0.52, 0.64, 0.42), aim([0.6, 0.45, -0.66], [-0.6, -0.8, 0.0])],
    [scr(0.15, 0.9, 0.36), aim([-0.9, -0.05, -0.43], [0.1, -0.95, -0.25])],
  ),

  // flip to a reverse grip cocked high right, thrust into the middle, hold,
  // drop away, come back and flip it the right way round, settle
  heavy: [
    idle(0),
    open(k(0.08, scr(0.74, 0.55, 0.42), aim([0.3, 0.9, -0.2], [0.9, -0.3, 0]), Math.PI / 2, 1, 'in')),
    // reverse grip (s = π turns the knife over in the hand): cocked high right, point down-left
    k(0.2, scr(0.95, 0.15, 0.4), aim([0.6, 0.75, 0.2], [0.75, -0.6, 0]), Math.PI, 0.8, 'out'),
    k(0.28, scr(0.62, 0.26, 0.34), aim([0.35, 0.7, 0.6], [-0.9, 0, 0.4]), Math.PI, 0.6, 'out'),
    k(0.88, scr(0.63, 0.29, 0.34), aim([0.3, 0.72, 0.6], [-0.9, 0, 0.4]), Math.PI, 0.6),
    k(0.97, scr(0.85, 1.1, 0.38), aim([1, 0, 0.1], [0, -1, 0]), Math.PI, 0.7, 'in'),
    k(1.15, scr(0.62, 1.3, 0.38), aim([0.3, 0.9, 0.1], [0.9, -0.3, 0]), Math.PI, 0.9),
    open(k(1.27, scr(0.72, 0.8, 0.4), aim([0.5, 0.85, 0], [0.85, -0.5, 0]), Math.PI, 1, 'out')),
    open(k(1.35, scr(0.74, 0.77, 0.4), aim([0.3, 0.95, 0.05], [0.95, -0.3, 0]), 2 * Math.PI, 1, 'linear')),
    k(1.43, scr(0.75, 0.76, 0.41), aim([0.3, 0.95, -0.1], [-0.95, 0.3, 0]), 2 * Math.PI, 1),
    k(1.56, scr(0.74, 0.8, 0.42), aim([-0.12, 1, -0.15], [-1, -0.12, 0]), 2 * Math.PI, 1),
    idle(1.75, 2 * Math.PI),
  ],

  // twirl, show one face, turn the wrist to show the other, lay it flat to
  // show the spine's saw, tilt it up close, back to rest
  inspect: [
    idle(0),
    k(0.12, scr(0.86, 0.82, 0.36), aim([-0.45, 0.88, -0.1], [-0.88, -0.45, 0]), 0, 0.3),
    open(k(0.33, scr(0.8, 0.6, 0.38), aim([-0.45, 0.88, -0.1], [-0.88, -0.45, 0]), Math.PI, 0, 'linear')),
    open(k(0.55, scr(0.82, 0.76, 0.36), aim([-0.45, 0.88, -0.1], [-0.88, -0.45, 0]), 2 * Math.PI, 0, 'linear')),
    k(0.65, scr(0.8, 0.84, 0.36), aim([-0.5, 0.85, -0.15], [-0.85, -0.5, 0.1]), 2 * Math.PI, 0, 'out'),
    k(1.0, scr(0.8, 0.86, 0.36), aim([-0.42, 0.88, -0.2], [-0.88, -0.42, 0.2]), 2 * Math.PI, 0),
    open(k(1.25, scr(0.78, 0.86, 0.36), aim([-0.08, 1, -0.05], [1, 0.08, 0.1]), 2 * Math.PI, 0)),
    open(k(2.05, scr(0.77, 0.85, 0.36), aim([-0.12, 1, -0.1], [1, 0.12, 0.15]), 2 * Math.PI, 0)),
    k(2.32, scr(0.76, 0.8, 0.3), aim([-1, 0.08, -0.18], [0, -1, 0.05]), 2 * Math.PI, 0),
    k(2.78, scr(0.76, 0.79, 0.3), aim([-1, 0.13, -0.25], [0, -1, 0.1]), 2 * Math.PI, 0),
    k(3.02, scr(0.86, 0.95, 0.3), aim([-0.6, 0.75, -0.25], [-0.78, -0.62, 0]), 2 * Math.PI, 0),
    k(3.5, scr(0.85, 0.94, 0.3), aim([-0.58, 0.76, -0.3], [-0.78, -0.6, 0]), 2 * Math.PI, 0),
    idle(4.0, 2 * Math.PI, 1),
  ],
};

/** The light combo, in order (4 then back to 1). */
export const COMBO = ['slash1', 'slash2', 'slash3', 'slash4'];

/** When each swing connects (s into the clip). */
export const STRIKE = { slash1: 0.145, slash2: 0.145, slash3: 0.15, slash4: 0.145, heavy: 0.28 };

/** A light swing may chain into the next this far in (the reference's ~0.5 s rhythm). */
export const CHAIN_AT = 0.36;

/** When the blade leaves a trail ([from, to] windows, s into the clip). */
export const TRAIL = {
  slash1: [[0.085, 0.23]],
  slash2: [[0.085, 0.23]],
  slash3: [[0.085, 0.2]],
  slash4: [[0.085, 0.23]],
  heavy: [[0.17, 0.33], [1.2, 1.36]],
  draw: [[0.1, 0.38]],
  inspect: [[0.15, 0.55]],
};
