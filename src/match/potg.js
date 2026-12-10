/**
 * PotgSystem — Play of the Game: when a party match ends, the best stretch of
 * the match plays back from that player's eyes before the results.
 *
 * All through the match every player's drawn state (and mine) is kept for the
 * last RING seconds, with every shot. Each kill scores the killer's current
 * streak (kills chained less than CHAIN s apart): more kills score much more,
 * headshots and knife kills a little more. When a streak beats the best so far,
 * its stretch (from LEAD s before its first kill to TAIL s after its last) is
 * copied out of the ring once TAIL has passed.
 *
 * Playback reuses the killcam (match/replay.js): the recorded states are put in
 * the remotes' snapshot buffers (mine in the ghost's), the killcam draws them at
 * the replay time from the subject's eyes with their gun, and everything is put
 * back after.
 *
 *   potg.reset()                     a match starts
 *   potg.kill(killer, victim, info)  party kill event (ids are party ids)
 *   potg.noteFire(id, weapon, kind)  a remote player's shot
 *   potg.play(onDone)                at the end: plays the best (or calls onDone at once)
 *   potg.best                        { pid, name, score, kills, t0, t1 } or null
 */
import { SnapshotBuffer } from './interp.js';

const RING = 14; // s kept for everyone
const CHAIN = 4.5; // s between kills that still make one streak
const LEAD = 2.6; // s shown before the first kill
const TAIL = 1.4; // s shown after the last kill
const MAX_LEN = 13; // s at most
const HZ = 20;
const INTRO = 1.9; // s the title card shows over the first frame

const CSS = `
.ow-potg { position: fixed; inset: 0; z-index: 32; pointer-events: none; display: none; }
.ow-potg.on { display: block; }
.ow-potg .card { position: absolute; left: 0; right: 0; top: 34%; display: flex; flex-direction: column; align-items: center; gap: 6px;
  transform: skewX(-8deg); transition: opacity .35s ease, transform .35s ease; }
.ow-potg .card small { padding: 6px 22px; background: var(--sel, #3fd8f2); color: #0f1522; font: 800 clamp(16px, 2.6vw, 26px) var(--ff-d); letter-spacing: .22em; }
.ow-potg .card b { padding: 4px 30px; background: rgba(15,21,34,.88); color: #fff; font: 900 clamp(34px, 7vw, 84px)/1.05 var(--ff-d); letter-spacing: .04em;
  border-left: 6px solid var(--go, #d8f34c); text-shadow: 0 2px 0 rgba(0,0,0,.4); max-width: 90vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-potg .card span { font: 700 clamp(13px, 1.8vw, 18px) var(--ff-d); letter-spacing: .2em; color: var(--go, #d8f34c); text-shadow: 0 1px 3px rgba(0,0,0,.7); }
.ow-potg.play .card { opacity: 0; transform: skewX(-8deg) translateY(-30px); }
.ow-potg .skip { position: absolute; right: 18px; bottom: 18px; pointer-events: auto; min-height: 44px; padding: 0 20px; border: 1px solid rgba(255,255,255,.35);
  border-radius: 0; background: rgba(15,21,34,.75); color: #fff; font: 800 16px var(--ff-d); letter-spacing: .16em; }
.ow-potg-on .ow-chat-btn, .ow-potg-on .ow-chat-bar, .ow-potg-on .ow-sb-btn, .ow-potg-on .ow-hud, .ow-potg-on .ow-touch, .ow-potg-on .ow-minimap,
.ow-potg-on .ow-compass, .ow-potg-on .ow-killfeed, .ow-potg-on .ow-feed, .ow-potg-on .ow-banner { visibility: hidden !important; }
.ow-killcam.potg { box-shadow: inset 0 0 0 4px rgba(63,216,242,.8), inset 0 0 90px rgba(63,216,242,.22); }
.ow-killcam.potg .tag { background: rgba(15,21,34,.88); border-left: 4px solid var(--go, #d8f34c); }
.ow-killcam.potg .bar i { background: var(--sel, #3fd8f2); }
`;

/** How much one kill is worth. */
function killValue(k) {
  return 1 + (k.headshot ? 0.3 : 0) + (k.weapon === 'knife' ? 0.5 : 0);
}

export class PotgSystem {
  static id = 'potg';
  static deps = ['opponent', 'killcam'];

