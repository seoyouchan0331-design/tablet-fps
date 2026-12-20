/**
 * AUDIO — gunshots and footsteps, nothing else.
 *
 * The original engine also ran a distant-battle ambience, enemy voice barks,
 * shell/impact/whizz foley, a heartbeat, tinnitus and room reverb. In a two-
 * player arena all of that was noise on top of the two sounds that matter, so
 * this replaces it: every sound is pre-rendered once (synth.js) and playback is
 * one buffer source through a gain (and a panner for the opponent).
 *
 *   own shot      head-locked, full level
 *   opponent shot from their gun: distance gain, stereo pan, a little duller
 *   own steps     from player:footstep / player:land
 *   opponent      steps synthesised from their movement (the avatar position)
 *
 * Shots and steps are real recordings (public/sfx, CC0 — see LICENSE-sfx.md),
 * fetched at boot and decoded once audio starts. Until they decode, or if a
 * file fails, the synthesised versions (synth.js) play instead.
 *
 * The public surface keeps the old method names (play, playUi, playShell, ui,
 * bark, setMasterVolume...) as harmless no-ops so callers never break.
 */
import { KIT_MOVES } from '../weapons/abilities.js';
import { SHOT_PROFILES, profileFor, synthShot, synthStep } from './synth.js';
import { synthTwang, synthCreak, synthZap } from './bow-synth.js';
import { synthMech, MECH_LEVEL, synthKnife } from './mech.js';
import { KILL_PACKS, killRate, killLevel, synthKill, synthHitTick, synthHeadDing } from './killsounds.js';

/** Recorded files per weapon id (public/sfx). */
const SHOT_FILES = { rifle: 'rifle', smg: 'smg', pistol: 'pistol', shotgun: 'shotgun', sniper: 'sniper' };
// footsteps are synthesised (synth.js synthStep), not recorded: no files
const STEP_FILES = [];
/** Blasts and the orbital laser (Kenney Sci-Fi Sounds, CC0). */
const FX_FILES = ['bolt_sniper', 'reload_rifle', 'reload_smg', 'reload_shotgun', 'knife_light', 'knife_heavy', 'reload_mag', 'reload_charge', 'boom_low', 'boom_crunch', 'boom_crunch2', 'laser_fire', 'laser_roar', 'laser_hum', 'laser_impact', 'bf/clack1', 'bf/clack2', 'bf/clack3', 'bf/clack4', 'bf/equip', 'bf/inspect', 'bf/ret', 'bf/heavy'];
/** Playback level per weapon, so the recordings sit together in the mix. */
const SHOT_LEVEL = { rifle: 0.8, smg: 0.62, pistol: 0.7, shotgun: 0.95, sniper: 1.0 };
/** Guns that play another gun's recording, pitched: [file id, rate, level]. The LMG is a deeper, heavier rifle. */
const SHOT_ALIAS = { prey: ['sniper', 0.84, 1.08], lmg: ['rifle', 0.86, 0.92], kick: ['shotgun', 0.92, 1.0], rail: ['sniper', 1.3, 0.85], hook: ['pistol', 0.74, 1.05], twin: ['pistol', 1.4, 0.62], fist: ['shotgun', 1.15, 0.85] };
const STEP_LEVEL = { walk: 0.35, run: 0.5, crouch: 0.16, land: 0.75 };
/** Synthesised footsteps, all of them (own and opponents'): they sat too loud over the guns. */
const STEP_GAIN = 0.45;
/** Reload phase -> the handling sounds it plays (mech.js). `grab` also starts the pull. */
/**
 * Recorded reload (public/sfx, supplied by the user): slices of two files,
 * [file, offset s, length s], each started on its clip event so the hit in
 * the recording lands on the frame the part moves. reload_mag is a whole
 * magazine change; reload_charge is the charging handle pulled and let go.
 */
const RELOAD_SLICES = {
  start: ['reload_mag', 0.0, 0.27], // hand on the gun, the release pressed
  magout: ['reload_mag', 0.31, 0.42], // the magazine out
  magin: ['reload_mag', 0.87, 0.3], // the fresh one in
  slap: ['reload_mag', 1.4, 0.46], // seated with a slap
  grab: ['reload_charge', 0.03, 0.34], // handle pulled back to its stop
  boltrelease: ['reload_charge', 0.4, 0.45], // let go: the bolt slams home
};
/** The rifle has its own recording (reload_rifle, user-supplied): one file, every step. */
const RELOAD_SLICES_RIFLE = {
  magout: ['reload_rifle', 0.01, 0.3], // release click, the magazine out
  magin: ['reload_rifle', 0.64, 0.14], // seated: the click at 0.70
  grab: ['reload_rifle', 1.03, 0.2], // handle dragged back to its stop (1.16)
  boltrelease: ['reload_rifle', 1.25, 0.2], // let go: the bolt home
};
/** SMG: a compact magazine change and slide rack (reload_smg, CC0 handgun reload by zer0_sol). */
const RELOAD_SLICES_SMG = {
  magout: ['reload_smg', 0.58, 0.18], // the old magazine out
  magin: ['reload_smg', 1.07, 0.1], // the new one seated (1.10)
  boltrelease: ['reload_smg', 1.17, 0.2], // the bolt racked and let go
};
/** Shotgun: magazine steps from the shared file; the pump (reload_shotgun, CC0 by SpringySpringo) on the handle. */
const RELOAD_SLICES_SHOTGUN = {
  magin: ['reload_mag', 0.87, 0.2], // a shell thumbed into the tube
};
/** The pump worked after a shot or a reload (weapon:cycle phases). */
const PUMP_SLICES = {
  pumpback: ['reload_shotgun', 0.03, 0.15], // pump back (the clack at 0.10)
  pumpfwd: ['reload_shotgun', 0.19, 0.24], // pump forward (0.24)
};
/** The pump recording is hot (RMS ~8 dB over the shot): keep it ~14 dB under the shotgun's blast. */
const PUMP_LEVEL = 0.09;
const RELOAD_SLICES_BY = { rifle: RELOAD_SLICES_RIFLE, lmg: RELOAD_SLICES_RIFLE, kick: RELOAD_SLICES_RIFLE, rail: RELOAD_SLICES_RIFLE, beam: RELOAD_SLICES_RIFLE, star: RELOAD_SLICES_RIFLE, smg: RELOAD_SLICES_SMG, shotgun: RELOAD_SLICES_SHOTGUN };
const RELOAD_FILE_LEVEL = 0.55;
const RELOAD_SOUNDS = { magout: ['magout'], magin: ['magin'], slap: ['slap'], grab: ['grab', 'pull'], charge: ['charge'], boltrelease: ['boltrelease'] };

const GESTURES = ['pointerdown', 'touchstart', 'keydown', 'mousedown'];
const VARIANTS = 4;
const STRIDE = 1.7; // metres between opponent footfalls when running

export class DuelAudioSystem {
  static id = 'audio';
  static deps = [];

  constructor() {
    this.running = false;
    this.failed = false;
    this.actx = null;
    this.deafness = 0;
    this.stats = { started: false, shots: 0, steps: 0 };
    this._shots = null; // profile -> AudioBuffer[]
    this._steps = null; // kind -> AudioBuffer[]
    this._n = 0;
  }

