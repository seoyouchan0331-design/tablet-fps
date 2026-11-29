/**
 * SKYBASE — a base on a floating platform, 58 x 50 m, point-symmetric.
 *
 * There is no ground under the deck: fall off an edge (or through the hole
 * under each sky bridge) and you die. Railings line nearly every edge; the
 * gaps in them (orange posts) are the deliberate drops.
 *
 *   - Two hangars in opposite corners are the spawns: a big door with a
 *     blast wall outside it, a side door, and a mezzanine whose upper door
 *     opens onto a deck (the "annex") the sky bridge starts from.
 *   - The control tower in the middle: a passage through its base, a stair
 *     in each flank up to a ring walkway at 3.2 m (where the bridges land),
 *     and stairs on the ring up to an open lookout on top at 6.4 m, where
 *     the power weapon appears.
 *   - Jump pads on the deck throw you onto the middle of the nearest bridge;
 *     a cargo lift beside each annex rides from the deck to its top.
 *
 * The (+x, -z) half is written out; the other is its 180-degree twin.
 */
import { prop, mirrorPiece } from './shapes.js';
import { flight, parapet } from './town.js';

const W = 58, D = 50; // the deck
const SX = 64, SZ = 56; // the map's bounds (invisible walls round the void)
const HX = W / 2, HZ = D / 2;
const FH = 3.2; // a storey
const WARN = 0xff8a1e; // edge colour of the posts beside a drop

/** A box from its extents. */
const B = (x0, x1, y0, y1, z0, z1, extra) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });

/**
 * A railing along an axis-aligned edge: a hidden wall stops players (and
 * grenades), and railing sections (Blender 'skyrail', 2 m each, stretched to
 * fit) draw it.
 */
function rail(x0, z0, x1, z1, y0 = 0) {
  const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const out = [alongX ? { x, y: y0 + 0.55, z, w: len, h: 1.1, d: 0.2, hidden: true } : { x, y: y0 + 0.55, z, w: 0.2, h: 1.1, d: len, hidden: true }];
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i < n; i++) {
    const u = -len / 2 + (len * (i + 0.5)) / n;
    out.push(prop('skyrail', alongX ? x + u : x, alongX ? z : z + u, alongX ? 0 : Math.PI / 2, y0, { sx: len / n / 2.0, deco: true }));
  }
  return out;
}

/** Orange posts on both sides of a drop. */
const warnPosts = (pts, y0 = 0) => pts.map(([x, z]) => ({ x, y: y0 + 0.6, z, w: 0.3, h: 1.2, d: 0.3, e: WARN }));

/** Axis rectangle minus holes -> rectangles covering the rest (rows along z). */
function rectMinus(r, holes) {
  const zs = [...new Set([r.z0, r.z1, ...holes.flatMap((h) => [h.z0, h.z1])])].filter((v) => v >= r.z0 && v <= r.z1).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const z0 = zs[i], z1 = zs[i + 1], zm = (z0 + z1) / 2;
    const cut = holes.filter((h) => zm > h.z0 && zm < h.z1).sort((a, b) => a.x0 - b.x0);
    let x = r.x0;
    for (const h of cut) {
      if (h.x0 > x) out.push({ x0: x, x1: h.x0, z0, z1 });
      x = Math.max(x, h.x1);
    }
    if (x < r.x1) out.push({ x0: x, x1: r.x1, z0, z1 });
  }
  return out;
}

// ---------------------------------------------------------------- places --
const HOLE = { x0: 9.6, x1: 13.4, z0: -7.2, z1: -1.8 }; // under the bridge, (+x) side
const NOTCH = { x0: 24, x1: HX, z0: 18, z1: HZ }; // the deck's cut corner, (+x, +z)
const BRIDGE = { x0: 6.5, x1: 16.5, z0: -6.25, z1: -2.75 };
const ANNEX = { x0: 16.5, x1: 24, z0: -10, z1: -2.5 };
const HANGAR = { x0: 14, x1: 28.6, z0: -24.6, z1: -10, top: 8 };
const DOOR = { z0: -21, z1: -13, h: 5.6 }; // the big door in the hangar's west wall
const LIFT = { x0: 18, x1: 20, z0: -2.5, z1: -0.5 };
const PAD = { x: 11.5, z: 4.5 };

