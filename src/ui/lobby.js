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
import { playLogCount, exportPlayLog } from '../stats/fightlog.js';
import { el } from './util.js';
import { renderInventory } from './inventory.js';
import { openWeaponPicker, WEAPON_INFO } from './weaponpicker.js';
import { renderShop } from './shop.js';
import { PARTY_MODES } from '../party/rules.js';
import { BOT_LEVELS } from '../party/bots.js';
import { installTheme, enter, curtainIn, curtainOut } from './theme.js';

/** A steady colour per name (friend and party avatars). */
export function avatarColor(name = '') {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ['#3fd8f2', '#d8f34c', '#ff8a3d', '#b48cff', '#59e08a', '#ff6b9a', '#ffd35a'][h % 7];
}

const CSS = `
.ow-lobby { position: fixed; inset: 0; z-index: 30; display: flex; flex-direction: column; align-items: center;
  justify-content: safe center; gap: 18px; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 24px max(5vw,16px);
  background: linear-gradient(180deg, rgba(18,24,36,.94), rgba(22,28,40,.88) 50%, rgba(14,18,28,.96)); color: var(--ink);
  font-family: var(--ff-b); text-align: center; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.ow-lobby[hidden] { display: none; }
.ow-lobby h2 { font: 800 var(--fs-xl)/1 var(--ff-d); letter-spacing: .04em; text-transform: uppercase; }
.ow-lobby .sub { font: 500 var(--fs-m)/1.35 var(--ff-b); color: var(--mute); max-width: 540px; }
.ow-lobby .err { font: 600 var(--fs-m) var(--ff-b); color: var(--bad); min-height: 20px; }
.ow-lobby .row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.ow-lobby button { min-height: 52px; min-width: 150px; padding: 0 22px; border-radius: 0; border: 1px solid var(--line-2);
  background: rgba(24,30,44,.85); color: var(--ink); font: 700 var(--fs-l) var(--ff-d); letter-spacing: .06em; text-transform: uppercase; cursor: pointer;
  transition: transform .08s ease-out, filter .12s, background-color .15s, box-shadow .15s; }
.ow-lobby button.primary { background: var(--go); color: var(--go-ink); border-color: var(--go); font-weight: 800; }
.ow-lobby button.on { color: var(--ink); background: rgba(30,40,58,.95); border-color: var(--line-2); box-shadow: inset 0 -4px 0 var(--sel); }
.ow-lobby button:disabled { opacity: .4; cursor: default; }
.ow-lobby button:active:not(:disabled) { transform: scale(.97); filter: brightness(1.15); }
@media (hover: hover) { .ow-lobby button:hover:not(:disabled) { filter: brightness(1.16); } }
.ow-lobby .code { font: 800 72px/1 var(--ff-d); letter-spacing: .22em; color: var(--sel); padding: 6px 18px 6px 34px; border: 1px solid var(--line); background: rgba(13,16,21,.6);
  -webkit-user-select: text; user-select: text; }
.ow-lobby input { width: 280px; height: 66px; border-radius: 0; border: 1px solid var(--line-2); border-bottom: 3px solid var(--sel); background: rgba(13,16,21,.8);
  color: var(--ink); font: 800 44px var(--ff-d); letter-spacing: .3em; text-align: center; text-transform: uppercase; outline: none; }
.ow-lobby input:focus { background: rgba(24,30,44,.95); }
.ow-lobby .label { font: 700 var(--fs-s)/1 var(--ff-d); color: var(--mute); letter-spacing: .18em; text-transform: uppercase; }
.ow-lobby .score { font: 800 72px/1 var(--ff-d); letter-spacing: .04em; }
.ow-lobby .set { display: flex; flex-direction: column; align-items: center; gap: 8px; }
/* READY / LEAVE stay on screen however tall the settings get */
.ow-lobby .actions { position: sticky; bottom: 0; padding: 8px 12px; background: rgba(18,24,36,.94); border-top: 1px solid var(--line); }
/* Phones in landscape (~360-430 px tall): one line per setting, smaller buttons. */
@media (max-height: 560px) {
  .ow-lobby { gap: 6px; padding: 8px max(3vw,12px); }
  .ow-lobby.in-room h2, .ow-lobby [data-act="map-note"] { display: none; }
  .ow-lobby .set { flex-direction: row; gap: 10px; }
  .ow-lobby .set .label { min-width: 84px; text-align: right; }
  .ow-lobby .row { gap: 6px; flex-wrap: nowrap; }
  .ow-lobby button { min-height: 38px; min-width: 0; padding: 0 14px; }
  .ow-lobby .code { font-size: 48px; }
  .ow-lobby input { height: 52px; font-size: 32px; }
  .ow-lobby .score { font-size: 48px; }
  .ow-lobby .actions { padding: 4px 10px; }
}
.ow-lobby .stats { display: flex; flex-wrap: wrap; gap: 6px 14px; justify-content: center; align-items: baseline; max-width: 640px;
  padding: 10px 16px; background: var(--panel); border: 1px solid var(--line); font: 700 var(--fs-s) var(--ff-d); letter-spacing: .12em; color: var(--mute); }
.ow-lobby .stats b { font: 800 22px var(--ff-d); color: var(--ink); }
/* the duel results: WIN in lime, LOSE in red */
.ow-lobby h2.win { font-size: clamp(56px, 10vw, 120px); color: var(--go); }
.ow-lobby h2.lose { font-size: clamp(56px, 10vw, 120px); color: var(--bad); }
/* ---- the main menu (showMenu): the party lobby too. Tokens: ui/theme.js ---- */
.ow-lobby.mm { justify-content: flex-start; gap: 0; padding: 0; text-align: center; font-family: var(--ff-b);
  background: linear-gradient(180deg, rgba(18,24,36,.72), rgba(18,24,36,.45) 45%, rgba(18,24,36,.8)); }
.ow-lobby.mm button { border-radius: 0; font-family: var(--ff-d); }
.mm-top { position: sticky; top: 0; z-index: 2; width: 100%; height: 64px; flex: none; display: flex; align-items: stretch; padding: 0 max(2.4vw,14px);
  background: rgba(24,30,44,.96); border-bottom: 1px solid var(--line); }
.mm-logo { display: flex; align-items: center; font: 800 30px var(--ff-d); letter-spacing: .02em; color: var(--ink); white-space: nowrap; }
.mm-crumb { display: flex; align-items: center; margin-left: 18px; padding-left: 18px; border-left: 1px solid var(--line-2); height: 28px; align-self: center;
  font: 600 18px var(--ff-d); letter-spacing: .06em; color: var(--mute); white-space: nowrap; }
.mm-code { display: flex; flex-direction: column; justify-content: center; padding: 0 16px; border: 1px solid var(--line); background: rgba(13,16,21,.7); }
.mm-code span { font: 700 11px/1 var(--ff-d); letter-spacing: .18em; color: var(--mute); }
.mm-code b { font: 800 22px/1.1 var(--ff-d); letter-spacing: .14em; color: var(--sel); -webkit-user-select: text; user-select: text; }
.mm-crumb b { color: var(--ink); font-weight: 700; margin-left: 6px; }
.mm-tabs { display: flex; flex: 1; justify-content: center; }
.ow-lobby .mm-tabs button { min-width: 0; min-height: 0; height: 100%; padding: 0 26px; border: 0; border-right: 1px solid var(--line); background: transparent;
  font: 700 22px var(--ff-d); letter-spacing: .04em; color: var(--mute); }
.ow-lobby .mm-tabs button:last-child { border-right: 0; }
.ow-lobby .mm-tabs button.on { color: var(--ink); box-shadow: inset 0 -4px 0 var(--sel); }
.mm-lv { display: flex; align-items: center; gap: 12px; padding-left: 18px; border-left: 1px solid var(--line-2); height: 40px; align-self: center; }
.mm-hex { width: 50px; height: 56px; display: grid; place-items: center; background: var(--sel); clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); }
.mm-hex div { width: 44px; height: 50px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #1b2232;
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); color: var(--ink); font: 800 22px/0.9 var(--ff-d); }
.mm-hex small { font-size: 10px; letter-spacing: .1em; color: var(--mute); }
.mm-xp { width: 110px; text-align: left; font: 600 12px var(--ff-b); color: var(--mute); }
.mm-xp i { display: block; height: 4px; margin-top: 5px; background: var(--line); } .mm-xp i b { display: block; height: 100%; background: var(--sel); }
.mm-body { flex: 1; min-height: 0; width: 100%; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 16px 84px 18px 16px; position: relative; }
.mm-modes { display: flex; gap: 6px; }
.ow-lobby .mm-modes button { min-width: clamp(110px, 13vw, 180px); min-height: 46px; padding: 0 18px; border: 1px solid var(--line); background: rgba(24,30,44,.85);
  font: 700 21px var(--ff-d); letter-spacing: .04em; color: var(--mute); }
.ow-lobby .mm-modes button.on { color: var(--ink); background: rgba(30,40,58,.95); box-shadow: inset 0 -4px 0 var(--sel); }
.ow-lobby .mm-modes button:disabled { opacity: .35; }
.mm-opts { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
.ow-lobby .mm-opt { min-width: 0; min-height: 38px; padding: 0 14px; border: 1px solid var(--line); background: rgba(24,30,44,.8); display: flex; align-items: center; gap: 10px;
  font: 700 16px var(--ff-d); letter-spacing: .05em; color: var(--ink); }
.ow-lobby .mm-opt span { color: var(--mute); font-weight: 600; font-size: 13px; letter-spacing: .14em; }
.ow-lobby .mm-opt:disabled { opacity: 1; color: var(--mute); }
.mm-step { display: flex; align-items: stretch; border: 1px solid var(--line); background: rgba(24,30,44,.8); }
.mm-step span { display: flex; align-items: center; padding: 0 12px; font: 600 13px var(--ff-d); letter-spacing: .14em; color: var(--mute); }
.mm-step b { display: flex; align-items: center; justify-content: center; min-width: 34px; font: 800 18px var(--ff-d); color: var(--ink); }
.ow-lobby .mm-step button { min-width: 38px; min-height: 38px; padding: 0; border: 0; border-left: 1px solid var(--line); background: transparent; font: 700 20px var(--ff-d); color: var(--ink); }
.mm-stage { display: flex; align-items: center; justify-content: center; gap: clamp(10px, 2.2vw, 34px); flex: 1; min-height: 0; width: 100%; }
.ow-lobby .mm-slot { width: clamp(100px, 13vw, 200px); height: clamp(150px, 36vh, 320px); min-width: 0; padding: 0; position: relative; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--line-2); background: rgba(24,30,44,.38); color: var(--ink); }
.mm-slot .plus { font: 300 56px/1 var(--ff-b); color: rgba(255,255,255,.75); }
.mm-slot .lbl { font: 700 14px var(--ff-d); letter-spacing: .16em; color: var(--mute); }
.ow-lobby .mm-slot.mem { border-color: var(--line-2); background: rgba(24,30,44,.82); justify-content: flex-end; padding-bottom: 12px; }
.mm-slot .av { width: 58%; aspect-ratio: 1; margin-bottom: auto; margin-top: 18%; display: grid; place-items: center; font: 800 40px var(--ff-d); color: #0f1522; }
.mm-slot .nm { font: 800 20px var(--ff-d); letter-spacing: .03em; max-width: 92%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-slot .sb { font: 700 14px var(--ff-d); letter-spacing: .08em; color: var(--sel); }
.mm-slot.bot .sb { color: var(--mute); }
.mm-slot .tag { position: absolute; top: 0; left: 0; right: 0; padding: 4px 0; font: 700 12px var(--ff-d); letter-spacing: .18em; background: var(--sel); color: #0f1522; }
.mm-card { position: relative; width: clamp(160px, 19vw, 280px); height: clamp(220px, 48vh, 430px); overflow: hidden; flex: none;
  border: 2px solid rgba(200,220,240,.75); background: radial-gradient(circle at 50% 32%, #8fd8ff, #3a8fd0 75%); }
.mm-robot { position: absolute; inset: 0 0 21% 0; width: 100%; height: 79%; }
.mm-plate { position: absolute; left: 0; right: 0; bottom: 0; height: 21%; background: #1b2232; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.mm-plate b { font: 800 clamp(18px, 2.2vw, 28px)/1.05 var(--ff-d); letter-spacing: .03em; max-width: 94%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-plate span { font: 800 clamp(15px, 1.8vw, 24px)/1.1 var(--ff-d); color: var(--sel); border-top: 1px solid var(--line); width: 100%; }
.mm-note { font: 600 17px var(--ff-d); letter-spacing: .06em; text-transform: uppercase; color: var(--ink); text-shadow: 0 1px 3px rgba(0,0,0,.6); padding: 0 16px; }
.mm-bar { display: flex; gap: clamp(10px, 2vw, 26px); align-items: center; justify-content: center; padding: 0 16px; }
.ow-lobby .mm-bar button { min-height: 62px; min-width: clamp(150px, 20vw, 290px); border: 2px solid var(--line-2); background: rgba(24,30,44,.85);
  font: 700 24px var(--ff-d); letter-spacing: .04em; color: var(--ink); }
.ow-lobby .mm-bar .mm-start { min-width: clamp(210px, 26vw, 380px); min-height: 76px; border: 0; background: var(--go); color: var(--go-ink); font: 800 46px var(--ff-d); letter-spacing: .03em; }
.ow-lobby .mm-bar .mm-start:disabled { background: rgba(216,243,76,.25); color: var(--ink); font-size: 22px; }
.ow-lobby .mm-bar .bad { color: var(--bad); border-color: rgba(255,77,77,.55); }
.mm-rail { position: absolute; right: 0; top: 0; bottom: 0; width: 70px; background: rgba(20,26,38,.92); border-left: 1px solid var(--line);
  display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 0; overflow-y: auto; }
.ow-lobby .mm-rail button { width: 52px; height: 52px; min-width: 0; min-height: 0; padding: 0; position: relative; border: 1px solid var(--line); background: var(--panel-2);
  font: 800 22px var(--ff-d); color: #0f1522; display: grid; place-items: center; }
.ow-lobby .mm-rail button.off { filter: grayscale(1) brightness(.55); }
.ow-lobby .mm-rail button.add { color: var(--ink); font-weight: 300; font-size: 30px; }
.mm-rail button i { position: absolute; right: -3px; bottom: -3px; width: 12px; height: 12px; border: 2px solid #141a26; background: #59e08a; }
.mm-rail button.off i { display: none; }
.mm-rail .ui-lbl { font-size: 10px; letter-spacing: .12em; }
.mm-pop { position: absolute; right: 78px; z-index: 3; min-width: 200px; padding: 10px; text-align: left; background: var(--panel); border: 1px solid var(--line-2); }
.mm-pop b { display: block; font: 800 20px var(--ff-d); margin-bottom: 2px; } .mm-pop span { display: block; font: 600 13px var(--ff-b); color: var(--mute); margin-bottom: 10px; }
.ow-lobby .mm-pop button { width: 100%; min-height: 42px; margin-top: 4px; font-size: 18px; }
.mm-panel { margin-top: 20px; width: min(620px, 92vw); padding: 20px; background: var(--panel); border: 1px solid var(--line);
  display: flex; flex-direction: column; align-items: center; gap: 12px; }
.mm-panel h3 { font: 800 26px var(--ff-d); letter-spacing: .08em; }
.mm-panel .row button { min-width: 120px; min-height: 46px; border-radius: 0; border: 1px solid var(--line-2); background: var(--panel-2); font: 700 18px var(--ff-d); letter-spacing: .06em; }
.mm-panel .row button.on { background: var(--ink); color: #121826; border-color: var(--ink); }
.mm-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; width: 100%; background: var(--line); border: 1px solid var(--line); }
.mm-grid div { padding: 12px; background: #1b2232; display: flex; flex-direction: column; gap: 4px; }
.mm-grid span { font: 700 12px var(--ff-d); letter-spacing: .16em; color: var(--mute); }
.mm-grid b { font: 800 30px var(--ff-d); color: var(--ink); }
@media (max-height: 560px) {
  .mm-top { height: 44px; }
  .mm-logo { font-size: 20px; } .mm-crumb { font-size: 13px; margin-left: 10px; padding-left: 10px; }
  .ow-lobby .mm-tabs button { padding: 0 12px; font-size: 15px; }
  .mm-hex { transform: scale(.7); } .mm-xp { display: none; } .mm-lv { padding-left: 8px; }
  .mm-body { gap: 6px; padding: 6px 62px 8px 10px; }
  .ow-lobby .mm-modes button { min-height: 32px; font-size: 15px; min-width: 90px; }
  .ow-lobby .mm-opt, .ow-lobby .mm-step button { min-height: 28px; font-size: 13px; } .mm-step b { font-size: 14px; }
  .ow-lobby .mm-slot { height: 30vh; width: 18vh; } .mm-slot .plus { font-size: 30px; } .mm-slot .nm { font-size: 14px; } .mm-slot .av { font-size: 24px; }
  .mm-card { height: 40vh; width: 28vh; }
  .mm-plate b { font-size: 14px; } .mm-plate span { font-size: 12px; }
  .mm-stage { flex: none; }
  .mm-note { font-size: 12px; }
  .ow-lobby .mm-bar button { min-height: 40px; min-width: 0; font-size: 15px; padding: 0 14px; }
  .ow-lobby .mm-bar .mm-start { min-height: 48px; font-size: 26px; min-width: 160px; }
  .mm-rail { width: 52px; } .ow-lobby .mm-rail button { width: 38px; height: 38px; font-size: 16px; }
  .mm-pop { right: 58px; }
}
/* Phones: the page tabs stay (they are the only way to LOADOUT / INVENTORY / STATS / SETTINGS); the rest makes room. */
@media (max-width: 760px) {
  .mm-crumb, .mm-xp { display: none; }
  .mm-logo { font-size: 17px; }
  .mm-tabs { min-width: 0; overflow-x: auto; scrollbar-width: none; justify-content: flex-start; }
  .mm-tabs::-webkit-scrollbar { display: none; }
  .ow-lobby .mm-tabs button { flex: none; padding: 0 10px; font-size: 14px; }
  .mm-lv { padding-left: 6px; }
  .ow-lobby .mm-top > button { min-width: 0; padding: 0 10px; font-size: 13px; }
}
@media (max-width: 520px) { .mm-logo { display: none; } }
.ow-mm-on .ow-chat-btn, .ow-mm-on .ow-chat-bar, .ow-mm-on .ow-sb-btn, .ow-mm-on .ow-hud, .ow-mm-on .ow-touch, .ow-mm-on .ow-minimap, .ow-mm-on .ow-compass, .ow-mm-on .ow-killfeed, .ow-mm-on .ow-feed { visibility: hidden !important; }
.ow-toast { position: fixed; left: 50%; top: 18%; transform: translateX(-50%); z-index: 31; padding: 10px 20px; border-left: 4px solid var(--sel);
  background: var(--panel); color: var(--ink); font: 700 var(--fs-m) var(--ff-d); letter-spacing: .06em; text-transform: uppercase; pointer-events: none;
  animation: ow-toast-in .22s cubic-bezier(.2,.8,.2,1); }
@keyframes ow-toast-in { from { opacity: 0; transform: translate(-50%, -10px); } }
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
    installTheme();
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-lobby', host);
    this.toastEl = el('div', 'ow-toast', host);
    this.toastEl.hidden = true;
    let lo = {};
    try { lo = JSON.parse(localStorage.getItem('tfps.loadout') || '{}'); } catch { /* none */ }
    this.primary = Loadout.PRIMARIES.includes(lo.primary) ? lo.primary : 'rifle';
    this.secondary = Loadout.SECONDARIES.includes(lo.secondary) && lo.secondary !== this.primary ? lo.secondary : 'pistol';
    this.open = false;
    this.hide();
  }

  /** @param {string} screen  which screen is being built (animations play when it changes) */
  _clear(screen = '') {
    this._wasOpen = this.open && !this.root.hidden;
    this._prev = this._wasOpen ? this._screen : '';
    this._screen = screen;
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

  /**
   * Plays the change into the screen just built: from the game a dark fade,
   * to a new screen its blocks slide up in turn, a re-draw of the same screen
   * (an option tapped) only moves what the option changed.
   * @param {string} [sub]  a part of the screen (the main menu's mode)
   */
  _animate(sub = '') {
    const R = this.root;
    const prev = this._prev ?? '';
    const prevSub = this._sub;
    this._sub = sub;
    if (!this._wasOpen) curtainIn();
    if (!this.main) {
      if (prev !== this._screen) enter(R.children);
      return;
    }
    const body = R.querySelector('.mm-body');
    const blocks = [...(body?.children ?? [])].filter((e) => !e.classList.contains('mm-rail'));
    if (!prev.startsWith('menu')) {
      enter([R.querySelector('.mm-top')], { dy: -24, ms: 320 });
      enter([R.querySelector('.mm-rail')], { dx: 40, dy: 0, ms: 320, delay: 80 });
      enter(blocks, { delay: 60 });
    } else if (prev !== this._screen) {
      enter(blocks, { dy: 10, step: 35, ms: 240 });
      R.querySelector('.mm-tabs .on')?.animate?.([{ boxShadow: 'inset 0 0 0 var(--sel)' }, { boxShadow: 'inset 0 -4px 0 var(--sel)' }], { duration: 200, easing: 'ease-out' });
    } else if (sub !== prevSub) {
      const stage = R.querySelector('.mm-stage');
      enter([R.querySelector('.mm-opts'), ...(stage?.children ?? []), R.querySelector('.mm-note')], { dy: 8, step: 30, ms: 220 });
    }
  }

  /** Into the game: the screen zooms away behind a title card (map, mode) while the map loads. */
  leave(title = '', sub = '') {
    if (this.open && !this.root.hidden) curtainOut({ from: this.root, title, sub });
    else if (title) curtainOut({ title, sub });
    this.hide();
  }

  hide() {
    if (this.main) this.on.menuShown?.(false);
    this.main = false;
    this.root.hidden = true;
    this.open = false;
  }

  showMenu(error = '') {
    this._clear(`menu:${this._page ?? 'play'}`);
    this.main = true;
    this.root.classList.add('mm');
    const R = this.root;
    const st = this.on.stats?.();
    const party = this.on.partyState?.() ?? null;
    // ---- top bar: logo, where I am, PLAY / LOADOUT / STATS / SETTINGS, level --
    const top = el('div', 'mm-top', R);
    el('div', 'mm-logo', top, 'TABLET FPS');
    const crumb = el('div', 'mm-crumb', top, party ? 'PARTY' : 'MENU');
    const page = this._page ?? 'play';
    el('b', null, crumb, party ? `/ ${party.players.length}/8` : `/ ${{ play: 'LOBBY', loadout: 'LOADOUT', inventory: 'INVENTORY', shop: 'SHOP', stats: 'STATS' }[page]}`);
    const tabs = el('div', 'mm-tabs', top);
    const tab = (id, label, fn) => this._btn(tabs, label, `tab-${id}`, fn).classList.toggle('on', page === id);
    tab('play', 'PLAY', () => { this._page = 'play'; this.showMenu(); });
    tab('loadout', 'LOADOUT', () => { this._page = 'loadout'; this.showMenu(); });
    tab('inventory', 'INVENTORY', () => { this._page = 'inventory'; this.showMenu(); });
    if (this.on.shop) tab('shop', 'SHOP', () => { this._page = 'shop'; this.showMenu(); });
    tab('stats', 'STATS', () => { this._page = 'stats'; this.showMenu(); });
    tab('settings', 'SETTINGS', () => this.on.openSettings?.());
    const lv = el('div', 'mm-lv', top);
    lv.dataset.act = 'stats';
    if (st) {
      const xp = el('div', 'mm-xp', lv, `${st.toNext.toLocaleString('en-US')} XP to next`);
      el('b', null, el('i', null, xp)).style.width = `${Math.round(100 * (st.frac ?? 0))}%`;
    }
    const hex = el('div', 'mm-hex', lv);
    const hx = el('div', null, hex);
    el('small', null, hx, 'LV');
    hx.append(String(st?.level ?? 1));
    this._installButton(top);

    const body = el('div', 'mm-body', R);
    if (page === 'loadout') this._mmLoadout(body);
    else if (page === 'stats') this._mmStats(body, st);
    else if (page === 'inventory' && this.on.inventory) {
      const api = this.on.inventory();
      api.toShop = () => { this._page = 'shop'; this.showMenu(); };
      renderInventory(body, api, (this._inv ??= {}));
    } else if (page === 'shop' && this.on.shop) {
      renderShop(body, { ...this.on.shop(), msg: this._shopMsg }, (msg) => {
        this._shopMsg = msg;
        this.showMenu();
        this._shopMsg = null;
      });
    }
    else this._mmPlay(body, st, party);
    this._mmRail(body, party);
    el('div', 'err', body, error);
    this.on.menuShown?.(true);
    const pr = this.on.partyState?.()?.prefs ?? this.prefs;
    this._animate(`${pr.mode}:${pr.sub}`);
  }

  /** What the menu last chose (mode, party sub-mode, map, bots, bot level), kept across visits. */
  get prefs() {
    if (!this._prefs) {
      let p = {};
      try { p = JSON.parse(localStorage.getItem('tfps.menu') || '{}'); } catch { /* none */ }
      this._prefs = {
        mode: ['duel', 'party', 'bomb', 'bots'].includes(p.mode) ? p.mode : 'duel',
        sub: PARTY_MODES[p.sub] && p.sub !== 'bomb' ? p.sub : 'ffa',
        map: MAPS[p.map] ? p.map : 'town',
        bots: Number.isInteger(p.bots) ? Math.max(0, Math.min(7, p.bots)) : 3,
        level: BOT_LEVELS[p.level] ? p.level : 'normal',
      };
    }
    return this._prefs;
  }

  _setPref(k, v) {
    this.prefs[k] = v;
    try { localStorage.setItem('tfps.menu', JSON.stringify(this.prefs)); } catch { /* private mode */ }
    this.on.prefsChanged?.(this.prefs);
    this.showMenu();
  }

  /** PLAY: mode tabs, match options, me + my party, PRACTICE / START / CODE. */
  _mmPlay(R, st, party) {
    const leader = !party || party.host;
    // in a party everyone sees the leader's choices
    const pr = party?.prefs ?? this.prefs;
    this._mode = pr.mode;
    const humans = party ? party.players.filter((p) => !p.bot).length : 1;
    const seg = el('div', 'mm-modes', R);
    for (const [id, label] of [['duel', 'DUEL'], ['party', 'PARTY'], ['bomb', 'BOMB'], ['bots', 'BOTS']]) {
      const b = this._btn(seg, label, `mm-mode-${id}`, () => this._setPref('mode', id));
      b.classList.toggle('on', pr.mode === id);
      b.disabled = !leader || (id === 'duel' && humans > 2);
    }
    // ---- options: map, party sub-mode, bots, bot level ----
    if (pr.mode !== 'duel') {
      const opts = el('div', 'mm-opts', R);
      const cycle = (key, label, list, names) => {
        const cur = pr[key];
        const b = this._btn(opts, '', `opt-${key}`, () => this._setPref(key, list[(list.indexOf(cur) + 1) % list.length]));
        b.className = 'mm-opt';
        el('span', null, b, label);
        b.append(names(cur));
        b.disabled = !leader;
      };
      if (pr.mode === 'party') cycle('sub', 'MODE', ['ffa', 'tdm', 'koth', 'gun'], (m) => PARTY_MODES[m].label);
      cycle('map', 'MAP', MAP_IDS, (m) => MAPS[m].label);
      const lo = pr.mode === 'bots' || humans < 2 ? 1 : 0;
      const hi = Math.max(lo, 8 - humans);
      const bots = Math.max(lo, Math.min(hi, pr.bots));
      const step = el('div', 'mm-step', opts);
      el('span', null, step, 'BOTS');
      const minus = this._btn(step, '−', 'bots-minus', () => this._setPref('bots', Math.max(lo, bots - 1)));
      el('b', null, step, String(bots)).dataset.act = 'bots-n';
      const plus = this._btn(step, '+', 'bots-plus', () => this._setPref('bots', Math.min(hi, bots + 1)));
      minus.disabled = plus.disabled = !leader;
      if (bots > 0) cycle('level', 'LEVEL', Object.keys(BOT_LEVELS), (l) => BOT_LEVELS[l].label);
    }
    // ---- me in the middle, my party (and bots) beside me ----
    const stage = el('div', 'mm-stage', R);
    const others = party ? party.players.filter((p) => p.id !== party.me) : [];
    const count = pr.mode === 'duel' ? 1 : 4;
    const slot = (parent, i) => {
      const extra = others.length - count;
      const p = others[i];
      if (p && !(i === count - 1 && extra > 0)) {
        const s = el('div', `mm-slot mem${p.bot ? ' bot' : ''}`, parent);
        s.dataset.act = `member-${i}`;
        if (p.id === party.hostId) el('div', 'tag', s, 'LEADER');
        const av = el('div', 'av', s, p.bot ? 'B' : (p.name || '?')[0].toUpperCase());
        av.style.background = p.bot ? '#6b7486' : avatarColor(p.name);
        el('div', 'nm', s, p.name || 'Player');
        el('div', 'sb', s, p.bot ? 'BOT' : `LV ${p.lv ?? 1}`);
      } else if (p) {
        const s = el('div', 'mm-slot mem', parent);
        el('div', 'nm', s, `+${extra + 1}`);
        el('div', 'sb', s, 'MORE');
      } else {
        const s = this._btn(parent, '', `invite-${i}`, () => this.on.friends?.());
        s.className = 'mm-slot';
        el('span', 'plus', s, '+');
        el('span', 'lbl', s, 'INVITE');
      }
    };
    if (count > 1) { slot(stage, 0); slot(stage, 1); }
    else el('div', 'mm-slot', stage).style.visibility = 'hidden';
    const card = el('div', 'mm-card', stage);
    if (this.on.robot) card.appendChild(this.on.robot());
    const plate = el('div', 'mm-plate', card);
    el('b', null, plate, (this.on.name?.() || 'PLAYER').toUpperCase());
    el('span', null, plate, `LV ${st?.level ?? 1}`);
    if (count > 1) { slot(stage, 2); slot(stage, 3); }
    else slot(stage, 0);
    const NOTES = {
      duel: '1v1 rounds · invite a friend or share a room code',
      ffa: 'Every player for themselves', tdm: 'Two teams · most kills wins', koth: 'Hold the hill to score', gun: 'A new gun every 2 kills',
      bomb: 'Two teams · plant or defuse · no respawns', bots: 'Your party against the bots',
    };
    el('div', 'mm-note', R, NOTES[pr.mode === 'party' ? pr.sub : pr.mode]);
    // ---- PRACTICE · START · CODE / LEAVE ----
    const bar = el('div', 'mm-bar', R);
    this._btn(bar, 'PRACTICE', 'practice', () => this.on.practice());
    const start = this._btn(bar, leader ? 'START' : 'WAITING FOR LEADER', 'start', () => this.on.start?.(this.prefs), true);
    start.classList.add('mm-start');
    start.disabled = !leader;
    if (party) {
      // the code, for players who are not on the friends list yet
      const c = el('div', 'mm-code', bar);
      el('span', null, c, 'CODE');
      el('b', null, c, party.code ?? '…').dataset.act = 'room-code';
      this._btn(bar, 'LEAVE PARTY', 'leave-party', () => this.on.leaveParty?.()).classList.add('bad');
    }
    else this._btn(bar, 'PARTY CODE', 'join', () => this.showJoin());
  }

  /** The friends rail: tap a friend to invite them; + adds a friend. */
  _mmRail(R, party) {
    const rail = el('div', 'mm-rail', R);
    rail.dataset.act = 'friends-rail';
    el('div', 'ui-lbl', rail, 'FRIENDS');
    const add = this._btn(rail, '+', 'friends', () => this.on.friends?.());
    add.className = 'add';
    const inParty = new Set((party?.players ?? []).map((p) => p.name));
    for (const f of this.on.friendList?.() ?? []) {
      const b = this._btn(rail, (f.name || '?')[0].toUpperCase(), `friend-${f.code}`, () => this._friendPop(R, b, f, party));
      b.style.background = avatarColor(f.name);
      b.classList.toggle('off', !f.online);
      b.title = f.name;
      el('i', null, b);
      if (inParty.has(f.name)) b.style.outline = '2px solid var(--sel)';
    }
  }

  _friendPop(R, anchor, f, party) {
    R.querySelector('.mm-pop')?.remove();
    const pop = el('div', 'mm-pop', R);
    pop.style.top = `${anchor.offsetTop}px`;
    el('b', null, pop, f.name);
    el('span', null, pop, f.online ? (f.party && f.party === party?.code ? 'In your party' : 'Online') : 'Offline');
    const inv = this._btn(pop, 'INVITE', 'friend-invite', () => { pop.remove(); this.on.invite?.(f.code); }, true);
    inv.className = 'ui-btn go';
    inv.disabled = !f.online || (party && f.party === party.code);
    const close = this._btn(pop, 'CLOSE', 'friend-close', () => pop.remove());
    close.className = 'ui-btn';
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
    el('div', 'ui-lbl', box, `${f(st.toNext)} XP to level ${st.level + 1}`);
    // the host's play log (stats/fightlog.js): matches this device hosted, for weapon balance
    const n = playLogCount();
    el('div', 'ui-lbl', box, `PLAY LOG: ${n} match${n === 1 ? '' : 'es'} hosted here`);
    const ex = this._btn(box, 'EXPORT PLAY LOG', 'playlog-export', () => exportPlayLog());
    ex.className = 'ui-btn';
    ex.disabled = n === 0;
  }

  _mmLoadout(R) {
    const box = el('div', 'mm-panel', R);
    el('h3', null, box, 'LOADOUT');
    const pick = (label, ids, cur, act, fn) => {
      el('div', 'ui-lbl', box, label);
      const row = el('div', 'row', box);
      for (const id of ids) this._btn(row, id === 'hook' ? 'GRAPPLE' : id.toUpperCase(), `${act}-${id}`, () => { fn(id); this.showMenu(); }).classList.toggle('on', cur === id);
    };
    const save = () => { try { localStorage.setItem('tfps.loadout', JSON.stringify({ primary: this.primary, secondary: this.secondary })); } catch { /* private mode */ } };
    el('div', 'ui-lbl', box, 'PRIMARY');
    const pb = this._btn(el('div', 'row', box), `${WEAPON_INFO[this.primary]?.name ?? this.primary.toUpperCase()} ▸`, 'mm-primary-open', () => openWeaponPicker({
      current: this.primary,
      onPick: (id) => {
        this.primary = id;
        if (this.secondary === id) this.secondary = 'pistol';
        save();
        this.on.primary?.(id);
        this.showMenu();
      },
    }));
    pb.classList.add('on', 'wpick');
    pick('SECONDARY', Loadout.SECONDARIES.filter((id) => id !== this.primary), this.secondary, 'mm-secondary', (id) => { this.secondary = id; save(); this.on.secondary?.(id); });
    pick('KNIFE · LOOKS ONLY', ['combat', 'karambit', 'butterfly'], this.on.knife?.() ?? 'combat', 'mm-knife', (id) => this.on.knife?.(id));
  }

  showJoin(error = '') {
    this._clear('join');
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
    this._animate();
    setTimeout(() => input.focus(), 0);
  }

  showBusy(title, sub = '') {
    this._clear('busy');
    el('h2', null, this.root, title);
    if (sub) el('div', 'sub', this.root, sub);
    this._btn(el('div', 'row', this.root), 'CANCEL', 'leave', () => this.on.leave());
    this._animate();
  }

  showWaiting(code) {
    this._clear('waiting');
    el('div', 'label', this.root, 'ROOM CODE');
    const c = el('div', 'code', this.root, code);
    c.dataset.act = 'room-code';
    el('div', 'sub', this.root, 'Send this code to your friend. Same Wi-Fi gives the lowest ping.');
    this._btn(el('div', 'row', this.root), 'CANCEL', 'leave', () => this.on.leave());
    this._animate();
  }

  /**
   * @param {{role:'host'|'guest', code:string, settings:{aimAssist:string, winTarget:number},
   *          myReady:boolean, oppReady:boolean}} s
   */
  showLobby(s) {
    this._clear('lobby');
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
    const pb = this._btn(lo, `${WEAPON_INFO[this.primary]?.name ?? this.primary.toUpperCase()} ▸`, 'primary-open', () => openWeaponPicker({
      current: this.primary,
      onPick: (id) => { this.primary = id; this.showLobby(s); },
    }));
    pb.classList.add('on', 'wpick');
    pb.disabled = s.myReady;
    // the secondary: one button on the primary's line that cycles (phones have no room for another line)
    const secs = Loadout.SECONDARIES.filter((id) => id !== this.primary);
    const sec = secs.includes(this.secondary) ? this.secondary : 'pistol';
    const sb = this._btn(lo, `2ND: ${sec === 'hook' ? 'GRAPPLE' : sec.toUpperCase()} ▸`, 'secondary', () => {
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
    this._animate();
  }

  /** @param {{win:boolean, score:{me:number, them:number}, waiting:boolean}} r */
  showResults(r) {
    this._clear('results');
    const h = el('h2', r.win ? 'win' : 'lose', this.root, r.win ? 'YOU WIN' : 'YOU LOSE');
    h.dataset.act = 'result';
    el('div', 'score', this.root, `${r.score.me} – ${r.score.them}`);
    const row = el('div', 'row', this.root);
    const re = this._btn(row, r.waiting ? 'WAITING…' : 'REMATCH', 'rematch', () => this.on.rematch(), true);
    re.disabled = r.waiting;
    this._btn(row, 'LEAVE', 'leave', () => this.on.leave());
    this._animate();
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
