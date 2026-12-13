import * as THREE from 'three';

/**
 * IMPACT effects (weapons/impact.js does the punch and the slam).
 *  punch    an orange flash on the view as it goes, a streak along the path,
 *           a burst ring where it lands; a bigger one and a shake on a wall slam
 *  slam     an orange shockwave ring racing out over the ground to 5 m, a
 *           second fainter one after it, a hard shake
 *  charge   the view's rim warms up while the punch winds up
 * The others see the rings and streaks (impact:remote).
 */

const ORANGE = 0xff7a2a;
const HOT = 0xffc070;
const RINGS = 6;

export class ImpactFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.rings = [];
    this.trails = [];
    this.view = null;
    this.tFlash = Infinity;
    this.charging = false;
    this.chargeT = 0;
    this._from = new THREE.Vector3();
    this.stats = { slams: 0, hits: 0, remote: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:punch', (e) => { this._from.copy(e.from); this.tFlash = 0; this._ensure(); }),
      ev.on('player:punch-end', (e) => this._trail(this._from, e.to ?? this.ctx.peek('player')?.movement?.position)),
      ev.on('impact:punch-hit', (e) => this._hit(e)),
      ev.on('impact:slam', (e) => this._slam(e.position, true)),
      ev.on('impact:charge', (e) => { this.charging = !!e.on; this.chargeT = 0; this._ensure(); }),
      ev.on('impact:remote', (e) => this._remote(e)),
    ];
  }

  _ensure() {
    if (this.rings.length) return;
    const scene = this.ctx.scene;
    const geo = new THREE.RingGeometry(0.85, 1, 48);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      m.userData = { t: 1, life: 0.4, r: 5, peak: 0.8 };
      scene.add(m);
      this.rings.push(m);
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: HOT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      m.userData = { t: 1, life: 0.3 };
      scene.add(m);
      this.trails.push(m);
    }
    const anchor = this.ctx.peek('weapons')?.viewmodel?.anchor;
    if (anchor) {
      const g = new THREE.Group();
      const plane = new THREE.PlaneGeometry(1, 1);
      this.flash = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false }));
      this.flash.position.z = -0.4;
      this.flash.scale.set(2, 1.4, 1);
      this.flash.renderOrder = 53;
      // the wind-up: a warm frame round the edge of the view
      this.rim = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.9, 48), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false }));
      this.rim.position.z = -0.4;
      this.rim.scale.set(1.4, 1, 1);
      this.rim.renderOrder = 52;
      g.add(this.flash, this.rim);
      anchor.add(g);
      this.view = g;
    }
  }

  _ring(pos, r, life, peak, y = 0.05) {
    this._ensure();
    const m = this.rings.find((x) => x.userData.t >= x.userData.life) ?? this.rings[0];
    m.position.set(pos.x, pos.y + y, pos.z);
    m.rotation.set(0, 0, 0);
    Object.assign(m.userData, { t: 0, life, r, peak });
    m.visible = true;
    return m;
  }

  _trail(a, b) {
    if (!a || !b) return;
    this._ensure();
    const m = this.trails.find((x) => x.userData.t >= x.userData.life) ?? this.trails[0];
    const len = a.distanceTo(b);
    if (len < 0.5) return;
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.position.y += 1.1;
    m.lookAt(b.x, b.y + 1.1, b.z);
    m.scale.set(0.08, 0.08, len);
    m.userData.t = 0;
    m.visible = true;
  }

  _shake(k) {
    this.ctx.peek('player')?.addTrauma?.(k);
  }

  _hit(e) {
    this.stats.hits++;
    const m = this._ring(e.point, e.wall ? 2.4 : 1.4, 0.3, 0.9, 0);
    // stand the ring up, facing along the punch
    m.lookAt(m.position.x + e.dir.x, m.position.y + e.dir.y, m.position.z + e.dir.z);
    m.rotateX(Math.PI / 2);
    this._shake(e.wall ? 0.6 : 0.35);
  }

  _slam(p, mine) {
    if (!p) return;
    this.stats.slams++;
    this._ring(p, 5, 0.38, 0.9);
    const second = this._ring(p, 3.5, 0.5, 0.45);
    second.userData.delay = 0.08;
    if (mine) this._shake(0.7);
  }

  _remote(e) {
    if (!e?.avatar?.position) return;
    this.stats.remote++;
    const p = e.avatar.position;
    if (e.kind === 'slam') this._slam(p, false);
    else {
      this._ensure();
      this._remoteFrom = p.clone();
      this._remoteAv = e.avatar;
      this._remoteT = 0;
    }
  }

  update(dt) {
    if (!(dt > 0)) return;
    if (this._remoteAv) {
      this._remoteT += dt;
      if (this._remoteT > 0.25) {
        this._trail(this._remoteFrom, this._remoteAv.position);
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
      m.material.opacity = 0.8 * (1 - k);
      m.scale.x = m.scale.y = 0.08 * (1 - 0.6 * k);
      if (k >= 1) m.visible = false;
    }
    if (this.view) {
      this.tFlash += dt;
      const f = Math.max(0, 1 - this.tFlash / 0.12);
      this.flash.material.opacity = 0.18 * f;
      if (this.charging) this.chargeT += dt;
      const c = this.charging ? Math.min(1, this.chargeT / 1.0) : 0;
      this.rim.material.opacity = 0.22 * c * (0.85 + 0.15 * Math.sin(this.chargeT * 30));
      this.view.visible = f > 0 || c > 0;
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    this.view?.removeFromParent();
    for (const m of this.rings) m.removeFromParent();
    for (const m of this.trails) m.removeFromParent();
  }
}
