import * as THREE from 'three';
import { KNOCK } from './knock.js';

/**
 * IMPACT kit: with the gauntlet on,
 *
 *  AIM   is a ROCKET PUNCH: hold to wind it up (1 s to full), let go and the
 *        player is fired along the look, 5 m at no charge to 15 m at full. The
 *        first body in the way takes 40..100 (a full charge kills) and is
 *        thrown along the punch (weapons/knock.js); slammed into a wall on the
 *        way it takes 20..40 more. Held past 1.4 s it goes by itself. 4 s
 *        cooldown.
 *  DASH  is a SEISMIC SLAM: a leap up and forward (straight down if already in
 *        the air); landing sends a shockwave that hits everyone within 5 m
 *        for 35. 6 s cooldown. No fall damage on that landing.
 *
 * Movement does the moving (player/movement.js: the punch is a rush of kind
 * 'punch', the leap is kind 'leap'). Hits are booked like GALE CUT's: a
 * `weapon:fire` (melee, no flash) then `damage:dealt` with weapon 'punch' or
 * 'slam', which the duel / party host checks against PUNCH / SLAM below.
 */
export const PUNCH = {
  charge: 1.0, maxHold: 1.4, minDist: 5, maxDist: 15, time: 0.24, carry: 2, cooldown: 4,
  min: 40, max: 100,
  damage: 100, maxClaim: 5, cycleTime: 0.01,
};
export const SLAM = {
  fwd: 9, up: 8.5, down: 22, reach: 14, cooldown: 6, radius: 5, damage: 35,
  maxClaim: 7, cycleTime: 0.01, pellets: 8,
};

