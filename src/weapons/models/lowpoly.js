/**
 * Low-poly weapons for the tablet (lite) build.
 *
 * Each gun is drawn as a handful of SIDE PROFILES extruded to their width —
 * receiver, magwell, grip, stock, slide — plus a few lathed/octagonal parts
 * (barrel, handguard, optic). Profiles carry the silhouette, which is what makes
 * a gun read as a gun at a glance, for ~1-2 k triangles instead of 17-54 k.
 *
 * The RIG CONTRACT is taken verbatim from the detailed model: `nodes` (hand
 * grips, muzzle, sight, mag seat, bolt travel...) are copied, and every moving
 * part is rebuilt inside the detailed part's own bounds in its own local frame,
 * so reloads, recoil and hand placement are unchanged.
 *
 * Coordinates (weapon-local metres): +Y up, -Z toward the muzzle, +X to the
 * ejection side. Profiles below are listed as [z, y].
 *
 * Materials: lp_body (charcoal), lp_accent (per-weapon colour), lp_metal,
 * lp_dark (ports, slots, magazines), lp_grip (rubber).
 */
import * as THREE from 'three';
import { Assembly, box, extrude, rodZ, latheZ } from '../geometry.js';
import { buildRifle } from './rifle.js';
import { buildSmg } from './smg.js';
import { buildPistol } from './pistol.js';
import { bowBody, bowParts, NOCK_X, NOCK_Y, TIP, ARROW_LEN } from '../bow.js';
import { maulPart, bladeBody, speck as handSpeck } from './maul-model.js';
import { hasSculpted, sculptedPart, sculptedParts, sculptedNodes, withShadeUv } from './sculpted.js';

// Shotgun and sniper have no detailed model: they ride the rifle's rig (grip,
// mag seat, hand targets, bolt travel) with their own muzzle position.
const DETAILED = { rifle: buildRifle, smg: buildSmg, pistol: buildPistol, shotgun: buildRifle, sniper: buildRifle, lmg: buildRifle, kick: buildRifle, rail: buildRifle, beam: buildRifle, star: buildPistol, hook: buildPistol, twin: buildPistol, fist: buildPistol, bow: buildPistol, rocket: buildRifle, maul: buildPistol, blade: buildPistol };
/** Muzzle crown z for the guns that override the rifle's. */
export const MUZZLE_Z = { shotgun: -0.56, sniper: -0.74, lmg: -0.62, kick: -0.43, rail: -0.66, beam: -0.53, hook: -0.172, rocket: -0.45 };

/** Extrude a [z, y] side profile to `width` along X, centred on x = cx. */
function side(points, width, cx = 0, bevel = 0.0012) {
  const g = extrude(points.map(([z, y]) => [-z, y]), width, { bevel, curveSegments: 1 });
  g.rotateY(Math.PI / 2); // shape X -> world -Z, extrusion Z -> world X
  g.translate(cx, 0, 0);
  return g;
}

/** Hollow tube along Z, centred on z = 0: optic bodies and lens rings must not block ADS. */
function tubeZ(rIn, rOut, len, seg = 12) {
  const z0 = -len / 2;
  const z1 = len / 2;
  return latheZ([[z0, rIn], [z0, rOut], [z1, rOut], [z1, rIn], [z0, rIn]], seg);
}

/** Red-dot reticle: a tiny unlit sphere sitting on the sight axis. */
function reticle(a, x, y, z) {
  a.add(new THREE.SphereGeometry(0.0009, 8, 6), 'lp_reticle', { x, y, z });
}

/** Octagonal prism along Z (handguards). */
function octZ(r, len) {
  const g = new THREE.CylinderGeometry(r, r, len, 8, 1, false);
  g.rotateY(Math.PI / 8); // flat top
  g.rotateX(Math.PI / 2);
  return g;
}

function boundsOf(asm) {
  const b = new THREE.Box3();
  const map = asm.build();
  for (const g of map.values()) {
    g.computeBoundingBox();
    b.union(g.boundingBox);
    g.dispose();
  }
  return b;
}

/** A moving part rebuilt as a chamfered block filling its detailed bounds. */
function blockPart(name, b, mat, inset = 0.0005) {
  const a = new Assembly(name);
  const sx = b.max.x - b.min.x - inset * 2;
  const sy = b.max.y - b.min.y - inset * 2;
  const sz = b.max.z - b.min.z - inset * 2;
  a.add(box(Math.max(sx, 0.002), Math.max(sy, 0.002), Math.max(sz, 0.002), 0.0015), mat, {
    x: (b.min.x + b.max.x) / 2,
    y: (b.min.y + b.max.y) / 2,
    z: (b.min.z + b.max.z) / 2,
  });
  return a;
}

/** Curved box magazine: a straight upper and a forward-swept lower, inside bounds. */
function magazinePart(name, b) {
  const a = new Assembly(name);
  const w = b.max.x - b.min.x - 0.002;
  const top = b.max.y - 0.001;
  const bottom = b.min.y + 0.001;
  const z0 = b.min.z + 0.001;
  const z1 = b.max.z - 0.001;
  const depth = z1 - z0;
  const mid = top - (top - bottom) * 0.55;
  const sweep = Math.min(0.02, depth * 0.25);
  // profile: rear edge straight then swept forward toward the base
  a.add(
    side(
      [
        [z1, top],
        [z1, mid],
        [z1 - sweep, bottom + 0.012],
        [z1 - sweep, bottom],
        [z0, bottom],
        [z0, mid],
        [z0 + 0.002, top],
      ],
      w,
      (b.min.x + b.max.x) / 2,
      0.0015
    ),
    'lp_dark'
  );
  // base plate in the accent colour
  a.add(box(w + 0.001, 0.008, depth - sweep, 0.0015), 'lp_accent', {
    x: (b.min.x + b.max.x) / 2,
    y: bottom + 0.004,
    z: (z0 + z1 - sweep) / 2,
  });
  return a;
}

/* ------------------------------------------------------------------------ */
/*  bodies                                                                  */
/* ------------------------------------------------------------------------ */

