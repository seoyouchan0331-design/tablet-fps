/**
 * SALTWORKS — an original coastal salt refinery on sea cliffs, 230 x 130 m,
 * built for BOMB from the user's concept art (an overview, a top-down plan,
 * the harbour, the tank hall, the lighthouse plaza, the mid bridge, the
 * canal walk, both spawns, a prop sheet). Not point-symmetric: attackers and
 * defenders have different jobs (layout.asym).
 *
 * World: x east, z south (the plan's "down"). T (attackers) spawn on the
 * beach at the south, CT (defenders) on the cliff top at the north.
 *
 *   T spawn      beach warehouses, x -20..28, z 40..62; a wall of houses
 *                between it and mid (no sight line from mid into the spawn)
 *   A  harbour   x -100..-56, z -44..-4: container stacks, two cranes, the
 *                sea on two sides. A long: the quay along the bay, 48 m
 *                straight. A short: an L from mid. Heaven: the dock office
 *                balcony on the east side
 *   B  tank hall x 15..46, z -38..-12: four salt tanks, a catwalk along the
 *                north wall (heaven) the defenders reach straight from their
 *                spawn. B main: a door from mid. B lower: the canal walk and
 *                a tunnel under mid, up a stair into the B link room
 *   C  lighthouse x 60..100, z -22..16: a paved plaza under a balcony
 *                (heaven, hell under it) with a stair at each end; C long
 *                from the T side, C link from mid
 *   mid          x -26..48, z -9..19: three salt pools (knee-high dykes),
 *                the bridge over the canal, CT mid down from the cliff
 *
 * Everything that is not a walk area is a building (the plan's walk areas
 * are rasterised, the rest cut into blocks), as in PIAZZA.
 */
import { prop } from './shapes.js';

const SX = 230, SZ = 130;
const HX = SX / 2, HZ = SZ / 2;
const FH = 3.2; // the upper level: cliff top, catwalks, balconies
const HC = 4.8; // the C terrace: the balcony over the plaza (after the concept: a full storey up)
const LOW = -3.2; // the canal and the tunnel under mid
const SEA = -3.9; // sea level (drawn): well below the quays (the kill line is just under it)
const DYKE = 0.4; // salt pool dykes: knee-high, a step over (bots walk it)

// palette (the concept art)
const PLASTER = [0xece5d8, 0xe6ddcc, 0xf0ebe2, 0xe2d6c2];
const TERRA = 0xc8643f, STONE = 0xd9cfbe, ROCK = 0xb3a49c, STEEL = 0x8d969f, YELLOW = 0xe2b02e;
const WATER = 0x2fa9c6, CANAL = 0x45b9c9, SALT = 0xf3f5f6, WOOD = 0xb98a52;
const CONT = [0xb9483b, 0x3f66aa, 0x6f8a4b];
const ROCKS = [0xa99a92, 0xb8aaa2, 0x9a8b84];

// ---- the plan: walkable ground [x0, x1, z0, z1]
const WALK = [
  // T side
  [-20, 28, 40, 62], // T spawn yard
  [-60, -20, 52, 60], // west street
  [-60, -52, 6, 52], // A main alley, north to the quay
  [-100, -52, -4, 6], // the quay: A long
  [28, 74, 44, 52], // east street
  [66, 74, 16, 44], // C long
  [-14, -8, 19, 32], [-20, -8, 32, 36], [-20, -14, 36, 40], // west canal lane, a jog at the spawn end
  [15, 22, 19, 32], [15, 28, 32, 36], [22, 28, 36, 40], // east canal lane, a jog
  [9, 15, 33, 35], // the canal stair's landing
  // A
  [-100, -56, -44, -4], // the harbour yard (site)
  [-56, -44, -22, -14], [-44, -26, -14, -8], // A short and A link (an L)
  [-70, -8, -52, -44], // A rotation (CT -> A)
  // mid
  [-26, 48, -9, 19], // mid plaza and the bridge over the canal
  [-12, -4, -44, -9], // CT mid, down from the rotation
  [48, 60, 8, 16], // C link: into the street under the C podium
  [0, 15, -26, -9], // B link room
  // B
  [15, 46, -38, -9], // the tank hall (and its south door)
  // C
  [54, 100, 8, 16], // the street under the plaza
  [96, 100, -2, 8], // the cliff stair
];
// raised or sunken, built by hand (the raster leaves them alone)
const MANUAL = [
  [-8, 26, -63, -46], // CT spawn on the cliff top
  [18, 24, -46, -42], [18, 32, -42, -38], // the garage: CT -> B catwalk, one bend
  [26, 70, -54, -46], // cliff road east
  [54, 107, -46, -2], // the C terrace and plaza (HC), the upper block (U), the east hall
  [54, 96, -2, 8],
  [-56, -44, -34, -22], // dock office upper floor (A heaven)
  [-8, 15, 19, 33], // the canal
  [9, 15, -13, 19], // the tunnel under mid (its stair is in the B link room)
];
// the island (cliffs) inside the bounds: everything else is the sea, a hole
// you fall through (the bay by the quay, the north harbour, the open coast)
const ISLAND = [
  [-100, -48, -44, 6], // the harbour pier
  [-72, 100, -56, 6], // the main body
  [100, 107, -56, -2], // the lighthouse terrace and the east hall
  [-12, 30, -65, -56], // the CT cliff top
  [-62, 84, 6, 64], // the T side
  [-74, -62, 30, 64], // the south-west rocks
  [84, 100, 6, 46], // the south-east rocks
];
// solid landmarks placed by hand (not raster houses)
const LIGHTHOUSE = { x: 94, z: -24, r: 4.2 };
const HILL = [70, 107, -56, -46]; // the rock behind the C terrace, pines on top
const TOWER = { x0: 2, x1: 16, z0: -63, z1: -57 }; // the control tower on the CT cliff
// walk areas standing on the upper level (for their sea railings)
const C_HIGH = [[54, 107, -46, -2], [54, 96, -2, 8], [58, 70, -54, -46]];
const NO_RAIL = [[96, 100, -2, 10]]; // the cliff stair (its own parapet)
const HIGH = [MANUAL[0], MANUAL[1], MANUAL[2], MANUAL[3], MANUAL[6]];
// the C zone's edges get a stone balustrade, not the yellow works railing
const STONE_EDGE = [[52, 108, -48, 17]];
const PAVED = [[54, 100, 8, 16]];

