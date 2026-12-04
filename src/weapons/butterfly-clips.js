/**
 * The butterfly knife's (balisong's) first-person motions. Only the hand is
 * keyed here (`p`: where pin a is, `r`: how handle a, the one in the fist, is
 * turned); the blade and the free handle swing on their own (knife.js,
 * MeleeSystem._flip): each turns only half a turn against the part it hangs
 * on, as on a real balisong, and is thrown round by the wrist.
 *
 * Per key:
 *   lock   'open' | 'shut': the fist closes on both handles; null lets go
 *   kick   a flick that sends the blade round (rad/s; - opens, + shuts)
 *   kickB  the same for handle b (- opens, + shuts)
 *
 * Every stab is made with the knife held open; after it, unless another stab
 * follows, the wrist lets go and flicks it shut and open again (a basic
 * close and open) and comes back to the rest.
 */
import { scr as scrAt, aim } from './knife-clips.js';

// the knife is drawn half as big again (skin size 1.5): every pose sits back to match
const scr = (u, v, d) => scrAt(u, v, d * 1.45);

// poses: [where pin a is on screen (u, v, depth)], handle a: where the knife's tip would point open, which way its edge faces
const POSE = {
  idle: [scr(0.585, 0.82, 0.28), aim([-0.88, 0.1, -0.46], [-0.08, -1, 0.1])], // low right, tip in to the left and a little up, edge down (as the reference rests)
  stab1: [scr(0.64, 0.6, 0.36), aim([-0.5, 0.35, -0.79], [0, -1, 0])], // straight ahead, arm out
  hold1: [scr(0.74, 0.68, 0.31), aim([-0.6, 0.3, -0.74], [0, -1, 0.1])], // drawn back a little, still pointing in
  wind2: [scr(0.7, 0.95, 0.273), aim([-0.3, -0.6, -0.75], [0.2, -0.3, 0.9])], // whipped down under (the blur)
  stab2: [scr(0.6, 0.72, 0.298), aim([-0.4, 0.82, -0.4], [-0.85, -0.3, -0.4])], // up from below, blade up and to the left
  stab3: [scr(0.46, 0.58, 0.397), aim([-0.6, 0.25, -0.76], [0, -1, 0.05])], // lunging in across the middle, arm long
  palm: [scr(0.72, 0.56, 0.31), aim([-0.35, 0.9, -0.25], [-0.9, -0.35, 0.1])], // palm turned up, the knife stood up and tipped left
  shut: [scr(0.72, 0.62, 0.285), aim([-0.15, 0.95, -0.25], [-1, 0.1, 0])], // shut in the fist, upright
  show: [scr(0.76, 0.64, 0.285), aim([0.02, 1, -0.12], [-1, 0, 0])], // open, stood up on show, flat to us
  hwind: [scr(0.12, 0.05, 0.211), aim([-0.3, 0.75, 0.6], [0.1, 0.6, -0.8])], // heavy: swung out high left
  heavy: [scr(0.56, 0.6, 0.372), aim([-0.4, 0.25, -0.88], [0, -1, 0])], // heavy: in to the hilt, dead ahead
  palmL: [scr(0.62, 0.5, 0.31), aim([0.35, 0.88, -0.3], [-0.9, 0.38, 0.1])], // the wrist rolled the other way, knife stood up
  look: [scr(0.68, 0.55, 0.27), aim([-0.2, 0.95, 0.2], [-0.95, -0.2, -0.1])], // shut, held up and turned to look at
  look2: [scr(0.66, 0.55, 0.27), aim([0.25, 0.95, 0.1], [0.3, -0.1, 0.95])], // the same, turned over
};
const at = (t, name, x = {}) => ({ t, p: POSE[name][0], r: POSE[name][1], s: 0, a: 0, b: 0, l: 1, o: 0, ease: 'smooth', ...x });
const spline = (keys) => {
  keys.spline = true; // joined by a smooth curve, not straight lines
  return keys;
};