const OFFS = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.45], [0, -0.5]];
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _d = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class ImpactKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.charging = false;
    this.chargeT = 0;
    this.punchLeft = 0;
    this.punching = false;
    this._k = 0;
    this._hit = new Set();
    this._prev = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._leapSpec = { kind: 'leap', cooldown: SLAM.cooldown, fwd: SLAM.fwd, up: SLAM.up, down: SLAM.down };
    this._punchSpec = { kind: 'punch', dist: PUNCH.minDist, time: PUNCH.time, carry: PUNCH.carry };
    // gauntlet on: DASH is the slam; mid wind-up or mid punch it does nothing (never a plain dash)
    this._noDash = { kind: 'none' };
    this.hook = () => (!this.ctx.peek('weapons')?.fistReady?.() ? null : this.charging || this.punching ? this._noDash : this._aimLeap());
    this._fireEv = { weapon: { id: 'punch', label: 'ROCKET PUNCH' }, melee: true, fx: false, kind: 'punch', remote: false };
    this.stats = { punches: 0, hits: 0, wallSlams: 0, slams: 0, slamHits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:punch', (e) => this._startPunch(e)),
      ev.on('player:punch-end', () => this._endPunch()),
      ev.on('player:leap-land', (e) => this._slam(e)),
      ev.on('player:leap', () => this._vm()?.play('leap')),
    ];
  }

  /** the leap lands where the look meets the ground, 2..SLAM.reach m out */
  _aimLeap() {
    const pl = this.ctx.peek('player');
    const physics = this.ctx.peek('physics');
    const s = this._leapSpec;
    s.dist = SLAM.reach;
    const mv = pl?.movement;
    if (!mv || !physics) return s;
    const cp = Math.cos(mv.pitch);
    _d.set(-Math.sin(mv.yaw) * cp, Math.sin(mv.pitch), -Math.cos(mv.yaw) * cp);
    const eye = pl.eyePosition;
    const h = physics.raycast(eye, _d, 30, physics.MASK?.WORLD);
    if (h?.hit) s.dist = Math.max(2, Math.min(SLAM.reach, Math.hypot(h.point.x - eye.x, h.point.z - eye.z)));
    return s;
  }

  _vm() {
    const w = this.ctx.peek('weapons');
    return w?.state?.def?.fist ? w.viewmodel : null;
  }

  get chargeK() {
    return this.charging ? Math.min(1, this.chargeT / PUNCH.charge) : 0;
  }

  /** AIM pressed: wind up */
  startCharge() {
    const mv = this.ctx.peek('player')?.movement;
    if (this.charging || this.punching || this.punchLeft > 0 || !mv || mv.galing || mv.rewinding) return false;
    this.charging = true;
    this.chargeT = 0;
    this.ctx.events.emit('impact:charge', { on: true });
    return true;
  }

  /** AIM let go (or held too long): fire the punch */
  release() {
    if (!this.charging) return false;
    const k = this.chargeK;
    this.charging = false;
    this.ctx.events.emit('impact:charge', { on: false });
    const mv = this.ctx.peek('player')?.movement;
    if (!mv || mv.galing || mv.rewinding) return false;
    this._k = k;
    const s = this._punchSpec;
    s.dist = PUNCH.minDist + (PUNCH.maxDist - PUNCH.minDist) * k;
    mv._startGale(s, this.ctx.time.elapsed);
    this.punchLeft = PUNCH.cooldown;
    return true;
  }

  cancel() {
    if (this.charging) this.ctx.events.emit('impact:charge', { on: false });
    this.charging = false;
    this.chargeT = 0;
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    // dead: nothing winds up or flies (a respawn must find the kit clean)
    if (pl?.dead) {
      if (this.charging || this.punching) this.reset();
      return;
    }
    // the rush that carried the punch is gone (a teleport, a respawn, a rewind): the punch is over
    if (this.punching && pl?.movement && !pl.movement.galing) this._endPunch();
    if (this.punchLeft > 0 && !this.punching) this.punchLeft = Math.max(0, this.punchLeft - dt);
    if (this.charging) {
      this.chargeT += dt;
      if (this.chargeT >= PUNCH.maxHold) this.release();
    }
    if (this.punching) this._sweep();
  }

  _chest(out, feet) {
    return out.set(feet.x, feet.y + 1.1, feet.z);
  }

  _startPunch(e) {
    this.punching = true;
    this._hit.clear();
    this.stats.punches++;
    this._chest(this._prev, e.from);
    this._fireEv.weapon.id = 'punch';
    this._fireEv.weapon.label = 'ROCKET PUNCH';
    this._fireEv.kind = 'punch';
    this.ctx.events.emit('weapon:fire', this._fireEv); // the others see and hear it go
  }

  _endPunch() {
    if (this.punching) this._sweep();
    this.punching = false;
  }

  /** each frame of the punch: the fist leads the body; the first one in the way takes it */
  _sweep() {
    const mv = this.ctx.peek('player')?.movement;
    const physics = this.ctx.peek('physics');
    if (!mv || !physics) return;
    this._chest(_to, mv.position);
    _d.copy(_to).sub(this._prev);
    const len = _d.length();
    if (len < 1e-3) return;
    _d.divideScalar(len);
    _r.crossVectors(_d, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, _d).normalize();
    const mask = physics.MASK?.BULLET;
    for (const [a, b] of OFFS) {
      _from.copy(this._prev).addScaledVector(_r, a).addScaledVector(_u, b).addScaledVector(_d, -0.3);
      const h = physics.raycast(_from, _d, len + 1.2, mask);
      if (!h.hit || !h.actor || this._hit.has(h.actor)) continue;
      this._hit.add(h.actor);
      this._land(h, _d);
      // one target: the punch stops on them
      this.punching = false;
      mv.endRush?.();
      return;
    }
    this._prev.copy(_to);
  }

  _land(h, dir) {
    const k = this._k;
    const amount = PUNCH.min + (PUNCH.max - PUNCH.min) * k;
    this._dir.set(dir.x, 0, dir.z);
    if (this._dir.lengthSq() < 1e-4) this._dir.set(dir.x, dir.y, dir.z);
    this._dir.normalize();
    // thrown along the punch; a wall on the way costs them more (the host pays that out)
    const sp = KNOCK.speed[0] + (KNOCK.speed[1] - KNOCK.speed[0]) * k;
    const lift = KNOCK.lift[0] + (KNOCK.lift[1] - KNOCK.lift[0]) * k;
    this.stats.hits++;
    this.ctx.events.emit('impact:punch-hit', { point: h.point.clone(), dir: this._dir.clone(), charge: k });
    this.ctx.events.emit('damage:dealt', {
      target: h.actor,
      amount,
      headshot: false,
      killed: false,
      point: h.point.clone(),
      weapon: 'punch',
      melee: true,
      knock: [this._dir.x * sp, lift, this._dir.z * sp],
    });
  }

  /** landing from the leap: a ring of rays at two heights finds everyone in reach */
  _slam(e) {
    const physics = this.ctx.peek('physics');
    const p = e?.position ?? this.ctx.peek('player')?.movement?.position;
    if (!physics || !p) return;
    this.stats.slams++;
    this._vm()?.play('smash');
    this._fireEv.weapon.id = 'slam';
    this._fireEv.weapon.label = 'SEISMIC SLAM';
    this._fireEv.kind = 'slam';
    this.ctx.events.emit('weapon:fire', this._fireEv);
    const yaw = this.ctx.peek('player')?.movement?.yaw ?? 0;
    this.ctx.events.emit('impact:slam', { position: p.clone ? p.clone() : new THREE.Vector3(p.x, p.y, p.z), dir: new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)) });
    const hit = new Set();
    const mask = physics.MASK?.BULLET;
    const N = 24;
    for (const hy of [0.5, 1.2]) {
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        _d.set(Math.cos(a), 0, Math.sin(a));
        _from.set(p.x, p.y + hy, p.z).addScaledVector(_d, 0.35);
        const h = physics.raycast(_from, _d, SLAM.radius, mask);
        if (!h.hit || !h.actor || hit.has(h.actor)) continue;
        hit.add(h.actor);
        this.stats.slamHits++;
        this.ctx.events.emit('damage:dealt', {
          target: h.actor,
          amount: SLAM.damage,
          headshot: false,
          killed: false,
          point: h.point.clone(),
          weapon: 'slam',
          melee: true,
        });
      }
    }
  }

  reset() {
    this.cancel();
    this.punchLeft = 0;
    this.punching = false;
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}
