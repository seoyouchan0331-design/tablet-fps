/**
 * The butterfly knife's (balisong's) first-person motions: keyed in Blender
 * (tools/blender/butterfly_anim.py, tools/blender/butterfly_anim.blend) and
 * baked at 60 Hz into models/butterfly-anim.json. Handle a stays in the fist;
 * the blade and handle b each swing only half a turn, as on a real balisong.
 * The hand poses they are keyed from live in butterfly-pose.js.
 */
import ANIM from './models/butterfly-anim.json';
import { scr } from './butterfly-pose.js';

/** A baked clip: two keys for its length, the motion itself in `baked` (knife.js sampleClip). */
function baked(name) {
  const A = ANIM.clips[name];
  const n = A.s.length;
  const clip = [
    { t: 0, p: A.p.slice(0, 3), r: [0, 0, 0], s: A.s[0], a: A.a[0], b: A.b[0], l: 1, o: 0 },
    { t: A.T, p: A.p.slice(-3), r: [0, 0, 0], s: A.s[n - 1], a: A.a[n - 1], b: A.b[n - 1], l: 1, o: 0 },
  ];
  clip.baked = {
    n, T: A.T,
    p: Float32Array.from(A.p), q: Float32Array.from(A.q), h: null,
    s: Float32Array.from(A.s), a: Float32Array.from(A.a), b: Float32Array.from(A.b),
    o: Uint8Array.from(A.g), // the hand pose (the skin's `poses`), keyed in Blender too
  };
  return clip;
}

export const BUTTERFLY_CLIPS = Object.fromEntries(['draw', 'stab1', 'stab2', 'stab3', 'heavy', 'inspect'].map((k) => [k, baked(k)]));

// The left hand, in the heavy only: up under the right fist for the two-handed
// thrust, then palm up under the flips down left, and away. `at`: 'off' (out of
// sight below), 'cup' (on the right fist), or a place on screen with the way
// its fingers point and its back faces; `pose`: its fingers from that key on.
const LOW_PALM = { p: scr(0.36, 0.86, 0.28), f: [0.62, 0.12, -0.78], b: [0.05, -1, 0.1] };
BUTTERFLY_CLIPS.heavy.left = [
  { t: 0, at: 'off', pose: 'open' },
  { t: 0.1, at: 'off' },
  { t: 0.26, at: 'cup', pose: 'cup' },
  { t: 0.6, at: 'cup' },
  { t: 0.76, at: LOW_PALM, pose: 'open' },
  { t: 1.04, at: LOW_PALM },
  { t: 1.3, at: 'off' },
];

export const BUTTERFLY_SET = {
  clips: BUTTERFLY_CLIPS,
  combo: ['stab1', 'stab2', 'stab3'],
  strike: { stab1: 0.15, stab2: 0.17, stab3: 0.13, heavy: 0.29 },
  chainAt: 0.24, // the next click may cut the recovery short
  comboGap: 0.8, // later than this, the next click starts over at one
  free: { heavy: 0.64 }, // the flourish after a heavy does not hold the knife up
  trail: {
    stab1: [[0.1, 0.24]],
    stab2: [[0.11, 0.26]],
    stab3: [[0.07, 0.24]],
    heavy: [[0.23, 0.4]],
  },
};