// the deck: one slab with the holes and corner notches cut out (no seams lit)
const DECK = rectMinus({ x0: -HX, x1: HX, z0: -HZ, z1: HZ }, [
  HOLE, NOTCH,
  { x0: -HOLE.x1, x1: -HOLE.x0, z0: -HOLE.z1, z1: -HOLE.z0 },
  { x0: -NOTCH.x1, x1: -NOTCH.x0, z0: -NOTCH.z1, z1: -NOTCH.z0 },
]).map((q) => B(q.x0, q.x1, -1.2, 0, q.z0, q.z1, { floor: true, noEdge: true }));

// ----------------------------------------------------------------- tower --
// core 7 x 7 m; the passage runs along x through z -1.2 .. 1.2
const TOWER = [
  // over the passage, and its flank walls up to the lookout floor
  B(-3.5, 3.5, 2.6, 6.0, 0, 1.5, { noEdge: true }),
  B(-1.0, 3.1, 0, 2.6, 1.2, 1.5, { noEdge: true }), // the stair's room side; open at its foot
  B(-3.5, 3.5, 0, 6.0, 3.1, 3.5), // outer wall
  B(-3.5, -3.1, 0, 6.0, 1.5, 3.1), // the stair's foot end
  B(3.1, 3.5, 0, FH, 1.5, 3.1), // under the door to the ring
  B(3.1, 3.5, 5.6, 6.0, 1.5, 3.1), // lintel
  B(2.5, 3.1, 0, FH, 1.5, 3.1, { noEdge: true }), // landing at the stair head
  ...flight({ x: -3.1, z: 2.3, dir: '+x', y0: 0, rise: FH }),
  // the ring walkway at 3.2 m: the north strip and the east strip (their twins close it)
  B(-6.5, 6.5, FH - 0.3, FH, 3.5, 6.5),
  B(3.5, 6.5, FH - 0.3, FH, -3.5, 3.5),
  { x: 6.1, y: (FH - 0.3) / 2, z: 6.1, w: 0.6, h: FH - 0.3, d: 0.6 }, // posts under its corners
  { x: 6.1, y: (FH - 0.3) / 2, z: -6.1, w: 0.6, h: FH - 0.3, d: 0.6 },
  ...rail(-6.5, 6.4, 6.5, 6.4, FH),
  ...rail(6.4, BRIDGE.z1, 6.4, 6.5, FH),
  // a stair on the east strip up to the lookout, and its landing
  ...flight({ x: 5.4, z: 4.0, dir: '-z', y0: FH, rise: FH, rails: 'both' }),
  B(3.5, 6.2, 2 * FH - 0.4, 2 * FH, -3.6, -1.6),
  ...rail(3.5, -3.5, 6.2, -3.5, 2 * FH),
  ...rail(6.1, -3.6, 6.1, -1.6, 2 * FH),
  // the lookout's parapet (the landing's edge stays open)
  ...rail(-3.5, 3.4, 3.5, 3.4, 2 * FH),
  ...rail(3.4, -1.6, 3.4, 3.4, 2 * FH),
  // the cupola's posts (two here, their twins the other two): what stops you; the cupola model draws them
  { x: 3.25, y: 2 * FH + 1.3, z: 3.25, w: 0.36, h: 2.6, d: 0.36, hidden: true },
  { x: 3.25, y: 2 * FH + 1.3, z: -3.25, w: 0.36, h: 2.6, d: 0.36, hidden: true },
  // windows in the core above the ring (dark glass, drawn only)
  B(-2.4, -0.8, FH + 0.8, FH + 2.2, 3.5, 3.56, { deco: true, c: 0x3d5163 }),
  B(0.8, 2.4, FH + 0.8, FH + 2.2, 3.5, 3.56, { deco: true, c: 0x3d5163 }),
  B(3.5, 3.56, FH + 0.8, FH + 2.2, -1.2, 0.8, { deco: true, c: 0x3d5163 }),
];

