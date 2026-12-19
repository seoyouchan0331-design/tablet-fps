import { buildRevolverClips } from './revolver-clips.js';
import { buildStarClips } from './star-clips.js';
import { buildMaulClips, buildBladeClips } from './maul-clips.js';
import { buildTwinClips } from './twin-clips.js';
import { buildFistClips } from './fist-clips.js';
import { smootherstep, easeOutBack, easeOutCubic, clamp01, lerp } from './mathx.js';

/**
 * Procedural animation clips (reload, inspect, draw, holster).
 *
 * These are *authored keyframes*, not baked animation data: every key is
 * expressed relative to the weapon's own attachment nodes, so the same timeline
 * drives a carbine, an SMG and a pistol with correct hand positions, and the
 * timing scales with the weapon's reload speed.
 *
 * Channels
 *   weapon : additive pose offset for the whole viewmodel  { p:[x,y,z], r:[rx,ry,rz] }
 *   lhand  : support-hand target in WEAPON space           { p, finger, back, pose }
 *   rhand  : shooting-hand target in WEAPON space          { p, finger, back, pose } (bolt work)
 *   parts  : moving-part drive                             { mag, magHand, charge, bolt, slide, trigger }
 *   events : named beats the weapon system reacts to       { t, name }
 *
 * A key may carry `ease`: 'smooth' (default), 'linear', 'out', 'back'.
 */

const EASE = {
  linear: (t) => t,
  smooth: (t) => smootherstep(0, 1, t),
  out: (t) => easeOutCubic(t),
  back: (t) => easeOutBack(t, 1.4),
  in: (t) => t * t * t, // a spring letting go: slow off the mark, fastest at the end
};

function sampleTrack(keys, t, out, blend) {
  if (!keys || !keys.length) return false;
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].t <= t) i++;
  const a = keys[i];
  const b = keys[Math.min(keys.length - 1, i + 1)];
  let w = 0;
  if (b !== a) {
    const span = b.t - a.t;
    w = span > 1e-6 ? clamp01((t - a.t) / span) : 1;
    w = (EASE[b.ease] ?? EASE.smooth)(w);
  }
  blend(a, b, w, out);
  return true;
}

export class Clip {
  constructor(name, duration, channels) {
    this.name = name;
    this.duration = duration;
    this.weapon = channels.weapon ?? null;
    this.lhand = channels.lhand ?? null;
    this.rhand = channels.rhand ?? null;
    this.parts = channels.parts ?? null;
    this.events = channels.events ?? [];
  }

