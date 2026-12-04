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
import { scr as scrAt, aim } from './knife-clips.js';

// the knife is drawn half as big again (skin size 1.5): every pose sits back to match
const scr = (u, v, d) => scrAt(u, v, d * 1.45);

const PI = Math.PI;
const TAU = 2 * PI;
/** A key: pin a at p, knife turned r, blade round pin a by s; handle b at b (a follows s). */
const k = (t, p, r, s = 0, b = 0, ease = 'smooth') => ({ t, p, r, s, a: -s, b, l: 1, o: 0, ease });

// poses: [where pin a is on screen (u, v, depth)], knife: where the tip points, which way the edge faces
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
    P.push(k(t0 + dt, scr(0.72 - 0.03 * Math.sin(u * PI), v, 0.31), POSE.palm[1], s, b, 'linear'));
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

/**
 * Inspect, keyed straight off the reference (video 06, every frame at 60 fps).
 * Each row is what the frame shows, in the reference's own screen terms:
 *   [time (s, video clock), u, v of pin a (reference frame, 0..1),
 *    depth, plane, handle a's angle, the blade's angle, handle b's angle]
 * Angles are on screen in degrees (0 right, 90 up), each part from pin a
 * out. Open: the blade opposite handle a, b along a. Shut: all three along a.
 * The plane is the one the knife lies in: f flat to us, m tipped, d lying
 * down (palm down). The reference is a 1356x1080 middle cut of a 16:9
 * screen, so u is squeezed onto ours.
 * Rows marked spin: the three parts spread a third of a turn apart and the
 * whole knife turns round the finger on pin a (the hand stays put).
 */
const RAD = PI / 180;
const PL = { f: [0, 0, 1], m: [0, 0.5, 0.866], d: [0, 0.8, 0.6] };
const U = (u) => 0.5 + (u - 0.5) * (1356 / 1080) / (16 / 9);
function onPlane(deg, n) {
  const c = Math.cos(deg * RAD), si = Math.sin(deg * RAD);
  const z = -(n[0] * c + n[1] * si) / n[2];
  const l = Math.hypot(c, si, z);
  return [c / l, si / l, z / l];
}
/** The knife turned so handle a lies at that screen angle in plane n, its flat facing n. */
function rAt(degA, n) {
  const tip = onPlane(degA + 180, n);
  const edge = [tip[1] * n[2] - tip[2] * n[1], tip[2] * n[0] - tip[0] * n[2], tip[0] * n[1] - tip[1] * n[0]];
  return aim(tip, edge);
}
const near = (x, prev) => (prev == null ? x : x - TAU * Math.round((x - prev) / TAU));

