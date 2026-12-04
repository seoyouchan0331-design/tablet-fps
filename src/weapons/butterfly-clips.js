/**
 * The butterfly knife's (balisong's) first-person motions. Same key format as
 * knife-clips.js, plus the two handles:
 *
 *   - forward grip on handle a; `p` is where pin a is (the knife's pivot) and
 *     `s` swings the blade round pin a
 *   - `a`, `b`: each handle's angle on its own pin, relative to the blade
 *     (0 open, the blade out; ±π shut over the blade). The hand keeps hold of
 *     handle a, so a flip sets a = -s: the blade (and handle b, as it likes)
 *     goes round while handle a stays in the fist
 *
 * Timing and the order of moves were taken from five reference clips (draw,
 * one, two and three left clicks, the heavy stab), frame by frame at their
 * real speed and in their half-speed replays. Every stab ends in the same
 * kind of flourish if no stab follows it: the palm turns up, the blade goes
 * round pin a about one and a half times with handle b swinging free, it
 * shuts in the fist, opens again with a flick, stands up on show, and tips
 * forward into the rest.
 */
import { scr, aim } from './knife-clips.js';

const PI = Math.PI;
const TAU = 2 * PI;
/** A key: pin a at p, knife turned r, blade round pin a by s; handle b at b (a follows s). */
const k = (t, p, r, s = 0, b = 0, ease = 'smooth') => ({ t, p, r, s, a: -s, b, l: 1, o: 0, ease });

// poses: [where pin a is on screen (u, v, depth)], knife: where the tip points, which way the edge faces
const POSE = {
  idle: [scr(0.82, 0.84, 0.44), aim([-0.7, 0.2, -0.68], [-0.1, -1, 0.05])], // low right, tip in to the left, edge down
  stab1: [scr(0.64, 0.6, 0.58), aim([-0.5, 0.35, -0.79], [0, -1, 0])], // straight ahead, arm out
  hold1: [scr(0.74, 0.68, 0.5), aim([-0.6, 0.3, -0.74], [0, -1, 0.1])], // drawn back a little, still pointing in
  wind2: [scr(0.7, 0.95, 0.44), aim([-0.3, -0.6, -0.75], [0.2, -0.3, 0.9])], // whipped down under (the blur)
  stab2: [scr(0.6, 0.72, 0.48), aim([-0.4, 0.82, -0.4], [-0.85, -0.3, -0.4])], // up from below, blade up and to the left
  stab3: [scr(0.46, 0.58, 0.64), aim([-0.6, 0.25, -0.76], [0, -1, 0.05])], // lunging in across the middle, arm long
  palm: [scr(0.72, 0.56, 0.5), aim([-0.35, 0.9, -0.25], [-0.9, -0.35, 0.1])], // palm turned up, the knife stood up and tipped left
  shut: [scr(0.72, 0.62, 0.46), aim([-0.15, 0.95, -0.25], [-1, 0.1, 0])], // shut in the fist, upright
  show: [scr(0.76, 0.64, 0.46), aim([0.02, 1, -0.12], [-1, 0, 0])], // open, stood up on show, flat to us
  hwind: [scr(0.12, 0.05, 0.34), aim([-0.3, 0.75, 0.6], [0.1, 0.6, -0.8])], // heavy: swung out high left
  heavy: [scr(0.56, 0.6, 0.6), aim([-0.4, 0.25, -0.88], [0, -1, 0])], // heavy: in to the hilt, dead ahead
};
const at = (t, name, s = 0, b = 0, ease = 'smooth') => k(t, POSE[name][0], POSE[name][1], s, b, ease);

/**
 * The flourish back to rest, from wherever the stab left the knife (its pose
 * at time t0, already keyed). Real-speed timing off the reference:
 *   +0.10  palm up, the knife stood up and tipped left
 *   +0.15  handle b lets go: the blade swings round pin a (left, down, right,
 *          up, left...) one and a half turns, handle b trailing it
 *   +0.65  shut in the fist; the wrist turns it upright
 *   +0.85  a flick: the blade swings back out the other half turn
 *   +1.05  stood up on show
 *   +1.35  tipped forward, into the rest by +1.65
 */
