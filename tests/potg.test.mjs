import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PotgSystem } from '../src/match/potg.js';

function sys() {
  const time = { raw: 100 };
  const events = { on: () => () => {} };
  const g = new PotgSystem();
  g.init({ time, events, peek: () => null });
  return { g, time };
}

test('potg: a headshot beats a plain kill, a double beats both', () => {
  const { g, time } = sys();
  g.kill('me', 3, { me: 'me', name: 'ME' });
  assert.equal(g._pending.score, 1);
  time.raw = 110;
  g.kill(5, 3, { me: 'me', name: 'B', headshot: true });
  assert.equal(g._pending.pid, 5);
  assert.ok(Math.abs(g._pending.score - 1.3) < 1e-9);
  time.raw = 120;
  g.kill(6, 1, { me: 'me', name: 'C', weapon: 'knife' }); // 1.5
  time.raw = 121;
  g.kill(6, 2, { me: 'me', name: 'C' }); // (1.5 + 1) * 1.5
  assert.equal(g._pending.pid, 6);
  assert.equal(g._pending.kills, 2);
  assert.ok(Math.abs(g._pending.score - 3.75) < 1e-9);
});

test('potg: the streak chains kills less than 4.5 s apart', () => {
  const { g, time } = sys();
  g.kill(5, 1, { me: 0, name: 'B' });
  time.raw += 3; g.kill(5, 2, { me: 0, name: 'B' });
  time.raw += 3; g.kill(5, 3, { me: 0, name: 'B' });
  assert.equal(g._pending.kills, 3);
  assert.ok(g._pending.t1 - g._pending.t0 <= 13);
  time.raw += 10; g.kill(5, 4, { me: 0, name: 'B' }); // alone again: worth less, the triple stays
  assert.equal(g._pending.kills, 3);
});

test('potg: suicides do not count, my own id becomes "me"', () => {
  const { g } = sys();
  g.kill(2, 2, { me: 2 });
  assert.equal(g._pending, null);
  g.kill(2, 4, { me: 2, name: 'ME' });
  assert.equal(g._pending.pid, 'me');
});
