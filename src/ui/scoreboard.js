/**
 * Match scoreboard, held open with Tab (or the touch SCORES button): every
 * player's kills / deaths / assists, teams side by side in team modes, the
 * dead dimmed, me highlighted. Plain DOM, rebuilt only while open and only
 * when the numbers change.
 *
 *   data: { title, sub, teams?: [a, b], rows: [{id, name, team, k, d, a, lv, bot, dead, me}] }
 */
import { el } from './util.js';
import { installTheme } from './theme.js';

const CSS = `
.ow-sb { position: fixed; inset: 0; z-index: 34; display: none; align-items: flex-start; justify-content: center; padding-top: max(70px, 9vh);
  pointer-events: none; font-family: var(--ff-b); color: #f1f4f8; }
.ow-sb.on { display: flex; }
.ow-sb .box { width: min(860px, 94vw); background: rgba(13,16,21,.94); border: 1px solid var(--line); border-top: 3px solid var(--go); }
.ow-sb .hd { display: flex; align-items: center; justify-content: center; gap: 22px; padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,.1); }
.ow-sb .hd .t { font-family: var(--ff-d); font-weight: 800; font-size: 16px; letter-spacing: .16em; color: #8a94a6; }
.ow-sb .hd .sc { font-family: var(--ff-d); font-weight: 800; font-size: 36px; letter-spacing: .04em; font-variant-numeric: tabular-nums; }
.ow-sb .hd .sc .c0 { color: var(--sel); } .ow-sb .hd .sc .c1 { color: var(--foe); } .ow-sb .hd .sc i { font-style: normal; color: #8a94a6; margin: 0 10px; font-size: 20px; }
.ow-sb .hd .s { font-weight: 600; font-size: 13px; color: #8a94a6; }
.ow-sb table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.ow-sb th { font-family: var(--ff-d); font-weight: 700; font-size: 12px; letter-spacing: .16em; color: #8a94a6; padding: 8px 12px 6px; text-align: right; }
.ow-sb th:first-child, .ow-sb td:first-child { text-align: left; }
.ow-sb td { padding: 0 12px; height: 38px; font-weight: 600; font-size: 15px; text-align: right; border-top: 1px solid rgba(255,255,255,.06); }
.ow-sb td.n { display: flex; align-items: center; gap: 10px; height: 38px; }
.ow-sb td.n b { font-family: var(--ff-d); font-weight: 700; font-size: 17px; letter-spacing: .03em; } .ow-sb td.n small { font-size: 11px; font-weight: 700; color: #8a94a6; letter-spacing: .08em; }
.ow-sb .bar { width: 4px; height: 22px; background: #8a94a6; flex: none; }
.ow-sb tr.t0 .bar { background: var(--sel); } .ow-sb tr.t1 .bar { background: var(--foe); }
.ow-sb tr.sep td { height: 8px; border: none; }
.ow-sb tr.me td { background: rgba(255,255,255,.08); } .ow-sb tr.me td.n b { color: #fff; }
.ow-sb tr.dead td { color: #6a7384; } .ow-sb tr.dead td.n b { text-decoration: line-through; text-decoration-color: rgba(255,90,80,.7); }
.ow-sb td.k { color: #fff; font-weight: 800; }
.ow-sb .ft { padding: 8px; text-align: center; font-size: 11px; letter-spacing: .14em; color: #6a7384; border-top: 1px solid rgba(255,255,255,.06); }
.ow-sb-btn { position: fixed; right: max(150px, calc(env(safe-area-inset-right) + 150px)); top: 16px; z-index: 33; height: 44px; padding: 0 14px;
  border-radius: 22px; border: 2px solid rgba(255,255,255,.3); background: rgba(10,14,18,.5); color: #e8f4f8;
  font: 700 14px var(--ff-d); letter-spacing: .1em; display: none; pointer-events: auto; }
.ow-sb-btn.on { display: block; }
@media (max-height: 560px) { .ow-sb { padding-top: 54px; } .ow-sb td, .ow-sb td.n { height: 30px; font-size: 13px; } .ow-sb .hd .sc { font-size: 24px; } }
`;

export class Scoreboard {
  constructor(host, { touch = false } = {}) {
    installTheme();
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-sb', host);
    this.root.dataset.act = 'scoreboard';
    this.btn = el('button', 'ow-sb-btn', host, 'SCORES');
    this.btn.type = 'button';
    this.btn.dataset.hud = '1';
    this.btn.dataset.act = 'scores-btn';
    this.btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pinned = !this.pinned;
    });
    this.touch = touch;
    this.pinned = false; // opened with the touch button: stays until tapped again
    this.open = false;
    this._key = '';
  }

  /** Called every frame by whoever runs the match. available: a match is on; held: Tab is down. */
  step(available, held, getData) {
    this.btn.classList.toggle('on', available && this.touch);
    if (!available) this.pinned = false;
    const want = available && (held || this.pinned);
    if (want !== this.open) {
      this.open = want;
      this.root.classList.toggle('on', want);
      this._key = '';
    }
    if (!want) return;
    const d = getData();
    if (!d) return;
    const key = JSON.stringify(d);
    if (key === this._key) return;
    this._key = key;
    this._render(d);
  }

  _render(d) {
    const box = document.createElement('div');
    box.className = 'box';
    const hd = el('div', 'hd', box);
    el('span', 't', hd, d.title ?? '');
    if (d.teams) {
      const sc = el('span', 'sc', hd);
      el('span', 'c0', sc, String(d.teams[0]));
      el('i', null, sc, ':');
      el('span', 'c1', sc, String(d.teams[1]));
    }
    if (d.sub) el('span', 's', hd, d.sub);
    const t = el('table', null, box);
    const h = el('tr', null, t);
    for (const c of ['PLAYER', 'K', 'D', 'A', 'K/D']) el('th', null, h, c);
    let last = null;
    for (const r of d.rows) {
      if (d.teams && last != null && r.team !== last) el('td', null, el('tr', 'sep', t)).colSpan = 5;
      last = r.team;
      const tr = el('tr', `${d.teams ? 't' + r.team : ''}${r.me ? ' me' : ''}${r.dead ? ' dead' : ''}`, t);
      const n = el('td', 'n', tr);
      el('span', 'bar', n);
      el('b', null, n, r.name);
      if (r.bot) el('small', null, n, 'BOT');
      else if (r.lv) el('small', null, n, `LV ${r.lv}`);
      el('td', 'k', tr, String(r.k));
      el('td', null, tr, String(r.d));
      el('td', null, tr, String(r.a));
      el('td', null, tr, (r.k / Math.max(1, r.d)).toFixed(1));
    }
    el('div', 'ft', box, this.touch ? 'TAP SCORES TO CLOSE' : 'HOLD TAB');
    this.root.replaceChildren(box);
  }

  dispose() {
    this.root.remove();
    this.btn.remove();
    this.style.remove();
  }
}

/** Rows best first, grouped by team in team modes (my team first). */
export function scoreRows(rows, teams, myTeam) {
  const out = [...rows].sort((a, b) => b.k - a.k || a.d - b.d || b.a - a.a || a.id - b.id);
  if (teams) out.sort((a, b) => (a.team === myTeam ? 0 : 1) - (b.team === myTeam ? 0 : 1));
  return out;
}
