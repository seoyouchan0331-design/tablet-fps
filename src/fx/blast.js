/**
 * BlastSystem — explosions that read on a tablet, built from sprites
 * (Kenney Particle Pack and Smoke Particle Assets, CC0: public/fx).
 *
 * The particle explosion (fx/explosions.js) is built for the full renderer;
 * on the bright tablet renderer it washes out to a dark smudge, so this
 * system draws what sells a blast there:
 *
 *   a bright flash, then a fireball of turning explosion puffs that swell
 *   and burn out in ~0.7 s
 *   grey smoke rising and spreading for a few seconds
 *   a shockwave ring racing out along the ground
 *   sparks thrown out and falling
 *   a scorch mark left on the ground
 *   a screen flash and camera shake when it is close
 *
 * API (pooled: nothing is allocated per blast):
 *   burst(position, { radius, power, tint, sparks, flash, smoke, ring })
 *   scorch(x, y, z, radius, life)
 *   arcs(position, radius, n)    lightning crackling round a point (the laser's foot)
 *   star(position, size)         a hard star flare (the laser's strike)
 * Normal blending throughout: on a bright scene, added light is just white.
 */
import * as THREE from 'three';

const POOL = 6;
const FIRE = 6;
const SMOKE = 5;
const SPARKS = 24;
const SCORCH = 40;
const ARCS = 12;
const TEX = ['explosion00', 'explosion03', 'explosion06', 'flash00', 'flash03', 'whitePuff05', 'whitePuff15', 'scorch_01', 'circle_03', 'spark_05', 'spark_06', 'star_06'];

export class BlastSystem {
  static id = 'blast';
  static deps = ['world'];