  init(ctx) {
    this.ctx = ctx;
    this.playing = false;
    this.reset();
    this._offStart = ctx.events.on('match:start', () => this.reset());
    this._offFire = ctx.events.on('weapon:fire', (e) => {
      // my own shots (a remote's, and the killcam's replayed ones, are `remote`)
      if (e.remote || this.playing || typeof e.weapon !== 'object') return;
      this._shots.push({ t: ctx.time.raw, id: 'me', weapon: e.weapon?.id ?? 'rifle', kind: e.kind ?? 'light' });
    });
    if (typeof document !== 'undefined') {
      const st = document.createElement('style');
      st.textContent = CSS;
      document.head.appendChild(st);
      this.el = document.createElement('div');
      this.el.className = 'ow-potg';
      this.el.dataset.act = 'potg';
      const card = document.createElement('div');
      card.className = 'card';
      const sm = document.createElement('small');
      sm.textContent = 'PLAY OF THE GAME';
      this.nameEl = document.createElement('b');
      this.noteEl = document.createElement('span');
      card.append(sm, this.nameEl, this.noteEl);
      const skip = document.createElement('button');
      skip.className = 'skip';
      skip.type = 'button';
      skip.textContent = 'SKIP ▸';
      skip.dataset.act = 'potg-skip';
      skip.dataset.hud = '1';
      skip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.skip();
      });
      this.el.append(card, skip);
      (document.getElementById('ui') ?? document.body).appendChild(this.el);
    }
  }

  /** A new match: forget everything. */
  reset() {
    this.cancel();
    this._ring = new Map(); // pid -> [{t, s}]
    this._shots = []; // [{t, id, weapon, kind}]
    this._kills = []; // [{t, pid, headshot, weapon}]
    this._pending = null;
    this.best = null;
    this._next = 0;
  }

  /**
   * A kill (party ids). `me` is my party id; `name` the killer's display name.
   * Suicides and falls don't count.
   */
  kill(killer, victim, { me, name = '', headshot = false, weapon = '' } = {}) {
    if (killer == null || killer === victim || this.playing) return;
    const t = this.ctx.time.raw;
    const pid = killer === me ? 'me' : killer;
    this._kills.push({ t, pid, headshot: !!headshot, weapon: String(weapon ?? '') });
    // the killer's streak ending with this kill
    const mine = this._kills.filter((k) => k.pid === pid);
    const streak = [mine[mine.length - 1]];
    for (let i = mine.length - 2; i >= 0 && streak[0].t - mine[i].t < CHAIN; i--) streak.unshift(mine[i]);
    const n = streak.length;
    const score = streak.reduce((a, k) => a + killValue(k), 0) * (1 + 0.5 * (n - 1));
    const top = Math.max(this.best?.score ?? 0, this._pending?.score ?? 0);
    if (score <= top) return;
    let t0 = streak[0].t - LEAD;
    const t1 = t + TAIL;
    if (t1 - t0 > MAX_LEN) t0 = t1 - MAX_LEN;
    this._pending = { pid, name, score, kills: n, headshots: streak.filter((k) => k.headshot).length, t0, t1 };
  }

  /** A remote player's shot (the party calls this beside the killcam's). */
  noteFire(id, weapon, kind = 'light') {
    if (this.playing) return;
    this._shots.push({ t: this.ctx.time.raw, id, weapon: typeof weapon === 'string' ? weapon : 'rifle', kind });
  }

  update(dt, ctx) {
    if (this.playing) {
      this._playStep(ctx);
      return;
    }
    const now = ctx.time.raw;
    if (now >= this._next) {
      this._next = now + 1 / HZ;
      this._recordAll(now);
    }
    if (this._pending && now >= this._pending.t1) this._capture();
  }

  _recordAll(now) {
    const opp = this.ctx.peek('opponent');
    const pl = this.ctx.peek('player');
    const m = pl?.movement;
    const pos = pl?.position;
    if (m && pos) {
      const w = this.ctx.peek('melee')?.active ? 'knife' : this.ctx.peek('weapons')?.activeId ?? 'rifle';
      this._push('me', now, {
        x: pos.x, y: pos.y, z: pos.z, yaw: m.yaw, pitch: m.pitch, alive: !pl.dead, air: !m.grounded,
        crouch: m.stance !== 'stand', ln: m.leanAmount ?? 0, w, rl: !!this.ctx.peek('weapons')?.reloading,
      });
    }
    for (const [id, r] of opp?.party ?? []) this._push(id, now, { ...r._s });
    // trim
    const cut = now - RING;
    for (const list of this._ring.values()) {
      let i = 0;
      while (i < list.length - 2 && list[i].t < cut) i++;
      if (i) list.splice(0, i);
    }
    let j = 0;
    while (j < this._shots.length && this._shots[j].t < cut) j++;
    if (j) this._shots.splice(0, j);
    let k = 0;
    while (k < this._kills.length && this._kills[k].t < now - 60) k++;
    if (k) this._kills.splice(0, k);
  }

  _push(id, t, s) {
    let list = this._ring.get(id);
    if (!list) this._ring.set(id, (list = []));
    list.push({ t, s });
  }

  /** Copy the pending stretch out of the ring: it is the best play now. */
  _capture() {
    const p = this._pending;
    this._pending = null;
    if (!p) return;
    const frames = new Map();
    for (const [id, list] of this._ring) {
      const f = list.filter((x) => x.t >= p.t0 - 0.2 && x.t <= p.t1 + 0.2);
      if (f.length >= 2) frames.set(id, f);
    }
    if (!frames.get(p.pid)) return; // never saw them (joined late): keep the old best
    const t0 = Math.max(p.t0, frames.get(p.pid)[0].t);
    this.best = { ...p, t0, frames, shots: this._shots.filter((s) => s.t >= t0 && s.t <= p.t1) };
  }

  /**
   * The match is over: play the best play, then call onDone (at once when there
   * is none). Returns true when one plays.
   */
  play(onDone) {
    if (this._pending) this._capture();
    const b = this.best;
    const opp = this.ctx.peek('opponent');
    const kc = this.ctx.peek('killcam');
    if (!b || !opp || !kc || (b.pid !== 'me' && !opp.party.get(b.pid))) {
      onDone?.();
      return false;
    }
    kc.stop();
    kc.unfollow?.();
    // the recorded states go into the buffers the killcam draws from
    this._saved = new Map();
    const bufOf = (list) => {
      const buf = new SnapshotBuffer();
      buf._buf = list.map((x) => ({ t: x.t, s: x.s }));
      return buf;
    };
    for (const [id, r] of opp.party) {
      this._saved.set(id, r.buffer);
      const list = b.frames.get(id);
      r.buffer = list ? bufOf(list) : new SnapshotBuffer();
      if (!list) r.avatar.root.visible = false;
    }
    const ghost = opp.ghost();
    this._ghostBuf = ghost.buffer;
    ghost.buffer = b.frames.get('me') ? bufOf(b.frames.get('me')) : new SnapshotBuffer();
    const subject = b.pid === 'me' ? ghost : opp.party.get(b.pid);
    const shots = b.shots.map((s) => ({ ...s, id: s.id === 'me' ? 'me' : s.id }));
    this.playing = true;
    this._onDone = onDone;
    this._introUntil = this.ctx.time.raw + INTRO;
    const ok = kc.replay({ subject, t0: b.t0, t1: b.t1, shots, label: `PLAY OF THE GAME · ${b.name}`, mode: 'potg', onEnd: () => this._finish() });
    if (!ok) {
      this._finish();
      return false;
    }
    kc.paused = true; // the title card shows over the first frame
    if (this.el) {
      this.nameEl.textContent = b.name || 'PLAYER';
      this.noteEl.textContent = b.kills >= 2 ? `${b.kills} KILLS` : b.headshots ? 'HEADSHOT' : '';
      this.el.classList.remove('play');
      this.el.classList.add('on');
      document.body.classList.add('ow-potg-on');
    }
    return true;
  }

  _playStep(ctx) {
    if (this._introUntil != null && ctx.time.raw >= this._introUntil) {
      this._introUntil = null;
      const kc = ctx.peek('killcam');
      if (kc) {
        kc.paused = false;
        kc._lastRaw = ctx.time.raw;
      }
      this.el?.classList.add('play');
    }
  }

  skip() {
    if (!this.playing) return;
    this.ctx.peek('killcam')?.stop(); // its onEnd finishes here
  }

  /** Stop without calling onDone (leaving, a new match). */
  cancel() {
    if (!this.playing) return;
    this._onDone = null;
    this.ctx.peek('killcam')?.stop();
  }

  _finish() {
    if (!this.playing) return;
    this.playing = false;
    this._introUntil = null;
    const opp = this.ctx.peek('opponent');
    if (opp && this._saved) {
      for (const [id, buf] of this._saved) {
        const r = opp.party.get(id);
        if (r) r.buffer = buf;
      }
      if (this._ghostBuf) opp.ghost().buffer = this._ghostBuf;
      opp._ghost?.avatar.hide();
    }
    this._saved = null;
    this._ghostBuf = null;
    this.el?.classList.remove('on', 'play');
    if (typeof document !== 'undefined') document.body.classList.remove('ow-potg-on');
    const done = this._onDone;
    this._onDone = null;
    done?.();
  }

  dispose() {
    this.cancel();
    this._offFire?.();
    this._offStart?.();
    this.el?.remove();
  }
}
