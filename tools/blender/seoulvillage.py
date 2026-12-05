"""
SEOUL's hanok village: a tiled roof on every house lot and a tiled cap on every garden
wall, timber framing and lattice windows on the house walls that face the paths.
  node tools/seoul-lots.mjs                      (writes tools/blender/seoul_lots.json)
  blender -b -P tools/blender/seoulvillage.py -- <out_dir>
One GLB per colour, in world coordinates (placed in the map at 0, 0):
Blender X = game x, Blender Y = -game z, Z = game y.
  sl_v_roof, sl_v_soffit, sl_v_ridge, sl_v_gable, sl_v_wood, sl_v_frame, sl_v_paper

Each house roof is a hip-and-gable (a hipped roof on a square lot) whose ridge runs
along the lot's long side, centred on the lot; its eaves overhang the paths (0.55 m)
and stop flush where the lot meets another lot or the map's edge.
"""
import bpy, bmesh, math, sys, os, json
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')
ALL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'seoul_lots.json')))
LOTS = [l for l in ALL if l['type'] in ('house', 'wall')]
OH = 0.55  # eave overhang over a path
VALLEY = 0.3  # eave overhang into a neighbouring roof of the same height or lower


def neighbours(lot, side):
    """The lots that touch this lot's side."""
    x0, x1, z0, z1 = lot['x0'], lot['x1'], lot['z0'], lot['z1']
    for o in ALL:
        if o is lot:
            continue
        if side in 'ns':
            line = z0 if side == 'n' else z1
            if (o['z1'] if side == 'n' else o['z0']) == line and o['x0'] < x1 and o['x1'] > x0:
                yield o
        else:
            line = x0 if side == 'w' else x1
            if (o['x1'] if side == 'w' else o['x0']) == line and o['z0'] < z1 and o['z1'] > z0:
                yield o


def can_overlap(lot, side):
    """Whether this lot's eave may run over its neighbours on that side (they are no higher,
    so it won't cut into a wall)."""
    T = lot['top']
    nb = list(neighbours(lot, side))
    if not nb:
        return False
    for o in nb:
        if o['type'] in ('house', 'wall'):
            if o['top'] > T + 0.3:
                return False
        elif (o['cap'] if o['type'] == 'capped' else o['top']) > T - 0.4:
            return False
    return True


def frame(lot):
    """The lot's local frame: (matrix to world, half length, half width, overhangs [x0, x1, y0, y1])
    with the long side along local x."""
    x0, x1, z0, z1 = lot['x0'], lot['x1'], lot['z0'], lot['z1']
    cx, cy = (x0 + x1) / 2, -(z0 + z1) / 2
    path = OH if lot['type'] == 'house' else 0.2
    oh = {k: (path if lot['sides'][k] else VALLEY if can_overlap(lot, k) else 0.0) for k in 'nswe'}
    # at the map's edge the eave stops a little short, so the ridges' ends stay inside
    edge = {'w': x0 <= -72, 'e': x1 >= 72, 'n': z0 <= -50, 's': z1 >= 50}
    oh = {k: (-0.2 if edge[k] else v) for k, v in oh.items()}
    if x1 - x0 >= z1 - z0:  # long along game x: local = world
        m = Matrix.Translation((cx, cy, 0))
        return m, (x1 - x0) / 2, (z1 - z0) / 2, [oh['w'], oh['e'], oh['s'], oh['n']]
    # long along game z (Blender y): turn 90 degrees, local x -> world +y (north)
    m = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z')
    return m, (z1 - z0) / 2, (x1 - x0) / 2, [oh['s'], oh['n'], oh['e'], oh['w']]


def roof_of(lot):
    m, A, B, (o0, o1, o2, o3) = frame(lot)
    T = lot['top']
    if lot['type'] == 'wall':
        R = dict(ox0=-A - o0, ox1=A + o1, oy0=-B - o2, oy1=B + o3, ix0=-A - o0, ix1=A + o1, iy0=0.0, iy1=0.0,
                 z_out=T - 0.1, z_in=T - 0.1 + lot['rise'], lift=0.0)
        return m, R, 0.0
    ix = max(A - B, 0.0)
    R = dict(ox0=-A - o0, ox1=A + o1, oy0=-B - o2, oy1=B + o3, ix0=-ix, ix1=ix, iy0=0.0, iy1=0.0,
             z_out=T - 0.15, z_in=T - 0.15 + lot['rise'], lift=min(0.4, 0.05 * 2 * B + 0.1))
    return m, R, (0.5 if ix > 0.3 else 1.0)


def placed(build):
    """Run build() (which makes objects in a local frame) and move what it made by the frame."""
    def run(lot):
        before = set(bpy.data.objects)
        m = build(lot)
        bpy.context.view_layer.update()  # (matrix_world is stale until the scene updates)
        for o in set(bpy.data.objects) - before:
            o.matrix_world = m @ o.matrix_world
    return run


@placed
def tiles(lot):
    m, R, ends = roof_of(lot)
    bt, bu = bmesh.new(), bmesh.new()
    skirt(bt, bu, **R, ends=ends, rows=3 if lot['type'] == 'house' else 1, period=1.0, amp=0.08,
          thick=0.18 if lot['type'] == 'house' else 0.1)
    bu.free()
    mesh_obj(bt, 'tiles', recalc=False)
    return m


@placed
def soffit(lot):
    m, R, ends = roof_of(lot)
    bt, bu = bmesh.new(), bmesh.new()
    skirt(bt, bu, **R, ends=ends, rows=3 if lot['type'] == 'house' else 1, period=2.4,
          thick=0.18 if lot['type'] == 'house' else 0.1)
    bt.free()
    mesh_obj(bu, 'soffit', recalc=False)
    return m


