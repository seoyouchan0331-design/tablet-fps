/**
 * PIAZZA — an original hilltop town of terracotta roofs and plaster walls,
 * 64 x 56 m, point-symmetric, built after the user's own concept art: an
 * overview, a piazza with a fountain before a brick bell tower, a crate
 * courtyard under a covered wooden bridge, and a prop sheet.
 *
 * Plan (the +z half; the -z half is its 180-degree twin):
 *   spawn S        (0, 25.5), a yard with lanes west and east
 *   main street    north from the spawn into the south piazza
 *   south piazza   x -12..12, z 3..15: the fountain, the bell tower behind it
 *                  (the tower stands in the centre block, two passages run
 *                  through the block to the north piazza), a stair up to the
 *                  roof terraces on the west, an arcade on the east
 *   site W         x -28..-17, z 5..19: crates; a stair up its west wall to a
 *                  covered bridge over the way north, an arch gate east to
 *                  the alley and the piazza
 *   upper route    site stair -> bridge -> terrace -> small bridge over the
 *                  west alley -> terrace -> stair down into the piazza
 * Standing at the main street's mouth looking north gives the piazza art;
 * standing at the site's south door looking north gives the courtyard art.
 *
 * Everything not walkable is a house: the plan's walk areas are rasterised,
 * the rest is cut into blocks (greedy rectangles), each a plaster box with a
 * hip roof and windows on the faces that look onto a street.
 */
import { prop, mirrorPiece } from './shapes.js';
import { flight } from './town.js';

const S = 64, D = 56;
const H = S / 2, HZ = D / 2;
const IX = H - 1, IZ = HZ - 1; // inner faces (31, 27)
const FH = 3.2; // upper walkway level

const TERRA = 0xc4623d, BRICK = 0xb4583c, STONE = 0xd9c4a0, WOOD = 0x8a6440, SAGE = 0x7f9566, LEAF = 0x5d7a45, WATER = 0x6fb4c6;
const PLASTER = [0xe0b486, 0xd8957c, 0xe6c595, 0xcc8a6c, 0xdeab80];

// ---- the plan: walkable ground (x0, x1, z0, z1), +z half
const WALK = [
  [-7, 7, 21, 27], // spawn yard
  [-20, -7, 21, 26], [7, 26, 21, 26], // spawn lanes
  [-4, 4, 15, 21], // main street
  [-12, 12, 3, 15], // south piazza
  [-16.3, -12, 5, 10.5], // alley mouth, behind the arch gate
  [-17, -14, -9, 5], // west alley
  [12, 16, 4, 14.8], // arcade walk
  [16, 19, 4, 14], // east alley
  [16, 26, 14, 17], [22, 26, -5, 21], // east road (to the far site)
  [-28, -17, 5, 19], // site W
  [-21, -19, 19, 21], // site south door
  [-26.4, -21, -1, 5], [-28, -26.4, -1, 2], // under the bridge
  [-28, -24, -25, -1], // west road (to the far spawn lane)
  [-6.6, -4.4, -3, 3], // passage through the centre block
];
// built by hand (the raster leaves them alone)
const MANUAL = [
  [-9, 9, -3, 3], // centre block + tower
  [-21, -17, -1, 5], // terrace P (bridge 1 -> bridge 2)
  [-14, -9, -1, 3], // terrace B (bridge 2 -> piazza stair)
  [-28, -26.4, 2, 7.4], // landing at the site stair's head
  [-17, -16.3, 4.5, 10.5], // the arch gate
];

// ---- raster (0.1 m) of the whole map: 1 = walk/manual, 0 = to be built
const R = 10, NX = 2 * IX * R, NZ = 2 * IZ * R;
const grid = new Uint8Array(NX * NZ);
const cell = (x, z) => [Math.round((x + IX) * R), Math.round((z + IZ) * R)];
function mark([x0, x1, z0, z1], v) {
  for (const [a0, a1, b0, b1] of [[x0, x1, z0, z1], [-x1, -x0, -z1, -z0]]) {
    const [i0, k0] = cell(a0, b0), [i1, k1] = cell(a1, b1);
    for (let k = Math.max(0, k0); k < Math.min(NZ, k1); k++) for (let i = Math.max(0, i0); i < Math.min(NX, i1); i++) grid[k * NX + i] = v;
  }
}
for (const r of WALK) mark(r, 1);
for (const r of MANUAL) mark(r, 2);
const at = (x, z) => {
  const [i, k] = cell(x, z);
  return i < 0 || k < 0 || i >= NX || k >= NZ ? 3 : grid[k * NX + i];
};

