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
const W = 144, D = 100, HX = W / 2, HZ = D / 2;
const FH = 3.2;
const BASE = -4.4; // the bottom of every fill (under the subway floor)
const LV = { g: 0, u: FH, h: 2 * FH, l: -FH };

// grey-box palette: one colour per level so heights read at a glance
const COL = { g: 0xc9c4ba, u: 0xb7c6d6, h: 0x8faac6, l: 0xc9b493 };
const WALLC = [0x8b8f96, 0x979ba2, 0x83878e];
const STAIRC = 0xe3c25a, POND = 0x7fb8c9, RAIL = 0x6d737b, DECK = 0x9fb3c6;

// ---- the plan (the path map v5): walkable rectangles [x0, x1, z0, z1, level]; later ones win
const WALK = [
  [-14, 14, 40, 50, 'g'], // T spawn
  [10, 40, -50, -40, 'u'], // CT spawn, on the hill
  [-70, 54, 32, 40, 'g'], // the big road
  [-6, 4, 16, 32, 'g'], // the market lane, T -> mid
  [-22, 22, -6, 16, 'g'], // mid
  // A
  [-70, -42, -38, -14, 'u'], // A site, the hanok courtyard
  [-70, -56, -44, -38, 'h'], // A heaven, the maru
  [-70, -61, -6, 32, 'g'], // A long
  [-36, -22, -2, 4, 'g'], [-42, -36, -8, 4, 'g'], // A link, A short
  // B
  [-22, 14, -34, -14, 'g'], // B site, the palace gate plaza
  [-16, 8, -40, -34, 'u'], [-4, 4, -42, -40, 'u'], // B heaven, the gate gallery, its way in from the hill
  [-6, 4, -14, -6, 'g'], // B main
  [-30, -24, -26, -2, 'g'], [-24, -22, -26, -20, 'g'], // B short
  // C
  [38, 70, -30, -6, 'g'], // C site, the street
  [52, 57, -42, -30, 'u'], // the overpass's landing on the hill (it bridges the site from here)
  [46, 54, 20, 32, 'g'], [46, 66, 12, 20, 'g'], [60, 66, -6, 12, 'g'], // C main via the lobby
  [22, 44, 2, 8, 'l'], // C short, the subway passage
  // the hilltop walkway (CT rotations) and CT mid
  [-52, 10, -48, -42, 'u'], [-52, -44, -42, -38, 'u'], [40, 52, -48, -42, 'u'],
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

// ---- the grid (1 m cells): a level code per walkable cell, 'S' for stairs, '' for walls
const NX = W, NZ = D;
const cell = new Array(NX * NZ).fill('');
const paint = ([x0, x1, z0, z1], v) => {
  for (let k = z0 + HZ; k < z1 + HZ; k++) for (let i = x0 + HX; i < x1 + HX; i++) cell[k * NX + i] = v;
};
for (const r of WALK) paint(r, r[4]);
for (const s of STAIRS) paint(s, 'S');
paint(OVERPASS, 'g'); // the street runs on under the deck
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
  return [slab(r.x0, r.x1, r.z0, r.z1, BASE, y, { floor: true, noEdge: true, c: COL[r.v] })];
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
const WALLS = rects((i, k) => (at(i, k) ? null : wallTop(i, k))).map((r, j) =>
  slab(r.x0, r.x1, r.z0, r.z1, BASE, r.v, { c: WALLC[j % 3], noEdge: true }));

// ---- stairs: drawn steps over a hidden ramp
function stair([x0, x1, z0, z1, dir, from, to]) {
  const y0 = LV[from], rise = LV[to] - y0;
  const run = dir[1] === 'x' ? x1 - x0 : z1 - z0;
  const n = Math.round(rise / 0.2);
  const out = [{ ...slab(x0, x1, z0, z1, y0, y0 + rise), ramp: dir, hidden: true }];
  // the fill under the flight (down to the lower level's base)
  out.push(slab(x0, x1, z0, z1, BASE, y0, { floor: true, c: STAIRC, noEdge: true }));
  for (let s = 0; s < n; s++) {
    const f = (s / n) * run, top = y0 + ((s + 1) / n) * rise;
    const r = dir === '+x' ? [x0 + f, x1] : dir === '-x' ? [x0, x1 - f] : null;
    const q = dir === '+z' ? [z0 + f, z1] : dir === '-z' ? [z0, z1 - f] : null;
    out.push(slab(r ? r[0] : x0, r ? r[1] : x1, q ? q[0] : z0, q ? q[1] : z1, y0, top, { deco: true, c: STAIRC, noEdge: true }));
  }
  return out;
}
const STAIRWAYS = STAIRS.flatMap(stair);

// ---- parapets: a 1 m wall wherever walkable ground drops a storey or more beside it
// (vaultable: the drops are meant to be taken, never walked off by accident)
function parapets() {
  const out = [];
  const lv = (i, k) => { const v = at(i, k); return v && v !== 'S' ? LV[v] : null; };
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
          out.push(slab(u0 - HX, u1 - HX, z - 0.15, z + 0.15, y, y + 1.0, { c: RAIL, noEdge: true }));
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
const PONDS_BOXES = PONDS.map(([x0, x1, z0, z1]) => slab(x0, x1, z0, z1, 0, 0.8, { c: POND, noEdge: true }));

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
    sites: [
      { x: -56, y: FH, z: -26, r: 9 },
      { x: -4, z: -24, r: 8 },
      { x: 56, z: -18, r: 9 },
    ],
    bombSpawns: {
      attack: [[-12, 12, 41, 49]],
      defend: [[12, 38, -49, -41]],
    },
    prepTime: 10,
    hill: { x: 0, z: 5, r: 7, y0: -0.5, y1: 3 },
    pickups: [{ x: -16, y: 0, z: 12 }, { x: 18, y: 0, z: 12 }],
    boxes: [...SHELL, ...GROUND, ...WALLS, ...STAIRWAYS, ...parapets(), ...OVER, ...SUBWAY_ROOF, ...PONDS_BOXES],
    spawns: [
      { x: 0, y: 0, z: 45, yaw: 0 },
      { x: 25, y: FH, z: -45, yaw: Math.PI },
    ],
  },
};
export const SEOUL_PLAN = { WALK, STAIRS, OVERPASS, PONDS, W, D };
