/**
 * SEOUL — an original 3-site bomb map: a hanok hill over a modern road.
 * 144 x 100 m. Stage 1: the grey box (ground, heights, walls, stairs only),
 * built straight from the hand-drawn path plan below, on a 2 m grid.
 *
 * World: x east, z south. South = the big road (attackers), north = the hill
 * (defenders). One storey = 3.2 m.
 *   -3.2  the subway passage (C short)
 *    0    the road, mid, the B plaza, the C street
 *   +3.2  the hilltop (CT spawn and its walkway), the A courtyard, the B gate
 *         gallery (B heaven), the overpass across C (C heaven)
 *   +6.4  the A main hall's maru (A heaven)
 *
 *   A  hanok courtyard  x -70..-42, z -38..-14  (A long, A short)
 *   B  palace gate      x -22..14,  z -34..-14  (B main, B short)
 *   C  modern street    x 38..70,   z -30..-6   (C main via the lobby, C short = subway)
 *
 * Every rectangle sits on even metres, so the walk graph (1 m, x.5 centres)
 * sees every passage whole.
 */
import { prop } from './shapes.js';

const W = 144, D = 100, HX = W / 2, HZ = D / 2;
const FH = 3.2;
const BASE = -4.4; // the bottom of every fill (under the subway floor)
const LV = { g: 0, u: FH, h: 2 * FH, l: -FH, a: 0, y: FH, m: 2 * FH, b: FH, c: 0, r: 0 };
// a: ground under a deck (the gate's arches); c: the C street (asphalt); y: the A yard (earth), m: the A hall's maru, b: the gate's stone base

// grey-box palette: one colour per level so heights read at a glance
const COL = { g: 0xc9c4ba, u: 0xb7c6d6, h: 0x8faac6, l: 0xc9b493, a: 0xc9c4ba, y: 0xc9a978, m: 0xb9b2a4, b: 0xd2c8b4, c: 0x74777d, r: 0x74777d };
const WALLC = [0x8b8f96, 0x979ba2, 0x83878e];
const FORT_STONE = 0x8f8a80;
const STAIR_STONE = [0xc9bea8, 0xb9ae98], STAIR_CONCRETE = [0xb6b8b9, 0xa5a8aa];
const POND = 0x7fb8c9, RAIL = 0x6d737b, DECK = 0x9fb3c6;

// ---- the plan (the path map v5): walkable rectangles [x0, x1, z0, z1, level]; later ones win
const WALK = [
  [-14, 14, 40, 50, 'g'], // T spawn
  [10, 40, -50, -40, 'u'], // CT spawn, on the hill
  [-70, 54, 32, 40, 'r'], // the big road
  [-6, 4, 16, 32, 'g'], // the market lane, T -> mid
  [-22, 22, -6, 16, 'g'], // mid
  // A
  [-70, -42, -38, -14, 'y'], // A site, the hanok courtyard
  [-42, -36, -20, -14, 'y'], // the landing at the top of A short, opening west into the courtyard
  [-70, -56, -44, -38, 'm'], // A heaven, the maru
  [-70, -61, -6, 32, 'g'], // A long
  [-36, -22, -2, 4, 'g'], [-42, -36, -8, 4, 'g'], // A link, A short
  // B
  [-22, 14, -34, -14, 'g'], // B site, the palace gate plaza
  [-16, 8, -40, -34, 'b'], [-4, 4, -42, -40, 'u'], // B heaven, the gate gallery, its way in from the hill
  [-6, 4, -14, -6, 'g'], // B main
  [-30, -24, -26, -2, 'g'], [-24, -22, -26, -20, 'g'], // B short
  // C
  [38, 70, -30, -6, 'c'], // C site, the street
  [52, 57, -42, -30, 'u'], // the overpass's landing on the hill (it bridges the site from here)
  [46, 54, 20, 32, 'g'], [46, 66, 12, 20, 'g'], [60, 66, -6, 12, 'g'], // C main via the lobby
  [22, 44, 2, 8, 'l'], // C short, the subway passage
  // the hilltop walkway (CT rotations) and CT mid
  [-52, 10, -48, -42, 'u'], [-52, -44, -42, -38, 'u'], [40, 57, -48, -42, 'u'],
  [16, 22, -34, -6, 'g'],
];
// stairs [x0, x1, z0, z1, rising toward, from, to]
const STAIRS = [
  [-58, -52, -44, -38, '-x', 'u', 'h'], // up to the maru
  [-70, -61, -14, -6, '-z', 'g', 'u'], // A long into the courtyard
  [-42, -36, -14, -8, '-z', 'g', 'u'], // A short into the courtyard
  [8, 14, -40, -34, '-z', 'g', 'u'], // the plaza up to the hill
  [16, 22, -40, -34, '-z', 'g', 'u'], // CT mid up to the hill
  [47, 52, -14, -8, '+x', 'g', 'u'], // from the street onto the overpass
  [16, 22, 2, 8, '-x', 'l', 'g'], // the subway, mid end
  [38, 44, -6, 2, '-z', 'l', 'g'], // the subway exit inside C
];
const OVERPASS = [52, 57, -30, -6]; // the deck over the C street (players walk under it too)
const PONDS = [[-12, -3, 2, 9], [5, 14, -5, 0]];

const slab = (x0, x1, z0, z1, y0, y1, extra = {}) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });
// a sculpted prop from the prop sheet (tools/blender/seoulkit.py), drawn only: the
// box beside it, hidden, stays the collider, so cover and the walk graph are unchanged
const look = (name, x, z, c, y0 = 0, ry = 0) => ({ ...prop(name, x, z, ry, y0, { deco: true }), c, noEdge: true });
const HID = { hidden: true, noEdge: true };

// ---- the grid (1 m cells): a level code per walkable cell, 'S' for stairs, '' for walls
const NX = W, NZ = D;
const cell = new Array(NX * NZ).fill('');
const paint = ([x0, x1, z0, z1], v) => {
  for (let k = z0 + HZ; k < z1 + HZ; k++) for (let i = x0 + HX; i < x1 + HX; i++) cell[k * NX + i] = v;
};
for (const r of WALK) paint(r, r[4]);
for (const s of STAIRS) paint(s, 'S');
paint(OVERPASS, 'c'); // the street runs on under the deck
// B hell: three arches cut into the gate's stone base, under the gallery (B heaven)
const ARCHES = [[-13, -9, -37, -34], [-6, 2, -38, -34], [3, 7, -37, -34]];
for (const r of ARCHES) paint(r, 'a');
const at = (i, k) => (i < 0 || k < 0 || i >= NX || k >= NZ ? '' : cell[k * NX + i]);
const levelOf = (v) => (v === 'S' ? null : LV[v]);

