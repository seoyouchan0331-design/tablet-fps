/**
 * VOLTMAUL: a throwing hammer that comes back (the gameplay; the model is
 * maul-model.js, the lightning fx/storm.js).
 *
 *   FIRE        in hand, tapped: throw it: 40 m/s, a little drop, it spins. A body is
 *               75, a head 150 (a kill). After a body it skips once to the
 *               nearest other enemy within 8 m (40), then drops. Every hit
 *               (throw or recall) chains lightning on to 2 more within 7 m
 *               (25 each); a charged throw to 4 within 10 m (35)
 *               in hand, held: lock on (0.22 s in, then one more every 0.16 s,
 *               up to 3 in sight within 25 m and 30 deg of the crosshair); let go
 *               and the hammer flies to each in turn by itself, curving, 55 a
 *               hit (lightning jumps on to bystanders), then comes home
 *               out of hand, held: hand lightning, 12 m, 8 every 0.2 s
 *   SKILL 1 (Z) recall: it flies straight back to the hand through everything,
 *               45 to everyone on the way
 *   SKILL 2 (T) out of hand: ride the lightning to it (it stops where it is)
 *               and catch it. In hand: a short flight along the look (5 s)
 *   ULT (G)     THUNDERFALL: up, a beat in the air under the storm, then down
 *               like a meteor; the landing is a
 *               shockwave (60 centre, 20 at 5 m, knocked up) and sky bolts
 *               fall on up to 4 enemies within 16 m in sight (70 each)
 *   it comes back by itself after 8 s
 *   ARMOR       with the hammer in hand you take 30% less damage (host side:
 *               party/wire.js maulArmor; the state packet's mh is '' in hand)
 *
 * Every hit is an ability claim (abilities.js MAUL_ABILITIES): the host checks
 * reach and caps the damage like a ROCKET PUNCH's.
 */
import * as THREE from 'three';
import { isTeamMode } from '../party/rules.js';

export const MAUL = {
  speed: 40, gravity: 3.5, flyTime: 1.4, catchDelay: 0.3, throwGap: 0.75, windup: 0.14,
  direct: 75, ricochet: 40, ricochetRange: 8, hitRadius: 0.22,
  recallSpeed: 50, recall: 45, recallRadius: 0.6, autoReturn: 8,
  pullMax: 28, pullAccel: 90, pullRelease: 1.7, holdT: 0.22,
  spinMin: 0.4, flySpeed: 21, flyUp: 6.5, flyCd: 5,
  slamDown: 30, slamRadius: 5, slamMax: 60, slamMin: 20, slamCd: 6, slamUp: 7.5, slamPush: 6,
  boltDelay: 0.55, boltRadius: 3.5, bolt: 70, boltRange: 16, boltCount: 4, boltGap: 0.18, ultUp: 15, ultHang: 0.24, ultDown: 36,
  chargeT: 5, chain: 25, chainRange: 7, chainCount: 2, chainBig: 35, chainBigRange: 10, chainBigCount: 4, chainGap: 0.07,
  zapRange: 12, zapTick: 0.2, zap: 8,
  lockHold: 0.22, lockGap: 0.16, lockMax: 3, lockRange: 25, lockCos: 0.87, releaseT: 0.04,
  seek: 55, seekSpeed: 34, seekPer: 1.3, seekReach: 0.75,
  armor: 0.7, // damage taken while the hammer is in hand (30% less)
};

/** What the host checks each claim against (reach from the claimer's eye, a cap, hits per trigger pull). */
export const MAUL_ABILITIES = {
  mthrow: { damage: MAUL.direct, headMult: 2, maxClaim: 150, cycleTime: 0.01, pellets: 2, pierce: true },
  recall: { damage: MAUL.recall, maxClaim: 150, cycleTime: 0.01, pellets: 6, pierce: true },
  quake: { damage: MAUL.slamMax, maxClaim: 8, cycleTime: 0.01, pellets: 8, pierce: true },
  bolt: { damage: MAUL.bolt, maxClaim: 160, cycleTime: 0.01, pellets: 8, pierce: true },
  chain: { damage: MAUL.chainBig, maxClaim: 180, cycleTime: 0.01, pellets: 8, pierce: true },
  mseek: { damage: MAUL.seek, maxClaim: MAUL.lockRange + 12, cycleTime: 0.01, pellets: MAUL.lockMax, pierce: true },
  zap: { damage: MAUL.zap, maxClaim: MAUL.zapRange + 2, cycleTime: 0.15, pellets: 1 },
};

const GRAV = 9.81;
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _c = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const OFFS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Who can be hit, with where they stand: the duel opponent, party players
 * that are fair game, the practice dummy. Filled into `out` (reused).
 */
