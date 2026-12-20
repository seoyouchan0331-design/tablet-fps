/**
 * PartySystem — rooms of 2-8 players: free-for-all or team deathmatch with
 * respawns, on any map.
 *
 * Star network: the room creator is the HOST (player 0). Guests (1..7) talk
 * only to the host. The host
 *   - runs the rules (party/rules.js), owns every player's HP,
 *   - validates hit claims (match/validate.js) and broadcasts damage, kills,
 *     respawns (with the spawn point it picked) and the end,
 *   - relays everyone's state 20 times a second in one batch per guest, and
 *     relays each shot as it happens.
 * Every side runs the same `_apply*` handlers for host events; the host just
 * calls them locally as well as sending them. As in the duel, a bullet that
 * hits a remote player on MY screen becomes a claim for the host, never
 * damage applied here.
 *
 * Transport: `?net=bc` BroadcastChannel tabs (tests), else PeerJS.
 */
import { HpLog } from '../weapons/twin.js';
import * as THREE from 'three';
import { openPartyHost, openPartyGuest, OfflineHub } from '../net/party.js';
import { makeRoomCode } from '../net/roomcode.js';
import { smoothRtt } from '../net/ice.js';
import { validateHit } from '../match/validate.js';
import { KNIFE } from '../weapons/knife.js';
import { ABILITIES } from '../weapons/abilities.js';
import { cleanKnock, knockMe, startBotKnock, knockBot, wallDamage } from '../weapons/knock.js';
import { ClockSync } from '../match/interp.js';
import { killcamAngles } from '../match/killcam.js';
import { applyDamage, MAX_HP } from '../opponent/hitbox.js';
import { FightLog } from '../stats/fightlog.js';
import { Deathmatch, PARTY_MODES, spawnCandidates, pickSpawn, isTeamMode, gunFor, HILL, botShotDamage } from './rules.js';
import { Bot, buildNav, BOT_LEVELS, spawnPoints } from './bots.js';
import { Demolition, bombSites } from './bomb.js';
import { BombPlay } from './bombplay.js';
import { guardFaces, bladeHeal, BLADE } from '../weapons/blade.js';
import { preyHeal } from '../weapons/prey.js';
import { KIT_MOVES } from '../weapons/abilities.js';
import { packState, unpackState, grappleState, grappleIn, maulState, maulIn, maulArmor, myMaulArmor } from './wire.js';
import { blastDamage, blastDist, blastWeapon, BLAST_KINDS } from '../weapons/grenades.js';
import { PACK } from '../world/healthpacks.js';
import { PowerHost } from '../weapons/orbital-host.js';

const PROTECT_S = 3; // spawn protection: matches Deathmatch's `protect`
import { insideXZ } from '../arena/shapes.js';
import { MAPS } from '../arena/layout.js';
import { curtainOut } from '../ui/theme.js';
import { PartyUI, playerName, names, levels, cleanName } from '../ui/party.js';
import { cleanSkins } from '../weapons/skins.js';
import { cleanChat } from '../ui/chat.js';
import { CombatReport } from '../ui/combatreport.js';
import { ResultsScreen, combatScore, pickCards } from '../ui/results.js';

const NAME_KEY = 'tfps.name';
const loadName = () => { try { return cleanName(localStorage.getItem(NAME_KEY)); } catch { return ''; } };
const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private mode */ } };

const STATE_HZ = 20;
const PING_S = 1;
/** Silence this long means a device is gone (a clean leave is seen at once, by the link). */
const SILENCE_S = 10;
const ERRORS = {
  'room-not-found': 'Party not found. Check the code and that the host is still in the room.',
  'room-full': 'That party is full (8 players).',
  'room-taken': 'That party code is in use. Try again.',
  'in-progress': 'That party is in a match. Join when it is back in the room.',
  timeout: "Couldn't connect — try again, or switch to another network.",
  network: "Couldn't reach the connection service. Check the internet connection.",
};

export class PartySystem {
  static id = 'party';
  static deps = ['player', 'weapons', 'opponent', 'ui', 'physics', 'match'];

  async init(ctx) {
    this.ctx = ctx;
    this.net = new URLSearchParams(globalThis.location?.search ?? '').get('net') ?? 'peer';
    this.phase = 'off'; // off | connecting | lobby | match | results
    this.host = false;
    this.me = -1;
    this.code = null;
    this.link = null; // host: hub, guest: link to the host
    this._flog = new FightLog(); // the host's play log for weapon balance (stats/fightlog.js)
    this.settings = { mode: 'ffa', map: 'town', scoreLimit: PARTY_MODES.ffa.def, timeLimit: 300, aimAssist: 'low', botLevel: 'normal' };
    /** @type {Map<number, {id:number, team:number, ready:boolean, primary:string, peer?:string}>} */
    this.players = new Map();
    this.rules = null; // host only
    this.hp = {};
    this.alive = {};
    this.live = false;
    this._seq = 0;
    this._shots = new Map(); // id -> Map(seq -> {t, prev})
    this._lastShot = new Map(); // id -> t
    this._hitCount = new Map(); // `${id}:${seq}` -> hits taken
    this._latest = new Map(); // host: id -> newest state
    this._fresh = new Map(); // host: states received since the last batch
    this._seen = new Map(); // everyone: the newest state seen of each player (a takeover starts from it)
    this._clocks = new Map(); // id -> ClockSync
    this._stateAcc = 0;
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._from = new THREE.Vector3();
    this._cr = new Map(); // BOMB combat report: enemy id -> what we traded this round
    this._report = new CombatReport(document.getElementById('ui') ?? document.body, { nameOf: (id) => playerName(id) });
    this.ui = new PartyUI(document.getElementById('ui') ?? document.body, {
      ready: (primary) => this._send({ type: 'p.ready', primary }, true),
      settings: (s) => this._changeSettings(s),
      team: (t) => this._send({ type: 'p.team', team: t }, true),
      bot: (n) => (n > 0 ? this._addBot() : this._removeBot()),
      secondary: (id) => { const w = this.ctx.peek('weapons'); if (w) w.secondaryPick = id; },
      name: (n) => {
        saveName(n);
        this._send({ type: 'p.name', name: n, lv: this._myLv(), sk: this._mySkins() }, true);
      },
      again: () => this._backToRoom(),
      leave: () => this.leave(),
    });
    this._offHit = ctx.events.prepend('damage:dealt', (e) => this._onLocalHit(e));
    this._offFire = ctx.events.on('weapon:fire', (e) => this._onLocalFire(e));
    this._nades = new Map(); // grenade id -> thrower id (host)
    this._offNade = ctx.events.on('grenade:throw', (e) => this._onLocalNade(e));
    this._offBoom = ctx.events.on('grenade:explode', (e) => this._onBoom(e));
    this._offDet = ctx.events.on('grenade:det', (e) => this._onLocalDet(e));
    this._offFall = ctx.events.on('player:fall', (e) => this._onLocalFall(e));
    this._hpLog = new HpLog();
    // REWIND (FLICKER): the host owns health, so it heals from its own record
    // thrown by a punch into a wall: the host books its damage
    this._offKnockWall = ctx.events.on('player:knock-wall', (e) => {
      if (this.phase !== 'match') return;
      const q = e.position, p = [q.x, q.y + 1.1, q.z];
      if (this.host) this._hostWallSlam(this.me, p);
      else this._send({ type: 'p.kbw', p });
    });
    this._offRewind = ctx.events.on('player:rewind', (e) => {
      if (this.phase !== 'match' || !this.live) return;
      e.handled = true;
      if (this.host) this._hostRewind(this.me);
      else this._send({ type: 'p.rw' });
    });
    this._onPageHide = () => this.link?.close();
    globalThis.addEventListener?.('pagehide', this._onPageHide);
  }

  _myLv() {
    return this.ctx.peek('stats')?.level ?? 1;
  }

  /** My skins as the others see them: { gun: id, knife: id }. */
  _mySkins() {
    const s = this.ctx.settings;
    return cleanSkins({ ...(s?.weaponSkins ?? {}), knife: s?.knifeSkin });
  }

  /** The inventory changed a skin: tell the party (the host updates its own entry). */
  skinsChanged() {
    if (this.phase === 'off' || this.offline) return;
    this._send({ type: 'p.name', name: loadName(), lv: this._myLv(), sk: this._mySkins() }, true);
  }

  /** Every party player's robot wears their skins. */
  _applySkins() {
    const opp = this.ctx.peek('opponent');
    if (!opp) return;
    for (const p of this.players.values()) if (p.id !== this.me) opp.get(p.id)?.avatar?.setSkins?.(p.sk);
  }

  get active() {
    return this.phase !== 'off';
  }

  // ------------------------------------------------------------------ flow --
  async create() {
    this.host = true;
    this.me = 0;
    this.code = makeRoomCode(undefined, 5);
    this.phase = 'connecting';
    this._enterParty();
    this._menuToast('Opening a party…');
    try {
      this._abort = new AbortController();
      this.link = await openPartyHost(this.net, this.code, { signal: this._abort.signal });
      this.offline = false;
    } catch (err) {
      if (this.phase !== 'connecting') return;
      if (err.message === 'cancelled') return this._exit();
      // no connection service (no internet, or a page that may not open
      // connections): the room still works for bots, just nobody can join
      this.link = new OfflineHub();
      this.offline = true;
      this._offlineWhy = `${ERRORS[err.message] ?? err.message}${err.detail ? ` (${err.detail})` : ''}`;
    }
    this.gen = 0;
    this.hostId = 0;
    this._wireHub(this.link);
    this._attachChat();
    this.players.set(0, { id: 0, team: 0, ready: false, primary: 'rifle', name: loadName(), lv: this._myLv(), sk: this._mySkins() });
    this.phase = 'lobby';
    this._broadcastRoster();
  }

  /** A room with bots only, no network needed (the menu's VS BOTS). */
  async createOffline() {
    this.host = true;
    this.me = 0;
    this.code = 'BOTS';
    this.phase = 'connecting';
    this._enterParty();
    this.link = new OfflineHub();
    this.offline = true;
    this._offlineWhy = '';
    this.gen = 0;
    this.hostId = 0;
    this._wireHub(this.link);
    this._attachChat();
    this.players.set(0, { id: 0, team: 0, ready: false, primary: 'rifle', name: loadName(), lv: this._myLv(), sk: this._mySkins() });
    this.phase = 'lobby';
    this._addBot();
    this._addBot();
    this._addBot();
    this._broadcastRoster(false);
  }

  /**
   * Straight into an offline match against bots (the dev panel's SOLO
   * buttons): mode, map, how many bots.
   */
  async startSolo({ mode = 'ffa', map = 'town', bots = 3, level, coop = false, primary } = {}) {
    if (this.phase !== 'off') this.leave();
    await this.createOffline();
    while ([...this.players.values()].filter((p) => p.bot).length > bots) this._removeBot();
    while ([...this.players.values()].filter((p) => p.bot).length < bots) this._addBot();
    this._changeSettings({ ...this.settings, mode, map, scoreLimit: PARTY_MODES[mode]?.def, botLevel: level ?? this.settings.botLevel, coop });
    if (level) this.setBotLevel(level);
    if (coop) for (const p of this.players.values()) p.team = p.bot ? 1 : 0;
    this._send({ type: 'p.ready', primary: primary ?? this._primary ?? this.ui.primary ?? 'rifle' }, true);
  }

  /** Bot difficulty now, for the bots already playing too (dev panel). */
  setBotLevel(level) {
    this.settings.botLevel = level;
    for (const b of this._bots?.values() ?? []) b.skill = BOT_LEVELS[level] ?? b.skill;
  }

  async join(code) {
    this.host = false;
    this.code = code;
    this.phase = 'connecting';
    this._enterParty();
    this._menuToast(`Joining party ${code}…`);
    try {
      this._abort = new AbortController();
      this.link = await openPartyGuest(this.net, code, { signal: this._abort.signal });
    } catch (err) {
      if (this.phase === 'connecting') this._exit(ERRORS[err.message] ?? String(err.message));
      return;
    }
    this.gen = 0;
    this.hostId = 0;
    this._wireGuest(this.link);
    this._attachChat();
    this.phase = 'lobby';
  }

  _wireHub(hub) {
    this._heard = new Map();
    hub.onJoin((peer) => this._hostJoin(peer));
    hub.onLeave((peer) => this._hostLeave(peer));
    hub.onMessage((peer, m) => {
      if (m?.type === 'p.rejoin') return this._hostRejoin(peer, m);
      const id = this._idOf(peer);
      if (id == null) return;
      this._heard.set(id, performance.now() / 1000);
      this._hostMessage(id, m);
    });
  }