/** Greedy rectangles over the cells where key(i, k) is not null; one rectangle per run of equal keys. */
function rects(key) {
  const out = [];
  const used = new Uint8Array(NX * NZ);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    const v = key(i, k);
    if (v == null || used[k * NX + i]) continue;
    const free = (a, b) => !used[b * NX + a] && key(a, b) === v;
    let i1 = i;
    while (i1 < NX && free(i1, k)) i1++;
    let k1 = k + 1;
    for (; k1 < NZ; k1++) {
      let ok = true;
      for (let a = i; a < i1 && ok; a++) ok = free(a, k1);
      if (!ok) break;
    }
    for (let b = k; b < k1; b++) for (let a = i; a < i1; a++) used[b * NX + a] = 1;
    out.push({ x0: i - HX, x1: i1 - HX, z0: k - HZ, z1: k1 - HZ, v });
  }
  return out;
}

// ---- ground: a solid floor block at each level
const GROUND = rects((i, k) => {
  const v = at(i, k);
  return v && v !== 'S' ? v : null;
}).flatMap((r) => {
  const y = LV[r.v];
  // one solid floor block down to the base (a floor, so spawn checks read it as open ground)
  return [slab(r.x0, r.x1, r.z0, r.z1, BASE, y, { floor: true, noEdge: true, c: COL[r.v], hidden: r.v === 'b' || r.v === 'm' })];
});

// ---- walls: every cell that is not walkable, a storey and a half over the highest ground near it
function wallTop(i, k) {
  let m = 0;
  for (let b = k - 3; b <= k + 3; b++) for (let a = i - 3; a <= i + 3; a++) {
    const v = at(a, b);
    if (v && v !== 'S') m = Math.max(m, LV[v]);
  }
  return +(m + 4.8).toFixed(1);
}
// the facade kit, as colour bands: a stone (or concrete) base to knee height
// over the lowest ground beside the wall, the wall body, and a tiled (or concrete) cap.
// Hanok plaster on the hill and in the old town; concrete and tile by the roads and in C.
function wallLow(i, k) {
  let m = Infinity;
  for (let b = k - 3; b <= k + 3; b++) for (let a = i - 3; a <= i + 3; a++) {
    const v = at(a, b);
    if (v && v !== 'S') m = Math.min(m, LV[v]);
  }
  return m === Infinity ? 0 : m;
}
const modern = (x, z) => z > 28 || x > 36 || (x > 22 && z > -8 && z < 14);
const KIT = {
  hanok: { base: 0x9a968c, body: [0xe6dcc6, 0xe2d6bd, 0xd9d2c4], cap: 0x4b4e56 },
  modern: { base: 0x8d8f91, body: [0xb9bbbd, 0xa7adb5, 0xc9c2b4, 0xd4c9a8], cap: 0xd2d0cc },
};
// ---- the wall blocks are building lots. Hanok houses on the hill and in the old town
// (plaster walls, a timber frame toward the paths, a tiled roof: tools/blender/seoulvillage.py
// draws the roofs and frames from SEOUL_LOTS), thin runs are garden walls with a tiled cap.
// Under the eaves of the gate and the hall the wall is drawn lower; its collider keeps the
// full height, so nothing new can be climbed.
const EAVES = [
  { r: [-18.6, 10.6, -41.9, -32.4], cap: 7.3 }, // the gate's lower roof
  { r: [-71.2, -56.8, -45.2, -36.8], cap: 8.9 }, // the hall's roof
];
const capOf = (x, z) => EAVES.find((e) => x > e.r[0] && x < e.r[1] && z > e.r[2] && z < e.r[3])?.cap ?? '';
const LOT_RECTS = rects((i, k) => (at(i, k) ? null : `${wallTop(i, k)}|${modern(i - HX + 0.5, k - HZ + 0.5) ? 'modern' : 'hanok'}|${capOf(i - HX + 0.5, k - HZ + 0.5)}`));
/** Cut a long block into lots about `max` metres long (whole metres, so cells stay whole). */
function splitLot(r, max) {
  const cut = (a0, a1) => {
    const n = Math.max(1, Math.round((a1 - a0) / max));
    return Array.from({ length: n }, (_, j) => [a0 + Math.round(((a1 - a0) * j) / n), a0 + Math.round(((a1 - a0) * (j + 1)) / n)]);
  };
  return cut(r.x0, r.x1).flatMap(([x0, x1]) => cut(r.z0, r.z1).map(([z0, z1]) => ({ ...r, x0, x1, z0, z1 })));
}
/** The runs of walkable ground along each side of a lot: [u0, u1, level] in metres along that side. */
function sideRuns(r) {
  const out = {};
  const sides = { n: [r.x0, r.x1, (u) => [u, r.z0 - 1]], s: [r.x0, r.x1, (u) => [u, r.z1]], w: [r.z0, r.z1, (u) => [r.x0 - 1, u]], e: [r.z0, r.z1, (u) => [r.x1, u]] };
  for (const [side, [u0, u1, cellAt]] of Object.entries(sides)) {
    const runs = [];
    for (let u = u0; u < u1; u++) {
      const [x, z] = cellAt(u);
      const v = at(x + HX, z + HZ);
      const lv = v ? (v === 'S' ? null : LV[v]) : undefined;
      if (lv === undefined) continue;
      const last = runs[runs.length - 1];
      if (last && last[1] === u && last[2] === lv) last[1] = u + 1;
      else runs.push([u, u + 1, lv]);
    }
    out[side] = runs;
  }
  return out;
}
/**
 * What each hanok lot becomes (the empty-space plan; tools/blender/seoulvillage.py builds it):
 *   court   houses along the paths round a yard (the A long block)
 *   garden  an inner lot of that block: a walled yard, trees, a well, sauce jars
 *   pond    the lotus pond garden between A and B
 *   haengak the palace corridor east of B, a pine garden behind it
 *   shop    the hanok shops either side of the market lane
 *   cafe    the hanok cafe where the old town meets the street
 *   fort    the fortress wall on the map's west and north edges
 * Every other lot stays a house or a garden wall. A role changes only what is drawn: the
 * collider is the lot's whole block, as before.
 */
function roleOf(l) {
  const short = Math.min(l.x1 - l.x0, l.z1 - l.z0);
  const path = Object.values(l.sides).some((runs) => runs.length > 0);
  if (l.type === 'wall') return l.x0 <= -HX || l.z0 <= -HZ ? 'fort' : 'wall';
  if (l.type !== 'house') return l.type;
  if (l.x0 >= -61 && l.x1 <= -22 && l.z0 >= -11 && l.z1 <= 28 && short >= 8) return path ? 'court' : 'garden';
  if ((l.x0 === -39 && l.x1 === -29 && l.z0 === -39) || (l.x0 === -39 && l.x1 === -30 && l.z0 === -34)) return 'pond';
  if (l.x0 === 22 && l.x1 === 36 && l.z0 >= -37 && l.z1 <= -8) return 'haengak';
  if (l.z0 === 16 && l.z1 === 28 && l.x1 <= 22) return 'shop';
  if (l.x0 === 22 && l.z0 === 14) return 'cafe';
  return 'house';
}
const YARD_ROLES = ['court', 'garden', 'pond', 'haengak', 'shop'];
/**
 * What each modern lot becomes (the empty-space plan; tools/blender/seoulstreet.py builds it),
 * and how tall it is drawn (h, storeys of FH plus a parapet):
 *   south road (z 40..50): a mixed-use block, convenience stores, brick shops, grey offices
 *   the low shop row facing the road (z 28..32): one storey, awnings
 *   C: the glass office with a billboard, the station buildings, a brick building, a lobby block
 *   the CT side by the overpass: low blocks, dressed only (their tops stay as they were)
 *   the east edge: apartments, a stone tower in the corner, the skyline rising east
 * The collider is the lot's block, raised to h: nothing new can be reached (every raised lot
 * was already out of reach), and shots stop at the walls that are drawn.
 */