/** Greedy rectangles over the free cells of the +z half (z 0..IZ). */
function blocks() {
  const out = [];
  const used = new Uint8Array(NX * NZ);
  const free = (i, k) => grid[k * NX + i] === 0 && !used[k * NX + i];
  for (let k = NZ / 2; k < NZ; k++) {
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
      out.push({ x0: i / R - IX, x1: i1 / R - IX, z0: k / R - IZ, z1: k1 / R - IZ });
    }
  }
  return out;
}

const roof = (x0, x1, z0, z1, y, extra = {}) => {
  const w = x1 - x0 + 0.7, d = z1 - z0 + 0.7;
  const h = Math.min(2.4, Math.min(w, d) * 0.3);
  return { x: (x0 + x1) / 2, y: y + h / 2, z: (z0 + z1) / 2, w, h, d, roof: true, deco: true, c: TERRA, ...extra };
};
const slab = (x0, x1, z0, z1, y0, y1, extra = {}) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });

/** A stone balustrade from (x0, z0) to (x1, z1) on y0: a hidden cover box, drawn bays and end piers. */
function balustrade({ x0, z0, x1, z1, y0 = 0 }) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const out = [alongX ? { x, y: y0 + 0.55, z, w: len, h: 1.1, d: 0.34, hidden: true } : { x, y: y0 + 0.55, z, w: 0.34, h: 1.1, d: len, hidden: true }];
  const n = Math.max(1, Math.round((len - 0.4) / 1.0)), seg = (len - 0.4) / n;
  for (let i = 0; i < n; i++) {
    const u = -len / 2 + 0.2 + seg * (i + 0.5);
    out.push(put('pz_balus', alongX ? x + u : x, alongX ? z : z + u, alongX ? 0 : Math.PI / 2, y0, STONE, seg));
  }
  for (const u of [-len / 2 + 0.2, len / 2 - 0.2]) out.push(put('pz_baluspier', alongX ? x + u : x, alongX ? z : z + u, 0, y0, STONE));
  return out;
}

// ---- facade kit (Blender, tools/blender/piazzakit.py): every piece is drawn only
const GLASS = 0x262b2f, IRON = 0x2b2724, DOOR = 0x6e4a2c, PINK = 0xd96a86;
// pieces the surface shader leaves plain (no stone joints on a shirt, no plaster stains on a clock)
const PLAIN = new Set(['pz_leaves', 'pz_flowers', 'pz_ivy', 'pz_cypress', 'pz_clock', 'pz_bell', 'pz_water', 'pz_awning_a', 'pz_awning_b',
  'pz_clothw8', 'pz_clothc8', 'pz_clothw3', 'pz_clothc3', 'pz_laundry8', 'pz_laundry3', 'pz_winglass']);
const put = (name, x, z, ry, y, c, sx = 1) => ({ ...prop(name, x, z, ry, y, { deco: true, sx }), c, ...(PLAIN.has(name) ? { plain: true } : {}) });
/** A window whose sill is at (x, y, z) on a wall facing ry: stone surround, glass, casements, open shutters. */
function win(x, z, ry, y, flowers = false, sx = 1) {
  const out = [put('pz_winframe', x, z, ry, y, STONE, sx), put('pz_winglass', x, z, ry, y, GLASS, sx), put('pz_casement', x, z, ry, y, WOOD, sx), put('pz_shutters', x, z, ry, y, SAGE, sx)];
  if (flowers) out.push(put('pz_flowerbox', x, z, ry, y, WOOD, sx), put('pz_leaves', x, z, ry, y, LEAF, sx), put('pz_flowers', x, z, ry, y, PINK, sx));
  return out;
}
/** An arched plank door at ground level, a lantern beside it, a striped awning over a shop. */
function door(x, z, ry, { shop = false, lamp = true } = {}) {
  const out = [put('pz_doorframe', x, z, ry, 0, STONE), put('pz_door', x, z, ry, 0, DOOR), put('pz_iron', x, z, ry, 0, IRON)];
  const along = [Math.cos(ry), -Math.sin(ry)]; // the wall's local +x in world xz
  if (lamp) out.push({ ...prop('lantern', x + along[0] * 1.25, z + along[1] * 1.25, ry, 2.35, { deco: true }), c: IRON });
  if (shop) {
    out.push(put('pz_awning_a', x, z, ry, 3.25, TERRA), put('pz_awning_b', x, z, ry, 3.25, 0xf1e4cc));
  }
  return out;
}