  /** Sample into a preallocated result object. */
  sample(t, out) {
    out.active = true;
    // ---- weapon additive pose ----
    if (this.weapon) {
      sampleTrack(this.weapon, t, out, (a, b, w, o) => {
        for (let k = 0; k < 3; k++) {
          o.pos[k] = lerp(a.p?.[k] ?? 0, b.p?.[k] ?? 0, w);
          o.rot[k] = lerp(a.r?.[k] ?? 0, b.r?.[k] ?? 0, w);
        }
      });
    } else {
      out.pos[0] = out.pos[1] = out.pos[2] = 0;
      out.rot[0] = out.rot[1] = out.rot[2] = 0;
    }

    // ---- support hand ----
    if (this.lhand) {
      sampleTrack(this.lhand, t, out, (a, b, w, o) => {
        for (let k = 0; k < 3; k++) {
          o.lhand.pos[k] = lerp(a.p[k], b.p[k], w);
          o.lhand.finger[k] = lerp(a.finger?.[k] ?? 0, b.finger?.[k] ?? 0, w);
          o.lhand.back[k] = lerp(a.back?.[k] ?? 0, b.back?.[k] ?? 0, w);
        }
        o.lhand.pose = w < 0.5 ? a.pose ?? 'wrap' : b.pose ?? 'wrap';
        o.lhand.weight = lerp(a.weight ?? 1, b.weight ?? 1, w);
      });
    } else {
      out.lhand.weight = 0;
    }

    // ---- shooting hand (off the grip only for bolt work) ----
    if (this.rhand) {
      sampleTrack(this.rhand, t, out, (a, b, w, o) => {
        for (let k = 0; k < 3; k++) {
          o.rhand.pos[k] = lerp(a.p[k], b.p[k], w);
          o.rhand.finger[k] = lerp(a.finger[k], b.finger[k], w);
          o.rhand.back[k] = lerp(a.back[k], b.back[k], w);
        }
        o.rhand.pose = w < 0.5 ? a.pose ?? 'grip' : b.pose ?? 'grip';
        o.rhand.weight = 1;
      });
    } else {
      out.rhand.weight = 0;
    }

    // ---- moving parts ----
    if (this.parts) {
      sampleTrack(this.parts, t, out, (a, b, w, o) => {
        o.parts.mag = lerp(a.mag ?? 0, b.mag ?? 0, w);
        o.parts.magVisible = (b.magVisible ?? a.magVisible ?? 1) > 0.5 || (w < 0.5 && (a.magVisible ?? 1) > 0.5);
        o.parts.charge = lerp(a.charge ?? 0, b.charge ?? 0, w);
        o.parts.bolt = lerp(a.bolt ?? 0, b.bolt ?? 0, w);
        o.parts.slide = lerp(a.slide ?? 0, b.slide ?? 0, w);
        o.parts.lift = lerp(a.lift ?? 0, b.lift ?? 0, w);
        o.parts.draw = lerp(a.draw ?? 0, b.draw ?? 0, w);
        o.parts.pump = lerp(a.pump ?? 0, b.pump ?? 0, w);
        o.parts.brk = lerp(a.brk ?? 0, b.brk ?? 0, w);
        // the gun turning in the hand about its trigger guard (revolver twirls)
        o.parts.spinX = lerp(a.spinX ?? 0, b.spinX ?? 0, w);
        o.parts.spinY = lerp(a.spinY ?? 0, b.spinY ?? 0, w);
        o.parts.spinZ = lerp(a.spinZ ?? 0, b.spinZ ?? 0, w);
        // the shooting hand's pose while the gun turns in it (null: on the grip)
        o.parts.rpose = (w < 0.5 ? a.rpose : b.rpose) ?? null;
      });
    } else {
      out.parts.lift = out.parts.draw = out.parts.pump = out.parts.brk = 0;
      out.parts.spinX = out.parts.spinY = out.parts.spinZ = 0;
      out.parts.rpose = null;
    }
    return out;
  }
}

export function makeSampleResult() {
  return {
    active: false,
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    lhand: { pos: [0, 0, 0], finger: [0, 0, 0], back: [0, 0, 0], pose: 'wrap', weight: 0 },
    rhand: { pos: [0, 0, 0], finger: [0, 0, 0], back: [0, 0, 0], pose: 'grip', weight: 0 },
    parts: { mag: 0, magVisible: true, charge: 0, bolt: 0, slide: 0, lift: 0, draw: 0, pump: 0, brk: 0, spinX: 0, spinY: 0, spinZ: 0, rpose: null },
  };
}

/* ========================================================================== */
/*  clip construction                                                         */
/* ========================================================================== */

const v3 = (x, y, z) => [x, y, z];

/**
 * Build every clip for one weapon from its attachment nodes.
 * `scale` compresses or stretches the whole timeline (weapon reload speed).
 */
