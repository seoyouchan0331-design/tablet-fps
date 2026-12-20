"""
KAGEBLADE, modelled in Blender from code (an original design):
  - a curved blade with a ridge-line section (edge, flat, ridge, back), black
    steel, a wavy red temper line along the edge on both faces, a dark groove
    down the upper flat, and a proper pointed tip;
  - a copper collar at the base, a black lobed guard with four crescent moons
    cut through it and a red inlay ring, thin washers each side;
  - a long oval handle: red ray-skin under black cord wrapped in diamonds,
    small copper ornaments in the diamonds, a copper collar and pommel cap,
    and a red cord tassel off the pommel.

  blender -b -P tools/blender/katana.py -- <out_dir> [preview]
writes <out_dir>/katana.js (export default { part: {mat, positions, indices} }) in the game's
handle frame (y up the handle, the edge toward -z, the blade from GUARD_Y up),
the same frame as weapons/models/maul-model.js bladeBody; and with `preview`
a render <out_dir>/katana.png.
"""
import bpy, bmesh, math, sys, os, json
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['.']
out = args[0]
PREVIEW = 'preview' in args
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

GUARD_Y = 0.1
BLADE_LEN = 0.66

# Everything is built in GAME coordinates (x, y up the handle, z: edge at -z)
# and mapped to Blender (x, -z, y) so the render looks right; the export maps back.
def G(x, y, z):
    return (x, -z, y)

def mesh(name, verts, faces, part, out=None):
    """out(centre, normal) -> True when a face (game coords) faces the right
    way: the others are flipped. Three.js culls back faces, Blender's render
    does not, so a strip wound the wrong way vanishes only in the game."""
    if out:
        V = [Vector(v) for v in verts]
        for k, f in enumerate(faces):
            c = sum((V[i] for i in f), Vector()) / len(f)
            nrm = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
            if not out(c, nrm): faces[k] = f[::-1]
    me = bpy.data.meshes.new(name)
    me.from_pydata([G(*v) for v in verts], [], faces)
    me.validate()
    me.update()
    o = bpy.data.objects.new(name, me)
    o['part'] = part
    bpy.context.collection.objects.link(o)
    return o

