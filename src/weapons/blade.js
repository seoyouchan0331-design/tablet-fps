/**
 * KAGEBLADE: a katana in two hands (the gameplay; the model is
 * maul-model.js bladeBody, the light fx/blade.js).
 *
 *   FIRE        a three-cut chain, each 45: up from the lower right, flat from
 *               the left shoulder, down from the raised right. Each cut is a
 *               held wind-up and a snap; the third also throws a crescent (40)
 *   AIM (hold)  DEFLECT: the blade turns everything from ahead (the host blocks
 *               it). A 2 s gauge drains while held. Blocked in the first 0.22 s:
 *               the shot goes back to whoever fired it (35)
 *   SKILL 1 (Z) GALE STEP: 3 charges, a 9 m dash that cuts all on its line (55).
 *               It leaves an afterimage that bots shoot for 0.7 s. A kill within
 *               0.8 s of a dash gives the charge back
 *   SKILL 2 (T) KAGETSUKI: hold to draw it out (0.25..0.8 s), let go: a huge
 *               black-red crescent flies 34 m, through everyone (70..130)
 *   ULT (G)     MUEIKEN: focus. For up to 5 s every enemy in view gets a mark
 *               that grows (25 + 150 / s, up to 260). FIRE (or G, or time)
 *               draws: one flash, the blade is sheathed, every mark bursts.
 *               Not a sitting duck: shots from the front are turned away for
 *               the whole focus + draw, you move at 90 %, GALE STEP still works
 *   PASSIVE     the host gives back 20 % of blade damage dealt, +30 on a kill
 *
 * The cuts are ability claims (abilities.js); the deflect is the host's call
 * (party/match `_hostParry`), told back to the deflector.
 */
import * as THREE from 'three';
import { foes } from './maul.js';

export const BLADE = {
  reach: 2.7, arc: 1.6, combo: 60, comboHead: 1.5, wind: 0.19, comboGap: 0.46, comboReset: 1.0,
  wave: 90, waveRange: 22, waveSpeed: 50, waveHalf: 1.7,
  gauge: 2, gaugeRegen: 1, gaugeDelay: 0.5, perfect: 0.22, reflect: 35, cone: 0.35,
  dashCharges: 3, dashRecharge: 3.5, dashDist: 9, dashTime: 0.16, dashCarry: 6, dash: 55, dashHalf: 1.5, dashRefund: 0.8, decoy: 0.7,
  moonMin: 0.25, moonFull: 0.8, moonLo: 70, moonHi: 130, moonRange: 50, moonSpeed: 56, moonHalf: 3.2, moonCd: 7,
  focusT: 5, markBase: 25, markRate: 150, markMax: 260, ultRange: 40, ultMax: 8, ultView: 0.62, releaseT: 0.5,
  heal: 0.2, killHeal: 30,
};

/** the waves' turn about their flight (π = level): both lean like the "/" cut that throws them */
export const WAVE_TILT = Math.PI - 0.4;
export const MOON_TILT = Math.PI - 0.6;

export const BLADE_ABILITIES = {
  slash: { damage: BLADE.combo, headMult: BLADE.comboHead, maxClaim: BLADE.reach + 2.2, cycleTime: 0.01, pellets: 1 },
  wave: { damage: BLADE.wave, headMult: 1, maxClaim: BLADE.waveRange + 4, cycleTime: 0.01, pellets: 6, pierce: true },
  kdash: { damage: BLADE.dash, headMult: 1, maxClaim: BLADE.dashDist + 5, cycleTime: 0.01, pellets: 6, pierce: true },
  reflect: { damage: BLADE.reflect, headMult: 1, maxClaim: 120, cycleTime: 0.01, pellets: 4, pierce: true },
  kagetsuki: { damage: BLADE.moonHi, headMult: 1, maxClaim: BLADE.moonRange + 6, cycleTime: 0.01, pellets: 8, pierce: true },
  mueiken: { damage: BLADE.markMax, headMult: 1, maxClaim: BLADE.ultRange + 12, cycleTime: 0.01, pellets: BLADE.ultMax, pierce: true },
};