  async init(ctx) {
    this.ctx = ctx;
    // Fetch the recordings now (no AudioContext needed); decode on start().
    const base = (import.meta.env && import.meta.env.BASE_URL) || './';
    const get = (name) =>
      fetch(`${base}sfx/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null), () => null);
    this._raw = {
      shots: Object.fromEntries(Object.entries(SHOT_FILES).map(([id, f]) => [id, get(f)])),
      steps: STEP_FILES.map(get),
      fx: Object.fromEntries(FX_FILES.map((f) => [f, get(f)])),
      ui: Object.fromEntries(
        Object.values(KILL_PACKS).flatMap((p) => Object.values(p.files ?? {})).map((f) => [f, get(`ui/${f}`)])
      ),
    };
    this.killPack = ctx.settings?.killSound in KILL_PACKS ? ctx.settings.killSound : 'neon';
    this._files = { shots: {}, steps: [], ui: {}, fx: {} };
    this._offs = [
      ctx.events.on('weapon:fire', (e) => this._onFire(e)),
      ctx.events.on('explosion', (e) => this._onBlast(e)),
      ctx.events.on('melee:strike', (e) => e?.hit && this.running && this._melee('hit')),
      ctx.events.on('melee:flip', (e) => this.running && this._flip(e)),
      ctx.events.on('gale:remote', (e) => this.running && e?.avatar?.position && this._melee('heavy', e.avatar.position)),
      ctx.events.on('impact:remote', (e) => this.running && e?.avatar?.position && this._impact(e.kind === 'slam' ? 'slam' : 'go', e.avatar.position)),
      // IMPACT: a hum that climbs while the punch winds up, then booster, crunch, crash, boom
      ctx.events.on('impact:charge', (e) => this.running && this._impactCharge(!!e?.on)),
      ctx.events.on('impact:punch-hit', (e) => this.running && this._impact(e?.charge > 0.6 ? 'hitBig' : 'hit', e?.point)),
      ctx.events.on('impact:wallslam', (e) => this.running && this._impact('wall', e?.point)),
      ctx.events.on('player:leap', () => this.running && this._impact('leap')),
      ctx.events.on('ability:remote', (e) => this.running && e?.avatar?.position && e.id !== 'zap' && this._kit(e.id, e.avatar.position)),
      ctx.events.on('prey:sfx', (e) => this.running && this._prey(e?.kind, e?.at ?? null)),
      ctx.events.on('maul:catch', () => this.running && this._kit('catch', null)),
      ctx.events.on('maul:spin', (e) => this.running && e?.on && this._kit('spin', null)),
      ctx.events.on('maul:charge', () => this.running && this._kit('charge', null)),
      ctx.events.on('maul:fly', () => this.running && this._kit('mfly', null)),
      ctx.events.on('maul:hit', (e) => this.running && this._kit('mhit', e?.pos ?? null)),
      ctx.events.on('maul:chain', (e) => this.running && this._kit('chain', e?.to ?? null)),
      ctx.events.on('storm:strike', (e) => this.running && this._kit('strike', e?.at ?? null)),
      // VOLTMAUL's lock-on: a low charge as it starts, a rising tick per lock
      ctx.events.on('maul:lock', (e) => this.running && e?.on && this._kit('lockon', null)),
      ctx.events.on('maul:locked', (e) => this.running && this._kit('locked' + Math.min(3, e?.n ?? 1), null)),
      ctx.events.on('thunder:call', (e) => this.running && this._kit('call', e?.mine ? null : e?.at ?? null)),
      ctx.events.on('guard:spark', (e) => this.running && this._kit('block', e?.me ? null : e?.at ?? null)),
      ctx.events.on('blade:kdash-end', () => this.running && this._kit('cutburst', null)),
      ctx.events.on('blade:cut', (e) => this.running && !e?.big && this._kit(e?.step === 2 ? 'swing3' : 'swing', null)),
      ctx.events.on('blade:iai', () => this.running && this._kit('iai', null)),
      ctx.events.on('blade:mark-kill', () => this.running && this._kit('ultcut', null)),
      ctx.events.on('blade:moon-charge', (e) => this.running && e?.on && this._kit('moondraw', null)),
      ctx.events.on('blade:focus', (e) => this.running && e?.on && this._kit('focus', null)),
      ctx.events.on('blade:block', (e) => this.running && e?.perfect && this._kit('perfect', null)),
      ctx.events.on('blade:sheathe', () => this.running && this._kit('sheathe', null)),
      ctx.events.on('flicker:remote', (e) => this.running && e?.avatar?.position && this._melee('light', e.avatar.position)),
      // the balisong's inspect: the owner's recording (its last ring lands on the
      // final flick open); faded out if the inspect is cut short
      ctx.events.on('melee:inspect', (e) => {
        if (this._inspectV) {
          const { src, g } = this._inspectV;
          const t = g.context.currentTime;
          g.gain.setTargetAtTime(0, t, 0.03);
          try { src.stop(t + 0.2); } catch { /* already stopped */ }
          this._inspectV = null;
        }
        const buf = e?.on && e.skin === 'butterfly' && this.running && this._files.fx[e.sfx ?? 'bf/inspect'];
        if (buf) this._inspectV = this._voice(buf, null, 0.8, 1);
      }),
      // the balisong's draw: the owner's recording
      ctx.events.on('melee:equip', (e) => {
        const buf = e?.skin === 'butterfly' && this.running && this._files.fx['bf/equip'];
        if (buf) this._voice(buf, null, 0.8, 1);
      }),
      ctx.events.on('weapon:reload', (e) => this._onReload(e)),
      // the railgun charging: a hum that rises while the trigger is held, cut on release
      ctx.events.on('weapon:charge', (e) => {
        if (this._humV) {
          const { src, g } = this._humV;
          const t = g.context.currentTime;
          g.gain.setTargetAtTime(0, t, 0.03);
          try { src.stop(t + 0.15); } catch { /* already stopped */ }
          this._humV = null;
        }
        if (e?.weapon === 'bow') {
          const cr = e?.on && this.running && this._bow?.creak;
          if (cr) {
            this._humV = this._voice(cr, null, 0.5, 0.9);
            if (this._humV) {
              this._humV.src.loop = true;
              this._humV.src.playbackRate.linearRampToValueAtTime(1.25, this._humV.g.context.currentTime + 0.75);
            }
          }
          return;
        }
        const buf = e?.on && this.running && this._files.fx.laser_hum;
        if (buf) {
          this._humV = this._voice(buf, null, 0.45, 0.7);
          if (this._humV) {
            this._humV.src.loop = true;
            this._humV.src.playbackRate.linearRampToValueAtTime(1.5, this._humV.g.context.currentTime + 1.0);
          }
        }
      }),
      // the bolt worked after a sniper shot (the recording's clacks are on the clip's beats)
      ctx.events.on('weapon:cycle', (e) => {
        if (!this.running) return;
        const pump = PUMP_SLICES[e?.phase];
        if (pump) {
          if (this._files.fx[pump[0]]) this._voice(this._files.fx[pump[0]], null, PUMP_LEVEL, 1, 9, [pump[1], pump[2]]);
        } else if (this._files.fx.bolt_sniper) this._voice(this._files.fx.bolt_sniper, null, 0.6);
      }),
      ctx.events.on('player:footstep', (e) => this._step(e?.stance === 'crouch' ? 'crouch' : e?.running ? 'run' : 'walk', null, 1)),
      ctx.events.on('player:land', (e) => {
        const v = Math.abs(typeof e?.velocity === 'number' ? e.velocity : 4);
        if (v > 2.5) this._step('land', null, Math.min(1, v / 8));
      }),
    ];
    // iOS only starts audio inside a user gesture, so build and resume there.
    this._kick = () => {
      this._disarm();
      this.start();
    };
    for (const g of GESTURES) addEventListener(g, this._kick, { passive: true });
    if (typeof window !== 'undefined') window.__AUDIO__ = this;
  }

  _disarm() {
    if (!this._kick) return;
    for (const g of GESTURES) removeEventListener(g, this._kick);
    this._kick = null;
  }

  start() {
    if (this.running) return Promise.resolve(true);
    if (this.failed) return Promise.resolve(false);
    try {
      const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AC) throw new Error('no AudioContext');
      const actx = new AC({ latencyHint: 'interactive' });
      this.actx = actx;
      const resumed = actx.state === 'suspended' ? actx.resume() : Promise.resolve();
      // master: gain -> gentle limiter -> speakers
      this.master = actx.createGain();
      this.master.gain.value = 0.85;
      const lim = actx.createDynamicsCompressor();
      lim.threshold.value = -6;
      lim.knee.value = 4;
      lim.ratio.value = 8;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      this.master.connect(lim).connect(actx.destination);
      this._render(actx);
      this._decode(actx);
      this.running = true;
      this.stats.started = true;
      console.info(`[audio] duel audio online @ ${actx.sampleRate} Hz`);
      return resumed.then(() => true, () => true);
    } catch (err) {
      console.warn('[audio] disabled:', err?.message ?? err);
      this.failed = true;
      return Promise.resolve(false);
    }
  }

  _render(actx) {
    const sr = actx.sampleRate;
    const buf = (data) => {
      const b = actx.createBuffer(1, data.length, sr);
      b.getChannelData(0).set(data);
      return b;
    };
    this._shots = new Map();
    for (const p of Object.values(SHOT_PROFILES)) {
      const list = [];
      for (let v = 0; v < VARIANTS; v++) list.push(buf(synthShot(p, sr, v + 1)));
      this._shots.set(p, list);
    }
    this._ui = {
      tick: buf(synthHitTick(sr)),
      ding: buf(synthHeadDing(sr)),
      neon: [1, 2, 3, 4, 5].map((l) => buf(synthKill(l, sr))),
    };
    this._mech = {};
    for (const k of Object.keys(MECH_LEVEL)) this._mech[k] = buf(synthMech(k, sr));
    this._bow = { twang: [1, 2, 3].map((v) => buf(synthTwang(sr, v))), creak: buf(synthCreak(sr)), zap: buf(synthZap(sr)) };
    this._knife = { light: buf(synthKnife('light', sr)), heavy: buf(synthKnife('heavy', sr)), hit: buf(synthKnife('hit', sr)) };
    this._steps = {};
    for (const k of ['walk', 'run', 'crouch', 'land']) {
      this._steps[k] = [];
      for (let v = 0; v < 8; v++) this._steps[k].push(buf(synthStep(k, sr, v + 1)));
    }
  }

  /** Swap in the recorded files as each one decodes. */
  _decode(actx) {
    const dec = (p) =>
      p.then((ab) => (ab ? new Promise((ok) => actx.decodeAudioData(ab.slice(0), ok, () => ok(null))) : null)).catch(() => null);
    for (const [name, p] of Object.entries(this._raw?.ui ?? {})) {
      dec(p).then((b) => {
        if (b) this._files.ui[name] = b;
      });
    }
    for (const [id, p] of Object.entries(this._raw?.shots ?? {})) {
      dec(p).then((b) => {
        if (b) this._files.shots[id] = b;
      });
    }
    // steps keep their order (left, right, left...): fill the slots as they decode
    (this._raw?.steps ?? []).forEach((p, i) =>
      dec(p).then((b) => {
        if (!b) return;
        this._stepSlots ??= [];
        this._stepSlots[i] = b;
        this._files.steps = this._stepSlots.filter(Boolean);
      })
    );
    for (const [name, p] of Object.entries(this._raw?.fx ?? {})) {
      dec(p).then((b) => {
        if (b) this._files.fx[name] = b;
      });
    }
  }

  /**
   * One buffer, optionally placed in the world. `at` null = on the listener.
   * Distant sounds get quieter, panned to their side, and slightly duller.
   */
  _voice(buffer, at, gain, rate = 1, reach = 9, span = null) {
    const actx = this.actx;
    if (!actx || actx.state === 'closed') return;
    const src = actx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = actx.createGain();
    let node = src;
    let level = gain;
    if (at) {
      const cam = this.ctx.camera;
      const e = cam.matrixWorld.elements;
      const dx = at.x - e[12], dy = at.y - e[13], dz = at.z - e[14];
      const d = Math.hypot(dx, dy, dz);
      level *= 1 / (1 + d / reach);
      // listener's right vector is matrix column 0
      const side = d > 1e-3 ? (dx * e[0] + dy * e[1] + dz * e[2]) / d : 0;
      const pan = actx.createStereoPanner?.();
      if (pan) {
        pan.pan.value = Math.max(-0.85, Math.min(0.85, side * 0.85));
        node.connect(pan);
        node = pan;
      }
      if (d > 6) {
        const lp = actx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = Math.max(2200, 14000 - d * 260);
        node.connect(lp);
        node = lp;
      }
    }
    g.gain.value = level;
    node.connect(g).connect(this.master);
    if (span) src.start(0, span[0], span[1]);
    else src.start();
    return { src, g };
  }

  /**
   * IMPACT gauntlet, out of the recordings already here (no knife swish):
   *  go      the punch fires: a booster roar, low and fast, with a thump
   *  hit     the fist lands: a crunch on a low boom (hitBig: a charged one)
   *  wall    thrown into a wall: a heavier crunch and a crack of energy
   *  leap    the jump: a short booster burst
   *  slam    the landing: a deep boom, the crunch, the energy crack
   */
  /**
   * KAGEBLADE's thrown wave: made here, not from a file. A tearing rush of air
   * (noise through a band sweeping down), a burning roar under it (fluttering
   * low noise), a slow low swell (no hit, no boom) and a thin ring of steel on
   * the release. Built once per size, then just played.
   */
  _getsuga(big, at) {
    const actx = this.actx;
    if (!actx || actx.state === 'closed') return;
    this._gs ??= {};
    const key = big ? 'big' : 'small';
    this._gs[key] ??= synthGetsuga(actx, big);
    this._n++;
    this._voice(this._gs[key], at, big ? 1.05 : 0.8, 0.97 + ((this._n * 0.37) % 1) * 0.06, big ? 60 : 35);
  }

  /** a made sound (see synthSlices / synthRip / synthShing), built once */
  _synth(kind, at, level, reach) {
    const actx = this.actx;
    if (!actx || actx.state === 'closed') return;
    this._gs ??= {};
    this._gs[kind] ??= kind === 'rip' ? synthRip(actx) : kind === 'shing' ? synthShing(actx)
      : synthSlices(actx, kind === 'storm' ? { dur: 0.9, from: 0.0, to: 0.5, count: 26, seed: 7 } : { dur: 0.75, from: 0.1, to: 0.55, count: 18, seed: 3 });
    this._n++;
    this._voice(this._gs[kind], at, level, 0.97 + ((this._n * 0.37) % 1) * 0.06, reach);
  }

  /**
   * PREYSIGHT's skills (weapons/prey.js). `at` is someone else's position
   * (their cloak), null for mine.
   */
  _prey(kind, at) {
    const fx = this._files.fx;
    this._n++;
    const j = 0.97 + ((this._n * 0.37) % 1) * 0.06;
    const play = (name, level, rate, reach = 25) => fx[name] && this._voice(fx[name], at, level, rate * j, reach);
    switch (kind) {
      case 'cloak':
        // a breath of air folding shut: a rising shimmer, no tone to give it away far off
        play('knife_light', 0.55, 0.55, 14);
        play('laser_hum', 0.3, 2.4, 12);
        play('laser_impact', 0.14, 2.8, 10);
        break;
      case 'decloak':
        play('knife_light', 0.5, 0.8, 16);
        play('laser_hum', 0.22, 1.5, 12);
        break;
      case 'ambush':
        // out of nowhere: the shimmer torn open just before the shot
        play('laser_impact', 0.45, 0.9, 30);
        play('knife_heavy', 0.4, 1.3, 20);
        break;
      case 'leap':
        play('knife_heavy', 0.75, 0.62, 20);
        play('laser_fire', 0.28, 0.45, 18);
        break;
      case 'land':
        play('boom_crunch2', 0.35, 1.8, 16);
        break;
      case 'hunt':
        // the hunt opens: a low swell and a heartbeat thud under it
        play('boom_low', 0.9, 0.55, 60);
        play('laser_roar', 0.5, 0.62, 60);
        play('laser_hum', 0.45, 0.42, 40);
        setTimeout(() => this.running && fx.boom_low && this._voice(fx.boom_low, at, 0.55, 0.8, 40), 330);
        break;
      case 'huntEnd':
        play('laser_hum', 0.3, 0.35, 20);
        break;
      case 'trophy':
        play('laser_impact', 0.5, 1.9, 20);
        play('knife_light', 0.35, 1.7, 20);
        setTimeout(() => this.running && fx.laser_impact && this._voice(fx.laser_impact, null, 0.35, 2.5), 110);
        break;
    }
  }

  /** VOLTMAUL / KAGEBLADE: the hammer's whoosh and thunder, the blade's cuts */
  _kit(kind, at) {
    const fx = this._files.fx;
    this._n++;
    const j = 0.96 + ((this._n * 0.37) % 1) * 0.08;
    const play = (name, level, rate, reach = 30) => fx[name] && this._voice(fx[name], at, level, rate * j, reach);
    switch (kind) {
      case 'mthrow':
        play('knife_heavy', 0.9, 0.7);
        play('laser_fire', 0.35, 1.4);
        break;
      case 'mseek':
        play('knife_heavy', 1.0, 0.62);
        play('laser_fire', 0.5, 1.1);
        play('laser_hum', 0.35, 0.9);
        break;
      case 'lockon':
        play('laser_hum', 0.4, 0.6);
        break;
      case 'locked1':
      case 'locked2':
      case 'locked3': {
        const n = +kind.slice(6);
        play('laser_impact', 0.38, 1.5 + n * 0.22);
        play('knife_light', 0.18, 1.6 + n * 0.2);
        break;
      }
      case 'recall':
        play('laser_hum', 0.35, 1.6);
        play('knife_light', 0.5, 0.6);
        break;
      case 'catch':
        play('boom_crunch', 0.5, 1.6);
        break;
      case 'mhit':
        play('boom_crunch', 1.0, 1.1);
        play('laser_impact', 0.7, 1.5);
        break;
      case 'chain':
        play('laser_impact', 0.6, 1.7, 40);
        break;
      case 'strike':
        play('boom_low', 1.6, 0.7, 70);
        play('boom_crunch2', 1.2, 0.75, 70);
        play('laser_impact', 1.0, 0.9, 70);
        break;
      case 'bolt':
        play('laser_hum', 0.4, 2.0, 50);
        break;
      case 'quake':
        // THUNDERFALL lands: the crack, the crunch of the floor, then thunder rolling off
        play('boom_low', 1.7, 0.62, 60);
        play(this._n % 2 ? 'boom_crunch' : 'boom_crunch2', 1.4, 0.7, 60);
        play('laser_impact', 1.2, 0.85, 60);
        setTimeout(() => this.running && play('boom_low', 0.9, 0.42, 70), 380);
        setTimeout(() => this.running && play('boom_crunch2', 0.45, 0.38, 70), 900);
        break;
      case 'mult':
        // the storm gathers: a low growl under everything
        play('boom_low', 0.9, 0.38, 70);
        play('laser_hum', 0.45, 0.42, 50);
        break;
      case 'call':
        // the bolt into the hammer: a sharp crack over a deep boom
        play('laser_impact', 1.1, 0.75, 70);
        play('boom_crunch2', 1.0, 0.62, 70);
        play('boom_low', 1.0, 0.5, 70);
        break;
      case 'zap':
        play('laser_impact', 0.14, 2.2, 20);
        break;
      case 'charge':
        play('laser_hum', 0.5, 0.8, 30);
        play('laser_impact', 0.5, 1.2, 30);
        break;
      case 'spin':
      case 'mfly':
        play('knife_light', 0.4, 0.7);
        break;
      case 'slash':
        break; // the swing sounds on the cut itself (blade:cut), not on the wind-up
      case 'swing':
        // a heavy blade: a low, full swish and a faint ring of steel, not a whippy flick
        play('knife_heavy', 0.62, 0.74);
        play('boom_crunch2', 0.12, 2.6);
        break;
      case 'swing3':
        play('knife_heavy', 0.75, 0.66);
        play('boom_crunch2', 0.18, 2.2);
        break;
      case 'lunge':
        this._melee('heavy', at);
        play('laser_fire', 0.35, 0.8);
        break;
      case 'parry':
        play('knife_light', 0.4, 1.5);
        break;
      case 'wave':
        this._getsuga(false, at);
        break;
      case 'chop':
        this._melee('heavy', at);
        play('laser_fire', 0.55, 0.75);
        break;
      case 'counter':
        this._melee('heavy', at);
        play('laser_fire', 0.5, 1.1);
        break;
      case 'kdash':
        play('knife_heavy', 0.6, 0.95);
        this._synth('rip', at, 0.75, 35);
        break;
      case 'reflect':
      case 'perfect':
        play('laser_impact', 0.8, 2.6, 40);
        play('boom_crunch2', 0.5, 2.2, 40);
        break;
      case 'kagetsuki':
        play('knife_heavy', 0.85, 0.6, 60);
        this._getsuga(true, at);
        break;
      case 'moondraw':
        play('laser_hum', 0.55, 0.7, 30);
        break;
      case 'focus':
        play('laser_hum', 0.5, 0.5, 30);
        play('knife_light', 0.4, 0.8);
        break;
      case 'iai':
        // the draw: one long ring of steel; as the marks burst, a hail of cuts
        play('knife_heavy', 0.8, 1.1);
        this._synth('shing', null, 0.85, 30);
        setTimeout(() => this.running && this._synth('storm', null, 1.0, 30), 470);
        break;
      case 'cutburst':
        // the storm of cuts left on the path (no boom)
        this._synth('gale', at, 0.9, 40);
        break;
      case 'ultcut':
        play('knife_light', 0.6, 1.2 + ((this._n % 5) * 0.06));
        break;
      case 'mueiken':
        play('boom_low', 1.2, 1.1, 50);
        play('boom_crunch', 1.0, 1.4, 50);
        play('laser_impact', 0.9, 1.1, 50);
        break;
      case 'sheathe':
        play('knife_light', 0.7, 2.2);
        play('boom_crunch2', 0.3, 2.6);
        break;
      case 'block':
        play('boom_crunch2', 0.6, 2.0, 35);
        play('laser_impact', 0.5, 2.4, 35);
        break;
    }
  }

  _impact(kind, at) {
    const fx = this._files.fx;
    this._n++;
    const j = 0.96 + ((this._n * 0.37) % 1) * 0.08;
    const p = at ?? null;
    const play = (name, level, rate, reach = 30) => fx[name] && this._voice(fx[name], p, level, rate * j, reach);
    if (kind === 'go') {
      play('laser_fire', 0.9, 0.62);
      play('boom_low', 0.7, 1.7);
    } else if (kind === 'hit' || kind === 'hitBig') {
      const big = kind === 'hitBig';
      play('boom_crunch', big ? 1.3 : 1.0, big ? 1.0 : 1.2);
      play('boom_low', big ? 1.1 : 0.8, 1.25);
    } else if (kind === 'wall') {
      play('boom_crunch2', 1.4, 0.85, 40);
      play('laser_impact', 0.9, 1.35, 40);
      play('boom_low', 1.0, 1.0, 40);
    } else if (kind === 'leap') {
      play('laser_fire', 0.5, 0.5);
    } else if (kind === 'slam') {
      play('boom_low', 1.5, 0.8, 45);
      play(this._n % 2 ? 'boom_crunch' : 'boom_crunch2', 1.2, 0.8, 45);
      play('laser_impact', 1.0, 1.1, 45);
    }
  }

  /** the wind-up hum: on with the charge, climbing in pitch; off on release */
  _impactCharge(on) {
    const fx = this._files.fx;
    if (on && !this._chargeV && fx.laser_hum) {
      this._chargeV = this._voice(fx.laser_hum, null, 0.45, 0.6);
      if (this._chargeV) {
        this._chargeV.src.loop = true;
        const t = this.actx.currentTime;
        this._chargeV.src.playbackRate.setValueAtTime(0.6, t);
        this._chargeV.src.playbackRate.linearRampToValueAtTime(1.35, t + 1.0);
      }
    } else if (!on && this._chargeV) {
      this._stop(this._chargeV, 0.08);
      this._chargeV = null;
    }
  }

  /** The knife (mech.js synthKnife): an airy blade swish, heavier for the stab; `hit` the blade landing. */
  _melee(kind, at) {
    // swings: the user's recordings once decoded (knife_light / knife_heavy); the hit stays synthesised
    const file = kind === 'hit' ? null : this._files.fx[`knife_${kind}`];
    const buf = file ?? this._knife?.[kind];
    if (!buf) return;
    this._n++;
    const level = kind === 'hit' ? 0.15 : file ? (kind === 'heavy' ? 0.8 : 0.75) : kind === 'heavy' ? 0.7 : 0.6;
    this._voice(buf, at ?? null, level, 0.93 + ((this._n * 0.37) % 1) * 0.14);
  }

  /**
   * A balisong at work (knife.js _flipSounds): `clack` a part knocking on its
   * stop (louder the faster it came), `whir` the whole knife spinning on the
   * fingers (a quick, light swish).
   */
  _flip(e) {
    this._n++;
    const v = Math.max(0, Math.min(1, e?.v ?? 0.5));
    if (e?.kind === 'clack') {
      // recordings of real folding knives snapping open and shut (CC0, public/sfx/bf)
      const buf = this._files.fx[`bf/clack${1 + (this._n % 4)}`];
      if (buf) this._voice(buf, null, 0.15 + 0.35 * v, 0.94 + ((this._n * 0.37) % 1) * 0.14);
    } else if (e?.kind === 'whir') {
      const buf = this._files.fx.knife_light ?? this._knife?.light;
      if (buf) this._voice(buf, null, 0.18 + 0.2 * v, 1.25 + ((this._n * 0.37) % 1) * 0.2);
    }
  }

  /** Reload handling sounds, head-locked: only our own weapon emits clip phases. */
  _onReload(e) {
    if (!this.running || !this._mech || e?.actor) return;
    // the pistol reloads silently
    const pistol = ['pistol', 'hook'].includes(typeof e?.weapon === 'string' ? e.weapon : e?.weapon?.id);
    if (pistol) return;
    this._n++;
    // the recordings, once both have decoded
    const fx = this._files.fx;
    if (fx.reload_mag && fx.reload_charge) {
      const id = typeof e?.weapon === 'string' ? e.weapon : e?.weapon?.id;
      let table = RELOAD_SLICES_BY[id] ?? RELOAD_SLICES;
      // a weapon's own file not decoded yet: the shared one
      if (Object.values(table).some((v) => !fx[v[0]])) table = RELOAD_SLICES;
      const sl = table[e?.phase];
      if (!sl) return;
      const rate = (0.98 + ((this._n * 0.37) % 1) * 0.04);
      this._voice(fx[sl[0]], null, RELOAD_FILE_LEVEL, rate, 9, [sl[1], sl[2]]);
      this.stats.mech = (this.stats.mech ?? 0) + 1;
      return;
    }
    const kinds = RELOAD_SOUNDS[e?.phase];
    if (!kinds) return;
    const base = 1;
    for (const k of kinds) this._voice(this._mech[k], null, MECH_LEVEL[k], base * (0.97 + ((this._n * 0.37) % 1) * 0.06));
    this.stats.mech = (this.stats.mech ?? 0) + 1;
  }

  _onFire(e) {
    if (!this.running || !e || e.empty) return;
    const kid = typeof e.weapon === 'string' ? e.weapon : e.weapon?.id;
    if (KIT_MOVES.has(kid)) {
      if (!e.remote) this._kit(kid, null);
      return;
    }
    if (e.kind === 'punch' || e.kind === 'slam') {
      // the gauntlet's own sounds (_impact); the punch's booster as it goes, the slam on landing
      this._impact(e.kind === 'punch' ? 'go' : 'slam', e.remote ? e.origin : null);
      return;
    }
    if (e.melee || e.weapon === 'knife' || e.weapon?.id === 'knife') {
      this._melee(e.kind === 'heavy' || e.kind === 'gale' || e.kind === 'punch' || e.kind === 'slam' ? 'heavy' : 'light', e.remote ? e.origin : null);
      return;
    }
    const wid = typeof e.weapon === 'string' ? e.weapon : e.weapon?.id;
    if (wid === 'beam') {
      this._beamTick(e);
      return;
    }
    // an arrow: the string's twang and the air off the vanes; a full draw crackles
    if (wid === 'bow') {
      const at = e.remote ? e.origin : null;
      const k = e.charge ?? 1;
      this._n++;
      const tw = this._bow?.twang;
      if (tw) this._voice(tw[this._n % tw.length], at, (e.remote ? 0.8 : 0.7) * (0.6 + 0.4 * k), 0.92 + 0.16 * k + ((this._n * 0.37) % 1) * 0.05, 18);
      const fx = this._files.fx;
      if (fx.knife_light) this._voice(fx.knife_light, at, 0.3 + 0.25 * k, 1.1 + 0.3 * k, 18);
      if (k > 0.95 && this._bow?.zap) this._voice(this._bow.zap, at, 0.5, 1, 22);
      if (k > 0.95 && fx.laser_impact && !e.remote) this._voice(fx.laser_impact, null, 0.18, 1.8);
      return;
    }
    // a bomb lobbed: a hollow thunk out of the barrel and the drum clacking round
    if (wid === 'rocket') {
      const at = e.remote ? e.origin : null;
      const fx = this._files.fx;
      const shot = this._files.shots.shotgun;
      this._n++;
      if (shot) this._voice(shot, at, e.remote ? 0.55 : 0.42, 0.82 + ((this._n * 0.37) % 1) * 0.06, 28);
      if (fx.knife_heavy) this._voice(fx.knife_heavy, at, e.remote ? 0.55 : 0.45, 0.7, 20);
      if (fx['bf/clack1'] && !e.remote) this._voice(fx['bf/clack1'], null, 0.3, 0.8);
      return;
    }
    // a thrown star: a sharp whoosh, no gunshot
    if (wid === 'star') {
      const fx = this._files.fx;
      const at = e.remote ? e.origin : null;
      this._n++;
      if (fx.knife_light) this._voice(fx.knife_light, at, e.remote ? 0.7 : 0.55, 1.45 + ((this._n * 0.37) % 1) * 0.15, 25);
      if (fx['bf/clack1'] && !e.remote) this._voice(fx['bf/clack1'], null, 0.25, 1.6);
      return;
    }
    const prof = profileFor(e.weapon);
    const alias = SHOT_ALIAS[wid];
    const id = alias?.[0] ?? Object.keys(SHOT_PROFILES).find((k) => SHOT_PROFILES[k] === prof) ?? 'rifle';
    const file = this._files.shots[id];
    const list = this._shots.get(prof);
    const buf = file ?? list?.[this._n % list.length];
    if (!buf) return;
    this._n++;
    this.stats.shots++;
    if (file) this.stats.fileShots = (this.stats.fileShots ?? 0) + 1;
    const rate = (0.96 + ((this._n * 0.37) % 1) * 0.08) * (alias?.[1] ?? 1); // small pitch spread: no machine-gun repetition
    const level = alias ? alias[2] : file ? SHOT_LEVEL[id] ?? 0.8 : 0.8;
    if (e.remote) this._voice(buf, e.origin, level * 1.15, rate);
    else this._voice(buf, null, level, rate);
    // PREYSIGHT: a heavier crack, and the red bolt's sizzle hanging after it
    if (wid === 'prey') {
      const fx = this._files.fx, at = e.remote ? e.origin : null;
      if (fx.boom_low) this._voice(fx.boom_low, at, e.remote ? 0.6 : 0.5, 1.45, 60);
      if (fx.laser_fire) this._voice(fx.laser_fire, at, e.remote ? 0.45 : 0.38, 0.52, 50);
      if (fx.laser_hum && !e.remote) this._voice(fx.laser_hum, null, 0.16, 2.2);
    }
    // the railgun's bolt: an electric crack over the shot
    if (wid === 'rail' && this._files.fx.laser_fire) this._voice(this._files.fx.laser_fire, e.remote ? e.origin : null, 0.7, 1.4);
  }

  /**
   * A grenade: a crunching blast over a low boom that carries far (the low
   * end barely fades with distance). Falls back to the gunshot recordings
   * pitched down until the files decode.
   */
  _onBlast(e) {
    if (!this.running || !e?.position) return;
    const fx = this._files.fx;
    // a SCRAPPER bomb: a smaller, sharper pop
    if (e.bomb && fx.boom_crunch) {
      this._n++;
      this._voice(this._n % 2 ? fx.boom_crunch : fx.boom_crunch2 ?? fx.boom_crunch, e.position, 0.95, 1.12 + ((this._n * 0.37) % 1) * 0.12, 14);
      if (fx.boom_low) this._voice(fx.boom_low, e.position, 0.7, 1.15, 30);
      return;
    }
    if (fx.boom_crunch) {
      this._n++;
      const crunch = this._n % 2 ? fx.boom_crunch : fx.boom_crunch2 ?? fx.boom_crunch;
      this._voice(crunch, e.position, 1.3, 0.9 + ((this._n * 0.37) % 1) * 0.12, 14);
      if (fx.boom_low) this._voice(fx.boom_low, e.position, 1.5, 0.85, 40);
      return;
    }
    const sg = this._files.shots.shotgun, sn = this._files.shots.sniper;
    if (sg) this._voice(sg, e.position, 1.25, 0.45);
    if (sn) this._voice(sn, e.position, 0.9, 0.5);
  }

  /** The orbital laser: a hum while aiming from the sky; a strike, then a roar that follows the beam. */
  _laser(dt) {
    const orb = this.ctx.peek('orbital');
    const fx = this._files.fx;
    if (!orb || !fx.laser_roar) return;
    // aiming hum (mine, head-locked)
    const aiming = orb.mode === 'aim';
    if (aiming && !this._hum && fx.laser_hum) {
      this._hum = this._voice(fx.laser_hum, null, 0.35, 0.8);
      this._hum.src.loop = true;
    } else if (!aiming && this._hum) {
      this._stop(this._hum, 0.2);
      this._hum = null;
    }
    const beam = orb.state.beam;
    if (beam && !this._roar) {
      const at = { x: beam[0], y: beam[1] + 2, z: beam[2] };
      if (fx.laser_fire) this._voice(fx.laser_fire, at, 1.6, 0.55, 40);
      if (fx.laser_impact) this._voice(fx.laser_impact, at, 1.8, 0.8, 45);
      this._roar = this._voice(fx.laser_roar, at, 1.2, 0.75, 30);
      this._roar.src.loop = true;
      this._roarAt = at;
    } else if (!beam && this._roar) {
      this._stop(this._roar, 0.4);
      this._roar = null;
    } else if (beam && this._roar) {
      // follow the foot: distance level (panning stays where it struck: close enough)
      const e = this.ctx.camera.matrixWorld.elements;
      const d = Math.hypot(beam[0] - e[12], beam[1] - e[13], beam[2] - e[14]);
      this._roar.g.gain.setTargetAtTime(1.2 / (1 + d / 30), this.actx.currentTime, 0.1);
    }
  }

  _stop(v, fade) {
    try {
      const t = this.actx.currentTime;
      v.g.gain.setTargetAtTime(0, t, fade / 3);
      v.src.stop(t + fade);
    } catch {
      /* already stopped */
    }
  }

  /**
   * A skin's sounds (weapons/extras `sound`: name -> 'skins/<file>' under sfx/), fetched
   * once when its pack arrives; confirm({ files }) and skinSound() play them.
   */
  addSounds(sound) {
    if (!this._raw) return;
    const base = (import.meta.env && import.meta.env.BASE_URL) || './';
    for (const name of Object.values(sound ?? {})) {
      if (this._raw.ui[name]) continue;
      const p = fetch(`${base}sfx/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null), () => null);
      this._raw.ui[name] = p;
      if (this.actx) {
        p.then((ab) => (ab ? new Promise((ok) => this.actx.decodeAudioData(ab.slice(0), ok, () => ok(null))) : null))
          .then((b) => { if (b) this._files.ui[name] = b; })
          .catch(() => {});
      }
    }
  }

  /** One of a skin's sounds, head-locked (a finisher's). */
  skinSound(name, gain = 0.8) {
    const b = this.running && this._files.ui[name];
    if (b) this._voice(b, null, gain);
  }

  /** Pick the kill-sound pack (settings); unknown ids fall back to neon. */
  setKillPack(id) {
    this.killPack = KILL_PACKS[id] ? id : 'neon';
  }

  /**
   * Hit confirmation, head-locked.
   *   kind 'hit'  body hit tick      'head'  headshot ding
   *   kind 'kill' the pack's kill sound at `level` (1..5); a headshot kill
   *               also rings the headshot ding underneath.
   */
  confirm(kind, { level = 1, headshot = false, pack = this.killPack, files: own = null } = {}) {
    if (!this.running || !this._ui) return;
    // `files`: a skin's own kill sounds (weapons/extras), over the player's pack
    const files = own ?? KILL_PACKS[pack]?.files;
    const f = (k) => (files ? this._files.ui[files[k]] : null);
    if (kind === 'hit') return this._voice(this._ui.tick, null, 0.55);
    if (kind === 'head') return this._voice(f('head') ?? this._ui.ding, null, 0.7);
    if (kind !== 'kill') return;
    const l = killLevel(level);
    this.stats.kills = (this.stats.kills ?? 0) + 1;
    const kill = f('kill');
    if (kill) this._voice(kill, null, 0.85, killRate(l));
    else this._voice(this._ui.neon[l - 1], null, 0.75);
    if (l >= 5) this._voice(f('final') ?? this._ui.ding, null, 0.7);
    if (headshot) this._voice(f('head') ?? this._ui.ding, null, 0.45);
  }

  _step(kind, at, level) {
    if (!this.running) return;
    const files = this._files.steps;
    this._n++;
    this.stats.steps++;
    if (files.length) {
      const rate = (kind === 'land' ? 0.85 : 0.95) + ((this._n * 0.61) % 1) * 0.12;
      this._voice(files[this._n % files.length], at, level * (STEP_LEVEL[kind] ?? 0.4) * 1.6, rate);
      return;
    }
    const list = this._steps?.[kind];
    if (list) this._voice(list[this._n % list.length], at, level * STEP_GAIN, 0.97 + ((this._n * 0.61) % 1) * 0.06);
  }

  /** Other players' footsteps from how far each avatar has moved on the ground. */
  /**
   * The execution beam has no shot: my own beam is a looped hum that climbs in
   * pitch as it heats up and dies a moment after the trigger lets go; someone
   * else's crackles from where they stand every few ticks.
   */
  _beamTick(e) {
    const fx = this._files.fx;
    if (e.remote) {
      this._beamN = (this._beamN ?? 0) + 1;
      if (this._beamN % 4 === 0 && fx.laser_fire) this._voice(fx.laser_fire, e.origin, 0.35, 1.9, 30);
      return;
    }
    const now = this.ctx.time.elapsed;
    this._beamUntil = now + 0.1;
    if (!this._beamV && fx.laser_hum) {
      this._beamV = this._voice(fx.laser_hum, null, 0.5, 1);
      if (this._beamV) this._beamV.src.loop = true;
      if (fx.laser_fire) this._voice(fx.laser_fire, null, 0.4, 1.7);
    }
    if (this._beamV) this._beamV.src.playbackRate.setTargetAtTime(1 + 0.6 * (e.charge ?? 0), this._beamV.g.context.currentTime, 0.05);
  }

  _beamStop() {
    if (!this._beamV || this.ctx.time.elapsed < this._beamUntil) return;
    const { src, g } = this._beamV;
    const t = g.context.currentTime;
    g.gain.setTargetAtTime(0, t, 0.03);
    try { src.stop(t + 0.15); } catch { /* already stopped */ }
    this._beamV = null;
  }

  update(dt) {
    if (!this.running) return;
    this._laser(dt);
    this._beamStop();
    const others = this.ctx.peek('opponent')?.others ?? [];
    const steps = this._oppSteps ?? (this._oppSteps = new Map());
    for (const r of others) {
      const av = r.avatar;
      let s = steps.get(av);
      if (!s) steps.set(av, (s = { x: 0, z: 0, acc: 0, had: false }));
      if (!av.root?.visible || !av.alive || av._air) {
        s.had = false;
        continue;
      }
      const p = av.position;
      if (!s.had) {
        s.x = p.x; s.z = p.z; s.acc = 0; s.had = true;
        continue;
      }
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      s.x = p.x; s.z = p.z;
      if (d > 3) continue; // a respawn teleport, not a stride
      s.acc += d;
      if (s.acc >= STRIDE) {
        s.acc = 0;
        this._step('run', p, 1.1);
      }
    }
    if (steps.size > others.length) for (const k of [...steps.keys()]) if (!others.some((r) => r.avatar === k)) steps.delete(k);
  }

  /* ---- old API, kept so callers never break ------------------------------ */
  play() {}
  playUi() {}
  playShell() {}
  ui() {}
  bark() {}
  setAmbienceIntensity() {}
  setBusVolume() {}
  setMasterVolume(v) {
    if (this.master) this.master.gain.value = Math.max(0, Math.min(1, v)) * 0.85;
  }
  report() {
    return { ...this.stats, state: this.actx?.state ?? 'none' };
  }

  dispose() {
    this._disarm();
    for (const off of this._offs ?? []) off();
    try {
      if (this.actx && this.actx.state !== 'closed') this.actx.close();
    } catch {
      /* already gone */
    }
    this.running = false;
    if (typeof window !== 'undefined' && window.__AUDIO__ === this) delete window.__AUDIO__;
  }
}

