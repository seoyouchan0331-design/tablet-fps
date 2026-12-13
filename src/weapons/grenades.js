/**
 * GrenadeSystem — frag grenades.
 *
 * The local player throws with G / the NADE button (2 per life, refilled
 * on respawn and at the start of a round). A grenade flies under gravity,
 * bounces off the map (raycasts against the static world) and goes off
 * 2.5 s after the throw.
 *
 * Everyone simulates every grenade from the same throw (origin, velocity),
 * so it looks the same on every screen. Damage is NOT decided here: the
 * explosion is announced as
 *   'explosion'          { position, radius, visualOnly: true }  fx, shake
 *   'grenade:explode'    { gid, owner, position }                the host's
 *                                                                rules apply damage
 * and a local throw as
 *   'grenade:throw'      { gid, origin:[x,y,z], vel:[x,y,z] }    for the network
 *
 *   grenades.spawn({ gid, owner, origin, vel })   a remote player's throw
 *   grenades.refill() / grenades.count / grenades.enabled
 */
import * as THREE from 'three';

export const GRENADE = {
  perLife: 2,
  fuse: 2.5,
  speed: 17,
  radius: 6, // damage radius, m
  maxDamage: 100,
  bounce: 0.42,
};
const G = 9.81;
const _tmp = new THREE.Vector3();
const _FWD = new THREE.Vector3(0, 0, -1);
const STEP = 1 / 120;

/** Damage at distance d from the blast (none past the radius). */
export function grenadeDamage(d) {
  if (d >= GRENADE.radius) return 0;
  return GRENADE.maxDamage * Math.pow(1 - d / GRENADE.radius, 1.1);
}

/**
 * SKYHAMMER rockets: fly straight (no drop) and go off on whatever they touch,
 * or when their owner sets them off (DETONATE), or after `life` seconds.
 * The blast throws everyone near it (the shooter too: a rocket jump).
 */
export const ROCKET = {
  speed: 40,
  radius: 4.5, // damage radius, m
  maxDamage: 90, // in the heart of the blast (a direct hit)
  core: 0.9, // full damage this close
  minDamage: 18, // at the edge
  life: 3,
  push: 15, // m/s thrown at the heart of the blast
  pushRadius: 5,
};

/** A rocket's damage at distance d from its blast. */
export function rocketDamage(d) {
  if (d >= ROCKET.radius) return 0;
  if (d <= ROCKET.core) return ROCKET.maxDamage;
  const k = (d - ROCKET.core) / (ROCKET.radius - ROCKET.core);
  return ROCKET.maxDamage + (ROCKET.minDamage - ROCKET.maxDamage) * k;
}

/** Blast damage by what went off. */
export function blastDamage(kind, d) {
  return kind === 'rocket' ? rocketDamage(d) : grenadeDamage(d);
}

export class GrenadeSystem {
  static id = 'grenades';
  static deps = ['physics', 'player'];

  async init(ctx) {
    this.ctx = ctx;
    this.count = GRENADE.perLife;
    this.enabled = true; // matches switch it off between rounds / while dead
    this.live = []; // { gid, owner, p, v, t, mesh, rest }
    this._seq = 0;
    this._cool = 0;
    const body = new THREE.CylinderGeometry(0.06, 0.07, 0.13, 10);
    const band = new THREE.CylinderGeometry(0.073, 0.073, 0.025, 10);
    this._bodyMat = new THREE.MeshStandardMaterial({ color: 0x232a30, roughness: 0.5, metalness: 0.3 });
    this._bandMat = new THREE.MeshBasicMaterial({ color: 0xffa040, toneMapped: false });
    this._geo = { body, band };
    this._dir = new THREE.Vector3();
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();
  }

  refill() {
    this.count = GRENADE.perLife;
  }