/** Host: health a KAGEBLADE hit gives back to its owner (0 for any other weapon). */
export function bladeHeal(weapon, amount, killed) {
  if (!(weapon in BLADE_ABILITIES) || !(amount > 0)) return 0;
  return Math.round(amount * BLADE.heal + (killed ? BLADE.killHeal : 0));
}

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** the three cuts: viewmodel clip and the cut's angle on screen (for the light) */
const CUTS = [
  { clip: 'cut1', dir: 2.5 },
  { clip: 'cut2', dir: Math.PI },
  { clip: 'cut3', dir: -2.4 },
];

export class BladeKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.slashLeft = 0;
    this.step = 0; // the next cut of the chain (0..2)
    this.sinceCut = 9;
    this.gauge = BLADE.gauge;
    this._gaugeWait = 0;
    this.deflecting = false;
    this.deflectT = 0;
    this.charges = BLADE.dashCharges;
    this._recharge = 0;
    this.dashing = false;
    this._sinceDash = 9;
    this.moonLeft = 0;
    this.moonHold = -1; // >= 0 while T is held (drawing KAGETSUKI)
    this.focus = null; // MUEIKEN focus { t, marks: Map(actor -> {actor, pos, dmg}) }
    this.release = null; // MUEIKEN draw in progress
    this._pending = [];
    this.waves = [];
    this._dashSpec = { kind: 'kdash', dist: BLADE.dashDist, time: BLADE.dashTime, carry: BLADE.dashCarry };
    this._foes = [];
    this._fireEv = { weapon: { id: 'slash', label: 'KAGEBLADE' }, kind: 'slash', fx: false, melee: true, remote: false };
    this.stats = { slashes: 0, hits: 0, waves: 0, waveHits: 0, blocks: 0, perfect: 0, reflects: 0, dashes: 0, dashHits: 0, refunds: 0, moons: 0, moonHits: 0, ults: 0, ultHits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:kdash', (e) => this._startDash(e)),
      ev.on('player:kdash-end', () => this._endDash()),
      ev.on('damage:dealt', (e) => e?.killed && this._onKill()), // a kill the host confirmed
    ];
  }

  get physics() {
    return this.ctx.peek('physics');
  }

  /** the deflect is up (the host blocks what comes from ahead) */
  /** a guard the host honours: the deflect stance, and the whole MUEIKEN (focus + draw) from the front */
  get guarding() {
    return this.deflecting || !!this.focus || !!this.release;
  }

  /** busy with a move that keeps the hands (no other attacks) */
  get busy() {
    return !!this.focus || !!this.release || this.dashing;
  }

  ui() {
    const out = this._ui ??= { alt: 'DEFLECT', altEmpty: false, r: '—', rEmpty: true, s1: 'STEP', s1k: 0, s1Empty: false, s2: 'KAGETSUKI', s2k: 0, s2Empty: false, ult: 'MUEIKEN' };
    out.alt = this.deflecting ? 'DEFLECT' : this.gauge < BLADE.gauge ? `${Math.round((100 * this.gauge) / BLADE.gauge)}%` : 'DEFLECT';
    out.altEmpty = this.gauge < 0.25;
    out.s1 = `STEP ${this.charges}`;
    out.s1k = this.charges < BLADE.dashCharges ? 1 - this._recharge / BLADE.dashRecharge : 0;
    out.s1Empty = this.charges <= 0;
    out.s1Left = this.charges <= 0 ? BLADE.dashRecharge - this._recharge : 0;
    out.s2 = this.moonHold >= 0 ? 'DRAW' : 'KAGETSUKI';
    out.s2k = this.moonLeft / BLADE.moonCd;
    out.s2Empty = this.moonLeft > 0;
    out.s2Left = this.moonLeft;
    out.ult = this.focus ? 'DRAW!' : 'MUEIKEN';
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

  _hit(actor, amount, point, id, head = false) {
    this.ctx.events.emit('blade:hit', { point, power: amount >= 80 || head, id, head });
    this.ctx.events.emit('damage:dealt', {
      target: actor, amount, headshot: head, killed: false,
      point, weapon: id, shot: this._shots?.[id], melee: true,
    });
  }

  control(dt, input, live) {
    const pl = this.ctx.peek('player');
    if (!pl || pl.dead) return;
    const mv = pl.movement;
    if (!live) {
      this._setDeflect(false);
      return;
    }
    const pressed = (a) => !!input.actionPressed?.(a);
    const wp = this.ctx.peek('weapons');
    // MUEIKEN focus: FIRE or G draws
    if (this.focus) {
      if ((input.fire && !this._fireAtFocus) || pressed('ult')) this._draw();
      if (!input.fire) this._fireAtFocus = false;
      // GALE STEP still works in the focus: step out of a line of fire, the marks keep growing
      if (pressed('skill1') && this.charges > 0 && mv && !mv.galing && !mv.rewinding && !this.dashing) this.dash(mv);
      return;
    }
    if (this.release) return;
    // AIM held: deflect
    this._setDeflect(!!input.ads && this.gauge > 0.05 && !this.dashing && this.moonHold < 0);
    // FIRE: the chain (held: it keeps cutting)
    if (input.fire && !this.deflecting && this.slashLeft <= 0 && !this.dashing && this.moonHold < 0) this.cut();
    if (pressed('skill1') && this.charges > 0 && mv && !mv.galing && !mv.rewinding) this.dash(mv);
    // T: hold to draw KAGETSUKI, let go to throw it
    const t = !!input.action?.('skill2');
    if (t && this.moonHold < 0 && this.moonLeft <= 0 && !this.dashing) {
      this.moonHold = 0;
      this._setDeflect(false);
      this._vm()?.play('moonDraw');
      this.ctx.events.emit('blade:moon-charge', { on: true });
    }
    if (this.moonHold >= 0) {
      this.moonHold += dt;
      this.ctx.events.emit('blade:moon-k', { k: Math.min(1, this.moonHold / BLADE.moonFull) });
      if (!t || this.moonHold >= BLADE.moonFull + 0.6) this._moon();
    }
    if (pressed('ult') && wp && wp.ult >= 1 && !this.dashing && this.moonHold < 0) {
      wp.ult = 0;
      this._startFocus();
      this._fireAtFocus = !!input.fire;
    }
  }

  /* ------------------------------------------------------------ the chain */

  cut() {
    if (this.sinceCut > BLADE.comboReset) this.step = 0;
    const step = this.step;
    const c = CUTS[step];
    this.step = (step + 1) % 3;
    this.sinceCut = 0;
    this.slashLeft = BLADE.comboGap + (step === 2 ? 0.1 : 0);
    this.stats.slashes++;
    this._vm()?.play(c.clip);
    this._emit('slash');
    this.ctx.events.emit('blade:wind', { step });
    this._later(BLADE.wind, () => {
      this.ctx.events.emit('blade:cut', { step, dir: c.dir });
      // the body follows the cut: a small turn of the view the way it goes
      const K = [[-0.012, 0.01, 0.035], [-0.006, -0.022, -0.01], [0.016, 0.012, -0.04]][step];
      this.ctx.peek('player')?.addKick?.(K[0], K[1], K[2]);
      this._fan(BLADE.combo, 'slash');
      if (step === 2) this._wave({ id: 'wave', dmg: BLADE.wave, range: BLADE.waveRange, speed: BLADE.waveSpeed, half: BLADE.waveHalf, tilt: WAVE_TILT, big: false });
    });
    return true;
  }

  /** a fan of rays across the cut, at the eye and lower: the nearest body takes it */
  _fan(amount, id) {
    const eye = this.ctx.peek('player')?.eyePosition;
    const physics = this.physics;
    if (!eye || !physics) return null;
    this.ctx.camera.getWorldDirection(_f);
    _r.crossVectors(_f, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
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
        // a head counts from the middle of the cut, at the eye's height
        const head = h.part === 'head' && dy === 0 && Math.abs(a) <= 0.45;
        if (!best || h.distance < best.distance - 0.05 || (head && !best.head && best.actor === h.actor)) best = { actor: h.actor, point: h.point.clone(), distance: h.distance, head };
      }
    }
    if (!best) return null;
    this.stats.hits++;
    this._hit(best.actor, amount, best.point, id, best.head);
    // hit-stop: the hands hang on the cut
    const vm = this._vm();
    if (vm?.clip) vm.clipT = Math.max(0, vm.clipT - 0.06);
    this.ctx.events.emit('blade:hitstop', { t: 0.06 });
    return best;
  }

  /** a travelling crescent: the third cut's (small) or KAGETSUKI (huge) */
  _wave(o) {
    const eye = this.ctx.peek('player')?.eyePosition;
    if (!eye) return;
    this.ctx.camera.getWorldDirection(_f);
    this._emit(o.id);
    const w = {
      pos: eye.clone().addScaledVector(UP, o.big ? -0.35 : -0.2), dir: _f.clone(), left: o.range,
      speed: o.speed, half: o.half, tall: o.big ? 1.8 : 1.3, dmg: o.dmg, id: o.id, hit: new Set(),
    };
    w.r = new THREE.Vector3().crossVectors(w.dir, UP);
    if (w.r.lengthSq() < 1e-4) w.r.set(1, 0, 0);
    w.r.normalize();
    this.waves.push(w);
    this.ctx.events.emit('blade:wave', { pos: w.pos, dir: w.dir, big: !!o.big, range: w.left, speed: w.speed, half: w.half, tilt: o.tilt ?? Math.PI, k: o.k ?? 1 });
  }

  _stepWaves(dt) {
    const physics = this.physics;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      const step = Math.min(w.left, w.speed * dt);
      // a wall ends it
      const h = physics?.raycast?.(w.pos, w.dir, step, physics.MASK?.WORLD);
      const run = h?.hit ? h.distance : step;
      _b.copy(w.pos).addScaledVector(w.dir, run);
      for (const f of foes(this.ctx, this._foes)) {
        if (w.hit.has(f.actor)) continue;
        const q = f.pos;
        _a.set(q.x, q.y + 1.0, q.z).sub(w.pos);
        const along = _a.dot(w.dir);
        if (along < -0.6 || along > run + 0.6) continue;
        const side = Math.abs(_a.dot(w.r));
        const up = _a.y - along * w.dir.y;
        if (side > w.half || up < -w.tall || up > w.tall) continue;
        w.hit.add(f.actor);
        if (w.id === 'kagetsuki') this.stats.moonHits++;
        else this.stats.waveHits++;
        this._hit(f.actor, w.dmg, new THREE.Vector3(q.x, q.y + 1.1, q.z), w.id);
      }
      w.pos.copy(_b);
      w.left -= run;
      if (h?.hit || w.left <= 1e-3) {
        this.waves.splice(i, 1);
        if (h?.hit) this.ctx.events.emit('blade:wave-wall', { point: h.point?.clone?.() ?? w.pos.clone(), big: w.id === 'kagetsuki' });
      }
    }
  }

  /* ------------------------------------------------------------ deflect */

  _setDeflect(on) {
    if (on === this.deflecting) return;
    this.deflecting = on;
    this.deflectT = 0;
    if (on) {
      this._vm()?.play('guard');
      this._emit('parry');
    } else {
      const vm = this._vm();
      if (vm?.clipName?.startsWith('guard') && vm.clipName !== 'guardOut') vm.play('guardOut');
    }
    this.ctx.events.emit('blade:deflect', { on });
  }

  /** the host says the deflect turned a hit from `from` (their eye) */
  onParried(from) {
    this.stats.blocks++;
    if (this.focus || this.release) {
      // MUEIKEN: the blade turns the shot away for free, no counter
      this.ctx.events.emit('blade:block', { from, perfect: false });
      return;
    }
    const perfect = this.deflectT <= BLADE.perfect;
    this.gauge = Math.max(0, this.gauge - 0.12); // each turned shot costs a little
    this.ctx.events.emit('blade:block', { from, perfect });
    const vm = this._vm();
    if (vm && this.deflecting) vm.play(this.stats.blocks % 2 ? 'guardHitA' : 'guardHitB');
    if (!perfect || !Array.isArray(from) || !from.every(Number.isFinite)) return;
    this.stats.perfect++;
    // the shot goes back: whoever stands nearest the point it came from
    let best = null;
    for (const f of foes(this.ctx, this._foes)) {
      const d = Math.hypot(f.pos.x - from[0], f.pos.y + 1.4 - from[1], f.pos.z - from[2]);
      if (d < 2.5 && (!best || d < best.d)) best = { d, f };
    }
    if (!best) return;
    this.stats.reflects++;
    const q = best.f.pos;
    this._emit('reflect');
    const eye = this.ctx.peek('player')?.eyePosition;
    this.ctx.events.emit('blade:reflect', { from: eye?.clone(), to: new THREE.Vector3(q.x, q.y + 1.3, q.z) });
    this._hit(best.f.actor, BLADE.reflect, new THREE.Vector3(q.x, q.y + 1.3, q.z), 'reflect');
  }

  /* ------------------------------------------------------------ gale step */

  dash(mv) {
    if (this.charges <= 0 || !mv?._startGale) return false;
    this._setDeflect(false);
    this.charges--;
    // (flat: along the look on the ground, a little up and down in the air)
    mv._startGale(this._dashSpec, this.ctx.time.elapsed);
    return true;
  }

  _startDash(e) {
    this.dashing = true;
    this.stats.dashes++;
    this._dashFrom = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
    this._dashHit = new Set();
    this._ghostT = 0;
    this._sinceDash = 0;
    this._vm()?.play('dash');
    this._emit('kdash');
    const pl = this.ctx.peek('player');
    this.ctx.events.emit('blade:kdash', { from: this._dashFrom.clone(), yaw: pl?.movement?.yaw ?? 0 });
    this.ctx.events.emit('blade:decoy', { pos: this._dashFrom.clone(), yaw: pl?.movement?.yaw ?? 0, t: BLADE.decoy });
  }

  /** everyone along the line just run, cut on the way (each once) */
  _dashCuts(a, b) {
    _d.subVectors(b, a);
    const len2 = Math.max(1e-6, _d.lengthSq());
    for (const f of foes(this.ctx, this._foes)) {
      if (this._dashHit.has(f.actor)) continue;
      const q = f.pos;
      _a.set(q.x, q.y, q.z).sub(a);
      const k = Math.max(0, Math.min(1, _a.dot(_d) / len2));
      _b.copy(a).addScaledVector(_d, k);
      const dx = q.x - _b.x, dz = q.z - _b.z, dy = q.y - _b.y;
      if (Math.hypot(dx, dz) > BLADE.dashHalf || dy < -1.8 || dy > 1.8) continue;
      this._dashHit.add(f.actor);
      this.stats.dashHits++;
      this._hit(f.actor, BLADE.dash, new THREE.Vector3(q.x, q.y + 1.1, q.z), 'kdash');
    }
  }

  _endDash() {
    if (!this.dashing) return;
    this.dashing = false;
    const to = this.ctx.peek('player')?.position;
    if (to && this._dashFrom) {
      this._dashCuts(this._dashFrom, to);
      this.ctx.events.emit('blade:kdash-end', { a: this._dashFrom.clone(), b: to.clone() });
    }
    if (this.focus) this._vm()?.play('focus'); // stepped mid-focus: back to the focus pose
  }

  _onKill() {
    // a kill right after a step gives the charge back
    if (this._sinceDash <= BLADE.dashRefund && this.charges < BLADE.dashCharges) {
      this.charges++;
      this.stats.refunds++;
      this.ctx.events.emit('blade:refund', {});
    }
  }

  /* ------------------------------------------------------------ KAGETSUKI */

  _moon() {
    const held = this.moonHold;
    this.moonHold = -1;
    this.ctx.events.emit('blade:moon-charge', { on: false });
    if (held < BLADE.moonMin) {
      // let go too soon: nothing thrown, no cooldown
      const vm = this._vm();
      if (vm?.clipName === 'moonDraw') vm.play('guardOut');
      return;
    }
    const k = Math.min(1, (held - BLADE.moonMin) / (BLADE.moonFull - BLADE.moonMin));
    this.moonLeft = BLADE.moonCd;
    this.stats.moons++;
    this._vm()?.play('moonCut');
    this._later(0.06, () => {
      this.ctx.events.emit('blade:cut', { step: 4, dir: 2.75, big: true });
      this._wave({
        id: 'kagetsuki', dmg: Math.round(BLADE.moonLo + (BLADE.moonHi - BLADE.moonLo) * k), range: BLADE.moonRange,
        speed: BLADE.moonSpeed, half: BLADE.moonHalf * (0.75 + 0.25 * k), tilt: MOON_TILT, big: true, k,
      });
    });
  }

  /* ------------------------------------------------------------ MUEIKEN */

  _startFocus() {
    this._setDeflect(false);
    this.stats.ults++;
    this.focus = { t: 0, marks: new Map() };
    this._vm()?.play('focus');
    const mv = this.ctx.peek('player')?.movement;
    if (mv) mv.skillScale = 0.9;
    this.ctx.events.emit('blade:focus', { on: true });
  }

  /** marks: every enemy in view and sight grows its mark while the focus lasts */
  _stepFocus(dt) {
    const F = this.focus;
    F.t += dt;
    const eye = this.ctx.peek('player')?.eyePosition;
    const physics = this.physics;
    if (eye) {
      this.ctx.camera.getWorldDirection(_f);
      const seen = new Set();
      for (const f of foes(this.ctx, this._foes)) {
        const q = f.pos;
        _a.set(q.x, q.y + 1.1, q.z);
        _d.subVectors(_a, eye);
        const d = _d.length();
        if (d > BLADE.ultRange || d < 1e-3) continue;
        if (_d.dot(_f) / d < BLADE.ultView) continue;
        if (physics && !physics.lineOfSight(eye, _a)) continue;
        seen.add(f.actor);
        let m = F.marks.get(f.actor);
        if (!m) {
          if (F.marks.size >= BLADE.ultMax) continue;
          F.marks.set(f.actor, (m = { actor: f.actor, pos: new THREE.Vector3(), dmg: BLADE.markBase, seen: true }));
          this.ctx.events.emit('blade:mark', { actor: f.actor });
        }
        m.pos.copy(_a);
        m.seen = true;
        m.dmg = Math.min(BLADE.markMax, m.dmg + BLADE.markRate * dt);
      }
      for (const m of F.marks.values()) if (!seen.has(m.actor)) m.seen = false;
    }
    if (F.t >= BLADE.focusT) this._draw();
  }

  /** draw: one flash across every mark in sight, the blade sheathed, they burst */
  _draw() {
    const F = this.focus;
    if (!F) return;
    this.focus = null;
    const mv = this.ctx.peek('player')?.movement;
    if (mv) mv.skillScale = 1;
    const targets = [...F.marks.values()].filter((m) => m.seen);
    this.ctx.events.emit('blade:focus', { on: false });
    this._vm()?.play('iai');
    this.release = { t: 0, targets, burst: false };
    this.ctx.events.emit('blade:iai', { targets: targets.map((m) => m.pos.clone()) });
  }

  _stepRelease(dt) {
    const R = this.release;
    R.t += dt;
    if (!R.burst && R.t >= BLADE.releaseT) {
      R.burst = true;
      this._emit('mueiken');
      this.ctx.events.emit('blade:sheathe', {});
      for (const m of R.targets) {
        this.stats.ultHits++;
        this.ctx.events.emit('blade:ult-burst', { pos: m.pos.clone(), dmg: m.dmg });
        this._hit(m.actor, Math.round(m.dmg), m.pos.clone(), 'mueiken');
      }
    }
    if (R.t >= BLADE.releaseT + 0.35) this.release = null;
  }

  /** the marks for the HUD: [{ pos, k }] (k 0..1 of a kill on 100 HP) */
  marks() {
    if (!this.focus) return null;
    return this.focus.marks;
  }

  /* ------------------------------------------------------------ time */

  _later(t, fn) {
    this._pending.push({ t, fn });
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    if (pl?.dead) {
      this.reset();
      return;
    }
    this.sinceCut += dt;
    this._sinceDash += dt;
    if (this.slashLeft > 0) this.slashLeft -= dt;
    if (this.moonLeft > 0) this.moonLeft = Math.max(0, this.moonLeft - dt);
    // the deflect gauge
    if (this.deflecting) {
      this.deflectT += dt;
      this.gauge = Math.max(0, this.gauge - dt);
      this._gaugeWait = BLADE.gaugeDelay;
      if (this.gauge <= 0.05) this._setDeflect(false);
    } else if (this._gaugeWait > 0) this._gaugeWait -= dt;
    else this.gauge = Math.min(BLADE.gauge, this.gauge + BLADE.gaugeRegen * dt);
    // the step charges
    if (this.charges < BLADE.dashCharges) {
      this._recharge += dt;
      if (this._recharge >= BLADE.dashRecharge) {
        this._recharge = 0;
        this.charges++;
      }
    } else this._recharge = 0;
    for (let i = this._pending.length - 1; i >= 0; i--) {
      const p = this._pending[i];
      p.t -= dt;
      if (p.t > 0) continue;
      this._pending.splice(i, 1);
      p.fn();
    }
    if (this.waves.length) this._stepWaves(dt);
    if (this.dashing) {
      // cut on the way (not only at the end), and dark afterimages
      const to = pl?.position;
      if (to && this._dashFrom) this._dashCuts(this._dashFrom, to);
      this._ghostT -= dt;
      if (this._ghostT <= 0 && to) {
        this._ghostT = 0.035;
        this.ctx.events.emit('blade:ghost', { pos: to.clone(), yaw: pl.movement?.yaw ?? 0 });
      }
      if (pl?.movement && !pl.movement.galing) this._endDash();
    }
    if (this.focus) this._stepFocus(dt);
    if (this.release) this._stepRelease(dt);
  }

  reset() {
    this._setDeflect(false);
    this.dashing = false;
    this.moonHold = -1;
    this._pending.length = 0;
    this.waves.length = 0;
    if (this.focus) {
      this.focus = null;
      this.ctx.events.emit('blade:focus', { on: false });
    }
    this.release = null;
    const mv = this.ctx.peek('player')?.movement;
    if (mv) mv.skillScale = 1;
  }

  refill() {
    this.reset();
    this.gauge = BLADE.gauge;
    this.charges = BLADE.dashCharges;
    this._recharge = 0;
    this.moonLeft = 0;
    this.slashLeft = 0;
    this.step = 0;
  }

  dispose() {
    this.reset();
    for (const off of this._off) off?.();
  }
}

/**
 * Host: does `target`'s guard (the deflect, a spinning hammer) stop a hit from
 * `from`? `yaw` the way they face, `pos` their feet.
 */
export function guardFaces(pos, yaw, from) {
  if (!pos || !Array.isArray(from) || !from.every(Number.isFinite)) return false;
  const dx = from[0] - pos.x, dz = from[2] - pos.z;
  const l = Math.hypot(dx, dz);
  if (l < 0.3) return true; // point blank: in front
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / l >= BLADE.cone;
}
