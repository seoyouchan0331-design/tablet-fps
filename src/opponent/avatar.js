/**
 * The duel figure. With the character model loaded (public/models/robot.glb,
 * RobotExpressive by Quaternius, CC0) it is an animated robot — idle / walk /
 * run / jump / death driven by gait.js from its ground speed. Without the
 * model (load failed, unit tests) it falls back to a neon box mannequin.
 *
 * It carries the opponent's actual gun (gun.js) in both hands. The arms are
 * posed by two-bone IK on top of the walk/run clips (legs and torso keep the
 * clip), so the gun follows where they aim (pitch), kicks when they fire,
 * drops to a low carry when they sprint, tilts for a reload and dips out and
 * back in on a weapon swap.
 *
 * Either way it owns the two physics colliders (head sphere, body capsule)
 * sized by HITBOX; the robot is scaled so its head centre sits on the head
 * hitbox.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HITBOX, HITBOX_CROUCH, hitboxAt } from './hitbox.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pickClip } from './gait.js';
import { buildGun, skinGun, GUN_IDS, HOLD } from './gun.js';
import { getSkin } from '../weapons/skins.js';
import { buildKnife } from '../weapons/knife.js';
import { solveElbow, aimBone } from './armik.js';

const MODEL_URL = 'models/robot.glb';
/** Robot head centre is ~3.52 model units up; put it on the head hitbox. */
const ROBOT_SCALE = HITBOX.head.y / 3.52;
const ACCENT = 0xff5a36;
/** Crouch squashes the figure so its head lands on the crouched head hitbox. */
const CROUCH_SQUASH = HITBOX_CROUCH.headY / HITBOX.head.y;
const FADE = 0.15; // s crossfade between clips
const CORPSE_S = 2.5; // how long the death pose stays visible
const GUN_SCALE = 1.8;
/**
 * The model's cartoon head was 1.17 m wide — four times the 0.3 m head hitbox,
 * so most shots at the visible head passed through nothing. It is drawn at
 * half size, and the hitboxes are fitted to the drawn head and body every
 * frame (see _fitHitboxes), so what you see is what you can hit.
 */
const HEAD_SCALE = 0.5;
/**
 * Lean (Q/E): how far their head moves sideways at full lean. Matches the
 * leaning player's own camera offset (MOVE.lean.offset), so the head you see
 * poke out of cover is where their eyes — and the head hitbox — really are.
 */
const LEAN_OFFSET = 0.34;
const LEAN_MAX_ANGLE = 0.5; // rad, never fold the robot further than this
const BODY_R = 0.3; // torso is ~0.7 m wide, ~0.62 m deep

let _modelPromise = null;

/** Load (once) and return the character glTF, or null if it can't be loaded. */
export function loadCharacterModel() {
  if (!_modelPromise) {
    _modelPromise = (async () => {
      try {
        // Static import on purpose: a dynamic import() here would load a chunk
        // that depends on the entry module, which is still evaluating (main.js
        // top-level-awaits engine.init) — the import never settles and boot hangs.
        const base = (import.meta.env && import.meta.env.BASE_URL) || './';
        const loader = new GLTFLoader();
        try {
          return await loader.loadAsync(base + MODEL_URL);
        } catch (err) {
          // Hosts that don't serve .glb (claude.ai artifacts) get the same
          // bytes as base64 text: models/robot.glb.b64.txt
          const res = await fetch(base + MODEL_URL + '.b64.txt');
          if (!res.ok) throw err;
          const bin = Uint8Array.from(atob((await res.text()).trim()), (c) => c.charCodeAt(0));
          return await loader.parseAsync(bin.buffer, base + 'models/');
        }
      } catch (err) {
        console.warn('[avatar] character model unavailable, using mannequin:', err?.message ?? err);
        return null;
      }
    })();
  }
  return _modelPromise;
}

const BODY = 0x1d2329;
const GLOW = new THREE.Color(1.0, 0.35, 0.24).multiplyScalar(2.2); // team accent, HDR

/**
 * PREYSIGHT's cloak on someone else: a colourless shimmer, no paint. A fresnel
 * edge that ripples (the light bending round the body), nearly clear inside.
 */
