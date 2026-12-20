/**
 * PREYSIGHT: a hunter's bolt-action (the def is defs.js `prey`, the light and
 * the overlays fx/prey.js, the sounds audio/duel.js `_prey`).
 *
 *   FIRE        a bolt-action round: 90 body, 150 head
 *   AIM         the scope (a plain sniper scope, red dot)
 *   SKILL 1 (Z) CLOAK: 4 s unseen, only a colourless shimmer. The first shot
 *               out of it is an AMBUSH (110). Shooting or being hit ends it.
 *               12 s cooldown, from when it ends. Z again drops it early
 *   SKILL 2 (T) POUNCE: a long, high leap the way you look. The scope holds
 *               dead still in the air. 7 s cooldown
 *   ULT (G)     THE HUNT: 10 s, every enemy shows red through walls, for my
 *               whole team (the state packet's hunt bit, party/wire.js)
 *   PASSIVE     TROPHY: a headshot kill ends the cloak's cooldown and the host
 *               gives back 25 health (party `_hostDamage`, preyHeal)
 *
 * Nothing here is an ability claim: the shots are the gun's own rounds, the
 * cloak and the hunt ride on the state packet (flags 128 / 256).
 */
import * as THREE from 'three';

export const PREY = {
  ambush: 110,
  cloakT: 4, cloakCd: 12,
  leapH: 14.5, leapV: 8.4, leapCd: 7,
  huntT: 10,
  trophyHeal: 25,
};

/** Host: health a PREYSIGHT headshot kill gives back to its owner. */
export function preyHeal(weapon, killed, part) {
  return weapon === 'prey' && killed && part === 'head' ? PREY.trophyHeal : 0;
}

const _f = new THREE.Vector3();