function rifleBody() {
  const a = new Assembly('lp-rifle-body');
  const bore = 0.075;
  // upper receiver with the flat-top rail deck
  a.add(side([[0.055, 0.058], [0.055, 0.097], [0.047, 0.1036], [-0.143, 0.1036], [-0.143, 0.06], [-0.05, 0.057]], 0.03), 'lp_body');
  // lower receiver: magwell, trigger well
  a.add(
    side(
      [[0.05, 0.058], [0.05, 0.036], [0.032, 0.03], [-0.018, 0.03], [-0.024, 0.008], [-0.124, 0.008], [-0.128, 0.04], [-0.133, 0.058]],
      0.028
    ),
    'lp_body'
  );
  // trigger guard
  a.add(box(0.012, 0.004, 0.062, 0.001), 'lp_body', { y: 0.012, z: 0.012 });
  a.add(box(0.012, 0.02, 0.004, 0.001), 'lp_body', { y: 0.02, z: -0.017 });
  // ejection port and forward assist
  a.add(box(0.002, 0.013, 0.034, 0), 'lp_dark', { x: 0.0152, y: 0.079, z: -0.052 });
  a.add(rodZ(0.007, 0.007, 0.022, 8), 'lp_metal', { x: 0.017, y: 0.084, z: 0.005, ry: 0.35 });
  // rail running the whole top, with cross slots
  a.add(box(0.022, 0.008, 0.44, 0.001), 'lp_metal', { y: 0.1036, z: -0.165 });
  for (let i = 0; i < 20; i++) a.add(box(0.0235, 0.0025, 0.0035, 0), 'lp_dark', { y: 0.1065, z: 0.045 - i * 0.021 });
  // pistol grip (raked) in rubber
  a.add(side([[0.052, 0.03], [0.088, 0.034], [0.12, -0.064], [0.113, -0.074], [0.082, -0.074], [0.05, 0.004]], 0.026), 'lp_grip');
  // buffer tube + stock + butt pad
  a.add(rodZ(0.0155, 0.0155, 0.13, 10), 'lp_metal', { y: bore, z: 0.12 });
  a.add(side([[0.145, 0.096], [0.236, 0.104], [0.236, 0.012], [0.222, 0.006], [0.18, 0.04], [0.145, 0.052]], 0.036), 'lp_accent');
  a.add(box(0.038, 0.098, 0.014, 0.003), 'lp_grip', { y: 0.056, z: 0.243 });
  // handguard (accent colour) with side slots
  a.add(octZ(0.0215, 0.24), 'lp_accent', { y: bore, z: -0.265 });
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) a.add(box(0.002, 0.008, 0.032, 0), 'lp_dark', { x: sx * 0.0205, y: bore, z: -0.19 - i * 0.05 });
  }
  // barrel, gas block / front sight, muzzle brake with ports
  a.add(rodZ(0.0075, 0.0075, 0.095, 10), 'lp_metal', { y: bore, z: -0.432 });
  a.add(box(0.016, 0.024, 0.014, 0.002), 'lp_body', { y: 0.088, z: -0.392 });
  a.add(box(0.004, 0.016, 0.006, 0.001), 'lp_body', { y: 0.108, z: -0.392 });
  a.add(rodZ(0.011, 0.011, 0.035, 8), 'lp_dark', { y: bore, z: -0.4845 });
  for (const sx of [-1, 1]) a.add(box(0.002, 0.006, 0.02, 0), 'lp_metal', { x: sx * 0.0105, y: bore, z: -0.486 });
  // rear sight
  a.add(box(0.016, 0.014, 0.012, 0.0015), 'lp_body', { y: 0.114, z: 0.04 });
  // red-dot optic on a cantilever mount (hollow-looking tube, sight centre y .142)
  a.add(box(0.016, 0.028, 0.03, 0.002), 'lp_body', { y: 0.113, z: 0.0 });
  // Thin wall and no rear ring: the eye sits right behind the tube in ADS.
  a.add(tubeZ(0.0158, 0.0172, 0.07), 'lp_body', { y: 0.142, z: -0.008 });
  a.add(tubeZ(0.0158, 0.0188, 0.008), 'lp_accent', { y: 0.142, z: -0.04 });
  reticle(a, 0, 0.142, -0.04);
  return a;
}

function smgBody() {
  const a = new Assembly('lp-smg-body');
  const bore = 0.068;
  // tubular upper receiver
  a.add(side([[0.045, 0.05], [0.045, 0.086], [0.038, 0.09], [-0.172, 0.09], [-0.172, 0.05]], 0.028), 'lp_body');
  // lower with magwell and trigger well
  a.add(
    side([[0.04, 0.05], [0.04, 0.03], [0.004, 0.024], [-0.026, 0.024], [-0.03, 0.004], [-0.098, 0.004], [-0.104, 0.03], [-0.12, 0.05]], 0.026),
    'lp_body'
  );
  a.add(box(0.011, 0.004, 0.05, 0.001), 'lp_body', { y: 0.008, z: 0.014 });
  a.add(box(0.002, 0.012, 0.026, 0), 'lp_dark', { x: 0.0142, y: 0.07, z: -0.042 });
  // charging tube on the left
  a.add(rodZ(0.006, 0.006, 0.12, 8), 'lp_metal', { x: -0.016, y: 0.077, z: -0.1 });
  // rail
  a.add(box(0.02, 0.007, 0.21, 0.001), 'lp_metal', { y: 0.0925, z: -0.065 });
  for (let i = 0; i < 10; i++) a.add(box(0.0215, 0.0022, 0.0032, 0), 'lp_dark', { y: 0.0955, z: 0.03 - i * 0.02 });
  // grip
  a.add(side([[0.03, 0.02], [0.06, 0.026], [0.088, -0.066], [0.082, -0.073], [0.058, -0.073], [0.028, 0.0]], 0.025), 'lp_grip');
  // handguard + vertical foregrip
  a.add(octZ(0.0185, 0.12), 'lp_accent', { y: bore, z: -0.232 });
  for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) a.add(box(0.002, 0.007, 0.03, 0), 'lp_dark', { x: sx * 0.0177, y: bore, z: -0.205 - i * 0.05 });
  a.add(side([[-0.19, 0.052], [-0.222, 0.052], [-0.226, -0.03], [-0.214, -0.036], [-0.198, -0.036], [-0.19, -0.03]], 0.022), 'lp_grip');
  // flash hider
  a.add(rodZ(0.01, 0.01, 0.05, 8), 'lp_dark', { y: bore, z: -0.317 });
  // skeleton folding stock: two struts and a butt plate
  a.add(rodZ(0.0055, 0.0055, 0.17, 6), 'lp_metal', { y: 0.08, z: 0.13 });
  a.add(rodZ(0.0055, 0.0055, 0.17, 6), 'lp_metal', { y: 0.032, z: 0.13 });
  a.add(box(0.032, 0.1, 0.014, 0.003), 'lp_accent', { y: 0.052, z: 0.222 });
  // compact red dot (sight centre y .123)
  a.add(box(0.028, 0.012, 0.04, 0.002), 'lp_body', { y: 0.1, z: 0.007 });
  a.add(tubeZ(0.0128, 0.0142, 0.045), 'lp_body', { y: 0.123, z: 0.005 });
  a.add(tubeZ(0.0128, 0.0162, 0.006), 'lp_accent', { y: 0.123, z: -0.018 });
  reticle(a, 0, 0.123, -0.018);
  return a;
}