/** the wave's sound (see _getsuga): two channels with their own noise, so it is wide */
function synthGetsuga(actx, big) {
  const sr = actx.sampleRate;
  const dur = big ? 1.7 : 0.9;
  const n = Math.floor(sr * dur);
  const buf = actx.createBuffer(2, n, sr);
  const TAU = Math.PI * 2;
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let seed = 12345 + ch * 777 + (big ? 99 : 0);
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    // state-variable filters: the rush (band) and the roar (low)
    let bl = 0, bb = 0, rl = 0, rb = 0, ph = 0;
    const f0 = big ? 2400 : 3400, f1 = big ? 240 : 420;
    for (let i = 0; i < n; i++) {
      const t = i / sr, k = t / dur;
      const w = rnd();
      // rush: a band sweeping down, fast in and slowly away
      const fc = f1 * Math.pow(f0 / f1, Math.pow(1 - k, 1.6));
      const F = 2 * Math.sin(Math.PI * Math.min(0.45, fc / sr));
      bl += F * bb;
      const bh = w - bl - 0.75 * bb;
      bb += F * bh;
      const rushEnv = Math.min(1, t / 0.03) * Math.exp(-t / (big ? 0.55 : 0.3));
      // roar: low noise fluttering like a flame
      const Fr = 2 * Math.sin(Math.PI * (big ? 700 : 950) / sr);
      rl += Fr * rb;
      const rh = w - rl - 1.2 * rb;
      rb += Fr * rh;
      const flutter = 0.55 + 0.45 * Math.sin(TAU * (big ? 26 - 10 * k : 34 - 12 * k) * t);
      const roarEnv = Math.min(1, t / 0.05) * Math.exp(-t / (big ? 0.75 : 0.35));
      // swell: a low tone falling away, soft in (a push of air, not a hit)
      const f = big ? 80 - 45 * k : 120 - 60 * k;
      ph += TAU * f / sr;
      const swellEnv = Math.min(1, t / (big ? 0.08 : 0.05)) * Math.exp(-t / (big ? 0.6 : 0.3));
      const swell = Math.tanh(Math.sin(ph) * 1.8) * swellEnv;
      // a thin ring of steel on the release
      const ring = (Math.sin(TAU * 2150 * t) * 0.5 + Math.sin(TAU * 3240 * t + ch) * 0.35 + Math.sin(TAU * 4710 * t) * 0.2) * Math.exp(-t / 0.09) * Math.min(1, t / 0.004);
      const v = bb * rushEnv * 0.9 + rl * roarEnv * flutter * 0.75 + swell * (big ? 0.55 : 0.35) + ring * (big ? 0.12 : 0.1);
      out[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
  }
  const g = 0.9 / (peak || 1);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) out[i] *= g;
  }
  return buf;
}

