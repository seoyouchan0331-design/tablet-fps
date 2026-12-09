/**
 * SALTWORKS — an original coastal salt refinery on sea cliffs, 230 x 130 m,
 * for BOMB. Built from the user's concept art: the plan is read off the top
 * view as clean building rectangles (tools/saltworks/rects.py ->
 * saltworks-rects.js, on a 0.5 m grid here), the heights and the hero pieces
 * follow the overview. Not point-symmetric
 * (layout.asym).
 *
 * World: x east, z south. Levels (one storey = 3.2 m):
 *   -3.2  the T side: T spawn yard, the warehouse streets (south)
 *    0    mid (the salt pools), the A harbour and its quay, the B tank hall floor
 *   +3.2  the CT strip under the HQ, the upper lanes between A and B, the
 *         C plaza and the terrace behind it, the B catwalk
 *   +6.4  the CT spawn round the HQ
 *   +7.6  the C balcony with the house and the lighthouse
 *
 *   A  harbour    x -104..-40, z -33..-3: container stacks, two cranes;
 *                 A long is the quay along the bay
 *   B  tank hall  x 10..43, z -37..-10: a tall shed, three tanks, a catwalk
 *   C  lighthouse x 66..95, z -14..12: the compass plaza raised on a podium
 *
 * Before each round a 10 s setup (bomb mode): attackers wait in their spawn,
 * defenders may go as far as layout.prepWalls (the user's red line).
 */
import { prop } from './shapes.js';
import { ISLAND, HARBOUR, PIERS, BLDG } from './saltworks-rects.js';

const SX = 230, SZ = 130;
const HX = SX / 2, HZ = SZ / 2;
const FH = 3.2; // one storey
const TL = -FH; // the T side
const CU = FH + 4.4; // the C balcony (over the gate)
const SEA = -6.5; // sea level (drawn)
const BASE = -6.2; // the bottom of every fill
const CANAL_Y = -3.7, POOL_Y = -0.5;

// palette (the concept art)
const PLASTER = [0xe8dcc6, 0xe0d2b8, 0xeee6d6, 0xd9c9ad];
const CONCRETE = [0xbfbab0, 0xb3aea4, 0xc9c3b8];
const SLATE = [0x8f9cad, 0x7f8ea2]; // the blue-grey blocks of the plan
const TERRA = 0xc8643f, STONE = 0xd9cfbe, STONE2 = 0xbfa47f, WARM = 0xe4d4ba, ROCK = 0xb3a49c, STEEL = 0x8d969f, YELLOW = 0xe2b02e;
const PAVE2 = 0xaaa49a, WATER = 0x2fa9c6, CANALW = 0x45b9c9, SALT = 0xf3f5f6, WOOD = 0xb98a52, PAVE = 0xd9ccba, ASPHALT = 0xa9a49c;
const CONT = [0xb9483b, 0x3f66aa, 0x6f8a4b, 0xc98a3a];
const ROCKS = [0xa99a92, 0xb8aaa2, 0x9a8b84];
const GLASS = 0x2a3036, DOOR = 0x7a5533, DARK = 0x3b4046, WHITE = 0xf1eee6;
const RED = 0xb8392f, BANNER = 0xf1e6cc, LEAF = 0x5c7f3e, GRASS = 0x7a9a4a, SHADE = 0x9a938b, SHADE2 = 0x76706a;

const slab = (x0, x1, z0, z1, y0, y1, extra = {}) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });
const inRect = ([x0, x1, z0, z1], x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
const inAny = (list, x, z) => list.some((r) => inRect(r, x, z));
/** A kit prop, drawn only (its collider, if any, is a plain hidden box). */
const put = (name, x, z, ry, y, c, extra = {}) => ({ ...prop(name, x, z, ry, y, { deco: true }), c, noEdge: true, ...extra });

// ---- the plan (0.5 m cells) ------------------------------------------------
// filled from the rectangles read off the top view (tools/saltworks/rects.py, 1 m grid)
const R = 2, NX = SX * R, NZ = SZ * R;
const OUT = 0, SEAC = 1, BLD = 2, WALK = 3, STAIR = 4, HAND = 5; // HAND: ground built by hand (the C podium)
const grid = new Uint8Array(NX * NZ);
const cellXZ = (i, k) => [(i + 0.5) / R - HX, (k + 0.5) / R - HZ];
const g = (i, k) => (i < 0 || k < 0 || i >= NX || k >= NZ ? OUT : grid[k * NX + i]);
function mark(r, v, only = null) {
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    const [x, z] = cellXZ(i, k);
    if (inRect(r, x, z) && (only == null || only.includes(grid[k * NX + i]))) grid[k * NX + i] = v;
  }
}

// the island's ground (buildings stand on it), the harbour water, the piers, the blocks
for (const r of ISLAND) mark(r, WALK);
for (const r of HARBOUR) mark(r, SEAC);
for (const r of BLDG) mark(r, BLD, [WALK]);
for (const r of PIERS) mark(r, WALK);

// hand-built zones: the raster only gives them ground (walk at level 0) or leaves them outside
const C_ZONE = [60, 115, -42, 22]; // the lighthouse quarter (after the overview, not the top view)
const HALL = [10, 43, -37, -10]; // the tank hall, a tall shed
const CANAL = [-9, 13, 19, 32];
const POOLS = [[-15.5, -0.5, -3.5, 7], [0.5, 15, -3.5, 7], [16, 30.5, -3.5, 7]];
// red-tiled roofs (traced as paving in the top view): buildings
const ROOFS = [[-71, -50, 24, 43.5], [-21, -9.5, 37, 52], [20, 40.5, 37, 52.5]];
const CT_SPAWN = [-7, 23, -64, -48]; // painted blue in the plan
const HQ = [-4, 7, -64, -60.5]; // the CT headquarters, the control tower on it
mark(C_ZONE, WALK, [BLD, WALK]);
mark([55, 113, 12, 22], WALK); // the street under the C plaza (after the overview)
mark(HALL, WALK);
mark(CANAL, WALK);
for (const r of POOLS) mark([r[0] - 0.5, r[1] + 0.5, r[2] - 0.5, r[3] + 0.5], WALK);
for (const r of ROOFS) mark(r, BLD);
mark(CT_SPAWN, WALK);
mark([40, 60, -42, -37], WALK); // the CT strip on to the C terrace
mark([-92, -80, -31, -10], WALK, [BLD]); // the first crane's track across the quay
mark([-66, -48, -39, -36], WALK); // the quay under the second crane, on to the A north lane
mark([-69, -48, 22, 24], WALK); // the T side's west street along the harbour
mark([-26, -12, -57.5, -54], WALK); mark([29, 34, -58.5, -56], WALK); // the lookouts' landings
// the passages through the row of blocks between mid and the T side (each holds a stair)
mark([-31, -27, 17, 24], BLD); // a dead end beside the west passage
mark([-27, -22, 16, 31], WALK); mark([13, 18, 17, 31], WALK); mark([28, 34, 16, 31], WALK);

