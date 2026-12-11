"""
GILDED EDGE kunai, built from the outlines traced by hand off its design
(tools/blender/ref/gilded_knife_design.jpg, the side view; the edge-on view
under it gave the thicknesses):
  python3 -I tools/blender/gilded_knife_overlay.py tools/blender/gilded_knife_trace.json tools/blender/ref/gilded_knife_design.jpg /tmp/ov.png   # check the trace
  blender -b -P tools/blender/gilded_knife.py -- tools/blender/gilded_knife_trace.json <out_dir>
  python3 tools/blender/knife2json.py <out_dir>/gilded_knife.glb src/weapons/models/skins/knife-gilded.json

A faceted gold blade (three facets a side meeting on a ridge), a black body
with a raised plate and a lower panel, gold flanges at the blade's root, a
gold two-piece pommel with a grey steel inset, and the finger ring: a real
hole (8.3 mm radius, a finger fits) walled in gold, a glowing band round it
and a raised black hub.

Blender frame: +Y toward the tip, +Z up, X the thickness; the glTF export
turns it into the knife frame (-Z to the tip, +Y up). The origin is the
ring's centre: the knife spins on the finger through it. One object per
material: gold, grip (black), steel, glow.
"""
import bpy, bmesh, json, math, sys, os
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
T = json.load(open(args[0]))
out = args[1] if len(args) > 1 else '.'
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

tip, pom = T['image']['tip'], T['image']['pommel']
S = T['length_m'] / math.dist(tip, pom)  # m per traced px
MM = 0.001
RC = T['ring']['c']

def P(q):
    """Traced px (X from the tip, Y up) -> Blender (Y, Z), the ring at 0."""
    return ((RC[0] - q[0]) * S, (q[1] - RC[1]) * S)

def area(pts):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) / 2

def new_obj(bm, name):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o

PARTS = {k: [] for k in ('gold', 'grip', 'steel', 'glow')}

# ---- the blade: facets sharing vertices, each vertex at its own thickness ----
def roof(regions):
    bm = bmesh.new()
    top, bot, h = {}, {}, {}
    for r in regions:
        for X, Y, hh in r['pts']:
            k = (X, Y)
            if k in h:
                assert abs(h[k] - hh) < 1e-6, f'{k}: {h[k]} vs {hh}'
                continue
            h[k] = hh
            y, z = P(k)
            top[k] = bm.verts.new((hh * MM, y, z))
            bot[k] = bm.verts.new((-hh * MM, y, z))
    edges = {}
    for r in regions:
        ks = [(X, Y) for X, Y, _ in r['pts']]
        if area([P(k) for k in ks]) < 0:
            ks.reverse()
        bm.faces.new([top[k] for k in ks])
        bm.faces.new([bot[k] for k in reversed(ks)])
        for a, b in zip(ks, ks[1:] + ks[:1]):
            edges.setdefault(frozenset((a, b)), []).append((a, b))
    for uses in edges.values():
        if len(uses) == 1:  # an outer edge: a wall across the thickness
            a, b = uses[0]
            bm.faces.new((top[b], top[a], bot[a], bot[b]))
    return new_obj(bm, 'blade')

# ---- flat pieces with a chamfer: the outline at +-h, the top inset to +-top ----
def inner(pts, d):
    """The outline offset inward by d (miters clamped at sharp corners)."""
    n = len(pts)
    c = Vector((sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n))
    res = []
    for i in range(n):
        a, b, cc = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        e1, e2 = (b - a).normalized(), (cc - b).normalized()
        n1, n2 = Vector((-e1.y, e1.x)), Vector((-e2.y, e2.x))  # inward (CCW)
        m = n1 + n2
        if m.length < 1e-6:
            m = n1
        m.normalize()
        L = d / max(m.dot(n1), 0.2)
        L = min(L, d * 2.2, 0.42 * (c - b).length)
        res.append(tuple(b + m * L))
    return res

