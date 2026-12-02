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
# Side profile after the reference photo: a wide, straight-backed blade; square
# saw notches along the first half of the spine; then a long straight clip
# that runs down to a low point; the edge straight, rising only near the tip.
# Built as stations along the blade (y): spine height, top of the edge bevel,
# and the edge.
Y0, Y1 = 0.050, 0.216          # guard face .. tip
H = 0.0172                     # half the blade's height
T = 0.0025                     # half thickness of the flat
CLIP = 0.56                    # where the clip starts (fraction of the length)
TIPZ = -0.0105                 # the point sits low, near the edge
SAW = (0.064, 0.130, 6, 0.0042)  # spine saw: from, to, teeth, depth

def spine(y):
    u = (y - Y0) / (Y1 - Y0)
    if u < CLIP:
        return H
    c = (u - CLIP) / (1 - CLIP)
    return H + (TIPZ - H) * c        # a straight clip

def edge(y):
    u = (y - Y0) / (Y1 - Y0)
    if u < 0.72:
        return -H
    c = (u - 0.72) / 0.28
    return -H + (TIPZ + H) * (c ** 2.2)

def saw(y):
    a, b, n, d = SAW
    if y < a or y > b:
        return 0.0
    ph = ((y - a) / (b - a)) * n % 1.0
    # a square notch with sloped walls: top, wall down, floor, wall up
    if ph < 0.42: return 0.0
    if ph < 0.52: return -d * (ph - 0.42) / 0.10
    if ph < 0.88: return -d
    return -d * (1 - (ph - 0.88) / 0.12)

ys = [Y0 + (Y1 - Y0) * i / 120 for i in range(121)]
a, b, n, d = SAW
for k in range(n):
    for ph in (0.0, 0.42, 0.52, 0.88, 1.0):
        ys.append(a + (b - a) * (k + ph) / n)
ys.append(Y0 + (Y1 - Y0) * CLIP)
ys = sorted(set(round(y, 6) for y in ys if Y0 <= y <= Y1))

body_v, body_f, edge_v, edge_f = [], [], [], []
for i, y in enumerate(ys):
    zs = spine(y) + saw(y)
    ze = edge(y)
    zg = min(zs - 0.0015, ze + 0.0125)   # top of the edge bevel
    tip = i == len(ys) - 1
    t = 0.0 if tip else T * (1 - 0.7 * max(0.0, (y - (Y1 - 0.035)) / 0.035))
    body_v += [(-t, y, zg), (-t * 0.85, y, zs), (t * 0.85, y, zs), (t, y, zg)]
    edge_v += [(-t, y, zg), (0.0, y, ze), (t, y, zg)]
for i in range(len(ys) - 1):
    a0, b0 = 4 * i, 4 * (i + 1)
    body_f += [[a0, b0, b0 + 1, a0 + 1], [a0 + 1, b0 + 1, b0 + 2, a0 + 2], [a0 + 2, b0 + 2, b0 + 3, a0 + 3]]
    e0, f0 = 3 * i, 3 * (i + 1)
    edge_f += [[e0, e0 + 1, f0 + 1, f0], [e0 + 1, e0 + 2, f0 + 2, f0 + 1]]
body_f.append([0, 1, 2, 3][::-1])
edge_f.append([0, 1, 2][::-1])
blade = mesh_obj('blade', body_v, body_f)
edge_o = mesh_obj('edge', edge_v, edge_f)
for o in (blade, edge_o):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()

# ------------------------------------------------------------------- guard --
# A thin crossguard plate: the top quillon a narrow finger swept toward the
# point; below the edge it carries on, a little forward, with an oblong slot.
gpts = [(0.044, 0.019), (0.047, 0.019), (0.059, 0.037), (0.063, 0.035), (0.051, 0.0175),
        (0.051, -0.0175), (0.057, -0.040), (0.054, -0.047), (0.047, -0.046), (0.043, -0.032), (0.044, -0.0175)]
guard = prism('guard', gpts, 0.0105)
slot = [(0.0485, -0.0245), (0.0515, -0.0245), (0.0535, -0.0310), (0.0525, -0.0385), (0.0495, -0.0385), (0.0475, -0.0310)]
boolean(guard, prism('slotcut', slot, 0.05))
mod = guard.modifiers.new('bv', 'BEVEL'); mod.width = 0.0008; mod.segments = 1; mod.limit_method = 'ANGLE'
apply_all(guard)

# -------------------------------------------------------------------- grip --
# Straight slab, the butt cut at a slant; four triangles cut right through it
# in an alternating truss pattern; a rivet by the guard; a lanyard hole.
grip_pts = [(0.044, 0.0150), (-0.079, 0.0150), (-0.083, 0.0110), (-0.074, -0.0165), (0.044, -0.0165)]
grip = prism('grip', grip_pts, 0.0200)
mod = grip.modifiers.new('bv', 'BEVEL'); mod.width = 0.0022; mod.segments = 2; mod.limit_method = 'ANGLE'
apply_all(grip)
W, TH = 0.0090, 0.0095            # half width, half height of a triangle
for i, c in enumerate((0.0245, 0.0105, -0.0035, -0.0175)):
    down = i % 2 == 0
    zc = -0.0008
    tri = [(c - W, zc + TH), (c + W, zc + TH), (c, zc - TH)] if down else [(c - W, zc - TH), (c + W, zc - TH), (c, zc + TH)]
    boolean(grip, prism('cut', tri, 0.06))
bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.0036, depth=0.06, location=(0, -0.064, 0.0045), rotation=(0, math.pi / 2, 0))
boolean(grip, bpy.context.object)  # lanyard hole

# ------------------------------------------------------------ metal bits --
pins = []
bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.0034, depth=0.0215, location=(0, 0.036, -0.0005), rotation=(0, math.pi / 2, 0))
pins.append(bpy.context.object)
apply_all(pins[-1])
# the lanyard: a cord loop through the hole, and its two tails hanging back
bpy.ops.mesh.primitive_torus_add(major_radius=0.0125, minor_radius=0.0014, major_segments=16, minor_segments=6,
                                 location=(0, -0.064, -0.008), rotation=(math.pi / 2, 0, 0))
cord = [bpy.context.object]
apply_all(cord[0])
for dx, ang in ((-0.003, 0.5), (0.003, 0.62)):
    L = 0.03
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.0013, depth=L,
                                        location=(dx, -0.064 - math.sin(ang) * L / 2, -0.0205 - math.cos(ang) * L / 2),
                                        rotation=(-ang, 0, 0))
    cord.append(bpy.context.object)
    apply_all(cord[-1])

# ---------------------------------------------------------------- export --
# Origin: the palm sits a little behind the guard, mid-grip.
objs = {
    'blade': blade,
    'edge': edge_o,
    'guard': join([guard] + pins, 'guard'),
    'grip': grip,
    'dark': join(cord, 'dark'),
}
for o in objs.values():
    o.location.y += 0.018
    apply_all(o)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'knife.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False)
for k, o in objs.items():
    print(k, len(o.data.polygons), 'faces')
print('knife exported to', out)
