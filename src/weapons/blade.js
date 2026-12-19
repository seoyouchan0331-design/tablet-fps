/**
 * KAGEBLADE: a katana held in two hands (the gameplay; the model is
 * maul-model.js bladeBody, the cuts' light fx/blade.js).
 *
 *   FIRE        a three-cut chain, each 40 (0.28 s apart, the chain resets
 *               after 0.7 s): up from the lower right, a wide flat cut from
 *               behind the left shoulder, then down from the raised right; the
 *               third also throws a red crescent 10 m ahead (40)
 *   AIM         VERTICAL FLASH: overhead, both hands, straight down: a tall
 *               wave 15 m ahead (85), every 4 s
 *   SKILL 1 (Z) PARRY: 0.3 s, everything from ahead (120 deg) is blocked by the
 *               host. A block: 0.3 s of slow motion on my screen, then a dash
 *               to whoever it was (anywhere in sight) ending in a downward cut
 *               (100). A parry that blocks nothing: none for 2.5 s
 *   SKILL 2 (T) LUNGE: a 10 m dash through them; 0.3 s later the red line it
 *               leaves bursts (80 to everyone on it), cooldown 6 s
 *   ULT (G)     MUEIKEN: the sword goes up, my shadows cut every enemy within
 *               20 m in sight, it comes down, is sheathed: every cut bursts (150)
 *
 * The cuts are ability claims (abilities.js BLADE_ABILITIES); the parry is
 * the host's call (party/match `_guarded`), told back to the parrier.
 */
import * as THREE from 'three';
import { foes } from './maul.js';

export const BLADE = {
  reach: 2.6, arc: 1.5, combo: 40, comboGap: 0.28, comboReset: 0.7, strikeDelay: 0.07,
  wave: 40, waveRange: 10, waveSpeed: 34, waveHalf: 1.5,
  chop: 85, chopRange: 15, chopSpeed: 40, chopHalf: 0.8, chopCd: 4, chopWind: 0.3,
  parryT: 0.3, parryLock: 2.5, cone: 0.5, slowT: 0.3, slowScale: 0.25,
  counter: 100, counterRange: 60, counterReach: 3.5,
  lungeDist: 10, lungeTime: 0.18, lungeCarry: 5, lunge: 80, lungeCd: 6, lungeDelay: 0.3, lungeHalf: 1.3,
  ult: 150, ultRange: 20, ultMax: 6, ultGap: 0.12, ultLead: 0.35,
};

export const BLADE_ABILITIES = {
  slash: { damage: BLADE.combo, maxClaim: BLADE.reach + 2.2, cycleTime: 0.01, pellets: 1 },
  wave: { damage: BLADE.wave, maxClaim: BLADE.waveRange + 4, cycleTime: 0.01, pellets: 4, pierce: true },
  chop: { damage: BLADE.chop, maxClaim: BLADE.chopRange + 4, cycleTime: 0.01, pellets: 4, pierce: true },
  counter: { damage: BLADE.counter, maxClaim: BLADE.counterReach + 3, cycleTime: 0.01, pellets: 1, pierce: true },
  lunge: { damage: BLADE.lunge, maxClaim: BLADE.lungeDist + 5, cycleTime: 0.01, pellets: 4, pierce: true },
  mueiken: { damage: BLADE.ult, maxClaim: BLADE.ultRange + 12, cycleTime: 0.01, pellets: BLADE.ultMax, pierce: true },
};

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
/** the three cuts: viewmodel clip, the light's angle on screen (rad) and sweep */
const CUTS = [
  { clip: 'cut1', dir: 2.36, sweep: 1 },
  { clip: 'cut2', dir: Math.PI, sweep: -1 },
  { clip: 'cut3', dir: -2.36, sweep: 1 },
];

