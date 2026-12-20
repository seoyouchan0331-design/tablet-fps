import { Grapple } from './grapple.js';
import { GaleCut } from './gale.js';
import { TwinKit } from './twin.js';
import { ImpactKit } from './impact.js';
import { MaulKit } from './maul.js';
import { BladeKit } from './blade.js';
import { scabbardAt } from './maul-clips.js';
import { GUARD_Y, BLADE_LEN } from './models/maul-model.js';
import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { WeaponMaterials, ENV_OCCLUSION } from './materials.js';
import { Viewmodel } from './viewmodel.js';
import { ProjectileSim } from './ballistics.js';
import { WEAPON_DEFS, buildRecoilPattern, SPREAD_MODS } from './defs.js';
import { buildRifle } from './models/rifle.js';
import { buildSmg } from './models/smg.js';
import { buildPistol } from './models/pistol.js';
import { lowpoly } from './models/lowpoly.js';
import { clamp, clamp01, lerp, damp, DEG } from './mathx.js';
import { Loadout } from './loadout.js';
import { HAND_DETAIL } from './hands.js';
import { pelletOffsets } from './pellets.js';
import { getSkin, modelOf } from './skins.js';
import { PreyKit } from './prey.js';
import { loadSkinPack, skinReady, skinExtras } from './skinpacks.js';
import { shotStyle } from '../fx/skinfx.js';

/** The ultimate: full after `cost` damage dealt, or slowly by itself (per second). */
export const ULT = { cost: 600, passive: 1 / 150 };

const WEAPON_IDS = ['rifle', 'smg', 'shotgun', 'sniper', 'prey', 'lmg', 'kick', 'rail', 'beam', 'star', 'twin', 'fist', 'bow', 'rocket', 'maul', 'blade', 'pistol', 'hook'];

/**
 * WEAPONS — weapon meshes, the first-person viewmodel rig, ADS, recoil, sway,
 * bob, reload/inspect animation and projectile ballistics.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT LIVES HERE
 *   geometry.js   hard-surface kit: chamfered boxes, lathes, extrusions,
 *                 Picatinny rail, M-LOK, knurling, screws, and the Assembly
 *                 that merges everything down to a handful of draw calls.
 *   parts.js      real firearm components built from published dimensions:
 *                 receivers, barrels, muzzle devices, handguards, stocks,
 *                 grips, magazines, optics, iron sights, triggers.
 *   models/*.js   the three weapons assembled from those parts.
 *   hands.js      gloved hands + sleeved arms, two-bone IK from the hand.
 *   viewmodel.js  the animation stack (sway/bob/lag/recoil/ADS/clips).
 *   clips.js      keyframed reload / inspect / draw timelines.
 *   ballistics.js travelling projectiles with gravity and drag.
 *   defs.js       every tuning number, plus the deterministic recoil patterns.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * PUBLIC API — `const wp = ctx.get('weapons')`
 * ────────────────────────────────────────────────────────────────────────────
 *   wp.current            { id, label, class, mode, magSize, ... } (the def)
 *   wp.ammo               { mag, chambered, reserve, magSize, total, empty }
 *   wp.fireMode           'auto' | 'burst' | 'semi'
 *   wp.spreadDegrees      live cone half-angle — drive the crosshair gap with it
 *   wp.adsProgress        0..1
 *   wp.reloading / wp.firing / wp.switching / wp.inspecting
 *   wp.weaponIds          ['rifle','smg','pistol']
 *   wp.setWeapon(id)      draw/holster animated swap
 *   wp.nextWeapon()
 *   wp.cycleFireMode()
 *   wp.reload()           no-op if full or empty of reserve
 *   wp.inspect()
 *   wp.tryFire()          honours fire mode + rpm; returns true if a shot left
 *   wp.viewmodel          the rig (fx/ui may read muzzle/eject transforms)
 *   wp.muzzleWorld(v3)    world-space muzzle, for anything that needs it
 *   wp.debugPose(kind)    'idle' | 'ads' | 'fire'  (the capture harness)
 *   wp.stats              { tris, drawCalls, live, fired }
 *
 * EVENTS EMITTED  (all canonical, see ARCHITECTURE.md)
 *   weapon:fire    { weapon, origin, dir, seed }
 *   weapon:shell   { position, velocity }
 *   weapon:reload  { weapon, phase: 'start'|'magout'|'magin'|'slap'|'grab'|'charge'|'boltrelease'|'end' }
 *   weapon:cycle   { weapon }  bolt worked after a shot (bolt-action)
 *   bullet:tracer  { from, to, speed }
 * `bullet:impact` comes from physics, because physics owns penetration.
 * Anything else (ammo counts, fire mode, the current weapon) is a getter on
 * this object rather than an event, so no new event types are introduced.
 */
export class WeaponSystem {
  static id = 'weapons';
  static deps = ['materials', 'physics'];

