import test from 'node:test';
import assert from 'node:assert/strict';
import { Loadout } from '../src/weapons/loadout.js';

test('default loadout is rifle + pistol', () => {
  assert.deepEqual(new Loadout().ids(), ['rifle', 'pistol']);
});

test('smg primary', () => {
  assert.deepEqual(new Loadout('smg').ids(), ['smg', 'pistol']);
});

test('invalid primary throws', () => {
  assert.throws(() => new Loadout('pistol'));
  assert.throws(() => new Loadout('bazooka'));
});

test('other() swaps between the two chosen weapons only', () => {
  const l = new Loadout('smg');
  assert.equal(l.other('smg'), 'pistol');
  assert.equal(l.other('pistol'), 'smg');
  assert.equal(l.other('rifle'), 'smg', 'a weapon outside the loadout swaps to the primary');
});

test('PRIMARIES lists the four choices', () => {
  assert.deepEqual(Loadout.PRIMARIES, ['rifle', 'smg', 'shotgun', 'sniper', 'prey', 'lmg', 'kick', 'rail', 'beam', 'star', 'twin', 'fist', 'bow', 'rocket', 'maul', 'blade']);
});

test('shotgun and sniper primaries', () => {
  assert.deepEqual(new Loadout('shotgun').ids(), ['shotgun', 'pistol']);
  assert.deepEqual(new Loadout('sniper').ids(), ['sniper', 'pistol']);
});
