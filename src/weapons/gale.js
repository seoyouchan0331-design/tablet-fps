import * as THREE from 'three';

/**
 * GALE CUT: with the TRI-STAR out, DASH becomes a blade rush. The player
 * shoots ~13 m along the look in 0.15 s (player/movement.js moves them, the
 * swept controller stops it at walls), and everyone the rush passes through
 * is cut once. A hit is announced like a knife's: a `weapon:fire` (melee, no
 * flash) and then `damage:dealt`, so the duel / party host books it the
 * usual way (it checks the claim against GALE.maxClaim of reach).
 */
export const GALE = { dist: 13, time: 0.15, cooldown: 4, damage: 50, maxClaim: 4, cycleTime: 0.01 };

// the body the blade sweeps: a few parallel rays around the chest line
const OFFS = [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.5], [0, -0.55], [0.3, 0.4], [-0.3, 0.4]];
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _d = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _o = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class GaleCut {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this._prev = new THREE.Vector3();
    this._hit = new Set();
    this._fireEv = { weapon: { id: 'gale', label: 'GALE CUT' }, melee: true, fx: false, kind: 'gale', remote: false };
    this.hook = () => this.ctx.peek('weapons')?.galeReady?.() ? GALE : null;
    this.stats = { rushes: 0, hits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:gale', (e) => this._start(e)),
      ev.on('player:gale-end', () => this._sweep(true)),
      // a kill (any weapon) while the rush is cooling down: the cooldown resets at once
      ev.on('damage:dealt', (e) => this._onKill(e)),
    ];
  }

  _start(e) {
    this.active = true;
    this._hit.clear();
    this.stats.rushes++;
    this._chest(this._prev, e.from);
    // announce the rush (the others see and hear it); hits come as their own shots
    this.ctx.events.emit('weapon:fire', this._fireEv);
    this.ctx.peek('weapons')?.viewmodel?.play('gale'); // the star hand drops out of the way of the blade
  }

  _onKill(e) {
    const pl = this.ctx.peek('player');
    const dash = pl?.movement?.dash;
    if (!e?.killed || !dash || e.target === pl || dash.lastCooldown !== GALE.cooldown) return;
    dash.reset();
    this.stats.resets = (this.stats.resets ?? 0) + 1;
    this.ctx.events.emit('gale:reset');
  }

  _chest(out, feet) {
    return out.set(feet.x, feet.y + 1.1, feet.z);
  }

  /** each frame of the rush: cut along the path covered since the last frame */
  update() {
    if (this.active) this._sweep(false);
  }

  _sweep(last) {
    const mv = this.ctx.peek('player')?.movement;
    const physics = this.ctx.peek('physics');
    if (!mv || !physics) return;
    this._chest(_to, mv.position);
    _d.copy(_to).sub(this._prev);
    const len = _d.length();
    if (len > 1e-3) {
      _d.divideScalar(len);
      _r.crossVectors(_d, UP);
      if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
      _r.normalize();
      _u.crossVectors(_r, _d).normalize();
      const reach = len + 0.7; // the blade reaches a little past the body
      const mask = physics.MASK?.BULLET;
      for (const [a, b] of OFFS) {
        _from.copy(this._prev).addScaledVector(_r, a).addScaledVector(_u, b).addScaledVector(_d, -0.3);
        const h = physics.raycast(_from, _d, reach + 0.3, mask);
        if (!h.hit || !h.actor || this._hit.has(h.actor)) continue;
        this._hit.add(h.actor);
        this.stats.hits++;
        this.ctx.events.emit('weapon:fire', this._fireEv);
        this.ctx.events.emit('damage:dealt', {
          target: h.actor,
          amount: GALE.damage,
          headshot: false,
          killed: false,
          point: _o.copy(h.point).clone(),
          weapon: 'gale',
          melee: true,
        });
      }
    }
    this._prev.copy(_to);
    if (last) this.active = false;
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}
