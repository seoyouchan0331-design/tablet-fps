/**
 * VOLTMAUL: a throwing hammer that comes back (the gameplay; the model is
 * maul-model.js, the lightning fx/storm.js).
 *
 * In hand
 *   FIRE        throw it: 40 m/s, a little drop, it spins. A body is 75, a head
 *               150 (a kill). After a body it skips once to the nearest other
 *               enemy within 8 m (40), then drops.
 *   AIM hold    spin it: frontal guard (bullets from ahead are blocked by the
 *               host) while it spins; let go after 0.4 s and you are flung
 *               along the look (cooldown 5 s)
 *   CROUCH air  THUNDERFALL: dive, and the landing is a shockwave (60 centre,
 *               20 at 4 m), knocking them up (cooldown 6 s)
 *   R           charge it for 5 s: the next hit chains lightning to 2 more
 *               within 6 m (30 each) (cooldown 12 s, shared with SKYBOLT)
 * Out of hand (flying, dropped, or stuck in the world)
 *   AIM tap     recall: it flies straight back to the hand through everything,
 *               45 to everyone on the way
 *   AIM hold    stuck in the world: you are pulled to it (and catch it)
 *   R           SKYBOLT: a ring shows where it lies, 0.5 s on lightning strikes
 *               it, 70 within 3.5 m
 *   FIRE hold   hand lightning: 12 m, 8 every 0.2 s
 *   it comes back by itself after 8 s
 *
 * Every hit is an ability claim (abilities.js MAUL_ABILITIES): the host checks
 * reach and caps the damage like a ROCKET PUNCH's.
 */
import * as THREE from 'three';
import { isTeamMode } from '../party/rules.js';

export const MAUL = {
  speed: 40, gravity: 3.5, flyTime: 1.4, catchDelay: 0.3, throwGap: 0.75,
  direct: 75, ricochet: 40, ricochetRange: 8, hitRadius: 0.22,
  recallSpeed: 50, recall: 45, recallRadius: 0.6, autoReturn: 8,
  pullMax: 28, pullAccel: 90, pullRelease: 1.7, holdT: 0.22,
  spinMin: 0.4, flySpeed: 21, flyUp: 6.5, flyCd: 5,
  slamDown: 30, slamRadius: 4, slamMax: 60, slamMin: 20, slamCd: 6, slamUp: 7.5, slamPush: 6,
  boltCd: 12, boltDelay: 0.5, boltRadius: 3.5, bolt: 70,
  chargeT: 5, chain: 30, chainRange: 6, chainCount: 2,
  zapRange: 12, zapTick: 0.2, zap: 8,
};

