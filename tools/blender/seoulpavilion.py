"""
SEOUL's CT spawn pavilion (jeongja) from its turnaround sheet.
  blender -b -P tools/blender/seoulpavilion.py -- <out_dir>
One GLB per colour: the stone base and its block facing, the red posts, railings
and beams, the brackets, the tiled pyramid roof, its soffit and rafter ends, and
the hip ridges with the finial.

Placed in the map at the base's centre (game x 34, z -46) on the hilltop (y 3.2).
Local frame: Blender X = game x - 34, Blender -Y = game +z, Z up from the hilltop.
The base is 6 x 6 x 0.4 m (a step up); the posts stand 0.4 m in from its corners.
The railings close the north and east sides, as the map's colliders do.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')

H, TOP = 3.0, 0.4
P = 2.6  # the posts at (+-P, +-P)
POST_TOP = 3.05
# the roof: four slopes up to a point, the corners lifted
R = dict(ox0=-3.8, ox1=3.8, oy0=-3.8, oy1=3.8, ix0=0.0, ix1=0.0, iy0=0.0, iy1=0.0, z_out=3.35, z_in=5.5, lift=0.45)

# ------------------------------------------------------------------ stone --
reset()
box(2 * H, 2 * H, TOP, 0, 0, TOP / 2)
for sx in (-1, 1):
    for sy in (-1, 1):
        bevel(box(0.55, 0.55, 0.12, sx * P, sy * P, TOP + 0.06), 0.03)
export('sl_pav_base')

reset()  # blocks on all four faces (one course), the coping, the paving seams
bm = bmesh.new()
for face in range(4):
    x = -H
    k = 0
    while x < H:
        L = 1.2 if k % 3 else 0.9
        a, b = x + 0.015, min(x + L, H) - 0.015
        x += L; k += 1
        if b - a < 0.2:
            continue
        if face == 0: quad_box(bm, a, b, -H - 0.04, -H, 0.03, TOP - 0.1)
        if face == 1: quad_box(bm, a, b, H, H + 0.04, 0.03, TOP - 0.1)
        if face == 2: quad_box(bm, -H - 0.04, -H, a, b, 0.03, TOP - 0.1)
        if face == 3: quad_box(bm, H, H + 0.04, a, b, 0.03, TOP - 0.1)
quad_box(bm, -H - 0.07, H + 0.07, -H - 0.07, H + 0.07, TOP - 0.08, TOP)  # the coping (its top is the floor)
for i in range(1, 5):
    c = -H + i * 1.2
    quad_box(bm, -H + 0.1, H - 0.1, c - 0.02, c + 0.02, TOP, TOP + 0.004)
    quad_box(bm, c - 0.02, c + 0.02, -H + 0.1, H - 0.1, TOP, TOP + 0.004)
mesh_obj(bm, 'blocks')
export('sl_pav_blocks')

# ----------------------------------------------- red wood: posts, railings, beams --
reset()
for sx in (-1, 1):
    for sy in (-1, 1):
        cyl(0.2, POST_TOP - TOP - 0.12, sx * P, sy * P, (TOP + 0.12 + POST_TOP) / 2, verts=14, r2=0.18)
bm = bmesh.new()
# the beams round the top of the posts, two deep
for z0, z1, w in ((POST_TOP - 0.3, POST_TOP, 0.24), (POST_TOP + 0.05, POST_TOP + 0.3, 0.2)):
    quad_box(bm, -P - 0.25, P + 0.25, -P - w / 2, -P + w / 2, z0, z1)
    quad_box(bm, -P - 0.25, P + 0.25, P - w / 2, P + w / 2, z0, z1)
    quad_box(bm, -P - w / 2, -P + w / 2, -P - 0.25, P + 0.25, z0, z1)
    quad_box(bm, P - w / 2, P + w / 2, -P - 0.25, P + 0.25, z0, z1)
# the railings: the north side (blender +y) and the east (+x), post to post


def railing(along_x, fixed, a0, a1):
    def q(u0, u1, d, z0, z1):
        if along_x:
            quad_box(bm, u0, u1, fixed - d, fixed + d, z0, z1)
        else:
            quad_box(bm, fixed - d, fixed + d, u0, u1, z0, z1)
    q(a0, a1, 0.06, TOP + 0.78, TOP + 0.88)  # the hand rail
    q(a0, a1, 0.05, TOP + 0.5, TOP + 0.57)
    q(a0, a1, 0.05, TOP + 0.08, TOP + 0.16)
    n = 12
    for i in range(1, n):
        u = a0 + (a1 - a0) * i / n
        q(u - 0.025, u + 0.025, 0.03, TOP + 0.16, TOP + 0.5)  # balusters
    for i in range(1, 4):  # the frets in the top band
        u = a0 + (a1 - a0) * i / 4
        q(u - 0.03, u + 0.03, 0.035, TOP + 0.57, TOP + 0.78)
    for i in range(4):
        u0 = a0 + (a1 - a0) * (i + 0.25) / 4
        u1 = a0 + (a1 - a0) * (i + 0.75) / 4
        q(u0, u1, 0.03, TOP + 0.655, TOP + 0.695)


railing(True, P, -P + 0.2, P - 0.2)
railing(False, P, -P + 0.2, P - 0.2)
mesh_obj(bm, 'wood')
export('sl_pav_wood')

# -------------------------------------------- brackets and the ceiling's frame --
reset()
bm = bmesh.new()
for sx in (-1, 1):
    for sy in (-1, 1):
        x, y = sx * P, sy * P
        quad_box(bm, x - 0.17, x + 0.17, y - 0.17, y + 0.17, POST_TOP + 0.3, POST_TOP + 0.48)
        quad_box(bm, x - 0.1, x + 0.1, y - 0.55, y + 0.55, POST_TOP - 0.5, POST_TOP - 0.3)  # the tongues both ways
        quad_box(bm, x - 0.55, x + 0.55, y - 0.1, y + 0.1, POST_TOP - 0.5, POST_TOP - 0.3)
# the small blocks between the posts (under the eave)
for i in (-1, 0, 1):
    u = i * P / 2
    for (x, y) in ((u, -P), (u, P), (-P, u), (P, u)):
        quad_box(bm, x - 0.14, x + 0.14, y - 0.14, y + 0.14, POST_TOP + 0.3, POST_TOP + 0.45)
mesh_obj(bm, 'brackets')
export('sl_pav_paint')

# ------------------------------------------------------------------- roof --
reset()
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **R, rows=8)
bu.free()
mesh_obj(bt, 'tiles', recalc=False)
export('sl_pav_roof')

reset()
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **R, rows=6, period=1.4)
bt.free()
rafters(bu, R['ox0'] + 0.25, R['ox1'] - 0.25, R['oy0'] + 0.25, R['oy1'] - 0.25, R['z_out'] - 0.3, R['lift'], step=0.38)
z = POST_TOP + 0.48
v = [bu.verts.new(c) for c in ((-P - 0.2, -P - 0.2, z), (P + 0.2, -P - 0.2, z), (P + 0.2, P + 0.2, z), (-P - 0.2, P + 0.2, z))]
bu.faces.new([v[0], v[3], v[2], v[1]])  # the ceiling, facing down
mesh_obj(bu, 'soffit', recalc=False)
export('sl_pav_soffit')

# ------------------------------------------------- hip ridges and the finial --
reset()
for ax, ay in ((R['ox0'], R['oy0']), (R['ox1'], R['oy0']), (R['ox1'], R['oy1']), (R['ox0'], R['oy1'])):
    pts = []
    for i in range(7):
        t = 0.97 * i / 6
        pts.append((ax * (1 - t), ay * (1 - t), roof_z(R, t) + R['lift'] * (1 - t) ** 2 + 0.12))
    for p, q in zip(pts, pts[1:]):
        bar(p, q, 0.3, 0.28)
    box(0.28, 0.28, 0.28, ax, ay, roof_z(R, 0) + R['lift'] + 0.18)
zt = R['z_in']
cyl(0.42, 0.3, 0, 0, zt + 0.1, verts=12)  # the finial: a drum, a bulb, a spire
cyl(0.3, 0.25, 0, 0, zt + 0.38, verts=12, r2=0.22)
bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=7, radius=0.26, location=(0, 0, zt + 0.7))
cyl(0.14, 0.5, 0, 0, zt + 1.1, verts=10, r2=0.02)
export('sl_pav_ridge')

print('pavilion exported to', out)
