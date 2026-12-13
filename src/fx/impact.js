import * as THREE from 'three';
import { SlamFx } from './slam.js';

/**
 * IMPACT effects (weapons/impact.js does the punch and the slam).
 * Timed from the two reference clips, frame by frame (0.1 s a frame):
 *
 *  charge   lightning crawls over the gauntlet, thicker the longer it is held;
 *           hot flecks rush in past the eye; the view's rim warms up
 *  punch    speed lines tear past the edges of the view, a flame trail and
 *           arcs ride the fist; on a hit a burst of sparks and a ring stood up
 *           along the punch, a bigger burst and a hard shake on a wall slam
 *  leap     the gauntlet arcs while it is raised
 *  slam     a white-hot flash on the ground ahead, a fan of flame tongues
 *           thrown forward out to 5 m, electric cracks across the ground that
 *           fade over half a second, embers rising, shockwave rings, a shake
 * The others see the rings, sparks and trails (impact:remote).
 */

const ORANGE = 0xff7a2a;
const HOT = 0xffc070;
const MAGENTA = 0xff3c8c;
const WHITE = 0xfff1e0;
const ARC = 0xffe2b8;
const ARC2 = 0x8fdcff;
const CRACK = 0x9fe4ff;
const RINGS = 6;
const SPARKS = 220;
const SHARDS = 16;
const CRACK_SEGS = 96;
const ARC_SEGS = 24;
const FLECKS = 18;
const SPEED = 22;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Color();
const _r = new THREE.Vector3();

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ImpactFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.rings = [];
    this.trails = [];
    this.view = null;
    this.tFlash = Infinity;
    this.flashColor = ORANGE;
    this.flashPeak = 0.18;
    this.charging = false;
    this.chargeT = 0;
    this.tRush = Infinity;
    this.leaping = false;
    this._from = new THREE.Vector3();
    this._rng = 1;
    this.stats = { slams: 0, hits: 0, remote: 0, sparks: 0, arcs: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:punch', (e) => this._punchStart(e)),
      ev.on('player:punch-end', (e) => { this.tRush = Math.max(this.tRush, 0.22); this._trail(this._from, e.to ?? this.ctx.peek('player')?.movement?.position); }),
      ev.on('impact:punch-hit', (e) => this._hit(e)),
      ev.on('impact:slam', (e) => this._slam(e.position, e.dir, true)),
      ev.on('impact:charge', (e) => { this.charging = !!e.on; this.chargeT = 0; this._ensure(); }),
      ev.on('player:leap', () => { this.leaping = true; this._ensure(); }),
      ev.on('player:leap-land', () => { this.leaping = false; }),
      ev.on('impact:remote', (e) => this._remote(e)),
      ev.on('impact:wallslam', (e) => this._wallHit(e.point)),
    ];
  }

  _rand() {
    // a small LCG: the effect needs no game rng
    this._rng = (this._rng * 1664525 + 1013904223) % 4294967296;
    return this._rng / 4294967296;
  }

  /* ------------------------------------------------------------ build (lazy) */
  _ensure() {
    if (this.rings.length) return;
    const scene = this.ctx.scene;
    const add = (color, blending = THREE.AdditiveBlending) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.RingGeometry(0.85, 1, 48);
    ring.rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(ring, add(i % 2 ? HOT : ORANGE));
      m.visible = false;
      m.userData = { t: 1, life: 0.4, r: 5, peak: 0.8 };
      scene.add(m);
      this.rings.push(m);
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(box, add(i ? MAGENTA : HOT));
      m.visible = false;
      m.userData = { t: 1, life: 0.32 };
      scene.add(m);
      this.trails.push(m);
    }
    // sparks and embers: one Points cloud
    const pg = new THREE.BufferGeometry();
    this._sp = new Float32Array(SPARKS * 3);
    this._sc = new Float32Array(SPARKS * 3);
    this._sv = new Float32Array(SPARKS * 3);
    this._sl = new Float32Array(SPARKS * 2); // age, life
    this._sg = new Float32Array(SPARKS); // gravity
    for (let i = 0; i < SPARKS; i++) { this._sl[i * 2] = 1; this._sl[i * 2 + 1] = 0; this._sp[i * 3 + 1] = -9999; }
    pg.setAttribute('position', new THREE.BufferAttribute(this._sp, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(this._sc, 3));
    this._sparkGeo = pg;
    this.sparks = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.16, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    scene.add(this.sparks);
    this._sparkNext = 0;
    this.slamFx = new SlamFx(scene);

    const vm = this.ctx.peek('weapons')?.viewmodel;
    const anchor = vm?.anchor;
    if (anchor) {
      const g = new THREE.Group();
      g.name = 'impact-view';
      const plane = new THREE.PlaneGeometry(1, 1);
      const flat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false });
      this.flash = new THREE.Mesh(plane, flat(ORANGE));
      this.flash.position.z = -0.4;
      this.flash.scale.set(2, 1.4, 1);
      this.flash.renderOrder = 53;
      // the wind-up: a warm frame round the edge of the view
      this.rim = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.9, 48), flat(ORANGE));
      this.rim.position.z = -0.4;
      this.rim.scale.set(1.4, 1, 1);
      this.rim.renderOrder = 52;
      g.add(this.flash, this.rim);
      // speed lines: thin streaks round the edge, flying back past the eye
      this.speed = [];
      for (let i = 0; i < SPEED; i++) {
        const m = new THREE.Mesh(plane, flat(i % 4 === 0 ? HOT : WHITE));
        m.renderOrder = 54;
        const a = (i / SPEED) * Math.PI * 2 + 0.41 * ((i * 0.618) % 1);
        m.userData = { a, r0: 0.42 + 0.22 * ((i * 0.381) % 1), len: 0.1 + 0.16 * ((i * 0.733) % 1), ph: (i * 0.29) % 1 };
        m.rotation.z = a;
        g.add(m);
        this.speed.push(m);
      }
      // flecks: small hot dashes drawn in toward the fist while it charges
      this.flecks = [];
      for (let i = 0; i < FLECKS; i++) {
        const m = new THREE.Mesh(plane, flat(i % 3 ? HOT : MAGENTA));
        m.renderOrder = 54;
        m.userData = { ph: (i * 0.437) % 1, a: (i * 2.399) % (Math.PI * 2), r: 0.25 + 0.3 * ((i * 0.577) % 1) };
        g.add(m);
        this.flecks.push(m);
      }
      g.visible = false;
      anchor.add(g);
      this.view = g;
      // lightning on the gauntlet itself
      const ag = new THREE.BufferGeometry();
      this._ap = new Float32Array(ARC_SEGS * 6);
      ag.setAttribute('position', new THREE.BufferAttribute(this._ap, 3));
      this.arcs = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ color: ARC, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
      this.arcs.renderOrder = 60;
      this.arcs.frustumCulled = false;
      this.arcs.visible = false;
      this._arcT = 0;
    }
  }

  /** put the arcs on the gun now in hand (they ride its clips) */
  _arcHost() {
    const w = this.ctx.peek('weapons')?.viewmodel?.active;
    if (!w?.group || !this.arcs) return null;
    if (this.arcs.parent !== w.group) w.group.add(this.arcs);
    return w;
  }

  /** a few jagged bolts over the gauntlet's skin, in gun space */
  _bolts(k) {
    const n = Math.max(1, Math.round(1 + 3 * k));
    const p = this._ap;
    let s = 0;
    for (let b = 0; b < n && s < ARC_SEGS; b++) {
      // from the knuckles back along the forearm, round the sides
      let x = (this._rand() - 0.5) * 0.12, y = (this._rand() - 0.3) * 0.1, z = -0.13 + this._rand() * 0.06;
      const steps = 6;
      const zEnd = 0.05 + this._rand() * 0.2;
      for (let i = 0; i < steps && s < ARC_SEGS; i++, s++) {
        const nx = x + (this._rand() - 0.5) * 0.05 * (1 + k);
        const ny = y + (this._rand() - 0.5) * 0.05 * (1 + k);
        const nz = z + (zEnd - z) / (steps - i);
        p.set([x, y, z, nx, ny, nz], s * 6);
        x = nx; y = ny; z = nz;
      }
    }
    this.arcs.geometry.setDrawRange(0, s * 2);
    this.arcs.geometry.attributes.position.needsUpdate = true;
    this.arcs.material.color.setHex(this._rand() < 0.3 ? ARC2 : ARC);
    this.stats.arcs++;
  }

  /* ------------------------------------------------------------- pieces */
  _ring(pos, r, life, peak, y = 0.05) {
    this._ensure();
    const m = this.rings.find((x) => x.userData.t >= x.userData.life) ?? this.rings[0];
    m.position.set(pos.x, pos.y + y, pos.z);
    m.rotation.set(0, 0, 0);
    Object.assign(m.userData, { t: 0, life, r, peak, delay: 0 });
    m.visible = true;
    return m;
  }

  _trail(a, b) {
    if (!a || !b) return;
    this._ensure();
    const len = a.distanceTo(b);
    if (len < 0.5) return;
    // a hot core and a magenta sheath
    for (let i = 0; i < 2; i++) {
      const m = this.trails.find((x) => x.userData.t >= x.userData.life) ?? this.trails[i];
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.position.y += 1.1;
      m.lookAt(b.x, b.y + 1.1, b.z);
      m.userData.w = i ? 0.22 : 0.08;
      m.scale.set(m.userData.w, m.userData.w, len);
      m.userData.t = 0;
      m.visible = true;
    }
  }

  /** `n` sparks from `p`, thrown along `dir` (null: every way) */
  _burst(p, n, dir, speed, spread, colors, gravity = -9, life = 0.5) {
    this._ensure();
    this.sparks.visible = true;
    for (let j = 0; j < n; j++) {
      const i = this._sparkNext;
      this._sparkNext = (i + 1) % SPARKS;
      _r.set(this._rand() - 0.5, this._rand() - 0.5, this._rand() - 0.5).normalize();
      if (dir) _r.multiplyScalar(spread).add(dir).normalize();
      const v = speed * (0.4 + 0.6 * this._rand());
      this._sp.set([p.x, p.y, p.z], i * 3);
      this._sv.set([_r.x * v, _r.y * v, _r.z * v], i * 3);
      _c.setHex(colors[j % colors.length]);
      this._sc.set([_c.r, _c.g, _c.b], i * 3);
      this._sl[i * 2] = 0;
      this._sl[i * 2 + 1] = life * (0.6 + 0.6 * this._rand());
      this._sg[i] = gravity;
    }
    this.stats.sparks += n;
  }

  _shake(k) {
    this.ctx.peek('player')?.addTrauma?.(k);
  }

  _viewFlash(color, peak) {
    this._ensure();
    this.tFlash = 0;
    this.flashColor = color;
    this.flashPeak = peak;
    this.flash?.material.color.setHex(color);
  }

  /* ------------------------------------------------------------- events */
  _punchStart(e) {
    this._from.copy(e.from);
    this._viewFlash(ORANGE, 0.16);
    this.tRush = 0;
  }

  _hit(e) {
    this.stats.hits++;
    const m = this._ring(e.point, e.wall ? 2.6 : 1.6, 0.32, 0.95, 0);
    // stand the ring up, facing along the punch
    m.lookAt(m.position.x + e.dir.x, m.position.y + e.dir.y, m.position.z + e.dir.z);
    m.rotateX(Math.PI / 2);
    this._burst(e.point, e.wall ? 60 : 36, e.dir, 9 + 5 * (e.charge ?? 0), 1.1, [HOT, ORANGE, MAGENTA, WHITE], -6, 0.45);
    this._viewFlash(WHITE, e.wall ? 0.3 : 0.2);
    this._shake(e.wall ? 0.65 : 0.4);
  }

  /** a knocked body slammed into a wall */
  _wallHit(p) {
    if (!p) return;
    this._ensure();
    this.stats.walls = (this.stats.walls ?? 0) + 1;
    _a.set(p.x, p.y + 1, p.z);
    this._burst(_a, 70, null, 10, 1, [HOT, ORANGE, WHITE, MAGENTA], -8, 0.55);
    this._burst(_a, 24, _b.set(0, 1, 0), 4, 1.4, [ORANGE, HOT], -2, 0.8);
    const m = this._ring(_a, 2.8, 0.34, 1, 0);
    const me = this.ctx.peek('player')?.movement?.position;
    if (me) {
      m.lookAt(me.x, me.y + 1.4, me.z);
      m.rotateX(Math.PI / 2);
      const d = Math.hypot(me.x - p.x, me.z - p.z);
      if (d < 16) this._shake(0.55 * (1 - d / 16) + 0.1);
    }
    this._ring(p, 3.2, 0.42, 0.7);
  }

  _slam(p, dir, mine) {
    if (!p) return;
    this._ensure();
    this.stats.slams++;
    const fwd = _b.set(dir?.x ?? 0, 0, dir?.z ?? -1);
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    this.slamFx.fire(p, fwd);
    // embers rising, sparks thrown forward
    _a.set(p.x + fwd.x * 1.2, p.y + 0.2, p.z + fwd.z * 1.2);
    this._burst(_a, 50, _b.set(fwd.x * 0.8, 0.6, fwd.z * 0.8), 9, 1.3, [ORANGE, HOT, MAGENTA, WHITE], -7, 0.6);
    this._burst(_a, 30, _b.set(0, 1, 0), 3, 1.6, [ORANGE, HOT], 1.5, 0.9);
    // shockwave rings
    this._ring(p, 5, 0.38, 0.9);
    const second = this._ring(p, 3.5, 0.5, 0.45);
    second.userData.delay = 0.08;
    if (mine) {
      this._viewFlash(0xffe6f6, 0.42);
      this._shake(0.75);
    }
  }

  _remote(e) {
    if (!e?.avatar?.position) return;
    this.stats.remote++;
    const p = e.avatar.position;
    if (e.kind === 'slam') {
      const yaw = e.avatar.rotation?.y ?? 0;
      this._slam(p, _a.set(-Math.sin(yaw), 0, -Math.cos(yaw)).clone(), false);
    } else {
      this._ensure();
      this._remoteFrom = p.clone();
      this._remoteAv = e.avatar;
      this._remoteT = 0;
    }
  }

  /* ------------------------------------------------------------- update */
  update(dt) {
    if (!(dt > 0)) return;
    if (this._remoteAv) {
      this._remoteT += dt;
      if (this._remoteT > 0.25) {
        this._trail(this._remoteFrom, this._remoteAv.position);
        _a.copy(this._remoteAv.position);
        _a.y += 1.1;
        this._burst(_a, 24, null, 7, 1, [HOT, ORANGE, MAGENTA], -6, 0.4);
        this._remoteAv = null;
      }
    }
    for (const m of this.rings) {
      const u = m.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const tt = u.t - (u.delay ?? 0);
      if (tt < 0) { m.material.opacity = 0; continue; }
      const k = Math.min(1, tt / (u.life - (u.delay ?? 0)));
      const s = 0.3 + u.r * (1 - (1 - k) * (1 - k));
      m.scale.set(s, s, s);
      m.material.opacity = u.peak * (1 - k);
      if (u.t >= u.life) { m.visible = false; u.delay = 0; }
    }
    for (const m of this.trails) {
      const u = m.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      m.material.opacity = 0.75 * (1 - k);
      m.scale.x = m.scale.y = (u.w ?? 0.08) * (1 - 0.6 * k);
      if (k >= 1) m.visible = false;
    }
    if (this.slamFx) this._updateWorld(dt);
    this._updateView(dt);
  }

  _updateWorld(dt) {
    this.slamFx.update(dt);
    if (this.sparks.visible) {
      let any = false;
      const P = this._sp, V = this._sv, L = this._sl, C = this._sc;
      for (let i = 0; i < SPARKS; i++) {
        if (L[i * 2] >= L[i * 2 + 1]) continue;
        any = true;
        L[i * 2] += dt;
        const o = i * 3;
        V[o + 1] += this._sg[i] * dt;
        const drag = 1 - 2.2 * dt;
        V[o] *= drag; V[o + 1] *= drag; V[o + 2] *= drag;
        P[o] += V[o] * dt; P[o + 1] += V[o + 1] * dt; P[o + 2] += V[o + 2] * dt;
        if (L[i * 2] >= L[i * 2 + 1]) { P[o + 1] = -9999; C[o] = C[o + 1] = C[o + 2] = 0; }
        else {
          const f = 1 - (dt * 1.6) / Math.max(0.05, L[i * 2 + 1]);
          C[o] *= f; C[o + 1] *= f; C[o + 2] *= f;
        }
      }
      this._sparkGeo.attributes.position.needsUpdate = true;
      this._sparkGeo.attributes.color.needsUpdate = true;
      if (!any) this.sparks.visible = false;
    }
  }

  _updateView(dt) {
    if (!this.view) return;
    this.tFlash += dt;
    const f = Math.max(0, 1 - this.tFlash / 0.14);
    this.flash.material.opacity = this.flashPeak * f;
    if (this.charging) this.chargeT += dt;
    const c = this.charging ? Math.min(1, this.chargeT / 1.0) : 0;
    this.rim.material.opacity = 0.24 * c * (0.85 + 0.15 * Math.sin(this.chargeT * 30));
    // speed lines through the rush (and a little after)
    this.tRush += dt;
    const rush = this.tRush < 0.34 ? Math.min(1, this.tRush / 0.04) * (1 - Math.max(0, this.tRush - 0.22) / 0.12) : 0;
    for (const m of this.speed) {
      const u = m.userData;
      const ph = (u.ph + this.tRush * 3.2) % 1;
      const r = u.r0 + 0.35 * ph;
      m.position.set(Math.cos(u.a) * r, Math.sin(u.a) * r * 0.72, -0.4);
      m.scale.set(u.len * (0.6 + rush), 0.004, 1);
      m.material.opacity = rush * 0.55 * (1 - ph);
      m.visible = rush > 0;
    }
    // flecks rushing in toward the fist while it charges
    for (const m of this.flecks) {
      const u = m.userData;
      const ph = (u.ph + this.chargeT * (1.4 + c)) % 1;
      const r = u.r * (1 - ph) + 0.02;
      const x = 0.2 + Math.cos(u.a) * r, y = -0.06 + Math.sin(u.a) * r * 0.7;
      m.position.set(x, y, -0.4);
      m.rotation.z = u.a;
      m.scale.set(0.03 + 0.03 * c, 0.003, 1);
      m.material.opacity = c * 0.75 * Math.sin(ph * Math.PI);
      m.visible = c > 0;
    }
    this.view.visible = f > 0 || c > 0 || rush > 0;
    // lightning on the gauntlet: charging, rushing, raised in the leap
    const arcK = this.charging ? 0.25 + 0.75 * c : rush > 0 ? 1 : this.leaping ? 0.5 : 0;
    if (this.arcs) {
      if (arcK > 0 && this._arcHost()) {
        this._arcT -= dt;
        if (this._arcT <= 0) {
          this._arcT = 0.045 + 0.03 * this._rand();
          this._bolts(arcK);
        }
        this.arcs.material.opacity = Math.min(1, 0.35 + 0.65 * arcK) * (0.6 + 0.4 * this._rand());
        this.arcs.visible = true;
      } else this.arcs.visible = false;
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    this.view?.removeFromParent();
    this.arcs?.removeFromParent();
    for (const m of this.rings) m.removeFromParent();
    for (const m of this.trails) m.removeFromParent();
    this.slamFx?.dispose();
    this.sparks?.removeFromParent();
  }
}