def loft(name, rings, part, cap0=True, cap1=True):
    """rings: list of equal-length point loops (game coords) -> a closed tube"""
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    for j in range(len(rings) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            faces.append([a, b, b + n, a + n])
    if cap0: faces.append(list(range(n))[::-1])
    if cap1: faces.append([(len(rings) - 1) * n + i for i in range(n)])
    return mesh(name, verts, faces, part)

# ------------------------------------------------------------------ blade --
N = 44
def curve(u):            # the back sweeps toward +z up the blade
    return 0.045 * u * u
def width(u):
    return 0.034 - 0.010 * u      # a touch wider and thicker than life: it must read on a tablet
def thick(u):
    return 0.0092 - 0.0032 * u
KIS = 0.87               # the tip starts here

def section(u):
    """6 points round the blade at u (0 guard .. 1 tip), game coords"""
    y = GUARD_Y + 0.006 + u * BLADE_LEN
    c = curve(u)
    w, t = width(u), thick(u)
    back = -w / 2            # a (toward the edge = -z) of the back
    edge = w / 2
    if u > KIS:
        k = (u - KIS) / (1 - KIS)
        # the edge sweeps up to meet the back in a curve
        edge = back + (edge - back) * math.sqrt(max(0.0, 1 - k * k))
        t *= 1 - 0.7 * k
    hira = back + 0.38 * (edge - back) if u <= KIS else back + 0.38 * (edge - back)
    mune = back + 0.12 * (edge - back)
    z = lambda a: c - a
    return [
        (0, y, z(edge)),
        (t / 2, y, z(hira)),
        (t * 0.33, y, z(mune)),
        (0, y, z(back)),
        (-t * 0.33, y, z(mune)),
        (-t / 2, y, z(hira)),
    ]

rings = [section(i / N) for i in range(N + 1)]
# collapse the last ring to the point
tip = rings[-1][3]
rings[-1] = [tip] * 6
blade = loft('blade', rings, 'blade', cap1=False)

# the temper line: a band on each face from the edge in to a wavy line
def hamon(side):
    verts, faces = [], []
    M = 60
    for i in range(M + 1):
        u = i / M * 0.985
        s = section(u)
        e, h = Vector(s[0]), Vector(s[1 if side > 0 else 5])
        wave = 0.34 + 0.09 * math.sin(u * 46) + 0.05 * math.sin(u * 19 + 1)
        if u > KIS: wave *= 1 + 0.8 * (u - KIS) / (1 - KIS)
        inner = e.lerp(h, min(0.9, wave))
        lift = Vector((0.00035 * side, 0, 0))
        verts += [tuple(e + lift), tuple(inner + lift)]
        if i:
            a = (i - 1) * 2
            f = [a, a + 1, a + 3, a + 2]
            faces.append(f)
    return mesh('hamon%d' % side, verts, faces, 'hamon', lambda c, n: n.x * side > 0)
hamon(1); hamon(-1)

# the groove: a dark strip down the upper flat (from just above the collar)
def groove(side):
    verts, faces = [], []
    M = 30
    for i in range(M + 1):
        u = 0.03 + i / M * 0.68
        s = section(u)
        h, m = Vector(s[1 if side > 0 else 5]), Vector(s[2 if side > 0 else 4])
        a, b = h.lerp(m, 0.18), h.lerp(m, 0.82)
        taper = 1.0 if i < M - 4 else (M - i) / 4
        mid = (a + b) / 2
        a, b = mid + (a - mid) * taper, mid + (b - mid) * taper
        lift = Vector((0.0004 * side, 0, 0))
        verts += [tuple(a + lift), tuple(b + lift)]
        if i:
            k = (i - 1) * 2
            f = [k, k + 1, k + 3, k + 2]
            faces.append(f)
    return mesh('groove%d' % side, verts, faces, 'groove', lambda c, n: n.x * side > 0)
groove(1); groove(-1)

# a red line down the back, so the blade still reads red seen from its spine
def spine():
    verts, faces = [], []
    M = 50
    for i in range(M + 1):
        u = 0.02 + i / M * 0.96
        sc = section(u)
        b, l, r = Vector(sc[3]), Vector(sc[2]), Vector(sc[4])
        k = 0.55 * (1 - max(0.0, u - 0.85) / 0.15 * 0.7)
        lift = Vector((0, 0, 0.0003))
        verts += [tuple(b.lerp(l, k) + lift), tuple(b + lift), tuple(b.lerp(r, k) + lift)]
        if i:
            a = (i - 1) * 3
            faces += [[a, a + 1, a + 4, a + 3], [a + 1, a + 2, a + 5, a + 4]]
    return mesh('spine', verts, faces, 'hamon', lambda c, n: n.z > 0)
spine()

# ------------------------------------------------------------------ fittings --
def ring_oval(y, rx, rz, n=24, cz=0.0):
    return [(rx * math.cos(2 * math.pi * i / n), y, cz + rz * math.sin(2 * math.pi * i / n)) for i in range(n)]

def bevel(o, w=0.0008, seg=1):
    m = o.modifiers.new('bv', 'BEVEL')
    m.width = w
    m.segments = seg
    m.limit_method = 'ANGLE'

# collar (habaki): a tapered sleeve round the blade's base
hb = loft('habaki', [ring_oval(GUARD_Y + 0.004, 0.0075, 0.0195, 16, 0.0), ring_oval(GUARD_Y + 0.03, 0.0062, 0.0178, 16, 0.0)], 'copper')
bevel(hb, 0.0006)

# guard (tsuba): four lobes, a crescent moon cut through each lobe
def lobed(r, n=64):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r * (0.86 + 0.14 * abs(math.cos(2 * a)) ** 0.6)
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    return pts
def disc(name, pts, y0, y1, part):
    n = len(pts)
    verts = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    faces = [list(range(n)), list(range(n, 2 * n))[::-1]]
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, n + i, n + j, j])
    o = mesh(name, verts, faces, part)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])   # outward, or the cut comes out empty
    bm.to_mesh(o.data); bm.free()
    return o
TY0, TY1 = GUARD_Y - 0.009, GUARD_Y - 0.001
tsuba = disc('tsuba', lobed(0.044), TY0, TY1, 'guard')
bpy.context.view_layer.objects.active = tsuba
def cut(target, cutter):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)
for k in range(4):
    a = math.pi / 4 + k * math.pi / 2
    cx, cz = 0.0335 * math.cos(a), 0.0335 * math.sin(a)
    # a crescent, horns outward: the outer circle (R) less an inner one (r)
    # pushed out by d; arcs meet near where the two circles cross
    R, r, d = 0.0072, 0.0058, 0.0038
    pts = []
    M = 28
    for i in range(M + 1):
        t = 0.95 + (2 * math.pi - 1.9) * i / M
        pts.append((R * math.cos(t + a), R * math.sin(t + a)))
    for i in range(1, M):
        t = (2 * math.pi - 1.5) - (2 * math.pi - 3.0) * i / M
        pts.append((d * math.cos(a) + r * math.cos(t + a), d * math.sin(a) + r * math.sin(t + a)))
    c = disc('moon', [(cx + x, cz + z) for x, z in pts], TY0 - 0.002, TY1 + 0.002, 'cut')
    cut(tsuba, c)