  _wireGuest(link) {
    this._lastHeard = performance.now() / 1000;
    link.onMessage((m) => {
      this._lastHeard = performance.now() / 1000;
      this._guestMessage(m);
    });
    link.onClose(() => {
      if (this.link !== link) return;
      this.link = null;
      this._hostLost();
    });
    setTimeout(() => link.route?.().then((r) => { this.route = r; }), 1500);
  }

  // ------------------------------------------------------- host migration --
  /**
   * The host is gone. The remaining human with the lowest id takes over:
   * it re-opens the room under the next generation of the code and picks
   * the match up from what everybody knew (scores, clock, who is alive,
   * bots where they were last seen); the others reconnect to it and keep
   * their ids. If the chosen one never shows up, the next in line tries.
   */
  async _hostLost() {
    if (this._migrating || this.phase === 'off') return;
    this._migrating = true;
    const old = this.hostId;
    this.players.delete(old);
    this.ctx.peek('opponent')?.remove(old);
    this.alive[old] = false;
    const line = [...this.players.values()].filter((p) => !p.bot).map((p) => p.id).sort((a, b) => a - b);
    const gen = (this.gen ?? 0) + 1;
    const ui = this.ctx.peek('ui');
    for (const next of line) {
      if (this.phase === 'off') break;
      if (next === this.me) {
        ui?.banner?.show('The host left', 'You are the new host');
        if (await this._becomeHost(gen)) {
          this._migrating = false;
          return;
        }
        break;
      }
      ui?.banner?.show('The host left', `${playerName(next)} takes over…`);
      if (await this._rejoin(gen, next)) {
        this._migrating = false;
        return;
      }
      // they never opened the room: drop them and try the next in line
      this.players.delete(next);
      this.ctx.peek('opponent')?.remove(next);
    }
    this._migrating = false;
    this._exit('The host left the party.');
  }

  async _becomeHost(gen) {
    let hub;
    try {
      hub = await openPartyHost(this.net, this.code, { gen });
    } catch {
      return false;
    }
    if (this.phase === 'off') {
      hub.close();
      return false;
    }
    this.link = hub;
    this.gen = gen;
    this.host = true;
    this.hostId = this.me;
    for (const p of this.players.values()) delete p.peer;
    this._wireHub(hub);
    this._chatAt = new Map();
    this._rejoinUntil = performance.now() / 1000 + 20;
    if (this.phase === 'match' || this.phase === 'results') {
      const wall = performance.now() / 1000;
      this.rules = this._makeRules();
      const bp = this._bombPlay;
      this.rules.restore({
        wins: bp?.wins, round: bp?.round, attack: bp?.attack,
        state: this.phase === 'results' ? 'end' : this.live ? 'live' : 'countdown',
        timeLeft: this.live && this._roundEndsAt ? Math.max(1, this._roundEndsAt - wall) : this.live ? this.settings.timeLimit : 1,
        players: [...this.players.values()].map((p) => ({ id: p.id, team: p.team, kills: this._scores?.[p.id]?.[0] ?? 0, deaths: this._scores?.[p.id]?.[1] ?? 0, assists: this._scores?.[p.id]?.[2] ?? 0, alive: this.alive[p.id] !== false })),
        zone: this.settings.mode === 'koth' ? this._teams : undefined,
      });
      for (const [id, st] of this._seen) if (this.players.has(id)) this._latest.set(id, st);
      // the bots carry on from where they were last seen
      this._startBots({});
      for (const [id, b] of this._bots) {
        const st = this._seen.get(id);
        if (st) b.place(st.x, st.z, st.yaw, st.y);
        if (this.settings.mode === 'gun') b.weapon = this._botWeapon(gunFor(this._scores?.[id]?.[0] ?? 0));
      }
      if (this.phase === 'results' && this._lastEnd) this._showResults();
    }
    this._broadcastRoster(false);
    return true;
  }

