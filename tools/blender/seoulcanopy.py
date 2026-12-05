"""
SEOUL's two steel-and-glass canopies, from the canopy sheet.
  blender -b -P tools/blender/seoulcanopy.py -- <out_dir>

The terminal canopy (T spawn): a flat glass roof on four columns over a ticket
booth and a notice board. Placed at game (-10.5, 47) on the ground; Blender X =
game x + 10.5, Blender -Y = game +z, so the plaza (north) is +Y.
  sl_term_steel, sl_term_glass, sl_term_booth, sl_term_white

The subway entrance (C): a glass barrel vault over the exit stair, a porch arch
out over the street with a sign, and a sign post. Placed at game (41, -2) on the
street (y 0); the street (north, game z -6) is +Y. The vault springs from the
walls on either side of the stair (x +-3).
  sl_sub_steel, sl_sub_glass, sl_sub_sign
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')

# ================================================================ the terminal ==
TX, TY, TZ = 3.5, 3.0, 3.4  # half sizes of the roof, its underside height
COLS = [(-3.1, 2.6), (3.1, 2.6), (-3.1, -2.6), (3.1, -2.6)]
BOOTH = (-1.8, 1.2, -2.6, -0.8, 2.5)  # x0, x1, y0, y1, height

reset()
for x, y in COLS:
    cyl(0.16, TZ - 0.5, x, y, (TZ + 0.5) / 2 - 0.05, verts=14)
    cyl(0.26, 0.4, x, y, 0.2, verts=14)  # the base
    cyl(0.21, 0.1, x, y, 0.45, verts=14)
    cyl(0.22, 0.14, x, y, TZ - 0.07, verts=14)  # the cap
bm = bmesh.new()
# the roof's frame: a deep rim, cross beams, and the glazing bars
quad_box(bm, -TX, TX, -TY, -TY + 0.2, TZ, TZ + 0.38); quad_box(bm, -TX, TX, TY - 0.2, TY, TZ, TZ + 0.38)
quad_box(bm, -TX, -TX + 0.2, -TY, TY, TZ, TZ + 0.38); quad_box(bm, TX - 0.2, TX, -TY, TY, TZ, TZ + 0.38)
quad_box(bm, -TX - 0.06, TX + 0.06, -TY - 0.06, TY + 0.06, TZ + 0.38, TZ + 0.46)  # the coping
for x in (-TX + 1.4 * k for k in range(1, 5)):
    quad_box(bm, x - 0.09, x + 0.09, -TY + 0.2, TY - 0.2, TZ + 0.08, TZ + 0.34)
for y in (-2.6, 0.0, 2.6):
    quad_box(bm, -TX + 0.2, TX - 0.2, y - 0.09, y + 0.09, TZ + 0.08, TZ + 0.34)
# the booth's dark trim: the cap, the plinth, the window frame
x0, x1, y0, y1, h = BOOTH
quad_box(bm, x0 - 0.08, x1 + 0.08, y0 - 0.08, y1 + 0.08, h - 0.35, h)
quad_box(bm, x0 - 0.04, x1 + 0.04, y0 - 0.04, y1 + 0.04, 0, 0.15)
quad_box(bm, x0 + 0.1, x1 - 0.1, y1, y1 + 0.06, 1.05, 1.12)  # the counter's lip
for a in (x0 + 0.1, (x0 + x1) / 2 - 0.03, x1 - 0.16):
    quad_box(bm, a, a + 0.06, y1, y1 + 0.04, 1.12, h - 0.4)
quad_box(bm, x0 + 0.1, x1 - 0.1, y1, y1 + 0.04, h - 0.46, h - 0.4)
# the notice board's frame and legs, beside the west front column
quad_box(bm, -3.0, -2.95, 2.75, 2.85, 0, 2.3); quad_box(bm, -1.95, -1.9, 2.75, 2.85, 0, 2.3)
quad_box(bm, -3.0, -1.9, 2.76, 2.84, 2.2, 2.3); quad_box(bm, -3.0, -1.9, 2.76, 2.84, 0.85, 0.95)
mesh_obj(bm, 'steel')
export('sl_term_steel')

reset()  # the glass: the roof's panes, the booth's window
bm = bmesh.new()
quad_box(bm, -TX + 0.2, TX - 0.2, -TY + 0.2, TY - 0.2, TZ + 0.22, TZ + 0.26)
quad_box(bm, x0 + 0.12, x1 - 0.12, y1 - 0.02, y1 + 0.01, 1.12, h - 0.42)
mesh_obj(bm, 'glass')
export('sl_term_glass')

reset()  # the booth's green body
box(x1 - x0, y1 - y0, h - 0.5, (x0 + x1) / 2, (y0 + y1) / 2, 0.15 + (h - 0.5) / 2)
export('sl_term_booth')

reset()  # the white panels: under the booth's window, the notice board
bm = bmesh.new()
quad_box(bm, x0 + 0.12, (x0 + x1) / 2 - 0.05, y1, y1 + 0.03, 0.22, 1.0)
quad_box(bm, -2.95, -1.95, 2.77, 2.83, 0.95, 2.2)
mesh_obj(bm, 'white')
export('sl_term_white')

# ============================================================ the subway exit ==
VX, SPRING, CROWN = 3.0, 2.5, 3.7
Y0, Y1 = -4.0, 4.8  # the vault's back end (over the stair's foot) and its porch over the street
rise = CROWN - SPRING
RAD = (VX * VX + rise * rise) / (2 * rise)
CZ = CROWN - RAD


def arc(r_add=0.0, n=14):
    a0 = math.atan2(SPRING - CZ, -VX); a1 = math.atan2(SPRING - CZ, VX)
    return [(math.cos(a0 + (a1 - a0) * k / n) * (RAD + r_add), CZ + math.sin(a0 + (a1 - a0) * k / n) * (RAD + r_add)) for k in range(n + 1)]


reset()
# the ribs: arches every 1.1 m, a heavier one at each end; the spring beams and a crown beam
ys = [Y0 + (Y1 - Y0) * k / 8 for k in range(9)]
for y in ys:
    heavy = y in (Y0, Y1)
    pts = arc(0.06)
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        bar((ax, y, az), (bx, y, bz), 0.28 if heavy else 0.12, 0.22 if heavy else 0.14)
for x in (-VX, VX):
    box(0.22, Y1 - Y0, 0.24, x, (Y0 + Y1) / 2, SPRING - 0.06)
box(0.14, Y1 - Y0, 0.12, 0, (Y0 + Y1) / 2, CROWN + 0.1)
# the porch's columns out on the street, and the sign post (pole and frame) beside it
for x in (-VX + 0.15, VX - 0.15):
    cyl(0.14, SPRING - 0.2, x, Y1, (SPRING - 0.2) / 2 + 0.1, verts=12)
    cyl(0.24, 0.3, x, Y1, 0.15, verts=12)
for x in (-0.9, 0.9):  # the hangers holding the porch sign from the arch
    hz = CZ + math.sqrt(RAD * RAD - x * x)
    cyl(0.025, hz - (SPRING + 0.25), x, Y1 + 0.1, (hz + SPRING + 0.25) / 2, verts=6)
cyl(0.07, 2.4, 3.6, 4.2, 1.2, verts=10)
cyl(0.16, 0.2, 3.6, 4.2, 0.1, verts=10)
box(0.08, 0.9, 0.7, 3.6, 4.2, 2.6)
export('sl_sub_steel')

reset()  # the glass vault (between the ribs, a little below their tops)
bm = bmesh.new()
for side in (0, 1):  # two skins, 5 mm apart: outward (seen from above) and inward (from below)
    pts = arc(-0.005 * side, 18)
    rows = [[bm.verts.new((x, y, z)) for x, z in pts] for y in (Y0, Y1)]
    for k in range(len(pts) - 1):
        f = [rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]]
        bm.faces.new(f if side == 0 else f[::-1])
mesh_obj(bm, 'glass', recalc=False)
export('sl_sub_glass')

reset()  # the green signs: on the porch arch, and on the post
box(2.4, 0.1, 0.4, 0, Y1 + 0.1, SPRING + 0.05)
box(0.05, 0.8, 0.6, 3.65, 4.2, 2.6)
box(0.05, 0.8, 0.6, 3.55, 4.2, 2.6)
export('sl_sub_sign')

print('canopies exported to', out)
