import { DEG } from './mathx.js';

/**
 * Weapon data.
 *
 * Ballistics are real: 5.56x45 leaves a 14.5" barrel at ~880 m/s, 9x19 from a
 * 4.5" barrel at ~360 m/s, and both drop under gravity on the way to the
 * target. Rates of fire, magazine capacities and ADS times are the real ones
 * too (an M4A1 is 800 rpm and reaches the optic in about 220 ms).
 *
 * Recoil is split in two, exactly as a modern shooter does it:
 *   - `pattern`  a DETERMINISTIC per-shot camera climb a player can memorise
 *                and counter. Generated once from a fixed seed.
 *   - `spread`   a random cone that grows with sustained fire and shrinks when
 *                aiming, crouched or still. This is the part you cannot learn.
 */

export const WEAPON_DEFS = {
  rifle: {
    id: 'rifle',
    label: 'M4A1',
    class: 'carbine',
    caliber: '5.56x45',
    /* --- fire control --- */
    rpm: 800,
    modes: ['auto', 'burst', 'semi'],
    burstCount: 3,
    burstRpm: 950,
    burstDelay: 0.16,
    /* --- ammunition --- */
    magSize: 30,
    reserve: 210,
    /* --- terminal ballistics --- */
    muzzleVelocity: 880,
    damage: 33,
    penetration: 1.0,
    dropoff: 0.62,
    maxRange: 420,
    dragK: 0.28,
    tracerEvery: 3,
    /* --- accuracy (degrees) --- */
    spreadHip: 2.05,
    spreadAds: 0.24,
    spreadPerShot: 0.3,
    spreadMax: 3.4,
    spreadDecay: 3.6,
    /* --- recoil --- */
    recoil: {
      pitch: 0.0085, // radians of camera climb per shot
      yaw: 0.0022,
      kickBack: 0.019, // metres the viewmodel travels rearward
      kickUp: 0.0072,
      roll: 0.032,
      punch: 0.35,
      freq: 8.5,
      damping: 0.42,
      patternLength: 30,
      patternSeed: 0x4d34a1,
      climbShape: [1.45, 1.3, 1.15, 1.05, 1.0], // first-shots multiplier
      drift: 0.55, // how much the pattern wanders horizontally
    },
    /* --- handling (seconds) --- */
    adsTime: 0.22,
    adsFov: 0.74,
    viewFov: 0.86,
    reloadTac: 2.1,
    reloadEmpty: 2.9,
    inspectTime: 3.2,
    drawTime: 0.62,
    holsterTime: 0.4,
    /* --- pose ---
     * Weapon-local origin is the web of the shooting hand (top of the grip).
     * The butt pad is at z=+0.245, the muzzle crown at z=-0.502, the optic
     * ocular at (0, 0.142, +0.006) and the mag floorplate ~150 mm below origin.
     *
     * SOLVED FROM THE BORE AXIS, not from where the optic happens to land.
     *
     * The previous pose (hipPos [0.081,-0.192,-0.215], hipRot [-0.026,0.076,
     * 0.055]) was derived by putting the OPTIC at a chosen screen position, and
     * that is the wrong constraint: it left the bore 1.5 deg nose-down with the
     * weapon only 215 mm from the eye, so the whole barrel forward of the
     * receiver ran off the top-left of the frame and the muzzle crown — where
     * the flash spawns — projected onto empty street. What reads as "the gun
     * points at the crosshair" is the MUZZLE being visible, up-left of the
     * receiver, on the way to the centre of the screen.
     *
     * Constraints, in order:
     *   1. bore axis 4.0 deg LEFT of view-forward (converging on the crosshair)
     *      and 2.9 deg nose-down:  rx = -0.050, ry = +0.070
     *   2. rolled 7.7 deg so the LEFT flank of the receiver (the side that
     *      carries the rollmark, the bolt catch and the port) faces the camera
     *      and the rail deck turns edge-on instead of presenting its lit top
     *      face:  rz = -0.135
     *   3. muzzle crown inside x 1050-1300, y 620-780 at 1920x1080
     *   4. optic ocular below and right of screen centre
     *   5. magazine + pistol grip in the lower-right frame
     *
     * With the rotation above the muzzle offset is (-0.025, +0.049, -0.505) and
     * the ocular offset (+0.019, +0.141, -0.003), so at a 60 deg vertical view
     * FOV (half-height 0.5774|z|, half-width 1.0264|z|):
     *   muzzle -> (1064, 698)   ocular -> (1374, 677)   magwell mouth -> (1268, 870)
     * i.e. the muzzle is 300 px up-LEFT of the optic and heading for the middle
     * of the frame, which is the read that was missing.
     *
     * z = -0.30 (was -0.215) is what makes the weapon small enough for the mag
     * and grip to enter the frame at all: the gun's vertical extent from optic
     * to floorplate is 291 mm, and at 215 mm from the eye that is 93% of the
     * frame height. It is also the limit — the support hand is then 620 mm
     * downrange of a shoulder 200 mm off the eye, and a 572 mm arm has nothing
     * left. The butt pad ends up 60 mm in FRONT of the eye but 140 mm off axis,
     * so it is outside the frustum rather than clipped by the near plane. */
    // 20 mm higher than the solved pose so the shooting hand's fingers wrapping
    // the pistol grip are on screen (hands only: there is no arm to read).
    hipPos: [0.114, -0.165, -0.3],
    hipRot: [-0.05, 0.081, -0.135],
    /**
     * Support hand held from the thumb side: wrist low, hand standing up the
     * near flank of the handguard, palm under it, fingers wrapped out of sight
     * on the far side. Built on the faceted hand (see Viewmodel._makeThumbSideArm).
     * gripL is in weapon space against the low-poly handguard (r 21.5 mm).
     */
    support: {
      style: 'thumbSide',
      handguardR: 0.0215,
      shoulderL: [-0.26, -0.42, 0.0],
      gripL: { pos: [-0.0475, -0.015, -0.1357], finger: [0.298, 0.596, -0.745], back: [-0.795, -0.276, -0.539] },
    },
    adsCant: [0, 0, 0.004],
    /* Eye to the rear lens.
     *
     * MEASURED FROM THE ADS FRAME, not chosen for realism. Two numbers have to
     * come out right and they pull in opposite directions:
     *
     *   housing size     the 31 mm tube's outer rim subtends rOuter/relief. At
     *                    0.078 that was 256 px of radius — a 512 px ring, HALF
     *                    the frame height, and every critic called the optic
     *                    oversized. 0.115 puts it at 168 px (336 px across,
     *                    31% of frame height), which is where a modern shooter
     *                    frames a tube sight.
     *   sight picture    is stopped by the objective bore at (relief + len), so a
     *                    LONGER relief improves the picture-to-housing ratio:
     *                    (relief)/(relief+len) goes from 0.53 to 0.69.
     *
     * So both wanted the same thing and the old value was simply too close. With
     * the 52 mm tube and the flared bore (see parts.js buildOptic) this lands the
     * clear aperture at 115 px against a 168 px housing. */
    eyeRelief: 0.115,
    /* Sprint: gun dropped and angled across the body, muzzle down-left.
     * Carried over by the same delta as the hip pose so the blend does not
     * translate the weapon 90 mm sideways on the way into a sprint. */
    sprintPos: [0.09, -0.262, -0.275],
    sprintRot: [-0.4, 0.6, 0.2],
    lowReadyPos: [0.112, -0.28, -0.289],
    lowReadyRot: [-0.46, 0.125, -0.09],
    swayScale: 1,
    bobScale: 1,
    magLen: 0.212,
  },

  smg: {
    id: 'smg',
    label: 'MPX-9',
    class: 'smg',
    caliber: '9x19',
    rpm: 950,
    modes: ['auto', 'semi'],
    burstCount: 2,
    burstRpm: 1100,
    burstDelay: 0.14,
    magSize: 32,
    reserve: 224,
    muzzleVelocity: 400,
    damage: 24,
    penetration: 0.45,
    dropoff: 0.48,
    maxRange: 240,
    dragK: 0.42,
    tracerEvery: 4,
    spreadHip: 2.5,
    spreadAds: 0.4,
    spreadPerShot: 0.26,
    spreadMax: 3.9,
    spreadDecay: 4.4,
    recoil: {
      pitch: 0.0058,
      yaw: 0.0026,
      kickBack: 0.0135,
      kickUp: 0.0052,
      roll: 0.026,
      punch: 0.24,
      freq: 10.5,
      damping: 0.4,
      patternLength: 32,
      patternSeed: 0x9ac31f,
      climbShape: [1.3, 1.18, 1.08, 1.0],
      drift: 0.8,
    },
    adsTime: 0.185,
    adsFov: 0.78,
    viewFov: 0.88,
    reloadTac: 1.85,
    reloadEmpty: 2.5,
    inspectTime: 2.9,
    drawTime: 0.52,
    holsterTime: 0.34,
    /* Solved from the bore axis exactly as the rifle's is (see there): 4.1 deg of
     * convergence, 2.9 deg nose-down, 7.5 deg of outboard roll, and far enough
     * out that the muzzle of a 210 mm barrel is on screen up-left of the optic. */
    hipPos: [0.111, -0.163, -0.288],
    hipRot: [-0.05, 0.072, -0.131],
    adsCant: [0, 0, 0.005],
    /* Same aperture-budget derivation as the rifle (see there): the 27.6 mm tube's
     * outer rim wants to land near 165 px of radius and the 44 mm bore wants the
     * eye far enough back that the objective is not the stop. */
    eyeRelief: 0.104,
    sprintPos: [0.088, -0.24, -0.262],
    sprintRot: [-0.38, 0.58, 0.19],
    lowReadyPos: [0.108, -0.252, -0.276],
    lowReadyRot: [-0.44, 0.125, -0.085],
    swayScale: 0.92,
    bobScale: 0.95,
    magLen: 0.192,
  },

  pistol: {
    id: 'pistol',
    label: 'P-19',
    class: 'pistol',
    caliber: '9x19',
    rpm: 460,
    modes: ['semi'],
    burstCount: 1,
    burstRpm: 460,
    burstDelay: 0.1,
    magSize: 17,
    reserve: 68,
    muzzleVelocity: 360,
    damage: 28,
    penetration: 0.35,
    dropoff: 0.42,
    maxRange: 180,
    dragK: 0.46,
    tracerEvery: 5,
    spreadHip: 3.1,
    spreadAds: 0.5,
    spreadPerShot: 0.42,
    spreadMax: 4.6,
    spreadDecay: 5.2,
    recoil: {
      pitch: 0.0125,
      yaw: 0.0032,
      kickBack: 0.012,
      kickUp: 0.0105,
      roll: 0.018,
      punch: 0.3,
      freq: 9.0,
      damping: 0.45,
      patternLength: 17,
      patternSeed: 0x1f77bc,
      climbShape: [1.0],
      drift: 1.2,
    },
    adsTime: 0.16,
    adsFov: 0.86,
    viewFov: 0.92,
    reloadTac: 1.6,
    reloadEmpty: 2.2,
    inspectTime: 2.6,
    drawTime: 0.42,
    holsterTime: 0.3,
    /* A pistol is held out on the arms rather than braced on the shoulder, so
     * the hip pose is FURTHER from the eye than a carbine's and the ADS eye
     * relief is most of an arm's length. 0.34 m keeps both elbows visibly bent;
     * past ~0.40 m the two-bone solve hits full extension and they lock. */
    // 20 mm higher so both hands, not just the slide, are on screen.
    hipPos: [0.115, -0.13, -0.34],
    hipRot: [-0.05, 0.066, -0.115],
    adsCant: [0, 0, 0.003],
    eyeRelief: 0.34,
    sprintPos: [0.09, -0.25, -0.28],
    sprintRot: [-0.42, 0.5, 0.14],
    lowReadyPos: [0.1, -0.26, -0.32],
    lowReadyRot: [-0.44, 0.105, -0.07],
    swayScale: 1.15,
    bobScale: 1.1,
    magLen: 0.108,
  },
};

