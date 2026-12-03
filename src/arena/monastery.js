/**
 * MONASTERY — an original mountain monastery, 64 x 56 m, point-symmetric.
 *
 * The mood (sandstone walls, timber roofs, plank crates, warm light, a
 * watch tower over a yard) comes from the user's mood board; the layout is
 * this game's own: two mirrored halves around a roofed prayer hall.
 *
 * The +x side (the -x side is its 180-degree twin):
 *   spawn yard    x 21..31, |z| < 7, door north (alley) and south (tower street)
 *   forecourt     x 6..21 in front of the hall's east door, a crate stack
 *                 breaking the spawn-to-spawn line
 *   cloister      north-east: an open court with a two-storey arcade along
 *                 the outer wall (gallery at 3.2) and a dormitory you can climb
 *   south plaza   south of the hall: the watch tower's door, the library's door
 *   long lane     along the south wall, 23 m straight: the sniper lane, with
 *                 the library's upper windows over it
 * The two halves meet at the prayer hall (doors on all four sides, the hill
 * in King of the Hill) and through the dividing wall at x = 0 (a door each
 * side), so every route has a short way and a long way round.
 */
import { building, prop, mirrorPiece, wallWithOpenings } from './shapes.js';
import { tower, arcade } from './town.js';

const S = 64, D = 56;
const H = S / 2, HZ = D / 2;
const IX = H - 1, IZ = HZ - 1; // inner faces of the outer walls (31, 27)
const quiet = (list) => list.map((p) => ({ ...p, noEdge: true }));

// the prayer hall: 12 x 10, 4.4 high, centred on the map
const HALL = { x: 6, z: 5, h: 4.4, t: 0.5 };
const HALL_DOOR = { w: 2.2, top: 2.6 };

const MIDDLE = [
  { x: 0, y: HALL.h + 0.15, z: 0, w: 2 * HALL.x + 0.4, h: 0.3, d: 2 * HALL.z + 0.4 }, // roof
  { x: 0, y: 0.6, z: 0, w: 2.4, h: 1.2, d: 2.4 }, // the altar: cover in the middle
  { ...prop('towerroof', 0, 0, 0, HALL.h + 0.3), sym: true },
];

const HALF = [
  // ---- prayer hall: east wall (door south of centre), north wall (door east of centre, a window west)
  ...quiet(wallWithOpenings({
    axis: 'z', from: -HALL.z, to: HALL.z, at: HALL.x - HALL.t / 2, h: HALL.h, t: HALL.t,
    openings: [{ c: -2, w: HALL_DOOR.w, bottom: 0, top: HALL_DOOR.top }],
  })),
  ...quiet(wallWithOpenings({
    axis: 'x', from: -HALL.x + HALL.t, to: HALL.x - HALL.t, at: HALL.z - HALL.t / 2, h: HALL.h, t: HALL.t,
    openings: [{ c: 2.2, w: HALL_DOOR.w, bottom: 0, top: HALL_DOOR.top }, { c: -3, w: 1.4, bottom: 1.1, top: 2.1 }],
  })),
  { x: 2.6, y: HALL.h / 2, z: -2.2, w: 0.7, h: HALL.h, d: 0.7 }, // columns inside, either side of the altar
  prop('doorframe', HALL.x, -2, Math.PI / 2, 0, { deco: true }),
  prop('doorframe', 2.2, HALL.z, 0, 0, { deco: true }),
  prop('lantern', HALL.x, 0.2, Math.PI / 2, 2.6, { deco: true }),

  // ---- the dividing wall north of the hall (x = 0), one door
  ...quiet(wallWithOpenings({
    axis: 'z', from: HALL.z, to: IZ, at: 0, h: 3.6, t: 0.4,
    openings: [{ c: 15, w: 1.8, bottom: 0, top: 2.5 }],
  })),

  // ---- the north line z = 7: forecourt arch to the cloister, spawn door to the alley
  ...quiet(wallWithOpenings({
    axis: 'x', from: 6.5, to: IX, at: 7, h: 3.6, t: 0.4,
    openings: [{ c: 13.5, w: 4, bottom: 0, top: 3.0 }, { c: 27, w: 2.4, bottom: 0, top: 2.6 }],
  })),
  // ---- the south line z = -7: forecourt door to the south plaza, the tower's face, spawn door to the tower street
  ...quiet(wallWithOpenings({
    axis: 'x', from: 6.5, to: 13, at: -7, h: 3.6, t: 0.4,
    openings: [{ c: 9.6, w: 2, bottom: 0, top: 2.6 }],
  })),
  ...quiet(wallWithOpenings({
    axis: 'x', from: 19, to: IX, at: -7, h: 3.6, t: 0.4,
    openings: [{ c: 26, w: 2.4, bottom: 0, top: 2.6 }],
  })),
  ...tower({ x: 16, z: -10.2, s: 6 }), // north face on the z = -7 line, door on its -x face into the plaza

  // ---- spawn yard: low walls at its mouth
  prop('coverwall', 21.6, 3.6, Math.PI / 2, 0, { sx: 2.2 }),
  prop('coverwall', 21.6, -3.6, Math.PI / 2, 0, { sx: 2.2 }),
  prop('crate', 29.6, 5.6),

  // ---- forecourt
  prop('cratestack', 15, 0.4, Math.PI / 2),
  prop('crate', 9.5, 3.6),
  prop('crate', 10.8, 3.8, 0.4),
  prop('coverwall', 10, -4.4, 0, 0, { sx: 2 }),

  // ---- cloister: the arcade along the north wall, the dormitory in the east
  ...arcade({ x: 11, zf: 22.5, zb: IZ, bays: 4 }),
  ...building({
    x: 27, z: 14.5, w: 8, d: 9, ornate: true, stair: '+x',
    doors: [{ side: '-z', at: 1 }, { side: '-x', at: -2 }],
    windows: [{ side: '-x', floor: 1, at: 2, balcony: true }, { side: '+z', floor: 1, at: -1.5 }],
  }),
  prop('planter', 7, 11),
  prop('cratestack', 13.5, 16.5),
  prop('crate', 4, 19),
  prop('crate', 18.5, 11.2, 0.3),
  prop('bench', 3, 8.2),

  // ---- south: the library along the lane (upper windows over it), the lane's cover
  ...building({
    x: 17, z: -18.75, w: 18, d: 4.5, ornate: true, stair: '-x',
    doors: [{ side: '-x', at: 0 }, { side: '+x', at: 0 }, { side: '+z', at: -4.5, awning: true }],
    windows: [{ side: '-z', floor: 1, at: -5 }, { side: '-z', floor: 1, at: 1 }, { side: '-z', floor: 1, at: 6 }, { side: '+z', floor: 1, at: 4 }],
  }),
  prop('stall', 4.5, -20, 0),
  prop('crate', 9.8, -12.5),
  prop('planter', 3.2, -9.2),
  prop('crate', 21.5, -25.4),
  prop('crate', 22.8, -25.6, 0.5),
  prop('coverwall', 14, -22, 0, 0, { sx: 2 }),
  prop('cratestack', 24.5, -13.5, Math.PI / 2),
];

