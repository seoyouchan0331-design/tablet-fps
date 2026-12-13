import * as THREE from 'three';

/**
 * SEISMIC SLAM landing, the heavy part (fx/impact.js adds sparks, rings, the
 * view flash and the shake). Built once, on first use; everything pooled.
 *
 *   scorch   a dark burn under the landing that lingers, so the glow reads
 *            on a pale floor
 *   fan      a hot band racing forward over the ground in a 120 deg fan
 *   wall     a curtain of fire standing on the fan's front edge, shrinking
 *            as it runs out to 5.5 m
 *   tongues  flame licks thrown up where the front passes
 *   flare    a white-pink flash on the fist's spot
 *   cracks   glowing seams split across the fan, flickering out
 *   debris   chunks of floor kicked up, tumbling down
 *   dust     a grey puff ring rolling out behind the front
 */

const FAN = 2.1; // rad
const REACH = 5.5;
const TONGUES = 20;
const DEBRIS = 14;
const DUST = 10;
const CRACKS = 120;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** a band across v: dark-clear inside, white-hot near the front, orange, then the edge */
const bandTex = () => canvasTex(4, 64, (g, w, h) => {
  const r = g.createLinearGradient(0, h, 0, 0);
  r.addColorStop(0, 'rgba(255,90,40,0)');
  r.addColorStop(0.55, 'rgba(255,110,60,0.35)');
  r.addColorStop(0.82, 'rgba(255,240,230,1)');
  r.addColorStop(0.92, 'rgba(255,150,60,0.9)');
  r.addColorStop(1, 'rgba(255,60,140,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
});

/** fire curtain: hot at the foot, licking streaks, gone at the top */
const curtainTex = () => canvasTex(128, 64, (g, w, h) => {
  const r = g.createLinearGradient(0, h, 0, 0);
  r.addColorStop(0, 'rgba(255,250,240,1)');
  r.addColorStop(0.25, 'rgba(255,170,70,0.95)');
  r.addColorStop(0.6, 'rgba(255,70,130,0.55)');
  r.addColorStop(1, 'rgba(160,40,200,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, w, h);
  // cut tongues into the top: transparent notches
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 14; i++) {
    const x = (i / 14) * w + ((i * 37) % 7);
    const top = h * (0.15 + ((i * 0.618) % 1) * 0.5);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + w / 28, top);
    g.lineTo(x + w / 14, 0);
    g.fill();
  }
});

/** a teardrop flame */
const flameTex = () => canvasTex(32, 64, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h * 0.78, 1, w / 2, h * 0.62, h * 0.6);
  r.addColorStop(0, 'rgba(255,255,245,1)');
  r.addColorStop(0.3, 'rgba(255,190,80,0.95)');
  r.addColorStop(0.65, 'rgba(255,80,120,0.5)');
  r.addColorStop(1, 'rgba(255,60,140,0)');
  g.fillStyle = r;
  g.beginPath();
  g.moveTo(w / 2, 0);
  g.quadraticCurveTo(w, h * 0.7, w / 2, h);
  g.quadraticCurveTo(0, h * 0.7, w / 2, 0);
  g.fill();
});

const softTex = (inner, outer) => canvasTex(64, 64, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, inner);
  r.addColorStop(1, outer);
  g.fillStyle = r;
  g.fillRect(0, 0, w, w);
});

/** a flat fan of quads, inner radius `a` to 1, v=0 inside -> 1 at the rim, facing up, centred on +z */
function fanGeometry(a, seg = 24) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = -FAN / 2 + (FAN * i) / seg;
    const s = Math.sin(t), c = Math.cos(t);
    pos.push(s * a, 0, c * a, s, 0, c);
    uv.push(i / seg, 0, i / seg, 1);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** an open arc wall of radius 1, height 1, over the same fan */
