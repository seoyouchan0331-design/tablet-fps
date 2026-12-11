/**
 * End-of-match screen: a huge VICTORY / DEFEAT / DRAW behind a row of player
 * cards (K / D / A and combat score), the match MVP lit in lime, both team
 * scores in the corners, then BACK TO LOBBY (leader) and LEAVE. A full table
 * of every player opens under SCOREBOARD.
 *
 *   show({ result: 'win'|'loss'|'draw', title?, mode, map, us?, them?, rows, mvp, host, waitText?,
 *          again?: label, onAgain, onLeave, credits? })
 *   credits: { total, kills, headshots, match, win, balance } earned this match (shop/index.js)
 *   rows: [{ id, name, team, k, d, a, score, lv, bot, me }]
 *
 * Combat score = damage dealt + 100 per kill + 50 per assist (see combatScore).
 */
import { el } from './util.js';
import { installTheme } from './theme.js';
import { avatarColor } from './lobby.js';

export const combatScore = (dmg, k, a) => Math.round((dmg || 0) + 100 * (k || 0) + 50 * (a || 0));

const CSS = `
.rs { position: fixed; inset: 0; z-index: 46; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
  padding: 72px max(24px, env(safe-area-inset-right)) 28px max(24px, env(safe-area-inset-left)); overflow: hidden;
  background: radial-gradient(ellipse at 50% 40%, rgba(30,38,54,.96), rgba(10,13,19,.99) 70%); color: var(--ink); font-family: var(--ff-b);
  -webkit-user-select: none; user-select: none; }
.rs.on { display: flex; }
.ow-rs-on .ow-chat-btn, .ow-rs-on .ow-chat-bar, .ow-rs-on .ow-sb-btn, .ow-rs-on .ow-touch, .ow-rs-on .ow-feed, .ow-rs-on .ow-sb { visibility: hidden !important; }
.rs .big { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -58%); font: 800 min(24vw, 300px)/0.8 var(--ff-d); letter-spacing: .02em;
  color: rgba(255,255,255,.06); white-space: nowrap; pointer-events: none; }
.rs.win .big { color: rgba(216,243,76,.13); } .rs.loss .big { color: rgba(255,77,77,.1); }
.rs .head { position: absolute; left: 0; right: 0; top: 0; height: 64px; display: flex; align-items: center; padding: 0 28px; gap: 14px;
  border-bottom: 1px solid var(--line); background: rgba(10,13,19,.6); }
.rs .head .crumb { font: 700 var(--fs-s)/1 var(--ff-d); letter-spacing: .18em; color: var(--mute); }
.rs .head .crumb b { color: var(--ink); font-weight: 800; }
.rs .ttl { position: relative; text-align: center; }
.rs .ttl h1 { font: 800 var(--fs-xl)/1 var(--ff-d); letter-spacing: .08em; margin: 0; }
.rs.win .ttl h1 { color: var(--go); } .rs.loss .ttl h1 { color: var(--bad); }
.rs .ttl small { display: block; margin-top: 6px; font: 700 var(--fs-s)/1 var(--ff-d); letter-spacing: .2em; color: var(--mute); }
.rs .sc { position: absolute; top: 50%; transform: translateY(-50%); font: 800 min(12vw, 120px)/1 var(--ff-d); font-variant-numeric: tabular-nums; }
.rs .sc.us { left: max(28px, 4vw); color: var(--sel); } .rs .sc.them { right: max(28px, 4vw); color: var(--foe); }
.rs .sc small { display: block; font: 700 var(--fs-s)/1 var(--ff-d); letter-spacing: .2em; color: var(--mute); margin-top: 4px; }
.rs .cards { position: relative; display: flex; gap: 10px; justify-content: center; max-width: calc(100vw - 2 * max(160px, 14vw)); }
.rs .cd { position: relative; width: 150px; flex: 0 1 150px; min-width: 0; background: var(--panel); border: 1px solid var(--line); border-top: 3px solid var(--dim);
  display: flex; flex-direction: column; align-items: stretch; }
.rs .cd.t0 { border-top-color: var(--sel); } .rs .cd.t1 { border-top-color: var(--foe); }
.rs .cd.me { background: rgba(40,50,68,.96); }
.rs .cd .you { position: absolute; top: 8px; left: 8px; font: 800 11px/1 var(--ff-d); letter-spacing: .16em; color: var(--sel); }
.rs .cd.mvp { border: 2px solid var(--go); border-top-width: 3px; transform: translateY(-10px); box-shadow: 0 0 0 1px rgba(216,243,76,.25), 0 12px 30px rgba(0,0,0,.45); }
.rs .cd .tag { position: absolute; top: -12px; left: 50%; transform: translateX(-50%); background: var(--go); color: var(--go-ink); font: 800 13px/1 var(--ff-d);
  letter-spacing: .16em; padding: 5px 10px; }
.rs .cd .pt { height: 104px; display: grid; place-items: center; background: linear-gradient(180deg, rgba(255,255,255,.05), transparent); }
.rs .cd .pt i { width: 62px; height: 62px; display: grid; place-items: center; font: 800 32px/1 var(--ff-d); font-style: normal; color: #10141b; clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%); }
.rs .cd .nm { padding: 8px 10px 0; font: 700 var(--fs-m)/1.1 var(--ff-d); letter-spacing: .04em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; }
.rs .cd .lv { text-align: center; font: 700 11px/1.4 var(--ff-d); letter-spacing: .14em; color: var(--mute); }
.rs .cd .st { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--line); margin-top: 8px; }
.rs .cd .st div { padding: 8px 4px; text-align: center; }
.rs .cd .st div + div { border-left: 1px solid var(--line); }
.rs .cd .st b { display: block; font: 800 var(--fs-l)/1 var(--ff-d); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rs .cd.mvp .st div:last-child b { color: var(--go); }
.rs .cd .st span { display: block; margin-top: 4px; font: 700 10px/1 var(--ff-d); letter-spacing: .14em; color: var(--mute); }
.rs .bar { position: relative; display: flex; gap: 8px; align-items: stretch; }
.rs .bar .wait { display: flex; align-items: center; padding: 0 18px; font: 700 var(--fs-m)/1 var(--ff-d); letter-spacing: .12em; color: var(--mute); }
.rs .cr { position: absolute; right: max(24px, env(safe-area-inset-right)); top: 78px; display: grid; grid-template-columns: auto auto; align-items: baseline; gap: 0 8px;
  padding: 8px 14px; border: 1px solid rgba(255,211,90,.45); background: rgba(20,18,10,.7); text-align: right; z-index: 1; }
.rs .cr b { font: 800 30px/1 var(--ff-d); color: var(--gold); }
.rs .cr b::before { content: '◆ '; font-size: 18px; }
.rs .cr small { font: 800 12px var(--ff-d); letter-spacing: .18em; color: var(--gold); }
.rs .cr .pp, .rs .cr .bal { grid-column: 1 / -1; font: 700 11px var(--ff-d); letter-spacing: .1em; color: var(--mute); }
.rs .cr .bal { color: var(--ink); }
.rs .full { position: relative; width: min(760px, 92vw); max-height: 52vh; overflow: auto; background: var(--panel); border: 1px solid var(--line); display: none; }
.rs.tbl .full { display: block; } .rs.tbl .cards { display: none; }
.rs .full table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.rs .full th { font: 700 11px/1 var(--ff-d); letter-spacing: .16em; color: var(--mute); padding: 10px 12px 6px; text-align: right; }
.rs .full td { padding: 0 12px; height: 36px; font: 600 15px/1 var(--ff-b); text-align: right; border-top: 1px solid var(--line); }
.rs .full th:first-child, .rs .full td:first-child { text-align: left; }
.rs .full td.n { font: 700 16px/1 var(--ff-d); letter-spacing: .04em; border-left: 3px solid var(--dim); }
.rs .full tr.t0 td.n { border-left-color: var(--sel); } .rs .full tr.t1 td.n { border-left-color: var(--foe); }
.rs .full tr.me td { background: rgba(255,255,255,.07); }
.rs .full td.cs { color: var(--ink); font-weight: 700; }
@media (max-height: 560px) {
  .rs .cr { top: 52px; padding: 4px 10px; } .rs .cr b { font-size: 22px; } .rs .cr .pp { display: none; }
  .rs { gap: 12px; padding-top: 52px; padding-bottom: 14px; }
  .rs .head { height: 44px; }
  .rs .cd { width: 118px; flex-basis: 118px; } .rs .cd .pt { height: 62px; } .rs .cd .pt i { width: 42px; height: 42px; font-size: 22px; }
  .rs .cd .st div { padding: 6px 2px; }
  .rs .ui-btn { min-height: 42px; }
  .rs .cd.mvp { transform: translateY(-6px); }
}
@media (max-width: 760px) { .rs .cd { width: 104px; flex-basis: 104px; } .rs .cards { max-width: calc(100vw - 150px); } .rs .sc { font-size: 54px; } }
`;

