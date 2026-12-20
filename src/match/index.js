/**
 * MatchSystem — menu, lobby and the 1v1 duel.
 *
 * Roles: the room creator is HOST. The host runs RoundsMode, owns both players'
 * HP and validates hit claims; the guest only reports its own shots/hits and
 * state. Both sides run the same `_apply*` handlers for host-originated events,
 * the host simply calls them locally as well as sending them.
 *
 * Hits: a bullet hitting the opponent's avatar on MY screen emits
 * `damage:dealt` (physics). That event is intercepted here (prepended), never
 * applied locally, and turned into a HIT claim tagged with the shot's sequence
 * number. The host accepts at most one hit per shot, validates it
 * (validate.js), applies damage and broadcasts HP. Fire-rate checks use the
 * shooter's own clock (shot timestamps travel with FIRE/HIT).
 *
 * Transport: `?net=bc` uses BroadcastChannel (two tabs, automated tests);
 * otherwise PeerJS WebRTC.
 */
import { HpLog } from '../weapons/twin.js';
import { guardFaces } from '../weapons/blade.js';
import { KIT_MOVES } from '../weapons/abilities.js';
import { grappleState, grappleIn, maulState, maulIn, maulArmor, myMaulArmor } from '../party/wire.js';
import * as THREE from 'three';
import { MSG } from '../net/protocol.js';
import { makeRoomCode, isRoomCode, isPartyCode, normaliseRoomCode } from '../net/roomcode.js';
import { BroadcastTransport } from '../net/transport.js';
import { RoundsMode } from './rounds.js';
import { validateHit, HitLedger } from './validate.js';
import { KNIFE } from '../weapons/knife.js';
import { ABILITIES } from '../weapons/abilities.js';
import { cleanKnock, knockMe, wallDamage } from '../weapons/knock.js';
import { ClockSync } from './interp.js';
import { applyDamage, MAX_HP } from '../opponent/hitbox.js';
import { Lobby } from '../ui/lobby.js';
import { RoundPick } from '../ui/roundpick.js';
import { DeathRecap } from '../ui/deathrecap.js';
import { killcamAngles } from './killcam.js';
import { Loadout } from '../weapons/loadout.js';
import { MAPS } from '../arena/layout.js';
import { smoothRtt } from '../net/ice.js';
import { blastDamage, blastDist, blastWeapon, BLAST_KINDS } from '../weapons/grenades.js';
import { cleanChat } from '../ui/chat.js';
import { PACK } from '../world/healthpacks.js';
import { cleanName } from '../ui/party.js';
import { PowerHost } from '../weapons/orbital-host.js';
import { RobotCard } from '../ui/robotcard.js';
import { saveSettings } from '../core/settings.js';
import { priceOf } from '../shop/index.js';
import { defaultSkin } from '../weapons/skins.js';
import { Scoreboard, scoreRows } from '../ui/scoreboard.js';
import { PARTY_MODES, isTeamMode } from '../party/rules.js';
import { playerName, levels } from '../ui/party.js';
import { ResultsScreen } from '../ui/results.js';

const STATE_HZ = 30;
/** Both sides ping every second; silence this long means the other device is gone. */
const PING_S = 1;
const SILENCE_S = 4;
const ERRORS = {
  'room-not-found': 'Room not found. Check the code and that your friend is still on the lobby screen.',
  'room-taken': 'That room code is in use. Try again.',
  timeout: "Couldn't connect — try again, or switch one device to another network (some Wi-Fi blocks game connections).",
  network: "Couldn't reach the connection service. Check the internet connection.",
};

export class MatchSystem {
  static id = 'match';
  static deps = ['player', 'weapons', 'opponent', 'practice', 'ui', 'physics'];