/**
 * A house per block, after the building sheet: plaster walls (the surface
 * shader paints mottling, a stone foot and bare patches), stone quoins on
 * the corners that face a street, a stone string course between storeys, a
 * stone eave band, a hip roof of barrel tiles with a chimney; on every face
 * that looks onto a street, bays of shuttered windows on each floor, some
 * with flower boxes, a door on the ground floor (a shop with an awning on
 * the piazza) and ivy on some corners.
 */
const PIAZZA_RECT = [-12, 12, 3, 15];
const inRect = ([x0, x1, z0, z1], x, z) => x > x0 && x < x1 && z > z0 && z < z1;
function houses() {
  const out = [];
  blocks().forEach((b, n) => {
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    if (w < 0.25 || d < 0.25) return; // slivers: the neighbours cover them
    const edge = b.x0 <= -IX + 0.01 || b.x1 >= IX - 0.01 || b.z1 >= IZ - 0.01;
    const house = Math.min(w, d) >= 2.4;
    const floors = !house ? 2 : edge || (n % 4 === 1 && Math.min(w, d) >= 4) ? 3 : 2;
    const top = floors * 3.0 + 0.4 + (house && !edge && n % 3 === 0 ? 0.6 : 0);
    const c = PLASTER[(n * 5 + 2) % PLASTER.length];
    out.push(slab(b.x0, b.x1, b.z0, b.z1, 0, top, { c, noEdge: true }));
    if (!house) return; // a wall, not a house
    const deco = { c: STONE, noEdge: true, deco: true };
    out.push(slab(b.x0 - 0.12, b.x1 + 0.12, b.z0 - 0.12, b.z1 + 0.12, top - 0.3, top, deco)); // eave band
    for (let f = 1; f < floors; f++) out.push(slab(b.x0 - 0.06, b.x1 + 0.06, b.z0 - 0.06, b.z1 + 0.06, f * 3.0, f * 3.0 + 0.16, deco)); // string course
    // quoins: the corners with a street beside them
    for (const [cx, sx] of [[b.x0, -1], [b.x1, 1]]) for (const [cz, sz] of [[b.z0, -1], [b.z1, 1]]) {
      if (at(cx + sx * 0.4, cz - sz * 0.4) !== 1 && at(cx - sx * 0.4, cz + sz * 0.4) !== 1) continue;
      out.push(slab(Math.min(cx, cx - sx * 0.5) - (sx < 0 ? 0.07 : 0), Math.max(cx, cx - sx * 0.5) + (sx > 0 ? 0.07 : 0),
        Math.min(cz, cz - sz * 0.5) - (sz < 0 ? 0.07 : 0), Math.max(cz, cz - sz * 0.5) + (sz > 0 ? 0.07 : 0), 0, top - 0.3, deco));
    }
    // a roof that reaches z = 0 would be cut by its twin's: those houses get a flat parapet top
    if (b.z0 > 0.05) {
      const r = roof(b.x0, b.x1, b.z0, b.z1, top);
      out.push(r);
      if (Math.min(w, d) >= 3.5 && n % 2 === 0) {
        const cx = b.x0 + w * 0.3, cz = b.z0 + d * 0.65;
        out.push(slab(cx - 0.32, cx + 0.32, cz - 0.32, cz + 0.32, top, top + r.h + 0.5, { c: STONE, deco: true, noEdge: true }));
        out.push(slab(cx - 0.4, cx + 0.4, cz - 0.4, cz + 0.4, top + r.h + 0.5, top + r.h + 0.68, { c: TERRA, deco: true, noEdge: true }));
        out.push(slab(cx - 0.12, cx + 0.12, cz - 0.12, cz + 0.12, top + r.h + 0.68, top + r.h + 0.95, { c: TERRA, deco: true, noEdge: true }));
      }
    }
    const faces = [
      { len: w, ry: 0, p: (u) => [b.x0 + u, b.z1], out: [0, 0.3] },
      { len: w, ry: Math.PI, p: (u) => [b.x1 - u, b.z0], out: [0, -0.3] },
      { len: d, ry: Math.PI / 2, p: (u) => [b.x1, b.z1 - u], out: [0.3, 0] },
      { len: d, ry: -Math.PI / 2, p: (u) => [b.x0, b.z0 + u], out: [-0.3, 0] },
    ];
    faces.forEach((f, fi) => {
      if (f.len < 2.6) return;
      const nb = Math.max(1, Math.floor((f.len - 1.2) / 2.7));
      const bays = [];
      for (let j = 0; j < nb; j++) {
        const u = 0.6 + ((f.len - 1.2) * (j + 0.5)) / nb;
        const [px, pz] = f.p(u);
        if (at(px + f.out[0], pz + f.out[1]) !== 1) continue;
        if (Math.abs(pz) < 0.05 && f.ry !== 0 && f.ry !== Math.PI) continue;
        bays.push([px, pz, j]);
      }
      if (!bays.length) return;
      const doorBay = bays.length >= 2 || (n + fi) % 2 === 0 ? bays[Math.floor(bays.length / 2)][2] : -1;
      for (const [px, pz, j] of bays) {
        const k = n * 3 + fi * 5 + j;
        if (j === doorBay) out.push(...door(px, pz, f.ry, { shop: inRect(PIAZZA_RECT, px + f.out[0] * 4, pz + f.out[1] * 4), lamp: k % 2 === 0 }));
        else out.push(...win(px, pz, f.ry, 0.95));
        for (let fl = 1; fl < floors; fl++) out.push(...win(px, pz, f.ry, fl * 3.0 + 0.95, (k + fl) % 3 === 0));
      }
      // a drain pipe down the end of some faces
      if ((n + fi) % 3 === 1 && f.len >= 3.4) {
        const [px, pz] = f.p(f.len - 0.45);
        if (at(px + f.out[0], pz + f.out[1]) === 1) out.push(put(floors === 3 ? 'pz_drain9' : 'pz_drain6', px, pz, f.ry, 0, 0x5d5853));
      }
      // ivy down one corner of some faces
      if ((n + fi) % 5 === 0 && f.len >= 4) {
        const [px, pz] = f.p(0.75);
        out.push(put('pz_ivy', px, pz, f.ry, top - 0.35, LEAF));
      }
    });
  });
  return out;
}

