"""
SEOUL's palace gate (B), the hero model, from the gate turnaround sheet.
  blender -b -P tools/blender/seoulgate.py -- <out_dir>
One GLB per colour (the map paints each prop one colour): the stone base with
its arches, the dressed block facing and arch rings, the balustrade, red
woodwork, plaster, painted beams and brackets (dancheong green), the eave
soffits, the tiled roofs, and the ridges.

Placed in the map at the base's centre (game x -4, z -37). Local frame:
Blender X = game x, Blender -Y = the gate's front (game +z, the plaza), Z up.
The base is 24 x 6 x 3.2 m; the arches match the map's alcoves (B hell); the
gallery floor (B heaven) is the base top at 3.2 m.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)

HALF_W, FRONT, BACK, TOP = 12.0, -3.0, 3.0, 3.2
# the alcoves, local x0, x1, depth from the front (the map's ARCHES)
ARCHES = [(-9.0, -5.0, 3.0), (-2.0, 6.0, 4.0), (7.0, 11.0, 3.0)]
CROWN = 2.9  # the deck over each alcove is 0.3 thick
COLS = [-11.0, -6.6, -2.2, 2.2, 6.6, 11.0]
COL_Y = -1.7  # the front row of columns (blender y)
WALL_Y0, WALL_Y1 = 2.7, 2.95  # the hall's back wall
DOOR = (0.0, 8.0, 6.2)  # x0, x1, height of the opening onto the hill path


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export(name):
    objs = [o for o in bpy.data.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB',
                              use_selection=True, export_apply=True, export_yup=True,
                              export_normals=True, export_materials='NONE', export_texcoords=False)
    print(name, len(o.data.polygons), 'faces')


def box(sx, sy, sz, x=0, y=0, z=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    return o


def bevel(o, w=0.03):
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = 1; m.limit_method = 'ANGLE'
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='bv')
    return o


def cyl(r, depth, x=0, y=0, z=0, verts=12, rot=(0, 0, 0), r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, y, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, y, z), rotation=rot)
    return bpy.context.object


def rod(p, q, r, verts=6):
    """A cylinder from point p to point q."""
    p, q = Vector(p), Vector(q)
    d = q - p
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length, location=(p + q) / 2)
    o = bpy.context.object
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return o


def bar(p, q, w, h):
    """A rectangular beam from p to q (w across, h tall)."""
    p, q = Vector(p), Vector(q)
    d = q - p
    o = box(w, h, d.length)  # box() applies its location into the mesh: place it after turning
    o.location = (p + q) / 2
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return o


def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('b', 'BOOLEAN'); m.operation = op; m.object = cutter; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)
    return target


def mesh_obj(bm, name='m', recalc=True):
    if recalc:  # open surfaces (roofs, soffits) keep the winding they were built with
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o


def arch_shape(x0, x1):
    """(centre x, spring height, radius, circle centre z) of the arch over x0..x1."""
    w = x1 - x0
    if w <= 4.01:  # a round arch
        r = w / 2
        return (x0 + x1) / 2, CROWN - r, r, CROWN - r
    rise = 1.4  # a segmental arch (wide, low)
    r = (w * w / 4 + rise * rise) / (2 * rise)
    return (x0 + x1) / 2, CROWN - rise, r, CROWN - r


def in_arch(x, z, x0, x1, margin=0.0):
    cx, spring, r, cz = arch_shape(x0, x1)
    if x < x0 - margin or x > x1 + margin:
        return False
    if z <= spring:
        return True
    return math.hypot(x - cx, z - cz) <= r + margin


def arch_profile(x0, x1, r_add=0.0, n=14):
    """Points (x, z) along the arch's curve, springer to springer, pushed out by r_add."""
    cx, spring, r, cz = arch_shape(x0, x1)
    a0 = math.atan2(spring - cz, x0 - cx)
    a1 = math.atan2(spring - cz, x1 - cx)
    return [(cx + (r + r_add) * math.cos(a0 + (a1 - a0) * k / n), cz + (r + r_add) * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]


# ------------------------------------------------------------- the stone base --
reset()
base = box(2 * HALF_W, BACK - FRONT, TOP, 0, 0, TOP / 2)
for x0, x1, depth in ARCHES:
    cx, spring, r, cz = arch_shape(x0, x1)
    y_mid = FRONT + depth / 2 - 0.05
    boolean(base, box(x1 - x0, depth + 0.1, spring + 0.2, cx, y_mid, (spring + 0.2) / 2 - 0.1))
    c = cyl(r, depth + 0.1, cx, y_mid, cz, verts=28, rot=(math.pi / 2, 0, 0))
    boolean(c, box(x1 - x0, depth + 0.4, CROWN - spring + 0.01, cx, y_mid, (spring + CROWN) / 2), op='INTERSECT')
    boolean(base, c)
export('sl_gate_base')

# ---------------------------------------------- dressed blocks, arch rings, cornice --
reset()
bm = bmesh.new()


def quad_box(bm, x0, x1, y0, y1, z0, z1):
    v = [bm.verts.new(p) for p in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    for f in [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]:
        bm.faces.new([v[i] for i in f])


ROW, GAP = 0.48, 0.035
rows = int(2.9 / ROW)
for j in range(rows):
    z0, z1 = j * ROW + GAP / 2, (j + 1) * ROW - GAP / 2
    off = 0.0 if j % 2 == 0 else 0.6
    x = -HALF_W - off
    k = 0
    while x < HALF_W:
        L = 1.2 if (k + j) % 3 else 0.9
        a, b = max(x, -HALF_W) + GAP / 2, min(x + L, HALF_W) - GAP / 2
        x += L; k += 1
        if b - a < 0.2:
            continue
        mx, mz = (a + b) / 2, (z0 + z1) / 2
        if any(in_arch(px, pz, x0, x1, 0.55) for x0, x1, _ in ARCHES for px in (a, b, mx) for pz in (z0, z1, mz)):
            continue
        quad_box(bm, a, b, FRONT - 0.045, FRONT, z0, z1)
# the voussoirs round each arch, a bigger keystone at the crown
for x0, x1, _ in ARCHES:
    n = 9 if x1 - x0 <= 4.01 else 11
    inner = arch_profile(x0, x1, 0.0, n)
    outer = arch_profile(x0, x1, 0.5, n)
    for k in range(n):
        key = k == n // 2
        p = [inner[k], inner[k + 1], outer[k + 1], outer[k]]
        if key:
            p[2] = (p[2][0], p[2][1] + 0.12); p[3] = (p[3][0], p[3][1] + 0.12)
        # shrink a little toward the centre of the stone for a joint
        cxk = sum(q[0] for q in p) / 4; czk = sum(q[1] for q in p) / 4
        p = [(cxk + (q[0] - cxk) * 0.94, czk + (q[1] - czk) * 0.94) for q in p]
        f = [bm.verts.new((q[0], FRONT, q[1])) for q in p]
        b_ = [bm.verts.new((q[0], FRONT - 0.07, q[1])) for q in p]
        bm.faces.new(b_)
        bm.faces.new(f[::-1])
        for i in range(4):
            j2 = (i + 1) % 4
            bm.faces.new([f[i], f[j2], b_[j2], b_[i]])
    # the jamb stones up to the springer
    cx, spring, r, cz = arch_shape(x0, x1)
    for side in (x0 - 0.5, x1):
        zz = 0.0
        while zz < spring - 0.05:
            z1 = min(zz + 0.62, spring)
            quad_box(bm, side + 0.03, side + 0.47, FRONT - 0.07, FRONT, zz + 0.02, z1 - 0.02)
            zz = z1
# the cornice band and the plinth course
quad_box(bm, -HALF_W - 0.12, HALF_W + 0.12, FRONT - 0.16, FRONT, 2.92, TOP - 0.02)
quad_box(bm, -HALF_W - 0.1, HALF_W + 0.1, FRONT - 0.12, FRONT, 0.0, 0.22)
mesh_obj(bm, 'blocks')
export('sl_gate_blocks')

# ------------------------------------------------------------ the balustrade --
reset()
BY = FRONT + 0.15
n = 12
for k in range(n + 1):
    x = -HALF_W + 0.15 + k * (2 * HALF_W - 0.3) / n
    bevel(box(0.24, 0.24, 1.0, x, BY, TOP + 0.5), 0.02)
    box(0.32, 0.32, 0.08, x, BY, TOP + 1.04)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.12, location=(x, BY, TOP + 1.18))
    box(0.3, 0.3, 0.1, x, BY, TOP + 0.05)
    if k < n:
        x2 = -HALF_W + 0.15 + (k + 1) * (2 * HALF_W - 0.3) / n
        mx = (x + x2) / 2
        cyl(0.07, x2 - x - 0.24, mx, BY, TOP + 0.92, verts=8, rot=(0, math.pi / 2, 0))  # the hand rail
        box(x2 - x - 0.24, 0.14, 0.12, mx, BY, TOP + 0.16)  # the foot rail
        box(x2 - x - 0.24, 0.08, 0.34, mx, BY, TOP + 0.42)  # the panel
        for s in (-0.25, 0.25):  # the little posts holding the rail
            box(0.1, 0.1, 0.3, mx + s * (x2 - x), BY, TOP + 0.72)
export('sl_gate_balus')

# ---------------------------------------------------------------- red woodwork --
reset()
for x in COLS:
    cyl(0.3, 4.2, x, COL_Y, TOP + 2.1, verts=14, r2=0.27)  # front columns, slightly tapered
    cyl(0.28, 4.2, x, WALL_Y0 - 0.2, TOP + 2.1, verts=12)  # back columns (against the wall)
box(23.2, 0.2, 0.28, 0, COL_Y, TOP + 3.75)  # the lintel under the painted beam (front)
box(23.2, 0.2, 0.28, 0, WALL_Y0 - 0.2, TOP + 3.75)
for x in (-11.0, 11.0):
    box(0.2, WALL_Y0 - COL_Y, 0.28, x, (COL_Y + WALL_Y0) / 2 - 0.1, TOP + 3.75)
# the door frame onto the hill path
for x in (DOOR[0] + 0.15, DOOR[1] - 0.15):
    box(0.3, 0.35, DOOR[2] - TOP, x, (WALL_Y0 + WALL_Y1) / 2, (TOP + DOOR[2]) / 2)
box(DOOR[1] - DOOR[0], 0.35, 0.25, (DOOR[0] + DOOR[1]) / 2, (WALL_Y0 + WALL_Y1) / 2, DOOR[2] - 0.12)
# the upper storey's frame: corner posts and mullions over the lower roof
UX, UY0, UY1 = 9.0, -0.8, 2.0
for x in [-UX, -6, -3, 0, 3, 6, UX]:
    box(0.24, 0.24, 1.6, x, UY0 - 0.02, 9.0)
    box(0.24, 0.24, 1.6, x, UY1 + 0.02, 9.0)
for y in (UY0 + 0.9, UY0 + 1.9):
    box(0.24, 0.24, 1.6, -UX - 0.02, y, 9.0); box(0.24, 0.24, 1.6, UX + 0.02, y, 9.0)
export('sl_gate_red')

# --------------------------------------------------------------------- plaster --
reset()
w = box(2 * 11.3, WALL_Y1 - WALL_Y0, 3.7, 0, (WALL_Y0 + WALL_Y1) / 2, TOP + 1.85)
boolean(w, box(DOOR[1] - DOOR[0], 1.0, DOOR[2] - TOP + 0.1, (DOOR[0] + DOOR[1]) / 2, (WALL_Y0 + WALL_Y1) / 2, (TOP + DOOR[2]) / 2 - 0.05))
box(2 * UX, UY1 - UY0, 1.5, 0, (UY0 + UY1) / 2, 9.0)  # the upper storey's walls
export('sl_gate_plaster')

# ------------------------------------------- dancheong: beams, brackets, rafter ends --
reset()
box(23.4, 0.26, 0.42, 0, COL_Y, TOP + 4.1)  # the painted beam over the columns
box(23.4, 0.26, 0.42, 0, WALL_Y0 - 0.2, TOP + 4.1)
for x in (-11.0, 11.0):
    box(0.26, WALL_Y0 - COL_Y, 0.42, x, (COL_Y + WALL_Y0) / 2 - 0.1, TOP + 4.1)
# bracket sets (gongpo): stepped blocks on every column and between them
xs = sorted(set(COLS + [(a + b) / 2 for a, b in zip(COLS, COLS[1:])]))
for y, out_dir in ((COL_Y, -1), (WALL_Y0 - 0.2, 1)):
    for x in xs:
        box(0.36, 0.36, 0.2, x, y, TOP + 4.42)
        box(0.3, 0.7, 0.16, x, y + out_dir * 0.18, TOP + 4.6)
        box(0.26, 1.1, 0.16, x, y + out_dir * 0.35, TOP + 4.76)
        box(0.7, 0.26, 0.14, x, y, TOP + 4.6)
for y in (COL_Y + 0.9, COL_Y + 2.4):
    for x in (-11.0, 11.0):
        box(0.36, 0.36, 0.2, x, y, TOP + 4.42)
        box(1.1, 0.26, 0.16, x + (-0.35 if x < 0 else 0.35), y, TOP + 4.76)
# the upper storey's painted band
box(2 * UX + 0.3, UY1 - UY0 + 0.3, 0.35, 0, (UY0 + UY1) / 2, 9.9)
export('sl_gate_paint')

# --------------------------------------------------------------------- roofs --


def skirt(bm_top, bm_under, ox0, ox1, oy0, oy1, ix0, ix1, iy0, iy1, z_out, z_in, lift, rows=6,
          period=0.4, amp=0.07, ends=1.0, thick=0.22):
    """A hanok roof surface from the eave rectangle (o...) up to the inner rectangle
    (i...): concave, the corners lifted, tile ribs running down the slope.
    ends < 1 stops the two short (x) ends partway up (a hip-and-gable)."""
    outer = [(ox0, oy0), (ox1, oy0), (ox1, oy1), (ox0, oy1)]
    inner = [(ix0, iy0), (ix1, iy0), (ix1, iy1), (ix0, iy1)]
    tops = []
    for side in range(4):
        a, b = outer[side], outer[(side + 1) % 4]
        c, d = inner[side], inner[(side + 1) % 4]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        cols = max(8, int(L / (period / 2)))
        short = side in (1, 3)
        tmax = ends if short else 1.0
        grid, under = [], []
        for i in range(rows + 1):
            t = tmax * i / rows
            row, urow = [], []
            for k in range(cols + 1):
                u = k / cols
                ex = a[0] + (b[0] - a[0]) * u; ey = a[1] + (b[1] - a[1]) * u
                nx = c[0] + (d[0] - c[0]) * u; ny = c[1] + (d[1] - c[1]) * u
                x = ex + (nx - ex) * t; y = ey + (ny - ey) * t
                uu = abs(2 * u - 1)
                z = z_out + (z_in - z_out) * (t ** 1.45) + lift * (uu ** 4) * (1 - t) ** 2
                rib = amp * (0.5 + 0.5 * math.cos(2 * math.pi * u * L / period)) * (1 - uu ** 10)
                row.append(bm_top.verts.new((x, y, z + rib)))
                urow.append(bm_under.verts.new((x, y, z - thick * (1 - 0.6 * t))))
            grid.append(row); under.append(urow)
        for i in range(rows):
            for k in range(cols):
                bm_top.faces.new([grid[i][k], grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]])
                bm_under.faces.new([under[i][k], under[i + 1][k], under[i + 1][k + 1], under[i][k + 1]])
        # the fascia: close the eave edge between the tiles and the soffit (on the tile part)
        fa = [bm_top.verts.new(v.co) for v in grid[0]]
        fb = [bm_top.verts.new(v.co) for v in under[0]]
        for k in range(cols):
            bm_top.faces.new([fa[k], fb[k], fb[k + 1], fa[k + 1]])
        tops.append(grid)
    return tops