/** What the host checks each claim against (reach from the claimer's eye, a cap, hits per trigger pull). */
export const MAUL_ABILITIES = {
  mthrow: { damage: MAUL.direct, headMult: 2, maxClaim: 150, cycleTime: 0.01, pellets: 2, pierce: true },
  recall: { damage: MAUL.recall, maxClaim: 150, cycleTime: 0.01, pellets: 6, pierce: true },
  quake: { damage: MAUL.slamMax, maxClaim: 8, cycleTime: 0.01, pellets: 8, pierce: true },
  bolt: { damage: MAUL.bolt, maxClaim: 160, cycleTime: 0.01, pellets: 8, pierce: true },
  chain: { damage: MAUL.chain, maxClaim: 170, cycleTime: 0.01, pellets: 3, pierce: true },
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
    /** 'hand' | 'fly' | 'fall' | 'stuck' | 'recall' */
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
    this.bolt = null; // { t, pos } a SKYBOLT on its way
    this._zapT = 0;
    this._foes = [];
    this._fireEv = { weapon: { id: 'mthrow', label: 'VOLTMAUL' }, kind: 'mthrow', fx: false, melee: false, remote: false };
    this.stats = { throws: 0, hits: 0, heads: 0, ricochets: 0, recalls: 0, recallHits: 0, catches: 0, sticks: 0, pulls: 0, flights: 0, slams: 0, slamHits: 0, bolts: 0, boltHits: 0, chains: 0, zaps: 0 };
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
    return this.spinning;
  }

  get charged() {
    return this.ctx.time.elapsed < this.chargedUntil;
  }

  /** what the touch buttons say (ui/touch.js) */
  ui() {
    const out = this._ui ??= { alt: 'SPIN', altEmpty: false, r: 'BOLT', rEmpty: false };
    if (this.inHand) {
      out.alt = this.flyLeft > 0 ? `${Math.ceil(this.flyLeft)}` : 'SPIN';
      out.altEmpty = this.flyLeft > 0 && !this.spinning;
      out.r = this.boltLeft > 0 ? `${Math.ceil(this.boltLeft)}` : 'CHARGE';
    } else {
      out.alt = this.state === 'stuck' ? 'RECALL' : 'RECALL';
      out.altEmpty = this.state === 'recall';
      out.r = this.boltLeft > 0 ? `${Math.ceil(this.boltLeft)}` : 'BOLT';
    }
    out.rEmpty = this.boltLeft > 0;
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
    const alt = live && !!input.ads;
    // FIRE
    // the press that threw it must be let go before the hand lightning starts
    if (!fire) this._fireHeld = false;
    if (this.inHand) {
      if (firePressed && this.catchLeft <= 0 && !this.spinning && this.throw()) this._fireHeld = true;
    } else if (fire && !this._fireHeld && this.state !== 'recall') this._zap(dt);
    // AIM
    if (alt && !this._altPrev) {
      if (this.inHand) {
        if (this.catchLeft <= 0) {
          this.spinning = true;
          this.spinT = 0;
          this.ctx.events.emit('maul:spin', { on: true });
        }
      } else {
        this._altOut = true;
        this._altT = 0;
      }
    }
    if (alt) {
      if (this.spinning) this.spinT += dt;
      if (this._altOut) {
        this._altT += dt;
        if (!this.pulling && this.state === 'stuck' && this._altT >= MAUL.holdT) this._startPull();
      }
    }
    if (!alt && this._altPrev) {
      if (this.spinning) {
        const fly = this.spinT >= MAUL.spinMin && this.flyLeft <= 0;
        this._stopSpin();
        if (fly && live) this._fly(mv);
      }
      if (this._altOut) {
        this._altOut = false;
        if (this.pulling) this._stopPull();
        if (this.state !== 'hand' && this.state !== 'recall') this.recall(false);
      }
    }
    this._altPrev = alt;
    if (!live) {
      if (this.spinning) this._stopSpin();
      if (this.pulling) this._stopPull();
      this._altOut = false;
    }
    // R
    if (live && input.actionPressed?.('reload')) this.rButton();
    // CROUCH in the air: THUNDERFALL
    if (live && this.inHand && input.actionPressed?.('crouch') && mv && !mv.grounded && this.slamLeft <= 0 && !this.diving) this._dive(mv);
  }

  /** the spin guard slows the walk */
  get moveScale() {
    return this.spinning ? 0.6 : 1;
  }

  _stopSpin() {
    if (!this.spinning) return;
    this.spinning = false;
    this.spinT = 0;
    this.ctx.events.emit('maul:spin', { on: false });
  }

  /* ------------------------------------------------------------ actions */

  throw() {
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

  rButton() {
    if (this.boltLeft > 0) return false;
    if (this.inHand) {
      this.chargedUntil = this.ctx.time.elapsed + MAUL.chargeT;
      this.boltLeft = MAUL.boltCd;
      this.ctx.events.emit('maul:charge', { until: this.chargedUntil });
      return true;
    }
    if (this.state === 'recall') return false;
    // SKYBOLT where the hammer lies (falls onto the ground under it if it is in flight)
    const at = _a.copy(this.pos);
    // stuck in a wall: off its face first, then down to the floor
    if (this.state === 'stuck') at.addScaledVector(this.normal, 0.35);
    const physics = this.physics;
    if (physics) {
      const h = physics.raycast(_b.copy(at).addScaledVector(UP, 0.2), _c.set(0, -1, 0), 30, physics.MASK?.WORLD);
      if (h?.hit) at.copy(h.point);
    }
    this.bolt = { t: MAUL.boltDelay, pos: at.clone() };
    this.boltLeft = MAUL.boltCd;
    this.stats.bolts++;
    this._emitFire('bolt', 'SKYBOLT');
    this.ctx.events.emit('maul:bolt-mark', { pos: this.bolt.pos, delay: MAUL.boltDelay, radius: MAUL.boltRadius });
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
    mv.launch(v.x * 0.4, -MAUL.slamDown, v.z * 0.4);
    this.diving = true;
    this.slamLeft = MAUL.slamCd;
    this.ctx.events.emit('maul:dive', {});
  }

  /** this landing is the hammer's doing (a dive, a flight): the player takes no fall damage */
  safeLanding() {
    return this.diving || this.flying || this._landSafe;
  }

  _land(e) {
    // player:fall comes right after player:land: this landing stays safe till the next update
    this._landSafe = this.diving || this.flying;
    this.flying = false;
    if (!this.diving) return;
    this.diving = false;
    const p = e?.position ?? this.ctx.peek('player')?.movement?.position;
    if (p) this._quake(p);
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
    else if (this.state === 'fall') this._stepFall(h);
    else if (this.state === 'recall') this._stepRecall(h);
  }

  update(dt) {
    const pl = this.ctx.peek('player');
    if (pl?.dead) {
      if (this.state !== 'hand' || this.spinning || this.bolt) this.reset();
    }
    if (this.catchLeft > 0) this.catchLeft -= dt;
    if (this.flyLeft > 0) this.flyLeft = Math.max(0, this.flyLeft - dt);
    if (this.slamLeft > 0) this.slamLeft = Math.max(0, this.slamLeft - dt);
    if (this.boltLeft > 0) this.boltLeft = Math.max(0, this.boltLeft - dt);
    if (this.diving && pl?.movement?.grounded) this.diving = false;
    this._landSafe = false;
    if (this.bolt) {
      this.bolt.t -= dt;
      if (this.bolt.t <= 0) {
        const at = this.bolt.pos;
        this.bolt = null;
        this._strike(at);
      }
    }
  }

  /** the strike itself: everyone within the ring */
  _strike(at) {
    this.ctx.events.emit('maul:bolt', { pos: at, radius: MAUL.boltRadius });
    const physics = this.physics;
    _c.set(at.x, at.y + 0.5, at.z);
    for (const f of foes(this.ctx, this._foes)) {
      const q = f.pos;
      const dist = Math.hypot(q.x - at.x, q.z - at.z);
      if (dist > MAUL.boltRadius || q.y - at.y > 3 || q.y - at.y < -2) continue;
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
    if (this._chargedThrow) this._chainFrom(hit.point, hit.actor);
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

  /** a charged hammer's hit: lightning jumps on to the nearest few */
  _chainFrom(p, first) {
    const physics = this.physics;
    const taken = new Set([first]);
    let from = p.clone();
    let fired = false;
    for (let n = 0; n < MAUL.chainCount; n++) {
      let best = null, bd = MAUL.chainRange;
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
      if (!fired) {
        fired = true;
        this._emitFire('chain', 'VOLTMAUL');
      }
      const to = new THREE.Vector3(best.pos.x, best.pos.y + 1.1, best.pos.z);
      this.stats.chains++;
      this.ctx.events.emit('maul:chain', { from, to });
      this.ctx.events.emit('damage:dealt', { target: best.actor, amount: MAUL.chain, headshot: false, killed: false, point: to, weapon: 'chain', shot: this._shots?.chain });
      from = to;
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
    this.bolt = null;
    this.diving = false;
    this._altOut = false;
    this.chargedUntil = 0;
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