  async init(ctx) {
    this.ctx = ctx;
    this.net = new URLSearchParams(globalThis.location?.search ?? '').get('net') ?? 'peer';
    this.phase = 'boot'; // boot | menu | practice | connecting | lobby | match | results
    this.transport = null;
    this.role = null;
    this.code = null;
    this.settings = { aimAssist: 'low', winTarget: 5, map: 'grid' };
    this.ready = { host: false, guest: false };
    this.rematch = { host: false, guest: false };
    this.myPrimary = 'rifle';
    this.mode = null;
    this.hp = { host: MAX_HP, guest: MAX_HP };
    this.alive = { host: true, guest: true };
    this.score = { host: 0, guest: 0 };
    this.live = false;
    this._seq = 0;
    this._shots = { host: new Map(), guest: new Map() }; // seq -> {t, prev}
    this._lastShotT = { host: -Infinity, guest: -Infinity };
    this._hits = new HitLedger();
    this._stateAcc = 0;
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._from = new THREE.Vector3();

    this.deathRecap = new DeathRecap(document.getElementById('ui') ?? document.body);
    this._taken = []; // hits I took this round, for the recap
    this._killcam = null;
    // Between rounds: re-pick the primary (applies at once, see RoundPick).
    this.roundPick = new RoundPick(document.getElementById('ui') ?? document.body, Loadout.PRIMARIES, (id) => {
      this.myPrimary = id;
      this.ctx.peek('weapons')?.setLoadout(id);
    });
    this.lobby = new Lobby(document.getElementById('ui') ?? document.body, {
      practice: () => this.startPractice(),
      create: () => this.createRoom(),
      party: () => this.ctx.peek('party')?.create(),
      bots: () => this.ctx.peek('party')?.createOffline(),
      bomb: () => this._startBomb(),
      stats: () => this.ctx.peek('stats')?.summary(),
      openSettings: () => this._openSettings(),
      friends: () => this.ctx.peek('friends')?.toggle(true),
      partyState: () => this.ctx.peek('party')?.menuState?.() ?? null,
      start: (prefs) => this._menuStart(prefs),
      prefsChanged: (prefs) => this.ctx.peek('party')?.setMenuPrefs?.(prefs),
      leaveParty: () => this.ctx.peek('party')?.leave(),
      friendList: () => this.ctx.peek('friends')?.menuList?.() ?? [],
      invite: (code) => this.ctx.peek('friends')?.invite(code),
      primary: (id) => this.ctx.peek('party')?.setPrimary?.(id),
      robot: () => {
        if (typeof document === 'undefined') return null;
        this._robot ??= new RobotCard();
        return this._robot.canvas;
      },
      name: () => { try { return cleanName(localStorage.getItem('tfps.name')); } catch { return ''; } },
      knife: (id) => {
        const s = this.ctx.settings;
        if (id && s) {
          s.knifeSkin = id;
          saveSettings(s);
          this.ctx.peek('melee')?.setSkin?.(id);
        }
        return s?.knifeSkin ?? 'combat';
      },
      inventory: () => ({
        get: (gun) => (gun === 'knife' ? this.ctx.settings?.knifeSkin : this.ctx.settings?.weaponSkins?.[gun]),
        owns: (gun, id) => this.ctx.peek('shop')?.owns(gun, id) ?? true,
        price: (gun, id) => priceOf(gun, id),
        set: (gun, id) => {
          const s = this.ctx.settings;
          if (!s) return;
          if (this.ctx.peek('shop') && !this.ctx.peek('shop').owns(gun, id)) return;
          if (gun === 'knife') {
            s.knifeSkin = id;
            this.ctx.peek('melee')?.setSkin?.(id);
          } else {
            s.weaponSkins ??= {};
            if (id === 'default') delete s.weaponSkins[gun];
            else s.weaponSkins[gun] = id;
            this.ctx.peek('weapons')?.setSkin?.(gun, id);
          }
          saveSettings(s);
          this.ctx.peek('party')?.skinsChanged?.();
        },
      }),
      shop: () => {
        const shop = this.ctx.peek('shop');
        const inv = this.lobby.on.inventory();
        return {
          wallet: shop.wallet,
          buy: (gun, id) => shop.wallet.buy(gun, id),
          buyBundle: (bid) => shop.wallet.buyBundle(bid),
          equip: (gun, id) => inv.set(gun, id),
          worn: (gun) => inv.get(gun) ?? defaultSkin(gun),
        };
      },
      menuShown: (on) => {
        this._menuOn = on;
        // the arena shows through: no HUD and no gun in hand behind the menu
        if (typeof document !== 'undefined') document.body.classList.toggle('ow-mm-on', on);
        if (this.ctx.viewScene) this.ctx.viewScene.visible = !on;
        const w = this.ctx.peek('weapons');
        if (on && w) w.secondaryPick = this.lobby.secondary;
        if (on) this._robot?.start();
        else this._robot?.stop();
      },
      secondary: (id) => { const w = this.ctx.peek('weapons'); if (w) w.secondaryPick = id; },
      join: (code) => this.joinRoom(code),
      ready: (primary) => this.setReady(primary),
      settings: (s) => this.changeSettings(s),
      rematch: () => this.requestRematch(),
      leave: () => this.leave(),
    });

    // Tab (or the touch SCORES button): kills / deaths / assists for everyone
    this.scoreboard = typeof document === 'undefined' ? null : new Scoreboard(document.getElementById('ui') ?? document.body, { touch: !!ctx.config.touch });

    this._offHit = ctx.events.prepend('damage:dealt', (e) => this._onLocalHit(e));
    this._offFire = ctx.events.on('weapon:fire', (e) => this._onLocalFire(e));
    // grenades: both sides fly every grenade; the host applies the blast
    this._nadeOwner = new Map(); // grenade id -> 'host' | 'guest'
    this._offNade = ctx.events.on('grenade:throw', (e) => {
      if (this.phase !== 'match' || !this.live) return;
      this._nadeOwner.set(e.gid, this.role);
      this._send(MSG.NADE, { gid: e.gid, o: e.origin, v: e.vel, k: e.kind });
    });
    this._offDet = ctx.events.on('grenade:det', (e) => {
      if (this.phase === 'match') this._send(MSG.NADEDET, { gid: e.gid, p: e.p });
    });
    this._offBoom = ctx.events.on('grenade:explode', (e) => this._onBoom(e));
    this._offFall = ctx.events.on('player:fall', (e) => this._onLocalFall(e));
    this._hpLog = new HpLog();
    // REWIND (FLICKER): the host owns health, so it heals from its own record
    this._offKnockWall = ctx.events.on('player:knock-wall', (e) => {
      if (this.phase !== 'match') return;
      const q = e.position, p = [q.x, q.y + 1.1, q.z];
      if (this.role === 'host') this._hostWallSlam('host', p);
      else this._send(MSG.KNOCKWALL, { p });
    });
    this._offRewind = ctx.events.on('player:rewind', (e) => {
      if (this.phase !== 'match' || !this.live) return;
      e.handled = true;
      if (this.role === 'host') this._hostRewind('host');
      else this._send(MSG.REWIND, {});
    });
    // Closing the tab / app: tell the other side right away (best effort).
    this._onPageHide = () => this.transport?.close();
    globalThis.addEventListener?.('pagehide', this._onPageHide);
  }

  _myLv() {
    return this.ctx.peek('stats')?.level ?? 1;
  }

  get other() {
    return this.role === 'host' ? 'guest' : 'host';
  }

  // ------------------------------------------------------------------ flow --
  showMenu(error = '') {
    if (!this.ctx.peek('party')?.active) this.ctx.peek('chat')?.detach();
    this._teardownMatch();
    this.phase = 'menu';
    this.ctx.peek('practice')?.setActive(true);
    this.ctx.peek('player')?.setControlEnabled?.(false);
    this.lobby.showMenu(error);
  }

  /** START on the main menu: alone, or as the party's leader. */
  _menuStart(prefs) {
    const P = this.ctx.peek('party');
    if (P?.phase === 'lobby') {
      if (!P.host) return;
      const humans = [...P.players.values()].filter((p) => !p.bot).length;
      if (prefs.mode === 'duel') return humans === 2 ? P.startDuel() : this.createRoom();
      return P.goMatch(prefs);
    }
    if (prefs.mode === 'duel') return this.createRoom();
    const mode = prefs.mode === 'party' ? prefs.sub : prefs.mode === 'bots' ? 'tdm' : 'bomb';
    P?.startSolo({ mode, map: prefs.map, bots: Math.max(1, prefs.bots), level: prefs.level, coop: prefs.mode === 'bots', primary: this.lobby.primary });
  }

  /** BOMB from the menu: a party room set to BOMB (friends join, the host adds bots). */
  async _startBomb() {
    const P = this.ctx.peek('party');
    if (!P) return;
    await P.create();
    if (P.phase === 'lobby' && P.host) P._changeSettings({ ...P.settings, mode: 'bomb' });
  }

  /** SETTINGS from the menu: the pause menu's settings, then back to the menu. */
  _openSettings() {
    const ui = this.ctx.peek('ui');
    if (!ui?.menu) return;
    this.lobby.hide();
    const off = this.ctx.events.on('ui:pause', (e) => {
      if (e?.paused) return;
      off?.();
      if (this.phase === 'menu') this.lobby.showMenu();
    });
    ui.pause();
  }

  startPractice() {
    this.phase = 'practice';
    this.lobby.leave('PRACTICE', 'FREE PLAY');
    this.ctx.peek('ui')?.loadout?.show();
  }

  async createRoom() {
    this.role = 'host';
    this.code = makeRoomCode();
    this.phase = 'connecting';
    this.lobby.showWaiting(this.code);
    try {
      this.transport = await this._open('host', this.code);
    } catch (err) {
      if (this.phase === 'connecting') this.showMenu(ERRORS[err.message] ?? String(err.message));
      return;
    }
    this._wire();
    this._send(MSG.SETTINGS, { ...this.settings, lv: this._myLv() });
    this._enterLobby();
  }

  async joinRoom(raw) {
    const code = normaliseRoomCode(raw);
    if (isPartyCode(code) && this.ctx.peek('party')) return this.ctx.peek('party').join(code); // 5 characters: a party room
    if (!isRoomCode(code)) return this.lobby.showJoin('Codes are 4 letters/numbers (a duel, like K7QP) or 5 (a party).');
    this.role = 'guest';
    this.code = code;
    this.phase = 'connecting';
    this.lobby.showBusy(`Joining ${code}…`, 'Connecting to your friend.');
    try {
      this.transport = await this._open('guest', code);
    } catch (err) {
      if (this.phase === 'connecting') this.lobby.showJoin(ERRORS[err.message] ?? String(err.message));
      this.phase = 'menu';
      return;
    }
    this._wire();
    this._send(MSG.HELLO, { lv: this._myLv() });
    this._enterLobby();
  }

