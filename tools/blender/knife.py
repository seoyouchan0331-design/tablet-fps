"""
The combat knife, modelled in Blender from code (an original design: a
clip-point tactical blade with a saw-toothed spine, a short crossguard with a
finger hole, a polymer grip with triangular cut-outs and a lanyard loop).
  blender -b -P tools/blender/knife.py -- <out_dir>
  python3 tools/blender/knife2json.py <out_dir>/knife.glb src/weapons/models/knife.json

Units are metres. Blender frame: +Y toward the tip, +Z up (the spine), X the
blade's thickness. The glTF export turns that into the game's weapon frame:
-Z toward the tip, +Y up, origin in the middle of the grip (where the palm is).
One object per material: blade, edge, guard, grip, metal.
"""
import bpy, bmesh, math, sys, os

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

# ------------------------------------------------------------------ helpers --
def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o

def apply_all(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = op
    m.object = cutter
    m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)

def box(name, sx, sy, sz, x=0, y=0, z=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    o = bpy.context.object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    return o

def prism(name, pts, depth, x=0):
    """A flat polygon in the YZ plane, extruded along X (centred on x)."""
    n = len(pts)
    v = [(x - depth / 2, y, z) for y, z in pts] + [(x + depth / 2, y, z) for y, z in pts]
    f = [list(range(n))[::-1], list(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        f.append([i, j, n + j, n + i])
    o = mesh_obj(name, v, f)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()
    return o

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data); bm.free()
    return o

# ------------------------------------------------------------------- blade --
# Stations along the blade (y), each with the spine height, where the flat
# grind starts, and the cutting edge. A clip point: the spine drops in a
# shallow concave curve over the last third; the belly sweeps up to meet it.
Y0, Y1 = 0.062, 0.236          # ricasso .. tip
T = 0.0024                     # half thickness of the flat
SAW = (0.078, 0.140, 7, 0.0042)  # spine saw: from, to, teeth, depth

def spine(y):
    u = (y - Y0) / (Y1 - Y0)
    if u < 0.62:
        return 0.0165
    c = (u - 0.62) / 0.38            # clip: 0..1 down to the tip
    return 0.0165 - 0.0150 * (c ** 1.35) - 0.0022 * math.sin(math.pi * c)

def edge(y):
    u = (y - Y0) / (Y1 - Y0)
    if u < 0.55:
        return -0.0185 + 0.0010 * u
    c = (u - 0.55) / 0.45            # the belly rises to the point
    return -0.0180 + 0.0193 * (c ** 1.8)

def saw(y):
    a, b, n, d = SAW
    if y < a or y > b:
        return 0.0
    ph = ((y - a) / (b - a)) * n % 1.0
    return -d * ph                   # sawtooth: steep face toward the grip

ys = []
N = 64
for i in range(N + 1):
    ys.append(Y0 + (Y1 - Y0) * i / N)
# extra stations right at each saw tooth's drop, so the teeth stay sharp
a, b, n, d = SAW
for k in range(1, n + 1):
    yk = a + (b - a) * k / n
    ys += [yk - 1e-4, yk + 1e-4]
ys = sorted(set(round(y, 6) for y in ys))

body_v, body_f, edge_v, edge_f = [], [], [], []
for i, y in enumerate(ys):
    zs = spine(y) + saw(y)
    ze = edge(y)
    zg = min(zs - 0.002, ze + 0.0105)   # top of the bevel
    tip = i == len(ys) - 1
    t = 0.0 if tip else T * (1 - 0.6 * max(0.0, (y - (Y1 - 0.03)) / 0.03))
    # body ring: left-grind, left-spine, right-spine, right-grind
    body_v += [(-t, y, zg), (-t * 0.8, y, zs), (t * 0.8, y, zs), (t, y, zg)]
    # edge ring: left-grind, apex, right-grind
    edge_v += [(-t, y, zg), (0.0, y, ze), (t, y, zg)]
for i in range(len(ys) - 1):
    a0, b0 = 4 * i, 4 * (i + 1)
    body_f += [[a0, b0, b0 + 1, a0 + 1], [a0 + 1, b0 + 1, b0 + 2, a0 + 2], [a0 + 2, b0 + 2, b0 + 3, a0 + 3]]
    e0, f0 = 3 * i, 3 * (i + 1)
    edge_f += [[e0, e0 + 1, f0 + 1, f0], [e0 + 1, e0 + 2, f0 + 2, f0 + 1]]
# ricasso cap
body_f.append([0, 1, 2, 3][::-1])
edge_f.append([0, 1, 2][::-1])
blade = mesh_obj('blade', body_v, body_f)
edge_o = mesh_obj('edge', edge_v, edge_f)
for o in (blade, edge_o):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()

# a fuller (shallow groove) on each side of the flat, as a darker inset strip
fuller = []
for s in (-1, 1):
    pts = [(0.070, 0.0060), (0.150, 0.0060), (0.165, 0.0030), (0.150, 0.0005), (0.070, 0.0005)]
    f = prism('fuller', pts, 0.0006, x=s * (T + 0.0002))
    fuller.append(f)

# ricasso / tang block where the blade enters the guard
ricasso = prism('ricasso', [(0.040, 0.0165), (0.062, 0.0165), (0.062, -0.0185), (0.040, -0.0185)], 2 * T + 0.0004)
# an oblong slot through the ricasso (a lanyard / wire-cutter slot)
slot = [(0.046, -0.006), (0.058, -0.006), (0.060, -0.009), (0.058, -0.012), (0.046, -0.012), (0.044, -0.009)]
boolean(ricasso, prism('slotcut', slot, 0.03))

# ------------------------------------------------------------------- guard --
# A short crossguard, swept slightly forward below the grip, with a finger hole
# just under the blade (like the reference's), and a small quillon on top.
# the top quillon is a thin finger swept toward the blade
gpts = [(0.030, 0.016), (0.034, 0.018), (0.050, 0.034), (0.054, 0.032), (0.040, 0.016),
        (0.040, -0.022), (0.044, -0.030), (0.040, -0.034), (0.030, -0.030)]
guard = prism('guard', gpts, 0.014)
mod = guard.modifiers.new('bv', 'BEVEL'); mod.width = 0.0012; mod.segments = 1; mod.limit_method = 'ANGLE'
apply_all(guard)

# -------------------------------------------------------------------- grip --
# Side profile: a gentle hourglass with a finger swell, flaring into a pommel.
grip_pts = [(0.031, 0.016), (0.000, 0.014), (-0.030, 0.015), (-0.060, 0.016), (-0.082, 0.018),
            (-0.090, 0.012), (-0.090, -0.016), (-0.080, -0.022), (-0.060, -0.019), (-0.040, -0.016),
            (-0.022, -0.020), (-0.008, -0.016), (0.010, -0.019), (0.031, -0.021)]
grip = prism('grip', grip_pts, 0.024)
mod = grip.modifiers.new('bv', 'BEVEL'); mod.width = 0.0035; mod.segments = 2; mod.limit_method = 'ANGLE'
apply_all(grip)
# triangular cut-outs through the grip (they read as the grip's texture)
tris = [((0.004, 0.007), (0.020, 0.007), (0.012, -0.008)),
        ((-0.016, -0.008), (0.000, -0.008), (-0.008, 0.007)),
        ((-0.036, 0.007), (-0.020, 0.007), (-0.028, -0.008)),
        ((-0.056, -0.008), (-0.040, -0.008), (-0.048, 0.007))]
for t3 in tris:
    boolean(grip, prism('cut', list(t3), 0.06))
# metal liner in the cut-outs, so they show a dark core rather than a hole
liner = prism('liner', [(0.028, 0.010), (-0.080, 0.010), (-0.080, -0.012), (0.028, -0.012)], 0.010)

# ------------------------------------------------------------ metal bits --
pommel = prism('pommel', [(-0.088, 0.016), (-0.100, 0.012), (-0.104, 0.000), (-0.100, -0.014), (-0.088, -0.018)], 0.020)
mod = pommel.modifiers.new('bv', 'BEVEL'); mod.width = 0.002; mod.segments = 1; mod.limit_method = 'ANGLE'
apply_all(pommel)
bpy.ops.mesh.primitive_torus_add(major_radius=0.0085, minor_radius=0.0018, major_segments=14, minor_segments=6,
                                 location=(0, -0.108, -0.002), rotation=(0, math.pi / 2, 0))
loop = bpy.context.object
apply_all(loop)
pins = []
for y in (0.024, -0.072):
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.0028, depth=0.027, location=(0, y, 0.004), rotation=(0, math.pi / 2, 0))
    pins.append(bpy.context.object)
    apply_all(pins[-1])

for o in fuller + [ricasso, liner]:
    apply_all(o)

# ---------------------------------------------------------------- export --
# Origin: the palm sits a little behind the guard, mid-grip.
objs = {
    'blade': join([blade, ricasso], 'blade'),
    'edge': edge_o,
    'guard': join([guard, pommel, loop] + pins, 'guard'),
    'grip': grip,
    'dark': join(fuller + [liner], 'dark'),
}
for o in objs.values():
    o.location.y += 0.030
    apply_all(o)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'knife.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False)
for k, o in objs.items():
    print(k, len(o.data.polygons), 'faces')
print('knife exported to', out)