// ------------------------------------------------------------- the bridge --
const BR = BRIDGE, bz = (BR.z0 + BR.z1) / 2;
const SKYBRIDGE = [
  B(BR.x0, BR.x1, FH - 0.3, FH, BR.z0, BR.z1),
  ...rail(BR.x0, BR.z0 + 0.15, BR.x1, BR.z0 + 0.15, FH),
  ...rail(BR.x0, BR.z1 - 0.15, BR.x1, BR.z1 - 0.15, FH),
  { x: 8.6, y: (FH - 0.3) / 2, z: bz, w: 0.8, h: FH - 0.3, d: 0.8 }, // piers, either side of the hole
  { x: 15.0, y: (FH - 0.3) / 2, z: bz, w: 0.8, h: FH - 0.3, d: 0.8 },
  // roof slats over each end (drawn only: the middle stays open to the sky,
  // where the jump pad lands you)
  ...[7, 9].flatMap((x) => [BR.z0 + 0.15, BR.z1 - 0.15].map((z) => ({ x, y: FH + 1.3, z, w: 0.3, h: 2.6, d: 0.3 }))),
  ...[14, 16].flatMap((x) => [BR.z0 + 0.15, BR.z1 - 0.15].map((z) => ({ x, y: FH + 1.3, z, w: 0.3, h: 2.6, d: 0.3 }))),
  ...[6.8, 7.6, 8.4, 9.2, 14.2, 15.0, 15.8].map((x) => ({ x, y: FH + 2.7, z: bz, w: 0.2, h: 0.15, d: BR.z1 - BR.z0, deco: true })),
  B(6.6, 9.4, FH + 2.6, FH + 2.8, BR.z0, BR.z0 + 0.3, { deco: true }),
  B(6.6, 9.4, FH + 2.6, FH + 2.8, BR.z1 - 0.3, BR.z1, { deco: true }),
  B(13.9, 16.4, FH + 2.6, FH + 2.8, BR.z0, BR.z0 + 0.3, { deco: true }),
  B(13.9, 16.4, FH + 2.6, FH + 2.8, BR.z1 - 0.3, BR.z1, { deco: true }),
  // crates staggered across it: no straight line down its length
  prop('skycrate', 9.6, BR.z0 + 1.0, 0, FH),
  prop('skycrate', 13.6, BR.z1 - 1.0, 0, FH),
];

// ------------------------------------------------------- annex and hangar --
const A = ANNEX, H = HANGAR;
const ANNEXES = [
  B(A.x0, A.x1, 0, FH, A.z0, A.z1),
  ...rail(A.x0 + 0.1, A.z0, A.x0 + 0.1, BR.z0, FH), // west edge (the bridge lands on the rest)
  ...rail(A.x0, A.z1 - 0.1, LIFT.x0, A.z1 - 0.1, FH), // north edge, open over the lift
  ...rail(LIFT.x1, A.z1 - 0.1, A.x1, A.z1 - 0.1, FH),
  ...rail(A.x1 - 0.1, A.z0, A.x1 - 0.1, -8.6, FH), // east edge, open where the stair arrives
  ...rail(A.x1 - 0.1, -6.0, A.x1 - 0.1, A.z1, FH),
  ...flight({ x: 24.8, z: -2.5, dir: '-z', y0: 0, rise: FH, rails: 'right' }),
  // across the stair's top: walking straight on doesn't drop you to the deck
  ...rail(A.x1, -8.25, 25.7, -8.25, FH),
];

/** Thin panel seams on a wall face (drawn only): every `step` metres from a to b. */
function seams(axis, at, a, b, y0, y1, step = 2.4) {
  const out = [];
  for (let u = a + step; u < b - 0.3; u += step) {
    out.push(axis === 'x'
      ? { x: u, y: (y0 + y1) / 2, z: at, w: 0.08, h: y1 - y0, d: 0.06, c: 0x9aa2ad, deco: true, noEdge: true }
      : { x: at, y: (y0 + y1) / 2, z: u, w: 0.06, h: y1 - y0, d: 0.08, c: 0x9aa2ad, deco: true, noEdge: true });
  }
  return out;
}

