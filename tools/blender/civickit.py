"""
PIAZZA centre: the civic block and its bell tower, after the user's
elevation sheet, piazza view and detail sheet.

  pz_tower       brick: a 4.8 x 6 m lower stage flush with the block's faces,
                 a 4.4 m shaft to 15 m, a belfry with an arch right through
                 on every side, a slit window low on the front and back
  pz_towertrim   stone: plinth, quoins up every corner, the band at the
                 block's eaves, the square clock frames, a corbelled cornice
                 under the belfry and another under the roof, the belfry
                 arches (jambs, imposts, voussoirs, keystone), the slit frame
  pz_clock       clock faces (4)          pz_clockhands  ticks and hands
  pz_bell        the bell and its yoke
  pz_civwall     plaster: one half of the block (x -9..-2.4, z -3..3, 6.4 high)
                 with its arched passage at x = -5.5 cut right through
  pz_civstone    stone of that half: plinth, corner quoins, string course,
                 corbelled cornice, the passage's voussoirs, jambs and imposts
The tower is point-symmetric (one prop on the centre); the block half is
placed once and mirrored by the map. Coordinates are the map's: x, f = the
game's z, z = up.
Run:   blender -b -P tools/blender/civickit.py -- <out_dir>
"""
import bpy, math, sys, os
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def box(sx, sf, sz, x=0.0, f=0.0, z=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -f, z))
    o = bpy.context.object
    o.scale = (sx, sf, sz)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def span(x0, x1, f0, f1, z0, z1):
    x0, x1 = sorted((x0, x1)); f0, f1 = sorted((f0, f1)); z0, z1 = sorted((z0, z1))
    return box(x1 - x0, f1 - f0, z1 - z0, x=(x0 + x1) / 2, f=(f0 + f1) / 2, z=(z0 + z1) / 2)


def cyl(r, depth, x=0.0, f=0.0, z=0.0, verts=16, axis='Z', r2=None):
    rot = {'Z': (0, 0, 0), 'F': (math.pi / 2, 0, 0), 'X': (0, math.pi / 2, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, -f, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, -f, z), rotation=rot)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return bpy.context.object


def cut(target, cutter):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)


def arch_cut(target, w, h, depth, f=0.0, x=0.0, z0=0.0, axis='F', verts=20):
    """Round-headed opening w wide, crown h above z0, through target along axis."""
    spring = h - w / 2
    if axis == 'F':
        cut(target, box(w, depth, spring + 0.02, x=x, f=f, z=z0 + spring / 2 - 0.01))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='F'))
    else:
        cut(target, box(depth, w, spring + 0.02, x=x, f=f, z=z0 + spring / 2 - 0.01))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='X'))


def turn(objs, ang):
    """Rotate objects about the world z axis (the game's y)."""
    bpy.context.view_layer.update()
    R = Matrix.Rotation(ang, 4, 'Z')
    for o in objs:
        o.matrix_world = R @ o.matrix_world


def tilt_y(o, ang):
    o.rotation_euler = (0, ang, 0)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return o


def arch_ring(x, f, spring, rin, rout, depth, n=9, key=True, sign=1):
    """Voussoirs round a semicircular head in the wall plane f (sticking out toward sign)."""
    parts = []
    rm, t = (rin + rout) / 2, rout - rin
    for i in range(n):
        a = math.pi * (i + 0.5) / n
        mid = i == n // 2 and key
        v = box(math.pi * rm / n - 0.012, depth + (0.05 if mid else 0), t + (0.12 if mid else 0),
                f=f + sign * (depth / 2 + (0.025 if mid else 0)))
        tilt_y(v, math.pi / 2 - a)
        v.location = (x - math.cos(a) * rm, -(f + sign * (depth / 2 + (0.025 if mid else 0))), spring + math.sin(a) * rm)
        parts.append(v)
    return parts


def jamb(x, f, z0, z1, w, depth, sign=1, n=None):
    """Alternating long and short stones up an opening's side (x is the opening edge, w toward the wall)."""
    parts = []
    n = n or max(2, round((z1 - z0) / 0.42))
    h = (z1 - z0) / n
    for k in range(n):
        ww = w if k % 2 == 0 else w * 0.7
        parts.append(span(min(x, x + ww), max(x, x + ww), f, f + sign * depth, z0 + k * h + 0.015, z0 + (k + 1) * h - 0.015))
    return parts