// ---- centre: the civic block and its bell tower (tools/blender/civickit.py),
// after the user's elevation sheet and piazza view. The drawn models carry the
// look; plain hidden boxes are the colliders (the same as before: the tower
// 5.1 m square, the block 18 x 6 x 6.4 with a 2.2 x 3 m passage each side).
const BELL = 0x6b5233, CIVIC = 0xd98670, CLOCK = 0xf2e0a0;
const centred = (p) => ({ ...p, x: 0, z: 0, sym: true });
const CENTRE = [
  { x: 0, y: 7.5, z: 0, w: 5.1, h: 15, d: 5.1, hidden: true, sym: true },
  centred(put('pz_tower', 0, 0, 0, 0, BRICK)),
  centred(put('pz_towertrim', 0, 0, 0, 0, STONE)),
  centred(put('pz_clock', 0, 0, 0, 0, CLOCK)),
  centred(put('pz_clockhands', 0, 0, 0, 0, IRON)),
  centred(put('pz_bell', 0, 0, 0, 0, BELL)),
  { x: 0, y: 15 + 1.4, z: 0, w: 5.8, h: 2.8, d: 5.8, roof: true, deco: true, c: TERRA },
  { x: 0, y: 17.95, z: 0, w: 0.16, h: 0.9, d: 0.16, deco: true, c: IRON }, // finial
];
const CENTRE_HALF = [
  slab(-9, -6.6, -3, 3, 0, 6.4, { hidden: true }),
  slab(-4.4, -2.55, -3, 3, 0, 6.4, { hidden: true }),
  slab(-6.6, -4.4, -3, 3, 3.0, 6.4, { hidden: true }), // over the passage
  slab(-6.6, -6.25, -3, 3, 2.2, 3.0, { hidden: true }), // the arch's haunches
  slab(-4.75, -4.4, -3, 3, 2.2, 3.0, { hidden: true }),
  slab(-2.55, 2.55, 2.55, 3, 0, 6.4, { hidden: true }), // the tower's lower stage, in front of the shaft
  put('pz_civwall', 0, 0, 0, 0, CIVIC),
  put('pz_civstone', 0, 0, 0, 0, STONE),
  roof(-9, -2.4, -3, 3, 6.4),
  // front (south piazza, left of the tower): a plank door, two windows
  ...door(-7.8, 3, 0),
  ...win(-7.45, 3, 0, 3.95, true, 0.8),
  ...win(-4.85, 3, 0, 3.95, false, 0.8),
  // back (its twin is the south piazza's right side): the shop, a balcony
  ...door(-7.8, -3, Math.PI, { shop: true }),
  ...win(-7.45, -3, Math.PI, 3.95, false, 0.8),
  ...win(-4.85, -3, Math.PI, 3.95, true, 0.8),
  { ...prop('balcony', -4.85, -3, Math.PI, 3.25, { deco: true, sx: 0.8 }), c: IRON },
  // the end over terrace B
  ...win(-9, 0, -Math.PI / 2, 3.95, true, 0.8),
];