/*
 * Duel additions. Both are built on the rifle's rig (same receiver, grip, mag
 * seat and hand targets, see models/lowpoly.js), so they inherit its poses and
 * override only what makes them play differently.
 */
const RIFLE = WEAPON_DEFS.rifle;

/** Pump-action shotgun: 8 pellets, a sure kill up close, a pump between shots, shells loaded one by one. */
WEAPON_DEFS.shotgun = {
  ...RIFLE,
  id: 'shotgun',
  label: 'VX-12',
  class: 'shotgun',
  caliber: '12ga',
  rpm: 75, // 0.8 s a shot, the pump included
  pump: true, // works the forend after every shot (clip 'cycle'); a tube fed a shell at a time
  pumpTime: 0.46,
  boltDelay: 0.08,
  shellTime: 0.5,
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 75,
  magSize: 6,
  reserve: 30,
  pellets: 8,
  pelletSpread: 2.0, // cone half-angle (deg) from the hip: ~17 cm at 5 m
  pelletSpreadAds: 1.4,
  muzzleVelocity: 420,
  damage: 24, // per pellet: 5 of 8 kill, 4 with a head pellet
  penetration: 0, // a pellet stops in the first body it hits
  dropoff: 0.35,
  maxRange: 50,
  dragK: 0.9,
  tracerEvery: 1,
  spreadHip: 0.8,
  spreadAds: 0.2,
  spreadPerShot: 0.5,
  spreadMax: 1.6,
  spreadDecay: 3,
  recoil: { ...RIFLE.recoil, pitch: 0.034, yaw: 0.006, kickBack: 0.045, kickUp: 0.016, roll: 0.06, punch: 0.9,
    patternLength: 6, patternSeed: 0x5a17e2, climbShape: [1], drift: 0.6 },
  shake: 0.16,
  adsTime: 0.2,
  adsFov: 0.84,
  reloadTac: 2.0,
  reloadEmpty: 2.8,
  drawTime: 0.6,
};