export function foes(ctx, out = []) {
  out.length = 0;
  const opp = ctx.peek('opponent');
  const party = ctx.peek('party');
  const team = party?.active && isTeamMode(party.settings?.mode) ? party.players?.get(party.me)?.team : null;
  const ok = (r) => r?.avatar?.alive && r.avatar.root?.visible !== false && !r.avatar.noHit && !r.avatar.shielded;
  if (opp?.visible && ok(opp.duel)) out.push({ actor: opp.duel.target, pos: opp.duel.avatar.position });
  if (opp?.party) {
    for (const [id, r] of opp.party) {
      if (!ok(r)) continue;
      if (team != null && party.players?.get(id)?.team === team) continue;
      out.push({ actor: r.target, pos: r.avatar.position });
    }
  }
  const pr = ctx.peek('practice');
  if (pr?.active && pr.avatar?.alive) out.push({ actor: pr.dummy, pos: pr.avatar.position });
  return out;
}

export class MaulKit {
  constructor(ctx) {
    this.ctx = ctx;
    /** 'hand' | 'fly' | 'seek' | 'fall' | 'stuck' | 'recall' */
    this.state = 'hand';
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.normal = new THREE.Vector3(0, 1, 0);
    this.spin = 0; // visual tumble (rad)
    this.outT = 0;
    this.ricochet = false;
    this._hit = new Set();
    this.autoBack = false;
    this.catchLeft = 0;
    this.spinning = false;
    this.spinT = 0;
    this.pulling = false;
    this._altT = 0;
    this._altOut = false;
    this._altPrev = false;
    this.flyLeft = 0;
    this.slamLeft = 0;
    this.boltLeft = 0;
    this.chargedUntil = 0;
    this.diving = false;
    this.bolts = []; // { t, pos } THUNDERFALL's sky bolts on their way
    this._zapT = 0;
    this._foes = [];
    this.locks = []; // { actor, pos } locked on while FIRE is held; the volley's targets in order
    this._press = null; // FIRE held in hand: { t, lock, lockT }
    this._fireEv = { weapon: { id: 'mthrow', label: 'VOLTMAUL' }, kind: 'mthrow', fx: false, melee: false, remote: false };
    this.stats = { throws: 0, hits: 0, heads: 0, ricochets: 0, recalls: 0, recallHits: 0, catches: 0, sticks: 0, pulls: 0, flights: 0, slams: 0, slamHits: 0, bolts: 0, boltHits: 0, chains: 0, zaps: 0, locks: 0, seeks: 0, seekHits: 0 };
    this._off = [ctx.events.on('player:land', (e) => this._land(e))];
  }

  get physics() {
    return this.ctx.peek('physics');
  }

  get inHand() {
    return this.state === 'hand';
  }

  /** the guard is up (host: frontal bullets blocked) */
  get guarding() {
    return false;
  }

  get charged() {
    return this.ctx.time.elapsed < this.chargedUntil;
  }

  /** what the buttons say (ui/touch.js): AIM / R unused, the skills and their cooldowns */
  ui() {
    const out = this._ui ??= { alt: '—', altEmpty: true, r: '—', rEmpty: true, s1: 'RECALL', s1k: 0, s1Empty: true, s2: 'FLY', s2k: 0, s2Empty: false, ult: 'THUNDER' };
    out.s1Empty = this.inHand || this.state === 'recall';
    out.s1k = 0;
    if (this.inHand) {
      out.s2 = 'FLY';
      out.s2k = this.flyLeft / MAUL.flyCd;
      out.s2Left = this.flyLeft;
      out.s2Empty = this.flyLeft > 0;
    } else {
      out.s2 = this.pulling ? 'STOP' : 'RIDE';
      out.s2k = 0;
      out.s2Left = 0;
      out.s2Empty = this.state === 'recall';
    }
    return out;
  }

  _emitFire(id, label) {
    const e = this._fireEv;
    e.weapon.id = id;
    e.weapon.label = label;
    e.kind = id;
    const wp = this.ctx.peek('weapons');
    e.shot = wp ? ++wp._shotNo : 0; // its hits are claimed under this shot
    (this._shots ??= {})[id] = e.shot;
    this.ctx.events.emit('weapon:fire', e);
  }

  _eye() {
    return this.ctx.peek('player')?.eyePosition ?? null;
  }

  _look(out) {
    const cam = this.ctx.camera;
    if (cam) return cam.getWorldDirection(out);
    return out.set(0, 0, -1);
  }