// ---- raster (0.5 m): 0 to be built, 1 walk, 2 manual, 3 sea, 4 landmark
const R = 2, NX = SX * R, NZ = SZ * R;
const grid = new Uint8Array(NX * NZ).fill(3);
const cell = (x, z) => [Math.round((x + HX) * R), Math.round((z + HZ) * R)];
function mark([x0, x1, z0, z1], v) {
  const [i0, k0] = cell(x0, z0), [i1, k1] = cell(x1, z1);
  for (let k = Math.max(0, k0); k < Math.min(NZ, k1); k++) for (let i = Math.max(0, i0); i < Math.min(NX, i1); i++) grid[k * NX + i] = v;
}
for (const r of ISLAND) mark(r, 0);
for (const r of WALK) mark(r, 1);
for (const r of MANUAL) mark(r, 2);
mark([TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1], 4);
mark(HILL, 4);
const g = (i, k) => (i < 0 || k < 0 || i >= NX || k >= NZ ? 3 : grid[k * NX + i]);

/** Greedy rectangles over the cells where test(i, k) holds. */
function rects(test) {
  const out = [];
  const used = new Uint8Array(NX * NZ);
  const free = (i, k) => test(i, k) && !used[k * NX + i];
  for (let k = 0; k < NZ; k++) {
    for (let i = 0; i < NX; i++) {
      if (!free(i, k)) continue;
      let i1 = i;
      while (i1 < NX && free(i1, k)) i1++;
      let k1 = k + 1;
      while (k1 < NZ) {
        let ok = true;
        for (let j = i; j < i1 && ok; j++) ok = free(j, k1);
        if (!ok) break;
        k1++;
      }
      for (let kk = k; kk < k1; kk++) for (let j = i; j < i1; j++) used[kk * NX + j] = 1;
      out.push({ x0: i / R - HX, x1: i1 / R - HX, z0: k / R - HZ, z1: k1 / R - HZ });
    }
  }
  return out;
}

const slab = (x0, x1, z0, z1, y0, y1, extra = {}) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });
const inRect = ([x0, x1, z0, z1], x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
const inAny = (list, x, z) => list.some((r) => inRect(r, x, z));
const cellXZ = (i, k) => [(i + 0.5) / R - HX, (k + 0.5) / R - HZ];
/** A kit prop, drawn only (its collider, if any, is a plain hidden box). */
const put = (name, x, z, ry, y, c, extra = {}) => ({ ...prop(name, x, z, ry, y, { deco: true }), c, noEdge: true, ...extra });

// ---- ground: one slab over the island with the canal and the B link stair
// cut out; under it a solid fill, except the canal and the tunnel (nothing
// falls out of a sunken walk); round it the cliff face down to the sea
const CANAL_R = [-8, 15, 19, 33];
const TUNNEL_R = [9, 15, -19, 19]; // the tunnel and the stair up into the B link room
const LINK_STAIR = [9, 15, -19, -13];
const land = (i, k) => grid[k * NX + i] !== 3;
const GROUND = [
  ...rects((i, k) => land(i, k) && !inAny([CANAL_R, LINK_STAIR, ...PAVED], ...cellXZ(i, k))).map((r) => slab(r.x0, r.x1, r.z0, r.z1, -0.5, 0, { floor: true, noEdge: true })),
  ...PAVED.map((r) => slab(...r, -0.5, 0, { floor: true, noEdge: true, c: 0xd9ccba })), // warm stone paving
  ...rects((i, k) => land(i, k) && !inAny([CANAL_R, TUNNEL_R], ...cellXZ(i, k))).map((r) => slab(r.x0, r.x1, r.z0, r.z1, LOW - 0.6, -0.5, { hidden: true })),
  ...rects((i, k) => land(i, k) && !inAny([CANAL_R, TUNNEL_R], ...cellXZ(i, k))).map((r) => slab(r.x0, r.x1, r.z0, r.z1, SEA - 3, -0.5, { c: ROCKS[2], deco: true, noEdge: true, plain: true })), // the cliff face
  slab(...CANAL_R, LOW - 0.5, LOW, { floor: true, noEdge: true }),
  slab(9, 15, -13, 19, LOW - 0.5, LOW, { floor: true, noEdge: true }),
];

// ---- the cliffs: broken rock along every edge of the island, from under the
// sea up to just below the ground (it never pokes up past a railing)
function cliffRocks() {
  const out = [];
  let n = 0;
  for (const [di, dk] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (let k = 0; k < NZ; k += 1) for (let i = 0; i < NX; i += 1) {
      if (g(i, k) === 3 || g(i + di, k + dk) !== 3) continue;
      const h = (n++ * 2654435761) >>> 0;
      if (h % 7 !== 0) continue; // about one rock every 3.5 m of edge
      const [x, z] = cellXZ(i, k);
      const s = 2.4 + (h % 5) * 0.6, top = -0.25 - ((h >>> 4) % 4) * 0.5;
      if (Math.abs(x) + s > HX - 0.5 || Math.abs(z) + s > HZ - 0.5) continue; // (inside the bounds)
      out.push({ x: x + di * s * 0.45, y: (SEA - 2 + top) / 2, z: z + dk * s * 0.45, w: s * 1.2, h: top - SEA + 2, d: s, ry: ((h >>> 8) % 100) / 100, c: ROCKS[h % 3], deco: true, noEdge: true, plain: true });
    }
  }
  return out;
}

// ---- sea railings: wherever a walk area meets the sea (runs merged)
function seaRails() {
  const out = [];
  const walk = (i, k) => g(i, k) === 1 || g(i, k) === 2;
  const yAt = (i, k) => (inAny(C_HIGH, ...cellXZ(i, k)) ? HC : inAny(HIGH, ...cellXZ(i, k)) ? FH : 0);
  const rail = (x0, z0, x1, z1, y) => (inAny(STONE_EDGE, (x0 + x1) / 2, (z0 + z1) / 2) ? balustrade(x0, z0, x1, z1, y) : railing(x0, z0, x1, z1, y));
  // edges along x (between rows k and k + 1) and along z (between columns)
  for (const [di, dk] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const alongX = di === 0;
    const outer = alongX ? NZ : NX, inner = alongX ? NX : NZ;
    for (let a = 0; a < outer; a++) {
      let run = -1, ry = 0;
      for (let b = 0; b <= inner; b++) {
        const i = alongX ? b : a, k = alongX ? a : b;
        const on = b < inner && walk(i, k) && g(i + di, k + dk) === 3 && !inAny(NO_RAIL, ...cellXZ(i, k));
        const y = on ? yAt(i, k) : 0;
        if (run >= 0 && (!on || y !== ry)) {
          // the edge line sits between this cell and the sea, the rail just inside it
          if (alongX) {
            const z = (dk > 0 ? a + 1 : a) / R - HZ - dk * 0.1;
            out.push(...rail(run / R - HX, z, b / R - HX, z, ry));
          } else {
            const x = (di > 0 ? a + 1 : a) / R - HX - di * 0.1;
            out.push(...rail(x, run / R - HZ, x, b / R - HZ, ry));
          }
          run = -1;
        }
        if (on && run < 0) { run = b; ry = y; }
      }
    }
  }
  return out;
}

// ---- facades: on every house face that looks onto a street, a window bay
// every 4 m on each floor (stone frame, glass), a door in the middle bay of
// a long face, a downpipe now and then (the PIAZZA facade kit)
const GLASS = 0x2a3036, DOOR = 0x7a5533;
const walkAt = (x, z) => { const [i, k] = cell(x, z); return g(i, k) === 1; };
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
      if (walkAt(px + f.o[0], pz + f.o[1])) bays.push([px, pz, j]);
    }
    if (!bays.length) return;
    const doorBay = bays.length >= 2 && (hash + fi) % 3 !== 0 ? bays[bays.length >> 1][2] : -1;
    for (const [px, pz, j] of bays) {
      if (j === doorBay) out.push(put('pz_doorframe', px, pz, f.ry, 0, STONE), put('pz_door', px, pz, f.ry, 0, DOOR));
      else out.push(put('pz_winframe', px, pz, f.ry, 1.0, STONE), put('pz_winglass', px, pz, f.ry, 1.0, GLASS, { plain: true }));
      for (let y = 4.0; y + 2.2 < top; y += 3.2) out.push(put('pz_winframe', px, pz, f.ry, y, STONE), put('pz_winglass', px, pz, f.ry, y, GLASS, { plain: true }));
    }
    if ((hash + fi) % 4 === 1) {
      const [px, pz] = f.p(f.len - 0.4);
      if (walkAt(px + f.o[0], pz + f.o[1])) out.push(put('pz_drain6', px, pz, f.ry, 0, 0x6a6660));
    }
  });
  return out;
}

