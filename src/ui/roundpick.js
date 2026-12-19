/**
 * Between-round weapon pick. Shown from the end of a round until the next one
 * goes live (~6 s): four big buttons for the primary, the current one lit.
 * A pick applies at once, so the next round starts with it drawn; the opponent sees the swap on their screen.
 * Keyboard: 1-4.
 */
import { el, setStyle } from './util.js';

const CSS = `
.ow-rpick { position: fixed; left: 50%; bottom: 7%; transform: translateX(-50%); z-index: 7; display: none;
  flex-direction: column; align-items: center; gap: 8px; font-family: var(--ff-d); animation: ow-rpick-in .3s cubic-bezier(.2,.8,.2,1); }
@keyframes ow-rpick-in { from { opacity: 0; transform: translate(-50%, 16px); } }
.ow-rpick .lbl { padding: 4px 12px; background: var(--panel); color: var(--mute); font: 700 var(--fs-s) var(--ff-d); letter-spacing: .24em; }
.ow-rpick .row { display: flex; gap: 4px; }
.ow-rpick button { min-width: 112px; min-height: 54px; padding: 0 14px; border-radius: 0; border: 1px solid var(--line-2);
  background: rgba(22,28,40,.88); color: var(--ink); font: 800 var(--fs-l) var(--ff-d); letter-spacing: .06em; cursor: pointer;
  transition: transform .08s ease-out, background-color .15s; }
.ow-rpick button:active { transform: scale(.96); }
.ow-rpick button small { display: block; font: 700 11px var(--ff-d); color: var(--mute); letter-spacing: .16em; }
.ow-rpick button.on { background: rgba(30,40,58,.96); box-shadow: inset 0 -4px 0 var(--sel); }
.ow-rpick button.on small { color: var(--sel); }
`;

const LABELS = { rifle: 'RIFLE', smg: 'SMG', shotgun: 'SHOTGUN', sniper: 'SNIPER', lmg: 'LMG', kick: 'KICK', rail: 'RAILGUN', beam: 'BEAM', star: 'TRI-STAR', twin: 'FLICKER', fist: 'IMPACT', punch: 'ROCKET PUNCH', slam: 'SEISMIC SLAM', bow: 'STORMBOW', rocket: 'SCRAPPER', maul: 'VOLTMAUL', mthrow: 'VOLTMAUL', recall: 'VOLTMAUL', quake: 'THUNDERFALL', bolt: 'SKYBOLT', chain: 'VOLTMAUL', zap: 'VOLTMAUL', blade: 'KAGEBLADE', slash: 'KAGEBLADE', lunge: 'KAGEBLADE', hook: 'GRAPPLE' };

export class RoundPick {
  /** @param {string[]} ids primaries in order   @param {(id:string)=>void} onPick */
  constructor(host, ids, onPick) {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.ids = ids;
    this.onPick = onPick;
    this.root = el('div', 'ow-rpick', host);
    el('div', 'lbl', this.root, 'NEXT ROUND WEAPON');
    const row = el('div', 'row', this.root);
    this.btns = new Map();
    ids.forEach((id, i) => {
      const b = el('button', null, row, LABELS[id] ?? id.toUpperCase());
      el('small', null, b, `KEY ${i + 1}`);
      b.type = 'button';
      b.dataset.act = `round-pick-${id}`;
      b.addEventListener('click', () => this._pick(id));
      this.btns.set(id, b);
    });
    this.open = false;
    this._onKey = (e) => {
      if (!this.open) return;
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (i >= 0 && this.ids[i]) this._pick(this.ids[i]);
    };
    addEventListener('keydown', this._onKey);
  }

  _pick(id) {
    this.current = id;
    for (const [k, b] of this.btns) b.classList.toggle('on', k === id);
    this.onPick(id);
  }

  show(current) {
    this.current = current;
    for (const [k, b] of this.btns) b.classList.toggle('on', k === current);
    this.open = true;
    setStyle(this.root, 'display', 'flex');
  }

  hide() {
    this.open = false;
    setStyle(this.root, 'display', 'none');
  }

  dispose() {
    removeEventListener('keydown', this._onKey);
    this.root.remove();
    this.style.remove();
  }
}