const T = 0.4; // hangar wall
const HANGARS = [
  // north wall: a side door below, the mezzanine's door above (onto the annex)
  B(H.x0, 18.8, 0, H.top, H.z1 - T, H.z1),
  B(18.8, 20.4, 5.6, H.top, H.z1 - T, H.z1),
  B(18.8, 20.4, 0, FH, H.z1 - T, H.z1, { noEdge: true }),
  B(20.4, 25.2, 0, H.top, H.z1 - T, H.z1),
  B(25.2, 26.8, 2.4, H.top, H.z1 - T, H.z1),
  B(26.8, H.x1, 0, H.top, H.z1 - T, H.z1),
  B(H.x1 - T, H.x1, 0, H.top, H.z0, H.z1 - T), // east
  B(H.x0, H.x1 - T, 0, H.top, H.z0, H.z0 + T), // south
  // west, with the big door
  B(H.x0, H.x0 + T, 0, H.top, H.z0 + T, DOOR.z0),
  B(H.x0, H.x0 + T, 0, H.top, DOOR.z1, H.z1 - T),
  B(H.x0, H.x0 + T, DOOR.h, H.top, DOOR.z0, DOOR.z1),
  B(H.x0 - 0.3, H.x1 + 0.3, H.top, H.top + 0.5, H.z0 - 0.3, H.z1 + 0.3), // roof, its eave proud of the walls
  // the door's frame: a heavy jamb each side and a lintel, lit
  B(H.x0 - 0.5, H.x0, 0, DOOR.h + 0.6, DOOR.z0 - 0.6, DOOR.z0, { e: 0x7fd8ff }),
  B(H.x0 - 0.5, H.x0, 0, DOOR.h + 0.6, DOOR.z1, DOOR.z1 + 0.6, { e: 0x7fd8ff }),
  B(H.x0 - 0.5, H.x0, DOOR.h, DOOR.h + 0.6, DOOR.z0, DOOR.z1, { e: 0x7fd8ff }),
  B(H.x0 - 0.8, H.x0 - 0.2, 0.0, 0.12, DOOR.z0 - 0.6, DOOR.z1 + 0.6, { deco: true, e: 0x7fd8ff }), // the threshold strip
  // a band of glowing stripes over the door (the team's mark)
  ...[-1.2, 0, 1.2].map((dz) => B(H.x0 - 0.06, H.x0, DOOR.h + 1.0, H.top - 0.6, (DOOR.z0 + DOOR.z1) / 2 + dz - 0.18, (DOOR.z0 + DOOR.z1) / 2 + dz + 0.18, { deco: true, c: 0x6ec3ff })),
  // panel seams round the outside
  ...seams('z', H.x0 - 0.03, H.z0, DOOR.z0 - 0.6, 0.3, H.top - 0.2),
  ...seams('z', H.x0 - 0.03, DOOR.z1 + 0.6, H.z1, 0.3, H.top - 0.2),
  ...seams('z', H.x1 + 0.03, H.z0, H.z1, 0.3, H.top - 0.2),
  ...seams('x', H.z0 - 0.03, H.x0, H.x1, 0.3, H.top - 0.2),
  ...seams('x', H.z1 + 0.03, 20.4, 25.2, FH + 0.2, H.top - 0.2),
  // the mezzanine: along the north wall and down the east wall, its stair up the south wall
  B(H.x0 + T, H.x1 - T, FH - 0.3, FH, -13.4, H.z1 - T),
  B(26.4, H.x1 - T, FH - 0.3, FH, H.z0 + T, -13.4),
  ...rail(H.x0 + T, -13.5, 26.4, -13.5, FH),
  ...rail(26.5, -22.6, 26.5, -13.4, FH),
  ...flight({ x: 20.8, z: -23.4, dir: '+x', y0: 0, rise: FH, rails: 'right' }),
  // gantry lights under the roof (drawn only)
  ...[17.5, 21.3, 25.1].map((x) => B(x - 0.15, x + 0.15, H.top - 0.5, H.top - 0.3, H.z0 + 1, H.z1 - 1, { deco: true, e: 0x7fd8ff })),
  // the aircraft parked inside: cover (its fuselage stops you; the rest is drawn only)
  prop('aircraft', 20.5, -19.6, Math.PI, 0, { deco: true }),
  B(17.3, 23.8, 0.3, 1.7, -20.7, -18.5, { hidden: true }),
  prop('skycrate', 15.2, -23.4, 0),
  prop('skycrate', 15.2, -11.4, 0),
  prop('skystack', 27.3, -11.6, Math.PI / 2),
  // on the roof: stepped masses (plant rooms), as in the art
  B(15.5, 21.5, H.top + 0.5, H.top + 2.0, -23.6, -18.0, { deco: true }),
  B(16.2, 19.6, H.top + 2.0, H.top + 2.8, -22.8, -19.2, { deco: true }),
  B(24.0, 27.8, H.top + 0.5, H.top + 1.4, -18.5, -15.0, { deco: true }),
  // on the roof
  prop('dish', 25.5, -13.5, -Math.PI / 4, H.top + 0.5, { deco: true }),
  prop('vent', 18.0, -21.0, 0, H.top + 2.8, { deco: true }),
  prop('antenna', 27.4, -23.4, 0, H.top + 0.5, { deco: true }),
  prop('vent', 21.5, -12.0, Math.PI / 2, H.top + 0.5, { deco: true }),
  // the blast wall outside the big door: the tower can't see into the spawn
  ...parapet({ x0: 11.2, z0: -20.0, x1: 11.2, z1: -14.0, h: 1.5, t: 0.5 }),
];

