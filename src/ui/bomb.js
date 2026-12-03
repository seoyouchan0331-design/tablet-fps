/**
 * Bomb mode HUD: the round and my side, who is left on each team, where the
 * bomb is, the plant/defuse bar, and a hold button for it (touch, or the
 * mouse; the keyboard holds 4). Plain DOM, updated a few times a second.
 */
import { el } from './util.js';

const CSS = `
.ow-bomb { position: fixed; left: 50%; top: 58px; transform: translateX(-50%); z-index: 11; pointer-events: none;
  display: flex; flex-direction: column; align-items: center; gap: 3px; font: 700 13px "Inter","Helvetica Neue",Arial,sans-serif;
  color: #e8f4f8; text-shadow: 0 1px 2px rgba(0,0,0,.6); letter-spacing: .05em; }
.ow-bomb[hidden] { display: none; }
.ow-bomb .side.att { color: #ff7a52; } .ow-bomb .side.def { color: #3df2ff; }
.ow-bomb .pips { display: flex; gap: 10px; font-size: 14px; }
.ow-bomb .pips .us { color: #3df2ff; } .ow-bomb .pips .them { color: #ff7a52; }
.ow-bomb .state { padding: 2px 10px; border-radius: 8px; background: rgba(6,9,12,.55); }
.ow-bomb .state.hot { background: rgba(255,60,40,.75); color: #fff; }
.ow-bomb-bar { position: fixed; left: 50%; top: 27%; transform: translateX(-50%); z-index: 12; width: min(320px, 70vw);
  pointer-events: none; font: 700 13px "Inter","Helvetica Neue",Arial,sans-serif; color: #e8f4f8; text-align: center; letter-spacing: .08em; }
.ow-bomb-bar[hidden] { display: none; }
.ow-bomb-bar .track { height: 10px; margin-top: 4px; border-radius: 5px; background: rgba(6,9,12,.6); overflow: hidden; }
.ow-bomb-bar .fill { height: 100%; width: 0; background: #ffd25a; }
.ow-bomb-use { position: fixed; right: calc(7% + 270px); bottom: calc(26% + 20px); z-index: 14; width: 104px; height: 104px;
  border-radius: 50%; border: 3px solid #ffd25a; background: rgba(40,30,6,.55); color: #ffd25a; pointer-events: auto;
  display: flex; align-items: center; justify-content: center; text-align: center; font: 800 15px "Inter","Helvetica Neue",Arial,sans-serif;
  letter-spacing: .06em; touch-action: none; user-select: none; -webkit-user-select: none; }
.ow-bomb-use[hidden] { display: none; }
.ow-bomb-use.on { background: rgba(255,210,90,.55); color: #1a1200; }
.ow-bomb-use small { display: block; font-size: 11px; opacity: .8; margin-top: 2px; }
`;

export class BombHud {
  /** @param {HTMLElement} host @param {{use:(down:boolean)=>void}} on */
  constructor(host, on) {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-bomb', host);
    this.root.hidden = true;
    this.root.dataset.act = 'bomb-hud';
    this.line = el('div', null, this.root);
    this.side = el('span', 'side', this.line);
    this.round = el('span', null, this.line);
    const pips = el('div', 'pips', this.root);
    this.us = el('span', 'us', pips);
    this.them = el('span', 'them', pips);
    this.state = el('div', 'state', this.root);
    this.bar = el('div', 'ow-bomb-bar', host);
    this.bar.hidden = true;
    this.barLabel = el('div', null, this.bar);
    const tr = el('div', 'track', this.bar);
    this.fill = el('div', 'fill', tr);
    this.btn = el('div', 'ow-bomb-use', host);
    this.btn.hidden = true;
    this.btn.dataset.act = 'bomb-use';
    this.btnText = el('span', null, this.btn);
    this._down = false;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._down) return;
      this._down = true;
      this.btn.classList.add('on');
      on.use(true);
    };
    const up = (e) => {
      e?.stopPropagation?.();
      if (!this._down) return;
      this._down = false;
      this.btn.classList.remove('on');
      on.use(false);
    };
    this.btn.addEventListener('pointerdown', down);
    this.btn.addEventListener('pointerup', up);
    this.btn.addEventListener('pointercancel', up);
    this.btn.addEventListener('pointerleave', up);
    this._up = up;
    this._last = '';
  }

  /**
   * @param {{round:number, attack:boolean, us:number, usAlive:number, them:number, themAlive:number,
   *          status:string, hot:boolean, act:{label:string, p:number}|null, use:string|null}|null} s
   */
  show(s) {
    if (!s) {
      this.root.hidden = this.bar.hidden = this.btn.hidden = true;
      this._up();
      return;
    }
    this.root.hidden = false;
    const key = `${s.round}|${s.attack}|${s.us}|${s.usAlive}|${s.them}|${s.themAlive}|${s.status}|${s.hot}|${s.use}`;
    if (key !== this._last) {
      this._last = key;
      this.side.textContent = s.attack ? 'ATTACK' : 'DEFEND';
      this.side.className = `side ${s.attack ? 'att' : 'def'}`;
      this.round.textContent = ` · ROUND ${s.round}`;
      const pip = (n, alive) => '●'.repeat(alive) + '○'.repeat(Math.max(0, n - alive));
      this.us.textContent = pip(s.us, s.usAlive);
      this.them.textContent = pip(s.them, s.themAlive);
      this.state.textContent = s.status;
      this.state.hidden = !s.status;
      this.state.classList.toggle('hot', !!s.hot);
      this.btn.hidden = !s.use;
      if (s.use) this.btnText.innerHTML = `${s.use}<small>HOLD · 4</small>`;
      if (!s.use) this._up();
    }
    this.bar.hidden = !s.act;
    if (s.act) {
      this.barLabel.textContent = s.act.label;
      this.fill.style.width = `${Math.round(Math.min(1, s.act.p) * 100)}%`;
    }
  }

  dispose() {
    this.root.remove();
    this.bar.remove();
    this.btn.remove();
    this.style.remove();
  }
}