# red inlay ring on both faces
for yy, sgn in ((TY1 + 0.0002, 1), (TY0 - 0.0002, -1)):
    inner = ring_oval(yy, 0.0226, 0.0226, 48)
    outer = ring_oval(yy, 0.0246, 0.0246, 48)
    n = 48
    verts = inner + outer
    faces = []
    for i in range(n):
        j = (i + 1) % n
        f = [i, j, n + j, n + i]
        faces.append(f)
    mesh('inlay', verts, faces, 'accent', lambda c, n, sgn=sgn: n.y * sgn > 0)
# washers (seppa)
for y0 in (TY1, TY0 - 0.0022):
    s = loft('seppa', [ring_oval(y0, 0.0115, 0.0215, 20), ring_oval(y0 + 0.0022, 0.0115, 0.0215, 20)], 'copper')

# handle collar (fuchi)
HY0, HY1 = -0.135, TY0 - 0.0022
fu = loft('fuchi', [ring_oval(HY1 - 0.016, 0.0128, 0.0172, 24), ring_oval(HY1, 0.0132, 0.0178, 24)], 'metal')
bevel(fu, 0.0007)

# handle core: red ray-skin, an oval a little waisted
def core_r(y):
    k = (y - HY0) / (HY1 - HY0)
    return 1 - 0.06 * math.sin(math.pi * k)
CY0, CY1 = HY0 + 0.012, HY1 - 0.016
crings = []
for i in range(13):
    y = CY0 + (CY1 - CY0) * i / 12
    s = core_r(y)
    crings.append(ring_oval(y, 0.0118 * s, 0.0162 * s, 24))
loft('same', crings, 'accent')

# the cord: over the core, open in diamonds on both broad faces (±x)
def wrap():
    """the cord: four helical ribbons, two each way, crossing on the narrow
    sides (±z) and leaving diamonds of ray-skin open on the broad faces (±x)"""
    D = 7                                 # diamonds along each face
    H = (CY1 - CY0) / D
    c = math.pi / H                       # radians per metre of each strand
    NY, NW = 96, 6
    W = 1.9                               # strand width, radians across (the rest: diamonds)
    for k, (sgn, ph) in enumerate(((1, 0), (1, math.pi), (-1, math.pi), (-1, 0))):
        verts, faces = [], []
        lift = 1.075 if sgn > 0 else 1.1
        for j in range(NY + 1):
            y = CY0 + (CY1 - CY0) * j / NY
            th0 = sgn * c * (y - CY0) + ph + math.pi / 2
            s = core_r(y)
            for i in range(NW):
                f = i / (NW - 1) - 0.5
                th = th0 + f * W
                r = s * (lift + 0.045 * math.cos(f * math.pi))   # a round cord
                verts.append((0.0118 * r * math.cos(th), y, 0.0162 * r * math.sin(th)))
            if j:
                a0, a1 = (j - 1) * NW, j * NW
                for i in range(NW - 1):
                    q = [a0 + i, a1 + i, a1 + i + 1, a0 + i + 1]
                    faces.append(q)
        mesh('ito%d' % k, verts, faces, 'cord', lambda c, n: n.x * c.x + n.z * c.z > 0)
wrap()

# ornaments in two of the diamonds (copper), one each side
for sgn, yy in ((1, CY0 + (CY1 - CY0) * 0.42), (-1, CY0 + (CY1 - CY0) * 0.58)):
    pts = [(0, yy - 0.012, 0), (0, yy, -0.004), (0, yy + 0.012, 0), (0, yy, 0.004)]
    r = [(sgn * 0.0124, p[1], p[2]) for p in pts]
    r2 = [(sgn * 0.0141, p[1] * 0.98 + yy * 0.02, p[2] * 0.7) for p in pts]
    loft('menuki', [r, r2], 'copper')

# pommel cap (kashira): rounded
krings = []
for i in range(7):
    t = i / 6
    y = HY0 + 0.013 - 0.016 * t
    s = math.cos(t * math.pi / 2) ** 0.5 if i < 6 else 0.25
    krings.append(ring_oval(y, 0.0125 * s + 0.0005, 0.0168 * s + 0.0005, 24))
kh = loft('kashira', krings, 'metal')
# the cord loop and a tassel off the pommel
loop = []
for i in range(17):
    t = math.pi * i / 16
    loop.append((0, HY0 - 0.003 - 0.012 * math.sin(t), 0.008 * math.cos(t)))
lr = [[(p[0] + 0.0016 * math.cos(2 * math.pi * k / 6), p[1], p[2] + 0.0016 * math.sin(2 * math.pi * k / 6)) for k in range(6)] for p in loop]
loft('cord', lr, 'accent')
tr = [ring_oval(HY0 - 0.016 - 0.004 * i, 0.003 + 0.0012 * i, 0.003 + 0.0012 * i, 10) for i in range(4)] + [ring_oval(HY0 - 0.05, 0.0062, 0.0062, 10)]
loft('tassel', tr, 'accent')

