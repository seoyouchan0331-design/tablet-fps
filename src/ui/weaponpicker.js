/**
 * The one weapon picker every screen uses (main menu, room lobbies, the pause
 * loadout, the between-round pick). Built for phones: weapons sorted into four
 * roles (tabs), two small cards a row, and a bottom sheet with what the weapon
 * does, its skills and EQUIP. The last three picks are pinned on top.
 *
 *   openWeaponPicker({ title, current, onPick })   full-screen sheet
 *   renderWeaponGrid(parent, { current, onSelect }) the same tabs + cards inline
 *   pushRecent(id) / recentWeapons()
 *   WEAPON_INFO[id] = { name, role, desc, skills: [[key, label], ...] }
 */
import { el } from './util.js';
import { gunThumb } from './gunthumbs.js';

export const ROLES = [
  ['assault', 'ASSAULT', ['rifle', 'smg', 'lmg', 'beam']],
  ['precision', 'PRECISION', ['sniper', 'prey', 'rail', 'bow', 'star']],
  ['close', 'CLOSE', ['shotgun', 'kick', 'rocket']],
  ['skill', 'SKILL', ['maul', 'blade', 'fist', 'twin']],
];

const F = ['F', 'FIRE'];
export const WEAPON_INFO = {
  rifle: { name: 'RIFLE', desc: 'Accurate at range, 4 body shots.', skills: [F, ['AIM', 'SCOPE']] },
  smg: { name: 'SMG', desc: 'Fast fire, best up close.', skills: [F, ['AIM', 'SIGHTS']] },
  lmg: { name: 'LMG', desc: '100 rounds. Heavy and slow to aim.', skills: [F, ['AIM', 'SIGHTS']] },
  beam: { name: 'BEAM', desc: 'Heats up on target. x3 damage under half HP.', skills: [F, ['AIM', 'SIGHTS']] },
  sniper: { name: 'SNIPER', desc: 'Scope in: one hit kills.', skills: [F, ['AIM', 'SCOPE']] },
  prey: { name: 'PREYSIGHT', desc: 'A hunter\'s bolt-action: 90 body, 150 head. Cloak for an ambush shot (110), pounce across the map, and hunt: every enemy shows red through walls for your team. A headshot kill heals 25 and resets the cloak.', skills: [['F', 'FIRE'], ['AIM', 'SCOPE'], ['Z', 'CLOAK'], ['T', 'POUNCE'], ['G', 'HUNT']] },
  rail: { name: 'RAILGUN', desc: 'Hold to charge. The beam pierces a wall.', skills: [['F', 'CHARGE'], ['AIM', 'SCOPE']] },
  bow: { name: 'STORMBOW', desc: 'Hold to draw. A full-draw headshot kills.', skills: [['F', 'DRAW'], ['AIM', 'VOLLEY']] },
  star: { name: 'TRI-STAR', desc: 'Three stars a throw.', skills: [['F', 'THROW'], ['AIM', 'FAN']] },
  shotgun: { name: 'SHOTGUN', desc: 'One blast up close, weak at range.', skills: [F, ['AIM', 'SIGHTS']] },
  kick: { name: 'KICK', desc: 'Two shells. Every shot throws you back.', skills: [['F', 'BLAST + JUMP'], ['AIM', 'SIGHTS']] },
  rocket: { name: 'SCRAPPER', desc: 'Bouncing bombs that burst on touch.', skills: [F, ['AIM', 'MINE']] },
  maul: { name: 'VOLTMAUL', desc: 'Throw the hammer, ride it, call it back. Calls lightning. Hold FIRE to lock on to up to 3, let go and it hits each one. Takes 30% less damage with the hammer in hand.', skills: [['F', 'THROW / HOLD: LOCK / ZAP'], ['Z', 'RECALL'], ['T', 'FLY / RIDE'], ['G', 'THUNDERFALL']] },
  blade: { name: 'KAGEBLADE', desc: 'Three-cut chain, deflect bullets, dash through lines, a huge black-red crescent. Heals on hits. The ultimate blocks shots from the front.', skills: [['F', 'CUT'], ['AIM', 'DEFLECT'], ['Z', 'GALE STEP'], ['T', 'KAGETSUKI'], ['G', 'MUEIKEN']] },
  fist: { name: 'IMPACT', desc: 'Knuckle blast. Dash turns into a slam.', skills: [F, ['AIM', 'ROCKET PUNCH']] },
  twin: { name: 'FLICKER', desc: 'Twin pistols. Blink three times.', skills: [F, ['AIM', 'REWIND']] },
};
for (const [role, label, ids] of ROLES) for (const id of ids) if (WEAPON_INFO[id]) Object.assign(WEAPON_INFO[id], { role, roleLabel: label });

const KEY = 'tfps.recent';
export function recentWeapons() {
  try { return (JSON.parse(localStorage.getItem(KEY)) ?? []).filter((id) => WEAPON_INFO[id]).slice(0, 3); } catch { return []; }
}
export function pushRecent(id) {
  if (!WEAPON_INFO[id]) return;
  const r = [id, ...recentWeapons().filter((x) => x !== id)].slice(0, 3);
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode */ }
}