  async init(ctx) {
    this.ctx = ctx;
    this.root = new THREE.Group();
    this.root.name = 'blasts';
    ctx.scene.add(this.root);
    // textures (a missing file only leaves that layer blank)
    const base = (import.meta.env && import.meta.env.BASE_URL) || './';
    const loader = new THREE.TextureLoader();
    this.tex = {};
    for (const n of TEX) {
      const t = loader.load(`${base}fx/${n}.png`, undefined, undefined, () => {});
      t.colorSpace = THREE.SRGBColorSpace;
      this.tex[n] = t;
    }
    this._plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this._sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.45);
    const sprite = (map, color = 0xffffff, order = 11) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, toneMapped: false }));
      s.visible = false;
      s.renderOrder = order; // over the particle smoke
      this.root.add(s);
      return s;
    };
    const flat = (map, color, order = 10) => {
      const m = new THREE.Mesh(this._plane, new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false;
      m.renderOrder = order;
      this.root.add(m);
      return m;
    };
    const fires = [this.tex.explosion00, this.tex.explosion03, this.tex.explosion06];
    this.blasts = [];
    for (let i = 0; i < POOL; i++) {
      this.blasts.push({
        flash: sprite(this.tex.flash00, 0xffffff, 13),
        fire: Array.from({ length: FIRE }, (_, k) => ({ s: sprite(fires[k % 3], 0xffffff, 12), o: new THREE.Vector3(), spin: 0 })),
        smoke: Array.from({ length: SMOKE }, (_, k) => ({ s: sprite(k % 2 ? this.tex.whitePuff05 : this.tex.whitePuff15, 0x9aa0a8, 10), o: new THREE.Vector3(), spin: 0 })),
        ring: flat(this.tex.circle_03, 0xffa25a, 10),
        sparks: Array.from({ length: SPARKS }, () => {
          const m = new THREE.Mesh(this._sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffa83a, transparent: true, depthWrite: false, toneMapped: false }));
          m.visible = false;
          m.renderOrder = 12;
          this.root.add(m);
          return { m, v: new THREE.Vector3() };
        }),
        t: 99, life: 1, R: 3, power: 1, smokeOn: true, pos: new THREE.Vector3(), tint: new THREE.Color(),
      });
    }
    this.scorches = Array.from({ length: SCORCH }, () => ({ m: flat(this.tex.scorch_01, 0x15110d, 9), t: 0, life: 1 }));
    this.arcList = Array.from({ length: ARCS }, (_, k) => ({ s: sprite(k % 2 ? this.tex.spark_05 : this.tex.spark_06, 0xffd2c4, 13), t: 0, life: 0 }));
    this.stars = Array.from({ length: 3 }, () => ({ s: sprite(this.tex.star_06, 0xffe8d8, 14), t: 0, life: 0, size: 1 }));
    this._si = this._bi = this._ai = this._ti = 0;
    this._seed = 1;
    // the screen flash
    this.flash = document.createElement('div');
    Object.assign(this.flash.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 25, opacity: '0', background: 'radial-gradient(circle, rgba(255,240,210,0.95) 0%, rgba(255,150,60,0.55) 55%, rgba(255,90,30,0.25) 100%)' });
    document.body.appendChild(this.flash);
    this._flash = 0;
    this._tmp = new THREE.Vector3();
    this._off = ctx.events.on('explosion', (e) => {
      if (!e?.position) return;
      const r = e.radius ?? 3.5;
      this.burst(e.position, { radius: r, power: 1 });
      this.scorch(e.position.x, e.position.y, e.position.z, r * 0.75);
    });
  }

  _rand() {
    this._seed = (this._seed * 16807) % 2147483647;
    return this._seed / 2147483647;
  }

  /** A blast at `p`. radius (m), power (1 = a grenade), tint (multiplies the fireball's colours; white = as drawn). */
  burst(p, { radius = 3.5, power = 1, tint = 0xffffff, sparks = true, flash = true, smoke = true, ring = true } = {}) {
    const b = this.blasts[this._bi++ % POOL];
    b.pos.set(p.x, p.y, p.z);
    b.t = 0;
    b.R = radius;
    b.power = power;
    b.life = smoke ? 3.2 : 0.9;
    b.smokeOn = smoke;
    b.tint.set(tint);
    b.flash.position.copy(b.pos);
    b.flash.material.rotation = this._rand() * Math.PI * 2;
    b.flash.visible = flash || power >= 1;
    for (const f of b.fire) {
      f.o.set((this._rand() - 0.5) * radius * 0.6, this._rand() * radius * 0.35, (this._rand() - 0.5) * radius * 0.6);
      f.spin = (this._rand() - 0.5) * 2;
      f.s.material.rotation = this._rand() * Math.PI * 2;
      f.s.material.color.copy(b.tint);
      f.s.visible = true;
    }
    for (const sm of b.smoke) {
      sm.o.set((this._rand() - 0.5) * radius * 0.8, this._rand() * radius * 0.3, (this._rand() - 0.5) * radius * 0.8);
      sm.spin = (this._rand() - 0.5) * 0.6;
      sm.s.material.rotation = this._rand() * Math.PI * 2;
      sm.s.material.opacity = 0;
      sm.s.visible = smoke;
    }
    b.ring.position.set(b.pos.x, this._groundY(b.pos) + 0.08, b.pos.z);
    b.ring.visible = ring;
    b.ringOn = ring;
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

  /** A scorch mark on whatever is under the point. */
  scorch(x, y, z, r, life = 12) {
    const s = this.scorches[this._si++ % SCORCH];
    this._tmp.set(x, y, z);
    s.m.position.set(x, this._groundY(this._tmp) + 0.03, z);
    s.m.scale.setScalar(r);
    s.m.rotation.y = this._rand() * Math.PI;
    s.m.visible = true;
    s.t = 0;
    s.life = life;
  }

  /** Lightning crackling round a point: a few arcs, each a flicker long. */
  arcs(p, radius = 3, n = 2) {
    for (let k = 0; k < n; k++) {
      const a = this.arcList[this._ai++ % ARCS];
      const ang = this._rand() * Math.PI * 2, r = radius * (0.3 + 0.7 * this._rand());
      const h = 2 + this._rand() * 2.5;
      a.s.position.set(p.x + Math.cos(ang) * r, p.y + h / 2, p.z + Math.sin(ang) * r);
      a.s.scale.set(h * 0.8, h, 1);
      a.s.material.rotation = (this._rand() - 0.5) * 0.8;
      a.s.material.opacity = 1;
      a.s.visible = true;
      a.t = 0;
      a.life = 0.07 + this._rand() * 0.08;
    }
  }

  /** A hard star flare. */
  star(p, size = 10) {
    const st = this.stars[this._ti++ % this.stars.length];
    st.s.position.set(p.x, p.y + 1, p.z);
    st.s.visible = true;
    st.t = 0;
    st.life = 0.35;
    st.size = size;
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
      const t = b.t, R = b.R;
      if (t >= b.life) {
        b.flash.visible = b.ring.visible = false;
        for (const f of b.fire) f.s.visible = false;
        for (const sm of b.smoke) sm.s.visible = false;
        for (const s of b.sparks) s.m.visible = false;
        continue;
      }
      // the flash: big and white, gone in ~0.15 s
      if (b.flash.visible) {
        b.flash.scale.setScalar(R * (1.6 + 2.2 * Math.min(1, t / 0.08)));
        b.flash.material.opacity = Math.max(0, 1 - t / 0.16);
        if (t > 0.16) b.flash.visible = false;
      }
      // the fireball: puffs swell, rise a little, turn, and burn out by ~0.75 s
      const g = 1 - Math.pow(1 - Math.min(1, t / 0.3), 3);
      for (const f of b.fire) {
        if (!f.s.visible) continue;
        f.s.position.set(b.pos.x + f.o.x * (1 + g), b.pos.y + f.o.y + t * 1.4, b.pos.z + f.o.z * (1 + g));
        f.s.scale.setScalar(R * (0.55 + 1.05 * g));
        f.s.material.rotation += f.spin * dt;
        f.s.material.opacity = t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 0.45);
        if (t > 0.8) f.s.visible = false;
      }
      // smoke: rises and spreads behind the fire, fades over a few seconds
      if (b.smokeOn) {
        const u = Math.max(0, (t - 0.12) / (b.life - 0.12));
        for (const sm of b.smoke) {
          sm.s.position.set(b.pos.x + sm.o.x * (1 + u), b.pos.y + sm.o.y + 0.4 + u * 3.2, b.pos.z + sm.o.z * (1 + u));
          sm.s.scale.setScalar(R * (0.9 + 1.6 * u));
          sm.s.material.rotation += sm.spin * dt;
          sm.s.material.opacity = t < 0.12 ? 0 : 0.7 * Math.min(1, (t - 0.12) / 0.25) * (1 - u);
        }
      }
      // the shockwave along the ground
      const w = Math.min(1, t / 0.45);
      b.ring.visible = b.ringOn && w < 1;
      b.ring.scale.setScalar(R * (0.4 + 2.6 * w));
      b.ring.material.opacity = 0.9 * (1 - w);
      for (const s of b.sparks) {
        if (!s.m.visible) continue;
        s.v.y -= 18 * dt;
        s.m.position.addScaledVector(s.v, dt);
        s.m.lookAt(s.m.position.x + s.v.x, s.m.position.y + s.v.y, s.m.position.z + s.v.z);
        s.m.material.opacity = Math.max(0, 1 - t / 0.9);
        if (t > 0.9) s.m.visible = false;
      }
    }
    for (const s of this.scorches) {
      if (!s.m.visible) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) s.m.visible = false;
      else s.m.material.opacity = 0.85 * (1 - k * k);
    }
    for (const a of this.arcList) {
      if (!a.s.visible) continue;
      a.t += dt;
      if (a.t >= a.life) a.s.visible = false;
      else a.s.material.opacity = 1 - a.t / a.life;
    }
    for (const st of this.stars) {
      if (!st.s.visible) continue;
      st.t += dt;
      const k = st.t / st.life;
      if (k >= 1) st.s.visible = false;
      else {
        st.s.scale.setScalar(st.size * (0.6 + 0.6 * k));
        st.s.material.opacity = 1 - k;
        st.s.material.rotation += dt * 0.8;
      }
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
    this._plane.dispose();
    this._sparkGeo.dispose();
    for (const t of Object.values(this.tex)) t.dispose();
  }
}