/**
 * Bolt-action sniper: any hit kills (100 body / 200 head); zooms 3.3x. The
 * price is everything else: 0.3 s to raise the scope, half speed while
 * scoped, 1.25 s between shots, a wild no-scope, and a tracer that gives
 * the shooter away.
 */
WEAPON_DEFS.sniper = {
  ...RIFLE,
  id: 'sniper',
  label: 'LR-7',
  class: 'sniper',
  caliber: '.308',
  rpm: 48,
  boltAction: true, // works the bolt by hand after every shot (clip 'cycle')
  boltDelay: 0.12, // seconds of recoil before the hand leaves the grip
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 48,
  magSize: 5,
  reserve: 25,
  muzzleVelocity: 950,
  damage: 100,
  penetration: 1.4,
  dropoff: 1, // no falloff: 99.99 at 30 m would leave the target alive on 0.01 hp
  maxRange: 420,
  dragK: 0.1,
  tracerEvery: 1,
  spreadHip: 5.5, // no-scoping is a gamble
  spreadAds: 0,
  spreadPerShot: 3,
  spreadMax: 7,
  spreadDecay: 6,
  // One heavy shot: a big, slow camera kick (~6 deg), the stock driven back
  // into the shoulder, and a short screen shake. Settles before the bolt is
  // cycled, so the next shot starts from a steady picture.
  recoil: { ...RIFLE.recoil, pitch: 0.105, yaw: 0.014, kickBack: 0.11, kickUp: 0.036, roll: 0.12, punch: 1.1, weight: 2.4,
    freq: 6.5, damping: 0.36, patternLength: 5, patternSeed: 0x7e1f03, climbShape: [1], drift: 0.4 },
  shake: 0.32,
  adsTime: 0.3,
  adsFov: 0.8,
  scopeFov: 0.3, // world camera FOV multiplier when fully scoped
  reloadTac: 2.6,
  reloadEmpty: 3.1,
  drawTime: 0.7,
};

