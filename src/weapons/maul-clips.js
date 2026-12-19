/**
 * VOLTMAUL and KAGEBLADE first-person clips. One hand on the handle (the
 * pistol grip pose); the whole weapon track moves the arm.
 *
 * VOLTMAUL
 *  throw    the arm cocks back over the shoulder, then whips forward and opens
 *  catch    the handle slaps into the palm: a jolt down and back
 *  spin     the hammer whirls round ahead of the hand (replayed while held)
 *  zap      the empty hand thrust out, palm open, fingers spread
 *  slam     raised high, then driven down
 * KAGEBLADE
 *  slashA   a flat cut right to left
 *  slashB   back the other way, a touch higher
 *  parry    the blade turned flat across the face
 *  lunge    a straight thrust out ahead
 * Both: draw, holster, reload (a twirl: nothing to load), inspect.
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const rest = { p: v3(0, 0, 0), r: v3(0, 0, 0) };
const G = 'grip';

function common(def, inspectKeys) {
  const D = def.drawTime ?? 0.45;
  const draw = new Clip('draw', D, {
    weapon: [
      { t: 0, p: v3(0.05, -0.3, 0.1), r: v3(-0.9, 0.2, -0.5) },
      { t: 0.65 * D, p: v3(0, 0.02, -0.01), r: v3(0.15, -0.05, 0.25), ease: 'out' },
      { t: D, ...rest, ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * D, name: 'end' }],
  });
  const H = def.holsterTime ?? 0.3;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, ...rest },
      { t: H, p: v3(0.05, -0.32, 0.1), r: v3(-0.9, 0.2, -0.5), ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * H, name: 'end' }],
  });
  const R = 0.6;
  const twirl = (name) => new Clip(name, R, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.25 * R, p: v3(0, 0.03, -0.02), r: v3(0.3, 0, 0.6), ease: 'out' },
      { t: 0.6 * R, p: v3(0, 0.02, -0.01), r: v3(-0.2, 0, -0.3), ease: 'smooth' },
      { t: R, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.02, name: 'start' }, { t: R * 0.995, name: 'end' }],
  });
  const I = def.inspectTime ?? 2.4;
  const inspect = new Clip('inspect', I, {
    weapon: [{ t: 0, ...rest }, ...inspectKeys(I), { t: I, ...rest, ease: 'smooth' }],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * I, name: 'end' }],
  });
  return { draw, holster, reloadTac: twirl('reloadTac'), reloadEmpty: twirl('reloadEmpty'), inspect };
}

export function buildMaulClips(nodes, def) {
  const T = 0.42;
  const throwClip = new Clip('throw', T, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.09, p: v3(0.04, 0.12, 0.12), r: v3(0.9, 0.1, 0.25), ease: 'out' },
      { t: 0.15, p: v3(-0.02, 0.02, -0.2), r: v3(-0.9, 0, -0.1), ease: 'in' },
      { t: 0.24, p: v3(-0.03, -0.06, -0.16), r: v3(-1.1, 0, -0.15), ease: 'out' },
      { t: T, p: v3(0, -0.04, 0), r: v3(-0.2, 0, 0), ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: G },
      { t: 0.14, mag: 0, magVisible: 1, rpose: G },
      { t: 0.15, mag: 0, magVisible: 1, rpose: 'open' },
      { t: T, mag: 0, magVisible: 1, rpose: 'open' },
    ],
    events: [],
  });
  const C = 0.28;
  const catchClip = new Clip('catch', C, {
    weapon: [
      { t: 0, p: v3(0, 0.02, -0.08), r: v3(-0.3, 0, 0) },
      { t: 0.05, p: v3(0.01, -0.05, 0.05), r: v3(0.35, 0, 0.1), ease: 'out' },
      { t: C, ...rest, ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 0.03, mag: 0, magVisible: 1, rpose: G },
    ],
    events: [],
  });
  const S = 0.26;
  const spin = new Clip('spin', S, {
    weapon: [
      { t: 0, p: v3(-0.06, 0.06, -0.06), r: v3(0, 0, 0) },
      { t: S * 0.25, p: v3(-0.07, 0.07, -0.06), r: v3(0, 0, -Math.PI * 0.5) },
      { t: S * 0.5, p: v3(-0.06, 0.08, -0.06), r: v3(0, 0, -Math.PI) },
      { t: S * 0.75, p: v3(-0.05, 0.07, -0.06), r: v3(0, 0, -Math.PI * 1.5) },
      { t: S, p: v3(-0.06, 0.06, -0.06), r: v3(0, 0, -Math.PI * 2) },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const Z = 0.25;
  const zap = new Clip('zap', Z, {
    weapon: [
      { t: 0, p: v3(-0.04, 0.04, -0.12), r: v3(-0.1, 0, -0.2) },
      { t: Z * 0.5, p: v3(-0.045, 0.045, -0.13), r: v3(-0.12, 0.02, -0.22) },
      { t: Z, p: v3(-0.04, 0.04, -0.12), r: v3(-0.1, 0, -0.2) },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: 'open' }],
    events: [],
  });
  const L = 0.4;
  const slam = new Clip('slam', L, {
    weapon: [
      { t: 0, p: v3(0, 0.14, 0.04), r: v3(1.1, 0, 0.1) },
      { t: 0.1, p: v3(0, -0.1, -0.14), r: v3(-1.3, 0, 0), ease: 'in' },
      { t: L, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const base = common(def, (I) => [
    { t: 0.15 * I, p: v3(-0.06, 0.08, 0.02), r: v3(0.3, 0.6, 0.4), ease: 'out' },
    { t: 0.45 * I, p: v3(-0.06, 0.08, 0.02), r: v3(0.35, 0.7, 0.45) },
    { t: 0.6 * I, p: v3(-0.03, 0.06, 0), r: v3(0.2, -0.5, 0.1), ease: 'smooth' },
    { t: 0.82 * I, p: v3(-0.03, 0.06, 0), r: v3(0.25, -0.55, 0.12) },
  ]);
  return { ...base, throw: throwClip, catch: catchClip, spin, zap, slam };
}

export function buildBladeClips(nodes, def) {
  // the left hand on the handle, below the right (two-handed cuts)
  const LH = v3(0.028, -0.1, 0.07);
  const two = (D, pose = 'wrap') => [
    { t: 0, p: LH, pose, weight: 0 },
    { t: 0.035, p: LH, pose, weight: 1 },
    { t: D - 0.06, p: LH, pose, weight: 1 },
    { t: D, p: LH, pose, weight: 0 },
  ];
  const grip = [{ t: 0, mag: 0, magVisible: 1, rpose: G }];
  // the three cuts of the chain (from the reference: 0.28 s each, the blade
  // lands about 0.07 s in)
  const C = 0.28;
  const cut = (name, wind, strike, follow) => new Clip(name, C, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, ...wind, ease: 'out' },
      { t: 0.1, ...strike, ease: 'in' },
      { t: 0.17, ...follow, ease: 'out' },
      { t: C, ...rest, ease: 'smooth' },
    ],
    lhand: two(C),
    parts: grip,
    events: [],
  });
  // 1: up from the lower right to the upper left
  const cut1 = cut('cut1', { p: v3(0.08, -0.1, 0.02), r: v3(-0.2, 0, -1.3) }, { p: v3(-0.18, 0.1, -0.1), r: v3(0.3, 0, 1.0) }, { p: v3(-0.2, 0.11, -0.08), r: v3(0.35, 0, 1.1) });
  // 2: wound behind the left shoulder, a wide flat cut to the right
  const cut2 = cut('cut2', { p: v3(-0.3, 0.12, 0.12), r: v3(0.95, 0.4, 1.55) }, { p: v3(-0.1, 0.04, -0.12), r: v3(0.6, -0.6, -1.4) }, { p: v3(0.0, 0.04, -0.1), r: v3(0.95, -0.3, -1.3) });
  // 3: raised on the right, down to the lower left
  const cut3 = cut('cut3', { p: v3(0.08, 0.24, 0.1), r: v3(0.9, 0, -0.35) }, { p: v3(-0.12, 0.0, -0.12), r: v3(-0.3, 0, 0.8) }, { p: v3(-0.16, -0.04, -0.1), r: v3(-0.45, 0, 1.0) });
  // the vertical flash: overhead in both hands, straight down
  const H = 0.62;
  const chop = new Clip('chop', H, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.12, p: v3(-0.08, 0.3, 0.15), r: v3(1.5, 0, 0.2), ease: 'out' },
      { t: 0.29, p: v3(-0.08, 0.31, 0.16), r: v3(1.56, 0, 0.2) },
      { t: 0.35, p: v3(-0.15, 0.05, -0.15), r: v3(-0.6, 0, 0.25), ease: 'in' },
      { t: 0.46, p: v3(-0.15, -0.02, -0.15), r: v3(-0.8, 0, 0.25) },
      { t: H, ...rest, ease: 'smooth' },
    ],
    lhand: two(H),
    parts: grip,
    events: [],
  });
  const P = 0.4;
  const parry = new Clip('parry', P, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, p: v3(-0.12, 0.14, 0.0), r: v3(0.95, 0, 1.5), ease: 'out' },
      { t: 0.3, p: v3(-0.12, 0.145, 0.0), r: v3(0.95, 0, 1.52) },
      { t: P, ...rest, ease: 'smooth' },
    ],
    lhand: two(P, 'open'),
    parts: grip,
    events: [],
  });
  const L = 0.42;
  const lunge = new Clip('lunge', L, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.06, p: v3(0.0, 0.0, 0.1), r: v3(0.4, 0, 0.3), ease: 'out' },
      { t: 0.14, p: v3(-0.08, 0.08, -0.22), r: v3(-0.6, 0, 0.2), ease: 'in' },
      { t: 0.3, p: v3(-0.08, 0.07, -0.2), r: v3(-0.58, 0, 0.2) },
      { t: L, ...rest, ease: 'smooth' },
    ],
    lhand: two(L),
    parts: grip,
    events: [],
  });
  // MUEIKEN: thrown up out of sight (held there till the catch cuts it short)
  const UT = 3;
  const up = { p: v3(-0.05, 1.7, -0.4), r: v3(4.2, 0, 0.2) };
  const ultThrow = new Clip('ultThrow', UT, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.14, p: v3(-0.05, 0.22, 0.02), r: v3(0.95, 0, 0.2), ease: 'out' },
      { t: 0.3, ...up, ease: 'in' },
      { t: UT, ...up },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }, { t: 0.2, mag: 0, magVisible: 1, rpose: 'open' }],
    events: [],
  });
  const UC = 0.55;
  const across = { p: v3(0.02, 0.1, 0.04), r: v3(0.95, 0, 1.45) };
  const ultCatch = new Clip('ultCatch', UC, {
    weapon: [
      { t: 0, p: v3(-0.05, 1.2, -0.2), r: v3(0.95 + Math.PI * 2, 0, 0.2) },
      { t: 0.16, p: v3(-0.04, 0.12, 0.02), r: v3(0.95, 0, 0.2), ease: 'in' },
      { t: 0.26, ...across, ease: 'out' },
      { t: 0.44, p: v3(-0.12, 0.1, 0.05), r: v3(0.95, 0, 1.45), ease: 'in' },
      { t: UC, ...rest, ease: 'smooth' },
    ],
    lhand: [
      { t: 0, p: v3(0, 0.6, 0.02), pose: 'grip', weight: 0 },
      { t: 0.2, p: v3(0, 0.6, 0.02), pose: 'grip', weight: 1 },
      { t: 0.44, p: v3(0, 0.15, 0.02), pose: 'grip', weight: 1 },
      { t: UC, p: v3(0, 0.15, 0.02), pose: 'grip', weight: 0 },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: 'open' }, { t: 0.14, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  // inspect (from the reference): out of the scabbard across the chest, a spin
  // in the hand, flicked forward end over end and caught, held out, sheathed
  const I = def.inspectTime ?? 4.4;
  const TAU = Math.PI * 2;
  const draw0 = { p: v3(-0.12, 0.12, 0.05), r: v3(0.95, 0, 1.45) };
  const draw1 = { p: v3(0.04, 0.12, 0.05), r: v3(0.95, 0, 1.45) };
  const vert = (z) => ({ p: v3(-0.05, 0.1, 0.0), r: v3(0.95, 0, z) });
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.25, ...draw0, ease: 'smooth' },
      { t: 1.0, ...draw1, ease: 'smooth' },
      { t: 1.35, ...vert(0.2), ease: 'smooth' },
      // the spin round the hand
      { t: 2.05, ...vert(0.2 + TAU), ease: 'smooth' },
      { t: 2.0505, ...vert(0.2) },
      { t: 2.3, p: v3(-0.15, -0.08, 0.02), r: v3(0.3, 0, 0.9), ease: 'smooth' },
      // flicked forward, end over end, caught
      { t: 2.75, p: v3(-0.08, 0.06, -0.2), r: v3(0.3 - TAU, 0, 0.9), ease: 'smooth' },
      { t: 2.7505, p: v3(-0.08, 0.06, -0.2), r: v3(0.3, 0, 0.9) },
      { t: 2.95, p: v3(-0.04, 0.03, -0.05), r: v3(0.2, 0, 0.5), ease: 'out' },
      { t: 3.35, p: v3(-0.15, 0.06, -0.15), r: v3(0.5, 0, 1.45), ease: 'smooth' },
      // back into the scabbard
      { t: 3.6, ...draw1, ease: 'smooth' },
      { t: 4.15, ...draw0, ease: 'smooth' },
      { t: I, ...rest, ease: 'smooth' },
    ],
    lhand: [
      { t: 0, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 0 },
      { t: 0.2, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: 0.3, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: 1.0, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 1 },
      { t: 1.15, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 0 },
      { t: 3.4, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 0 },
      { t: 3.55, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 1 },
      { t: 4.15, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: I, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 0 },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: G },
      { t: 1.4, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 1.95, mag: 0, magVisible: 1, rpose: G },
      { t: 2.5, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 2.85, mag: 0, magVisible: 1, rpose: G },
    ],
    events: [{ t: 0.995 * I, name: 'end' }],
  });
  const base = common(def, () => []);
  return { ...base, inspect, cut1, cut2, cut3, chop, parry, lunge, ultThrow, ultCatch };
}

/**
 * KAGEBLADE's scabbard during the inspect and the MUEIKEN catch: how far it
 * has slid off the blade (0 sheathed, 1 off the tip) and whether it shows,
 * from the clip and its time. The weapon system moves the mesh (index.js).
 */
export function scabbardAt(clip, t) {
  if (clip === 'inspect') {
    if (t < 0.15) return 0;
    if (t < 1.0) return smooth((t - 0.15) / 0.85);
    if (t < 1.12) return 1;
    if (t < 3.45) return -1;
    if (t < 4.15) return 1 - smooth((t - 3.45) / 0.7);
    return t < 4.38 ? 0 : -1;
  }
  if (clip === 'ultCatch') {
    if (t < 0.2) return -1;
    if (t < 0.46) return 1 - smooth((t - 0.2) / 0.26);
    return t < 0.53 ? 0 : -1;
  }
  return -1;
}

const smooth = (x) => {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
};
