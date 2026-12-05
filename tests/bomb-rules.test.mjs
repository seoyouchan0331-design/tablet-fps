import test from 'node:test';
import assert from 'node:assert/strict';
import { Demolition, bombSites, BOMB } from '../src/party/bomb.js';
import { MAPS } from '../src/arena/layout.js';
import { buildNav, spawnPoints, findPath } from '../src/party/bots.js';

const SITES = [{ x: -20, y: 0, z: 10 }, { x: -20, y: 0, z: -10 }];
const roster = [{ id: 0, team: 0 }, { id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }];
const make = (o = {}) => new Demolition({ rounds: 3, sites: SITES, rng: () => 0, ...o });
/** Run the clock to the live part of the next round. */
const toLive = (g, w) => {
  const evs = [];
  for (let i = 0; i < 400 && g.state !== 'live'; i++) evs.push(...g.tick(0.1, w));
  return evs;
};
const types = (evs) => evs.map((e) => e.type);

test('bomb: countdown, a round with everyone respawned, the bomb handed to an attacker, then live', () => {
  const g = make();
  assert.deepEqual(types(g.start(roster)), ['countdown']);
  const evs = toLive(g);
  const t = types(evs);
  assert.equal(t[0], 'round');
  assert.equal(t.filter((x) => x === 'respawn').length, 4, 'everyone spawns');
  const b = evs.find((e) => e.type === 'bomb');
  assert.equal(b.state, 'carried');
  assert.equal(g.players.get(b.carrier).team, g.attack, 'an attacker carries it');
  assert.ok(t.includes('live'));
  assert.equal(g.timeLeft > BOMB.roundTime - 1, true);
});