export class ResultsScreen {
  constructor(host = document.body) {
    installTheme();
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'rs', host);
    this.root.dataset.act = 'results';
    this.shown = false;
  }

  show(r) {
    this.shown = true;
    const root = this.root;
    root.className = `rs on ${r.result}`;
    document.body.classList.add('ow-rs-on');
    root.replaceChildren();
    const word = r.result === 'win' ? 'VICTORY' : r.result === 'loss' ? 'DEFEAT' : 'DRAW';
    el('div', 'big', root, word);
    const head = el('div', 'head', root);
    const crumb = el('div', 'crumb', head);
    el('b', null, crumb, r.mode ?? '');
    crumb.append(r.map ? `  /  ${r.map}` : '');
    if (r.us != null) {
      const us = el('div', 'sc us', root, String(r.us));
      el('small', null, us, 'YOUR TEAM');
      const them = el('div', 'sc them', root, String(r.them));
      el('small', null, them, 'ENEMY');
    }
    const ttl = el('div', 'ttl', root);
    const h = el('h1', null, ttl, r.title ?? word);
    h.dataset.act = 'result';
    if (r.sub) el('small', null, ttl, r.sub);

    const cr = r.credits;
    if (cr && cr.total > 0) {
      const box = el('div', 'cr', root);
      box.dataset.act = 'results-credits';
      const n = el('b', null, box, '+0');
      el('small', null, box, 'CREDITS');
      const parts = [['KILLS', cr.kills], ['HEADSHOTS', cr.headshots], ['MATCH', cr.match], ['WIN', cr.win]].filter(([, v]) => v > 0);
      el('div', 'pp', box, parts.map(([k, v]) => `${k} +${v}`).join('  ·  '));
      el('div', 'bal', box, `◆ ${cr.balance.toLocaleString('en-US')}`);
      // count up
      const t0 = performance.now();
      const step = () => {
        if (!n.isConnected) return;
        const f = Math.min(1, (performance.now() - t0) / 900);
        n.textContent = `+${Math.round(cr.total * (1 - (1 - f) ** 3)).toLocaleString('en-US')}`;
        if (f < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    const cards = el('div', 'cards', root);
    for (const p of r.cards ?? r.rows.slice(0, 5)) {
      const c = el('div', `cd t${p.team ?? ''}${p.me ? ' me' : ''}${p.id === r.mvp ? ' mvp' : ''}`, cards);
      if (p.id === r.mvp) el('div', 'tag', c, 'MVP');
      if (p.me) el('div', 'you', c, 'YOU');
      const pt = el('div', 'pt', c);
      const av = el('i', null, pt, (p.name || '?').slice(0, 1).toUpperCase());
      av.style.background = p.bot ? '#6b7486' : avatarColor(p.name);
      el('div', 'nm', c, p.name);
      el('div', 'lv', c, p.bot ? 'BOT' : p.lv ? `LV ${p.lv}` : p.me ? 'YOU' : '');
      const st = el('div', 'st', c);
      const kda = el('div', null, st);
      el('b', null, kda, `${p.k}/${p.d}/${p.a}`);
      el('span', null, kda, 'K / D / A');
      const cs = el('div', null, st);
      el('b', null, cs, String(p.score));
      el('span', null, cs, 'COMBAT');
    }

    const full = el('div', 'full', root);
    const t = el('table', null, full);
    const hr = el('tr', null, t);
    for (const c of ['PLAYER', 'K', 'D', 'A', 'SCORE']) el('th', null, hr, c);
    for (const p of r.rows) {
      const tr = el('tr', `t${p.team ?? ''}${p.me ? ' me' : ''}`, t);
      el('td', 'n', tr, `${p.name}${p.id === r.mvp ? '  ★' : ''}`);
      el('td', null, tr, String(p.k));
      el('td', null, tr, String(p.d));
      el('td', null, tr, String(p.a));
      el('td', 'cs', tr, String(p.score));
    }

    const bar = el('div', 'bar', root);
    const tog = this._btn(bar, 'SCOREBOARD', 'results-table');
    tog.addEventListener('click', () => {
      root.classList.toggle('tbl');
      tog.textContent = root.classList.contains('tbl') ? 'CARDS' : 'SCOREBOARD';
    });
    if (r.onAgain) {
      const again = this._btn(bar, r.again ?? 'BACK TO LOBBY', r.againAct ?? 'again', 'go');
      again.disabled = !!r.againDisabled;
      again.addEventListener('click', () => r.onAgain());
    } else if (r.waitText) el('div', 'wait', bar, r.waitText);
    const leave = this._btn(bar, 'LEAVE', 'leave', 'bad');
    leave.addEventListener('click', () => r.onLeave?.());
  }

  _btn(parent, label, act, kind = '') {
    const b = el('button', `ui-btn ${kind}`, parent, label);
    b.type = 'button';
    b.dataset.act = act;
    return b;
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    document.body.classList.remove('ow-rs-on');
    this.root.className = 'rs';
    this.root.replaceChildren();
  }

  dispose() {
    this.root.remove();
    this.style.remove();
  }
}

/**
 * Cards to show: my team (team modes) or the top five with me always in
 * (free-for-all), best first; and the MVP: the best score on the winning
 * side, or the winner in free-for-all.
 */
export function pickCards(rows, { team, myTeam, winner }) {
  const best = [...rows].sort((a, b) => b.score - a.score || b.k - a.k || a.id - b.id);
  let mvp = null;
  if (team) mvp = (winner == null ? best : best.filter((p) => p.team === winner))[0]?.id ?? null;
  else mvp = winner ?? best[0]?.id ?? null;
  let cards;
  if (team) cards = best.filter((p) => p.team === myTeam).slice(0, 5);
  else {
    cards = best.slice(0, 5);
    const me = best.find((p) => p.me);
    if (me && !cards.includes(me)) cards[cards.length - 1] = me;
  }
  return { cards, mvp, rows: best };
}
