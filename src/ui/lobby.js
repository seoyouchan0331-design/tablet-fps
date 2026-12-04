/**
 * Duel screens: main menu, join, lobby, results, and small messages.
 * Pure DOM; MatchSystem drives it through show*() and receives the player's
 * choices through the `on` handlers. Every control carries a `data-act`
 * attribute so tools/duel-e2e.mjs can find it.
 *
 *   menu     1v1 ROOM · PARTY ROOM (ui/party.js) · JOIN · PRACTICE
 *   join     code field (4 = duel, 5 = party) · JOIN · BACK
 *   lobby    room code · host settings (aim assist, rounds) · loadout · READY
 *   results  WIN / LOSE · score · REMATCH · LEAVE
 */
import { Loadout } from '../weapons/loadout.js';
import { MAPS, MAP_IDS } from '../arena/layout.js';
import { el } from './util.js';

const CSS = `
.ow-lobby { position: fixed; inset: 0; z-index: 30; display: flex; flex-direction: column; align-items: center;
  justify-content: safe center; gap: 18px; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 24px max(5vw,16px); background: rgba(6,9,12,.86); color: #e8f4f8;
  font-family: "Inter","Helvetica Neue",Arial,sans-serif; text-align: center; touch-action: manipulation;
  user-select: none; -webkit-user-select: none; }
.ow-lobby[hidden] { display: none; }
.ow-lobby h2 { font-size: 32px; letter-spacing: -.02em; }
.ow-lobby .sub { font-size: 15px; color: #a9bcc4; max-width: 520px; }
.ow-lobby .err { font-size: 15px; color: #ff9a8a; min-height: 20px; }
.ow-lobby .row { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; }
.ow-lobby button { min-height: 52px; min-width: 150px; padding: 0 22px; border-radius: 26px; border: 2px solid rgba(61,242,255,.45);
  background: rgba(20,28,34,.85); color: #e8f4f8; font: 700 16px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .06em; }
.ow-lobby button.primary { background: #3df2ff; color: #031015; border-color: #3df2ff; }
.ow-lobby button.on { border-color: #3df2ff; background: rgba(61,242,255,.22); }
.ow-lobby button:disabled { opacity: .45; }
.ow-lobby .code { font: 800 64px ui-monospace,monospace; letter-spacing: .2em; color: #3df2ff; }
.ow-lobby input { width: 260px; height: 64px; border-radius: 12px; border: 2px solid rgba(61,242,255,.5); background: #0d1418;
  color: #e8f4f8; font: 800 40px ui-monospace,monospace; letter-spacing: .3em; text-align: center; text-transform: uppercase; }
.ow-lobby .label { font-size: 13px; color: #a9bcc4; letter-spacing: .08em; }
.ow-lobby .score { font: 800 56px ui-monospace,monospace; }
.ow-lobby .set { display: flex; flex-direction: column; align-items: center; gap: 8px; }
/* READY / LEAVE stay on screen however tall the settings get */
.ow-lobby .actions { position: sticky; bottom: 0; padding: 8px 12px; border-radius: 30px; background: rgba(6,9,12,.92); }
/* Phones in landscape (~360-430 px tall): one line per setting, smaller buttons. */
@media (max-height: 560px) {
  .ow-lobby { gap: 6px; padding: 8px max(3vw,12px); }
  .ow-lobby h2 { font-size: 22px; }
  .ow-lobby.in-room h2, .ow-lobby [data-act="map-note"] { display: none; }
  .ow-lobby .sub { font-size: 12px; }
  .ow-lobby .set { flex-direction: row; gap: 10px; }
  .ow-lobby .set .label { min-width: 84px; text-align: right; }
  .ow-lobby .row { gap: 8px; flex-wrap: nowrap; }
  .ow-lobby button { min-height: 38px; min-width: 0; padding: 0 14px; font-size: 13px; border-radius: 19px; }
  .ow-lobby .code { font-size: 44px; }
  .ow-lobby input { height: 52px; font-size: 32px; }
  .ow-lobby .score { font-size: 40px; }
  .ow-lobby .actions { padding: 4px 10px; }
}
.ow-lobby .stats { display: flex; flex-wrap: wrap; gap: 6px 14px; justify-content: center; align-items: baseline; max-width: 640px;
  padding: 10px 16px; border-radius: 14px; background: rgba(20,28,34,.85); font: 600 14px "Inter","Helvetica Neue",Arial,sans-serif; color: #a9bcc4; }
.ow-lobby .stats b { font: 800 20px ui-monospace,monospace; color: #3df2ff; }
/* ---- the main menu (showMenu) ---------------------------------------- */
.ow-lobby.mm { justify-content: flex-start; gap: 14px; padding: 0 0 18px; background: linear-gradient(180deg, rgba(8,14,22,.35), rgba(8,14,22,.15) 40%, rgba(8,14,22,.6)); }
.mm-top { position: sticky; top: 0; z-index: 2; width: 100%; display: flex; align-items: center; gap: 18px; padding: 10px max(3vw,16px);
  background: rgba(16,24,34,.92); border-bottom: 2px solid rgba(61,242,255,.25); }
.mm-logo { font: italic 900 26px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .02em; color: #fff; white-space: nowrap;
  padding-left: 14px; border-left: 6px solid #3df2ff; }
.mm-tabs { display: flex; gap: 4px; flex: 1; justify-content: center; }
.ow-lobby .mm-tabs button { min-width: 0; min-height: 44px; padding: 0 18px; border: 0; border-radius: 8px; background: transparent; font-size: 17px; letter-spacing: .08em; color: #b9c8d4; }
.ow-lobby .mm-tabs button.on { color: #fff; background: rgba(61,242,255,.12); box-shadow: inset 0 -3px 0 #3df2ff; }
.mm-lv { display: flex; flex-direction: column; align-items: flex-end; white-space: nowrap; }
.mm-lv b { font: 800 18px ui-monospace,monospace; color: #3df2ff; }
.mm-lv span { font-size: 11px; color: #a9bcc4; }
.mm-modes { display: flex; padding: 4px; border-radius: 26px; background: rgba(16,24,34,.88); margin-top: 6px; }
.ow-lobby .mm-modes button { min-width: 0; min-height: 44px; padding: 0 26px; border: 0; border-radius: 22px; background: transparent; color: #c8d6e0; font-size: 16px; }
.ow-lobby .mm-modes button.on { background: rgba(61,242,255,.18); color: #fff; box-shadow: inset 0 -3px 0 #3df2ff; }
.mm-stage { display: flex; align-items: center; justify-content: center; gap: clamp(14px, 4vw, 60px); flex: 1; min-height: 0; width: 100%; }
.ow-lobby .mm-slot { width: clamp(110px, 16vw, 220px); height: clamp(150px, 34vh, 330px); min-width: 0; padding: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 6px; border-radius: 16px; border: 2px solid rgba(255,255,255,.22); background: rgba(40,52,64,.45); }
.mm-slots { display: grid; gap: 10px; width: clamp(110px, 16vw, 220px); }
.mm-slots.n7 { grid-template-columns: 1fr 1fr; width: clamp(150px, 20vw, 280px); }
.mm-slots.n7[data-side=left] { grid-template-columns: 1fr; width: clamp(80px, 10vw, 140px); }
.ow-lobby .mm-slots.n7 .mm-slot { width: 100%; height: clamp(60px, 14vh, 130px); }
.ow-lobby .mm-slots.n7 .mm-slot .plus { font-size: 34px; }
.ow-lobby .mm-slot.filled { border-color: #3df2ff; background: rgba(61,242,255,.18); }
.mm-slot.filled .lbl { color: #fff; max-width: 90%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-slot .plus { font: 300 64px/1 "Inter",Arial,sans-serif; color: rgba(255,255,255,.7); }
.mm-slot .lbl { font-size: 12px; letter-spacing: .16em; color: rgba(255,255,255,.6); }
.mm-card { position: relative; width: clamp(170px, 22vw, 300px); height: clamp(210px, 46vh, 440px); border-radius: 18px; overflow: hidden;
  border: 3px solid #3df2ff; background: radial-gradient(circle at 50% 35%, #5fd6ff, #1784c9 70%); box-shadow: 0 0 30px rgba(61,242,255,.45); }
.mm-robot { position: absolute; inset: 0 0 22% 0; width: 100%; height: 78%; }
.mm-plate { position: absolute; left: 0; right: 0; bottom: 0; padding: 8px 6px 10px; background: rgba(16,24,34,.92); display: flex; flex-direction: column; align-items: center; }
.mm-plate b { font: 900 22px "Inter",Arial,sans-serif; letter-spacing: .04em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-plate span { font: 800 15px ui-monospace,monospace; color: #3df2ff; }
.mm-note { font-size: 16px; font-weight: 600; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.6); text-align: center; padding: 0 16px; }
.mm-bar { display: flex; gap: clamp(10px, 2vw, 24px); align-items: center; justify-content: center; flex-wrap: wrap; padding: 0 16px; }
.ow-lobby .mm-bar button { min-height: 60px; min-width: 180px; border-radius: 12px; font-size: 18px; border: 0; background: rgba(40,52,64,.92); }
.ow-lobby .mm-bar .mm-start { min-width: clamp(220px, 30vw, 420px); min-height: 72px; background: #ff4f57; color: #fff; font: italic 900 34px "Inter",Arial,sans-serif;
  letter-spacing: .04em; box-shadow: 0 6px 0 #b8323a; }
.mm-panel { margin-top: 20px; width: min(560px, 92vw); padding: 18px; border-radius: 16px; background: rgba(16,24,34,.92); border: 1px solid rgba(61,242,255,.3);
  display: flex; flex-direction: column; align-items: center; gap: 12px; }
.mm-panel h3 { letter-spacing: .16em; }
.mm-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: 100%; }
.mm-grid div { padding: 10px; border-radius: 10px; background: rgba(255,255,255,.05); display: flex; flex-direction: column; }
.mm-grid span { font-size: 11px; letter-spacing: .14em; color: #8fa0b0; }
.mm-grid b { font: 800 24px ui-monospace,monospace; color: #3df2ff; }
@media (max-height: 560px) {
  .ow-lobby.mm { gap: 6px; padding-bottom: 8px; }
  .mm-top { padding: 4px 12px; gap: 8px; }
  .mm-logo { font-size: 17px; padding-left: 8px; border-left-width: 4px; }
  .ow-lobby .mm-tabs button { min-height: 34px; padding: 0 10px; font-size: 13px; }
  .mm-lv span { display: none; }
  .ow-lobby .mm-modes button { min-height: 32px; padding: 0 14px; font-size: 13px; }
  .mm-slot .plus { font-size: 36px; }
  .ow-lobby .mm-slot { height: 34vh; width: 22vh; }
  .mm-slots { width: 22vh; gap: 4px; }
  .mm-slots.n7 { width: 26vh; }
  .mm-slots.n7[data-side=left] { width: 13vh; }
  .ow-lobby .mm-slots.n7 .mm-slot { height: 9vh; border-width: 1px; border-radius: 8px; }
  .ow-lobby .mm-slots.n7 .mm-slot .plus { font-size: 18px; }
  .mm-slots.n7 .mm-slot .lbl { display: none; }
  .mm-card { height: 42vh; width: 32vh; border-width: 2px; flex: none; }
  .mm-stage { flex: none; }
  .mm-plate { padding: 3px 4px 5px; }
  .mm-plate b { font-size: 15px; }
  .mm-plate span { font-size: 12px; }
  .mm-note { font-size: 12px; }
  .ow-lobby .mm-bar { flex-wrap: nowrap; }
  .ow-lobby .mm-bar button { min-height: 40px; min-width: 0; font-size: 13px; padding: 0 14px; }
  .ow-lobby .mm-bar .mm-start { min-height: 46px; font-size: 22px; min-width: 160px; box-shadow: 0 4px 0 #b8323a; }
}
@media (max-width: 700px) { .mm-tabs { display: none; } }
.ow-mm-on .ow-hud, .ow-mm-on .ow-touch, .ow-mm-on .ow-minimap, .ow-mm-on .ow-compass, .ow-mm-on .ow-killfeed, .ow-mm-on .ow-feed { visibility: hidden !important; }
.ow-toast { position: fixed; left: 50%; top: 18%; transform: translateX(-50%); z-index: 31; padding: 10px 18px; border-radius: 10px;
  background: rgba(10,14,18,.85); color: #fff; font: 600 16px "Inter","Helvetica Neue",Arial,sans-serif; pointer-events: none; }
.ow-toast[hidden] { display: none; }
`;

