/**
 * CRANE YARD — a construction site on a skyscraper roof, 52 x 44 m,
 * point-symmetric. Built for 1v1 movement fights: three heights everywhere,
 * things to hook, short ways up and fast ways down.
 *
 *   PIT     y -3.2  a sunken court in the middle (26 x 18): containers and
 *                   crates for close fights, a stair up in each corner
 *   DECK    y 0     the roof round the pit (spawns on the east and west decks),
 *                   four bridges across the pit to the frame's middle floor
 *   FRAME           a half-built concrete frame in the middle: pit floor, a
 *                   middle floor at deck height (the bridges land on it), an
 *                   open roof at 3.2 under a steel crown (6.4) to hook; jump
 *                   pads beside the spawns throw you onto that roof
 *   CORNERS         two opposite corners hold a scaffold deck at 3.2 over a
 *                   pair of containers; the other two a tower crane: scaffold
 *                   at 3.2, a perch at 6.4, and a jib at 11 you can only reach
 *                   by hook, hammer or rocket
 *
 * Fun first: plain coloured boxes (concrete grey, red steel, yellow crane,
 * red/blue/orange containers), no detail props that cost tablet frames.
 * The (+x) half is written out; the other is its 180-degree twin.
 */
import { prop, mirrorPiece } from './shapes.js';
import { flight } from './town.js';

const HX = 26, HZ = 22; // the roof
const FH = 3.2; // a storey
const PX = 13, PZ = 9; // the pit's half size
const T = 5; // the frame's half size

const CONC = 0xc3c6cb, CONC2 = 0x868c95, PITC = 0x737b86, STEEL = 0xc0392b, YELLOW = 0xf2b51d, DARK = 0x3b4046, WOOD = 0xc08f55;
const CONT = { red: 0xc44536, blue: 0x3f6fb5, orange: 0xdd8a2c };

/** A box from its extents. */
const B = (x0, x1, y0, y1, z0, z1, extra) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, ...extra });

/** A shipping container (6.06 x 2.59 x 2.44) at (x, z) on y0, long side along x unless turned. */
function container(x, z, y0, c, turned = false) {
  const ry = turned ? Math.PI / 2 : 0;
  return [
    { x, y: y0 + 1.295, z, w: turned ? 2.44 : 6.06, h: 2.59, d: turned ? 6.06 : 2.44, hidden: true },
    { ...prop('sw_container', x, z, ry, y0, { deco: true }), c, noEdge: true, plain: true },
    { ...prop('sw_containertrim', x, z, ry, y0, { deco: true }), c: DARK, noEdge: true, plain: true },
  ];
}
const crate = (x, z, y0) => ({ x, y: y0 + 0.6, z, w: 1.2, h: 1.2, d: 1.2, c: WOOD });

/** A yellow railing along an axis-aligned edge on y0: a hidden wall stops you, a bar and posts draw it. */
function rail(x0, z0, x1, z1, y0) {
  const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const bar = (y, h) => (alongX ? { x, y, z, w: len, h, d: 0.08 } : { x, y, z, w: 0.08, h, d: len });
  const out = [
    { ...bar(y0 + 0.55, 1.1), hidden: true },
    { ...bar(y0 + 1.05, 0.08), c: YELLOW, deco: true, noEdge: true },
    { ...bar(y0 + 0.55, 0.06), c: YELLOW, deco: true, noEdge: true },
  ];
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i <= n; i++) {
    const u = -len / 2 + (len * i) / n;
    out.push({ x: alongX ? x + u : x, y: y0 + 0.55, z: alongX ? z : z + u, w: 0.08, h: 1.1, d: 0.08, c: YELLOW, deco: true, noEdge: true });
  }
  return out;
}

/** A red steel column from y0 to y1 at (x, z). */
const column = (x, z, y0, y1, s = 0.5) => B(x - s / 2, x + s / 2, y0, y1, z - s / 2, z + s / 2, { c: STEEL });

