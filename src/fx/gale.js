import * as THREE from 'three';

/**
 * GALE CUT effects (weapons/gale.js does the rush and the hits).
 *
 * First person, timed off the reference frame by frame (30 fps):
 *   0.00  the star hand drops away (its 'gale' clip)
 *   0.00  a blade arm whips in from the left across the bottom of the view,
 *         edge glowing, three fading copies behind it (the afterimage)
 *   0.03  horizontal green-yellow speed streaks at chest height, sliding
 *         the way the cut goes and fading out on the right
 *   0.05  passing through: a green flash over the view with a ring at its rim
 *   0.20  the blade is gone; the streaks die out by 0.3
 * In the world: a fading streak along the path; the others also see green
 * ghosts of the body left along it (not drawn for yourself: you are inside them).
 */

const GREEN = 0x2fdc2a;
const LIME = 0x8cff2a;
const ARM_T = 0.2; // the blade arm's whole pass
const STREAKS = 12;
const GHOSTS = 10;

function additive(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
}

/** A curved blade, flat in its local xy plane, from the hilt (origin) out along +x. */
function bladeGeometry(len, wide) {
  const s = new THREE.Shape();
  s.moveTo(0, -wide * 0.5);
  s.quadraticCurveTo(len * 0.55, -wide * 0.2, len, wide * 0.9);
  s.quadraticCurveTo(len * 0.5, wide * 0.55, 0, wide * 0.5);
  s.lineTo(0, -wide * 0.5);
  return new THREE.ShapeGeometry(s, 6);
}