// heights of the walkable ground: later rects win
const LEVELS = [
  [-90, -30, 18, 65, TL], [-30, 62, 28, 65, TL], // the T side (the street under C, x > 62, stays at 0)
  [-30, 60, -66, -37, FH], // the CT strip and the spawn
  [-27, -11, -62, -54, 2 * FH], [24, 40, -64, -55.5, 2 * FH], // two lookouts over the strip
  [-32, -2, -37, -18, FH], // the upper lanes between A and B
  ...POOLS.map(([x0, x1, z0, z1]) => [x0, x1, z0, z1, POOL_Y]),
  [...CANAL, CANAL_Y],
];
const levelAt = (x, z) => {
  let y = 0;
  for (const [x0, x1, z0, z1, v] of LEVELS) if (inRect([x0, x1, z0, z1], x, z)) y = v;
  return y;
};

// stairs [x0, x1, z0, z1, rising toward, from, to]
const STAIRS = [
  // the T side up to mid: the passages through the row of blocks, the west passage, the east lane
  [-27, -22, 20, 29, '-z', TL, 0], [13, 18, 19, 28, '-z', TL, 0], [28, 34, 20, 29, '-z', TL, 0], [39, 45, 20, 29, '-z', TL, 0],
  [53, 56.5, 20, 28, '-z', TL, 0], [-39, -31, 11, 18, '-z', TL, 0],
  // mid up to the upper lanes and the CT strip; the A quay up to them
  [-17, -7, -18, -10, '-z', 0, FH], [-1, 6, -37, -30, '-z', 0, FH], [49, 52, -37, -31, '-z', 0, FH],
  [-36, -30, -39, -36, '+x', 0, FH], [-37, -32, -28, -24, '+x', 0, FH],
  // the CT strip up to the lookouts
  [-22, -18, -54, -42, '-z', FH, 2 * FH], [29.5, 33, -56, -47, '-z', FH, 2 * FH],
];
for (const [x0, x1, z0, z1] of STAIRS) mark([x0, x1, z0, z1], STAIR);
for (const r of [[60, 106, -42, -26], [66, 106, -26, -14], [66, 95, -14, 12], [95, 113, -14, 8], HQ]) mark(r, HAND);
// pockets of ground walled in by the drawing (a yard inside a block): part of the block
{
  const seen = new Uint8Array(NX * NZ);
  const open = (c) => grid[c] === WALK || grid[c] === STAIR || grid[c] === HAND;
  const flood = (s0) => {
    const cells = [s0], q = [s0];
    seen[s0] = 1;
    while (q.length) {
      const c = q.pop(), i = c % NX;
      for (const n of [i + 1 < NX ? c + 1 : -1, i > 0 ? c - 1 : -1, c + NX < NX * NZ ? c + NX : -1, c - NX]) {
        if (n >= 0 && !seen[n] && open(n)) { seen[n] = 1; cells.push(n); q.push(n); }
      }
    }
    return cells;
  };
  for (let c = 0; c < NX * NZ; c++) {
    if (seen[c] || !open(c)) continue;
    const cells = flood(c);
    if (cells.length < 200) for (const n of cells) if (grid[n] === WALK) grid[n] = BLD;
  }
}
const walkable = (v) => v === WALK || v === STAIR;
const lvl = new Float32Array(NX * NZ);
for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) lvl[k * NX + i] = levelAt(...cellXZ(i, k));
const L = (i, k) => lvl[k * NX + i];

/** Greedy rectangles over the cells where test(i, k) holds; key(i, k) must match across a rectangle. */
function rects(test, key = () => 0) {
  const out = [];
  const used = new Uint8Array(NX * NZ);
  const free = (i, k, v) => test(i, k) && !used[k * NX + i] && key(i, k) === v;
  for (let k = 0; k < NZ; k++) {
    for (let i = 0; i < NX; i++) {
      if (!test(i, k) || used[k * NX + i]) continue;
      const v = key(i, k);
      let i1 = i;
      while (i1 < NX && free(i1, k, v)) i1++;
      let k1 = k + 1;
      while (k1 < NZ) {
        let ok = true;
        for (let j = i; j < i1 && ok; j++) ok = free(j, k1, v);
        if (!ok) break;
        k1++;
      }
      for (let kk = k; kk < k1; kk++) for (let j = i; j < i1; j++) used[kk * NX + j] = 1;
      out.push({ x0: i / R - HX, x1: i1 / R - HX, z0: k / R - HZ, z1: k1 / R - HZ, v });
    }
  }
  return out;
}

// ---- pieces -----------------------------------------------------------------
/** A railing from (x0, z0) to (x1, z1) on y0: a hidden collider, a drawn rail and posts. */
function railing(x0, z0, x1, z1, y0 = 0, c = STEEL) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const out = [alongX ? { x, y: y0 + 0.55, z, w: len, h: 1.1, d: 0.2, hidden: true } : { x, y: y0 + 0.55, z, w: 0.2, h: 1.1, d: len, hidden: true }];
  const bar = (y, t) => (alongX ? { x, y: y0 + y, z, w: len, h: t, d: t, deco: true, c, noEdge: true } : { x, y: y0 + y, z, w: t, h: t, d: len, deco: true, c, noEdge: true });
  out.push(bar(1.05, 0.1), bar(0.55, 0.06));
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i <= n; i++) {
    const u = -len / 2 + (len * i) / n;
    out.push({ x: alongX ? x + u : x, y: y0 + 0.55, z: alongX ? z : z + u, w: 0.12, h: 1.1, d: 0.12, deco: true, c, noEdge: true });
  }
  return out;
}

/** A stone balustrade from (x0, z0) to (x1, z1) on y0 (the PIAZZA kit). */
function balustrade(x0, z0, x1, z1, y0 = 0) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const out = [alongX ? { x, y: y0 + 0.55, z, w: len, h: 1.1, d: 0.34, hidden: true } : { x, y: y0 + 0.55, z, w: 0.34, h: 1.1, d: len, hidden: true }];
  if (len < 0.6) return out;
  const n = Math.max(1, Math.round((len - 0.4) / 1.0)), seg = (len - 0.4) / n;
  for (let i = 0; i < n; i++) {
    const u = -len / 2 + 0.2 + seg * (i + 0.5);
    out.push({ ...prop('pz_balus', alongX ? x + u : x, alongX ? z : z + u, alongX ? 0 : Math.PI / 2, y0, { deco: true, sx: seg }), c: STONE, noEdge: true });
  }
  for (const u of [-len / 2 + 0.2, len / 2 - 0.2]) out.push(put('pz_baluspier', alongX ? x + u : x, alongX ? z : z + u, 0, y0, STONE));
  return out;
}

/** A wide stair over [x0, x1, z0, z1] rising toward `dir` from y0 by rise: drawn steps, a hidden ramp. */
function stair([x0, x1, z0, z1], dir, y0, rise, c = STONE) {
  const alongX = dir[1] === 'x';
  const run = alongX ? x1 - x0 : z1 - z0;
  const n = Math.max(1, Math.round(rise / 0.2));
  const out = [{ ...slab(x0, x1, z0, z1, y0, y0 + rise), ramp: dir, hidden: true }];
  for (let i = 0; i < n; i++) {
    const f = (i / n) * run;
    const top = y0 + ((i + 1) / n) * rise;
    let r;
    if (dir === '+x') r = [x0 + f, x1, z0, z1];
    else if (dir === '-x') r = [x0, x1 - f, z0, z1];
    else if (dir === '+z') r = [x0, x1, z0 + f, z1];
    else r = [x0, x1, z0, z1 - f];
    out.push(slab(r[0], r[1], r[2], r[3], top - 0.2, top, { deco: true, c, noEdge: true }));
  }
  return out;
}