// ---------------------------------------------------- the deck, its edges --
const EDGES = [
  // east edge (with a drop at z 2 .. 4), north edge, the notch
  ...rail(HX - 0.1, -HZ, HX - 0.1, 2),
  ...rail(HX - 0.1, 4, HX - 0.1, NOTCH.z0),
  ...warnPosts([[HX - 0.15, 1.85], [HX - 0.15, 4.15]]),
  ...rail(-HX, HZ - 0.1, NOTCH.x0, HZ - 0.1),
  ...rail(NOTCH.x0, NOTCH.z0 + 0.1, HX, NOTCH.z0 + 0.1),
  ...rail(NOTCH.x0 + 0.1, NOTCH.z0, NOTCH.x0 + 0.1, HZ),
  // round the hole: railed except its north side's middle (the drop)
  ...rail(HOLE.x0 - 0.1, HOLE.z0, HOLE.x0 - 0.1, HOLE.z1),
  ...rail(HOLE.x1 + 0.1, HOLE.z0, HOLE.x1 + 0.1, HOLE.z1),
  ...rail(HOLE.x0, HOLE.z0 - 0.1, HOLE.x1, HOLE.z0 - 0.1),
  ...rail(HOLE.x0, HOLE.z1 + 0.1, 10.5, HOLE.z1 + 0.1),
  ...rail(12.5, HOLE.z1 + 0.1, HOLE.x1, HOLE.z1 + 0.1),
  ...warnPosts([[10.35, HOLE.z1 + 0.15], [12.65, HOLE.z1 + 0.15]]),
];

// the deck's paving: tile joints every 4 m (drawn only, cut round the holes)
// and a glowing rim along its outer face, as in the art
const CUTS = [HOLE, NOTCH, { x0: -HOLE.x1, x1: -HOLE.x0, z0: -HOLE.z1, z1: -HOLE.z0 }, { x0: -NOTCH.x1, x1: -NOTCH.x0, z0: -NOTCH.z1, z1: -NOTCH.z0 }];
function spans(a0, a1, cuts) { // [a0, a1] minus the given intervals
  const out = [];
  let a = a0;
  for (const [c0, c1] of cuts.sort((p, q) => p[0] - q[0])) {
    if (c0 > a) out.push([a, Math.min(c0, a1)]);
    a = Math.max(a, c1);
  }
  if (a < a1) out.push([a, a1]);
  return out.filter(([p, q]) => q - p > 0.2);
}
const JOINT = 0x9ea6b1;
const TILES = [];
for (let z = -24; z <= 24; z += 4) {
  for (const [x0, x1] of spans(-HX, HX, CUTS.filter((c) => z > c.z0 && z < c.z1).map((c) => [c.x0, c.x1]))) {
    TILES.push({ x: (x0 + x1) / 2, y: 0.005, z, w: x1 - x0, h: 0.012, d: 0.06, c: JOINT, deco: true, noEdge: true });
  }
}
for (let x = -28; x <= 28; x += 4) {
  for (const [z0, z1] of spans(-HZ, HZ, CUTS.filter((c) => x > c.x0 && x < c.x1).map((c) => [c.z0, c.z1]))) {
    TILES.push({ x, y: 0.005, z: (z0 + z1) / 2, w: 0.06, h: 0.012, d: z1 - z0, c: JOINT, deco: true, noEdge: true });
  }
}
// the rim: a lit band round the deck's outer faces (the (+x) half: east, north, the notch; its twin the rest)
const rimX = (x0, x1, z) => ({ x: (x0 + x1) / 2, y: -0.25, z, w: x1 - x0, h: 0.12, d: 0.05, c: 0x8fd6ff, e: 0x7fd8ff, deco: true });
const rimZ = (z0, z1, x) => ({ x, y: -0.25, z: (z0 + z1) / 2, w: 0.05, h: 0.12, d: z1 - z0, c: 0x8fd6ff, e: 0x7fd8ff, deco: true });
const RIM = [rimZ(-HZ, NOTCH.z0, HX + 0.03), rimX(-HX, NOTCH.x0, HZ + 0.03), rimX(NOTCH.x0, HX, NOTCH.z0 - 0.03), rimZ(NOTCH.z0, HZ, NOTCH.x0 - 0.03)];