const T0 = 1.05; // the reference's rest ends here
const ROWS = [
  // up from the rest, blade up-left, then b swings out and round, the blade over to the right and shut
  [1.12, 0.62, 0.72, 0.27, 'f', -41, 139, -41],
  [1.17, 0.6, 0.7, 0.27, 'f', -45, 135, -45],
  [1.22, 0.53, 0.52, 0.27, 'f', -85, 95, -100],
  [1.26, 0.53, 0.52, 0.27, 'f', -80, 90, -135],
  [1.3, 0.52, 0.55, 0.27, 'f', -70, 60, -180],
  [1.34, 0.52, 0.55, 0.27, 'f', -70, 30, -160],
  [1.37, 0.53, 0.58, 0.27, 'f', -60, 0, -110],
  [1.42, 0.52, 0.6, 0.27, 'f', 0, 0, 0],
  [1.48, 0.51, 0.6, 0.27, 'f', -40, -40, -40],
  [1.53, 0.49, 0.58, 0.27, 'f', -90, -90, -90],
  // hung shut; b out to the left, the blade after it, round over the top to stand up on show
  [1.59, 0.49, 0.58, 0.27, 'f', -90, -90, -130],
  [1.63, 0.5, 0.48, 0.27, 'f', -85, -100, 160],
  [1.67, 0.55, 0.47, 0.27, 'f', -80, 180, 170],
  [1.72, 0.6, 0.45, 0.27, 'f', -80, 165, 150],
  [1.76, 0.62, 0.45, 0.27, 'f', -85, 145, 100],
  [1.8, 0.65, 0.45, 0.27, 'f', -88, 130, 60],
  [1.85, 0.68, 0.45, 0.27, 'f', -90, 110, 20],
  [1.89, 0.72, 0.45, 0.27, 'f', -95, 88, -40],
  [1.93, 0.74, 0.45, 0.27, 'f', -95, 85, -95],
  [2.02, 0.76, 0.43, 0.27, 'f', -95, 82, -95],
  // shut down the right side, open again, on show
  [2.06, 0.8, 0.44, 0.27, 'f', -95, 20, -95],
  [2.1, 0.83, 0.45, 0.27, 'f', -95, -95, -95],
  [2.16, 0.82, 0.45, 0.27, 'f', -95, -95, -95],
  [2.2, 0.78, 0.42, 0.27, 'f', -95, -10, -95],
  [2.25, 0.72, 0.4, 0.27, 'f', -95, 88, -95],
  // b out right, the blade over to the left and down: shut, hung
  [2.29, 0.72, 0.4, 0.27, 'f', -95, 88, -40],
  [2.34, 0.68, 0.4, 0.27, 'f', -95, 130, 45],
  [2.38, 0.66, 0.42, 0.27, 'f', -95, 170, 42],
  [2.42, 0.65, 0.45, 0.27, 'f', -95, -150, 40],
  [2.47, 0.55, 0.47, 0.27, 'f', -90, -145, -20],
  [2.51, 0.5, 0.48, 0.27, 'f', -88, -130, -60],
  [2.55, 0.47, 0.5, 0.27, 'f', -85, -85, -85],
  [2.6, 0.45, 0.55, 0.27, 'f', -120, -120, -120],
  // palm over: lying shut, low; flicked open to the left
  [2.66, 0.55, 0.78, 0.27, 'd', 146, 146, 146],
  [2.75, 0.5, 0.88, 0.27, 'd', 165, 165, 165],
  [2.88, 0.48, 0.92, 0.27, 'd', 170, 170, 170],
  [2.94, 0.45, 0.85, 0.27, 'f', 0, 180, -90],
  [3.01, 0.45, 0.5, 0.27, 'm', -30, 165, 120],
  [3.06, 0.45, 0.5, 0.27, 'm', -30, 160, 70],
  [3.13, 0.45, 0.48, 0.27, 'm', -30, 175, 15],
  [3.2, 0.42, 0.43, 0.27, 'm', -40, -40, -40],
  [3.38, 0.4, 0.45, 0.27, 'm', -35, -35, -35],
  [3.45, 0.4, 0.47, 0.27, 'm', -35, -35, 70],
  [3.53, 0.4, 0.52, 0.27, 'm', -15, 175, 150],
  [3.59, 0.38, 0.58, 0.27, 'm', -10, 180, 170],
  [3.64, 0.4, 0.6, 0.27, 'm', 0, -150, 180],
  [3.7, 0.4, 0.6, 0.27, 'f', 0, -100, -80],
  [3.78, 0.42, 0.6, 0.27, 'f', -90, -90, -90],
  [3.86, 0.3, 0.5, 0.27, 'm', -25, -25, -25],
  [3.93, 0.22, 0.6, 0.27, 'm', 0, 0, 0],
  [3.97, 0.3, 0.65, 0.27, 'm', 0, -130, 0],
  // up and in close: thrown round on the palm, wide open across the screen
  [4.01, 0.5, 0.47, 0.25, 'f', 0, 180, 170],
  [4.06, 0.55, 0.47, 0.22, 'f', 5, -150, 175],
  [4.12, 0.58, 0.45, 0.22, 'f', 10, -120, 175],
  [4.2, 0.6, 0.45, 0.22, 'f', 20, -95, 160],
  [4.26, 0.6, 0.45, 0.22, 'f', 15, -40, 100],
  [4.3, 0.55, 0.45, 0.24, 'f', 0, 0, 10],
  [4.37, 0.42, 0.5, 0.26, 'f', 0, 0, 0],
  [4.43, 0.32, 0.6, 0.26, 'f', 20, 20, 20],
  [4.47, 0.4, 0.55, 0.26, 'f', 15, 15, 90],
  [4.51, 0.5, 0.47, 0.26, 'f', 5, 100, 150],
  [4.56, 0.55, 0.5, 0.26, 'f', 0, 180, 0],
  [4.6, 0.55, 0.48, 0.26, 'f', 0, 180, 0],
  [4.64, 0.55, 0.48, 0.26, 'f', 0, -150, 180],
  [4.7, 0.55, 0.47, 0.26, 'f', 5, -130, -160],
  [4.78, 0.55, 0.45, 0.26, 'f', 80, -100, -70],
  [4.85, 0.55, 0.5, 0.26, 'f', 90, -90, -90],
  [4.87, 0.55, 0.52, 0.26, 'f', 90, -90, 0],
  [4.9, 0.55, 0.55, 0.26, 'f', 90, -90, 90],
  [4.95, 0.35, 0.55, 0.26, 'f', -40, -40, -40],
  // shut, palm down, hung from the fingers; then open and thrown round again
  [5.03, 0.25, 0.55, 0.26, 'd', 0, 0, 0],
  [5.1, 0.3, 0.7, 0.26, 'd', 35, 35, 35],
  [5.15, 0.45, 0.6, 0.26, 'f', -92, -92, -92],
  [5.3, 0.45, 0.6, 0.26, 'f', -92, -92, -92],
  [5.35, 0.3, 0.55, 0.26, 'm', 0, 0, 0],
  [5.39, 0.3, 0.55, 0.26, 'm', 0, 0, 90],
  [5.43, 0.45, 0.5, 0.25, 'm', 0, 180, 160],
  [5.47, 0.55, 0.5, 0.24, 'f', 35, -145, 180],
  [5.51, 0.55, 0.5, 0.24, 'f', 35, -150, 35],
  [5.55, 0.55, 0.52, 0.24, 'f', 30, -130, 60],
  [5.59, 0.55, 0.52, 0.24, 'f', 10, -95, 90],
  [5.64, 0.55, 0.5, 0.24, 'f', 0, -90, 0],
  [5.68, 0.55, 0.5, 0.24, 'f', 0, -120, 0],
  [5.72, 0.55, 0.48, 0.24, 'f', 0, -150, 0],
  [5.77, 0.55, 0.48, 0.24, 'f', 0, 180, 0],
  [5.8, 0.55, 0.48, 0.24, 'f', 0, 160, 30],
  [5.85, 0.5, 0.5, 0.24, 'f', 0, -125, 0],
  [5.89, 0.55, 0.45, 0.24, 'f', 0, 180, -90],
  [5.95, 0.55, 0.48, 0.24, 'f', 0, 165, 20],
  [6.03, 0.45, 0.55, 0.25, 'f', -90, 110, 40],
  [6.1, 0.48, 0.6, 0.25, 'f', -90, 180, -60],
  [6.14, 0.45, 0.6, 0.25, 'f', -60, 135, -60],
  // shut low, hung under the fist a while
  [6.18, 0.2, 0.85, 0.26, 'd', 0, 0, 0],
  [6.22, 0.45, 0.85, 0.26, 'f', 0, -120, -60],
  [6.28, 0.47, 0.78, 0.26, 'f', -90, -90, -90],
  [6.57, 0.47, 0.78, 0.26, 'f', -90, -90, -90],
  [6.62, 0.3, 0.7, 0.26, 'f', 0, 0, 0],
  [6.7, 0.5, 0.7, 0.26, 'f', 10, -160, 10],
  [6.79, 0.4, 0.7, 0.26, 'f', 70, -110, -70],
  [6.86, 0.42, 0.6, 0.26, 'f', 90, -90, 90],
  [6.92, 0.4, 0.65, 0.26, 'f', 90, -120, 60],
  [6.97, 0.48, 0.52, 0.26, 'f', 100, -130, -20],
  // the propeller round the finger
  ['spin', 7.0, 7.4, [[7.0, 0.48, 0.5], [7.2, 0.5, 0.47], [7.4, 0.5, 0.45]], 0.26, 100, 720],
  [7.45, 0.5, 0.3, 0.26, 'f', -90, -90, -90],
  [7.5, 0.55, 0.55, 0.26, 'f', 20, -160, 20],
  [7.56, 0.55, 0.55, 0.26, 'f', 0, 180, 0],
  [7.61, 0.75, 0.55, 0.26, 'f', -125, 55, -125],
  [7.66, 0.72, 0.55, 0.26, 'f', -100, 55, -100],
  [7.72, 0.72, 0.6, 0.26, 'f', -100, 60, -10],
  [7.8, 0.62, 0.5, 0.26, 'f', -60, 110, 0],
  [7.95, 0.62, 0.5, 0.26, 'f', -60, 115, 0],
  ['spin', 8.0, 8.7, [[8.0, 0.6, 0.55], [8.25, 0.68, 0.55], [8.45, 0.75, 0.55], [8.7, 0.6, 0.55]], 0.26, -60, 720],
  [8.76, 0.55, 0.55, 0.26, 'f', -60, 180, -60],
  [8.81, 0.6, 0.6, 0.26, 'f', -70, -100, -70],
  // shut, low right; open to the propeller again, rising, then right up close
  [8.88, 0.5, 0.93, 0.27, 'd', 0, 0, 0],
  [9.12, 0.52, 0.93, 0.27, 'd', 0, 0, 0],
  [9.2, 0.58, 0.85, 0.27, 'f', -30, -30, -30],
  [9.28, 0.6, 0.75, 0.26, 'f', -70, -110, -70],
  [9.37, 0.6, 0.75, 0.26, 'f', -70, 180, -70],
  ['spin', 9.45, 10.62, [[9.45, 0.65, 0.68], [9.5, 0.6, 0.6], [9.7, 0.68, 0.6], [9.9, 0.72, 0.65], [10.0, 0.65, 0.6], [10.2, 0.6, 0.5], [10.45, 0.7, 0.45], [10.62, 0.65, 0.5]], 0.26, -70, 720],
  ['spin', 10.66, 11.0, [[10.66, 0.72, 0.45], [10.8, 0.8, 0.4], [11.0, 0.8, 0.4]], 0.18, null, 300],
  // caught shut, stood up in the fist and held
  [11.06, 0.82, 0.38, 0.2, 'f', -120, -100, -120],
  [11.13, 0.76, 0.35, 0.22, 'f', -92, -92, -92],
  [12.55, 0.76, 0.35, 0.22, 'f', -92, -92, -92],
  // tipped over, palm down, shut and lying left; dipped, flicked open, into the rest
  [12.75, 0.7, 0.55, 0.25, 'm', -30, -30, -30],
  [13.0, 0.55, 0.62, 0.27, 'd', 0, 0, 0],
  [13.4, 0.5, 0.62, 0.27, 'd', 0, 0, 0],
  [13.47, 0.55, 0.75, 0.27, 'd', 30, 30, 30],
  [13.56, 0.52, 0.62, 0.27, 'm', -35, 145, -35],
];