def rafters(bm, ox0, ox1, oy0, oy1, z0, lift, step=0.42):
    """Rafter ends under the eave, all round, rising with the lifted corners."""
    def stub(x, y, nx, ny):
        uu = abs(2 * (x - ox0) / (ox1 - ox0) - 1) if ny else abs(2 * (y - oy0) / (oy1 - oy0) - 1)
        z = z0 + lift * uu ** 4
        p = Vector((x - nx * 0.35, y - ny * 0.35, z)); q = Vector((x + nx * 0.05, y + ny * 0.05, z - 0.04))
        d = (q - p)
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.075, radius2=0.075, depth=d.length)
        rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=rot, verts=res['verts'])
        bmesh.ops.translate(bm, vec=(p + q) / 2, verts=res['verts'])
    x = ox0 + 0.3
    while x < ox1 - 0.3:
        stub(x, oy0, 0, -1); stub(x, oy1, 0, 1); x += step
    y = oy0 + 0.3
    while y < oy1 - 0.3:
        stub(ox0, y, -1, 0); stub(ox1, y, 1, 0); y += step


# the lower roof: from the eaves round the hall up to the upper storey's walls
LO = dict(ox0=-14.6, ox1=14.6, oy0=-4.6, oy1=4.9, ix0=-UX - 0.2, ix1=UX + 0.2, iy0=UY0 - 0.2, iy1=UY1 + 0.2, z_out=7.75, z_in=8.45, lift=0.55)
# the upper roof: hip-and-gable, a ridge 12 m long
UP = dict(ox0=-11.6, ox1=11.6, oy0=-3.2, oy1=4.4, ix0=-6.2, ix1=6.2, iy0=0.6, iy1=0.6, z_out=9.95, z_in=12.05, lift=0.5)