export class GaleFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.t = Infinity; // time since my rush started (first-person layer)
    this.view = null;
    this.ghosts = [];
    this.trails = [];
    this._remote = []; // { avatar, t, last, from }
    this._spawnAcc = 0;
    this._from = new THREE.Vector3();
    this.stats = { rushes: 0, ghosts: 0, remote: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:gale', (e) => this._start(e)),
      ev.on('player:gale-end', () => this._end()),
      ev.on('gale:remote', (e) => this._remoteStart(e)),
    ];
  }

  /* ------------------------------------------------------ build (lazy) */
  _buildView(anchor) {
    const g = new THREE.Group();
    g.name = 'gale-view';
    g.renderOrder = 50;
    // the arm: a pivot under the eye, the forearm reaching forward, a fist, the blade trailing back from it
    const dark = new THREE.MeshBasicMaterial({ color: 0x23282f, depthTest: false, depthWrite: false, fog: false });
    const plate = new THREE.MeshBasicMaterial({ color: 0x58606b, depthTest: false, depthWrite: false, fog: false });
    const makeArm = (bodyMat, edgeMat, bladeOnly = false) => {
      const pivot = new THREE.Group();
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.36), bodyMat);
      fore.position.set(0, 0, -0.2);
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.065, 0.065), bodyMat === dark ? plate : bodyMat);
      fist.position.set(0, 0.005, -0.4);
      fore.visible = fist.visible = !bladeOnly;
      const blade = new THREE.Mesh(bladeGeometry(0.58, 0.05), bodyMat);
      const edge = new THREE.Mesh(bladeGeometry(0.6, 0.022), edgeMat);
      for (const b of [blade, edge]) {
        // out of the fist, trailing back against the swing and rising a little
        b.position.set(0, 0.02, -0.41);
        b.rotation.set(-1.25, 0.15, Math.PI - 0.25);
      }
      edge.position.y += 0.012;
      pivot.add(fore, fist, blade, edge);
      for (const m of [fore, fist, blade, edge]) m.renderOrder = 51;
      return pivot;
    };
    this.arm = makeArm(dark, additive(GREEN, 0.95));
    this.arm.position.set(0.02, -0.17, -0.06);
    g.add(this.arm);
    // the afterimage: green copies of the blade lagging behind the swing
    this.armGhosts = [0.28, 0.56, 0.84].map((lag, i) => {
      const m = additive(GREEN, 0.0);
      const a = makeArm(m, m, true);
      a.position.copy(this.arm.position);
      a.userData = { lag, mat: m, peak: [0.3, 0.18, 0.09][i] };
      g.add(a);
      return a;
    });
    // speed streaks
    const plane = new THREE.PlaneGeometry(1, 1);
    this.streaks = [];
    for (let i = 0; i < STREAKS; i++) {
      // plain (not additive) blending: additive green on a pale wall washes out to white
      const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? LIME : GREEN, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false }));
      m.renderOrder = 52;
      const k = (i * 0.618) % 1;
      m.userData = { y: -0.1 + 0.16 * ((i * 0.381) % 1), x0: -1.6 + 1.4 * k, len: 0.5 + 0.9 * ((i * 0.733) % 1), th: 0.004 + 0.009 * ((i * 0.27) % 1), delay: 0.015 + 0.04 * ((i * 0.53) % 1) };
      g.add(m);
      this.streaks.push(m);
    }
    // the flash and its ring
    const tint = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false });
    this.flash = new THREE.Mesh(plane, tint(GREEN));
    this.flash.position.z = -0.4;
    this.flash.scale.set(2, 1.4, 1);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.33, 48), tint(LIME));
    this.ring.position.z = -0.4;
    this.flash.renderOrder = 53;
    this.ring.renderOrder = 54;
    g.add(this.flash, this.ring);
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
      const mat = new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(body, mat), new THREE.Mesh(head, mat));
      grp.visible = false;
      grp.userData = { mat, t: 1, life: 0.38 };
      scene.add(grp);
      this.ghosts.push(grp);
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      m.userData = { t: 1, life: 0.35 };
      scene.add(m);
      this.trails.push(m);
    }
  }

  /* ------------------------------------------------------------ events */
  _start(e) {
    const anchor = this.ctx.peek('weapons')?.viewmodel?.anchor;
    if (!this.view && anchor) this._buildView(anchor);
    if (!this.ghosts.length) this._buildWorld();
    this.t = 0;
    this._spawnAcc = 1; // a ghost right where it starts
    this._from.copy(e.from);
    this.stats.rushes++;
  }

  _end() {
    const p = this.ctx.peek('player')?.movement?.position;
    if (p) this._trail(this._from, p);
  }

  _remoteStart(e) {
    if (!e?.avatar?.position) return;
    if (!this.ghosts.length) this._buildWorld();
    this._remote.push({ avatar: e.avatar, t: 0, acc: 1, from: e.avatar.position.clone() });
    this.stats.remote++;
  }

  _ghost(pos, yaw) {
    const g = this.ghosts.find((x) => x.userData.t >= x.userData.life) ?? this.ghosts[0];
    g.position.copy(pos);
    g.rotation.set(0, yaw, 0);
    g.userData.t = 0;
    g.visible = true;
    this.stats.ghosts++;
  }

  _trail(a, b) {
    const m = this.trails.find((x) => x.userData.t >= x.userData.life) ?? this.trails[0];
    const len = a.distanceTo(b);
    if (len < 0.5) return;
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.position.y += 1.0;
    m.lookAt(b.x, b.y + 1.0, b.z);
    m.scale.set(0.05, 0.05, len);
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
      if (r.acc >= 0.035 && r.t < 0.22) {
        r.acc = 0;
        this._ghost(r.avatar.position, r.avatar.root?.rotation?.y ?? 0);
      }
      if (r.t >= 0.22) {
        this._trail(r.from, r.avatar.position);
        this._remote.splice(i, 1);
      }
    }
    for (const g of this.ghosts) {
      const u = g.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      u.mat.opacity = 0.42 * (1 - k) * (1 - k);
      if (k >= 1) g.visible = false;
    }
    for (const m of this.trails) {
      const u = m.userData;
      if (u.t >= u.life) continue;
      u.t += dt;
      const k = Math.min(1, u.t / u.life);
      m.material.opacity = 0.7 * (1 - k);
      m.scale.x = m.scale.y = 0.05 * (1 - 0.6 * k);
      if (k >= 1) m.visible = false;
    }
  }

  _updateView(dt) {
    if (!this.view) return;
    if (this.t > 0.32) {
      this.view.visible = false;
      return;
    }
    this.t += dt;
    const t = this.t;
    this.view.visible = true;
    // the arm: in from the left, across, out to the right (fast through the middle)
    const swing = (tt) => {
      const k = Math.max(0, Math.min(1, tt / 0.09));
      const e = 1 - (1 - k) * (1 - k); // fast start, slowing as it leaves
      return 1.25 - 2.75 * e - Math.max(0, tt - 0.09) * 3; // radians about the eye's vertical
    };
    const armOn = t < ARM_T;
    this.arm.visible = armOn;
    this.arm.rotation.set(0.05, swing(t), 0.25);
    for (const a of this.armGhosts) {
      const u = a.userData;
      const tt = t - u.lag * 0.04;
      a.visible = armOn && tt > 0;
      a.rotation.set(0.05, swing(tt), 0.25);
      u.mat.opacity = u.peak * (1 - t / ARM_T);
    }
    for (const s of this.streaks) {
      const u = s.userData;
      const tt = t - u.delay;
      if (tt <= 0) {
        s.material.opacity = 0;
        continue;
      }
      const k = Math.min(1, tt / 0.26);
      s.position.set(u.x0 + 4.2 * tt + u.len * 0.5, u.y, -1);
      s.scale.set(u.len * (0.6 + 0.8 * k), u.th, 1);
      s.material.opacity = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.7;
    }
    // passing through: the flash and the ring at the rim
    const f = (t - 0.05) / 0.12;
    const fk = f <= 0 || f >= 1 ? 0 : f < 0.25 ? f / 0.25 : 1 - (f - 0.25) / 0.75;
    this.flash.material.opacity = 0.14 * fk;
    this.ring.material.opacity = 0.75 * fk;
    const rs = 1 + 0.5 * Math.max(0, f);
    this.ring.scale.set(rs * 1.4, rs, 1);
  }

  dispose() {
    for (const off of this._off) off?.();
    this.view?.removeFromParent();
    for (const g of this.ghosts) g.removeFromParent();
    for (const m of this.trails) m.removeFromParent();
  }
}
