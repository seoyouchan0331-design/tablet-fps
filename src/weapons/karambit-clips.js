/**
 * The karambit's first-person motions. Same key format as knife-clips.js, but
 * the karambit is held the other way and turns on a different point:
 *
 *   - reverse grip: the index finger through the ring on top of the fist, the
 *     handle down through the fist, the claw out under the little finger
 *   - `p` is where the RING is (not the middle of the grip), and `s` spins the
 *     knife about the ring, i.e. round the index finger
 *   - `o: 1` opens the other fingers so the knife can spin on the index
 *
 * Timing and the order of moves were taken from three reference clips (a
 * lunging hook, a left-click pair, an inspect); the poses themselves are
 * this game's own.
 */
import { scr, aim } from './knife-clips.js';

const TAU = 2 * Math.PI;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Orientation from the hand: where its fingers point and which way its palm faces (camera space). */
const hand = (fingers, palm) => aim(cross(fingers, palm), fingers);
const k = (t, p, r, s = 0, o = 0, ease = 'smooth') => ({ t, p, r, s, l: 1, o, ease });

// tip = where the handle points from the ring through the fist (toward the
// guard); edge = which way the claw's inner edge faces
export const IDLE = { p: scr(0.83, 0.74, 0.36), r: aim([-0.32, -0.88, -0.35], [-0.85, 0.35, -0.4]) };
const idle = (t, s = 0, ease = 'smooth') => k(t, IDLE.p, IDLE.r, s, 0, ease);

const HIGH = aim([-0.15, -0.6, -0.78], [-0.2, 0.78, -0.6]); // fist raised, claw forward, edge up
const HOOK_R = aim([0.25, -0.75, -0.6], [0.95, 0.2, 0.25]); // cocked out right, edge facing left-in
const HOOK_MID = aim([-0.1, -0.55, -0.83], [-0.98, 0.05, 0.2]); // across the middle, edge leading left
const HOOK_L = aim([-0.55, -0.6, -0.58], [-0.55, 0.3, 0.78]); // follow-through, low left
const LOW = aim([0.05, -0.95, -0.3], [-0.2, 0.25, -0.95]); // pulled down, edge forward
const BACK_L = aim([-0.2, -0.7, -0.68], [0.95, 0.1, 0.3]); // cocked low left, edge facing right
const BACK_MID = aim([0.1, -0.55, -0.83], [0.98, 0.1, 0.15]); // across the middle, edge leading right
const BACK_R = aim([0.5, -0.6, -0.62], [0.6, 0.2, -0.78]); // follow-through out right

/**
 * The inspect, keyed off the reference clip frame by frame (0.05 s apart).
 * After an opening flick-and-catch it is one 1.84 s set of tricks, played
 * over and over:
 *
 *   +0.00  rest: the hand turned over to the left, palm up, the knife flat
 *          under it, the claw out past the wrist
 *   +0.25  flick up: the hand stands up, the knife swings up over the fingers
 *   +0.39  over the back: it drops to the right and round under the forearm
 *          (out of sight)
 *   +0.60  out on the right, straight up (edge on), swept out to the left with
 *          the hand laid flat, hanging below (edge on), up in front, over to
 *          the right
 *   +1.05  under the forearm again
 *   +1.25  palm spins: palm to us, fingers fanned up and left, two and a half
 *          fast turns round the index (anticlockwise), down into the next rest
 *
 * Keys give the ring's place on screen, the direction the knife lies from the
 * ring, the ring's axis (the plane it turns in), and the hand (fingers, palm).
 */
const nrm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Knife orientation: it lies along `dir` from the ring, turning in the plane square to `axis`. */
const lie = (dir, axis) => {
  const d = nrm(dir);
  return aim(d, cross(d, nrm(axis)));
};
/** Hand orientation (for a key's `h`): fingers along `fingers`, palm facing `palm`. */
const handE = (fingers, palm) => aim(fingers, palm);

