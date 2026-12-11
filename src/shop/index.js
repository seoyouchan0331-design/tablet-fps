/**
 * The SHOP: credits earned by playing, spent on skins. No real money.
 *
 * Credits come from the same play the stats count (stats/index.js): a
 * confirmed kill, a headshot on top, a finished match, a win on top. They and
 * the skins bought are kept on this device (localStorage 'tfps.wallet'), like
 * the stats: a peer-to-peer game has no server to keep them.
 *
 * What is for sale:
 *   - the featured BUNDLE (BUNDLES in weapons/skins.js): its skins together
 *     for less, or one by one at their own price. Bundles take turns,
 *     BUNDLE_DAYS each, the same turn on every device (by the date);
 *   - DAILY offers: up to DAILY_SLOTS other skins, a new pick every local
 *     midnight, also the same on every device for the same date.
 *
 * Standard looks (rarity 'base') are owned by everyone. A dev build (the dev
 * artifact, ?dev=1) owns every skin, as it lists every skin.
 *
 * Kept free of three.js and the DOM: the shop page (ui/shop.js), the inventory
 * and the tests read it.
 */
import { BUNDLES, GUNS, devBuild, getSkin, skinsFor } from '../weapons/skins.js';
import { saveSettings } from '../core/settings.js';

const KEY = 'tfps.wallet';
/** Credits per confirmed kill, headshot (on top), finished match and win (on top). */
export const EARN = { kill: 10, headshot: 5, match: 50, win: 100 };
/** A new wallet starts with this much: enough for a first skin. */
export const START_CREDITS = 1000;
/** A gun skin's price by rarity; knives cost KNIFE_X times that. */
export const PRICE = { rare: 400, epic: 800, legend: 1200 };
export const KNIFE_X = 2;
export const DAILY_SLOTS = 4;
export const BUNDLE_DAYS = 14;
/** Day 0 of the bundle turns and the daily picks: a Monday. */
const EPOCH = Date.UTC(2026, 11, 7);
const DAY = 86400000;

const ITEMS = [...GUNS, 'knife'];
const blankEarned = () => ({ kills: 0, headshots: 0, match: 0, win: 0 });
export const itemKey = (gun, id) => `${gun}:${id}`;

/** The skin's price in credits; 0 for a standard look. */
export function priceOf(gun, id) {
  const s = getSkin(gun, id);
  if (s.id !== id) return 0;
  const p = PRICE[s.rarity] ?? 0;
  return gun === 'knife' ? p * KNIFE_X : p;
}

/** Owned by everyone: the standard looks. */
export const isFree = (gun, id) => priceOf(gun, id) === 0;

/**
 * A bundle's skins that this build sells: [[gun, id], ...]. A bundle is on sale
 * only when every one of its skins is (a dev build also sells unfinished ones).
 */
export function bundleItems(bid, all = devBuild()) {
  const b = BUNDLES[bid];
  if (!b) return [];
  const have = b.items.filter(([gun, id]) => skinsFor(gun, all).some((s) => s.id === id));
  return all || have.length === b.items.length ? have : [];
}

/** Local day number (midnight to midnight on this device) since EPOCH. */
export function dayOf(now = Date.now()) {
  const d = new Date(now);
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH) / DAY);
}

/** ms from `now` to the next local midnight. */
export function msToMidnight(now = Date.now()) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now;
}

/** The bundle on sale now and when its turn ends: { id, endsIn } or null. */
export function featured(now = Date.now(), all = devBuild()) {
  const ids = Object.keys(BUNDLES).filter((b) => bundleItems(b, all).length);
  if (!ids.length) return null;
  const day = dayOf(now);
  const turn = Math.floor(day / BUNDLE_DAYS);
  const left = (turn + 1) * BUNDLE_DAYS - day; // whole days, today counted
  return { id: ids[((turn % ids.length) + ids.length) % ids.length], endsIn: (left - 1) * DAY + msToMidnight(now) };
}

/** A small seeded shuffle (mulberry32): the same date gives the same pick everywhere. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's daily offers: [[gun, id], ...], skins that cost something and are not in the featured bundle. */
export function dailyOffers(now = Date.now(), all = devBuild()) {
  const fb = featured(now, all);
  const inBundle = new Set(fb ? bundleItems(fb.id, all).map(([g, i]) => itemKey(g, i)) : []);
  const pool = [];
  for (const gun of ITEMS) {
    for (const s of skinsFor(gun, all)) if (priceOf(gun, s.id) > 0 && !inBundle.has(itemKey(gun, s.id))) pool.push([gun, s.id]);
  }
  const r = rng(0x5eed ^ (dayOf(now) * 2654435761));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, DAILY_SLOTS);
}

/**
 * The wallet: credits and the skins bought. Pure state with a storage behind
 * it (localStorage in the game, a stand-in in tests).
 */
export class Wallet {
  constructor(storage = null, all = devBuild()) {
    this.storage = storage;
    this.list = all; // sells unfinished skins too (a dev build's list)
    this.all = all; // owns every skin (a dev build; the dev panel's AS PLAYER turns it off)
    this.fresh = false; // made just now (no saved wallet): the caller may grant what is worn
    const d = this._load();
    this.credits = d.credits;
    this.owned = new Set(d.owned);
  }

