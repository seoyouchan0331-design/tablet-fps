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
  const A = 0.3;
  const slashA = new Clip('slashA', A, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, p: v3(0.12, 0.08, 0.02), r: v3(0.2, -0.7, -0.4), ease: 'out' },
      { t: 0.13, p: v3(-0.2, -0.02, -0.12), r: v3(-0.2, 0.9, 0.6), ease: 'in' },
      { t: 0.18, p: v3(-0.24, -0.05, -0.1), r: v3(-0.25, 1.0, 0.7), ease: 'out' },
      { t: A, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const slashB = new Clip('slashB', A, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, p: v3(-0.16, 0.1, 0), r: v3(0.1, 0.8, 0.9), ease: 'out' },
      { t: 0.13, p: v3(0.14, 0.04, -0.12), r: v3(-0.1, -0.9, -0.5), ease: 'in' },
      { t: 0.18, p: v3(0.16, 0.02, -0.1), r: v3(-0.15, -1.0, -0.55), ease: 'out' },
      { t: A, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const P = 0.38;
  const parry = new Clip('parry', P, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, p: v3(-0.12, 0.12, -0.06), r: v3(0.1, 0.2, 1.35), ease: 'out' },
      { t: 0.25, p: v3(-0.12, 0.125, -0.06), r: v3(0.1, 0.2, 1.38) },
      { t: P, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const L = 0.42;
  const lunge = new Clip('lunge', L, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.06, p: v3(-0.06, 0.05, 0.08), r: v3(-0.45, 0.1, 0.2), ease: 'out' },
      { t: 0.14, p: v3(-0.1, 0.08, -0.22), r: v3(-0.6, 0.15, 0.2), ease: 'in' },
      { t: 0.3, p: v3(-0.1, 0.07, -0.2), r: v3(-0.58, 0.15, 0.2) },
      { t: L, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const base = common(def, (I) => [
    { t: 0.2 * I, p: v3(-0.1, 0.1, 0.02), r: v3(0.1, 0.3, 1.3), ease: 'out' },
    { t: 0.55 * I, p: v3(-0.1, 0.1, 0.02), r: v3(0.12, 0.35, 1.35) },
    { t: 0.7 * I, p: v3(-0.05, 0.06, 0), r: v3(0.4, -0.3, 0.1), ease: 'smooth' },
    { t: 0.85 * I, p: v3(-0.05, 0.06, 0), r: v3(0.42, -0.32, 0.12) },
  ]);
  return { ...base, slashA, slashB, parry, lunge };
}