function flourish(t0) {
  const P = [];
  P.push(at(t0 + 0.1, 'palm'));
  const turns = [
    // [dt, s, b]: s goes 0 -> 3π (shut on handle a); b swings and ends shut (s + b = 0 mod 2π)
    [0.15, 0, 0],
    [0.24, 0.6 * PI, -0.5],
    [0.33, 1.3 * PI, -1.3],
    [0.42, 2.0 * PI, -1.7],
    [0.51, 2.5 * PI, -2.2],
    [0.6, 2.9 * PI, -2.9],
    [0.65, 3 * PI, -PI],
  ];
  for (const [dt, s, b] of turns) {
    const u = (dt - 0.15) / 0.5;
    // the hand rides the turns a little (it is what throws the knife round)
    const v = 0.58 + 0.03 * Math.sin(u * TAU * 1.5);
    P.push(k(t0 + dt, scr(0.72 - 0.03 * Math.sin(u * PI), v, 0.5), POSE.palm[1], s, b, 'linear'));
  }
  P.push(at(t0 + 0.8, 'shut', 3 * PI, -PI, 'out'));
  // the flick open: the blade goes back out over the top, both handles stay in the fist
  P.push(at(t0 + 0.92, 'shut', 3.5 * PI, -1.5 * PI, 'linear'));
  P.push(at(t0 + 1.05, 'show', 4 * PI, -2 * PI, 'out'));
  P.push(at(t0 + 1.32, 'show', 4 * PI, -2 * PI));
  P.push(at(t0 + 1.65, 'idle', 4 * PI, -2 * PI, 'out'));
  return P;
}

const spline = (keys) => {
  keys.spline = true; // dense keys: joined by a smooth curve, not straight lines
  return keys;
};

export const BUTTERFLY_CLIPS = {
  // up from below shut, flicked open, one turn round pin a, shut and open
  // again, on show, into the rest (~1.2 s real; the reference is slowed down)
  draw: spline([
    k(0, scr(0.86, 1.25, 0.44), POSE.shut[1], PI, -PI, 'out'),
    at(0.12, 'shut', PI, -PI),
    at(0.22, 'palm', 1.5 * PI, -1.5 * PI, 'linear'),
    at(0.3, 'show', 2 * PI, -2 * PI, 'out'),
    at(0.4, 'palm', 2 * PI, -2 * PI),
    at(0.5, 'palm', 2.5 * PI, -2.3 * PI, 'linear'),
    at(0.6, 'palm', 2.85 * PI, -2.8 * PI, 'linear'),
    at(0.68, 'shut', 3 * PI, -3 * PI, 'out'),
    at(0.78, 'shut', 3.5 * PI, -3.5 * PI, 'linear'),
    at(0.88, 'show', 4 * PI, -4 * PI, 'out'),
    at(1.0, 'show', 4 * PI, -4 * PI),
    at(1.25, 'idle', 4 * PI, -4 * PI, 'out'),
  ]),

  // one: straight in from the rest, drawn back a little, then the flourish
  stab1: spline([
    at(0, 'idle'),
    at(0.09, 'stab1', 0, 0, 'out'),
    at(0.2, 'hold1'),
    at(0.35, 'hold1', 0, 0, 'out'),
    ...flourish(0.35),
  ]),
  // two: from the first's hold, whipped down and up from below, blade up
  stab2: spline([
    at(0, 'hold1', 0, 0, 'out'),
    at(0.05, 'wind2', 0, 0, 'linear'),
    at(0.11, 'stab2', 0, 0, 'out'),
    at(0.32, 'stab2', 0, 0, 'out'),
    ...flourish(0.32),
  ]),
  // three: from the second's blade-up, a long lunge in across the middle
  stab3: spline([
    at(0, 'stab2', 0, 0, 'out'),
    at(0.06, 'hold1', 0, 0, 'linear'),
    at(0.12, 'stab3', 0, 0, 'out'),
    at(0.26, 'hold1', 0, 0, 'out'),
    ...flourish(0.26),
  ]),

  // heavy: swung out high to the left, driven in dead ahead, held there,
  // pulled back and the flourish
  heavy: spline([
    at(0, 'idle'),
    at(0.2, 'hwind', 0, 0, 'out'),
    at(0.33, 'heavy', 0, 0, 'out'),
    at(1.2, 'heavy', 0, 0, 'out'),
    at(1.32, 'hold1', 0, 0, 'out'),
    ...flourish(1.32),
  ]),

  // inspect: the flourish twice over
  inspect: spline([at(0, 'idle', 0, 0, 'out'), at(0.25, 'hold1', 0, 0, 'out'), ...flourish(0.25), ...flourish(1.9).map((key) => ({ ...key, s: key.s + 4 * PI, a: -(key.s + 4 * PI), b: key.b - 4 * PI }))]),
};

export const BUTTERFLY_SET = {
  clips: BUTTERFLY_CLIPS,
  combo: ['stab1', 'stab2', 'stab3'],
  strike: { stab1: 0.08, stab2: 0.1, stab3: 0.11, heavy: 0.32 },
  chainAt: 0.22, // the next click may cut the hold short
  comboGap: 0.75, // later than this, the next click starts over at one
  free: { heavy: 1.3 }, // the flourish after a heavy does not hold the knife up
  trail: {
    stab1: [[0.02, 0.1]],
    stab2: [[0.04, 0.12]],
    stab3: [[0.05, 0.13]],
    heavy: [[0.2, 0.34]],
  },
};
