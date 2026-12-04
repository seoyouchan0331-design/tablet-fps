/**
 * Friends: a lasting friend list and party invites, with no server of our own.
 *
 *   - Each device gets a friend code once (8 characters, kept in localStorage)
 *     and, while the game is open, listens on the PeerJS id `tfpf-<code>`.
 *   - ADD FRIEND sends a request to that id; the other side accepts or
 *     declines. Accepted, both devices keep each other (localStorage), so
 *     the friendship stays across sessions until one removes it.
 *   - The list pings each friend (online or not, in a party or not).
 *   - INVITE: I open a party room if I'm not in one, then send its code;
 *     my friend gets a card with JOIN.
 *
 * Messages over a short-lived DataConnection (JSON), one request, one reply:
 *   {t:'add', code, name} -> {t:'ok', code, name} | {t:'no'}
 *   {t:'ping'}            -> {t:'pong', code, name, party?}
 *   {t:'inv', code, name, room} -> {t:'got'}
 *   {t:'rm', code}        -> {t:'got'}   (they removed me: I drop them too)
 */
import { iceServers, buildIceConfig } from './ice.js';
import { ROOM_ALPHABET } from './roomcode.js';

const KEY = 'tfps.friends.v1';
const NAME_KEY = 'tfps.name';
const PREFIX = 'tfpf-';
const ASK_MS = 6000;

export function makeFriendCode(bytes = crypto.getRandomValues(new Uint8Array(8))) {
  return [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
}
/** 'abcd-efgh' / 'ABCD EFGH' -> 'ABCDEFGH' (null if it is not a code). */
export function cleanFriendCode(s) {
  const c = String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 && [...c].every((ch) => ROOM_ALPHABET.includes(ch)) ? c : null;
}
export const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;

const load = () => {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (d && cleanFriendCode(d.code)) return { code: d.code, list: Array.isArray(d.list) ? d.list.filter((f) => cleanFriendCode(f?.code)) : [] };
  } catch { /* private mode */ }
  return { code: makeFriendCode(), list: [] };
};
const myName = () => {
  try { return (localStorage.getItem(NAME_KEY) || '').slice(0, 16) || 'Player'; } catch { return 'Player'; }
};
const clean = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 16) || 'Player';

const CSS = `
.ow-fr-open { position: fixed; right: max(16px, env(safe-area-inset-right)); top: max(14px, env(safe-area-inset-top)); z-index: 41;
  min-height: 44px; padding: 0 16px; border-radius: 22px; border: 2px solid rgba(61,242,255,.5); background: rgba(14,20,26,.9);
  color: #e8f4f8; font: 800 13px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .12em; display: none; }
.ow-fr-open.on { display: block; }
.ow-fr-open i { font-style: normal; color: #3df2ff; margin-left: 6px; }
.ow-fr { position: fixed; right: max(16px, env(safe-area-inset-right)); top: 66px; bottom: 16px; z-index: 42; width: min(360px, 92vw);
  display: none; flex-direction: column; gap: 10px; padding: 14px; border-radius: 16px; background: rgba(10,14,18,.96);
  border: 1px solid rgba(61,242,255,.35); color: #e8f4f8; font-family: "Inter","Helvetica Neue",Arial,sans-serif; overflow-y: auto; }
.ow-fr.on { display: flex; }
.ow-fr h3 { font-size: 16px; letter-spacing: .14em; display: flex; justify-content: space-between; align-items: center; }
.ow-fr .me { padding: 10px; border-radius: 10px; background: rgba(61,242,255,.08); font-size: 12px; color: #a9bcc4; }
.ow-fr .me b { display: block; font: 800 24px ui-monospace,monospace; color: #3df2ff; letter-spacing: .12em; margin-top: 2px; }
.ow-fr .add { display: flex; gap: 8px; }
.ow-fr input { flex: 1; min-width: 0; height: 44px; border-radius: 10px; border: 2px solid rgba(61,242,255,.4); background: #0d1418;
  color: #e8f4f8; font: 800 18px ui-monospace,monospace; letter-spacing: .12em; text-align: center; text-transform: uppercase; }
.ow-fr button { min-height: 40px; padding: 0 14px; border-radius: 20px; border: 2px solid rgba(61,242,255,.45); background: rgba(20,28,34,.9);
  color: #e8f4f8; font: 700 12px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .08em; }
.ow-fr button.primary { background: #3df2ff; color: #031015; border-color: #3df2ff; }
.ow-fr button:disabled { opacity: .45; }
.ow-fr .msg { min-height: 16px; font-size: 12px; color: #ffcf8a; }
.ow-fr .f { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.05); }
.ow-fr .dot { width: 10px; height: 10px; border-radius: 50%; background: #55606b; flex: none; }
.ow-fr .dot.on { background: #46e08a; box-shadow: 0 0 8px #46e08a; }
.ow-fr .nm { flex: 1; min-width: 0; }
.ow-fr .nm b { display: block; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-fr .nm span { font-size: 11px; color: #8fa0b0; }
.ow-fr .x { min-height: 32px; padding: 0 10px; border-color: rgba(255,120,100,.4); }
.ow-fr .empty { font-size: 13px; color: #8fa0b0; text-align: center; padding: 10px; }
.ow-fr-cards { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 60; display: flex; flex-direction: column; gap: 8px; width: min(420px, 92vw); }
.ow-fr-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; background: rgba(10,14,18,.96);
  border: 2px solid #3df2ff; color: #e8f4f8; font: 600 14px "Inter","Helvetica Neue",Arial,sans-serif; }
.ow-fr-card span { flex: 1; }
.ow-fr-card button { min-height: 40px; padding: 0 14px; border-radius: 20px; border: 2px solid rgba(61,242,255,.45); background: rgba(20,28,34,.9);
  color: #e8f4f8; font: 700 12px "Inter","Helvetica Neue",Arial,sans-serif; }
.ow-fr-card button.primary { background: #3df2ff; color: #031015; }
`;