// ---- buildings: every free block, cut into houses about 11 m across
// (heights vary house by house; some have a tiled hip roof, some a flat one)
function houses() {
  const out = [];
  let n = 0;
  for (const b of rects((i, k) => grid[k * NX + i] === 0)) {
    const W = b.x1 - b.x0, D = b.z1 - b.z0;
    if (W < 0.25 || D < 0.25) continue;
    const nx = Math.max(1, Math.round(W / 11)), nz = Math.max(1, Math.round(D / 11));
    for (let a = 0; a < nx; a++) for (let c = 0; c < nz; c++) {
      const x0 = b.x0 + (W * a) / nx, x1 = b.x0 + (W * (a + 1)) / nx;
      const z0 = b.z0 + (D * c) / nz, z1 = b.z0 + (D * (c + 1)) / nz;
      const w = x1 - x0, d = z1 - z0;
      const h = (n * 2654435761) >>> 0; // a hash: the house's height and look
      n++;
      const north = (z0 + z1) / 2 < -30; // the cliff side: taller
      const top = (north ? 8.6 : 5.6) + (h % 4) * 1.3;
      const col = PLASTER[(h >>> 3) % PLASTER.length];
      out.push(slab(x0, x1, z0, z1, 0, top, { c: col, noEdge: true }));
      if (Math.min(w, d) < 2.4) continue;
      out.push(...facade(x0, x1, z0, z1, top, h));
      out.push(slab(x0 - 0.12, x1 + 0.12, z0 - 0.12, z1 + 0.12, top - 0.3, top, { c: STONE, noEdge: true, deco: true }));
      if (Math.min(w, d) >= 3 && (h >>> 5) % 4 !== 0) {
        const rw = w + 0.6, rd = d + 0.6, rh = Math.min(2.4, Math.min(rw, rd) * 0.3);
        out.push({ x: (x0 + x1) / 2, y: top + rh / 2, z: (z0 + z1) / 2, w: rw, h: rh, d: rd, roof: true, deco: true, c: TERRA });
      }
    }
  }
  return out;
}

