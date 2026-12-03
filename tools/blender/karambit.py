"""
The karambit, modelled in Blender from what karambit_trace.py reads off the
side view (tools/blender/ref/karambit_side.png): a hooked blade with needle
hooks, a hollow inner edge and its cyan inlays set in channels; an arrowhead
guard with a triangular window over the bolster; a silver plate behind it; a
gunmetal frame with crisp 45° chamfers, a 2 mm pocket for the leather, and an
open claw ring with a stepped inner band. The metal is hard-edged (flat faces:
drawn flat-shaded); the leather (karambit_leather.py) is soft (drawn smooth).
  python3 -I tools/blender/karambit_trace.py tools/blender/ref/karambit_side.png <out_dir>/trace.json
  blender -b -P tools/blender/karambit.py -- <out_dir>/trace.json <out_dir>
  python3 tools/blender/knife2json.py <out_dir>/karambit.glb src/weapons/models/karambit.json
  python3 -I tools/blender/karambit_leather.py <out_dir>/trace.json src/weapons/models/karambit.json

Blender frame as in knife.py: +Y toward the tip, +Z up, X the thickness,
origin in the middle of the grip. Parts (one object per material): blade,
edge (the grind), guard, plate, grip (frame and ring), glow; `dark` (the
leather) is added by karambit_leather.py.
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

def boolean(target, cutter, op='DIFFERENCE', solver='EXACT'):
    """EXACT, unless it wipes the mesh out (it can on clamped bevels): then FAST."""
    if solver == 'EXACT':
        keep = target.data.copy()
        n0 = len(target.data.polygons)
        m = target.modifiers.new('b', 'BOOLEAN')
        m.operation = op; m.object = cutter; m.solver = 'EXACT'
        bpy.context.view_layer.objects.active = target
        bpy.ops.object.modifier_apply(modifier='b')
        if len(target.data.polygons) >= n0 * 0.5:
            bpy.data.objects.remove(cutter)
            bpy.data.meshes.remove(keep)
            return
        target.data = keep
        print('  EXACT failed on', target.name, '- FAST')
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = op; m.object = cutter; m.solver = 'FAST'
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

def bevel(o, w, seg=1, angle=35, clamp=True):
    """One flat chamfer (seg 1) on every edge sharper than `angle`; it clamps
    where the shape is thin (needle tips), so it never folds over itself."""
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle); m.use_clamp_overlap = clamp
    apply_all(o)

def chamfer(o, steps):
    """Raise the two big flat faces in steps of (inset, lift): each step
    insets the face and lifts it, so the sides get a crisp chamfer."""
    for side in (1, -1):
        for inset, lift in steps:
            bm = bmesh.new(); bm.from_mesh(o.data)
            fs = [f for f in bm.faces if f.normal.x * side > 0.7]
            bmesh.ops.inset_region(bm, faces=fs, thickness=inset, depth=lift, use_even_offset=False, use_boundary=True)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(o.data); bm.free()

def edge_dist(p, poly):
    best = 9.0
    for i in range(len(poly)):
        a, b = Vector(poly[i - 1]), Vector(poly[i])
        ab = b - a
        t = max(0.0, min(1.0, (Vector(p) - a).dot(ab) / (ab.length_squared or 1e-12)))
        best = min(best, (Vector(p) - (a + ab * t)).length)
    return best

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
    grind.append(tuple(Vector(B[i]) + nrm * 0.0060 * ramp))
# body: the outline with the edge run swapped for the grind line
body = [B[(S0 + L - 1 + k) % n] for k in range(n - L + 2)]  # last edge pt .. round the spine .. first edge pt
body = body[1:-1]
body = [grind[-1]] + body + [grind[0]] + grind[1:-1]
blade = slab('blade', body, [half(p[0]) for p in body])  # half() is linear in y: the flats stay planar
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
bevel(blade, 0.0009, 1)  # a crisp chamfer round the spine and the hooks

# ------------------------------------------------------------ the handle --
FR = [tuple(p) for p in T['frame']]
HF = 0.0085  # half the frame's thickness at its flat top (17 mm)
def chamfered_obj(name, g):
    """karambit_trace.py's chamfered slab (crisp 45° sides, a flat top, a
    ridge where it is thin): both faces from its triangles, walls round it."""
    n = len(g['pts'])
    v = [(p[2], p[0], p[1]) for p in g['pts']] + [(-p[2], p[0], p[1]) for p in g['pts']]
    f = [list(t) for t in g['tris']] + [[n + t[0], n + t[2], n + t[1]] for t in g['tris']]
    for lp in g['loops']:
        for i in range(len(lp)):
            a, b = lp[i], lp[(i + 1) % len(lp)]
            f.append([a, b, n + b, n + a])
    return mesh_obj(name, v, f)

grip = chamfered_obj('grip', T['grip_mesh'])  # 45° sides up to a flat top

def pocket(target, pts, top, depth, out=0.03):
    """Cut `pts` into both flat faces of `target`, from `top` down `depth`."""
    for side in (1, -1):
        cut = slab('cut', pts, out / 2)
        for v in cut.data.vertices:
            v.co.x += side * (top - depth + out / 2)
        boolean(target, cut)

# the ring's inner band: a step 1 mm down round the hole
rc, rr = Vector(T['ring']['c']), T['ring']['r']
band = [tuple(rc + Vector((math.cos(a), math.sin(a))) * (rr + 0.0024)) for a in [i * math.tau / 40 for i in range(40)]]
pocket(grip, band, HF, 0.0010)
# the leather's pocket: 2 mm deep; the rim's edge broken by the bevel below
POCKET = HF - 0.0020
pocket(grip, [tuple(p) for p in T['wrap']], HF, 0.0020)
bevel(grip, 0.0006, 1, 60)  # break the pockets' square rims

# the raised silver plate behind the guard
plate = slab('plate', [tuple(p) for p in T['plate']], HF + 0.0012)
bevel(plate, 0.0015)
# the guard: the bolster plate, and the arrowhead over it (the thickest part)
gbody = slab('guard', [tuple(p) for p in T['guard_body']], HF + 0.0004)
bevel(gbody, 0.0012)
gtop = slab('guard', [tuple(p) for p in T['guard_top']], HF + 0.0014)
bevel(gtop, 0.0018)
pocket(gtop, [tuple(p) for p in T['window']], HF + 0.0014, 0.0012)

# ---------------------------------------------------------------- inlays --
# each sits in a channel cut 0.9 mm into the surface, a little below its lip
glows = []
for g in T['glow']:
    pts = [tuple(p) for p in g['pts']]
    if g['on'] == 'blade':
        top = half(sum(p[0] for p in pts) / len(pts))
        pocket(blade, pts, top, 0.0009)
    else:
        top = min(HF, HF - 0.0028 + min(edge_dist(p, FR) for p in pts))
        pocket(grip, pts, top, 0.0009)
    glows.append(slab('glow', pts, top - 0.0004))
bpy.ops.object.select_all(action='DESELECT')
for o in glows: o.select_set(True)
bpy.context.view_layer.objects.active = glows[0]
bpy.ops.object.join()
glow = bpy.context.object

def join_as(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    return bpy.context.object

guard = join_as([gbody, gtop], 'guard')
objs = {'blade': blade, 'edge': edge, 'guard': guard, 'grip': grip, 'plate': plate, 'glow': glow}
for k, o in objs.items():
    o.name = k
    o.data.name = k
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'karambit.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='NONE', export_texcoords=False)
for k, o in objs.items():
    print(k, len(o.data.polygons), 'faces')