// cover on the open deck
const COVER = [
  prop('skystack', 6.5, -13, Math.PI / 2),
  prop('skycrate', 4.8, -15.5, 0.3),
  prop('barrier', 13.8, 9, 0),
  prop('barrier', 16.2, 9, 0),
  prop('skycrate', 21.5, 9.5, 0),
  prop('skystack', 22.5, 13, 0),
  prop('barrier', -2.75, -13, 0),
  prop('skystack', 9.5, 17.5, 0),
  prop('barrier', 3, 20, 0),
  prop('skycrate', 3.5, 9.5, 0.2),
  // floor light strips leading out of the hangar door and round the tower
  prop('lightstrip', 15.0, -12.5, 0, 0, { deco: true }),
  prop('lightstrip', 9.5, -10.0, Math.PI / 2, 0, { deco: true }),
  prop('lightstrip', 8.5, 2.5, Math.PI / 2, 0, { deco: true }),
];

// the lift's cage (the pads and the lift platform are drawn by world/gadgets.js)
const GADGETS = [
  { x: LIFT.x0 - 0.15, y: FH + 0.6, z: LIFT.z1 - 0.15, w: 0.3, h: 2 * FH, d: 0.3, e: WARN, deco: true },
  { x: LIFT.x1 + 0.15, y: FH + 0.6, z: LIFT.z1 - 0.15, w: 0.3, h: 2 * FH, d: 0.3, e: WARN, deco: true },
];

// the deck's underside: heavy blocks hanging under it, as in the art (drawn only)
const UNDER = [
  prop('keel', 22, -17, 0, -1.2, { deco: true }),
  prop('keel', 4, 16, Math.PI / 2, -1.2, { deco: true }),
  prop('keel', 24, 8, 0.4, -1.2, { deco: true }),
  prop('keel', -12, -18, Math.PI / 2, -1.2, { deco: true }),
  prop('keel', 10, -4, 0, -1.2, { deco: true }),
];

// the deck's thick outer face: a skirt hung under the edges, lit along its foot (drawn only)
const skirtX = (x0, x1, z0, z1) => B(x0, x1, -2.6, -1.2, z0, z1, { deco: true });
const SKIRT = [
  skirtX(HX - 0.8, HX, -HZ, NOTCH.z0),
  skirtX(-HX, NOTCH.x0, HZ - 0.8, HZ),
  skirtX(NOTCH.x0, HX, NOTCH.z0, NOTCH.z0 + 0.8),
  skirtX(NOTCH.x0, NOTCH.x0 + 0.8, NOTCH.z0 + 0.8, HZ - 0.8),
];

// a raised curb along the deck's outer edges, under the railings (drawn only)
const curbX = (x0, x1, z0, z1) => B(x0, x1, 0, 0.32, z0, z1, { deco: true });
const CURB = [
  curbX(HX - 0.6, HX, -HZ, NOTCH.z0),
  curbX(-HX, NOTCH.x0, HZ - 0.6, HZ),
  curbX(NOTCH.x0, HX, NOTCH.z0, NOTCH.z0 + 0.6),
  curbX(NOTCH.x0, NOTCH.x0 + 0.6, NOTCH.z0 + 0.6, HZ - 0.6),
];

const HALF = [...TOWER, ...SKYBRIDGE, ...ANNEXES, ...HANGARS, ...EDGES, ...COVER, ...GADGETS, ...UNDER, ...RIM, ...CURB, ...SKIRT];