export function buildClips(nodes, def) {
  const grip = nodes.gripL;
  const seat = nodes.magSeat.pos;
  const magLen = def.magLen ?? 0.2;
  // Support-hand orientation while it is holding the weapon vs. a magazine.
  const wrapFinger = grip.finger ?? v3(0.82, 0.5, -0.28);
  const wrapBack = grip.back ?? v3(-0.5, 0.32, -0.8);
  const magFinger = v3(0.1, 0.72, -0.68);
  const magBack = v3(-0.86, 0.34, -0.38);
  const hgP = grip.pos;

  // Points the support hand visits, all in weapon space.
  const atMag = v3(seat[0] + 0.012, seat[1] - magLen * 0.62, seat[2] + 0.012);
  const belowGun = v3(seat[0] + 0.05, seat[1] - magLen * 1.5, seat[2] + 0.09);
  const offFrame = v3(seat[0] + 0.11, seat[1] - magLen * 2.0, seat[2] + 0.16);
  const magHigh = v3(seat[0] + 0.006, seat[1] - magLen * 0.78, seat[2] + 0.008);
  const seated = v3(seat[0], seat[1] - magLen * 0.62, seat[2]);
  const charge = nodes.chargeRest
    ? v3(nodes.chargeRest.pos[0] - 0.02, nodes.chargeRest.pos[1] + 0.008, nodes.chargeRest.pos[2] + 0.03)
    : null;

  const tac = def.reloadTac ?? 2.15;
  const emp = def.reloadEmpty ?? 2.85;

  /* ---------------------------------------------------------------- tactical */
  const reloadTac = new Clip('reloadTac', tac, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.12 * tac, p: v3(0.014, -0.026, 0.03), r: v3(-0.14, 0.3, 0.42) },
      { t: 0.5 * tac, p: v3(0.016, -0.03, 0.026), r: v3(-0.1, 0.34, 0.5) },
      { t: 0.72 * tac, p: v3(0.012, -0.022, 0.022), r: v3(-0.12, 0.26, 0.44) },
      { t: 0.78 * tac, p: v3(0.008, -0.008, 0.014), r: v3(-0.05, 0.18, 0.3), ease: 'back' },
      { t: tac, p: v3(0, 0, 0), r: v3(0, 0, 0) },
    ],
    lhand: [
      { t: 0, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' },
      { t: 0.1 * tac, p: atMag, finger: magFinger, back: magBack, pose: 'pinch' },
      { t: 0.2 * tac, p: atMag, finger: magFinger, back: magBack, pose: 'pinch' },
      { t: 0.3 * tac, p: belowGun, finger: magFinger, back: magBack, pose: 'pinch', ease: 'out' },
      { t: 0.42 * tac, p: offFrame, finger: magFinger, back: magBack, pose: 'open' },
      { t: 0.56 * tac, p: offFrame, finger: magFinger, back: magBack, pose: 'pinch' },
      { t: 0.68 * tac, p: belowGun, finger: magFinger, back: magBack, pose: 'pinch' },
      { t: 0.76 * tac, p: magHigh, finger: magFinger, back: magBack, pose: 'pinch', ease: 'out' },
      { t: 0.8 * tac, p: seated, finger: magFinger, back: magBack, pose: 'pinch' },
      { t: 0.86 * tac, p: v3(seated[0], seated[1] - 0.012, seated[2]), finger: magFinger, back: magBack, pose: 'open' },
      { t: tac, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap', ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1 },
      { t: 0.16 * tac, mag: 0, magVisible: 1 },
      { t: 0.2 * tac, mag: 1, magVisible: 1 },
      { t: 0.3 * tac, mag: 1, magVisible: 1, ease: 'linear' },
      { t: 0.34 * tac, mag: 1, magVisible: 0 },
      { t: 0.66 * tac, mag: 1, magVisible: 0 },
      { t: 0.68 * tac, mag: 1, magVisible: 1 },
      { t: 0.79 * tac, mag: 1, magVisible: 1, ease: 'out' },
      { t: 0.81 * tac, mag: 0, magVisible: 1 },
      { t: tac, mag: 0, magVisible: 1 },
    ],
    events: [
      { t: 0.02 * tac, name: 'start' },
      { t: 0.2 * tac, name: 'magout' },
      { t: 0.34 * tac, name: 'magdrop' },
      { t: 0.81 * tac, name: 'magin' },
      { t: 0.88 * tac, name: 'slap' },
      { t: 0.995 * tac, name: 'end' },
    ],
  });

  /* ------------------------------------------------------------------ empty */
  const emptyLhand = [
    { t: 0, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' },
    { t: 0.08 * emp, p: atMag, finger: magFinger, back: magBack, pose: 'pinch' },
    { t: 0.16 * emp, p: atMag, finger: magFinger, back: magBack, pose: 'pinch' },
    { t: 0.26 * emp, p: belowGun, finger: magFinger, back: magBack, pose: 'open', ease: 'out' },
    { t: 0.36 * emp, p: offFrame, finger: magFinger, back: magBack, pose: 'open' },
    { t: 0.48 * emp, p: offFrame, finger: magFinger, back: magBack, pose: 'pinch' },
    { t: 0.58 * emp, p: belowGun, finger: magFinger, back: magBack, pose: 'pinch' },
    { t: 0.66 * emp, p: magHigh, finger: magFinger, back: magBack, pose: 'pinch', ease: 'out' },
    { t: 0.7 * emp, p: seated, finger: magFinger, back: magBack, pose: 'pinch' },
    { t: 0.75 * emp, p: v3(seated[0], seated[1] - 0.01, seated[2]), finger: magFinger, back: magBack, pose: 'open' },
  ];
  if (charge) {
    emptyLhand.push(
      // reach, grab, pull the whole stroke, hold it for a beat, let go: the
      // handle and bolt slam home on their own while the open hand stays back
      { t: 0.8 * emp, p: v3(charge[0], charge[1], charge[2] - 0.01), finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'pinch', ease: 'out' },
      { t: 0.84 * emp, p: charge, finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'pinch' },
      { t: 0.885 * emp, p: v3(charge[0], charge[1], charge[2] + 0.08), finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'pinch' },
      { t: 0.897 * emp, p: v3(charge[0], charge[1], charge[2] + 0.082), finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'pinch', ease: 'linear' },
      { t: 0.908 * emp, p: v3(charge[0] - 0.006, charge[1] + 0.012, charge[2] + 0.09), finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'open', ease: 'out' },
      { t: 0.94 * emp, p: v3(charge[0] - 0.01, charge[1] + 0.006, charge[2] + 0.07), finger: v3(0.55, 0.2, 0.81), back: v3(-0.2, 0.94, -0.27), pose: 'open', ease: 'out' }
    );
  } else {
    // Pistol: the support hand racks the slide from above.
    emptyLhand.push(
      { t: 0.82 * emp, p: v3(-0.02, seat[1] + 0.06, seat[2] - 0.05), finger: v3(0.7, -0.3, 0.65), back: v3(0.1, 0.94, 0.32), pose: 'pinch', ease: 'out' },
      { t: 0.88 * emp, p: v3(-0.02, seat[1] + 0.06, seat[2] - 0.02), finger: v3(0.7, -0.3, 0.65), back: v3(0.1, 0.94, 0.32), pose: 'pinch', ease: 'linear' },
      { t: 0.92 * emp, p: v3(-0.02, seat[1] + 0.06, seat[2] - 0.06), finger: v3(0.7, -0.3, 0.65), back: v3(0.1, 0.94, 0.32), pose: 'open', ease: 'out' }
    );
  }
  emptyLhand.push({ t: emp, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' });

  const emptyParts = [
    { t: 0, mag: 0, magVisible: 1, bolt: 1, slide: 1 },
    { t: 0.12 * emp, mag: 0, magVisible: 1, bolt: 1, slide: 1 },
    { t: 0.16 * emp, mag: 1, magVisible: 1, bolt: 1, slide: 1 },
    { t: 0.26 * emp, mag: 1, magVisible: 1, bolt: 1, slide: 1, ease: 'linear' },
    { t: 0.3 * emp, mag: 1, magVisible: 0, bolt: 1, slide: 1 },
    { t: 0.56 * emp, mag: 1, magVisible: 0, bolt: 1, slide: 1 },
    { t: 0.58 * emp, mag: 1, magVisible: 1, bolt: 1, slide: 1 },
    { t: 0.69 * emp, mag: 1, magVisible: 1, bolt: 1, slide: 1, ease: 'out' },
    { t: 0.71 * emp, mag: 0, magVisible: 1, bolt: 1, slide: 1 },
    { t: 0.84 * emp, mag: 0, magVisible: 1, bolt: 1, slide: 1, charge: 0 },
    { t: 0.885 * emp, mag: 0, magVisible: 1, bolt: 1, slide: 1, charge: 1 },
    { t: 0.897 * emp, mag: 0, magVisible: 1, bolt: 1, slide: 1, charge: 1, ease: 'linear' },
    // let go: the spring drives everything home, accelerating to the stop
    { t: 0.908 * emp, mag: 0, magVisible: 1, bolt: 0, slide: 0, charge: 0, ease: 'in' },
    // and a small rebound off it
    { t: 0.914 * emp, mag: 0, magVisible: 1, bolt: 0.04, slide: 0.04, charge: 0.07, ease: 'out' },
    { t: 0.922 * emp, mag: 0, magVisible: 1, bolt: 0, slide: 0, charge: 0, ease: 'out' },
    { t: emp, mag: 0, magVisible: 1, bolt: 0, slide: 0, charge: 0 },
  ];

  const reloadEmpty = new Clip('reloadEmpty', emp, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.1 * emp, p: v3(0.016, -0.03, 0.032), r: v3(-0.16, 0.34, 0.46) },
      { t: 0.44 * emp, p: v3(0.018, -0.034, 0.028), r: v3(-0.12, 0.38, 0.54) },
      { t: 0.7 * emp, p: v3(0.014, -0.026, 0.024), r: v3(-0.14, 0.3, 0.48) },
      { t: 0.72 * emp, p: v3(0.01, -0.014, 0.018), r: v3(-0.06, 0.24, 0.38), ease: 'back' },
      { t: 0.84 * emp, p: v3(0.006, -0.012, 0.016), r: v3(-0.02, 0.42, 0.22) },
      // the pull tugs the gun back toward the hand
      { t: 0.885 * emp, p: v3(0.005, -0.01, 0.026), r: v3(0.0, 0.45, 0.2) },
      { t: 0.897 * emp, p: v3(0.005, -0.01, 0.026), r: v3(0.0, 0.45, 0.2), ease: 'linear' },
      // the bolt slams home: a sharp jolt forward and up, then it settles
      { t: 0.908 * emp, p: v3(0.004, -0.004, 0.012), r: v3(0.05, 0.43, 0.17), ease: 'in' },
      { t: 0.93 * emp, p: v3(0.004, -0.008, 0.02), r: v3(0.0, 0.43, 0.19), ease: 'out' },
      { t: emp, p: v3(0, 0, 0), r: v3(0, 0, 0) },
    ],
    lhand: emptyLhand,
    parts: emptyParts,
    events: [
      { t: 0.02 * emp, name: 'start' },
      { t: 0.16 * emp, name: 'magout' },
      { t: 0.3 * emp, name: 'magdrop' },
      { t: 0.71 * emp, name: 'magin' },
      { t: 0.84 * emp, name: 'grab' },
      { t: 0.885 * emp, name: 'charge' },
      { t: 0.908 * emp, name: 'boltrelease' },
      { t: 0.995 * emp, name: 'end' },
    ],
  });

  /* ----------------------------------------------------------------- inspect */
  const insp = def.inspectTime ?? 3.0;
  const inspect = new Clip('inspect', insp, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.16 * insp, p: v3(-0.03, -0.012, 0.075), r: v3(0.1, -0.62, -0.34) },
      { t: 0.34 * insp, p: v3(-0.026, -0.006, 0.085), r: v3(-0.05, -0.78, -0.5) },
      { t: 0.52 * insp, p: v3(0.01, -0.02, 0.07), r: v3(0.22, 0.5, 0.9) },
      { t: 0.7 * insp, p: v3(0.012, -0.024, 0.055), r: v3(0.3, 0.62, 1.15) },
      { t: 0.86 * insp, p: v3(-0.006, -0.01, 0.03), r: v3(0.06, -0.18, 0.2) },
      { t: insp, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    lhand: [
      { t: 0, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' },
      { t: 0.3 * insp, p: v3(hgP[0] - 0.01, hgP[1] - 0.01, hgP[2] + 0.03), finger: wrapFinger, back: wrapBack, pose: 'clamp' },
      { t: 0.55 * insp, p: v3(hgP[0] + 0.01, hgP[1] - 0.02, hgP[2] - 0.02), finger: wrapFinger, back: wrapBack, pose: 'wrap' },
      { t: insp, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap', ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1 },
      { t: insp, mag: 0, magVisible: 1 },
    ],
    events: [{ t: 0.995 * insp, name: 'end' }],
  });

  /* -------------------------------------------------------------- draw/holster */
  const drawT = def.drawTime ?? 0.62;
  const draw = new Clip('draw', drawT, {
    weapon: [
      { t: 0, p: v3(0.05, -0.3, 0.14), r: v3(-0.85, 0.5, 0.55) },
      { t: 0.55 * drawT, p: v3(0.01, -0.03, 0.02), r: v3(-0.1, 0.06, 0.06), ease: 'out' },
      { t: 0.78 * drawT, p: v3(-0.004, 0.008, -0.006), r: v3(0.04, -0.02, -0.02) },
      { t: drawT, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    lhand: [
      { t: 0, p: v3(hgP[0] - 0.02, hgP[1] - 0.09, hgP[2] + 0.06), finger: wrapFinger, back: wrapBack, pose: 'open' },
      { t: 0.6 * drawT, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap', ease: 'out' },
      { t: drawT, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1 }],
    events: [{ t: 0.995 * drawT, name: 'end' }],
  });

  const holT = def.holsterTime ?? 0.4;
  const holster = new Clip('holster', holT, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.25 * holT, p: v3(0.004, 0.014, -0.01), r: v3(0.08, -0.04, -0.05) },
      { t: holT, p: v3(0.05, -0.32, 0.15), r: v3(-0.9, 0.55, 0.6), ease: 'out' },
    ],
    lhand: [
      { t: 0, p: hgP, finger: wrapFinger, back: wrapBack, pose: 'wrap' },
      { t: holT, p: v3(hgP[0] - 0.02, hgP[1] - 0.1, hgP[2] + 0.07), finger: wrapFinger, back: wrapBack, pose: 'open', ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1 }],
    events: [{ t: 0.995 * holT, name: 'end' }],
  });

  const clips = { reloadTac, reloadEmpty, inspect, draw, holster };
  if (def.revolver && nodes.breakPivot) return buildRevolverClips(nodes, def);
  if (def.maul) return buildMaulClips(nodes, def);
  if (def.blade) return buildBladeClips(nodes, def);
  if (def.thrown) return buildStarClips(nodes, def);
  if (def.dual) return buildTwinClips(nodes, def);
  if (def.gauntlet) return buildFistClips(nodes, def);
  if (nodes.boltHandlePivot && nodes.gripR) clips.cycle = buildBoltCycle(nodes);
  if (def.pump && nodes.pumpRest) {
    clips.cycle = buildPumpCycle(nodes, def);
    // a tube magazine: one shell per clip, the weapon system chains them
    clips.reloadTac = clips.reloadEmpty = buildShellLoad(nodes, def);
  }
  return clips;
}

