/**
 * The main menu's INVENTORY page: every weapon by category, each card showing
 * the skin it wears; pick a weapon and its skins open on the right, tap one to
 * wear it. Looks only (weapons/skins.js).
 *
 *   renderInventory(parent, api, state)
 *     api.get(gun)          -> the skin id it wears
 *     api.set(gun, skinId)  -> wear it (saved, shown in hand, sent to the party)
 *     api.owns(gun, skinId) -> bought (or free); a skin not owned shows its price and opens the SHOP
 *     api.price(gun, skinId), api.toShop()
 *     state.sel             the weapon whose skins are open (kept across redraws)
 */
import { RARITY, getSkin, skinsFor } from '../weapons/skins.js';
import { ROLES } from './weaponpicker.js';
import { gunThumb } from './gunthumbs.js';
import { el } from './util.js';

const LABEL = { pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rifle: 'RIFLE', sniper: 'SNIPER', lmg: 'LMG', kick: 'KICK', rail: 'RAILGUN', beam: 'BEAM', star: 'TRI-STAR', twin: 'FLICKER', fist: 'IMPACT', punch: 'ROCKET PUNCH', slam: 'SEISMIC SLAM', bow: 'STORMBOW', rocket: 'SCRAPPER', maul: 'VOLTMAUL', mthrow: 'VOLTMAUL', recall: 'VOLTMAUL', quake: 'THUNDERFALL', bolt: 'SKYBOLT', chain: 'VOLTMAUL', zap: 'VOLTMAUL', blade: 'KAGEBLADE', prey: 'PREYSIGHT', slash: 'KAGEBLADE', lunge: 'KAGEBLADE', wave: 'KAGEBLADE', kdash: 'GALE STEP', reflect: 'DEFLECT', kagetsuki: 'KAGETSUKI', mueiken: 'MUEIKEN', hook: 'GRAPPLE', knife: 'KNIFE' };

const CSS = `
.inv { flex: 1; min-height: 0; width: 100%; display: flex; gap: 14px; align-items: stretch; text-align: left; }
.inv-left { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.inv-tabs { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; flex: none; }
.ow-lobby .inv-tab { min-width: 0; min-height: 38px; padding: 0 4px; font: 800 13px var(--ff-d); letter-spacing: .1em; color: var(--mute); }
.ow-lobby .inv-tab.on { color: var(--ink); box-shadow: inset 0 -3px 0 var(--sel); }
.inv-cols { flex: 1; min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; align-content: start; overflow-y: auto; padding-bottom: 6px; }
.inv-cat h4 { margin: 0 0 6px; font: 800 15px var(--ff-d); letter-spacing: .16em; color: var(--ink); text-shadow: 0 1px 3px rgba(0,0,0,.6); }
.ow-lobby .inv-card { width: 100%; min-height: 0; height: clamp(72px, 20vh, 170px); padding: 0; position: relative; display: block; overflow: hidden;
  border: 1px solid var(--line); background: linear-gradient(160deg, rgba(36,46,66,.92), rgba(20,26,38,.92)); }
.ow-lobby .inv-card.on { border-color: var(--sel); box-shadow: inset 0 -4px 0 var(--sel); }
.inv-card img, .inv-big img, .inv-skin img { position: absolute; inset: 8% 6% 22% 6%; width: 88%; height: 70%; object-fit: contain; pointer-events: none; }
.inv-card .nm { position: absolute; left: 10px; bottom: 6px; font: 800 13px var(--ff-d); letter-spacing: .14em; color: var(--ink); }
.inv-card .sk { position: absolute; right: 10px; bottom: 6px; font: 700 11px var(--ff-d); letter-spacing: .12em; color: var(--rc, var(--mute)); }
.inv-card i, .inv-skin i { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--rc, transparent); }
.inv-side { width: clamp(240px, 32vw, 420px); flex: none; display: flex; flex-direction: column; gap: 10px; padding: 12px; min-height: 0;
  background: rgba(20,26,38,.9); border: 1px solid var(--line); }
.inv-big { position: relative; height: clamp(110px, 28vh, 240px); flex: none; border: 1px solid var(--line);
  background: radial-gradient(ellipse at 50% 60%, rgba(63,216,242,.18), rgba(20,26,38,0) 70%); }
.inv-big img { inset: 4%; width: 92%; height: 92%; }
.inv-title b { display: block; font: 800 24px/1.1 var(--ff-d); letter-spacing: .04em; color: var(--ink); }
.inv-title span { font: 700 12px var(--ff-d); letter-spacing: .18em; color: var(--rc, var(--mute)); }
.inv-skins { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; align-content: start; }
.ow-lobby .inv-skin { min-height: 0; height: 84px; padding: 0; position: relative; display: block; overflow: hidden; border: 1px solid var(--line); background: rgba(30,38,54,.9); }
.ow-lobby .inv-skin.on { border-color: var(--go); }
.inv-skin img { inset: 6% 6% 28% 8%; height: 66%; }
.inv-skin .nm { position: absolute; left: 10px; bottom: 5px; right: 8px; font: 700 12px var(--ff-d); letter-spacing: .1em; color: var(--ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.inv-skin .eq { position: absolute; right: 0; top: 0; padding: 2px 6px; font: 800 10px var(--ff-d); letter-spacing: .14em; background: var(--go); color: var(--go-ink); }
.ow-lobby .inv-skin.lock { opacity: .72; }
.inv-skin.lock img { filter: grayscale(.85) brightness(.75); }
.inv-skin .lk { position: absolute; right: 0; top: 0; padding: 2px 6px; font: 800 10px var(--ff-d); letter-spacing: .1em; background: rgba(0,0,0,.6); color: var(--gold); }
.inv-note { font: 600 12px var(--ff-b); color: var(--mute); }
@media (max-height: 560px) {
  .inv { gap: 8px; } .inv-cols { gap: 6px; } .ow-lobby .inv-tab { min-height: 30px; font-size: 11px; } .inv-cat h4 { font-size: 11px; margin-bottom: 3px; }
  .ow-lobby .inv-card { height: 21vh; } .inv-card .nm { font-size: 10px; } .inv-card .sk { display: none; }
  .inv-side { padding: 8px; gap: 6px; } .inv-big { height: 22vh; } .inv-title b { font-size: 16px; }
  .ow-lobby .inv-skin { height: 60px; } .inv-note { display: none; }
}
`;