function pistolBody() {
  const a = new Assembly('lp-pistol-frame');
  // dust cover / frame rail under the slide
  a.add(side([[0.055, 0.016], [0.055, 0.024], [-0.125, 0.024], [-0.125, 0.012], [-0.035, 0.008], [-0.026, -0.004], [0.022, -0.004]], 0.022), 'lp_body');
  // trigger guard (squared, as on a polymer pistol)
  a.add(box(0.011, 0.004, 0.05, 0.001), 'lp_body', { y: -0.03, z: -0.008 });
  a.add(box(0.011, 0.03, 0.005, 0.001), 'lp_body', { y: -0.016, z: -0.034 });
  // grip with 18-degree rake, in rubber with an accent backstrap
  a.add(side([[0.018, 0.006], [0.058, 0.014], [0.086, -0.088], [0.078, -0.094], [0.046, -0.094], [0.014, -0.004]], 0.028), 'lp_grip');
  a.add(side([[0.058, 0.014], [0.066, 0.016], [0.092, -0.086], [0.086, -0.09]], 0.026), 'lp_accent');
  return a;
}

/** Pistol slide, authored in the slide's own frame (origin = bore at slide rest). */
function pistolSlide(b) {
  const a = new Assembly('lp-pistol-slide');
  const top = 0.014;
  a.add(side([[0.05, -0.01], [0.05, top - 0.004], [0.044, top], [-0.124, top], [-0.13, top - 0.006], [-0.13, -0.01]], 0.024), 'lp_metal');
  // rear serrations
  for (let i = 0; i < 6; i++) {
    for (const sx of [-1, 1]) a.add(box(0.0016, 0.016, 0.0022, 0), 'lp_dark', { x: sx * 0.0121, y: 0.002, z: 0.04 - i * 0.005 });
  }
  // ejection port, muzzle face, front sight
  a.add(box(0.0016, 0.01, 0.03, 0), 'lp_dark', { x: 0.0121, y: 0.004, z: -0.005 });
  a.add(rodZ(0.0055, 0.0055, 0.003, 8), 'lp_dark', { y: 0.0, z: -0.1305 });
  a.add(box(0.004, 0.006, 0.006, 0.001), 'lp_dark', { y: top + 0.003, z: -0.115 });
  // slide-mounted mini reflex, window centred on the sight node (local y .026)
  const oz = 0.02;
  a.add(box(0.022, 0.006, 0.034, 0.0015), 'lp_body', { y: top + 0.003, z: oz });
  a.add(box(0.003, 0.02, 0.03, 0.001), 'lp_body', { x: -0.0095, y: 0.026, z: oz });
  a.add(box(0.003, 0.02, 0.03, 0.001), 'lp_body', { x: 0.0095, y: 0.026, z: oz });
  a.add(box(0.022, 0.003, 0.03, 0.001), 'lp_accent', { y: Math.min(b.max.y, 0.04) - 0.002, z: oz });
  reticle(a, 0, 0.026, oz - 0.014);
  return a;
}


/** Rifle-rig lower half shared by the shotgun and sniper: lower receiver, guard, grip. */
function rigLower(a) {
  a.add(
    side(
      [[0.05, 0.058], [0.05, 0.036], [0.032, 0.03], [-0.018, 0.03], [-0.024, 0.008], [-0.124, 0.008], [-0.128, 0.04], [-0.133, 0.058]],
      0.03
    ),
    'lp_body'
  );
  a.add(box(0.012, 0.004, 0.062, 0.001), 'lp_body', { y: 0.012, z: 0.012 });
  a.add(box(0.012, 0.02, 0.004, 0.001), 'lp_body', { y: 0.02, z: -0.017 });
  a.add(side([[0.052, 0.03], [0.088, 0.034], [0.12, -0.064], [0.113, -0.074], [0.082, -0.074], [0.05, 0.004]], 0.026), 'lp_grip');
}

function shotgunBody() {
  const a = new Assembly('lp-shotgun-body');
  const bore = 0.075;
  rigLower(a);
  // slab-sided receiver, taller than the rifle's
  a.add(side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.108], [-0.16, 0.108], [-0.17, 0.098], [-0.17, 0.056]], 0.036), 'lp_body');
  a.add(box(0.002, 0.018, 0.05, 0), 'lp_dark', { x: 0.0185, y: 0.08, z: -0.06 }); // ejection port
  // heavy barrel over a magazine tube, joined by a barrel band
  a.add(rodZ(0.0118, 0.0118, 0.4, 12), 'lp_metal', { y: 0.088, z: -0.36 });
  a.add(rodZ(0.0125, 0.0125, 0.3, 10), 'lp_dark', { y: 0.058, z: -0.31 });
  a.add(box(0.03, 0.05, 0.016, 0.003), 'lp_body', { y: 0.073, z: -0.47 });
  // (the ribbed pump forend is a moving part: shotgunPump)
  // loading port under the receiver, shell lifter showing
  a.add(box(0.022, 0.003, 0.06, 0), 'lp_dark', { y: 0.054, z: -0.05 });
  // muzzle: a short choke with a bead
  a.add(rodZ(0.0135, 0.0135, 0.028, 12), 'lp_dark', { y: 0.088, z: -0.546 });
  a.add(new THREE.SphereGeometry(0.003, 8, 6), 'lp_accent', { y: 0.103, z: -0.54 });
  // vent rib along the barrel top
  a.add(box(0.008, 0.004, 0.36, 0.001), 'lp_metal', { y: 0.1015, z: -0.36 });
  // solid stock with a thick recoil pad
  a.add(side([[0.05, 0.1], [0.236, 0.106], [0.236, 0.004], [0.2, 0.004], [0.13, 0.042], [0.05, 0.04]], 0.038), 'lp_accent');
  a.add(box(0.04, 0.104, 0.018, 0.004), 'lp_grip', { y: 0.055, z: 0.243 });
  // compact red dot on a riser (sight centre y .142)
  a.add(box(0.018, 0.026, 0.032, 0.002), 'lp_body', { y: 0.12, z: 0.0 });
  a.add(tubeZ(0.0145, 0.016, 0.04), 'lp_body', { y: 0.142, z: -0.004 });
  a.add(tubeZ(0.0145, 0.0175, 0.006), 'lp_accent', { y: 0.142, z: -0.024 });
  reticle(a, 0, 0.142, -0.024);
  return a;
}

/** Rest position of the pump forend (its centre); it slides PUMP_TRAVEL toward +z. */
export const SHOTGUN_PUMP_REST = [0, 0.075, -0.27];
/** Pump forend: a ribbed octagonal sleeve round the magazine tube, centred on its rest node. */
function shotgunPump() {
  const a = new Assembly('lp-shotgun-pump');
  a.add(octZ(0.0215, 0.17), 'lp_accent', {});
  for (let i = 0; i < 6; i++) a.add(box(0.046, 0.004, 0.006, 0), 'lp_dark', { y: -0.021, z: 0.07 - i * 0.026 });
  a.add(box(0.008, 0.006, 0.12, 0.001), 'lp_dark', { x: 0.018, y: 0.004, z: -0.01 }); // action bar
  return a;
}
/** A 12-gauge shell (red hull, brass head), hanging down from its top like a magazine. */
function shotgunShell() {
  const a = new Assembly('lp-shotgun-shell');
  const hull = rodZ(0.0105, 0.0105, 0.055, 10).rotateX(Math.PI / 2);
  a.add(hull, 'lp_accent', { y: -0.0275 });
  const head = rodZ(0.0115, 0.0115, 0.014, 10).rotateX(Math.PI / 2);
  a.add(head, 'lp_metal', { y: -0.062 });
  return a;
}

