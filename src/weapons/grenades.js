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
const _UP = new THREE.Vector3(0, 1, 0);
const STEP = 1 / 120;

/** Damage at distance d from the blast (none past the radius). */
export function grenadeDamage(d) {
  if (d >= GRENADE.radius) return 0;
  return GRENADE.maxDamage * Math.pow(1 - d / GRENADE.radius, 1.1);
}

/**
 * SCRAPPER bombs: lobbed under gravity, they bounce off the map and go off on
 * the first player they touch, or when the fuse runs out.
 */
export const BOMB = {
  speed: 30,
  lift: 0.05, // aimed this much above the view line
  gravity: 14,
  bounce: 0.6,
  fuse: 1.3,
  radius: 3, // damage radius, m
  maxDamage: 100, // a direct hit
  core: 0.6, // full damage this close to the body
  minDamage: 24, // at the edge
};

/**
 * SCRAPPER mines: thrown, stick where they land, go off when their owner
 * says so (or after `life`). Little damage, a big throw for everyone near
 * the blast, the owner too: a mine jump.
 */
export const MINE = {
  speed: 19,
  lift: 0.2,
  charges: 2,
  regen: 6, // s per charge
  life: 10,
  radius: 3.5,
  maxDamage: 40,
  core: 0.8,
  minDamage: 10,
  push: 17, // m/s thrown at the heart of the blast
  pushRadius: 4.5,
};

function falloff(t, d) {
  if (d >= t.radius) return 0;
  if (d <= t.core) return t.maxDamage;
  const k = (d - t.core) / (t.radius - t.core);
  return t.maxDamage + (t.minDamage - t.maxDamage) * k;
}

/** Blast damage by what went off, at distance d. */
export function blastDamage(kind, d) {
  return kind === 'bomb' ? falloff(BOMB, d) : kind === 'mine' ? falloff(MINE, d) : grenadeDamage(d);
}

/** Kinds a network message may name. */
export const BLAST_KINDS = ['grenade', 'bomb', 'mine'];

/**
 * How far a blast at b is from a player standing at feet q: grenades measure
 * to the chest, the SCRAPPER's to the nearest point of the body (a bomb that
 * hits a shin is a direct hit).
 */
export function blastDist(kind, q, b) {
  const dx = q.x - b.x, dz = q.z - b.z;
  if (kind !== 'bomb' && kind !== 'mine') return Math.hypot(dx, q.y + 1.0 - b.y, dz);
  const y = Math.min(q.y + 1.5, Math.max(q.y + 0.3, b.y));
  return Math.max(0, Math.hypot(dx, y - b.y, dz) - 0.3);
}

/** The weapon a blast of this kind is credited to. */
export const blastWeapon = (kind) => (kind === 'bomb' || kind === 'mine' ? 'rocket' : 'grenade');

export class GrenadeSystem {
  static id = 'grenades';
  static deps = ['physics', 'player'];

