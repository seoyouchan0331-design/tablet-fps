"""
SEOUL props, from the prop sheet: built in Blender from code, one GLB each.
  blender -b -P tools/blender/seoulkit.py -- <out_dir>
One colour per prop (the map paints each piece), so a prop with two materials
is two props (the jar platform and its jars, the well and its frame...).
Units are metres. Blender X = the game's x, Blender Y = the game's -z, Z up.
Every prop's origin is its footprint centre at floor level. Low poly for tablets.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export(name):
    objs = [o for o in bpy.data.objects if o.type == 'MESH']
    # bake every rotation into the mesh: glb2json reads node translations only
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o = join(objs) if len(objs) > 1 else objs[0]
    o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB',
                              use_selection=True, export_apply=True, export_yup=True,
                              export_normals=True, export_materials='NONE', export_texcoords=False)


def join(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    return o


def bevel(o, w=0.04):
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = 1; m.limit_method = 'ANGLE'
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='bv')
    return o


def box(sx, sy, sz, x=0, y=0, z=0, bv=0.0):
    """A box by its size, placed by its centre (z: the centre too)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    return bevel(o, bv) if bv else o


def cyl(r, depth, x=0, y=0, z=0, verts=12, rot=(0, 0, 0), r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, y, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, y, z), rotation=rot)
    return bpy.context.object


def blob(r, x, y, z, sz=1.0):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, z))
    o = bpy.context.object
    o.scale = (1, 1, sz)
    bpy.ops.object.transform_apply(scale=True)
    return o


def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('b', 'BOOLEAN'); m.operation = op; m.object = cutter; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)
    return target