def quoins(x, f, sx, sf, z0, z1, long=0.62, short=0.38, proud=0.07, h=0.42):
    """Corner stones up the corner (x, f) of a wall whose faces point toward sx (x) and sf (f)."""
    parts = []
    n = max(2, round((z1 - z0) / h))
    hh = (z1 - z0) / n
    for k in range(n):
        a, b = (long, short) if k % 2 == 0 else (short, long)
        za, zb = z0 + k * hh + 0.02, z0 + (k + 1) * hh - 0.02
        # the face toward f: runs back along -sx from the corner
        parts.append(span(min(x - sx * a, x + sx * proud), max(x - sx * a, x + sx * proud), f, f + sf * proud, za, zb))
        # the face toward x: runs back along -sf
        parts.append(span(x, x + sx * proud, min(f - sf * b, f), max(f - sf * b, f), za, zb))
    return parts


def corbel_row(x0, x1, f, z_top, sign=1, step=0.55, w=0.17, h=0.26, d=0.24):
    parts = []
    n = max(1, int((x1 - x0) / step))
    for k in range(n):
        x = x0 + (k + 0.5) * (x1 - x0) / n
        parts.append(box(w, d, h, x=x, f=f + sign * d / 2, z=z_top - h / 2))
        parts.append(box(w, d * 0.55, h * 0.45, x=x, f=f + sign * d * 0.275, z=z_top - h - h * 0.22))
    return parts


def export(name):
    objs = list(bpy.data.objects)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_normals=True,
                              export_materials='NONE', export_texcoords=False)
    print('exported', name, len(o.data.polygons))


# ================================================================ tower ====
LX, LF, LH = 2.4, 3.0, 6.4      # lower stage half-widths, height
TW, TH = 2.2, 15.0              # shaft half-width, eaves
CLOCK_Z = 8.55
BEL_Z0, BEL_W, BEL_H = 11.05, 1.7, 2.35     # belfry opening: sill, width, crown above the sill
BEL_SPRING = BEL_Z0 + BEL_H - BEL_W / 2
SLIT_Z0 = 3.75

reset()
lower = span(-LX, LX, -LF, LF, 0, LH + 0.15)
shaft = span(-TW, TW, -TW, TW, LH, TH)
arch_cut(shaft, BEL_W, BEL_H, 2 * TW + 1, z0=BEL_Z0, axis='F')
arch_cut(shaft, BEL_W, BEL_H, 2 * TW + 1, z0=BEL_Z0, axis='X')
for s in (-1, 1):   # slit windows, recessed
    arch_cut(lower, 0.36, 1.05, 0.3, f=s * LF, z0=SLIT_Z0, verts=10)
export('pz_tower')

reset()
P = 0.07
parts = []
parts.append(span(-LX - 0.12, LX + 0.12, -LF - 0.12, LF + 0.12, 0, 0.55))                 # plinth
parts.append(span(-LX - 0.16, LX + 0.16, -LF - 0.16, LF + 0.16, 0.55, 0.68))
for sx in (-1, 1):
    for sf in (-1, 1):
        parts += quoins(sx * LX, sf * LF, sx, sf, 0.68, LH - 0.35)                          # lower stage corners
        parts += quoins(sx * TW, sf * TW, sx, sf, LH + 0.5, 10.1, long=0.55, short=0.34)    # clock stage
        parts += quoins(sx * TW, sf * TW, sx, sf, 10.95, 14.1, long=0.5, short=0.32)        # belfry stage