/** After a stab (the pose at t0 already keyed): let go, flick it shut, flick it open, back to the rest. */
function flourish(t0) {
  return [
    at(t0 + 0.1, 'palm', { lock: null, kick: 34 }), // the wrist turns up and lets go: the blade swings round shut
    at(t0 + 0.36, 'palmL', { kick: -34, kickB: -6 }), // rolled back the other way, a flick: open again
    at(t0 + 0.62, 'show', { lock: 'open' }), // caught open, stood up on show
    at(t0 + 0.85, 'show', { lock: 'open' }),
    at(t0 + 1.1, 'idle', { lock: 'open', ease: 'out' }),
  ];
}

export const BUTTERFLY_CLIPS = {
  // up from below shut, a flick open, on show, into the rest
  draw: spline([
    { ...at(0, 'shut', { lock: 'shut', ease: 'out' }), p: scr(0.86, 1.25, 0.27) },
    at(0.16, 'shut', { lock: 'shut' }),
    at(0.22, 'palmL', { lock: null, kick: -34, kickB: -4 }),
    at(0.5, 'show', { lock: 'open' }),
    at(0.7, 'show', { lock: 'open' }),
    at(1.0, 'idle', { lock: 'open', ease: 'out' }),
  ]),

  // one: straight in from the rest, drawn back a little, then the flourish
  stab1: spline([
    at(0, 'idle'),
    at(0.09, 'stab1', { ease: 'out' }),
    at(0.2, 'hold1'),
    at(0.32, 'hold1', { ease: 'out' }),
    ...flourish(0.32),
  ]),
  // two: from the first's hold, whipped down and up from below, blade up
  stab2: spline([
    at(0, 'hold1', { ease: 'out' }),
    at(0.05, 'wind2', { ease: 'linear' }),
    at(0.11, 'stab2', { ease: 'out' }),
    at(0.3, 'stab2', { ease: 'out' }),
    ...flourish(0.3),
  ]),
  // three: from the second's blade-up, a long lunge in across the middle
  stab3: spline([
    at(0, 'stab2', { ease: 'out' }),
    at(0.06, 'hold1', { ease: 'linear' }),
    at(0.12, 'stab3', { ease: 'out' }),
    at(0.26, 'hold1', { ease: 'out' }),
    ...flourish(0.26),
  ]),
  // heavy: swung out high to the left, driven in dead ahead, held, pulled back, the flourish
  heavy: spline([
    at(0, 'idle'),
    at(0.2, 'hwind', { ease: 'out' }),
    at(0.33, 'heavy', { ease: 'out' }),
    at(1.0, 'heavy', { ease: 'out' }),
    at(1.12, 'hold1', { ease: 'out' }),
    ...flourish(1.12),
  ]),

  // inspect: a few plain flips (shut, open, shut), a look at it shut, both
  // sides, a flick open, a look at the blade, the rest
  inspect: spline([
    at(0, 'idle', { ease: 'out' }),
    at(0.22, 'palm', { lock: null, kick: 34 }),
    at(0.5, 'palmL', { kick: -34, kickB: -6 }),
    at(0.78, 'palm', { kick: 34 }),
    at(1.05, 'look', { lock: 'shut' }),
    at(1.6, 'look', { lock: 'shut' }),
    at(1.95, 'look2', { lock: 'shut' }),
    at(2.4, 'look2', { lock: 'shut' }),
    at(2.6, 'palmL', { lock: null, kick: -34, kickB: -6 }),
    at(2.9, 'show', { lock: 'open' }),
    at(3.3, 'show', { lock: 'open' }),
    at(3.7, 'idle', { lock: 'open', ease: 'out' }),
  ]),
};

export const BUTTERFLY_SET = {
  clips: BUTTERFLY_CLIPS,
  flip: true, // the blade and the free handle swing on their own
  combo: ['stab1', 'stab2', 'stab3'],
  strike: { stab1: 0.08, stab2: 0.1, stab3: 0.11, heavy: 0.32 },
  chainAt: 0.22, // the next click may cut the hold short
  comboGap: 0.75, // later than this, the next click starts over at one
  free: { heavy: 1.2 }, // the flourish after a heavy does not hold the knife up
  trail: {
    stab1: [[0.02, 0.1]],
    stab2: [[0.04, 0.12]],
    stab3: [[0.05, 0.13]],
    heavy: [[0.2, 0.34]],
  },
};