const CSS = `
.wp { display: flex; flex-direction: column; gap: 8px; min-height: 0; width: 100%; font-family: var(--ff-d); color: var(--ink); text-align: left; }
.wp-recent { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.wp-recent span { font: 700 11px var(--ff-d); letter-spacing: .18em; color: var(--mute); margin-right: 2px; }
.wp button.wp-chip { min-height: 32px; min-width: 0; padding: 0 12px; border: 1px solid var(--line-2); border-radius: 0; background: rgba(30,40,58,.9);
  color: var(--ink); font: 800 13px var(--ff-d); letter-spacing: .08em; cursor: pointer; }
.wp button.wp-chip.on { box-shadow: inset 0 -3px 0 var(--sel); }
.wp-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.wp button.wp-tab { min-height: 38px; min-width: 0; padding: 0 4px; border: 1px solid var(--line); border-radius: 0; background: rgba(20,26,38,.85);
  color: var(--mute); font: 800 13px var(--ff-d); letter-spacing: .1em; cursor: pointer; }
.wp button.wp-tab.on { color: var(--ink); background: rgba(34,44,64,.95); box-shadow: inset 0 -3px 0 var(--sel); }
.wp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; overflow-y: auto; min-height: 0; align-content: start; }
.wp button.card { position: relative; width: auto; min-width: 0; min-height: 0; height: 84px; padding: 0; overflow: hidden; display: block;
  border: 1px solid var(--line); border-radius: 0; background: linear-gradient(160deg, rgba(36,46,66,.92), rgba(20,26,38,.92)); color: var(--ink); cursor: pointer; text-align: left; }
.wp button.card.on { border-color: var(--sel); box-shadow: inset 0 -4px 0 var(--sel); }
.wp button.card[hidden] { display: none; }
.wp .card img { position: absolute; right: 4%; top: 8%; width: 62%; height: 64%; object-fit: contain; pointer-events: none; }
.wp .card b { position: absolute; left: 10px; bottom: 7px; font: 800 15px/1 var(--ff-d); letter-spacing: .08em; margin: 0; }
.wp .card small { position: absolute; left: 10px; top: 8px; font: 700 10px var(--ff-d); letter-spacing: .14em; color: var(--mute); }
.wp-detail { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--line-2); background: rgba(16,22,32,.96); }
.wp-detail h3 { margin: 0; font: 800 22px/1 var(--ff-d); letter-spacing: .04em; }
.wp-detail h3 small { margin-left: 8px; font: 700 11px var(--ff-d); letter-spacing: .18em; color: var(--sel); }
.wp-detail p { margin: 0; font: 500 13px/1.35 var(--ff-b); color: var(--mute); }
.wp-sk { display: flex; flex-wrap: wrap; gap: 5px; }
.wp-sk i { font-style: normal; display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px 3px 3px; background: rgba(40,52,74,.9); font: 700 11px var(--ff-d); letter-spacing: .08em; }
.wp-sk i kbd { min-width: 18px; padding: 1px 4px; text-align: center; background: var(--ink); color: #141a26; font: 800 11px var(--ff-d); }
.wp-sheet { position: fixed; inset: 0; z-index: 90; display: flex; flex-direction: column; justify-content: flex-end;
  background: rgba(8,12,20,.6); animation: wp-in .2s ease-out; }
@keyframes wp-in { from { opacity: 0; } }
.wp-sheet .wp-box { width: min(560px, 100%); margin: 0 auto; max-height: 94vh; display: flex; flex-direction: column; gap: 8px; padding: 12px max(12px, env(safe-area-inset-left));
  padding-bottom: max(12px, env(safe-area-inset-bottom)); background: rgba(18,24,36,.98); border-top: 2px solid var(--sel); animation: wp-up .25s cubic-bezier(.2,.8,.2,1); }
@keyframes wp-up { from { transform: translateY(40px); } }
.wp-head { display: flex; align-items: center; justify-content: space-between; }
.wp-head b { font: 800 18px var(--ff-d); letter-spacing: .12em; }
.wp-sheet button.wp-x { min-width: 44px; min-height: 36px; border: 1px solid var(--line-2); border-radius: 0; background: transparent; color: var(--ink); font: 800 16px var(--ff-d); cursor: pointer; }
.wp-sheet button.wp-eq { min-height: 48px; border: 0; border-radius: 0; background: var(--go); color: var(--go-ink); font: 800 22px var(--ff-d); letter-spacing: .06em; cursor: pointer; }
@media (min-width: 900px) and (min-height: 600px) { .wp-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } .wp button.card { height: 104px; } }
@media (max-height: 480px) { .wp button.card { height: 62px; } .wp .card b { font-size: 13px; } .wp-detail p { display: none; } .wp-sheet .wp-box { gap: 5px; padding-top: 6px; } }
`;

let styled = false;
function style() {
  if (styled || typeof document === 'undefined') return;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  styled = true;
}

