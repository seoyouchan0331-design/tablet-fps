"""
The butterfly knife (balisong), modelled in Blender from what
butterfly_trace.py reads off the side view (tools/blender/ref/butterfly_side.png,
the user's own design): three parts that move on their own.
  blade  the blade, cross guard and tang (x = 0, thin, hard chamfers), its etching
  a      the upper handle on the +X side of the tang, hinged on pin a: frame, wrap, inlay, pin
  b      the lower handle on the -X side, hinged on pin b: frame, wrap (dark metal), inlay, pin
  python3 -I tools/blender/butterfly_trace.py tools/blender/ref/butterfly_side.png <out_dir>/trace.json
  blender -b -P tools/blender/butterfly.py -- <out_dir>/trace.json <out_dir>
  python3 tools/blender/butterfly2json.py <out_dir>/butterfly.glb <out_dir>/trace.json src/weapons/models/butterfly.json

Blender frame as in knife.py: +Y toward the tip, +Z up, X the thickness,
origin in the middle of the grip. Objects are named "<part>.<material>".
"""
import bpy, bmesh, math, sys, os, json
from mathutils.geometry import tessellate_polygon
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
T = json.load(open(args[0]))
out = args[1]
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return o

def slab(name, groups, x0, x1):
    """Outlines with holes ([[outer, hole...], ...] in YZ) extruded from x0 to x1."""
    v, f = [], []
    for loops in groups:
        flat = [p for lp in loops for p in lp]
        base = len(v)
        n = len(flat)
        v += [(x0, y, z) for y, z in flat] + [(x1, y, z) for y, z in flat]
        for a, b, c in tessellate_polygon([[Vector((y, z, 0)) for y, z in lp] for lp in loops]):
            f.append([base + a, base + c, base + b]); f.append([base + n + a, base + n + b, base + n + c])
        k = 0
        for lp in loops:
            m = len(lp)
            for i in range(m):
                j = (i + 1) % m
                f.append([base + k + i, base + k + j, base + n + k + j, base + n + k + i])
            k += m
    return mesh_obj(name, v, f)

def apply_all(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def bevel(o, w, seg=1, angle=35):
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle); m.use_clamp_overlap = True
    apply_all(o)

def pin(name, c, r, x0, x1):
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=r, depth=x1 - x0, location=((x0 + x1) / 2, c[0], c[1]), rotation=(0, math.pi / 2, 0))
    o = bpy.context.active_object; o.name = name
    bevel(o, r * 0.25, 1, 30)
    return o

objs = {}
# the blade: 3.4 mm thick, crisp chamfers all round; the etching a hair proud of each face
BH = 0.0017
objs['blade.body'] = o = slab('blade.body', T['blade']['body'], -BH, BH); bevel(o, 0.0011)
for mat in ('edge', 'etch'):
    if T['blade'].get(mat):
        objs[f'blade.{mat}'] = slab(f'blade.{mat}', T['blade'][mat], -BH - 0.00012, BH + 0.00012)

# the handles: channels either side of the tang
HW = 0.0055  # handle thickness
for part, side in (('a', 1), ('b', -1)):
    x0, x1 = sorted((side * 0.0019, side * (0.0019 + HW)))
    objs[f'{part}.body'] = o = slab(f'{part}.body', T[part]['body'], x0, x1); bevel(o, 0.0008)
    if T[part].get('wrap'):  # a's leather cushion stands proud
        objs[f'{part}.wrap'] = o = slab(f'{part}.wrap', T[part]['wrap'], x0 - 0.0007, x1 + 0.0007); bevel(o, 0.0005, 2)
    for mat, lift in (('head', 0.0003), ('rail', 0.0003), ('inlay', 0.00015)):
        if T[part].get(mat):
            objs[f'{part}.{mat}'] = o = slab(f'{part}.{mat}', T[part][mat], x0 - lift, x1 + lift)
            if mat != 'inlay': bevel(o, 0.0002)
    # the pivot pin runs through both handles and the tang
    objs[f'{part}.pin'] = pin(f'{part}.pin', T['pins'][part], T['pin_r'], -0.0019 - HW - 0.0005, 0.0019 + HW + 0.0005)

bpy.ops.object.select_all(action='DESELECT')
for o in objs.values():
    o.select_set(True)
    for p in o.data.polygons: p.use_smooth = False
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'butterfly.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False)
for k, o in objs.items():
    print(k, len(o.data.polygons), 'faces')