/** A sloped stone parapet beside a stair (drawn wedge, stepped hidden colliders). */
function parapet([x0, x1, z0, z1], dir, y0, rise) {
  const out = [{ ...slab(x0, x1, z0, z1, y0, y0 + rise + 1), ramp: dir, c: STONE, noEdge: true, deco: true }];
  const alongX = dir[1] === 'x', up = dir[0] === '+';
  for (let i = 0; i < 4; i++) {
    const t0 = i / 4, t1 = (i + 1) / 4, top = y0 + 1 + rise * t1;
    if (alongX) { const a = up ? x0 + (x1 - x0) * t0 : x1 - (x1 - x0) * t1, b = up ? x0 + (x1 - x0) * t1 : x1 - (x1 - x0) * t0; out.push(slab(a, b, z0, z1, y0, top, { hidden: true, sidewall: true })); }
    else { const a = up ? z0 + (z1 - z0) * t0 : z1 - (z1 - z0) * t1, b = up ? z0 + (z1 - z0) * t1 : z1 - (z1 - z0) * t0; out.push(slab(x0, x1, a, b, y0, top, { hidden: true, sidewall: true })); }
  }
  return out;
}

/** A shipping container (6.06 x 2.59 x 2.44) at (x, z) on y0, long side along x unless turned. */
function container(x, z, y0 = 0, turned = false, c = CONT[0]) {
  const ry = turned ? Math.PI / 2 : 0;
  return [
    { x, y: y0 + 1.295, z, w: turned ? 2.44 : 6.06, h: 2.59, d: turned ? 6.06 : 2.44, hidden: true },
    put('sw_container', x, z, ry, y0, c, { plain: true }),
    put('sw_containertrim', x, z, ry, y0, DARK, { plain: true }),
  ];
}
const crate = (x, z, y0 = 0) => [{ x, y: y0 + 0.6, z, w: 1.2, h: 1.2, d: 1.2, hidden: true }, put('crate', x, z, (x * 7.3) % 0.4, y0, WOOD, { plain: true })];
const barrel = (x, z, y0 = 0) => ({ x, y: y0 + 0.5, z, w: 0.8, h: 1.0, d: 0.8, c: 0x5f7fa6, noEdge: true });
const sacks = (x, z, y0 = 0, ry = 0) => [
  { x, y: y0 + 0.62, z, w: ry ? 1.0 : 1.2, h: 1.24, d: ry ? 1.2 : 1.0, hidden: true },
  put('sw_pallet', x, z, ry, y0, WOOD), put('sw_sacks', x, z, ry, y0, 0xeee7d6),
];
const planter = (x, z, ry = 0, y0 = 0) => [{ ...prop('planter', x, z, ry, y0), c: STONE, noEdge: true }, put('sw_shrub', x, z, ry, y0 + 0.95, LEAF, { plain: true })];
const ammo = (x, z, y0 = 0, ry = 0) => ({ x, y: y0 + 0.45, z, w: ry ? 0.8 : 1.6, h: 0.9, d: ry ? 1.6 : 0.8, c: 0x5d6a48, noEdge: true });
const banner = (x, z, y, ry = 0) => [put('sw_banner', x, z, ry, y, RED, { plain: true }), put('sw_banneremb', x, z, ry, y, BANNER, { plain: true })];
const lamp = (x, z, y, ry = 0) => ({ ...prop('lantern', x, z, ry, y, { deco: true }), c: 0x3a3430 });
const pine = (x, z, y) => [put('sw_pine', x, z, x * 0.3, y, 0x4c7a3a, { plain: true }), put('sw_pinetrunk', x, z, 0, y, 0x6b4a30, { plain: true })];

/** A dock crane: four legs (colliders), the gantry, house and jib drawn; ry turns the jib (0: toward +x). */
function crane(x, z, ry = 0) {
  const out = [];
  for (const [a, b] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) out.push({ x: x + a, y: 4, z: z + b, w: 1.0, h: 8, d: 1.0, hidden: true });
  out.push(put('sw_crane', x, z, ry, 0, YELLOW), put('sw_cranedark', x, z, ry, 0, DARK, { plain: true }));
  return out;
}

/** A salt tank r 2.6 on y0: an octagon of hidden boxes, the drum, bands and pipes drawn. */
function tank(x, z, ry = 0, y0 = 0) {
  const s = 5.2, k = s * 0.72, h = 8.2;
  return [
    { x, y: y0 + h / 2, z, w: s, h, d: k, hidden: true },
    { x, y: y0 + h / 2, z, w: k, h, d: s, hidden: true },
    put('sw_tank', x, z, ry, y0, WHITE, { plain: true }),
    put('sw_tankband', x, z, ry, y0, YELLOW),
    put('sw_tankpipe', x, z, ry, y0, STEEL, { plain: true }),
  ];
}

// ---- ground: walkable cells, one slab per level, a stone fill under it ------
/** A walkable slab on y over the cell rectangle r, a stone fill under it. */
const ground = (r, y, c) => [
  slab(r.x0, r.x1, r.z0, r.z1, y - 0.5, y, { floor: true, noEdge: true, ...(c ? { c } : {}) }),
  slab(r.x0, r.x1, r.z0, r.z1, BASE, y - 0.5, { c: CONCRETE[1], noEdge: true }),
];
const isPool = (x, z) => POOLS.some((r) => inRect(r, x, z));
const groundKey = (i, k) => {
  const [x, z] = cellXZ(i, k);
  return `${L(i, k)}|${isPool(x, z) ? 's' : inRect(CANAL, x, z) ? 'c' : L(i, k) === TL ? 'a' : 'p'}`;
};
const GROUND = rects((i, k) => grid[k * NX + i] === WALK, groundKey).flatMap((r) => {
  const y = Number(r.v.split('|')[0]), kind = r.v.split('|')[1];
  const c = kind === 's' ? SALT : kind === 'a' ? ASPHALT : kind === 'c' ? 0x6f7f86 : PAVE2;
  return [
    slab(r.x0, r.x1, r.z0, r.z1, y - 0.5, y, { floor: true, noEdge: true, ...(c ? { c } : {}) }),
    slab(r.x0, r.x1, r.z0, r.z1, BASE, y - 0.5, { c: CONCRETE[1], noEdge: true }),
  ];
});
const STAIRWAYS = STAIRS.flatMap(([x0, x1, z0, z1, dir, y0, y1]) => [
  ...stair([x0, x1, z0, z1], dir, y0, y1 - y0, STONE),
  slab(x0, x1, z0, z1, BASE, y0, { c: CONCRETE[1], noEdge: true }),
]);

