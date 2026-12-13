/**
 * A grapple rope and its hook, drawn in the world scene.
 *
 * The rope is one camera-facing strip of SEG segments whose points are moved
 * every frame (no allocation): a straight line from the hand to the hook, bent
 * by three things that make it read as a real line and not a laser:
 *   - sag:    slack hangs down in a parabola (big while it pays out or reels
 *             back, nothing once it is taut);
 *   - wave:   while the hook flies, a ripple runs down the line from the hand
 *             and dies out toward the hook;
 *   - twang:  the moment the hook bites, the taut line vibrates and settles.
 * The hook turns to face where it flies and stays pointed into the wall.
 */
import * as THREE from 'three';
import { Assembly } from '../weapons/geometry.js';
import { hookHead } from '../weapons/models/lowpoly.js';

const SEG = 28;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _side = new THREE.Vector3();
const _p = new THREE.Vector3();
const _t = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3(0, 0, -1);
const _up = new THREE.Vector3(0, 1, 0);

let _hookGeo = null;
/** The hook head mesh (shared geometry, built once from the gun's own hook part). */
function hookGeometry() {
  if (_hookGeo) return _hookGeo;
  const a = hookHead(new Assembly('rope-hook'), 0, 0);
  const map = a.build();
  _hookGeo = {};
  for (const [k, g] of map) {
    g.scale(2.2, 2.2, 2.2); // the gun's folded hook, opened up and big enough to read in the air
    _hookGeo[k.startsWith('lp_accent') ? 'accent' : 'metal'] = g;
  }
  return _hookGeo;
}

export class Rope {
  constructor(scene, { color = 0x2b2f36, accent = 0xffa53a, width = 0.016 } = {}) {
    this.scene = scene;
    this.width = width;
    const pos = new Float32Array((SEG + 1) * 2 * 3);
    const idx = [];
    for (let i = 0; i < SEG; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.name = 'grapple-rope';
    const hg = hookGeometry();
    this.hook = new THREE.Group();
    this.hook.add(new THREE.Mesh(hg.metal, new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.6, roughness: 0.4 })));
    this.hook.add(new THREE.Mesh(hg.accent, new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.6, roughness: 0.5 })));
    this.hook.visible = false;
    this.hook.name = 'grapple-hook';
    scene.add(this.line, this.hook);
    this.visible = false;
  }

  /**
   * Draw the rope from `from` (the hand) to `to` (the hook).
   *   slack 0..1  how much it hangs (0 taut)
   *   wave  0..1  ripple strength (hook in flight)
   *   twang 0..1  vibration of a taut line
   *   time        seconds, drives the ripple and the twang
   *   dir         where the hook points (its flight, or into the wall)
   *   cam         camera position, to turn the strip toward the eye
   */
  draw(from, to, { slack = 0, wave = 0, twang = 0, time = 0, dir = null, cam }) {
    _a.copy(from);
    _b.copy(to);
    _d.subVectors(_b, _a);
    const len = Math.max(0.01, _d.length());
    _d.divideScalar(len);
    // the wave's side direction: across the rope, roughly horizontal
    _side.crossVectors(_d, _up);
    if (_side.lengthSq() < 1e-4) _side.set(1, 0, 0);
    _side.normalize();
    const sag = slack * Math.min(2.2, 0.06 * len + 0.15);
    const amp = wave * Math.min(0.35, 0.02 * len + 0.05);
    const tw = twang * Math.min(0.18, 0.012 * len + 0.03);
    const arr = this.line.geometry.attributes.position.array;
    const hw = this.width / 2;
    let px = 0, py = 0, pz = 0;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      const hump = 4 * s * (1 - s);
      _p.copy(_a).addScaledVector(_d, len * s);
      _p.y -= sag * hump;
      // ripple running away from the hand, fading toward the hook
      if (amp > 0) _p.addScaledVector(_side, amp * Math.sin(s * len * 1.4 - time * 38) * (1 - s) * Math.min(1, s * 6));
      if (tw > 0) _p.addScaledVector(_side, tw * Math.sin(Math.PI * s) * Math.sin(time * 60));
      // tangent from the previous point (first point: the next one)
      if (i === 0) _t.copy(_d);
      else _t.set(_p.x - px, _p.y - py, _p.z - pz).normalize();
      px = _p.x; py = _p.y; pz = _p.z;
      // across the strip: perpendicular to the tangent and to the eye ray
      _v.subVectors(_p, cam);
      _v.crossVectors(_t, _v);
      if (_v.lengthSq() < 1e-8) _v.copy(_side);
      _v.normalize().multiplyScalar(hw * (0.8 + 0.4 * s)); // a touch thicker at the hook end (closer to the eye in flight)
      const k = i * 6;
      arr[k] = _p.x - _v.x; arr[k + 1] = _p.y - _v.y; arr[k + 2] = _p.z - _v.z;
      arr[k + 3] = _p.x + _v.x; arr[k + 4] = _p.y + _v.y; arr[k + 5] = _p.z + _v.z;
    }
    this.line.geometry.attributes.position.needsUpdate = true;
    this.hook.position.copy(_b);
    if (dir) this.hook.quaternion.setFromUnitVectors(_fwd, _v.copy(dir).normalize());
    this.line.visible = this.hook.visible = true;
    this.visible = true;
  }

  hide() {
    if (!this.visible) return;
    this.line.visible = this.hook.visible = false;
    this.visible = false;
  }

  dispose() {
    this.scene.remove(this.line, this.hook);
    this.line.geometry.dispose();
    this.line.material.dispose();
    for (const m of this.hook.children) m.material.dispose();
  }
}