/** The detail block: name, role, one line, skill keys. */
export function weaponDetail(parent, id) {
  const info = WEAPON_INFO[id];
  const d = el('div', 'wp-detail', parent);
  if (!info) return d;
  const h = el('h3', null, d, info.name);
  el('small', null, h, info.roleLabel ?? '');
  el('p', null, d, info.desc);
  const sk = el('div', 'wp-sk', d);
  for (const [k, label] of info.skills) {
    const i = el('i', null, sk);
    el('kbd', null, i, k);
    i.append(label);
  }
  return d;
}

/**
 * Tabs + 2-column cards (+ recent chips). Cards carry data-act `${act}-${id}`.
 * @returns {{ select(id), root }}
 */
export function renderWeaponGrid(parent, { current, onSelect, act = 'primary', disabled = () => false }) {
  style();
  const R = el('div', 'wp', parent);
  const recent = recentWeapons();
  const cards = new Map();
  let tab = WEAPON_INFO[current]?.role ?? 'assault';
  const tabs = new Map();
  if (recent.length) {
    const rr = el('div', 'wp-recent', R);
    el('span', null, rr, 'RECENT');
    for (const id of recent) {
      const c = el('button', 'wp-chip', rr, WEAPON_INFO[id].name);
      c.type = 'button';
      c.dataset.act = `recent-${id}`;
      c.classList.toggle('on', id === current);
      c.addEventListener('click', () => api.select(id, true));
    }
  }
  const tb = el('div', 'wp-tabs', R);
  const grid = el('div', 'wp-grid', R);
  const showTab = (t) => {
    tab = t;
    for (const [k, b] of tabs) b.classList.toggle('on', k === t);
    for (const [id, c] of cards) {
      c.hidden = WEAPON_INFO[id].role !== t;
      // thumbnails drawn the first time their tab shows (not at boot)
      if (!c.hidden && c._img && R.isConnected && !R.closest('[hidden]')) {
        const img = c._img;
        c._img = null;
        gunThumb(id, 'default').then((u) => { if (u) img.src = u; }).catch(() => {});
      }
    }
  };
  for (const [role, label, ids] of ROLES) {
    const b = el('button', 'wp-tab', tb, label);
    b.type = 'button';
    b.dataset.act = `wtab-${role}`;
    b.addEventListener('click', () => showTab(role));
    tabs.set(role, b);
    for (const id of ids) {
      const c = el('button', 'card', grid);
      c.type = 'button';
      c.dataset.act = `${act}-${id}`;
      el('small', null, c, label);
      const img = el('img', null, c);
      img.alt = '';
      c._img = img;
      el('b', null, c, WEAPON_INFO[id].name);
      c.disabled = disabled(id);
      c.addEventListener('click', () => api.select(id, true));
      cards.set(id, c);
    }
  }
  const api = {
    root: R,
    select(id, user = false) {
      if (!WEAPON_INFO[id]) return;
      current = id;
      for (const [k, c] of cards) c.classList.toggle('on', k === id);
      for (const c of R.querySelectorAll('.wp-chip')) c.classList.toggle('on', c.dataset.act === `recent-${id}`);
      if (WEAPON_INFO[id].role !== tab) showTab(WEAPON_INFO[id].role);
      if (user) onSelect?.(id);
    },
  };
  api.select(current);
  showTab(tab);
  api.refresh = () => showTab(tab);
  return api;
}

let sheet = null;
/** Full-screen bottom sheet. Tap a card to see it, EQUIP to take it. */
export function openWeaponPicker({ title = 'PRIMARY', current, onPick }) {
  style();
  closeWeaponPicker();
  const S = el('div', 'wp-sheet', document.body);
  S.dataset.act = 'weapon-picker';
  sheet = S;
  const box = el('div', 'wp-box', S);
  S.addEventListener('pointerdown', (e) => { if (e.target === S) closeWeaponPicker(); });
  const head = el('div', 'wp-head', box);
  el('b', null, head, title);
  const x = el('button', 'wp-x', head, '✕');
  x.type = 'button';
  x.dataset.act = 'pick-close';
  x.addEventListener('click', closeWeaponPicker);
  let sel = current;
  const detail = el('div', null, box);
  const draw = () => { detail.replaceChildren(); weaponDetail(detail, sel); };
  const grid = renderWeaponGrid(box, { current, onSelect: (id) => { sel = id; draw(); } });
  box.insertBefore(detail, null);
  draw();
  const eq = el('button', 'wp-eq', box, 'EQUIP');
  eq.type = 'button';
  eq.dataset.act = 'pick-equip';
  eq.addEventListener('click', () => {
    pushRecent(sel);
    closeWeaponPicker();
    onPick?.(sel);
  });
  // keys stay in the sheet (no moving the player while it is open)
  S.addEventListener('keydown', (e) => e.stopPropagation());
  return grid;
}

export function closeWeaponPicker() {
  sheet?.remove();
  sheet = null;
}

export function pickerOpen() {
  return !!sheet;
}
