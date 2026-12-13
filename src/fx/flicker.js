import * as THREE from 'three';

/**
 * FLICKER effects (weapons/twin.js does BLINK charges and REWIND).
 *
 * BLINK, first person: a cyan flash and a burst of streaks rushing in from the
 * rim toward the crosshair (0.16 s). In the world: a cyan ghost left where the
 * blink started and a thin line to where it ended; the others see the same.
 * REWIND, first person: the view goes blue, rings close in on the centre and
 * the streaks run backward, for the whole trip (0.5 s). In the world: a chain
 * of fading ghosts along the path.
 */

const CYAN = 0x3fe6ff;
const ICE = 0xb8f6ff;
const BLUE = 0x2a7dff;
const STREAKS = 14;
const GHOSTS = 12;
const RINGS = 3;

export class FlickerFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.view = null;
    this.tb = Infinity; // since my last blink
    this.tr = Infinity; // since my rewind started
    this.rewindT = 0.5;
    this.ghosts = [];
    this.trails = [];
    this._remote = [];
    this._from = new THREE.Vector3();
    this.stats = { blinks: 0, rewinds: 0, remote: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:blink', (e) => this._blink(e)),
      ev.on('player:blink-end', (e) => this._blinkEnd(e)),
      ev.on('player:rewind', (e) => this._rewind(e)),
      ev.on('flicker:remote', (e) => this._remoteStart(e)),
    ];
  }

  /* ------------------------------------------------------ build (lazy) */
  _buildView(anchor) {
    const g = new THREE.Group();
    g.name = 'flicker-view';
    const plane = new THREE.PlaneGeometry(1, 1);
    const mat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false });
    this.streaks = [];
    for (let i = 0; i < STREAKS; i++) {
      const m = new THREE.Mesh(plane, mat(i % 3 === 0 ? ICE : CYAN));
      m.renderOrder = 52;
      const a = (i / STREAKS) * Math.PI * 2 + 0.37 * ((i * 0.618) % 1);
      m.userData = { a, r0: 0.55 + 0.25 * ((i * 0.381) % 1), len: 0.12 + 0.18 * ((i * 0.733) % 1), th: 0.003 + 0.004 * ((i * 0.27) % 1), delay: 0.02 * ((i * 0.53) % 1) };
      m.rotation.z = a;
      g.add(m);
      this.streaks.push(m);
    }
    this.flash = new THREE.Mesh(plane, mat(CYAN));
    this.flash.position.z = -0.4;
    this.flash.scale.set(2, 1.4, 1);
    this.flash.renderOrder = 53;
    this.tint = new THREE.Mesh(plane, mat(BLUE));
    this.tint.position.z = -0.41;
    this.tint.scale.set(2, 1.4, 1);
    this.tint.renderOrder = 50;
    g.add(this.flash, this.tint);
    this.rings = [];
    for (let i = 0; i < RINGS; i++) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.315, 48), mat(ICE));
      r.position.z = -0.4;
      r.renderOrder = 54;
      g.add(r);
      this.rings.push(r);
    }
    g.visible = false;
    anchor.add(g);
    this.view = g;
  }

  _buildWorld() {
    const scene = this.ctx.scene;
    const body = new THREE.CapsuleGeometry(0.28, 1.05, 3, 8);
    body.translate(0, 0.85, 0);
    const head = new THREE.SphereGeometry(0.17, 8, 6);
    head.translate(0, 1.66, 0);
    for (let i = 0; i < GHOSTS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(body, mat), new THREE.Mesh(head, mat));
      grp.visible = false;
      grp.userData = { mat, t: 1, life: 0.45, peak: 0.45 };
      scene.add(grp);
      this.ghosts.push(grp);
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: ICE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      m.userData = { t: 1, life: 0.3 };
      scene.add(m);
      this.trails.push(m);
    }
  }

  _ensure() {
    const anchor = this.ctx.peek('weapons')?.viewmodel?.anchor;
    if (!this.view && anchor) this._buildView(anchor);
    if (!this.ghosts.length) this._buildWorld();
  }

  /* ------------------------------------------------------------ events */
  _blink(e) {
    this._ensure();
    this.tb = 0;
    this.stats.blinks++;
    if (e?.from) {
      this._from.copy(e.from);
      this._ghost(e.from, this.ctx.peek('player')?.movement?.yaw ?? 0, 0.5, 0.4);
    }
  }

  _blinkEnd(e) {
    const p = e?.to ?? this.ctx.peek('player')?.movement?.position;
    if (p) this._trail(this._from, p);
  }

  _rewind(e) {
    this._ensure();
    this.tr = 0;
    this.stats.rewinds++;
    const path = e?.path;
    if (Array.isArray(path)) {
      // ghosts along where I was, the oldest (where I land) last
      const n = Math.min(GHOSTS - 2, path.length);
      for (let i = 0; i < n; i++) {
        const q = path[Math.floor((i * (path.length - 1)) / Math.max(1, n - 1))];
        const at = q.x !== undefined ? q : { x: q[0], y: q[1], z: q[2] };
        this._ghost(at, 0, 0.3, 0.5 + 0.03 * i);
      }
    }
  }

  _remoteStart(e) {
    if (!e?.avatar?.position) return;
    this._ensure();
    const av = e.avatar;
    const yaw = av.root?.rotation?.y ?? 0;
    this._ghost(av.position, yaw, 0.5, 0.4);
    this._remote.push({ avatar: av, t: 0, acc: 0, kind: e.kind, from: av.position.clone() });
    this.stats.remote++;
  }

  _ghost(pos, yaw, peak, life) {
    const g = this.ghosts.find((x) => x.userData.t >= x.userData.life) ?? this.ghosts[0];
    g.position.set(pos.x, pos.y, pos.z);
    g.rotation.set(0, yaw, 0);
    g.userData.t = 0;
    g.userData.peak = peak;
    g.userData.life = life;
    g.visible = true;
  }

  _trail(a, b) {
    const m = this.trails.find((x) => x.userData.t >= x.userData.life) ?? this.trails[0];
    const len = a.distanceTo(b);
    if (len < 0.5) return;
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.position.y += 1.0;
    m.lookAt(b.x, b.y + 1.0, b.z);
    m.scale.set(0.04, 0.04, len);
    m.userData.t = 0;
    m.visible = true;
  }

  /* ------------------------------------------------------------ update */
  update(dt) {
    if (!(dt > 0)) return;
    this._updateView(dt);
    for (let i = this._remote.length - 1; i >= 0; i--) {
      const r = this._remote[i];
      r.t += dt;
      r.acc += dt;
      const span = r.kind === 'rewind' ? 0.5 : 0.12;
      if (r.kind === 'rewind' && r.acc >= 0.06) {
        r.acc = 0;
        this._ghost(r.avatar.position, r.avatar.root?.rotation?.y ?? 0, 0.3, 0.5);
      }
      if (r.t >= span) {
        if (r.kind !== 'rewind') this._trail(r.from, r.avatar.position);
        this._remote.splice(i, 1);
      }
    }
    for (const g of this.ghosts) {
      const u = g.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      u.mat.opacity = u.peak * (1 - k) * (1 - k);
      if (k >= 1) g.visible = false;
    }
    for (const m of this.trails) {
      const u = m.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      m.material.opacity = 0.8 * (1 - k);
      m.scale.x = m.scale.y = 0.04 * (1 - 0.6 * k);
      if (k >= 1) m.visible = false;
    }
  }

  _updateView(dt) {
    if (!this.view) return;
    const B = 0.16;
    const R = this.rewindT;
    if (this.tb > B && this.tr > R) {
      this.view.visible = false;
      return;
    }
    this.tb += dt;
    this.tr += dt;
    this.view.visible = true;
    const blink = this.tb <= B;
    const rew = this.tr <= R;
    // streaks: inward for a blink, outward (time running back) for a rewind
    for (const s of this.streaks) {
      const u = s.userData;
      let op = 0;
      let r = u.r0;
      if (blink) {
        const k = Math.max(0, Math.min(1, (this.tb - u.delay) / (B - 0.03)));
        r = u.r0 * (1 - 0.75 * k);
        op = Math.sin(Math.PI * k) * 0.85;
      } else if (rew) {
        const k = (this.tr * 2.2 + u.delay * 10) % 1;
        r = 0.12 + u.r0 * k;
        op = Math.sin(Math.PI * k) * 0.55;
      }
      s.material.color.setHex(rew && !blink ? (u.len > 0.2 ? ICE : BLUE) : u.len > 0.22 ? ICE : CYAN);
      s.position.set(Math.cos(u.a) * r, Math.sin(u.a) * r * 0.7, -0.4);
      s.scale.set(u.len, u.th, 1);
      s.material.opacity = op;
    }
    const fk = blink ? Math.max(0, 1 - this.tb / 0.1) : 0;
    this.flash.material.opacity = 0.22 * fk;
    if (rew) {
      const k = this.tr / R;
      this.tint.material.opacity = 0.2 * Math.sin(Math.PI * Math.min(1, k * 1.1));
      for (let i = 0; i < RINGS; i++) {
        const kk = (k * 2 + i / RINGS) % 1; // closing in, one after another
        const s = 2.4 * (1 - kk) + 0.2;
        this.rings[i].scale.set(s * 1.4, s, 1);
        this.rings[i].material.opacity = 0.6 * Math.sin(Math.PI * kk) * (1 - k * 0.5);
      }
    } else {
      this.tint.material.opacity = 0;
      for (const r of this.rings) r.material.opacity = 0;
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    this.view?.removeFromParent();
    for (const g of this.ghosts) g.removeFromParent();
    for (const m of this.trails) m.removeFromParent();
  }
}
