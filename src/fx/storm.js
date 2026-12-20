import * as THREE from 'three';
import { buildWorldMaul } from '../weapons/models/maul-model.js';
import { markGlow } from '../render/glow.js';
import { ThunderFx } from './thunder.js';
import { SeekFx } from './seek.js';

/**
 * VOLTMAUL and KAGEBLADE effects (weapons/maul.js and blade.js do the moves).
 *
 *  hammer   the thrown hammer in the world (mine from the kit, theirs from
 *           their state packets), tumbling along its flight with a cyan trail
 *  bolts    jagged lightning from a pool of thin additive segments that
 *           flicker and fade: hand zaps, chain jumps, hit sparks, idle arcs on
 *           a charged or stuck hammer
 *  skybolt  THUNDERFALL's bolts: a leader feeling its way down while it is
 *           called, then a column of lightning, a flash, a ground burst
 *  quake    THUNDERFALL's landing (fx/thunder.js: the storm sky, the call, the
 *           dive, the impact; no ring meshes anywhere in it)
 *  blade    a red crescent ahead of the eye on each slash, red sparks on a
 *           cut, a white-gold burst when a guard blocks something
 */

const CYAN = 0x8ff6ff;
const WHITE = 0xeafcff;
const RED = 0xff2a3a;
const GOLD = 0xffe6a0;
const SEGS = 1400;
const RINGS = 8;
const TRAIL = 14;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _col = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _zero = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0);
const _DOWN = new THREE.Vector3(0, -1, 0);
const _e = new THREE.Vector3();

export class StormFx {
  constructor(ctx, fx) {
    this.ctx = ctx;
    this.fx = fx;
    this._rng = 7;
    this.stats = { bolts: 0, strikes: 0, quakes: 0, slashes: 0, blocks: 0, remote: 0 };
    this._built = false;
    this._segs = []; // { a, b, w, t, life, color, flick }
    this._rings = [];
    this._marks = []; // skybolts on their way: { pos, t, delay, radius, ring }
    this._remoteHammers = new Map();
    this.thunder = new ThunderFx(ctx, this);
    this.seek = new SeekFx(ctx, this);
    this._arcT = 0;
    this._trail = [];
    this._trailN = 0;
    this._slashT = Infinity;
    this._slashSide = 1;
    this._slashColor = RED;
    const ev = ctx.events;
    this._off = [
      ev.on('maul:zap', (e) => this._zap(e)),
      ev.on('maul:hit', (e) => this._hammerHit(e)),
      ev.on('maul:ricochet', (e) => this._sparks(e.from, WHITE, 6, 0.5)),
      ev.on('maul:chain', (e) => this._chain(e)),
      ev.on('maul:stick', (e) => this._sparks(e.pos, CYAN, 8, 0.5)),
      ev.on('maul:catch', () => this._catch()),
      ev.on('maul:throw', (e) => this._throw(e)),
      ev.on('maul:bolt-mark', (e) => this._mark(e.pos, e.delay, e.radius, true)),
      ev.on('maul:quake', (e) => this._quake(e.pos, e.radius, true)),
      ev.on('maul:ult', (e) => e?.pos && this.thunder.begin(e.pos, true)),
      ev.on('maul:hang', () => {
        // into the raised hammer's head: a point up and right on screen, 0.8 m out
        const cam = this.ctx.camera;
        if (cam) this.thunder.call(this.thunder.headPoint(new THREE.Vector3()), true);
      }),
      ev.on('maul:dive', (e) => e?.ult && this.thunder.dive()),
      ev.on('maul:charge', () => this._chargeBurst()),
      ev.on('blade:slash', (e) => this._slash(e)),
      ev.on('blade:hit', (e) => this._sparks(e.point, e.power ? GOLD : RED, e.power ? 12 : 7, 0.45)),
      ev.on('guard:spark', (e) => !e.me && this._block(e.at)), // my own block: the blade's sparks in view (fx/blade.js)
      ev.on('ability:remote', (e) => this._remote(e)),
      ev.on('maul:reset', () => { this._trailN = 0; this.thunder.reset(); }),
    ];
  }

  _rand() {
    this._rng = (this._rng * 16807) % 2147483647;
    return this._rng / 2147483647;
  }

