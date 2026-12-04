/**
 * Combat report (BOMB mode): after I die, who I fought this round and how it
 * went, one row per enemy:
 *
 *   OUTGOING   [enemy · weapon]   INCOMING
 *   my damage to them, hits       their damage to me, hits
 *   (head / body), KILLED          (head / body), KILLED YOU
 *
 * Shown on the left while I'm out (after the killcam), toggled with N or its
 * touch button. Plain DOM (iPad-cheap). The numbers are kept by the party
 * code (party/index.js `_cr`), from the host's HP broadcasts.
 */
import { el, setStyle, setText } from './util.js';
import { WEAPON_DEFS } from '../weapons/defs.js';

const CSS = `
.ow-cr { position: fixed; left: max(16px, env(safe-area-inset-left)); top: 50%; transform: translateY(-50%); z-index: 31; display: none;
  width: min(340px, 44vw); color: #e9eef3; font-family: "Inter","Helvetica Neue",Arial,sans-serif; pointer-events: none; }
.ow-cr.on { display: block; }
.ow-cr .box { background: rgba(14,18,24,.86); border: 1px solid rgba(61,242,255,.35); border-radius: 12px; overflow: hidden; }
.ow-cr .kb { padding: 8px 12px 10px; background: linear-gradient(90deg, rgba(255,74,74,.28), rgba(255,74,74,.06)); border-bottom: 1px solid rgba(255,255,255,.08); }
.ow-cr .kb .l { font-size: 10px; letter-spacing: .2em; color: #ff8a7a; font-weight: 800; }
.ow-cr .kb .n { font-size: 18px; font-weight: 800; letter-spacing: .04em; }
.ow-cr .kb .w { font-size: 11px; letter-spacing: .14em; color: #b9c4cf; }
.ow-cr .hd { display: flex; justify-content: space-between; padding: 8px 12px 2px; font-size: 10px; letter-spacing: .18em; color: #8fa0b0; font-weight: 700; }
.ow-cr .hd b { color: #fff; font-size: 13px; letter-spacing: .12em; }
.ow-cr .row { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid rgba(255,255,255,.06); }
.ow-cr .row.killer { background: rgba(255,74,74,.12); }
.ow-cr .side { display: flex; align-items: center; gap: 6px; }
.ow-cr .side.in { justify-content: flex-end; text-align: right; }
.ow-cr .dmg { font-size: 22px; font-weight: 800; min-width: 34px; }
.ow-cr .hits { font: 600 10px/1.25 ui-monospace, monospace; color: #9fb0c0; }
.ow-cr .tag { display: block; font-size: 9px; letter-spacing: .14em; font-weight: 800; }
.ow-cr .tag.k { color: #7fd6a8; } .ow-cr .tag.ky { color: #ff6a55; }
.ow-cr .who { text-align: center; padding: 4px 8px; border-radius: 8px; background: rgba(255,255,255,.07); min-width: 84px; }
.ow-cr .who .n { font-size: 12px; font-weight: 800; letter-spacing: .04em; max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-cr .who .w { font-size: 9px; letter-spacing: .14em; color: #8fa0b0; }
.ow-cr .none { padding: 12px; font-size: 12px; color: #8fa0b0; text-align: center; border-top: 1px solid rgba(255,255,255,.06); }
.ow-cr .ft { padding: 6px 12px 8px; font-size: 10px; letter-spacing: .14em; color: #8fa0b0; text-align: center; border-top: 1px solid rgba(255,255,255,.06); }
.ow-cr-btn { position: fixed; left: max(16px, env(safe-area-inset-left)); bottom: 64px; z-index: 32; display: none; pointer-events: auto;
  padding: 10px 16px; border-radius: 10px; border: 1px solid rgba(61,242,255,.5); background: rgba(14,18,24,.8); color: #dff;
  font: 800 12px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .16em; }
.ow-cr-btn.on { display: block; }
@media (max-height: 560px) { .ow-cr { width: min(300px, 46vw); } .ow-cr .row { padding: 5px 10px; } .ow-cr .dmg { font-size: 18px; } }
`;