function finish(buf, n, peakTo = 0.9) {
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  }
  const g = peakTo / (peak || 1);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] *= g;
  }
  return buf;
}

/**
 * A hail of small cuts: `count` slices between `from` and `to` seconds, densest
 * in the middle. Each is a short bright swish of air and a tiny tick of steel,
 * thrown left or right, so it sounds like a storm of blades all around.
 */
function synthSlices(actx, { dur, from, to, count, seed: s0 }) {
  const sr = actx.sampleRate;
  const n = Math.floor(sr * dur);
  const buf = actx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let seed = 9001 + s0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const TAU = Math.PI * 2;
  for (let c = 0; c < count; c++) {
    // more in the middle of the span
    const u = (rnd() + rnd()) / 2;
    const t0 = from + (to - from) * u;
    const len = 0.03 + rnd() * 0.035;
    const pan = rnd() * 2 - 1;
    const gl = Math.sqrt((1 - pan) / 2), gr = Math.sqrt((1 + pan) / 2);
    const amp = 0.5 + rnd() * 0.5;
    const fc = 2600 + rnd() * 3800;
    const F = 2 * Math.sin(Math.PI * Math.min(0.45, fc / sr));
    const f1 = 2400 + rnd() * 3600, f2 = f1 * (1.48 + rnd() * 0.2);
    let lo = 0, bp = 0;
    const i0 = Math.floor(t0 * sr), m = Math.floor((len + 0.06) * sr);
    for (let i = 0; i < m && i0 + i < n; i++) {
      const t = i / sr;
      const w = rnd() * 2 - 1;
      lo += F * bp;
      const hi = w - lo - 0.6 * bp;
      bp += F * hi;
      // the swish rises and falls fast; the tick is right at its peak
      const env = t < len * 0.35 ? t / (len * 0.35) : Math.exp(-(t - len * 0.35) / (len * 0.3));
      const tick = (Math.sin(TAU * f1 * t) + 0.6 * Math.sin(TAU * f2 * t)) * Math.exp(-t / 0.03) * Math.min(1, t / 0.002);
      const v = amp * (bp * env * 0.9 + tick * 0.18);
      L[i0 + i] += v * gl;
      R[i0 + i] += v * gr;
    }
  }
  return finish(buf, n, 0.9);
}

