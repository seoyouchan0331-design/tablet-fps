/**
 * FLICKER twin-pistol clips. Both guns follow the same weapon track: the left
 * gun is the right one reflected (viewmodel _placeTwin), so a move to the
 * right on the track spreads the pair apart and a roll tips both outward.
 * The twirls (spinX/Y/Z) turn each gun about its trigger guard; the left one
 * turns the mirrored way.
 *
 *  reload   both guns flip up and backward one full turn, the spent cells
 *           blink out at the top, a second turn brings fresh ones, snap level
 *  draw     the pair rises from the hips spinning, caught level
 *  holster  a quick spin down out of frame
 *  inspect  spin, toss, flat helicopter spin, crossed show-off, back to aim
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const PI = Math.PI;
const rest = { p: v3(0, 0, 0), r: v3(0, 0, 0) };

export function buildTwinClips(nodes, def) {
  /* ------------------------------------------------------------ reload */
  const R = def.reloadTac ?? 1.05;
  const t = (x) => x * R;
  const reloadWeapon = [
    { t: 0, ...rest },
    { t: t(0.14), p: v3(0.03, 0.03, 0.02), r: v3(0.5, 0, -0.35), ease: 'out' },
    { t: t(0.4), p: v3(0.05, 0.05, 0.03), r: v3(0.7, 0.05, -0.45) },
    { t: t(0.55), p: v3(0.04, -0.05, 0.04), r: v3(-0.2, 0, -0.3), ease: 'in' },
    { t: t(0.8), p: v3(0.01, 0.015, 0), r: v3(0.12, 0, -0.05), ease: 'out' },
    { t: R, ...rest, ease: 'smooth' },
  ];
  const reloadParts = [
    { t: 0, mag: 0, magVisible: 1, spinX: 0, rpose: 'grip' },
    { t: t(0.1), magVisible: 1, spinX: 0, rpose: 'ring' },
    { t: t(0.42), magVisible: 1, spinX: 2 * PI, rpose: 'ring', ease: 'out' },
    { t: t(0.44), magVisible: 0, spinX: 2 * PI, rpose: 'ring' },
    { t: t(0.56), magVisible: 0, spinX: 2 * PI, rpose: 'ring' },
    { t: t(0.58), magVisible: 1, spinX: 2 * PI, rpose: 'ring' },
    { t: t(0.86), magVisible: 1, spinX: 4 * PI, rpose: 'ring', ease: 'smooth' },
    { t: t(0.9), magVisible: 1, spinX: 4 * PI, rpose: 'grip' },
    { t: R, magVisible: 1, spinX: 4 * PI, rpose: 'grip' },
  ];
  const reloadEvents = [
    { t: t(0.02), name: 'start' },
    { t: t(0.44), name: 'magout' },
    { t: t(0.58), name: 'magin' },
    { t: t(0.88), name: 'slap' },
    { t: R * 0.995, name: 'end' },
  ];
  const reload = new Clip('reloadTac', R, { weapon: reloadWeapon, parts: reloadParts, events: reloadEvents });
  const reloadEmpty = new Clip('reloadEmpty', def.reloadEmpty ?? R, { weapon: reloadWeapon, parts: reloadParts, events: reloadEvents });

  /* -------------------------------------------------------------- draw */
  const D = def.drawTime ?? 0.6;
  const draw = new Clip('draw', D, {
    weapon: [
      { t: 0, p: v3(0.1, -0.26, 0.06), r: v3(-0.6, 0.2, -0.6) },
      { t: 0.45 * D, p: v3(0.02, 0.02, 0.0), r: v3(0.25, 0, -0.15), ease: 'out' },
      { t: 0.72 * D, p: v3(0, -0.006, 0.004), r: v3(-0.05, 0, 0.02) },
      { t: D, ...rest, ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, spinX: -4 * PI, rpose: 'ring' },
      { t: 0.5 * D, spinX: -PI * 0.5, rpose: 'ring', ease: 'out' },
      { t: 0.62 * D, spinX: 0, rpose: 'grip', ease: 'out' },
      { t: D, spinX: 0, rpose: 'grip' },
    ],
    events: [{ t: 0.995 * D, name: 'end' }],
  });

  /* ----------------------------------------------------------- holster */
  const H = def.holsterTime ?? 0.3;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, ...rest },
      { t: H, p: v3(0.1, -0.28, 0.08), r: v3(-1.0, 0.2, -0.6), ease: 'in' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, spinX: 0, rpose: 'grip' },
      { t: 0.2 * H, spinX: 0, rpose: 'ring' },
      { t: H, spinX: -3 * PI, rpose: 'ring', ease: 'in' },
    ],
    events: [{ t: 0.995 * H, name: 'end' }],
  });

  /* ----------------------------------------------------------- inspect */
  const I = def.inspectTime ?? 3.4;
  const k = (x) => (x * I) / 3.4;
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, ...rest },
      // spread and roll the flanks to the camera: the glow strips read
      { t: k(0.3), p: v3(0.05, 0.03, 0.02), r: v3(0.15, 0.25, 0.9), ease: 'out' },
      { t: k(0.8), p: v3(0.05, 0.035, 0.02), r: v3(0.15, 0.3, 0.95) },
      // toss: both flick up while turning
      { t: k(1.05), p: v3(0.03, 0.16, 0.0), r: v3(0.4, 0.1, 0.3), ease: 'out' },
      { t: k(1.35), p: v3(0.02, 0.02, 0.02), r: v3(0.1, 0, 0.1), ease: 'in' },
      // palms down, guns spinning flat like rotors
      { t: k(1.55), p: v3(0.03, -0.02, 0.0), r: v3(0, 0, PI / 2), ease: 'out' },
      { t: k(2.3), p: v3(0.03, -0.01, -0.01), r: v3(0, 0, PI / 2) },
      // cross in front, muzzles up, then out to aim
      { t: k(2.6), p: v3(-0.09, 0.05, 0.03), r: v3(0.9, -0.4, 0.2), ease: 'smooth' },
      { t: k(3.0), p: v3(-0.085, 0.055, 0.03), r: v3(0.95, -0.4, 0.2) },
      { t: I, ...rest, ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, spinX: 0, spinY: 0, rpose: 'grip' },
      { t: k(0.85), spinX: 0, spinY: 0, rpose: 'grip' },
      { t: k(0.9), spinX: 0, spinY: 0, rpose: 'ring' },
      { t: k(1.4), spinX: 4 * PI, spinY: 0, rpose: 'ring', ease: 'out' },
      { t: k(1.55), spinX: 4 * PI, spinY: 0, rpose: 'ring' },
      { t: k(2.3), spinX: 4 * PI, spinY: 6 * PI, rpose: 'ring', ease: 'smooth' },
      { t: k(2.4), spinX: 4 * PI, spinY: 6 * PI, rpose: 'grip' },
      { t: I, spinX: 4 * PI, spinY: 6 * PI, rpose: 'grip' },
    ],
    events: [{ t: 0.995 * I, name: 'end' }],
  });

  return { reloadTac: reload, reloadEmpty, inspect, draw, holster };
}
