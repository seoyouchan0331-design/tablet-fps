import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FightLog } from '../src/stats/fightlog.js';

test('fight log: a fight from the first hit to the kill, both sides counted', () => {
  const L = new FightLog();
  L.begin({ map: 'crane', mode: 'ffa', players: [{ id: 0 }, { id: 1 }] });
  const h = (a, b, amount, killed = false) => L.hit({ a, b, wa: a ? 'knife' : 'rifle', wb: b ? 'knife' : 'rifle', amount, head: false, killed, src: a ? 'knife' : 'rifle', hpA: 100, hpB: 100, dist: 4.2, dy: 0 });
  L.shot(0, 'rifle'); L.shot(0, 'rifle');
  h(0, 1, 30);
  h(1, 0, 60);
  h(1, 0, 40, true);
  const m = L.m;
  assert.equal(m.fights.length, 1);
  const f = m.fights[0];
  assert.deepEqual([f.a, f.b, f.wa, f.wb, f.win, f.da, f.db, f.ba, f.bb, f.d], [0, 1, 'rifle', 'knife', 'b', 30, 100, 30, 100, 4.2]);
  assert.equal(m.per[0].rifle.shots, 2);
  assert.equal(m.per[1].knife.kills, 1);
  L.end(1);
  assert.equal(L.m, null);
});