// ---- pieces
/** A railing from (x0, z0) to (x1, z1) on y0: a hidden collider, a drawn yellow rail and posts. */
function railing(x0, z0, x1, z1, y0 = 0, c = YELLOW) {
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

/** A stone balustrade from (x0, z0) to (x1, z1) on y0: a hidden cover box, drawn bays and end piers (the PIAZZA kit). */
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
  const n = Math.round(rise / 0.2);
  const out = [{ ...slab(x0, x1, z0, z1, y0, y0 + rise), ramp: dir, hidden: true }];
  for (let i = 0; i < n; i++) {
    // step i spans from its front edge to the top of the flight (no gaps under it)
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

// the salt kit (tools/blender/saltkit.py): drawn only; the colliders are plain hidden boxes
const DARK = 0x3b4046, WHITE = 0xf1eee6;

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
/** A stone planter (its own collider) with a pine in it. */
const planter = (x, z, ry = 0) => [{ ...prop('planter', x, z, ry), c: STONE, noEdge: true }, put('pz_cypress', x, z, ry, 1.2, 0x4d7a3c, { plain: true })];
const barrel = (x, z) => ({ x, y: 0.5, z, w: 0.8, h: 1.0, d: 0.8, c: 0x5f7fa6, noEdge: true });
/** Salt sacks on a pallet, 1.2 x 1.25 x 1.0. */
const sacks = (x, z, y0 = 0, ry = 0) => [
  { x, y: y0 + 0.62, z, w: ry ? 1.0 : 1.2, h: 1.24, d: ry ? 1.2 : 1.0, hidden: true },
  put('sw_pallet', x, z, ry, y0, WOOD), put('sw_sacks', x, z, ry, y0, 0xeee7d6),
];

/** A dock crane: four legs (colliders), the gantry, house and jib drawn; ry turns the jib (0: toward +x). */
function crane(x, z, ry = 0) {
  const out = [];
  for (const [a, b] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) out.push({ x: x + a, y: 4, z: z + b, w: 1.0, h: 8, d: 1.0, hidden: true });
  out.push(put('sw_crane', x, z, ry, 0, YELLOW), put('sw_cranedark', x, z, ry, 0, DARK, { plain: true }));
  return out;
}

/** A salt tank r 2.6 on y0: an octagon of hidden boxes, the drum, bands and pipes drawn (pipes toward ry). */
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

// ---- T spawn
const T_SIDE = [
  // the truck by the warehouse door
  slab(4.1, 6.5, 45.9, 54.4, 0, 3.45, { hidden: true }),
  put('sw_truck', 5.3, 50, 0, 0, 0xf4f2ec, { plain: true }), put('sw_truckdark', 5.3, 50, 0, 0, 0x2e3237, { plain: true }),
  ...sacks(-10, 46), ...sacks(-8.6, 46.2), ...sacks(-9.3, 46.1, 1.24), ...sacks(18, 60.5, 0, Math.PI / 2),
  ...crate(-6, 44), ...crate(-4.8, 44.2), ...crate(-5.4, 44.1, 1.2), barrel(-16, 58), barrel(-15.1, 58.4),
  ...crate(14, 58), ...crate(15.3, 57.6), ...crate(22, 46), ...crate(23.2, 46.3), ...crate(22.6, 46.1, 1.2),
  ...crate(-40, 54), ...crate(-41.2, 57.5), barrel(-30, 58.5), barrel(40, 45), ...crate(52, 50.5), ...crate(53.2, 50.2),
  ...crate(-55, 30), ...crate(-57, 18), ...crate(-56.8, 19.3, 0), barrel(-53.5, 40),
  ...crate(70, 30), ...crate(68, 22.5), ...crate(71.6, 36),
];

// ---- A: the harbour
const A_SITE = [
  // the container wall between the quay and the yard: open only at the west end (A long's way in)
  ...container(-83, -5, 0, false, CONT[1]), ...container(-77, -5, 0, false, CONT[0]), ...container(-71, -5, 0, false, CONT[2]),
  ...container(-65, -5, 0, false, CONT[1]), ...container(-59, -5, 0, false, CONT[0]),
  ...container(-77, -5, 2.6, false, CONT[0]), ...container(-65, -5, 2.6, false, CONT[2]),
  // stacks in the yard: one, two and three high
  ...container(-88, -16, 0, true, CONT[0]), ...container(-88, -16, 2.6, true, CONT[1]),
  ...container(-76, -22, 0, false, CONT[1]), ...container(-70, -22, 0, false, CONT[0]), ...container(-73, -22, 2.6, false, CONT[2]),
  ...container(-63, -12, 0, true, CONT[2]),
  ...container(-82, -32, 0, false, CONT[0]), ...container(-82, -34.5, 0, false, CONT[1]), ...container(-82, -33.2, 2.6, false, CONT[0]),
  ...container(-66, -38, 0, true, CONT[1]),
  ...crate(-91, -7.6), ...crate(-89.8, -7.9), ...crate(-60, -28), ...crate(-61.2, -28.2), ...crate(-60.6, -28, 1.2),
  ...crate(-92, -40), ...crate(-70.5, -13), barrel(-97, -21), barrel(-96.5, -22), ...sacks(-75, -40), ...sacks(-73.7, -40.2), ...sacks(-74.4, -40.1, 1.24),
  // the cranes on the west edge, their booms over the sea
  ...crane(-95.5, -30, Math.PI), ...crane(-95.5, -12, Math.PI),
  // the dock office: upper floor (A heaven) with a balcony over the yard, a stair up from A short
  slab(-56, -44, -34, -22, 0, FH, { c: PLASTER[1] }),
  slab(-60, -56, -34, -22, FH - 0.35, FH, { c: STONE }),
  slab(-60, -59.6, -34, -33.6, 0, FH - 0.35, { c: STONE }), slab(-60, -59.6, -22.4, -22, 0, FH - 0.35, { c: STONE }),
  ...railing(-60, -34, -60, -22, FH), ...railing(-60, -34, -56, -34, FH), ...railing(-60, -22, -56, -22, FH),
  ...stair([-48, -44, -22, -16.4], '-z', 0, FH),
];

// ---- CT: the cliff top
const CT_SIDE = [
  slab(-8, 26, -63, -46, 0, FH, { c: ROCK }),
  slab(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1, FH, 13, { c: PLASTER[2] }), // the control tower
  slab(TOWER.x0 - 0.8, TOWER.x1 + 0.8, TOWER.z0 - 0.8, TOWER.z1 + 0.8, 13, 13.4, { c: 0xb94a3c }),
  slab(TOWER.x0 + 1, TOWER.x1 - 1, TOWER.z0 + 1, TOWER.z1 - 1, 13.4, 16.4, { c: 0x6fb8d6 }),
  slab(TOWER.x0 + 0.6, TOWER.x1 - 0.6, TOWER.z0 + 0.6, TOWER.z1 - 0.6, 16.4, 17, { c: PLASTER[0] }),
  ...stair([-13.6, -8, -52, -48], '+x', 0, FH),
  ...railing(-8, -48, -8, -46, FH),
  ...crate(-4, -49, FH), ...crate(-2.8, -49.3, FH), ...crate(20, -60, FH), ...crate(21.2, -59.8, FH), ...crate(20.6, -60, FH + 1.2),
  // the garage (raised floor) and the cliff road
  slab(18, 24, -46, -42, 0, FH, { c: ROCK }), slab(18, 32, -42, -38, 0, FH, { c: ROCK }),
  // the cliff road east, up a ramp to the C terrace
  slab(26, 50, -54, -46, 0, FH, { c: ROCK }), slab(50, 58, -54, -46, 0, FH, { c: ROCK }),
  { ...slab(50, 58, -54, -46, FH, HC), ramp: '+x', c: STONE },
  slab(58, 70, -54, -46, 0, HC, { c: STONE }),
  put('sw_compass_ring', 9, -52, 0, FH, 0x8f8070, { plain: true }), put('sw_compass_star', 9, -52, Math.PI / 8, FH, 0xc9a46e, { plain: true }),
];

// ---- B: the tank hall
const HALL = { x0: 15, x1: 46, z0: -38, z1: -12, top: 8.4, t: 0.5 };
const B_SITE = [
  // walls (door gaps: south door to mid, west door to the link room, the garage opening at the catwalk)
  slab(HALL.x0, 27, HALL.z1 - HALL.t, HALL.z1, 0, HALL.top, { c: PLASTER[0] }),
  slab(33, HALL.x1, HALL.z1 - HALL.t, HALL.z1, 0, HALL.top, { c: PLASTER[0] }),
  slab(27, 33, HALL.z1 - HALL.t, HALL.z1, 3.0, HALL.top, { c: PLASTER[0] }),
  slab(HALL.x0, HALL.x0 + HALL.t, HALL.z0, -24, 0, HALL.top, { c: PLASTER[0] }),
  slab(HALL.x0, HALL.x0 + HALL.t, -20, HALL.z1 - HALL.t, 0, HALL.top, { c: PLASTER[0] }),
  slab(HALL.x0, HALL.x0 + HALL.t, -24, -20, 2.8, HALL.top, { c: PLASTER[0] }),
  slab(HALL.x1 - HALL.t, HALL.x1, HALL.z0, HALL.z1 - HALL.t, 0, HALL.top, { c: PLASTER[0] }),
  slab(HALL.x0, 28, HALL.z0, HALL.z0 + HALL.t, 0, HALL.top, { c: PLASTER[0] }),
  slab(32, HALL.x1, HALL.z0, HALL.z0 + HALL.t, 0, HALL.top, { c: PLASTER[0] }),
  slab(28, 32, HALL.z0, HALL.z0 + HALL.t, FH + 2.8, HALL.top, { c: PLASTER[0] }),
  slab(28, 32, HALL.z0, HALL.z0 + HALL.t, 0, FH, { c: PLASTER[0] }),
  slab(HALL.x0, HALL.x1, HALL.z0, HALL.z1, HALL.top, HALL.top + 0.4, { c: STEEL }), // the roof
  { x: (HALL.x0 + HALL.x1) / 2, y: HALL.top + 0.4 + 1.6, z: (HALL.z0 + HALL.z1) / 2, w: HALL.x1 - HALL.x0 + 1, h: 3.2, d: HALL.z1 - HALL.z0 + 1, roof: true, deco: true, c: TERRA },
  // the catwalk (B heaven) along the north wall, stairs down at both ends
  slab(HALL.x0 + HALL.t, HALL.x1 - HALL.t, HALL.z0 + HALL.t, -34, FH - 0.3, FH, { c: YELLOW }),
  ...railing(19, -34, 42, -34, FH),
  ...stair([HALL.x0 + HALL.t, 19, -34, -28.4], '-z', 0, FH, STEEL),
  ...stair([42, HALL.x1 - HALL.t, -34, -28.4], '-z', 0, FH, STEEL),
  ...[17, 24, 31, 38].map((x) => slab(x, x + 0.4, -34.4, -34, 0, FH - 0.3, { c: YELLOW })), // posts
  // four tanks round the plant spot
  ...tank(22, -28.5, Math.PI), ...tank(39, -28.5, 0), ...tank(22, -18, Math.PI), ...tank(39, -18, 0),
  ...sacks(26, -32.5), ...sacks(27.3, -32.6), ...sacks(35, -14, 0, Math.PI / 2),
  put('sw_conveyor', 30.5, -36, 0, 0, YELLOW), put('sw_belt', 30.5, -36, 0, 0, DARK, { plain: true }),
  { x: 30.5, y: 1.2, z: -36, w: 6.1, h: 2.4, d: 1.3, hidden: true },
  ...crate(30.5, -31), ...crate(31.7, -31.2), ...crate(29, -16), barrel(26.5, -23), barrel(34.6, -22.4),
  // the B link room: the tunnel's stair comes up here (a wall round the well)
  ...stair(LINK_STAIR, '-z', LOW, -LOW, STONE),
  slab(8.6, 9, -19, -13, 0, 1.1, { c: STONE }), slab(8.6, 15, -12.6, -12.2, 0, 1.1, { c: STONE }),
  ...crate(3, -23), ...crate(4.2, -23.4), ...crate(3.6, -23.2, 1.2), barrel(2, -11),
];

// ---- mid: the salt pools, the bridge, the canal
const POOLS = [[-14, -4], [-3, 7], [17, 28]];
const MID = [
  ...POOLS.flatMap(([x0, x1]) => [
    // 1 m dykes on whole metres: the walk graph stands a node on each, so bots step across
    slab(x0, x1, -4, -3, 0, DYKE, { c: STONE }), slab(x0, x1, 6, 7, 0, DYKE, { c: STONE }),
    slab(x0, x0 + 1, -3, 6, 0, DYKE, { c: STONE }), slab(x1 - 1, x1, -3, 6, 0, DYKE, { c: STONE }),
    slab(x0 + 1, x1 - 1, -3, 6, 0, 0.06, { c: SALT, deco: true, noEdge: true }),
  ]),
  ...planter(-22, 16), ...planter(34, 16), ...planter(-6, -7.5, Math.PI / 2), ...planter(44, -1),
  // the bridge's balustrade over the canal and the tunnel mouth
  ...railing(-8, 19, 15, 19),
  ...railing(-8, 19, -8, 33), ...railing(15, 19, 15, 33),
  ...crate(-20, 10), ...crate(-21.2, 9.6), ...crate(40, -6), ...crate(41.2, -6.2), ...crate(40.6, -6, 1.2),
  ...crate(12, -6.5), ...crate(44, 12), barrel(-24, -7), ...sacks(-1, 9), ...sacks(0.3, 9.1), ...sacks(32, 9, 0, Math.PI / 2),
  // the canal: water over its west part, the walk along the east, a stair up to the landing
  slab(-8, 9, 19, 33, LOW, LOW + 0.25, { c: CANAL, deco: true, noEdge: true, plain: true }),
  ...stair([9, 15, 27.4, 33], '+z', LOW, -LOW, STONE),
  slab(-8, 15, 33, 33.4, LOW, 0, { c: STONE }),
  // the tunnel's walls under mid
  slab(8.6, 9, -13, 19, LOW, -0.5, { c: STONE }), slab(15, 15.4, -13, 19, LOW, -0.5, { c: STONE }),
  ...[-8, 0, 8, 16].map((z) => ({ x: 12, y: -0.7, z, w: 0.3, h: 0.3, d: 0.3, c: 0xffe2a0, deco: true, noEdge: true })), // lamps
];

// ---- C: the lighthouse plaza (after the overview: a plaza raised on the cliff)
// The compass plaza stands a full storey (HC) over the street, on a stone
// podium with an arcade in its front and a balustrade round its edge. Up from
// the street: a stair along the podium front (west) and a stair down the cliff
// edge (east). Across its north side the upper block (U): the gate in its face
// (C hell, red banners), a balcony on top (C heaven) in front of the house
// with the three-arch loggia; the lighthouse on its east end. On the east of
// the plaza a small hall with a big arch, on the cliff edge. Behind it all
// (the defenders' side) the terrace at HC and the pine-topped rock.
const U = HC + 4.4;
const STONE2 = 0xbfa47f, WARM = 0xe4d4ba, RED = 0xb8392f, BANNER = 0xf1e6cc, LEAF = 0x5c7f3e, PAVE = 0xd9ccba, GRASS = 0x7a9a4a;
const SHADE = 0x9a938b, SHADE2 = 0x76706a;
const shrubPlanter = (x, z, ry = 0, y0 = 0) => [{ ...prop('planter', x, z, ry, y0), c: STONE, noEdge: true }, put('sw_shrub', x, z, ry, y0 + 0.95, LEAF, { plain: true })];
const ammo = (x, z, y0 = 0, ry = 0) => ({ x, y: y0 + 0.45, z, w: ry ? 0.8 : 1.6, h: 0.9, d: ry ? 1.6 : 0.8, c: 0x5d6a48, noEdge: true });
const banner = (x, z, y, ry = 0) => [put('sw_banner', x, z, ry, y, RED, { plain: true }), put('sw_banneremb', x, z, ry, y, BANNER, { plain: true })];
const lamp = (x, z, y, ry = 0) => ({ ...prop('lantern', x, z, ry, y, { deco: true }), c: 0x3a3430 });
const pine = (x, z, y) => [put('sw_pine', x, z, x * 0.3, y, 0x4c7a3a, { plain: true }), put('sw_pinetrunk', x, z, 0, y, 0x6b4a30, { plain: true })];
/** A sloped stone parapet beside a stair (drawn wedge, stepped hidden colliders) over [x0, x1, z0, z1] rising toward dir from 0 to rise. */
function parapet([x0, x1, z0, z1], dir, rise) {
  const out = [{ ...slab(x0, x1, z0, z1, 0, rise + 1), ramp: dir, c: STONE, noEdge: true, deco: true }];
  const alongX = dir[1] === 'x', up = dir[0] === '+';
  for (let i = 0; i < 4; i++) {
    const t0 = i / 4, t1 = (i + 1) / 4, top = 1 + rise * t1;
    if (alongX) { const a = up ? x0 + (x1 - x0) * t0 : x1 - (x1 - x0) * t1, b = up ? x0 + (x1 - x0) * t1 : x1 - (x1 - x0) * t0; out.push(slab(a, b, z0, z1, 0, top, { hidden: true, sidewall: true })); }
    else { const a = up ? z0 + (z1 - z0) * t0 : z1 - (z1 - z0) * t1, b = up ? z0 + (z1 - z0) * t1 : z1 - (z1 - z0) * t0; out.push(slab(x0, x1, a, b, 0, top, { hidden: true, sidewall: true })); }
  }
  return out;
}
const C_SITE = [
  // the terrace behind (the defenders' way in), at HC
  slab(54, 107, -46, -30, 0, HC, { c: WARM, noEdge: true }),
  slab(54, 60, -30, -16, 0, HC, { c: WARM, noEdge: true }), slab(100, 107, -30, -16, 0, HC, { c: WARM, noEdge: true }),
  // the upper block (HC..U): the underpass through it, x 74..82
  slab(60, 74, -30, -16, 0, U, { c: WARM, noEdge: true }), slab(82, 100, -30, -16, 0, U, { c: WARM, noEdge: true }),
  slab(74, 82, -30, -16, 0, HC, { c: WARM, noEdge: true }), slab(74, 82, -30, -16, HC + 4.2, U, { c: WARM, noEdge: true }),
  slab(74, 74.06, -30, -16.05, HC, HC + 4.2, { c: SHADE, deco: true, noEdge: true }), slab(81.94, 82, -30, -16.05, HC, HC + 4.2, { c: SHADE, deco: true, noEdge: true }),
  slab(74, 82, -30, -16.05, HC + 4.14, HC + 4.2, { c: SHADE2, deco: true, noEdge: true }),
  // the podium under the plaza (an arcade in its front, x 64..84) and the paving on top
  slab(54, 96, -16, 5, 0, HC - 0.3, { c: WARM, noEdge: true }),
  slab(54, 64, 5, 8, 0, HC - 0.3, { c: WARM, noEdge: true }), slab(84, 96, 5, 8, 0, HC - 0.3, { c: WARM, noEdge: true }),
  slab(96, 107, -16, -2, 0, HC - 0.3, { c: WARM, noEdge: true }),
  slab(54, 96, -16, 8, HC - 0.3, HC, { floor: true, noEdge: true, c: PAVE }), slab(96, 107, -16, -2, HC - 0.3, HC, { floor: true, noEdge: true, c: PAVE }),
  slab(64, 84, 5, 7.5, 4.2, HC - 0.3, { c: SHADE, noEdge: true }), slab(64, 84, 7.5, 8, 4.2, HC - 0.3, { hidden: true }),
  put('sw_c_loggia', 74, 8, 0, 0, STONE),
  ...[[64, 65.6], [69.2, 72.2], [75.8, 78.8], [82.4, 84]].map(([a, b]) => slab(a, b, 7.35, 8, 0, 4.2, { hidden: true })),
  slab(64, 84, 7.35, 8, 3.7, 4.2, { hidden: true }),
  slab(54, 96, 7.85, 8.15, HC - 0.3, HC, { c: STONE2, deco: true, noEdge: true }),
  ...banner(90, 8.04, HC - 0.35), ...[87, 93.5].flatMap((x) => [put('pz_winframe', x, 8, 0, 1, STONE2), put('pz_winglass', x, 8, 0, 1, GLASS, { plain: true })]),
  put('pz_doorframe', 59, 8, 0, 0, STONE2), put('pz_door', 59, 8, 0, 0, DOOR),
  // west: the stair along the podium front, up to a landing at the plaza's corner
  ...stair([56, 66, 8, 12], '-x', 0, HC, STONE2), slab(54, 56, 8, 12, 0, HC, { c: WARM, noEdge: true }),
  ...balustrade(54, 12, 56, 12, HC), ...balustrade(54, 8, 54, 12, HC),
  slab(65.6, 66.3, 11.6, 12.35, 0, 1.2, { c: STONE2, noEdge: true }),
  // east: the stair down the cliff edge, a parapet on the sea side
  ...stair([96, 100, -2, 10], '-z', 0, HC, STONE2),
  ...parapet([100, 100.45, -2, 10], '-z', HC),
  // the balustrades round the plaza (C heaven over the street)
  ...balustrade(58, 8, 96, 8, HC), ...balustrade(96, -2, 96, 8, HC),
  // the gate in the upper block's face, banners and lamps either side
  put('sw_c_arch', 78, -16, 0, HC, STONE), put('sw_c_archtrim', 78, -16, 0, HC, STONE2),
  slab(72, 74, -16, -15.5, HC, HC + 4.2, { hidden: true }), slab(82, 84, -16, -15.5, HC, HC + 4.2, { hidden: true }), slab(74, 82, -16, -15.5, HC + 3.6, HC + 4.2, { hidden: true }),
  slab(60, 100, -16.15, -15.85, U - 0.3, U, { c: STONE2, deco: true, noEdge: true }),
  ...banner(70, -15.96, U - 0.35), ...banner(86, -15.96, U - 0.35),
  lamp(71.6, -16, HC + 2.4), lamp(84.4, -16, HC + 2.4),
  put('pz_doorframe', 78, -30, Math.PI, HC, STONE2),
  // up to the balcony: a stair from the plaza (west), a stair from the terrace (behind)
  ...stair([60, 65, -16, -5], '-z', HC, U - HC, STONE2),
  ...stair([88, 94, -38, -30], '+z', HC, U - HC, STONE2),
  // the balcony on the upper block: balustrades round it
  ...balustrade(65, -16, 100, -16, U), ...balustrade(60, -30, 60, -16, U), ...balustrade(100, -30, 100, -16, U),
  ...balustrade(60, -30, 66, -30, U), ...balustrade(86, -30, 88, -30, U), ...balustrade(94, -30, 100, -30, U),
  // the house on the balcony: a three-arch loggia in front, a tiled roof
  slab(66, 86, -30, -24, U, U + 4.6, { c: PLASTER[2], noEdge: true }),
  put('sw_c_loggia', 76, -22, 0, U, PLASTER[0]),
  ...[[66, 67.6], [71.2, 74.2], [77.8, 80.8], [84.4, 86]].map(([a, b]) => slab(a, b, -22.65, -22, U, U + 4.6, { hidden: true })),
  slab(66, 86, -22.65, -22, U + 3.7, U + 4.6, { hidden: true }),
  slab(66, 86, -24, -22.65, U + 4.25, U + 4.6, { c: PLASTER[0], noEdge: true }),
  { x: 76, y: U + 4.6 + 1.2, z: -26, w: 21, h: 2.4, d: 9, roof: true, deco: true, c: TERRA },
  put('pz_doorframe', 76, -24, 0, U, STONE2), put('pz_door', 76, -24, 0, U, DOOR),
  ...[69.5, 82.5].flatMap((x) => [put('pz_winframe', x, -24, 0, U + 1, STONE2), put('pz_winglass', x, -24, 0, U + 1, GLASS, { plain: true })]),
  ...[-28, -25.5].flatMap((z) => [put('pz_winframe', 66, z, -Math.PI / 2, U + 1, STONE2), put('pz_winglass', 66, z, -Math.PI / 2, U + 1, GLASS, { plain: true })]),
  // the lighthouse at the east end of the balcony
  slab(LIGHTHOUSE.x - 3.2, LIGHTHOUSE.x + 3.2, LIGHTHOUSE.z - 3.2, LIGHTHOUSE.z + 3.2, U, U + 24, { hidden: true }),
  put('sw_lhbase', LIGHTHOUSE.x, LIGHTHOUSE.z, 0, U, STONE),
  put('sw_lighthouse', LIGHTHOUSE.x, LIGHTHOUSE.z, 0, U, 0xf6f3ec, { plain: true }),
  put('sw_lhred', LIGHTHOUSE.x, LIGHTHOUSE.z, 0, U, 0xc8413a, { plain: true }),
  put('sw_lhglass', LIGHTHOUSE.x, LIGHTHOUSE.z, 0, U, 0x9fd6e8, { plain: true }),
  // the hall on the east of the plaza, on the cliff edge: a big arch onto the plaza, a hip roof
  slab(97, 105, -15, -14.6, HC, HC + 4.2, { c: PLASTER[0], noEdge: true }), slab(97, 105, -3.4, -3, HC, HC + 4.2, { c: PLASTER[0], noEdge: true }),
  slab(104.6, 105, -14.6, -3.4, HC, HC + 4.2, { c: PLASTER[0], noEdge: true }),
  slab(97, 105, -15, -3, HC + 4.2, HC + 4.6, { c: PLASTER[0], noEdge: true }),
  { x: 101, y: HC + 4.6 + 1.1, z: -9, w: 8.8, h: 2.2, d: 12.8, roof: true, deco: true, c: TERRA },
  put('sw_c_arch', 97, -9, -Math.PI / 2, HC, PLASTER[0]), put('sw_c_archtrim', 97, -9, -Math.PI / 2, HC, STONE2),
  slab(96.5, 97, -15, -13, HC, HC + 4.2, { hidden: true }), slab(96.5, 97, -5, -3, HC, HC + 4.2, { hidden: true }), slab(96.5, 97, -13, -5, HC + 3.6, HC + 4.2, { hidden: true }),
  ...[99, 103].flatMap((x) => [put('pz_winframe', x, -3, 0, HC + 1, STONE2), put('pz_winglass', x, -3, 0, HC + 1, GLASS, { plain: true })]),
  ...crate(103, -13.2, HC), ...crate(103.2, -11.9, HC), ...sacks(99, -13.5, HC),
  // the rock behind: a cliff 14-24 m high, pines along its top
  slab(...HILL, 0, 24, { hidden: true }),
  ...[['sw_cliff3', 72, -51, 0.4, 24.7], ['sw_cliff2', 78.5, -48.5, 2.1, 15.5], ['sw_cliff1', 84, -52, 1.2, 22.6], ['sw_cliff2', 90, -49, 4.0, 15.5],
    ['sw_cliff3', 96, -52.5, 2.8, 24.7], ['sw_cliff1', 102.5, -50, 5.1, 22.6], ['sw_cliff2', 106, -54, 0.9, 15.5], ['sw_cliff1', 78, -54.5, 3.3, 22.6], ['sw_cliff2', 92, -55, 1.7, 15.5]]
    .flatMap(([name, x, z, ry, top], i) => [put(name, x, z, ry, 0, ROCKS[i % 3], { plain: true }), ...(i % 3 === 2 ? [] : pine(x + 0.8, z + 0.6, top - 2.2))]),
  // the cliff under the east side, down into the sea
  ...[[108.5, -40, 0.3], [108.5, -31, 2.2], [108.5, -22, 4.1], [108.5, -13, 1.1], [108.5, -4, 3.2], [104, 3, 5.0]].map(([x, z, ry], i) =>
    put('sw_cliff2', x, z, ry, (z < -2 ? HC : 0) - 16.3, ROCKS[i % 3], { plain: true })),
  // the plaza: the compass rose, planters, crates
  put('sw_compass_ring', 75, -4, 0, HC, 0x9a8170, { plain: true }), put('sw_compass_star', 75, -4, Math.PI / 8, HC, 0xc9a46e, { plain: true }),
  ...shrubPlanter(68.4, -14.9, 0, HC), ...shrubPlanter(87.6, -14.9, 0, HC), ...shrubPlanter(56.6, 2, Math.PI / 2, HC), ...shrubPlanter(93.5, 5, 0, HC),
  ...crate(62, 2.5, HC), ...crate(63.3, 2.7, HC), ...crate(62.6, 2.6, HC + 1.2), ammo(62.4, 4.4, HC),
  ...crate(88.5, -7, HC), ...crate(89.8, -7.2, HC), ammo(90.4, -5.4, HC, 1),
  ...crate(81, 4, HC), ...crate(70.5, -10, HC),
  // the balcony: crates by the house, sacks by the lighthouse
  ...crate(62, -26, U), ...crate(63.3, -26.2, U), ...sacks(89, -20, U), ...sacks(90.3, -20.1, U),
  // the street below: a grass bed with pines, crates by the arcade
  slab(84, 94, 12.5, 16, 0, 0.8, { c: STONE2, noEdge: true }), slab(84.2, 93.8, 12.7, 15.8, 0.8, 0.86, { c: GRASS, deco: true, noEdge: true, plain: true }),
  ...pine(86.5, 14.3, 0.8), ...pine(91.5, 14.2, 0.8),
  ...crate(76, 14.6), ...crate(77.3, 14.8), ...crate(76.7, 14.7, 1.2), ammo(60, 14.8),
];

const SHELL = [
  { x: 0, y: 10, z: HZ - 0.5, w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: 0, y: 10, z: -(HZ - 0.5), w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: HX - 0.5, y: 10, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
  { x: -(HX - 0.5), y: 10, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
];

// the sea: in the holes, and all round outside the bounds (drawn only)
const FAR = [
  slab(-HX - 400, HX + 400, -HZ - 400, HZ + 400, SEA - 0.2, SEA, { c: WATER, deco: true, noEdge: true, plain: true }),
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
    sky: { top: 0x3f8fe0, horizon: 0xd6ecfa, below: 0x2fa9c6, fog: [160, 620] },
    surface: true,
    killY: -4.5, // in the sea
    hill: { x: 11, z: 2, r: 9, y0: -0.5, y1: 3 },
    sites: [
      { x: -80, z: -24, r: 8 },
      { x: 30.5, z: -23, r: 6.5 },
      { x: 75, z: -4, r: 8 },
    ],
    bombSpawns: {
      attack: [[-20, 28, 40, 62]],
      defend: [[-8, 26, -57, -46]],
    },
    pickups: [{ x: -40, y: 0, z: -11 }, { x: 51, y: 0, z: 12 }],
    far: FAR,
    boxes: [...SHELL, ...GROUND, ...houses(), ...T_SIDE, ...A_SITE, ...CT_SIDE, ...B_SITE, ...MID, ...C_SITE, ...seaRails(), ...cliffRocks()],
    spawns: [
      { x: 4, y: 0, z: 58, yaw: 0 },
      { x: 9, y: FH, z: -52, yaw: Math.PI },
    ],
  },
};
