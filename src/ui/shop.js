/**
 * The main menu's SHOP page: the featured bundle (buy it whole, or its skins
 * one by one) and today's daily offers, paid in credits (shop/index.js).
 *
 *   renderShop(parent, api, redraw)
 *     api.wallet              the Wallet (credits, owns)
 *     api.buy(gun, id)        -> 'ok' | 'owned' | 'poor' | 'unknown'
 *     api.buyBundle(bid)      -> the same
 *     api.equip(gun, id)      wear it now
 *     api.worn(gun)           the skin id it wears
 *   redraw()                  draw the page again (after a purchase)
 *
 * Buying takes two taps: BUY, then CONFIRM within a few seconds.
 */
import { BUNDLES, RARITY, getSkin } from '../weapons/skins.js';
import { bundleItems, dailyOffers, featured, msToMidnight, priceOf } from '../shop/index.js';
import { gunThumb } from './gunthumbs.js';
import { el } from './util.js';

const LABEL = { pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rifle: 'RIFLE', sniper: 'SNIPER', lmg: 'LMG', kick: 'KICK', rail: 'RAILGUN', beam: 'BEAM', star: 'TRI-STAR', twin: 'FLICKER', fist: 'IMPACT', punch: 'ROCKET PUNCH', slam: 'SEISMIC SLAM', bow: 'STORMBOW', rocket: 'SCRAPPER', maul: 'VOLTMAUL', mthrow: 'VOLTMAUL', recall: 'VOLTMAUL', quake: 'THUNDERFALL', bolt: 'SKYBOLT', chain: 'VOLTMAUL', zap: 'VOLTMAUL', blade: 'KAGEBLADE', prey: 'PREYSIGHT', slash: 'KAGEBLADE', lunge: 'KAGEBLADE', wave: 'KAGEBLADE', kdash: 'GALE STEP', reflect: 'DEFLECT', kagetsuki: 'KAGETSUKI', mueiken: 'MUEIKEN', hook: 'GRAPPLE', knife: 'KNIFE' };
const CONFIRM_MS = 3500;