def prism(w, d, h, z0, axis='x'):
    """A gable roof: ridge along `axis`, footprint w x d, from z0 up h."""
    bm = bmesh.new()
    if axis == 'x':
        pts = [(-w / 2, -d / 2, z0), (-w / 2, d / 2, z0), (-w / 2, 0, z0 + h), (w / 2, -d / 2, z0), (w / 2, d / 2, z0), (w / 2, 0, z0 + h)]
    else:
        pts = [(-w / 2, -d / 2, z0), (w / 2, -d / 2, z0), (0, -d / 2, z0 + h), (-w / 2, d / 2, z0), (w / 2, d / 2, z0), (0, d / 2, z0 + h)]
    v = [bm.verts.new(p) for p in pts]
    for f in [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]:
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('prism'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('prism', me); bpy.context.collection.objects.link(o)
    return o


def jar(x, y, h):
    """An onggi jar: a wide belly, a short neck, a lid."""
    body = blob(0.46, x, y, h * 0.48, sz=h / 0.95)
    neck = cyl(0.27, 0.12, x, y, h - 0.06, verts=10)
    lid = cyl(0.31, 0.06, x, y, h, verts=10)
    return [body, neck, lid]


# ------------------------------------------------------------ traditional --
reset()  # the jar platform: dressed stone blocks, 4 x 3, 0.45 high
for i, x in enumerate([-1.5, -0.5, 0.5, 1.5]):
    for j, y in enumerate([-1.0, 0.0, 1.0]):
        box(0.98, 0.98, 0.45 - 0.03 * ((i + j) % 2), x, y, (0.45 - 0.03 * ((i + j) % 2)) / 2, bv=0.06)
export('sl_jarbase')

reset()  # the jars on it (origin = the platform's centre, on its top)
objs = []
for x, y, h in [(-1.1, 0.6, 1.1), (0.2, 0.7, 1.2), (1.3, 0.4, 1.0), (-0.7, -0.7, 0.9), (0.7, -0.6, 0.85)]:
    objs += jar(x, y, h)
export('sl_jars')

reset()  # the pyeongsang: a plank top on an apron and legs, 4 x 2.5 x 0.55
box(4, 2.5, 0.12, z=0.49, bv=0.03)
box(3.8, 2.3, 0.16, z=0.35)
for x in (-1.85, 1.85):
    for y in (-1.1, 1.1):
        box(0.16, 0.16, 0.43, x, y, 0.215)
for k in range(1, 8):
    box(0.03, 2.5, 0.02, -2 + k * 0.5, 0, 0.56)  # plank seams
export('sl_pyeong')

reset()  # the well: a stone ring, 1.6 across, 0.9 high
ring = cyl(0.8, 0.9, z=0.45, verts=14)
boolean(ring, cyl(0.56, 1.2, z=0.5, verts=14))
cap = cyl(0.86, 0.12, z=0.86, verts=14)
boolean(cap, cyl(0.52, 0.4, z=0.86, verts=14))
export('sl_well')

reset()  # its wooden frame: two posts, a beam, a roller (drawn only)
box(0.18, 0.18, 1.35, -1.0, 0, 1.575); box(0.18, 0.18, 1.35, 1.0, 0, 1.575)
box(2.3, 0.2, 0.18, 0, 0, 2.3)
cyl(0.1, 1.8, 0, 0, 1.9, verts=8, rot=(0, math.pi / 2, 0))
export('sl_wellframe')

reset()  # the woodshed's stone ends (1.6 x 5, 1.5 high: the shed's long side runs along the wall)
box(1.6, 0.45, 1.5, 0, -2.275, 0.75, bv=0.05); box(1.6, 0.45, 1.5, 0, 2.275, 0.75, bv=0.05)
box(1.6, 0.25, 0.3, 0, -2.275, 1.65); box(1.6, 0.25, 0.3, 0, 2.275, 1.65)
export('sl_shedstone')

reset()  # the firewood between them
for r in range(4):
    for k in range(13):
        cyl(0.15, 1.4, 0.0, -1.95 + k * 0.325 + (0.16 if r % 2 else 0) * (k < 12), 0.17 + r * 0.3, verts=7, rot=(0, math.pi / 2, 0))
export('sl_shedlogs')

reset()  # its little tiled roof (drawn only)
prism(2.2, 5.8, 0.6, 2.2, axis='y')
box(0.14, 5.9, 0.14, 0, 0, 2.82)  # ridge
export('sl_shedroof')

reset()  # the cart: a slatted bed on two big wheels, shafts forward (1.4 x 2.4, 1.2 high)
box(1.2, 1.8, 0.12, 0, -0.2, 0.7)
box(0.08, 1.8, 0.35, -0.56, -0.2, 0.93); box(0.08, 1.8, 0.35, 0.56, -0.2, 0.93)
box(1.2, 0.08, 0.35, 0, -1.06, 0.93)
for x in (-0.64, 0.64):
    w = cyl(0.5, 0.08, x, -0.2, 0.5, verts=12, rot=(0, math.pi / 2, 0))
    boolean(w, cyl(0.38, 0.3, x, -0.2, 0.5, verts=12, rot=(0, math.pi / 2, 0)))
    box(0.06, 0.06, 0.8, x, -0.2, 0.5); box(0.06, 0.8, 0.06, x, -0.2, 0.5)  # spokes
    box(0.08, 1.0, 0.08, x * 0.6, 0.95, 0.62)  # shafts
export('sl_cart')

reset()  # the stone lantern: base, shaft, fire box, roof, finial (1.2 sq, 1.8 high)
box(1.2, 1.2, 0.22, z=0.11, bv=0.04)
box(0.8, 0.8, 0.16, z=0.3)
cyl(0.24, 0.62, z=0.69, verts=8, r2=0.2)
box(0.9, 0.9, 0.1, z=1.05)
fb = box(0.62, 0.62, 0.4, z=1.3)
boolean(fb, box(0.3, 1.0, 0.24, z=1.3)); boolean(fb, box(1.0, 0.3, 0.24, z=1.3))
bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.85, radius2=0.12, depth=0.3, location=(0, 0, 1.65), rotation=(0, 0, math.pi / 4))
cyl(0.08, 0.15, z=1.87, verts=6)
export('sl_lantern')

reset()  # the round stone bench round the zelkova: an octagon ring, 5 across, 0.6 high
ring = cyl(2.6, 0.6, z=0.3, verts=8, rot=(0, 0, math.pi / 8))
boolean(ring, cyl(1.7, 1.0, z=0.3, verts=8, rot=(0, 0, math.pi / 8)))
lip = cyl(2.7, 0.1, z=0.62, verts=8, rot=(0, 0, math.pi / 8))
boolean(lip, cyl(1.6, 0.4, z=0.62, verts=8, rot=(0, 0, math.pi / 8)))
export('sl_treebench')