export class FriendsSystem {
  static id = 'friends';
  static deps = [];

  init(ctx) {
    this.ctx = ctx;
    const d = load();
    this.code = d.code;
    this.list = d.list; // [{code, name}]
    this.status = new Map(); // code -> {online, party}
    this.peer = null;
    this._save();
    if (typeof document === 'undefined') return;
    this._ui();
    // listen once the page has settled (no peer for a test page that never shows the menu)
    this._listenAt = performance.now() + 1500;
  }

  // ------------------------------------------------------------- storage --
  _save() {
    try { localStorage.setItem(KEY, JSON.stringify({ code: this.code, list: this.list })); } catch { /* private mode */ }
  }

  _keep(code, name) {
    if (code === this.code) return;
    const f = this.list.find((x) => x.code === code);
    if (f) f.name = clean(name);
    else this.list.push({ code, name: clean(name) });
    this._save();
    this._render();
  }

  // ------------------------------------------------------------- network --
  async _makePeer(id) {
    const [{ Peer }, servers] = await Promise.all([import('peerjs'), iceServers(buildIceConfig())]);
    return new Peer(id, servers ? { debug: 0, config: { iceServers: servers } } : { debug: 0 });
  }

  /** Listen on my friend id while the game is open (retried if the line drops). */
  async _listen() {
    if (this.peer || this._opening || globalThis.__OFFLINE_TEST__) return;
    this._opening = true;
    try {
      const peer = await this._makePeer(PREFIX + this.code);
      this.peer = peer;
      peer.on('connection', (conn) => {
        conn.on('data', (m) => this._onMsg(m, (r) => { try { conn.send(r); } catch { /* gone */ } setTimeout(() => conn.close(), 500); }));
      });
      peer.on('error', (e) => {
        // my id is taken (this code open in another tab): stay quiet, retry later
        if (e?.type === 'unavailable-id' || e?.type === 'network' || e?.type === 'server-error') this._drop(30000);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch { this._drop(10000); } });
    } catch {
      this._drop(30000);
    } finally {
      this._opening = false;
    }
  }

  _drop(ms) {
    try { this.peer?.destroy(); } catch { /* gone */ }
    this.peer = null;
    this._listenAt = performance.now() + ms;
  }