function sniperBody() {
  const a = new Assembly('lp-sniper-body');
  const bore = 0.075;
  rigLower(a);
  // round bolt-action receiver
  a.add(rodZ(0.019, 0.019, 0.2, 12), 'lp_metal', { y: bore + 0.004, z: -0.05 });
  // (the bolt handle is a moving part: sniperBoltHandle)
  // chassis: long forend in the accent colour, slotted
  a.add(side([[-0.15, 0.09], [-0.48, 0.09], [-0.5, 0.075], [-0.48, 0.05], [-0.15, 0.048]], 0.044), 'lp_accent');
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) a.add(box(0.002, 0.012, 0.05, 0), 'lp_dark', { x: sx * 0.0222, y: 0.07, z: -0.2 - i * 0.075 });
  // fluted heavy barrel and a brake
  a.add(rodZ(0.0105, 0.0085, 0.25, 10), 'lp_metal', { y: bore, z: -0.6 });
  a.add(box(0.022, 0.03, 0.05, 0.003), 'lp_dark', { y: bore, z: -0.71 });
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) a.add(box(0.002, 0.016, 0.008, 0), 'lp_metal', { x: sx * 0.0115, y: bore, z: -0.695 - i * 0.014 });
  // adjustable stock: thumbhole profile with a cheek riser
  a.add(side([[0.05, 0.1], [0.236, 0.104], [0.236, 0.01], [0.215, 0.004], [0.16, 0.03], [0.13, 0.06], [0.1, 0.06], [0.05, 0.04]], 0.036), 'lp_accent');
  a.add(box(0.028, 0.012, 0.09, 0.003), 'lp_body', { y: 0.11, z: 0.17 });
  a.add(box(0.04, 0.1, 0.016, 0.004), 'lp_grip', { y: 0.055, z: 0.243 });
  // scope: rings, tube, turrets, objective and ocular bells (hollow, sight y .142)
  for (const z of [-0.075, 0.01]) a.add(box(0.012, 0.03, 0.016, 0.002), 'lp_body', { y: 0.116, z });
  a.add(tubeZ(0.0148, 0.0165, 0.16), 'lp_body', { y: 0.142, z: -0.03 });
  a.add(tubeZ(0.022, 0.025, 0.06), 'lp_body', { y: 0.142, z: -0.135 });
  a.add(tubeZ(0.016, 0.0195, 0.04), 'lp_body', { y: 0.142, z: 0.065 });
  a.add(tubeZ(0.022, 0.0258, 0.008), 'lp_accent', { y: 0.142, z: -0.168 });
  a.add(rodZ(0.008, 0.008, 0.016, 10).rotateX(Math.PI / 2), 'lp_metal', { y: 0.166, z: -0.03 });
  a.add(rodZ(0.008, 0.008, 0.016, 10).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), 'lp_metal', { x: 0.024, y: 0.142, z: -0.03 });
  return a;
}

/** LMG on the rifle rig: long boxy receiver with a feed cover, ventilated heat shroud, folded bipod, skeleton stock. */
function lmgBody() {
  const a = new Assembly('lp-lmg-body');
  const bore = 0.075;
  rigLower(a);
  a.add(side([[0.055, 0.056], [0.055, 0.098], [0.046, 0.104], [-0.2, 0.104], [-0.21, 0.094], [-0.21, 0.056]], 0.04), 'lp_body');
  a.add(side([[0.03, 0.104], [-0.19, 0.104], [-0.19, 0.11], [0.02, 0.11]], 0.036), 'lp_accent'); // feed cover
  a.add(box(0.002, 0.016, 0.05, 0), 'lp_dark', { x: 0.0205, y: 0.08, z: -0.07 });
  a.add(octZ(0.024, 0.3), 'lp_accent', { y: bore, z: -0.36 }); // heat shroud
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) a.add(box(0.002, 0.01, 0.026, 0), 'lp_dark', { x: sx * 0.0225, y: bore, z: -0.25 - i * 0.042 });
  a.add(rodZ(0.0095, 0.0095, 0.12, 12), 'lp_metal', { y: bore, z: -0.55 });
  a.add(rodZ(0.0125, 0.0125, 0.05, 8), 'lp_dark', { y: bore, z: -0.6 });
  for (const sx of [-1, 1]) a.add(box(0.006, 0.006, 0.17, 0.001), 'lp_metal', { x: sx * 0.012, y: 0.044, z: -0.42 }); // folded bipod legs
  a.add(box(0.034, 0.012, 0.02, 0.002), 'lp_body', { y: 0.05, z: -0.5 });
  a.add(side([[0.05, 0.1], [0.24, 0.104], [0.24, 0.008], [0.21, 0.008], [0.21, 0.08], [0.09, 0.08], [0.05, 0.04]], 0.03), 'lp_body');
  a.add(box(0.04, 0.1, 0.016, 0.004), 'lp_grip', { y: 0.055, z: 0.246 });
  a.add(box(0.018, 0.022, 0.032, 0.002), 'lp_body', { y: 0.12, z: 0.0 });
  a.add(tubeZ(0.0145, 0.016, 0.04), 'lp_body', { y: 0.142, z: -0.004 });
  a.add(tubeZ(0.0145, 0.0175, 0.006), 'lp_accent', { y: 0.142, z: -0.024 });
  reticle(a, 0, 0.142, -0.024);
  return a;
}
/** Kick shotgun: stubby twin barrels in a vented block, flared muzzle, compact stock. */
function kickBody() {
  const a = new Assembly('lp-kick-body');
  const bore = 0.075;
  rigLower(a);
  a.add(side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.108], [-0.15, 0.108], [-0.16, 0.098], [-0.16, 0.056]], 0.046), 'lp_body');
  for (const sx of [-1, 1]) a.add(rodZ(0.0115, 0.0115, 0.27, 12), 'lp_metal', { x: sx * 0.0125, y: bore, z: -0.29 });
  a.add(box(0.054, 0.05, 0.2, 0.004), 'lp_accent', { y: bore, z: -0.25 });
  for (let i = 0; i < 4; i++) a.add(box(0.058, 0.006, 0.014, 0.001), 'lp_dark', { y: bore + 0.018, z: -0.19 - i * 0.032 });
  a.add(box(0.064, 0.058, 0.03, 0.005), 'lp_dark', { y: bore, z: -0.41 });
  a.add(side([[0.05, 0.1], [0.2, 0.1], [0.2, 0.02], [0.17, 0.02], [0.1, 0.05], [0.05, 0.044]], 0.034), 'lp_accent');
  a.add(box(0.038, 0.086, 0.016, 0.004), 'lp_grip', { y: 0.06, z: 0.206 });
  a.add(box(0.018, 0.022, 0.032, 0.002), 'lp_body', { y: 0.12, z: 0.0 });
  a.add(tubeZ(0.0145, 0.016, 0.04), 'lp_body', { y: 0.142, z: -0.004 });
  a.add(tubeZ(0.0145, 0.0175, 0.006), 'lp_accent', { y: 0.142, z: -0.024 });
  reticle(a, 0, 0.142, -0.024);
  return a;
}
/** Railgun: two flat rails over and under the bore with glowing coils between them. */
function railBody() {
  const a = new Assembly('lp-rail-body');
  const bore = 0.075;
  rigLower(a);
  a.add(side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.106], [-0.17, 0.106], [-0.18, 0.096], [-0.18, 0.05]], 0.044), 'lp_body');
  for (const dy of [-1, 1]) a.add(box(0.03, 0.01, 0.48, 0.002), 'lp_metal', { y: bore + dy * 0.022, z: -0.42 });
  for (let i = 0; i < 6; i++) a.add(box(0.034, 0.034, 0.012, 0.002), 'lp_glow', { y: bore, z: -0.22 - i * 0.07 });
  a.add(box(0.05, 0.06, 0.04, 0.004), 'lp_accent', { y: bore, z: -0.19 });
  a.add(box(0.04, 0.06, 0.012, 0.003), 'lp_accent', { y: bore, z: -0.655 });
  a.add(side([[0.05, 0.1], [0.22, 0.104], [0.22, 0.012], [0.19, 0.012], [0.12, 0.05], [0.05, 0.044]], 0.034), 'lp_accent');
  a.add(box(0.038, 0.094, 0.016, 0.004), 'lp_grip', { y: 0.058, z: 0.228 });
  a.add(box(0.018, 0.022, 0.032, 0.002), 'lp_body', { y: 0.12, z: 0.0 });
  a.add(tubeZ(0.0145, 0.016, 0.04), 'lp_body', { y: 0.142, z: -0.004 });
  a.add(tubeZ(0.0145, 0.0175, 0.006), 'lp_accent', { y: 0.142, z: -0.024 });
  reticle(a, 0, 0.142, -0.024);
  return a;
}
/**
 * SCRAPPER: a stubby bomb launcher. A wide short barrel with a flared mouth,
 * a big six-chamber drum at its back (orange bands, a cyan cap), a pipe and
 * strap down the side, a stubby foregrip and a ring sight on top.
 */