function curtainGeometry(seg = 24) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = -FAN / 2 + (FAN * i) / seg;
    const s = Math.sin(t), c = Math.cos(t);
    pos.push(s, 0, c, s * 1.08, 1, c * 1.08);
    uv.push((i / seg) * 3, 0, (i / seg) * 3, 1);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export class SlamFx {
  constructor(scene) {
    this.scene = scene;
    this.built = false;
    this.t = Infinity;
    this._rng = 7;
    this.stats = { fired: 0 };
  }

  _rand() {
    this._rng = (this._rng * 1664525 + 1013904223) % 4294967296;
    return this._rng / 4294967296;
  }

  _build() {
    this.built = true;
    const add = (opts) => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false, ...opts });
    const g = (this.root = new THREE.Group());
    g.name = 'slam-fx';
    g.visible = false;
    // scorch: plain blending, darkens the floor
    this.scorch = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), add({ map: softTex('rgba(30,10,20,0.95)', 'rgba(30,10,20,0)'), color: 0xffffff }));
    this.scorch.renderOrder = 1;
    // fan band
    this.fan = new THREE.Mesh(fanGeometry(0.55), add({ map: bandTex(), blending: THREE.AdditiveBlending }));
    this.fan.renderOrder = 3;
    // fire curtain
    const ct = curtainTex();
    ct.wrapS = THREE.RepeatWrapping;
    this.curtain = new THREE.Mesh(curtainGeometry(), add({ map: ct, blending: THREE.AdditiveBlending }));
    this.curtain.renderOrder = 4;
    this.curtainTex = ct;
    g.add(this.scorch, this.fan, this.curtain);
    // tongues: two crossed planes each
    const ft = flameTex();
    const plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.tongues = [];
    for (let i = 0; i < TONGUES; i++) {
      const m = add({ map: ft, blending: THREE.AdditiveBlending });
      const t = new THREE.Group();
      const a = new THREE.Mesh(plane, m);
      const b = new THREE.Mesh(plane, m);
      b.rotation.y = Math.PI / 2;
      a.renderOrder = b.renderOrder = 5;
      t.add(a, b);
      t.userData = { m, d: 1, a: 0, h: 1, life: 0.4, t: 1, on: false };
      t.visible = false;
      g.add(t);
      this.tongues.push(t);
    }
    // flare: always faces the camera
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,250,255,1)', 'rgba(255,120,200,0)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.flare.renderOrder = 6;
    g.add(this.flare);
    // debris
    const chunk = new THREE.BoxGeometry(1, 1, 1);
    const stone = new THREE.MeshBasicMaterial({ color: 0x4a4650 });
    const hot = new THREE.MeshBasicMaterial({ color: 0xff8a3a });
    this.debris = [];
    for (let i = 0; i < DEBRIS; i++) {
      const m = new THREE.Mesh(chunk, i % 4 === 0 ? hot : stone);
      m.userData = { v: new THREE.Vector3(), w: new THREE.Vector3(), s: 0.1 };
      m.visible = false;
      g.add(m);
      this.debris.push(m);
    }
    // dust
    const dt = softTex('rgba(200,190,185,0.75)', 'rgba(200,190,185,0)');
    this.dust = [];
    for (let i = 0; i < DUST; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dt, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.renderOrder = 2;
      s.userData = { a: 0 };
      g.add(s);
      this.dust.push(s);
    }
    // cracks: flat glowing ribbons (a line is 1 px: too thin to read)
    this._cp = new Float32Array(CRACKS * 4 * 3);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(this._cp, 3));
    const ci = [];
    for (let i = 0; i < CRACKS; i++) { const k = i * 4; ci.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    cg.setIndex(ci);
    this.cracks = new THREE.Mesh(cg, add({ color: 0xa8ecff, blending: THREE.AdditiveBlending }));
    this.cracks.frustumCulled = false;
    this.cracks.renderOrder = 3;
    g.add(this.cracks);
    this.scene.add(g);
  }

  /** the slam lands at `p`, the player facing `dir` (flat) */
  fire(p, dir) {
    if (!this.built) this._build();
    this.stats.fired++;
    const yaw = Math.atan2(dir.x, dir.z);
    this.p = p.clone();
    this.yaw = yaw;
    this.t = 0;
    this.root.visible = true;
    const y = p.y;
    this.scorch.position.set(p.x + dir.x * 0.8, y + 0.025, p.z + dir.z * 0.8);
    this.fan.position.set(p.x, y + 0.05, p.z);
    this.fan.rotation.set(0, yaw, 0);
    this.curtain.position.set(p.x, y + 0.02, p.z);
    this.curtain.rotation.set(0, yaw, 0);
    this.flare.position.set(p.x + dir.x * 0.6, y + 0.5, p.z + dir.z * 0.6);
    for (const t of this.tongues) {
      const u = t.userData;
      u.a = yaw + (this._rand() - 0.5) * FAN * 0.95;
      u.d = 0.7 + this._rand() * (REACH - 1);
      u.h = (1.1 + this._rand() * 1.4) * (1.15 - u.d / REACH * 0.6);
      u.life = 0.28 + this._rand() * 0.16;
      u.t = -1; // waits for the front
      u.on = false;
      t.position.set(p.x + Math.sin(u.a) * u.d, y, p.z + Math.cos(u.a) * u.d);
      t.rotation.set((this._rand() - 0.5) * 0.3, u.a, 0);
      t.visible = false;
    }
    for (const m of this.debris) {
      const u = m.userData;
      const a = yaw + (this._rand() - 0.5) * FAN * 1.2;
      const sp = 3 + this._rand() * 5;
      u.v.set(Math.sin(a) * sp, 5 + this._rand() * 5, Math.cos(a) * sp);
      u.w.set(this._rand() * 12, this._rand() * 12, this._rand() * 12);
      u.s = 0.07 + this._rand() * 0.13;
      u.t = 0;
      u.ground = y;
      m.position.set(p.x + Math.sin(a) * 0.6, y + 0.15, p.z + Math.cos(a) * 0.6);
      m.scale.setScalar(u.s);
      m.visible = true;
    }
    for (let i = 0; i < this.dust.length; i++) {
      const s = this.dust[i];
      s.userData.a = yaw + ((i / (this.dust.length - 1)) - 0.5) * FAN * 1.1;
    }
    // crack ribbons
    const c = this._cp;
    let n = 0;
    const seg = (x0, z0, x1, z1, wd) => {
      if (n >= CRACKS) return;
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * wd, nz = (dx / l) * wd;
      const yy = y + 0.04;
      c.set([x0 - nx, yy, z0 - nz, x0 + nx, yy, z0 + nz, x1 - nx * 0.6, yy, z1 - nz * 0.6, x1 + nx * 0.6, yy, z1 + nz * 0.6], n * 12);
      n++;
    };
    for (let b = 0; b < 11; b++) {
      const a = yaw + (b / 10 - 0.5) * FAN * 1.05 + (this._rand() - 0.5) * 0.15;
      let x = p.x + Math.sin(a) * 0.5, z = p.z + Math.cos(a) * 0.5;
      const reach = 3.2 + this._rand() * 2.3;
      const steps = 8;
      let wd = 0.07;
      for (let i = 0; i < steps; i++) {
        const ja = a + (this._rand() - 0.5) * 0.8;
        const st = reach / steps;
        const nx = x + Math.sin(ja) * st, nz = z + Math.cos(ja) * st;
        seg(x, z, nx, nz, wd);
        if (this._rand() < 0.3) {
          const fa = ja + (this._rand() < 0.5 ? -1 : 1) * (0.5 + this._rand() * 0.6);
          seg(nx, nz, nx + Math.sin(fa) * st * 0.9, nz + Math.cos(fa) * st * 0.9, wd * 0.6);
        }
        x = nx; z = nz;
        wd *= 0.88;
      }
    }
    for (let i = n * 12; i < CRACKS * 12; i++) c[i] = 0;
    this.cracks.geometry.attributes.position.needsUpdate = true;
    this.cracks.geometry.computeBoundingSphere();
  }

  update(dt) {
    if (!this.built || this.t > 1.8) {
      if (this.built && this.root.visible) this.root.visible = false;
      return;
    }
    this.t += dt;
    const t = this.t;
    // the front runs out fast, then slows
    const front = 0.4 + (REACH - 0.4) * (1 - (1 - Math.min(1, t / 0.32)) ** 2);
    const run = Math.min(1, t / 0.32);
    // scorch: up at once, fades slowly
    const sc = this.scorch;
    sc.scale.set(2.4, 1, 3.0);
    sc.material.opacity = 0.7 * Math.min(1, t / 0.05) * (1 - Math.max(0, (t - 0.5) / 1.3));
    // fan band
    this.fan.scale.setScalar(front);
    this.fan.material.opacity = Math.min(1, t / 0.03) * (1 - Math.max(0, (t - 0.18) / 0.3));
    // curtain: tall at first, sinking as it runs
    const ch = 1.7 * (1 - run * 0.65) * (1 - Math.max(0, (t - 0.3) / 0.15));
    this.curtain.scale.set(front, Math.max(0.01, ch), front);
    this.curtain.material.opacity = Math.max(0, 1 - Math.max(0, (t - 0.24) / 0.2));
    this.curtainTex.offset.x = t * 1.5;
    // tongues fire as the front passes them
    for (const tg of this.tongues) {
      const u = tg.userData;
      if (u.t < 0 && front >= u.d) { u.t = 0; tg.visible = true; }
      if (u.t < 0 || u.t > u.life) { if (u.t > u.life) tg.visible = false; continue; }
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      const h = u.h * Math.min(1, k * 4) * (1 - k * 0.3);
      tg.scale.set(0.5 * u.h * (1 - k * 0.5), h, 1);
      u.m.opacity = 1 - k * k;
    }
    // flare
    const fk = t / 0.22;
    this.flare.material.opacity = fk < 1 ? 1 - fk : 0;
    const fs = 1 + 4.5 * Math.min(1, fk * 2.5);
    this.flare.scale.set(fs, fs * 0.75, 1);
    // debris
    for (const m of this.debris) {
      if (!m.visible) continue;
      const u = m.userData;
      u.t += dt;
      u.v.y -= 22 * dt;
      m.position.addScaledVector(u.v, dt);
      m.rotation.x += u.w.x * dt;
      m.rotation.y += u.w.y * dt;
      if (m.position.y < u.ground + u.s * 0.5 && u.v.y < 0) {
        m.position.y = u.ground + u.s * 0.5;
        u.v.multiplyScalar(0.35);
        u.v.y = -u.v.y * 0.4;
      }
      if (u.t > 1.1) m.scale.setScalar(u.s * Math.max(0, 1 - (u.t - 1.1) / 0.4));
      if (u.t > 1.5) m.visible = false;
    }
    // dust rolls out behind the front
    for (const s of this.dust) {
      const r = front * 0.85;
      const a = s.userData.a;
      s.position.set(this.p.x + Math.sin(a) * r, this.p.y + 0.4, this.p.z + Math.cos(a) * r);
      const sz = 1.2 + t * 2.2;
      s.scale.set(sz, sz * 0.7, 1);
      s.material.opacity = 0.55 * Math.min(1, t / 0.1) * Math.max(0, 1 - t / 1.0);
    }
    // cracks flicker out
    this.cracks.material.opacity = Math.max(0, 1 - Math.max(0, t - 0.1) / 0.8) * (0.65 + 0.35 * Math.abs(Math.sin(t * 53)));
  }

  dispose() {
    this.root?.removeFromParent();
  }
}
