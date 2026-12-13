/**
 * Break-top revolver clips (HK-6 TETHER). One-handed gun: the support hand
 * only appears for the reload, carrying a speed loader.
 *
 *  draw     the gun flips up from muzzle-down and catches muzzle-high
 *  holster  a little muzzle-up toss, then it drops away
 *  reload   tilt, unlatch and tip the barrel down on its hinge, a sharp
 *           muzzle-up jerk throws the six empties out of the cylinder, the
 *           left hand pushes a speed loader in, and a wrist flick snaps the
 *           barrel shut
 *  inspect  turned to show the left flank, then the right flank, muzzle up
 *           to look down the barrel line, and flipped back to the hold
 *
 * Parts: `brk` 0..1 opens the break (viewmodel BREAK_OPEN), `mag` / `magVisible`
 * move the speed loader as on any magazine gun.
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];

export function buildRevolverClips(nodes, def) {
  const seat = nodes.magSeat.pos;
  // The cylinder's rear face with the break open (viewmodel BREAK_OPEN 1.05 about
  // the hinge): where it sits and the way the chambers face (up and back).
  const hinge = nodes.breakPivot.pos;
  const ang = -1.05;
  const ry = seat[1] - hinge[1];
  const rz = seat[2] - hinge[2];
  const sy = hinge[1] + ry * Math.cos(ang) - rz * Math.sin(ang);
  const sz = hinge[2] + ry * Math.sin(ang) + rz * Math.cos(ang);
  const out = v3(0, -Math.sin(ang), Math.cos(ang));
  // The left hand brings the loader down onto the cylinder face: fingers along
  // the chambers, the loader at the fingertips (the viewmodel keeps it square to
  // the cylinder), wrist above and behind. Placed for the loading pose below.
  const f = v3(-out[0], -out[1], -out[2]);
  const bk = v3(1, 0, 0);
  const wristAt = (d) => v3(0.012, sy + out[1] * (d + 0.072), sz + out[2] * (d + 0.072));
  const atSeat = wristAt(0.03);
  const above = wristAt(0.09);
  const away = v3(-0.22, 0.42, 0.02);
  const awayHigh = v3(-0.02, 0.24, -0.02);
  const LOAD_P = v3(-0.01, 0.02, -0.04);
  const LOAD_R = v3(-0.4, 0.9, 0.5);

  const R = def.reloadTac ?? 2.3;
  const t = (x) => x * R;
  const reloadWeapon = [
    { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
    // tilt over to the left, thumb on the latch
    { t: t(0.1), p: v3(-0.012, 0.008, 0.02), r: v3(0.16, 0.22, 0.5) },
    // the latch lets go: the barrel falls open and the gun dips with it
    { t: t(0.165), p: v3(-0.016, -0.004, 0.024), r: v3(-0.1, 0.26, 0.56), ease: 'out' },
    // a sharp upward jolt: the extractor star throws the empties out
    { t: t(0.225), p: v3(-0.016, 0.026, 0.022), r: v3(0.12, 0.26, 0.52), ease: 'out' },
    { t: t(0.28), p: v3(-0.018, 0.012, 0.024), r: v3(0.04, 0.26, 0.54) },
    // swung across, barrel hanging down to the left, the open cylinder up
    { t: t(0.42), p: LOAD_P, r: LOAD_R },
    { t: t(0.62), p: v3(LOAD_P[0], LOAD_P[1] + 0.004, LOAD_P[2]), r: v3(LOAD_R[0] - 0.03, LOAD_R[1], LOAD_R[2]) },
    // the loader pushes in: a small give
    { t: t(0.66), p: v3(LOAD_P[0], LOAD_P[1] - 0.008, LOAD_P[2]), r: v3(LOAD_R[0] - 0.08, LOAD_R[1], LOAD_R[2]), ease: 'out' },
    { t: t(0.73), p: v3(LOAD_P[0], LOAD_P[1] - 0.002, LOAD_P[2]), r: v3(LOAD_R[0] + 0.02, LOAD_R[1] - 0.06, LOAD_R[2] - 0.04) },
    // the wrist flick: the barrel swings up and slams shut
    { t: t(0.79), p: v3(-0.008, 0.02, 0.01), r: v3(0.42, 0.08, 0.16), ease: 'in' },
    { t: t(0.86), p: v3(0, -0.004, 0.004), r: v3(-0.08, 0.02, 0.04), ease: 'out' },
    { t: R, p: v3(0, 0, 0), r: v3(0, 0, 0) },
  ];
  const reloadL = [
    // hidden until it swings in from off screen with a fresh loader
    { t: 0, p: away, finger: f, back: bk, pose: 'pinch', weight: 0 },
    { t: t(0.39), p: away, finger: f, back: bk, pose: 'pinch', weight: 0 },
    { t: t(0.4), p: away, finger: f, back: bk, pose: 'pinch' },
    { t: t(0.52), p: above, finger: f, back: bk, pose: 'pinch', ease: 'out' },
    { t: t(0.64), p: atSeat, finger: f, back: bk, pose: 'pinch' },
    { t: t(0.67), p: wristAt(0.0), finger: f, back: bk, pose: 'open' },
    { t: t(0.74), p: awayHigh, finger: f, back: bk, pose: 'open', ease: 'out' },
    { t: t(0.82), p: away, finger: f, back: bk, pose: 'open' },
    { t: t(0.83), p: away, finger: f, back: bk, pose: 'open', weight: 0 },
    { t: R, p: away, finger: f, back: bk, pose: 'open', weight: 0 },
  ];
  const reloadParts = [
    { t: 0, mag: 0, magVisible: 1, brk: 0 },
    { t: t(0.13), mag: 0, magVisible: 1, brk: 0 },
    // falls open under its own weight, bouncing off the stop
    { t: t(0.17), mag: 0, magVisible: 1, brk: 1.04, ease: 'in' },
    { t: t(0.19), mag: 0, magVisible: 1, brk: 0.97, ease: 'out' },
    { t: t(0.21), mag: 0, magVisible: 1, brk: 1 },
    // the empties go (spent shells take over as rigid bodies)
    { t: t(0.21), mag: 0, magVisible: 1, brk: 1 },
    { t: t(0.215), mag: 0, magVisible: 0, brk: 1 },
    { t: t(0.4), mag: 1, magVisible: 0, brk: 1 },
    { t: t(0.41), mag: 1, magVisible: 1, brk: 1 },
    { t: t(0.64), mag: 1, magVisible: 1, brk: 1 },
    { t: t(0.665), mag: 0, magVisible: 1, brk: 1, ease: 'out' },
    { t: t(0.75), mag: 0, magVisible: 1, brk: 1 },
    { t: t(0.785), mag: 0, magVisible: 1, brk: 0, ease: 'in' },
    { t: t(0.8), mag: 0, magVisible: 1, brk: 0.03, ease: 'out' },
    { t: t(0.815), mag: 0, magVisible: 1, brk: 0 },
    { t: R, mag: 0, magVisible: 1, brk: 0 },
  ];
  const reloadEvents = [
    { t: t(0.02), name: 'start' },
    { t: t(0.15), name: 'magout' },
    { t: t(0.215), name: 'eject' },
    { t: t(0.665), name: 'magin' },
    { t: t(0.785), name: 'slap' },
    { t: R * 0.995, name: 'end' },
  ];
  const reload = new Clip('reloadTac', R, { weapon: reloadWeapon, lhand: reloadL, parts: reloadParts, events: reloadEvents });
  const reloadEmpty = new Clip('reloadEmpty', R, { weapon: reloadWeapon, lhand: reloadL, parts: reloadParts, events: reloadEvents });

  /* ------------------------------------------------------------- draw */
  const D = def.drawTime ?? 0.6;
  const draw = new Clip('draw', D, {
    weapon: [
      // comes up from low right, muzzle down, and flips up over the trigger finger
      { t: 0, p: v3(0.07, -0.24, 0.08), r: v3(-1.9, 0.5, 0.9) },
      { t: 0.3 * D, p: v3(0.03, -0.07, 0.03), r: v3(-1.1, 0.22, 0.4) },
      // the flip catches in the palm muzzle-high
      { t: 0.58 * D, p: v3(0.004, 0.018, -0.006), r: v3(0.42, -0.04, -0.12), ease: 'out' },
      { t: 0.8 * D, p: v3(0, -0.006, 0.004), r: v3(-0.07, 0.01, 0.03) },
      { t: D, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, brk: 0 }],
    events: [{ t: 0.995 * D, name: 'end' }],
  });

  const H = def.holsterTime ?? 0.32;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.3 * H, p: v3(0.004, 0.012, -0.004), r: v3(0.3, -0.03, -0.08) },
      { t: H, p: v3(0.07, -0.3, 0.1), r: v3(-1.6, 0.4, 0.8), ease: 'in' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, brk: 0 }],
    events: [{ t: 0.995 * H, name: 'end' }],
  });

  /* ---------------------------------------------------------- inspect */
  const I = def.inspectTime ?? 3.4;
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      // turned in to show the left flank, a little tilt
      { t: 0.12 * I, p: v3(-0.05, 0.02, 0.03), r: v3(0.1, -0.75, -0.4) },
      { t: 0.3 * I, p: v3(-0.054, 0.024, 0.034), r: v3(0.04, -0.85, -0.5) },
      // swung over to the right flank, rolled to show the cylinder and the spool
      { t: 0.46 * I, p: v3(0.0, 0.03, 0.03), r: v3(0.24, 0.55, 0.75) },
      { t: 0.66 * I, p: v3(0.004, 0.026, 0.034), r: v3(0.3, 0.68, 0.9) },
      // muzzle up to look down the barrel line, then a sharp flip back to the hold
      { t: 0.78 * I, p: v3(-0.01, 0.03, 0.02), r: v3(0.85, 0.1, 0.2) },
      { t: 0.86 * I, p: v3(-0.006, 0.026, 0.016), r: v3(0.9, 0.06, 0.16) },
      { t: 0.92 * I, p: v3(0, -0.006, 0.004), r: v3(-0.12, 0, -0.02), ease: 'in' },
      { t: I, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, brk: 0 }],
    events: [{ t: 0.995 * I, name: 'end' }],
  });

  return { reloadTac: reload, reloadEmpty, inspect, draw, holster };
}