/** GALE STEP's start: air torn open, a band of noise sweeping up then away */
function synthRip(actx) {
  const sr = actx.sampleRate, dur = 0.32, n = Math.floor(sr * dur);
  const buf = actx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let seed = 444 + ch * 31;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    let lo = 0, bp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, k = t / dur;
      const fc = k < 0.3 ? 500 * Math.pow(7, k / 0.3) : 3500 * Math.pow(0.25, (k - 0.3) / 0.7);
      const F = 2 * Math.sin(Math.PI * Math.min(0.45, fc / sr));
      lo += F * bp;
      const hi = rnd() - lo - 0.5 * bp;
      bp += F * hi;
      const env = Math.min(1, t / 0.02) * (k < 0.3 ? 1 : Math.exp(-(k - 0.3) * 6));
      d[i] = bp * env;
    }
  }
  return finish(buf, n, 0.85);
}

/** MUEIKEN's draw: a long, clean ring of steel with a slow shimmer (two close partials beating) */
function synthShing(actx) {
  const sr = actx.sampleRate, dur = 1.4, n = Math.floor(sr * dur);
  const buf = actx.createBuffer(2, n, sr);
  const TAU = Math.PI * 2;
  const P = [[1870, 1], [1876, 0.7], [2960, 0.6], [4420, 0.35], [6110, 0.2]];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let seed = 77 + ch;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    let lo = 0, bp = 0;
    const F = 2 * Math.sin(Math.PI * 5200 / sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let v = 0;
      for (const [f, a] of P) v += a * Math.sin(TAU * (f + ch * 1.5) * t) * Math.exp(-t / (0.5 * (2000 / f) + 0.12));
      // the scrape of the draw at the start
      lo += F * bp;
      const hi = rnd() - lo - 0.7 * bp;
      bp += F * hi;
      v = v * Math.min(1, t / 0.003) * 0.6 + bp * Math.exp(-t / 0.05) * 0.9;
      d[i] = v;
    }
  }
  return finish(buf, n, 0.8);
}