  async _open(role, code) {
    if (this.net === 'bc') {
      const t = new BroadcastTransport(code, role, { timeout: role === 'guest' ? 5000 : 30 * 60 * 1000 });
      this._pending = t;
      await t.connect();
      return t;
    }
    const { PeerTransport } = await import('../net/peer.js').catch((err) => {
      globalThis.__reloadForNewBuild?.(); // a page from before a deploy: get the new build
      throw err;
    });
    this._abort = new AbortController();
    const opts = { signal: this._abort.signal };
    return role === 'host' ? PeerTransport.host(code, opts) : PeerTransport.join(code, opts);
  }

  _wire() {
    const t = this.transport;
    this.rtt = null; // ms, smoothed
    this.route = 'unknown';
    // the chosen path settles a moment after the channel opens
    setTimeout(() => t.route?.().then((r) => {
      this.route = r;
      this.lobby.setNet({ route: r, rtt: this.rtt });
    }), 1500);
    // Wall clock, not game time: game time is clamped per frame and would
    // stretch the timeout on a slow device.
    this._lastHeard = performance.now() / 1000;
    t.onMessage((m) => {
      this._lastHeard = performance.now() / 1000;
      this._onMessage(m);
    });
    t.onClose(() => {
      if (this.transport !== t) return;
      this.transport = null;
      this.lobby.toast('Opponent disconnected');
      this.showMenu('Opponent disconnected.');
    });
  }

  _enterLobby() {
    // chat: everyone is two people here, so ALL only
    const myName = () => { try { return cleanName(localStorage.getItem('tfps.name')); } catch { return ''; } };
    this.ctx.peek('chat')?.attach({
      team: false,
      send: (text) => {
        const t = cleanChat(text);
        if (!t) return;
        this._send(MSG.CHAT, { text: t, name: myName() });
        this.ctx.peek('chat')?.receive({ from: myName() || 'You', text: t, mine: true, color: '#3df2ff' });
      },
    });
    this.phase = 'lobby';
    this.ready = { host: false, guest: false };
    this._renderLobby();
  }

  _renderLobby() {
    if (this.phase !== 'lobby') return;
    this.lobby.showLobby({
      role: this.role,
      code: this.code,
      settings: this.settings,
      myReady: this.ready[this.role],
      oppReady: this.ready[this.other],
      oppLv: this.oppLv,
      net: { route: this.route, rtt: this.rtt },
    });
  }

  changeSettings(s) {
    if (this.role !== 'host') return;
    this.settings = { aimAssist: s.aimAssist, winTarget: s.winTarget, map: MAPS[s.map] ? s.map : 'grid' };
    this._prefetchMap();
    this._send(MSG.SETTINGS, this.settings);
    this._renderLobby();
  }

  setReady(primary) {
    this.myPrimary = primary;
    this.ready[this.role] = true;
    this._send(MSG.READY, { primary });
    this._renderLobby();
    this._maybeStart();
  }

  /** Fetch the chosen map in the background (arena prepare), so the start need not wait. */
  _prefetchMap() {
    const w = this.ctx.peek('world');
    const map = this.settings?.map;
    if (w?.prepare && map && !w.ready(map)) w.prepare(map);
  }

  _maybeStart() {
    if (this.role !== 'host' || !this.ready.host || !this.ready.guest) return;
    this._send(MSG.MATCH, { kind: 'start', settings: this.settings });
    this._startMatch();
  }

  requestRematch() {
    this.rematch[this.role] = true;
    this._send(MSG.REMATCH, {});
    this._renderResults();
    if (this.role === 'host' && this.rematch.guest) {
      this._send(MSG.MATCH, { kind: 'start', settings: this.settings });
      this._startMatch();
    }
  }

  leave() {
    this._abort?.abort(); // a host still waiting releases its room code now
    this._abort = null;
    const t = this.transport ?? this._pending;
    this.transport = null;
    this._pending = null;
    t?.close();
    this.showMenu();
  }

  // ------------------------------------------------------------ scoreboard --
  _stepScoreboard(ctx) {
    if (!this.scoreboard) return;
    const P = ctx.peek('party');
    const party = P?.phase === 'match';
    const duel = this.phase === 'match';
    const paused = !!ctx.peek('ui')?.menu?.open;
    this.scoreboard.step((party || duel) && !paused, !!ctx.input?.held?.('Tab'), () => (party ? this._partyBoard(P) : this._duelBoard()));
  }

  _partyBoard(P) {
    const mode = P.settings.mode;
    const team = isTeamMode(mode);
    const def = PARTY_MODES[mode];
    const rows = [...P.players.values()].map((p) => {
      const s = P._scores?.[p.id] ?? [];
      return { id: p.id, name: playerName(p.id), team: p.team, k: s[0] ?? 0, d: s[1] ?? 0, a: s[2] ?? 0, lv: p.lv ?? levels.get(p.id), bot: !!p.bot, dead: P.alive?.[p.id] === false, me: p.id === P.me };
    });
    const myTeam = P.players.get(P.me)?.team;
    return {
      title: def?.label ?? mode.toUpperCase(),
      teams: team ? [...(P._teams ?? [0, 0])] : null,
      sub: `TO ${P.settings.scoreLimit ?? def?.def} ${def?.unit ?? 'KILLS'}`,
      rows: scoreRows(rows, team, myTeam),
    };
  }

  _duelBoard() {
    const me = this.score?.[this.role] ?? 0, them = this.score?.[this.other] ?? 0;
    const myName = (() => { try { return localStorage.getItem('tfps.name') || 'You'; } catch { return 'You'; } })();
    return {
      title: 'DUEL',
      teams: [me, them],
      sub: 'ROUNDS',
      rows: [
        { id: 0, name: myName, team: 0, k: me, d: them, a: 0, me: true },
        { id: 1, name: 'Opponent', team: 1, k: them, d: me, a: 0 },
      ],
    };
  }

  // ----------------------------------------------------------------- match --
  _startMatch() {
    const ctx = this.ctx;
    // the map's files first (usually fetched already, when it was picked: _prefetchMap)
    const w = ctx.peek('world');
    const map = this.settings.map ?? 'grid';
    if (w?.ready && !w.ready(map)) {
      this.lobby.toast('LOADING MAP…', 4);
      const tok = (this._startTok = (this._startTok ?? 0) + 1);
      w.prepare(map).then(() => {
        if (tok === this._startTok && (this.phase === 'lobby' || this.phase === 'results')) this._startMatch();
      });
      return;
    }
    this.phase = 'match';
    ctx.events.emit('match:start', {}); // kill counters / banners reset
    this.rematch = { host: false, guest: false };
    this.lobby.leave(MAPS[this.settings.map ?? 'grid']?.label ?? '', 'DUEL · 1V1');
    this.results?.hide();
    ctx.config.aimAssist = this.settings.aimAssist;
    ctx.peek('practice')?.setActive(false);
    ctx.peek('world')?.load?.(this.settings.map ?? 'grid'); // both sides build the host's pick
    ctx.peek('opponent')?.setVisible(true);
    ctx.peek('weapons')?.setLoadout(this.myPrimary);
    const player = ctx.peek('player');
    if (player?.health) player.health.regenEnabled = false;
    this.score = { host: 0, guest: 0 };
    this._hits.clear();
    this.clock = new ClockSync(); // maps the opponent's STATE timestamps onto our clock
    const ui = ctx.peek('ui');
    if (ui?.state) {
      ui.state.mode = 'DUEL';
      ui.state.scoreUs = ui.state.scoreThem = 0;
    }
    this._pw = null;
    this.ctx.peek('orbital')?.setState({}, this.role);
    if (this.role === 'host') {
      this.mode = new RoundsMode({ winTarget: this.settings.winTarget, roundTime: MAPS[this.settings.map]?.roundTime ?? 30 });
      this._broadcastRound(this.mode.start());
    }
  }

