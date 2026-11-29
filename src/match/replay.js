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
 * own robot and my first-person gun are hidden meanwhile.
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
  border-radius: 6px; background: rgba(160,20,20,.85); color: #fff; letter-spacing: .12em;
  font: 800 16px "Inter","Helvetica Neue",Arial,sans-serif; white-space: nowrap; }
.ow-killcam .bar { position: absolute; left: 20%; right: 20%; bottom: 18px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.25); }
.ow-killcam .bar i { display: block; height: 100%; width: 0; border-radius: 2px; background: #ff4a4a; }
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
    }
  }

  /** Someone else fired (duel: 'opp'; party: their id). */
  noteFire(id, weapon) {
    const t = this.ctx.time.raw;
    this._shots.push({ t, id, weapon: typeof weapon === 'string' ? weapon : 'rifle' });
    while (this._shots.length && t - this._shots[0].t > KEEP) this._shots.shift();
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
    if (this.ctx.viewScene) this.ctx.viewScene.visible = false;
    if (this.el) {
      this.tag.textContent = name ? `KILLCAM · ${name}` : 'KILLCAM';
      this.el.classList.add('on');
    }
    return true;
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    const opp = this.ctx.peek('opponent');
    if (opp) {
      opp.replayAt = null;
      opp._ghost?.avatar.hide();
      const av = this.killer?.avatar;
      if (av) av.root.visible = av.alive;
    }
    this.killer = null;
    if (this.ctx.viewScene) this.ctx.viewScene.visible = true;
    this.el?.classList.remove('on');
    // back to my own eyes
    const pl = this.ctx.peek('player');
    pl?.rig?.applyTo?.(this.ctx.camera);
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

    // their shots, at the moment they were fired
    while (this._shotIdx < this._shots.length && this._shots[this._shotIdx].t <= this.at) {
      const sh = this._shots[this._shotIdx++];
      const r = ctx.peek('opponent').remote(sh.id);
      if (!r) continue;
      const e = this._fireEv;
      e.weapon = sh.weapon;
      r.avatar.setWeapon?.(sh.weapon);
      r.avatar.fire?.();
      if (r === k) {
        // from my (the killer's) eye: the flash just under the view, along the aim
        cam.getWorldDirection(e.dir);
        e.origin.copy(cam.position).addScaledVector(e.dir, 0.6);
        e.origin.y -= 0.18;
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
    this.stop();
    this.el?.remove();
  }
}