// ------------------------------------------------------------------ ground --
const GROUND = [
  B(PX, HX, -FH, 0, -PZ, PZ, { floor: true, noEdge: true }), // east deck
  B(-HX, HX, -FH, 0, PZ, HZ, { floor: true, noEdge: true }), // north deck
  // a yellow line round the pit's lip (drawn only)
  B(PX, PX + 0.25, 0, 0.02, -PZ, PZ, { c: YELLOW, deco: true, noEdge: true }),
  B(-PX, PX + 0.25, 0, 0.02, PZ, PZ + 0.25, { c: YELLOW, deco: true, noEdge: true }),
];

// ------------------------------------------------------------------- frame --
// The middle floor (deck height) has a stair hole on each side; the roof is whole.
const FRAME_HALF = [
  B(2.8, T, -0.3, 0, 3.2, T, { floor: true, c: CONC2 }),
  B(-T, -2.8, -0.3, 0, 3.2, T, { floor: true, c: CONC2 }),
  ...flight({ x: -2.8, z: 4.0, dir: '+x', y0: -FH, rise: FH }), // pit -> middle floor
  // corner columns, one segment per storey
  ...[[T - 0.3, T - 0.3], [T - 0.3, -(T - 0.3)]].flatMap(([x, z]) => [
    column(x, z, -FH, -0.3, 0.6), column(x, z, 0, FH - 0.3, 0.6), column(x, z, FH, 2 * FH - 0.4, 0.6),
  ]),
  // the steel crown over the roof: beams along x to hook and to stand on (open along x: the pads fly in that way)
  B(-T, T, 2 * FH - 0.4, 2 * FH, T - 0.6, T, { c: STEEL }),
  // roof cover
  B(1.6, 3.6, FH, FH + 1.0, 1.6, 2.4, { c: CONC }),
  // middle floor cover
  crate(3.4, -2.2, 0),
];
const FRAME_CENTRE = [
  B(-T, T, -0.3, 0, -3.2, 3.2, { floor: true, c: CONC2, sym: true }), // middle floor band
  B(-T, T, FH - 0.3, FH, -T, T, { floor: true, c: CONC2, sym: true }), // roof
  B(-1.2, 1.2, -FH, -0.3, -1.2, 1.2, { c: CONC, sym: true }), // the lift core: breaks the spawn-to-spawn line
  B(-1.2, 1.2, 0, FH - 0.3, -1.2, 1.2, { c: CONC, sym: true }),
  B(-PX, PX, -FH - 0.5, -FH, -PZ, PZ, { floor: true, c: PITC, sym: true }), // the pit floor
];

// ----------------------------------------------------------------- bridges --
const BRIDGES = [
  B(T, PX, -0.3, 0, -1, 1, { c: DARK }), // east: deck -> middle floor
  ...rail(T, 1, PX, 1, 0), ...rail(T, -1, PX, -1, 0),
  B(3, T, -0.3, 0, T, PZ, { c: DARK }), // north
  ...rail(3, T, 3, PZ, 0), ...rail(T, T + 0.4, T, PZ, 0),
];

// --------------------------------------------------------------------- pit --
const PIT = [
  ...flight({ x: 6, z: 8.0, dir: '+x', y0: -FH, rise: FH }), // up to the north deck
  ...flight({ x: 12, z: -8, dir: '+z', y0: -FH, rise: FH }), // up to the east deck
  // landings at the stairs' heads, joining the decks (and the east bridge)
  B(11.6, PX, -FH, 0, 7.2, PZ, { c: CONC, noEdge: true }),
  B(11.2, PX, -FH, 0, -2.4, -1, { c: CONC, noEdge: true }),
  ...container(8.4, 5.9, -FH, CONT.blue),
  crate(7.4, -4.2, -FH), crate(8.6, -4.6, -FH), crate(8.0, -4.4, -FH + 1.2),
  B(6.5, 9.5, -FH, -FH + 1.1, -7.6, -7.2, { c: STEEL }), // low wall
];

