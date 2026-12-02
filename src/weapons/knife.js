/**
 * MELEE — the combat knife: its model (built in Blender, tools/blender/knife.py,
 * stored as src/weapons/models/knife.json), its first-person motions and its
 * hits.
 *
 *   3 / KNIFE button     take the knife out (again, or 1 / 2 / swap: back to the gun)
 *   FIRE (left click)    quick slash, alternating forehand / backhand
 *   ADS (right click)    heavy: flip to a reverse grip, raise, stab down
 *   Y                    inspect: turn it over to show both sides
 *
 * The motions follow the reference clips: the draw comes up from the bottom
 * right with a flip, the light slashes sweep across the screen with a trail,
 * the heavy is a reverse-grip overhead stab, the inspect turns the blade face
 * to face.
 *
 * Hits are judged here (a short fan of rays from the eye at the moment the
 * blade crosses the middle of the screen) and reported like a bullet would be:
 * `weapon:fire` (melee: true, so no flash, no gunshot) then `damage:dealt` per
 * actor struck. The duel / party code claims those hits from the host, which
 * checks them against KNIFE (damage cap, swing rate, reach).
 *
 *   melee.active         the knife is out
 *   melee.equip(on)
 *   melee.view(on)       killcam: show it without taking it (no input, no hits)
 *   melee.swing(kind)    'light' | 'heavy' (killcam replays them)
 */
import * as THREE from 'three';
import KNIFE_MODEL from './models/knife.json';
import { Arm } from './hands.js';

export const KNIFE = {
  id: 'knife',
  label: 'KNIFE',
  light: 45, // two quick slashes, or one and a bit of anything
  heavy: 90,
  damage: 90, // the host's cap per hit
  cycleTime: 0.36,
  reach: 2.1, // m from the eye
  maxClaim: 3.2, // the host refuses farther claims (lag slack included)
};

const PART_MATS = {
  blade: [0x8d9399, 0.34, 0.9],
  edge: [0xeef1f4, 0.16, 1.0],
  guard: [0x1c1e21, 0.45, 0.7],
  grip: [0x2a2d30, 0.8, 0.05],
  dark: [0x1b1c1e, 0.9, 0.0], // the lanyard cord
};

/** The knife as a THREE.Group: origin in the palm, tip toward -Z, spine +Y. */
export function buildKnife({ shadows = false } = {}) {
  const g = new THREE.Group();
  g.name = 'knife';
  for (const [part, d] of Object.entries(KNIFE_MODEL)) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.positions, 3));
    geo.setIndex(d.indices);
    geo.computeVertexNormals();
    const [color, roughness, metalness] = PART_MATS[part] ?? PART_MATS.dark;
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
    m.name = `knife_${part}`;
    const mesh = new THREE.Mesh(geo, m);
    mesh.name = `knife-${part}`;
    mesh.castShadow = shadows;
    g.add(mesh);
  }
  g.userData.tip = new THREE.Vector3(0, -0.01, -0.234);
  g.userData.mid = new THREE.Vector3(0, 0.0, -0.14);
  g.userData.muzzle = g.userData.tip;
  return g;
}

/* ------------------------------------------------------------------------ */
/*  motions: keyframes in camera space (x right, y up, -z ahead)             */
/*  p position, r Euler (YXZ: yaw, pitch, roll), s spin of the blade about   */
/*  the palm (a flip in the hand: 2π a full twirl, π a reverse grip)         */
/* ------------------------------------------------------------------------ */
const IDLE = { p: [0.13, -0.14, -0.33], r: [0.75, 0.14, -0.5], s: 0 };
const k = (t, p, r, s = 0, ease = 'smooth') => ({ t, p, r, s, ease });
const idleAt = (t, ease) => k(t, IDLE.p, IDLE.r, 0, ease);

