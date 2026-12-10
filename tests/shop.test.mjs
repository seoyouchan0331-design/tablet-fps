import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, priceOf, bundleItems, featured, dailyOffers, dayOf, START_CREDITS, PRICE, KNIFE_X, BUNDLE_DAYS } from '../src/shop/index.js';
import { BUNDLES } from '../src/weapons/skins.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m };
};

test('prices: standard looks are free, knives cost double', () => {
  assert.equal(priceOf('rifle', 'default'), 0);
  assert.equal(priceOf('knife', 'combat'), 0);
  assert.equal(priceOf('rifle', 'gilded'), PRICE.legend);
  assert.equal(priceOf('knife', 'karambit'), PRICE.epic * KNIFE_X);
  assert.equal(priceOf('rifle', 'nope'), 0);
});

test('a new wallet starts with credits and owns only standard looks', () => {
  const w = new Wallet(mem(), false);
  assert.equal(w.fresh, true);
  assert.equal(w.credits, START_CREDITS);
  assert.ok(w.owns('rifle', 'default'));
  assert.ok(!w.owns('rifle', 'gilded'));
});

test('buying: pays, owns, refuses twice and when poor, persists', () => {
  const st = mem();
  const w = new Wallet(st, false);
  assert.equal(w.buy('knife', 'karambit'), 'poor'); // 1600 > 1000
  assert.equal(w.buy('rifle', 'gilded'), 'poor');
  w.earn(500);
  assert.equal(w.buy('rifle', 'gilded'), 'ok');
  assert.equal(w.credits, START_CREDITS + 500 - PRICE.legend);
  assert.equal(w.buy('rifle', 'gilded'), 'owned');
  assert.equal(w.buy('rifle', 'default'), 'unknown');
  const again = new Wallet(st, false);
  assert.equal(again.fresh, false);
  assert.ok(again.owns('rifle', 'gilded'));
  assert.equal(again.credits, w.credits);
});

test('a dev build owns everything', () => {
  const w = new Wallet(mem(), true);
  assert.ok(w.owns('rifle', 'gilded'));
  assert.equal(w.buy('rifle', 'gilded'), 'owned');
});

test('bundles: on sale outside dev builds only once every skin is finished', () => {
  const B = BUNDLES['gilded-edge'];
  const dev = bundleItems('gilded-edge', true);
  assert.ok(dev.length >= 3);
  const live = bundleItems('gilded-edge', false);
  assert.ok(live.length === 0 || live.length === B.items.length);
});

test('bundle price: discount on what is left; buying it owns all', () => {
  const w = new Wallet(mem(), true);
  w.all = false; // a dev build's list, a player's wallet
  const items = bundleItems('gilded-edge', true);
  const full = items.reduce((a, [g, i]) => a + priceOf(g, i), 0);
  let bp = w.bundlePrice('gilded-edge');
  assert.equal(bp.full, full);
  assert.ok(bp.price < full);
  w.earn(20000);
  assert.equal(w.buy('rifle', 'gilded'), 'ok');
  bp = w.bundlePrice('gilded-edge');
  assert.equal(bp.full, full - priceOf('rifle', 'gilded'));
  const before = w.credits;
  assert.equal(w.buyBundle('gilded-edge'), 'ok');
  assert.equal(w.credits, before - bp.price);
  for (const [g, i] of items) assert.ok(w.owns(g, i));
  assert.equal(w.buyBundle('gilded-edge'), 'owned');
});

test('rotation: the same date gives the same picks; bundle turn ends within BUNDLE_DAYS', () => {
  const t = Date.UTC(2026, 11, 15, 12);
  assert.deepEqual(dailyOffers(t, true), dailyOffers(t + 3600000, true));
  const f = featured(t, true);
  assert.ok(f && BUNDLES[f.id]);
  assert.ok(f.endsIn > 0 && f.endsIn <= BUNDLE_DAYS * 86400000);
  assert.equal(dayOf(t) + 1, dayOf(t + 86400000));
  // daily offers never repeat the featured bundle's skins
  const inB = new Set(bundleItems(f.id, true).map(([g, i]) => `${g}:${i}`));
  for (const [g, i] of dailyOffers(t, true)) assert.ok(!inB.has(`${g}:${i}`) && priceOf(g, i) > 0);
});

test('junk in storage gives a fresh wallet', () => {
  const st = mem();
  st.setItem('tfps.wallet', '{bad');
  const w = new Wallet(st, false);
  assert.equal(w.fresh, true);
  assert.equal(w.credits, START_CREDITS);
});