let styled = false;

export function renderInventory(parent, api, state) {
  if (!styled) {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    styled = true;
  }
  // the same role tabs as the weapon picker, plus sidearms and the knife
  const TABS = [...ROLES, ['side', 'SIDEARM', ['pistol', 'hook', 'knife']]];
  const all = TABS.flatMap(([, , ids]) => ids);
  if (!all.includes(state.sel)) state.sel = 'rifle';
  const R = el('div', 'inv', parent);
  R.dataset.act = 'inventory';

  // ---- the weapons, one role at a time ----
  const left = el('div', 'inv-left', R);
  const tabs = el('div', 'inv-tabs', left);
  const cols = el('div', 'inv-cols', left);
  const cards = new Map();
  state.tab = TABS.find(([, , ids]) => ids.includes(state.sel))?.[0] ?? 'assault';
  const drawTab = () => {
    cols.replaceChildren();
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.act === `inv-tab-${state.tab}`);
    const [, , ids] = TABS.find(([id]) => id === state.tab);
    const cat = cols;
    for (const gun of ids) {
      const skin = getSkin(gun, api.get(gun));
      const b = el('button', 'inv-card', cat);
      b.type = 'button';
      b.dataset.act = `inv-${gun}`;
      b.style.setProperty('--rc', RARITY[skin.rarity]?.color ?? 'transparent');
      el('i', null, b);
      const img = el('img', null, b);
      img.alt = '';
      gunThumb(gun, skin.id).then((u) => { if (u) img.src = u; });
      el('span', 'nm', b, LABEL[gun] ?? gun.toUpperCase());
      el('span', 'sk', b, skin.label);
      b.addEventListener('click', () => {
        state.sel = gun;
        for (const [g, c] of cards) c.classList.toggle('on', g === gun);
        drawSide();
      });
      b.classList.toggle('on', gun === state.sel);
      cards.set(gun, b);
    }
  };
  for (const [id, label] of TABS) {
    const t = el('button', 'inv-tab', tabs, label);
    t.type = 'button';
    t.dataset.act = `inv-tab-${id}`;
    t.addEventListener('click', () => { state.tab = id; drawTab(); });
  }
  drawTab();

  // ---- the chosen weapon and its skins ----
  const side = el('div', 'inv-side', R);
  const drawSide = () => {
    side.replaceChildren();
    const gun = state.sel;
    const cur = getSkin(gun, api.get(gun));
    const big = el('div', 'inv-big', side);
    const bigImg = el('img', null, big);
    bigImg.alt = '';
    gunThumb(gun, cur.id).then((u) => { if (u) bigImg.src = u; });
    const t = el('div', 'inv-title', side);
    t.style.setProperty('--rc', RARITY[cur.rarity]?.color ?? 'var(--mute)');
    el('b', null, t, `${LABEL[gun] ?? gun} · ${cur.label}`);
    el('span', null, t, RARITY[cur.rarity]?.label ?? '');
    const list = el('div', 'inv-skins', side);
    for (const s of skinsFor(gun)) {
      const b = el('button', 'inv-skin', list);
      b.type = 'button';
      b.dataset.act = `inv-skin-${s.id}`;
      b.style.setProperty('--rc', RARITY[s.rarity]?.color ?? 'transparent');
      b.classList.toggle('on', s.id === cur.id);
      el('i', null, b);
      const img = el('img', null, b);
      img.alt = '';
      gunThumb(gun, s.id).then((u) => { if (u) img.src = u; });
      el('span', 'nm', b, s.label);
      const own = api.owns?.(gun, s.id) ?? true;
      if (s.id === cur.id) el('span', 'eq', b, 'EQUIPPED');
      else if (!own) {
        b.classList.add('lock');
        el('span', 'lk', b, `◆ ${(api.price?.(gun, s.id) ?? 0).toLocaleString('en-US')}`);
      }
      b.addEventListener('click', () => {
        if (!own) { api.toShop?.(); return; }
        if (s.id === getSkin(gun, api.get(gun)).id) return;
        api.set(gun, s.id);
        const card = cards.get(gun);
        if (!card?.isConnected) { drawSide(); return; }
        const now = getSkin(gun, api.get(gun));
        card.style.setProperty('--rc', RARITY[now.rarity]?.color ?? 'transparent');
        card.querySelector('.sk').textContent = now.label;
        gunThumb(gun, now.id).then((u) => { if (u) card.querySelector('img').src = u; });
        drawSide();
      });
    }
    el('div', 'inv-note', side, skinsFor(gun).length > 1 ? 'Looks only: every skin shoots the same.' : 'More skins coming soon.');
  };
  drawSide();
}