const CSS = `
.shop { flex: 1; min-height: 0; width: 100%; display: flex; gap: 14px; align-items: stretch; text-align: left; }
.shop h4 { margin: 0; font: 800 15px var(--ff-d); letter-spacing: .16em; color: var(--ink); }
.shop .when { font: 700 12px var(--ff-d); letter-spacing: .14em; color: var(--mute); }
.shop-feat { flex: 1.5; min-width: 0; display: flex; flex-direction: column; gap: 10px; padding: 14px; position: relative; overflow: hidden;
  border: 1px solid var(--line); background: linear-gradient(150deg, rgba(40,34,20,.95), rgba(18,20,26,.95) 55%); }
.shop-feat::before { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 80% 0%, color-mix(in srgb, var(--bc) 30%, transparent), transparent 60%); }
.shop-feat > * { position: relative; }
.shop-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.shop-head .tag { font: 800 11px var(--ff-d); letter-spacing: .2em; padding: 2px 8px; color: #141006; background: var(--bc); }
.shop-feat .bn { font: 800 clamp(28px, 5vw, 52px)/1 var(--ff-d); letter-spacing: .03em; color: var(--bc); text-shadow: 0 2px 14px rgba(0,0,0,.5); }
.shop-feat .tl { font: 600 13px var(--ff-b); color: var(--mute); }
.shop-items { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; align-content: start; overflow-y: auto; }
.ow-lobby .shop-item { min-height: 0; height: clamp(96px, 20vh, 170px); padding: 0; position: relative; display: block; overflow: hidden;
  border: 1px solid var(--line); background: rgba(24,28,38,.92); }
.ow-lobby .shop-item.own { border-color: rgba(216,243,76,.45); }
.shop-item i { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--rc, transparent); }
.shop-item img { position: absolute; inset: 6% 6% 30% 8%; width: 86%; height: 64%; object-fit: contain; pointer-events: none; }
.shop-item .nm { position: absolute; left: 12px; bottom: 22px; right: 8px; font: 800 12px var(--ff-d); letter-spacing: .12em; color: var(--ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.shop-item .pr { position: absolute; left: 12px; bottom: 5px; font: 800 13px var(--ff-d); letter-spacing: .08em; color: var(--gold); }
.shop-item .pr.own { color: var(--go); }
.shop-item .pr.cf { color: var(--ink); background: var(--bad); padding: 0 6px; }
.shop-item .rr { position: absolute; right: 8px; top: 6px; font: 800 10px var(--ff-d); letter-spacing: .14em; color: var(--rc); }
.shop-feat .shop-items { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(110px, 1fr); }
.ow-lobby .shop-feat .shop-item { height: auto; }
.shop-feat .shop-item img { inset: 10% 6% 26% 6%; width: 88%; height: 64%; }
.shop-feat .shop-item .nm { font-size: 14px; bottom: 26px; }
.shop-feat .shop-item .pr { font-size: 16px; bottom: 6px; }
.shop-buy { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.shop-buy s { font: 700 16px var(--ff-d); color: var(--dim); }
.shop-buy b { font: 800 26px var(--ff-d); color: var(--gold); }
.shop-buy .off { font: 800 12px var(--ff-d); letter-spacing: .12em; color: var(--go); }
.ow-lobby .shop-buy button { margin-left: auto; min-height: 0; height: 46px; padding: 0 22px; font: 800 17px var(--ff-d); letter-spacing: .14em;
  background: var(--go); border-color: var(--go); color: var(--go-ink); }
.ow-lobby .shop-buy button.cf { background: var(--bad); border-color: var(--bad); color: #fff; }
.ow-lobby .shop-buy button:disabled { background: transparent; border-color: var(--line); color: var(--mute); }
.shop-daily { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--line); background: rgba(20,26,38,.9); }
.shop-daily .shop-items { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.shop-wallet { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.shop-wallet b { font: 800 22px var(--ff-d); color: var(--gold); letter-spacing: .04em; }
.shop-wallet b::before { content: '◆ '; font-size: 15px; }
.shop-msg { min-height: 16px; font: 700 12px var(--ff-d); letter-spacing: .12em; color: var(--mute); }
.shop-msg.bad { color: var(--bad); } .shop-msg.ok { color: var(--go); }
.shop-empty { font: 600 13px var(--ff-b); color: var(--mute); }
@media (max-width: 760px), (max-height: 560px) {
  .shop { flex-direction: column; overflow-y: auto; gap: 8px; }
  .shop-feat, .shop-daily { flex: none; padding: 10px; gap: 6px; }
  .shop-items { overflow: visible; }
  .ow-lobby .shop-item, .ow-lobby .shop-feat .shop-item { height: 92px; }
  .shop-feat .shop-items { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); grid-auto-rows: auto; }
  .shop-daily .shop-items { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
}
`;

let styled = false;
const fmt = (n) => n.toLocaleString('en-US');

/** "9D 4H" / "5H 12M" / "12M". */
export function leftText(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d) return `${d}D ${h}H`;
  return h ? `${h}H ${m % 60}M` : `${m % 60}M`;
}

/** A button that needs a second tap within CONFIRM_MS. */
function twoTap(b, label, confirmLabel, go, setText = (t) => { b.textContent = t; }) {
  let armed = 0;
  setText(label);
  b.addEventListener('click', () => {
    if (performance.now() - armed < CONFIRM_MS) {
      armed = 0;
      go();
      return;
    }
    armed = performance.now();
    b.classList.add('cf');
    setText(confirmLabel);
    setTimeout(() => {
      if (!armed || !b.isConnected) return;
      armed = 0;
      b.classList.remove('cf');
      setText(label);
    }, CONFIRM_MS);
  });
}

