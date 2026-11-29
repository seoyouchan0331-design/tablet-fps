/**
 * BlastSystem — explosions that read on a tablet.
 *
 * The particle explosion (fx/explosions.js) is built for the full renderer:
 * on the bright tablet renderer its flash and fireball wash out and only the
 * smoke is left. This adds what sells a blast there, with plain meshes from a
 * pool (no lights: a new light would recompile every shader):
 *
 *   a white-hot core and an orange fireball that swell and fade in ~0.35 s
 *   a shockwave ring racing out along the ground, and a fading dome
 *   sparks thrown out and falling
 *   a scorch mark left on the ground
 *   a screen flash and camera shake when it is close
 *
 * `burst(position, { radius, power, color })` is the API (grenades through
 * the 'explosion' event; the orbital laser calls it for its strike and the
 * sparks at its foot). `scorch(x, y, z, r)` leaves a mark.
 */
import * as THREE from 'three';

const POOL = 6;
const SPARKS = 28;
const SCORCH = 40;

export class BlastSystem {
  static id = 'blast';
  static deps = ['world'];

  async init(ctx) {
    this.ctx = ctx;
    this.root = new THREE.Group();
    this.root.name = 'blasts';
    ctx.scene.add(this.root);
    // normal blending, not additive: the tablet's scene is bright, and added light on white is just white
    const add = (opts) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, ...opts });
    this._geo = {
      ball: new THREE.IcosahedronGeometry(1, 2),
      ring: new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      spark: new THREE.BoxGeometry(0.06, 0.06, 0.5),
      disc: new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2),
    };
    this.blasts = [];
    for (let i = 0; i < POOL; i++) {
      const core = new THREE.Mesh(this._geo.ball, add({ color: 0xffe066 }));
      const fire = new THREE.Mesh(this._geo.ball, add({ color: 0xff7a2a }));
      const ring = new THREE.Mesh(this._geo.ring, add({ color: 0xff8a3a, side: THREE.DoubleSide }));
      const dome = new THREE.Mesh(this._geo.ball, add({ color: 0xffb27a, side: THREE.BackSide }));
      const sparks = [];
      for (let k = 0; k < SPARKS; k++) {
        const m = new THREE.Mesh(this._geo.spark, add({ color: 0xff9a2a }));
        m.renderOrder = 12;
        m.visible = false;
        sparks.push({ m, v: new THREE.Vector3() });
        this.root.add(m);
      }
      // over the smoke particles (drawn after them in the transparent pass)
      core.renderOrder = 12;
      fire.renderOrder = 11;
      ring.renderOrder = dome.renderOrder = 10;
      for (const m of [core, fire, ring, dome]) {
        m.visible = false;
        m.frustumCulled = false;
        this.root.add(m);
      }
      this.blasts.push({ core, fire, ring, dome, sparks, t: 99, life: 1, R: 3, power: 1, pos: new THREE.Vector3(), color: new THREE.Color(0xff7a2a) });
    }
    // scorch marks: dark discs on the ground, fading over a while
    this._scorchMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.scorches = [];
    for (let i = 0; i < SCORCH; i++) {
      const m = new THREE.Mesh(this._geo.disc, this._scorchMat.clone());
      m.visible = false;
      this.root.add(m);
      this.scorches.push({ m, t: 0, life: 1 });
    }
    this._si = 0;
    this._bi = 0;
    this._seed = 1;
    // the screen flash
    this.flash = document.createElement('div');
    Object.assign(this.flash.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 25, opacity: '0', background: 'radial-gradient(circle, rgba(255,240,210,0.95) 0%, rgba(255,150,60,0.55) 55%, rgba(255,90,30,0.25) 100%)' });
    document.body.appendChild(this.flash);
    this._flash = 0;
    this._tmp = new THREE.Vector3();
    this._hot = new THREE.Color(0xffe27a); // the fireball starts yellow-white, cools to its colour
    this._off = ctx.events.on('explosion', (e) => {
      if (!e?.position) return;
      const r = e.radius ?? 3.5;
      this.burst(e.position, { radius: r, power: 1 });
      this.scorch(e.position.x, e.position.y, e.position.z, r * 0.55);
    });
  }

  _rand() {
    this._seed = (this._seed * 16807) % 2147483647;
    return this._seed / 2147483647;
  }

  /** A blast at `p`: radius (m), power (1 = grenade), color (fireball). */
  burst(p, { radius = 3.5, power = 1, color = 0xff7a2a, sparks = true, flash = true } = {}) {
    const b = this.blasts[this._bi++ % POOL];
    b.pos.set(p.x, p.y, p.z);
    b.t = 0;
    b.R = radius;
    b.power = power;
    b.life = 0.7 + 0.25 * power;
    b.color.set(color);
    for (const m of [b.core, b.fire, b.ring, b.dome]) {
      m.position.copy(b.pos);
      m.visible = true;
    }
    b.ring.position.y = this._groundY(b.pos) + 0.06;
    for (const s of b.sparks) {
      s.m.visible = sparks;
      if (!sparks) continue;
      const a = this._rand() * Math.PI * 2, up = 0.25 + this._rand() * 0.9;
      const sp = (6 + this._rand() * 10) * Math.min(1.6, 0.7 + 0.3 * power);
      s.v.set(Math.cos(a) * sp, up * sp, Math.sin(a) * sp);
      s.m.position.copy(b.pos);
    }
    // close and in sight: shake, and a flash on the screen
    const cam = this.ctx.camera.position;
    const d = this._tmp.copy(b.pos).distanceTo(cam);
    const near = Math.max(0, 1 - d / (radius * 5 + 6 * power));
    if (near > 0) {
      this.ctx.peek('player')?.addTrauma?.(Math.min(1, near * 0.9 * power));
      if (flash) {
        const fwd = this._tmp.subVectors(b.pos, cam).normalize().dot(this.ctx.peek('player')?.forward ?? this._tmp);
        this._flash = Math.max(this._flash, near * (fwd > 0.2 ? 0.55 : 0.25) * Math.min(1.4, power));
      }
    }
  }

  /** A scorch mark (a dark disc on whatever is under the point). */
  scorch(x, y, z, r, life = 10) {
    const s = this.scorches[this._si++ % SCORCH];
    this._tmp.set(x, y, z);
    s.m.position.set(x, this._groundY(this._tmp) + 0.02, z);
    s.m.scale.setScalar(r);
    s.m.rotation.y = this._rand() * Math.PI;
    s.m.visible = true;
    s.t = 0;
    s.life = life;
  }

  _groundY(p) {
    const ph = this.ctx.peek('physics');
    const hit = ph?.raycast?.(p.x, p.y + 0.5, p.z, 0, -1, 0, 6, ph.MASK?.WORLD);
    return hit?.hit ? hit.point.y : p.y;
  }

  update(dt) {
    for (const b of this.blasts) {
      if (b.t > b.life) continue;
      b.t += dt;
      const u = b.t / b.life;
      if (u >= 1) {
        for (const m of [b.core, b.fire, b.ring, b.dome]) m.visible = false;
        for (const s of b.sparks) s.m.visible = false;
        continue;
      }
      const R = b.R;
      // core: a white-hot flash, gone in a tenth of a second
      const c = Math.min(1, b.t / 0.1);
      b.core.scale.setScalar(R * (0.25 + 0.45 * c));
      b.core.material.opacity = Math.max(0, 1 - b.t / 0.14);
      // fireball: swells fast, fades by ~0.4 s
      const f = 1 - Math.pow(1 - Math.min(1, b.t / 0.2), 3);
      b.fire.scale.setScalar(R * (0.4 + 0.75 * f));
      b.fire.material.opacity = Math.max(0, 0.95 * (1 - Math.pow(b.t / 0.6, 2)));
      b.fire.material.color.lerpColors(this._hot, b.color, Math.min(1, b.t / 0.25));
      // shockwave ring along the ground, and a fading dome
      const w = Math.min(1, b.t / 0.4);
      b.ring.scale.setScalar(R * (0.4 + 2.4 * w));
      b.ring.material.opacity = Math.max(0, 0.9 * (1 - w));
      b.dome.scale.setScalar(R * (0.5 + 1.3 * w));
      b.dome.material.opacity = Math.max(0, 0.35 * (1 - w));
      for (const s of b.sparks) {
        if (!s.m.visible) continue;
        s.v.y -= 18 * dt;
        s.m.position.addScaledVector(s.v, dt);
        s.m.lookAt(s.m.position.x + s.v.x, s.m.position.y + s.v.y, s.m.position.z + s.v.z);
        s.m.material.opacity = Math.max(0, 1 - u * 1.2);
      }
    }
    for (const s of this.scorches) {
      if (!s.m.visible) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) s.m.visible = false;
      else s.m.material.opacity = 0.55 * (1 - k * k);
    }
    if (this._flash > 0.001) {
      this.flash.style.opacity = this._flash.toFixed(3);
      this._flash *= Math.exp(-dt * 9);
    } else if (this.flash.style.opacity !== '0') this.flash.style.opacity = '0';
  }

  dispose() {
    this._off?.();
    this.ctx.scene.remove(this.root);
    this.flash.remove();
    for (const g of Object.values(this._geo)) g.dispose();
  }
}
