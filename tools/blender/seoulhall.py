"""
SEOUL's A main hall (the hanok on the maru, A heaven), from the hall turnaround sheet.
  blender -b -P tools/blender/seoulhall.py -- <out_dir>
One GLB per colour: the stone base and its dressed facing, the wooden deck, the
woodwork (posts, railing, gable), the dark frames and lattices, the plaster, the
hanji paper, the painted beams and brackets, the tiled roof, its soffit and the ridges.

Placed in the map at the base's centre (game x -64, z -41) on the yard (y 3.2).
Local frame: Blender X = game x + 64, Blender -Y = the front (game +z, the yard),
Z up from the yard. The base is 12 x 6 m; its deck top (3.2) is the maru.
The west side (x -6) and the back (y +3) stand against the courtyard walls; the
eaves reach over them (the map draws them lower there). The stair up (the map's)
comes in along the east side.

Play: the room is a closed block at the back (x -5.9..4, y 0.25..2.95); the
veranda in front (3.2 m deep) and on the stair side (2 m) stays open.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')

HX, FRONT, BACK = 6.0, -3.0, 3.0
STONE_TOP, DECK = 2.75, 3.2
POST_Y = -2.45  # the front row of posts
POSTS = [(-5.6, POST_Y), (-1.9, POST_Y), (1.9, POST_Y), (5.6, POST_Y), (5.6, 0.2), (5.6, 2.75)]
RX0, RX1, RY0, RY1 = -5.9, 4.0, 0.25, 2.95  # the room
ROOM_POSTS = [(-5.75, RY0), (-2.5, RY0), (0.75, RY0), (3.85, RY0), (3.85, RY1 - 0.15)]
POST_TOP = 6.25
CEIL = 6.35
# openings: (face, a0, a1, z0, z1, kind); face 'f' = the room's front (y RY0), 'e' = its east side (x RX1)
OPEN = [('f', -5.25, -3.0, 4.3, 5.5, 'win'), ('f', 1.25, 3.35, 4.3, 5.5, 'win'),
        ('e', 1.0, 2.2, 4.3, 5.3, 'win')] + \
       [('f', -2.38 + i * 0.75, -2.38 + (i + 1) * 0.75, 3.35, 5.75, 'door') for i in range(4)]
# the roof: hip-and-gable, centred on the base, the eaves 1.2 m out all round (over the
# courtyard walls at the west and the back too: the map draws those walls lower under it)
R = dict(ox0=-7.2, ox1=7.2, oy0=-4.2, oy1=4.2, ix0=-3.6, ix1=3.6, iy0=0.0, iy1=0.0, z_out=6.15, z_in=8.95, lift=0.45)
ENDS, RIDGE_Y = 0.55, 0.0


def face_box(bm, face, a0, a1, z0, z1, d0, d1):
    """A box on a room face: a0..a1 along the face, z0..z1, d0..d1 out from it."""
    if face == 'f':
        quad_box(bm, a0, a1, RY0 - d1, RY0 - d0, z0, z1)
    else:
        quad_box(bm, RX1 + d0, RX1 + d1, a0, a1, z0, z1)


# ------------------------------------------------------------------ stone --
reset()
box(2 * HX, BACK - FRONT, STONE_TOP, 0, 0, STONE_TOP / 2)
box(2 * HX - 0.3, BACK - FRONT - 0.3, DECK - 0.2 - STONE_TOP, 0, 0.15, (STONE_TOP + DECK - 0.2) / 2)  # the dark recess under the deck
for x, y in POSTS + ROOM_POSTS:  # the post pads (jucho)
    bevel(box(0.5, 0.5, 0.14, x, y, DECK + 0.07), 0.03)
export('sl_hall_base')

reset()  # the dressed blocks on the front face, the coping and the plinth
bm = bmesh.new()
ROW, GAP = 0.44, 0.03
for j in range(int((STONE_TOP - 0.2) / ROW)):
    z0, z1 = 0.2 + j * ROW + GAP / 2, 0.2 + (j + 1) * ROW - GAP / 2
    x = -HX - (0.0 if j % 2 == 0 else 0.55)
    k = 0
    while x < HX:
        L = 1.1 if (k + j) % 3 else 0.8
        a, b = max(x, -HX) + GAP / 2, min(x + L, HX) - GAP / 2
        x += L; k += 1
        if b - a > 0.2:
            quad_box(bm, a, b, FRONT - 0.05, FRONT, z0, z1)
quad_box(bm, -HX, HX, FRONT - 0.12, FRONT + 0.2, STONE_TOP - 0.16, STONE_TOP)  # coping
quad_box(bm, -HX, HX, FRONT - 0.1, FRONT, 0.0, 0.2)  # plinth
mesh_obj(bm, 'blocks')
export('sl_hall_blocks')

# ------------------------------------------------------------------- deck --
reset()
bm = bmesh.new()
quad_box(bm, -HX, HX, FRONT, BACK, DECK - 0.16, DECK)  # the boards (their seams are dark lines, in the frames)
quad_box(bm, -HX, HX, FRONT - 0.04, FRONT + 0.12, DECK - 0.42, DECK - 0.02)  # the edge beam
mesh_obj(bm, 'deck')
export('sl_hall_deck')

# ------------------------------------------------- woodwork: posts, railing, gable --
reset()
for x, y in POSTS + ROOM_POSTS:
    cyl(0.17 if y == POST_Y or x == 5.6 else 0.15, POST_TOP - DECK - 0.14, x, y, (DECK + 0.14 + POST_TOP) / 2, verts=12)
for x in [-5.0, -2.6, -0.2, 2.2, 4.6]:  # the short posts under the deck's edge
    box(0.16, 0.16, DECK - 0.42 - STONE_TOP + 0.02, x, FRONT + 0.15, (STONE_TOP + DECK - 0.42) / 2)
# the railing along the front edge (the map's parapet there is its collider)
RY = FRONT + 0.15
bm = bmesh.new()
xs = [-HX + 0.08 + i * (2 * HX - 0.16) / 8 for i in range(9)]
for x in xs:
    quad_box(bm, x - 0.07, x + 0.07, RY - 0.07, RY + 0.07, DECK, DECK + 1.0)
    quad_box(bm, x - 0.09, x + 0.09, RY - 0.09, RY + 0.09, DECK + 1.0, DECK + 1.08)
quad_box(bm, -HX, HX, RY - 0.06, RY + 0.06, DECK + 0.86, DECK + 0.96)  # the hand rail
quad_box(bm, -HX, HX, RY - 0.05, RY + 0.05, DECK + 0.5, DECK + 0.58)
quad_box(bm, -HX, HX, RY - 0.06, RY + 0.06, DECK + 0.04, DECK + 0.14)
for a, b in zip(xs, xs[1:]):  # the little balusters, in pairs
    n = 5
    for i in range(1, n):
        x = a + (b - a) * i / n
        quad_box(bm, x - 0.025, x + 0.025, RY - 0.03, RY + 0.03, DECK + 0.14, DECK + 0.5)
    for x in (a + (b - a) * 0.3, a + (b - a) * 0.7):  # the posts under the hand rail
        quad_box(bm, x - 0.035, x + 0.035, RY - 0.035, RY + 0.035, DECK + 0.58, DECK + 0.86)
gable_tris(bm, R, ENDS, RIDGE_Y)
mesh_obj(bm, 'wood')
export('sl_hall_wood')

# -------------------------------------------------- frames and lattices (dark) --
reset()
bm = bmesh.new()
for face, a0, a1, z0, z1, kind in OPEN:
    f = 0.07
    face_box(bm, face, a0, a1, z0 - f, z0, 0, 0.09)
    face_box(bm, face, a0, a1, z1, z1 + f, 0, 0.09)
    face_box(bm, face, a0, a0 + f, z0, z1, 0, 0.09)
    face_box(bm, face, a1 - f, a1, z0, z1, 0, 0.09)
    step = 0.2
    n = max(2, round((a1 - a0 - 2 * f) / step))
    for i in range(1, n):
        a = a0 + f + (a1 - a0 - 2 * f) * i / n
        face_box(bm, face, a - 0.018, a + 0.018, z0, z1, 0.02, 0.06)
    m = max(2, round((z1 - z0) / step))
    for i in range(1, m):
        z = z0 + (z1 - z0) * i / m
        face_box(bm, face, a0 + f, a1 - f, z - 0.018, z + 0.018, 0.02, 0.06)
    if kind == 'door':  # a solid panel at the bottom of each door
        face_box(bm, face, a0 + f, a1 - f, z0, z0 + 0.45, 0.0, 0.05)
# the rails along the room's front and east walls: sill, door head, wall plate
for z0, z1 in ((DECK + 0.14, DECK + 0.3), (5.75, 5.95), (6.05, CEIL)):
    face_box(bm, 'f', RX0, RX1, z0, z1, 0, 0.12)
    face_box(bm, 'e', RY0, RY1, z0, z1, 0, 0.12)
y = FRONT + 0.3
while y < BACK - 0.05:  # the deck's board seams
    quad_box(bm, -HX + 0.01, HX - 0.01, y - 0.012, y + 0.012, DECK, DECK + 0.004)
    y += 0.3
mesh_obj(bm, 'frames')
export('sl_hall_frame')

# ----------------------------------------------------------------- plaster --
reset()
box(RX1 - RX0, RY1 - RY0, CEIL - DECK, (RX0 + RX1) / 2, (RY0 + RY1) / 2, (DECK + CEIL) / 2)
export('sl_hall_plaster')

reset()  # the hanji behind the lattices
bm = bmesh.new()
for face, a0, a1, z0, z1, kind in OPEN:
    face_box(bm, face, a0, a1, z0, z1, 0, 0.02)
mesh_obj(bm, 'paper')
export('sl_hall_paper')

# -------------------------------------------- dancheong: beams, bands, brackets --
reset()
bm = bmesh.new()
# the beams over the front posts and along the stair side, and their bands up to the soffit
quad_box(bm, -HX, 5.8, POST_Y - 0.14, POST_Y + 0.14, POST_TOP - 0.25, POST_TOP + 0.05)
quad_box(bm, -HX, 5.8, POST_Y - 0.1, POST_Y + 0.1, POST_TOP + 0.05, 6.95)
quad_box(bm, 5.46, 5.74, POST_Y, BACK, POST_TOP - 0.25, POST_TOP + 0.05)
quad_box(bm, 5.5, 5.7, POST_Y, BACK, POST_TOP + 0.05, 6.9)
for x in (-1.9, 1.9):  # the tie beams from the front posts back to the room
    quad_box(bm, x - 0.12, x + 0.12, POST_Y, RY0, POST_TOP - 0.3, POST_TOP)
# the brackets (ikgong) on each veranda post: a tongue out and a block on it
for x, y in POSTS:
    if y == POST_Y:
        quad_box(bm, x - 0.1, x + 0.1, y - 0.55, y + 0.15, POST_TOP - 0.55, POST_TOP - 0.3)
        quad_box(bm, x - 0.16, x + 0.16, y - 0.2, y + 0.2, POST_TOP + 0.05, POST_TOP + 0.25)
    if x == 5.6:
        quad_box(bm, x - 0.15, x + 0.55, y - 0.1, y + 0.1, POST_TOP - 0.55, POST_TOP - 0.3)
mesh_obj(bm, 'paint')
export('sl_hall_paint')

# ------------------------------------------------------------------- roof --
reset()
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **R, ends=ENDS, rows=8)
bu.free()
mesh_obj(bt, 'tiles', recalc=False)
export('sl_hall_roof')

reset()  # the soffit, the rafter ends and the flat ceiling over the veranda
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **R, ends=ENDS, rows=6, period=1.4)
bt.free()
rafters(bu, R['ox0'] + 0.25, R['ox1'] - 0.25, R['oy0'] + 0.25, R['oy1'] - 0.25, R['z_out'] - 0.3, R['lift'])
v = [bu.verts.new(c) for c in ((-HX, POST_Y, CEIL), (5.75, POST_Y, CEIL), (5.75, BACK, CEIL), (-HX, BACK, CEIL))]
bu.faces.new([v[0], v[3], v[2], v[1]])  # facing down
mesh_obj(bu, 'soffit', recalc=False)
export('sl_hall_soffit')

reset()
hip_gable_ridges(R, ENDS, RIDGE_Y)
export('sl_hall_ridge')

print('hall exported to', out)
