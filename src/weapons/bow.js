/**
 * STORMBOW: the bow's model and how it moves.
 *
 * Weapon-local metres, like every gun: +Y up, -Z toward the target, the right
 * hand on the grip (the pistol rig's gripR). The bow stands up through the
 * grip; the limbs sweep back toward the archer and flick forward at the tips;
 * the string runs between the tips behind the grip. The left hand hooks the
 * string at the nock and draws it back toward the eye.
 *
 * Moving parts (viewmodel.js places them every frame from `bowPose`):
 *   limbTop / limbBot   turn about their root on the riser as the bow bends
 *   stringTop / stringBot  a unit-long glowing segment, tip -> nock
 *   arrow               the nocked arrow, nock at its origin, pointing -Z
 *
 * Look: a dark graphite riser with a lightning-bolt cutout, violet limbs with
 * a cyan storm line down their backs, a glowing cyan string.
 */
import * as THREE from 'three';
import { Assembly, box, rodZ } from './geometry.js';

/** riser ends, where the limbs bolt on */
export const LIMB_ROOT = [0, 0.13, 0.05];
/** string anchor at the limb tip (top; the bottom one is its mirror in y) */
export const TIP = [0, 0.4, 0.17];
/** arrow height on the rest, and its side offset (it rides the left of the riser) */
export const NOCK_Y = 0.035;
export const NOCK_X = -0.009;
/** how far a full draw brings the string back (m) */
export const DRAW = 0.2;
/** how far the limbs turn at full draw (rad) */
export const FLEX = 0.13;
export const ARROW_LEN = 0.62;

/** Extrude a [z, y] side profile to `width` along X, centred on x = cx. */
function profile(pts, width, cx = 0) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0016, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -width / 2);
  g.rotateY(-Math.PI / 2); // shape x -> z, extrude axis -> x
  g.translate(cx, 0, 0);
  return g;
}

/** The limb's centreline from its root (0,0 here: relative to LIMB_ROOT) to the tip, as [z, y]. */
function limbLine(n = 12) {
  const root = new THREE.Vector2(0, 0);
  const tip = new THREE.Vector2(TIP[2] - LIMB_ROOT[2], TIP[1] - LIMB_ROOT[1]);
  // a bow out forward (-z), then back toward the archer, then the recurve flick
  const c1 = new THREE.Vector2(-0.06, 0.11);
  const c2 = new THREE.Vector2(0.17, 0.22);
  const curve = new THREE.CubicBezierCurve(root, c1, c2, tip);
  const pts = curve.getPoints(n);
  // the recurve: the last bit turns forward again
  pts.push(new THREE.Vector2(tip.x - 0.028, tip.y + 0.04));
  return pts;
}

/** A flat limb band along the line, thick at the root, thin at the tip, `off` toward the back (+z side). */
function limbBand(width, th0, th1, off = 0) {
  const line = limbLine();
  const n = line.length;
  const a = [], b = [];
  for (let i = 0; i < n; i++) {
    const p = line[i];
    const q = line[Math.min(n - 1, i + 1)], o = line[Math.max(0, i - 1)];
    const tx = q.x - o.x, ty = q.y - o.y;
    const l = Math.hypot(tx, ty) || 1;
    const nx = ty / l, ny = -tx / l; // the side toward the archer
    const th = th0 + (th1 - th0) * (i / (n - 1));
    a.push([p.x + nx * (off + th / 2), p.y + ny * (off + th / 2)]);
    b.push([p.x + nx * (off - th / 2), p.y + ny * (off - th / 2)]);
  }
  return profile([...a, ...b.reverse()], width);
}

function limb(name, flip) {
  const a = new Assembly(name);
  const sy = flip ? -1 : 1;
  const t = { sy };
  a.add(limbBand(0.03, 0.017, 0.007), 'lp_accent', t);
  // the storm line down the back of the limb
  a.add(limbBand(0.009, 0.004, 0.002, 0.009), 'lp_glow', t);
  // tip cap where the string sits
  const tz = TIP[2] - LIMB_ROOT[2], ty = TIP[1] - LIMB_ROOT[1];
  a.add(box(0.032, 0.026, 0.02, 0.003), 'lp_dark', { x: 0, y: sy * (ty + 0.012), z: tz - 0.012 });
  // root block bolted to the riser
  a.add(box(0.036, 0.05, 0.04, 0.003), 'lp_metal', { x: 0, y: sy * 0.012, z: -0.004 });
  return a;
}

