/**
 * Railgun beams: a straight bolt of light from the muzzle to where the shot
 * stops, a white core inside a coloured sheath, that flashes and thins out
 * over a third of a second. The bolt goes through the first wall it meets
 * (the rail pierces one) and ends at the second.
 *
 * Pooled: a handful of beams, no allocation per shot.
 */
import * as THREE from 'three';
import { MASK } from '../physics/surfaces.js';

const POOL = 8;
const LIFE = 0.4;
const MAX_DIST = 160;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _y = new THREE.Vector3(0, 1, 0);

export class Beams {
  constructor(scene, physics) {
    this.physics = physics;
    const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    this.items = [];
    for (let i = 0; i < POOL; i++) {
      const core = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      // the sheath is drawn normally, not added: on a pale sky an additive glow vanishes
      const sheath = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x1fa8ff, transparent: true, depthWrite: false, toneMapped: false }));
      const g = new THREE.Group();
      core.renderOrder = 2; // the white core over its sheath
      sheath.renderOrder = 1;
      g.add(core, sheath);
      g.visible = false;
      g.frustumCulled = false;
      core.frustumCulled = sheath.frustumCulled = false;
      scene.add(g);
      this.items.push({ g, core, sheath, t: 0, len: 1, w: 1, life: LIFE, coreW: 1, base: 0.35 });
    }
    this._n = 0;
    this.stats = { fired: 0 };
  }

  /** Where a piercing shot from `from` along `dir` stops: the far side of the first wall, then the next surface. */
  endPoint(from, dir, out, pierce = true, maxDist = MAX_DIST) {
    const ph = this.physics;
    let d = maxDist;
    if (ph?.raycast && !pierce) {
      // a beam that stops at the first thing it meets, people included
      const h = ph.raycast(from, dir, maxDist, ph.MASK?.BULLET ?? MASK.WORLD);
      if (h?.hit) d = h.distance;
    } else if (ph?.raycast) {
      const h1 = ph.raycast(from, dir, MAX_DIST, MASK.WORLD);
      if (h1?.hit) {
        const d1 = h1.distance;
        _a.copy(from).addScaledVector(dir, d1 + 0.6);
        const h2 = ph.raycast(_a, dir, MAX_DIST - d1, MASK.WORLD);
        d = h2?.hit ? d1 + 0.6 + h2.distance : MAX_DIST;
      }
    }
    return out.copy(from).addScaledVector(dir, d);
  }

  /**
   * Fire one beam from `from`. Where it ends is found along the aim ray
   * (`aimFrom`, `aimDir`: the eye and the crosshair for the shooter, the gun
   * itself for anyone else). `charge` 0..1 sets its width and brightness.
   */
  fire(from, aimFrom, aimDir, charge = 1, color = 0x1fa8ff, opt = null) {
    const it = this.items[this._n++ % POOL];
    this.endPoint(aimFrom, aimDir, _b, opt?.pierce ?? true, opt?.maxDist ?? MAX_DIST);
    _a.copy(from);
    const len = _a.distanceTo(_b);
    _mid.addVectors(_a, _b).multiplyScalar(0.5);
    _q.setFromUnitVectors(_y, _b.sub(_a).normalize());
    it.g.position.copy(_mid);
    it.g.quaternion.copy(_q);
    it.len = Math.max(0.01, len);
    it.w = (0.5 + 0.5 * charge) * (opt?.width ?? 1);
    it.life = opt?.life ?? LIFE;
    it.t = it.life;
    it.coreW = opt?.core ?? 1;
    it.base = opt?.base ?? 0.35;
    it.sheath.material.color.setHex(color);
    it.g.visible = true;
    this._apply(it);
    this.stats.fired++;
  }

  _apply(it) {
    const k = it.t / it.life; // 1 -> 0
    const w = it.w * (it.base + (1 - it.base) * k);
    it.core.scale.set(0.016 * w * it.coreW, it.len, 0.016 * w * it.coreW);
    it.sheath.scale.set(0.05 * w, it.len, 0.05 * w);
    it.core.material.opacity = Math.min(1, 1.6 * k);
    it.sheath.material.opacity = 0.85 * k;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.g.visible) continue;
      it.t -= dt;
      if (it.t <= 0) {
        it.g.visible = false;
        continue;
      }
      this._apply(it);
    }
  }

  dispose() {
    for (const it of this.items) {
      it.g.removeFromParent();
      it.core.material.dispose();
      it.sheath.material.dispose();
    }
    this.items[0]?.core.geometry.dispose();
  }
}