// ----------------------------------------------------------- spawn decks --
const DECK = [
  ...container(16.5, -4.6, 0, CONT.orange, true), // spawn cover
  B(16.2, 17.4, 0, 1.1, 5.5, 8.5, { c: CONC }), // low wall by the pad
];

// ---------------------------------------------- corner A: container scaffold --
// (+x, +z): a steel deck at 3.2 over two containers, a stair up from the deck
const CORNER_A = [
  B(14, 24, FH - 0.3, FH, 12, 20, { floor: true, c: STEEL, noEdge: false }),
  ...flight({ x: 15, z: 6.4, dir: '+z', y0: 0, rise: FH }), // top lands on the steel deck at z 12
  ...[[14.25, 12.25], [23.75, 12.25], [23.75, 19.75], [14.25, 19.75]].map(([x, z]) => column(x, z, 0, FH - 0.3)),
  ...container(19.5, 18.4, 0, CONT.red),
  ...container(20.2, 14.6, 0, CONT.blue),
  ...container(20, 18.4, FH, CONT.blue), // cover on the steel deck
  crate(16.6, 14.6, FH), crate(16.6, 13.4, FH),
  ...rail(14, 20, 24, 20, FH),
];

// --------------------------------------------------- corner B: tower crane --
// (+x, -z): scaffold at 3.2, a perch at 6.4 beside the mast, the jib at 11
const MAST = { x: 21.5, z: -17.5 };
const CORNER_B = [
  B(14, 25, FH - 0.3, FH, -20, -13, { floor: true, c: STEEL }),
  ...flight({ x: 24, z: -7.4, dir: '-z', y0: 0, rise: FH }), // deck -> scaffold
  ...flight({ x: 14.4, z: -19, dir: '+x', y0: FH, rise: FH }), // scaffold -> perch
  B(20, 25, 2 * FH - 0.3, 2 * FH, -20, -15.4, { floor: true, c: YELLOW }), // the perch
  ...rail(20, -15.4, 25, -15.4, 2 * FH),
  ...[[14.25, -13.25], [24.75, -13.25], [14.25, -19.75]].map(([x, z]) => column(x, z, 0, FH - 0.3)),
  column(24.75, -19.75, 0, FH - 0.3), column(24.75, -19.75, FH, 2 * FH - 0.3),
  column(20.25, -15.65, FH, 2 * FH - 0.3),
  // the mast (yellow lattice drawn as a solid post), the cab, the jib over the deck and its counter-jib
  B(MAST.x - 0.8, MAST.x + 0.8, 0, FH - 0.3, MAST.z - 0.8, MAST.z + 0.8, { c: YELLOW }),
  B(MAST.x - 0.8, MAST.x + 0.8, FH, 2 * FH - 0.3, MAST.z - 0.8, MAST.z + 0.8, { c: YELLOW }),
  B(MAST.x - 0.8, MAST.x + 0.8, 2 * FH, 9.4, MAST.z - 0.8, MAST.z + 0.8, { c: YELLOW }),
  B(MAST.x - 1.3, MAST.x + 1.3, 9.4, 11, MAST.z - 1.3, MAST.z + 1.3, { c: CONC }), // cab
  B(3, HX - 1.1, 11, 11.7, MAST.z - 0.7, MAST.z + 0.7, { c: YELLOW }), // jib + counter-jib
  B(MAST.x + 1.6, HX - 1.1, 9.9, 11, MAST.z - 1.2, MAST.z + 1.2, { c: CONC2 }), // counterweight
  B(MAST.x - 0.4, MAST.x + 0.4, 11.7, 14, MAST.z - 0.4, MAST.z + 0.4, { c: YELLOW }), // the peak
  // the hook's load hanging from the jib over the south deck
  B(7.95, 8.05, 6.4, 11, MAST.z - 0.05, MAST.z + 0.05, { c: DARK, deco: true, noEdge: true }),
  B(6.8, 9.2, 5.2, 6.4, MAST.z - 0.6, MAST.z + 0.6, { c: WOOD, deco: true }),
  ...container(11.5, -13, 0, CONT.red, true),
  ...container(18.5, -11, 0, CONT.blue),
  ...container(18.4, -16.6, 0, CONT.orange, true),
];