// ---- buildings: each connected block of 'b' cells -----------------------------
// height: a storey or two over the highest ground beside it (taller on the north
// cliff); a thin run of cells (a drawn wall line) is a railing or, in the salt
// pools, a knee-high dyke; small blocks in the harbour are container stacks
const A_YARD = [-112, -28, -50, 6];
function components() {
  const seen = new Int32Array(NX * NZ).fill(-1);
  const comps = [];
  for (let s = 0; s < NX * NZ; s++) {
    if (grid[s] !== BLD || seen[s] >= 0) continue;
    const id = comps.length, cells = [];
    const q = [s];
    seen[s] = id;
    while (q.length) {
      const c = q.pop();
      cells.push(c);
      const i = c % NX, k = (c / NX) | 0;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nk = k + dk;
        if (ni < 0 || nk < 0 || ni >= NX || nk >= NZ) continue;
        const n = nk * NX + ni;
        if (grid[n] === BLD && seen[n] < 0) { seen[n] = id; q.push(n); }
      }
    }
    comps.push(cells);
  }
  return { comps, seen };
}
const { comps: COMPS, seen: COMP_OF } = components();
const compInfo = COMPS.map((cells) => {
  let lo = Infinity, hi = -Infinity, thin = true, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const set = new Set(cells);
  for (const c of cells) {
    const i = c % NX, k = (c / NX) | 0;
    const [x, z] = cellXZ(i, k);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    // thin: no 3 x 3 block of building cells round any cell
    if (thin && set.has(c + 1) && set.has(c - 1) && set.has(c + NX) && set.has(c - NX) && set.has(c + NX + 1) && set.has(c - NX - 1)) thin = false;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nk = k + dk;
      if (walkable(g(ni, nk))) { lo = Math.min(lo, L(ni, nk)); hi = Math.max(hi, L(ni, nk)); }
    }
  }
  if (lo === Infinity) lo = hi = 0;
  return { cells, lo, hi, thin, x0: x0 - 0.25, x1: x1 + 0.25, z0: z0 - 0.25, z1: z1 + 0.25, area: cells.length / 4 };
});

const walkAt = (x, z) => { const i = Math.floor((x + HX) * R), k = Math.floor((z + HZ) * R); return walkable(g(i, k)); };
const levelNear = (x, z) => { const i = Math.floor((x + HX) * R), k = Math.floor((z + HZ) * R); return L(Math.max(0, Math.min(NX - 1, i)), Math.max(0, Math.min(NZ - 1, k))); };
/** Windows and doors on the faces of a block that look onto walkable ground (each at that ground's height). */
function facade(x0, x1, z0, z1, top, hash) {
  const out = [];
  const faces = [
    { len: x1 - x0, ry: 0, p: (u) => [x0 + u, z1], o: [0, 0.6] },
    { len: x1 - x0, ry: Math.PI, p: (u) => [x1 - u, z0], o: [0, -0.6] },
    { len: z1 - z0, ry: Math.PI / 2, p: (u) => [x1, z1 - u], o: [0.6, 0] },
    { len: z1 - z0, ry: -Math.PI / 2, p: (u) => [x0, z0 + u], o: [-0.6, 0] },
  ];
  faces.forEach((f, fi) => {
    if (f.len < 3) return;
    const nb = Math.max(1, Math.floor(f.len / 4));
    const bays = [];
    for (let j = 0; j < nb; j++) {
      const [px, pz] = f.p((f.len * (j + 0.5)) / nb);
      const ox = px + f.o[0], oz = pz + f.o[1];
      if (walkAt(ox, oz)) bays.push([px, pz, j, levelNear(ox, oz)]);
    }
    if (!bays.length) return;
    const doorBay = bays.length >= 2 && (hash + fi) % 3 !== 0 ? bays[bays.length >> 1][2] : -1;
    for (const [px, pz, j, y0] of bays) {
      if (j === doorBay) out.push(put('pz_doorframe', px, pz, f.ry, y0, STONE), put('pz_door', px, pz, f.ry, y0, DOOR));
      else out.push(put('pz_winframe', px, pz, f.ry, y0 + 1.0, STONE), put('pz_winglass', px, pz, f.ry, y0 + 1.0, GLASS, { plain: true }));
      for (let y = y0 + 4.0; y + 2.2 < top; y += 3.2) out.push(put('pz_winframe', px, pz, f.ry, y, STONE), put('pz_winglass', px, pz, f.ry, y, GLASS, { plain: true }));
    }
  });
  return out;
}

function buildings() {
  const out = [];
  COMPS.forEach((cells, id) => {
    const b = compInfo[id];
    const h = (id * 2654435761) >>> 0;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const inYard = inRect(A_YARD, cx, cz);
    // the harbour: the blocks are container stacks on the quay (rows along the long side)
    if (inYard && b.area <= 160 && !b.thin && b.lo === b.hi) { // (a block against a higher lane is that lane's wall)
      const set = new Set(cells);
      for (const r of rects((i, k) => set.has(k * NX + i))) out.push(...ground(r, b.hi));
      const along = b.x1 - b.x0 >= b.z1 - b.z0;
      const L0 = along ? b.x0 : b.z0, L1 = along ? b.x1 : b.z1, W0 = along ? b.z0 : b.x0, W1 = along ? b.z1 : b.x1;
      const inside = (u, w) => {
        let n = 0;
        for (const du of [-2.8, -1.4, 0, 1.4, 2.8]) for (const dw of [-1.0, 0, 1.0]) {
          const x = along ? u + du : w + dw, z = along ? w + dw : u + du;
          if (set.has(Math.floor((z + HZ) * R) * NX + Math.floor((x + HX) * R))) n++;
        }
        return n >= 13;
      };
      let j = 0;
      for (let w = W0 + 1.3; w <= W1 - 1.1; w += 2.6) {
        for (let u = L0 + 3.1; u <= L1 - 2.9; u += 6.2) {
          if (!inside(u, w)) continue;
          const x = along ? u : w, z = along ? w : u, k = (h >>> (j % 24)) + j++;
          out.push(...container(x, z, b.hi, !along, CONT[k % 4]));
          if (k % 3 === 0) out.push(...container(x, z, b.hi + 2.6, !along, CONT[(k + 1) % 4]));
        }
      }
      return;
    }
    const inPools = POOLS.some((r) => inRect([r[0] - 1, r[1] + 1, r[2] - 1, r[3] + 1], cx, cz));
    let top, col;
    if (b.thin) { top = b.hi + (inPools ? 0.4 : 1.1); col = inPools ? STONE : CONCRETE[0]; }
    else if (b.area < 8) { top = b.hi + (h % 2 ? 1.2 : 2.4); col = WOOD; } // crates and low sheds
    else {
      const north = cz < -38;
      top = b.hi + FH * (1 + (north ? 1 : 0) + (ROOFS.some((r) => inRect(r, cx, cz)) ? 1 : 0)) + 0.6;
      col = [CONCRETE[(h >>> 6) % 3], SLATE[(h >>> 6) % 2], PLASTER[(h >>> 6) % 4], PLASTER[(h >>> 8) % 4]][(h >>> 4) % 4];
    }
    const bottom = Math.min(b.lo, 0) - 0.5 < BASE ? BASE : Math.min(b.lo - 0.5, -0.5);
    const set = new Set(cells);
    const parts = rects((i, k) => set.has(k * NX + i));
    for (const r of parts) out.push(slab(r.x0, r.x1, r.z0, r.z1, bottom, top, { c: col, noEdge: true }));
    if (b.thin || b.area < 8) return;
    // windows, doors and the coping go on each part's own faces (a block is often an L:
    // its bounding box's faces would hang them in the air over the street)
    parts.forEach((r, j) => out.push(...facade(r.x0, r.x1, r.z0, r.z1, top, h + j)));
    const roof = ROOFS.find((r) => inRect(r, cx, cz));
    if (roof) {
      const w = roof[1] - roof[0] + 0.8, d = roof[3] - roof[2] + 0.8, rh = Math.min(3, Math.min(w, d) * 0.28);
      out.push({ x: (roof[0] + roof[1]) / 2, y: top + rh / 2, z: (roof[2] + roof[3]) / 2, w, h: rh, d, roof: true, deco: true, c: TERRA });
    } else if (b.area > 30) {
      for (const r of parts) out.push(slab(r.x0 - 0.1, r.x1 + 0.1, r.z0 - 0.1, r.z1 + 0.1, top - 0.25, top + 0.05, { c: STONE, noEdge: true, deco: true }));
    }
  });
  return out;
}