  /** where the hand is (the hammer comes back to it): right of and below the eye */
  _handPoint(out) {
    const eye = this._eye();
    if (!eye) return out.set(0, 1.4, 0);
    this._look(_d);
    _r.crossVectors(_d, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    return out.copy(eye).addScaledVector(_r, 0.3).addScaledVector(UP, -0.3).addScaledVector(_d, 0.4);
  }

  /* ------------------------------------------------------------ input */

  /**
   * The buttons while the hammer is the weapon in hand (weapons/index.js).
   * `live`: input is ours (not a menu, not the knife).
   */
  control(dt, input, live) {
    const pl = this.ctx.peek('player');
    if (!pl || pl.dead) return;
    const mv = pl.movement;
    const fire = live && !!input.fire;
    const firePressed = live && !!input.firePressed;
    // FIRE: the press that threw it must be let go before the hand lightning starts
    if (!fire) this._fireHeld = false;
    if (this.inHand && firePressed && this.catchLeft <= 0 && !this._winding && !this._press) {
      // the arm goes back; a tap throws on the let-go, a hold locks on
      this._press = { t: 0, lock: false, lockT: 0 };
      this._fireHeld = true;
      this.locks.length = 0;
      this.ctx.events.emit('maul:cock', {});
    }
    if (this._press) this._stepPress(dt, fire);
    else if (!this.inHand && fire && !this._fireHeld && this.state !== 'recall') this._zap(dt);
    if (!live) {
      if (this.pulling) this._stopPull();
      return;
    }
    const pressed = (a) => !!input.actionPressed?.(a);
    // SKILL 1: recall
    if (pressed('skill1') && !this.inHand) this.recall(false);
    // SKILL 2: ride the lightning to it / a short flight
    if (pressed('skill2')) {
      if (this.inHand) {
        if (this.flyLeft <= 0 && this.catchLeft <= 0) this._fly(mv);
      } else if (this.pulling) this._stopPull();
      else if (this.state !== 'recall') {
        if (this.state !== 'stuck') {
          // it stops in the air where it is
          this.state = 'stuck';
          this.vel.set(0, 0, 0);
          this.normal.set(0, 1, 0);
        }
        this._startPull();
      }
    }
    // ULT: THUNDERFALL
    const wp = this.ctx.peek('weapons');
    if (pressed('ult') && wp && wp.ult >= 1 && this.inHand && !this.diving && !this._rising && mv) {
      wp.ult = 0;
      this._ultimate(mv);
    }
  }

  get moveScale() {
    return this._press?.lock ? 0.85 : 1;
  }

  /** FIRE held in hand: past `lockHold` it locks on; let go: the throw or the volley */
  _stepPress(dt, fire) {
    const p = this._press;
    p.t += dt;
    if (fire) {
      if (p.t < MAUL.lockHold) return;
      if (!p.lock) {
        p.lock = true;
        this.ctx.events.emit('maul:lock', { on: true });
      }
      this._stepLock(dt);
      return;
    }
    this._press = null;
    this._refreshLocks();
    const seek = this.locks.length > 0;
    if (p.lock) this.ctx.events.emit('maul:lock', { on: false, n: this.locks.length });
    this._winding = true;
    this.ctx.events.emit('maul:release', { seek, held: p.lock });
    this._later(MAUL.releaseT + (p.lock ? 0.06 : 0), () => {
      this._winding = false;
      const pl = this.ctx.peek('player');
      if (pl?.dead || this.ctx.peek('weapons')?.activeId !== 'maul' || !this.inHand) return void (this.locks.length = 0);
      if (seek && this.locks.length) this._seek();
      else this._launch();
    });
  }

  /** follow the locked ones (their positions), drop the ones gone (dead, hidden) */
  _refreshLocks() {
    const L = this.locks;
    if (!L.length) return;
    const list = foes(this.ctx, this._foes);
    for (let i = L.length - 1; i >= 0; i--) {
      const f = list.find((x) => x.actor === L[i].actor);
      if (f) L[i].pos.set(f.pos.x, f.pos.y + 1.1, f.pos.z);
      else if (this.state === 'seek') L[i].gone = true; // the volley's order stays
      else L.splice(i, 1);
    }
  }

  /** one more lock every `lockGap`: the one nearest the crosshair, in sight, in reach */
  _stepLock(dt) {
    const p = this._press;
    this._refreshLocks();
    p.lockT -= dt;
    if (p.lockT > 0 || this.locks.length >= MAUL.lockMax) return;
    const eye = this._eye();
    if (!eye) return;
    this._look(_d);
    const physics = this.physics;
    let best = null, bc = MAUL.lockCos;
    for (const f of foes(this.ctx, this._foes)) {
      if (this.locks.some((l) => l.actor === f.actor)) continue;
      _b.set(f.pos.x, f.pos.y + 1.1, f.pos.z).sub(eye);
      const d = _b.length();
      if (d > MAUL.lockRange || d < 0.5) continue;
      const c = _b.dot(_d) / d;
      if (c < bc) continue;
      _a.set(f.pos.x, f.pos.y + 1.1, f.pos.z);
      if (physics && !physics.lineOfSight(eye, _a)) continue;
      bc = c;
      best = f;
    }
    if (!best) return;
    const pos = new THREE.Vector3(best.pos.x, best.pos.y + 1.1, best.pos.z);
    this.locks.push({ actor: best.actor, pos });
    this.stats.locks++;
    p.lockT = MAUL.lockGap;
    this.ctx.events.emit('maul:locked', { n: this.locks.length, pos, from: this._handPoint(new THREE.Vector3()) });
  }

  /** let go with locks: the hammer goes after each in turn by itself */
  _seek() {
    const eye = this._eye();
    if (!eye) return;
    this._look(_d);
    _r.crossVectors(_d, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    this.pos.copy(eye).addScaledVector(_d, 0.55).addScaledVector(_r, 0.2);
    this.pos.y -= 0.08;
    this.prev.copy(this.pos);
    // out with a lift and a swing to the side, so its way in is a curve
    this.vel.copy(_d).multiplyScalar(MAUL.seekSpeed).addScaledVector(UP, 5).addScaledVector(_r, 7);
    this.state = 'seek';
    this.seekI = 0;
    this.seekT = 0;
    this.outT = 0;
    this.flyT = 0;
    this.ricochet = false;
    this.autoBack = false;
    // the locked ones take hammer hits, the lightning off each jumps to others
    this._hit.clear();
    for (const l of this.locks) this._hit.add(l.actor);
    this._chargedThrow = false;
    this.stats.seeks++;
    this._emitFire('mseek', 'VOLTMAUL');
    this.ctx.events.emit('maul:throw', { pos: this.pos, dir: _d.clone(), charged: false, seek: true });
  }

  _stepSeek(h) {
    this.seekT += h;
    this.prev.copy(this.pos);
    const L = this.locks[this.seekI];
    if (!L) {
      this.locks.length = 0;
      return this.recall(true);
    }
    if (L.gone) {
      this.seekI++;
      this.seekT = 0;
      return;
    }
    const sp = MAUL.seekSpeed;
    _a.subVectors(L.pos, this.pos);
    const dist = _a.length();
    if (dist <= MAUL.seekReach) return this._seekHit(L);
    if (this.seekT > MAUL.seekPer) {
      // couldn't get there: on to the next
      this.seekI++;
      this.seekT = 0;
      return;
    }
    // turn toward it, harder the longer it takes (it never circles)
    _a.divideScalar(dist).multiplyScalar(sp);
    const k = 1 - Math.exp(-h * (5 + this.seekT * 22));
    this.vel.lerp(_a, k).setLength(sp);
    this.pos.addScaledVector(this.vel, h);
    // passing by it within reach counts (a fast step can jump over the point)
    _b.subVectors(this.pos, this.prev);
    const l2 = _b.lengthSq();
    if (l2 > 1e-8) {
      const t = Math.max(0, Math.min(1, _c.subVectors(L.pos, this.prev).dot(_b) / l2));
      if (_c.copy(this.prev).addScaledVector(_b, t).distanceTo(L.pos) <= MAUL.seekReach) {
        this.pos.copy(this.prev).addScaledVector(_b, t);
        return this._seekHit(L);
      }
    }
  }

  _seekHit(L) {
    this.stats.seekHits++;
    this.stats.hits++;
    const point = L.pos.clone();
    this.ctx.events.emit('maul:hit', { pos: point, head: false, seek: true, k: this.seekI });
    this.ctx.events.emit('damage:dealt', { target: L.actor, amount: MAUL.seek, headshot: false, killed: false, point, weapon: 'mseek', shot: this._shots?.mseek });
    this._chainFrom(point, L.actor, false);
    // it glances off, up and back, and turns for the next
    this.vel.multiplyScalar(-0.35).addScaledVector(UP, 6.5);
    this.seekI++;
    this.seekT = 0;
  }

  _stopSpin() {
    this.spinning = false;
  }

  /** up first (off the ground or a little higher in the air), then the dive */
  _ultimate(mv) {
    const v = mv.velocity;
    mv.launch(v.x * 0.5, MAUL.ultUp, v.z * 0.5);
    this._rising = true;
    this._riseT = 0;
    this._hangT = -1;
    this._ultLanding = true;
    this._emitFire('mult', 'THUNDERFALL');
    const p = mv.position;
    this.ctx.events.emit('maul:ult', { pos: new THREE.Vector3(p.x, p.y, p.z) });
  }

  /* ------------------------------------------------------------ actions */

  /**
   * FIRE in hand: a heavy wind-up (the arm goes back), then the hammer leaves
   * at the top of the forward swing, `windup` s after the press.
   */
  throw() {
    if (!this.inHand || this._winding) return false;
    this._winding = true;
    this.ctx.events.emit('maul:windup', {});
    this._later(MAUL.windup, () => {
      this._winding = false;
      const pl = this.ctx.peek('player');
      if (pl?.dead || this.ctx.peek('weapons')?.activeId !== 'maul') return;
      this._launch();
    });
    return true;
  }

  _launch() {
    const eye = this._eye();
    if (!eye || !this.inHand) return false;
    this._look(_d);
    this.pos.copy(eye).addScaledVector(_d, 0.55);
    this.pos.y -= 0.08;
    this.prev.copy(this.pos);
    this.vel.copy(_d).multiplyScalar(MAUL.speed);
    this.state = 'fly';
    this.outT = 0;
    this.flyT = 0;
    this.ricochet = false;
    this.autoBack = false;
    this._hit.clear();
    this.stats.throws++;
    this._chargedThrow = this.charged;
    this._emitFire('mthrow', 'VOLTMAUL');
    this.ctx.events.emit('maul:throw', { pos: this.pos, dir: _d, charged: this._chargedThrow });
    return true;
  }

  /** Back to the hand. `auto`: it came back on its own (no damage on the way). */
  recall(auto = false) {
    if (this.state === 'hand' || this.state === 'recall') return false;
    if (this.pulling) this._stopPull();
    this.state = 'recall';
    this.autoBack = auto;
    this._hit.clear();
    this.recallT = 0;
    this.stats.recalls++;
    this._emitFire('recall', 'VOLTMAUL');
    this.ctx.events.emit('maul:recall', { pos: this.pos, auto });
    return true;
  }

  _fly(mv) {
    if (!mv?.launch) return;
    this._look(_d);
    const vx = _d.x * MAUL.flySpeed, vz = _d.z * MAUL.flySpeed;
    const vy = Math.max(MAUL.flyUp, _d.y * MAUL.flySpeed + MAUL.flyUp * 0.5);
    mv.launch(vx, Math.min(16, vy), vz);
    this.flyLeft = MAUL.flyCd;
    this.flying = true;
    this.stats.flights++;
    this.ctx.events.emit('maul:fly', { vx, vy, vz });
  }

  _dive(mv) {
    const v = mv.velocity;
    const ult = this._ultLanding;
    mv.launch(v.x * 0.4, -(ult ? MAUL.ultDown : MAUL.slamDown), v.z * 0.4);
    this.diving = true;
    this.slamLeft = MAUL.slamCd;
    this.ctx.events.emit('maul:dive', { ult });
  }

  /** this landing is the hammer's doing (a dive, a flight): the player takes no fall damage */
  safeLanding() {
    return this.diving || this.flying || this._rising || this._landSafe;
  }

  _land(e) {
    // player:fall comes right after player:land: this landing stays safe till the next update
    this._landSafe = this.diving || this.flying;
    this.flying = false;
    if (!this.diving) return;
    this.diving = false;
    const p = e?.position ?? this.ctx.peek('player')?.movement?.position;
    if (p) this._quake(p);
    if (p && this._ultLanding) this._skyBolts(p);
    this._ultLanding = false;
  }

  /** THUNDERFALL's landing: everyone within reach, more the closer, and a throw up and out */
  _quake(p) {
    const physics = this.physics;
    if (!physics) return;
    this.stats.slams++;
    this._emitFire('quake', 'THUNDERFALL');
    this.ctx.events.emit('maul:quake', { pos: new THREE.Vector3(p.x, p.y, p.z), radius: MAUL.slamRadius });
    _c.set(p.x, p.y + 0.6, p.z);
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      const dx = q.x - p.x, dz = q.z - p.z, dy = q.y - p.y;
      const dist = Math.hypot(dx, dz);
      if (dist > MAUL.slamRadius || dy < -1.2 || dy > 2.4) continue;
      _b.set(q.x, q.y + 1.0, q.z);
      if (!physics.lineOfSight(_c, _b)) continue;
      const k = dist / MAUL.slamRadius;
      const amount = MAUL.slamMax + (MAUL.slamMin - MAUL.slamMax) * k;
      const n = Math.max(0.2, dist);
      this.stats.slamHits++;
      this.ctx.events.emit('damage:dealt', {
        target: f.actor, amount, headshot: false, killed: false,
        point: _b.clone(), weapon: 'quake', shot: this._shots?.quake, melee: true,
        knock: [(dx / n) * MAUL.slamPush, MAUL.slamUp, (dz / n) * MAUL.slamPush],
      });
    }
  }

  _zap(dt) {
    this._zapT -= dt;
    if (this._zapT > 0) return;
    this._zapT = MAUL.zapTick;
    const eye = this._eye();
    const physics = this.physics;
    if (!eye || !physics) return;
    this._look(_d);
    this.stats.zaps++;
    this._emitFire('zap', 'VOLTMAUL');
    const h = physics.raycast(eye, _d, MAUL.zapRange, physics.MASK?.BULLET);
    const end = h?.hit ? h.point : _a.copy(eye).addScaledVector(_d, MAUL.zapRange);
    this.ctx.events.emit('maul:zap', { from: this._handPoint(_b).clone(), to: end.clone(), hit: !!h?.actor });
    if (h?.hit && h.actor) {
      this.ctx.events.emit('damage:dealt', { target: h.actor, amount: MAUL.zap, headshot: false, killed: false, point: h.point.clone(), weapon: 'zap', shot: this._shots?.zap });
    }
  }

  _startPull() {
    this.pulling = true;
    this.pullT = 0;
    this.stats.pulls++;
    this.ctx.events.emit('maul:pull', { on: true, pos: this.pos });
  }

  _stopPull() {
    if (!this.pulling) return;
    this.pulling = false;
    this.ctx.events.emit('maul:pull', { on: false });
  }

  /**
   * Fixed step, before the player moves (player/index.js): pulled toward the
   * stuck hammer while AIM is held.
   */
  pull(h, mv) {
    if (!this.pulling || !mv || this.state !== 'stuck') return;
    this.pullT += h;
    const p = mv.position;
    _c.set(p.x, p.y + 1.0, p.z);
    _a.subVectors(this.pos, _c);
    const dist = _a.length();
    if (dist < MAUL.pullRelease) {
      // there: catch it, a hop over a ledge
      const v = mv.velocity;
      if (this.pos.y > p.y + 0.4) v.y = Math.max(v.y, 5.5);
      this._stopPull();
      this._catch();
      return;
    }
    if (this.pullT > 2.5) return this._stopPull();
    _a.divideScalar(dist);
    const v = mv.velocity;
    const top = Math.min(MAUL.pullMax, 5 + dist * 3.2);
    const ramp = Math.min(1, this.pullT / 0.08);
    const along = v.dot(_a);
    if (along < top) v.addScaledVector(_a, Math.min(top - along, MAUL.pullAccel * ramp * h));
    // sideways speed bleeds off: a straight line to the hammer
    const k = Math.min(1, 6 * h);
    const al = v.dot(_a);
    v.x -= (v.x - _a.x * al) * k;
    v.z -= (v.z - _a.z * al) * k;
    v.y -= (v.y - _a.y * al) * k;
    v.y += GRAV * 0.9 * ramp * h; // hold off most of gravity (movement adds it back this step)
    if (mv.grounded) mv.launch(v.x, Math.max(v.y, 3), v.z);
  }

  _catch() {
    this.state = 'hand';
    this.catchLeft = MAUL.catchDelay;
    this.outT = 0;
    this.stats.catches++;
    this.ctx.events.emit('maul:catch', {});
  }

  /* ------------------------------------------------------------ simulation */

  fixedStep(h) {
    if (this.state === 'hand') return;
    const pl = this.ctx.peek('player');
    if (pl?.dead) return this.reset();
    this.outT += h;
    this.spin += h * (this.state === 'stuck' ? 0 : 22);
    if (this.state !== 'recall' && this.outT >= MAUL.autoReturn) this.recall(true);
    if (this.state === 'fly') this._stepFly(h);
    else if (this.state === 'seek') this._stepSeek(h);
    else if (this.state === 'fall') this._stepFall(h);
    else if (this.state === 'recall') this._stepRecall(h);
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    if (pl?.dead) {
      if (this.state !== 'hand' || this.bolts.length || this._rising) this.reset();
    }
    this._stepLater(dt);
    // the hammer put away mid-press: no throw, no locks
    if (this._press && this.ctx.peek('weapons')?.activeId !== 'maul') {
      if (this._press.lock) this.ctx.events.emit('maul:lock', { on: false, n: 0 });
      this._press = null;
      this.locks.length = 0;
    }
    if (this.state === 'seek' || this._press) this._refreshLocks();
    if (this.catchLeft > 0) this.catchLeft -= dt;
    if (this.flyLeft > 0) this.flyLeft = Math.max(0, this.flyLeft - dt);
    if (this.slamLeft > 0) this.slamLeft = Math.max(0, this.slamLeft - dt);
    if (this.boltLeft > 0) this.boltLeft = Math.max(0, this.boltLeft - dt);
    if (this.diving && pl?.movement?.grounded) this.diving = false;
    this._landSafe = false;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t -= dt;
      // the ring follows its target (in place: the fx holds the same vector)
      if (b.actor) {
        for (const f of foes(this.ctx, this._foes)) {
          if (f.actor !== b.actor) continue;
          const k = Math.min(1, dt * 10);
          b.pos.x += (f.pos.x - b.pos.x) * k;
          b.pos.z += (f.pos.z - b.pos.z) * k;
          if (f.pos.y < b.pos.y + 0.5) b.pos.y = f.pos.y;
          break;
        }
      }
      if (b.t > 0) continue;
      this.bolts.splice(i, 1);
      this._strike(b.pos);
    }
    // THUNDERFALL: the rise, a beat of hang at the top (the call), then the dive
    if (this._rising) {
      this._riseT += dt;
      const mv = pl?.movement;
      if (!mv || pl.dead) this._rising = false;
      else if (this._hangT >= 0) {
        this._hangT += dt;
        const v = mv.velocity;
        v.set(v.x * Math.exp(-dt * 6), 0.35, v.z * Math.exp(-dt * 6)); // held in the air
        if (this._hangT >= MAUL.ultHang) {
          this._rising = false;
          this._dive(mv);
        }
      } else if (this._riseT > 0.12 && (mv.velocity.y <= 1.5 || this._riseT > 0.6)) {
        this._hangT = 0;
        this.ctx.events.emit('maul:hang', {});
      }
    }
  }