const CENTRE = [
  B(-3.5, 3.5, 6.0, 2 * FH, -3.5, 3.5, { sym: true }), // the lookout floor
  { ...prop('cupola', 0, 0, 0, 2 * FH, { deco: true }), sym: true }, // the crown over the lookout
  { ...prop('plazaring', 0, 0, 0, 0, { deco: true }), sym: true }, // the lit ring round the tower's foot
  { ...prop('capring', 0, 0, 0, 2 * FH, { deco: true }), sym: true }, // where the laser appears
];

// invisible walls round the void: nobody walks or jumps out of the map
const SHELL = [
  { x: 0, y: 0, z: SZ / 2 - 0.5, w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: 0, y: 0, z: -(SZ / 2 - 0.5), w: SX, h: 40, d: 1, wall: true, hidden: true },
  { x: SX / 2 - 0.5, y: 0, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
  { x: -(SX / 2 - 0.5), y: 0, z: 0, w: 1, h: 40, d: SZ - 2, wall: true, hidden: true },
];

// far scenery (drawn only, outside the bounds): a cloud sea far below and a
// few distant floating islands
const CLOUD = 0xf6f9ff;
// a fixed pseudo-random scatter (no Math.random in a map: every client builds the same one)
const hash = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const PUFFS = [];
// a cloud sea: two layers well below the deck, thickest round the base, thinning out
for (let i = 0; i < 110; i++) {
  const a = hash(i) * Math.PI * 2, r = 10 + Math.pow(hash(i + 100), 0.7) * 230;
  const y = (i % 2 ? -40 : -60) - hash(i + 300) * 14;
  PUFFS.push({ ...prop('cloud', Math.cos(a) * r, Math.sin(a) * r, hash(i + 400) * Math.PI, y, { deco: true }), c: CLOUD, noEdge: true });
}
const FAR = [
  ...PUFFS,
  ...[[-95, -60, 4, 0.6], [110, 30, 10, 2.2], [-70, 110, -2, 4.0], [60, -120, 14, 1.1], [-130, 40, -8, 5.0]]
    .map(([x, z, y, ry]) => prop('island', x, z, ry, y, { deco: true })),
];

const mirror = mirrorPiece;
const padTo = { x: 11.5, y: FH, z: bz }; // the middle of the bridge

export const SKYBASE = {
  label: 'SKYBASE',
  note: 'A floating base: bridges, jump pads, and a long way down',
  roundTime: 45,
  layout: {
    size: SX,
    depth: SZ,
    grid: false,
    panels: true, // panel seams on every wall
    halo: true, // neon glow
    sky: { top: 0x3f8fe0, horizon: 0xcfe6fb, below: 0xa9cff2, fog: [140, 700] },
    color: 0xc4cad3, // white panels
    edgeColor: 0x4fb2ff, // blue neon
    floorColor: 0xb3bac4,
    killY: -8, // below this, the void has you
    power: { x: 0, y: 2 * FH, z: 0 }, // the orbital laser appears on the lookout
    hill: { x: 0, z: 0, r: 7, y0: -0.5, y1: 4.5 }, // the tower's base and its ring
    pickups: [{ x: 0, y: 0, z: 0 }, { x: 15, y: 0, z: 15 }, { x: -15, y: 0, z: -15 }],
    pads: [
      { x: PAD.x, y: 0, z: PAD.z, to: padTo },
      { x: -PAD.x, y: 0, z: -PAD.z, to: { x: -padTo.x, y: padTo.y, z: -padTo.z } },
    ],
    lifts: [
      { x0: LIFT.x0, x1: LIFT.x1, z0: LIFT.z0, z1: LIFT.z1, y0: 0, y1: FH },
      { x0: -LIFT.x1, x1: -LIFT.x0, z0: -LIFT.z1, z1: -LIFT.z0, y0: 0, y1: FH },
    ],
    far: FAR,
    boxes: [...SHELL, ...DECK, ...TILES, ...CENTRE, ...HALF, ...HALF.map(mirror)],
    spawns: [
      { x: 21.3, y: 0, z: -15.6, yaw: Math.PI / 2 },
      { x: -21.3, y: 0, z: 15.6, yaw: -Math.PI / 2 },
    ],
  },
};