parts.append(span(-LX - 0.1, LX + 0.1, -LF - 0.1, LF + 0.1, LH - 0.35, LH))                # band at the block's eaves
parts.append(span(-LX - 0.02, LX + 0.02, -LF - 0.02, LF + 0.02, LH, LH + 0.2))              # cap of the lower stage (a ledge)
parts.append(span(-TW - 0.1, TW + 0.1, -TW - 0.1, TW + 0.1, LH + 0.2, LH + 0.5))           # band at the shaft's foot
for k in range(4):                                                                          # per face of the shaft
    face = []
    face.append(span(-0.95, 0.95, TW, TW + 0.09, CLOCK_Z - 0.95, CLOCK_Z + 0.95))           # clock frame...
    face.append(span(-0.78, 0.78, TW + 0.09, TW + 0.12, CLOCK_Z - 0.78, CLOCK_Z + 0.78))    # (inner panel, the face sits on it)
    face += corbel_row(-TW, TW, TW, 10.45, step=0.5)                                        # corbels under the belfry cornice
    face += corbel_row(-TW, TW, TW, 14.4, step=0.5)                                         # and under the roof
    # belfry arch: jambs, imposts, voussoirs, sill
    face += jamb(-BEL_W / 2, TW, BEL_Z0, BEL_SPRING - 0.1, -0.3, 0.08)
    face += jamb(BEL_W / 2, TW, BEL_Z0, BEL_SPRING - 0.1, 0.3, 0.08)
    for s in (-1, 1):
        face.append(span(min(s * BEL_W / 2, s * (BEL_W / 2 + 0.42)), max(s * BEL_W / 2, s * (BEL_W / 2 + 0.42)), TW, TW + 0.12, BEL_SPRING - 0.1, BEL_SPRING + 0.04))
    face += arch_ring(0, TW, BEL_SPRING, BEL_W / 2, BEL_W / 2 + 0.3, 0.09, n=9)
    turn(face, k * math.pi / 2)
    parts += face
parts.append(span(-TW - 0.22, TW + 0.22, -TW - 0.22, TW + 0.22, 10.45, 10.75))             # belfry cornice
parts.append(span(-TW - 0.3, TW + 0.3, -TW - 0.3, TW + 0.3, 10.75, 10.95))
parts.append(span(-TW - 0.22, TW + 0.22, -TW - 0.22, TW + 0.22, 14.4, 14.72))              # roof cornice
parts.append(span(-TW - 0.33, TW + 0.33, -TW - 0.33, TW + 0.33, 14.72, TH))
for s in (-1, 1):                                                                           # slit window frames
    face = jamb(-0.18, LF, SLIT_Z0 - 0.05, SLIT_Z0 + 0.87, -0.2, 0.06, n=3) + jamb(0.18, LF, SLIT_Z0 - 0.05, SLIT_Z0 + 0.87, 0.2, 0.06, n=3)
    face += arch_ring(0, LF, SLIT_Z0 + 0.87, 0.18, 0.36, 0.06, n=5)
    face.append(span(-0.36, 0.36, LF, LF + 0.12, SLIT_Z0 - 0.14, SLIT_Z0))
    if s < 0:
        turn(face, math.pi)
    parts += face
export('pz_towertrim')

reset()   # clock faces: a cream disc on each side
for k in range(4):
    d = cyl(0.66, 0.05, f=TW + 0.145, z=CLOCK_Z, verts=24, axis='F')
    r = cyl(0.72, 0.03, f=TW + 0.135, z=CLOCK_Z, verts=24, axis='F')
    turn([d, r], k * math.pi / 2)
export('pz_clock')

reset()   # ticks and hands (dark iron)
for k in range(4):
    face = []
    for i in range(12):
        a = i * math.pi / 6
        big = i % 3 == 0
        t = box(0.05 if not big else 0.07, 0.02, 0.14 if not big else 0.2, f=TW + 0.18)
        tilt_y(t, a)
        t.location = (math.sin(a) * 0.52, -(TW + 0.18), CLOCK_Z + math.cos(a) * 0.52)
        face.append(t)
    h1 = box(0.06, 0.02, 0.36, f=TW + 0.19); tilt_y(h1, 2.0); h1.location = (math.sin(2.0) * 0.16, -(TW + 0.19), CLOCK_Z + math.cos(2.0) * 0.16)
    h2 = box(0.04, 0.02, 0.5, f=TW + 0.2); tilt_y(h2, -0.4); h2.location = (math.sin(-0.4) * 0.23, -(TW + 0.2), CLOCK_Z + math.cos(-0.4) * 0.23)
    face += [h1, h2, cyl(0.06, 0.03, f=TW + 0.2, z=CLOCK_Z, verts=8, axis='F')]
    turn(face, k * math.pi / 2)
export('pz_clockhands')