  async _rejoin(gen, hostId) {
    const until = performance.now() / 1000 + 15;
    while (performance.now() / 1000 < until && this.phase !== 'off') {
      try {
        const link = await openPartyGuest(this.net, this.code, { gen, timeout: 5000 });
        if (this.phase === 'off') {
          link.close();
          return false;
        }
        this.link = link;
        this.gen = gen;
        this.host = false;
        this.hostId = hostId;
        this._wireGuest(link);
        link.send({ type: 'p.rejoin', id: this.me });
        return true;
      } catch {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
    return false;
  }

  /** New host: someone from the old room is back. */
  _hostRejoin(peer, m) {
    const p = this.players.get(m.id);
    if (!p || p.bot || p.peer || p.id === this.me) return this._hostJoin(peer, true);
    p.peer = peer;
    this._heard.set(p.id, performance.now() / 1000);
    this.link.send(peer, { type: 'p.welcome', you: p.id, code: this.code });
    this._broadcastRoster(false);
  }

  leave() {
    this.ctx.peek('potg')?.cancel();
    this._migrating = false;
    this._rejoinUntil = 0;
    this._abort?.abort();
    const l = this.link;
    this.link = null;
    l?.close();
    this._exit();
  }

  /** Take over the screen from the duel menu. */
  _enterParty() {
    // the main menu is the party's room: it stays up until a match starts
    const match = this.ctx.peek('match');
    if (match && match.phase !== 'menu') match.showMenu();
    else if (match && !match.lobby.main) match.lobby.showMenu(); // from the code screen
    this.ctx.peek('player')?.setControlEnabled?.(false);
  }

  _menuToast(t) {
    this.ctx.peek('match')?.lobby?.toast?.(t);
  }

  /** The room on the main menu: redrawn whenever the roster or the settings change. */
  _menuRefresh() {
    const M = this.ctx.peek('match');
    if (!M || this.phase !== 'lobby') return;
    if (M.phase !== 'menu') return M.showMenu();
    if (M.lobby.main) M.lobby.showMenu();
  }

  /** For the menu: who is in my party and what the leader picked (null when alone). */
  menuState() {
    if (this.phase !== 'lobby' || this.offline) return null;
    const s = this.settings;
    const bots = [...this.players.values()].filter((p) => p.bot);
    return {
      host: this.host, me: this.me, hostId: this.hostId ?? 0, code: this.code,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.bot ? p.name : playerName(p.id), lv: p.lv, bot: !!p.bot, team: p.team })),
      prefs: {
        mode: s.menu ?? (s.mode === 'bomb' ? 'bomb' : 'party'),
        sub: s.mode === 'bomb' ? 'ffa' : s.mode,
        map: s.map, bots: bots.length, level: s.botLevel ?? 'normal',
      },
    };
  }

  /** The leader changed something on the menu: the room follows (mode, map, bots). */
  setMenuPrefs(pr) {
    if (!this.host || this.phase !== 'lobby' || this.offline) return;
    this._applyPrefs(pr);
  }

  _applyPrefs(pr) {
    const mode = pr.mode === 'party' ? pr.sub : pr.mode === 'bomb' ? 'bomb' : 'tdm';
    const humans = [...this.players.values()].filter((p) => !p.bot).length;
    const want = pr.mode === 'duel' ? 0 : Math.max(pr.mode === 'bots' || humans < 2 ? 1 : 0, Math.min(8 - humans, pr.bots));
    while ([...this.players.values()].filter((p) => p.bot).length > want && this._removeBot(false));
    while ([...this.players.values()].filter((p) => p.bot).length < want && this.players.size < 8) this._addBot(false);
    this._changeSettings({ ...this.settings, mode, map: pr.map, scoreLimit: mode === this.settings.mode ? this.settings.scoreLimit : PARTY_MODES[mode]?.def, botLevel: pr.level, menu: pr.mode, coop: pr.mode === 'bots' }, false);
    this.setBotLevel(pr.level);
  }

  /** START from the leader: teams are dealt, everyone is ready, the match begins. */
  goMatch(pr) {
    if (!this.host || this.phase !== 'lobby') return;
    this._applyPrefs(pr);
    const humans = [...this.players.values()].filter((p) => !p.bot).sort((a, b) => a.id - b.id);
    const bots = [...this.players.values()].filter((p) => p.bot);
    if (this.settings.coop) {
      for (const p of humans) p.team = 0;
      for (const b of bots) b.team = 1;
    } else {
      // like a party queueing together: friends on one side (up to half the room), bots fill the rest
      const cap = Math.ceil(this.players.size / 2);
      humans.forEach((p, i) => { p.team = i < cap ? 0 : 1; });
      for (const b of bots) b.team = 2; // not counted while dealing
      for (const b of bots) b.team = this._smallerTeam(b.id);
    }
    if (this.players.size < 2) return this._menuToast('Add a bot or invite a friend first.');
    const me = this.players.get(this.me);
    if (me) me.primary = this._myPrimary();
    for (const p of this.players.values()) p.ready = true;
    this._broadcastRoster();
  }

  /** DUEL with the one friend in my party: a 1v1 room, and they are sent its code. */
  async startDuel() {
    const M = this.ctx.peek('match');
    if (!this.host || !M) return;
    M.createRoom();
    for (let i = 0; i < 40 && !(M.phase === 'connecting' && M.code); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1200)); // the room's id registers first
    if (M.code) this.link?.broadcast({ type: 'p.duel', code: M.code });
  }

  _myPrimary() {
    return this._primary ?? this.ctx.peek('match')?.lobby?.primary ?? 'rifle';
  }

  /** My gun for party matches (the menu's LOADOUT). */
  setPrimary(id) {
    this._primary = id;
    if (this.phase === 'lobby') this._send({ type: 'p.loadout', primary: id }, true);
  }

  // ------------------------------------------------------------------ chat --
  _attachChat() {
    this._chatAt = new Map(); // host: id -> last line time (rate limit)
    this.ctx.peek('chat')?.attach({
      team: isTeamMode(this.settings.mode),
      send: (text, team) => {
        if (this.host) this._hostChat(this.me, text, team);
        else this.link?.send({ type: 'p.chat', text, team });
      },
    });
  }

  /** Host: a line from player `id` -> everyone (ALL) or the sender's team (TEAM). */
  _hostChat(id, raw, team) {
    const from = this.players.get(id);
    const text = cleanChat(raw);
    if (!from || !text) return;
    const now = performance.now() / 1000;
    if (now - (this._chatAt.get(id) ?? -1) < 0.5) return; // one line every half second
    this._chatAt.set(id, now);
    const toTeam = !!team && isTeamMode(this.settings.mode);
    const out = { type: 'p.chat', id, text, team: toTeam };
    for (const p of this.players.values()) {
      if (!p.peer || (toTeam && p.team !== from.team)) continue;
      this.link.send(p.peer, out);
    }
    if (!toTeam || this.players.get(this.me)?.team === from.team) this._applyChat(out);
  }

  _applyChat(m) {
    if (!Number.isInteger(m.id)) return;
    const p = this.players.get(m.id);
    const tm = isTeamMode(this.settings.mode);
    const color = m.id === this.me ? '#3df2ff' : tm ? (p?.team === this.players.get(this.me)?.team ? '#3df2ff' : '#ff7a52') : '#ffd25a';
    this.ctx.peek('chat')?.receive({ from: playerName(m.id), text: m.text, team: !!m.team, mine: m.id === this.me, color });
  }

  /** Back to the main menu (with a message). */
  _exit(msg = '') {
    this.ctx.peek('chat')?.detach();
    this._teardownMatch();
    this.phase = 'off';
    this.players.clear();
    this.ui.hide();
    this.ui.hideBoard();
    this.ui.clearFeed();
    this.ctx.peek('opponent')?.clearParty();
    this.ctx.peek('match')?.showMenu(msg);
  }

  // ----------------------------------------------------------- host: room --
  _idOf(peer) {
    for (const p of this.players.values()) if (p.peer === peer) return p.id;
    return null;
  }

  _hostJoin(peer, now = false) {
    if (!now && performance.now() / 1000 < (this._rejoinUntil ?? 0)) {
      // right after a migration most arrivals are players coming back: give them a moment to say so
      setTimeout(() => { if (this._idOf(peer) == null && this.link) this._hostJoin(peer, true); }, 1500);
      return;
    }
    const late = this.phase === 'match' && this.rules && this.rules.state !== 'end';
    if (this.phase !== 'lobby' && !late) {
      // the results screen: come back in a moment
      this.link.send(peer, { type: 'p.busy' });
      setTimeout(() => this.link?.kick(peer), 200);
      return;
    }
    if (this.players.size >= 8 && !this._removeBot(false)) {
      this.link.send(peer, { type: 'p.full' });
      setTimeout(() => this.link?.kick(peer), 200);
      return;
    }
    let id = 1;
    while (this.players.has(id)) id++;
    const team = this.settings.coop ? 0 : this._smallerTeam();
    this.players.set(id, { id, team, ready: late, primary: 'rifle', peer, name: '' });
    this._heard.set(id, performance.now() / 1000);
    this.link.send(peer, { type: 'p.welcome', you: id, code: this.code });
    if (late) {
      // straight into the running match: it loads the map, the rules respawn it
      this.rules.add(id, team);
      this.alive[id] = false;
      this.hp[id] = MAX_HP;
      this.link.send(peer, {
        type: 'p.start', settings: this.settings, players: this._roster(), spawns: {},
        late: { scores: this.rules.scores(), teams: this.rules.teamScores(), timeLeft: this.rules.state === 'live' ? this.rules.timeLeft : null, alive: { ...this.alive } },
      });
    }
    this._broadcastRoster(!late);
  }

  _hostLeave(peer) {
    const id = this._idOf(peer);
    if (id == null) return;
    this.players.delete(id);
    this._latest.delete(id);
    if (this.rules) this._hostEvents(this.rules.remove(id));
    this._broadcastRoster();
  }

  _smallerTeam(skip) {
    const n = [0, 0];
    for (const p of this.players.values()) if (p.id !== skip) n[p.team]++;
    return n[1] < n[0] ? 1 : 0;
  }

  /** Host, in the room: a bot takes a free slot (8 players at most). */
  _addBot(announce = true) {
    if (!this.host || this.phase !== 'lobby' || this.players.size >= 8) return;
    let id = 1;
    while (this.players.has(id)) id++;
    const n = [...this.players.values()].filter((p) => p.bot).length + 1;
    const primary = ['rifle', 'smg', 'shotgun', 'lmg'][n % 4];
    this.players.set(id, { id, team: this._smallerTeam(), ready: true, primary, bot: true, name: `Bot ${n}` });
    if (announce) this._broadcastRoster(false);
  }

  /** Drop the newest bot (to make room, or on request). False when there is none. */
  _removeBot(announce = true) {
    const bots = [...this.players.values()].filter((p) => p.bot);
    if (!bots.length || (announce && this.phase !== 'lobby')) return false;
    const id = bots.at(-1).id;
    this.players.delete(id);
    this._bots?.delete(id);
    this._latest.delete(id);
    if (this.rules) this._hostEvents(this.rules.remove(id));
    if (announce) this._broadcastRoster(false);
    return true;
  }

  _changeSettings(s) {
    if (!this.host || this.phase !== 'lobby') return;
    const mode = PARTY_MODES[s.mode] ? s.mode : 'ffa';
    this.settings = {
      mode,
      map: MAPS[s.map] ? s.map : 'town',
      scoreLimit: PARTY_MODES[mode].limits.includes(s.scoreLimit) ? s.scoreLimit : PARTY_MODES[mode].def,
      timeLimit: s.timeLimit === 600 ? 600 : 300,
      aimAssist: s.aimAssist ?? 'low',
      botLevel: BOT_LEVELS[s.botLevel] ? s.botLevel : 'normal',
      menu: ['duel', 'party', 'bomb', 'bots'].includes(s.menu) ? s.menu : undefined, // the main menu's tab
      coop: !!s.coop, // BOTS: every human on team 0 against the bots
    };
    for (const p of this.players.values()) p.ready = !!p.bot;
    this._prefetchMap();
    this._broadcastRoster();
  }

  _roster() {
    return [...this.players.values()].map(({ id, team, ready, primary, name, bot, lv, sk }) => ({ id, team, ready, primary, name: name ?? '', bot: !!bot, lv: lv ?? 1, sk: sk ?? {} }));
  }

  _broadcastRoster(start = true) {
    const m = { type: 'p.roster', players: this._roster(), settings: this.settings, hostId: this.me };
    this.link?.broadcast(m);
    this._applyRoster(m);
    if (start) this._maybeStart();
  }

  _maybeStart() {
    if (!this.host || this.phase !== 'lobby' || this.players.size < 2) return;
    if (![...this.players.values()].every((p) => p.ready)) return;
    if (isTeamMode(this.settings.mode) && new Set([...this.players.values()].map((p) => p.team)).size < 2) return;
    if (!this._mapReady(this.settings.map, () => this._maybeStart())) return;
    this._cands = this._spawnCands();
    this.rules = this._makeRules();
    const roster = this._roster();
    const evs = this.rules.start(roster);
    const spawns = {};
    for (const p of roster) spawns[p.id] = this._pickSpawn(p.id, spawns);
    const m = { type: 'p.start', settings: this.settings, players: roster, spawns };
    this.link.broadcast(m);
    this._applyStart(m);
    this._startBots(spawns);
    this._hostEvents(evs);
  }

  /** The rules for the room's mode: rounds with a bomb, or a deathmatch. */
  _makeRules() {
    const s = this.settings;
    if (s.mode === 'bomb') return new Demolition({ rounds: s.scoreLimit, sites: bombSites(MAPS[s.map].layout, this._spawnCands()) });
    return new Deathmatch({ mode: s.mode, scoreLimit: s.scoreLimit, timeLimit: s.timeLimit });
  }

  _backToRoom() {
    this.ctx.peek('potg')?.cancel();
    if (!this.host) return;
    this.rules = null;
    const m = { type: 'p.room' };
    this.link?.broadcast(m);
    this._applyRoom();
    for (const p of this.players.values()) p.ready = !!p.bot;
    this._prefetchMap();
    this._broadcastRoster();
  }

  // --------------------------------------------------------- host: match --
  _hostMessage(id, m) {
    if (!m || typeof m !== 'object') return;
    const p = this.players.get(id);
    switch (m.type) {
      case 'p.ping':
        if (Number.isFinite(m.t)) this.link.send(p.peer, { type: 'p.pong', t: m.t });
        break;
      case 'p.ready':
        if (p && this.phase === 'lobby') {
          p.ready = true;
          p.primary = typeof m.primary === 'string' ? m.primary : 'rifle';
          this._broadcastRoster();
        }
        break;
      case 'p.loadout':
        if (p && this.phase === 'lobby' && typeof m.primary === 'string') {
          p.primary = m.primary;
          this._broadcastRoster(false);
        }
        break;
      case 'p.name':
        if (p) {
          p.name = cleanName(m.name);
          if (Number.isInteger(m.lv) && m.lv > 0 && m.lv < 1000) p.lv = m.lv;
          if (m.sk) p.sk = cleanSkins(m.sk);
          this._broadcastRoster(false);
        }
        break;
      case 'p.chat':
        this._hostChat(id, m.text, !!m.team);
        break;
      case 'p.team':
        if (p && this.phase === 'lobby' && !p.ready && (m.team === 0 || m.team === 1)) {
          p.team = m.team;
          this._broadcastRoster();
        }
        break;
      case 'p.s': {
        const u = this.phase === 'match' ? unpackState(m.a) : null;
        if (u) {
          const st = { ...u, id }; // the sender's id is the link it came on, not what it claims
          this._latest.set(id, st); // where everyone is (spawn picks)
          this._applyState(st);
          // pass it on at once (waiting for the host's next batch added up to 50 ms and bunched them)
          const out = { type: 'p.states', s: [packState(st)] };
          for (const q of this.players.values()) if (q.peer && q.id !== id) this.link.send(q.peer, out);
        }
        break;
      }
      case 'p.fire':
        if (this.phase === 'match' && Number.isFinite(m.seq) && Number.isFinite(m.t)) {
          this._recordShot(id, m.seq, m.t);
          this._logShot(id, m.weapon);
          if (m.weapon === 'kdash') this._decoy(id);
          const out = { type: 'p.fire', id, seq: m.seq, weapon: m.weapon };
          if (m.k) out.k = 1; // a knife's heavy stab
          this.link.broadcast(out, p?.peer);
          this._applyFire(out);
        }
        break;
      case 'p.hit':
        if (this.phase === 'match' && m.shooter === id) this._hostHit(m);
        break;
      case 'p.fall':
        this._hostFall(id, m.amount);
        break;
      case 'p.rw':
        if (this.phase === 'match') this._hostRewind(id);
        break;
      case 'p.kbw':
        this._hostWallSlam(id, m.p);
        break;
      case 'p.use':
        if (this.phase === 'match') this._bombPlay?.setUse(id, !!m.on);
        break;
      case 'p.lz':
        if (this.phase === 'match') this._powerFire(id, m.b);
        break;
      case 'p.lp':
        if (this.phase === 'match') this._powerAim(id, m.b);
        break;
      case 'p.nade':
        if (this.phase === 'match' && this.live && this.alive[id] !== false && typeof m.gid === 'string') {
          this._nades.set(m.gid, id);
          const k = BLAST_KINDS.includes(m.k) ? m.k : 'grenade';
          const out = { type: 'p.nade', id, gid: m.gid, o: m.o, v: m.v, k };
          this.link.broadcast(out, p?.peer);
          this.ctx.peek('grenades')?.spawn({ gid: m.gid, owner: id, origin: m.o, vel: m.v, kind: k });
        }
        break;
      case 'p.det':
        // a mine set off by its owner: everyone sets it off there
        if (typeof m.gid === 'string' && this._nades.get(m.gid) === id) {
          this.link.broadcast({ type: 'p.det', gid: m.gid, p: m.p }, p?.peer);
          this.ctx.peek('grenades')?.detonate(m.gid, m.p);
        }
        break;
    }
  }

  _recordShot(id, seq, t) {
    let m = this._shots.get(id);
    if (!m) this._shots.set(id, (m = new Map()));
    m.set(seq, { t, prev: this._lastShot.get(id) ?? -Infinity });
    this._lastShot.set(id, t);
    if (m.size > 64) m.delete(m.keys().next().value);
  }

  _hostHit(c) {
    const R = this.rules;
    if (!R || !Number.isInteger(c.target) || !this.players.has(c.target)) return;
    const shot = this._shots.get(c.shooter)?.get(c.seq);
    if (!shot || !R.canHit(c.shooter, c.target)) return;
    const def = c.weapon === 'knife' ? KNIFE : ABILITIES[c.weapon] ? ABILITIES[c.weapon] : this.ctx.peek('weapons')?.states?.get(c.weapon)?.def;
    const physics = this.ctx.peek('physics');
    if ((c.weapon === 'knife' || ABILITIES[c.weapon]) && !(Array.isArray(c.from) && Array.isArray(c.point) && Math.hypot(c.point[0] - c.from[0], c.point[1] - c.from[1], c.point[2] - c.from[2]) <= def.maxClaim)) return; // out of reach
    const res = validateHit({ ...c, t: shot.t }, {
      live: true,
      alive: { [c.shooter]: true, [c.target]: true },
      lastFire: { [c.shooter]: shot.prev },
      cycleTime: () => def?.minInterval ?? def?.cycleTime ?? 0.05,
      lineOfSight: (a, b) => def?.pierce || physics.lineOfSight(this._v1.fromArray(a), this._v2.fromArray(b)),
    });
    if (!res.ok) return;
    const key = `${c.shooter}:${c.seq}`;
    const n = this._hitCount.get(key) ?? 0;
    if (n >= (def?.pellets ?? 1)) return; // a shotgun shell lands once per pellet
    this._hitCount.set(key, n + 1);
    if (this._hitCount.size > 512) this._hitCount.delete(this._hitCount.keys().next().value);
    this._hostDamage(c.shooter, c.target, Math.min(Number(c.amount) || 0, def?.maxDamage ?? def?.damage ?? 40), c.part, c.from, c.weapon);
    if ((c.weapon === 'punch' || c.weapon === 'quake') && this.alive[c.target] !== false) this._hostKnock(c.target, cleanKnock(c.kb), c.shooter);
  }

  /** Host: a ROCKET PUNCH throws `target` back: a bot here, me here, a guest on their side. */
  _hostKnock(target, v, shooter) {
    if (!v) return;
    // what a wall on the way will cost them, paid when they meet it
    this._kbWall ??= new Map();
    this._kbWall.set(target, { by: shooter, dmg: wallDamage(v), until: performance.now() / 1000 + 1.5 });
    const bot = this._bots?.get(target);
    if (bot) return startBotKnock(bot, v);
    if (target === this.me) return knockMe(this.ctx, v);
    const p = this.players.get(target);
    if (p?.peer) this.link.send(p.peer, { type: 'p.kb', v });
  }

  /** Host: a thrown player / bot hit a wall: the punch's wall damage, and everyone sees the crash. */
  _hostWallSlam(id, pos) {
    const w = this._kbWall?.get(id);
    if (!w) return;
    this._kbWall.delete(id);
    if (performance.now() / 1000 > w.until || this.alive[id] === false || this.phase !== 'match') return;
    const p = Array.isArray(pos) && pos.length === 3 && pos.every(Number.isFinite) ? pos : null;
    const m = { type: 'p.kbwall', p };
    this.link?.broadcast(m);
    this._applyWallSlam(m);
    this._hostDamage(w.by, id, w.dmg, 'body', p ?? [0, 0, 0], 'punch');
  }

  _applyWallSlam(m) {
    if (!m.p) return;
    this.ctx.events.emit('impact:wallslam', { point: this._v1.fromArray(m.p).clone() });
  }

  // ---------------------------------------------------- host: play log --
  _held(id) {
    if (id === this.me) return this._weaponId();
    const b = this._bots?.get(id);
    if (b) return b.weapon?.id ?? null;
    return (this._latest.get(id) ?? this._seen.get(id))?.w ?? null;
  }

  _logBegin() {
    this._flog.begin({
      map: this.settings.map, mode: this.settings.mode,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name || `P${p.id}`, ...(this._bots?.has(p.id) ? { bot: 1 } : {}) })),
    });
  }

  _logHit(a, b, hpB, r, part, src) {
    this._logBegin();
    const pa = this._where(a), pb = this._where(b);
    this._flog.hit({
      a, b, wa: this._held(a), wb: this._held(b), amount: r.amount, head: part === 'head', killed: r.killed, src: String(src ?? '?'),
      hpA: this.hp[a] ?? MAX_HP, hpB,
      dist: pa && pb ? Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z) : -1, dy: pa && pb ? pa.y - pb.y : 0,
    });
  }

  _logShot(id, w) {
    if (!this.host || !this.live) return;
    this._logBegin();
    this._flog.shot(id, w);
  }

  /** Host: what `target`'s damage is scaled by (VOLTMAUL held with the hammer in hand takes less). */
  _armor(target) {
    if (target === this.me) return myMaulArmor(this.ctx);
    if (this._bots?.has(target)) return 1;
    const st = this._latest.get(target) ?? this._seen.get(target);
    return st ? maulArmor(st.w, st.mh) : 1;
  }

  /** Host: `target` has a guard up (KAGEBLADE parry, VOLTMAUL spin) facing `from`: the hit is blocked. */
  _hostParry(shooter, target, from) {
    let up = false, pos = null, yaw = 0;
    if (target === this.me) {
      up = !!this.ctx.peek('weapons')?.guardActive?.();
      const pl = this.ctx.peek('player');
      pos = pl?.position;
      yaw = pl?.yaw ?? 0;
    } else if (!this._bots?.has(target)) {
      const t = this._guardAt?.get(target);
      up = t != null && performance.now() / 1000 - t < 0.15;
      const st = this._latest.get(target) ?? this._seen.get(target);
      if (st) {
        pos = { x: st.x, y: st.y, z: st.z };
        yaw = st.yaw ?? 0;
      }
    }
    if (!up || !pos) return false;
    let f = from;
    if (!Array.isArray(f) || !f.every(Number.isFinite)) {
      const b = this._bots?.get(shooter);
      const st = b ?? this._latest.get(shooter);
      f = st ? [st.x, st.y, st.z] : null;
    }
    if (!guardFaces(pos, yaw, f)) return false;
    const m = { type: 'p.parry', id: target, from: f, at: [pos.x, pos.y + 1.3, pos.z] };
    this.link.broadcast(m);
    this._applyParry(m);
    return true;
  }

  _applyParry(m) {
    if (!Number.isInteger(m?.id)) return;
    const at = Array.isArray(m.at) && m.at.length === 3 && m.at.every(Number.isFinite) ? new THREE.Vector3().fromArray(m.at) : null;
    if (m.id === this.me) this.ctx.peek('weapons')?.onParried?.(m.from);
    if (at) this.ctx.events.emit('guard:spark', { at, me: m.id === this.me });
  }

  /** Accepted damage (a player's claim or a bot's shot) -> HP, broadcast, maybe a kill. */
  _hostDamage(shooter, target, base, part, from, weapon) {
    if (shooter !== target && this._hostParry(shooter, target, from)) return;
    if (shooter !== target) base = Math.round(base * this._armor(target));
    const def = typeof weapon === 'string' && weapon !== 'knife' ? this.ctx.peek('weapons')?.states?.get(weapon)?.def : null;
    const hpB = this.hp[target] ?? MAX_HP;
    const r = applyDamage(hpB, base, part, def);
    if (this.live && shooter !== target) this._logHit(shooter, target, hpB, r, part, weapon);
    this.hp[target] = r.hp;
    const m = { type: 'p.hp', victim: target, attacker: shooter, amount: r.amount, hp: r.hp, headshot: part === 'head', killed: r.killed, from, weapon };
    this.link.broadcast(m);
    this._applyHp(m);
    // KAGEBLADE: its hits give the owner some health back
    const heal = shooter !== target && this.alive[shooter] !== false ? bladeHeal(weapon, r.amount, r.killed) + preyHeal(weapon, r.killed, part) : 0;
    if (heal > 0 && (this.hp[shooter] ?? MAX_HP) < MAX_HP) {
      const hm = { type: 'p.heal', id: shooter, hp: Math.min(MAX_HP, (this.hp[shooter] ?? MAX_HP) + heal), pack: -1 };
      this.hp[shooter] = hm.hp;
      this.link.broadcast(hm);
      this._applyHeal(hm);
    }
    // assists: who else hurt this player in the last 15 s
    const now = performance.now() / 1000;
    this._hurtBy ??= new Map();
    let by = this._hurtBy.get(target);
    if (!by) this._hurtBy.set(target, (by = new Map()));
    if (r.amount > 0 && shooter !== target) by.set(shooter, now);
    if (!r.killed) return;
    const assists = [...by].filter(([id, t]) => id !== shooter && now - t <= 15).map(([id]) => id);
    this._hurtBy.delete(target);
    if (r.killed) this._hostEvents(this.rules.kill(shooter, target, this._where(target), assists).map((e) => (e.type === 'kill' ? { ...e, weapon, headshot: part === 'head' } : e)));
  }

  // ------------------------------------------------------------ host: bots --
  _startBots(spawns) {
    this._bots = new Map();
    const layout = MAPS[this.settings.map].layout;
    // the walk graph is built once per map (a few hundred ms on a tablet)
    this._navs ??= new Map();
    if (!this._navs.has(this.settings.map)) this._navs.set(this.settings.map, buildNav(layout));
    this._grid = this._navs.get(this.settings.map);
    const weapons = this.ctx.peek('weapons');
    for (const p of this.players.values()) {
      if (!p.bot) continue;
      const gun = this.settings.mode === 'gun' ? gunFor(0) : p.primary;
      const b = new Bot({ id: p.id, grid: this._grid, weapon: this._botWeapon(gun), level: this.settings.botLevel });
      const s = spawns[p.id];
      if (s) b.place(s.x, s.z, s.yaw, s.y ?? 0);
      this._bots.set(p.id, b);
    }
  }

  /** Spawn points for the current map (the walk graph's open, flat, reachable levels); cached per map. */
  _spawnCands() {
    const map = this.settings.map;
    this._navs ??= new Map();
    if (!this._navs.has(map)) this._navs.set(map, buildNav(MAPS[map].layout));
    this._spawnCache ??= new Map();
    if (!this._spawnCache.has(map)) {
      const pts = spawnPoints(this._navs.get(map));
      // a tiny map could leave too few: fall back to the flat ground grid
      this._spawnCache.set(map, pts.length >= 8 ? pts : spawnCandidates(MAPS[map].layout, insideXZ));
    }
    return this._spawnCache.get(map);
  }

  _botWeapon(id) {
    const def = this.ctx.peek('weapons')?.states?.get(id)?.def;
    return {
      id, damage: def?.damage ?? 30, cycleTime: def?.cycleTime ?? 0.1, pellets: def?.pellets ?? 1,
      pelletSpread: def?.pelletSpread ?? 3, dropoff: def?.dropoff ?? 0.5, maxRange: def?.maxRange ?? 400,
    };
  }

  /** King of the hill: living players of each team inside the hill. */
  _inZone() {
    const n = [0, 0];
    for (const p of this.players.values()) {
      if (this.alive[p.id] === false) continue;
      let q = null;
      if (p.id === this.me) q = this.ctx.peek('player')?.position;
      else q = this._bots?.get(p.id) ?? this._latest.get(p.id);
      const H = this._hillDef();
      if (q && Math.hypot(q.x - H.x, q.z - H.z) <= H.r && q.y >= H.y0 && q.y < H.y1) n[p.team]++;
    }
    return n;
  }

  /** This map's hill: its own (layout.hill) or the default circle round the middle. */
  _hillDef() {
    const h = MAPS[this.settings.map]?.layout?.hill;
    return { x: h?.x ?? HILL.x, z: h?.z ?? HILL.z, r: h?.r ?? HILL.r, y0: h?.y0 ?? -1, y1: h?.y1 ?? HILL.h };
  }

  /** The hill's ring on the ground: white = free/contested, cyan = ours, orange = theirs. */
  _paintHill(ours) {
    if (!this._hill) return;
    this._hill.material.color.setHex(ours == null ? 0xe8f4f8 : ours ? 0x2fd8ff : 0xff5a36);
  }

  _showHill(on) {
    if (on && !this._hill) {
      const H = this._hillDef();
      const g = new THREE.RingGeometry(H.r - 0.18, H.r, 64);
      g.rotateX(-Math.PI / 2);
      this._hill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe8f4f8, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }));
      this._hill.position.set(H.x, Math.max(0, H.y0 + 0.5) + 0.04, H.z);
      this._hill.renderOrder = 2;
      this.ctx.scene.add(this._hill);
    } else if (!on && this._hill) {
      this.ctx.scene.remove(this._hill);
      this._hill.geometry.dispose();
      this._hill.material.dispose();
      this._hill = null;
    }
  }

  _stepBots(dt, raw) {
    if (!this._bots?.size) return;
    const physics = this.ctx.peek('physics');
    const tdm = isTeamMode(this.settings.mode);
    const live = this.rules?.state === 'live';
    const where = (id) => {
      if (id === this.me) {
        const q = this.ctx.peek('player')?.position;
        return q ? { x: q.x, y: q.y, z: q.z } : null;
      }
      const b = this._bots.get(id);
      if (b) return { x: b.x, y: b.y, z: b.z };
      const s = this._latest.get(id);
      return s ? { x: s.x, y: s.y, z: s.z } : null;
    };
    const los = (a, b) => physics.lineOfSight(this._v1.set(a.x, a.y, a.z), this._v2.set(b.x, b.y, b.z));
    for (const [id, bot] of this._bots) {
      bot.alive = this.alive[id] !== false;
      const me = this.players.get(id);
      const enemies = [];
      if (live) {
        for (const p of this.players.values()) {
          if (p.id === id || this.alive[p.id] === false || (tdm && p.team === me?.team)) continue;
          // PREYSIGHT's cloak: bots don't see a cloaked hunter (mine here, a guest's from their state)
          if (p.id === this.me ? this.ctx.peek('weapons')?.prey?.cloaked : this._seen.get(p.id)?.ck) continue;
          const q = where(p.id);
          // KAGEBLADE step: bots look at the afterimage left behind
          const dc = this._decoys?.get(p.id);
          if (dc && dc.until > performance.now() / 1000) enemies.push({ id: p.id, x: dc.x, y: dc.y, z: dc.z, decoy: true });
          else if (q) enemies.push({ id: p.id, ...q });
        }
      }
      // small steps: a slow frame must not carry a bot through a wall
      let r = {};
      // king of the hill: with nobody in sight, bots head for the hill
      const H = this._hillDef();
      let goal = this.settings.mode === 'koth' ? { x: H.x + ((id * 2.3) % 5) - 2.5, y: Math.max(0, H.y0 + 0.5), z: H.z + ((id * 1.7) % 5) - 2.5 } : null;
      if (this._bombPlay && live && bot.alive) {
        // bomb: carry it to a site and plant, pick it up, guard, defuse
        const plan = this._bombPlay.botPlan(id, bot);
        goal = plan.goal;
        this._bombPlay.setUse(id, plan.use);
      }
      if (bot._kb) {
        // thrown by a punch: it flies, then walks again
        const physics = this.ctx.peek('physics');
        for (let left = dt; left > 1e-6 && bot._kb; left -= 0.05) {
          if (knockBot(bot, Math.min(0.05, left), physics) === 'wall') {
            const wp = bot._kb?.wall;
            this._hostWallSlam(id, wp ? [wp.x, wp.y, wp.z] : [bot.x, bot.y + 1.1, bot.z]);
          }
        }
      } else if (live) for (let left = dt; left > 1e-6 && !r.fire; left -= 0.1) r = bot.update(Math.min(0.1, left), { enemies, los, goal });
      if (r.fire) {
        this.botShots = (this.botShots ?? 0) + 1;
        const seq = (bot._seq = (bot._seq ?? 0) + 1);
        const out = { type: 'p.fire', id, seq, weapon: bot.weapon.id };
        this._logShot(id, bot.weapon.id);
        this.link.broadcast(out);
        this._applyFire(out);
        const dc = this._decoys?.get(r.fire.target);
        if (dc && dc.until > performance.now() / 1000) r.fire.hit = false; // it shot the afterimage
        if (r.fire.hit && this.rules.canHit(id, r.fire.target)) {
          const base = botShotDamage(bot.weapon, r.fire.from, where(r.fire.target));
          if (base > 0) {
            this.botHits = (this.botHits ?? 0) + 1;
            this._hostDamage(id, r.fire.target, base, r.fire.head ? 'head' : 'body', r.fire.from, bot.weapon.id);
          }
        }
      }
    }
  }

  _botStates(raw) {
    const out = [];
    for (const [id, b] of this._bots ?? []) {
      out.push({ id, t: raw, x: b.x, y: b.y, z: b.z, yaw: b.yaw, pitch: b.pitch, air: false, crouch: false, ln: 0, w: b.weapon.id, rl: false, alive: this.alive[id] !== false });
    }
    return out;
  }

  /** Rules events -> everyone. Respawns get their spawn point here. */
  _hostEvents(evs) {
    for (const ev of evs) {
      if (ev.type === 'respawn') {
        this.hp[ev.id] = MAX_HP;
        ev.spawn = this._pickSpawn(ev.id);
        this._bots?.get(ev.id)?.place(ev.spawn.x, ev.spawn.z, ev.spawn.yaw, ev.spawn.y ?? 0);
      }
      const m = { type: 'p.ev', ev };
      this.link?.broadcast(m);
      this._applyEvent(ev);
    }
  }

  /** A spawn far from the living enemies of player `id` (and from spawns already handed out). */
  _pickSpawn(id, taken = {}) {
    if (this._bombPlay && this.phase === 'match') return this._bombPlay.spawn(id);
    const me = this.players.get(id);
    const tdm = isTeamMode(this.settings.mode);
    const enemies = [];
    const pos = (pid) => {
      if (pid === this.me) {
        const p = this.ctx.peek('player')?.position;
        return p ? { x: p.x, z: p.z } : null;
      }
      const b = this._bots?.get(pid);
      if (b) return { x: b.x, z: b.z };
      const s = this._latest.get(pid);
      return s ? { x: s.x, z: s.z } : null;
    };
    for (const p of this.players.values()) {
      if (p.id === id || (tdm && p.team === me?.team)) continue;
      if (taken[p.id]) enemies.push(taken[p.id]);
      else if (this.alive[p.id] !== false && this.phase === 'match') {
        const q = pos(p.id);
        if (q) enemies.push(q);
      }
    }
    // teammates' spawns count too at the start: nobody spawns on anybody
    for (const [pid, s] of Object.entries(taken)) if (!enemies.includes(s) && Number(pid) !== id) enemies.push(s);
    const layout = MAPS[this.settings.map]?.layout;
    const sp0 = layout?.spawns?.[0];
    const axis = sp0 ? { x: sp0.x, z: sp0.z } : { x: 1, z: 0 };
    const side = tdm ? (me?.team === 0 ? 1 : -1) : 0;
    return pickSpawn(this._cands ?? [], enemies, { side, axis });
  }

  // ----------------------------------------------------------- everyone --
  _guestMessage(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'p.welcome':
        if (Number.isInteger(m.you)) this.me = m.you;
        this.link?.send({ type: 'p.name', name: loadName(), lv: this._myLv(), sk: this._mySkins() });
        this.link?.send({ type: 'p.loadout', primary: this._myPrimary() });
        break;
      case 'p.full':
        this.link?.close();
        this.link = null;
        this._exit(ERRORS['room-full']);
        break;
      case 'p.busy':
        this.link?.close();
        this.link = null;
        this._exit(ERRORS['in-progress']);
        break;
      case 'p.pong':
        if (Number.isFinite(m.t)) {
          const ms = (performance.now() / 1000 - m.t) * 1000;
          if (ms >= 0 && ms < 5000) this.rtt = smoothRtt(this.rtt, ms);
          const touch = this.ctx.peek('ui')?.touch;
          if (touch && this.phase === 'match') touch.ping = this.rtt;
        }
        break;
      case 'p.roster':
        this._applyRoster(m);
        break;
      case 'p.chat':
        this._applyChat(m);
        break;
      case 'p.start':
        this._applyStart(m);
        break;
      case 'p.room':
        this._applyRoom();
        break;
      case 'p.duel':
        // the leader opened a 1v1 for the two of us
        if (typeof m.code === 'string' && this.phase === 'lobby') this.ctx.peek('match')?.joinRoom(m.code);
        break;
      case 'p.ev':
        if (m.ev) this._applyEvent(m.ev);
        break;
      case 'p.states':
        if (Array.isArray(m.s)) for (const a of m.s) {
          const u = unpackState(a);
          if (u) this._applyState(u);
        }
        break;
      case 'p.fire':
        this._applyFire(m);
        break;
      case 'p.hp':
        this._applyHp(m);
        break;
      case 'p.kb':
        if (this.phase === 'match') knockMe(this.ctx, cleanKnock(m.v));
        break;
      case 'p.kbwall':
        this._applyWallSlam(m);
        break;
      case 'p.parry':
        this._applyParry(m);
        break;
      case 'p.nade':
        if (this.phase === 'match' && typeof m.gid === 'string') this.ctx.peek('grenades')?.spawn({ gid: m.gid, owner: m.id, origin: m.o, vel: m.v, kind: BLAST_KINDS.includes(m.k) ? m.k : 'grenade' });
        break;
      case 'p.det':
        if (typeof m.gid === 'string') this.ctx.peek('grenades')?.detonate(m.gid, m.p);
        break;
      case 'p.heal':
        this._applyHeal(m);
        break;
      case 'p.pw':
        this._applyPower(m);
        break;
    }
  }

  _applyRoster(m) {
    if (!Array.isArray(m.players)) return;
    if (!this.host) {
      if (Number.isInteger(m.hostId)) this.hostId = m.hostId;
      this.players = new Map(m.players.map((p) => [p.id, { ...p, name: cleanName(p.name), sk: cleanSkins(p.sk) }]));
      if (m.settings) this.settings = m.settings;
      this._prefetchMap();
    }
    this.ctx.peek('chat')?.setTeam(isTeamMode(this.settings.mode));
    names.clear();
    levels.clear();
    for (const p of this.players.values()) {
      if (p.name) names.set(p.id, p.name);
      if (p.lv && !p.bot) levels.set(p.id, p.lv);
    }
    for (const p of this.players.values()) this.ctx.peek('opponent')?.get(p.id)?.target && (this.ctx.peek('opponent').get(p.id).target.name = playerName(p.id));
    // party players who left disappear from the scene; late joiners appear
    const opp = this.ctx.peek('opponent');
    for (const id of [...(opp?.party.keys() ?? [])]) if (!this.players.has(id)) opp.remove(id);
    if (this.phase === 'match' && opp) {
      const myTeam = this.players.get(this.me)?.team;
      const tdm = isTeamMode(this.settings.mode);
      for (const p of this.players.values()) {
        if (p.id === this.me || opp.get(p.id)) continue;
        opp.add(p.id, { name: playerName(p.id), enemy: !tdm || p.team !== myTeam });
        this.alive[p.id] ??= false;
        this.hp[p.id] ??= MAX_HP;
      }
    }
    this._applySkins();
    if (this.phase === 'lobby' && !this.offline) this._menuRefresh();
    else if (this.phase === 'lobby') {
      const net = this.host ? '' : this.rtt != null ? `${Math.round(this.rtt)} ms` : '';
      this.ui.showLobby({ offline: this.host && this.offline, offlineWhy: this._offlineWhy, code: this.code, me: this.me, host: this.host, hostId: this.hostId ?? 0, players: [...this.players.values()], settings: this.settings, net });
    }
  }

  /**
   * Is map `id` downloaded and ready to build (arena prepare)? If not, fetch it,
   * then call `again` (the start it held back). Usually it already is: the map is
   * fetched when it is picked (_prefetchMap).
   */
  _mapReady(id, again) {
    const w = this.ctx.peek('world');
    if (!w?.ready || w.ready(id)) return true;
    this.ctx.peek('match')?.lobby?.toast?.('LOADING MAP…', 4);
    w.prepare(id).then(again);
    return false;
  }

  /** Fetch the room's map in the background as soon as it is picked. */
  _prefetchMap() {
    const w = this.ctx.peek('world');
    if (w?.prepare && this.settings?.map && !w.ready(this.settings.map)) w.prepare(this.settings.map);
  }

  _applyStart(m) {
    const ctx = this.ctx;
    const map = (m.settings ?? this.settings).map;
    if (!this._mapReady(map, () => this.phase !== 'off' && this.phase !== 'match' && this._applyStart(m))) return;
    this.settings = m.settings ?? this.settings;
    if (!this.host) this.players = new Map(m.players.map((p) => [p.id, { ...p }]));
    this.phase = 'match';
    this._flog.drop(); // a match left half-way is not logged
    const M = ctx.peek('match');
    const title = MAPS[this.settings.map]?.label ?? '';
    const sub = `${PARTY_MODES[this.settings.mode]?.label ?? ''}${m.late ? ' · JOINING' : ''}`;
    if (M) {
      M.phase = 'party';
      if (!this.ui.root.hidden) {
        M.lobby.hide();
        curtainOut({ from: this.ui.root, title, sub });
      } else M.lobby.leave(title, sub);
    }
    this._pw = null;
    this.ctx.peek('orbital')?.setState({}, this.me);
    this.ui.hide();
    this.ui.clearFeed();
    ctx.events.emit('match:start', {});
    this._dmg = {}; // damage dealt per player this match (combat score)
    ctx.config.aimAssist = this.settings.aimAssist;
    ctx.peek('practice')?.setActive(false);
    ctx.peek('world')?.load?.(this.settings.map);
    this._cands = this._spawnCands();
    const me = this.players.get(this.me);
    if (this.settings.mode === 'gun') ctx.peek('weapons')?.setLoadout(gunFor(0), 'pistol');
    else ctx.peek('weapons')?.setLoadout(me?.primary ?? 'rifle');
    this._showHill(this.settings.mode === 'koth');
    this._bombPlay?.dispose();
    this._bombPlay = this.settings.mode === 'bomb' ? new BombPlay(this) : null;
    ctx.peek('grenades')?.clear();
    ctx.peek('grenades')?.refill();
    this._holder = undefined;
    this._paintHill(null);
    ctx.peek('weapons')?.refillAll?.(true); // a new match: the ultimate starts empty
    const player = ctx.peek('player');
    if (player?.health) player.health.regenEnabled = false;
    const opp = ctx.peek('opponent');
    opp.clearParty();
    const tdm = isTeamMode(this.settings.mode);
    for (const p of this.players.values()) {
      if (p.id === this.me) continue;
      opp.add(p.id, { name: playerName(p.id), enemy: !tdm || p.team !== me?.team });
    }
    this._applySkins();
    this._clocks.clear();
    this._latest.clear();
    this._fresh.clear();
    this._seen.clear();
    this._shots.clear();
    this._lastShot.clear();
    this._hitCount.clear();
    for (const p of this.players.values()) {
      this.hp[p.id] = MAX_HP;
      this.alive[p.id] = true;
    }
    this._scores = {};
    this._teams = [0, 0];
    const sp = m.spawns?.[this.me];
    if (sp) player?.respawnAt(sp.x, sp.z, sp.yaw, sp.y);
    // the countdown: free to move inside a barrier round my spawn (a bomb round draws its own)
    const bar = ctx.peek('barrier');
    bar?.clear();
    if (sp && !m.late) bar?.circle(sp.x, sp.z, 4.5, player?.movement?.position?.y ?? sp.y ?? 0);
    player?.setControlEnabled?.(!!sp && !m.late);
    this.live = false;
    if (m.late) {
      // joined a running match: its scores and clock, and wait for our respawn
      this._scores = m.late.scores ?? {};
      this._teams = m.late.teams ?? [0, 0];
      for (const [id, a] of Object.entries(m.late.alive ?? {})) this.alive[id] = a;
      this.alive[this.me] = false;
      if (m.late.timeLeft != null) {
        this.live = true;
        this._roundEndsAt = performance.now() / 1000 + m.late.timeLeft;
      }
      this._deadUntil = performance.now() / 1000 + 0.5;
      ctx.peek('ui')?.banner?.show('Joined the match', '');
    }
    const ui = ctx.peek('ui');
    if (ui?.state) {
      ui.state.mode = { ffa: 'FFA', tdm: 'TDM', koth: 'HILL', gun: 'GUN', bomb: 'BOMB' }[this.settings.mode] ?? 'FFA';
      ui.state.scoreUs = ui.state.scoreThem = 0;
    }
    if (m.late) this._hud();
  }

  _applyRoom() {
    this.ctx.peek('potg')?.cancel();
    this._teardownMatch();
    this.phase = 'lobby';
    this.ui.hideBoard();
    for (const p of this.players.values()) p.ready = false;
    this._applyRoster({ players: this._roster(), settings: this.settings });
  }

  _teardownMatch() {
    this.live = false;
    this.ctx.peek('barrier')?.clear();
    this.results?.hide();
    this._endOut();
    this._pw = null;
    this.ctx.peek('orbital')?.setState({}, this.me);
    this._bots = null;
    const nades = this.ctx.peek('grenades');
    if (nades) {
      nades.clear();
      nades.enabled = true;
    }
    this._showHill(false);
    this._bombPlay?.dispose();
    this._bombPlay = null;
    this.ctx.peek('opponent')?.clearParty();
    this.ctx.peek('world')?.load?.('grid');
    const player = this.ctx.peek('player');
    if (player?.health) player.health.regenEnabled = true;
    const touch = this.ctx.peek('ui')?.touch;
    if (touch) touch.ping = null;
    const ui = this.ctx.peek('ui');
    if (ui?.state) ui.state.mode = 'TDM';
    this._roundEndsAt = null;
  }

  _applyEvent(ev) {
    const ctx = this.ctx;
    const player = ctx.peek('player');
    const ui = ctx.peek('ui');
    const bomb = this._bombPlay;
    if (bomb?.event(ev)) return;
    if (ev.type === 'countdown') {
      const M = PARTY_MODES[this.settings.mode];
      const goal = bomb ? `First to ${this.settings.scoreLimit} rounds · no respawns` : this.settings.mode === 'koth' ? `Hold the hill: first to ${this.settings.scoreLimit} points` : this.settings.mode === 'gun' ? 'A new gun every 2 kills: finish the ladder' : `First to ${this.settings.scoreLimit}`;
      ui?.banner?.show(M?.label ?? 'Party', goal);
    } else if (ev.type === 'live') {
      this.live = true;
      ctx.peek('barrier')?.clear();
      if (this.alive[this.me] !== false) player?.setControlEnabled?.(true);
      this._roundEndsAt = performance.now() / 1000 + (ev.time ?? 300);
      ui?.banner?.show('Fight!', '');
    } else if (ev.type === 'kill') {
      this.alive[ev.victim] = false;
      this._scores = ev.scores ?? this._scores;
      this._teams = ev.teams ?? this._teams;
      this._hud();
      this.ui.feedKill({ killer: ev.killer, victim: ev.victim, weapon: ev.weapon, headshot: ev.headshot, me: this.me });
      ctx.peek('potg')?.kill(ev.killer, ev.victim, { me: this.me, name: playerName(ev.killer), headshot: ev.headshot, weapon: ev.weapon });
      if (this.settings.mode === 'gun' && ev.killer !== ev.victim) {
        const k = this._scores[ev.killer]?.[0] ?? 0;
        const gun = gunFor(k);
        if (ev.killer === this.me && gun !== gunFor(k - 1)) {
          ctx.peek('weapons')?.setLoadout(gun, 'pistol');
          ui?.banner?.show(gun.toUpperCase(), 'New gun');
        }
        const bot = this._bots?.get(ev.killer);
        if (bot) bot.weapon = this._botWeapon(gun);
      }
      if (ev.victim === this.me) {
        this._crKiller = ev.killer === ev.victim ? null : ev.killer;
        this._crWeapon = ev.weapon ?? '';
        const r = this._cr.get(ev.killer);
        if (r) r.killedMe = true;
        player?.setControlEnabled?.(false);
        this._deadUntil = performance.now() / 1000 + (bomb ? 1e6 : 3); // bomb: out until the next round
        if (ev.killer === ev.victim) ui?.banner?.show(ev.weapon === 'fall' ? 'You fell' : 'You died', '');
        else {
          ui?.banner?.show(`Killed by ${playerName(ev.killer)}`, String(ev.weapon ?? '').toUpperCase());
          // killcam: their view of the last ~2 s, while I wait to respawn
          this._killcam = null;
          ctx.peek('killcam')?.start(ev.killer, playerName(ev.killer));
        }
      }
    } else if (ev.type === 'respawn') {
      this.alive[ev.id] = true;
      this.hp[ev.id] = MAX_HP;
      // spawn protection (rules.protect, 3 s): a shell on them, a note for me
      if (bomb) { /* a round start: nobody is shielded */ }
      else if (ev.id !== this.me) ctx.peek('opponent')?.get(ev.id)?.avatar?.shield(PROTECT_S);
      else ui?.banner?.show('Protected', `${PROTECT_S} s`);
      if (ev.id === this.me) {
        this._deadUntil = null;
        this._killcam = null;
        ctx.peek('killcam')?.stop();
        this.ui.hideBoard();
        const s = ev.spawn;
        if (s) player?.respawnAt(s.x, s.z, s.yaw, s.y);
        if (player?.health) player.health.regenEnabled = false;
        ctx.peek('weapons')?.refillAll?.();
        ctx.peek('grenades')?.refill();
        player?.setControlEnabled?.(true); // (a bomb round's setup: the barrier holds the attackers)
      }
    } else if (ev.type === 'zone') {
      this._teams = ev.teams ?? this._teams;
      this._hud();
      if (ev.holder !== this._holder) {
        this._holder = ev.holder;
        const mine = this.players.get(this.me)?.team;
        this._paintHill(ev.holder == null ? null : ev.holder === mine);
        if (ev.holder == null) ui?.banner?.show('Hill contested', '');
        else ui?.banner?.show(ev.holder === mine ? 'Your team holds the hill' : 'The enemy holds the hill', '');
      }
    } else if (ev.type === 'end') {
      this.live = false;
      if (this.host) this._flog.end(ev.winner);
      this.phase = 'results';
      ctx.peek('barrier')?.clear();
      player?.setControlEnabled?.(false);
      this._lastEnd = { standings: ev.standings ?? [], teams: ev.teams ?? [0, 0], mode: this.settings.mode, winner: ev.winner, me: this.me };
      const mine = isTeamMode(this.settings.mode) ? this.players.get(this.me)?.team : this.me;
      ctx.events.emit('match:result', { win: ev.winner != null && ev.winner === mine, mode: this.settings.mode });
      // Play of the Game first, then the results
      this._killcam = null;
      const potg = ctx.peek('potg');
      if (potg) potg.play(() => this.phase === 'results' && this._showResults()); // (calls back at once when there is none)
      else this._showResults();
    }
  }

  /** The end-of-match screen: VICTORY / DEFEAT, player cards, combat score, MVP. */
  _showResults() {
    const e = this._lastEnd;
    if (!e || this.ctx.peek('potg')?.playing) return;
    this.results ??= new ResultsScreen(document.getElementById('ui') ?? document.body);
    const team = isTeamMode(e.mode);
    const myTeam = e.standings.find((p) => p.id === e.me)?.team ?? this.players.get(this.me)?.team;
    const rows = e.standings.map((s) => {
      const p = this.players.get(s.id);
      return { id: s.id, name: playerName(s.id), team: team ? s.team : s.id === e.me ? 0 : null, k: s.kills, d: s.deaths, a: s.assists ?? 0,
        score: combatScore(this._dmg?.[s.id], s.kills, s.assists), lv: p?.lv ?? levels.get(s.id), bot: !!p?.bot, me: s.id === e.me };
    });
    const { cards, mvp, rows: all } = pickCards(rows, { team, myTeam, winner: e.winner });
    const mine = team ? myTeam : e.me;
    const result = e.winner == null ? 'draw' : e.winner === mine ? 'win' : 'loss';
    const def = PARTY_MODES[e.mode];
    this.results.show({
      result,
      title: !team && result === 'loss' ? `${playerName(e.winner)} WINS` : undefined,
      sub: team ? undefined : `${rows.find((r) => r.me) ? `YOU ${1 + all.findIndex((r) => r.me) === 1 ? '1ST' : `#${1 + all.findIndex((r) => r.me)}`}` : ''}`,
      mode: def?.label ?? String(e.mode).toUpperCase(),
      map: MAPS[this.settings.map]?.label ?? '',
      us: team ? e.teams[myTeam] ?? 0 : null,
      them: team ? e.teams[1 - myTeam] ?? 0 : null,
      rows: all, cards, mvp,
      credits: this.ctx.peek('shop')?.earned?.(),
      onAgain: this.host ? () => this._backToRoom() : null,
      waitText: 'WAITING FOR LEADER',
      onLeave: () => this.leave(),
    });
  }

  /** HUD score: FFA = my kills vs the best other; TDM = my team vs theirs. */
  _hud() {
    const ui = this.ctx.peek('ui');
    if (!ui?.state) return;
    if (isTeamMode(this.settings.mode)) {
      const t = this.players.get(this.me)?.team ?? 0;
      ui.state.scoreUs = this._teams[t] ?? 0;
      ui.state.scoreThem = this._teams[1 - t] ?? 0;
    } else {
      const mine = this._scores[this.me]?.[0] ?? 0;
      let best = 0;
      for (const [id, s] of Object.entries(this._scores)) if (Number(id) !== this.me) best = Math.max(best, s[0]);
      ui.state.scoreUs = mine;
      ui.state.scoreThem = best;
    }
  }

  _standings() {
    return [...this.players.values()]
      .map((p) => ({ id: p.id, team: p.team, kills: this._scores?.[p.id]?.[0] ?? 0, deaths: this._scores?.[p.id]?.[1] ?? 0, assists: this._scores?.[p.id]?.[2] ?? 0 }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
  }

  _applyState(s) {
    if (!Number.isInteger(s?.id) || s.id === this.me) return;
    this._seen.set(s.id, s);
    const now = this.ctx.time.raw;
    if (s.pa) (this._guardAt ??= new Map()).set(s.id, performance.now() / 1000);
    let c = this._clocks.get(s.id);
    if (!c) this._clocks.set(s.id, (c = new ClockSync()));
    const t = Number.isFinite(s.t) ? c.map(s.t, now) : now;
    this.ctx.peek('opponent')?.pushFor(s.id, t, {
      x: s.x, y: s.y, z: s.z, yaw: s.yaw, alive: !!s.alive, air: !!s.air, crouch: !!s.crouch,
      pitch: Number.isFinite(s.pitch) ? s.pitch : 0,
      w: typeof s.w === 'string' ? s.w : 'rifle',
      rl: !!s.rl,
      ln: Number.isFinite(s.ln) ? s.ln : 0,
      ...grappleIn(s),
      ...maulIn(s),
      ck: !!s.ck,
      hu: !!s.hu,
    });
  }

  /** Someone else fired: muzzle flash and gunshot at their gun, along their aim. */
  _applyFire(m) {
    if (m.id === this.me || !this.live) return;
    const r = this.ctx.peek('opponent')?.get(m.id);
    const av = r?.avatar;
    if (!av?.root?.visible) return;
    const e = this._fireEv ?? (this._fireEv = { remote: true, weapon: 'rifle', origin: new THREE.Vector3(), dir: new THREE.Vector3(), seed: 0, flashScale: 0.8 });
    e.weapon = typeof m.weapon === 'string' ? m.weapon : 'rifle';
    if (e.weapon === 'gale') return void this.ctx.events.emit('gale:remote', { avatar: av });
    if (e.weapon === 'blink' || e.weapon === 'rewind') return void this.ctx.events.emit('flicker:remote', { avatar: av, kind: e.weapon });
    if (e.weapon === 'punch' || e.weapon === 'slam') return void this.ctx.events.emit('impact:remote', { avatar: av, kind: e.weapon });
    if (KIT_MOVES.has(e.weapon)) return void this.ctx.events.emit('ability:remote', { avatar: av, remote: r, id: e.weapon });
    e.kind = m.k ? 'heavy' : 'light';
    e.fx = e.weapon !== 'knife'; // a knife: no muzzle flash (audio swishes)
    av.setWeapon?.(e.weapon);
    av.fire?.(e.kind);
    this.ctx.peek('killcam')?.noteFire(m.id, e.weapon, e.kind);
    this.ctx.peek('potg')?.noteFire(m.id, e.weapon, e.kind);
    if (av.muzzleWorld) av.muzzleWorld(e.origin);
    else e.origin.set(av.position.x, av.position.y + 1.35, av.position.z);
    const yaw = av.root.rotation.y, pitch = r._s?.pitch ?? 0;
    e.dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    e.seed = ((m.seq ?? 0) * 2654435761 + m.id) >>> 0;
    this.ctx.events.emit('weapon:fire', e);
  }

  _applyHp(m) {
    const ev = this.ctx.events;
    this.hp[m.victim] = m.hp;
    this._crNote(m);
    if (m.attacker != null && m.attacker !== m.victim && m.amount > 0) {
      this._dmg ??= {};
      this._dmg[m.attacker] = (this._dmg[m.attacker] ?? 0) + Number(m.amount);
    }
    if (m.victim === this.me) {
      const player = this.ctx.peek('player');
      this._from.fromArray(Array.isArray(m.from) ? m.from : [0, 0, 0]);
      // the host's HP is the truth: a kill always empties the local bar
      const amount = m.killed ? Math.max(Number(m.amount) || 0, player?.health?.value ?? 0) : m.amount;
      ev.emit('damage:dealt', { target: player, amount, headshot: m.headshot, killed: m.killed, from: this._from, confirmed: true });
    } else if (!m.killed && m.attacker === this.me && (m.weapon === 'grenade' || m.weapon === 'rocket' || m.weapon === 'laser')) {
      // my grenade or laser hurt someone: a hit marker (bullets get theirs on the shot)
      const r = this.ctx.peek('opponent')?.get(m.victim);
      if (r) ev.emit('damage:dealt', { target: r.target, amount: m.amount, headshot: false, killed: false, point: r.avatar.position, confirmed: true });
    } else if (m.killed && m.attacker === this.me) {
      const r = this.ctx.peek('opponent')?.get(m.victim);
      if (r) ev.emit('damage:dealt', { target: r.target, amount: m.amount, headshot: m.headshot, killed: true, point: r.avatar.position, confirmed: true, noNumber: m.weapon !== 'grenade' && m.weapon !== 'rocket' && m.weapon !== 'laser' });
    }
  }

  // ------------------------------------------------------------- shooting --
  _onLocalFire(e) {
    if (e?.remote || this.phase !== 'match' || !this.live || this.alive[this.me] === false) return;
    const t = this.ctx.time.raw;
    const seq = ++this._seq;
    this._noteShot(e, seq);
    const weapon = e?.weapon?.id ?? this._weaponId();
    const k = e?.melee && e.kind === 'heavy' ? 1 : 0;
    if (this.host) {
      if (weapon === 'kdash') this._decoy(this.me);
      this._recordShot(this.me, seq, t);
      this._logShot(this.me, weapon);
      const out = { type: 'p.fire', id: this.me, seq, weapon };
      if (k) out.k = 1;
      this.link.broadcast(out);
    } else this._send(k ? { type: 'p.fire', seq, t, weapon, k } : { type: 'p.fire', seq, t, weapon });
    this._flushClaims(e, seq, t);
  }

  /** A projectile lands after later shots went off: remember which seq each trigger pull got. */
  _noteShot(e, seq) {
    if (!e?.shot) return;
    const m = (this._shotSeq ??= new Map());
    m.set(e.shot, seq);
    this._lastShotNo = e.shot;
    if (m.size > 64) m.delete(m.keys().next().value);
  }

  /** The seq a hit belongs to: its own shot's, else the latest. */
  _hitSeq(e) {
    return (e?.shot && this._shotSeq?.get(e.shot)) || this._seq;
  }

  /** A hit can land before its shot was announced (same frame): hold it until then. */
  _holdClaim(e, claim) {
    if (!e?.shot || this._shotSeq?.has(e.shot) || e.shot <= (this._lastShotNo ?? 0)) return false;
    const h = (this._heldClaims ??= []);
    if (h.length < 16) h.push([e.shot, claim]);
    return true;
  }

  /** The shot was just announced: send what hit before it. */
  _flushClaims(e, seq, t) {
    const h = this._heldClaims;
    if (!h?.length || !e?.shot) return;
    for (let i = h.length - 1; i >= 0; i--) {
      if (h[i][0] > e.shot) continue;
      const [shot, c] = h.splice(i, 1)[0];
      if (shot !== e.shot) continue; // its shot never came: drop it
      c.seq = seq;
      c.t = t;
      this._sendClaim(c);
    }
  }

  _claimDef(id) {
    return id === 'knife' ? KNIFE : ABILITIES[id] ? ABILITIES[id] : this.ctx.peek('weapons')?.states?.get(id)?.def;
  }

  _weaponId() {
    if (this.ctx.peek('melee')?.active) return 'knife';
    return this.ctx.peek('weapons')?.activeId ?? 'rifle';
  }

  /** I threw a grenade: tell the host (the host tells everyone). */
  _onLocalNade(e) {
    if (this.phase !== 'match' || !this.live) return;
    if (this.host) {
      this._nades.set(e.gid, this.me);
      this.link?.broadcast({ type: 'p.nade', id: this.me, gid: e.gid, o: e.origin, v: e.vel, k: e.kind });
    } else this._send({ type: 'p.nade', gid: e.gid, o: e.origin, v: e.vel, k: e.kind });
  }

  /** I set my mine off: everyone sets it off there. */
  _onLocalDet(e) {
    if (this.phase !== 'match') return;
    if (this.host) this.link?.broadcast({ type: 'p.det', gid: e.gid, p: e.p });
    else this._send({ type: 'p.det', gid: e.gid, p: e.p });
  }

  /** Host: a grenade went off (on the host's own simulation): damage everyone in reach. */
  _onBoom(e) {
    if (!this.host || this.phase !== 'match' || !this.rules) return;
    const owner = e.owner === 'me' ? this.me : this._nades.get(e.gid) ?? e.owner;
    this._nades.delete(e.gid);
    if (!Number.isInteger(owner) || !this.players.has(owner)) return;
    const physics = this.ctx.peek('physics');
    const b = e.position;
    for (const p of this.players.values()) {
      if (p.id === owner || this.alive[p.id] === false || !this.rules.canHit(owner, p.id)) continue;
      const q = this._where(p.id);
      if (!q) continue;
      const chest = { x: q.x, y: q.y + 1.0, z: q.z };
      const dmg = blastDamage(e.kind, blastDist(e.kind, q, b));
      if (dmg < 1) continue;
      if (!physics.lineOfSight(this._v1.set(b.x, b.y + 0.2, b.z), this._v2.set(chest.x, chest.y, chest.z))) continue;
      this._hostDamage(owner, p.id, dmg, 'body', [b.x, b.y, b.z], blastWeapon(e.kind));
    }
  }

  /** Host: anyone hurt standing on a ready health pack gets +50, and everyone hears of it. */
  _hostPickups() {
    const pk = this.ctx.peek('pickups');
    if (!pk?.packs.length || !this.live || this._bombPlay) return; // bomb: no healing within a round
    for (const p of this.players.values()) {
      if (this.alive[p.id] === false || (this.hp[p.id] ?? MAX_HP) >= MAX_HP) continue;
      const q = this._where(p.id);
      if (!q) continue;
      const i = pk.packAt(q.x, q.y, q.z);
      if (i < 0) continue;
      const m = { type: 'p.heal', id: p.id, hp: Math.min(MAX_HP, (this.hp[p.id] ?? MAX_HP) + PACK.heal), pack: i };
      this.link?.broadcast(m);
      this._applyHeal(m);
    }
  }

  _applyHeal(m) {
    if (!Number.isInteger(m.id) || !Number.isFinite(m.hp)) return;
    this.hp[m.id] = m.hp;
    // pack -1: a REWIND heal, no pack taken and no pickup sound
    if (m.pack >= 0) this.ctx.peek('pickups')?.take(m.pack);
    if (m.id === this.me) {
      const h = this.ctx.peek('player')?.health;
      if (h && m.hp > h.value) h.heal(m.hp - h.value);
      if (m.pack >= 0) this.ctx.events.emit('pickup:health', { amount: PACK.heal });
    }
  }

  /** Host: a REWIND — health back to the best of now and 3 s ago. */
  _hostRewind(id) {
    if (!this.live || this.alive[id] === false) return;
    const hp = this.hp[id] ?? MAX_HP;
    const to = Math.min(MAX_HP, this._hpLog.target(id, performance.now() / 1000, hp));
    if (!(to > hp)) return;
    const m = { type: 'p.heal', id, hp: to, pack: -1 };
    this.link?.broadcast(m);
    this._applyHeal(m);
  }

  /** Host: a KAGEBLADE step leaves an afterimage where `id` stood; bots shoot it for a moment. */
  _decoy(id) {
    const q = this._where(id);
    if (!q) return;
    (this._decoys ??= new Map()).set(id, { x: q.x, y: q.y, z: q.z, until: performance.now() / 1000 + BLADE.decoy });
  }

  /** Host: where a player stands (me, a bot, or a guest's newest state). */
  _where(id) {
    if (id === this.me) {
      const q = this.ctx.peek('player')?.position;
      return q ? { x: q.x, y: q.y, z: q.z } : null;
    }
    const b = this._bots?.get(id);
    if (b) return { x: b.x, y: b.y, z: b.z };
    const s = this._latest.get(id);
    return s ? { x: s.x, y: s.y, z: s.z } : null;
  }

  /** A hard landing: the host takes it off my HP (no fall damage outside a live match). */
  _onLocalFall(e) {
    if (!this.active || !e) return;
    e.handled = true;
    if (this.phase !== 'match' || !this.live || this.alive[this.me] === false) return;
    if (this.host) this._hostFall(this.me, e.amount);
    else this.link?.send({ type: 'p.fall', amount: e.amount });
  }

  /** Host: `id` landed hard (their own kill if it empties them). */
  _hostFall(id, amount) {
    const a = Math.min(200, Number(amount) || 0);
    if (this.phase !== 'match' || !this.live || this.alive[id] === false || a <= 0) return;
    const q = this._where(id);
    this._hostDamage(id, id, a, 'body', q ? [q.x, q.y, q.z] : [0, 0, 0], 'fall');
  }

  /** Host: whoever drops past the map's floor of the void dies (nobody's kill). */
  _hostFalls() {
    const ky = MAPS[this.settings.map]?.layout.killY;
    if (ky == null || this.phase !== 'match') return;
    for (const p of this.players.values()) {
      if (this.alive[p.id] === false) continue;
      const q = this._where(p.id);
      if (q && q.y < ky) this._hostDamage(p.id, p.id, 999, 'body', [q.x, q.y, q.z], 'fall');
    }
  }

  // ------------------------------------------------- the orbital laser --
  /** Host: the power weapon (weapons/orbital-host.js), made on the first tick of a match on a map that has one. */
  _hostPower() {
    if (this.phase !== 'match' || !this.live || this._bombPlay) return;
    const L = MAPS[this.settings.map]?.layout;
    if (!L?.power) return;
    this._pw ??= new PowerHost({
      layout: L,
      players: () => this.players.values(),
      alive: (id) => this.alive[id] !== false,
      where: (id) => this._where(id),
      canHit: (a, v) => !!this.rules?.canHit(a, v),
      damage: (a, v, amount, pos) => this._hostDamage(a, v, amount, 'body', pos, 'laser'),
      send: (st) => {
        const m = { type: 'p.pw', ...st };
        this.link?.broadcast(m);
        this._applyPower(m);
      },
    });
    this._pw.tick();
  }

  _powerFire(id, b) {
    this._pw?.fire(id, b);
  }

  _powerAim(id, b) {
    this._pw?.aim(id, b);
  }

  /** Everyone: what the host says about the laser (drawn by the orbital system). */
  _applyPower(m) {
    const orb = this.ctx.peek('orbital');
    const was = orb?.state.holder;
    orb?.setState(m, this.me);
    const banner = this.ctx.peek('ui')?.banner;
    if (m.say === 'soon') banner?.show('Orbital laser', 'in 10 s · tower top');
    else if (m.say === 'ready') banner?.show('Orbital laser', 'on the tower top');
    else if (m.say === 'taken' && m.holder !== was) banner?.show(m.holder === this.me ? 'You have the orbital laser' : `${playerName(m.holder)} has the laser`, m.holder === this.me ? 'Press LASER' : '');
  }

  /** My FIRE (in the sky view), at the target ring. */
  orbitalFire(at) {
    this._send({ type: 'p.lz', b: at.map((v) => Math.round(v * 100) / 100) }, true);
  }

  /** My beam's foot, ~10 times a second. */
  orbitalAim(b) {
    const now = performance.now() / 1000;
    if (now - (this._aimSent ?? 0) < 0.1) return;
    this._aimSent = now;
    this._send({ type: 'p.lp', b: b.map((v) => Math.round(v * 100) / 100) }, true);
  }

  /** Physics says MY bullet hit a party player: claim it, never apply it here. */
  _onLocalHit(e) {
    const id = e?.target?.remoteId;
    if (!e || e.confirmed || !Number.isInteger(id) || this.phase !== 'match') return;
    e.killed = false; // the host decides kills
    // a teammate (no friendly fire): nothing to claim, no damage shown
    const tgt = this.players.get(id), mine = this.players.get(this.me);
    if (isTeamMode(this.settings.mode) && tgt && mine && tgt.team === mine.team) {
      e.amount = 0;
      return;
    }
    if (!this.live) return;
    const eye = this.ctx.peek('player')?.eyePosition;
    const claim = {
      type: 'p.hit',
      seq: this._hitSeq(e),
      shooter: this.me,
      target: id,
      weapon: ABILITIES[e.weapon] ? e.weapon : this._weaponId(),
      from: eye ? [eye.x, eye.y, eye.z] : [0, 0, 0],
      point: e.point ? [e.point.x, e.point.y, e.point.z] : [0, 0, 0],
      part: e.headshot ? 'head' : 'body',
      amount: e.amount ?? 0,
      t: this.ctx.time.raw,
    };
    if (e.knock) claim.kb = e.knock;
    // the number on screen: what the host will take (a headshot's multiplier, an execute), not the raw round
    const shown = applyDamage((this.hp[id] ?? MAX_HP) > 0 ? (this.hp[id] ?? MAX_HP) : MAX_HP, claim.amount, claim.part, this._claimDef(claim.weapon)).amount;
    if (shown > 0) e.amount = shown;
    if (!this._holdClaim(e, claim)) this._sendClaim(claim);
  }

  _sendClaim(claim) {
    if (this.host) this._hostHit(claim);
    else this._send(claim);
  }

  // -------------------------------------------------------------- network --
  /** Guest: to the host. Host (`self`): handle as if it came from player 0. */
  _send(m, self = false) {
    if (this.host) {
      if (self) this._hostMessage(this.me, m);
      return;
    }
    this.link?.send(m);
  }

  _myState(raw) {
    const p = this.ctx.peek('player');
    const pos = p?.position;
    if (!pos) return null;
    return {
      id: this.me,
      t: raw,
      air: p.movement ? !p.movement.grounded : false,
      crouch: p.movement ? p.movement.stance !== 'stand' : false,
      ln: p.movement?.leanAmount ?? 0,
      x: pos.x, y: pos.y, z: pos.z,
      yaw: p.movement?.yaw ?? 0,
      pitch: p.movement?.pitch ?? 0,
      w: this._weaponId(),
      rl: !!this.ctx.peek('weapons')?.reloading,
      alive: this.alive[this.me] !== false && !p.dead,
      ...grappleState(this.ctx),
      ...maulState(this.ctx),
      ck: !!this.ctx.peek('weapons')?.prey?.cloaked,
      hu: !!this.ctx.peek('weapons')?.prey?.hunting,
    };
  }

  _heartbeat() {
    const raw = performance.now() / 1000;
    // If THIS device stalled (a map load on a slow phone), nobody could be
    // heard meanwhile: don't count that time as their silence.
    const gap = raw - (this._beatAt ?? raw);
    this._beatAt = raw;
    if (gap > 1) {
      if (this._heard) for (const id of this._heard.keys()) this._heard.set(id, Math.max(this._heard.get(id), raw - 1));
      if (this._lastHeard != null) this._lastHeard = Math.max(this._lastHeard, raw - 1);
    }
    if (!this.link || this.phase === 'connecting') return;
    if (this.host) {
      if (this._rejoinUntil && raw > this._rejoinUntil) {
        this._rejoinUntil = 0;
        for (const p of [...this.players.values()]) {
          if (p.bot || p.peer || p.id === this.me) continue;
          this.players.delete(p.id);
          if (this.rules) this._hostEvents(this.rules.remove(p.id));
        }
        this._broadcastRoster(false);
      }
      for (const [id, t] of this._heard ?? []) {
        const p = this.players.get(id);
        if (!p) this._heard.delete(id);
        else if (raw - t > SILENCE_S) {
          this._heard.delete(id);
          this.link.kick(p.peer);
        }
      }
      return;
    }
    if (raw - (this._lastPing ?? -1) >= PING_S) {
      this._lastPing = raw;
      this.link.send({ type: 'p.ping', t: raw });
    }
    if (raw - this._lastHeard > SILENCE_S) {
      const l = this.link;
      this.link = null;
      l.close();
      this._hostLost();
    }
  }

  /** The combat report's numbers: damage between me and each enemy this round. */
  _crNote(m) {
    const other = m.victim === this.me ? m.attacker : m.attacker === this.me ? m.victim : null;
    if (other == null || other === this.me || !Number.isInteger(other)) return;
    let r = this._cr.get(other);
    if (!r) this._cr.set(other, (r = { out: { dmg: 0, head: 0, body: 0 }, in: { dmg: 0, head: 0, body: 0 }, killed: false, killedMe: false, weapon: '' }));
    const side = m.victim === this.me ? r.in : r.out;
    side.dmg += Number(m.amount) || 0;
    side[m.headshot ? 'head' : 'body']++;
    if (m.victim === this.me) r.weapon = m.weapon ?? r.weapon;
    if (m.killed) r[m.victim === this.me ? 'killedMe' : 'killed'] = true;
  }

  /** Out of BOMB's dead time (a new round, or leaving): close the report, stop spectating. */
  _endOut() {
    this._cr = new Map();
    this._crKiller = null;
    this._crWeapon = '';
    this._crShown = false;
    this._report?.hide();
    this.ctx.peek('killcam')?.unfollow?.();
  }

  /** BOMB, I'm out (after the killcam): the report once, and a living teammate's eyes. */
  _stepOut() {
    if (!this._bombPlay || this._deadUntil == null || this.alive[this.me] !== false) return;
    const kc = this.ctx.peek('killcam');
    if (kc?.active) return;
    if (!this._crShown) {
      this._crShown = true;
      this._report.show(this._cr, { killer: this._crKiller, weapon: this._crWeapon });
      this.ui.hideBoard();
      if (kc) kc.onSwitch = (d) => this._spectate(d);
    }
    // whoever I watch died or left: the next one
    if (kc && (kc.followId == null || this.alive[kc.followId] === false || !this.players.has(kc.followId))) this._spectate(1);
  }

  /** Living teammates I can watch, in id order. */
  _watchable() {
    const mine = this.players.get(this.me)?.team;
    const opp = this.ctx.peek('opponent');
    return [...this.players.values()]
      .filter((p) => p.id !== this.me && this.alive[p.id] !== false && (!isTeamMode(this.settings.mode) || p.team === mine) && opp?.remote?.(p.id))
      .map((p) => p.id)
      .sort((a, b) => a - b);
  }

  _spectate(d) {
    const kc = this.ctx.peek('killcam');
    if (!kc) return;
    const ids = this._watchable();
    if (!ids.length) {
      kc.unfollow();
      return;
    }
    const i = ids.indexOf(kc.followId);
    const next = ids[(i < 0 ? 0 : i + d + ids.length) % ids.length];
    kc.follow(next, playerName(next), ids.length > 1 ? '◀ ▶ / Q E  CHANGE PLAYER  ·  OUT UNTIL THE NEXT ROUND' : 'OUT UNTIL THE NEXT ROUND');
  }

  /** While I'm dead: ease the view onto my killer and follow them. */
  _stepKillcam(dt) {
    const kc = this._killcam;
    const player = this.ctx.peek('player');
    if (!kc || this._deadUntil == null || !player?.movement) return;
    kc.t += dt;
    const av = this.ctx.peek('opponent')?.get(kc.killer)?.avatar;
    if (!av?.root?.visible) return;
    const p = av.position;
    const a = killcamAngles(player.eyePosition, { x: p.x, y: p.y + (av.headY ?? 1.5) * 0.85, z: p.z }, kc.from, kc.t / 0.6);
    player.movement.yaw = a.yaw;
    player.movement.pitch = a.pitch;
  }

  update(dt, ctx) {
    this._heartbeat();
    if (this.host && this.link && this.phase === 'lobby') {
      // the host speaks every second in the room too, so guests don't time out
      const raw = performance.now() / 1000;
      if (raw - (this._lastBeat ?? -1) >= PING_S) {
        this._lastBeat = raw;
        this.link.broadcast({ type: 'p.pong', t: -1 });
      }
    }
    if (this.phase !== 'match') return;
    this._stepKillcam(ctx.time.dt || dt);
    this._stepOut();
    this._bombPlay?.update();
    const nades = ctx.peek('grenades');
    if (nades) nades.enabled = this.live && this.alive[this.me] !== false;
    const raw = ctx.time.raw;
    const rawDt = Math.min(0.1, raw - (this._lastRaw ?? raw));
    this._lastRaw = raw;
    // the rules run on the wall clock: a host whose frame rate drops must
    // not stretch everyone's respawn and match timers (game time is clamped
    // per frame)
    const wall = performance.now() / 1000;
    const wallDt = Math.min(1, wall - (this._lastWall ?? wall));
    this._lastWall = wall;
    if (this.host && this.rules) {
      const w = this.settings.mode === 'koth' ? { inZone: this._inZone() }
        : this._bombPlay ? { where: (id) => this._where(id), using: this._bombPlay.using } : undefined;
      this._hostEvents(this.rules.tick(wallDt, w));
      if (this.live) this._flog.tick(wallDt, () => [...this.players.keys()].filter((id) => this.alive[id] !== false).map((id) => [id, this._held(id)]));
      this._hostPickups();
      this._hpLog.tick(wall, (fn) => { for (const id of this.players.keys()) fn(id, this.hp[id] ?? MAX_HP, this.alive[id] !== false); });
      this._hostFalls();
      this._hostPower();
      this._stepBots(wallDt, raw);
    }
    const ui = ctx.peek('ui');
    if (ui?.state && this._roundEndsAt) ui.state.timeLeft = Math.max(0, this._roundEndsAt - wall);
    // dead: the scoreboard, with the respawn countdown
    const replaying = !!ctx.peek('killcam')?.active;
    if (replaying && this._boardAt != null) {
      this.ui.hideBoard(); // the killcam has the screen; the board comes after it
      this._boardAt = null;
    }
    // (BOMB: once the report is up, spectating has the screen instead)
    if (this._deadUntil != null && !replaying && !(this._bombPlay && this._crShown) && wall - (this._boardAt ?? -1) > 0.1) {
      this._boardAt = wall;
      const left = Math.max(0, this._deadUntil - wall);
      const sub = this._bombPlay ? 'Out until the next round' : `Respawn in ${left.toFixed(1)} s`;
      this.ui.showBoard({ standings: this._standings(), teams: this._teams, mode: this.settings.mode, me: this.me, sub });
    }
    this._stateAcc += rawDt;
    if (this._stateAcc < 1 / STATE_HZ) return;
    this._stateAcc = 0;
    const s = this._myState(raw);
    if (!s) return;
    if (!this.host) {
      this.link?.send({ type: 'p.s', a: packState(s) });
      return;
    }
    // host: one batch per guest with every state that arrived since the last
    // one (each snapshot goes out once), and the host's own
    this._latest.set(this.me, s);
    this._fresh.set(this.me, s);
    for (const b of this._botStates(raw)) {
      this._fresh.set(b.id, b);
      this._applyState(b);
    }
    const fresh = [...this._fresh.values()];
    this._fresh.clear();
    for (const p of this.players.values()) {
      if (!p.peer) continue;
      const out = fresh.filter((x) => x.id !== p.id);
      if (out.length) this.link.send(p.peer, { type: 'p.states', s: out.map(packState) });
    }
  }

  dispose() {
    globalThis.removeEventListener?.('pagehide', this._onPageHide);
    this._report?.dispose();
    this._offHit?.();
    this._offFire?.();
    this._offNade?.();
    this._offBoom?.();
    this._offDet?.();
    this._offFall?.();
    this._offRewind?.();
    this._offKnockWall?.();
    this.link?.close();
    this.ui.dispose();
  }
}