/**
 * Charge railgun: hold the trigger to charge (1 s to full), let go to fire a
 * bolt that goes through one wall. Damage climbs from 30 (a tap) to 100 (a
 * full charge: any hit kills); the spread closes as it charges, so the
 * reticle tightening IS the charge meter. The coils glow brighter while it
 * charges and the shooter slows down, so the other side can see it coming.
 */
WEAPON_DEFS.rail = {
  ...RIFLE,
  id: 'rail',
  label: 'RG-7 VOLT',
  class: 'rail',
  caliber: 'slug',
  rpm: 90, // 0.67 s between bolts
  modes: ['charge'],
  burstCount: 1,
  burstRpm: 90,
  chargeTime: 0.8,
  magSize: 5,
  reserve: 25,
  muzzleVelocity: 2400,
  damage: 100,
  damageMin: 40,
  penetration: 4, // through one wall at full charge (scaled by the charge)
  pierce: true, // hits claimed through a wall are real: the host skips line of sight
  dropoff: 1,
  maxRange: 420,
  dragK: 0,
  tracerEvery: 1000, // the beam is the tracer (fx/beam.js)
  spreadHip: 2.4,
  spreadAds: 0.3,
  spreadPerShot: 1.5,
  spreadMax: 4,
  spreadDecay: 6,
  recoil: { ...RIFLE.recoil, pitch: 0.06, yaw: 0.01, kickBack: 0.07, kickUp: 0.024, roll: 0.07, punch: 0.9, weight: 1.8,
    freq: 7, damping: 0.4, patternLength: 4, patternSeed: 0x2c7f9a, climbShape: [1], drift: 0.3 },
  shake: 0.2,
  adsTime: 0.26,
  adsFov: 0.7,
  reloadTac: 2.4,
  reloadEmpty: 2.8,
  drawTime: 0.7,
  magLen: 0.11,
};

/**
 * Execution beam: a short continuous beam (20 ticks a second, 24 m) that heats
 * up while it stays on a body, 4 to 10 a tick over 0.45 s, and back to the
 * bottom 0.25 s after it slips off. Anyone under half health takes triple:
 * once the beam has a target down to 50 it finishes them in a blink. No
 * headshot bonus: it is a tracking weapon, not a flick one.
 */
WEAPON_DEFS.beam = {
  ...RIFLE,
  id: 'beam',
  label: 'EX-9 VERDICT',
  class: 'beam',
  caliber: 'cell',
  rpm: 1200, // 20 ticks a second
  modes: ['auto'],
  burstCount: 1,
  burstRpm: 1200,
  magSize: 200, // 10 s of beam
  reserve: 400,
  muzzleVelocity: 4000,
  damage: 20, // per tick at full heat (the host caps a claim at this)
  damageMin: 8,
  ramp: { time: 0.45, reset: 0.25 },
  execute: { below: 0.5, mult: 3 },
  headMult: 1,
  penetration: 0.2,
  dropoff: 1,
  maxRange: 24,
  dragK: 0,
  tracerEvery: 1000000, // the beam is drawn by fx/beam.js
  spreadHip: 0.7,
  spreadAds: 0.25,
  spreadPerShot: 0,
  spreadMax: 0.7,
  spreadDecay: 6,
  recoil: { ...RIFLE.recoil, pitch: 0.0006, yaw: 0.0004, kickBack: 0.004, kickUp: 0.001, roll: 0.004, punch: 0.08, weight: 1.2,
    patternLength: 8, patternSeed: 0x51e9b3, climbShape: [1], drift: 0.2 },
  shake: 0.02,
  adsTime: 0.24,
  adsFov: 0.85,
  reloadTac: 2.2,
  reloadEmpty: 2.5,
  drawTime: 0.6,
  magLen: 0.1,
  noShells: true,
};

/**
 * Thrown stars (TRI-STAR): three shurikens held between the fingers of the
 * right hand. FIRE throws three in a line, one flick each (hold to keep
 * throwing); the aim button sweeps the hand and throws three at once in a
 * fan. Stars fly flat (no drop) at 90 m/s: lead a moving target past a few
 * metres. 30 a star, 60 to the head: a volley of three kills up close.
 */
WEAPON_DEFS.star = {
  ...WEAPON_DEFS.pistol,
  id: 'star',
  label: 'TRI-STAR',
  class: 'star',
  caliber: 'star',
  thrown: true, // no gun: the hand holds the stars (weapons/star-clips.js)
  rpm: 120,
  modes: ['burst'],
  burstCount: 3,
  burstRpm: 900, // 0.067 s between the stars of a volley
  burstDelay: 0.42,
  burstHold: true,
  altFan: { count: 3, angle: 5, delay: 0.55 },
  altLabel: 'FAN',
  gale: true, // DASH is a GALE CUT while these are out (weapons/gale.js)
  dashLabel: 'GALE',
  magSize: 24,
  reserve: 96,
  noChamber: true,
  muzzleVelocity: 90,
  gravity: 0,
  projectile: 'star', // fx/stars.js draws each one in flight
  damage: 30,
  penetration: 0,
  dropoff: 1,
  maxRange: 70,
  dragK: 0,
  tracerEvery: 1000000,
  spreadHip: 0.5,
  spreadAds: 0.5,
  spreadPerShot: 0,
  spreadMax: 0.5,
  spreadDecay: 6,
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.004, yaw: 0.002, kickBack: 0.0, kickUp: 0.0, roll: 0.0, punch: 0.25, weight: 1,
    flip: 0, patternLength: 3, patternSeed: 0x7a31c5 },
  shake: 0.02,
  // low and in toward the middle, the hand rolled palm-down: the stars lie flat in it
  hipPos: [0.07, -0.15, -0.4],
  hipRot: [0.25, 0.25, 1.0],
  sprintPos: [0.06, -0.2, -0.3],
  sprintRot: [0.3, 0.1, 1.3],
  lowReadyPos: [0.06, -0.21, -0.3],
  lowReadyRot: [0.35, 0.1, 1.3],
  reloadTac: 1.2,
  reloadEmpty: 1.2,
  drawTime: 0.45,
  holsterTime: 0.3,
  inspectTime: 2.4,
  magLen: 0.04,
  noShells: true,
};

