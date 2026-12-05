"""
Shared modelling helpers for SEOUL's hanok buildings (seoulgate.py, seoulhall.py).
Run from a Blender script after `sys.path.insert(0, os.path.dirname(__file__))`;
call init(out_dir) first: export() writes one GLB per call there.
"""
import bpy, bmesh, math, os
from mathutils import Vector

out = '.'


def init(out_dir):
    global out
    out = out_dir
    os.makedirs(out, exist_ok=True)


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


def quad_box(bm, x0, x1, y0, y1, z0, z1):
    v = [bm.verts.new(p) for p in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    for f in [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]:
        bm.faces.new([v[i] for i in f])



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
        if tmax <= 0:  # a plain gable: no surface on the short ends
            continue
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


def roof_z(R, t):
    """The height of roof R's surface (without the corner lift) a fraction t up the slope."""
    return R['z_out'] + (R['z_in'] - R['z_out']) * (t ** 1.45)


def hip_gable_ridges(R, ends, ridge_y, japsang=False, w=0.34, segs=5):
    """The ridges of a hip-and-gable roof R (a skirt() dict whose inner rectangle is the
    ridge line): the main ridge with its end blocks, the hips from each lifted eave
    corner up to where the short ends stop, the gable edges from there to the ridge
    ends, and the upturned corner tips. Objects in the current scene."""
    zr = R['z_in']
    L = R['ix1'] - R['ix0']
    mx = (R['ix0'] + R['ix1']) / 2
    box(L + 0.4, w + 0.16, 0.42, mx, ridge_y, zr + 0.17)
    box(L, w + 0.02, 0.2, mx, ridge_y, zr + 0.46)
    for x, s in ((R['ix0'], -1), (R['ix1'], 1)):
        box(0.5, w + 0.24, 0.8, x + s * 0.15, ridge_y, zr + 0.5)
        box(0.3, w + 0.12, 0.4, x - s * 0.05, ridge_y, zr + 1.05)
    corners_o = [(R['ox0'], R['oy0']), (R['ox1'], R['oy0']), (R['ox1'], R['oy1']), (R['ox0'], R['oy1'])]
    corners_i = [(R['ix0'], R['iy0']), (R['ix1'], R['iy0']), (R['ix1'], R['iy1']), (R['ix0'], R['iy1'])]
    for (ax, ay), (bx, by) in zip(corners_o, corners_i):
        pts = []
        for i in range(segs + 1):
            t = ends * i / segs
            pts.append((ax + (bx - ax) * t, ay + (by - ay) * t, roof_z(R, t) + R['lift'] * (1 - t) ** 2 + 0.12))
        for p, q in zip(pts, pts[1:]):
            bar(p, q, w, 0.3)
        if japsang:
            for i in (1, 2, 3):
                t = 0.08 + 0.07 * i
                box(0.16, 0.16, 0.28, ax + (bx - ax) * t, ay + (by - ay) * t, roof_z(R, t) + R['lift'] * (1 - t) ** 2 + 0.38)
        # the upturned corner tip, just inside the eave's corner
        sx, sy = (1 if bx > ax else -1), (1 if by > ay else -1)
        box(0.3, 0.3, 0.3, ax + sx * 0.15, ay + sy * 0.15, roof_z(R, 0) + R['lift'] + 0.2)
        # the gable edge: from the hip's top up to the ridge's end (none on a plain hipped roof)
        gx, gy = pts[-1][0], pts[-1][1]
        if ends < 1.0 and math.hypot(bx - gx, ridge_y - gy) > 0.05:
            bar((gx, gy, pts[-1][2]), (bx, ridge_y, zr + 0.1), w - 0.04, 0.28)


def gable_tris(bm, R, ends, ridge_y, inset=0.2):
    """The two gable triangles (with a back face) closing a hip-and-gable's short ends."""
    zt = roof_z(R, ends)
    for ox, ix, s in ((R['ox0'], R['ix0'], -1), (R['ox1'], R['ix1'], 1)):
        ex = ox + (ix - ox) * ends
        y0 = R['oy0'] + (R['iy0'] - R['oy0']) * ends
        y1 = R['oy1'] + (R['iy1'] - R['oy1']) * ends
        a = bm.verts.new((ex, y0, zt)); b = bm.verts.new((ex, y1, zt)); c = bm.verts.new((ix, ridge_y, R['z_in']))
        a2 = bm.verts.new((ex - s * inset, y0, zt)); b2 = bm.verts.new((ex - s * inset, y1, zt)); c2 = bm.verts.new((ix - s * inset, ridge_y, R['z_in']))
        bm.faces.new([a, b, c]); bm.faces.new([c2, b2, a2]); bm.faces.new([a, a2, b2, b])