const FACE = [0.1, 0.25, 0.96]; // turning flat to the camera
const SIDE = [1, 0, 0]; // turning edge on, in the plane along the view
const H = {
  spin: handE([-0.5, 0.8, -0.3], [0.1, 0.25, 0.96]), // palm to us, fingers up and left
  rest: handE([-0.95, 0.1, -0.3], [0.05, 0.95, 0.3]), // laid over to the left, palm up
  up: handE([-0.3, 0.9, -0.3], [0.1, 0.3, 0.95]), // stood up, palm to us
  cock: handE([-0.4, 0.7, -0.6], [0.1, 0.65, 0.75]), // wrist bent back, palm up
  left: handE([-0.95, 0.05, -0.3], [0.1, -0.1, 0.99]), // pointing left, flat
  side: handE([-0.2, 0.9, -0.4], [-0.6, 0.2, 0.77]), // up, palm turned left
};
// one set: [offset, u, v, knife dir, axis, hand]
const SET = [
  [0.0, 0.67, 0.68, [0.8, -0.4, -0.45], [0, 1, 0], H.rest],
  [0.2, 0.68, 0.7, [0.8, -0.4, -0.45], [0, 1, 0], H.rest],
  [0.25, 0.64, 0.68, [-0.5, -0.85, 0], FACE, H.up],
  [0.3, 0.65, 0.62, [0, 1, 0.1], FACE, H.up],
  [0.35, 0.68, 0.62, [0.6, 0.8, 0], FACE, H.up],
  [0.39, 0.76, 0.7, [0.6, -0.6, -0.5], FACE, H.cock],
  [0.45, 0.77, 0.73, [0.1, -0.95, -0.3], SIDE, H.cock],
  [0.55, 0.77, 0.76, [0.3, -0.6, 0.75], SIDE, H.cock],
  [0.6, 0.82, 0.72, [1, 0.05, 0.3], FACE, H.spin],
  [0.64, 0.83, 0.65, [0.7, 0.7, 0.1], FACE, H.spin],
  [0.7, 0.77, 0.58, [0, 1, 0], SIDE, H.side],
  [0.75, 0.73, 0.7, [-1, 0.1, 0], FACE, H.left],
  [0.8, 0.72, 0.72, [-0.5, -0.85, 0], FACE, H.left],
  [0.85, 0.73, 0.76, [-0.1, -1, 0.1], FACE, H.left],
  [0.87, 0.74, 0.75, [1, 0, 0.1], FACE, H.up],
  [0.89, 0.74, 0.74, [0.05, 1, 0], FACE, H.up],
  [0.95, 0.82, 0.72, [-0.3, 0.95, 0], FACE, H.spin],
  [1.0, 0.83, 0.75, [1, 0.1, 0], FACE, H.spin],
  [1.05, 0.84, 0.78, [0.6, -0.6, -0.5], FACE, H.cock],
  [1.12, 0.85, 0.8, [0.1, -0.9, -0.4], SIDE, H.cock],
  [1.2, 0.85, 0.8, [0.3, -0.6, 0.75], SIDE, H.cock],
  [1.25, 0.83, 0.72, [1, 0.05, 0.3], FACE, H.spin],
  // palm spins, a quarter turn every ~0.06 s, anticlockwise from the top
  [1.29, 0.78, 0.5, [0, 1, 0], FACE, H.spin],
  [1.35, 0.72, 0.55, [-1, 0, 0], FACE, H.spin],
  [1.41, 0.71, 0.6, [0, -1, 0], FACE, H.spin],
  [1.48, 0.73, 0.55, [1, 0, 0], FACE, H.spin],
  [1.54, 0.74, 0.5, [0, 1, 0], FACE, H.spin],
  [1.6, 0.73, 0.52, [-1, 0, 0], FACE, H.spin],
  [1.66, 0.7, 0.6, [0, -1, 0], FACE, H.spin],
  [1.7, 0.74, 0.55, [1, 0, 0], FACE, H.spin],
  [1.74, 0.72, 0.5, [0, 1, 0], FACE, H.spin],
  [1.79, 0.69, 0.62, [-0.7, -0.7, 0], FACE, H.spin],
];
const PERIOD = 1.84;
const D = 0.36; // depth of the ring

function inspectClip() {
  const keys = [idle(0), idle(0.15)];
  const key = (t, u, v, dir, axis, h, ease = 'linear') => ({ ...k(t, scr(u, v, D), lie(dir, axis), 0, 1, ease), h });
  // the opening: open the hand to the left, flick the knife over the top, catch it in the fist
  keys.push(key(0.2, 0.74, 0.6, [-1, 0.15, 0], FACE, H.left, 'out'));
  keys.push(key(0.25, 0.74, 0.58, [-0.4, 0.9, 0], FACE, H.left));
  keys.push(key(0.3, 0.76, 0.58, [0.45, 0.9, 0], FACE, H.left));
  keys.push(key(0.35, 0.78, 0.62, [0.6, -0.75, 0], FACE, H.up));
  keys.push(k(0.42, scr(0.76, 0.64, D), IDLE.r, 0, 0, 'out'));
  keys.push(k(0.58, scr(0.76, 0.64, D), IDLE.r, 0, 0));
  // stood up, the knife flicked up the fingers edge on
  keys.push(key(0.65, 0.7, 0.56, [-0.3, 0.9, 0], SIDE, H.up));
  // the sets: the first picks up after its rest (the catch stands in for it), the last stops at the turn over the right
  const R = [0.4, 2.25, 4.09, 5.95, 7.8, 9.6];
  R.forEach((r, i) => {
    for (const [o, u, v, dir, axis, h] of SET) {
      if (i === 0 && o < 0.3) continue;
      if (i === R.length - 1 && o > 0.95) break;
      keys.push(key(r + o, u, v, dir, axis, h, o === 0 ? 'out' : 'linear'));
    }
  });
  // the end: stood up on the right and caught in the fist, back to rest
  const end = R[R.length - 1];
  keys.push(key(end + 1.0, 0.8, 0.66, [0.1, 1, 0], FACE, H.up, 'out'));
  keys.push(k(end + 1.2, scr(0.8, 0.7, D), IDLE.r, 0, 0, 'out'));
  keys.push(idle(end + 1.45));
  keys.spline = true; // dense keys: joined by a smooth curve, not straight lines
  return keys;
}