test('bomb: no respawns; a team wiped out before a plant loses the round', () => {
  const g = make();
  g.start(roster);
  toLive(g);
  g.kill(2, 0, { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 50; i++) g.tick(0.1);
  assert.equal(g.players.get(0).alive, false, 'stays dead');
  const evs = g.kill(3, 1, { x: 1, y: 0, z: 0 });
  const end = evs.find((e) => e.type === 'rend');
  assert.equal(end.winner, 1 - g.attack);
  assert.equal(end.reason, 'eliminated');
  assert.equal(g.canHit(2, 3), false, 'no fighting between rounds');
});

test('bomb: the carrier dies, the bomb drops there, another attacker picks it up', () => {
  const g = make();
  g.start(roster);
  toLive(g);
  const c = g.bomb.carrier;
  const other = c === 0 ? 1 : 0;
  const evs = g.kill(2, c, { x: 5, y: 0, z: 5 });
  const drop = evs.find((e) => e.type === 'bomb');
  assert.equal(drop.state, 'dropped');
  assert.deepEqual(drop.pos, { x: 5, y: 0, z: 5 });
  // a defender walking over it does nothing
  g.tick(0.1, { where: (id) => (id === 2 ? { x: 5, y: 0, z: 5 } : { x: 50, y: 0, z: 50 }) });
  assert.equal(g.bomb.state, 'dropped');
  const pick = g.tick(0.1, { where: (id) => (id === other ? { x: 5.5, y: 0, z: 5 } : { x: 50, y: 0, z: 50 }) });
  assert.equal(pick.find((e) => e.type === 'bomb').carrier, other);
});

test('bomb: plant needs the carrier in a site holding use; then defuse or detonation decides', () => {
  const g = make();
  g.start(roster);
  toLive(g);
  const c = g.bomb.carrier;
  const pos = { [c]: { x: 0, y: 0, z: 0 } };
  const where = (id) => pos[id] ?? { x: 60, y: 0, z: 60 };
  // holding use outside a site: nothing
  assert.equal(types(g.tick(0.1, { where, using: [c] })).includes('act'), false);
  pos[c] = { x: -19, y: 0, z: 9 }; // inside site A
  const start = g.tick(0.1, { where, using: [c] });
  assert.equal(start.find((e) => e.type === 'act').kind, 'plant');
  // letting go cancels
  assert.equal(g.tick(0.1, { where, using: [] }).find((e) => e.type === 'act').id, null);
  let planted = null;
  for (let i = 0; i < 60 && !planted; i++) planted = g.tick(0.1, { where, using: [c] }).find((e) => e.type === 'bomb');
  assert.equal(planted.state, 'planted');
  assert.equal(planted.site, 'A');
  assert.ok(Math.abs(g.timeLeft - BOMB.fuse) < 0.2, 'the clock is the fuse now');
  // the attackers all die: the round goes on (it must be defused)
  for (const id of [0, 1]) g.kill(2, id, pos[id] ?? { x: 0, y: 0, z: 0 });
  assert.equal(g.state, 'live');
  // a defender defuses
  pos[3] = { x: -19.5, y: 0, z: 9 };
  let end = null;
  for (let i = 0; i < 90 && !end; i++) end = g.tick(0.1, { where, using: [3] }).find((e) => e.type === 'rend');
  assert.equal(end.reason, 'defused');
  assert.equal(end.winner, 1 - g.attack);
});

test('bomb: a planted bomb nobody defuses goes off for the attackers', () => {
  const g = make({ fuse: 3 });
  g.start(roster);
  toLive(g);
  const c = g.bomb.carrier;
  const where = (id) => (id === c ? { x: -20, y: 0, z: -10 } : { x: 60, y: 0, z: 60 });
  for (let i = 0; i < 60 && g.bomb.state !== 'planted'; i++) g.tick(0.1, { where, using: [c] });
  assert.equal(g.bomb.site, 'B');
  let end = null;
  for (let i = 0; i < 60 && !end; i++) end = g.tick(0.1, { where }).find((e) => e.type === 'rend');
  assert.equal(end.reason, 'detonated');
  assert.equal(end.winner, g.attack);
  assert.ok(end.pos, 'where it blew');
});

test('bomb: time runs out without a plant: the defenders win', () => {
  const g = make({ roundTime: 2 });
  g.start(roster);
  toLive(g);
  let end = null;
  for (let i = 0; i < 40 && !end; i++) end = g.tick(0.1).find((e) => e.type === 'rend');
  assert.equal(end.reason, 'time');
  assert.equal(end.winner, 1 - g.attack);
});

test('bomb: sides swap at the half, first to the round limit wins the match', () => {
  const g = make({ roundTime: 1, prep: 0.2, post: 0.2 });
  g.start(roster);
  const attacks = [];
  let end = null;
  for (let i = 0; i < 2000 && !end; i++) {
    for (const e of g.tick(0.1)) {
      if (e.type === 'round') attacks.push(e.attack);
      if (e.type === 'end') end = e;
    }
  }
  // the clock always runs out: defenders win every round
  assert.deepEqual(attacks.slice(0, 4), [0, 0, 1, 1], 'swap after rounds - 1');
  assert.ok(end, 'a winner');
  assert.equal(Math.max(...end.teams), 3);
});

test('bomb: a player who joins mid-round sits it out; the carrier leaving passes the bomb on', () => {
  const g = make();
  g.start(roster);
  toLive(g);
  g.add(9, 0);
  assert.equal(g.players.get(9).alive, false);
  const c = g.bomb.carrier;
  const evs = g.remove(c);
  const b = evs.find((e) => e.type === 'bomb');
  assert.ok(b && b.carrier !== c && g.players.get(b.carrier).team === g.attack);
});

test('bomb: every map has two sites (three where it names them) on the defending half, apart, on the walk graph', () => {
  for (const [id, M] of Object.entries(MAPS)) {
    if (M.layout.killY != null && !M.layout.sites) continue; // void maps get hand-placed sites if any
    const g = buildNav(M.layout);
    const pts = spawnPoints(g);
    if (pts.length < 8) continue;
    const s = bombSites(M.layout, pts);
    assert.equal(s.length, M.layout.sites ? Math.min(3, M.layout.sites.length) : 2, id);
    assert.ok(Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z) >= 10, `${id}: sites ${JSON.stringify(s)} too close`);
    const sp = M.layout.spawns[0];
    for (const x of s) {
      if (!M.layout.asym) assert.ok(x.x * sp.x + x.z * sp.z < 0, `${id}: site ${x.label} on the attackers' half`);
      assert.ok(findPath(g, { x: sp.x, y: sp.y ?? 0, z: sp.z }, x), `${id}: site ${x.label} unreachable`);
    }
  }
});