// ---- the +z half's own pieces
const FOUNT = { x: 0, z: 8.5 };
const HALF = [
  // fountain: the model is drawn only; colliders are the basin (an octagon of two boxes) and the column
  { ...prop('pz_fountain', FOUNT.x, FOUNT.z, 0, 0, { deco: true }), c: STONE },
  { ...prop('pz_water', FOUNT.x, FOUNT.z, 0, 0, { deco: true }), c: WATER, plain: true },
  { x: FOUNT.x, y: 0.4, z: FOUNT.z, w: 4.4, h: 0.8, d: 2.6, hidden: true },
  { x: FOUNT.x, y: 0.4, z: FOUNT.z, w: 2.6, h: 0.8, d: 4.4, hidden: true },
  { x: FOUNT.x, y: 1.25, z: FOUNT.z, w: 1.0, h: 2.5, d: 1.0, hidden: true },

  // terraces (solid to the walkway level) and the landing
  slab(-21, -17, -1, 5, 0, FH, { c: PLASTER[3], noEdge: true }),
  slab(-14, -9, -1, 3, 0, FH, { c: PLASTER[0], noEdge: true }),
  slab(-28, -26.4, 2, 7.4, 0, FH, { c: STONE, noEdge: true }),
  ...balustrade({ x0: -21, z0: 4.85, x1: -17, z1: 4.85, y0: FH }),
  ...balustrade({ x0: -20.85, z0: -1, x1: -20.85, z1: 2, y0: FH }),
  ...balustrade({ x0: -17.15, z0: 3, x1: -17.15, z1: 5, y0: FH }),
  ...balustrade({ x0: -10.4, z0: 2.85, x1: -9, z1: 2.85, y0: FH }),
  ...balustrade({ x0: -26.55, z0: 5, x1: -26.55, z1: 7.4, y0: FH }),
  ...balustrade({ x0: -28, z0: 2.15, x1: -26.4, z1: 2.15, y0: FH }),
  // stairs: up the site's west wall, down from terrace B into the piazza
  ...flight({ x: -27.2, z: 13, dir: '-z', rise: FH }),
  ...flight({ x: -11.2, z: 8.6, dir: '-z', rise: FH }),

  // bridge 1: landing -> terrace P, over the way north out of the site
  { ...prop('pz_bridge', -23.7, 3.5, 0, FH, { deco: true, sx: 5.4 / 7.3 }), c: WOOD },
  slab(-26.4, -21, 2, 5, FH - 0.3, FH, { hidden: true }),
  slab(-26.4, -21, 2, 2.2, FH, FH + 1.1, { hidden: true }),
  slab(-26.4, -21, 4.8, 5, FH, FH + 1.1, { hidden: true }),
  roof(-26.4, -21, 2, 5, FH + 2.8, { h: 1.0, y: FH + 3.3 }),
  // bridge 2: terrace P -> terrace B, over the west alley
  { ...prop('pz_bridge', -15.5, 1.5, 0, FH, { deco: true, sx: 3 / 7.3 }), c: WOOD },
  slab(-17, -14, 0, 3, FH - 0.3, FH, { hidden: true }),
  slab(-17, -14, 0, 0.2, FH, FH + 1.1, { hidden: true }),
  slab(-17, -14, 2.8, 3, FH, FH + 1.1, { hidden: true }),
  roof(-17, -14, 0, 3, FH + 2.8, { h: 0.9, y: FH + 3.25 }),

  // the arch gate between the site and the alley mouth (drawn arch, solid jambs and head)
  { ...prop('arch', -16.65, 7.5, Math.PI / 2, 0, { deco: true }), c: STONE },
  slab(-17, -16.3, 4.5, 6.2, 0, 4.2, { hidden: true }),
  slab(-17, -16.3, 8.8, 10.5, 0, 4.2, { hidden: true }),
  slab(-17, -16.3, 6.2, 8.8, 2.4, 4.2, { hidden: true }),

  // arcade on the piazza's east side: three bays, an upper floor, a roof
  ...[5.8, 9.4, 13.0].map((z) => ({ ...prop('archbay', 12, z, Math.PI / 2, 0, { deco: true }), c: STONE })),
  ...[4.0, 7.6, 11.2, 14.8].map((z) => slab(11.7, 12.3, z - 0.3, z + 0.3, 0, 2.9, { hidden: true })),
  slab(11.55, 16, 4, 14.8, 2.9, 6.4, { c: PLASTER[2], noEdge: true }),
  roof(11.55, 16, 4, 14.8, 6.4),
  ...[6.2, 11.6].flatMap((z) => win(11.55, z, -Math.PI / 2, 3.95, z > 10)),
  put('pz_gallery', 11.55, 9.4, -Math.PI / 2, 0, WOOD), // a wooden gallery along the upper floor
  put('pz_galleryroof', 11.55, 9.4, -Math.PI / 2, 0, TERRA),
  ...win(11.55, 9.4, -Math.PI / 2, 3.95),

  // site W: crates, a low wall, barrels
  { ...prop('cratestack', -24.4, 15.6), c: WOOD },
  { ...prop('crate', -22.2, 16.0, 0.2), c: WOOD },
  { ...prop('crate', -21.0, 10.6), c: WOOD },
  { ...prop('cratestack', -19.2, 13.0, Math.PI / 2), c: WOOD },
  { ...prop('crate', -24.6, 9.6, 0.4), c: WOOD },
  { ...prop('crate', -18.3, 17.6), c: WOOD },
  { ...prop('coverwall', -22.2, 7.2, 0, 0, { sx: 2.4 }), c: STONE },
  { ...prop('pz_barrel', -27.2, 17.8), c: WOOD },
  { ...prop('pz_barrel', -26.3, 18.3), c: WOOD },

  // piazza dressing: cypress planters, crates by the arcade, a barrel
  { ...prop('planter', -8.6, 14.0), c: STONE },
  { ...prop('pz_cypress', -8.6, 14.0, 0, 1.3, { deco: true }), c: LEAF, plain: true },
  { ...prop('planter', 8.0, 14.0), c: STONE },
  { ...prop('pz_cypress', 8.0, 14.0, 0, 1.3, { deco: true }), c: LEAF, plain: true },
  { ...prop('crate', 10.3, 4.6, 0.3), c: WOOD },
  { ...prop('pz_barrel', 10.6, 13.6), c: WOOD },
  { ...prop('coverwall', -6.5, 5.0, Math.PI / 2, 0, { sx: 1.6 }), c: STONE },

  // laundry over the main street and the west alley
  put('pz_laundry8', 0, 19.5, 0, 4.9, IRON),
  put('pz_clothw8', 0, 19.5, 0, 4.9, 0xf1ece2),
  put('pz_clothc8', 0, 19.5, 0, 4.9, 0x7fa6c9),
  put('pz_laundry3', -15.5, -5, 0, 4.7, IRON),
  put('pz_clothw3', -15.5, -5, 0, 4.7, 0xf1ece2),
  put('pz_clothc3', -15.5, -5, 0, 4.7, 0xd9a441),

  // main street and the spawn side
  { ...prop('coverwall', -2.4, 18.4, 0, 0, { sx: 2.2 }), c: STONE },
  { ...prop('crate', 2.4, 16.4), c: WOOD },
  { ...prop('crate', -5.6, 22.4), c: WOOD },
  { ...prop('planter', 5.0, 22.2), c: STONE },
  { ...prop('pz_cypress', 5.0, 22.2, 0, 1.3, { deco: true }), c: LEAF, plain: true },
  { ...prop('crate', -12, 23.4), c: WOOD },
  { ...prop('coverwall', 12, 23.5, 0, 0, { sx: 3 }), c: STONE },
  { ...prop('pz_barrel', 24.6, 7.0), c: WOOD },
];