export class Lobby {
  /**
   * @param {HTMLElement} host
   * @param {{practice:Function, create:Function, join:(code:string)=>void, ready:(primary:string)=>void,
   *          settings:(s:{aimAssist:string, winTarget:number})=>void, rematch:Function, leave:Function}} on
   */
  constructor(host, on) {
    this.on = on;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-lobby', host);
    this.toastEl = el('div', 'ow-toast', host);
    this.toastEl.hidden = true;
    this.primary = 'rifle';
    this.secondary = 'pistol';
    this.open = false;
    this.hide();
  }

  _clear() {
    if (this.main) this.on.menuShown?.(false);
    this.main = false;
    this.root.classList.remove('in-room', 'mm');
    this.root.replaceChildren();
    this.root.hidden = false;
    this.open = true;
  }

  _btn(parent, label, act, fn, primary = false) {
    const b = el('button', primary ? 'primary' : null, parent, label);
    b.type = 'button';
    b.dataset.act = act;
    b.addEventListener('click', fn);
    return b;
  }

  // INSTALL APP: Android Chrome's own install prompt, or, on iPhone/iPad
  // Safari (no prompt there), how to add it to the home screen.
  _installButton(row) {
    const inst = globalThis.__install;
    if (!inst || inst.standalone || window.top !== window) return;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const b = this._btn(row, 'INSTALL APP', 'install', async () => {
      if (inst.prompt) {
        inst.prompt.prompt();
        await inst.prompt.userChoice.catch(() => null);
        inst.prompt = null;
        b.hidden = true;
        return;
      }
      const tip = this.root.querySelector('.err');
      if (tip) tip.textContent = ios ? 'Safari: Share → Add to Home Screen (공유 → 홈 화면에 추가)' : 'Browser menu → Install app / Add to Home screen (메뉴 → 앱 설치)';
    });
    b.hidden = !inst.prompt && !ios;
    inst.changed = () => { b.hidden = inst.standalone || (!inst.prompt && !ios); };
  }