// ---- edges: rails where walkable ground drops away (a lower level, the sea, the cliff)
const STONE_EDGE = [[50, 116, -46, 24]];
function edgeRails() {
  const out = [];
  const need = (i, k, di, dk) => {
    const v = g(i, k);
    if (v !== WALK) return null;
    const n = g(i + di, k + dk);
    const y = L(i, k);
    if (n === OUT || n === SEAC) return y;
    if (n === WALK && L(i + di, k + dk) < y - 1.0) return y;
    return null;
  };
  const rail = (x0, z0, x1, z1, y) => (inAny(STONE_EDGE, (x0 + x1) / 2, (z0 + z1) / 2) ? balustrade(x0, z0, x1, z1, y) : railing(x0, z0, x1, z1, y));
  for (const [di, dk] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const alongX = di === 0;
    const outer = alongX ? NZ : NX, inner = alongX ? NX : NZ;
    for (let a = 0; a < outer; a++) {
      let run = -1, ry = 0;
      for (let b = 0; b <= inner; b++) {
        const i = alongX ? b : a, k = alongX ? a : b;
        const y = b < inner ? need(i, k, di, dk) : null;
        if (run >= 0 && y !== ry) {
          if (b - run >= 2) {
            if (alongX) {
              const z = (dk > 0 ? a + 1 : a) / R - HZ - dk * 0.12;
              out.push(...rail(run / R - HX, z, b / R - HX, z, ry));
            } else {
              const x = (di > 0 ? a + 1 : a) / R - HX - di * 0.12;
              out.push(...rail(x, run / R - HZ, x, b / R - HZ, ry));
            }
          }
          run = -1;
        }
        if (y !== null && run < 0) { run = b; ry = y; }
      }
    }
  }
  return out;
}

// ---- the cliffs: broken rock along the island's edge, down into the sea
function cliffRocks() {
  const out = [];
  let n = 0;
  for (const [di, dk] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
      const v = g(i, k);
      if (v === OUT || v === SEAC || g(i + di, k + dk) !== OUT) continue;
      const h = (n++ * 2654435761) >>> 0;
      if (h % 7 !== 0) continue;
      const [x, z] = cellXZ(i, k);
      const s = 2.4 + (h % 5) * 0.6, top = Math.min(L(i, k), 0) - 0.4 - ((h >>> 4) % 4) * 0.5;
      const cx = x + di * s * 0.45, cz = z + dk * s * 0.45, reach = s * 0.95;
      if (Math.abs(cx) + reach > HX - 0.5 || Math.abs(cz) + reach > HZ - 0.5) continue;
      out.push({ x: x + di * s * 0.45, y: (SEA - 2 + top) / 2, z: z + dk * s * 0.45, w: s * 1.2, h: top - SEA + 2, d: s, ry: ((h >>> 8) % 100) / 100, c: ROCKS[h % 3], deco: true, noEdge: true, plain: true });
    }
  }
  return out;
}

// ---- A: the harbour ------------------------------------------------------------
const A_SITE = [
  ...crane(-86, -27, 2.2), ...crane(-62, -40, 2.0),
  // the quay's pilings over the bay
  ...[-108, -96, -84, -72, -60, -50].map((x) => slab(x - 0.8, x + 0.8, 4.4, 6.0, SEA - 1, -0.5, { c: CONCRETE[1], deco: true, noEdge: true })),
  ...crate(-92, -6), ...crate(-90.8, -6.2), ...crate(-91.4, -6.1, 1.2), ...crate(-58, -8), ...sacks(-70, -6), ...sacks(-68.7, -6.1),
  ...crate(-78, 1), ...crate(-64, 2.5),
];

// ---- B: the tank hall: a tall steel shed, three tanks, a catwalk round them ------
const HT = 12; // wall height
const B_SITE = [
  // walls with their openings: two doors onto mid (south), one west, one east, the catwalk door north
  slab(10, 14, -10.5, -10, 0, HT, { c: PLASTER[0] }), slab(20, 32, -10.5, -10, 0, HT, { c: PLASTER[0] }), slab(38, 43, -10.5, -10, 0, HT, { c: PLASTER[0] }),
  slab(14, 20, -10.5, -10, 3.4, HT, { c: PLASTER[0] }), slab(32, 38, -10.5, -10, 3.4, HT, { c: PLASTER[0] }),
  slab(10, 10.5, -37, -23, 0, HT, { c: PLASTER[0] }), slab(10, 10.5, -19, -10.5, 0, HT, { c: PLASTER[0] }), slab(10, 10.5, -23, -19, 3.2, HT, { c: PLASTER[0] }),
  slab(42.5, 43, -37, -30, 0, HT, { c: PLASTER[0] }), slab(42.5, 43, -26, -10.5, 0, HT, { c: PLASTER[0] }), slab(42.5, 43, -30, -26, 3.2, HT, { c: PLASTER[0] }),
  slab(10.5, 24, -37, -36.5, 0, HT, { c: PLASTER[0] }), slab(29, 42.5, -37, -36.5, 0, HT, { c: PLASTER[0] }),
  slab(24, 29, -37, -36.5, 0, FH, { c: PLASTER[0] }), slab(24, 29, -37, -36.5, FH + 2.8, HT, { c: PLASTER[0] }),
  // the yellow frame on the front and the roof
  ...[20, 26.5, 32].map((x) => slab(x - 0.3, x + 0.3, -10.9, -10.5, 0, HT + 0.4, { c: YELLOW, noEdge: true })),
  slab(9.6, 43.4, -10.9, -10.5, HT - 1.0, HT - 0.4, { c: YELLOW, noEdge: true }),
  slab(10, 43, -37, -10, HT, HT + 0.4, { c: STEEL, noEdge: true }),
  { x: 26.5, y: HT + 0.4 + 1.8, z: -23.5, w: 34.2, h: 3.6, d: 28.2, roof: true, deco: true, c: TERRA },
  // the catwalk (B heaven): along the north wall and down both sides, stairs to the floor
  slab(10.5, 42.5, -36.5, -33.5, FH - 0.3, FH, { c: YELLOW, noEdge: true }),
  slab(10.5, 13.5, -33.5, -22, FH - 0.3, FH, { c: YELLOW, noEdge: true }), slab(39.5, 42.5, -33.5, -22, FH - 0.3, FH, { c: YELLOW, noEdge: true }),
  ...stair([10.5, 13.5, -22, -15], '-z', 0, FH, STEEL), ...stair([39.5, 42.5, -22, -15], '-z', 0, FH, STEEL),
  ...railing(13.5, -33.5, 39.5, -33.5, FH, YELLOW), ...railing(13.5, -33.5, 13.5, -22, FH, YELLOW), ...railing(39.5, -33.5, 39.5, -22, FH, YELLOW),
  ...[[13, -33.6], [13, -22.4], [40, -33.6], [40, -22.4], [26.5, -33.8]].map(([x, z]) => slab(x - 0.2, x + 0.2, z - 0.2, z + 0.2, 0, FH - 0.3, { c: YELLOW, noEdge: true })),
  // three tanks
  ...tank(20, -27.5, Math.PI), ...tank(33, -27.5, 0), ...tank(26.5, -17.5, 0),
  ...sacks(17, -14), ...sacks(18.3, -14.1), ...sacks(36, -14, 0, Math.PI / 2), ...crate(26.5, -31.5), ...crate(27.7, -31.6), barrel(30.5, -22), barrel(22.5, -21.8),
  put('sw_conveyor', 26.5, -35.4, 0, 0, YELLOW), put('sw_belt', 26.5, -35.4, 0, 0, DARK, { plain: true }),
  { x: 26.5, y: 1.2, z: -35.4, w: 6.1, h: 2.4, d: 1.3, hidden: true },
];