export const ROCKET_BORE = 0.1;
function rocketBody() {
  const a = new Assembly('lp-rocket-body');
  const y = ROCKET_BORE;
  rigLower(a);
  a.add(side([[0.07, 0.05], [0.07, 0.08], [-0.02, 0.08], [-0.02, 0.05]], 0.05), 'lp_body'); // receiver block
  a.add(tubeZ(0.031, 0.04, 0.3, 14), 'lp_body', { y, z: -0.27 }); // the barrel
  a.add(latheZ([[-0.39, 0.04], [-0.42, 0.047], [-0.44, 0.053], [-0.44, 0.031], [-0.39, 0.031]], 14), 'lp_accent', { y }); // flared mouth
  a.add(tubeZ(0.04, 0.044, 0.014, 14), 'lp_dark', { y, z: -0.2 });
  a.add(tubeZ(0.04, 0.044, 0.014, 14), 'lp_dark', { y, z: -0.32 });
  // the drum: six chambers round the barrel's back
  const dz = -0.07;
  a.add(tubeZ(0.0, 0.066, 0.12, 12), 'lp_metal', { y: y - 0.012, z: dz });
  a.add(tubeZ(0.066, 0.071, 0.02, 12), 'lp_accent', { y: y - 0.012, z: dz - 0.045 });
  a.add(tubeZ(0.066, 0.071, 0.02, 12), 'lp_accent', { y: y - 0.012, z: dz + 0.045 });
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2 + Math.PI / 6;
    a.add(tubeZ(0.0, 0.017, 0.006, 8), 'lp_dark', { x: Math.cos(t) * 0.042, y: y - 0.012 + Math.sin(t) * 0.042, z: dz - 0.061 });
  }
  a.add(tubeZ(0.0, 0.02, 0.012, 10), 'lp_glow', { y: y - 0.012, z: dz + 0.064 }); // cap
  // pipe and strap down the right side
  a.add(tubeZ(0.0, 0.009, 0.26, 8), 'lp_dark', { x: 0.048, y: y - 0.02, z: -0.24 });
  a.add(box(0.012, 0.03, 0.02, 0.002), 'lp_accent', { x: 0.044, y: y - 0.01, z: -0.3 });
  // foregrip
  a.add(box(0.032, 0.055, 0.045, 0.004), 'lp_dark', { y: 0.042, z: -0.25 });
  a.add(box(0.036, 0.012, 0.05, 0.002), 'lp_accent', { y: 0.016, z: -0.25 });
  // ring sight on the barrel
  a.add(box(0.016, 0.02, 0.03, 0.002), 'lp_body', { y: y + 0.048, z: -0.14 });
  a.add(tubeZ(0.0145, 0.018, 0.008, 12), 'lp_accent', { y: y + 0.072, z: -0.14 });
  reticle(a, 0, y + 0.072, -0.14);
  return a;
}
/** Grapple revolver rig: the break-top hinge (front of the frame, under the cylinder) and the hammer pivot. */
export const HOOK_HINGE = [0, 0.0, -0.04];
export const HOOK_HAMMER = [0, 0.03, 0.05];
/**
 * Grapple revolver, the fixed half of a break-top: the lower frame and standing
 * breech with the barrel latch on top, trigger guard and a curved wooden grip.
 * The barrel, top strap, cylinder and the hook launcher are the `break` part.
 */