// timber: every roof slab and roofline (a flat piece at roof height) is dark wood against the sandstone
const WOOD = 0x7a5232;
const timber = (list) => list.map((b) => (!b.prop && !b.hidden && b.h <= 0.35 && b.y > 4 ? { ...b, c: WOOD } : b));

const SHELL = [
  { x: 0, y: -0.25, z: 0, w: S, h: 0.5, d: D, floor: true, noEdge: true },
  { x: 0, y: 4, z: HZ - 0.5, w: S, h: 8, d: 1, wall: true },
  { x: 0, y: 4, z: -(HZ - 0.5), w: S, h: 8, d: 1, wall: true },
  { x: H - 0.5, y: 4, z: 0, w: 1, h: 8, d: D - 2, wall: true },
  { x: -(H - 0.5), y: 4, z: 0, w: 1, h: 8, d: D - 2, wall: true },
  // invisible walls above them: a jump from the tower stays in the map
  { x: 0, y: 15, z: IZ + 0.5, w: S, h: 14, d: 1, hidden: true },
  { x: 0, y: 15, z: -(IZ + 0.5), w: S, h: 14, d: 1, hidden: true },
  { x: IX + 0.5, y: 15, z: 0, w: 1, h: 14, d: D - 2, hidden: true },
  { x: -(IX + 0.5), y: 15, z: 0, w: 1, h: 14, d: D - 2, hidden: true },
];

export const MONASTERY = {
  label: 'MONASTERY',
  note: 'Mountain monastery: a prayer hall, two cloisters, a long lane',
  roundTime: 45,
  layout: {
    size: S,
    depth: D,
    color: 0xcdb58c, // sandstone
    floorColor: 0x9c8e79, // worn paving
    edgeColor: 0xffb24d, // warm lamp light
    hill: { x: 0, z: 0, r: 5, y0: -0.5, y1: 3 },
    pickups: [{ x: 3, y: 0, z: 13 }, { x: -3, y: 0, z: -13 }],
    grid: false,
    boxes: [...SHELL, ...timber(MIDDLE), ...timber(HALF), ...timber(HALF).map(mirrorPiece)],
    spawns: [
      { x: 27.5, y: 0, z: 0, yaw: Math.PI / 2 },
      { x: -27.5, y: 0, z: 0, yaw: -Math.PI / 2 },
    ],
  },
};