/**
 * FLICKER: a pair of compact energy pistols, one in each hand, firing in turn
 * (right, left, right...) at 22.5 rounds a second. 12.5 a round, double to the head;
 * it falls off hard past 15 m. With them out DASH is a BLINK (three charges,
 * weapons/twin.js) and the aim button a REWIND: no sights to look down.
 * The left gun is the right one's mirror image (viewmodel.js `dual`).
 */
WEAPON_DEFS.twin = {
  ...WEAPON_DEFS.pistol,
  id: 'twin',
  label: 'FLICKER',
  class: 'twin',
  caliber: 'pulse',
  dual: true,
  rpm: 1350,
  modes: ['auto'],
  burstCount: 1,
  burstRpm: 1350,
  magSize: 40,
  noChamber: true,
  reserve: 240,
  muzzleVelocity: 420,
  damage: 12.5,
  headMult: 2,
  penetration: 0.1,
  dropoff: 0.35,
  maxRange: 45,
  dragK: 0.5,
  tracerEvery: 1,
  spreadHip: 1.5,
  spreadAds: 1.5,
  spreadPerShot: 0.06,
  spreadMax: 2.6,
  spreadDecay: 7,
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.0022, yaw: 0.0016, kickBack: 0.004, kickUp: 0.002, roll: 0.004, punch: 0.12,
    patternLength: 40, patternSeed: 0x2fd8f1, climbShape: [0.5] },
  shake: 0.01,
  blink: true, // DASH is a BLINK while these are out
  rewind: true, // the aim button rewinds 3 s
  dashLabel: 'BLINK',
  altLabel: 'REWIND',
  reloadTac: 0.75,
  reloadEmpty: 0.75,
  drawTime: 0.6,
  holsterTime: 0.3,
  inspectTime: 3.4,
  // out in front at both sides, a little lower and closer than one pistol
  hipPos: [0.15, -0.125, -0.4],
  hipRot: [-0.02, 0.1, -0.06],
  sprintPos: [0.12, -0.22, -0.26],
  sprintRot: [-0.5, 0.35, 0.2],
  lowReadyPos: [0.12, -0.24, -0.3],
  lowReadyRot: [-0.45, 0.15, 0.0],
  noShells: true,
};

/**
 * Kick shotgun: two shells, and every shot throws the shooter the other way.
 * Fired at the floor it is a rocket jump, in the air a second jump, at a
 * wall a dash. 7 pellets x 18: a kill up close with most of them, weak past
 * 10 m. `blast` is the push in m/s along the reverse of the aim.
 */
WEAPON_DEFS.kick = {
  ...WEAPON_DEFS.shotgun,
  id: 'kick',
  label: 'KICK-2',
  class: 'shotgun',
  pump: false,
  rpm: 170,
  magSize: 3,
  noChamber: true, // three shells in all, the chambered one included (the HUD shows 3)
  reserve: 24,
  pellets: 7,
  pelletSpread: 2.4,
  pelletSpreadAds: 1.8,
  damage: 18,
  dropoff: 0.3,
  maxRange: 40,
  blast: 24, // m/s of push per shot, opposite the aim
  blastUp: 7, // extra lift when the shot points down
  blastMax: [36, 28], // speed caps: horizontal, vertical (up)
  recoil: { ...WEAPON_DEFS.shotgun.recoil, pitch: 0.07, kickBack: 0.09, punch: 1.6, patternLength: 2, patternSeed: 0x6b1c2e },
  shake: 0.55,
  adsTime: 0.18,
  reloadTac: 1.7,
  reloadEmpty: 1.7,
  drawTime: 0.5,
  magLen: 0.09,
};

/**
 * IMPACT gauntlet: a knuckle shotgun worn on the right fist. Four rounds that
 * come back one every 0.55 s by themselves (no reloading needed), 8 pellets x
 * 8 a blast, short range. AIM winds up a ROCKET PUNCH, DASH is a SEISMIC SLAM
 * (weapons/impact.js).
 */