const STREET_ROLES = ['mixed', 'conv', 'brick', 'office', 'row', 'end', 'tower', 'apt', 'glass', 'station', 'lobby', 'low'];
const storeys = (n) => +(n * FH + 0.6).toFixed(2);
function streetRole(l) {
  const { x0, x1, z0, z1 } = l;
  if (x0 === 36 && x1 === 38) return ['plain', l.top]; // the convenience store's wall on C (street())
  if (z0 === 40) {
    const S = { [-70]: ['mixed', 3], [-56]: ['conv', 3], [-42]: ['brick', 3], [-28]: ['office', 4], 14: ['brick', 3], 27: ['conv', 3], 41: ['office', 4] };
    const [role, n] = S[x0];
    return [role, storeys(n)];
  }
  if (z0 === 28 && z1 === 32) return ['row', l.top];
  if (x0 === -72) return ['end', storeys(3)];
  if (x0 === 60 && z0 === -50) return ['tower', storeys(7)];
  if (x0 === 70) return ['apt', storeys(6)];
  if (x0 === 54 || (x0 === 66 && z0 >= 22)) return ['apt', storeys(5)];
  if (x0 === 66) return ['apt', storeys(4)];
  if (x0 === 44 && z0 === -6) return ['glass', storeys(2) + 1.2];
  if (z0 === 8 && z1 === 14) return ['station', l.top];
  if (x0 === 22 && z0 === -8) return ['brick', storeys(2)];
  if ((x0 === 36 || x0 === 44) && z1 === 32) return ['lobby', storeys(2) + 1.2];
  return ['low', l.top];
}
const LOTS = LOT_RECTS.flatMap((r) => {
  const [top, kind, cap] = r.v.split('|');
  return splitLot(r, kind === 'hanok' ? 10 : 14).map((q) => {
    let low = Infinity;
    for (let k = q.z0 + HZ; k < q.z1 + HZ; k++) for (let i = q.x0 + HX; i < q.x1 + HX; i++) low = Math.min(low, wallLow(i, k));
    const short = Math.min(q.x1 - q.x0, q.z1 - q.z0);
    const type = cap !== '' ? 'capped' : kind === 'modern' ? 'block' : short <= 2 ? 'wall' : 'house';
    const rise = type === 'house' ? +Math.min(0.45 * short, 3.0).toFixed(2) : type === 'wall' ? 0.45 : 0;
    const lot = { x0: q.x0, x1: q.x1, z0: q.z0, z1: q.z1, top: +top, low, kind, type, cap: cap === '' ? null : +cap, rise, sides: sideRuns(q) };
    lot.base = Math.min(low + 1.0, lot.top - 1.4); // the stone plinth's top: yards and floors stand on it
    lot.role = roleOf(lot);
    lot.h = lot.top;
    if (lot.role === 'block') [lot.role, lot.h] = streetRole(lot);
    return lot;
  });
});
const WALLS = LOTS.flatMap((r, j) => {
  const T = r.top, L = r.base, K = KIT[r.kind];
  const body = K.body[j % K.body.length];
  if (YARD_ROLES.includes(r.role)) {
    // the model draws everything over the plinth (wings, yard, walls, trees); the collider is the old block
    return [
      slab(r.x0, r.x1, r.z0, r.z1, BASE, L, { c: K.base, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, L, T + Math.max(0.35, r.rise * 0.5), HID),
    ];
  }
  if (STREET_ROLES.includes(r.role)) {
    // drawn by the street model from the lot's lowest ground up; the collider reaches its top
    return [slab(r.x0, r.x1, r.z0, r.z1, BASE, Math.max(T, r.h), HID)];
  }
  if (r.role === 'fort') {
    // stone, crenellated by the model; the collider reaches the merlons' tops
    return [
      slab(r.x0, r.x1, r.z0, r.z1, BASE, L, { c: K.base, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, L, T, { c: FORT_STONE, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, T, T + 0.75, HID),
    ];
  }
  if (r.type === 'capped') {
    const C = r.cap;
    return [
      slab(r.x0, r.x1, r.z0, r.z1, BASE, L, { c: K.base, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, L, C - 0.4, { c: body, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, C - 0.4, C, { c: K.cap, noEdge: true }),
      ...(T > C ? [slab(r.x0, r.x1, r.z0, r.z1, C, T, HID)] : []),
    ];
  }
  if (r.type === 'house' || r.type === 'wall') {
    // the roof (drawn by the village model) sits on the wall top; its collider covers the lot
    return [
      slab(r.x0, r.x1, r.z0, r.z1, BASE, L, { c: K.base, noEdge: true }),
      // the body stops under the eaves; a dark band on top reads as the eaves' shadow and
      // fills the valley where two roofs meet (the wall's top never shows white between them)
      slab(r.x0, r.x1, r.z0, r.z1, L, T - 0.45, { c: body, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, T - 0.45, T - 0.3, { c: 0x3a3532, noEdge: true }),
      slab(r.x0, r.x1, r.z0, r.z1, T - 0.3, T + Math.max(0.35, r.rise * 0.5), HID),
    ];
  }
  return [
    slab(r.x0, r.x1, r.z0, r.z1, BASE, L, { c: K.base, noEdge: true }),
    slab(r.x0, r.x1, r.z0, r.z1, L, T - 0.4, { c: body, noEdge: true }),
    slab(r.x0, r.x1, r.z0, r.z1, T - 0.4, T, { c: K.cap, noEdge: true }),
  ];
});

// ---- stairs: drawn steps over a hidden ramp
function stair([x0, x1, z0, z1, dir, from, to]) {
  const y0 = LV[from], rise = LV[to] - y0;
  const run = dir[1] === 'x' ? x1 - x0 : z1 - z0;
  const n = Math.round(rise / 0.2);
  const out = [{ ...slab(x0, x1, z0, z1, y0, y0 + rise), ramp: dir, hidden: true }];
  // dressed stone on the hill, concrete by the roads; the steps alternate two tones
  const tone = modern((x0 + x1) / 2, (z0 + z1) / 2) ? STAIR_CONCRETE : STAIR_STONE;
  // the fill under the flight (down to the lower level's base)
  out.push(slab(x0, x1, z0, z1, BASE, y0, { floor: true, c: tone[1], noEdge: true }));
  for (let s = 0; s < n; s++) {
    const f = (s / n) * run, top = y0 + ((s + 1) / n) * rise;
    const r = dir === '+x' ? [x0 + f, x1] : dir === '-x' ? [x0, x1 - f] : null;
    const q = dir === '+z' ? [z0 + f, z1] : dir === '-z' ? [z0, z1 - f] : null;
    out.push(slab(r ? r[0] : x0, r ? r[1] : x1, q ? q[0] : z0, q ? q[1] : z1, y0, top, { deco: true, c: tone[s % 2], noEdge: true }));
  }
  return out;
}
const STAIRWAYS = STAIRS.flatMap(stair);

// ---- parapets: a 1 m wall wherever walkable ground drops a storey or more beside it
// (vaultable: the drops are meant to be taken, never walked off by accident)
// the gate model draws its own balustrade along the base's front
// (and the hall's model its railing along the maru's front)
const onGate = (x0, x1, z, y) => (y === FH && x0 >= -16.01 && x1 <= 8.01 && Math.abs(z + 34.15) < 0.2)
  || (y === 2 * FH && x0 >= -70.01 && x1 <= -57.99 && Math.abs(z + 38.15) < 0.2);
function parapets() {
  const out = [];
  const lv = (i, k) => { const v = at(i, k); return v && v !== 'S' && v !== 'a' ? LV[v] : null; };
  for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const along = di === 0; // the edge runs along x
    const runs = new Map();
    for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
      const a = lv(i, k), b = lv(i + di, k + dk);
      if (a == null || b == null || a - b < 1) continue;
      const key = `${along ? k : i}|${a}`;
      if (!runs.has(key)) runs.set(key, []);
      runs.get(key).push(along ? i : k);
    }
    for (const [key, list] of runs) {
      const [line, y] = key.split('|').map(Number);
      list.sort((p, q) => p - q);
      for (let s = 0; s < list.length; ) {
        let e = s;
        while (e + 1 < list.length && list[e + 1] === list[e] + 1) e++;
        const u0 = list[s], u1 = list[e] + 1;
        if (along) {
          const z = line - HZ + (dk > 0 ? 1 : 0) - dk * 0.15;
          out.push(slab(u0 - HX, u1 - HX, z - 0.15, z + 0.15, y, y + 1.0, { c: RAIL, noEdge: true, hidden: onGate(u0 - HX, u1 - HX, z, y) }));
        } else {
          const x = line - HX + (di > 0 ? 1 : 0) - di * 0.15;
          out.push(slab(x - 0.15, x + 0.15, u0 - HZ, u1 - HZ, y, y + 1.0, { c: RAIL, noEdge: true }));
        }
        s = e + 1;
      }
    }
  }
  return out;
}

// ---- the overpass: a deck over the C street on two piers, rails along both sides
const [ox0, ox1, oz0, oz1] = OVERPASS;
const OVER = [
  slab(ox0, ox1, oz0, oz1, FH - 0.4, FH, { floor: true, noEdge: true, c: DECK }),
  slab(ox0, ox0 + 1, -21, -19, 0, FH - 0.4, { c: WALLC[0], noEdge: true }), slab(ox1 - 1, ox1, -21, -19, 0, FH - 0.4, { c: WALLC[0], noEdge: true }),
  // rails, open where the street stair lands (x 52, z -14..-8)
  slab(ox0, ox0 + 0.3, oz0, -14, FH, FH + 1.0, { c: RAIL, noEdge: true }), slab(ox0, ox0 + 0.3, -8, oz1, FH, FH + 1.0, { c: RAIL, noEdge: true }),
  slab(ox1 - 0.3, ox1, oz0, oz1, FH, FH + 1.0, { c: RAIL, noEdge: true }),
  slab(ox0, ox1, oz1 - 0.3, oz1, FH, FH + 1.0, { c: RAIL, noEdge: true }),
];

// ---- the subway passage is a tunnel: a roof over it, level with the street
const SUBWAY_ROOF = [slab(22, 38, 2, 8, 0.0, 1.6, { c: WALLC[1], noEdge: true })];

// ---- the ponds in mid: knee-high cover
// stone rims (knee-high cover) round a lower water box
const RIM = 0xa9a294;
const PONDS_BOXES = PONDS.flatMap(([x0, x1, z0, z1]) => [
  slab(x0, x1, z0, z0 + 0.6, 0, 0.8, { c: RIM, noEdge: true }), slab(x0, x1, z1 - 0.6, z1, 0, 0.8, { c: RIM, noEdge: true }),
  slab(x0, x0 + 0.6, z0 + 0.6, z1 - 0.6, 0, 0.8, { c: RIM, noEdge: true }), slab(x1 - 0.6, x1, z0 + 0.6, z1 - 0.6, 0, 0.8, { c: RIM, noEdge: true }),
  slab(x0 + 0.6, x1 - 0.6, z0 + 0.6, z1 - 0.6, 0, 0.5, { c: POND, noEdge: true }),
]);

// ---- B: the palace gate. A stone base (the hill level) with three arches,
// the gallery on top behind a stone balustrade, red columns, a two-tier tiled roof.
const STONE = 0xd2c8b4, STONE2 = 0xbdb29d, RED = 0xa9442f, GREEN = 0x3f7a64, TILE = 0x5b5d66, HEDGE = 0x6f9a4c;
function gate() {
  // The gate is one sculpted model (tools/blender/seoulgate.py), one prop per colour,
  // centred on the base (-4, -37). The boxes here are its colliders, all hidden.
  const out = [];
  const sx0 = -16, sx1 = 8, front = -34, back = -40;
  const G = (name, c) => look(name, -4, -37, c);
  out.push(G('sl_gate_base', 0xd4cbb8), G('sl_gate_blocks', 0xb0a48c), G('sl_gate_balus', 0xddd5c4),
    G('sl_gate_red', 0xa23a2a), G('sl_gate_plaster', 0xe8dfcc), G('sl_gate_paint', 0x2f7a62),
    G('sl_gate_soffit', 0x6b4a3a), G('sl_gate_roof', 0x5a5450), G('sl_gate_ridge', 0x3f3b38), G('sl_gate_gable', 0xa23a2a));
  // the deck over each arch (the arches' crowns are at 2.9) and the balustrade over it
  for (const [x0, x1, z0, z1] of ARCHES) {
    out.push(slab(x0, x1, z0, z1, FH - 0.3, FH, { floor: true, ...HID }));
    out.push(slab(x0, x1, front - 0.3, front, FH, FH + 1.0, HID));
  }
  // the red columns along the gallery's front (cover up there), the back row by the wall
  for (let x = sx0 + 1; x <= sx1 - 1; x += 4.4) {
    out.push(slab(x - 0.3, x + 0.3, front - 1.6, front - 1.0, FH, 7.4, HID));
    out.push(slab(x - 0.3, x + 0.3, back + 0.3, back + 0.8, FH, 7.4, HID));
  }
  // the hall's back wall, open in the middle where the hill path comes in
  out.push(slab(sx0, -4, back, back + 0.3, FH, 7.4, HID));
  out.push(slab(4, sx1, back, back + 0.3, FH, 7.4, HID));
  out.push(slab(-4, 4, back, back + 0.3, 6.2, 7.4, HID));
  // the beams and the two roofs
  out.push(slab(sx0, sx1, back, front - 0.8, 7.4, 8.0, HID));
  out.push(slab(sx0 - 2.5, sx1 + 2.5, back - 2.0, front + 1.6, 7.6, 8.5, HID));
  out.push(slab(sx0 + 3, sx1 - 3, back + 0.2, front - 2.2, 8.5, 10.0, HID));
  out.push(slab(sx0 + 0.4, sx1 - 0.4, back - 0.4, front - 1.4, 10.0, 11.0, HID));
  out.push(slab(sx0 + 5.8, sx1 - 5.8, back + 1.6, front - 3.4, 11.0, 12.2, HID));
  // the plaza: hedge planters and stone lanterns, cover for the plant
  const P = [[-12, -26, 3.5, 1.6], [-1, -28, 3.5, 1.6], [6, -22, 3.5, 1.6]];
  for (const [x, z, w, d] of P) {
    out.push(slab(x - w / 2 - 0.3, x + w / 2 + 0.3, z - d / 2 - 0.3, z + d / 2 + 0.3, 0, 0.35, { noEdge: true, c: STONE2 }));
    out.push(slab(x - w / 2, x + w / 2, z - d / 2, z + d / 2, 0.35, 1.15, { noEdge: true, c: HEDGE }));
  }
  for (const [x, z] of [[-17, -30], [-7, -31], [9, -31], [-18, -18], [10, -18]]) {
    out.push(slab(x - 0.45, x + 0.45, z - 0.45, z + 0.45, 0, 1.0, HID));
    out.push(slab(x - 0.6, x + 0.6, z - 0.6, z + 0.6, 1.0, 1.45, HID));
    out.push(slab(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 1.45, 1.8, HID));
    out.push(look('sl_lantern', x, z, STONE));
  }
  // a low stone platform by the south entrance (crouch cover)
  out.push(slab(-14, -9, -17, -15, 0, 0.7, { noEdge: true, c: STONE2 }));
  return out;
}

// ---- A: the hanok courtyard. The main hall on its stone base (the maru, A heaven),
// a two-layer tiled roof, and yard cover: the jar platform, a pyeongsang, the well,
// a firewood shed and a cart.
const WOOD = 0x8a5a3a, JAR = 0x6b3a26, PLASTER = 0xe6dcc6, BROWN = 0x8b3b2a;
function hanok() {
  const out = [];
  const F = 2 * FH, y = FH; // the maru floor, the yard
  // the hall on the maru: one sculpted model (tools/blender/seoulhall.py), one prop per
  // colour, centred on the base (-64, -41) on the yard. Its colliders, hidden: the closed
  // room at the back, the veranda posts, the roof.
  const H = (name, c) => look(name, -64, -41, c, y);
  out.push(H('sl_hall_base', 0xcdbfa3), H('sl_hall_blocks', 0xb9aa8e), H('sl_hall_deck', 0x9a6a42),
    H('sl_hall_wood', 0x7b4a2b), H('sl_hall_frame', 0x4f2f1e), H('sl_hall_plaster', 0xe3d2b0),
    H('sl_hall_paper', 0xf6ecd4), H('sl_hall_paint', 0x2f6f55), H('sl_hall_roof', 0x4a4440),
    H('sl_hall_soffit', 0x5a3d2a), H('sl_hall_ridge', 0x37322f));
  out.push(slab(-70, -60, -44, -41.2, F, F + 3.2, HID)); // the room
  for (const [x, z] of [[-69.6, -38.55], [-65.9, -38.55], [-62.1, -38.55], [-58.4, -38.55], [-58.4, -41.2], [-58.4, -43.75]])
    out.push(slab(x - 0.18, x + 0.18, z - 0.18, z + 0.18, F, F + 3.0, HID));
  out.push(slab(-70, -58, -38.75, -38.35, F + 3.0, F + 3.2, HID)); // the beam over the posts
  out.push(slab(-70, -56.8, -44, -36.8, F + 3.2, F + 4.0, HID), slab(-67.6, -60.4, -43, -39, F + 4.0, F + 5.6, HID)); // the roof
  // the jar platform (onggi), by the A long entrance
  out.push(slab(-64.5, -60.5, -24, -21, y, y + 0.45, HID));
  out.push(look('sl_jarbase', -62.5, -22.5, 0xb9b2a4, y), look('sl_jars', -62.5, -22.5, JAR, y + 0.45));
  for (const [x, z, h] of [[-63.6, -23.1, 1.1], [-62.3, -23.2, 1.2], [-61.2, -22.9, 1.0], [-63.2, -21.8, 0.9], [-61.8, -21.9, 0.85]])
    out.push(slab(x - 0.45, x + 0.45, z - 0.45, z + 0.45, y + 0.45, y + 0.45 + h, HID));
  // the pyeongsang (a low wooden platform), mid-yard
  out.push(slab(-58, -54, -31, -28.5, y, y + 0.55, HID), look('sl_pyeong', -56, -29.75, WOOD, y));
  // the well: a stone ring with a wooden frame (the frame is drawn only)
  out.push(slab(-49.8, -48.2, -27.8, -26.2, y, y + 0.9, HID));
  out.push(look('sl_well', -49, -27, 0xa9a294, y), look('sl_wellframe', -49, -27, WOOD, y));
  // the firewood shed against the east wall, its little tiled roof
  out.push(slab(-43.6, -42, -33, -28, y, y + 1.5, HID));
  out.push(look('sl_shedstone', -42.8, -30.5, 0xa9a294, y), look('sl_shedlogs', -42.8, -30.5, WOOD, y), look('sl_shedroof', -42.8, -30.5, TILE, y));
  // the cart, near the side gate
  out.push(slab(-47.2, -45.8, -24, -21.6, y, y + 1.2, HID), look('sl_cart', -46.5, -22.8, WOOD, y));
  return out;
}

// ---- C: the modern street. A convenience store (west side), vending machines,
// a small truck, a bus shelter, scooters, planters, barriers, a pole; a glass
// canopy over the subway exit.
function street() {
  const out = [];
  const S = { noEdge: true };
  out.push(...convenienceStore());
  out.push(slab(42.5, 43.6, -13.6, -12.4, 0, 1.0, HID), look('sl_boxes', 43.05, -13, 0xc9a36a)); // delivery boxes
  // vending machines against the north wall
  [0xd9733a, 0x5f9fd0, 0xc9ccd0, 0x3f8f63].forEach((c, i) => out.push(slab(40 + i * 1.2, 41.1 + i * 1.2, -30, -29.1, 0, 1.9, HID), look('sl_vending', 40.55 + i * 1.2, -29.55, c)));
  // the small truck: cab and bed
  out.push(slab(44, 46, -26, -24.4, 0, 2.1, HID), slab(44, 46, -24.4, -21.4, 0, 1.2, HID));
  out.push(look('sl_truckcab', 45, -25.2, 0x7f9a5a, 0, Math.PI), look('sl_truckbed', 45, -22.9, 0x7f9a5a), look('sl_truckwheels', 45, -23.7, 0x2f3338, 0, Math.PI));
  // the bus shelter on the east side: a glass back (solid), a roof (drawn only)
  out.push(slab(63, 63.2, -27, -23.5, 0, 2.3, { ...S, c: 0x9fc4cf }));
  out.push(look('sl_shelter', 62.2, -25.25, 0x6d7780, 0, -Math.PI / 2));
  // scooters, the orange barrier, concrete barriers under the overpass's east side
  [0xc9463d, 0xe6dfcf].forEach((c, i) => { const x = 64.2 + i * 1.4; out.push(slab(x - 0.3, x + 0.3, -13, -11.4, 0, 1.1, HID), look('sl_scooter', x, -12.2, c)); });
  out.push(slab(58.6, 60.4, -9.4, -8.8, 0, 1.0, HID), look('sl_orange', 59.5, -9.1, 0xe8692b));
  for (const x of [58, 60.2]) out.push(slab(x, x + 2, -17.3, -16.7, 0, 1.0, HID), look('sl_jersey', x + 1, -17, 0xcfcac0));
  // planters with a small tree (the tree is drawn only)
  for (const [x, z] of [[49, -27.5], [60, -12]]) {
    out.push(slab(x - 0.8, x + 0.8, z - 0.8, z + 0.8, 0, 0.8, HID), look('sl_cplanter', x, z, 0xbab4a8));
    out.push(slab(x - 0.1, x + 0.1, z - 0.1, z + 0.1, 0.6, 2.6, { ...S, deco: true, c: 0x6b4a30 }));
    out.push(look('sl_crownsmall', x, z, 0x7fae4f, 0.3), look('sl_crownsmall_dk', x, z, 0x557f3e, 0.3));
  }
  // the electric pole
  out.push(slab(67.6, 68, -7.6, -7.2, 0, 8, HID), look('sl_pole', 67.8, -7.4, 0x8d8f91), look('sl_polearm', 67.8, -7.4, 0x5d5f62));
  // the subway exit: a glass barrel vault over the stair (sculpted, drawn only), its porch
  // arch out over the street on two columns, a sign post
  const U = (name, c) => look(name, 41, -2, c);
  out.push(U('sl_sub_steel', 0x3f5a4c), U('sl_sub_glass', 0xa9c7cf), U('sl_sub_sign', 0x3d8a5a));
  for (const x of [38.15, 43.85]) out.push(slab(x - 0.2, x + 0.2, -7, -6.6, 0, 2.4, HID));
  out.push(slab(44.45, 44.75, -6.35, -6.05, 0, 3.0, HID)); // the sign post
  return out;
}

// ---- mid: the market lane (stalls under awnings, lantern strings) opening into
// the old square (the zelkova on its round bench, a food cart, crates, a bench, jars).
function market() {
  const out = [];
  const S = { noEdge: true };
  const AW = [0xe9dcc0, 0xd9655a, 0x5b84b8];
  // stalls along both sides of the lane: a table (cover) and an awning (drawn only)
  [[-6, -4.8, 18, 22], [-6, -4.8, 25, 29], [2.8, 4, 20, 24], [2.8, 4, 27, 30]].forEach(([x0, x1, z0, z1], i) => {
    const zc = (z0 + z1) / 2, west = x0 < 0;
    out.push(slab(x0, x1, z0, z1, 0, 0.9, HID), look('sl_stall', (x0 + x1) / 2, zc, WOOD));
    out.push(look('sl_awning', west ? -4.9 : 2.9, zc, AW[i % 3], 0, west ? 0 : Math.PI));
  });
  for (const [x, z, h] of [[-5.2, 23.2, 0.7], [3.4, 25.4, 1.0], [-4.9, 16.8, 0.5]]) out.push(slab(x - 0.5, x + 0.5, z - 0.5, z + 0.5, 0, h, HID), look('sl_baskets', x, z, 0xc9a46a)); // baskets
  // lantern strings across the lane and over the square (drawn only)
  for (const z of [19, 24, 29, 13]) {
    out.push(slab(-6, 4, z - 0.03, z + 0.03, 4.6, 4.66, { ...S, deco: true, c: 0x5a4a3a }));
    for (let x = -5; x <= 3; x += 2) out.push(look('sl_paperlantern', x, z, (x + z) % 4 ? 0xd9493a : 0xf1e2bf, 3.95));
  }
  // the zelkova on its round stone bench (the bench and trunk block, the crown is drawn)
  out.push(slab(4, 9, 8, 13, 0, 0.6, HID), slab(6, 7, 10, 11, 0.6, 4.2, HID));
  out.push(look('sl_treebench', 6.5, 10.5, RIM), look('sl_trunk', 6.5, 10.5, 0x6b4a30, 0.6), look('sl_crownbig', 6.5, 10.5, 0x7fae4f, 0.4), look('sl_crownbig_dk', 6.5, 10.5, 0x557f3e, 0.4));
  // the food cart under a canvas roof
  out.push(slab(-15, -13.6, -2, 0.2, 0, 1.2, HID));
  out.push(look('sl_foodcart', -14.3, -0.9, WOOD), look('sl_foodcanopy', -14.3, -0.9, 0xe9dcc0));
  // crates, a stone bench, a big jar
  out.push(slab(-9, -7.8, -3, -1.8, 0, 1.0, HID), look('sl_boxes', -8.4, -2.4, 0xc9a36a));
  out.push(slab(-7.8, -6.8, -2.8, -1.8, 0, 1.6, { ...S, c: 0xe7e3d8 }));
  out.push(slab(-1.2, 1.2, 2.7, 3.3, 0, 0.5, { ...S, c: 0x5d5f62 }));
  out.push(slab(2.6, 3.4, 1.4, 2.2, 0, 1.0, { ...S, c: JAR }));
  return out;
}

// ---- T spawn: the bus terminal plaza on the big road. A canopy with ticket kiosks,
// a parked bus, hedge planters; a taxi, a box truck, fences and a bus shelter on the road.
function terminal() {
  const out = [];
  const S = { noEdge: true };
  // the terminal canopy over the west of the plaza: a sculpted model (tools/blender/seoulcanopy.py),
  // a flat glass roof on four columns over a ticket booth and a notice board; colliders hidden
  const T = (name, c) => look(name, -10.5, 46.9, c); // (its coping ends inside the bounds)
  out.push(T('sl_term_steel', 0x55635c), T('sl_term_glass', 0xa9c7cf), T('sl_term_booth', 0x6f9a7a), T('sl_term_white', 0xe6e6df));
  for (const [x, z] of [[-13.6, 44.4], [-7.4, 44.4], [-13.6, 49.6], [-7.4, 49.6]]) out.push(slab(x - 0.2, x + 0.2, z - 0.2, z + 0.2, 0, 3.4, HID));
  out.push(slab(-12.4, -9.2, 47.7, 49.7, 0, 2.5, HID)); // the booth
  out.push(slab(-13.5, -12.4, 44.2, 44.4, 0, 2.3, HID)); // the notice board
  // a parked city bus along the east edge (a backdrop)
  out.push(slab(11.8, 14, 40.6, 50, 0, 3.0, HID), look('sl_bus', 12.9, 45.3, 0xe9e8e0));
  out.push(slab(11.75, 14.05, 40.6, 50, 1.4, 2.4, { ...S, deco: true, c: 0x3f8f63 }));
  // the spawn wall: the terminal's sign wall across the plaza's north edge. Nobody on the
  // defenders' side can see into the spawn down the market lane; the way out is round its
  // ends (west past the canopy, east before the bus)
  out.push(slab(-8, 8, 40.2, 41.4, 0, 0.4, { ...S, c: 0xb4ada0 }));
  out.push(slab(-7.9, 7.9, 40.3, 41.3, 0.4, 3.2, { ...S, c: 0xe6e6df }));
  out.push(slab(-7.95, 7.95, 40.25, 41.35, 2.2, 2.7, { ...S, deco: true, c: 0x3f8f63 }));
  out.push(slab(-8.1, 8.1, 40.1, 41.5, 3.2, 3.5, { ...S, c: 0x55635c }));
  out.push(slab(-6, -1, 41.3, 41.4, 0.7, 2.0, { ...S, deco: true, c: 0x5b84b8 })); // the route map (spawn side)
  out.push(slab(1, 6, 40.1, 40.2, 0.6, 2.1, { ...S, deco: true, c: 0xd9655a })); // a poster (road side)
  // hedges at its ends, low, beside the ways out
  for (const [x0, x1] of [[-13, -10.5], [8.6, 11]]) {
    out.push(slab(x0, x1, 40.2, 41.4, 0, 0.5, { ...S, c: 0xb4ada0 }));
    out.push(slab(x0 + 0.2, x1 - 0.2, 40.4, 41.2, 0.5, 1.1, { ...S, c: HEDGE }));
  }
  // the road: a taxi, a box truck, fences, a bus shelter against the north side
  out.push(slab(-32, -27.6, 34.2, 36, 0, 1.5, HID), look('sl_taxi', -29.8, 35.1, 0x5b8fd0));
  out.push(slab(28, 29.6, 34.6, 37, 0, 2.3, HID), look('sl_truckcab', 28.8, 35.8, 0x3f6fb0, 0, -Math.PI / 2));
  out.push(slab(29.6, 34.4, 34.4, 37.2, 0, 3.0, { ...S, c: 0xeeeeea }));
  for (const x of [-20, -16, 14, 18]) out.push(slab(x, x + 2, 37.9, 38.1, 0, 1.0, { ...S, c: 0x9aa0a6 }));
  out.push(slab(20, 24, 32, 32.2, 0, 2.3, { ...S, c: 0x9fc4cf }));
  out.push(look('sl_shelter', 22, 32.9, 0x3a4f7a));
  return out;
}

// ---- CT spawn: the hilltop terrace. A pavilion (jeongja) on a stone step, old pines,
// a notice board, stone benches.
function terrace() {
  const out = [];
  const S = { noEdge: true }, y = FH;
  // the pavilion: one sculpted model (tools/blender/seoulpavilion.py), its colliders hidden:
  // the stone step, four posts, the railings on the north and east sides, the roof
  const P = (name, c) => look(name, 34, -46, c, y);
  out.push(P('sl_pav_base', 0xc4b9a4), P('sl_pav_blocks', 0xb0a48d), P('sl_pav_wood', 0x8c3b2a), P('sl_pav_paint', 0x5e3424),
    P('sl_pav_roof', 0x46424a), P('sl_pav_soffit', 0x5a3d2a), P('sl_pav_ridge', 0x34302f));
  out.push(slab(31, 37, -49, -43, y, y + 0.4, HID));
  for (const [x, z] of [[31.4, -48.6], [36.6, -48.6], [31.4, -43.4], [36.6, -43.4]]) out.push(slab(x - 0.2, x + 0.2, z - 0.2, z + 0.2, y + 0.4, y + 3.2, HID));
  out.push(slab(31.6, 36.4, -48.7, -48.5, y + 0.4, y + 1.3, HID));
  out.push(slab(36.5, 36.7, -48.4, -43.6, y + 0.4, y + 1.3, HID));
  out.push(slab(30.2, 37.8, -49.8, -42.2, y + 3.2, y + 3.5, HID));
  out.push(slab(32, 36, -48, -44, y + 3.5, y + 4.4, HID));
  // pines (trunk solid, crown drawn)
  for (const [x, z] of [[13, -48], [39, -41.5], [26, -47.5]]) {
    out.push(slab(x - 0.25, x + 0.25, z - 0.25, z + 0.25, y, y + 4.5, HID));
    // (turned round: the limbs reach south, away from the map's north edge)
    out.push(look('sl_pinetrunk', x, z, 0x7a4a34, y, Math.PI), look('sl_pinecrown', x, z, 0x3f6b45, y, Math.PI));
  }
  // the notice board against the north wall, stone benches
  out.push(slab(17, 19.4, -50, -49.7, y, y + 2.2, { ...S, c: WOOD }));
  out.push(slab(21, 23.4, -44.6, -44, y, y + 0.5, { ...S, c: 0xb9b2a4 }));
  out.push(slab(14, 16.4, -43, -42.4, y, y + 0.5, { ...S, c: 0xb9b2a4 }));
  return out;
}

// ---- the village: the roofs, wall caps and house fronts of the hanok lots, one model per
// colour in world coordinates (tools/blender/seoulvillage.py from SEOUL_LOTS)
function village() {
  const V = (name, c) => look(name, 0, 0, c);
  return [V('sl_v_roof', 0x4a4744), V('sl_v_soffit', 0x5a3d2a), V('sl_v_ridge', 0x37322f), V('sl_v_gable', 0x7b4a2b),
    V('sl_v_wood', 0x6b4329), V('sl_v_frame', 0x4f2f1e), V('sl_v_paper', 0xf3e8cf),
    // the yards, gardens, shops and corridor (the empty-space plan)
    V('sl_v_plaster', 0xe6dcc6), V('sl_v_yard', 0xc9a978), V('sl_v_grass', 0x8fae6a), V('sl_v_leaf', 0x6f9e4c), V('sl_v_leaf2', 0x4c7a3d),
    V('sl_v_pine', 0x3f6b45), V('sl_v_trunk', 0x5b4330), V('sl_v_fruit', 0xe0782a), V('sl_v_jar', 0x5a3220),
    V('sl_v_stone', 0x9d988e), V('sl_v_water', 0x5f9fb8), V('sl_v_lotus', 0xe8a0b8), V('sl_v_red', 0xa8322b),
    V('sl_v_awn_r', 0xb5413a), V('sl_v_awn_b', 0x3e4f8a), V('sl_v_awn_y', 0xc9a13a),
    V('sl_v_glass', 0x9fc8dc), V('sl_v_shop', 0x2e2620)];
}
// ---- the convenience store on the C street's west wall (tools/blender/seoulcvs.py): the shop
// front, canopy and sign drawn over the wall (depth-offset, b.over); outside, two parasol tables,
// the ice-cream freezer, recycling bins and drink crates, each with a plain collider
function convenienceStore() {
  const C = (name, c) => ({ ...look(`sl_cvs_${name}`, 38, -22, c), over: true });
  const out = [C('glass', 0x7fb3c9), C('glare', 0xdcf1f7), C('frame', 0xeef0f2), C('dark', 0x3a3f45), C('sign', 0xf7f6f1),
    C('green', 0x2f9a58), C('orange', 0xee7a2c), C('light', 0xfffbe8), C('yellow', 0xf4c63d), C('red', 0xd8443a),
    C('blue', 0x2f6fc0), C('table', 0xf2f2ee), C('crate', 0x3a9a4e), C('crate2', 0xc9473d), C('bottle', 0x6b4a2e)];
  // (Blender y is -(z + 22): the model's y 2.6 and 4.6 are the tables at z -24.6 and -26.6)
  for (const z of [-24.6, -26.6]) out.push(slab(39.55, 40.95, z - 0.7, z + 0.7, 0, 0.75, HID));
  out.push(slab(38.2, 38.9, -20.3, -18.9, 0, 0.86, HID)); // the freezer
  out.push(slab(38.13, 38.62, -18.0, -16.54, 0, 0.92, HID)); // the bins
  out.push(slab(38.15, 38.6, -29.2, -28.08, 0, 0.9, HID)); // the crates
  return out;
}

// ---- the street: the modern lots' buildings (shops, offices, apartments, the glass office),
// one model per colour in world coordinates (tools/blender/seoulstreet.py from SEOUL_LOTS)
function streetBuildings() {
  // the walls and roofs; everything laid on them (glass, frames, sills, signs, copings) is
  // drawn with a depth offset (b.over) so it never flickers against the wall behind
  const BODY = ['conc', 'white', 'brick', 'grey', 'cream', 'stone', 'roof', 'unit'];
  const S = (name, c) => ({ ...look(`sl_s_${name}`, 0, 0, c), over: !BODY.includes(name) });
  return [S('conc', 0xd8d2c6), S('white', 0xecebe6), S('brick', 0x9a5843), S('grey', 0x8c939b), S('cream', 0xe2d4b6),
    S('stone', 0xb8b0a2), S('curtain', 0x86b4cc), S('win', 0x31475a), S('mull', 0x3b4046), S('trim', 0xf1eee6),
    S('sill', 0xc9c4b8), S('coping', 0x6e7379), S('roof', 0x7d8186), S('unit', 0xb4b9be), S('slab', 0xd6d3cc), S('rail', 0x4d545b),
    S('awn_r', 0xb5413a), S('awn_b', 0x3e4f8a), S('awn_y', 0xc9a13a),
    S('sign_r', 0xd9574a), S('sign_b', 0x4a78c2), S('sign_y', 0xf0c44a), S('sign_g', 0x4f9e6a), S('sign_w', 0xf6f4ee),
    S('stripe', 0x3f9a62), S('stripe_o', 0xe8772f), S('bill', 0xf2efe6)];
}
// the far ridges past the north and west edges (drawn only)
const FAR = [look('sl_far_mtn', 0, 0, 0x6f8c7a)];

// the setup line: during the setup the defenders stay north of z -6.5 (the square's north
// edge, the foot of A's stair, the south end of the C street). One panel per run of open ground.
const PREP_Z = -6.5;
const PREP = (() => {
  const out = [], k = Math.floor(PREP_Z + HZ);
  let i0 = null;
  for (let i = 0; i <= NX; i++) {
    const open = i < NX && !!at(i, k);
    if (open && i0 === null) i0 = i;
    if (!open && i0 !== null) {
      out.push(slab(i0 - HX, i - HX, PREP_Z - 0.2, PREP_Z + 0.2, -4, 14, { hidden: true }));
      i0 = null;
    }
  }
  return out;
})();

const SHELL = [
  { x: 0, y: 12, z: HZ - 0.5, w: W, h: 40, d: 1, wall: true, hidden: true },
  { x: 0, y: 12, z: -(HZ - 0.5), w: W, h: 40, d: 1, wall: true, hidden: true },
  { x: HX - 0.5, y: 12, z: 0, w: 1, h: 40, d: D - 2, wall: true, hidden: true },
  { x: -(HX - 0.5), y: 12, z: 0, w: 1, h: 40, d: D - 2, wall: true, hidden: true },
];

export const SEOUL = {
  label: 'SEOUL',
  note: 'BOMB: a hanok hill over a modern road — grey box',
  roundTime: 60,
  layout: {
    size: W,
    depth: D,
    asym: true,
    grid: false,
    color: WALLC[0],
    floorColor: COL.g,
    sky: { top: 0x4a7fd0, horizon: 0xe8c9b0, below: 0x8a8f99, fog: [140, 520] },
    railStyle: { c: RAIL },
    far: FAR,
    sites: [
      { x: -56, y: FH, z: -26, r: 9 },
      { x: -4, z: -24, r: 8 },
      { x: 56, z: -18, r: 9 },
    ],
    bombSpawns: {
      attack: [[-6, 6, 42, 48]], // behind the spawn wall, clear of the kiosks, canopy posts and the bus
      defend: [[12, 28, -49, -41]], // clear of the pavilion
    },
    bombBarrier: { attack: [[-13.5, 11.4, 41.6, 49.4]] }, // the setup's barrier: the plaza behind the spawn wall
    prepTime: 10,
    prepWalls: PREP, // solid for the defenders during the setup only
    hill: { x: 0, z: 5, r: 7, y0: -0.5, y1: 3 },
    pickups: [{ x: -16, y: 0, z: 12 }, { x: 18, y: 0, z: 12 }],
    boxes: [...SHELL, ...GROUND, ...WALLS, ...STAIRWAYS, ...parapets(), ...OVER, ...SUBWAY_ROOF, ...PONDS_BOXES, ...gate(), ...hanok(), ...street(), ...market(), ...terminal(), ...terrace(), ...village(), ...streetBuildings()],
    spawns: [
      { x: 0, y: 0, z: 45, yaw: 0 },
      { x: 25, y: FH, z: -45, yaw: Math.PI },
    ],
  },
};
export const SEOUL_PLAN = { WALK, STAIRS, OVERPASS, PONDS, W, D };

// the building lots, for the tool that models their roofs (tools/seoul-lots.mjs)
export const SEOUL_LOTS = LOTS;