  _broadcastRound(events) {
    for (const ev of events) {
      const body = { ev, spawns: { host: this.mode.spawnFor('host'), guest: this.mode.spawnFor('guest') } };
      this._send(MSG.ROUND, body);
      this._applyRound(body);
    }
  }

  _applyRound({ ev, spawns }) {
    const ctx = this.ctx;
    const player = ctx.peek('player');
    const ui = ctx.peek('ui');
    this.score = ev.score;
    if (ui?.state) {
      ui.state.scoreUs = ev.score[this.role];
      ui.state.scoreThem = ev.score[this.other];
    }
    if (ev.type === 'countdown') {
      this.deathRecap.hide();
      this._killcam = null;
      this.ctx.peek('killcam')?.stop();
      this._taken = [];
      this.live = false;
      this.hp = { host: MAX_HP, guest: MAX_HP };
      this.alive = { host: true, guest: true };
      player?.respawn(spawns[this.role]);
      if (player?.health) player.health.regenEnabled = false;
      ctx.peek('weapons')?.refillAll(ev.round === 1);
      const nades = ctx.peek('grenades');
      if (nades) {
        nades.clear();
        nades.refill();
        nades.enabled = false; // until the round is live
      }
      // the countdown: free to move inside a barrier round my spawn (the other spawn's is drawn too)
      const bar = ctx.peek('barrier');
      bar?.clear();
      const pos = player?.movement?.position;
      if (pos) bar?.circle(pos.x, pos.z, 4.5, pos.y);
      const other = ctx.peek('world')?.spawn?.(spawns[this.other])?.position;
      if (other) bar?.circle(other.x, other.z, 4.5, other.y ?? 0, { hold: false });
      player?.setControlEnabled?.(true);
      ui?.banner?.show(`Round ${ev.round}`, `${ev.score[this.role]} – ${ev.score[this.other]}`);
      this._roundEndsAt = null;
      if (ev.round > 1) this.roundPick.show(this.myPrimary); // still open from the round end
    } else if (ev.type === 'live') {
      this.roundPick.hide();
      this.live = true;
      ctx.peek('barrier')?.clear();
      if (ctx.peek('grenades')) ctx.peek('grenades').enabled = true;
      player?.setControlEnabled?.(true);
      this._roundEndsAt = ctx.time.raw + (ev.time ?? 30);
      ui?.banner?.show('Fight!', '');
    } else if (ev.type === 'roundEnd') {
      this.live = false; // (the survivor walks about until the next round; nobody can be hurt now)
      const title = ev.winner === this.role ? 'Round won' : ev.winner ? 'Round lost' : 'Draw';
      ui?.banner?.show(title, `${ev.score[this.role]} – ${ev.score[this.other]}`);
      this.roundPick.show(this.myPrimary);
      ctx.events.emit('round:end', { win: ev.winner === this.role, mode: 'duel' });
    } else if (ev.type === 'matchEnd') {
      this.roundPick.hide();
      this.live = false;
      this.phase = 'results';
      this._winner = ev.winner;
      ctx.peek('barrier')?.clear();
      player?.setControlEnabled?.(false);
      ctx.events.emit('match:result', { win: ev.winner === this.role, mode: 'duel' });
      this._renderResults();
    }
  }

  _renderResults() {
    if (this.phase !== 'results') return;
    this.results ??= new ResultsScreen(document.getElementById('ui') ?? document.body);
    const win = this._winner === this.role;
    const b = this._duelBoard();
    const rows = b.rows.map((r) => ({ ...r, score: 100 * r.k, team: r.me ? 0 : 1 }));
    const waiting = this.rematch[this.role];
    this.results.show({
      result: win ? 'win' : 'loss',
      title: win ? 'YOU WIN' : 'YOU LOSE',
      sub: 'ROUNDS WON',
      mode: 'DUEL',
      map: MAPS[this.settings.map]?.label ?? '',
      us: b.teams[0], them: b.teams[1],
      rows, cards: rows, mvp: win ? rows[0].id : rows[1].id,
      credits: this.ctx.peek('shop')?.earned?.(),
      again: waiting ? 'WAITING…' : 'REMATCH', againAct: 'rematch', againDisabled: waiting,
      onAgain: () => this.requestRematch(),
      onLeave: () => this.leave(),
    });
  }

  _teardownMatch() {
    this.ctx.peek('barrier')?.clear();
    this.results?.hide();
    this.roundPick?.hide();
    this.deathRecap?.hide();
    this._killcam = null;
    this.ctx.peek('killcam')?.stop();
    this.ctx.peek('world')?.load?.('grid'); // practice lives on GRID
    this.live = false;
    this.mode = null;
    this.ctx.peek('opponent')?.setVisible(false);
    const nades = this.ctx.peek('grenades');
    if (nades) {
      nades.clear();
      nades.enabled = true;
    }
    const touch = this.ctx.peek('ui')?.touch;
    if (touch) touch.ping = null;
    const player = this.ctx.peek('player');
    if (player?.health) player.health.regenEnabled = true;
    const ui = this.ctx.peek('ui');
    if (ui?.state) ui.state.mode = 'TDM';
  }

  // ------------------------------------------------------------- shooting --
  _onLocalFire(e) {
    if (e?.remote || this.phase !== 'match' || !this.live) return;
    const t = this.ctx.time.raw;
    const seq = ++this._seq;
    this._noteShot(e, seq);
    this._recordShot(this.role, seq, t);
    // Both sides announce shots: the host books them for hit checks, and the
    // other player hears and sees the opponent's gun go off.
    const fire = { seq, t, weapon: e?.weapon?.id ?? this._weaponId() };
    if (e?.melee && e.kind === 'heavy') fire.k = 1; // a knife's heavy stab
    this._send(MSG.FIRE, fire);
    this._flushClaims(e, seq, t);
  }

