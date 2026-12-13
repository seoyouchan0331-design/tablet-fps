import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSkins, getSkin, registerSkin, skinsFor, slotLook, slotOf, ACCENT } from '../src/weapons/skins.js';
import { LOWPOLY_PALETTE } from '../src/weapons/materials.js';

test('skins: every gun starts with its default, the knife with its looks', () => {
  for (const g of ['pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'lmg']) assert.equal(skinsFor(g)[0].id, 'default');
  assert.deepEqual(skinsFor('knife').map((s) => s.id), ['combat', 'karambit', 'butterfly', 'gilded']);
});

test('skins: the default look is the low-poly palette', () => {
  for (const key of ['lp_body', 'lp_metal', 'lp_dark', 'lp_grip']) {
    const [c, r, m] = slotLook('rifle', 'default', slotOf(key));
    assert.deepEqual([c, r, m], LOWPOLY_PALETTE[key]);
  }
  assert.equal(slotLook('smg', 'default', 'accent')[0], ACCENT.smg);
  assert.deepEqual(LOWPOLY_PALETTE.lp_accent_smg[0], ACCENT.smg);
});

test('skins: a registered skin recolours only the slots it names; unknown ids fall back', () => {
  assert.ok(registerSkin('rifle', { id: 'unit-test', label: 'UNIT', parts: { accent: { color: 0x123456, glow: 1 } } }));
  assert.equal(slotLook('rifle', 'unit-test', 'accent')[0], 0x123456);
  assert.equal(slotLook('rifle', 'unit-test', 'accent')[3], 1);
  assert.deepEqual(slotLook('rifle', 'unit-test', 'body'), slotLook('rifle', 'default', 'body'));
  assert.equal(getSkin('rifle', 'nope').id, 'default');
  assert.equal(registerSkin('rifle', { id: 'default', label: 'x' }), false);
  assert.equal(registerSkin('laser', { id: 'x', label: 'x' }), false);
});

test('skins: cleanSkins keeps known guns and well-formed ids only', () => {
  assert.deepEqual(cleanSkins({ rifle: 'neon', knife: 'karambit', laser: 'x', smg: 'BAD ID', pistol: 5 }), { rifle: 'neon', knife: 'karambit' });
  assert.deepEqual(cleanSkins(null), {});
});

test('skins still in the works are listed only in a dev build', () => {
  registerSkin('smg', { id: 'wip', label: 'WIP', dev: true });
  assert.ok(!skinsFor('smg', false).some((s) => s.id === 'wip'));
  assert.ok(skinsFor('smg', true).some((s) => s.id === 'wip'));
  assert.equal(getSkin('smg', 'wip').id, 'wip'); // a dev player's pick still shows for everyone
});

test('GILDED EDGE is out: all four of its skins listed outside dev builds', () => {
  for (const g of ['rifle', 'shotgun', 'sniper', 'knife']) assert.ok(skinsFor(g, false).some((s) => s.id === 'gilded'), g);
});