def soft(r, x, y, z, sz=0.85):
    """A soft leaf cluster: a rounder sphere than blob's faceted one."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r, location=(x, y, z))
    o = bpy.context.object
    o.scale = (1, 1, sz)
    bpy.ops.object.transform_apply(scale=True)
    return o


def limb(p, q, r1, r2, verts=6):
    """A tapered limb from p to q (Blender coordinates)."""
    p, q = Vector(p), Vector(q)
    d = q - p
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(p + q) / 2,
                                    rotation=d.to_track_quat('Z', 'Y').to_euler())
    return bpy.context.object


reset()  # the zelkova's trunk: a flared foot, a short bole that forks into three limbs
cyl(0.62, 0.5, z=0.25, verts=9, r2=0.4)
cyl(0.4, 2.6, z=1.8, verts=9, r2=0.3)
for q in [(1.6, 0.3, 4.6), (-1.4, 0.8, 4.5), (0.2, -1.5, 4.7), (0.1, 0.4, 5.2)]:
    limb((0, 0, 2.9), q, 0.22, 0.09)
export('sl_trunk')

ZEL = [(0, 0, 6.0, 2.0), (1.9, 0.5, 5.4, 1.5), (-1.8, 0.9, 5.3, 1.45), (0.4, -1.9, 5.4, 1.45), (-0.9, -1.2, 5.9, 1.2),
       (1.0, 1.6, 6.0, 1.2), (0.3, 0.2, 7.1, 1.25)]
reset()  # the zelkova's crown (drawn only): soft clusters in a 7.5 m dome
for x, y, z, r in ZEL:
    soft(r, x, y, z, 0.78)
export('sl_crownbig')

reset()  # its shade: darker clusters under the dome's skirt
for x, y, z, r in [(0, 0, 4.9, 2.3), (1.6, 0.6, 4.7, 1.3), (-1.5, 0.7, 4.6, 1.3), (0.2, -1.6, 4.7, 1.3)]:
    soft(r, x, y, z, 0.5)
export('sl_crownbig_dk')

reset()  # a street tree's trunk-top and crown (drawn only): an upright oval of clusters
for x, y, z, r in [(0, 0, 3.15, 0.8), (0.42, 0.18, 2.85, 0.58), (-0.4, 0.22, 2.9, 0.56), (0.05, -0.42, 2.9, 0.56), (0, 0.05, 3.75, 0.55)]:
    soft(r, x, y, z, 0.9)
export('sl_crownsmall')

reset()  # its shade
soft(0.75, 0, 0, 2.55, 0.55)
export('sl_crownsmall_dk')

reset()  # a red pine's trunk: it bends twice and leans; three limbs reach out level
pts = [(0, 0, 0), (0.12, 0, 1.6), (0.45, 0.1, 3.0), (0.38, 0.28, 4.1), (0.08, 0.4, 5.0)]
for k in range(len(pts) - 1):
    limb(pts[k], pts[k + 1], 0.27 - 0.04 * k, 0.27 - 0.04 * (k + 1), 7)
for p, q in [((0.45, 0.12, 3.1), (2.0, 0.45, 3.6)), ((0.4, 0.24, 3.8), (-1.5, -0.3, 4.3)), ((0.25, 0.35, 4.5), (0.8, 1.7, 4.9))]:
    limb(p, q, 0.1, 0.05, 5)
export('sl_pinetrunk')

reset()  # its needles (drawn only): a flat pad on each limb and a crown pad
for x, y, z, r in [(2.05, 0.45, 3.75, 1.25), (2.5, 0.1, 3.95, 0.7), (-1.6, -0.3, 4.45, 1.15), (0.85, 1.75, 5.05, 1.0),
                   (0.1, 0.45, 5.3, 1.15), (-0.2, 0.6, 5.65, 0.7)]:
    soft(r, x, y, z, 0.36)
export('sl_pinecrown')

# ---------------------------------------------------------------- market --
reset()  # a market stall table: top, shelf, legs (1.2 x 4, 0.9 high)
box(1.2, 4, 0.08, z=0.86, bv=0.02)
box(1.1, 3.9, 0.06, z=0.3)
for x in (-0.52, 0.52):
    for y in (-1.9, 0, 1.9):
        box(0.08, 0.08, 0.86, x, y, 0.43)
box(1.1, 0.04, 0.5, 0, -1.95, 0.55); box(1.1, 0.04, 0.5, 0, 1.95, 0.55)
export('sl_stall')

reset()  # its canvas awning (drawn only): high at the wall (-x), two poles at the open side
bm = bmesh.new()
pts = [(-1.1, -2.2, 2.85), (-1.1, 2.2, 2.85), (1.1, 2.2, 2.45), (1.1, -2.2, 2.45)]
v = [bm.verts.new(p) for p in pts] + [bm.verts.new((p[0], p[1], p[2] - 0.05)) for p in pts]
bm.faces.new(v[0:4]); bm.faces.new(v[7:3:-1])
for a in range(4):
    b = (a + 1) % 4
    bm.faces.new([v[a], v[4 + a], v[4 + b], v[b]])
for k in range(5):  # the scalloped front edge
    y = -2.2 + 0.44 + k * 0.88
    t = [bm.verts.new(p) for p in [(1.1, y - 0.44, 2.45), (1.1, y + 0.44, 2.45), (1.1, y, 2.2)]]
    bm.faces.new(t)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('aw'); bm.to_mesh(me); bm.free()
o = bpy.data.objects.new('aw', me); bpy.context.collection.objects.link(o)
box(0.07, 0.07, 2.45, 1.05, -2.1, 1.225); box(0.07, 0.07, 2.45, 1.05, 2.1, 1.225)
export('sl_awning')

reset()  # a stack of woven baskets (1 x 1, 1 high)
for z, s in [(0.17, 1.0), (0.5, 0.92), (0.82, 0.84)]:
    b = cyl(0.5 * s, 0.32, 0, 0, z, verts=10, r2=0.42 * s)
    boolean(b, cyl(0.4 * s, 0.4, 0, 0, z + 0.1, verts=10))
export('sl_baskets')

reset()  # a paper lantern (drawn only), hung from its top (origin at the bottom cap)
blob(0.27, 0, 0, 0.3, sz=1.2)
cyl(0.14, 0.06, z=0.03, verts=8); cyl(0.14, 0.06, z=0.57, verts=8)
export('sl_paperlantern')

reset()  # the food cart: a wooden box on two wheels (1.4 x 2.2, 1.2 high)
box(1.3, 1.8, 0.7, 0, 0.15, 0.85, bv=0.03)
box(1.4, 1.9, 0.08, 0, 0.15, 1.24)
for x in (-0.66, 0.66):
    w = cyl(0.42, 0.08, x, -0.35, 0.42, verts=12, rot=(0, math.pi / 2, 0))
    boolean(w, cyl(0.3, 0.3, x, -0.35, 0.42, verts=12, rot=(0, math.pi / 2, 0)))
box(0.06, 0.6, 0.06, -0.4, 1.3, 0.9); box(0.06, 0.6, 0.06, 0.4, 1.3, 0.9)
export('sl_foodcart')

reset()  # its canvas roof on four poles (drawn only)
box(2.0, 2.8, 0.12, z=2.24, bv=0.04)
for x in (-0.6, 0.6):
    for y in (-0.75, 1.05):
        box(0.05, 0.05, 1.0, x, y, 1.74)
export('sl_foodcanopy')

# ---------------------------------------------------------------- modern --
reset()  # the small truck's cab (2 wide, 1.6 long, 2.1 high), the windscreen set back
cab = box(2.0, 1.6, 1.7, 0, 0, 1.15, bv=0.12)
box(1.9, 1.2, 0.5, 0, 0.12, 2.0 - 0.15, bv=0.1)
box(1.7, 0.06, 0.45, 0, -0.78, 1.65)  # windscreen frame
box(1.6, 0.1, 0.12, 0, -0.82, 0.5)  # bumper
export('sl_truckcab')

reset()  # its flatbed with low sides (2 x 3, 1.2 high)
box(2.0, 3.0, 0.3, 0, 0, 0.75)
box(0.08, 3.0, 0.45, -0.96, 0, 1.12); box(0.08, 3.0, 0.45, 0.96, 0, 1.12)
box(2.0, 0.08, 0.45, 0, 1.46, 1.12); box(2.0, 0.08, 0.45, 0, -1.46, 1.12)
box(1.6, 2.6, 0.3, 0, 0, 0.45)  # chassis
export('sl_truckbed')

reset()  # the truck's wheels (drawn only), for the whole 4.6 m truck
for y in (-1.5, 1.3):
    for x in (-0.95, 0.95):
        cyl(0.38, 0.26, x, y, 0.38, verts=10, rot=(0, math.pi / 2, 0))
export('sl_truckwheels')

reset()  # a scooter (0.6 x 1.6, 1.1 high)
box(0.36, 0.9, 0.35, 0, 0.25, 0.48, bv=0.08)
box(0.3, 0.6, 0.12, 0, 0.35, 0.72, bv=0.04)  # seat
box(0.32, 0.16, 0.7, 0, -0.55, 0.55, bv=0.04)  # leg shield
box(0.6, 0.06, 0.06, 0, -0.6, 1.05)  # bars
for y in (-0.62, 0.62):
    cyl(0.2, 0.1, 0, y, 0.2, verts=10, rot=(0, math.pi / 2, 0))
export('sl_scooter')

reset()  # a vending machine (1.1 x 0.9, 1.9 high), front window and slot
vm = box(1.1, 0.9, 1.9, 0, 0, 0.95, bv=0.03)
boolean(vm, box(0.8, 0.2, 0.8, -0.05, -0.47, 1.35))
boolean(vm, box(0.6, 0.2, 0.18, -0.05, -0.47, 0.3))
export('sl_vending')

reset()  # the bus shelter's frame and roof (drawn only), 4.4 wide, open at the front (-y)
bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=2.0, depth=4.4, location=(0, 0.1, 0.9), rotation=(0, math.pi / 2, 0))
r = bpy.context.object
boolean(r, cyl(1.92, 5.0, 0, 0.1, 0.9, verts=12, rot=(0, math.pi / 2, 0)))
boolean(r, box(5, 5, 4.6, 0, 0, 0.9 - 2.3 + 1.6))  # keep the top cap only
for x in (-2.1, 2.1):
    box(0.1, 0.1, 2.5, x, -0.85, 1.25); box(0.1, 0.1, 2.5, x, 0.85, 1.25)
box(3.6, 0.4, 0.06, 0, 0.55, 0.45)  # bench
export('sl_shelter')

reset()  # a concrete jersey barrier (2 x 0.6, 1 high)
bm = bmesh.new()
prof = [(-0.3, 0), (0.3, 0), (0.22, 0.25), (0.1, 0.35), (0.08, 1.0), (-0.08, 1.0), (-0.1, 0.35), (-0.22, 0.25)]
f0 = [bm.verts.new((-1.0, y, z)) for y, z in prof]
f1 = [bm.verts.new((1.0, y, z)) for y, z in prof]
bm.faces.new(f0); bm.faces.new(f1[::-1])
n = len(prof)
for i in range(n):
    j = (i + 1) % n
    bm.faces.new([f0[i], f0[j], f1[j], f1[i]])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('j'); bm.to_mesh(me); bm.free()
o = bpy.data.objects.new('j', me); bpy.context.collection.objects.link(o)
export('sl_jersey')

reset()  # the orange plastic barrier (1.8 x 0.6, 1 high), two windows through it
ob = box(1.8, 0.5, 0.9, 0, 0, 0.55, bv=0.08)
boolean(ob, box(0.5, 1.0, 0.3, -0.45, 0, 0.6)); boolean(ob, box(0.5, 1.0, 0.3, 0.45, 0, 0.6))
box(1.8, 0.6, 0.12, 0, 0, 0.06)
export('sl_orange')

reset()  # a concrete planter (1.6 sq, 0.8 high) with soil sunk in it
pl = box(1.6, 1.6, 0.8, 0, 0, 0.4, bv=0.04)
boolean(pl, box(1.3, 1.3, 0.3, 0, 0, 0.8))
box(1.3, 1.3, 0.05, 0, 0, 0.62)
export('sl_cplanter')

reset()  # a stack of delivery boxes (1.1 x 1.2, 1 high)
box(0.6, 0.55, 0.45, -0.24, -0.3, 0.225, bv=0.02); box(0.5, 0.6, 0.45, 0.28, -0.28, 0.225, bv=0.02)
box(0.55, 0.55, 0.4, 0.2, 0.3, 0.2, bv=0.02); box(0.5, 0.5, 0.5, -0.1, -0.1, 0.7, bv=0.02)
export('sl_boxes')

reset()  # the electric pole (0.4 sq, 8 high)
cyl(0.2, 8.0, z=4.0, verts=8, r2=0.15)
export('sl_pole')

reset()  # its cross arm, insulators and transformer (drawn only)
box(2.0, 0.12, 0.12, 0, 0, 7.3)
for x in (-0.8, 0.0, 0.8):
    cyl(0.05, 0.16, x, 0, 7.44, verts=6)
cyl(0.25, 0.7, 0, -0.35, 6.2, verts=10)
export('sl_polearm')

reset()  # the taxi (4.4 long along x, 1.8 wide, 1.5 high)
box(4.4, 1.8, 0.75, 0, 0, 0.6, bv=0.14)
box(2.2, 1.6, 0.55, -0.1, 0, 1.2, bv=0.14)
box(0.5, 0.25, 0.15, -0.1, 0, 1.55)  # roof sign
for x in (-1.4, 1.4):
    for y in (-0.82, 0.82):
        cyl(0.32, 0.22, x, y, 0.32, verts=10, rot=(math.pi / 2, 0, 0))
export('sl_taxi')

reset()  # the city bus (2.2 wide, 9.4 long, 3 high)
box(2.2, 9.4, 2.6, 0, 0, 1.6, bv=0.2)
for y in (-3.4, 3.2):
    for x in (-1.0, 1.0):
        cyl(0.48, 0.3, x, y, 0.48, verts=10, rot=(0, math.pi / 2, 0))
box(1.2, 2.4, 0.3, 0, 1.0, 3.05, bv=0.06)  # roof unit
export('sl_bus')

print('seoul props exported to', out)
