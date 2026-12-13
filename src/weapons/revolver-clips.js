/**
 * Break-top revolver clips (HK-6 TETHER). One-handed gun: the support hand
 * only appears for the reload, carrying a speed loader.
 *
 *  draw     it comes up turning on the index finger, a turn and a half,
 *           and is caught muzzle-high
 *  holster  a little muzzle-up toss, then it twirls away down
 *  reload   tilt, unlatch and tip the barrel down on its hinge, a sharp
 *           muzzle-up jerk throws the six empties out of the cylinder, the
 *           left hand pushes a speed loader in, and a wrist flick snaps the
 *           barrel shut
 *  inspect  a gunslinger's routine: twirls rising, a toss, twirls low, the
 *           gun spun flat under an outstretched palm, a toss and catch, break
 *           it open and top it up, flick it shut, show the flank, a last turn
 *
 * Twirls use the parts channels spinX/Y/Z (the gun turning about its trigger
 * guard while the hand stays put) and `rpose` (the hand's pose meanwhile).
 *
 * Parts: `brk` 0..1 opens the break (viewmodel BREAK_OPEN), `mag` / `magVisible`
 * move the speed loader as on any magazine gun.
 */
import * as THREE from 'three';
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const PI = Math.PI;
// a direction seen from the camera, expressed in the frame of a gun held at Euler r
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const toGun = (r, d) => {
  _q.setFromEuler(_e.set(r[0], r[1], r[2], 'XYZ')).invert();
  const v = new THREE.Vector3(d[0], d[1], d[2]).normalize().applyQuaternion(_q);
  return v3(v.x, v.y, v.z);
};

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
  // Comes up out of the holster turning on the index finger: a turn and a half
  // backwards over the top while the hand rises, caught muzzle-high, settled.
  const D = def.drawTime ?? 0.75;
  const draw = new Clip('draw', D, {
    weapon: [
      { t: 0, p: v3(0.06, -0.28, 0.08), r: v3(-0.5, 0.3, 0.5) },
      { t: 0.35 * D, p: v3(0.03, -0.06, 0.03), r: v3(0.1, 0.12, 0.25) },
      { t: 0.62 * D, p: v3(0.004, 0.016, -0.004), r: v3(0.3, -0.03, -0.08), ease: 'out' },
      { t: 0.82 * D, p: v3(0, -0.006, 0.004), r: v3(-0.06, 0.01, 0.02) },
      { t: D, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, spinX: -5 * PI, rpose: 'ring' },
      { t: 0.36 * D, spinX: -2 * PI, rpose: 'ring', ease: 'linear' },
      { t: 0.6 * D, spinX: 0, rpose: 'grip', ease: 'out' },
      { t: D, spinX: 0, rpose: 'grip' },
    ],
    events: [{ t: 0.995 * D, name: 'end' }],
  });

  const H = def.holsterTime ?? 0.32;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.3 * H, p: v3(0.004, 0.012, -0.004), r: v3(0.3, -0.03, -0.08) },
      { t: H, p: v3(0.07, -0.3, 0.1), r: v3(-1.2, 0.4, 0.8), ease: 'in' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, spinX: 0, rpose: 'grip' },
      { t: 0.3 * H, spinX: 0, rpose: 'ring' },
      { t: H, spinX: -3 * PI, rpose: 'ring', ease: 'in' },
    ],
    events: [{ t: 0.995 * H, name: 'end' }],
  });

  /* ---------------------------------------------------------- inspect */
  // A gunslinger's routine, beat by beat (seconds):
  //  0.00 drop out of sight        0.35 rise twirling (two turns), up to the right
  //  1.00 toss high, still turning 1.50 back down, two more turns, muzzle at the eye
  //  2.10 dip below, three fast turns, back up   2.70 swing away low
  //  3.00 arm out across the screen, palm down, the gun spinning flat under it
  //  4.20 sweep back, toss, catch upright        4.60 break it open, top it up,
  //  5.70 flick it shut                          5.95 show the right flank
  //  7.50 one last turn and back to the hold     8.40 end
  const I = def.inspectTime ?? 8.4;
  const k = (x) => (x * I) / 8.4;
  const flat = PI / 2; // rolled palm-down: the twirl axis lies flat
  // Topping up: barrel hanging straight down, the open cylinder's face to the
  // camera, the left hand coming up from the bottom left with one round.
  const IL_P = v3(-0.03, 0.08, -0.07);
  const IL_R = v3(-1.08, 0.72, 1.31);
  const ilF = toGun(IL_R, [0.55, 0.6, -0.55]);
  const ilB = toGun(IL_R, [-0.6, 0.2, 0.75]);
  const ilWrist = (d) => v3(-ilF[0] * (d + 0.072), sy - ilF[1] * (d + 0.072), sz - ilF[2] * (d + 0.072));
  const ilAway = ilWrist(0.3);
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: k(0.32), p: v3(0.03, -0.26, 0.06), r: v3(-0.5, 0.3, 0.3), ease: 'in' },
      // rising with the twirl, the gun's flank to the camera so the wheel reads
      { t: k(0.65), p: v3(-0.02, 0.0, 0.05), r: v3(0.1, 0.7, 0.3), ease: 'out' },
      { t: k(0.95), p: v3(0.0, 0.05, 0.04), r: v3(0.2, 0.75, 0.35) },
      // the toss: hand flicks up off the top right, comes back down for the catch
      { t: k(1.15), p: v3(0.08, 0.19, 0.0), r: v3(0.5, 0.4, 0.3), ease: 'out' },
      { t: k(1.45), p: v3(0.0, 0.04, 0.04), r: v3(0.15, 0.7, 0.3), ease: 'in' },
      // more turns, the barrel swinging past the eye
      { t: k(1.8), p: v3(-0.03, 0.02, 0.06), r: v3(0.05, 0.85, 0.25) },
      { t: k(2.1), p: v3(-0.04, -0.01, 0.06), r: v3(-0.1, 0.8, 0.2) },
      // dip below the screen and come back up
      { t: k(2.35), p: v3(-0.01, -0.24, 0.05), r: v3(-0.4, 0.4, 0.25), ease: 'in' },
      { t: k(2.6), p: v3(-0.02, 0.0, 0.05), r: v3(0.1, 0.7, 0.3), ease: 'out' },
      // swing away low, then the arm comes out across the screen palm down
      { t: k(2.82), p: v3(0.02, -0.36, 0.04), r: v3(-0.3, 0.55, 1.1), ease: 'in' },
      { t: k(2.96), p: v3(-0.05, -0.3, 0.0), r: v3(0.0, 0.55, flat) },
      { t: k(3.15), p: v3(-0.08, 0.04, -0.03), r: v3(0.0, 0.55, flat), ease: 'smooth' },
      { t: k(3.7), p: v3(-0.1, 0.05, -0.04), r: v3(0.04, 0.6, flat) },
      { t: k(4.1), p: v3(-0.07, 0.04, -0.03), r: v3(0.0, 0.5, flat - 0.1) },
      // sweep back to the right and toss it up
      { t: k(4.3), p: v3(0.06, 0.02, 0.0), r: v3(0.3, 0.0, 0.3), ease: 'in' },
      { t: k(4.42), p: v3(0.08, 0.16, -0.02), r: v3(0.6, -0.1, 0.2), ease: 'out' },
      // the catch, muzzle up
      { t: k(4.6), p: v3(0.01, 0.02, 0.0), r: v3(0.45, -0.05, -0.05), ease: 'in' },
      // it falls open, the barrel dropping straight down
      { t: k(4.85), p: IL_P, r: IL_R, ease: 'out' },
      { t: k(5.4), p: v3(IL_P[0], IL_P[1] - 0.006, IL_P[2]), r: v3(IL_R[0] - 0.05, IL_R[1], IL_R[2]), ease: 'out' },
      { t: k(5.6), p: IL_P, r: IL_R },
      // flick shut
      { t: k(5.72), p: v3(-0.008, 0.02, 0.01), r: v3(0.42, 0.08, 0.16), ease: 'in' },
      // turned to show the right flank, muzzle to the left
      { t: k(6.1), p: v3(-0.03, 0.03, 0.03), r: v3(0.12, 0.85, 0.15), ease: 'out' },
      { t: k(7.3), p: v3(-0.036, 0.034, 0.034), r: v3(0.06, 0.95, 0.1) },
      // one last turn and back to the hold
      { t: k(7.55), p: v3(-0.01, 0.02, 0.02), r: v3(0.2, 0.4, 0.1) },
      { t: k(7.85), p: v3(0.0, 0.01, 0.0), r: v3(0.15, 0.0, 0.0), ease: 'out' },
      { t: k(8.1), p: v3(0, -0.004, 0.004), r: v3(-0.05, 0, 0.01) },
      { t: I, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    lhand: [
      { t: 0, p: ilAway, finger: ilF, back: ilB, pose: 'pinch', weight: 0 },
      { t: k(4.9), p: ilAway, finger: ilF, back: ilB, pose: 'pinch', weight: 0 },
      { t: k(4.91), p: ilAway, finger: ilF, back: ilB, pose: 'pinch' },
      { t: k(5.15), p: ilWrist(0.07), finger: ilF, back: ilB, pose: 'pinch', ease: 'out' },
      { t: k(5.38), p: ilWrist(0.02), finger: ilF, back: ilB, pose: 'pinch' },
      { t: k(5.42), p: ilWrist(0.0), finger: ilF, back: ilB, pose: 'open' },
      { t: k(5.62), p: ilAway, finger: ilF, back: ilB, pose: 'open', ease: 'in' },
      { t: k(5.63), p: ilAway, finger: ilF, back: ilB, pose: 'open', weight: 0 },
      { t: I, p: ilAway, finger: ilF, back: ilB, pose: 'open', weight: 0 },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, brk: 0, spinX: 0, rpose: 'grip' },
      { t: k(0.25), spinX: 0, rpose: 'ring' },
      // two turns on the way up, one more through the toss, two after the catch
      { t: k(0.95), spinX: 7 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(1.45), spinX: 11 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(2.05), spinX: 17 * PI, rpose: 'ring', ease: 'linear' },
      // three fast turns down low
      { t: k(2.6), spinX: 25 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(2.85), spinX: 28 * PI, rpose: 'ring', ease: 'linear' },
      // flat under the palm: five quick turns, slowing
      { t: k(3.15), spinX: 31 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(3.9), spinX: 40 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(4.3), spinX: 44 * PI, rpose: 'ring', ease: 'out' },
      // the toss: one turn in the air, caught on the grip
      { t: k(4.6), spinX: 48 * PI, rpose: 'ring', ease: 'linear' },
      { t: k(4.62), spinX: 48 * PI, rpose: 'grip', brk: 0 },
      { t: k(4.72), spinX: 48 * PI, rpose: 'grip', brk: 0 },
      // it falls open
      { t: k(4.82), spinX: 48 * PI, rpose: 'grip', brk: 1.04, ease: 'in' },
      { t: k(4.88), spinX: 48 * PI, rpose: 'grip', brk: 0.97, ease: 'out' },
      { t: k(4.94), spinX: 48 * PI, rpose: 'grip', brk: 1, mag: 0, magVisible: 1 },
      { t: k(4.95), spinX: 48 * PI, rpose: 'grip', brk: 1, mag: 1, magVisible: 1 },
      { t: k(5.38), spinX: 48 * PI, rpose: 'grip', brk: 1, mag: 1 },
      { t: k(5.42), spinX: 48 * PI, rpose: 'grip', brk: 1, mag: 0, ease: 'out' },
      { t: k(5.62), spinX: 48 * PI, rpose: 'grip', brk: 1, mag: 0 },
      { t: k(5.7), spinX: 48 * PI, rpose: 'grip', brk: 0, ease: 'in' },
      { t: k(5.74), spinX: 48 * PI, rpose: 'grip', brk: 0.03, ease: 'out' },
      { t: k(5.78), spinX: 48 * PI, rpose: 'grip', brk: 0 },
      { t: k(7.35), spinX: 48 * PI, rpose: 'grip' },
      // the last turn
      { t: k(7.4), spinX: 48 * PI, rpose: 'ring' },
      { t: k(7.8), spinX: 52 * PI, rpose: 'ring', ease: 'out' },
      { t: k(7.85), spinX: 52 * PI, rpose: 'grip' },
      { t: I, spinX: 52 * PI, rpose: 'grip' },
    ],
    events: [
      { t: k(4.82), name: 'inspectopen' },
      { t: k(5.42), name: 'inspectload' },
      { t: k(5.7), name: 'inspectclose' },
      { t: 0.995 * I, name: 'end' },
    ],
  });

  return { reloadTac: reload, reloadEmpty, inspect, draw, holster };
}