@placed
def ridges(lot):
    m, R, ends = roof_of(lot)
    if lot['type'] == 'wall':
        box(R['ox1'] - R['ox0'], 0.24, 0.16, (R['ox0'] + R['ox1']) / 2, 0, R['z_in'] + 0.04)
    else:
        hip_gable_ridges(R, ends, 0.0, w=0.26, segs=2)
    return m


@placed
def gables(lot):
    m, R, ends = roof_of(lot)
    bm = bmesh.new()
    if lot['type'] == 'wall':
        gable_tris(bm, R, 0.0, 0.0, inset=0.05)
    elif ends < 1.0:
        gable_tris(bm, R, ends, 0.0)
    if len(bm.faces):
        mesh_obj(bm, 'gable')
    else:
        bm.free()
    return m


def each(fn, types=('house', 'wall')):
    for lot in LOTS:
        if lot['type'] in types:
            fn(lot)


reset(); each(tiles); export('sl_v_roof')
reset(); each(soffit); export('sl_v_soffit')
reset(); each(ridges); export('sl_v_ridge')
reset(); each(gables); export('sl_v_gable')

# ------------------------------------------- the house walls toward the paths --


def faces(lot):
    """(axis, fixed, outward, u0, u1, level) for each run of path along a house's walls,
    in Blender coordinates; axis 'x' = the face runs along Blender x."""
    x0, x1, z0, z1 = lot['x0'], lot['x1'], lot['z0'], lot['z1']
    for side, runs in lot['sides'].items():
        for u0, u1, lv in runs:
            if lv is None:
                continue
            if side == 'n': yield 'x', -z0, 1, u0, u1, lv
            if side == 's': yield 'x', -z1, -1, u0, u1, lv
            if side == 'w': yield 'y', x0, -1, -u1, -u0, lv
            if side == 'e': yield 'y', x1, 1, -u1, -u0, lv


def on_face(bm, axis, fixed, out, a0, a1, z0, z1, d0, d1):
    """A box on a wall face: a0..a1 along it, z0..z1, d0..d1 out from it."""
    if axis == 'x':
        quad_box(bm, a0, a1, fixed + out * d0 if out > 0 else fixed - d1, fixed + out * d1 if out > 0 else fixed - d0, z0, z1)
    else:
        quad_box(bm, fixed + d0 if out > 0 else fixed - d1, fixed + d1 if out > 0 else fixed - d0, a0, a1, z0, z1)


wood, frame_bm, paper = bmesh.new(), bmesh.new(), bmesh.new()
for lot in LOTS:
    if lot['type'] not in ('house', 'wall'):
        continue
    T = lot['top']
    for axis, fixed, out, u0, u1, lv in faces(lot):
        if u1 - u0 < 1.5 or T - lv < (3.0 if lot['type'] == 'house' else 3.6):
            continue
        base = lv + 0.9  # over the stone base band
        top = T - 0.2
        # the plate under the eave and the sill over the base, the whole run
        on_face(wood, axis, fixed, out, u0, u1, top - 0.3, top, 0, 0.07)
        on_face(wood, axis, fixed, out, u0, u1, base, base + 0.16, 0, 0.06)
        n = max(1, round((u1 - u0) / 2.4))
        posts = [u0 + (u1 - u0) * k / n for k in range(n + 1)]
        for k, u in enumerate(posts):
            a = min(max(u - 0.1, u0), u1 - 0.2)
            on_face(wood, axis, fixed, out, a, a + 0.2, base, top - 0.3, 0, 0.08)
        # a tall wall is two storeys: a rail between them, and a row of windows on each
        rows = [(lv + 1.5, min(lv + 2.4, top - 0.45))]
        if top - lv >= 5.0:
            on_face(wood, axis, fixed, out, u0, u1, lv + 3.0, lv + 3.18, 0, 0.07)
            rows.append((lv + 3.6, min(lv + 4.4, top - 0.45)))
        # a lattice window in every other bay (only where the wall is a storey high or more)
        for k, (zz0, zz1) in ((k, r) for r in rows for k in range(n)):
            if (k + int(abs(u0))) % 2:
                continue
            a, b = posts[k], posts[k + 1]
            if b - a < 1.6:
                continue
            mid = (a + b) / 2
            w0, w1 = mid - 0.55, mid + 0.55
            if zz1 - zz0 < 0.5:
                continue
            on_face(paper, axis, fixed, out, w0, w1, zz0, zz1, 0, 0.02)
            f = 0.06
            on_face(frame_bm, axis, fixed, out, w0 - f, w1 + f, zz0 - f, zz0, 0, 0.07)
            on_face(frame_bm, axis, fixed, out, w0 - f, w1 + f, zz1, zz1 + f, 0, 0.07)
            on_face(frame_bm, axis, fixed, out, w0 - f, w0, zz0, zz1, 0, 0.07)
            on_face(frame_bm, axis, fixed, out, w1, w1 + f, zz0, zz1, 0, 0.07)
            for i in range(1, 4):
                c = w0 + (w1 - w0) * i / 4
                on_face(frame_bm, axis, fixed, out, c - 0.015, c + 0.015, zz0, zz1, 0.02, 0.05)
            for i in range(1, 3):
                c = zz0 + (zz1 - zz0) * i / 3
                on_face(frame_bm, axis, fixed, out, w0, w1, c - 0.015, c + 0.015, 0.02, 0.05)

reset(); mesh_obj(wood, 'wood'); export('sl_v_wood')
reset(); mesh_obj(frame_bm, 'frame'); export('sl_v_frame')
reset(); mesh_obj(paper, 'paper'); export('sl_v_paper')
print('village exported to', out)
