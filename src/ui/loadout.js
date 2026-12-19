/**
 * Loadout picker: the shared weapon grid (weaponpicker.js) + secondary + START. Shown at boot before
 * the player can move, and again from the pause menu. Emits `loadout:set`.
 * Closing without a choice keeps the current primary (rifle by default).
 */
import { el } from './util.js';
import { Loadout } from '../weapons/loadout.js';
import { renderWeaponGrid, weaponDetail, pushRecent } from './weaponpicker.js';

const CSS = `
.ow-loadout { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center;
  justify-content: safe center; gap: 18px; padding: 24px max(5vw,16px); overflow-y: auto;
  background: linear-gradient(180deg, rgba(18,24,36,.9), rgba(22,28,40,.78) 50%, rgba(14,18,28,.92));
  font-family: var(--ff-b); color: var(--ink); touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.ow-loadout[hidden] { display: none; }
.ow-loadout h2 { font: 800 var(--fs-xl)/1 var(--ff-d); letter-spacing: .04em; text-transform: uppercase; }
.ow-loadout .wbox { width: min(560px, 100%); display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ow-loadout .row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.ow-loadout .start { min-width: 240px; min-height: 64px; border-radius: 0; border: 0; background: var(--go); color: var(--go-ink);
  font: 800 34px var(--ff-d); letter-spacing: .04em; cursor: pointer; transition: transform .08s ease-out; }
.ow-loadout .start:active { transform: scale(.97); }
.ow-loadout .sub { font: 700 var(--fs-s) var(--ff-d); letter-spacing: .18em; text-transform: uppercase; color: var(--mute); }
.ow-loadout .sec { min-height: 44px; min-width: 110px; padding: 0 18px; border-radius: 0; border: 1px solid var(--line-2);
  background: rgba(24,30,44,.85); color: var(--ink); font: 700 var(--fs-m) var(--ff-d); letter-spacing: .06em; cursor: pointer; }
.ow-loadout .sec.on { background: rgba(30,40,58,.95); box-shadow: inset 0 -4px 0 var(--sel); }
.ow-loadout .sec:disabled { opacity: .35; }
@media (max-height: 560px) {
  .ow-loadout { gap: 8px; padding: 10px max(3vw,12px); }
  .ow-loadout .row { gap: 6px; flex-wrap: nowrap; }
  .ow-loadout h2 { font-size: 22px; }
  .ow-loadout .start { min-height: 46px; font-size: 24px; }
}
`;

export class LoadoutPicker {
  constructor(host, ctx) {
    this.ctx = ctx;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);

    this.root = el('div', 'ow-loadout', host);
    el('h2', null, this.root, 'Choose your loadout');
    el('div', 'sub', this.root, 'Primary + secondary · 1 / 2 (SWAP) switch in the match · skill weapons: Z / T skills, G ultimate');
    const box = el('div', 'wbox', this.root);
    this.grid = renderWeaponGrid(box, { current: ctx.peek('weapons')?.loadout?.primary ?? 'rifle', onSelect: (id) => this.select(id), act: 'loadout' });
    this.detail = el('div', 'wdet', box);
    el('div', 'sub', this.root, 'SECONDARY');
    const srow = el('div', 'row', this.root);
    this.secs = new Map();
    for (const id of Loadout.SECONDARIES) {
      const b = el('button', 'sec', srow, id === 'hook' ? 'GRAPPLE' : id.toUpperCase());
      b.type = 'button';
      b.dataset.act = `practice-secondary-${id}`;
      b.addEventListener('click', () => this.selectSecondary(id));
      this.secs.set(id, b);
    }
    this.secondary = ctx.peek('weapons')?.secondaryPick ?? 'pistol';
    this.startBtn = el('button', 'start', this.root, 'START');
    this.startBtn.type = 'button';
    this.startBtn.addEventListener('click', () => this.close());

    this.choice = ctx.peek('weapons')?.loadout?.primary ?? 'rifle';
    this.open = false;
    this.root.hidden = true;
  }

  select(id) {
    this.choice = id;
    this.grid.select(id);
    this.detail.replaceChildren();
    weaponDetail(this.detail, id);
    if (this.secondary === id) this.secondary = 'pistol'; // never the primary twice
    this.selectSecondary(this.secondary);
  }

  selectSecondary(id) {
    this.secondary = id === this.choice ? 'pistol' : id;
    for (const [k, b] of this.secs ?? []) {
      b.classList.toggle('on', k === this.secondary);
      b.disabled = k === this.choice;
    }
  }

  show() {
    this.select(this.ctx.peek('weapons')?.loadout?.primary ?? this.choice);
    this.open = true;
    this.root.hidden = false;
    this.grid.refresh();
    this.ctx.peek('player')?.setControlEnabled?.(false);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    const w = this.ctx.peek('weapons');
    if (w) w.secondaryPick = this.secondary;
    pushRecent(this.choice);
    this.ctx.events.emit('loadout:set', { primary: this.choice });
    this.ctx.peek('player')?.setControlEnabled?.(true);
  }

  dispose() {
    this.root.remove();
    this.style.remove();
  }
}