export const KNIFE_CLIPS = {
  // up from the bottom right with a twirl, a little overshoot, settle
  draw: [
    k(0, [0.32, -0.52, -0.24], [0.6, -0.7, -0.6], 2 * Math.PI),
    k(0.3, [0.17, -0.18, -0.34], [0.5, 0.32, -0.3], 0, 'out'),
    k(0.42, [0.15, -0.15, -0.362], [0.44, 0.18, -0.37], 0),
    idleAt(0.55),
  ],
  // forehand: right to left across the screen, the edge leading
  slashA: [
    idleAt(0),
    k(0.07, [0.32, 0.06, -0.34], [0.55, 0.4, -0.9], 0, 'in'),
    k(0.15, [0.06, -0.05, -0.44], [1.2, 0.08, -0.85], 0, 'linear'),
    k(0.22, [-0.2, -0.2, -0.36], [1.7, -0.3, -0.9], 0, 'out'),
    idleAt(0.44),
  ],
  // backhand: back from left to right
  slashB: [
    idleAt(0),
    k(0.07, [-0.1, 0.06, -0.36], [-0.3, 0.4, 0.95], 0, 'in'),
    k(0.15, [0.1, -0.05, -0.44], [-1.05, 0.08, 0.9], 0, 'linear'),
    k(0.22, [0.32, -0.2, -0.36], [-1.6, -0.3, 0.95], 0, 'out'),
    idleAt(0.44),
  ],
  // flip to a reverse grip on the way up, raise high, stab down the middle
  heavy: [
    idleAt(0),
    k(0.14, [0.22, -0.08, -0.3], [0.3, 0.6, -0.2], Math.PI),
    k(0.34, [0.2, 0.15, -0.24], [0.15, 2.15, 0.15], Math.PI, 'out'),
    k(0.46, [0.05, -0.03, -0.46], [0.1, 2.2, -0.25], Math.PI, 'in'),
    k(0.7, [0.06, -0.05, -0.45], [0.12, 2.15, -0.25], Math.PI),
    idleAt(1.0),
  ],
  // bring it in, show one face, turn it over, show the other, twirl back
  inspect: [
    idleAt(0),
    k(0.4, [0.05, -0.1, -0.34], [1.35, 0.15, -0.2]),
    k(1.1, [0.04, -0.095, -0.335], [1.42, 0.2, -0.12]),
    k(1.32, [0.05, -0.09, -0.33], [1.38, 0.3, 1.45]),
    k(1.55, [0.05, -0.1, -0.34], [1.35, 0.15, Math.PI - 0.2]),
    k(2.2, [0.04, -0.095, -0.335], [1.42, 0.2, Math.PI - 0.12]),
    k(2.7, IDLE.p, IDLE.r, -2 * Math.PI, 'out'),
  ],
};
/** When each swing connects (s into the clip). */
const STRIKE = { slashA: 0.12, slashB: 0.12, heavy: 0.43 };

const EASE = {
  linear: (u) => u,
  smooth: (u) => u * u * (3 - 2 * u),
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
};

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);

/** Pose of `clip` at time t -> {p: Vector3, q: Quaternion (no spin), s}. */
export function sampleClip(clip, t, out) {
  let i = 0;
  while (i < clip.length - 2 && clip[i + 1].t <= t) i++;
  const a = clip[i], b = clip[Math.min(i + 1, clip.length - 1)];
  const span = b.t - a.t;
  const u = span > 0 ? EASE[b.ease ?? 'smooth'](Math.min(1, Math.max(0, (t - a.t) / span))) : 1;
  out.p.set(a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u);
  _qa.setFromEuler(_e.set(a.r[1], a.r[0], a.r[2], 'YXZ'));
  _qb.setFromEuler(_e.set(b.r[1], b.r[0], b.r[2], 'YXZ'));
  out.q.slerpQuaternions(_qa, _qb, u);
  out.s = a.s + (b.s - a.s) * u;
  return out;
}

/** Right-handed hand basis from a finger direction and a back-of-hand direction (as the viewmodel's). */
function handBasis(out, fx, fy, fz, bx, by, bz) {
  _v.set(-fx, -fy, -fz).normalize();
  _v2.set(bx, by, bz).addScaledVector(_v, -_v2.set(bx, by, bz).dot(_v)).normalize();
  _v3.crossVectors(_v2, _v).normalize();
  _m.makeBasis(_v3, _v2, _v);
  return out.setFromRotationMatrix(_m);
}

const TRAIL_N = 14;

export class MeleeSystem {
  static id = 'melee';
  static deps = ['weapons', 'player', 'physics'];

  init(ctx) {
    this.ctx = ctx;
    this.active = false; // the knife is my weapon right now
    this.viewing = false; // shown for the killcam
    this.swings = 0; // how many swings (tests)
    this.hits = 0;
    this._clip = null;
    this._clipName = '';
    this._t = 0;
    this._struck = false;
    this._nextSlash = 'slashA';
    this._lastSwing = -9;
    this._pose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 0 };
    this._fireEv = { weapon: { id: 'knife', label: 'KNIFE' }, melee: true, fx: false, kind: 'light', remote: false };
    this._hitPoint = new THREE.Vector3();
    this._sway = { x: 0, y: 0, yaw: 0, pitch: 0, has: false };
    this._bob = 0;

