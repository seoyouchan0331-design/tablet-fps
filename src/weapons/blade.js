/**
 * KAGEBLADE: a katana (the gameplay; the model is maul-model.js bladeBody).
 *
 *   FIRE        slash: a wide cut in front, 2.4 m, 55 (two kill), every 0.45 s,
 *               left to right then back
 *   AIM tap     PARRY: for 0.25 s from the press everything from ahead (120 deg)
 *               is blocked by the host, bullets, blasts and blades alike. A
 *               parry that blocks something: it is ready again at once and the
 *               next slash is a 100. One that blocks nothing: no parry for 2.5 s.
 *   AIM hold    LUNGE (held 0.3 s): a 9 m dash along the look, air too; the
 *               first one in the way takes 100 (cooldown 6 s)
 *
 * The cuts are ability claims (abilities.js BLADE_ABILITIES); the parry is
 * the host's call (party/match `_guarded`), told back to the parrier.
 */
import * as THREE from 'three';

export const BLADE = {
  reach: 2.4, arc: 1.4, slash: 55, slashGap: 0.45, empowered: 100, empowerT: 2.5,
  parryT: 0.25, parryLock: 2.5, cone: 0.5,
  holdT: 0.3, lungeDist: 9, lungeTime: 0.18, lungeCarry: 5, lunge: 100, lungeCd: 6,
};

export const BLADE_ABILITIES = {
  slash: { damage: BLADE.empowered, maxClaim: BLADE.reach + 2.2, cycleTime: 0.01, pellets: 1 },
  lunge: { damage: BLADE.lunge, maxClaim: 6, cycleTime: 0.01, pellets: 1, pierce: true },
};

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _f = new THREE.Vector3();
const _to = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const LUNGE_OFFS = [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.5], [0, -0.55], [0.3, 0.4], [-0.3, 0.4]];