  hide() {
    if (this.main) this.on.menuShown?.(false);
    this.main = false;
    this.root.hidden = true;
    this.open = false;
  }

  showMenu(error = '') {
    this._clear();
    this.main = true;
    this.root.classList.add('mm');
    const R = this.root;
    const st = this.on.stats?.();
    // ---- top bar: logo, PLAY / LOADOUT / STATS / SETTINGS, level ----------
    const top = el('div', 'mm-top', R);
    el('div', 'mm-logo', top, 'TABLET FPS');
    const tabs = el('div', 'mm-tabs', top);
    const page = this._page ?? 'play';
    const tab = (id, label, fn) => {
      const b = this._btn(tabs, label, `tab-${id}`, fn);
      b.classList.toggle('on', page === id);
    };
    tab('play', 'PLAY', () => { this._page = 'play'; this.showMenu(); });
    tab('loadout', 'LOADOUT', () => { this._page = 'loadout'; this.showMenu(); });
    tab('stats', 'STATS', () => { this._page = 'stats'; this.showMenu(); });
    tab('settings', 'SETTINGS', () => this.on.openSettings?.());
    const lv = el('div', 'mm-lv', top);
    lv.dataset.act = 'stats';
    el('b', null, lv, `LV ${st?.level ?? 1}`);
    if (st) el('span', null, lv, `${st.toNext.toLocaleString('en-US')} XP to LV ${st.level + 1}`);
    this._installButton(top);

    if (page === 'loadout') this._mmLoadout(R);
    else if (page === 'stats') this._mmStats(R, st);
    else this._mmPlay(R, st);
    el('div', 'err', R, error);
    this.on.menuShown?.(true);
  }