export const KARAMBIT_CLIPS = {
  // up from below on the open hand, two turns round the index, closed fist, rest
  draw: [
    k(0, scr(0.92, 1.25, 0.4), IDLE.r, 0, 1),
    k(0.12, scr(0.82, 0.72, 0.38), IDLE.r, 1.2, 1, 'out'),
    k(0.5, scr(0.8, 0.7, 0.38), IDLE.r, 2 * TAU, 1, 'linear'),
    k(0.6, scr(0.81, 0.73, 0.37), IDLE.r, 2 * TAU, 0, 'out'),
    idle(0.85, 2 * TAU),
  ],

  // light 1: wind out right, hook flat across the middle, hold out left
  slash1: [
    idle(0),
    k(0.09, scr(0.98, 0.58, 0.33), HOOK_R, 0, 0, 'out'),
    k(0.17, scr(0.52, 0.56, 0.45), HOOK_MID, 0, 0, 'in'),
    k(0.25, scr(0.14, 0.64, 0.4), HOOK_L, 0, 0, 'out'),
    k(0.42, scr(0.12, 0.66, 0.39), HOOK_L),
    idle(0.62),
  ],
  // light 2: a fast backhand from the left, across the middle and out right
  slash2: [
    idle(0),
    k(0.07, scr(0.16, 0.68, 0.36), BACK_L, 0, 0, 'out'),
    k(0.14, scr(0.55, 0.58, 0.46), BACK_MID, 0, 0, 'in'),
    k(0.21, scr(1.06, 0.6, 0.38), BACK_R, 0, 0, 'out'),
    k(0.27, scr(1.08, 0.62, 0.37), BACK_R),
    idle(0.46),
  ],
  // light 3: up from low centre through the middle, hold high, then a turn
  // round the index on the way back down
  slash3: [
    idle(0),
    k(0.08, scr(0.66, 1.0, 0.32), LOW, 0, 0, 'out'),
    k(0.17, scr(0.58, 0.5, 0.45), HIGH, 0, 0, 'in'),
    k(0.25, scr(0.66, 0.3, 0.4), HIGH, 0, 0, 'out'),
    k(0.55, scr(0.68, 0.33, 0.4), HIGH),
    k(0.66, scr(0.7, 0.5, 0.38), IDLE.r, 0, 1, 'in'),
    k(0.96, scr(0.74, 0.58, 0.37), IDLE.r, TAU, 1, 'linear'),
    k(1.05, scr(0.78, 0.66, 0.36), IDLE.r, TAU, 0, 'out'),
    idle(1.25, TAU),
  ],

  // heavy: out to the right, a long lunging hook across, a drag down to the
  // left, back to the right on the open hand with a turn round the index
  heavy: [
    idle(0),
    k(0.12, scr(1.05, 0.42, 0.32), HOOK_R, 0, 0, 'out'),
    k(0.22, scr(0.48, 0.5, 0.52), HOOK_MID, 0, 0, 'in'),
    k(0.3, scr(0.36, 0.55, 0.52), HOOK_MID, 0, 0, 'out'),
    k(0.5, scr(0.3, 0.58, 0.5), HOOK_MID),
    k(0.7, scr(0.08, 0.95, 0.38), HOOK_L, 0, 0, 'in'),
    k(0.9, scr(0.62, 0.72, 0.36), IDLE.r, 0, 1, 'out'),
    k(1.2, scr(0.7, 0.62, 0.36), IDLE.r, TAU, 1, 'linear'),
    k(1.3, scr(0.76, 0.68, 0.36), IDLE.r, TAU, 0, 'out'),
    idle(1.55, TAU),
  ],

  // inspect: the hand opens palm up and the knife spins round the index,
  // turn after turn, the wrist lifting as it comes over the top
  inspect: inspectClip(),
};

export const KARAMBIT_SET = {
  clips: KARAMBIT_CLIPS,
  combo: ['slash1', 'slash2', 'slash3'],
  strike: { slash1: 0.16, slash2: 0.13, slash3: 0.16, heavy: 0.21 },
  chainAt: 0.4,
  trail: {
    slash1: [[0.09, 0.27]],
    slash2: [[0.06, 0.23]],
    slash3: [[0.08, 0.26], [0.66, 0.96]],
    heavy: [[0.13, 0.32], [0.9, 1.2]],
    draw: [[0.12, 0.5]],
    // the fast turns leave their arcs, as in the reference
    inspect: [0.4, 2.25, 4.09, 5.95, 7.8].flatMap((r) => [[r + 0.6, r + 0.9], [r + 1.25, r + 1.8]]),
  },
};