export class BladeKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.slashLeft = 0;
    this.side = 0; // 0 left to right, 1 back
    this.parryLeft = 0; // the window, counting down
    this.lockLeft = 0; // a missed parry
    this.empoweredUntil = 0;
    this.lungeLeft = 0;
    this.lunging = false;
    this._blocked = false;
    this._altT = 0;
    this._altPrev = false;
    this._lungeSpec = { kind: 'lunge', dist: BLADE.lungeDist, time: BLADE.lungeTime, carry: BLADE.lungeCarry };
    this._hit = new Set();
    this._prev = new THREE.Vector3();
    this._fireEv = { weapon: { id: 'slash', label: 'KAGEBLADE' }, kind: 'slash', fx: false, melee: true, remote: false };
    this.stats = { slashes: 0, hits: 0, parries: 0, blocks: 0, misses: 0, lunges: 0, lungeHits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:lunge', (e) => this._startLunge(e)),
      ev.on('player:lunge-end', () => this._endLunge()),
    ];
  }

  get physics() {
    return this.ctx.peek('physics');
  }

  /** the parry window is open (the host blocks what comes from ahead) */
  get guarding() {
    return this.parryLeft > 0;
  }

  get empowered() {
    return this.ctx.time.elapsed < this.empoweredUntil;
  }

  ui() {
    const out = this._ui ??= { alt: 'PARRY', altEmpty: false };
    out.alt = this.lockLeft > 0 ? `${Math.ceil(this.lockLeft)}` : 'PARRY';
    out.altEmpty = this.lockLeft > 0;
    out.r = this.lungeLeft > 0 ? `${Math.ceil(this.lungeLeft)}` : 'LUNGE';
    out.rEmpty = this.lungeLeft > 0;
    return out;
  }

  _emit(id) {
    const e = this._fireEv;
    e.weapon.id = id;
    e.kind = id;
    const wp = this.ctx.peek('weapons');
    e.shot = wp ? ++wp._shotNo : 0; // its hits are claimed under this shot
    (this._shots ??= {})[id] = e.shot;
    this.ctx.events.emit('weapon:fire', e);
  }

  _vm() {
    const w = this.ctx.peek('weapons');
    return w?.state?.def?.blade ? w.viewmodel : null;
  }

  control(dt, input, live) {
    const pl = this.ctx.peek('player');
    if (!pl || pl.dead) return;
    const mv = pl.movement;
    if (live && input.fire && this.slashLeft <= 0 && !this.lunging) this.slash();
    const alt = live && !!input.ads;
    if (alt && !this._altPrev) {
      this._altT = 0;
      this._heldLunge = false;
      if (this.lockLeft <= 0 && this.parryLeft <= 0) this.parry();
    }
    if (alt) {
      this._altT += dt;
      if (!this._heldLunge && this._altT >= BLADE.holdT) {
        this._heldLunge = true;
        if (this.lungeLeft <= 0 && mv && !mv.galing && !mv.rewinding) this.lunge(mv);
      }
    }
    this._altPrev = alt;
    // R: the lunge too (a thumb on the arc can reach it)
    if (live && input.actionPressed?.('reload') && this.lungeLeft <= 0 && mv && !mv.galing && !mv.rewinding) this.lunge(mv);
  }

  slash() {
    const eye = this.ctx.peek('player')?.eyePosition;
    const physics = this.physics;
    if (!eye || !physics) return false;
    this.slashLeft = BLADE.slashGap;
    this.stats.slashes++;
    const side = this.side;
    this.side ^= 1;
    this._vm()?.play(side ? 'slashB' : 'slashA');
    this._emit('slash');
    const power = this.empowered;
    const cam = this.ctx.camera;
    cam.getWorldDirection(_f);
    _r.crossVectors(_f, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, _f).normalize();
    this.ctx.events.emit('blade:slash', { side, power });
    // a fan of rays across the cut, at the eye and a little lower: the nearest body takes it
    let best = null;
    const mask = physics.MASK?.BULLET;
    const N = 9;
    for (const dy of [0, -0.35, -0.75]) {
      for (let i = 0; i < N; i++) {
        const a = (i / (N - 1) - 0.5) * BLADE.arc;
        _d.copy(_f).multiplyScalar(Math.cos(a)).addScaledVector(_r, Math.sin(a)).normalize();
        _a.copy(eye).addScaledVector(UP, dy);
        const h = physics.raycast(_a, _d, BLADE.reach, mask);
        if (!h?.hit || !h.actor) continue;
        if (!best || h.distance < best.distance) best = { actor: h.actor, point: h.point.clone(), distance: h.distance, head: h.part === 'head' && dy === 0 };
      }
    }
    if (!best) return true;
    this.stats.hits++;
    if (power) this.empoweredUntil = 0;
    this.ctx.events.emit('blade:hit', { point: best.point, power });
    this.ctx.events.emit('damage:dealt', {
      target: best.actor, amount: power ? BLADE.empowered : BLADE.slash, headshot: false, killed: false,
      point: best.point, weapon: 'slash', shot: this._shots?.slash, melee: true,
    });
    return true;
  }

  parry() {
    this.parryLeft = BLADE.parryT;
    this._blocked = false;
    this.stats.parries++;
    this._vm()?.play('parry');
    this.ctx.events.emit('blade:parry', { on: true });
    this._emit('parry');
  }

  /** the host says the parry blocked something */
  onParried(from) {
    this._blocked = true;
    this.stats.blocks++;
    this.lockLeft = 0;
    this.parryLeft = Math.max(this.parryLeft, 0.12); // a burst keeps being blocked
    this.empoweredUntil = this.ctx.time.elapsed + BLADE.empowerT;
    this.ctx.events.emit('blade:block', { from });
  }

  lunge(mv) {
    if (this.lungeLeft > 0 || !mv?._startGale) return false;
    // a parry still open from this press does not count as a miss
    if (this.parryLeft > 0 && !this._blocked) {
      this.parryLeft = 0;
      this._noMiss = true;
    }
    this.lungeLeft = BLADE.lungeCd;
    mv._startGale(this._lungeSpec, this.ctx.time.elapsed);
    return true;
  }

  _startLunge(e) {
    this.lunging = true;
    this._hit.clear();
    this.stats.lunges++;
    const mv = this.ctx.peek('player')?.movement;
    this._prev.set(e.from.x, e.from.y + 1.1, e.from.z);
    this._vm()?.play('lunge');
    this._emit('lunge');
    this.ctx.events.emit('blade:lunge', { from: e.from });
    void mv;
  }

  _endLunge() {
    if (this.lunging) this._sweep();
    this.lunging = false;
  }

  /** each frame of the lunge: the blade leads the body; the first one in the way takes it */
  _sweep() {
    const mv = this.ctx.peek('player')?.movement;
    const physics = this.physics;
    if (!mv || !physics) return;
    _to.set(mv.position.x, mv.position.y + 1.1, mv.position.z);
    _d.copy(_to).sub(this._prev);
    const len = _d.length();
    if (len < 1e-3) return;
    _d.divideScalar(len);
    _r.crossVectors(_d, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, _d).normalize();
    const mask = physics.MASK?.BULLET;
    for (const [ox, oy] of LUNGE_OFFS) {
      _a.copy(this._prev).addScaledVector(_r, ox).addScaledVector(_u, oy).addScaledVector(_d, -0.3);
      const h = physics.raycast(_a, _d, len + 1.4, mask);
      if (!h?.hit || !h.actor || this._hit.has(h.actor)) continue;
      this._hit.add(h.actor);
      this.stats.lungeHits++;
      this.ctx.events.emit('blade:hit', { point: h.point.clone(), power: true });
      this.ctx.events.emit('damage:dealt', {
        target: h.actor, amount: BLADE.lunge, headshot: false, killed: false,
        point: h.point.clone(), weapon: 'lunge', shot: this._shots?.lunge, melee: true,
      });
      // through them: the cut finishes, the dash stops on them
      this.lunging = false;
      mv.endRush?.();
      return;
    }
    this._prev.copy(_to);
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    if (pl?.dead) {
      this.reset();
      return;
    }
    if (this.slashLeft > 0) this.slashLeft -= dt;
    if (this.lungeLeft > 0) this.lungeLeft = Math.max(0, this.lungeLeft - dt);
    if (this.lockLeft > 0) this.lockLeft = Math.max(0, this.lockLeft - dt);
    if (this.parryLeft > 0) {
      this.parryLeft -= dt;
      if (this.parryLeft <= 0) {
        this.parryLeft = 0;
        this.ctx.events.emit('blade:parry', { on: false });
        if (!this._blocked && !this._noMiss) {
          this.lockLeft = BLADE.parryLock;
          this.stats.misses++;
        }
        this._noMiss = false;
      }
    }
    if (this.lunging && pl?.movement && !pl.movement.galing) this._endLunge();
    if (this.lunging) this._sweep();
  }

  reset() {
    this.parryLeft = 0;
    this.lunging = false;
    this._altPrev = false;
  }

  refill() {
    this.reset();
    this.lockLeft = 0;
    this.lungeLeft = 0;
    this.slashLeft = 0;
    this.empoweredUntil = 0;
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}

/**
 * Host: does `target`'s guard (a parry, a spinning hammer) stop a hit from
 * `from`? `yaw` the way they face, `pos` their feet.
 */
export function guardFaces(pos, yaw, from) {
  if (!pos || !Array.isArray(from) || !from.every(Number.isFinite)) return false;
  const dx = from[0] - pos.x, dz = from[2] - pos.z;
  const l = Math.hypot(dx, dz);
  if (l < 0.3) return true; // point blank: in front
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / l >= BLADE.cone;
}