let CLOAK_MAT = null;
function cloakMat() {
  if (CLOAK_MAT) return CLOAK_MAT;
  const m = new THREE.MeshStandardMaterial({ color: 0xdfe6ec, roughness: 0.08, metalness: 0.4, transparent: true, opacity: 1, depthWrite: false });
  m.userData.t = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = m.userData.t;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uT;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);
  float band = 0.55 + 0.45 * sin(vViewPosition.y * 22.0 - uT * 7.0 + vViewPosition.x * 9.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.93, 0.96, 1.0), fr * 0.7);
  gl_FragColor.a = clamp(0.035 + fr * band * 0.62, 0.0, 0.75);`);
  };
  m.name = 'prey-cloak';
  return (CLOAK_MAT = m);
}
/** THE HUNT: the prey drawn red over everything (no depth test: through walls). */
let XRAY_MAT = null;
function xrayMat() {
  return (XRAY_MAT ??= new THREE.MeshBasicMaterial({ color: 0xff1a2a, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, toneMapped: false }));
}
/** tick the shared cloak shimmer once a frame (fx/prey.js) */
export function tickCloak(t) {
  if (CLOAK_MAT) CLOAK_MAT.userData.t.value = t;
  if (XRAY_MAT) XRAY_MAT.opacity = 0.42 + 0.12 * Math.sin(t * 5);
}

export class Avatar {
  /**
   * @param {THREE.Scene} scene
   * @param {object} physics  the physics system (addCollider / removeCollider / LAYER)
   * @param {{ owner?: object, name?: string, lite?: boolean, model?: object|null, clone?: Function, accent?: number }} opts
   *   owner is reported as the hit actor; lite = no HDR glow; model = glTF from
   *   loadCharacterModel() with `clone` = SkeletonUtils.clone; accent = the
   *   robot's colour band (enemy orange by default, teammates cyan)
   */
  constructor(scene, physics, opts = {}) {
    this.scene = scene;
    this.physics = physics;
    this.owner = opts.owner ?? this;
    this.alive = true;
    this.root = new THREE.Group();
    this.root.name = opts.name ?? 'avatar';
    this.position = new THREE.Vector3();
    this._prev = new THREE.Vector3();
    this._speed = 0;
    this._air = false;
    this._corpseT = 0;
    this._statue = false; // held by a finisher (statue())
    this._statueMats = null;
    this._crouch = 0; // 0 standing .. 1 crouched (smoothed)
    this._crouchTarget = 0;
    this._lean = 0; // -1 left .. +1 right (smoothed)
    this._leanTarget = 0;
    this._leanAng = 0; // roll applied this frame (rad)
    this._leanQ = null; // the roll put on the spine bone, undone before the next mixer pass
    this.headY = HITBOX.head.y;
    this.bodyNode = null; // set by the builders: the node squashed when crouching
    this.mixer = null;
    this.actions = null;
    this.clip = null;
    this._owned = [];

    if (opts.model && opts.clone) this._buildRobot(opts.model, opts.clone, opts);
    else this._buildMannequin(opts);
    this._buildGuns();
    scene.add(this.root);

    const L = physics.LAYER?.ACTOR;
    this.head = physics.addCollider({ shape: 'capsule', layer: L, surface: 'flesh', owner: this.owner, part: 'head', radius: HITBOX.head.radius, damageScale: 1 });
    this.body = physics.addCollider({ shape: 'capsule', layer: L, surface: 'flesh', owner: this.owner, part: 'body', radius: HITBOX.body.radius, damageScale: 1 });
    this.colliders = [this.head, this.body];
  }

  _buildRobot(gltf, clone, opts = {}) {
    const model = clone(gltf.scene);
    model.scale.setScalar(ROBOT_SCALE);
    model.rotation.y = Math.PI; // the robot faces +Z; our yaw 0 faces -Z
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false; // skinned bounds don't follow the animation
      const m = o.material.clone();
      if (m.name === 'Main') m.color.setHex(opts.accent ?? ACCENT);
      o.material = m;
      this._owned.push(m);
    });
    this.root.add(model);
    this.bodyNode = model;
    this._fitRobotHead(model);
    this._baseScaleY = model.scale.y;
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      if (clip.name === 'Death' || clip.name === 'Jump') {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions[clip.name] = a;
    }
    this._play('Idle', 1);
  }

  /** Shrink the head and measure it (in the Head bone's frame) for the hitbox. */
  _fitRobotHead(model) {
    const bone = model.getObjectByName('Head');
    if (!bone) return;
    bone.scale.setScalar(HEAD_SCALE); // no clip animates scale, so this holds
    this.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
    bone.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        lo.min(v);
        hi.max(v);
      }
    });
    if (!Number.isFinite(lo.x)) return;
    this._headBone = bone;
    this._headLocal = lo.clone().add(hi).multiplyScalar(0.5);
    // world-space size of the drawn head (the bone frame carries the scales)
    const w = new THREE.Vector3();
    bone.getWorldScale(w);
    const size = hi.clone().sub(lo).multiply(w);
    // radius: mostly the head's height, a little of its depth, so a side view
    // of the dome is covered too without growing far past the top
    this._headR = 0.7 * (size.y / 2) + 0.3 * (size.z / 2);
    this._headHalfW = Math.max(this._headR, size.x / 2); // a little wider than tall
  }

  /**
   * Hitboxes on the drawn robot: the head as a side-to-side capsule around
   * the head bone (so it follows the run bob, crouch and lean), the body as
   * an upright capsule from the hips to just under the head.
   */
  _fitHitboxes() {
    const b = this._headBone;
    if (!b) return false;
    const c = b.localToWorld((this._v2 ??= new THREE.Vector3()).copy(this._headLocal));
    const r = this._headR;
    const half = Math.max(0, this._headHalfW - r);
    const yaw = this.root.rotation.y;
    const rx = Math.cos(yaw) * half, rz = -Math.sin(yaw) * half; // avatar's right axis
    this.head.setSegment(c.x - rx, c.y, c.z - rz, c.x + rx, c.y, c.z + rz, r);
    const p = this.position;
    const top = Math.max(p.y + HITBOX.body.y0 + 0.1, c.y - r - BODY_R);
    // leaning: the chest tilts with the head (only the sideways part of the head's offset)
    const side = this._leanAng ? ((c.x - p.x) * Math.cos(yaw) - (c.z - p.z) * Math.sin(yaw)) * 0.7 : 0;
    this.body.setSegment(p.x, p.y + HITBOX.body.y0, p.z, p.x + Math.cos(yaw) * side, top, p.z - Math.sin(yaw) * side, BODY_R);
    this.headY = c.y - p.y;
    return true;
  }

  _buildMannequin(opts) {
    const body = [];
    const add = (g, x, y, z) => { g.translate(x, y, z); body.push(g); };
    add(new THREE.BoxGeometry(0.46, 0.62, 0.26), 0, 1.07, 0); // torso
    add(new THREE.BoxGeometry(0.17, 0.72, 0.2), -0.12, 0.38, 0); // legs
    add(new THREE.BoxGeometry(0.17, 0.72, 0.2), 0.12, 0.38, 0);
    add(new THREE.BoxGeometry(0.13, 0.56, 0.15), -0.32, 1.06, 0); // arms
    add(new THREE.BoxGeometry(0.13, 0.56, 0.15), 0.32, 1.06, 0);
    add(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), 0, 1.43, 0); // neck
    this.bodyMat = new THREE.MeshStandardMaterial({ color: BODY, roughness: 0.6, metalness: 0.1 });
    const bodyMesh = new THREE.Mesh(mergeGeometries(body), this.bodyMat);
    bodyMesh.castShadow = true;
    for (const g of body) g.dispose();

    // Head and a chest band glow so the target reads at range and in shade.
    const glow = opts.lite ? new THREE.Color(1.0, 0.32, 0.18) : GLOW;
    this.glowMat = new THREE.MeshBasicMaterial({ color: glow, toneMapped: false });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), this.glowMat);
    head.position.y = HITBOX.head.y;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.28), this.glowMat);
    band.position.y = 1.2;

    const fig = new THREE.Group();
    fig.add(bodyMesh, head, band);
    this.root.add(fig);
    this.bodyNode = fig;
    this._baseScaleY = 1;
    this._owned.push(this.bodyMat, this.glowMat);
  }

  _play(name, timeScale) {
    const next = this.actions?.[name];
    if (!next) return;
    next.timeScale = timeScale;
    if (this.clip === name) return;
    const prev = this.actions[this.clip];
    next.reset().play();
    if (prev) next.crossFadeFrom(prev, FADE, false);
    this.clip = name;
  }

  /** Crouched flag from the network: lowers the figure and its hitboxes. */
  setCrouch(on) {
    this._crouchTarget = on ? 1 : 0;
  }

  /** Lean from the network: -1 full left .. +1 full right. */
  setLean(v) {
    this._leanTarget = Math.max(-1, Math.min(1, Number(v) || 0));
  }

  /** The spine bone the lean bends at (the robot's Abdomen), or null. */
  _leanBone() {
    if (this._lb !== undefined) return this._lb;
    let bone = null;
    this.bodyNode?.traverse((o) => { if (!bone && o.isBone && o.name === 'Abdomen') bone = o; });
    this._lb = bone;
    return bone;
  }

  /** Roll that moves the head LEAN_OFFSET sideways, from the spine-to-head height. */
  _leanAngle() {
    if (this._leanFull !== undefined) return this._leanFull;
    const bone = this._leanBone();
    if (!bone || !this._headBone) return (this._leanFull = 0.2); // mannequin: rolls at the feet
    this.root.updateMatrixWorld(true);
    const a = bone.getWorldPosition(new THREE.Vector3());
    const h = this._headBone.localToWorld(new THREE.Vector3().copy(this._headLocal));
    const d = Math.max(0.3, h.y - a.y);
    return (this._leanFull = Math.min(LEAN_MAX_ANGLE, Math.asin(Math.min(0.95, LEAN_OFFSET / d))));
  }

  /**
   * Bend the upper body sideways about the avatar's forward axis (+ = toward
   * its right). Applied on top of the animation; the head hitbox, the gun and
   * the arms follow because they are read from the bones afterwards.
   */
  _applyLean() {
    const ang = this._lean * this._leanAngle();
    this._leanAng = ang;
    const bone = this._leanBone();
    if (!bone) {
      if (this.bodyNode) this.bodyNode.rotation.z = -ang;
      return;
    }
    if (Math.abs(ang) < 1e-4) return;
    const yaw = this.root.rotation.y;
    bone.parent.updateWorldMatrix(true, false);
    const qp = (this._qp ??= new THREE.Quaternion());
    bone.parent.getWorldQuaternion(qp).invert();
    const axis = (this._lax ??= new THREE.Vector3()).set(-Math.sin(yaw), 0, -Math.cos(yaw)).applyQuaternion(qp);
    const q = (this._leanQ ??= new THREE.Quaternion());
    q.setFromAxisAngle(axis, ang);
    bone.quaternion.premultiply(q);
    this._leanOn = true;
  }

  /** Take last frame's roll back off, so the mixer (or nothing) starts from the clean pose. */
  _undoLean() {
    if (!this._leanOn) return;
    this._leanOn = false;
    const bone = this._leanBone();
    if (bone && this._leanQ) bone.quaternion.premultiply(this._leanQ.invert());
  }

  /** Airborne flag from the network / dummy (drives the Jump clip). */
  setAir(air) {
    this._air = !!air;
  }

  /** Advance animation; ground speed is measured from setPose() motion. */
  tick(dt) {
    this._tickShield();
    this._tickKillMark();
    this._tickXray();
    if (dt <= 0 || this._statue) return; // a finisher holds the body as it fell (statue())
    const dx = this.position.x - this._prev.x;
    const dz = this.position.z - this._prev.z;
    this._prev.copy(this.position);
    const inst = Math.hypot(dx, dz) / dt;
    this._speed += (Math.min(inst, 20) - this._speed) * Math.min(1, dt * 10);
    this._crouch += (this._crouchTarget - this._crouch) * Math.min(1, dt * 12);
    this._lean += ((this.alive ? this._leanTarget : 0) - this._lean) * Math.min(1, dt * 12);
    if (Math.abs(this._lean) < 1e-3 && this._leanTarget === 0) this._lean = 0;
    if (this.bodyNode) this.bodyNode.scale.y = this._baseScaleY * (1 + (CROUCH_SQUASH - 1) * this._crouch);
    if (!this.alive) {
      this._corpseT -= dt;
      if (this._corpseT <= 0) this.root.visible = false;
    }
    if (!this.mixer) {
      this._applyLean();
      return this._holdGun(dt);
    }
    const pick = pickClip({ speed: this._speed, air: this._air, alive: this.alive }, this.clip);
    this._play(pick.clip, pick.timeScale);
    this._undoLean();
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    this._applyLean();
    this._holdGun(dt);
    if (this._headBone) {
      this.root.updateMatrixWorld(true);
      this._fitHitboxes();
    }
  }

  /* ---------------------------------------------------------------- gun -- */

  _buildGuns() {
    this.gunRoot = new THREE.Group();
    this.gunRoot.name = 'held-gun';
    // The robot is a cartoon with club-like forearms: a life-size gun vanishes
    // inside its fists, so the held gun is drawn larger to read at a glance.
    this.gunRoot.scale.setScalar(GUN_SCALE);
    this.root.add(this.gunRoot);
    this.guns = {};
    for (const id of GUN_IDS) {
      const g = buildGun(id);
      g.visible = false;
      this.gunRoot.add(g);
      this.guns[id] = g;
    }
    // the knife: held in the right hand only, swung on fire()
    const kn = buildKnife({ shadows: true });
    kn.visible = false;
    kn.scale.setScalar(1.5); // reads at a distance
    this.gunRoot.add(kn);
    this.guns.knife = kn;
    this._slashT = 9; // time since the last swing
    this._slashKind = 'light';
    this._slashSide = 1;
    this.weapon = 'rifle';
    this._shown = 'rifle';
    this.guns.rifle.visible = true;
    this._aimPitch = 0;
    this._pitchTarget = 0;
    this._kick = 0; // 0..1, decays
    this._kickV = 0;
    this._reload = 0; // reload blend 0..1
    this._reloading = false;
    this._reloadT = 0;
    this._swap = 0; // 1 at the bottom of a swap dip
    this._swapDir = 0;
    this._low = 0; // sprint low-carry blend
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }

  /**
   * Their skins: { gun: skinId, knife: knifeSkin } (weapons/skins.js). Guns left
   * out wear their default.
   */
  setSkins(map) {
    if (!this.guns) return;
    const m = map && typeof map === 'object' ? map : {};
    this._skins ??= {};
    for (const id of GUN_IDS) {
      const want = getSkin(id, m[id]).id;
      if (this._skins[id] === want) continue;
      this._skins[id] = want;
      skinGun(this.guns[id], id, want);
    }
    const knife = getSkin('knife', m.knife).id;
    if ((this._skins.knife ?? 'combat') !== knife) {
      this._skins.knife = knife;
      const old = this.guns.knife;
      const kn = buildKnife({ shadows: true, skin: knife });
      kn.visible = old.visible;
      kn.scale.multiplyScalar(1.5); // as _buildGuns: reads at a distance
      kn.position.copy(old.position);
      kn.quaternion.copy(old.quaternion);
      old.parent.add(kn);
      old.removeFromParent(); // (its geometry may be shared: not disposed)
      this.guns.knife = kn;
    }
  }

  /** Which gun they hold. A change plays the swap dip. */
  setWeapon(id) {
    if (!this.guns?.[id] || id === this.weapon) return;
    this.weapon = id;
    this._swapDir = 1; // dip down; the model switches at the bottom
  }

  /** Their look pitch (radians, + up). */
  setAim(pitch) {
    this._pitchTarget = Math.max(-1.2, Math.min(1.2, pitch || 0));
  }

  setReloading(on) {
    if (on && !this._reloading) this._reloadT = 0;
    this._reloading = !!on;
  }

  /** They fired: the gun kicks back and up (harder for heavy guns). */
  fire(kind = 'light') {
    if (this.weapon === 'knife') {
      this._slashT = 0;
      this._slashKind = kind === 'heavy' ? 'heavy' : 'light';
      this._slashSide = -this._slashSide; // forehand, backhand, ...
      return;
    }
    const heavy = this.weapon === 'sniper' || this.weapon === 'prey' ? 1.8 : this.weapon === 'shotgun' ? 1.5 : this.weapon === 'pistol' ? 0.8 : 0.55;
    this._kickV += 9 * heavy;
  }

  /** The knife in the hand: idle forward, a slash sweeps across, a heavy stabs down. */
  _knifeSwing(dt, gr, reach) {
    this._slashT += dt;
    const t = this._slashT;
    gr.position.z = -reach * 0.75;
    gr.position.x += 0.12;
    // held up and out, tip forward and a little up and inward: it reads from the front
    gr.rotation.x += 0.55;
    gr.rotation.y += 0.35;
    gr.rotation.z -= 0.6;
    if (this._slashKind === 'heavy') {
      const up = t < 0.3 ? Math.sin((t / 0.3) * Math.PI * 0.5) : t < 0.45 ? 1 - (t - 0.3) / 0.15 : 0;
      const down = t >= 0.3 && t < 0.8 ? Math.sin(Math.min(1, (t - 0.3) / 0.15) * Math.PI * 0.5) * (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.2) : 0;
      gr.position.y += up * 0.35 - down * 0.12;
      gr.position.z -= down * 0.2;
      gr.rotation.x += up * 1.4 - down * 0.9;
    } else if (t < 0.4) {
      const u = Math.min(1, t / 0.22);
      const sweep = (u * 2 - 1) * this._slashSide; // -1 .. 1 across the body
      const amt = Math.sin(Math.min(1, t / 0.4) * Math.PI);
      gr.position.x -= sweep * 0.28 * amt;
      gr.rotation.y += sweep * 0.9 * amt;
      gr.rotation.z += -this._slashSide * 1.3 * amt;
    }
  }

  /** World position of the muzzle of the gun they hold. */
  muzzleWorld(out) {
    const g = this.guns?.[this._shown];
    if (!g) return out.copy(this.position).setY(this.position.y + 1.3);
    g.updateWorldMatrix(true, false);
    return out.copy(g.userData.muzzle).applyMatrix4(g.matrixWorld);
  }

  _bones() {
    if (this._b !== undefined) return this._b;
    // GLTFLoader sanitises node names ('UpperArm.R' -> 'UpperArmR').
    const find = (n) => this.bodyNode?.getObjectByName(n) ?? this.bodyNode?.getObjectByName(n.replace(/\./g, '')) ?? null;
    const b = {
      torso: find('Torso'),
      R: { up: find('UpperArm.R'), lo: find('LowerArm.R'), hand: find('Palm2.R') },
      L: { up: find('UpperArm.L'), lo: find('LowerArm.L'), hand: find('Palm2.L') },
    };
    this._b = b.R.up && b.R.lo && b.R.hand && b.L.up && b.L.lo && b.L.hand ? b : null;
    return this._b;
  }

  /** Pose the gun in avatar space, then reach both hands to it. */
  _holdGun(dt) {
    const gr = this.gunRoot;
    if (!gr) return;
    gr.visible = this.alive;
    if (!this.alive) return;

    // ---- springs and blends ----
    this._aimPitch += (this._pitchTarget - this._aimPitch) * Math.min(1, dt * 14);
    // kick: critically-damped-ish spring driven by fire()
    this._kickV += (-this._kick * 220 - this._kickV * 24) * dt;
    this._kick = Math.max(-0.3, Math.min(1.6, this._kick + this._kickV * dt));
    const running = this._speed > 7 && !this._air;
    this._low += ((running ? 1 : 0) - this._low) * Math.min(1, dt * 8);
    this._reload += ((this._reloading ? 1 : 0) - this._reload) * Math.min(1, dt * 9);
    if (this._reloading) this._reloadT += dt;
    if (this._swapDir) {
      this._swap += this._swapDir * dt / 0.18;
      if (this._swap >= 1) {
        this._swap = 1;
        this._swapDir = -1;
        this.guns[this._shown].visible = false;
        this._shown = this.weapon;
        this.guns[this._shown].visible = true;
      } else if (this._swap <= 0) {
        this._swap = 0;
        this._swapDir = 0;
      }
    }

    // ---- gun transform in avatar space (avatar faces -Z, right is +X) ----
    const id = this._shown;
    const pistol = id === 'pistol';
    const k = this._kick, low = this._low, rl = this._reload, sw = this._swap;
    const crouchDrop = this._crouch * (HITBOX.head.y - HITBOX_CROUCH.headY);
    const pitch = this._aimPitch * (1 - low);
    // pivot at the shoulders so aiming up/down swings the gun, not slides it
    const b = this.mixer ? this._bones() : null;
    let shoulderY = 1.36 - crouchDrop, reach = pistol ? 0.42 : 0.3, leanX = Math.sin(this._leanAng) * 1.3;
    if (b) {
      this.root.updateMatrixWorld(true);
      const sR = this.root.worldToLocal(b.R.up.getWorldPosition(this._v[0]));
      shoulderY = sR.y;
      // leaning: the shoulders swing sideways; the gun goes with them
      if (Math.abs(this._leanAng) < 1e-3) this._shoulderX0 = sR.x;
      leanX = sR.x - (this._shoulderX0 ?? sR.x);
      // the robot's arms are short: hold the gun where its hands can reach
      const arm = b.R.up.getWorldPosition(this._v[1]).distanceTo(b.R.lo.getWorldPosition(this._v[2])) +
        b.R.lo.getWorldPosition(this._v[1]).distanceTo(b.R.hand.getWorldPosition(this._v[2]));
      reach = arm * (pistol ? 0.9 : 0.62);
    }
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    gr.position.set(
      0.06 - low * 0.05 + leanX,
      shoulderY - 0.08 + sp * reach - low * 0.12 - sw * 0.3 - rl * 0.04 + k * 0.015,
      -cp * reach + low * 0.06 + k * 0.07
    );
    gr.rotation.set(
      pitch + k * 0.32 - low * 0.75 - sw * 1.0 - rl * 0.3,
      -low * 0.5 + rl * 0.15,
      -rl * 0.65 - this._leanAng,
      'YXZ'
    );
    if (id === 'knife') this._knifeSwing(dt, gr, reach);
    if (!b) return; // mannequin / no rig: gun only
    this.root.updateMatrixWorld(true);

    // ---- hand targets on the gun ----
    const hold = HOLD[id] ?? HOLD.pistol;
    const [tR, tL, , pole] = this._v;
    gr.localToWorld(tR.fromArray(id === 'knife' ? [0, 0, 0] : hold.right));
    if (id === 'knife') {
      // the free hand stays up in front of the chest
      tL.set(-0.2, shoulderY - 0.18, -0.22);
      this.root.localToWorld(tL);
    } else if (rl > 0.02) {
      // support hand goes down to the magazine and back
      const ph = Math.sin(Math.min(1, this._reloadT / 1.6) * Math.PI);
      const m = this._v[2].fromArray(hold.mag);
      m.y -= 0.1 * ph;
      gr.localToWorld(m);
      gr.localToWorld(tL.fromArray(hold.left)).lerp(m, rl);
    } else {
      gr.localToWorld(tL.fromArray(hold.left));
    }

    // ---- two-bone IK per arm; elbows bend down and out ----
    for (const [side, target, out] of [['R', tR, 1], ['L', tL, -1]]) {
      const arm = b[side];
      const s = arm.up.getWorldPosition(this._v[2]);
      const e0 = arm.lo.getWorldPosition(new THREE.Vector3());
      const h0 = arm.hand.getWorldPosition(new THREE.Vector3());
      const a = s.distanceTo(e0), c = e0.distanceTo(h0);
      pole.set(out * 0.8, -1, 0.15).applyQuaternion(this.root.quaternion);
      const e = solveElbow(s, target, a, c, pole);
      aimBone(arm.up, arm.lo, new THREE.Vector3(e.x, e.y, e.z));
      aimBone(arm.lo, arm.hand, target);
    }
  }

  setPose(x, y, z, yaw) {
    this.position.set(x, y, z);
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    if (this._headBone) {
      this.root.updateMatrixWorld(true);
      if (this._fitHitboxes()) return;
    }
    const hb = hitboxAt(this._crouch);
    // mannequin leans from the feet: head and chest top move sideways with it
    const s = Math.sin(this._leanAng), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.headY = hb.headY * Math.cos(this._leanAng);
    const hy = y + this.headY;
    const hx = x + rx * s * hb.headY, hz = z + rz * s * hb.headY;
    this.head.setSegment(hx, hy, hz, hx, hy, hz, HITBOX.head.radius);
    this.body.setSegment(x, y + hb.bodyY0, z, x + rx * s * hb.bodyY1, y + hb.bodyY1, z + rz * s * hb.bodyY1, HITBOX.body.radius);
  }

  /**
   * Spawn protection: for `seconds` the player sits in a glowing shell and
   * bullets pass through (the host ignores hits on them anyway; this keeps
   * the shooter from seeing hit markers that do nothing).
   */
  shield(seconds) {
    if (!this._shieldMesh) {
      const g = new THREE.SphereGeometry(0.95, 20, 14);
      g.scale(1, 1.25, 1);
      this._shieldMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.28, depthWrite: false, toneMapped: false }));
      this._shieldMesh.position.y = 1.0;
      this._shieldMesh.renderOrder = 5;
      this.root.add(this._shieldMesh);
    }
    this.shieldUntil = performance.now() / 1000 + seconds;
    this._shieldMesh.visible = true;
    this._syncColliders();
  }

  /** Tick the shell: pulse it, and drop it when its time is up. */
  _tickShield() {
    if (!this._shieldMesh?.visible) return;
    const left = (this.shieldUntil ?? 0) - performance.now() / 1000;
    if (left <= 0) {
      this._shieldMesh.visible = false;
      this._syncColliders();
      return;
    }
    // pulses, and flickers in its last half second
    this._shieldMesh.material.opacity = left < 0.5 ? (Math.floor(left * 20) % 2 ? 0.3 : 0.08) : 0.2 + 0.08 * Math.sin(left * 12);
  }

  /**
   * Killcam: a red marker over the one who killed you, seen through walls,
   * for `seconds` (your view swings to it meanwhile).
   */
  markKiller(seconds) {
    if (!this._killMark) {
      const g = new THREE.ConeGeometry(0.16, 0.34, 4);
      g.rotateX(Math.PI); // point down at them
      const m = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false });
      this._killMark = new THREE.Mesh(g, m);
      this._killMark.renderOrder = 10;
      this._killMark.frustumCulled = false;
      this.root.add(this._killMark);
      this._owned.push(m);
    }
    this.killMarkUntil = performance.now() / 1000 + seconds;
    this._killMark.visible = true;
  }

  _tickKillMark() {
    const k = this._killMark;
    if (!k?.visible) return;
    const left = (this.killMarkUntil ?? 0) - performance.now() / 1000;
    if (left <= 0 || !this.root.visible) {
      k.visible = false;
      return;
    }
    const t = performance.now() / 1000;
    k.position.y = (this.headY ?? 1.6) + 0.55 + 0.08 * Math.sin(t * 6);
    k.rotation.y = t * 2.5;
  }

  /** PREYSIGHT's cloak: every mesh swapped for the shimmer, put back when it ends. */
  setCloak(on) {
    on = !!on;
    if (on === !!this._cloakMats) return;
    if (on) {
      const m = cloakMat();
      this._cloakMats = [];
      this.root.traverse((o) => {
        if (!o.isMesh || o.userData.noCloak || o === this._shieldMesh || o === this._killMark) return;
        this._cloakMats.push(o, o.material);
        o.material = m;
      });
    } else {
      const m = this._cloakMats;
      for (let i = 0; i < m.length; i += 2) if (m[i].material === CLOAK_MAT) m[i].material = m[i + 1];
      this._cloakMats = null;
    }
  }

  get cloaked() {
    return !!this._cloakMats;
  }

  /**
   * THE HUNT: a red twin of every mesh, drawn through walls, riding the same
   * skeleton; and a red point over the head for the far ones.
   */
  setXray(on) {
    on = !!on;
    if (on === !!this._xray) return;
    if (on) {
      const mat = xrayMat();
      const src = [];
      this.root.traverse((o) => {
        if (o.isMesh && !o.userData.noCloak && o !== this._shieldMesh && o !== this._killMark && o.parent) src.push(o);
      });
      this._xray = src.map((o) => {
        let c;
        if (o.isSkinnedMesh) {
          c = new THREE.SkinnedMesh(o.geometry, mat);
          c.bind(o.skeleton, o.bindMatrix);
          c.bindMode = o.bindMode;
        } else c = new THREE.Mesh(o.geometry, mat);
        c.position.copy(o.position);
        c.quaternion.copy(o.quaternion);
        c.scale.copy(o.scale);
        c.renderOrder = 20;
        c.frustumCulled = false;
        c.userData.noCloak = true;
        o.parent.add(c);
        return c;
      });
      if (!this._huntMark) {
        const g = new THREE.OctahedronGeometry(0.11, 0);
        g.scale(1, 1.6, 1);
        const m = new THREE.MeshBasicMaterial({ color: 0xff1a2a, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false });
        this._huntMark = new THREE.Mesh(g, m);
        this._huntMark.renderOrder = 21;
        this._huntMark.frustumCulled = false;
        this._huntMark.userData.noCloak = true;
        this.root.add(this._huntMark);
        this._owned.push(m);
      }
    } else {
      for (const c of this._xray) c.removeFromParent();
      this._xray = null;
    }
    if (this._huntMark) this._huntMark.visible = on && this.alive;
  }

  _tickXray() {
    if (!this._xray) return;
    const k = this._huntMark;
    for (const c of this._xray) c.visible = this.alive;
    if (k) {
      k.visible = this.alive;
      const t = performance.now() / 1000;
      k.position.y = (this.headY ?? 1.6) + 0.5 + 0.05 * Math.sin(t * 5);
      k.rotation.y = t * 3;
    }
  }

  get shielded() {
    return !!this._shieldMesh?.visible;
  }

  _syncColliders() {
    for (const c of this.colliders) c.enabled = this.alive && !this.noHit && !this.shielded; // a teammate or a fresh spawn: bullets pass through
  }

  setAlive(alive) {
    const was = this.alive;
    this.alive = alive;
    if (!alive && this._shieldMesh) this._shieldMesh.visible = false;
    this._syncColliders();
    if (alive) {
      this.endStatue(false);
      this.root.visible = true;
      if (!was) this._prev.copy(this.position);
    } else if (was && this.mixer) {
      this._corpseT = CORPSE_S; // play the death pose, then hide (tick)
    } else {
      this.root.visible = false;
    }
  }

  /**
   * A finisher (weapons/extras) holds the body where it fell: no animation, no corpse
   * timer, every mesh (held gun too) drawn in `mat` until endStatue().
   */
  statue(mat) {
    if (this._statue) return;
    this._statue = true;
    this.root.visible = true;
    this._statueMats = [];
    if (mat) {
      this.root.traverse((o) => {
        if (!o.isMesh || o === this._shieldMesh) return;
        this._statueMats.push(o, o.material);
        o.material = mat;
      });
    }
  }

  /** End the finisher: its own materials back for the next life; `hide`: the body is gone (shattered). */
  endStatue(hide = true) {
    if (!this._statue) return;
    this._statue = false;
    const m = this._statueMats;
    for (let i = 0; i < m.length; i += 2) m[i].material = m[i + 1];
    this._statueMats = null;
    if (hide && !this.alive) {
      this.root.visible = false;
      this._corpseT = 0;
    }
  }

  /** Hide immediately (menus, between matches) without a death pose. */
  hide() {
    this.endStatue(false);
    this.alive = false;
    this.root.visible = false;
    for (const c of this.colliders) c.enabled = false;
  }

  dispose() {
    this.setXray(false);
    this.setCloak(false);
    this.scene.remove(this.root);
    this.mixer?.stopAllAction();
    if (!this.mixer) this.root.traverse((o) => o.geometry?.dispose());
    for (const m of this._owned) m.dispose();
    for (const c of this.colliders) this.physics.removeCollider(c);
  }
}
