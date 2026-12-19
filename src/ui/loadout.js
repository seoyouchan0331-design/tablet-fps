/**
 * Loadout picker: two big cards (RIFLE / SMG) + START. Shown at boot before
 * the player can move, and again from the pause menu. Emits `loadout:set`.
 * Closing without a choice keeps the current primary (rifle by default).
 */
import { el } from './util.js';
import { Loadout } from '../weapons/loadout.js';

const CSS = `
.ow-loadout { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center;
  justify-content: safe center; gap: 18px; padding: 24px max(5vw,16px); overflow-y: auto;
  background: linear-gradient(180deg, rgba(18,24,36,.9), rgba(22,28,40,.78) 50%, rgba(14,18,28,.92));
  font-family: var(--ff-b); color: var(--ink); touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.ow-loadout[hidden] { display: none; }
.ow-loadout h2 { font: 800 var(--fs-xl)/1 var(--ff-d); letter-spacing: .04em; text-transform: uppercase; }
.ow-loadout .row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.ow-loadout .card { width: min(210px, 21vw); min-height: 120px; padding: 16px 18px; border-radius: 0; border: 1px solid var(--line-2);
  background: rgba(24,30,44,.85); color: var(--ink); text-align: left; display: flex; flex-direction: column; justify-content: flex-end; cursor: pointer;
  transition: transform .08s ease-out, filter .12s, box-shadow .15s; }
.ow-loadout .card.on { background: rgba(30,40,58,.95); box-shadow: inset 0 -5px 0 var(--sel); }
.ow-loadout .card:active { transform: scale(.97); }
@media (hover: hover) { .ow-loadout .card:hover, .ow-loadout button:hover:not(:disabled) { filter: brightness(1.16); } }
.ow-loadout .card b { display: block; font: 800 28px/1 var(--ff-d); letter-spacing: .04em; margin-bottom: 6px; text-transform: uppercase; }
.ow-loadout .card span { font: 500 var(--fs-s)/1.3 var(--ff-b); color: var(--mute); }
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
  .ow-loadout .card { padding: 8px 10px; min-height: 70px; }
  .ow-loadout .card b { font-size: 20px; margin-bottom: 2px; }
  .ow-loadout .card span { font-size: 11px; }
  .ow-loadout .start { min-height: 46px; font-size: 24px; }
}
`;

const CARDS = [
  ['rifle', 'RIFLE', 'Accurate at range, 4 body shots'],
  ['smg', 'SMG', 'Fast fire, best up close'],
  ['shotgun', 'SHOTGUN', 'One blast up close, weak at range'],
  ['sniper', 'SNIPER', 'Scope in · one hit kills'],
  ['lmg', 'LMG', '100 rounds · heavy and slow to aim'],
  ['kick', 'KICK', '2 shells · every shot throws you back'],
  ['rail', 'RAILGUN', 'Hold to charge · pierces a wall'],
  ['beam', 'BEAM', 'Heats up on target · x3 under half HP'],
  ['star', 'TRI-STAR', '3 stars a throw · aim button fans them'],
  ['twin', 'FLICKER', 'Twin pistols · BLINK x3 · aim button rewinds'],
  ['fist', 'IMPACT', 'Knuckle blast · hold aim: rocket punch · dash: slam'],
  ['bow', 'STORMBOW', 'Hold to draw · full draw headshot kills · aim: volley'],
  ['rocket', 'SCRAPPER', 'Bouncing bombs, burst on touch · aim: throw mine, again to set it off (mine jump)'],
  ['maul', 'VOLTMAUL', 'Throw the hammer, it comes back · aim: spin guard, release to fly · crouch midair: slam · R: charge / sky bolt'],
  ['blade', 'KAGEBLADE', 'Two-hit slash · aim: parry, hold to lunge · a parry makes the next slash a kill'],
];

export class LoadoutPicker {
  constructor(host, ctx) {
    this.ctx = ctx;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);

    this.root = el('div', 'ow-loadout', host);
    el('h2', null, this.root, 'Choose your loadout');
    el('div', 'sub', this.root, 'Primary + secondary · 1 / 2 (SWAP) switch in the match · skill weapons: Z / T skills, G ultimate');
    const row = el('div', 'row', this.root);
    this.cards = new Map();
    for (const [id, name, desc] of CARDS) {
      const c = el('button', 'card', row);
      c.type = 'button';
      el('b', null, c, name);
      el('span', null, c, desc);
      c.addEventListener('click', () => this.select(id));
      this.cards.set(id, c);
    }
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
    for (const [k, c] of this.cards) c.classList.toggle('on', k === id);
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
    this.ctx.peek('player')?.setControlEnabled?.(false);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    const w = this.ctx.peek('weapons');
    if (w) w.secondaryPick = this.secondary;
    this.ctx.events.emit('loadout:set', { primary: this.choice });
    this.ctx.peek('player')?.setControlEnabled?.(true);
  }

  dispose() {
    this.root.remove();
    this.style.remove();
  }
}