// ------------------------------------------------- the roof's edge and shell --
const EDGE = [
  B(HX - 0.6, HX, 0, 1.2, -HZ, HZ, { c: CONC, deco: true }), // parapet (the shell wall stops you)
  B(-HX + 0.6, HX - 0.6, 0, 1.2, HZ - 0.6, HZ, { c: CONC, deco: true }),
];
const SHELL = [
  { x: 0, y: 14, z: HZ - 0.5, w: 2 * HX, h: 36, d: 1, wall: true, hidden: true },
  { x: 0, y: 14, z: -(HZ - 0.5), w: 2 * HX, h: 36, d: 1, wall: true, hidden: true },
  { x: HX - 0.5, y: 14, z: 0, w: 1, h: 36, d: 2 * HZ - 2, wall: true, hidden: true },
  { x: -(HX - 0.5), y: 14, z: 0, w: 1, h: 36, d: 2 * HZ - 2, wall: true, hidden: true },
];

// far: the tower under the roof and a city round it (drawn only, a fixed scatter)
const hash = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const CITY = [0x8fa6c2, 0x9fb3cc, 0xb3c3d6, 0x7f96b4, 0xc5d0dc];
const FAR = [B(-HX, HX, -80, -FH - 0.5, -HZ, HZ, { c: 0xaeb6c0, noEdge: true })];
for (let i = 0; i < 46; i++) {
  const a = (i / 46) * Math.PI * 2 + hash(i) * 0.12, r = 60 + hash(i + 50) * 90;
  const x = Math.cos(a) * r, z = Math.sin(a) * r, s = 10 + hash(i + 90) * 14, top = -30 + hash(i + 130) * 60;
  FAR.push(B(x - s / 2, x + s / 2, -120, top, z - s / 2, z + s / 2, { c: CITY[i % CITY.length], noEdge: true }));
}

const HALF = [...GROUND, ...FRAME_HALF, ...BRIDGES, ...PIT, ...DECK, ...CORNER_A, ...CORNER_B, ...EDGE];

const PAD = { x: 17.5, z: 2.8 };
const PAD_TO = { x: 2.4, y: FH, z: -2.4 }; // the frame's roof

export const CRANE = {
  label: 'CRANE YARD',
  note: '1v1 — a roof site: pit, bridges, a frame and two cranes',
  roundTime: 40,
  layout: {
    size: 2 * HX,
    depth: 2 * HZ,
    grid: false,
    sky: { top: 0x4f93e0, horizon: 0xd6e8fa, below: 0xb5cce4, fog: [90, 420] },
    color: CONC,
    floorColor: 0xb4b8be,
    edgeColor: 0xffc24a,
    killY: -12, // nothing should get here; a glitch out of the pit ends in a respawn
    hill: { x: 0, z: 0, r: 6, y0: -0.5, y1: 4.5 },
    pickups: [{ x: 9.5, y: -FH, z: 1.8 }, { x: -9.5, y: -FH, z: -1.8 }],
    pads: [
      { x: PAD.x, y: 0, z: PAD.z, to: PAD_TO },
      { x: -PAD.x, y: 0, z: -PAD.z, to: { x: -PAD_TO.x, y: PAD_TO.y, z: -PAD_TO.z } },
    ],
    far: FAR,
    boxes: [...SHELL, ...FRAME_CENTRE, ...HALF, ...HALF.map(mirrorPiece)],
    spawns: [
      { x: 22, y: 0, z: 1.5, yaw: Math.PI / 2 },
      { x: -22, y: 0, z: -1.5, yaw: -Math.PI / 2 },
    ],
  },
};