def chamfer_slab(pts, h, top, inset, name):
    o = [P(q) for q in pts]
    if area(o) < 0:
        o.reverse()
    n = inner(o, inset * S)
    bm = bmesh.new()
    to = [bm.verts.new((h * MM, y, z)) for y, z in o]
    bo = [bm.verts.new((-h * MM, y, z)) for y, z in o]
    ti = [bm.verts.new((top * MM, y, z)) for y, z in n]
    bi = [bm.verts.new((-top * MM, y, z)) for y, z in n]
    N = len(o)
    bm.faces.new(ti)
    bm.faces.new(bi[::-1])
    for i in range(N):
        j = (i + 1) % N
        bm.faces.new((to[i], to[j], ti[j], ti[i]))
        bm.faces.new((bo[j], bo[i], bi[i], bi[j]))
        bm.faces.new((to[j], to[i], bo[i], bo[j]))
    return new_obj(bm, name)

# ---- the ring: turned surfaces about the axis through its centre (along X) ----
SEG = 40
def revolve(profile, name):
    """profile: (r px, x mm) in order round the solid's outside."""
    bm = bmesh.new()
    rings = []
    for r, x in profile:
        rings.append([bm.verts.new((x * MM, math.cos(a) * r * S, math.sin(a) * r * S))
                      for a in (2 * math.pi * k / SEG for k in range(SEG))])
    for (r0, x0), (r1, x1), A, B in zip(profile, profile[1:], rings, rings[1:]):
        hr, hx = x1 - x0, -(r1 - r0)  # the outside, in the (r, x) plane
        for k in range(SEG):
            f = bm.faces.new((A[k], A[(k + 1) % SEG], B[(k + 1) % SEG], B[k]))
            f.normal_update()
            a = 2 * math.pi * (k + 0.5) / SEG
            hint = Vector((hx, math.cos(a) * hr, math.sin(a) * hr))
            if f.normal.dot(hint) < 0:
                f.normal_flip()
    me = bpy.data.meshes.new(name)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o

def both(side):
    """A +x profile (outer -> inner) and its mirror (inner -> outer) on -x."""
    return side, [(r, -x) for r, x in reversed(side)]

R = T['ring']
HUB, BAND = 7.0, 6.4  # mm from the middle: the hub's top, the glowing band
hub = [(R['hub'], 2.9), (R['hub'] - 2, 6.0), (R['glow'] + 3, HUB), (R['glow'], HUB), (R['glow'], BAND)]
for side in both(hub):
    PARTS['grip'].append(revolve(side, 'hub'))
for side in both([(R['glow'], BAND), (R['lip'], BAND)]):
    PARTS['glow'].append(revolve(side, 'band'))
# the gold lip and the hole's wall, through to the other side
lip = [(R['lip'], BAND), (R['hole'] + 2, BAND + 0.3), (R['hole'], BAND - 0.4)]
PARTS['gold'].append(revolve(lip + [(r, -x) for r, x in reversed(lip)], 'lip'))

# ---- the pieces ----
PARTS['gold'].append(roof(T['blade']))
tg = T['tang']
PARTS['grip'].append(chamfer_slab(tg['pts'], tg['h'], tg['h'] + 0.2, 3, 'tang'))
for key in ('body', 'upper_plate', 'lobe'):
    p = T[key]
    top = max(p['top'], 3.3) if key == 'lobe' else p['top']  # the lower panel stands just proud of the body
    PARTS['grip'].append(chamfer_slab(p['pts'], p['h'], top, p['inset'], key))
for p in T['gold']:
    PARTS['gold'].append(chamfer_slab(p['pts'], p['h'], p['top'], p['inset'], p['name']))
for p in T['steel']:
    PARTS['steel'].append(chamfer_slab(p['pts'], p['h'], p['top'], p['inset'], p['name']))

# the finger hole through the black body
bpy.ops.mesh.primitive_cylinder_add(vertices=SEG, radius=(R['hole'] + 0.4) * S, depth=0.04, rotation=(0, math.pi / 2, 0))
cutter = bpy.context.active_object
body = next(o for o in PARTS['grip'] if o.name.startswith('body'))
m = body.modifiers.new('hole', 'BOOLEAN')
m.operation = 'DIFFERENCE'
m.solver = 'EXACT'
m.object = cutter
bpy.context.view_layer.objects.active = body
bpy.ops.object.modifier_apply(modifier='hole')
bpy.data.objects.remove(cutter)

# ---- join per material, export ----
for name, objs in PARTS.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    j.data.name = name
    j.data.materials.append(bpy.data.materials.new(name))
    print(name, len(j.data.polygons), 'tris')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'gilded_knife.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=False, export_materials='NONE')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'gilded_knife.blend'))
print('done')