// ---- mid: the salt pools, the canal under the bridge ------------------------------
const MID = [
  ...POOLS.map(([x0, x1, z0, z1]) => slab(x0, x1, z0, z1, POOL_Y, POOL_Y + 0.05, { c: SALT, deco: true, noEdge: true, plain: true })),
  ...planter(-20, -7.5), ...planter(34.5, 9.5), ...planter(-20, 10), ...planter(40, -6),
  ...crate(-24, 12), ...crate(-25.2, 11.6), ...crate(44, 13), ...crate(45.2, 12.8), ...crate(44.6, 13, 1.2), ...sacks(0, 11), ...sacks(1.3, 11.1),
  // the canal: water over its bed, the bridge truss on its north wall
  slab(...CANAL, CANAL_Y, CANAL_Y + 0.3, { c: CANALW, deco: true, noEdge: true, plain: true }),
  ...[-6, 10].map((x) => slab(x - 0.3, x + 0.3, 18.6, 19.2, CANAL_Y, 0, { c: STEEL, noEdge: true, deco: true })),
  slab(-9, 13, 18.6, 19.2, -1.2, -0.5, { c: STEEL, noEdge: true, deco: true }),
  ...banner(-7.5, 19.3, -0.4), ...banner(11.5, 19.3, -0.4),
];

/**
 * A spawn wall: plaster on a stone footing under a stone coping, two banners on the spawn's side.
 * Each spawn has one across the mid avenue, so nobody can see into a spawn from the other
 * side (the avenue runs straight from one spawn to the other); the ways out are round its ends.
 */
function spawnWall(x0, x1, z0, z1, y, h, faceZ) {
  return [
    slab(x0, x1, z0, z1, y, y + 0.4, { c: STONE2, noEdge: true }),
    slab(x0 + 0.1, x1 - 0.1, z0 + 0.1, z1 - 0.1, y + 0.4, y + h - 0.4, { c: PLASTER[0], noEdge: true }),
    slab(x0 - 0.1, x1 + 0.1, z0 - 0.1, z1 + 0.1, y + h - 0.4, y + h, { c: STONE, noEdge: true }),
    ...banner(x0 + (x1 - x0) * 0.25, faceZ, y + h - 0.5), ...banner(x0 + (x1 - x0) * 0.75, faceZ, y + h - 0.5),
  ];
}

// ---- T: the spawn yard and the warehouses ------------------------------------------
const T_SIDE = [
  ...spawnWall(-5, 11, 37, 38, TL, 4, 38.04),
  slab(10.6, 13, 41, 49.5, TL, TL + 3.45, { hidden: true }),
  put('sw_truck', 11.8, 45.1, 0, TL, 0xf4f2ec, { plain: true }), put('sw_truckdark', 11.8, 45.1, 0, TL, 0x2e3237, { plain: true }),
  ...crate(-4, 40.5, TL), ...crate(-2.8, 40.7, TL), ...crate(-3.4, 40.6, TL + 1.2), 
  ...sacks(-30, 40, TL), ...sacks(-28.7, 40.1, TL), ...crate(46, 44, TL), ...crate(47.2, 44.2, TL), ...crate(60, 36, TL),
];

// ---- CT: the headquarters with the control tower ------------------------------------
const HQT = FH + 7.0; // the headquarters' roof
const CT_SIDE = [
  ...spawnWall(-3, 9, -47.5, -46.5, FH, 3.6, -46.46),
  slab(HQ[0], HQ[1], HQ[2], HQ[3], BASE, HQT, { c: PLASTER[2] }),
  slab(HQ[0] - 0.1, HQ[1] + 0.1, HQ[2] - 0.1, HQ[3] + 0.1, HQT - 0.3, HQT + 0.1, { c: STONE, noEdge: true, deco: true }),
  slab(HQ[0] + 3, HQ[1] - 3, HQ[2] + 1, HQ[3] - 1, HQT, HQT + 3.6, { c: PLASTER[0] }), // the control tower
  slab(HQ[0] + 2.6, HQ[1] - 2.6, HQ[2] + 0.6, HQ[3] - 0.6, HQT + 3.6, HQT + 3.9, { c: 0xb94a3c }),
  slab(HQ[0] + 3.2, HQ[1] - 3.2, HQ[2] + 1.2, HQ[3] - 1.2, HQT + 3.9, HQT + 5.8, { c: 0x6fb8d6 }),
  slab(HQ[0] + 2.8, HQ[1] - 2.8, HQ[2] + 0.8, HQ[3] - 0.8, HQT + 5.8, HQT + 6.3, { c: PLASTER[0] }),
  put('pz_doorframe', 1.5, HQ[3], 0, FH, STONE), put('pz_door', 1.5, HQ[3], 0, FH, DOOR),
  ...[-2, 5].flatMap((x) => [put('pz_winframe', x, HQ[3], 0, FH + 1.0, STONE), put('pz_winglass', x, HQ[3], 0, FH + 1.0, GLASS, { plain: true }),
    put('pz_winframe', x, HQ[3], 0, FH + 4.2, STONE), put('pz_winglass', x, HQ[3], 0, FH + 4.2, GLASS, { plain: true })]),
  ...banner(-3.2, HQ[3] + 0.04, HQT - 0.4), ...banner(6.2, HQ[3] + 0.04, HQT - 0.4),
  put('sw_compass_ring', 2, -54, 0, FH, 0x8f8070, { plain: true }), put('sw_compass_star', 2, -54, Math.PI / 8, FH, 0xc9a46e, { plain: true }),
  ...crate(19, -58, FH), ...crate(20.2, -58.3, FH), ...crate(19.6, -58.1, FH + 1.2), ...crate(-4.5, -51, FH), ammo(13, -57, FH),
];