reset()   # the bell in the belfry's crossing, hung from a yoke beam
bz = BEL_SPRING + 0.2
cyl(0.12, 2 * TW, x=0, z=bz + 0.3, verts=6, axis='X')                   # yoke beam (ends in the walls)
cyl(0.68, 0.16, z=bz - 1.2, verts=18)                                   # lip
cyl(0.64, 0.75, z=bz - 0.75, verts=18, r2=0.42)                         # waist
cyl(0.42, 0.24, z=bz - 0.255, verts=18, r2=0.26)                        # shoulder
box(0.14, 0.14, 0.32, z=bz + 0.05)                                      # crown
cyl(0.12, 0.24, z=bz - 1.34, verts=8)                                   # clapper
export('pz_bell')

# ============================================================ block half ====
X0, X1, F, BH = -9.0, -2.4, 3.0, 6.4     # the half: x X0..X1, f -F..F, BH high
PX, PW, PH = -5.5, 2.2, 3.0              # passage centre, width, crown
PSPRING = PH - PW / 2
DOORS = (-7.8,)                          # a door on each face here (front: plank door, back: the shop)
CORNICE = 5.95

reset()
wall = span(X0, X1, -F, F, 0, BH)
arch_cut(wall, PW, PH, 2 * F + 1, x=PX)
export('pz_civwall')

reset()
parts = []
for s in (-1, 1):   # the two long faces (front f = +F, back f = -F), built the same way
    Fs = s * F
    gaps = [(PX - PW / 2 - 0.36, PX + PW / 2 + 0.36)] + [(d - 0.95, d + 0.95) for d in DOORS]
    xs = [X0 - 0.08] + [g for gap in sorted(gaps) for g in gap] + [X1]
    for a, b in zip(xs[0::2], xs[1::2]):
        if b - a > 0.05:
            parts.append(span(a, b, min(Fs, Fs + s * 0.08), max(Fs, Fs + s * 0.08), 0, 0.6))        # plinth
    for (x0, d, z0, z1) in ((X0 - 0.1, 0.1, 3.4, 3.58), (X0 - 0.26, 0.26, CORNICE + 0.18, BH), (X0 - 0.14, 0.14, CORNICE, CORNICE + 0.18)):
        parts.append(span(x0, X1, min(Fs, Fs + s * d), max(Fs, Fs + s * d), z0, z1))               # string course, cornice
    parts += corbel_row(X0 + 0.2, X1 - 0.1, Fs, CORNICE, sign=s, step=0.6, d=0.2)
    # the passage: stepped jambs, imposts, voussoirs with a keystone
    parts += jamb(PX - PW / 2, Fs, 0, PSPRING - 0.12, -0.36, 0.07, sign=s)
    parts += jamb(PX + PW / 2, Fs, 0, PSPRING - 0.12, 0.36, 0.07, sign=s)
    for e in (-1, 1):
        parts.append(span(min(PX + e * PW / 2, PX + e * (PW / 2 + 0.48)), max(PX + e * PW / 2, PX + e * (PW / 2 + 0.48)),
                          min(Fs, Fs + s * 0.12), max(Fs, Fs + s * 0.12), PSPRING - 0.12, PSPRING + 0.04))
    parts += arch_ring(PX, Fs, PSPRING, PW / 2, PW / 2 + 0.34, 0.08, n=11, sign=s)
# the end face (x = X0): plinth, string course, cornice
parts.append(span(X0 - 0.08, X0, -F - 0.08, F + 0.08, 0, 0.6))
parts.append(span(X0 - 0.1, X0, -F - 0.1, F + 0.1, 3.4, 3.58))
parts.append(span(X0 - 0.26, X0, -F - 0.26, F + 0.26, CORNICE + 0.18, BH))
parts.append(span(X0 - 0.14, X0, -F - 0.14, F + 0.14, CORNICE, CORNICE + 0.18))
end = corbel_row(-F + 0.2, F - 0.2, -X0, CORNICE, step=0.6, d=0.2)     # built on a +f face, turned to face -x
turn(end, -math.pi / 2)
parts += end
for sf in (-1, 1):    # corner quoins at x = X0
    parts += quoins(X0, sf * F, -1, sf, 0.6, CORNICE - 0.02, long=0.55, short=0.34)
export('pz_civstone')

print('civic kit exported to', out)
