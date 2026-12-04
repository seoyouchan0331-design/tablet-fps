/**
 * The butterfly knife's (balisong's) first-person motions: keyed in Blender
 * (tools/blender/butterfly_anim.py, tools/blender/butterfly_anim.blend) and
 * baked at 60 Hz into models/butterfly-anim.json. Handle a stays in the fist;
 * the blade and handle b each swing only half a turn, as on a real balisong.
 * The hand poses they are keyed from live in butterfly-pose.js.
 */
import ANIM from './models/butterfly-anim.json';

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

export const BUTTERFLY_SET = {
  clips: BUTTERFLY_CLIPS,
  combo: ['stab1', 'stab2', 'stab3'],
  strike: { stab1: 0.1, stab2: 0.11, stab3: 0.11, heavy: 0.32 },
  chainAt: 0.24, // the next click may cut the recovery short
  comboGap: 0.8, // later than this, the next click starts over at one
  free: { heavy: 0.6 }, // the flourish after a heavy does not hold the knife up
  trail: {
    stab1: [[0.05, 0.15]],
    stab2: [[0.05, 0.19]],
    stab3: [[0.05, 0.2]],
    heavy: [[0.24, 0.42]],
  },
};