reset()
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **LO)
skirt(bt, bu, **UP, ends=0.6, rows=9)
mesh_obj(bt, 'tiles', recalc=False)
export('sl_gate_roof')

reset()  # the soffits under both roofs (smooth: coarser), and the rafter ends
bt, bu = bmesh.new(), bmesh.new()
skirt(bt, bu, **LO, period=1.4, rows=5)
skirt(bt, bu, **UP, ends=0.6, rows=6, period=1.4)
bt.free()
rafters(bu, LO['ox0'] + 0.25, LO['ox1'] - 0.25, LO['oy0'] + 0.25, LO['oy1'] - 0.25, LO['z_out'] - 0.3, LO['lift'])
rafters(bu, UP['ox0'] + 0.25, UP['ox1'] - 0.25, UP['oy0'] + 0.25, UP['oy1'] - 0.25, UP['z_out'] - 0.3, UP['lift'])
for z, y0, y1, hx in ((8.2, UY0 - 0.25, WALL_Y0, 11.45),):
    v = [bu.verts.new(c) for c in ((-hx, y0, z), (hx, y0, z), (hx, y1, z), (-hx, y1, z))]
    bu.faces.new([v[0], v[3], v[2], v[1]])  # normal down
mesh_obj(bu, 'soffit', recalc=False)
export('sl_gate_soffit')