/** The riser: grip, arrow shelf, sight window, and the lightning cutout. */
export function bowBody() {
  const a = new Assembly('lp-bow-riser');
  // side profile [z, y]: the handle at z ~0.07, the body swept forward above and below it
  const riser = [
    [0.05, 0.17], [0.02, 0.16], [-0.025, 0.1], [-0.035, 0.06], [-0.012, 0.045], [0.06, 0.045],
    [0.08, 0.02], [0.095, -0.03], [0.09, -0.075], [0.06, -0.09], [-0.02, -0.1], [-0.03, -0.14], [0.02, -0.17], [0.07, -0.165],
    [0.08, -0.12], [0.1, -0.1], [0.11, -0.05], [0.1, 0.03], [0.085, 0.07], [0.075, 0.12],
  ];
  a.add(profile(riser, 0.03), 'lp_body');
  // grip wrap where the hand closes
  a.add(profile([[0.052, 0.04], [0.098, 0.035], [0.108, -0.04], [0.094, -0.085], [0.05, -0.085], [0.042, -0.02]], 0.036), 'lp_grip');
  // the shelf the arrow rides on, on the left of the riser
  a.add(box(0.016, 0.006, 0.05, 0.001), 'lp_metal', { x: NOCK_X, y: NOCK_Y - 0.006, z: 0.03 });
  // lightning bolt inlay on both faces of the upper riser
  const bolt = [[0.0, 0.15], [-0.02, 0.105], [0.0, 0.105], [-0.018, 0.065], [0.03, 0.12], [0.01, 0.12], [0.03, 0.15]];
  a.add(profile(bolt, 0.034), 'lp_glow');
  const boltLow = bolt.map(([z, y]) => [z + 0.005, -y + 0.005]);
  a.add(profile(boltLow, 0.034), 'lp_glow');
  // a cyan stabiliser stub forward under the grip
  a.add(rodZ(0.008, 0.008, 0.11, 10), 'lp_metal', { x: 0, y: -0.06, z: -0.06 });
  a.add(rodZ(0.013, 0.013, 0.02, 10), 'lp_accent', { x: 0, y: -0.06, z: -0.115 });
  return a;
}

/** A unit-long string segment along +Y from its origin. */
function stringPart(name) {
  const a = new Assembly(name);
  a.add(box(0.0035, 1, 0.0035, 0), 'lp_glow', { y: 0.5 });
  return a;
}

/** The nocked arrow: nock at the origin, head toward -Z. */
export function arrowPart() {
  const a = new Assembly('lp-bow-arrow');
  a.add(rodZ(0.0042, 0.0042, ARROW_LEN - 0.05, 8), 'lp_dark', { z: -(ARROW_LEN - 0.05) / 2 - 0.01 });
  // head: a four-sided point
  const head = new THREE.ConeGeometry(0.012, 0.055, 4);
  head.rotateX(-Math.PI / 2);
  a.add(head, 'lp_metal', { z: -ARROW_LEN + 0.0275, rz: Math.PI / 4 });
  // a glowing collar behind the head
  a.add(rodZ(0.0065, 0.0065, 0.012, 8), 'lp_glow', { z: -ARROW_LEN + 0.06 });
  // three vanes, one up, two angled down
  for (let i = 0; i < 3; i++) {
    const r = (i / 3) * Math.PI * 2;
    a.add(profile([[0.0, 0.0], [-0.075, 0.0], [-0.06, 0.016], [-0.005, 0.02]], 0.0016), 'lp_accent', { z: -0.012, rz: r });
  }
  a.add(box(0.008, 0.008, 0.012, 0.001), 'lp_glow', { z: -0.004 });
  return a;
}

/** Moving parts of the bow. */
export function bowParts() {
  return {
    limbTop: limb('lp-bow-limb-top', false),
    limbBot: limb('lp-bow-limb-bot', true),
    stringTop: stringPart('lp-bow-string-top'),
    stringBot: stringPart('lp-bow-string-bot'),
    arrow: arrowPart(),
  };
}

const _p = new THREE.Vector3();

/**
 * Where everything is at draw `d` (0..1), plus a `twang` (a decaying wobble
 * after the loose, in metres of string travel). Fills `out` (reused).
 */
export function bowPose(d, twang, out) {
  const flex = FLEX * d;
  out.flex = flex;
  // the tip anchor after the limb turns about its root
  const ry = TIP[1] - LIMB_ROOT[1], rz = TIP[2] - LIMB_ROOT[2];
  const c = Math.cos(flex), s = Math.sin(flex);
  out.tipTop.set(TIP[0], LIMB_ROOT[1] + ry * c - rz * s, LIMB_ROOT[2] + ry * s + rz * c);
  out.tipBot.set(out.tipTop.x, -out.tipTop.y, out.tipTop.z);
  // at rest the string runs straight between the tips: the nock is on that line
  const restZ = out.tipTop.z;
  out.nock.set(NOCK_X * 0.5, NOCK_Y, restZ + DRAW * d + twang);
  return out;
}

export function newBowPose() {
  return { flex: 0, tipTop: new THREE.Vector3(), tipBot: new THREE.Vector3(), nock: new THREE.Vector3() };
}

/** Point a unit +Y segment from `a` to `b`. */
export function placeSegment(obj, a, b) {
  _p.copy(b).sub(a);
  const len = _p.length();
  obj.position.copy(a);
  obj.quaternion.setFromUnitVectors(_UP, _p.divideScalar(len || 1));
  obj.scale.set(1, len, 1);
}
const _UP = new THREE.Vector3(0, 1, 0);