  /** PLAY: mode tabs, the player card with friend slots, PRACTICE / START / PARTY CODE. */
  _mmPlay(R, st) {
    const MODES = {
      duel: { label: 'DUEL', note: '1v1 with a friend: share a 4-letter room code.', go: () => this.on.create() },
      party: { label: 'PARTY', note: 'Up to 8 players: free-for-all, teams, King of the Hill or Gun Game.', go: () => this.on.party?.() },
      bomb: { label: 'BOMB', note: 'Teams, rounds, no respawns: plant the bomb at A or B, or defend.', go: () => this.on.bomb?.() },
      bots: { label: 'VS BOTS', note: 'A party room against bots: no network needed.', go: () => this.on.bots?.() },
    };
    this._mode = MODES[this._mode] ? this._mode : 'duel';
    const seg = el('div', 'mm-modes', R);
    for (const [id, m] of Object.entries(MODES)) {
      const b = this._btn(seg, m.label, `mm-mode-${id}`, () => { this._mode = id; this.showMenu(); });
      b.classList.toggle('on', this._mode === id);
    }
    const stage = el('div', 'mm-stage', R);
    // one slot per friend the mode takes: 1 in a 1v1, 7 in a party (up to 8);
    // a friend I invited shows in theirs
    const n = { duel: 1, party: 7, bomb: 7, bots: 0 }[this._mode];
    const invited = this.on.invited?.() ?? [];
    let k = 0;
    const slots = (count, side) => {
      const col = el('div', `mm-slots n${n}`, stage);
      col.dataset.side = side;
      for (let i = 0; i < count; i++, k++) {
        const f = invited[k];
        const s = this._btn(col, '', `invite-${k}`, () => this.on.friends?.());
        s.className = 'mm-slot' + (f ? ' filled' : '');
        el('span', 'plus', s, f ? '✓' : '+');
        el('span', 'lbl', s, f ? f.name : 'INVITE');
      }
    };
    if (n > 1) slots(3, 'left');
    else el('div', 'mm-slots', stage); // keeps the card in the middle
    const card = el('div', 'mm-card', stage);
    if (this.on.robot) card.appendChild(this.on.robot());
    const plate = el('div', 'mm-plate', card);
    el('b', null, plate, (this.on.name?.() || 'PLAYER').toUpperCase());
    el('span', null, plate, `LV ${st?.level ?? 1}`);
    if (n) slots(n > 1 ? 4 : 1, 'right');
    else el('div', 'mm-slots', stage);
    el('div', 'mm-note', R, MODES[this._mode].note + (n > 1 ? ' Invite up to 7 friends.' : n === 1 ? ' Invite 1 friend.' : ''));
    const bar = el('div', 'mm-bar', R);
    this._btn(bar, '◎  PRACTICE', 'practice', () => this.on.practice());
    const start = this._btn(bar, 'START', 'start', () => MODES[this._mode].go(), true);
    start.classList.add('mm-start');
    this._btn(bar, 'PARTY CODE', 'join', () => this.showJoin());
  }