  /** THUNDERFALL's sky bolts: a ring under each enemy in reach, one after another */
  _skyBolts(p) {
    const physics = this.physics;
    _c.set(p.x, p.y + 1.2, p.z);
    const list = [];
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      const d = Math.hypot(q.x - p.x, q.z - p.z, q.y - p.y);
      if (d > MAUL.boltRange) continue;
      _b.set(q.x, q.y + 1.0, q.z);
      if (physics && !physics.lineOfSight(_c, _b)) continue;
      list.push({ d, x: q.x, y: q.y, z: q.z, actor: f.actor });
    }
    list.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(MAUL.boltCount, list.length); i++) {
      const q = list[i];
      const pos = new THREE.Vector3(q.x, q.y, q.z);
      this.bolts.push({ t: MAUL.boltDelay + i * MAUL.boltGap, pos, actor: q.actor });
      this.stats.bolts++;
      this.ctx.events.emit('maul:bolt-mark', { pos, delay: MAUL.boltDelay + i * MAUL.boltGap, radius: MAUL.boltRadius });
    }
  }

  /** the strike itself: everyone within the ring */
  _strike(at) {
    this._emitFire('bolt', 'THUNDERFALL');
    this.ctx.events.emit('maul:bolt', { pos: at, radius: MAUL.boltRadius });
    const physics = this.physics;
    _c.set(at.x, at.y + 0.5, at.z);
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      const dist = Math.hypot(q.x - at.x, q.z - at.z);
      if (dist > MAUL.boltRadius || q.y - at.y > 4 || q.y - at.y < -2) continue;
      _b.set(q.x, q.y + 1.0, q.z);
      if (physics && !physics.lineOfSight(_c, _b)) continue;
      this.stats.boltHits++;
      this.ctx.events.emit('damage:dealt', { target: f.actor, amount: MAUL.bolt, headshot: false, killed: false, point: _b.clone(), weapon: 'bolt', shot: this._shots?.bolt });
    }
  }

  _stepFly(h) {
    this.flyT += h;
    this.prev.copy(this.pos);
    this.vel.y -= MAUL.gravity * h;
    this.pos.addScaledVector(this.vel, h);
    if (this._sweep(true)) return;
    if (this.flyT > MAUL.flyTime || this.pos.y < -60) this.state = 'fall';
  }

  _stepFall(h) {
    this.prev.copy(this.pos);
    this.vel.x *= Math.max(0, 1 - 2 * h);
    this.vel.z *= Math.max(0, 1 - 2 * h);
    this.vel.y -= GRAV * 2.2 * h;
    this.pos.addScaledVector(this.vel, h);
    if (this.pos.y < -80) return this.recall(true);
    this._sweep(false);
  }

  /**
   * The hammer's move this step: a fat ray (centre plus four around it) for
   * bodies, the centre for the world. `fly`: bodies count (a falling hammer
   * only lands).
   */
  _sweep(fly) {
    const physics = this.physics;
    if (!physics) return false;
    _d.subVectors(this.pos, this.prev);
    const len = _d.length();
    if (len < 1e-5) return false;
    _d.divideScalar(len);
    const world = physics.raycast(this.prev, _d, len, physics.MASK?.BULLET);
    let best = null;
    let bestDist = world?.hit ? world.distance : Infinity;
    if (fly) {
      _r.crossVectors(_d, UP);
      if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
      _r.normalize();
      _u.crossVectors(_r, _d).normalize();
      const LA = physics.LAYER?.ACTOR ?? 16;
      for (const [ox, oy] of OFFS) {
        _a.copy(this.prev).addScaledVector(_r, ox * MAUL.hitRadius).addScaledVector(_u, oy * MAUL.hitRadius);
        const hh = ox || oy ? physics.raycast(_a, _d, len, LA) : world;
        if (!hh?.hit || !hh.actor || this._hit.has(hh.actor)) continue;
        if (hh.distance < bestDist + 0.05 || !world?.hit) {
          // a centre hit on the head counts as a head; an edge ray only grazes the body
          best = { actor: hh.actor, point: hh.point.clone(), head: !(ox || oy) && hh.part === 'head', dist: hh.distance };
          bestDist = hh.distance;
          if (!(ox || oy)) break;
        }
      }
    }
    if (best) {
      this._strikeBody(best, _d);
      return true;
    }
    if (world?.hit && !world.actor) {
      this.pos.copy(this.prev).addScaledVector(_d, Math.max(0, world.distance - 0.12));
      this.normal.copy(world.normal ?? UP);
      this.state = 'stuck';
      this.vel.set(0, 0, 0);
      this.stats.sticks++;
      this.ctx.events.emit('maul:stick', { pos: this.pos, normal: this.normal, dir: _d.clone() });
      return true;
    }
    return false;
  }

  _strikeBody(hit, dir) {
    const amount = this.ricochet ? MAUL.ricochet : MAUL.direct;
    this._hit.add(hit.actor);
    this.stats.hits++;
    if (hit.head) this.stats.heads++;
    this.ctx.events.emit('maul:hit', { pos: hit.point, head: hit.head, ricochet: this.ricochet });
    this.ctx.events.emit('damage:dealt', {
      target: hit.actor, amount, headshot: hit.head && !this.ricochet, killed: false, point: hit.point, weapon: 'mthrow', shot: this._shots?.mthrow,
    });
    this._chainFrom(hit.point, hit.actor, this._chargedThrow);
    this.pos.copy(hit.point).addScaledVector(dir, -0.2);
    if (!this.ricochet) {
      const next = this._nearest(hit.point, MAUL.ricochetRange);
      if (next) {
        this.ricochet = true;
        this.stats.ricochets++;
        this.flyT = 0;
        _a.set(next.pos.x, next.pos.y + 1.1, next.pos.z).sub(this.pos).normalize();
        this.vel.copy(_a).multiplyScalar(MAUL.speed);
        this.ctx.events.emit('maul:ricochet', { from: this.pos.clone() });
        return;
      }
    }
    // off the body: it drops to the floor
    this.state = 'fall';
    this.vel.set(-dir.x * 3, 3, -dir.z * 3);
  }

  /** the nearest other foe within `range` of `p` in clear sight */
  _nearest(p, range) {
    const physics = this.physics;
    let best = null, bd = range;
    for (const f of foes(this.ctx, this._foes)) {
      if (this._hit.has(f.actor)) continue;
      _b.set(f.pos.x, f.pos.y + 1.1, f.pos.z);
      const d = _b.distanceTo(p);
      if (d > bd) continue;
      if (physics && !physics.lineOfSight(p, _b)) continue;
      bd = d;
      best = f;
    }
    return best;
  }

  /**
   * Every hammer hit: lightning jumps on from the one hit to the nearest
   * others in sight, one after another (a short beat between jumps, so the
   * eye can follow it). A charged throw jumps further, harder and to more.
   * Whoever it reaches counts as hit, so the ricochet looks for someone else.
   */
  _chainFrom(p, first, big = false) {
    const physics = this.physics;
    const taken = new Set([first, ...this._hit]);
    const count = big ? MAUL.chainBigCount : MAUL.chainCount;
    const range = big ? MAUL.chainBigRange : MAUL.chainRange;
    const dmg = big ? MAUL.chainBig : MAUL.chain;
    let from = p.clone();
    let fired = false;
    for (let n = 0; n < count; n++) {
      let best = null, bd = range;
      for (const f of foes(this.ctx, this._foes)) {
        if (taken.has(f.actor)) continue;
        _b.set(f.pos.x, f.pos.y + 1.1, f.pos.z);
        const d = _b.distanceTo(from);
        if (d > bd || (physics && !physics.lineOfSight(from, _b))) continue;
        bd = d;
        best = f;
      }
      if (!best) break;
      taken.add(best.actor);
      this._hit.add(best.actor);
      if (!fired) {
        fired = true;
        this._emitFire('chain', 'VOLTMAUL');
      }
      const to = new THREE.Vector3(best.pos.x, best.pos.y + 1.1, best.pos.z);
      const a = from, actor = best.actor, k = n;
      this.stats.chains++;
      // the damage now (the host sees one trigger pull), the jump drawn a beat apart
      this.ctx.events.emit('damage:dealt', { target: actor, amount: dmg, headshot: false, killed: false, point: to, weapon: 'chain', shot: this._shots?.chain });
      this._later(k * MAUL.chainGap, () => this.ctx.events.emit('maul:chain', { from: a, to, big, k }));
      from = to;
    }
  }

  _later(t, fn) {
    if (t <= 0) return fn();
    (this._pending ??= []).push({ t, fn });
  }

  _stepLater(dt) {
    const P = this._pending;
    if (!P?.length) return;
    for (let i = P.length - 1; i >= 0; i--) {
      if ((P[i].t -= dt) <= 0) {
        const f = P[i].fn;
        P.splice(i, 1);
        f();
      }
    }
  }

  _stepRecall(h) {
    this.recallT += h;
    const target = this._handPoint(_c);
    _d.subVectors(target, this.pos);
    const dist = _d.length();
    const sp = MAUL.recallSpeed * Math.min(1, 0.35 + this.recallT * 3);
    const step = sp * h;
    if (dist <= step + 0.5 || this.recallT > 3) {
      this._catch();
      return;
    }
    _d.divideScalar(dist);
    this.prev.copy(this.pos);
    if (!this.autoBack) {
      // through walls: only bodies count, everyone on the way once
      const physics = this.physics;
      if (physics) {
        _r.crossVectors(_d, UP);
        if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
        _r.normalize();
        _u.crossVectors(_r, _d).normalize();
        const LA = physics.LAYER?.ACTOR ?? 16;
        for (const [ox, oy] of OFFS) {
          _a.copy(this.prev).addScaledVector(_r, ox * MAUL.recallRadius).addScaledVector(_u, oy * MAUL.recallRadius);
          const hh = physics.raycast(_a, _d, step + 0.2, LA);
          if (!hh?.hit || !hh.actor || this._hit.has(hh.actor)) continue;
          this._hit.add(hh.actor);
          this.stats.recallHits++;
          this.ctx.events.emit('maul:hit', { pos: hh.point, head: false, recall: true });
          this.ctx.events.emit('damage:dealt', { target: hh.actor, amount: MAUL.recall, headshot: false, killed: false, point: hh.point.clone(), weapon: 'recall', shot: this._shots?.recall });
          this._chainFrom(hh.point.clone(), hh.actor, false);
        }
      }
    }
    this.pos.addScaledVector(_d, step);
    this.vel.copy(_d).multiplyScalar(sp);
  }

  /** what others are told about it (state packets): null in hand */
  netState() {
    if (this.state === 'hand') return null;
    return this.state === 'stuck' ? 's' : this.state === 'recall' ? 'r' : 'f';
  }

  reset() {
    this._stopSpin();
    this._stopPull();
    this.state = 'hand';
    this.outT = 0;
    this.catchLeft = 0;
    this.bolts.length = 0;
    this.diving = false;
    this._rising = false;
    this._ultLanding = false;
    this._altOut = false;
    this.chargedUntil = 0;
    this._winding = false;
    if (this._press?.lock) this.ctx.events.emit('maul:lock', { on: false, n: 0 });
    this._press = null;
    this.locks.length = 0;
    if (this._pending) this._pending.length = 0;
    this.ctx.events.emit('maul:reset', {});
  }

  /** a new round: everything ready */
  refill() {
    this.reset();
    this.flyLeft = 0;
    this.slamLeft = 0;
    this.boltLeft = 0;
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}