export class PreyKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.stats = { cloaks: 0, ambush: 0, leaps: 0, hunts: 0, trophies: 0 };
    this.reset();
    this._ui = { alt: 'SCOPE', altEmpty: false, r: 'R', rEmpty: false, s1: 'CLOAK', s1k: 0, s1Empty: false, s1Left: 0, s2: 'POUNCE', s2k: 0, s2Empty: false, s2Left: 0, ult: 'HUNT' };
    this._off = [
      // being hit drops the cloak
      ctx.events.on('damage:taken', (e) => this.cloaked && (e?.amount ?? 1) > 0 && this._uncloak('hit')),
      // TROPHY: a headshot kill with PREYSIGHT in hand
      ctx.events.on('damage:dealt', (e) => {
        if (!e?.killed || !e.headshot) return;
        const wp = ctx.peek('weapons');
        if (wp?.activeId !== 'prey' || wp.holstered) return;
        const t = performance.now();
        if (t - this._trophyAt < 400) return; // my claim and the host's echo of the same kill
        this._trophyAt = t;
        this._trophy();
      }),
    ];
  }

  reset() {
    if (this.cloakLeft > 0) this.ctx.events.emit('prey:cloak', { on: false, why: 'reset' });
    if (this.huntLeft > 0) this.ctx.events.emit('prey:hunt', { on: false });
    this.cloakLeft = 0;
    this.cloakCd = 0;
    this.leapCd = 0;
    this.huntLeft = 0;
    this.leaping = false;
    this._leapT = 0;
    this._trophyAt = -1e9;
  }

  refill() {
    this.reset();
  }

  get cloaked() {
    return this.cloakLeft > 0;
  }

  get hunting() {
    return this.huntLeft > 0;
  }

  ui() {
    const o = this._ui;
    o.s1 = this.cloaked ? `${Math.ceil(this.cloakLeft)}` : 'CLOAK';
    o.s1k = this.cloaked ? 0 : this.cloakCd / PREY.cloakCd;
    o.s1Empty = !this.cloaked && this.cloakCd > 0;
    o.s1Left = this.cloakCd;
    o.s2k = this.leapCd / PREY.leapCd;
    o.s2Empty = this.leapCd > 0;
    o.s2Left = this.leapCd;
    o.ult = this.hunting ? `${Math.ceil(this.huntLeft)}` : 'HUNT';
    return o;
  }

  _sfx(kind) {
    this.ctx.events.emit('prey:sfx', { kind, at: null });
  }

  control(dt, input, live) {
    const pl = this.ctx.peek('player');
    if (!pl || pl.dead || !live) return;
    const pressed = (a) => !!input.actionPressed?.(a);
    if (pressed('skill1')) {
      if (this.cloaked) this._uncloak('manual');
      else this.cloak();
    }
    if (pressed('skill2')) this.leap();
    const wp = this.ctx.peek('weapons');
    if (pressed('ult') && wp && wp.ult >= 1 && !this.hunting) {
      wp.ult = 0;
      this.hunt();
    }
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    if (pl?.dead) {
      if (this.cloakLeft > 0 || this.huntLeft > 0 || this.cloakCd > 0 || this.leapCd > 0) this.reset();
      return;
    }
    if (this.cloakLeft > 0) {
      this.cloakLeft -= dt;
      if (this.cloakLeft <= 0) this._uncloak('time');
    } else if (this.cloakCd > 0) this.cloakCd = Math.max(0, this.cloakCd - dt);
    if (this.leapCd > 0) this.leapCd = Math.max(0, this.leapCd - dt);
    if (this.huntLeft > 0) {
      this.huntLeft -= dt;
      if (this.huntLeft <= 0) {
        this.huntLeft = 0;
        this.ctx.events.emit('prey:hunt', { on: false });
        this._sfx('huntEnd');
      }
    }
    // the pounce: airborne until the feet find the ground again
    if (this.leaping) {
      this._leapT += dt;
      const mv = pl?.movement;
      if (this._leapT > 0.25 && mv?.grounded) {
        this.leaping = false;
        this.ctx.events.emit('prey:land', {});
        this._sfx('land');
      } else if (this._leapT > 4) this.leaping = false;
    }
  }

  cloak() {
    if (this.cloaked || this.cloakCd > 0) return false;
    this.cloakLeft = PREY.cloakT;
    this.stats.cloaks++;
    this.ctx.events.emit('prey:cloak', { on: true });
    this._sfx('cloak');
    return true;
  }

  _uncloak(why) {
    if (!this.cloaked) return;
    this.cloakLeft = 0;
    this.cloakCd = PREY.cloakCd;
    this.ctx.events.emit('prey:cloak', { on: false, why });
    this._sfx(why === 'shot' ? 'ambush' : 'decloak');
  }

  /** The gun's round, before it flies: out of the cloak it is the ambush. */
  shotDamage(base) {
    return this.cloaked ? PREY.ambush : base;
  }

  /** The gun fired (weapons/index.js, after the round is spawned). */
  shot() {
    if (!this.cloaked) return;
    this.stats.ambush++;
    this._uncloak('shot');
  }

  leap() {
    if (this.leapCd > 0) return false;
    const pl = this.ctx.peek('player');
    const mv = pl?.movement;
    if (!mv?.launch) return false;
    this.ctx.camera.getWorldDirection(_f);
    const up = _f.y;
    _f.y = 0;
    if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1);
    _f.normalize();
    // looking up throws it higher and a little shorter; looking down, flatter
    const h = PREY.leapH * (1 - 0.25 * Math.max(0, up));
    const v = PREY.leapV + 4 * Math.max(0, up) - 2 * Math.max(0, -up);
    mv.launch(_f.x * h, v, _f.z * h);
    this.leapCd = PREY.leapCd;
    this.leaping = true;
    this._leapT = 0;
    this.stats.leaps++;
    pl.addKick?.(0.03, 0, 0);
    this.ctx.events.emit('prey:leap', {});
    this._sfx('leap');
    return true;
  }

  hunt() {
    this.huntLeft = PREY.huntT;
    this.stats.hunts++;
    this.ctx.events.emit('prey:hunt', { on: true });
    this._sfx('hunt');
  }

  _trophy() {
    this.stats.trophies++;
    if (!this.cloaked) this.cloakCd = 0;
    // in a party the host heals (preyHeal); alone, the practice range heals here
    const party = this.ctx.peek('party');
    if (!party?.live) this.ctx.peek('player')?.health?.heal?.(PREY.trophyHeal);
    this.ctx.events.emit('prey:trophy', {});
    this._sfx('trophy');
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}