// ---- C: the lighthouse quarter (after the overview) ----------------------------------
// The compass plaza stands a storey over the street on a podium, an arcade in
// its front; two stairs up from the mid street on its west, a stair down the
// cliff on the east. Across its north side the gate block: the gate (C hell)
// through to the terrace behind, the balcony on top (C heaven) before the house
// with the three-arch loggia, the lighthouse at its east end. On the east of
// the plaza a hall with a big arch, on the cliff edge.
const PZ = [66, 95, -14, 12]; // the plaza
const C_SITE = [
  // the terrace behind (the defenders' way in from the CT strip), at FH
  slab(60, 106, -42, -26, BASE, FH - 0.3, { c: WARM, noEdge: true }), slab(60, 106, -42, -26, FH - 0.3, FH, { floor: true, noEdge: true, c: PAVE }),
  // its open edges over the sea, north and east
  ...balustrade(60, -41.83, 106, -41.83, FH), ...balustrade(105.83, -41.66, 105.83, -26, FH),
  // the gate block (FH..CU), the underpass x 76..84 through it
  slab(66, 76, -26, -14, BASE, CU, { c: WARM, noEdge: true }), slab(84, 106, -26, -14, BASE, CU, { c: WARM, noEdge: true }),
  slab(76, 84, -26, -14, BASE, FH - 0.3, { c: WARM, noEdge: true }), slab(76, 84, -26, -14, FH - 0.3, FH, { floor: true, noEdge: true, c: PAVE }),
  slab(76, 84, -26, -14, FH + 4.2, CU, { c: WARM, noEdge: true }),
  slab(76, 76.06, -26, -14.05, FH, FH + 4.2, { c: SHADE, deco: true, noEdge: true }), slab(83.94, 84, -26, -14.05, FH, FH + 4.2, { c: SHADE, deco: true, noEdge: true }),
  slab(76, 84, -26, -14.05, FH + 4.14, FH + 4.2, { c: SHADE2, deco: true, noEdge: true }),
  // the podium under the plaza (the arcade in its front, x 70..90) and the east hall's podium
  slab(PZ[0], PZ[1], PZ[2], 9, BASE, FH - 0.3, { c: WARM, noEdge: true }),
  slab(PZ[0], 70, 9, PZ[3], BASE, FH - 0.3, { c: WARM, noEdge: true }), slab(90, PZ[1], 9, PZ[3], BASE, FH - 0.3, { c: WARM, noEdge: true }),
  slab(95, 113, -14, 8, BASE, FH - 0.3, { c: WARM, noEdge: true }),
  slab(PZ[0], PZ[1], PZ[2], PZ[3], FH - 0.3, FH, { floor: true, noEdge: true, c: PAVE }), slab(95, 113, -14, 8, FH - 0.3, FH, { floor: true, noEdge: true, c: PAVE }),
  slab(70, 90, 9, 11.5, 2.4, FH - 0.3, { c: SHADE, noEdge: true }), slab(70, 90, 11.5, 12, 2.4, FH - 0.3, { hidden: true }),
  put('sw_c_loggia', 80, 12, 0, -0.6, STONE),
  ...[[70, 71.6], [75.2, 78.2], [81.8, 84.8], [88.4, 90]].map(([a, b]) => slab(a, b, 11.35, 12, 0, 2.4, { hidden: true })),
  slab(PZ[0], 113, 11.85, 12.15, FH - 0.3, FH, { c: STONE2, deco: true, noEdge: true }),
  ...banner(92.5, 12.04, FH - 0.35), ...[[68, 12], [93.5, 12]].flatMap(([x, z]) => [put('pz_winframe', x, z, 0, 0.6, STONE2), put('pz_winglass', x, z, 0, 0.6, GLASS, { plain: true })]),
  // up from the mid street: two stairs along the podium's west face
  ...stair([56, 66, -8, -4], '+x', 0, FH, STONE2), ...stair([56, 66, 4, 8], '+x', 0, FH, STONE2),
  // down the cliff on the east: a stair from the hall's podium to the street, a parapet on the sea side
  ...stair([108, 112, 8, 18], '-z', 0, FH, STONE2), ...parapet([112, 112.45, 8, 18], '-z', 0, FH),
  // the balustrade round the plaza
  ...balustrade(66, 12, 113, 12, FH), ...balustrade(66, -14, 66, -8, FH), ...balustrade(66, -4, 66, 4, FH), ...balustrade(66, 8, 66, 12, FH),
  ...balustrade(113, -14, 113, 8, FH), ...balustrade(106, -14, 113, -14, FH),
  // the gate, its banners and lamps
  put('sw_c_arch', 80, -14, 0, FH, STONE), put('sw_c_archtrim', 80, -14, 0, FH, STONE2),
  slab(74, 76, -14, -13.5, FH, FH + 4.2, { hidden: true }), slab(84, 86, -14, -13.5, FH, FH + 4.2, { hidden: true }), slab(76, 84, -14, -13.5, FH + 3.6, FH + 4.2, { hidden: true }),
  slab(66, 106, -14.15, -13.85, CU - 0.3, CU, { c: STONE2, deco: true, noEdge: true }),
  ...banner(72, -13.96, CU - 0.35), ...banner(88, -13.96, CU - 0.35), lamp(73.6, -14, FH + 2.4), lamp(86.4, -14, FH + 2.4),
  // up to the balcony: a stair from the plaza (west), a stair from the terrace (east)
  ...stair([66, 70, -14, -3], '-z', FH, CU - FH, STONE2), ...stair([99, 104, -36, -26], '+z', FH, CU - FH, STONE2),
  // the balcony: balustrades round it
  ...balustrade(70, -14, 106, -14, CU), ...balustrade(66, -26, 66, -14, CU), ...balustrade(106, -26, 106, -14, CU),
  ...balustrade(66, -26, 70, -26, CU), ...balustrade(90, -26, 99, -26, CU), ...balustrade(104, -26, 106, -26, CU),
  // the house on the balcony: a three-arch loggia in front, a tiled roof
  slab(70, 90, -26, -20, CU, CU + 4.6, { c: PLASTER[2], noEdge: true }),
  put('sw_c_loggia', 80, -18, 0, CU, PLASTER[0]),
  ...[[70, 71.6], [75.2, 78.2], [81.8, 84.8], [88.4, 90]].map(([a, b]) => slab(a, b, -18.65, -18, CU, CU + 4.6, { hidden: true })),
  slab(70, 90, -18.65, -18, CU + 3.7, CU + 4.6, { hidden: true }), slab(70, 90, -20, -18.65, CU + 4.25, CU + 4.6, { c: PLASTER[0], noEdge: true }),
  { x: 80, y: CU + 4.6 + 1.2, z: -22, w: 21, h: 2.4, d: 9, roof: true, deco: true, c: TERRA },
  put('pz_doorframe', 80, -20, 0, CU, STONE2), put('pz_door', 80, -20, 0, CU, DOOR),
  // the lighthouse at the east end of the balcony
  slab(97.8, 104.2, -23.2, -16.8, CU, CU + 24, { hidden: true }),
  put('sw_lhbase', 101, -20, 0, CU, STONE), put('sw_lighthouse', 101, -20, 0, CU, 0xf6f3ec, { plain: true }),
  put('sw_lhred', 101, -20, 0, CU, 0xc8413a, { plain: true }), put('sw_lhglass', 101, -20, 0, CU, 0x9fd6e8, { plain: true }),
  // the hall on the east of the plaza: a big arch onto it, a hip roof
  slab(98, 110, -13, -12.6, FH, FH + 4.2, { c: PLASTER[0], noEdge: true }), slab(98, 110, 2.6, 3, FH, FH + 4.2, { c: PLASTER[0], noEdge: true }),
  slab(109.6, 110, -12.6, 2.6, FH, FH + 4.2, { c: PLASTER[0], noEdge: true }), slab(98, 110, -13, 3, FH + 4.2, FH + 4.6, { c: PLASTER[0], noEdge: true }),
  { x: 104, y: FH + 4.6 + 1.1, z: -5, w: 12.8, h: 2.2, d: 16.8, roof: true, deco: true, c: TERRA },
  put('sw_c_arch', 98, -5, -Math.PI / 2, FH, PLASTER[0]), put('sw_c_archtrim', 98, -5, -Math.PI / 2, FH, STONE2),
  slab(97.5, 98, -13, -9, FH, FH + 4.2, { hidden: true }), slab(97.5, 98, -1, 3, FH, FH + 4.2, { hidden: true }), slab(97.5, 98, -9, -1, FH + 3.6, FH + 4.2, { hidden: true }),
  slab(97.5, 98, -13, -11, FH, FH + 4.2, { c: PLASTER[0], noEdge: true }), slab(97.5, 98, 1, 3, FH, FH + 4.2, { c: PLASTER[0], noEdge: true }),
  ...crate(107, -11, FH), ...crate(107.2, -9.7, FH), ...sacks(101, -11.5, FH),
  // the rock behind the quarter, pines on top
  ...[['sw_cliff3', 66, -53, 0.4, 24.7], ['sw_cliff2', 73, -51.5, 2.1, 15.5], ['sw_cliff1', 80, -54, 1.2, 22.6], ['sw_cliff2', 87, -52, 4.0, 15.5],
    ['sw_cliff3', 94, -54.5, 2.8, 24.7], ['sw_cliff1', 101, -53, 5.1, 22.6], ['sw_cliff2', 107, -55, 0.9, 15.5]]
    .flatMap(([name, x, z, ry, top], i) => [put(name, x, z, ry, 0, ROCKS[i % 3], { plain: true }), ...(i % 3 === 2 ? [] : pine(x + 0.8, z + 0.6, top - 2.2))]),
  { x: 87, y: 10, z: -52.5, w: 44, h: 20, d: 6, hidden: true },
  // the plaza: the compass rose, planters, crates
  put('sw_compass_ring', 80, -1, 0, FH, 0x9a8170, { plain: true }), put('sw_compass_star', 80, -1, Math.PI / 8, FH, 0xc9a46e, { plain: true }),
  ...planter(71.6, -12.9, 0, FH), ...planter(88.4, -12.9, 0, FH), ...planter(68.5, 1, Math.PI / 2, FH), ...planter(92, 9, 0, FH),
  ...crate(70, 7, FH), ...crate(71.3, 7.2, FH), ...crate(70.6, 7.1, FH + 1.2), ammo(73, 8.6, FH),
  ...crate(90, -6, FH), ...crate(91.3, -6.2, FH), ammo(92, -4.3, FH, 1), ...crate(84, 6.5, FH), ...crate(74, -7, FH),
  // the balcony and the terrace behind
  ...crate(68, -24, CU), ...crate(69.3, -24.2, CU), ...sacks(93, -22, CU), ...sacks(94.3, -22.1, CU),
  ...crate(72, -31, FH), ...crate(73.3, -31.2, FH), ...crate(88, -38, FH), barrel(64, -30, FH),
  // the street under the plaza: a grass bed with pines, crates by the arcade
  slab(96, 106, 15, 20, 0, 0.8, { c: STONE2, noEdge: true }), slab(96.2, 105.8, 15.2, 19.8, 0.8, 0.86, { c: GRASS, deco: true, noEdge: true, plain: true }),
  ...pine(98.5, 17.5, 0.8), ...pine(103.5, 17.4, 0.8),
  ...crate(76, 15), ...crate(77.3, 15.2), ...crate(76.7, 15.1, 1.2), ammo(64, 16),
  // the cliff under the east side, down into the sea
  ...[[114.5, -36], [114.5, -24], [114.5, -12], [114.5, 0], [114.5, 12]].map(([x, z], i) => put('sw_cliff2', x - 6, z, i * 1.3, (z < 8 ? FH : 0) - 16.3, ROCKS[i % 3], { plain: true })),
];