  /** One request to a friend's id; resolves with their reply, or null (offline / no answer). */
  async _ask(code, msg) {
    if (!this.peer) await this._listen();
    const peer = this.peer;
    if (!peer || peer.destroyed) return null;
    return new Promise((resolve) => {
      let done = false;
      const end = (v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { conn.close(); } catch { /* gone */ }
        resolve(v);
      };
      const timer = setTimeout(() => end(null), ASK_MS);
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => conn.send(msg));
      conn.on('data', (r) => end(r && typeof r === 'object' ? r : null));
      conn.on('error', () => end(null));
      conn.on('close', () => end(null));
    });
  }

  _onMsg(m, reply) {
    if (!m || typeof m !== 'object') return;
    const code = cleanFriendCode(m.code);
    if (m.t === 'ping') return reply({ t: 'pong', code: this.code, name: myName(), party: this._roomCode() });
    if (!code) return;
    const name = clean(m.name);
    if (m.t === 'add') {
      if (this.list.some((f) => f.code === code)) {
        this._keep(code, name);
        return reply({ t: 'ok', code: this.code, name: myName() });
      }
      this._card(`${name} wants to be friends`, [
        ['ACCEPT', true, () => { this._keep(code, name); reply({ t: 'ok', code: this.code, name: myName() }); }],
        ['DECLINE', false, () => reply({ t: 'no' })],
      ], () => reply({ t: 'no' }));
    } else if (m.t === 'inv') {
      reply({ t: 'got' });
      if (!this.list.some((f) => f.code === code)) return; // only friends can invite
      const room = String(m.room ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (room.length !== 5 && room.length !== 4) return;
      this._card(`${name} invites you to ${room.length === 4 ? 'a 1v1' : 'a party'}`, [
        ['JOIN', true, () => this._joinParty(room)],
        ['LATER', false, () => {}],
      ]);
    } else if (m.t === 'rm') {
      reply({ t: 'got' });
      this.list = this.list.filter((f) => f.code !== code);
      this._save();
      this._render();
    }
  }

  _partyCode() {
    const p = this.ctx.peek('party');
    return p && p.phase !== 'off' && p.code && !p.offline ? p.code : null;
  }

  async _joinParty(room) {
    const p = this.ctx.peek('party');
    if (!p) return;
    if (room.length === 4) {
      // a 1v1 room
      if (p.phase !== 'off') p.leave();
      this.toggle(false);
      return this.ctx.peek('match')?.joinRoom(room);
    }
    if (p.code === room && p.phase !== 'off') return;
    if (p.phase !== 'off') p.leave();
    this.toggle(false);
    await p.join(room);
  }

  // ------------------------------------------------------------- actions --
  async add(raw) {
    const code = cleanFriendCode(raw);
    if (!code) return this._msg('A friend code is 8 letters/numbers (like ABCD-EF23).');
    if (code === this.code) return this._msg("That's your own code.");
    this._msg('Sending a request…');
    const r = await this._ask(code, { t: 'add', code: this.code, name: myName() });
    if (r?.t === 'ok') {
      this._keep(code, r.name);
      this.status.set(code, { online: true, party: null });
      this._render();
      this._msg(`${clean(r.name)} is now your friend.`);
    } else if (r?.t === 'no') this._msg('They declined.');
    else this._msg('No answer: they need the game open to accept.');
  }

  async remove(code) {
    this.list = this.list.filter((f) => f.code !== code);
    this.status.delete(code);
    this._save();
    this._render();
    this._ask(code, { t: 'rm', code: this.code });
  }

  /** The room I'm in that a friend can join: a party code (5) or my open 1v1 room (4). */
  _roomCode() {
    const M = this.ctx.peek('match');
    if (M?.role === 'host' && M.phase === 'connecting' && M.code) return M.code;
    return this._partyCode();
  }

  async invite(code) {
    const p = this.ctx.peek('party');
    const M = this.ctx.peek('match');
    if (!p) return;
    let room = this._roomCode();
    if (!room) {
      // not in a party yet: open one (it lives on the main menu), then invite
      if (p.phase !== 'off') p.leave(); // an offline room: open a real one
      this._msg('Opening a party…');
      M?.lobby?.toast?.('Opening a party…');
      this.toggle(false);
      const pr = M?.lobby?.prefs;
      await p.create();
      if (pr) p.setMenuPrefs?.(pr.mode === 'duel' ? pr : { ...pr });
      for (let i = 0; i < 80 && !(room = this._partyCode()); i++) await new Promise((r) => setTimeout(r, 250));
      if (!room) return this._msg('Could not open a party.');
    }
    const f = this.list.find((x) => x.code === code);
    const r = await this._ask(code, { t: 'inv', code: this.code, name: myName(), room });
    if (r) this.invited = [{ code, name: f?.name ?? 'Friend', room }, ...(this.invited ?? []).filter((x) => x.code !== code)].slice(0, 7);
    const t = r ? `Invite sent to ${f?.name ?? 'your friend'}` : `${f?.name ?? 'They'} did not answer: not online`;
    this._msg(t + '.');
    M?.lobby?.toast?.(t);
  }

  /** For the main menu's friends rail: online first. */
  menuList() {
    const now = performance.now();
    if (!this._railAt || now - this._railAt > 20000) {
      this._railAt = now;
      this.refresh().then(() => {
        const L = this.ctx.peek('match')?.lobby;
        if (L?.main && (L._page ?? 'play') === 'play' && !L.root.querySelector('.mm-pop')) L.showMenu();
      });
    }
    return this.list
      .map((f) => ({ code: f.code, name: f.name, online: !!this.status.get(f.code)?.online, party: this.status.get(f.code)?.party ?? null }))
      .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
  }

  async refresh() {
    await Promise.all(this.list.map(async (f) => {
      const r = await this._ask(f.code, { t: 'ping' });
      this.status.set(f.code, { online: !!r, party: r?.party ?? null });
      if (r?.name) f.name = clean(r.name);
    }));
    this._save();
    this._render();
  }

  // ------------------------------------------------------------------ UI --
  _ui() {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    const host = document.getElementById('ui') ?? document.body;
    this.btn = document.createElement('button');
    this.btn.className = 'ow-fr-open';
    this.btn.dataset.act = 'friends';
    this.btn.dataset.hud = '1';
    this.btn.addEventListener('click', () => this.toggle());
    this.panel = document.createElement('div');
    this.panel.className = 'ow-fr';
    this.panel.dataset.act = 'friends-panel';
    this.panel.dataset.hud = '1';
    this.cards = document.createElement('div');
    this.cards.className = 'ow-fr-cards';
    host.append(this.btn, this.panel, this.cards);
    this._render();
  }

  toggle(on = !this.panel?.classList.contains('on')) {
    if (!this.panel) return;
    this.panel.classList.toggle('on', on);
    if (on) {
      this._render();
      this.refresh();
    }
  }

  _msg(t) {
    this._lastMsg = t;
    if (this.msgEl) this.msgEl.textContent = t;
  }

  _render() {
    if (!this.panel) return;
    const online = this.list.filter((f) => this.status.get(f.code)?.online).length;
    this.btn.innerHTML = '';
    this.btn.append('FRIENDS');
    if (this.list.length) {
      const i = document.createElement('i');
      i.textContent = `${online}/${this.list.length}`;
      this.btn.append(i);
    }
    const P = this.panel;
    P.replaceChildren();
    const mk = (tag, cls, parent, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      parent.appendChild(n);
      return n;
    };
    const h = mk('h3', null, P, 'FRIENDS');
    mk('button', null, h, '✕').addEventListener('click', () => this.toggle(false));
    const me = mk('div', 'me', P, 'Your friend code: give it to a friend');
    mk('b', null, me, showCode(this.code));
    const add = mk('div', 'add', P);
    const input = mk('input', null, add);
    input.placeholder = 'ABCD-EF23';
    input.maxLength = 9;
    input.dataset.act = 'friend-code';
    input.autocapitalize = 'characters';
    const go = mk('button', 'primary', add, 'ADD');
    go.dataset.act = 'friend-add';
    go.addEventListener('click', () => this.add(input.value));
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.add(input.value); });
    this.msgEl = mk('div', 'msg', P, this._lastMsg ?? '');
    if (!this.list.length) mk('div', 'empty', P, 'No friends yet. Add one with their code: you stay friends until one of you removes the other.');
    for (const f of this.list) {
      const s = this.status.get(f.code);
      const row = mk('div', 'f', P);
      row.dataset.friend = f.code;
      mk('div', 'dot' + (s?.online ? ' on' : ''), row);
      const nm = mk('div', 'nm', row);
      mk('b', null, nm, f.name);
      mk('span', null, nm, s == null ? showCode(f.code) : s.online ? (s.party ? `Online · in party ${s.party}` : 'Online') : 'Offline');
      if (s?.party && s.party !== this._roomCode()) {
        const j = mk('button', null, row, 'JOIN');
        j.addEventListener('click', () => this._joinParty(s.party));
      }
      const inv = mk('button', 'primary', row, 'INVITE');
      inv.dataset.act = 'friend-invite';
      inv.disabled = !s?.online;
      inv.addEventListener('click', () => this.invite(f.code));
      const x = mk('button', 'x', row, '✕');
      x.title = 'Remove friend';
      x.addEventListener('click', () => {
        if (x.dataset.sure) this.remove(f.code);
        else { x.dataset.sure = '1'; x.textContent = 'REMOVE?'; }
      });
    }
  }

  /** A card at the top with buttons; `timeout` runs if nobody answers in 30 s. */
  _card(text, buttons, timeout = null) {
    const c = document.createElement('div');
    c.className = 'ow-fr-card';
    c.dataset.act = 'friend-card';
    const s = document.createElement('span');
    s.textContent = text;
    c.append(s);
    let done = false;
    const close = () => { done = true; c.remove(); };
    for (const [label, primary, fn] of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      if (primary) b.className = 'primary';
      b.addEventListener('click', () => { if (!done) { close(); fn(); } });
      c.append(b);
    }
    this.cards.append(c);
    setTimeout(() => { if (!done) { close(); timeout?.(); } }, 30000);
  }

  update() {
    if (!this.btn) return;
    // the button is up on the menus (main menu, party/duel lobby), not in a fight
    const party = this.ctx.peek('party');
    const match = this.ctx.peek('match');
    const menus = !!match?.lobby?.open && !match.lobby.main; // the main menu has its own friends rail
    if (this._menus !== menus) {
      this._menus = menus;
      this.btn.classList.toggle('on', menus);
      if (!menus) this.toggle(false);
    }
    if (!this.peer && !this._opening && this._listenAt != null && performance.now() > this._listenAt) {
      this._listenAt = null;
      this._listen();
    }
  }
}