/** A weapon id as shown in the report. */
export function weaponLabel(w) {
  if (WEAPON_DEFS[w]) return WEAPON_DEFS[w].label;
  return { knife: 'KNIFE', grenade: 'GRENADE', laser: 'LASER', fall: 'FALL' }[w] ?? String(w ?? '').toUpperCase();
}

/** Rows for the report, as data (unit tested): enemies I touched or who touched me, the killer first. */
export function reportRows(log, killer) {
  const rows = [...log.entries()].map(([id, r]) => ({ id, ...r }));
  rows.sort((a, b) => (b.id === killer) - (a.id === killer) || b.out.dmg + b.in.dmg - (a.out.dmg + a.in.dmg));
  return rows;
}

export class CombatReport {
  constructor(host, { nameOf = (id) => `P${id}` } = {}) {
    this.nameOf = nameOf;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-cr', host);
    this.root.dataset.act = 'combat-report';
    this.btn = el('button', 'ow-cr-btn', host, 'REPORT');
    this.btn.dataset.hud = '1';
    this.btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggle();
    });
    this._onKey = (e) => {
      if (this.armed && e.code === 'KeyN' && !e.repeat && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) this.toggle();
    };
    addEventListener('keydown', this._onKey);
    this.armed = false; // I'm out: the report can be opened
    this.open = false;
  }

  /** I died: fill it in and show it. log: Map(id -> {out, in, killed, killedMe, weapon}). */
  show(log, { killer = null, weapon = '' } = {}) {
    const box = document.createElement('div');
    box.className = 'box';
    const kb = el('div', 'kb', box);
    el('div', 'l', kb, 'KILLED BY');
    el('div', 'n', kb, killer == null ? '—' : this.nameOf(killer));
    el('div', 'w', kb, weaponLabel(weapon));
    const hd = el('div', 'hd', box);
    el('span', null, hd, 'OUTGOING');
    el('b', null, hd, 'COMBAT REPORT');
    el('span', null, hd, 'INCOMING');
    const rows = reportRows(log, killer);
    if (!rows.length) el('div', 'none', box, 'No damage traded this round');
    for (const r of rows) {
      const row = el('div', 'row' + (r.id === killer ? ' killer' : ''), box);
      const o = el('div', 'side', row);
      el('span', 'dmg', o, String(Math.round(r.out.dmg)));
      const oh = el('span', 'hits', o, `${r.out.head} head\n${r.out.body} body`);
      oh.style.whiteSpace = 'pre';
      if (r.killed) el('span', 'tag k', o, 'KILLED');
      const who = el('div', 'who', row);
      el('div', 'n', who, this.nameOf(r.id));
      el('div', 'w', who, weaponLabel(r.weapon));
      const i = el('div', 'side in', row);
      if (r.killedMe) el('span', 'tag ky', i, 'KILLED YOU');
      const ih = el('span', 'hits', i, `${r.in.head} head\n${r.in.body} body`);
      ih.style.whiteSpace = 'pre';
      el('span', 'dmg', i, String(Math.round(r.in.dmg)));
    }
    el('div', 'ft', box, '[N] SHOW / HIDE REPORT');
    this.root.replaceChildren(box);
    this.armed = true;
    this.btn.classList.add('on');
    this._set(true);
  }

  toggle() {
    if (this.armed) this._set(!this.open);
  }

  _set(on) {
    this.open = on;
    this.root.classList.toggle('on', on);
  }

  hide() {
    this.armed = false;
    this.btn.classList.remove('on');
    this._set(false);
  }

  dispose() {
    removeEventListener('keydown', this._onKey);
    this.root.remove();
    this.btn.remove();
    this.style.remove();
  }
}

