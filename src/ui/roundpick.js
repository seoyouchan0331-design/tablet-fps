/**
 * Between-round weapon pick. Shown from the end of a round until the next one
 * goes live (~6 s): the current weapon + the last picks as quick buttons, and
 * ALL opens the full picker (weaponpicker.js).
 * A pick applies at once, so the next round starts with it drawn; the opponent sees the swap on their screen.
 * Keyboard: 1-4.
 */
import { el, setStyle } from './util.js';
import { openWeaponPicker, closeWeaponPicker, recentWeapons, pushRecent, WEAPON_INFO } from './weaponpicker.js';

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

const LABELS = { rifle: 'RIFLE', smg: 'SMG', shotgun: 'SHOTGUN', sniper: 'SNIPER', lmg: 'LMG', kick: 'KICK', rail: 'RAILGUN', beam: 'BEAM', star: 'TRI-STAR', twin: 'FLICKER', fist: 'IMPACT', punch: 'ROCKET PUNCH', slam: 'SEISMIC SLAM', bow: 'STORMBOW', rocket: 'SCRAPPER', maul: 'VOLTMAUL', mthrow: 'VOLTMAUL', recall: 'VOLTMAUL', quake: 'THUNDERFALL', bolt: 'SKYBOLT', chain: 'VOLTMAUL', zap: 'VOLTMAUL', blade: 'KAGEBLADE', prey: 'PREYSIGHT', slash: 'KAGEBLADE', lunge: 'KAGEBLADE', wave: 'KAGEBLADE', kdash: 'GALE STEP', reflect: 'DEFLECT', kagetsuki: 'KAGETSUKI', mueiken: 'MUEIKEN', hook: 'GRAPPLE' };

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
    this.row = el('div', 'row', this.root);
    this.btns = new Map();
    this.quick = [];
    this.open = false;
    this._onKey = (e) => {
      if (!this.open) return;
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (i >= 0 && this.quick[i]) this._pick(this.quick[i]);
      else if (i === this.quick.length) this._all();
    };
    addEventListener('keydown', this._onKey);
  }

  _pick(id) {
    this.current = id;
    pushRecent(id);
    this._draw();
    this.onPick(id);
  }

  _all() {
    openWeaponPicker({ title: 'NEXT ROUND WEAPON', current: this.current, onPick: (id) => this._pick(id) });
  }

  /** current first, then the recent picks; ALL at the end */
  _draw() {
    this.row.replaceChildren();
    this.btns.clear();
    const cur = this.current;
    this.quick = [cur, ...recentWeapons().filter((id) => id !== cur && this.ids.includes(id))].filter((id) => this.ids.includes(id)).slice(0, 3);
    this.quick.forEach((id, i) => {
      const b = el('button', null, this.row, WEAPON_INFO[id]?.name ?? LABELS[id] ?? id.toUpperCase());
      el('small', null, b, `KEY ${i + 1}`);
      b.type = 'button';
      b.dataset.act = `round-pick-${id}`;
      b.classList.toggle('on', id === cur);
      b.addEventListener('click', () => this._pick(id));
      this.btns.set(id, b);
    });
    const all = el('button', 'all', this.row, 'ALL ▸');
    el('small', null, all, `KEY ${this.quick.length + 1}`);
    all.type = 'button';
    all.dataset.act = 'round-pick-all';
    all.addEventListener('click', () => this._all());
  }

  show(current) {
    this.current = current;
    this._draw();
    this.open = true;
    setStyle(this.root, 'display', 'flex');
  }

  hide() {
    if (this.open) closeWeaponPicker();
    this.open = false;
    setStyle(this.root, 'display', 'none');
  }

  dispose() {
    removeEventListener('keydown', this._onKey);
    this.root.remove();
    this.style.remove();
  }
}