/* ------------------------------------------------------------------ bolt */
/** Bolt geometry the viewmodel drives (lowpoly sniper): radians of lift, metres of draw. */
export const BOLT_LIFT = 1.05;
export const BOLT_DRAW = 0.075;
/** Seconds into the cycle clip at which the recorded bolt sound starts (event 'bolt'). */
export const BOLT_SOUND_AT = 0.12;

/**
 * Working the bolt after a shot: the shooting hand leaves the grip, takes the
 * knob, lifts, draws it back, drives it home and turns it down, and returns.
 * The beats sit on the recording's clacks (bolt sound starts at BOLT_SOUND_AT):
 * lift 0.03 s in, rear stop 0.36, front stop 0.60, lock 0.81.
 */
export function buildBoltCycle(nodes, o = {}) {
  const g = nodes.gripR;
  const pv = nodes.boltHandlePivot.pos;
  const T = 1.08;
  const S = BOLT_SOUND_AT;
  // The knob (pivot-local (0.046, -0.018)) for a lift and a draw.
  const knob = (lift, draw) => {
    const a = lift * BOLT_LIFT, c = Math.cos(a), s = Math.sin(a);
    return [pv[0] + 0.046 * c + 0.018 * s, pv[1] + 0.046 * s - 0.018 * c, pv[2] + draw * BOLT_DRAW];
  };
  // The wrist sits behind, right of and above the knob, fingers reaching forward and down to it.
  // The hand comes over from the right: wrist out to the side of the knob,
  // palm down, fingers reaching left and a little forward round the ball.
  const finger = o.finger ?? v3(-0.9, -0.2, -0.38);
  const back = o.back ?? v3(0.15, 0.97, -0.15);
  const off = o.off ?? [0.1, 0.015, 0.045];
  const wrist = (lift, draw) => {
    const k = knob(lift, draw);
    return v3(k[0] + off[0], k[1] + off[1], k[2] + off[2]);
  };
  const gf = g.finger ?? v3(0.05, -0.55, -0.833);
  const gb = g.back ?? v3(1, 0.03, 0.04);
  const rhand = [
    { t: 0, p: g.pos, finger: gf, back: gb, pose: 'grip' },
    { t: S - 0.01, p: wrist(0, 0), finger, back, pose: 'pinch', ease: 'out' },
    { t: S + 0.035, p: wrist(1, 0), finger, back, pose: 'pinch' },
    { t: S + 0.36, p: wrist(1, 1), finger, back, pose: 'pinch', ease: 'in' },
    { t: S + 0.6, p: wrist(1, 0), finger, back, pose: 'pinch', ease: 'in' },
    { t: S + 0.81, p: wrist(0, 0), finger, back, pose: 'pinch' },
    { t: T, p: g.pos, finger: gf, back: gb, pose: 'grip', ease: 'out' },
  ];
  const parts = [
    { t: 0, lift: 0, draw: 0 },
    { t: S, lift: 0, draw: 0 },
    { t: S + 0.035, lift: 1, draw: 0 },
    { t: S + 0.36, lift: 1, draw: 1, ease: 'in' },
    { t: S + 0.6, lift: 1, draw: 0, ease: 'in' },
    { t: S + 0.81, lift: 0, draw: 0 },
    { t: T, lift: 0, draw: 0 },
  ];
  // The gun comes forward, left and rolls over a little to bring the bolt to
  // the hand, and jolts on each stop.
  const hp = o.wp ?? [-0.01, 0.0, -0.03];
  const hr = o.wr ?? [0.05, 0.08, 0.25];
  const at = (dz, k = 1) => ({ p: v3(hp[0] * k, hp[1] * k, hp[2] * k + dz), r: v3(hr[0] * k, hr[1] * k, hr[2] * k) });
  const weapon = [
    { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
    { t: S, ...at(0) },
    { t: S + 0.36, ...at(0.008), ease: 'in' },
    { t: S + 0.39, ...at(0.003), ease: 'out' },
    { t: S + 0.6, ...at(-0.005), ease: 'in' },
    { t: S + 0.63, ...at(0), ease: 'out' },
    { t: S + 0.81, ...at(0, 1.05) },
    { t: T, p: v3(0, 0, 0), r: v3(0, 0, 0) },
  ];
  return new Clip('cycle', T, { weapon, rhand, parts, events: [{ t: S, name: 'bolt' }] });
}

/* ------------------------------------------------------------------ pump */
/** How far the forend slides back (m, toward +z) when the action is worked. */
export const PUMP_TRAVEL = 0.075;

/**
 * Working the pump after a shot: the support hand drags the forend back to
 * its stop and drives it home. Beats: 'pumpback' as the stroke starts (the
 * recording's clack lands at the rear stop), 'pumpfwd' on the way home.
 */
export function buildPumpCycle(nodes, def) {
  const g = nodes.gripL;
  const T = def.pumpTime ?? 0.46;
  const hand = (pull) => ({ p: v3(g.pos[0], g.pos[1], g.pos[2] + PUMP_TRAVEL * pull), finger: g.finger ?? v3(0.82, 0.5, -0.28), back: g.back ?? v3(-0.5, 0.32, -0.8), pose: 'wrap' });
  const back = 0.42 * T, home = 0.78 * T;
  return new Clip('cycle', T, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: back, p: v3(0.004, -0.008, 0.012), r: v3(0.05, 0.03, 0.09), ease: 'in' },
      { t: back + 0.03, p: v3(0.003, -0.006, 0.006), r: v3(0.04, 0.025, 0.08), ease: 'out' },
      { t: home, p: v3(0.002, -0.004, -0.008), r: v3(0.02, 0.015, 0.05), ease: 'in' },
      { t: home + 0.03, p: v3(0.001, -0.002, -0.002), r: v3(0.01, 0.01, 0.03), ease: 'out' },
      { t: T, p: v3(0, 0, 0), r: v3(0, 0, 0) },
    ],
    lhand: [
      { t: 0, ...hand(0) },
      { t: back, ...hand(1), ease: 'in' },
      { t: home, ...hand(0), ease: 'in' },
      { t: T, ...hand(0) },
    ],
    parts: [
      { t: 0, pump: 0, mag: 0, magVisible: 1 },
      { t: back, pump: 1, mag: 0, magVisible: 1, ease: 'in' },
      { t: home, pump: 0, mag: 0, magVisible: 1, ease: 'in' },
      { t: T, pump: 0, mag: 0, magVisible: 1 },
    ],
    events: [
      { t: 0.01, name: 'pumpback' },
      { t: back + 0.02, name: 'pumpfwd' },
      { t: 0.995 * T, name: 'end' },
    ],
  });
}

