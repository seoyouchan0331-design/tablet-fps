/**
 * KillcamSystem — after you die, replay the last moments from your killer's
 * eyes: from ~2 s before the kill until just after it.
 *
 * Everything needed is already on this device:
 *   - every remote player's recent states (SnapshotBuffer keeps 4 s), so the
 *     opponent system can draw them at a past time (opponent.replayAt);
 *   - my own states, recorded here every frame and played back on a ghost
 *     avatar (opponent.ghost()) — that is "me" as the killer saw me;
 *   - the shots others fired (noteFire, from the duel / party code), replayed
 *     as muzzle flashes and gunshots at the moment they happened.
 *
 * The camera sits at the killer's eye with their aim (and crouch/lean); their
 * robot is hidden, and the first-person gun is THEIR gun (their weapon, its
 * kick and flash on each of their shots, their reloads) — my own gun and HUD
 * (ammo, health, touch buttons) are hidden meanwhile.
 *
 *   killcam.start(killerId)   killerId: 'opp' in a duel, a party id otherwise
 *   killcam.active            true while it plays
 */
import * as THREE from 'three';

export const BEFORE = 2.0; // s of replay before the kill
export const AFTER = 0.5; // s after it (my robot falls)
const KEEP = 4.5; // s of my own history kept
const LAG = 0.1; // the killer saw me this much late (their view delay)
const EYE = { stand: 1.6, crouch: 1.02 };
const LEAN = { offset: 0.34, roll: 0.23 }; // MOVE.lean offset / roll

const CSS = `
.ow-killcam { position: fixed; inset: 0; pointer-events: none; z-index: 30; display: none;
  box-shadow: inset 0 0 0 4px rgba(255,60,60,.75), inset 0 0 80px rgba(255,40,40,.25); }
.ow-killcam.on { display: block; }
.ow-killcam .tag { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); padding: 6px 16px;
  border-radius: 0; background: rgba(160,20,20,.85); color: #fff; letter-spacing: .12em;
  font: 800 16px var(--ff-d); white-space: nowrap; }
.ow-killcam .bar { position: absolute; left: 20%; right: 20%; bottom: 18px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.25); }
.ow-killcam .bar i { display: block; height: 100%; width: 0; border-radius: 2px; background: #ff4a4a; }
.ow-spec { position: fixed; inset: 0; pointer-events: none; z-index: 30; display: none; }
.ow-spec.on { display: block; }
.ow-spec .top { position: absolute; top: 124px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; }
.ow-spec .tag { padding: 6px 16px; border-radius: 0; background: rgba(22,28,40,.85); border: 1px solid rgba(63,216,242,.5);
  color: #fff; text-align: center; font: 800 15px var(--ff-d); letter-spacing: .12em; white-space: nowrap; }
.ow-spec .tag small { display: block; font-size: 10px; letter-spacing: .2em; color: var(--sel); }
.ow-spec button { pointer-events: auto; width: 48px; height: 48px; border-radius: 0; border: 1px solid rgba(63,216,242,.5);
  background: rgba(22,28,40,.8); color: var(--ink); font: 800 18px var(--ff-d); }
.ow-spec .note { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); padding: 4px 12px; border-radius: 0;
  background: rgba(22,28,40,.7); color: var(--mute); font: 700 11px var(--ff-d); letter-spacing: .14em; white-space: nowrap; }
.ow-killcam-on .ow-touch, .ow-killcam-on .ow-vitals, .ow-killcam-on .ow-ammo, .ow-killcam-on .ow-cross,
.ow-killcam-on .ow-hit, .ow-killcam-on .ow-dmg, .ow-killcam-on .ow-blood, .ow-killcam-on .ow-desat,
.ow-killcam-on .ow-lowbeat, .ow-killcam-on .ow-hitflash, .ow-killcam-on .ow-scope { visibility: hidden !important; }
`;

export class KillcamSystem {
  static id = 'killcam';
  static deps = ['player', 'opponent', 'weapons'];