    // ---- first-person rig, in the gun's view scene ----
    this.anchor = new THREE.Object3D();
    this.anchor.name = 'knife-anchor';
    this.knife = buildKnife();
    this.knife.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        o.userData.owNoShadow = true;
      }
    });
    this.anchor.add(this.knife);
    const wp = ctx.peek('weapons');
    const mats = wp?.mats;
    if (mats) {
      const lite = !!ctx.config.q?.lite;
      const handMats = lite
        ? { glove: mats.get('lp_glove'), pad: mats.get('lp_grip'), seam: mats.get('lp_grip'), sleeve: mats.get('lp_sleeve') }
        : { glove: mats.get('glove'), pad: mats.get('glove_pad'), seam: mats.get('glove_seam'), sleeve: mats.get('sleeve') };
      this.armR = new Arm(1, handMats, { shoulderX: 0.205, shoulderY: -0.2, shoulderZ: 0.06, pose: 'wrap' });
      this.armL = new Arm(-1, handMats, { scale: 0.97, shoulderX: 0.2, shoulderY: -0.22, shoulderZ: 0.02, pose: 'open' });
      this.armR.setPose('wrap');
      this.armL.setPose('open');
      this.anchor.add(this.armR.root, this.armL.root);
      this.armL.root.visible = false; // one-handed: the free hand stays out of view
    }
    this._handQ = new THREE.Quaternion();
    this._handP = new THREE.Vector3();
    // hand on the grip: fingers wrap down round the handle, back of the hand outward
    this._gripQ = handBasis(new THREE.Quaternion(), 0, -0.94, 0.35, 0.95, 0.18, -0.25);
    this._gripP = new THREE.Vector3(0.0, 0.004, 0.012);
    this._leftQ = handBasis(new THREE.Quaternion(), 0.25, 0.35, -0.9, -0.9, 0.35, 0.15);

    // ---- slash trail: a ribbon behind the blade, additive ----
    const tpos = new Float32Array(TRAIL_N * 2 * 3);
    const talpha = new Float32Array(TRAIL_N * 2);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
    tg.setAttribute('alpha', new THREE.BufferAttribute(talpha, 1));
    const idx = [];
    for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * vA, vA); }',
    }));
    this.trail.frustumCulled = false;
    this.trail.userData.owNoShadow = true;
    this.trail.userData.owNoPrepass = true;
    this.trail.renderOrder = 22;
    this.trail.visible = false;
    this._trail = [];
    this.anchor.add(this.trail);

    ctx.viewScene.add(this.anchor);
    // posed (and visible) while loading so the renderer's warm-up compiles it; update() hides it
    this._applyPose(KNIFE_CLIPS.draw[KNIFE_CLIPS.draw.length - 1].t, KNIFE_CLIPS.draw);

    if (typeof document !== 'undefined') {
      const st = document.createElement('style');
      st.textContent = '.ow-knife .ow-ammo-row, .ow-knife .ow-ammo-mode, .ow-knife .ow-ammo-pips { visibility: hidden; }';
      document.head.appendChild(st);
      this._style = st;
    }
    this._offDeath = ctx.events.on('player:death', () => this.equip(false));
  }

  /** Take the knife out (true) or put it away for the gun (false). */
  equip(on) {
    on = !!on;
    const wp = this.ctx.peek('weapons');
    if (on === this.active) return;
    this.active = on;
    if (wp) wp.holstered = on;
    if (typeof document !== 'undefined') document.body.classList.toggle('ow-knife', on);
    if (on) {
      this._play('draw');
      this._nextSlash = 'slashA';
      this._justEquipped = true;
      if (this.ctx.input?._adsToggled) this.ctx.input.toggleAds(false);
      this._adsPrev = !!this.ctx.input?.ads;
    } else {
      this._clip = null;
      if (wp?.viewmodel && !this.viewing) wp.viewmodel.play?.('draw');
    }
  }

  /** Killcam: show the knife (the killer's) without it being mine. */
  view(on) {
    this.viewing = !!on;
    const wp = this.ctx.peek('weapons');
    if (on) {
      if (wp?.viewmodel) wp.viewmodel.anchor.visible = false;
      this._play('draw');
    } else if (wp?.viewmodel) {
      wp.viewmodel.anchor.visible = !this.active;
    }
  }

  /** Play a swing's motion (killcam replays, or my own swing). */
  swing(kind) {
    this._mine = false;
    if (kind === 'heavy') this._play('heavy');
    else {
      if (this.ctx.time.raw - this._lastSwing > 0.9) this._nextSlash = 'slashA';
      this._play(this._nextSlash);
      this._nextSlash = this._nextSlash === 'slashA' ? 'slashB' : 'slashA';
    }
    this._lastSwing = this.ctx.time.raw;
    this._trail.length = 0;
  }

  get busy() {
    return !!this._clip && this._clipName !== 'inspect' && this._t < this._clip[this._clip.length - 1].t - (this._clipName === 'draw' ? 0.15 : 0.08);
  }

  get clipName() {
    return this._clip ? this._clipName : '';
  }

  _play(name) {
    this._clip = KNIFE_CLIPS[name];
    this._clipName = name;
    this._t = 0;
    this._struck = false;
  }

  update(dt, ctx) {
    const wp = ctx.peek('weapons');
    const input0 = ctx.input;
    if (!this.active && !this.viewing && input0.actionPressed('knife')) {
      const pl0 = ctx.peek('player');
      if (wp?.state && !pl0?.dead && !input0.frozen && input0.enabled !== false && !ctx.peek('orbital')?.aiming) this.equip(true);
    }
    const shown = this.active || this.viewing;
    this.anchor.visible = shown;
    if (wp?.viewmodel) wp.viewmodel.anchor.visible = !shown;
    if (!shown) return;

    const input = ctx.input;
    const pl = ctx.peek('player');
    const live = this.active && !this.viewing && !input.frozen && input.enabled !== false && !pl?.dead;
    const adsNow = !!input.ads;
    if (live) {
      // back to the gun
      if (!this._justEquipped && (input.actionPressed('swapWeapon') || input.pressed('Digit1') || input.pressed('Digit2') || input.actionPressed('knife'))) {
        this.equip(false);
        return;
      }
      const heavyPress = adsNow && !this._adsPrev;
      if (heavyPress && input._adsToggled) input.toggleAds(false); // touch ADS latches: each tap is one stab
      if (!this.busy) {
        if (heavyPress) this._swingMine('heavy');
        else if (input.fire && !adsNow) this._swingMine('light');
        else if (input.pressed('KeyY') || input.pressed('KeyI')) this._play('inspect');
      }
    }
    this._adsPrev = adsNow && !input._adsToggled;
    this._justEquipped = false;

    // ---- advance the clip; the strike lands at its moment ----
    const step = this.hold ? 0 : Math.min(0.1, Math.max(0, dt)); // hold: tests freeze a frame
    if (this._clip) {
      this._t += step;
      const strikeAt = STRIKE[this._clipName];
      if (strikeAt != null && !this._struck && this._t >= strikeAt) {
        this._struck = true;
        if (this._mine) this._strike(this._clipName === 'heavy' ? 'heavy' : 'light');
      }
      if (this._t >= this._clip[this._clip.length - 1].t) {
        this._clip = null;
        this._mine = false;
      }
    }
    this._applyPose(this._t, this._clip ?? KNIFE_CLIPS.draw, dt, pl);
  }

  _swingMine(kind) {
    this.swing(kind);
    this._mine = true;
    this.swings++;
    // announced as a shot (the host books it; no flash, no gunshot: melee)
    this._fireEv.kind = kind;
    this.ctx.events.emit('weapon:fire', this._fireEv);
  }

  /** The blade crosses the middle: what is in reach takes the hit. */
  _strike(kind) {
    const ctx = this.ctx;
    const physics = ctx.peek('physics');
    const cam = ctx.camera;
    if (!physics) return;
    cam.updateMatrixWorld();
    const eye = _v.setFromMatrixPosition(cam.matrixWorld).clone();
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const right = new THREE.Vector3(1, 0, 0).transformDirection(cam.matrixWorld);
    // a slash sweeps: rays across; a stab is narrow
    const fan = kind === 'heavy' ? [[0, 0], [-0.08, 0], [0.08, 0], [0, -0.1]] : [[0, 0], [-0.2, 0.02], [0.2, -0.02], [-0.4, 0.05], [0.4, -0.05], [0, -0.15], [0, 0.12]];
    const mask = physics.MASK?.BULLET;
    const hitActors = new Set();
    for (const [a, b] of fan) {
      const dir = fwd.clone().addScaledVector(right, Math.tan(a)).addScaledVector(up, Math.tan(b)).normalize();
      const h = physics.raycast(eye, dir, KNIFE.reach, mask);
      if (!h.hit || !h.actor || hitActors.has(h.actor)) continue;
      hitActors.add(h.actor);
      this.hits++;
      ctx.events.emit('damage:dealt', {
        target: h.actor,
        amount: kind === 'heavy' ? KNIFE.heavy : KNIFE.light,
        headshot: false,
        killed: false,
        point: h.point.clone(),
        weapon: 'knife',
        melee: true,
      });
      break; // one target per swing
    }
    ctx.events.emit('melee:strike', { kind, hit: hitActors.size > 0 });
  }

  /** Knife, hands and trail for clip time t. */
  _applyPose(t, clip, dt = 0, pl = null) {
    const cam = this.ctx.camera;
    cam.updateMatrixWorld();
    this.anchor.position.setFromMatrixPosition(cam.matrixWorld);
    this.anchor.quaternion.setFromRotationMatrix(cam.matrixWorld);

    const P = sampleClip(clip, t, this._pose);
    // sway: the knife lags a little behind the look, and bobs with the walk
    _e.setFromQuaternion(this.anchor.quaternion, 'YXZ');
    const sw = this._sway;
    if (sw.has && dt > 1e-4) {
      let dy = _e.y - sw.yaw;
      dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      const dp = _e.x - sw.pitch;
      sw.x += (Math.max(-0.03, Math.min(0.03, -dy * 0.25)) - sw.x) * Math.min(1, dt * 10);
      sw.y += (Math.max(-0.03, Math.min(0.03, -dp * 0.25)) - sw.y) * Math.min(1, dt * 10);
    }
    sw.yaw = _e.y;
    sw.pitch = _e.x;
    sw.has = true;
    const speed = pl?.horizontalSpeed ?? 0;
    this._bob += dt * (4 + speed * 0.9);
    const bobA = Math.min(1, speed / 6) * 0.009;
    P.p.x += sw.x + Math.sin(this._bob) * bobA;
    P.p.y += sw.y - Math.abs(Math.cos(this._bob)) * bobA;

    // knife = pose + spin about the palm's X; the hand does not spin
    this.knife.position.copy(P.p);
    this.knife.quaternion.copy(P.q).multiply(_qa.setFromAxisAngle(X, P.s));
    if (this.armR) {
      this._handP.copy(this._gripP).applyQuaternion(P.q).add(P.p);
      this._handQ.copy(P.q).multiply(this._gripQ);
      this.armR.solve(this._handP, this._handQ);
      // the left hand: open, low on the left, drifting a little with the swing
      const lx = -0.2 - (P.p.x - IDLE.p[0]) * 0.25, ly = -0.24 + (P.p.y - IDLE.p[1]) * 0.2;
      this.armL.solve(_v.set(lx, ly, -0.36), this._leftQ);
    }

    // ---- trail: the blade's tip and middle, the last few frames of a slash ----
    const slashing = this._clip && this._clipName !== 'inspect' && this._clipName !== 'draw' && this._t > 0.05 && this._t < (STRIKE[this._clipName] ?? 0) + 0.12;
    const tr = this._trail;
    if (slashing) {
      this.knife.updateMatrix();
      tr.unshift([
        this.knife.userData.tip.clone().applyMatrix4(this.knife.matrix),
        this.knife.userData.mid.clone().applyMatrix4(this.knife.matrix),
      ]);
      if (tr.length > TRAIL_N) tr.length = TRAIL_N;
    } else if (tr.length) {
      tr.pop();
    }
    this.trail.visible = tr.length > 1;
    if (this.trail.visible) {
      const pos = this.trail.geometry.attributes.position;
      const al = this.trail.geometry.attributes.alpha;
      for (let i = 0; i < TRAIL_N; i++) {
        const s = tr[Math.min(i, tr.length - 1)];
        pos.setXYZ(i * 2, s[0].x, s[0].y, s[0].z);
        pos.setXYZ(i * 2 + 1, s[1].x, s[1].y, s[1].z);
        const a = i < tr.length ? 0.55 * (1 - i / tr.length) : 0;
        al.setX(i * 2, a);
        al.setX(i * 2 + 1, a * 0.15);
      }
      pos.needsUpdate = true;
      al.needsUpdate = true;
    }
  }

  dispose() {
    this._offDeath?.();
    this.anchor.removeFromParent();
    this._style?.remove();
  }
}