function hookBody() {
  const a = new Assembly('lp-hook-body');
  a.add(side([[0.058, 0.014], [0.05, 0.05], [0.026, 0.054], [0.016, 0.05], [0.016, 0.004], [-0.034, 0.004], [-0.044, 0.0], [-0.044, -0.006], [-0.006, -0.004], [0.004, -0.002], [0.022, -0.004]], 0.02), 'lp_body');
  a.add(rodZ(0.005, 0.005, 0.022, 10), 'lp_metal', { y: 0.0, z: -0.04, ry: Math.PI / 2 });
  a.add(box(0.018, 0.006, 0.012, 0.001), 'lp_metal', { y: 0.057, z: 0.022 });
  // trigger guard, grip, butt cap
  a.add(box(0.011, 0.004, 0.044, 0.001), 'lp_body', { y: -0.03, z: -0.008 });
  a.add(box(0.011, 0.03, 0.005, 0.001), 'lp_body', { y: -0.016, z: -0.03 });
  a.add(side([[0.018, 0.006], [0.058, 0.014], [0.07, -0.03], [0.088, -0.084], [0.076, -0.096], [0.05, -0.094], [0.04, -0.05], [0.014, -0.004]], 0.028), 'lp_grip');
  a.add(side([[0.07, -0.03], [0.074, -0.03], [0.092, -0.084], [0.086, -0.09]], 0.026), 'lp_metal');
  a.add(side([[0.05, -0.094], [0.078, -0.096], [0.076, -0.102], [0.05, -0.1]], 0.03), 'lp_metal');
  return a;
}
/** The tipping half (hinge frame): cylinder, top strap, a long ribbed barrel, the launcher under it. */
function hookBreak() {
  const a = new Assembly('lp-hook-break');
  const [, hy, hz] = HOOK_HINGE;
  const at = (o) => ({ ...o, y: (o.y ?? 0) - hy, z: (o.z ?? 0) - hz });
  const cyl = new THREE.CylinderGeometry(0.019, 0.019, 0.044, 6);
  cyl.rotateX(Math.PI / 2);
  a.add(cyl, 'lp_metal', at({ y: 0.024, z: -0.009 }));
  a.add(box(0.016, 0.009, 0.06, 0.001), 'lp_body', at({ y: 0.05, z: -0.012 }));
  a.add(side([[-0.031, 0.0], [-0.031, 0.056], [-0.046, 0.054], [-0.05, 0.004]], 0.02), 'lp_body', at({}));
  a.add(rodZ(0.0085, 0.0075, 0.126, 12), 'lp_metal', at({ y: 0.036, z: -0.109 }));
  a.add(box(0.006, 0.007, 0.124, 0.001), 'lp_body', at({ y: 0.047, z: -0.108 }));
  a.add(box(0.003, 0.009, 0.01, 0.001), 'lp_accent', at({ y: 0.053, z: -0.164 }));
  a.add(rodZ(0.0095, 0.0095, 0.1, 10), 'lp_dark', at({ y: 0.016, z: -0.098 }));
  a.add(rodZ(0.011, 0.011, 0.006, 10), 'lp_accent', at({ y: 0.016, z: -0.15 }));
  a.add(rodZ(0.008, 0.008, 0.016, 10), 'lp_accent', at({ x: 0.011, y: 0.014, z: -0.07 }));
  return a;
}
/** The revolver's hammer, in its pivot frame (HOOK_HAMMER): a long spur. */
function hookHammer() {
  const a = new Assembly('lp-hook-hammer');
  a.add(side([[-0.004, -0.004], [0.006, 0.02], [0.018, 0.032], [0.024, 0.03], [0.016, 0.016], [0.008, -0.006]], 0.006), 'lp_metal');
  return a;
}
/** The hook folded in the launcher's mouth (weapon frame); hidden while it is out on the rope. */
export function hookHead(a = new Assembly('lp-hook-head'), z = -0.153, y = 0.016) {
  a.add(rodZ(0.004, 0.009, 0.018, 8), 'lp_metal', { y, z: z - 0.009 });
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * Math.PI * 2;
    a.add(box(0.004, 0.003, 0.02, 0.0006), 'lp_accent', { x: Math.cos(t) * 0.008, y: y + Math.sin(t) * 0.008, z: z - 0.004, rx: Math.sin(t) * 0.35, ry: -Math.cos(t) * 0.35 });
  }
  return a;
}
/** Six rounds in a speed loader, in the magSeat frame (the cylinder's rear face). */
function hookLoader() {
  const a = new Assembly('lp-hook-loader');
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2;
    a.add(rodZ(0.0042, 0.0042, 0.03, 6), 'lp_accent', { x: Math.cos(t) * 0.012, y: Math.sin(t) * 0.012, z: -0.016 });
  }
  a.add(rodZ(0.008, 0.008, 0.008, 8), 'lp_dark', { z: 0.004 });
  return a;
}
/** Power cell (the railgun's magazine), in the magSeat frame: a block with a glowing window. */
/**
 * Execution beam projector: a squat receiver, a glass core chamber that glows
 * with the beam's heat, a finned heat sink shroud and three emitter prongs
 * around a lens at the muzzle.
 */
function beamBody() {
  const a = new Assembly('lp-beam-body');
  const bore = 0.075;
  rigLower(a);
  a.add(side([[0.055, 0.056], [0.055, 0.104], [0.044, 0.112], [-0.13, 0.112], [-0.14, 0.1], [-0.14, 0.05]], 0.05), 'lp_body');
  a.add(box(0.03, 0.03, 0.1, 0.002), 'lp_glow', { y: bore + 0.012, z: -0.06 });
  a.add(box(0.06, 0.07, 0.17, 0.004), 'lp_accent', { y: bore, z: -0.23 });
  for (let i = 0; i < 6; i++) a.add(box(0.072, 0.082, 0.008, 0.001), 'lp_dark', { y: bore, z: -0.165 - i * 0.026 });
  a.add(rodZ(0.022, 0.022, 0.12, 12), 'lp_metal', { y: bore, z: -0.37 });
  a.add(rodZ(0.016, 0.016, 0.012, 12), 'lp_glow', { y: bore, z: -0.437 });
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * Math.PI * 2 + Math.PI / 2;
    a.add(box(0.01, 0.01, 0.1, 0.002), 'lp_accent', { x: Math.cos(t) * 0.032, y: bore + Math.sin(t) * 0.032, z: -0.48 });
  }
  a.add(side([[0.05, 0.1], [0.21, 0.104], [0.21, 0.014], [0.18, 0.014], [0.11, 0.05], [0.05, 0.044]], 0.034), 'lp_accent');
  a.add(box(0.038, 0.094, 0.016, 0.004), 'lp_grip', { y: 0.058, z: 0.218 });
  a.add(box(0.018, 0.022, 0.032, 0.002), 'lp_body', { y: 0.124, z: 0.0 });
  a.add(tubeZ(0.0145, 0.016, 0.04), 'lp_body', { y: 0.146, z: -0.004 });
  a.add(tubeZ(0.0145, 0.0175, 0.006), 'lp_accent', { y: 0.146, z: -0.024 });
  reticle(a, 0, 0.146, -0.024);
  return a;
}
/** A three-bladed star facing the eye (+z), radius `r`, turned `spin` about its axis and leaned `tilt` about y. */
function starFace(a, r, x, y, z, spin = 0, tilt = 0) {
  const sh = (k) => {
    const s = new THREE.Shape();
    s.moveTo(-0.34 * k, 0.28);
    s.quadraticCurveTo(-0.08 * k, 0.62, 0.42 * k, 1.0);
    s.quadraticCurveTo(0.12 * k, 0.6, 0.3 * k, 0.24);
    s.lineTo(-0.34 * k, 0.28);
    return s;
  };
  const geo = (k, d) => {
    const g = new THREE.ExtrudeGeometry(sh(k), { depth: d, bevelEnabled: false, curveSegments: 5 });
    g.translate(0, 0, -d / 2);
    return g;
  };
  const gb = geo(1, 0.1), ge = geo(1.15, 0.07);
  ge.scale(1.12, 1.12, 1);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, tilt, 0)), new THREE.Vector3(r, r, r));
  const put = (g, mat, rz) => {
    const c = g.clone().applyMatrix4(new THREE.Matrix4().makeRotationZ(rz)).applyMatrix4(m);
    a.add(c, mat);
  };
  for (let i = 0; i < 3; i++) {
    const rz = spin + (i / 3) * Math.PI * 2;
    put(gb, 'lp_metal', rz);
    put(ge, 'lp_accent', rz - 0.16);
  }
  const hub = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 14);
  hub.rotateX(Math.PI / 2);
  put(hub, 'lp_dark', 0);
  const ring = new THREE.TorusGeometry(0.19, 0.045, 5, 16);
  ring.translate(0, 0, 0.11);
  put(ring, 'lp_glow', 0);
}
/** Where the held stars sit (weapon space): at the fingertips of the pistol grip hand. */
export const STAR_HOLD = [0.004, 0.012, -0.012];
/** Nothing to hold: a speck inside the palm, for the rig parts a thrown weapon has no use for. */
function speck(name) {
  const a = new Assembly(name);
  a.add(box(0.002, 0.002, 0.002, 0), 'lp_dark', { x: 0.03, y: -0.01, z: 0.07 });
  return a;
}
function starPalm() {
  const a = new Assembly('lp-star-palm');
  // a wrist wrap under the hand, mostly hidden: the palm's only kit
  a.add(box(0.004, 0.004, 0.004, 0), 'lp_dark', { x: 0.03, y: -0.01, z: 0.07 });
  return a;
}
/** Three stars pinched between thumb and fingers, stacked and fanned out a little like a hand of cards. */
/**
 * The seat turns the fan to lie flat (face up, leaned a little toward the
 * eye) at the fingertips, left of the palm-down hand (def hipRot): found by
 * eye against the reference, in the pistol grip hand's weapon space.
 */