/**
 * One shell into the tube: the gun rolls to show the loading port, the
 * support hand leaves the forend, takes a shell from the belt, thumbs it in
 * under the receiver ('magin'), and is back on the forend. The weapon system
 * plays it again until the tube is full or the trigger is pulled.
 */
export function buildShellLoad(nodes, def) {
  const g = nodes.gripL;
  const seat = nodes.magSeat.pos;
  const T = def.shellTime ?? 0.5;
  const wf = g.finger ?? v3(0.82, 0.5, -0.28), wb = g.back ?? v3(-0.5, 0.32, -0.8);
  const pf = v3(0.1, 0.72, -0.68), pb = v3(-0.86, 0.34, -0.38);
  const belt = v3(seat[0] + 0.1, seat[1] - 0.16, seat[2] + 0.12);
  const below = v3(seat[0] + 0.01, seat[1] - 0.075, seat[2] + 0.01);
  const port = v3(seat[0], seat[1] - 0.045, seat[2] - 0.005);
  const roll = { p: v3(0.012, -0.02, 0.02), r: v3(-0.1, 0.18, 0.5) };
  return new Clip('reloadTac', T, {
    weapon: [
      { t: 0, p: v3(0, 0, 0), r: v3(0, 0, 0) },
      { t: 0.22 * T, ...roll },
      { t: 0.62 * T, p: v3(0.012, -0.016, 0.018), r: v3(-0.08, 0.17, 0.47) },
      { t: 0.7 * T, ...roll, ease: 'back' },
      { t: T, p: v3(0, 0, 0), r: v3(0, 0, 0), ease: 'out' },
    ],
    lhand: [
      { t: 0, p: g.pos, finger: wf, back: wb, pose: 'wrap' },
      { t: 0.24 * T, p: belt, finger: pf, back: pb, pose: 'pinch', ease: 'out' },
      { t: 0.46 * T, p: below, finger: pf, back: pb, pose: 'pinch' },
      { t: 0.62 * T, p: port, finger: pf, back: pb, pose: 'pinch', ease: 'in' },
      { t: 0.7 * T, p: below, finger: pf, back: pb, pose: 'open' },
      { t: T, p: g.pos, finger: wf, back: wb, pose: 'wrap', ease: 'out' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1 },
      { t: 0.22 * T, mag: 0, magVisible: 1 },
      { t: 0.26 * T, mag: 1, magVisible: 1 },
      { t: 0.6 * T, mag: 1, magVisible: 1 },
      { t: 0.64 * T, mag: 0, magVisible: 1 },
      { t: T, mag: 0, magVisible: 1 },
    ],
    events: [
      { t: 0.02, name: 'start' },
      { t: 0.62 * T, name: 'magin' },
      { t: 0.995 * T, name: 'end' },
    ],
  });
}