  _mesh() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this._geo.body, this._bodyMat), new THREE.Mesh(this._geo.band, this._bandMat));
    g.children[0].castShadow = true;
    this.ctx.scene.add(g);
    return g;
  }

  /** Throw from the local player's eye along the view (a little upward). */
  throw() {
    const player = this.ctx.peek('player');
    if (!this.enabled || this.count <= 0 || this._cool > 0 || !player || player.dead || !player.controlEnabled) return false;
    const eye = player.eyePosition;
    const f = player.rig?.forward ?? this._dir.set(0, 0, -1);
    const d = this._dir.copy(f).normalize();
    d.y += 0.18;
    d.normalize();
    const origin = [eye.x + d.x * 0.4, eye.y - 0.1, eye.z + d.z * 0.4];
    const vel = [d.x * GRENADE.speed, d.y * GRENADE.speed, d.z * GRENADE.speed];
    this.count--;
    this._cool = 0.6;
    const gid = `${Date.now().toString(36)}${(++this._seq).toString(36)}`;
    this.spawn({ gid, owner: 'me', origin, vel });
    this.ctx.events.emit('grenade:throw', { gid, origin, vel });
    return true;
  }

  /** Fire a rocket from `origin` along `dir` (the local player's SKYHAMMER). */
  launch(origin, dir) {
    const o = [origin.x, origin.y, origin.z];
    const v = [dir.x * ROCKET.speed, dir.y * ROCKET.speed, dir.z * ROCKET.speed];
    const gid = `r${Date.now().toString(36)}${(++this._seq).toString(36)}`;
    this.spawn({ gid, owner: 'me', origin: o, vel: v, kind: 'rocket' });
    this.ctx.events.emit('grenade:throw', { gid, origin: o, vel: v, kind: 'rocket' });
    return gid;
  }

  /** DETONATE: set off my newest rocket in flight. */
  detonateMine() {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      if (g.owner !== 'me' || g.kind !== 'rocket' || g.t < 0.08) continue;
      const p = [g.p.x, g.p.y, g.p.z];
      const gid = g.gid;
      this._explode(i);
      this.ctx.events.emit('grenade:det', { gid, p });
      return true;
    }
    return false;
  }

  /** Someone set their rocket off: there, now (if it is still flying here). */
  detonate(gid, p) {
    const i = this.live.findIndex((g) => g.gid === gid);
    if (i < 0) return false;
    if (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && this.live[i].p.distanceTo(_tmp.set(p[0], p[1], p[2])) < 12) this.live[i].p.copy(_tmp);
    this._explode(i);
    return true;
  }

  /** Start simulating a grenade (ours, or one a remote player threw). */
  spawn({ gid, owner, origin, vel, kind = 'grenade' }) {
    if (!Array.isArray(origin) || !Array.isArray(vel) || this.live.some((g) => g.gid === gid)) return;
    if (![...origin, ...vel].every(Number.isFinite)) return;
    const rocket = kind === 'rocket';
    const mesh = rocket ? this._rocketMesh() : this._mesh();
    this.live.push({ gid, owner, kind: rocket ? 'rocket' : 'grenade', p: new THREE.Vector3(...origin), v: new THREE.Vector3(...vel), t: 0, mesh, rest: false, puff: 0 });
  }

  _rocketMesh() {
    if (!this._rgeo) {
      const body = new THREE.CylinderGeometry(0.07, 0.07, 0.5, 10);
      body.rotateX(Math.PI / 2);
      const nose = new THREE.ConeGeometry(0.07, 0.2, 10);
      nose.rotateX(-Math.PI / 2);
      nose.translate(0, 0, -0.35);
      const fins = new THREE.BoxGeometry(0.3, 0.02, 0.14);
      fins.translate(0, 0, 0.2);
      const fins2 = fins.clone();
      fins2.rotateZ(Math.PI / 2);
      const flame = new THREE.ConeGeometry(0.09, 0.55, 10, 1, true);
      flame.rotateX(-Math.PI / 2);
      flame.translate(0, 0, 0.52);
      const band = new THREE.CylinderGeometry(0.074, 0.074, 0.05, 10);
      band.rotateX(Math.PI / 2);
      band.translate(0, 0, -0.18);
      this._rgeo = { body, nose, fins, fins2, flame, band };
      this._rmat = {
        body: new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.4, metalness: 0.3 }),
        nose: new THREE.MeshStandardMaterial({ color: 0xff5a2a, roughness: 0.45, metalness: 0.2 }),
        flame: new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
        band: new THREE.MeshBasicMaterial({ color: 0x5ff2ff, toneMapped: false }),
      };
    }
    const G = this._rgeo, M = this._rmat;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(G.body, M.body), new THREE.Mesh(G.nose, M.nose), new THREE.Mesh(G.fins, M.nose), new THREE.Mesh(G.fins2, M.nose), new THREE.Mesh(G.band, M.band));
    const fl = new THREE.Mesh(G.flame, M.flame);
    fl.name = 'flame';
    g.add(fl);
    this.ctx.scene.add(g);
    return g;
  }

  /** A rocket's trail: soft grey puffs left behind it. */
  _puff(p) {
    if (!this._puffs) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(235,235,240,0.9)');
      gr.addColorStop(1, 'rgba(235,235,240,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, 32, 32);
      const tex = new THREE.CanvasTexture(c);
      this._puffs = [];
      this._puffI = 0;
      for (let i = 0; i < 60; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
        sp.visible = false;
        sp.userData.t = 9;
        this.ctx.scene.add(sp);
        this._puffs.push(sp);
      }
    }
    const sp = this._puffs[(this._puffI = (this._puffI + 1) % this._puffs.length)];
    sp.position.copy(p);
    sp.userData.t = 0;
    sp.visible = true;
  }

  _updatePuffs(dt) {
    if (!this._puffs) return;
    for (const sp of this._puffs) {
      if (!sp.visible) continue;
      const t = (sp.userData.t += dt);
      if (t > 0.9) {
        sp.visible = false;
        continue;
      }
      sp.scale.setScalar(0.25 + t * 1.4);
      sp.material.opacity = 0.55 * (1 - t / 0.9);
      sp.position.y += dt * 0.4;
    }
  }

  /** Fly a rocket one frame: it goes off on the first thing it touches. */
  _stepRocket(g, dt) {
    const physics = this.ctx.peek('physics');
    const dist = g.v.length() * dt;
    this._d.copy(g.v).normalize();
    const hit = physics?.raycast(g.p, this._d, dist + 0.2, physics.MASK?.BULLET);
    // my own body never sets off my own rocket
    const me = g.owner === 'me' && hit?.hit && hit.actor && (hit.actor === this.ctx.peek('player') || g.t < 0.1);
    if (hit?.hit && !me) {
      g.p.copy(hit.point).addScaledVector(this._d, -0.12);
      return true;
    }
    g.p.addScaledVector(g.v, dt);
    return false;
  }

  /** Set off the grenade/rocket at index i. */
  _explode(i) {
    const g = this.live[i];
    this.live.splice(i, 1);
    this.ctx.scene.remove(g.mesh);
    const position = g.p.clone();
    if (g.kind === 'rocket') {
      this.ctx.events.emit('explosion', { position, radius: 3, visualOnly: true, grenade: true, rocket: true });
      this._blastPush(position);
    } else {
      position.y += 0.15;
      this.ctx.events.emit('explosion', { position, radius: 3.5, visualOnly: true, grenade: true });
    }
    this.ctx.events.emit('grenade:explode', { gid: g.gid, owner: g.owner, position, kind: g.kind });
  }

  /** A rocket's blast throws me if I am near it (my own: a rocket jump). */
  _blastPush(b) {
    const player = this.ctx.peek('player');
    const mv = player?.movement;
    if (!mv || player.dead) return;
    const c = _tmp.set(mv.position.x, mv.position.y + 0.9, mv.position.z);
    const d = c.distanceTo(b);
    if (d >= ROCKET.pushRadius) return;
    const k = 1 - d / ROCKET.pushRadius;
    this._d.copy(c).sub(b);
    if (this._d.lengthSq() < 1e-4) this._d.set(0, 1, 0);
    this._d.normalize();
    this._d.y = Math.max(this._d.y, 0.35) + 0.25;
    this._d.normalize();
    const s = ROCKET.push * (0.35 + 0.65 * k);
    const v = mv.velocity;
    mv.launch(v.x * 0.5 + this._d.x * s, Math.max(v.y, 0) * 0.5 + this._d.y * s, v.z * 0.5 + this._d.z * s);
    this.ctx.events.emit('player:rocketjump', { k });
  }

  /** Remove every grenade (map change, end of a match). */
  clear() {
    for (const g of this.live) this.ctx.scene.remove(g.mesh);
    this.live.length = 0;
  }

  _step(g, dt) {
    const physics = this.ctx.peek('physics');
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      if (g.rest) break;
      g.v.y -= G * h;
      const dist = g.v.length() * h;
      if (dist < 1e-6) continue;
      this._d.copy(g.v).normalize();
      const hit = physics?.raycast(g.p, this._d, dist + 0.07, physics.MASK?.WORLD);
      if (hit?.hit) {
        const n = hit.normal;
        g.p.copy(hit.point).addScaledVector(n, 0.07);
        // reflect, lose energy
        const vn = g.v.dot(n);
        g.v.addScaledVector(n, -2 * vn).multiplyScalar(GRENADE.bounce);
        if (g.v.length() < 1.2 && n.y > 0.7) {
          g.v.set(0, 0, 0);
          g.rest = true;
        }
      } else g.p.addScaledVector(g.v, h);
    }
  }

  update(dt, ctx) {
    const step = ctx.time.dt || dt;
    this._cool = Math.max(0, this._cool - step);
    if (ctx.input?.actionPressed?.('grenade')) this.throw();
    this._updatePuffs(step);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      g.t += step;
      if (g.kind === 'rocket') {
        const boom = this._stepRocket(g, step);
        g.mesh.position.copy(g.p);
        g.mesh.quaternion.setFromUnitVectors(_FWD, this._d.copy(g.v).normalize());
        const fl = g.mesh.getObjectByName('flame');
        if (fl) fl.scale.set(1, 1, 0.8 + 0.4 * Math.abs(Math.sin(g.t * 60)));
        g.puff += step;
        while (g.puff > 0.025) {
          g.puff -= 0.025;
          this._puff(_tmp.copy(g.p).addScaledVector(this._d, 0.45));
        }
        if (boom || g.t >= ROCKET.life) this._explode(i);
        continue;
      }
      this._step(g, step);
      g.mesh.position.copy(g.p);
      g.mesh.rotation.x += step * 9 * (g.rest ? 0 : 1);
      g.mesh.rotation.z += step * 5 * (g.rest ? 0 : 1);
      if (g.t >= GRENADE.fuse) {
        this.live.splice(i, 1);
        ctx.scene.remove(g.mesh);
        const position = g.p.clone();
        position.y += 0.15;
        ctx.events.emit('explosion', { position, radius: 3.5, visualOnly: true, grenade: true });
        ctx.events.emit('grenade:explode', { gid: g.gid, owner: g.owner, position });
      }
    }
  }

  dispose() {
    this.clear();
    this._geo.body.dispose();
    this._geo.band.dispose();
    this._bodyMat.dispose();
    this._bandMat.dispose();
  }
}