  _ensure() {
    if (this._built) return;
    this._built = true;
    const scene = this.ctx.scene;
    // lightning: one instanced unit box, stretched between two points per segment
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.segMesh = new THREE.InstancedMesh(geo, mat, SEGS);
    this.segMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SEGS * 3), 3);
    this.segMesh.frustumCulled = false;
    this.segMesh.count = 0;
    this.segMesh.renderOrder = 5;
    scene.add(markGlow(this.segMesh)); // the bloom pass makes them burn
    // rings: telegraphs, shock waves
    const ringGeo = new THREE.RingGeometry(0.92, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(1, 40);
    discGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      m.add(disc);
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this._rings.push({ mesh: m, disc, t: 0, life: 0, r0: 0, r1: 0, mark: false, op: 1 });
    }
    // my thrown hammer and its trail
    this.hammer = buildWorldMaul(1.7);
    this.hammer.visible = false;
    scene.add(this.hammer);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
    const idx = [];
    for (let i = 0; i < TRAIL - 1; i++) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    tg.setIndex(idx);
    const ta = new Float32Array(TRAIL * 2);
    for (let i = 0; i < TRAIL; i++) ta[i * 2] = ta[i * 2 + 1] = 1 - i / (TRAIL - 1);
    tg.setAttribute('fade', new THREE.BufferAttribute(ta, 1));
    const tm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(CYAN) } },
      vertexShader: 'attribute float fade; varying float vF; void main(){ vF = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 color; varying float vF; void main(){ gl_FragColor = vec4(color * vF * vF * 1.4, 1.0); }',
    });
    this.trail = new THREE.Mesh(tg, tm);
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    scene.add(this.trail);
    for (let i = 0; i < TRAIL; i++) this._trail.push(new THREE.Vector3());
    // the slash crescent: drawn in front of the eye
    const cg = new THREE.RingGeometry(0.78, 1, 32, 1, -Math.PI * 0.45, Math.PI * 0.9);
    const cpos = cg.attributes.position;
    const cf = new Float32Array(cpos.count);
    for (let i = 0; i < cpos.count; i++) {
      const ang = Math.atan2(cpos.getY(i), cpos.getX(i));
      cf[i] = Math.max(0, 1 - Math.abs(ang) / (Math.PI * 0.45));
    }
    cg.setAttribute('fade', new THREE.BufferAttribute(cf, 1));
    this.crescent = new THREE.Mesh(cg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(RED) }, op: { value: 1 } },
      vertexShader: 'attribute float fade; varying float vF; void main(){ vF = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 color; uniform float op; varying float vF; void main(){ gl_FragColor = vec4(color * vF * op * 1.6, 1.0); }',
    }));
    this.crescent.visible = false;
    this.crescent.renderOrder = 10;
    this.crescent.frustumCulled = false;
    scene.add(this.crescent);
  }

  /* --------------------------------------------------------------- bolts -- */

  /** a jagged bolt from a to b (it flickers, then fades over `life`) */
  bolt(a, b, { color = CYAN, life = 0.2, width = 0.04, jag = 0.12, branches = 0, flick = true } = {}) {
    if (!a || !b) return;
    this._ensure();
    this.stats.bolts++;
    const len = a.distanceTo(b);
    if (len < 0.01) return;
    const n = Math.max(3, Math.min(18, Math.round(len / 0.55)));
    _d.subVectors(b, a).normalize();
    // two directions across the bolt to push the kinks along
    _c.crossVectors(_d, Math.abs(_d.y) > 0.9 ? _X : _up).normalize();
    _s.crossVectors(_d, _c).normalize();
    _p.copy(a);
    let fork = null;
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      _b.lerpVectors(a, b, k);
      if (i < n) {
        const amp = len * jag * Math.sin(Math.PI * k);
        _b.addScaledVector(_c, (this._rand() - 0.5) * 2 * amp).addScaledVector(_s, (this._rand() - 0.5) * 2 * amp);
      }
      this._seg(_p, _b, width * 0.42, life, WHITE, flick, 1); // the white-hot core
      this._seg(_p, _b, width * 2.4, life * 1.15, color, flick, 0.38); // its glow
      if (branches > 0 && i < n && this._rand() < 0.3) {
        branches--;
        _e.copy(_b).addScaledVector(_d, len * 0.15).addScaledVector(_c, (this._rand() - 0.5) * len * 0.35).addScaledVector(_s, (this._rand() - 0.5) * len * 0.35);
        (fork ??= []).push(_b.clone(), _e.clone());
      }
      _p.copy(_b);
    }
    if (fork) for (let i = 0; i < fork.length; i += 2) this.bolt(fork[i], fork[i + 1], { color, life: life * 0.7, width: width * 0.6, jag, branches: 0, flick });
  }

  _seg(a, b, w, life, color, flick, gain = 1) {
    let s;
    if (this._segs.length < SEGS) {
      s = { a: new THREE.Vector3(), b: new THREE.Vector3(), w: 0, t: 0, life: 0, color: new THREE.Color(), flick: true };
      this._segs.push(s);
    } else {
      // full: reuse the oldest-looking one
      s = this._segs[(this._segRR = ((this._segRR ?? 0) + 1) % SEGS)];
    }
    s.a.copy(a);
    s.b.copy(b);
    s.w = w;
    s.t = 0;
    s.life = life;
    s.color.setHex(color).multiplyScalar(gain);
    s.flick = flick;
  }

  _sparks(at, color, n, size) {
    if (!at) return;
    this._ensure();
    _a.copy(at);
    for (let i = 0; i < n; i++) {
      _b.set(this._rand() - 0.5, this._rand() - 0.3, this._rand() - 0.5).normalize().multiplyScalar(size * (0.4 + this._rand()));
      _b.add(at);
      this.bolt(_a.clone(), _b.clone(), { color, life: 0.12 + this._rand() * 0.12, width: 0.025, jag: 0.25 });
    }
    const L = this.fx?.lights;
    _col.setHex(color);
    L?.flash(at.x, at.y, at.z, _col.r, _col.g, _col.b, 2.2, 0.12, 2, 7, 2);
  }

  /* -------------------------------------------------------------- events -- */

  _zap(e) {
    this.bolt(e.from, e.to, { color: CYAN, life: 0.14, width: 0.03, jag: 0.1, branches: e.hit ? 2 : 1 });
    if (e.hit) this._sparks(e.to, WHITE, 3, 0.35);
  }

  _catch() {
    // small: the hand is half a metre from the eye (big sparks there fill the view)
    const hand = this.ctx.peek('weapons')?.maul?._handPoint?.(_c);
    if (hand) {
      for (let i = 0; i < 4; i++) {
        _b.set(this._rand() - 0.5, this._rand() - 0.3, this._rand() - 0.5).normalize().multiplyScalar(0.1 + this._rand() * 0.08).add(hand);
        this.bolt(hand.clone(), _b.clone(), { color: CYAN, life: 0.12, width: 0.006, jag: 0.3 });
      }
      this.fx?.viewFlash?.(hand.x, hand.y, hand.z, 0.55, 0.95, 1, 1.2);
    }
    this.ctx.peek('player')?.addTrauma?.(0.16); // it lands in the hand with weight
  }

  _throw(e) {
    this.ctx.peek('player')?.addTrauma?.(e?.charged ? 0.22 : 0.12);
  }

  /** the hammer lands: a crack of sparks, a bright flash, a jolt */
  _hammerHit(e) {
    if (!e?.pos) return;
    const at = e.pos.clone ? e.pos.clone() : new THREE.Vector3().copy(e.pos);
    this._sparks(at, CYAN, e.recall ? 7 : 12, e.recall ? 0.6 : 0.9);
    if (!e.recall) {
      this._sparks(at, WHITE, 4, 0.45);
      this.fx?.lights?.flash(at.x, at.y, at.z, 0.7, 0.95, 1, 4.5, 0.16, 3, 9, 3);
    }
    this.ctx.peek('player')?.addTrauma?.(e.recall ? 0.08 : e.head ? 0.3 : 0.2);
  }

  /** a chain jump: a thick forked bolt, struck twice (lightning flickers), sparks on whoever it reaches */
  _chain(e) {
    if (!e?.from || !e?.to) return;
    const w = e.big ? 0.075 : 0.055;
    this.bolt(e.from, e.to, { color: CYAN, life: 0.36, width: w, jag: 0.2, branches: 3 });
    this.bolt(e.from, e.to, { color: CYAN, life: 0.22, width: w * 0.6, jag: 0.26, branches: 1 });
    this._sparks(e.to, WHITE, e.big ? 7 : 5, 0.55);
  }

  _chargeBurst() {
    const m = this.ctx.peek('weapons')?.maul;
    const hand = m?._handPoint?.(_c);
    if (!hand) return;
    const at = hand.clone();
    for (let i = 0; i < 5; i++) {
      _b.set(this._rand() - 0.5, this._rand() * 1.4 + 0.2, this._rand() - 0.5).multiplyScalar(1.6).add(at);
      this.bolt(_b.clone(), at, { color: CYAN, life: 0.3, width: 0.03, jag: 0.15 });
    }
    this.fx?.lights?.flash(at.x, at.y, at.z, 0.5, 0.95, 1, 3, 0.25, 2, 8, 2);
  }

  _ring(at, r0, r1, life, color, { mark = false, op = 1, y = 0.06 } = {}) {
    this._ensure();
    const r = this._rings.find((x) => !x.mesh.visible) ?? this._rings[0];
    r.mesh.position.set(at.x, at.y + y, at.z);
    r.mesh.material.color.setHex(color);
    r.disc.material.color.setHex(color);
    r.disc.material.opacity = 0;
    r.mesh.visible = true;
    r.t = 0;
    r.life = life;
    r.r0 = r0;
    r.r1 = r1;
    r.mark = mark;
    r.op = op;
    return r;
  }

  /** a SKYBOLT called down: a pulsing ring, then the strike */
  _mark(pos, delay, radius, mine) {
    if (!pos) return;
    const at = mine ? pos : pos.clone(); // mine: the kit moves it (THUNDERFALL's bolts follow their target)
    this.thunder.leader(at, delay);
    this._marks.push({ pos: at, t: 0, delay, radius, ring: null, mine });
  }

  _strike(m) {
    this.stats.strikes++;
    const p = m.pos;
    _a.set(p.x + (this._rand() - 0.5) * 3, p.y + 38, p.z + (this._rand() - 0.5) * 3);
    this.bolt(_a.clone(), p.clone(), { color: WHITE, life: 0.45, width: 0.22, jag: 0.06, branches: 4 });
    for (let i = 0; i < 3; i++) {
      _b.set(p.x + (this._rand() - 0.5) * 6, p.y + 22 + this._rand() * 10, p.z + (this._rand() - 0.5) * 6);
      this.bolt(_b.clone(), p.clone(), { color: CYAN, life: 0.32, width: 0.08, jag: 0.1, branches: 1 });
    }
    // ground forks
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + this._rand();
      _b.set(p.x + Math.cos(ang) * m.radius * (0.6 + this._rand() * 0.4), p.y + 0.08, p.z + Math.sin(ang) * m.radius * (0.6 + this._rand() * 0.4));
      this.bolt(_a.set(p.x, p.y + 0.08, p.z).clone(), _b.clone(), { color: CYAN, life: 0.4, width: 0.05, jag: 0.2 });
    }
    this.thunder.strike(p);
    this.fx?.lights?.flash(p.x, p.y + 2, p.z, 0.7, 0.95, 1, 9, 0.35, 2, 26, 3);
    const me = this.ctx.peek('player')?.position;
    if (me) {
      const d = me.distanceTo(p);
      if (d < 22) this.ctx.peek('player')?.addTrauma?.(0.5 * (1 - d / 22) + 0.08);
    }
    this.ctx.events.emit('storm:strike', { at: p });
  }

  /** THUNDERFALL's landing (mine or someone's): fx/thunder.js */
  _quake(pos, radius, mine) {
    if (!pos) return;
    this.stats.quakes++;
    this.thunder.impact(pos, radius, mine);
  }

  _slash(e) {
    this._ensure();
    this.stats.slashes++;
    this._slashT = 0;
    this._slashSide = e.side ?? 1;
    this._slashDir = e.dir ?? null; // the cut's line on screen (rad): the chain, the vertical flash
    this._slashLife = e.tall ? 0.22 : 0.16;
    this._slashColor = e.power ? GOLD : RED;
    this.crescent.material.uniforms.color.value.setHex(this._slashColor);
  }

  _lungeEnd() {
    const from = this._lungeFrom;
    this._lungeFrom = null;
    const to = this.ctx.peek('player')?.position;
    if (!from || !to) return;
    _a.set(from.x, from.y + 1.0, from.z);
    _b.set(to.x, to.y + 1.0, to.z);
    this.bolt(_a.clone(), _b.clone(), { color: RED, life: 0.35, width: 0.06, jag: 0.03, flick: false });
  }

  _block(at) {
    if (!at) return;
    this.stats.blocks++;
    this._sparks(at, GOLD, 14, 0.8);
    this._ring(_a.set(at.x, at.y - 1.2, at.z), 0.2, 1.6, 0.25, GOLD);
  }

  /** someone else's move: what can be drawn from their state */
  _remote(e) {
    const av = e.avatar;
    const s = e.remote?._s;
    if (!av?.position) return;
    this.stats.remote++;
    const p = av.position;
    if (e.id === 'quake') return this._quake(p.clone(), 5, false);
    if (e.id === 'mult') return this.thunder.begin(p, false);
    if (e.id === 'bolt') {
      // THUNDERFALL's sky bolts: the nearest ones around the caster, one per strike
      const used = (this._boltUsed ??= new Map());
      let u = used.get(av);
      if (!u || this.thunder._now - u.t > 3) used.set(av, (u = { t: this.thunder._now, list: [] }));
      const to = this._nearAround(p, av, u.list);
      if (!to) return;
      u.list.push(to.ref);
      return this._strike({ pos: to.pos.clone(), radius: 3.5 });
    }
    if (e.id === 'slash' || e.id === 'lunge') return this._sparks(_a.set(p.x, p.y + 1.2, p.z).clone(), RED, 4, 0.6);
    if (e.id !== 'zap') return;
    // along their aim
    const yaw = s?.yaw ?? 0, pitch = s?.pitch ?? 0;
    _d.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    _a.set(p.x, p.y + 1.5, p.z);
    const range = e.id === 'bolt' ? 60 : 12;
    const physics = this.ctx.peek('physics');
    const h = physics?.raycast?.(_a, _d, range, physics.MASK?.BULLET);
    _b.copy(_a).addScaledVector(_d, h?.hit ? h.distance : range);
    this._zap({ from: _a.clone(), to: _b.clone(), hit: !!h?.actor });
  }

  /** the nearest body within 16 m of `p` other than `self` and those in `skip` (me, the duel, party players) */
  _nearAround(p, self, skip) {
    let best = null, bd = 16;
    const look = (ref, pos) => {
      if (!pos || ref === self || skip.includes(ref)) return;
      const d = pos.distanceTo(p);
      if (d < bd) { bd = d; best = { ref, pos }; }
    };
    const pl = this.ctx.peek('player');
    if (pl && !pl.dead) look(pl, pl.position);
    const opp = this.ctx.peek('opponent');
    if (opp?.duel?.avatar?.root?.visible) look(opp.duel.avatar, opp.duel.avatar.position);
    if (opp?.party) for (const r of opp.party.values()) if (r?.avatar?.root?.visible) look(r.avatar, r.avatar.position);
    return best;
  }

  /* -------------------------------------------------------------- update -- */

  update(dt) {
    this.thunder.update(dt);
    this.seek.update(dt);
    const kit = this.ctx.peek('weapons')?.maul;
    const out = kit && kit.state !== 'hand';
    const opp = this.ctx.peek('opponent');
    if (!this._built && !out && !this._segs.length && !opp?.party?.size && !opp?.duel) return;
    if (out || this._built) this._ensure();
    this._myHammer(dt, kit, out);
    this._remotes(dt, opp);
    this._idleArcs(dt, kit, out);
    // skybolts falling
    for (let i = this._marks.length - 1; i >= 0; i--) {
      const m = this._marks[i];
      m.t += dt;
      if (m.mine && m.ring) m.ring.mesh.position.set(m.pos.x, m.pos.y + 0.06, m.pos.z);
      if (m.ring?.mark) m.ring.disc.material.opacity = 0.03 + 0.08 * (m.t / m.delay) + 0.03 * Math.sin(m.t * 40);
      if (m.t >= m.delay) {
        this._marks.splice(i, 1);
        if (m.ring) m.ring.mesh.visible = false;
        this._strike(m);
      }
    }
    this._stepRings(dt);
    this._stepSegs(dt);
    this._stepSlash(dt);
  }

  _myHammer(dt, kit, out) {
    if (!this.hammer) return;
    this.hammer.visible = !!out;
    if (!out) {
      this.trail.visible = false;
      this._trailN = 0;
      return;
    }
    const h = this.hammer;
    h.position.copy(kit.pos);
    if (kit.state === 'stuck') {
      // head in the surface, the handle out along its normal
      _q.setFromUnitVectors(_up, kit.normal);
      h.quaternion.copy(_q);
    } else {
      const sp = kit.vel.lengthSq();
      if (sp > 0.01) {
        _d.copy(kit.vel).normalize();
        _m.lookAt(_zero, _d, Math.abs(_d.y) > 0.95 ? _X : _up);
        h.quaternion.setFromRotationMatrix(_m);
      }
      // it tumbles end over end in the air
      h.rotateX((kit.spin ?? 0));
    }
    // trail
    const tr = this._trail;
    for (let i = TRAIL - 1; i > 0; i--) tr[i].copy(tr[i - 1]);
    tr[0].copy(kit.pos);
    if (this._trailN < TRAIL) {
      if (this._trailN === 0) for (const v of tr) v.copy(kit.pos);
      this._trailN++;
    }
    const moving = kit.state !== 'stuck';
    this.trail.visible = moving;
    if (moving) this._writeTrail(this.trail, tr);
  }

  _writeTrail(mesh, pts) {
    const cam = this.ctx.camera?.position;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < TRAIL; i++) {
      const p = pts[i];
      const q = pts[Math.min(TRAIL - 1, i + 1)];
      _d.subVectors(i === TRAIL - 1 ? pts[i - 1] : p, i === TRAIL - 1 ? p : q);
      if (i === TRAIL - 1) _d.negate();
      _c.subVectors(cam ?? _zero, p);
      // thin where it is close to the eye (just thrown, it would fill the screen), full a few metres out
      const near = Math.min(1, Math.max(0.12, (_c.length() - 0.6) / 4));
      _s.crossVectors(_d, _c).normalize().multiplyScalar((0.13 * (1 - i / TRAIL) + 0.015) * near);
      if (!Number.isFinite(_s.x)) _s.set(0, 0.1, 0);
      pos.setXYZ(i * 2, p.x + _s.x, p.y + _s.y, p.z + _s.z);
      pos.setXYZ(i * 2 + 1, p.x - _s.x, p.y - _s.y, p.z - _s.z);
    }
    pos.needsUpdate = true;
  }

  _remotes(dt, opp) {
    const seen = this._seen ?? (this._seen = new Set());
    seen.clear();
    const one = (r) => {
      const s = r?._s;
      if (!s?.mh || !s.alive || !Number.isFinite(s.mx)) return;
      seen.add(r);
      let m = this._remoteHammers.get(r);
      if (!m) {
        m = buildWorldMaul(1.7);
        this.ctx.scene.add(m);
        this._remoteHammers.set(r, m);
        m.userData.prev = new THREE.Vector3(s.mx, s.my, s.mz);
        m.userData.spin = 0;
      }
      m.visible = true;
      m.position.set(s.mx, s.my, s.mz);
      const pv = m.userData.prev;
      if (s.mh !== 's') {
        _d.subVectors(m.position, pv);
        if (_d.lengthSq() > 1e-5) {
          _d.normalize();
          _m.lookAt(_zero, _d, Math.abs(_d.y) > 0.95 ? _X : _up);
          m.quaternion.setFromRotationMatrix(_m);
        }
        m.userData.spin += dt * 22;
        m.rotateX(m.userData.spin);
        if (this._rand() < dt * 10) this.bolt(m.position.clone(), _a.copy(m.position).add(_b.set(this._rand() - 0.5, this._rand() - 0.5, this._rand() - 0.5)).clone(), { color: CYAN, life: 0.1, width: 0.025, jag: 0.3 });
      }
      pv.copy(m.position);
    };
    if (opp?.duel?.visible !== false) one(opp?.duel);
    if (opp?.party) for (const r of opp.party.values()) one(r);
    for (const [r, m] of this._remoteHammers) if (!seen.has(r)) m.visible = false;
  }

  /** arcs crawl over a charged hammer (or one stuck in a wall, or spinning) */
  _idleArcs(dt, kit, out) {
    if (!kit) return;
    const charged = kit.charged;
    const busy = charged || kit.spinning || (out && kit.state === 'stuck');
    if (!busy) return;
    this._arcT -= dt;
    if (this._arcT > 0) return;
    this._arcT = charged ? 0.05 : 0.11;
    const at = out ? kit.pos : kit._handPoint?.(_p);
    if (!at) return;
    const r = out ? 0.45 : 0.22;
    _a.set(this._rand() - 0.5, this._rand() - 0.5, this._rand() - 0.5).normalize().multiplyScalar(r * 0.4).add(at);
    _b.set(this._rand() - 0.5, this._rand() - 0.5, this._rand() - 0.5).normalize().multiplyScalar(r).add(at);
    this.bolt(_a.clone(), _b.clone(), { color: charged ? WHITE : CYAN, life: 0.09, width: out ? 0.025 : 0.012, jag: 0.35 });
  }

  _stepRings(dt) {
    for (const r of this._rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      if (r.mark) {
        const pulse = 1 + 0.05 * Math.sin(r.t * 30);
        r.mesh.scale.set(r.r1 * pulse, 1, r.r1 * pulse);
        r.mesh.material.opacity = 0.45 + 0.25 * Math.sin(r.t * 30);
      } else {
        const e = 1 - (1 - k) * (1 - k);
        const rr = r.r0 + (r.r1 - r.r0) * e;
        r.mesh.scale.set(rr, 1, rr);
        r.mesh.material.opacity = (1 - k) * r.op;
      }
      if (r.t >= r.life) r.mesh.visible = false;
    }
  }

  _stepSegs(dt) {
    const segs = this._segs;
    if (!this.segMesh) return;
    let n = 0;
    const cam = this.ctx.camera?.position;
    const col = this.segMesh.instanceColor;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.t >= s.life) continue;
      s.t += dt;
      if (s.t >= s.life) continue;
      const k = s.t / s.life;
      let fade = 1 - k * k;
      if (s.flick && this._rand() < 0.25) fade *= 0.25;
      _p.addVectors(s.a, s.b).multiplyScalar(0.5);
      _d.subVectors(s.b, s.a);
      const len = _d.length();
      if (len < 1e-4) continue;
      _d.divideScalar(len);
      // face the camera: the box's thin side across the view
      _q.setFromUnitVectors(_up, _d);
      const w = s.w * (cam ? Math.min(2.5, Math.max(1, cam.distanceTo(_p) / 10)) : 1);
      _s.set(w, len + w * 0.5, w);
      _m.compose(_p, _q, _s);
      this.segMesh.setMatrixAt(n, _m);
      _col.copy(s.color).multiplyScalar(fade * 1.6);
      col.setXYZ(n, _col.r, _col.g, _col.b);
      n++;
      if (n >= SEGS) break;
    }
    // drop the dead ones from the end so the array doesn't grow
    while (segs.length && segs[segs.length - 1].t >= segs[segs.length - 1].life) segs.pop();
    this.segMesh.count = n;
    if (n) {
      this.segMesh.instanceMatrix.needsUpdate = true;
      col.needsUpdate = true;
    }
  }

  _stepSlash(dt) {
    if (!this.crescent) return;
    const life = this._slashLife ?? 0.16;
    if (this._slashT >= life) {
      this.crescent.visible = false;
      return;
    }
    this._slashT += dt;
    const cam = this.ctx.camera;
    if (!cam) return;
    const k = Math.min(1, this._slashT / life);
    const c = this.crescent;
    c.visible = true;
    c.position.copy(cam.position);
    c.quaternion.copy(cam.quaternion);
    c.translateZ(-0.9);
    if (this._slashDir != null) {
      // laid along the cut, sweeping a little the way it goes
      c.rotateZ(this._slashDir - Math.PI / 2 + (k - 0.5) * 0.45 * this._slashSide);
      const s = 0.7 + k * 0.3;
      c.scale.set(s * 0.6, s * 1.15, s);
    } else {
      // sweeps across as it fades: right-to-left on one cut, left-to-right on the next
      c.rotateZ(this._slashSide > 0 ? 0.5 - k * 1.1 : Math.PI - 0.5 + k * 1.1);
      const s = 0.65 + k * 0.25;
      c.scale.set(s, s * 0.55, s);
    }
    c.material.uniforms.op.value = 1 - k;
  }

  dispose() {
    this.thunder.dispose();
    this.seek.dispose();
    for (const off of this._off) off?.();
  }
}