WEAPON_DEFS.fist = {
  ...WEAPON_DEFS.shotgun,
  id: 'fist',
  label: 'IMPACT',
  class: 'fist',
  caliber: 'knuckle',
  pump: false,
  rpm: 160,
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 160,
  magSize: 4,
  noChamber: true,
  reserve: 99,
  regen: 0.55,
  pellets: 8,
  pelletSpread: 3.0,
  pelletSpreadAds: 3.0,
  damage: 8,
  dropoff: 0.3,
  maxRange: 26,
  spreadHip: 0.6,
  spreadAds: 0.6,
  recoil: { ...WEAPON_DEFS.shotgun.recoil, pitch: 0.03, yaw: 0.004, kickBack: 0.05, kickUp: 0.01, roll: 0.03, punch: 0.7,
    patternLength: 4, patternSeed: 0x1f3a77 },
  shake: 0.22,
  fist: true, // DASH is a SEISMIC SLAM while it is on
  punch: true, // the aim button winds up a ROCKET PUNCH
  gauntlet: true, // the viewmodel: the hand is inside it
  dashLabel: 'SLAM',
  holdAlt: true, // the aim button is held (and dragged to turn) while the punch charges
  altLabel: 'PUNCH',
  reloadTac: 1.0,
  reloadEmpty: 1.0,
  drawTime: 0.6,
  holsterTime: 0.3,
  inspectTime: 3.2,
  hipPos: [0.2, -0.2, -0.5],
  hipRot: [0.0, 0.1, 0.0],
  sprintPos: [0.15, -0.2, -0.28],
  sprintRot: [-0.35, 0.3, 0.15],
  lowReadyPos: [0.15, -0.22, -0.3],
  lowReadyRot: [-0.3, 0.15, 0.0],
  noShells: true,
};

/**
 * STORMBOW: a recurve bow. Hold FIRE to draw (0.75 s to full), let go to loose.
 * The draw sets everything: 22 body / 44 head on a snap shot that flies slow
 * (38 m/s) and drops, up to 75 body / 150 head at full draw (a head is a kill)
 * on an arrow that flies fast (95 m/s) and nearly flat. The spread closes as
 * it draws. Ten arrows in the quiver, one back every 0.9 s, never a reload.
 * The aim button looses a VOLLEY: five arrows fanned left to right at once.
 * Drawing slows the archer. The bow and its string: weapons/bow.js.
 */
WEAPON_DEFS.bow = {
  ...WEAPON_DEFS.pistol,
  id: 'bow',
  label: 'STORMBOW',
  class: 'bow',
  caliber: 'arrow',
  bow: true,
  rpm: 110,
  modes: ['charge'],
  burstCount: 1,
  burstRpm: 110,
  chargeTime: 0.75,
  magSize: 10,
  noChamber: true,
  reserve: 99,
  regen: 0.9,
  muzzleVelocity: 95,
  chargeSpeed: [38, 95], // m/s: a snap shot to a full draw
  gravity: 0.55,
  projectile: 'arrow', // fx/arrows.js draws each one in flight
  damage: 75,
  damageMin: 22,
  headMult: 2,
  penetration: 0,
  dropoff: 1,
  maxRange: 160,
  dragK: 0,
  tracerEvery: 1000000,
  spreadHip: 1.4,
  spreadAds: 1.4,
  spreadPerShot: 0,
  spreadMax: 1.4,
  spreadDecay: 6,
  altFan: { count: 5, angle: 3.2, delay: 0.9, charge: 0.12 },
  altLabel: 'VOLLEY',
  moveScale: 0.97,
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.006, yaw: 0.002, kickBack: 0.03, kickUp: 0.004, roll: 0.02, punch: 0.35, weight: 1,
    flip: 0, patternLength: 3, patternSeed: 0x3b7d21 },
  shake: 0.05,
  // the bow stands up on the right, canted in a little; the string comes back toward the eye
  hipPos: [0.16, -0.11, -0.58],
  hipRot: [0.0, -0.06, 0.2],
  sprintPos: [0.16, -0.2, -0.34],
  sprintRot: [-0.4, 0.25, 0.6],
  lowReadyPos: [0.16, -0.21, -0.34],
  lowReadyRot: [-0.35, 0.2, 0.55],
  reloadTac: 1.0,
  reloadEmpty: 1.0,
  drawTime: 0.5,
  holsterTime: 0.3,
  inspectTime: 2.4,
  magLen: 0.04,
  noShells: true,
};

/**
 * SCRAPPER: a drum-fed bomb launcher (the slot's id stays 'rocket'). Each
 * shot lobs a bomb that drops, bounces off walls and floors, and goes off on
 * the first player it touches (100 on a direct hit, 24 at the edge of a 3 m
 * blast) or after 1.3 s. Five in the drum, 1.5 s to reload.
 * The aim button throws a MINE that sticks where it lands; press again to set
 * it off: little damage, a big throw for everyone near it, you too (a mine
 * jump). Two mines, one back every 6 s. Bombs and mines: weapons/grenades.js.
 */
WEAPON_DEFS.rocket = {
  ...RIFLE,
  id: 'rocket',
  label: 'SCRAPPER',
  class: 'rocket',
  caliber: 'bomb',
  bomb: true,
  rpm: 95,
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 95,
  magSize: 5,
  noChamber: true,
  reserve: 9999,
  endless: true,
  muzzleVelocity: 30,
  damage: 100,
  penetration: 0,
  dropoff: 1,
  maxRange: 60,
  dragK: 0,
  tracerEvery: 1000000,
  spreadHip: 0.4,
  spreadAds: 0.4,
  spreadPerShot: 0,
  spreadMax: 0.4,
  spreadDecay: 6,
  altLabel: 'MINE',
  moveScale: 0.95,
  recoil: { ...RIFLE.recoil, pitch: 0.035, yaw: 0.01, kickBack: 0.07, kickUp: 0.03, roll: 0.04, punch: 0.8, weight: 1.6,
    patternLength: 2, patternSeed: 0x51a7e3, climbShape: [1], drift: 0 },
  shake: 0.2,
  hipPos: [0.19, -0.16, -0.44],
  hipRot: [0, -0.03, 0],
  reloadTac: 1.5,
  reloadEmpty: 1.5,
  drawTime: 0.6,
  magLen: 0.04,
  noShells: true,
};