export const STAR_SEAT = { pos: [-0.0127, 0.045, -0.0471], rot: [-1.73, 1.014, 0.192] };
function starFan() {
  const a = new Assembly('lp-star-fan');
  const [x, y, z] = STAR_HOLD;
  const r = 0.054;
  // [dx, dy, dz, spin, tilt]: stacked along the face normal (z), each slid out a little further
  const fan = [[0.0, 0.0, 0.0, 0.25, 0], [0.008, 0.01, -0.006, 0.9, 0.04], [0.016, 0.02, -0.012, 1.55, 0.08]];
  for (const [dx, dy, dz, spin, tilt] of fan) starFace(a, r, x + dx, y + dy, z + dz, spin, tilt);
  return a;
}
function railCell() {
  const a = new Assembly('lp-rail-cell');
  a.add(box(0.028, 0.1, 0.05, 0.003), 'lp_dark', { y: -0.045, z: -0.006 });
  a.add(box(0.03, 0.05, 0.02, 0.001), 'lp_glow', { y: -0.05, z: -0.006 });
  a.add(box(0.032, 0.012, 0.054, 0.002), 'lp_accent', { y: -0.098, z: -0.006 });
  return a;
}
/** Two-shell clip, in the magSeat frame. */
function kickClip() {
  const a = new Assembly('lp-kick-clip');
  a.add(box(0.03, 0.07, 0.05, 0.003), 'lp_dark', { y: -0.03, z: -0.006 });
  a.add(box(0.034, 0.012, 0.054, 0.002), 'lp_accent', { y: -0.068, z: -0.006 });
  return a;
}
/** 100-round box: a squat ammo box under the magwell, in the magSeat frame. */
function lmgBox() {
  const a = new Assembly('lp-lmg-box');
  a.add(box(0.02, 0.03, 0.06, 0.002), 'lp_dark', { y: -0.01, z: -0.008 });
  a.add(box(0.058, 0.085, 0.1, 0.004), 'lp_dark', { x: 0.008, y: -0.07, z: -0.01 });
  a.add(box(0.06, 0.012, 0.102, 0.002), 'lp_accent', { x: 0.008, y: -0.112, z: -0.01 });
  return a;
}

/** Pivot of the sniper's bolt: on the bore axis, at the handle's root. */
export const SNIPER_BOLT_PIVOT = [0, 0.079, 0.02];
/**
 * The bolt handle and its ball knob, in the pivot's frame: the viewmodel
 * rotates it about Z (lift) and slides it along +Z (draw) to cycle the bolt.
 */
function sniperBoltHandle() {
  const a = new Assembly('lp-sniper-bolthandle');
  a.add(rodZ(0.0085, 0.0085, 0.05, 10), 'lp_metal', { z: 0.012 }); // bolt body showing behind the receiver
  a.add(box(0.034, 0.006, 0.008, 0.001), 'lp_metal', { x: 0.03, y: -0.008, rz: -0.5 });
  a.add(new THREE.SphereGeometry(0.008, 10, 8), 'lp_dark', { x: 0.046, y: -0.018 });
  return a;
}

/** Red-dot reticle of each sculpted gun's optic (the Blender model has the optic, not the dot): part and position. */
const RETICLE = {
  rifle: ['body', [0, 0.142, -0.04]],
  smg: ['body', [0, 0.123, -0.018]],
  shotgun: ['body', [0, 0.142, -0.024]],
  pistol: ['slide', [0, 0.026, 0.006]],
};

/** A code-built part on a sculpted gun: same attributes as the sculpted ones, unshaded. */
function plain(asm) {
  return {
    name: asm.name,
    buckets: asm.buckets,
    build() {
      const map = asm.build();
      for (const g of map.values()) withShadeUv(g);
      return map;
    },
  };
}

/** Swap in the Blender model's body and moving parts where it has them (`key`: guns.json entry). */
function sculpt(id, model, key = id) {
  const have = new Set(sculptedParts(key));
  // a skin's own model has no red sphere: the viewmodel draws its reticle in the skin's style
  const [retPart, retPos] = key === id ? RETICLE[id] ?? [] : [];
  const extra = (part) =>
    part === retPart
      ? () => {
          const a = new Assembly('ret');
          reticle(a, ...retPos);
          return a.build();
        }
      : null;
  const moving = {};
  for (const [name, asm] of Object.entries(model.moving)) moving[name] = have.has(name) ? sculptedPart(key, name, extra(name)) : plain(asm);
  // a skin model drawn to its own proportions moves the rig nodes that follow its shape
  const nodes = key !== id && sculptedNodes(key) ? { ...model.nodes, ...sculptedNodes(key) } : model.nodes;
  return { ...model, nodes, body: sculptedPart(key, 'body', extra('body')), moving, sculpted: true, modelKey: key };
}

