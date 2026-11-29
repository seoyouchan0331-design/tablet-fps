import test from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer } from '../src/match/interp.js';

const S = (x, yaw = 0) => ({ x, y: 0, z: 0, yaw, alive: true });

test('before the first snapshot there is nothing to show', () => {
  const b = new SnapshotBuffer();
  assert.equal(b.sample(1, {}), false);
});

test('halfway between two snapshots', () => {
  const b = new SnapshotBuffer();
  b.push(1, S(0)); b.push(2, S(10));
  const o = {};
  assert.equal(b.sample(1.5, o), true);
  assert.ok(Math.abs(o.x - 5) < 1e-9);
});

test('yaw takes the short way across +/- PI', () => {
  const b = new SnapshotBuffer();
  b.push(1, S(0, 3.1)); b.push(2, S(0, -3.1));
  const o = {};
  b.sample(1.5, o);
  assert.ok(Math.abs(Math.abs(o.yaw) - Math.PI) < 0.01, String(o.yaw));
});

test('after the last snapshot it holds the last state', () => {
  const b = new SnapshotBuffer();
  b.push(1, S(0)); b.push(2, S(10));
  const o = {};
  b.sample(5, o);
  assert.equal(o.x, 10);
});

test('drops snapshots older than 4 s (the killcam replays the last ~2.5 s)', () => {
  const b = new SnapshotBuffer();
  for (let t = 0; t <= 10; t += 0.1) b.push(t, S(t));
  assert.ok(b.length <= 42, String(b.length));
  const o = {};
  b.sample(7, o); // 3 s back is still there
  assert.ok(Math.abs(o.x - S(7).x) < 1e-6);
});

test('non-boolean fields come from the nearer snapshot', () => {
  const b = new SnapshotBuffer();
  b.push(1, { ...S(0), alive: true }); b.push(2, { ...S(1), alive: false });
  const o = {};
  b.sample(1.9, o);
  assert.equal(o.alive, false);
});

import { ClockSync } from '../src/match/interp.js';

test('ClockSync maps sender time onto the local clock even when packets arrive in bursts', () => {
  const c = new ClockSync();
  // sender sends every 1/30 s; network delivers them three at a time every 0.1 s
  const local = [];
  for (let i = 0; i < 30; i++) {
    const sendT = 100 + i / 30;
    const recvT = 5 + Math.ceil((i + 1) / 3) * 0.1 + 0.02; // burst arrival
    local.push(c.map(sendT, recvT));
  }
  // mapped times stay evenly spaced (1/30 s) once the offset has settled
  for (let i = 10; i < 30; i++) assert.ok(Math.abs(local[i] - local[i - 1] - 1 / 30) < 1e-6, `gap ${i}`);
  // and never run ahead of when the packet actually arrived
  // (the monotonic nudge may add up to a fraction of a millisecond)
  for (let i = 0; i < 30; i++) assert.ok(local[i] <= 5 + Math.ceil((i + 1) / 3) * 0.1 + 0.02 + 1e-3);
});

test('bursty arrivals through ClockSync keep every snapshot (none dropped as duplicates)', () => {
  const c = new ClockSync();
  const b = new SnapshotBuffer();
  for (let i = 0; i < 9; i++) b.push(c.map(i / 30, 1 + Math.floor(i / 3) * 0.1), S(i));
  assert.equal(b.length, 9);
});