  _mmStats(R, st) {
    const box = el('div', 'mm-panel', R);
    el('h3', null, box, 'STATS');
    if (!st) return el('div', 'sub', box, 'No games yet.');
    const f = (n) => n.toLocaleString('en-US');
    const grid = el('div', 'mm-grid', box);
    for (const [k, v] of [['LEVEL', st.level], ['KILLS', f(st.kills)], ['K/D', st.kd.toFixed(2)], ['HEADSHOTS', `${Math.round(st.hs)}%`],
      ['WINS', `${st.wins}/${st.matches}`], ['WIN RATE', `${Math.round(st.winRate)}%`]]) {
      const c = el('div', null, grid);
      el('span', null, c, k);
      el('b', null, c, String(v));
    }
    el('div', 'sub', box, `${f(st.toNext)} XP to LV ${st.level + 1}`);
  }

  _mmLoadout(R) {
    const box = el('div', 'mm-panel', R);
    el('h3', null, box, 'KNIFE');
    el('div', 'sub', box, 'Looks only: every knife hits the same.');
    const row = el('div', 'row', box);
    const cur = this.on.knife?.() ?? 'combat';
    for (const id of ['combat', 'karambit', 'butterfly']) {
      const b = this._btn(row, id.toUpperCase(), `mm-knife-${id}`, () => { this.on.knife?.(id); this.showMenu(); });
      b.classList.toggle('on', cur === id);
    }
    el('div', 'sub', box, 'Guns are picked in each room before a match.');
  }