const BODIES = { rifle: rifleBody, smg: smgBody, pistol: pistolBody, shotgun: shotgunBody, sniper: sniperBody, lmg: lmgBody, kick: kickBody, rail: railBody, beam: beamBody, star: starPalm, hook: hookBody, twin: pistolBody, fist: pistolBody, bow: bowBody, rocket: rocketBody, maul: () => handSpeck('lp-maul-body'), blade: () => bladeBody() };
export const ACCENTS = { rifle: 0xff7a1f, smg: 0x19c3d6, pistol: 0xffc21f, shotgun: 0xe0413a, sniper: 0x6fd36a, lmg: 0xb26bff, kick: 0xff5fa8, rail: 0x3a8dff, beam: 0x8a4dff, star: 0x3ddc3d, hook: 0xffa53a, twin: 0x3fd8ff, fist: 0xff7a2a, bow: 0x8b5cff, rocket: 0xff6a2a, maul: 0xff7a1f, blade: 0xd8283a, prey: 0xc8000e };

/**
 * Low-poly model with the detailed model's rig contract.
 * @param {'rifle'|'smg'|'pistol'|'shotgun'|'sniper'} id
 * @param {string} [key] guns.json model ('rifle@gilded' for a skin with its own model; skins.js modelOf)
 */
export function lowpoly(id, key = id) {
  // PREYSIGHT is drawn on the sniper's rig (its own model is the skin pack sniper@preysight)
  const base = id === 'prey' ? 'sniper' : id;
  const ref = DETAILED[base]();
  const moving = {};
  for (const [name, asm] of Object.entries(ref.moving)) {
    const b = boundsOf(asm);
    if (name === 'magazine') moving[name] = magazinePart(`lp-${base}-mag`, b);
    else if (name === 'slide') moving[name] = id === 'hook' ? hookHammer() : pistolSlide(b);
    else moving[name] = blockPart(`lp-${id}-${name}`, b, name === 'trigger' || name === 'selector' ? 'lp_body' : 'lp_metal');
  }
  ref.body.build().forEach((g) => g.dispose());
  const body = BODIES[base]();
  // Each gun gets its own accent colour: give its accent bucket a per-weapon key.
  for (const asm of [body, ...Object.values(moving)]) {
    const acc = asm.buckets.get('lp_accent');
    if (acc) {
      asm.buckets.delete('lp_accent');
      asm.buckets.set(`lp_accent_${id}`, acc);
    }
  }
  let nodes = ref.nodes;
  if (MUZZLE_Z[base] !== undefined) nodes = { ...nodes, muzzle: [nodes.muzzle[0], nodes.muzzle[1], MUZZLE_Z[base]] };
  if (id === 'shotgun') {
    moving.pump = shotgunPump();
    moving.magazine = shotgunShell(); // fed one at a time by hand: the "magazine" is the shell in the hand
    nodes = { ...nodes, pumpRest: { pos: SHOTGUN_PUMP_REST, rot: [0, 0, 0] } };
  }
  if (id === 'lmg') moving.magazine = lmgBox();
  if (id === 'kick') moving.magazine = kickClip();
  if (id === 'rail' || id === 'beam') moving.magazine = railCell();
  if (id === 'star') {
    // no gun: the stars are held between the fingers, and they are the "magazine"
    // (hidden while the hand fetches more); the slide and trigger are nothing
    moving.magazine = starFan();
    moving.slide = speck('lp-star-slide');
    moving.trigger = speck('lp-star-trigger');
    nodes = {
      ...nodes,
      muzzle: STAR_HOLD.map((v, i) => v + STAR_SEAT.pos[i]),
      magSeat: STAR_SEAT,
      slideTravel: [0, 0, 0],
    };
  }
  if (id === 'bow') {
    // no magazine, slide or trigger: the limbs, the string and the nocked arrow move instead
    moving.magazine = speck('lp-bow-mag');
    moving.slide = speck('lp-bow-slide');
    moving.trigger = speck('lp-bow-trigger');
    Object.assign(moving, bowParts());
    nodes = { ...nodes, muzzle: [NOCK_X, NOCK_Y, TIP[2] - ARROW_LEN], slideTravel: [0, 0, 0] };
  }
  if (id === 'rocket') {
    // no magazine: the drum is part of the body
    moving.magazine = speck('lp-rocket-mag');
    nodes = { ...nodes, muzzle: [0, ROCKET_BORE, -0.45], slideTravel: [0, 0, 0] };
  }
  if (id === 'hook') {
    moving.magazine = hookLoader();
    moving.hook = hookHead();
    moving.break = hookBreak();
    nodes = {
      ...nodes,
      magSeat: { pos: [0, 0.024, 0.008], rot: [0, 0, 0] },
      slideRest: { pos: HOOK_HAMMER, rot: [0, 0, 0] },
      slideTravel: [0, 0, 0],
      breakPivot: { pos: HOOK_HINGE, rot: [0, 0, 0] },
      hammer: true,
    };
  }
  if (id === 'maul' || id === 'blade') {
    // held in the hand like a pistol grip: no magazine, slide or trigger.
    // The hammer is a moving part so it can vanish when thrown.
    moving.magazine = handSpeck(`lp-${id}-mag`);
    moving.slide = handSpeck(`lp-${id}-slide`);
    moving.trigger = handSpeck(`lp-${id}-trigger`);
    if (id === 'maul') moving.maul = maulPart();
    nodes = { ...nodes, muzzle: [0, 0.1, -0.3], slideTravel: [0, 0, 0] };
  }
  if (base === 'sniper') {
    moving.boltHandle = sniperBoltHandle();
    nodes = { ...nodes, boltHandlePivot: { pos: SNIPER_BOLT_PIVOT, rot: [0, 0, 0] } };
  }
  const extra = id === 'shotgun' || id === 'sniper' || id === 'prey' || id === 'lmg' || id === 'kick' || id === 'rail' || id === 'beam' || id === 'star' || id === 'hook' || id === 'twin' || id === 'fist' || id === 'bow' || id === 'rocket' || id === 'maul' || id === 'blade' ? { id, label: id.toUpperCase(), fxClass: id } : {};
  const pumpGun = id === 'shotgun' ? { looseRound: true, magSize: { ...(ref.magSize ?? {}), len: 0.07 } } : {};
  const model = { ...ref, ...extra, ...pumpGun, nodes, body, moving, accent: ACCENTS[id] };
  if (globalThis.__noSculpt) return model;
  if (key !== id && hasSculpted(key)) return sculpt(id, model, key);
  return hasSculpted(id) ? sculpt(id, model) : model;
}