  /** The opponent fired: muzzle flash and gunshot at their gun. */
  _remoteFire(m) {
    const opp = this.ctx.peek('opponent');
    const at = opp?.avatar?.position;
    if (!at || !opp.avatar.root?.visible) return;
    const e = this._remoteFireEvent ?? (this._remoteFireEvent = {
      remote: true, weapon: 'rifle', origin: new THREE.Vector3(), dir: new THREE.Vector3(), seed: 0, flashScale: 0.8,
    });
    e.weapon = typeof m.weapon === 'string' ? m.weapon : 'rifle';
    if (e.weapon === 'gale') return void this.ctx.events.emit('gale:remote', { avatar: opp.avatar });
    if (e.weapon === 'blink' || e.weapon === 'rewind') return void this.ctx.events.emit('flicker:remote', { avatar: opp.avatar, kind: e.weapon });
    if (e.weapon === 'punch' || e.weapon === 'slam') return void this.ctx.events.emit('impact:remote', { avatar: opp.avatar, kind: e.weapon });
    if (KIT_MOVES.has(e.weapon)) return void this.ctx.events.emit('ability:remote', { avatar: opp.avatar, remote: opp.duel ?? opp, id: e.weapon });
    e.kind = m.k ? 'heavy' : 'light';
    e.fx = e.weapon !== 'knife'; // a knife: no muzzle flash (audio swishes)
    opp.avatar.setWeapon?.(e.weapon);
    opp.avatar.fire?.(e.kind); // the held gun kicks (the knife slashes)
    this.ctx.peek('killcam')?.noteFire('opp', e.weapon, e.kind);
    if (opp.avatar.muzzleWorld) opp.avatar.muzzleWorld(e.origin);
    else e.origin.set(at.x, at.y + 1.35, at.z);
    const eye = this.ctx.peek('player')?.eyePosition;
    if (eye) e.dir.copy(eye).sub(e.origin).normalize();
    else e.dir.set(0, 0, 1);
    e.seed = (m.seq * 2654435761) >>> 0;
    this.ctx.events.emit('weapon:fire', e);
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

  _recordShot(who, seq, t) {
    const m = this._shots[who];
    m.set(seq, { t, prev: this._lastShotT[who] });
    this._lastShotT[who] = t;
    if (m.size > 64) m.delete(m.keys().next().value);
  }

  /** Physics says MY bullet hit the opponent: claim it, never apply it here. */
  _onLocalHit(e) {
    const opp = this.ctx.peek('opponent');
    if (!e || e.confirmed || !opp || e.target !== opp.target) return;
    e.killed = false; // the host decides kills
    if (this.phase !== 'match' || !this.live) return;
    const eye = this.ctx.peek('player')?.eyePosition;
    const claim = {
      seq: this._hitSeq(e),
      t: this._shots[this.role].get(this._hitSeq(e))?.t ?? this.ctx.time.raw,
      shooter: this.role,
      target: this.other,
      weapon: ABILITIES[e.weapon] ? e.weapon : this._weaponId(),
      from: eye ? [eye.x, eye.y, eye.z] : [0, 0, 0],
      point: e.point ? [e.point.x, e.point.y, e.point.z] : [0, 0, 0],
      part: e.headshot ? 'head' : 'body',
      amount: e.amount ?? 0,
    };
    if (e.knock) claim.kb = e.knock;
    // the number on screen: what the host will take (a headshot's multiplier, an execute), not the raw round
    const shown = applyDamage((this.hp[this.other] ?? MAX_HP) > 0 ? (this.hp[this.other] ?? MAX_HP) : MAX_HP, claim.amount, claim.part, this._claimDef(claim.weapon)).amount;
    if (shown > 0) e.amount = shown;
    if (!this._holdClaim(e, claim)) this._sendClaim(claim);
  }

  _sendClaim(claim) {
    if (this.role === 'host') this._hostHit(claim);
    else this._send(MSG.HIT, claim);
  }

  _hostHit(c) {
    if (!this.mode) return;
    const shot = this._shots[c.shooter].get(c.seq);
    if (!shot) return; // unknown shot
    const weapons = this.ctx.peek('weapons');
    const def = c.weapon === 'knife' ? KNIFE : ABILITIES[c.weapon] ? ABILITIES[c.weapon] : weapons?.states?.get(c.weapon)?.def;
    if ((c.weapon === 'knife' || ABILITIES[c.weapon]) && !(Array.isArray(c.from) && Array.isArray(c.point) && Math.hypot(c.point[0] - c.from[0], c.point[1] - c.from[1], c.point[2] - c.from[2]) <= def.maxClaim)) return; // out of reach
    const maxHits = def?.pellets ?? 1; // a shotgun shell lands once per pellet
    const physics = this.ctx.peek('physics');
    const res = validateHit({ ...c, t: shot.t }, {
      live: this.live && this.mode.state === 'live',
      alive: this.alive,
      lastFire: { [c.shooter]: shot.prev },
      cycleTime: () => def?.minInterval ?? def?.cycleTime ?? 0.05,
      lineOfSight: (a, b) => def?.pierce || physics.lineOfSight(this._v1.fromArray(a), this._v2.fromArray(b)),
    });
    if (!res.ok) return;
    if (!this._hits.take(c.shooter, c.seq, maxHits)) return; // shot already used up
    if (this._hostParry(c.target, c.from)) return;
    const base = Math.round(Math.min(Number(c.amount) || 0, def?.maxDamage ?? def?.damage ?? 40) * this._armor(c.target));
    const r = applyDamage(this.hp[c.target], base, c.part, def);
    this.hp[c.target] = r.hp;
    const body = { victim: c.target, amount: r.amount, headshot: c.part === 'head', killed: r.killed, hp: { ...this.hp }, from: c.from, weapon: c.weapon };
    this._send(MSG.HP, body);
    this._applyHp(body);
    if (r.killed) {
      this.alive[c.target] = false;
      this._broadcastRound(this.mode.kill(c.target));
    } else if (c.weapon === 'punch' || c.weapon === 'quake') {
      // a ROCKET PUNCH throws them back
      const v = cleanKnock(c.kb);
      if (v) this._kbWall = { victim: c.target, by: c.shooter, dmg: wallDamage(v), until: performance.now() / 1000 + 1.5 };
      if (v && c.target === this.role) knockMe(this.ctx, v);
      else if (v) this._send(MSG.KNOCK, { v });
    }
  }

  /** Host: the target's guard (KAGEBLADE parry, VOLTMAUL spin) faces the shot: blocked. */
  /** Host: what `target`'s damage is scaled by (VOLTMAUL held with the hammer in hand takes less). */
  _armor(target) {
    if (target === this.role) return myMaulArmor(this.ctx);
    return this._otherAt?.armor ?? 1;
  }

  _hostParry(target, from) {
    let up = false, pos = null, yaw = 0;
    if (target === this.role) {
      up = !!this.ctx.peek('weapons')?.guardActive?.();
      const pl = this.ctx.peek('player');
      pos = pl?.position;
      yaw = pl?.yaw ?? 0;
    } else if (this._otherAt) {
      up = performance.now() / 1000 - this._otherAt.guard < 0.15;
      pos = this._otherAt;
      yaw = this._otherAt.yaw;
    }
    if (!up || !pos || !guardFaces(pos, yaw, from)) return false;
    const m = { who: target, from, at: [pos.x, pos.y + 1.3, pos.z] };
    this._send(MSG.PARRY, m);
    this._applyParry(m);
    return true;
  }

  _applyParry(m) {
    const at = Array.isArray(m?.at) && m.at.length === 3 && m.at.every(Number.isFinite) ? new THREE.Vector3().fromArray(m.at) : null;
    const mine = m?.who === this.role;
    if (mine) this.ctx.peek('weapons')?.onParried?.(m.from);
    if (at) this.ctx.events.emit('guard:spark', { at, me: mine });
  }

  /** Host: the thrown player hit a wall: the punch's wall damage, and both see the crash. */
  _hostWallSlam(victim, pos) {
    const w = this._kbWall;
    if (!w || w.victim !== victim) return;
    this._kbWall = null;
    if (performance.now() / 1000 > w.until || !this.mode || !this.live || this.mode.state !== 'live' || !this.alive[victim]) return;
    const p = Array.isArray(pos) && pos.length === 3 && pos.every(Number.isFinite) ? pos : [0, 0, 0];
    this._send(MSG.KNOCKWALL, { p });
    this.ctx.events.emit('impact:wallslam', { point: this._v1.fromArray(p).clone() });
    const r = applyDamage(this.hp[victim], Math.round(w.dmg * this._armor(victim)), 'body');
    this.hp[victim] = r.hp;
    const body = { victim, amount: r.amount, headshot: false, killed: r.killed, hp: { ...this.hp }, from: p, weapon: 'punch' };
    this._send(MSG.HP, body);
    this._applyHp(body);
    if (r.killed) {
      this.alive[victim] = false;
      this._broadcastRound(this.mode.kill(victim));
    }
  }

  /** Host: a grenade went off: the other player takes the blast if in reach and in sight. */
  _onBoom(e) {
    const owner = this._nadeOwner.get(e.gid);
    this._nadeOwner.delete(e.gid);
    if (this.role !== 'host' || !owner || !this.mode || !this.live || this.mode.state !== 'live') return;
    const victim = owner === 'host' ? 'guest' : 'host';
    if (!this.alive[victim] || !this.alive[owner]) return;
    const q = victim === this.role ? this.ctx.peek('player')?.position : this.ctx.peek('opponent')?.avatar?.position;
    if (!q) return;
    const b = e.position;
    const chest = { x: q.x, y: q.y + 1.0, z: q.z };
    const dmg = blastDamage(e.kind, blastDist(e.kind, q, b));
    if (dmg < 1) return;
    if (!this.ctx.peek('physics').lineOfSight(this._v1.set(b.x, b.y + 0.2, b.z), this._v2.set(chest.x, chest.y, chest.z))) return;
    const r = applyDamage(this.hp[victim], Math.round(dmg * this._armor(victim)), 'body');
    this.hp[victim] = r.hp;
    const body = { victim, amount: r.amount, headshot: false, killed: r.killed, hp: { ...this.hp }, from: [b.x, b.y, b.z], weapon: blastWeapon(e.kind) };
    this._send(MSG.HP, body);
    this._applyHp(body);
    if (r.killed) {
      this.alive[victim] = false;
      this._broadcastRound(this.mode.kill(victim));
    }
  }

  /** Host: a player who drops past the map's floor of the void loses the round. */
  _hostFalls() {
    const ky = MAPS[this.settings.map]?.layout.killY;
    if (ky == null || !this.live || this.mode?.state !== 'live') return;
    for (const role of ['host', 'guest']) {
      if (!this.alive[role]) continue;
      const q = role === this.role ? this.ctx.peek('player')?.position : this.ctx.peek('opponent')?.avatar?.position;
      if (!q || q.y >= ky) continue;
      this.hp[role] = 0;
      const body = { victim: role, amount: 100, headshot: false, killed: true, hp: { ...this.hp }, from: [q.x, q.y, q.z], weapon: 'fall' };
      this._send(MSG.HP, body);
      this._applyHp(body);
      this.alive[role] = false;
      this._broadcastRound(this.mode.kill(role));
    }
  }

  // ------------------------------------------------- the orbital laser --
  /** Host: the power weapon (weapons/orbital-host.js) on a map that has one. */
  _hostPower() {
    const L = MAPS[this.settings.map]?.layout;
    if (!L?.power || !this.live || this.mode?.state !== 'live') return;
    this._pw ??= new PowerHost({
      layout: L,
      players: () => [{ id: 'host' }, { id: 'guest' }],
      alive: (id) => !!this.alive[id],
      where: (id) => {
        const q = id === this.role ? this.ctx.peek('player')?.position : this.ctx.peek('opponent')?.avatar?.position;
        return q ? { x: q.x, y: q.y, z: q.z } : null;
      },
      canHit: (a, v) => a !== v,
      damage: (a, v, amount, pos) => this._hostHurt(v, amount, pos, 'laser'),
      send: (st) => {
        this._send(MSG.POWER, st);
        this._applyPower(st);
      },
    });
    this._pw.tick();
  }

  /** A hard landing in a duel: the host owns HP, so it goes there (none outside a live round). */
  _onLocalFall(e) {
    if (!e || !['connecting', 'lobby', 'match', 'results'].includes(this.phase)) return;
    e.handled = true;
    if (this.phase !== 'match' || !this.live || this.mode?.state !== 'live') return;
    if (this.role === 'host') this._hostFall(this.role, e.amount);
    else this._send(MSG.FALL, { amount: e.amount });
  }

  _hostFall(victim, amount) {
    const a = Math.min(200, Number(amount) || 0);
    if (a <= 0 || !this.mode || !this.live || this.mode.state !== 'live') return;
    const q = victim === this.role ? this.ctx.peek('player')?.position : this.ctx.peek('opponent')?.avatar?.position;
    this._hostHurt(victim, a, q ? [q.x, q.y, q.z] : [0, 0, 0], 'fall');
  }

  /** Host: damage from no bullet (a blast, a beam): HP, both sides told, maybe the round. */
  _hostHurt(victim, amount, from, weapon) {
    if (!this.alive[victim]) return;
    const r = applyDamage(this.hp[victim], weapon === 'fall' ? amount : Math.round(amount * this._armor(victim)), 'body');
    this.hp[victim] = r.hp;
    const body = { victim, amount: r.amount, headshot: false, killed: r.killed, hp: { ...this.hp }, from, weapon };
    this._send(MSG.HP, body);
    this._applyHp(body);
    if (r.killed) {
      this.alive[victim] = false;
      this._broadcastRound(this.mode.kill(victim));
    }
  }

  /** Both: what the host says about the laser (drawn by the orbital system). */
  _applyPower(m) {
    const orb = this.ctx.peek('orbital');
    const was = orb?.state.holder;
    orb?.setState(m, this.role);
    const banner = this.ctx.peek('ui')?.banner;
    if (m.say === 'soon') banner?.show('Orbital laser', 'in 10 s · tower top');
    else if (m.say === 'ready') banner?.show('Orbital laser', 'on the tower top');
    else if (m.say === 'taken' && m.holder !== was) banner?.show(m.holder === this.role ? 'You have the orbital laser' : 'They have the laser', m.holder === this.role ? 'Press LASER' : '');
  }

  /** My FIRE (in the sky view), at the target ring. */
  orbitalFire(at) {
    const b = at.map((v) => Math.round(v * 100) / 100);
    if (this.role === 'host') this._pw?.fire(this.role, b);
    else this._send(MSG.LASER, { b });
  }

  /** My beam's foot, ~10 times a second. */
  orbitalAim(at) {
    const now = performance.now() / 1000;
    if (now - (this._aimSent ?? 0) < 0.1) return;
    this._aimSent = now;
    const b = at.map((v) => Math.round(v * 100) / 100);
    if (this.role === 'host') this._pw?.aim(this.role, b);
    else this._send(MSG.LASERAIM, { b });
  }

  /** Host: a hurt player on a ready health pack gets +50 (both sides hear of it). */
  _hostPickups() {
    const pk = this.ctx.peek('pickups');
    if (!pk?.packs.length || !this.live) return;
    for (const role of ['host', 'guest']) {
      if (!this.alive[role] || this.hp[role] >= MAX_HP) continue;
      const q = role === this.role ? this.ctx.peek('player')?.position : this.ctx.peek('opponent')?.avatar?.position;
      if (!q) continue;
      const i = pk.packAt(q.x, q.y, q.z);
      if (i < 0) continue;
      const m = { role, hp: Math.min(MAX_HP, this.hp[role] + PACK.heal), pack: i };
      this._send(MSG.HEAL, m);
      this._applyHeal(m);
    }
  }

  _applyHeal(m) {
    if (m.role !== 'host' && m.role !== 'guest' || !Number.isFinite(m.hp)) return;
    this.hp[m.role] = m.hp;
    // pack -1: a REWIND heal, no pack taken and no pickup sound
    if (m.pack >= 0) this.ctx.peek('pickups')?.take(m.pack);
    if (m.role === this.role) {
      const h = this.ctx.peek('player')?.health;
      if (h && m.hp > h.value) h.heal(m.hp - h.value);
      if (m.pack >= 0) this.ctx.events.emit('pickup:health', { amount: PACK.heal });
    }
  }

  /** Host: a REWIND — health back to the best of now and 3 s ago. */
  _hostRewind(role) {
    if (!this.live || !this.alive[role]) return;
    const hp = this.hp[role] ?? MAX_HP;
    const to = Math.min(MAX_HP, this._hpLog.target(role, performance.now() / 1000, hp));
    if (!(to > hp)) return;
    const m = { role, hp: to, pack: -1 };
    this._send(MSG.HEAL, m);
    this._applyHeal(m);
  }

  /** I died: say how, and swing the view to the killer. */
  _onKilled(m) {
    const player = this.ctx.peek('player');
    const eye = player?.eyePosition;
    const from = Array.isArray(m.from) ? { x: m.from[0], y: m.from[1], z: m.from[2] } : null;
    const distance = eye && from ? Math.hypot(from.x - eye.x, from.y - eye.y, from.z - eye.z) : NaN;
    this.deathRecap.show({
      weapon: typeof m.weapon === 'string' ? m.weapon : '',
      headshot: !!m.headshot,
      distance,
      hits: this._taken,
      oppHp: m.hp?.[this.other],
    });
    const mv = player?.movement;
    // the replay from their eyes; the old view swing only if there's nothing to replay
    const replay = m.weapon !== 'fall' && this.ctx.peek('killcam')?.start('opp', 'OPPONENT');
    this._killcam = !replay && mv ? { t: 0, from: { yaw: mv.yaw, pitch: mv.pitch }, fallback: from } : null;
  }

  _stepKillcam(dt) {
    const kc = this._killcam;
    const player = this.ctx.peek('player');
    if (!kc || !player?.movement) return;
    kc.t += dt;
    const av = this.ctx.peek('opponent')?.avatar;
    const p = av?.root?.visible ? av.position : null;
    const target = p ? { x: p.x, y: p.y + (av.headY ?? 1.5) * 0.85, z: p.z } : kc.fallback;
    if (!target) return;
    const a = killcamAngles(player.eyePosition, target, kc.from, kc.t / 0.6);
    player.movement.yaw = a.yaw;
    player.movement.pitch = a.pitch;
  }

  _applyHp(m) {
    this.hp = m.hp;
    const ev = this.ctx.events;
    if (m.victim === this.role) {
      this._taken.push({ amount: Number(m.amount) || 0, headshot: !!m.headshot });
      if (m.killed) this._onKilled(m);
      this._from.fromArray(m.from ?? [0, 0, 0]);
      ev.emit('damage:dealt', { target: this.ctx.peek('player'), amount: m.amount, headshot: m.headshot, killed: m.killed, from: this._from, confirmed: true });
    } else if (!m.killed && (m.weapon === 'grenade' || m.weapon === 'rocket' || m.weapon === 'laser')) {
      // my grenade or laser hurt the opponent: a hit marker (bullets get theirs on the shot)
      const opp = this.ctx.peek('opponent');
      ev.emit('damage:dealt', { target: opp.target, amount: m.amount, headshot: false, killed: false, point: opp.avatar.position, confirmed: true });
    } else if (m.killed) {
      const opp = this.ctx.peek('opponent');
      ev.emit('damage:dealt', { target: opp.target, amount: m.amount, headshot: m.headshot, killed: true, point: opp.avatar.position, confirmed: true, noNumber: m.weapon !== 'grenade' && m.weapon !== 'laser' });
    }
  }

  // -------------------------------------------------------------- network --
  _send(type, body) {
    this.transport?.send({ ...body, type });
  }

  _onMessage(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case MSG.PING:
        if (Number.isFinite(m.t)) this._send(MSG.PONG, { t: m.t });
        break;
      case MSG.PONG:
        if (Number.isFinite(m.t)) {
          const ms = (performance.now() / 1000 - m.t) * 1000;
          if (ms >= 0 && ms < 5000) this.rtt = smoothRtt(this.rtt, ms);
          this.lobby.setNet({ route: this.route, rtt: this.rtt });
          const touch = this.ctx.peek('ui')?.touch;
          if (touch) touch.ping = this.rtt;
        }
        break;
      case MSG.HELLO:
        if (Number.isInteger(m.lv)) this.oppLv = m.lv;
        if (this.role === 'host') this._send(MSG.SETTINGS, { ...this.settings, lv: this._myLv() });
        this._renderLobby();
        break;
      case MSG.SETTINGS:
        if (Number.isInteger(m.lv)) this.oppLv = m.lv;
        if (this.role === 'guest') {
          this.settings = { aimAssist: m.aimAssist, winTarget: m.winTarget, map: MAPS[m.map] ? m.map : 'grid' };
          this._prefetchMap();
          this._renderLobby();
        }
        break;
      case MSG.READY:
        this.ready[this.other] = true;
        this._renderLobby();
        this._maybeStart();
        break;
      case MSG.MATCH:
        if (this.role === 'guest' && m.kind === 'start') {
          this.settings = m.settings ?? this.settings;
          this._startMatch();
        }
        break;
      case MSG.ROUND:
        if (this.role === 'guest' && m.ev) this._applyRound(m);
        break;
      case MSG.FIRE:
        if (this.role === 'host' && Number.isFinite(m.seq) && Number.isFinite(m.t)) this._recordShot('guest', m.seq, m.t);
        if (this.live) this._remoteFire(m);
        break;
      case MSG.HIT:
        if (this.role === 'host' && m.shooter === 'guest' && m.target === 'host') this._hostHit(m);
        break;
      case MSG.HP:
        if (this.role === 'guest') this._applyHp(m);
        break;
      case MSG.STATE: {
        const now = this.ctx.time.raw;
        if (Number.isFinite(m.x) && Number.isFinite(m.z)) this._otherAt = { x: m.x, y: m.y, z: m.z, yaw: Number.isFinite(m.yaw) ? m.yaw : 0, guard: m.pa ? performance.now() / 1000 : this._otherAt?.guard ?? -1, armor: maulArmor(m.w, m.mh) };
        // Sender timestamps keep 30 Hz snapshots evenly spaced even when Wi-Fi
        // delivers them in bursts (receive time would collapse a burst to one).
        const t = this.clock && Number.isFinite(m.t) ? this.clock.map(m.t, now) : now;
        this.ctx.peek('opponent')?.push(t, {
          x: m.x, y: m.y, z: m.z, yaw: m.yaw, alive: !!m.alive, air: !!m.air, crouch: !!m.crouch,
          pitch: Number.isFinite(m.pitch) ? m.pitch : 0,
          w: typeof m.w === 'string' ? m.w : 'rifle',
          rl: !!m.rl,
          ln: Number.isFinite(m.ln) ? Math.max(-1, Math.min(1, m.ln)) : 0,
          ...grappleIn(m),
          ...maulIn(m),
        });
        break;
      }
      case MSG.REMATCH:
        this.rematch[this.other] = true;
        if (this.role === 'host' && this.rematch.host) {
          this._send(MSG.MATCH, { kind: 'start', settings: this.settings });
          this._startMatch();
        }
        break;
      case MSG.CHAT: {
        const now = performance.now() / 1000;
        if (now - (this._chatAt ?? -1) < 0.5) break; // one line every half second
        this._chatAt = now;
        this.ctx.peek('chat')?.receive({ from: cleanName(m.name) || 'Opponent', text: m.text, color: '#ff7a52' });
        break;
      }
      case MSG.HEAL:
        if (this.role === 'guest') this._applyHeal(m);
        break;
      case MSG.KNOCK:
        if (this.role === 'guest') knockMe(this.ctx, cleanKnock(m.v));
        break;
      case MSG.PARRY:
        if (this.role === 'guest') this._applyParry(m);
        break;
      case MSG.KNOCKWALL:
        if (this.role === 'host') this._hostWallSlam('guest', m.p);
        else if (Array.isArray(m.p) && m.p.every(Number.isFinite)) this.ctx.events.emit('impact:wallslam', { point: this._v1.fromArray(m.p).clone() });
        break;
      case MSG.REWIND:
        if (this.role === 'host') this._hostRewind('guest');
        break;
      case MSG.POWER:
        if (this.role === 'guest') this._applyPower(m);
        break;
      case MSG.LASER:
        if (this.role === 'host') this._pw?.fire(this.other, m.b);
        break;
      case MSG.FALL:
        if (this.role === 'host') this._hostFall(this.other, m.amount);
        break;
      case MSG.LASERAIM:
        if (this.role === 'host') this._pw?.aim(this.other, m.b);
        break;
      case MSG.NADE:
        if (this.phase === 'match' && this.live && typeof m.gid === 'string') {
          this._nadeOwner.set(m.gid, this.other);
          this.ctx.peek('grenades')?.spawn({ gid: m.gid, owner: this.other, origin: m.o, vel: m.v, kind: BLAST_KINDS.includes(m.k) ? m.k : 'grenade' });
        }
        break;
      case MSG.NADEDET:
        if (typeof m.gid === 'string' && this._nadeOwner.get(m.gid) === this.other) this.ctx.peek('grenades')?.detonate(m.gid, m.p);
        break;
      case MSG.BYE:
        this.transport?.close();
        break;
    }
  }