export class BladeKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.slashLeft = 0;
    this.step = 0; // the next cut of the chain (0..2)
    this.sinceCut = 9;
    this.chopLeft = 0;
    this.parryLeft = 0;
    this.lockLeft = 0;
    this.lungeLeft = 0;
    this.lunging = false;
    this._blocked = false;
    this._pending = []; // cuts that land a moment after the press { t, fn }
    this.waves = []; // { pos, dir, r, left, speed, half, tall, dmg, id, hit }
    this.lines = []; // lunge cut lines waiting to burst { t, a, b }
    this.ultS = null; // MUEIKEN in progress
    this._slowUntil = 0;
    this._lungeSpec = { kind: 'lunge', dist: BLADE.lungeDist, time: BLADE.lungeTime, carry: BLADE.lungeCarry };
    this._counterSpec = { kind: 'counter', dist: 4, time: 0.2, carry: 2 };
    this._foes = [];
    this._from = new THREE.Vector3();
    this._fireEv = { weapon: { id: 'slash', label: 'KAGEBLADE' }, kind: 'slash', fx: false, melee: true, remote: false };
    this.stats = { slashes: 0, hits: 0, waves: 0, waveHits: 0, chops: 0, chopHits: 0, parries: 0, blocks: 0, misses: 0, counters: 0, counterHits: 0, lunges: 0, lungeHits: 0, ults: 0, ultHits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('player:lunge', (e) => this._startLunge(e)),
      ev.on('player:lunge-end', () => this._endLunge()),
      ev.on('player:counter-end', () => this._counterCut()),
    ];
  }

  get physics() {
    return this.ctx.peek('physics');
  }

  /** the parry window is open (the host blocks what comes from ahead) */
  get guarding() {
    return this.parryLeft > 0;
  }

  /** busy with a move that keeps the hands (no other attacks) */
  get busy() {
    return !!this.ultS || this.lunging || this._countering;
  }

  ui() {
    const out = this._ui ??= { alt: 'FLASH', altEmpty: false, r: '—', rEmpty: true, s1: 'PARRY', s1k: 0, s1Empty: false, s2: 'LUNGE', s2k: 0, s2Empty: false, ult: 'MUEIKEN' };
    out.alt = this.chopLeft > 0 ? `${Math.ceil(this.chopLeft)}` : 'FLASH';
    out.altEmpty = this.chopLeft > 0;
    out.s1k = this.lockLeft / BLADE.parryLock;
    out.s1Empty = this.lockLeft > 0;
    out.s1Left = this.lockLeft;
    out.s2k = this.lungeLeft / BLADE.lungeCd;
    out.s2Empty = this.lungeLeft > 0;
    out.s2Left = this.lungeLeft;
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

  _hit(actor, amount, point, id) {
    this.ctx.events.emit('blade:hit', { point, power: amount >= 80 });
    this.ctx.events.emit('damage:dealt', {
      target: actor, amount, headshot: false, killed: false,
      point, weapon: id, shot: this._shots?.[id], melee: true,
    });
  }

  control(dt, input, live) {
    const pl = this.ctx.peek('player');
    if (!pl || pl.dead) return;
    const mv = pl.movement;
    if (!live) return;
    if (this.ultS) return; // the hands are on MUEIKEN
    const pressed = (a) => !!input.actionPressed?.(a);
    // FIRE: the chain (held: it keeps cutting)
    if (input.fire && this.slashLeft <= 0 && !this.lunging && !this._countering && !this._chopping) this.cut();
    // AIM: the vertical flash
    const alt = !!input.ads;
    if (alt && !this._altPrev && this.chopLeft <= 0 && !this.lunging && !this._chopping) this.chop();
    this._altPrev = alt;
    if (pressed('skill1') && this.lockLeft <= 0 && this.parryLeft <= 0) this.parry();
    if (pressed('skill2') && this.lungeLeft <= 0 && mv && !mv.galing && !mv.rewinding) this.lunge(mv);
    const wp = this.ctx.peek('weapons');
    if (pressed('ult') && wp && wp.ult >= 1 && !this.lunging && !this._countering && this.ultimate()) wp.ult = 0;
  }

  /* ------------------------------------------------------------ the chain */

  cut() {
    if (this.sinceCut > BLADE.comboReset) this.step = 0;
    const step = this.step;
    const c = CUTS[step];
    this.step = (step + 1) % 3;
    this.sinceCut = 0;
    this.slashLeft = BLADE.comboGap;
    this.stats.slashes++;
    this._vm()?.play(c.clip);
    this._emit('slash');
    this.ctx.events.emit('blade:slash', { side: c.sweep, dir: c.dir, step });
    this._later(BLADE.strikeDelay, () => {
      this._fan(BLADE.combo, 'slash');
      if (step === 2) this._wave(false);
    });
    return true;
  }

  /** a fan of rays across the cut, at the eye and a little lower: the nearest body takes it */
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
        if (!best || h.distance < best.distance) best = { actor: h.actor, point: h.point.clone(), distance: h.distance };
      }
    }
    if (!best) return null;
    this.stats.hits++;
    this._hit(best.actor, amount, best.point, id);
    // a beat of hit-stop: the hands hang on the cut
    const vm = this._vm();
    if (vm?.clip) vm.clipT = Math.max(0, vm.clipT - 0.05);
    return best;
  }

  /** a travelling cut of light: flat (the third cut) or tall (the vertical flash) */
  _wave(tall) {
    const eye = this.ctx.peek('player')?.eyePosition;
    if (!eye) return;
    this.ctx.camera.getWorldDirection(_f);
    const id = tall ? 'chop' : 'wave';
    this._emit(id);
    const w = {
      pos: eye.clone().addScaledVector(UP, -0.25), dir: _f.clone(), left: tall ? BLADE.chopRange : BLADE.waveRange,
      speed: tall ? BLADE.chopSpeed : BLADE.waveSpeed, half: tall ? BLADE.chopHalf : BLADE.waveHalf,
      tall, dmg: tall ? BLADE.chop : BLADE.wave, id, hit: new Set(),
    };
    w.r = new THREE.Vector3().crossVectors(w.dir, UP);
    if (w.r.lengthSq() < 1e-4) w.r.set(1, 0, 0);
    w.r.normalize();
    this.waves.push(w);
    if (tall) this.stats.chops++;
    else this.stats.waves++;
    this.ctx.events.emit('blade:wave', { pos: w.pos, dir: w.dir, tall, range: w.left, speed: w.speed });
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
        if (side > w.half) continue;
        if (w.tall ? Math.abs(up) > 2.4 : up < -1.4 || up > 1.4) continue;
        w.hit.add(f.actor);
        if (w.tall) this.stats.chopHits++;
        else this.stats.waveHits++;
        this._hit(f.actor, w.dmg, new THREE.Vector3(q.x, q.y + 1.1, q.z), w.id);
      }
      w.pos.copy(_b);
      w.left -= run;
      if (h?.hit || w.left <= 1e-3) this.waves.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------ the vertical flash */

  chop() {
    this.chopLeft = BLADE.chopCd;
    this._chopping = true;
    this._vm()?.play('chop');
    this.ctx.events.emit('blade:chop-wind', {});
    this._later(BLADE.chopWind, () => {
      this._chopping = false;
      this.ctx.events.emit('blade:slash', { side: 1, dir: -Math.PI / 2, step: 3, tall: true });
      this._fan(BLADE.chop, 'chop') || null;
      this._wave(true);
    });
    return true;
  }

  /* ------------------------------------------------------------ parry and the counter */

  parry() {
    this.parryLeft = BLADE.parryT;
    this._blocked = false;
    this.stats.parries++;
    this._vm()?.play('parry');
    this.ctx.events.emit('blade:parry', { on: true });
    this._emit('parry');
  }

  /** the host says the parry blocked something from `from` (their eye) */
  onParried(from) {
    const first = !this._blocked;
    this._blocked = true;
    this.stats.blocks++;
    this.lockLeft = 0;
    this.parryLeft = Math.max(this.parryLeft, 0.12); // a burst keeps being blocked
    this.ctx.events.emit('blade:block', { from });
    if (!first || this._countering || this.ultS) return;
    if (Array.isArray(from) && from.every(Number.isFinite)) this._from.fromArray(from);
    else return;
    // slow motion on my screen only, then the dash
    const t = this.ctx.time;
    if (t) {
      t.slow = BLADE.slowScale;
      this._slowUntil = now() + BLADE.slowT;
    }
    this._counterWait = true;
  }

  _endSlow() {
    const t = this.ctx.time;
    if (t) t.slow = 1;
    this._slowUntil = 0;
  }

  /** after the slow motion: dash to whoever it was, if they are in sight */
  _counterGo() {
    this._counterWait = false;
    const pl = this.ctx.peek('player');
    const mv = pl?.movement;
    const eye = pl?.eyePosition;
    const physics = this.physics;
    if (!mv || !eye || pl.dead) return;
    _d.copy(this._from).sub(eye);
    const dist = _d.length();
    if (dist > BLADE.counterRange || dist < 1e-3) return;
    if (physics && !physics.lineOfSight(eye, this._from)) return;
    // face them
    mv.yaw = Math.atan2(-_d.x, -_d.z);
    mv.pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(_d.y, Math.hypot(_d.x, _d.z))));
    this.stats.counters++;
    this._countering = true;
    this._emit('counter');
    this._vm()?.play('chop');
    this.ctx.events.emit('blade:counter', { from: pl.position.clone(), to: this._from.clone() });
    const go = dist - 1.6;
    if (go < 0.6 || !mv._startGale) return this._counterCut();
    this._counterSpec.dist = go;
    this._counterSpec.time = Math.min(0.3, Math.max(0.1, go / 70));
    mv._startGale(this._counterSpec, this.ctx.time.elapsed);
  }

  /** arrived: the downward cut on the nearest one ahead */
  _counterCut() {
    if (!this._countering) return;
    this._countering = false;
    const eye = this.ctx.peek('player')?.eyePosition;
    if (!eye) return;
    let best = null;
    for (const f of foes(this.ctx, this._foes)) {
      const d = Math.hypot(f.pos.x - eye.x, f.pos.y + 1 - eye.y, f.pos.z - eye.z);
      if (d <= BLADE.counterReach && (!best || d < best.d)) best = { d, f };
    }
    this.ctx.events.emit('blade:slash', { side: 1, dir: -Math.PI / 2, step: 3, tall: true, power: true });
    if (!best) return;
    this.stats.counterHits++;
    const q = best.f.pos;
    this._hit(best.f.actor, BLADE.counter, new THREE.Vector3(q.x, q.y + 1.2, q.z), 'counter');
  }

  /* ------------------------------------------------------------ lunge */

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
    this.stats.lunges++;
    this._lungeFrom = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
    this._ghostT = 0;
    this._vm()?.play('lunge');
    this._emit('lunge');
    this.ctx.events.emit('blade:lunge', { from: e.from });
  }

  _endLunge() {
    if (!this.lunging) return;
    this.lunging = false;
    const to = this.ctx.peek('player')?.position;
    if (!to || !this._lungeFrom) return;
    const line = { t: BLADE.lungeDelay, a: this._lungeFrom, b: to.clone() };
    this.lines.push(line);
    this.ctx.events.emit('blade:cutline', { a: line.a, b: line.b, delay: BLADE.lungeDelay });
  }

  /** the red line bursts: everyone near it */
  _burstLine(line) {
    this.ctx.events.emit('blade:cutburst', { a: line.a, b: line.b });
    _d.subVectors(line.b, line.a);
    const len2 = Math.max(1e-6, _d.lengthSq());
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      _a.set(q.x, q.y, q.z).sub(line.a);
      const k = Math.max(0, Math.min(1, _a.dot(_d) / len2));
      _b.copy(line.a).addScaledVector(_d, k);
      const dx = q.x - _b.x, dz = q.z - _b.z, dy = q.y - _b.y;
      if (Math.hypot(dx, dz) > BLADE.lungeHalf || dy < -1.6 || dy > 1.6) continue;
      this.stats.lungeHits++;
      this._hit(f.actor, BLADE.lunge, new THREE.Vector3(q.x, q.y + 1.1, q.z), 'lunge');
    }
  }

  /* ------------------------------------------------------------ MUEIKEN */

  ultimate() {
    const pl = this.ctx.peek('player');
    const eye = pl?.eyePosition;
    const physics = this.physics;
    if (!eye) return false;
    const list = [];
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      const d = Math.hypot(q.x - eye.x, q.y + 1 - eye.y, q.z - eye.z);
      if (d > BLADE.ultRange) continue;
      _b.set(q.x, q.y + 1.1, q.z);
      if (physics && !physics.lineOfSight(eye, _b)) continue;
      list.push({ d, actor: f.actor, pos: q });
    }
    if (!list.length) {
      this.ctx.events.emit('blade:ult-none', {});
      return false;
    }
    list.sort((a, b) => a.d - b.d);
    list.length = Math.min(list.length, BLADE.ultMax);
    this.stats.ults++;
    const n = list.length;
    this.ultS = { t: 0, targets: list, next: 0, catchAt: BLADE.ultLead + n * BLADE.ultGap + 0.25, burstAt: 0, caught: false };
    this.ultS.burstAt = this.ultS.catchAt + 0.45;
    this._vm()?.play('ultThrow');
    this.ctx.events.emit('blade:ult', { n });
    return true;
  }

  _stepUlt(dt) {
    const u = this.ultS;
    u.t += dt;
    while (u.next < u.targets.length && u.t >= BLADE.ultLead + u.next * BLADE.ultGap) {
      const tg = u.targets[u.next++];
      this.ctx.events.emit('blade:ult-cut', { pos: tg.pos.clone(), i: u.next - 1 });
    }
    if (!u.caught && u.t >= u.catchAt) {
      u.caught = true;
      this._vm()?.play('ultCatch');
    }
    if (u.t >= u.burstAt) {
      this.ultS = null;
      this._emit('mueiken');
      this.ctx.events.emit('blade:sheathe', {});
      for (const tg of u.targets) {
        this.stats.ultHits++;
        const q = tg.pos;
        this.ctx.events.emit('blade:ult-burst', { pos: new THREE.Vector3(q.x, q.y + 1.1, q.z) });
        this._hit(tg.actor, BLADE.ult, new THREE.Vector3(q.x, q.y + 1.1, q.z), 'mueiken');
      }
    }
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
    if (this._slowUntil && now() >= this._slowUntil) {
      this._endSlow();
      if (this._counterWait) this._counterGo();
    }
    this.sinceCut += dt;
    if (this.slashLeft > 0) this.slashLeft -= dt;
    if (this.chopLeft > 0) this.chopLeft = Math.max(0, this.chopLeft - dt);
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
    for (let i = this._pending.length - 1; i >= 0; i--) {
      const p = this._pending[i];
      p.t -= dt;
      if (p.t > 0) continue;
      this._pending.splice(i, 1);
      p.fn();
    }
    if (this.waves.length) this._stepWaves(dt);
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i];
      l.t -= dt;
      if (l.t > 0) continue;
      this.lines.splice(i, 1);
      this._burstLine(l);
    }
    if (this.lunging) {
      // dark afterimages along the dash
      this._ghostT -= dt;
      if (this._ghostT <= 0 && pl?.position) {
        this._ghostT = 0.04;
        this.ctx.events.emit('blade:ghost', { pos: pl.position.clone(), yaw: pl.movement?.yaw ?? 0 });
      }
      if (pl?.movement && !pl.movement.galing) this._endLunge();
    }
    if (this._countering && pl?.movement && !pl.movement.galing && this._counterStarted) this._counterCut();
    this._counterStarted = this._countering;
    if (this.ultS) this._stepUlt(dt);
  }

  reset() {
    this.parryLeft = 0;
    this.lunging = false;
    this._countering = false;
    this._counterWait = false;
    this._chopping = false;
    this._altPrev = false;
    this._pending.length = 0;
    this.waves.length = 0;
    this.lines.length = 0;
    this.ultS = null;
    if (this._slowUntil) this._endSlow();
  }

  refill() {
    this.reset();
    this.lockLeft = 0;
    this.lungeLeft = 0;
    this.slashLeft = 0;
    this.chopLeft = 0;
    this.step = 0;
  }

  dispose() {
    if (this._slowUntil) this._endSlow();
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