  constructor() {
    this.viewmodel = null;
    /** true while the knife is out (melee.js): the gun takes no input */
    this.holstered = false;
    this.sim = null;
    this.states = new Map();
    this.activeId = 'rifle';
    this.loadout = new Loadout();
    this.debugMode = null;

    this._fireTimer = 0;
    this._burstLeft = 0;
    this._burstCooldown = 0;
    this._semiLatch = false;
    this._spread = 0;
    this._shotIndex = 0;
    this._sinceShot = 10;
    this._switchTimer = 0;
    this._switchTo = null;
    this._reloadPhase = null;
    /** railgun: 0..1 while the trigger is held, the value the last shot left with */
    this._charge = 0;
    this._chargeShot = 1;

    this._muzzle = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._aim = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._firePayload = { weapon: null, origin: new THREE.Vector3(), dir: new THREE.Vector3(), seed: 0 };
    this._reloadPayload = { weapon: null, phase: 'start' };
    // `weapon:shell` carries the canonical { position, velocity } plus the real
    // case dimensions and a spin, so fx can size and tumble the brass instead of
    // guessing: a 9x19 case is less than half the length of a 5.56x45 one.
    this._shellPayload = {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      weapon: null,
      caseLen: 0.0446,
      caseRadius: 0.00495,
      spin: 0,
    };
    this._pendingShots = 0;
    this._shotNo = 0; // numbers each trigger pull: its rounds' hits are claimed under it
    this._pendingFirst = false;

    // Deferred shell ejections (a case leaves the port a few ms after the shot).
    this._shellQueue = [];
    for (let i = 0; i < 8; i++) {
      this._shellQueue.push({ t: -1, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    }
    this._droppedMags = [];
    this._state = {
      ads: false,
      sprint: false,
      lowReady: false,
      speed: 0,
      crouch: false,
      airborne: false,
      trigger: false,
      empty: false,
    };
    // Preallocated HUD snapshot handed to `ui` (see getHudState).
    this._hudState = {
      name: '', mode: 'auto', ammo: 0, reserve: 0, magSize: 0,
      reloading: false, reloadProgress: 0, ads: false, spread: 0, firing: false,
    };
  }

  /* ====================================================================== */
  /*  init                                                                  */
  /* ====================================================================== */

  async init(ctx) {
    this.ctx = ctx;
    // Every device gets the simple hand: segmented fingers with joints and no
    // armoured knuckle caps (the hand the knife was first held in).
    HAND_DETAIL.simple = true;
    this.rng = ctx.rng.fork();
    this.mats = new WeaponMaterials(ctx);
    this.sim = new ProjectileSim(ctx);
    this.viewmodel = new Viewmodel(ctx, this.mats);
    // three only honours `material.envMapIntensity` when the material carries its
    // OWN `envMap`; for a material lit by `scene.environment` the renderer
    // overwrites that uniform with `scene.environmentIntensity` every frame
    // (WebGLRenderer.setProgram, the isMeshStandardMaterial branch). The
    // viewmodel is drawn from its own scene, so ENV_OCCLUSION — how much of the
    // sky a shouldered weapon actually sees, see materials.js — has to be
    // expressed there or it is silently a no-op.
    if (!ctx.config.q?.lite) ctx.viewScene.environmentIntensity = ENV_OCCLUSION;
    this.viewmodel.onClipEvent = (name, clip) => this._onClipEvent(name, clip);

    const t0 = performance.now();
    const builders = { rifle: buildRifle, smg: buildSmg, pistol: buildPistol };
    let tris = 0;
    for (const id of WEAPON_IDS) {
      const def = { ...WEAPON_DEFS[id] };
      def.cycleTime = 60 / def.rpm;
      // the shortest real gap between two rounds, for the host's fire-rate check:
      // a burst, a fanned hammer or a fan of stars fires faster than the rpm
      def.minInterval = Math.min(def.cycleTime, def.burstRpm ? 60 / def.burstRpm : Infinity, def.fan?.interval ?? Infinity, def.altFan ? 0 : Infinity);
      // Tablet build: low-poly guns with the same rig contract (see lowpoly.js).
      // Shotgun and sniper only exist as low-poly models.
      // A skinned gun is always the low-poly one (skins recolour its slots).
      const skin = this._skinOf(id);
      const model = ctx.config.q?.lite || !builders[id] || skin !== 'default' ? lowpoly(id, modelOf(id, skin)) : builders[id]();
      model.reticle = getSkin(id, skin).reticle ?? null;
      this._fetchSkin(id, skin); // its own model, when it has one, swaps in once downloaded
      const ex = skinExtras(id, skin);
      if (ex?.sound) ctx.peek('audio')?.addSounds?.(ex.sound);
      const entry = this.viewmodel.addWeapon(model, def);
      tris += entry.tris;
      this.states.set(id, {
        def,
        pattern: buildRecoilPattern(def, Rng),
        mag: def.magSize - (def.noChamber ? 1 : 0),
        chambered: true,
        reserve: def.reserve,
        mode: def.modes[0],
        modeIndex: 0,
      });
    }
    for (const id of WEAPON_IDS) this.mats.paint?.(id, this._skinOf(id));
    this._builders = builders;
    this.viewmodel.setActive(this.activeId);
    this.viewmodel.play('draw');

    // Player hooks (all optional: the viewmodel works standalone).
    this.player = ctx.peek('player');
    this.fx = ctx.peek('fx');
    this.physics = ctx.peek('physics');
    this._off = [];
    this._off.push(
      ctx.events.on('player:land', (e) => this.viewmodel.land(Math.abs(e?.velocity ?? 3)))
    );
    this._off.push(ctx.events.on('player:jump', () => this.viewmodel.jump()));
    this._off.push(ctx.events.on('loadout:set', (e) => this.setLoadout(e?.primary)));
    // a ramping beam counts its own hits on a body (the round is gone in the same step it is fired)
    this._ramp = 0;
    this._off.push(ctx.events.on('bullet:impact', (e) => {
      if (e?.actor && !e.exit && this.current?.ramp && this._sinceShot < 0.1 && e.actor !== this.player) this._sinceRampHit = 0;
    }));
    this.grapple = new Grapple(ctx, this.physics);
    this.gale = new GaleCut(ctx);
    this.twin = new TwinKit(ctx);
    this.impact = new ImpactKit(ctx);
    this.maul = new MaulKit(ctx);
    this.blade = new BladeKit(ctx);
    this.prey = new PreyKit(ctx);
    // the hammer's hand moves: throw, catch, spin (clips in maul-clips.js)
    this._off.push(
      ctx.events.on('maul:windup', () => this.activeId === 'maul' && this.viewmodel.play('throw')),
      ctx.events.on('maul:cock', () => this.activeId === 'maul' && this.viewmodel.play('cock')),
      ctx.events.on('maul:release', (e) => this.activeId === 'maul' && this.viewmodel.play(e?.held ? 'releaseHeld' : 'release')),
      ctx.events.on('maul:catch', () => this.activeId === 'maul' && !this.switching && this.viewmodel.play('catch')),
      // THUNDERFALL: up to the sky, cocked for the dive, driven down on landing
      ctx.events.on('maul:ult', () => this.activeId === 'maul' && this.viewmodel.play('ultRaise')),
      ctx.events.on('maul:dive', (e) => e?.ult && this.activeId === 'maul' && this.viewmodel.play('ultDive')),
      ctx.events.on('maul:quake', () => this.activeId === 'maul' && this.viewmodel.play('slam')),
      // the ultimate fills from the damage I deal (my own claims, not the host's echo)
      ctx.events.on('damage:dealt', (e) => {
        if (!e || e.confirmed || e.from || !(e.amount > 0)) return;
        const pl = ctx.peek('player');
        if (e.target === pl || e.target === 'player' || e.target?.isPlayer) return;
        this.ult = Math.min(1, this.ult + e.amount / ULT.cost);
      }),
    );
    this.ult = 0; // 0..1: the skill weapons' ultimate (G / ULT) is ready at 1
    this._grappleCfg = WEAPON_DEFS.hook.grapple;
    this._hand = new THREE.Vector3();

    this.stats = { tris, drawCalls: 0, live: 0, fired: 0 };
    console.info(
      `[weapons] ${this.states.size} weapons · ${(tris / 1000).toFixed(1)}k tris viewmodel · ` +
        `built in ${(performance.now() - t0).toFixed(0)}ms`
    );
  }

  /* ====================================================================== */
  /*  public getters                                                        */
  /* ====================================================================== */

  get state() {
    return this.states.get(this.activeId);
  }

  get current() {
    return this.state?.def ?? null;
  }

  /** Player speed factor for the gun in hand: its weight, and a railgun slows the shooter while it charges. */
  get moveScale() {
    const def = this.current;
    if (!def || this.holstered) return 1;
    return (def.moveScale ?? 1) * (1 - 0.25 * this._charge) * (def.maul ? this.maul.moveScale : 1);
  }

  /** The kit that has the buttons for the weapon in hand (VOLTMAUL, KAGEBLADE), if any. */
  get kit() {
    const def = this.current;
    if (def?.prey && !this.holstered) return this.prey; // PREYSIGHT: a gun with skill buttons
    if (!def?.kit || this.holstered) return null;
    return def.maul ? this.maul : def.blade ? this.blade : null;
  }

  /** My guard is up (a parry, a spinning hammer): the host blocks what comes from ahead. */
  guardActive() {
    if (this.holstered) return false;
    if (this.activeId === 'maul') return this.maul.guarding;
    if (this.activeId === 'blade') return this.blade.guarding;
    return false;
  }

  /** The host blocked a hit on my guard. */
  onParried(from) {
    if (this.activeId === 'blade') this.blade.onParried(from);
    this.ctx.events.emit('guard:block', { from, weapon: this.activeId });
  }

  /** 0..1 railgun charge (0 for every other gun). */
  get charge() {
    return this._charge;
  }

  get weaponIds() {
    return [...this.states.keys()];
  }

  get ammo() {
    const s = this.state;
    if (!s) return { mag: 0, chambered: false, reserve: 0, magSize: 0, total: 0, empty: true };
    const mag = s.mag;
    const ch = s.chambered ? 1 : 0;
    return {
      mag: mag + ch,
      inMag: mag,
      chambered: s.chambered,
      reserve: s.reserve,
      magSize: s.def.magSize,
      total: mag + ch + s.reserve,
      empty: mag + ch === 0,
    };
  }

  get fireMode() {
    return this.state?.mode ?? 'semi';
  }

  get adsProgress() {
    return this.viewmodel?.adsT ?? 0;
  }

  get reloading() {
    const n = this.viewmodel?.clipName;
    return n === 'reloadTac' || n === 'reloadEmpty';
  }

  get inspecting() {
    return this.viewmodel?.clipName === 'inspect';
  }

  /** DASH is a GALE CUT now: the stars are in hand (not the knife, not mid-swap). */
  galeReady() {
    return !!this.state?.def?.gale && !this.holstered && !this.switching;
  }

  /** DASH is a BLINK now: the twin pistols are in hand. */
  twinReady() {
    return !!this.state?.def?.blink && !this.holstered && !this.switching;
  }

  /** DASH is a SEISMIC SLAM now: the gauntlet is on. */
  fistReady() {
    return !!this.state?.def?.fist && !this.holstered && !this.switching;
  }

  get switching() {
    return this._switchTo !== null;
  }

  get firing() {
    return this._sinceShot < 0.12;
  }

  /** Current spread cone half-angle in degrees — the crosshair should use this. */
  get spreadDegrees() {
    return this._spread;
  }

  muzzleWorld(out) {
    return this.viewmodel.muzzleWorld(out ?? this._tmp);
  }

  /**
   * HUD adapter polled by `ui` every lateUpdate. Shape is fixed by the contract
   * documented at the top of src/ui/index.js; the object is preallocated and
   * mutated in place because `ui` reads it once per frame and never keeps it.
   */
  getHudState() {
    const h = this._hudState;
    const s = this.state;
    if (!s) return h;
    const a = this.ammo;
    const vm = this.viewmodel;
    h.name = this.holstered ? 'KNIFE' : s.def.label ?? s.def.id;
    h.mode = s.mode;
    // `a.mag` counts the chambered round, so a topped-off rifle is 31. The HUD
    // draws one pip per round against magSize, so clamp the *display* to the
    // magazine capacity rather than overflowing the pip strip.
    h.ammo = Math.min(a.mag, a.magSize);
    h.reserve = a.reserve;
    h.ammoRegen = (!!s.def.regen || !!s.def.kit) && !this.holstered; // no reserve, no reload: rounds come back by themselves
    h.noReserve = !!s.def.endless && !this.holstered; // endless spare rounds: no reserve count
    h.magSize = a.magSize;
    h.reloading = this.reloading;
    // 0..1 through the active reload clip; the bar is meaningless otherwise.
    h.reloadProgress = h.reloading && vm?.clip?.duration
      ? Math.min(1, vm.clipT / vm.clip.duration)
      : 0;
    h.ads = (vm?.adsT ?? 0) > 0.5;
    // `ui` maps this to reticle bloom as 4 + spread * 40 px, so hand it a
    // normalised 0..1 rather than raw degrees.
    h.spread = Math.min(1, Math.max(0, this._spread / 6));
    h.firing = this.firing;
    return h;
  }

  /* ====================================================================== */
  /*  weapon management                                                     */
  /* ====================================================================== */

  /** The skin a gun wears (settings.weaponSkins), 'default' when none or unknown. */
  _skinOf(id) {
    return getSkin(id, this.ctx.settings?.weaponSkins?.[id]).id;
  }

  /**
   * Put a skin on a gun now (the inventory calls this). On a PC a gun leaving or
   * taking its default look changes model: detailed by default, low-poly skinned.
   * A skin with its own model (skins.js modelOf) swaps the gun's geometry too.
   */
  setSkin(id, skinId) {
    const entry = this.viewmodel?.weapons.get(id);
    if (!entry) return;
    const skin = getSkin(id, skinId).id;
    this._fetchSkin(id, skin);
    // its kill sounds, ready for the first kill (weapons/extras)
    const ex = skinExtras(id, skin);
    if (ex?.sound) this.ctx.peek('audio')?.addSounds?.(ex.sound);
    const key = modelOf(id, skin);
    const lowNow = entry.model.accent !== undefined;
    const wantLow = this.ctx.config.q?.lite || !this._builders?.[id] || skin !== 'default';
    if (lowNow !== wantLow || (wantLow && (entry.model.modelKey ?? id) !== key)) {
      const model = wantLow ? lowpoly(id, key) : this._builders[id]();
      this.viewmodel.replaceWeapon(model, entry.def);
    }
    const now = this.viewmodel.weapons.get(id);
    if (now) now.model.reticle = getSkin(id, skin).reticle ?? null;
    this.mats.paint?.(id, skin);
  }

  /** The effects of the skin a gun wears (skins.js `fx`), as fx/skinfx.js takes them; null for the standard look. */
  _shotFx(id) {
    return shotStyle(getSkin(id, this.ctx.settings?.weaponSkins?.[id]).fx);
  }

  /** Download a skin's pack (skinpacks.js) and put it on once it is here, if the gun still wears that skin. */
  _fetchSkin(id, skin) {
    if (skinReady(id, skin)) return;
    loadSkinPack(id, skin).then((ok) => {
      if (ok && this._skinOf(id) === skin) this.setSkin(id, skin);
    });
  }

  setWeapon(id) {
    if (!this.states.has(id) || id === this.activeId || this._switchTo) return false;
    this._switchTo = id;
    this._switchTimer = this.viewmodel.play('holster');
    return true;
  }

  /** KAGEBLADE's blade body mesh in the viewmodel (its space: blade along +y from the guard). */
  _bladeBody() {
    const w = this.viewmodel?.active;
    if (!w || this.activeId !== 'blade') return null;
    if (this._bodyOf === w) return this._body;
    let body = null;
    w.group?.traverse((o) => {
      if (body || !o.isMesh || !o.geometry) return;
      o.geometry.computeBoundingBox?.();
      const bb = o.geometry.boundingBox;
      if (bb && bb.max.y - bb.min.y > 0.5) body = o;
    });
    this._bodyOf = w;
    this._body = body;
    return body;
  }

  /** KAGEBLADE: the blade's base (at the guard) and tip in view-scene space; false when not in hand. */
  bladeEdge(base, tip) {
    const body = this._bladeBody();
    if (!body || this.holstered) return false;
    body.updateWorldMatrix(true, false);
    base.set(0, GUARD_Y + 0.02, 0).applyMatrix4(body.matrixWorld);
    tip.set(0, GUARD_Y + BLADE_LEN + 0.05, 0.045).applyMatrix4(body.matrixWorld);
    return true;
  }

  /** KAGEBLADE's scabbard: only out for the inspect and the MUEIKEN catch (maul-clips.js scabbardAt). */
  _scabbard() {
    const vm = this.viewmodel;
    const s = this.activeId === 'blade' && vm ? scabbardAt(vm.clipName, vm.clipT ?? 0) : -1;
    if (s < 0) {
      if (this._sheath) this._sheath.visible = false;
      return;
    }
    const w = vm.active;
    if (!this._sheath || this._sheathOn !== w) {
      const body = this._bladeBody();
      if (!body) return;
      if (!this._sheath) {
        const L = BLADE_LEN + 0.06;
        const g = new THREE.BoxGeometry(0.03, L, 0.05);
        g.translate(0, L / 2, 0.012);
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x14080b, roughness: 0.45, metalness: 0.2 }));
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.02, 0.054), new THREE.MeshStandardMaterial({ color: 0xc0202e, roughness: 0.4 }));
        band.position.set(0, 0.03, 0.012);
        m.add(band);
        m.renderOrder = 2;
        this._sheath = m;
      }
      body.add(this._sheath);
      this._sheathOn = w;
    }
    this._sheath.visible = true;
    this._sheath.position.set(0, GUARD_Y + 0.01 + s * (BLADE_LEN + 0.12), 0);
  }

  /**
   * Full magazines and reserves for every weapon (a respawn, a duel round).
   * The ultimate gauge is kept across deaths and rounds: only a new match
   * (`newMatch`) empties it.
   */
  refillAll(newMatch = false) {
    if (newMatch) this.ult = 0;
    this.grapple?.reset();
    this.maul?.refill();
    this.blade?.refill();
    this.prey?.refill();
    for (const st of this.states.values()) {
      st.mag = st.def.magSize - (st.def.noChamber ? 1 : 0);
      st.chambered = true;
      st.reserve = st.def.reserve;
    }
  }

  /** Pick the match loadout; the primary is drawn immediately. */
  setLoadout(primary = 'rifle', secondary = this.secondaryPick ?? 'pistol') {
    this.loadout = new Loadout(primary, secondary);
    this.setWeaponImmediate(this.loadout.primary);
    return this.loadout;
  }

  nextWeapon() {
    const ids = this.weaponIds;
    const i = ids.indexOf(this.activeId);
    return this.setWeapon(ids[(i + 1) % ids.length]);
  }

  cycleFireMode() {
    const s = this.state;
    if (!s || s.def.modes.length < 2) return s?.mode;
    s.modeIndex = (s.modeIndex + 1) % s.def.modes.length;
    s.mode = s.def.modes[s.modeIndex];
    this._burstLeft = 0;
    return s.mode;
  }

  reload() {
    const s = this.state;
    if (!s || this.reloading || this.switching) return false;
    if (s.def.regen) return false; // rounds come back by themselves: nothing to load
    if (s.mag >= s.def.magSize - (s.def.noChamber && s.chambered ? 1 : 0) || s.reserve <= 0) return false;
    if (s.def.pump) {
      // a tube: shells go in one at a time ('magin' each), chained in _onClipEvent
      this.viewmodel.stopClip();
      this._boltIn = 0;
      this.viewmodel.play('reloadTac');
      return true;
    }
    this.viewmodel.stopClip();
    const empty = s.mag === 0 && !s.chambered;
    this.viewmodel.play(empty ? 'reloadEmpty' : 'reloadTac');
    this._pendingReloadEmpty = empty;
    return true;
  }

  inspect() {
    if (this.reloading || this.switching || this.inspecting) return false;
    this.viewmodel.play('inspect');
    return true;
  }

  /* ====================================================================== */
  /*  firing                                                                */
  /* ====================================================================== */

  canFire() {
    const s = this.state;
    if (!s) return false;
    if (this.reloading || this.switching) return false;
    if (this._fireTimer > 0) return false;
    return s.chambered;
  }

  /** One round leaves the barrel. Returns false if the trigger clicked dry. */
  tryFire() {
    const s = this.state;
    if (!s) return false;
    // a pump gun fires out of a shell reload at once: the shells already in stay in
    if (this.reloading && s.def.pump && s.chambered && this._fireTimer <= 0 && !this.switching) this.viewmodel.stopClip();
    if (this.reloading || this.switching || this._fireTimer > 0) return false;
    // the gauntlet can't blast while a punch winds up or flies
    if (s.def.fist && (this.impact.charging || this.impact.punching)) return false;
    if (!s.chambered) {
      // Dry: lock the bolt back and let the player know by feel.
      this.viewmodel.boltHold = 1;
      this._fireTimer = 0.25;
      return false;
    }
    if (this.inspecting) this.viewmodel.stopClip();

    const def = s.def;
    const first = this._sinceShot > 0.35;
    // the twin pistols take turns: right, left, right...
    if (def.dual) this.viewmodel.twinSide = this._twinFlip = (this._twinFlip ?? 0) ^ 1;
    // ---- feed the next round ----
    s.chambered = false;
    if (s.mag > 0) {
      s.mag--;
      s.chambered = true;
    } else {
      this.viewmodel.boltHold = 1;
    }

    // ---- deterministic recoil pattern ----
    const idx = Math.min(this._shotIndex, def.recoil.patternLength - 1);
    const pitch = s.pattern[idx * 2];
    const yaw = s.pattern[idx * 2 + 1];
    this._shotIndex++;

    // ---- aim: camera forward + a spread cone ----
    const cam = this.ctx.camera;
    cam.updateMatrixWorld();
    this._camDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    this._dir.copy(this._camDir);
    // a fanned throw: this round turned left or right of the crosshair
    if (this._yawOff) {
      this._right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      this._dir.addScaledVector(this._right, Math.tan(this._yawOff)).normalize();
    }
    // the railgun's charge, or a ramping beam's heat: both scale the damage between damageMin and damage
    const charged = def.chargeTime ? this._charge : def.ramp ? this._ramp : 1;
    this._chargeShot = charged;
    const spreadRad = (this._spread + (this._fanShot ? def.fan.spread : 0)) * DEG * (def.chargeTime ? 1 - 0.9 * charged : 1);
    if (spreadRad > 1e-5) {
      const d = this.rng.disc(this._disc ?? (this._disc = { x: 0, y: 0 }));
      this._right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      this._up.set(0, 1, 0).applyQuaternion(cam.quaternion);
      this._dir
        .addScaledVector(this._right, Math.tan(spreadRad) * d.x)
        .addScaledVector(this._up, Math.tan(spreadRad) * d.y)
        .normalize();
    }

    // ---- projectile(s) ----
    // The round flies from the EYE along the crosshair, as in any modern
    // shooter: from the muzzle (below and right of the eye) it ran parallel
    // to the aim line and passed ~10 cm under a head you were aiming at. The
    // tracer still starts at the muzzle so it looks like it leaves the gun.
    this.viewmodel.muzzleWorld(this._muzzle);
    cam.getWorldPosition(this._eye);
    const seed = this.rng.u32();
    const round = {
      origin: this._eye,
      tracerFrom: this._muzzle,
      dir: this._dir,
      speed: def.chargeSpeed ? lerp(def.chargeSpeed[0], def.chargeSpeed[1], charged) : def.muzzleVelocity,
      damage: (def.damageMin != null ? def.damageMin + (def.damage - def.damageMin) * charged : def.damage) * (this._fanShot ? def.fan.damage : 1),
      penetration: def.penetration * (def.chargeTime ? 0.3 + 0.7 * charged : 1),
      dragK: def.dragK,
      dropoff: def.dropoff,
      maxRange: def.maxRange,
      weapon: def,
      tracer: !def.projectile && this.stats.fired % def.tracerEvery === 0,
      skinFx: this._shotFx(def.id),
      gravity: def.gravity ?? 1,
      shot: ++this._shotNo,
      // a drawn projectile leaves the gun on screen, then rides the real path
      visFrom: def.projectile ? this._handWorld(this._visFrom ?? (this._visFrom = new THREE.Vector3())) : null,
    };
    if (def.pellets > 1) {
      // Shotgun: the aimed direction is the centre of a pellet cone.
      const cone = Math.tan(lerp(def.pelletSpread, def.pelletSpreadAds, this.adsProgress) * DEG);
      this._right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      this._up.set(0, 1, 0).applyQuaternion(cam.quaternion);
      this._aim.copy(this._dir);
      const offs = pelletOffsets(def.pellets, this.rng);
      for (let i = 0; i < offs.length; i++) {
        this._dir
          .copy(this._aim)
          .addScaledVector(this._right, cone * offs[i].x)
          .addScaledVector(this._up, cone * offs[i].y)
          .normalize();
        round.tracer = i % 3 === 0;
        this.sim.spawn(round);
      }
      this._dir.copy(this._aim);
    } else if (def.bomb) {
      // a bomb leaves a little ahead of the eye and is the grenades system's from there
      const from = (this._bombFrom ??= new THREE.Vector3()).copy(this._eye).addScaledVector(this._dir, 0.7);
      from.y -= 0.12;
      this.ctx.peek('grenades')?.lob(from, this._dir);
    } else {
      if (def.prey) round.damage = this.prey.shotDamage(round.damage); // out of the cloak: the ambush
      this.sim.spawn(round);
      if (def.prey) this.prey.shot();
    }

    if (def.blast) this._blast(def);

    // ---- feedback ----
    this.viewmodel.addRecoil(pitch, yaw, first);
    const p = this.player;
    if (p?.addRecoil) {
      // The camera climb is the learnable part; the viewmodel kick is the feel.
      p.addRecoil(pitch, yaw, def.recoil.roll * 0.35, def.recoil.punch, def.recoil.weight ?? 1);
      if (def.shake) p.addTrauma?.(def.shake); // heavy guns jolt the whole view
    }
    this._spread = Math.min(def.spreadMax, this._spread + def.spreadPerShot);
    this._fireTimer = 60 / def.rpm;
    // Bolt action: the hand works the bolt after the kick, and the next shot
    // waits for it (the round is fed now; the cycle is what it looks like).
    const cycle = (def.boltAction || def.pump) && s.chambered ? this.viewmodel.active?.clips?.cycle : null;
    if (cycle) {
      this._boltIn = def.boltDelay ?? 0.12;
      this._fireTimer = Math.max(this._fireTimer, this._boltIn + cycle.duration);
    }
    this._sinceShot = 0;
    this.stats.fired++;
    // thrown stars: the hand flicks one out (a fanned throw plays its own sweep)
    if (def.thrown && !this._yawOff && this.viewmodel.clipName !== 'throw') this.viewmodel.play('throw');
    if (def.fist) this.viewmodel.play('blast');
    if (def.bow) this.viewmodel.bowLoose?.(charged);
    this._pendingShots++;
    this._pendingFirst = this._pendingFirst || first;
    this._fireSeed = seed;

    // Shell leaves the port shortly after the shot, once the bolt is back.
    if (!def.revolver && !def.noShells) this._queueShell(Math.min(0.05, this._fireTimer * 0.45));
    return true;
  }

  /**
   * Kick shotgun: push the shooter opposite the aim. The push adds to the
   * velocity they had (a blast mid-air chains with the jump), the part that
   * already points the same way is not stacked past the push itself, and a
   * shot into the floor gets a little extra lift so it reads as a jump.
   */
  _blast(def) {
    const mv = this.player?.movement;
    if (!mv?.launch) return;
    const d = this._aim.lengthSq() > 0 && def.pellets > 1 ? this._aim : this._camDir;
    const k = def.blast;
    const bx = -d.x * k;
    let by = -d.y * k;
    const bz = -d.z * k;
    if (d.y < -0.3) by += def.blastUp * Math.min(1, (-d.y - 0.3) / 0.5);
    const v = mv.velocity;
    // keep what the player already had, but never more than the push along its own direction
    const along = (v.x * bx + v.y * by + v.z * bz) / (k * k);
    const keep = along > 1 ? 1 / along : 1;
    let vx = v.x * keep + bx;
    let vy = (mv.grounded ? Math.max(0, v.y) : v.y) * keep + by;
    let vz = v.z * keep + bz;
    const [hMax, vMax] = def.blastMax ?? [14, 11];
    const h = Math.hypot(vx, vz);
    if (h > hMax) { vx *= hMax / h; vz *= hMax / h; }
    vy = Math.max(-vMax, Math.min(vMax, vy));
    // on the ground a flat or upward shot becomes a hop: ground friction would eat a pure shove at once
    if (mv.grounded && vy < 5) vy = 5;
    mv.launch(vx, vy, vz);
    this.ctx.events.emit('player:blast', { vx, vy, vz });
  }

  /**
   * A ramping beam heats up while it stays on a target: `ramp.time` seconds of
   * hits to full damage, back to the bottom after `ramp.reset` s off target.
   */
  _rampStep(dt, def) {
    this._sinceRampHit = (this._sinceRampHit ?? 10) + dt;
    if (!def.ramp) {
      this._ramp = 0;
      return;
    }
    if (this._sinceRampHit > def.ramp.reset) this._ramp = 0;
    else if (this._sinceShot < 0.1) this._ramp = Math.min(1, this._ramp + dt / def.ramp.time);
  }

  /** The railgun's coils: a low idle glow that climbs with the charge and flares on the shot. */
  _chargeGlow(dt) {
    const m = this.mats?.cache?.get('rail:glow');
    if (!m) return;
    this._railFlash = Math.max(0, (this._railFlash ?? 0) - dt * 4);
    if (this._sinceShot < 0.02 && this.activeId === 'rail') this._railFlash = 1;
    m.emissive.copy(m.color);
    m.emissiveIntensity = 0.5 + 3.2 * this._charge * this._charge + 4 * this._railFlash;
  }

  /** The beam projector's core: dim at rest, bright while it fires, white-hot as it ramps. */
  _beamGlow() {
    const m = this.mats?.cache?.get('beam:glow');
    if (!m) return;
    const on = this.activeId === 'beam' && this._sinceShot < 0.08;
    m.emissive.copy(m.color);
    m.emissiveIntensity = 0.6 + (on ? 1.6 + 3 * this._ramp : 0);
  }

  _queueShell(delay) {
    for (const q of this._shellQueue) {
      if (q.t < 0) {
        q.t = delay;
        return q;
      }
    }
    return null;
  }

  /* ====================================================================== */
  /*  reload / clip callbacks                                               */
  /* ====================================================================== */

  _onClipEvent(name, clipName) {
    const s = this.state;
    const isReload = clipName === 'reloadTac' || clipName === 'reloadEmpty';
    switch (name) {
      case 'start':
        if (isReload) this._emitReload('start');
        break;
      case 'magout':
        if (isReload) this._emitReload('magout');
        break;
      case 'magdrop':
        if (isReload) this._dropMagazine();
        break;
      case 'eject':
        if (isReload) this._ejectCylinder();
        break;
      case 'magin':
        if (isReload && s.def.pump) {
          if (s.mag < s.def.magSize && s.reserve > 0) {
            s.mag++;
            s.reserve--;
          }
          this._emitReload('magin');
        } else if (isReload) {
          this._emitReload('magin');
          this._completeReload(clipName === 'reloadEmpty');
        }
        break;
      case 'pumpback':
      case 'pumpfwd':
        this.ctx.events.emit('weapon:cycle', { weapon: this.current, phase: name });
        break;
      case 'bolt':
        if (clipName === 'cycle') this.ctx.events.emit('weapon:cycle', { weapon: this.current });
        break;
      case 'slap':
      case 'grab':
      case 'charge':
        if (isReload) this._emitReload(name);
        break;
      case 'boltrelease':
        this.viewmodel.boltHold = 0;
        if (isReload) this._emitReload('boltrelease');
        break;
      case 'end':
        if (isReload && s.def.pump) {
          // the next shell, or done: an empty chamber gets a round with a pump
          if (s.mag < s.def.magSize && s.reserve > 0) {
            this.viewmodel.play('reloadTac');
          } else {
            this._emitReload('end');
            if (!s.chambered && s.mag > 0) {
              s.mag--;
              s.chambered = true;
              this.viewmodel.boltHold = 0;
              this._fireTimer = Math.max(this._fireTimer, this.viewmodel.play('cycle'));
            }
          }
          break;
        }
        if (isReload) {
          this._emitReload('end');
          this.viewmodel.boltHold = 0;
        }
        if (clipName === 'holster' && this._switchTo) {
          this.activeId = this._switchTo;
          this._switchTo = null;
          this.viewmodel.setActive(this.activeId);
          this.viewmodel.play('draw');
          this._shotIndex = 0;
          this._spread = 0;
        }
        break;
      default:
        break;
    }
  }

  /**
   * The chambered-round model: a tactical reload keeps the round in the chamber
   * and gives you magSize+1; an empty reload has to feed one out of the fresh
   * magazine, so you end up with exactly magSize.
   */
  _completeReload(empty) {
    const s = this.state;
    if (!s) return;
    // `noChamber`: magSize is every round the gun holds, the chambered one included
    const want = s.def.magSize - s.mag - (s.def.noChamber && s.chambered ? 1 : 0);
    const take = Math.min(want, s.reserve);
    s.reserve -= take;
    s.mag += take;
    if (empty && !s.chambered && s.mag > 0) {
      s.mag--;
      s.chambered = true;
    }
    this._shotIndex = 0;
  }

  /** Break-top revolver: the six empties fly out of the back of the tipped cylinder. */
  _ejectCylinder() {
    const vm = this.viewmodel;
    const shell = vm.active?.shell;
    const p = this._shellPayload;
    for (let i = 0; i < 6; i++) {
      vm.chamberWorld(p.position, i, this._tmp);
      p.velocity.copy(this._tmp).multiplyScalar(1.4 + this.rng.float() * 0.9);
      p.velocity.x += 0.4 + this.rng.signed() * 0.4;
      p.velocity.y += 0.9;
      const pv = this.player?.velocity;
      if (pv) p.velocity.add(pv);
      p.weapon = this.current;
      p.caseLen = shell?.caseLen ?? 0.032;
      p.caseRadius = shell?.rimR ?? 0.006;
      p.spin = 14 + this.rng.float() * 20;
      this.ctx.events.emit('weapon:shell', p);
    }
  }

  _emitReload(phase) {
    this._reloadPayload.weapon = this.current;
    this._reloadPayload.phase = phase;
    this.ctx.events.emit('weapon:reload', this._reloadPayload);
  }

  /** Spawn the discarded magazine as a real rigid body in the world. */
  _dropMagazine() {
    const phys = this.physics ?? (this.physics = this.ctx.peek('physics'));
    const w = this.viewmodel.active;
    if (!w) return;
    const proxy = this._magProxy(w);
    if (!proxy) return;
    const mag = w.parts.magazine;
    mag.updateMatrixWorld();
    proxy.group.position.setFromMatrixPosition(mag.matrixWorld);
    proxy.group.quaternion.setFromRotationMatrix(mag.matrixWorld);
    proxy.group.visible = true;
    // Magazine geometry hangs below its origin, so bias the body centre down.
    const half = w.magLen * 0.45;
    proxy.group.position.y -= half * 0.4;

    const vel = this._tmp.set(0, -0.7, 0);
    const pv = this.player?.velocity;
    if (pv) vel.add(pv);
    vel.x += this.rng.signed() * 0.25;
    vel.z += this.rng.signed() * 0.25;

    if (phys?.spawnDebris) {
      proxy.body = phys.spawnDebris(proxy.group.position, vel, {
        size: Math.max(0.02, w.magLen * 0.28),
        surface: 'rubber',
        mass: 0.38,
        lifetime: 22,
        restitution: 0.18,
        object3D: proxy.group,
      });
      proxy.until = this.ctx.time.elapsed + 22;
    } else {
      proxy.until = this.ctx.time.elapsed + 2;
    }
  }

  /** Two reusable world-space magazine props per weapon. */
  _magProxy(w) {
    if (!this._magPools) this._magPools = new Map();
    let pool = this._magPools.get(w.id);
    if (!pool) {
      pool = [];
      for (let i = 0; i < 2; i++) {
        const group = new THREE.Object3D();
        group.name = `dropped-mag-${w.id}-${i}`;
        group.visible = false;
        // Share the viewmodel's geometry and materials; the world copy needs no
        // resources of its own.
        w.parts.magazine.traverse((o) => {
          if (o.isMesh) {
            const m = new THREE.Mesh(o.geometry, o.material);
            m.position.copy(o.position);
            m.quaternion.copy(o.quaternion);
            m.castShadow = true;
            group.add(m);
          }
        });
        this.ctx.scene.add(group);
        pool.push({ group, body: null, until: 0 });
        this._droppedMags.push(pool[i]);
      }
      this._magPools.set(w.id, pool);
    }
    // Reuse the oldest.
    let best = pool[0];
    for (const p of pool) if (p.until < best.until) best = p;
    if (best.body && this.physics?.removeRigidBody) this.physics.removeRigidBody(best.body);
    best.body = null;
    return best;
  }

  /* ====================================================================== */
  /*  frame                                                                 */
  /* ====================================================================== */

  fixedUpdate(h) {
    this.sim.fixedUpdate(h);
    this.maul?.fixedStep(h);
  }

  update(dt, ctx) {
    const s = this.state;
    if (!s) return;
    const def = s.def;
    const input = ctx.input;
    const player = this.player ?? (this.player = ctx.peek('player'));
    const st = this._state;

    this._sinceShot += dt;
    if (this._fireTimer > 0) this._fireTimer -= dt;
    this._rampStep(dt, def);
    // GALE CUT: the stars out turn DASH into the blade rush
    // the twin pistols turn it into a BLINK
    // the gauntlet into a SEISMIC SLAM
    if (player?.movement) player.movement.dashOverride = def.blink ? this.twin.hook : def.fist ? this.impact.hook : this.gale.hook;
    this.gale.update();
    this.twin.update(dt);
    this.impact.update(dt);
    if (!def.fist && this.impact.charging) this.impact.cancel();
    this.maul.update(dt);
    this.blade.update(dt);
    this.prey.update(dt);
    this._scabbard();
    if (!def.maul && this.maul.spinning) this.maul._stopSpin();
    if (!def.maul && this.maul.pulling) this.maul._stopPull();
    // the hammer in hand is the one "round": thrown, the hand is empty
    if (def.maul) {
      s.chambered = this.maul.inHand;
      const part = this.viewmodel.active?.parts?.maul;
      if (part) part.visible = this.maul.inHand;
      const zapping = !this.maul.inHand && input.fire && !this.holstered && !this.maul._fireHeld && this.maul.state !== 'recall';
      if (zapping && !this.switching && this.viewmodel.clipName !== 'zap') this.viewmodel.play('zap');
      else if (this.maul.spinning && !this.switching && this.viewmodel.clipName !== 'spin') this.viewmodel.play('spin');
      else if (!this.maul.spinning && this.viewmodel.clipName === 'spin') this.viewmodel.stopClip();
    }
    // knuckle rounds come back on their own, one at a time, while not firing
    if (def.regen && !this.reloading && !this.switching) {
      const held = s.mag + (s.chambered ? 1 : 0);
      if (held < def.magSize && this._sinceShot > 0.3) {
        this._regenT = (this._regenT ?? 0) + dt;
        if (this._regenT >= def.regen) {
          this._regenT = 0;
          if (!s.chambered) s.chambered = true;
          else s.mag++;
          s.reserve = def.reserve;
          this.viewmodel.boltHold = 0;
        }
      } else this._regenT = 0;
    }
    if (this._boltIn > 0) {
      this._boltIn -= dt;
      if (this._boltIn <= 0) {
        this._boltIn = 0;
        if (!this.reloading && !this.switching && (def.boltAction || def.pump)) this.viewmodel.play('cycle');
        else this._fireTimer = Math.min(this._fireTimer, 0.1);
      }
    }
    if (this._burstCooldown > 0) this._burstCooldown -= dt;

    // ---- spread recovery -------------------------------------------------
    const rest = this._restSpread(def, player, st);
    this._spread = Math.max(rest, this._spread - def.spreadDecay * dt * (1 + this.adsProgress));
    // A fully raised scope is dead accurate at once: no waiting for the hip
    // spread to bleed off after scoping in.
    if (def.scopeFov && this.adsProgress > 0.9) this._spread = def.spreadAds;
    if (this._sinceShot > 0.6) this._shotIndex = 0;

    // ---- gather state ----------------------------------------------------
    // (not while the orbital laser's sky view has the screen)
    // (nor while the knife is out: melee.js has the buttons then)
    const live = !this.holstered && !input.frozen && input.enabled !== false && this.debugMode === null && !this.ctx.peek('orbital')?.aiming;
    st.ads = live ? input.ads || player?.adsRequested === true : this.debugMode === 'ads';
    // VOLTMAUL / KAGEBLADE: their kits have FIRE, AIM and R
    if (!player?.dead && this.ult < 1) this.ult = Math.min(1, this.ult + dt * ULT.passive);
    if (def.kit) {
      const kit = def.maul ? this.maul : this.blade;
      kit.control(dt, input, live && !this.switching);
      st.ads = false;
    }
    if (def.prey) this.prey.control(dt, input, live && !this.switching);
    // the grapple revolver: the aim button throws the hook (press again to let go)
    if (def.grapple) {
      const adsNow = live && !!input.ads;
      if (adsNow && !this._hookPrev && !this.switching && !this.reloading) {
        if (this.grapple.attached) this.grapple.release('press');
        else this.grapple.fire(def.grapple, player?.eyePosition ?? this._eye, this._lookDir(this._aim), this._handWorld(this._hand));
      }
      if (adsNow && input._adsToggled) input.toggleAds(false); // touch ADS latches: each tap is one throw
      this._hookPrev = adsNow && !input._adsToggled;
      st.ads = false;
    } else if (this.grapple.busy && this.grapple.state !== 'reel') {
      this.grapple.release('swap');
    }
    // the twin pistols: the aim button is a REWIND
    // the gauntlet: hold the aim button to wind up a ROCKET PUNCH, let go to throw it
    if (def.punch) {
      const adsNow = live && !!input.ads && !this.switching && !this.reloading;
      if (adsNow && !this._altPrev && this.impact.startCharge()) this.viewmodel.play('charge');
      // let go: the punch flies; killed or interrupted mid wind-up: it is dropped, not thrown
      if (!adsNow && this._altPrev && this.impact.charging) {
        if (!live || this.switching || this.reloading) this.impact.cancel();
        else if (this.impact.release()) this.viewmodel.play('punch');
      }
      if (this.impact.punching && this.viewmodel.clipName === 'charge') this.viewmodel.play('punch');
      this._altPrev = adsNow;
      st.ads = false;
    }
    if (def.rewind) {
      const adsNow = live && !!input.ads;
      if (adsNow && !this._altPrev && !this.switching) this.twin.rewind();
      if (adsNow && input._adsToggled) input.toggleAds(false);
      this._altPrev = adsNow && !input._adsToggled;
      st.ads = false;
    }
    // the bomb launcher: the aim button throws a mine, or sets off the one that is out
    if (def.bomb) {
      const adsNow = live && !!input.ads;
      if (adsNow && !this._altPrev && !this.switching) {
        const dir = this._lookDir(this._aim);
        const from = (this._bombFrom ??= new THREE.Vector3()).copy(player?.eyePosition ?? this._eye).addScaledVector(dir, 0.5);
        const r = this.ctx.peek('grenades')?.mineButton(from, dir);
        if (r === 'det') this.ctx.events.emit('weapon:detonate', { weapon: def.id });
        else if (r === 'throw') this.ctx.events.emit('weapon:mine', { weapon: def.id });
      }
      if (adsNow && input._adsToggled) input.toggleAds(false);
      this._altPrev = adsNow && !input._adsToggled;
      st.ads = false;
    }
    // a fanning gun: the aim button throws a spread at once instead of aiming
    if (def.altFan) {
      const adsNow = live && !!input.ads;
      if (adsNow && !this._altPrev) this._altFanThrow(def);
      if (adsNow && input._adsToggled) input.toggleAds(false);
      this._altPrev = adsNow && !input._adsToggled;
      st.ads = false;
    }
    st.sprint = live ? player?.sprinting === true && this._sinceShot > 0.3 : false;
    st.speed = player?.horizontalSpeed ?? player?.speed ?? 0;
    st.crouch = player?.stance === 'crouch';
    st.airborne = player?.airborne === true;
    st.lowReady = player?.state === 'mantle' || player?.mantling === true;
    st.empty = s.mag === 0 && !s.chambered;

    // ---- input -----------------------------------------------------------
    if (live) {
      if (input.actionPressed('reload') && !def.kit) this.reload();
      if (input.pressed('KeyB')) this.cycleFireMode();
      if (input.pressed('KeyI') || input.pressed('KeyY')) this.inspect();
      // Fixed slots: 1 the secondary, 2 the primary (3 the knife, see knife.js).
      if (input.pressed('Digit1')) this.setWeapon(this.loadout.secondary);
      if (input.pressed('Digit2')) this.setWeapon(this.loadout.primary);
      // a swap pressed while a switch is still going is kept for a moment, not dropped
      if (input.actionPressed('swapWeapon') || input.wheel) this._swapWant = 0.5;
      if (this._swapWant > 0) {
        this._swapWant = this.setWeapon(this.loadout.other(this.activeId)) ? 0 : this._swapWant - dt;
      }
      if (!def.kit) {
        this._runTrigger(dt, input.fire, input.firePressed, def, s);
        st.trigger = input.fire && this.canFire();
        // Auto-reload on a dry trigger pull, like every modern shooter.
        if (input.firePressed && st.empty) this.reload();
      } else st.trigger = false;
    } else if (this._charge > 0) {
      this._charge = 0;
      this.ctx.events.emit('weapon:charge', { on: false, weapon: def.id });
    }
    if (this.debugMode && !live) {
      this._runDebug(ctx);
      st.trigger = this._sinceShot < 0.09;
    }

    if (player?.dead && this.grapple.busy) this.grapple.reset();
    this._tickGrapple(dt, player);

    // Push the ADS curve to the player so camera FOV / move speed follow it.
    player?.setAdsProgress?.(this.viewmodel.adsT);

    this.stats.live = this.sim.stats.live;
    this.stats.fired = this.sim.stats.fired;
  }

  /** Hook flight and rope drawing; the gun's own hook hides while it is out. */
  _tickGrapple(dt, player) {
    const g = this.grapple;
    const hookPart = this.viewmodel.active?.parts?.hook;
    if (hookPart) hookPart.visible = !g.busy;
    if (!g.busy && g.cooldown <= 0) return;
    this._handWorld(this._hand);
    // the hand end follows the gun while it is out; once holstered, the chest
    if (this.activeId !== 'hook' && player?.position) this._hand.set(player.position.x, player.position.y + 1.2, player.position.z);
    g.update(dt, this._grappleCfg, this._hand, player?.eyePosition ?? this._hand);
  }

  /**
   * The gun's muzzle as the eye sees it, in the WORLD: the viewmodel is drawn
   * with its own field of view, so its muzzle is moved to the world point on
   * the same screen spot at the same depth (else the rope starts beside the gun).
   */
  _handWorld(out) {
    this.viewmodel.muzzleWorld(out);
    const cam = this.ctx.camera;
    const vcam = this.ctx.viewCamera;
    if (!cam?.isPerspectiveCamera || !vcam?.isPerspectiveCamera) return out;
    vcam.updateMatrixWorld();
    cam.updateMatrixWorld();
    out.applyMatrix4(vcam.matrixWorldInverse);
    const k = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((vcam.fov * Math.PI) / 360);
    out.x *= k;
    out.y *= k;
    return out.applyMatrix4(cam.matrixWorld);
  }

  /** Where the crosshair points (unit vector, world). */
  _lookDir(out) {
    const cam = this.ctx.camera;
    if (cam) return cam.getWorldDirection(out);
    return out.set(0, 0, -1);
  }

  /**
   * The aim button of a fanning gun: `altFan.count` rounds at once, spread
   * `altFan.angle` degrees apart left to right, then the gun waits `altFan.delay`.
   */
  _altFanThrow(def) {
    const f = def.altFan;
    if (this.reloading || this.switching || this._fireTimer > 0 || this._burstLeft > 0 || this._burstCooldown > 0) return false;
    if (!this.state?.chambered) return this.tryFire(); // dry: the click and auto-reload path
    let n = 0;
    // a volley looses at a set draw (whatever the trigger was doing)
    const drawn = this._charge;
    if (f.charge != null) this._charge = f.charge;
    for (let i = 0; i < f.count; i++) {
      this._fireTimer = 0;
      this._yawOff = (i - (f.count - 1) / 2) * f.angle * DEG;
      if (this.tryFire()) n++;
    }
    this._yawOff = 0;
    if (f.charge != null) {
      this._charge = 0;
      if (drawn > 0) this.ctx.events.emit('weapon:charge', { on: false, weapon: def.id });
    }
    if (def.bow && n > 0) this.ctx.events.emit('weapon:volley', { weapon: def.id, count: n });
    this._fireTimer = Math.max(this._fireTimer, f.delay);
    if (def.thrown && n > 0) this.viewmodel.play('fan');
    return n > 0;
  }

  /** Fire-mode state machine. */
  _runTrigger(dt, held, pressed, def, s) {
    switch (s.mode) {
      case 'auto':
        if (held) this.tryFire();
        break;
      case 'burst':
        if ((pressed || (held && def.burstHold)) && this._burstLeft === 0 && this._burstCooldown <= 0) {
          this._burstLeft = def.burstCount;
        }
        if (this._burstLeft > 0 && this._fireTimer <= 0) {
          if (this.tryFire()) {
            this._burstLeft--;
            this._fireTimer = 60 / def.burstRpm;
            if (this._burstLeft === 0) this._burstCooldown = def.burstDelay;
          } else {
            this._burstLeft = 0;
          }
        }
        break;
      case 'charge': {
        // hold to charge (chargeTime to full), let go to fire; a tap fires a weak shot
        const can = s.chambered && this._fireTimer <= 0 && !this.reloading && !this.switching;
        if (held && can) {
          if (this._charge === 0) this.ctx.events.emit('weapon:charge', { on: true, weapon: def.id });
          this._charge = Math.min(1, this._charge + dt / def.chargeTime + 1e-4);
        } else if (this._charge > 0) {
          if (!held && can) this.tryFire();
          this._charge = 0;
          this.ctx.events.emit('weapon:charge', { on: false, weapon: def.id });
        }
        break;
      }
      default: // semi
        if (pressed) this.tryFire();
        else if (def.fan) this._fanTrigger(dt, held, def.fan);
        if (!held) this._fanHeld = 0;
        break;
    }
  }

  /** Revolver: FIRE held past a tap fans the hammer through what is left in the cylinder. */
  _fanTrigger(dt, held, fan) {
    if (!held) return;
    this._fanHeld = (this._fanHeld ?? 0) + dt;
    if (this._fanHeld < fan.after || this._sinceShot < fan.interval || this.reloading || this.switching) return;
    if (!this.state?.chambered) return;
    this._fireTimer = 0;
    this._fanShot = true;
    this.tryFire();
    this._fanShot = false;
    this._fireTimer = Math.max(this._fireTimer, fan.interval);
  }

  _restSpread(def, player, st) {
    let base = lerp(def.spreadHip, def.spreadAds, this.adsProgress);
    if (st.crouch) base *= SPREAD_MODS.crouch;
    if (player?.stance === 'prone') base *= SPREAD_MODS.prone;
    if (st.speed < 0.4) base *= SPREAD_MODS.still;
    else if (st.speed > 3.2) base *= SPREAD_MODS.walking;
    if (st.sprint) base *= SPREAD_MODS.sprinting;
    if (st.airborne && !(def.prey && this.prey.leaping)) base *= SPREAD_MODS.airborne; // PREYSIGHT's pounce: steady in the air
    return base;
  }

  lateUpdate(dt, ctx) {
    const vm = this.viewmodel;
    if (!vm) return;
    vm.bowDraw = this.current?.bow ? this._charge : 0;
    vm.update(dt, this._state);
    this._chargeGlow(dt);
    this._beamGlow();

    // ---- muzzle flash / audio, now that the pose is final ---------------
    if (this._pendingShots > 0) {
      const def = this.current;
      vm.muzzleWorld(this._firePayload.origin);
      vm.boreDir(this._firePayload.dir);
      this._firePayload.weapon = def;
      this._firePayload.skinFx = this._shotFx(def.id);
      this._firePayload.seed = this._fireSeed >>> 0;
      this._firePayload.charge = def.chargeTime ? this._chargeShot : def.ramp ? this._ramp : 1;
      const first = this._shotNo - this._pendingShots + 1;
      for (let i = 0; i < this._pendingShots; i++) {
        this._firePayload.shot = first + i;
        ctx.events.emit('weapon:fire', this._firePayload);
      }
      this._pendingShots = 0;
      this._pendingFirst = false;
    }

    // ---- deferred shell ejection ---------------------------------------
    for (const q of this._shellQueue) {
      if (q.t < 0) continue;
      q.t -= dt;
      if (q.t > 0) continue;
      q.t = -1;
      vm.ejectWorld(this._shellPayload.position);
      vm.ejectVelocity(this._shellPayload.velocity, 2.3 + this.rng.float() * 1.2);
      const pv = this.player?.velocity;
      if (pv) this._shellPayload.velocity.add(pv);
      this._shellPayload.velocity.y += 1.1;
      this._shellPayload.weapon = this.current;
      const shell = vm.active?.shell;
      this._shellPayload.caseLen = shell?.caseLen ?? 0.0446;
      this._shellPayload.caseRadius = shell?.rimR ?? 0.00495;
      this._shellPayload.spin = 28 + this.rng.float() * 34;
      ctx.events.emit('weapon:shell', this._shellPayload);
    }

    // ---- retire dropped magazines --------------------------------------
    if (this._droppedMags.length) {
      const now = ctx.time.elapsed;
      for (const p of this._droppedMags) {
        if (p.group.visible && p.until && now > p.until) {
          p.group.visible = false;
          if (p.body && this.physics?.removeRigidBody) {
            this.physics.removeRigidBody(p.body);
            p.body = null;
          }
        }
      }
    }
  }

  /* ====================================================================== */
  /*  capture harness                                                       */
  /* ====================================================================== */

  /**
   * Freeze the viewmodel in a photogenic state.
   * The harness applies a shot, then pumps `SETTLE` frames before grabbing the
   * frame, so 'fire' schedules a short burst that peaks right at the capture.
   */
  debugPose(kind = 'idle', opts = {}) {
    const vm = this.viewmodel;
    this.debugMode = kind;
    this.setWeaponImmediate('rifle');
    vm.stopClip();
    vm.recPos.reset();
    vm.recRot.reset();
    vm.settle.reset();
    vm.lag.reset();
    vm.lagRot.reset();
    vm.boltHold = 0;
    vm.boltCycle = 0;
    vm.sprintT = 0;
    vm.lowReadyT = 0;
    vm.bobPhase = 0;
    vm._angVel.yaw = 0;
    vm._angVel.pitch = 0;
    vm._hasPrev = false;
    // A fixed, non-zero noise phase: a settled but not artificially symmetric pose.
    vm.noiseT = 12.37;
    vm.debugFrozen = true;
    this._spread = kind === 'ads' ? 0.24 : 2.05;
    this._sinceShot = 10;
    this._debugFrame = 0;

    const s = this.state;
    if (s) {
      s.mag = kind === 'fire' ? 22 : s.def.magSize;
      s.chambered = true;
      s.reserve = s.def.reserve;
    }

    if (kind === 'ads') {
      vm.adsT = 1;
      this._state.ads = true;
    } else {
      vm.adsT = 0;
      this._state.ads = false;
    }
    this._state.sprint = false;
    this._state.speed = 0;
    this._state.trigger = false;
    // Frames (at the harness's fixed 60 Hz) on which to fire for the 'fire'
    // shot. The burst has to land at the END of the harness's settle window: a
    // flash core lives 52 ms (~3 frames), so the last rounds must leave the
    // barrel a frame or two before the grab or there is nothing to photograph.
    // `grabFrame` is how many frames the harness will pump — it is a CLI flag
    // (`--settle`), so it cannot be hard-coded here. The offsets below straddle
    // the grab because the harness pumps on its own rAF chain, which can land a
    // frame either side of the engine's.
    // A flash core lives 52 ms — about three frames at 60 Hz — while the exact
    // frame the shutter lands on is only known to within a handful of frames
    // (the harness pumps its settle count on its own rAF chain, then the
    // screenshot RPC costs a few more). So: three spaced rounds early to fill
    // the frame with drifting smoke, brass in flight and a tracer, then a
    // sustained tail on a 2-frame cadence, so a flash is lit continuously
    // across the whole uncertainty window.
    //
    // The cadence was 3 frames, which is the flash core's own lifetime rounded
    // UP: measured across settle 86/88/90/92/94, frame 90 landed in the trough
    // between two cores and photographed a dying flash (10k hot pixels against
    // 26-29k on either side). Two frames guarantees overlap.
    if (kind === 'fire') {
      const grab = Math.round(opts?.grabFrame ?? 90);
      const frames = [grab - 26, grab - 19, grab - 12];
      for (let f = grab - 6; f <= grab + 18; f += 2) frames.push(f);
      this._scriptFrames = frames.filter((f) => f >= 2);
    } else {
      this._scriptFrames = null;
    }
    return kind;
  }

  /** Swap without the draw animation (harness + debug only). */
  setWeaponImmediate(id) {
    if (!this.states.has(id)) return false;
    this._switchTo = null;
    this.activeId = id;
    this.viewmodel.setActive(id);
    return true;
  }

  _runDebug(ctx) {
    this._debugFrame = (this._debugFrame ?? 0) + 1;
    const frames = this._scriptFrames;
    if (!frames) return;
    for (const f of frames) {
      if (f === this._debugFrame) {
        this._fireTimer = 0;
        this.tryFire();
      }
    }
  }

  /* ====================================================================== */

  resize() {}

  dispose() {
    this.gale?.dispose();
    this.twin?.dispose();
    this.impact?.dispose();
    for (const off of this._off ?? []) off();
    this.sim?.clear();
    for (const p of this._droppedMags) {
      p.group.removeFromParent();
      if (p.body && this.physics?.removeRigidBody) this.physics.removeRigidBody(p.body);
    }
    this._droppedMags.length = 0;
    this.viewmodel?.dispose();
    this.mats?.dispose();
  }
}