function inspect() {
  const P = [at(0, 'idle', 0, 0, 'out')];
  let ps = 0, pb = 0;
  const HAND = rAt(-30, PL.f); // the hand during a propeller: as if holding a knife pointing up-left
  const push = (T, u, v, d, plane, A, B, H, extra) => {
    const n = PL[plane];
    const s = near((B - A - 180) * RAD, ps);
    const b = near((H - B + 180) * RAD, pb);
    ps = s; pb = b;
    P.push({ t: T - T0, p: scr(U(u), v, d), r: rAt(A, n), s, a: -s, b, l: 1, o: 0, ease: 'smooth', ...extra });
  };
  let lastA = 0;
  for (const row of ROWS) {
    if (row[0] !== 'spin') {
      push(...row);
      lastA = row[5];
      continue;
    }
    // the three parts a third of a turn apart, turning at w deg/s
    const [, t0, t1, path, d, A0, w] = row;
    const a0 = A0 ?? lastA;
    const n = Math.max(2, Math.ceil((t1 - t0) / 0.04));
    for (let i = 0; i <= n; i++) {
      const T = t0 + ((t1 - t0) * i) / n;
      let j = 0;
      while (j < path.length - 2 && path[j + 1][0] <= T) j++;
      const [ta, ua, va] = path[j], [tb, ub, vb] = path[Math.min(j + 1, path.length - 1)];
      const k2 = tb > ta ? Math.min(1, Math.max(0, (T - ta) / (tb - ta))) : 0;
      const A = a0 + w * (T - t0);
      push(T, ua + (ub - ua) * k2, va + (vb - va) * k2, d, 'f', A, A - 240, A - 120, { hr: HAND, o: 1 });
      lastA = A;
    }
  }
  P.push({ ...at(13.68 - T0, 'idle', 0, 0, 'out'), s: near(0, ps), a: -near(0, ps), b: near(0, pb) });
  return P;
}

export const BUTTERFLY_CLIPS = {
  // up from below shut, flicked open, one turn round pin a, shut and open
  // again, on show, into the rest (~1.2 s real; the reference is slowed down)
  draw: spline([
    k(0, scr(0.86, 1.25, 0.27), POSE.shut[1], PI, -PI, 'out'),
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

  // inspect: the long trick run off the reference (video 06, real speed,
  // read every 1/6 s), its clock shifted to start at the rest
  inspect: spline(inspect()),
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