export function renderShop(parent, api, redraw) {
  if (!styled) {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    styled = true;
  }
  const W = api.wallet;
  const R = el('div', 'shop', parent);
  R.dataset.act = 'shop';
  let msgEl = null;
  const say = (text, kind = '') => {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.className = `shop-msg ${kind}`;
  };
  const result = (r, what) => {
    if (r === 'ok') { redraw(`${what} — YOURS`); return; }
    say(r === 'poor' ? 'NOT ENOUGH CREDITS' : r === 'owned' ? 'ALREADY OWNED' : 'NOT FOR SALE', 'bad');
  };

  // a skin for sale: thumb, name, rarity, price; BUY -> CONFIRM, owned -> EQUIP
  const item = (list, gun, id) => {
    const s = getSkin(gun, id);
    const own = W.owns(gun, id);
    const b = el('button', `shop-item${own ? ' own' : ''}`, list);
    b.type = 'button';
    b.dataset.act = `shop-${gun}-${id}`;
    b.style.setProperty('--rc', RARITY[s.rarity]?.color ?? 'transparent');
    el('i', null, b);
    const img = el('img', null, b);
    img.alt = '';
    gunThumb(gun, id).then((u) => { if (u) img.src = u; });
    el('span', 'rr', b, RARITY[s.rarity]?.label ?? '');
    el('span', 'nm', b, `${s.label} ${LABEL[gun] ?? gun.toUpperCase()}`);
    const pr = el('span', `pr${own ? ' own' : ''}`, b);
    if (own) {
      const worn = api.worn(gun) === id;
      pr.textContent = worn ? 'EQUIPPED' : 'OWNED · EQUIP';
      if (!worn) b.addEventListener('click', () => { api.equip(gun, id); redraw(`${s.label} ${LABEL[gun]} EQUIPPED`); });
      return;
    }
    const p = priceOf(gun, id);
    twoTap(b, `◆ ${fmt(p)}`, `CONFIRM ◆ ${fmt(p)}`, () => result(api.buy(gun, id), `${s.label} ${LABEL[gun]}`), (t) => {
      pr.textContent = t;
      pr.classList.toggle('cf', t.startsWith('CONFIRM'));
    });
  };

  // ---- the featured bundle ----
  const fb = featured();
  const feat = el('div', 'shop-feat', R);
  if (fb) {
    const B = BUNDLES[fb.id];
    feat.style.setProperty('--bc', B.color ?? 'var(--gold)');
    const head = el('div', 'shop-head', feat);
    el('span', 'tag', head, 'FEATURED BUNDLE');
    const when = el('span', 'when', head, `ENDS IN ${leftText(fb.endsIn)}`);
    el('div', 'bn', feat, B.label);
    el('div', 'tl', feat, B.tagline ?? '');
    const list = el('div', 'shop-items', feat);
    for (const [gun, id] of bundleItems(fb.id)) item(list, gun, id);
    const buy = el('div', 'shop-buy', feat);
    const { price, full } = W.bundlePrice(fb.id);
    const btn = el('button', null, buy);
    btn.type = 'button';
    btn.dataset.act = 'shop-bundle';
    if (!full) {
      el('span', 'off', buy, 'COMPLETE — EVERY SKIN OWNED');
      btn.textContent = 'OWNED';
      btn.disabled = true;
      buy.append(btn);
    } else {
      if (full > price) el('s', null, buy, `◆ ${fmt(full)}`);
      el('b', null, buy, `◆ ${fmt(price)}`);
      if (B.discount) el('span', 'off', buy, `-${Math.round(B.discount * 100)}% BUNDLE`);
      buy.append(btn);
      twoTap(btn, 'BUY BUNDLE', 'CONFIRM', () => result(api.buyBundle(fb.id), B.label));
    }
    const tick = setInterval(() => {
      if (!when.isConnected) { clearInterval(tick); return; }
      when.textContent = `ENDS IN ${leftText(featured()?.endsIn ?? 0)}`;
    }, 30000);
  } else {
    el('h4', null, feat, 'FEATURED BUNDLE');
    el('div', 'shop-empty', feat, 'A new bundle is on its way.');
  }

  // ---- wallet + daily offers ----
  const daily = el('div', 'shop-daily', R);
  const wal = el('div', 'shop-wallet', daily);
  el('h4', null, wal, 'CREDITS');
  const bal = el('b', null, wal, fmt(W.credits));
  bal.dataset.act = 'shop-credits';
  msgEl = el('div', 'shop-msg', daily, api.msg ?? 'Earn credits in matches: kills, headshots, wins.');
  if (api.msg) msgEl.classList.add('ok');
  const dh = el('div', 'shop-head', daily);
  el('h4', null, dh, 'DAILY OFFERS');
  const dw = el('span', 'when', dh, `NEW IN ${leftText(msToMidnight())}`);
  const offers = dailyOffers();
  const dl = el('div', 'shop-items', daily);
  for (const [gun, id] of offers) item(dl, gun, id);
  if (!offers.length) el('div', 'shop-empty', daily, 'Nothing else today.');
  const tick2 = setInterval(() => {
    if (!dw.isConnected) { clearInterval(tick2); return; }
    dw.textContent = `NEW IN ${leftText(msToMidnight())}`;
  }, 30000);
}