// ---- the setup line (before each round): the defenders may not cross it ----------------
// (the user's red line: the north edge of the quay at A, the south wall of the
// tank hall at B, round the west and south of the C plaza)
const prepWall = (x0, x1, z0, z1) => slab(x0, x1, z0, z1, -4, 14, { hidden: true });
const PREP = [
  prepWall(-112, -28, -2.7, -2.3), prepWall(-28.6, -27.6, -9.7, -2.3), prepWall(-28, 65.7, -9.7, -9.3),
  prepWall(65.3, 65.7, -9.3, 12.7), prepWall(65.7, 115, 12.3, 12.7),
];

const SHELL = [
  { x: 0, y: 10, z: HZ - 0.5, w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: 0, y: 10, z: -(HZ - 0.5), w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: HX - 0.5, y: 10, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
  { x: -(HX - 0.5), y: 10, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
];

// the sea all round, a cargo ship moored west of the harbour (drawn only)
const FAR = [
  slab(-HX - 400, HX + 400, -HZ - 400, HZ + 400, SEA - 0.2, SEA, { c: WATER, deco: true, noEdge: true, plain: true }),
  slab(-150, -122, -32, -18, SEA - 1, SEA + 5, { c: 0x8c3b34, deco: true, noEdge: true, plain: true }),
  slab(-150, -122, -32, -18, SEA + 5, SEA + 6.2, { c: WHITE, deco: true, noEdge: true, plain: true }),
  slab(-148, -140, -30, -20, SEA + 6.2, SEA + 13, { c: WHITE, deco: true, noEdge: true, plain: true }),
  ...[[-134, -27, 0], [-128, -27, 1], [-134, -23, 2], [-128, -23, 3], [-131, -25, 1]].map(([x, z, c], i) => slab(x - 2.9, x + 2.9, z - 1.2, z + 1.2, SEA + 6.2 + (i === 4 ? 2.6 : 0), SEA + 8.8 + (i === 4 ? 2.6 : 0), { c: CONT[c], deco: true, noEdge: true, plain: true })),
];

export const SALTWORKS = {
  label: 'SALTWORKS',
  note: 'BOMB: a cliffside salt refinery — harbour, tank hall, lighthouse',
  roundTime: 60,
  layout: {
    size: SX,
    depth: SZ,
    asym: true,
    grid: false,
    color: PLASTER[0],
    floorColor: 0xb9b3a8, // concrete
    edgeColor: 0xffe7b0,
    railStyle: { c: STEEL }, // stair rails as steel railings, like the quay's
    sky: { top: 0x3f8fe0, horizon: 0xd6ecfa, below: 0x2fa9c6, fog: [160, 620] },
    surface: true,
    killY: SEA - 0.5, // in the sea
    hill: { x: 7, z: 9.5, r: 7, y0: -0.5, y1: 3 },
    sites: [
      { x: -62, z: -18, r: 9 },
      { x: 26.5, z: -23, r: 7 },
      { x: 80, y: FH, z: -1, r: 9 },
    ],
    bombSpawns: {
      attack: [[-3, 8, 40, 57]], // behind the spawn wall
      defend: [[-4, 21, -59, -49]],
    },
    prepTime: 10,
    prepWalls: PREP, // solid for the defenders during the setup only
    pickups: [{ x: -26, y: 0, z: 2 }, { x: 48, y: 0, z: 2 }],
    far: FAR,
    // no neon edge lines on this map: stone and plaster, not panels
    boxes: [...SHELL, ...GROUND, ...STAIRWAYS, ...buildings(), ...T_SIDE, ...A_SITE, ...CT_SIDE, ...B_SITE, ...MID, ...C_SITE, ...edgeRails(), ...cliffRocks()]
      .map((b) => (b.noEdge || b.hidden ? b : { ...b, noEdge: true })),
    spawns: [
      { x: 3, y: TL, z: 46, yaw: 0 },
      { x: 8, y: FH, z: -53, yaw: Math.PI },
    ],
  },
};
export const SALT_PLAN_DEBUG = { grid, lvl, NX, NZ, STAIRS };