  showJoin(error = '') {
    this._clear();
    el('h2', null, this.root, 'Join a room');
    el('div', 'sub', this.root, "Enter the code on your friend's screen: 4 characters for a 1v1, 5 for a party.");
    const input = el('input', null, this.root);
    input.maxLength = 5;
    input.autocapitalize = 'characters';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.dataset.act = 'code';
    const row = el('div', 'row', this.root);
    const go = this._btn(row, 'JOIN', 'join-go', () => this.on.join(input.value), true);
    this._btn(row, 'BACK', 'back', () => this.showMenu());
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing a code must not move the player
      if (e.key === 'Enter') go.click();
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    el('div', 'err', this.root, error);
    setTimeout(() => input.focus(), 0);
  }

  showBusy(title, sub = '') {
    this._clear();
    el('h2', null, this.root, title);
    if (sub) el('div', 'sub', this.root, sub);
    this._btn(el('div', 'row', this.root), 'CANCEL', 'leave', () => this.on.leave());
  }

  showWaiting(code) {
    this._clear();
    el('div', 'label', this.root, 'ROOM CODE');
    const c = el('div', 'code', this.root, code);
    c.dataset.act = 'room-code';
    el('div', 'sub', this.root, 'Send this code to your friend. Same Wi-Fi gives the lowest ping.');
    this._btn(el('div', 'row', this.root), 'CANCEL', 'leave', () => this.on.leave());
  }