# ------------------------------------------------- ridges, gables' edges, ornaments --
reset()


def roof_z(R, x, y, t):
    return R['z_out'] + (R['z_in'] - R['z_out']) * (t ** 1.45)


# the main ridge and its end ornaments (chwidu)
zr = UP['z_in']
box(2 * 6.2 + 0.4, 0.5, 0.42, 0, 0.6, zr + 0.17)
box(2 * 6.2, 0.36, 0.2, 0, 0.6, zr + 0.46)
for s in (-1, 1):
    box(0.55, 0.6, 0.9, s * 6.35, 0.6, zr + 0.55)
    box(0.35, 0.5, 0.45, s * 6.15, 0.6, zr + 1.15)
# hip ridges: from each eave corner (lifted) up to the inner corner, on both roofs
for R, tmax in ((LO, 1.0), (UP, 0.6)):
    corners_o = [(R['ox0'], R['oy0']), (R['ox1'], R['oy0']), (R['ox1'], R['oy1']), (R['ox0'], R['oy1'])]
    corners_i = [(R['ix0'], R['iy0']), (R['ix1'], R['iy0']), (R['ix1'], R['iy1']), (R['ix0'], R['iy1'])]
    for (ax, ay), (bx, by) in zip(corners_o, corners_i):
        pts = []
        for i in range(6):
            t = tmax * i / 5
            pts.append((ax + (bx - ax) * t, ay + (by - ay) * t, roof_z(R, 0, 0, t) + R['lift'] * (1 - t) ** 2 + 0.12))
        for p, q in zip(pts, pts[1:]):
            bar(p, q, 0.34, 0.3)
        # the little guardian figures (japsang) near the eave end
        for i in (1, 2, 3):
            t = 0.08 + 0.07 * i
            x = ax + (bx - ax) * t; y = ay + (by - ay) * t
            z = roof_z(R, 0, 0, t) + R['lift'] * (1 - t) ** 2 + 0.38
            box(0.16, 0.16, 0.28, x, y, z)
        # the upturned corner tip
        box(0.3, 0.3, 0.3, ax, ay, roof_z(R, 0, 0, 0) + R['lift'] + 0.2)
