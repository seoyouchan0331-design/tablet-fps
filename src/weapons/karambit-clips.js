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
const SHOW = aim([-0.95, 0.05, -0.3], [0.05, 1, 0]); // laid flat across, the face to us

export const KARAMBIT_CLIPS = {
  // up from below on the open hand, two turns round the index, closed fist, rest
  draw: [
    k(0, scr(0.92, 1.25, 0.4), IDLE.r, 0, 1),
    k(0.12, scr(0.82, 0.72, 0.38), IDLE.r, 1.2, 1, 'out'),
    k(0.5, scr(0.8, 0.7, 0.38), IDLE.r, 2 * TAU, 1, 'linear'),
    k(0.6, scr(0.81, 0.73, 0.37), IDLE.r, 2 * TAU, 0, 'out'),
    idle(0.85, 2 * TAU),
  ],

  // light 1: wind out right, hook flat across the middle, stop low left
  slash1: [
    idle(0),
    k(0.09, scr(0.98, 0.58, 0.33), HOOK_R, 0, 0, 'out'),
    k(0.17, scr(0.52, 0.56, 0.45), HOOK_MID, 0, 0, 'in'),
    k(0.25, scr(0.12, 0.66, 0.38), HOOK_L, 0, 0, 'out'),
    k(0.36, scr(0.14, 0.68, 0.37), HOOK_L),
    idle(0.62),
  ],
  // light 2: up from low centre through the middle, hold high, then a turn
  // round the index on the way back down
  slash2: [
    idle(0),
    k(0.08, scr(0.66, 1.0, 0.32), LOW, 0, 0, 'out'),
    k(0.17, scr(0.58, 0.5, 0.45), HIGH, 0, 0, 'in'),
    k(0.25, scr(0.66, 0.3, 0.4), HIGH, 0, 0, 'out'),
    k(0.45, scr(0.68, 0.33, 0.4), HIGH),
    k(0.58, scr(0.7, 0.5, 0.38), IDLE.r, 0, 1, 'in'),
    k(0.86, scr(0.74, 0.58, 0.37), IDLE.r, TAU, 1, 'linear'),
    k(0.95, scr(0.78, 0.66, 0.36), IDLE.r, TAU, 0, 'out'),
    idle(1.15, TAU),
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

  // inspect: two turns forward, catch and lay it flat to show the face, two
  // more turns, roll the wrist to show the back, one last flick, rest
  inspect: [
    idle(0),
    k(0.2, scr(0.74, 0.62, 0.36), IDLE.r, 0, 1, 'out'),
    k(0.75, scr(0.72, 0.6, 0.36), IDLE.r, 2 * TAU, 1, 'linear'),
    k(0.9, scr(0.72, 0.62, 0.34), IDLE.r, 2 * TAU, 0, 'out'),
    k(1.25, scr(0.66, 0.66, 0.3), SHOW, 2 * TAU, 0),
    k(2.05, scr(0.65, 0.65, 0.3), aim([-0.95, 0.12, -0.28], [0.1, 1, 0.1]), 2 * TAU, 0),
    k(2.3, scr(0.74, 0.6, 0.36), IDLE.r, 2 * TAU, 1),
    k(2.85, scr(0.74, 0.6, 0.36), IDLE.r, 4 * TAU, 1, 'linear'),
    k(3.0, scr(0.72, 0.64, 0.33), IDLE.r, 4 * TAU, 0, 'out'),
    k(3.35, scr(0.68, 0.66, 0.3), aim([-0.9, -0.1, -0.4], [0, -1, 0.2]), 4 * TAU, 0),
    k(4.1, scr(0.68, 0.66, 0.3), aim([-0.88, -0.15, -0.45], [0, -1, 0.25]), 4 * TAU, 0),
    k(4.35, scr(0.76, 0.66, 0.36), IDLE.r, 4 * TAU, 1),
    k(4.65, scr(0.78, 0.68, 0.36), IDLE.r, 5 * TAU, 1, 'linear'),
    k(4.75, scr(0.8, 0.72, 0.36), IDLE.r, 5 * TAU, 0, 'out'),
    idle(5.0, 5 * TAU),
  ],
};

export const KARAMBIT_SET = {
  clips: KARAMBIT_CLIPS,
  combo: ['slash1', 'slash2'],
  strike: { slash1: 0.16, slash2: 0.16, heavy: 0.21 },
  chainAt: 0.42,
  trail: {
    slash1: [[0.09, 0.27]],
    slash2: [[0.08, 0.26], [0.6, 0.86]],
    heavy: [[0.13, 0.32], [0.9, 1.2]],
    draw: [[0.12, 0.5]],
    inspect: [[0.2, 0.75], [2.3, 2.85]],
  },
};