  /**
   * @param {{role:'host'|'guest', code:string, settings:{aimAssist:string, winTarget:number},
   *          myReady:boolean, oppReady:boolean}} s
   */
  showLobby(s) {
    this._clear();
    this.root.classList.add('in-room');
    el('div', 'label', this.root, `ROOM ${s.code} · ${s.role === 'host' ? 'YOU ARE HOST' : 'CONNECTED'}`);
    el('h2', null, this.root, 'Get ready');

    this.netEl = el('div', 'sub', this.root, '');
    this.netEl.dataset.act = 'net-info';
    this.setNet(s.net);
    const set = (label) => {
      const g = el('div', 'set', this.root);
      el('div', 'label', g, label);
      return el('div', 'row', g);
    };
    const aa = set('AIM ASSIST');
    for (const v of ['off', 'low', 'medium']) {
      const b = this._btn(aa, v.toUpperCase(), `aa-${v}`, () => this.on.settings({ ...s.settings, aimAssist: v }));
      b.classList.toggle('on', s.settings.aimAssist === v);
      b.disabled = s.role !== 'host' || s.myReady;
    }
    const mr = set('MAP');
    const cur = s.settings.map ?? 'grid';
    for (const id of MAP_IDS) {
      const b = this._btn(mr, MAPS[id].label, `map-${id}`, () => this.on.settings({ ...s.settings, map: id }));
      b.classList.toggle('on', cur === id);
      b.disabled = s.role !== 'host' || s.myReady;
    }
    el('div', 'sub', this.root, MAPS[cur]?.note ?? '').dataset.act = 'map-note';
    const rr = set('FIRST TO');
    for (const n of [3, 5, 7]) {
      const b = this._btn(rr, String(n), `rounds-${n}`, () => this.on.settings({ ...s.settings, winTarget: n }));
      b.classList.toggle('on', s.settings.winTarget === n);
      b.disabled = s.role !== 'host' || s.myReady;
    }
    const lo = set('PRIMARY');
    for (const id of Loadout.PRIMARIES) {
      const b = this._btn(lo, id.toUpperCase(), `primary-${id}`, () => {
        this.primary = id;
        this.showLobby(s);
      });
      b.classList.toggle('on', this.primary === id);
      b.disabled = s.myReady;
    }
    // the secondary: one button on the primary's line that cycles (phones have no room for another line)
    const secs = Loadout.SECONDARIES.filter((id) => id !== this.primary);
    const sec = secs.includes(this.secondary) ? this.secondary : 'pistol';
    const sb = this._btn(lo, `2ND: ${sec.toUpperCase()} ▸`, 'secondary', () => {
      this.secondary = secs[(secs.indexOf(sec) + 1) % secs.length];
      this.on.secondary?.(this.secondary);
      this.showLobby(s);
    });
    sb.disabled = s.myReady;
    const lv = s.oppLv ? ` (LV ${s.oppLv})` : '';
    const st = el('div', 'sub', this.root, s.oppReady ? `Opponent${lv} is ready.` : `Waiting for opponent${lv} to be ready…`);
    st.dataset.act = 'opp-ready';
    const row = el('div', 'row actions', this.root);
    const ready = this._btn(row, s.myReady ? 'READY ✓' : 'READY', 'ready', () => this.on.ready(this.primary), true);
    ready.disabled = s.myReady;
    this._btn(row, 'LEAVE', 'leave', () => this.on.leave());
  }

  /** @param {{win:boolean, score:{me:number, them:number}, waiting:boolean}} r */
  showResults(r) {
    this._clear();
    const h = el('h2', null, this.root, r.win ? 'YOU WIN' : 'YOU LOSE');
    h.dataset.act = 'result';
    el('div', 'score', this.root, `${r.score.me} – ${r.score.them}`);
    const row = el('div', 'row', this.root);
    const re = this._btn(row, r.waiting ? 'WAITING…' : 'REMATCH', 'rematch', () => this.on.rematch(), true);
    re.disabled = r.waiting;
    this._btn(row, 'LEAVE', 'leave', () => this.on.leave());
  }

  /**
   * Connection line: DIRECT (device to device) or RELAY (via a TURN server,
   * when the networks don't allow a direct path), and the ping.
   * @param {{route?:string, rtt?:number|null}} [net]
   */
  setNet(net) {
    if (!this.netEl?.isConnected) return;
    const route = net?.route === 'direct' ? 'DIRECT' : net?.route === 'relay' ? 'RELAY' : 'CONNECTING…';
    const ms = net?.rtt != null ? ` · ${Math.round(net.rtt)} ms` : '';
    const warn = net?.rtt != null && net.rtt > 120 ? ' · laggy' : '';
    this.netEl.textContent = `Connection: ${route}${ms}${warn}`;
  }

  toast(msg, seconds = 2.5) {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => (this.toastEl.hidden = true), seconds * 1000);
  }

  dispose() {
    clearTimeout(this._toastT);
    this.root.remove();
    this.toastEl.remove();
    this.style.remove();
  }
}
