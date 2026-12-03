"""
The karambit, modelled in Blender from the outlines that karambit_trace.py
takes from the user's side view (tools/blender/karambit_trace.json): a hooked
blade with a hollow inner edge, a chunky machined handle with a dark inset
panel, a closed finger ring, and cyan inlays.
  blender -b -P tools/blender/karambit.py -- <trace.json> <out_dir>
  python3 tools/blender/knife2json.py <out_dir>/karambit.glb src/weapons/models/karambit.json

Blender frame as in knife.py: +Y toward the tip, +Z up, X the thickness,
origin in the middle of the grip. Parts (one object per material):
blade, edge, guard (bolster), grip (the frame and ring), dark (the inset
panel), glow (the inlays).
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

def apply_all(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = op; m.object = cutter; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)

def slab(name, pts, half):
    """A polygon in the YZ plane, given a half thickness per point (or one for all)."""
    n = len(pts)
    hs = half if isinstance(half, list) else [half] * n
    tris = tessellate_polygon([[Vector((y, z, 0)) for y, z in pts]])
    v = [(-hs[i], y, z) for i, (y, z) in enumerate(pts)] + [(hs[i], y, z) for i, (y, z) in enumerate(pts)]
    f = [[a, b, c] for a, b, c in tris] + [[n + a, n + c, n + b] for a, b, c in tris]
    for i in range(n):
        j = (i + 1) % n
        if hs[i] < 1e-6 and hs[j] < 1e-6:
            continue  # a knife edge: the two faces meet
        f.append([i, j, n + j, n + i])
    return mesh_obj(name, v, f)

def bevel(o, w, seg=1):
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(35)
    apply_all(o)

def inside(p, poly):
    y, z = p; c = False
    for i in range(len(poly)):
        (y1, z1), (y2, z2) = poly[i - 1], poly[i]
        if (z1 > z) != (z2 > z) and y < y1 + (z - z1) * (y2 - y1) / (z2 - z1):
            c = not c
    return c

# ------------------------------------------------------------------- blade --
B = [tuple(p) for p in T['blade']]
E = T['edge']
n = len(B)
# the sharpened edge: the longest run of edge points round the outline
best, run, start = (0, 0), 0, 0
for k in range(2 * n):
    if E[k % n]:
        if run == 0: start = k
        run += 1
        if run > best[0] and run <= n: best = (run, start)
    else:
        run = 0
L, S0 = best
idx = [(S0 + k) % n for k in range(L)]
y_guard = max(p[0] for p in B[:]) * 0 + min(p[0] for p in B)  # the guard end (lowest y)
y_tip = max(p[0] for p in B)
def half(y):  # the flat's half thickness: 3.6 mm at the guard, 1.1 mm at the tip
    u = (y - y_guard) / (y_tip - y_guard)
    return 0.0036 + (0.0011 - 0.0036) * u
# the grind line: the edge pushed in 4.5 mm (less toward both ends)
lens = [0.0]
for a, b in zip(idx, idx[1:]):
    lens.append(lens[-1] + math.dist(B[a], B[b]))
grind = []
for k, i in enumerate(idx):
    p0, p2 = Vector(B[idx[max(0, k - 1)]]), Vector(B[idx[min(L - 1, k + 1)]])
    t = (p2 - p0).normalized()
    nrm = Vector((-t.y, t.x))
    if not inside(tuple(Vector(B[i]) + nrm * 0.0005), B): nrm = -nrm
    ramp = min(1.0, lens[k] / 0.012, (lens[-1] - lens[k]) / 0.006)
    grind.append(tuple(Vector(B[i]) + nrm * 0.0045 * ramp))
# body: the outline with the edge run swapped for the grind line
body = [B[(S0 + L - 1 + k) % n] for k in range(n - L + 2)]  # last edge pt .. round the spine .. first edge pt
body = body[1:-1]
body = [grind[-1]] + body + [grind[0]] + grind[1:-1]
blade = slab('blade', body, [half(p[0]) * (0.8 if p not in grind else 1.0) for p in body])
# edge: quads from the grind line (full thickness) to the edge (zero)
ev, ef = [], []
for k, i in enumerate(idx):
    h = half(B[i][0]) * min(1.0, lens[k] / 0.012 + 0.15)
    gy, gz = grind[k]
    ev += [(-h, gy, gz), (0.0, B[i][0], B[i][1]), (h, gy, gz)]
for k in range(L - 1):
    a, b = 3 * k, 3 * (k + 1)
    ef += [[a, a + 1, b + 1, b], [a + 1, a + 2, b + 2, b + 1]]
edge = mesh_obj('edge', ev, ef)

# ------------------------------------------------------------ the handle --
HF = 0.0085  # half the frame's thickness (17 mm)
grip = slab('grip', [tuple(p) for p in T['frame']], HF)
hole = [tuple(p) for p in T['hole']]
hc = Vector((sum(p[0] for p in hole) / len(hole), sum(p[1] for p in hole) / len(hole)))
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=math.dist(hole[0], hc), depth=0.06,
                                    location=(0, hc.x, hc.y), rotation=(0, math.pi / 2, 0))
boolean(grip, bpy.context.object)
bevel(grip, 0.0028, 2)
panel = slab('dark', [tuple(p) for p in T['wrap']], HF + 0.0006)
bevel(panel, 0.0012, 1)
guard = slab('guard', [tuple(p) for p in T['bolster']], HF + 0.0004)
bevel(guard, 0.0015, 1)

# ---------------------------------------------------------------- inlays --
glows = []
for g in T['glow']:
    pts = [tuple(p) for p in g['pts']]
    if g['on'] == 'blade':
        h = half(sum(p[0] for p in pts) / len(pts)) * 0.8 + 0.00025
    else:
        h = HF + 0.00035
    glows.append(slab('glow', pts, h))
bpy.ops.object.select_all(action='DESELECT')
for o in glows: o.select_set(True)
bpy.context.view_layer.objects.active = glows[0]
bpy.ops.object.join()
glow = bpy.context.object
glow.name = 'glow'

objs = {'blade': blade, 'edge': edge, 'guard': guard, 'grip': grip, 'dark': panel, 'glow': glow}
for k, o in objs.items():
    o.name = k
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'karambit.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False)
for k, o in objs.items():
    print(k, len(o.data.polygons), 'faces')
