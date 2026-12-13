/**
 * Thrown-star clips (TRI-STAR). No gun: the right hand holds three stars
 * pinched between its fingers (the model's "magazine"), the left hand is not
 * used. The whole weapon track moves the hand.
 *
 *  throw    a cocked wrist snaps forward and a little down: one star goes
 *  fan      the hand swings out to the right, palm turned flat, and sweeps
 *           across to the left: three go at once
 *  draw     the hand comes up from the hip with the stars fanned out
 *  holster  back down to the belt
 *  reload   down to the belt pouch (out of sight), back with a fresh fan
 *  inspect  the hand turns the fan to the light, flips it over, back
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const P = 'pinch';

export function buildStarClips(nodes, def) {
  const rest = { p: v3(0, 0, 0), r: v3(0, 0, 0) };

  /* ------------------------------------------------------------ throw */
  const T = 0.13;
  const throwClip = new Clip('throw', T, {
    weapon: [
      { t: 0, ...rest },
      // cock the wrist back and up
      { t: 0.03, p: v3(0.012, 0.022, 0.03), r: v3(0.45, -0.05, 0.18), ease: 'out' },
      // snap: forward and down past the rest
      { t: 0.065, p: v3(-0.012, -0.012, -0.07), r: v3(-0.45, 0.08, -0.22), ease: 'smooth' },
      { t: T, ...rest, ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: P },
      // the front star leaves the fingers at the snap; the next slides up into place
      { t: 0.055, mag: 0, magVisible: 1, rpose: P },
      { t: 0.06, mag: 0, magVisible: 0, rpose: 'open' },
      { t: 0.105, mag: 0, magVisible: 0, rpose: P },
      { t: 0.11, mag: 0, magVisible: 1, rpose: P },
      { t: T, mag: 0, magVisible: 1, rpose: P },
    ],
    events: [],
  });

  /* -------------------------------------------------------------- fan */
  const F = 0.34;
  const fan = new Clip('fan', F, {
    weapon: [
      { t: 0, ...rest },
      // out to the right, the palm rolled flat, wrist cocked back
      { t: 0.07, p: v3(0.07, 0.02, 0.02), r: v3(0.1, 0.55, -1.2), ease: 'out' },
      // the sweep across: the stars leave on the way
      { t: 0.14, p: v3(-0.06, 0.0, -0.06), r: v3(-0.05, -0.55, -1.25), ease: 'smooth' },
      { t: 0.22, p: v3(-0.09, -0.02, -0.04), r: v3(-0.1, -0.7, -1.1), ease: 'out' },
      { t: F, ...rest, ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: P },
      { t: 0.1, mag: 0, magVisible: 1, rpose: P },
      { t: 0.105, mag: 0, magVisible: 0, rpose: 'open' },
      { t: 0.27, mag: 0, magVisible: 0, rpose: P },
      { t: 0.3, mag: 0, magVisible: 1, rpose: P },
      { t: F, mag: 0, magVisible: 1, rpose: P },
    ],
    events: [],
  });

  /* ------------------------------------------------------------- draw */
  const D = def.drawTime ?? 0.45;
  const draw = new Clip('draw', D, {
    weapon: [
      { t: 0, p: v3(0.06, -0.26, 0.08), r: v3(-0.7, 0.3, -0.6) },
      // a flourish: the fan flicks open on the way up
      { t: 0.6 * D, p: v3(0.0, 0.02, -0.01), r: v3(0.2, -0.1, 0.35), ease: 'out' },
      { t: D, ...rest, ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: P }],
    events: [{ t: 0.995 * D, name: 'end' }],
  });

  const H = def.holsterTime ?? 0.3;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, ...rest },
      { t: H, p: v3(0.06, -0.3, 0.1), r: v3(-0.8, 0.3, -0.5), ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: P }],
    events: [{ t: 0.995 * H, name: 'end' }],
  });

  /* ----------------------------------------------------------- reload */
  const R = def.reloadTac ?? 1.2;
  const t = (x) => x * R;
  const reloadWeapon = [
    { t: 0, ...rest },
    { t: t(0.3), p: v3(0.05, -0.32, 0.1), r: v3(-0.9, 0.3, -0.4), ease: 'smooth' },
    { t: t(0.5), p: v3(0.06, -0.34, 0.12), r: v3(-1.0, 0.35, -0.45) },
    { t: t(0.78), p: v3(0.0, 0.015, -0.01), r: v3(0.25, -0.1, 0.3), ease: 'out' },
    { t: R, ...rest, ease: 'smooth' },
  ];
  const reloadParts = [
    { t: 0, mag: 0, magVisible: 1, rpose: P },
    { t: t(0.29), mag: 0, magVisible: 1, rpose: P },
    { t: t(0.3), mag: 0, magVisible: 0, rpose: 'open' },
    { t: t(0.42), mag: 0, magVisible: 0, rpose: P },
    { t: t(0.43), mag: 0, magVisible: 1, rpose: P },
    { t: R, mag: 0, magVisible: 1, rpose: P },
  ];
  const reloadEvents = [
    { t: t(0.02), name: 'start' },
    { t: t(0.3), name: 'magout' },
    { t: t(0.45), name: 'magin' },
    { t: R * 0.995, name: 'end' },
  ];
  const reloadTac = new Clip('reloadTac', R, { weapon: reloadWeapon, parts: reloadParts, events: reloadEvents });
  const reloadEmpty = new Clip('reloadEmpty', R, { weapon: reloadWeapon, parts: reloadParts, events: reloadEvents });

  /* ---------------------------------------------------------- inspect */
  const I = def.inspectTime ?? 2.4;
  const k = (x) => (x * I) / 2.4;
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, ...rest },
      // up and in: the fan's faces to the light
      { t: k(0.35), p: v3(-0.05, 0.06, 0.03), r: v3(0.2, 0.35, 0.5), ease: 'out' },
      { t: k(0.95), p: v3(-0.055, 0.065, 0.03), r: v3(0.25, 0.4, 0.55) },
      // a flick of the wrist turns it over: the backs
      { t: k(1.15), p: v3(-0.04, 0.05, 0.02), r: v3(0.15, 2.6, 0.2), ease: 'smooth' },
      { t: k(1.75), p: v3(-0.045, 0.055, 0.02), r: v3(0.2, 2.65, 0.25) },
      // and back to the throwing grip
      { t: k(2.0), p: v3(-0.01, 0.02, 0.0), r: v3(0.1, 0.2, 0.15), ease: 'smooth' },
      { t: I, ...rest, ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: P }],
    events: [{ t: 0.995 * I, name: 'end' }],
  });

  return { reloadTac, reloadEmpty, inspect, draw, holster, throw: throwClip, fan };
}