# ------------------------------------------------------------------ export --
PART_MAT = {'blade': 'lp_body', 'hamon': 'lp_glow', 'groove': 'lp_dark', 'copper': 'lp_copper', 'guard': 'lp_dark',
            'accent': 'lp_accent', 'metal': 'lp_metal', 'cord': 'lp_dark'}
outp = {}
dg = bpy.context.evaluated_depsgraph_get()
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH' or 'part' not in o: continue
    mat = PART_MAT[o['part']]
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    P, I, _ = outp.setdefault(o['part'], ([], [], mat))
    base = len(P) // 3
    mw = o.matrix_world
    for v in bm.verts:
        w = mw @ v.co
        P.extend([round(w.x, 5), round(w.z, 5), round(-w.y, 5)])
    for f in bm.faces:
        I.extend([base + v.index for v in f.verts])
    bm.free()
    ev.to_mesh_clear()
res = {k: {'mat': m, 'positions': p, 'indices': i} for k, (p, i, m) in outp.items()}
tris = sum(len(v['indices']) // 3 for v in res.values())
for k, v in res.items(): print(k, len(v['positions']) // 3, 'verts', len(v['indices']) // 3, 'tris')
print('total tris', tris)
with open(os.path.join(out, 'katana.js'), 'w') as f:   # a module, so node's tests can load it too
    f.write('// generated by tools/blender/katana.py: do not edit\nexport default ')
    json.dump(res, f, separators=(',', ':'))
    f.write(';\n')

# ------------------------------------------------------------------ preview --
if PREVIEW:
    COL = {'blade': (0.025, 0.025, 0.03, 0.35, 0.9), 'hamon': (1.0, 0.06, 0.1, 0.3, 0.0), 'groove': (0.005, 0.005, 0.006, 0.6, 0.5),
           'copper': (0.78, 0.42, 0.2, 0.3, 1.0), 'guard': (0.03, 0.03, 0.035, 0.45, 0.8), 'accent': (0.7, 0.05, 0.08, 0.5, 0.0),
           'metal': (0.35, 0.36, 0.4, 0.3, 1.0), 'cord': (0.02, 0.02, 0.022, 0.8, 0.0)}
    mats = {}
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or 'part' not in o: continue
        p = o['part']
        if p not in mats:
            m = bpy.data.materials.new(p)
            m.use_nodes = True
            b = m.node_tree.nodes['Principled BSDF']
            r, g, bl, rough, metal = COL[p]
            b.inputs['Base Color'].default_value = (r, g, bl, 1)
            b.inputs['Roughness'].default_value = rough
            b.inputs['Metallic'].default_value = metal
            if p == 'hamon':
                b.inputs['Emission Color'].default_value = (1, 0.05, 0.08, 1)
                b.inputs['Emission Strength'].default_value = 3.0
            mats[p] = m
        o.data.materials.append(mats[p])
        for f in o.data.polygons: f.use_smooth = p in ('cord', 'accent', 'copper', 'metal')
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 48
    scn.cycles.use_denoising = False
    scn.render.resolution_x, scn.render.resolution_y = 1600, 700
    w = bpy.data.worlds.new('w'); scn.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.05, 0.06, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    # lay it along +X (blade to the right), look up from below so the edge is down
    root = bpy.data.objects.new('root', None); scn.collection.objects.link(root)
    for o in list(scn.objects):
        if o.type == 'MESH': o.parent = root
    root.rotation_euler = (0, math.pi / 2, 0)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in scn.objects if o.type == 'MESH' for c in o.bound_box]
    lo_, hi_ = Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])
    ctr = (lo_ + hi_) / 2
    for off, en, sz in (((0.3, -0.5, -0.7), 40, 0.8), ((-0.4, 0.5, -0.6), 15, 1.0), ((0, 0.6, 0.4), 10, 0.6)):
        ld = bpy.data.lights.new('l', 'AREA'); ld.energy = en; ld.size = sz
        lo = bpy.data.objects.new('l', ld); lo.location = ctr + Vector(off); scn.collection.objects.link(lo)
        lo.rotation_euler = (ctr - lo.location).to_track_quat('-Z', 'Y').to_euler()
    cd = bpy.data.cameras.new('c'); cd.type = 'ORTHO'; cd.ortho_scale = (hi_.x - lo_.x) * 1.06
    cam = bpy.data.objects.new('c', cd); scn.collection.objects.link(cam); scn.camera = cam
    cam.location = ctr + Vector((0, 0, -1.2))
    cam.rotation_euler = (math.pi, 0, 0)
    scn.render.resolution_x, scn.render.resolution_y = 2000, 560
    scn.render.filepath = os.path.join(out, 'katana.png')
    bpy.ops.render.render(write_still=True)