# the hip-and-gable's gable edges: from where the short ends stop up to the ridge ends
for sx in (-1, 1):
    ex = UP['ox1'] + (UP['ix1'] - UP['ox1']) * 0.6
    zt = roof_z(UP, 0, 0, 0.6)
    for sy in (UP['oy0'] + (UP['iy0'] - UP['oy0']) * 0.6, UP['oy1'] + (UP['iy1'] - UP['oy1']) * 0.6):
        bar((sx * ex, sy, zt + 0.1), (sx * 6.2, 0.6, zr + 0.1), 0.3, 0.28)
export('sl_gate_ridge')

reset()  # the gables themselves (red, triangular), closing the hip-and-gable's ends
bm = bmesh.new()
for sx in (-1, 1):
    ex = UP['ox1'] + (UP['ix1'] - UP['ox1']) * 0.6
    zt = roof_z(UP, 0, 0, 0.6)
    y0 = UP['oy0'] + (UP['iy0'] - UP['oy0']) * 0.6
    y1 = UP['oy1'] + (UP['iy1'] - UP['oy1']) * 0.6
    a = bm.verts.new((sx * ex, y0, zt)); b = bm.verts.new((sx * ex, y1, zt)); c = bm.verts.new((sx * 6.2, 0.6, zr))
    a2 = bm.verts.new((sx * (ex - 0.2), y0, zt)); b2 = bm.verts.new((sx * (ex - 0.2), y1, zt)); c2 = bm.verts.new((sx * 6.0, 0.6, zr))
    bm.faces.new([a, b, c]); bm.faces.new([c2, b2, a2])
    bm.faces.new([a, a2, b2, b])
mesh_obj(bm, 'gables')
export('sl_gate_gable')

print('gate exported to', out)