  async init(ctx) {
    this.ctx = ctx;
    this.count = GRENADE.perLife;
    this.enabled = true; // matches switch it off between rounds / while dead
    this.live = []; // { gid, owner, p, v, t, mesh, rest }
    this._seq = 0;
    this.mines = MINE.charges;
    this._mineT = 0;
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

  /** Lob a SCRAPPER bomb from `origin` along `dir` (aimed a little high). */
  lob(origin, dir) {
    const d = this._dir.copy(dir);
    d.y += BOMB.lift;
    d.normalize();
    return this._send('bomb', origin, d, BOMB.speed);
  }

  /**
   * The SCRAPPER's aim button: set off my mine if one is out, else throw one
   * (if a charge is ready). Returns 'det', 'throw' or null.
   */
  mineButton(origin, dir) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      if (g.owner !== 'me' || g.kind !== 'mine') continue;
      if (g.t < 0.15) return null;
      const p = [g.p.x, g.p.y, g.p.z];
      const gid = g.gid;
      this._explode(i);
      this.ctx.events.emit('grenade:det', { gid, p });
      return 'det';
    }
    if (this.mines < 1) return null;
    this.mines--;
    const d = this._dir.copy(dir);
    d.y += MINE.lift;
    d.normalize();
    this._send('mine', origin, d, MINE.speed);
    return 'throw';
  }

  /** Mine charges back over time (call every frame). */
  _mineRegen(dt) {
    if (this.mines >= MINE.charges) return void (this._mineT = 0);
    this._mineT += dt;
    if (this._mineT >= MINE.regen) {
      this._mineT = 0;
      this.mines++;
    }
  }

  /** 0..1 progress of the next mine charge (for the HUD). */
  get mineProgress() {
    return this.mines >= MINE.charges ? 1 : this._mineT / MINE.regen;
  }

  _send(kind, origin, d, speed) {
    const o = [origin.x, origin.y, origin.z];
    const v = [d.x * speed, d.y * speed, d.z * speed];
    const gid = `${kind[0]}${Date.now().toString(36)}${(++this._seq).toString(36)}`;
    this.spawn({ gid, owner: 'me', origin: o, vel: v, kind });
    this.ctx.events.emit('grenade:throw', { gid, origin: o, vel: v, kind });
    return gid;
  }

  /** Someone set their mine off: there, now (if it is still out here). */
  detonate(gid, p) {
    const i = this.live.findIndex((g) => g.gid === gid);
    if (i < 0) return false;
    if (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && this.live[i].p.distanceTo(_tmp.set(p[0], p[1], p[2])) < 12) this.live[i].p.copy(_tmp);
    this._explode(i);
    return true;
  }

  /** Start simulating a grenade/bomb/mine (ours, or one a remote player threw). */
  spawn({ gid, owner, origin, vel, kind = 'grenade' }) {
    if (!Array.isArray(origin) || !Array.isArray(vel) || this.live.some((g) => g.gid === gid)) return;
    if (![...origin, ...vel].every(Number.isFinite)) return;
    if (!BLAST_KINDS.includes(kind)) kind = 'grenade';
    const mesh = kind === 'bomb' ? this._bombMesh() : kind === 'mine' ? this._mineMesh() : this._mesh();
    this.live.push({ gid, owner, kind, p: new THREE.Vector3(...origin), v: new THREE.Vector3(...vel), t: 0, mesh, rest: false, puff: 0, n: null });
  }

  _scrapMats() {
    if (!this._smat) {
      this._smat = {
        shell: new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.45, metalness: 0.4 }),
        band: new THREE.MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.5, metalness: 0.15 }),
        glow: new THREE.MeshBasicMaterial({ color: 0x5ff2ff, toneMapped: false }),
        warn: new THREE.MeshBasicMaterial({ color: 0xff3a2a, toneMapped: false }),
      };
    }
    return this._smat;
  }

  /** A bomb: a dark ball with an orange band and a glowing fuse cap. */
  _bombMesh() {
    if (!this._bgeo) {
      const cap = new THREE.CylinderGeometry(0.035, 0.045, 0.05, 8);
      cap.translate(0, 0.12, 0);
      this._bgeo = {
        ball: new THREE.IcosahedronGeometry(0.12, 1),
        band: new THREE.TorusGeometry(0.118, 0.022, 6, 14),
        cap,
        spark: new THREE.SphereGeometry(0.03, 6, 4).translate(0, 0.155, 0),
      };
    }
    const G = this._bgeo, M = this._scrapMats();
    const g = new THREE.Group();
    const ball = new THREE.Mesh(G.ball, M.shell);
    ball.castShadow = true;
    const band = new THREE.Mesh(G.band, M.band);
    band.rotation.x = Math.PI / 2;
    g.add(ball, band, new THREE.Mesh(G.cap, M.band), new THREE.Mesh(G.spark, M.glow));
    this.ctx.scene.add(g);
    return g;
  }

  /** A mine: a squat disc with an orange rim, prongs and a blinking eye. */
  _mineMesh() {
    if (!this._mgeo) {
      const prong = new THREE.BoxGeometry(0.05, 0.03, 0.09);
      const prongs = [];
      for (let i = 0; i < 4; i++) {
        const q = prong.clone();
        q.translate(0, -0.02, 0.21);
        q.rotateY((i * Math.PI) / 2 + Math.PI / 4);
        prongs.push(q);
      }
      this._mgeo = {
        disc: new THREE.CylinderGeometry(0.2, 0.23, 0.08, 12),
        rim: new THREE.TorusGeometry(0.215, 0.022, 6, 16).rotateX(Math.PI / 2),
        dome: new THREE.SphereGeometry(0.1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.04, 0),
        eye: new THREE.SphereGeometry(0.035, 8, 6).translate(0, 0.13, 0),
        prongs,
      };
    }
    const G = this._mgeo, M = this._scrapMats();
    const g = new THREE.Group();
    const disc = new THREE.Mesh(G.disc, M.shell);
    disc.castShadow = true;
    g.add(disc, new THREE.Mesh(G.rim, M.band), new THREE.Mesh(G.dome, M.shell));
    for (const q of G.prongs) g.add(new THREE.Mesh(q, M.band));
    const eye = new THREE.Mesh(G.eye, M.warn);
    eye.name = 'eye';
    g.add(eye);
    this.ctx.scene.add(g);
    return g;
  }

  /** A bomb's fuse smoke: soft grey puffs left behind it. */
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

  /**
   * Fly a bomb one frame: bounce off the map, go off on the first player it
   * touches (never its own thrower in the first moment).
   */
  _stepBomb(g, dt) {
    const physics = this.ctx.peek('physics');
    const player = this.ctx.peek('player');
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      if (g.rest) return false;
      g.v.y -= BOMB.gravity * h;
      const dist = g.v.length() * h;
      if (dist < 1e-6) continue;
      this._d.copy(g.v).normalize();
      const hit = physics?.raycast(g.p, this._d, dist + 0.12, physics.MASK?.BULLET);
      if (hit?.hit && hit.actor) {
        const own = g.owner === 'me' ? hit.actor === player : g.t < 0.12;
        if (!own) {
          g.p.copy(hit.point).addScaledVector(this._d, -0.08);
          return true;
        }
        g.p.addScaledVector(g.v, h);
      } else if (hit?.hit) {
        const n = hit.normal;
        g.p.copy(hit.point).addScaledVector(n, 0.12);
        const vn = g.v.dot(n);
        g.v.addScaledVector(n, -2 * vn);
        // keep most of the speed along the surface, less across it
        const vn2 = g.v.dot(n);
        g.v.addScaledVector(n, vn2 * (BOMB.bounce - 1)).multiplyScalar(0.88);
        if (g.v.length() < 1.5 && n.y > 0.7) {
          g.v.set(0, 0, 0);
          g.rest = true;
        }
      } else g.p.addScaledVector(g.v, h);
    }
    return false;
  }

  /** Fly a mine one frame: it sticks to the first surface of the map it meets. */
  _stepMine(g, dt) {
    if (g.rest) return;
    const physics = this.ctx.peek('physics');
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      g.v.y -= G * h;
      const dist = g.v.length() * h;
      if (dist < 1e-6) continue;
      this._d.copy(g.v).normalize();
      const hit = physics?.raycast(g.p, this._d, dist + 0.05, physics.MASK?.WORLD);
      if (hit?.hit) {
        g.n = hit.normal.clone();
        g.p.copy(hit.point).addScaledVector(hit.normal, 0.05);
        g.v.set(0, 0, 0);
        g.rest = true;
        g.mesh.quaternion.setFromUnitVectors(_UP, g.n);
        this.ctx.events.emit('grenade:stick', { gid: g.gid, owner: g.owner, position: g.p });
        return;
      }
      g.p.addScaledVector(g.v, h);
    }
  }

  /** Set off whatever is at index i. */
  _explode(i) {
    const g = this.live[i];
    this.live.splice(i, 1);
    this.ctx.scene.remove(g.mesh);
    const position = g.p.clone();
    if (g.kind === 'bomb') {
      this.ctx.events.emit('explosion', { position, radius: 2.4, visualOnly: true, grenade: true, bomb: true });
    } else if (g.kind === 'mine') {
      this.ctx.events.emit('explosion', { position, radius: 3, visualOnly: true, grenade: true, rocket: true });
      this._blastPush(position);
    } else {
      position.y += 0.15;
      this.ctx.events.emit('explosion', { position, radius: 3.5, visualOnly: true, grenade: true });
    }
    this.ctx.events.emit('grenade:explode', { gid: g.gid, owner: g.owner, position, kind: g.kind });
  }

  /** A mine's blast throws me if I am near it (my own: a mine jump). */
  _blastPush(b) {
    const player = this.ctx.peek('player');
    const mv = player?.movement;
    if (!mv || player.dead) return;
    const c = _tmp.set(mv.position.x, mv.position.y + 0.9, mv.position.z);
    const d = c.distanceTo(b);
    if (d >= MINE.pushRadius) return;
    const k = 1 - d / MINE.pushRadius;
    this._d.copy(c).sub(b);
    if (this._d.lengthSq() < 1e-4) this._d.set(0, 1, 0);
    this._d.normalize();
    this._d.y = Math.max(this._d.y, 0.35) + 0.3;
    this._d.normalize();
    const s = MINE.push * (0.45 + 0.55 * k);
    const v = mv.velocity;
    mv.launch(v.x * 0.5 + this._d.x * s, Math.max(v.y, 0) * 0.3 + this._d.y * s, v.z * 0.5 + this._d.z * s);
    this.ctx.events.emit('player:rocketjump', { k });
  }

  /** Remove every grenade (map change, end of a match). */
  clear() {
    for (const g of this.live) this.ctx.scene.remove(g.mesh);
    this.live.length = 0;
    this.mines = MINE.charges;
    this._mineT = 0;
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
    this._mineRegen(step);
    this._updatePuffs(step);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      g.t += step;
      if (g.kind === 'bomb') {
        const boom = this._stepBomb(g, step);
        g.mesh.position.copy(g.p);
        if (!g.rest) {
          g.mesh.rotation.x += step * 11;
          g.mesh.rotation.z += step * 6;
        }
        g.puff += step;
        while (g.puff > 0.05) {
          g.puff -= 0.05;
          this._puff(g.p);
        }
        if (boom || g.t >= BOMB.fuse) this._explode(i);
        continue;
      }
      if (g.kind === 'mine') {
        this._stepMine(g, step);
        g.mesh.position.copy(g.p);
        if (!g.rest) g.mesh.rotation.y += step * 14;
        const eye = g.mesh.getObjectByName('eye');
        if (eye) eye.visible = g.rest ? (g.t * 4) % 1 < 0.55 : true;
        if (g.t >= MINE.life) this._explode(i);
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