  _load() {
    try {
      const d = JSON.parse(this.storage?.getItem(KEY) ?? 'null');
      if (d && typeof d === 'object' && Number.isFinite(d.credits)) {
        return { credits: Math.max(0, Math.floor(d.credits)), owned: Array.isArray(d.owned) ? d.owned.filter((k) => typeof k === 'string') : [] };
      }
    } catch {
      /* private mode, or junk */
    }
    this.fresh = true;
    return { credits: START_CREDITS, owned: [] };
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ credits: this.credits, owned: [...this.owned] }));
    } catch {
      /* private mode: this visit only */
    }
  }

  owns(gun, id) {
    return this.all || isFree(gun, id) || this.owned.has(itemKey(gun, id));
  }

  earn(n) {
    if (!(n > 0)) return 0;
    this.credits += Math.floor(n);
    this.save();
    return n;
  }

  /** Give a skin without paying (grandfathered skins, tests). */
  grant(gun, id) {
    if (isFree(gun, id)) return;
    this.owned.add(itemKey(gun, id));
    this.save();
  }

  /** The price of a bundle's skins not owned yet: { price, full } (full = their own prices added up). */
  bundlePrice(bid) {
    const b = BUNDLES[bid];
    let full = 0;
    for (const [gun, id] of bundleItems(bid, this.list)) if (!this.owns(gun, id)) full += priceOf(gun, id);
    return { full, price: Math.round((full * (1 - (b?.discount ?? 0))) / 10) * 10 };
  }

  /** Buy one skin: 'ok', 'owned', 'poor' or 'unknown'. */
  buy(gun, id) {
    const p = priceOf(gun, id);
    if (!p) return 'unknown';
    if (this.owns(gun, id)) return 'owned';
    if (this.credits < p) return 'poor';
    this.credits -= p;
    this.owned.add(itemKey(gun, id));
    this.save();
    return 'ok';
  }

  /** Buy what is left of a bundle: 'ok', 'owned', 'poor' or 'unknown'. */
  buyBundle(bid) {
    const items = bundleItems(bid, this.list);
    if (!items.length) return 'unknown';
    const left = items.filter(([g, i]) => !this.owns(g, i));
    if (!left.length) return 'owned';
    const { price } = this.bundlePrice(bid);
    if (this.credits < price) return 'poor';
    this.credits -= price;
    for (const [g, i] of left) this.owned.add(itemKey(g, i));
    this.save();
    return 'ok';
  }
}

/**
 * ShopSystem: owns the wallet, pays credits for play, and keeps the player in
 * skins they own (a skin worn but not owned goes back to standard).
 */
export class ShopSystem {
  static id = 'shop';
  static deps = ['player'];

  async init(ctx) {
    this.ctx = ctx;
    this.wallet = new Wallet(globalThis.localStorage ?? null);
    this.match = blankEarned(); // credits earned in the match going on / just ended (results screen)
    const s = ctx.settings;
    if (this.wallet.fresh && !this.wallet.all) {
      // skins worn before the shop existed stay theirs
      for (const [gun, id] of Object.entries(s?.weaponSkins ?? {})) this.wallet.grant(gun, id);
      if (s?.knifeSkin) this.wallet.grant('knife', s.knifeSkin);
      this.wallet.save();
    }
    this.keepOwned();
    this._offs = [
      ctx.events.on('damage:dealt', (e) => this._onDamage(e)),
      ctx.events.on('match:result', (e) => this._onResult(e)),
      ctx.events.on('match:start', () => { this.match = blankEarned(); }),
    ];
  }

  _onDamage(e) {
    if (!e?.confirmed || !e.killed) return;
    const player = this.ctx.peek('player');
    if (e.target === player || e.target?.isPlayer) return;
    const m = this.match;
    m.kills += this.wallet.earn(EARN.kill);
    if (e.headshot) m.headshots += this.wallet.earn(EARN.headshot);
  }

  _onResult(e) {
    const m = this.match;
    m.match += this.wallet.earn(EARN.match);
    if (e?.win) m.win += this.wallet.earn(EARN.win);
  }

  /** This match's credits for the results screen: { total, kills, headshots, match, win, balance }. */
  earned() {
    const m = this.match;
    return { ...m, total: m.kills + m.headshots + m.match + m.win, balance: this.wallet.credits };
  }

  /** A skin worn but not owned (an old save, an edited one) goes back to standard. */
  keepOwned() {
    const s = this.ctx.settings;
    if (!s) return;
    let changed = false;
    for (const [gun, id] of Object.entries(s.weaponSkins ?? {})) {
      if (this.wallet.owns(gun, id)) continue;
      delete s.weaponSkins[gun];
      this.ctx.peek('weapons')?.setSkin?.(gun, 'default');
      changed = true;
    }
    if (s.knifeSkin && !this.wallet.owns('knife', s.knifeSkin)) {
      s.knifeSkin = 'combat';
      this.ctx.peek('melee')?.setSkin?.('combat');
      changed = true;
    }
    if (changed) saveSettings(s);
  }

  get credits() {
    return this.wallet.credits;
  }

  owns(gun, id) {
    return this.wallet.owns(gun, id);
  }

  dispose() {
    for (const off of this._offs ?? []) off?.();
  }
}