const SHELL = [
  { x: 0, y: -0.25, z: 0, w: S, h: 0.5, d: D, floor: true, noEdge: true },
  { x: 0, y: 4, z: HZ - 0.5, w: S, h: 8, d: 1, wall: true, c: STONE, noEdge: true },
  { x: 0, y: 4, z: -(HZ - 0.5), w: S, h: 8, d: 1, wall: true, c: STONE, noEdge: true },
  { x: H - 0.5, y: 4, z: 0, w: 1, h: 8, d: D - 2, wall: true, c: STONE, noEdge: true },
  { x: -(H - 0.5), y: 4, z: 0, w: 1, h: 8, d: D - 2, wall: true, c: STONE, noEdge: true },
  // invisible walls above: nobody leaves the town over the roofs
  { x: 0, y: 15, z: IZ + 0.5, w: S, h: 14, d: 1, hidden: true },
  { x: 0, y: 15, z: -(IZ + 0.5), w: S, h: 14, d: 1, hidden: true },
  { x: IX + 0.5, y: 15, z: 0, w: 1, h: 14, d: D - 2, hidden: true },
  { x: -(IX + 0.5), y: 15, z: 0, w: 1, h: 14, d: D - 2, hidden: true },
];

// floating rocks round the town (drawn only, outside the bounds)
const FAR = [];
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2 + 0.3, r = 52 + ((i * 37) % 30);
  FAR.push({ ...prop('pz_rock', Math.cos(a) * r, Math.sin(a) * r, i * 1.7, 4 + ((i * 53) % 22), { deco: true, sx: 1.5 + ((i * 7) % 5) }), c: 0xc9a58f });
}

const half = [...CENTRE_HALF, ...HALF, ...houses()];

export const PIAZZA = {
  label: 'PIAZZA',
  note: 'Hilltop town: a bell-tower piazza, crate courtyards, covered bridges',
  roundTime: 45,
  layout: {
    size: S,
    depth: D,
    grid: false,
    color: PLASTER[0],
    floorColor: 0x9c9089, // grey-pink paving
    edgeColor: 0xffe2b0, // soft lamp light
    sky: { top: 0x7aa6e6, horizon: 0xf4dccb, below: 0xe8cfc2, fog: [90, 420] },
    surface: true,
    hill: { x: 0, z: 0, r: 9, y0: -0.5, y1: 3 },
    pickups: [{ x: -22, y: 0, z: 12.5 }, { x: 22, y: 0, z: -12.5 }],
    far: FAR,
    boxes: [...SHELL, ...CENTRE, ...half, ...half.map(mirrorPiece)],
    spawns: [
      { x: 0, y: 0, z: 25.5, yaw: 0 },
      { x: 0, y: 0, z: -25.5, yaw: Math.PI },
    ],
  },
};
