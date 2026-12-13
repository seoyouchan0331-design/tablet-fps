/**
 * FLICKER kit: with the twin pistols out,
 *
 *  DASH  is a BLINK: a near-instant 7 m hop along where you are moving (the
 *        swept controller still stops it at a wall). Three charges, each one
 *        back 3 s after it was spent.
 *  AIM   is a REWIND: you ride back along the path you walked over the last
 *        3 s (0.5 s of travel), and your health goes back to what it was then
 *        if that was more. 12 s cooldown.
 *
 * Movement does the moving (player/movement.js: the BLINK is a rush of kind
 * 'blink', the REWIND is startRewind). Health: offline it is set here; in a
 * party or a duel the host owns it, so `player:rewind` asks the host
 * (party/index.js, match/index.js), which heals from its own record of hp.
 */
export const BLINK = { dist: 7, time: 0.07, charges: 3, recharge: 3, cooldown: 0.22, carry: 7 };
export const REWIND = { back: 3, travel: 0.5, cooldown: 12, sample: 0.1 };

const SAMPLES = Math.ceil((REWIND.back + 1) / REWIND.sample);

export class TwinKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.charges = BLINK.charges;
    this._recharge = 0; // time until the next charge is back
    this.rewindLeft = 0; // cooldown
    this._log = []; // [t, x, y, z, hp] newest last
    this._logT = 0;
    this._blinkSpec = { kind: 'blink', dist: BLINK.dist, time: BLINK.time, cooldown: BLINK.cooldown, carry: BLINK.carry };
    this.hook = () => (this.ctx.peek('weapons')?.twinReady?.() && this.charges >= 1 ? this._blinkSpec : null);
    this._rwEv = { hp: 0, handled: false, from: null };
    this.stats = { blinks: 0, rewinds: 0 };
    // announced like a shot (the others see the ghost and hear it); no damage
    this._fireEv = { weapon: { id: 'blink', label: 'BLINK' }, melee: true, fx: false, kind: 'blink', remote: false };
    this._off = [
      ctx.events.on('player:blink', () => {
        this.charges = Math.max(0, this.charges - 1);
        if (this._recharge <= 0) this._recharge = BLINK.recharge;
        this.stats.blinks++;
        this._fireEv.weapon.id = 'blink';
        this._fireEv.kind = 'blink';
        this.ctx.events.emit('weapon:fire', this._fireEv);
      }),
    ];
  }

  reset() {
    this.charges = BLINK.charges;
    this._recharge = 0;
    this.rewindLeft = 0;
    this._log.length = 0;
  }

  /** every frame: charges come back, the path and health are recorded */
  update(dt) {
    if (this.charges < BLINK.charges) {
      this._recharge -= dt;
      if (this._recharge <= 0) {
        this.charges++;
        this._recharge = this.charges < BLINK.charges ? BLINK.recharge : 0;
      }
    }
    if (this.rewindLeft > 0) this.rewindLeft = Math.max(0, this.rewindLeft - dt);
    const pl = this.ctx.peek('player');
    const mv = pl?.movement;
    const dead = !!pl?.health?.dead;
    // a fresh life: everything back, and the old life's path is no use
    if (this._wasDead && !dead) this.reset();
    this._wasDead = dead;
    if (!mv || mv.rewinding || dead) return;
    this._logT -= dt;
    if (this._logT > 0) return;
    this._logT = REWIND.sample;
    const t = this.ctx.time.elapsed;
    const p = mv.position;
    // a teleport (spawn, a respawn): don't ride back across the map
    const last = this._log[this._log.length - 1];
    if (last && Math.hypot(p.x - last[1], p.y - last[2], p.z - last[3]) > 15) this._log.length = 0;
    this._log.push([t, p.x, p.y, p.z, pl.health?.value ?? 100]);
    if (this._log.length > SAMPLES) this._log.shift();
  }

  /** the BLINK charge meter, 0..charges (fractional while one comes back) */
  get blinkMeter() {
    return this.charges + (this.charges < BLINK.charges && this._recharge > 0 ? 1 - this._recharge / BLINK.recharge : 0);
  }

  /** AIM pressed with the twins out */
  rewind() {
    if (this.rewindLeft > 0 || this._log.length < 2) return false;
    const pl = this.ctx.peek('player');
    const mv = pl?.movement;
    if (!mv || mv.rewinding || pl.health?.dead) return false;
    const t0 = this.ctx.time.elapsed - REWIND.back;
    // the path back: now first, then older and older down to 3 s ago
    const pts = [[mv.position.x, mv.position.y, mv.position.z]];
    let hp = pl.health?.value ?? 100;
    for (let i = this._log.length - 1; i >= 0; i--) {
      const s = this._log[i];
      pts.push([s[1], s[2], s[3]]);
      hp = s[4];
      if (s[0] <= t0) break;
    }
    if (!mv.startRewind(pts, REWIND.travel)) return false;
    this.rewindLeft = REWIND.cooldown;
    this._log.length = 0;
    this.stats.rewinds++;
    const e = this._rwEv;
    e.hp = hp;
    e.handled = false;
    e.from = pts[0];
    e.to = pts[pts.length - 1];
    e.path = pts;
    this.ctx.events.emit('player:rewind', e);
    this._fireEv.weapon.id = 'rewind';
    this._fireEv.kind = 'rewind';
    this.ctx.events.emit('weapon:fire', this._fireEv);
    // nobody owns my health but me (practice, offline): set it here
    if (!e.handled && pl.health && hp > pl.health.value) pl.health.heal(hp - pl.health.value);
    return true;
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}

/**
 * The host's record of everyone's health for REWIND: one sample a quarter
 * second, 4 s kept. A death clears that player's record (a new life does not
 * rewind into the old one).
 */
export class HpLog {
  constructor() {
    this._m = new Map();
    this._next = 0;
  }

  /** `each(fn)` calls fn(key, hp, alive) for every player */
  tick(now, each) {
    if (now < this._next) return;
    this._next = now + 0.25;
    each((key, hp, alive) => {
      let a = this._m.get(key);
      if (!a) this._m.set(key, (a = []));
      if (!alive) return void (a.length = 0);
      a.push(now, hp);
      while (a.length > 2 && a[0] < now - REWIND.back - 1) a.splice(0, 2);
    });
  }

  /** the health to rewind to: the best of now and REWIND.back ago */
  target(key, now, hp) {
    const a = this._m.get(key);
    if (!a?.length) return hp;
    let then = a[1];
    for (let i = 0; i < a.length; i += 2) {
      if (a[i] >= now - REWIND.back - 0.15) {
        then = a[i + 1];
        break;
      }
    }
    return Math.max(hp, then);
  }

  clear() {
    this._m.clear();
  }
}
