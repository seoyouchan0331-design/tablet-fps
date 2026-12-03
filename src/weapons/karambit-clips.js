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
 * The inspect: ~10 s of spins on the open, palm-up hand. One turn every
 * 0.8 s; the hand rides a small loop in step with the knife (up as the knife
 * comes over the top, down as it falls) while it drifts between the middle
 * and the right of the screen and rolls a little.
 */
function inspectClip() {
  const keys = [idle(0)];
  const TURN = 0.8, TURNS = 11, STEPS = 6, T0 = 0.35;
  // where the hand drifts: [u, v, depth, fingers, palm] per turn
  const drift = [
    [0.7, 0.6, 0.36, [-0.6, 0.75, -0.2], [0.1, 0.25, 0.96]],
    [0.78, 0.58, 0.36, [-0.4, 0.88, -0.25], [0.15, 0.3, 0.94]],
    [0.84, 0.62, 0.37, [-0.3, 0.9, -0.3], [0.05, 0.35, 0.94]],
    [0.74, 0.64, 0.35, [-0.7, 0.65, -0.3], [0.2, 0.35, 0.92]],
    [0.68, 0.6, 0.35, [-0.75, 0.6, -0.25], [0.15, 0.3, 0.94]],
    [0.8, 0.56, 0.37, [-0.35, 0.9, -0.25], [0.1, 0.25, 0.96]],
    [0.86, 0.6, 0.37, [-0.25, 0.92, -0.3], [0.0, 0.3, 0.95]],
    [0.76, 0.64, 0.36, [-0.6, 0.72, -0.3], [0.2, 0.35, 0.92]],
    [0.7, 0.58, 0.35, [-0.65, 0.7, -0.25], [0.15, 0.3, 0.94]],
    [0.8, 0.6, 0.36, [-0.4, 0.86, -0.3], [0.1, 0.3, 0.95]],
    [0.82, 0.62, 0.36, [-0.35, 0.88, -0.3], [0.1, 0.3, 0.95]],
  ];
  keys.push(k(T0, scr(0.74, 0.64, 0.36), hand(...drift[0].slice(3)), 0, 1, 'out'));
  for (let n = 0; n < TURNS; n++) {
    const a = drift[n], b = drift[Math.min(n + 1, TURNS - 1)];
    for (let i = 1; i <= STEPS; i++) {
      const f = i / STEPS;
      const ph = f * TAU; // the knife's angle in this turn
      const lerp = (x, y) => x + (y - x) * f;
      // the wrist drives the spin: up as the knife goes over, down as it falls
      const u = lerp(a[0], b[0]) + Math.sin(ph) * 0.025;
      const v = lerp(a[1], b[1]) - Math.cos(ph) * 0.035;
      const fingers = a[3].map((c, j) => lerp(c, b[3][j]));
      const palm = a[4].map((c, j) => lerp(c, b[4][j]));
      keys.push(k(T0 + (n + f) * TURN, scr(u, v, lerp(a[2], b[2])), hand(fingers, palm), (n + f) * TAU, 1, 'linear'));
    }
  }
  const end = T0 + TURNS * TURN;
  keys.push(k(end + 0.12, scr(0.8, 0.7, 0.36), IDLE.r, TURNS * TAU, 0, 'out'));
  keys.push(idle(end + 0.4, TURNS * TAU));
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
    inspect: [],
  },
};