  // ------------------------------------------------------------------ frame --
  /** Heartbeat in every connected phase; a silent peer counts as disconnected. */
  _heartbeat(ctx) {
    const t = this.transport;
    if (!t) return;
    const raw = performance.now() / 1000;
    if (raw - (this._lastPing ?? -1) >= PING_S) {
      this._lastPing = raw;
      this._send(MSG.PING, { t: raw });
    }
    if (raw - this._lastHeard > SILENCE_S) {
      this.transport = null;
      t.close();
      this.lobby.toast('Opponent disconnected');
      this.showMenu('Opponent disconnected.');
    }
  }

  update(dt, ctx) {
    this._heartbeat(ctx);
    this._stepScoreboard(ctx);
    if (this.phase === 'boot') {
      // first frame: other systems are up; the deterministic capture path skips menus
      if (ctx.config.deterministic) this.phase = 'practice';
      else this.showMenu();
      return;
    }
    // the menu: the arena turns slowly behind it
    if (this._menuOn && this.phase === 'menu') {
      const mv = ctx.peek('player')?.movement;
      if (mv) {
        mv.yaw += (ctx.time.raw - (this._menuT ?? ctx.time.raw)) * 0.05;
        mv.pitch += (-0.04 - mv.pitch) * 0.05;
      }
    }
    this._menuT = ctx.time.raw;
    if (this.phase !== 'match') return;
    this._stepKillcam(ctx.time.dt || dt);
    const raw = ctx.time.raw;
    const rawDt = Math.min(0.1, raw - (this._lastRaw ?? raw));
    this._lastRaw = raw;

    if (this.role === 'host' && this.mode) {
      this._broadcastRound(this.mode.tick(rawDt, this.hp));
      this._hostPickups();
      this._hpLog.tick(performance.now() / 1000, (fn) => { for (const r of ['host', 'guest']) fn(r, this.hp[r] ?? MAX_HP, this.alive[r] !== false); });
      this._hostFalls();
      this._hostPower();
    }

    const ui = ctx.peek('ui');
    if (ui?.state && this._roundEndsAt) ui.state.timeLeft = Math.max(0, this._roundEndsAt - raw);

    this._stateAcc += rawDt;
    if (this._stateAcc >= 1 / STATE_HZ) {
      this._stateAcc = 0;
      const p = ctx.peek('player');
      const pos = p?.position;
      if (pos) {
        this._send(MSG.STATE, {
          t: raw,
          air: p.movement ? !p.movement.grounded : false,
          crouch: p.movement ? p.movement.stance !== 'stand' : false,
          ln: Math.round((p.movement?.leanAmount ?? 0) * 100) / 100,
          x: pos.x, y: pos.y, z: pos.z,
          yaw: p.movement?.yaw ?? 0,
          pitch: p.movement?.pitch ?? 0,
          w: this._weaponId(),
          rl: !!this.ctx.peek('weapons')?.reloading,
          alive: this.alive[this.role] && !p.dead,
          ...grappleState(this.ctx),
          ...maulState(this.ctx),
        });
      }
    }
  }

  dispose() {
    globalThis.removeEventListener?.('pagehide', this._onPageHide);
    this._offHit?.();
    this._offFire?.();
    this._offNade?.();
    this._offBoom?.();
    this._offDet?.();
    this._offFall?.();
    this._offRewind?.();
    this._offKnockWall?.();
    this.transport?.close();
    this.lobby.dispose();
    this.roundPick.dispose();
    this.deathRecap.dispose();
  }
}