/**
 * Light machine gun: a 100-round box, 4 body shots like the rifle but a bit
 * slower (720 rpm). The price is weight: 0.38 s to aim, 0.9 s to draw, 88%
 * move speed while it is in hand, a recoil that keeps climbing through a long
 * burst, and a 4.6 s box change.
 */
WEAPON_DEFS.lmg = {
  ...RIFLE,
  id: 'lmg',
  label: 'HX-100',
  class: 'lmg',
  caliber: '5.56x45',
  rpm: 720,
  modes: ['auto'],
  burstCount: 1,
  burstRpm: 720,
  magSize: 100,
  reserve: 200,
  damage: 31,
  dropoff: 0.66,
  tracerEvery: 2,
  spreadHip: 2.9,
  spreadAds: 0.3,
  spreadPerShot: 0.2,
  spreadMax: 4.4,
  spreadDecay: 2.6,
  recoil: { ...RIFLE.recoil, pitch: 0.0072, yaw: 0.0026, kickBack: 0.022, kickUp: 0.0078, roll: 0.036, punch: 0.42, weight: 1.35,
    patternLength: 100, patternSeed: 0x3b8d51, climbShape: [1.5, 1.35, 1.2, 1.1, 1.0], drift: 0.75 },
  adsTime: 0.38,
  adsFov: 0.76,
  reloadTac: 4.6,
  reloadEmpty: 5.3,
  drawTime: 0.9,
  holsterTime: 0.5,
  moveScale: 0.88, // carried weight: player speed while this gun is in hand
  swayScale: 1.2,
  bobScale: 1.15,
  magLen: 0.15,
};

/**
 * Generate the deterministic recoil pattern for a weapon.
 *
 * The shape is what a player learns: a strong vertical climb for the first few
 * shots, then the vertical settles while the muzzle starts to wander sideways
 * in a smooth, repeatable S. Everything comes from one fixed seed so the same
 * weapon always kicks the same way — including in capture mode.
 *
 * @returns {Float32Array} pairs of [pitch, yaw] in radians, length n*2.
 */
export function buildRecoilPattern(def, Rng) {
  const r = def.recoil;
  const n = r.patternLength;
  const rng = new Rng(r.patternSeed);
  const out = new Float32Array(n * 2);
  // Two out-of-phase wanders make the horizontal read as a learnable snake
  // rather than as noise.
  const phase = rng.float() * Math.PI * 2;
  const phase2 = rng.float() * Math.PI * 2;
  const bias = rng.signed() * 0.35;
  for (let i = 0; i < n; i++) {
    const shot = i;
    const climb = r.climbShape[Math.min(shot, r.climbShape.length - 1)];
    // Vertical: strong early, tapering, with a per-shot signature bump.
    const sig = 0.88 + rng.float() * 0.24;
    out[i * 2] = r.pitch * climb * sig;
    // Horizontal: a smooth snake plus a fixed per-shot signature.
    const t = i / Math.max(1, n - 1);
    const snake =
      Math.sin(phase + t * Math.PI * 2.6) * 0.75 + Math.sin(phase2 + t * Math.PI * 5.1) * 0.35;
    out[i * 2 + 1] = r.yaw * (snake * r.drift * 3.2 + bias + rng.signed() * 0.25);
  }
  return out;
}

export const SPREAD_MODS = {
  crouch: 0.78,
  prone: 0.6,
  still: 0.82,
  walking: 1.15,
  sprinting: 2.2,
  airborne: 2.0,
  hipfire: 1,
};

export const DEG2RAD = DEG;

/**
 * Grapple revolver: six heavy rounds, and the aim button throws a hook on a
 * rope instead of aiming (weapons/grapple.js). Hip fire is tight to make up
 * for having no sights. `grapple` tunes the hook: reach, how fast it flies,
 * the pull and the cooldown.
 */
WEAPON_DEFS.hook = {
  ...WEAPON_DEFS.pistol,
  id: 'hook',
  label: 'HK-6 TETHER',
  class: 'pistol',
  caliber: '.44',
  rpm: 150,
  modes: ['semi'],
  burstRpm: 150,
  magSize: 6,
  // six in the cylinder and nothing else: no chamber, no shell kicked out per shot
  noChamber: true,
  revolver: true,
  reserve: 36,
  muzzleVelocity: 440,
  damage: 52,
  penetration: 0.5,
  dropoff: 0.5,
  spreadHip: 1.3,
  spreadAds: 1.3,
  spreadPerShot: 1.1,
  spreadMax: 4.2,
  spreadDecay: 4.2,
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.03, yaw: 0.006, kickBack: 0.026, kickUp: 0.034, roll: 0.05, punch: 0.55,
    flip: 0.36, patternLength: 6, patternSeed: 0x6a2f11 },
  reloadTac: 2.3,
  reloadEmpty: 2.3,
  drawTime: 0.75,
  holsterTime: 0.32,
  inspectTime: 8.4,
  magLen: 0.04,
  grapple: { range: 44, speed: 120, accel: 85, maxSpeed: 28, reel: 26, hold: 2.4, cooldown: 3.5, release: 2.2 },
  altLabel: 'HOOK',
  // hold FIRE to fan the hammer: after `after` s held, the rest of the cylinder
  // goes every `interval` s, wider (`spread` degrees more) and a bit weaker
  fan: { after: 0.2, interval: 0.085, spread: 4.5, damage: 0.75 },
};