  init(ctx) {
    this.ctx = ctx;
    this.active = false;
    this._mine = []; // [{t, s}] my states, oldest first
    this._shots = []; // [{t, id, weapon}]
    this._fireEv = { remote: true, weapon: 'rifle', origin: new THREE.Vector3(), dir: new THREE.Vector3(), seed: 0, flashScale: 0.8 };
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    if (typeof document !== 'undefined') {
      const st = document.createElement('style');
      st.textContent = CSS;
      document.head.appendChild(st);
      this.el = document.createElement('div');
      this.el.className = 'ow-killcam';
      this.tag = document.createElement('div');
      this.tag.className = 'tag';
      const bar = document.createElement('div');
      bar.className = 'bar';
      this.fill = document.createElement('i');
      bar.appendChild(this.fill);
      this.el.append(this.tag, bar);
      (document.getElementById('ui') ?? document.body).appendChild(this.el);
      // spectating (BOMB, once I'm out): whose eyes, and buttons to change
      this.spec = document.createElement('div');
      this.spec.className = 'ow-spec';
      this.spec.dataset.act = 'spectate';
      const top = document.createElement('div');
      top.className = 'top';
      const btn = (txt, d) => {
        const b = document.createElement('button');
        b.textContent = txt;
        b.dataset.hud = '1';
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onSwitch?.(d);
        });
        return b;
      };
      this.specTag = document.createElement('div');
      this.specTag.className = 'tag';
      top.append(btn('◀', -1), this.specTag, btn('▶', 1));
      this.specNote = document.createElement('div');
      this.specNote.className = 'note';
      this.spec.append(top, this.specNote);
      (document.getElementById('ui') ?? document.body).appendChild(this.spec);
      this._onSpecKey = (e) => {
        if (this.followId == null || this.active || e.repeat) return;
        if (e.code === 'ArrowLeft' || e.code === 'KeyQ') this.onSwitch?.(-1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyE' || e.code === 'Space') this.onSwitch?.(1);
      };
      addEventListener('keydown', this._onSpecKey);
    }
    this.followId = null;
  }

  /**
   * Spectate a living player, live, from their eyes (their gun in hand, their
   * robot hidden). onSwitch(d) is called when the viewer asks for the next
   * (+1) or previous (-1) one.
   */
  follow(id, name = '', note = '') {
    if (this.followId === id) return;
    this._unhide();
    this.followId = id;
    this.followed = this.ctx.peek('opponent')?.remote?.(id) ?? null;
    this._gunId = null;
    if (this.spec) {
      this.specTag.innerHTML = '';
      const sm = document.createElement('small');
      sm.textContent = 'SPECTATING';
      this.specTag.append(sm, document.createTextNode(name));
      this.specNote.textContent = note;
      this.spec.classList.add('on');
      document.body.classList.add('ow-killcam-on');
    }
  }

  unfollow() {
    if (this.followId == null) return;
    this._unhide();
    this.followId = null;
    this.followed = null;
    this.spec?.classList.remove('on');
    if (!this.active) {
      this._killerGun(false);
      if (typeof document !== 'undefined') document.body.classList.remove('ow-killcam-on');
      const pl = this.ctx.peek('player');
      pl?.rig?.applyTo?.(this.ctx.camera);
    }
  }

  _unhide() {
    const av = this.followed?.avatar;
    if (av) av.root.visible = av.alive;
  }

  /** The followed player's eye, live (as the killer's in the replay). */
  _stepFollow(ctx) {
    const r = this.followed;
    if (!r) return;
    const s = r._s;
    r.avatar.root.visible = false;
    this._place(ctx.camera, s);
    const vm = ctx.peek('weapons')?.viewmodel;
    if (vm && s.w) this._showGun(s.w);
    if (vm && s.rl && !this._gunReload) vm.play?.('reloadTac');
    this._gunReload = !!s.rl;
  }

  _place(cam, s) {
    const yaw = s.yaw ?? 0, pitch = s.pitch ?? 0, ln = s.ln ?? 0;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    cam.position.set(
      s.x + rx * ln * LEAN.offset,
      s.y + (s.crouch ? EYE.crouch : EYE.stand),
      s.z + rz * ln * LEAN.offset
    );
    this._euler.set(pitch, yaw, -ln * LEAN.roll);
    cam.quaternion.setFromEuler(this._euler);
    cam.updateMatrixWorld();
  }

  /** Someone else fired (duel: 'opp'; party: their id). */
  noteFire(id, weapon, kind = 'light') {
    const t = this.ctx.time.raw;
    this._shots.push({ t, id, weapon: typeof weapon === 'string' ? weapon : 'rifle', kind });
    while (this._shots.length && t - this._shots[0].t > KEEP) this._shots.shift();
    // spectating them: their first-person gun kicks (or their knife swings) now
    if (id === this.followId && !this.active) {
      if (weapon === 'knife') this.ctx.peek('melee')?.swing(kind);
      else this.ctx.peek('weapons')?.viewmodel?.addRecoil(0.012, 0, true);
    }
  }

  /** I died to `killerId`: play their view of it. False when there is nothing to show. */
  start(killerId, name = '') {
    const opp = this.ctx.peek('opponent');
    const killer = opp?.remote?.(killerId);
    if (!killer || killer.buffer.length < 2 || this._mine.length < 2) return false;
    const now = this.ctx.time.raw;
    // my ghost gets my recorded states, shifted by the killer's view delay
    const ghost = opp.ghost();
    ghost.buffer = new (killer.buffer.constructor)();
    for (const m of this._mine) ghost.buffer.push(m.t + LAG, m.s);
    this.killer = killer;
    this.killerId = killerId;
    this.t0 = now - BEFORE;
    this.t1 = now + AFTER;
    this.at = this.t0;
    this._shotIdx = this._shots.findIndex((s) => s.t >= this.t0);
    if (this._shotIdx < 0) this._shotIdx = this._shots.length;
    this.active = true;
    this.started = (this.started ?? 0) + 1; // how many have played (tests)
    this.paused = false; // tests can hold a frame
    this._lastRaw = now;
    opp.replayAt = this.at;
    this._killerGun(true);
    if (this.el) {
      this.tag.textContent = name ? `KILLCAM · ${name}` : 'KILLCAM';
      this.el.classList.add('on');
      document.body.classList.add('ow-killcam-on');
    }
    return true;
  }

  /**
   * Play a recorded stretch from `subject`'s eyes (Play of the Game). The
   * caller has filled the remotes' buffers (and the ghost's) for [t0, t1];
   * `shots` are that stretch's shots. onEnd runs once it stops.
   */
  replay({ subject, t0, t1, shots = [], label = '', mode = '', onEnd = null }) {
    const opp = this.ctx.peek('opponent');
    if (!subject || !opp) return false;
    this.stop();
    this._savedShots = this._shots;
    this._shots = shots;
    this.killer = subject;
    this.killerId = null;
    this.t0 = t0;
    this.t1 = t1;
    this.at = t0;
    this._shotIdx = 0;
    this._lastKillerShot = null;
    this.active = true;
    this.paused = false;
    this._lastRaw = this.ctx.time.raw;
    this._mode = mode;
    this._onEnd = onEnd;
    opp.replayAt = this.at;
    this._killerGun(true);
    if (this.el) {
      this.tag.textContent = label || 'REPLAY';
      if (mode) this.el.classList.add(mode);
      this.el.classList.add('on');
      document.body.classList.add('ow-killcam-on');
    }
    return true;
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    if (this._savedShots) {
      this._shots = this._savedShots;
      this._savedShots = null;
    }
    if (this._mode) this.el?.classList.remove(this._mode);
    this._mode = '';
    const onEnd = this._onEnd;
    this._onEnd = null;
    if (onEnd) queueMicrotask(onEnd);
    const opp = this.ctx.peek('opponent');
    if (opp) {
      opp.replayAt = null;
      opp._ghost?.avatar.hide();
      const av = this.killer?.avatar;
      if (av) av.root.visible = av.alive;
    }
    this.killer = null;
    this._killerGun(false);
    this.el?.classList.remove('on');
    if (this.followId != null) {
      // back to whoever I was spectating
      this._gunId = null;
      return;
    }
    if (typeof document !== 'undefined') document.body.classList.remove('ow-killcam-on');
    // back to my own eyes
    const pl = this.ctx.peek('player');
    pl?.rig?.applyTo?.(this.ctx.camera);
  }

  /**
   * The first-person gun shows the killer's weapon while the replay plays,
   * and mine again after. Only the viewmodel's look changes: my weapon state
   * (ammo, active id) is untouched.
   */
  _killerGun(on) {
    const wp = this.ctx.peek('weapons');
    const vm = wp?.viewmodel;
    if (this.ctx.viewScene) this.ctx.viewScene.visible = true;
    if (!vm) {
      if (on && this.ctx.viewScene) this.ctx.viewScene.visible = false; // nothing to show instead
      return;
    }
    vm.stopClip?.();
    if (on) {
      this._gunId = null;
      this._gunReload = false;
      this._showGun(this.killer?._s?.w);
    } else {
      this._gunId = null;
      this.ctx.peek('melee')?.view(false);
      if (wp.activeId) vm.setActive(wp.activeId);
    }
  }

  _showGun(id) {
    const vm = this.ctx.peek('weapons')?.viewmodel;
    if (!vm) return;
    const melee = this.ctx.peek('melee');
    if (id === 'knife' && melee) {
      if (this._gunId !== 'knife') melee.view(true);
      this._gunId = 'knife';
      if (this.ctx.viewScene) this.ctx.viewScene.visible = true;
      return;
    }
    if (!vm.weapons?.has?.(id)) id = 'rifle';
    if (id === this._gunId) return;
    if (this._gunId === 'knife') melee?.view(false);
    this._gunId = id;
    vm.setActive(id);
    vm.play?.('draw');
    if (this.ctx.viewScene) this.ctx.viewScene.visible = !!vm.weapons?.has?.(id);
  }

  _record() {
    const pl = this.ctx.peek('player');
    const m = pl?.movement;
    const pos = pl?.position;
    if (!m || !pos) return;
    const t = this.ctx.time.raw;
    const last = this._mine[this._mine.length - 1];
    if (last && t - last.t < 1 / 40) return; // 40 Hz is plenty
    this._mine.push({
      t,
      s: {
        x: pos.x, y: pos.y, z: pos.z, yaw: m.yaw, pitch: m.pitch,
        alive: !pl.dead, air: !m.grounded, crouch: m.stance !== 'stand',
        ln: m.leanAmount ?? 0, w: this.ctx.peek('weapons')?.activeId ?? 'rifle', rl: !!this.ctx.peek('weapons')?.reloading,
      },
    });
    while (this._mine.length > 2 && t - this._mine[0].t > KEEP) this._mine.shift();
  }

  update(dt, ctx) {
    if (!this.active) {
      this._record();
      if (this.followId != null) this._stepFollow(ctx);
      return;
    }
    // wall-clock time: the respawn timer runs on it too, and the replay must finish first
    const raw = ctx.time.raw;
    const step = Math.min(0.5, Math.max(0, raw - (this._lastRaw ?? raw))); // slow frames still finish on time
    this._lastRaw = raw;
    this._record(); // keep recording (my robot's fall comes from these)
    if (!this.paused) this.at = Math.min(this.t1, this.at + step);
    ctx.peek('opponent').replayAt = this.at;
    if (this.fill) this.fill.style.width = `${(((this.at - this.t0) / (this.t1 - this.t0)) * 100).toFixed(1)}%`;

    // the killer's eye (their state at the replay time, as just drawn)
    const k = this.killer;
    const s = k._s;
    const av = k.avatar;
    av.root.visible = false;
    const yaw = s.yaw ?? 0, pitch = s.pitch ?? 0, ln = s.ln ?? 0;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const cam = ctx.camera;
    cam.position.set(
      s.x + rx * ln * LEAN.offset,
      s.y + (s.crouch ? EYE.crouch : EYE.stand),
      s.z + rz * ln * LEAN.offset
    );
    this._euler.set(pitch, yaw, -ln * LEAN.roll);
    cam.quaternion.setFromEuler(this._euler);
    cam.updateMatrixWorld();
    // what the last replay showed (tests read it after the fact)
    const gh = ctx.peek('opponent')._ghost?.avatar;
    this.seen = { camToKiller: Math.hypot(cam.position.x - s.x, cam.position.z - s.z), ghost: !!gh?.root.visible, gun: this._gunId };

    // their gun in hand: weapon switches and reloads as they happened
    const vm = ctx.peek('weapons')?.viewmodel;
    if (vm) {
      if (s.w) this._showGun(s.w);
      if (s.rl && !this._gunReload) vm.play?.('reloadTac');
      this._gunReload = !!s.rl;
    }

    // their shots, at the moment they were fired
    while (this._shotIdx < this._shots.length && this._shots[this._shotIdx].t <= this.at) {
      const sh = this._shots[this._shotIdx++];
      const r = ctx.peek('opponent').remote(sh.id);
      if (!r) continue;
      const e = this._fireEv;
      e.weapon = sh.weapon;
      e.kind = sh.kind;
      e.fx = sh.weapon !== 'knife';
      r.avatar.setWeapon?.(sh.weapon);
      r.avatar.fire?.(sh.kind);
      if (r === k && sh.weapon === 'knife') {
        // their knife: the first-person blade swings as they swung it
        if (this._gunId !== 'knife') this._showGun('knife');
        ctx.peek('melee')?.swing(sh.kind);
        e.origin.copy(cam.position);
        cam.getWorldDirection(e.dir);
      } else if (r === k) {
        // their shot from their gun: the first-person gun kicks, the flash at its muzzle
        cam.getWorldDirection(e.dir);
        if (vm) {
          if (sh.weapon !== this._gunId) this._showGun(sh.weapon);
          vm.stopClip?.();
          vm.addRecoil(0.012, (Math.random() - 0.5) * 0.004, this._lastKillerShot == null || sh.t - this._lastKillerShot > 0.3);
          vm.muzzleWorld(e.origin);
        } else {
          e.origin.copy(cam.position).addScaledVector(e.dir, 0.6);
          e.origin.y -= 0.18;
        }
        this._lastKillerShot = sh.t;
      } else {
        r.avatar.muzzleWorld(e.origin);
        const ry = r.avatar.root.rotation.y, rp = r._s?.pitch ?? 0;
        e.dir.set(-Math.sin(ry) * Math.cos(rp), Math.sin(rp), -Math.cos(ry) * Math.cos(rp));
      }
      e.seed = (this._shotIdx * 2654435761) >>> 0;
      ctx.events.emit('weapon:fire', e);
    }

    if (this.at >= this.t1) this.stop();
  }

  dispose() {
    this.unfollow();
    this.stop();
    if (this._onSpecKey) removeEventListener('keydown', this._onSpecKey);
    this.spec?.remove();
    this.el?.remove();
  }
}