/**
 * VOLTMAUL: a throwing hammer that comes back (weapons/maul.js has the whole
 * kit: throw, recall, pull, spin flight, THUNDERFALL, SKYBOLT, hand lightning).
 * It holds like a pistol. No rounds: "1" in the magazine is the hammer in hand.
 */
WEAPON_DEFS.maul = {
  ...WEAPON_DEFS.pistol,
  id: 'maul',
  label: 'VOLTMAUL',
  class: 'maul',
  caliber: 'maul',
  maul: true,
  kit: true, // its own buttons (weapons/index.js hands FIRE, AIM and R to the kit)
  rpm: 80,
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 80,
  magSize: 1,
  noChamber: true,
  reserve: 0,
  endless: true,
  damage: 75,
  headMult: 2,
  penetration: 0,
  dropoff: 1,
  maxRange: 120,
  dragK: 0,
  tracerEvery: 1000000,
  spreadHip: 0,
  spreadAds: 0,
  spreadPerShot: 0,
  spreadMax: 0,
  spreadDecay: 6,
  altLabel: 'SPIN',
  moveScale: 0.98,
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.01, yaw: 0.002, kickBack: 0.0, kickUp: 0.0, roll: 0.0, punch: 0.4, weight: 1.2,
    flip: 0, patternLength: 2, patternSeed: 0x5a17e3 },
  shake: 0.08,
  // held low on the right, the head up and leaned in a little
  hipPos: [0.24, -0.3, -0.5],
  hipRot: [0.1, -1.15, 0.25],
  sprintPos: [0.15, -0.3, -0.3],
  sprintRot: [-0.2, 0.2, 0.6],
  lowReadyPos: [0.16, -0.3, -0.32],
  lowReadyRot: [-0.2, 0.2, 0.55],
  reloadTac: 0.6,
  reloadEmpty: 0.6,
  drawTime: 0.45,
  holsterTime: 0.3,
  inspectTime: 2.2,
  magLen: 0.04,
  noShells: true,
};

/**
 * PREYSIGHT: a hunter's bolt-action (weapons/prey.js has its skills). 90 body,
 * 150 head (kills); the first shot out of the CLOAK hits for 110. The red
 * trail of each shot hangs in the air for half a second (fx/prey.js).
 */
WEAPON_DEFS.prey = {
  ...WEAPON_DEFS.sniper,
  id: 'prey',
  label: 'PREYSIGHT',
  caliber: '.338',
  prey: true,
  damage: 90,
  headMult: 150 / 90,
  maxDamage: 110, // the host's cap: the ambush shot out of the cloak
  rpm: 50,
  burstRpm: 50,
  magSize: 5,
  reserve: 25,
  muzzleVelocity: 1100,
  altLabel: 'SCOPE',
};

/**
 * KAGEBLADE: a katana (weapons/blade.js: slash, PARRY, LUNGE). Holds like a
 * pistol, the blade up and leaned forward.
 */
WEAPON_DEFS.blade = {
  ...WEAPON_DEFS.pistol,
  id: 'blade',
  label: 'KAGEBLADE',
  class: 'blade',
  caliber: 'blade',
  blade: true,
  kit: true,
  rpm: 133,
  modes: ['semi'],
  burstCount: 1,
  burstRpm: 133,
  magSize: 1,
  noChamber: true,
  reserve: 0,
  endless: true,
  damage: 40,
  inspectTime: 4.4,
  penetration: 0,
  dropoff: 1,
  maxRange: 3,
  dragK: 0,
  tracerEvery: 1000000,
  spreadHip: 0,
  spreadAds: 0,
  spreadPerShot: 0,
  spreadMax: 0,
  spreadDecay: 6,
  altLabel: 'DEFLECT',
  dashLabel: 'DASH',
  moveScale: 1.04, // light: a little quicker on the feet
  recoil: { ...WEAPON_DEFS.pistol.recoil, pitch: 0.0, yaw: 0.0, kickBack: 0.0, kickUp: 0.0, roll: 0.0, punch: 0.3, weight: 1,
    flip: 0, patternLength: 2, patternSeed: 0x2b7a91 },
  shake: 0.0,
  hipPos: [0.22, -0.3, -0.42],
  hipRot: [-0.95, -0.25, 0.3],
  sprintPos: [0.17, -0.3, -0.28],
  sprintRot: [-0.6, 0.2, 0.7],
  lowReadyPos: [0.17, -0.3, -0.3],
  lowReadyRot: [-0.6, 0.2, 0.7],
  reloadTac: 0.6,
  reloadEmpty: 0.6,
  drawTime: 0.4,
  holsterTime: 0.28,
  inspectTime: 2.4,
  magLen: 0.04,
  noShells: true,
};
