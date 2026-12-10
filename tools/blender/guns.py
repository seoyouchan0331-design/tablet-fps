"""
Sculpted guns for the tablet build (stylized, chunky bevels, clean panels).
  blender -b -P tools/blender/guns.py -- <out_dir> [gun ...]
  python3 tools/blender/guns2json.py <out_dir> src/weapons/models/guns.json

Each gun keeps the rig of src/weapons/models/lowpoly.js (tools/guns/rig.json:
grip, sight, magazine seat, bolt, charging handle, trigger, selector). The body
is authored in weapon space; every moving part in its own node frame, so the
viewmodel's reloads and recoil work unchanged.

Coordinates: written in GAME space (x right, y up, -z toward the muzzle) and
converted on creation to Blender space (x, -z, y); the glTF export turns that
back. Material names are the low-poly slot keys (lp_body, lp_accent_<gun>,
lp_metal, lp_dark, lp_grip) so skins work as before.

Two UV maps per mesh:
  UVMap  world-scaled (1 unit = 10 cm), for tiling skin patterns later
  shade  packed atlas, holds the baked shading (AO x edge highlight) in
         <gun>_shade.png, shared by every skin
"""
import bpy, bmesh, math, sys, os, json
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = argv[0] if argv else '/tmp/guns'
only = argv[1:] or ['rifle']
os.makedirs(out, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
RIG = json.load(open(os.path.join(HERE, '..', 'guns', 'rig.json')))

# ------------------------------------------------------------------ helpers --
def B(x, y, z):
    """game -> blender"""
    return (x, -z, y)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def link(o):
    bpy.context.collection.objects.link(o)
    return o

def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = link(bpy.data.objects.new(name, me))
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return o

def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

def tag(o, mat, bevel=0.0015, segs=1, angle=40):
    o['mat'] = mat
    o['bev'] = bevel
    o['segs'] = segs
    o['ang'] = angle
    return o

def side(profile, width, mat, cx=0.0, **kw):
    """A [z, y] side profile (game space) extruded to `width` along x."""
    n = len(profile)
    v = [B(cx - width / 2, y, z) for z, y in profile] + [B(cx + width / 2, y, z) for z, y in profile]
    f = [list(range(n))[::-1], list(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        f.append([i, j, n + j, n + i])
    return tag(mesh_obj('side', v, f), mat, **kw)

def front(profile, z0, z1, mat, **kw):
    """An [x, y] cross-section extruded along game z from z0 to z1."""
    n = len(profile)
    v = [B(x, y, z0) for x, y in profile] + [B(x, y, z1) for x, y in profile]
    f = [list(range(n)), list(range(n, 2 * n))[::-1]]
    for i in range(n):
        j = (i + 1) % n
        f.append([i, n + i, n + j, j])
    return tag(mesh_obj('front', v, f), mat, **kw)

def box(mat, sx, sy, sz, x=0, y=0, z=0, rz=0.0, **kw):
    """Box in game space: size (sx, sy, sz), centre (x, y, z), turned rz about game z."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=B(x, y, z))
    o = bpy.context.object
    o.scale = (sx, sz, sy)
    o.rotation_euler = (0, -rz, 0)
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    return tag(o, mat, **kw)

def ball(mat, r, x=0, y=0, z=0, **kw):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=r, location=B(x, y, z))
    return tag(bpy.context.object, mat, bevel=0, **kw)

def rod_y(mat, r, y0, y1, x=0, z=0, seg=12, **kw):
    """Cylinder along game y."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=r, depth=abs(y1 - y0), location=B(x, (y0 + y1) / 2, z))
    return tag(bpy.context.object, mat, **kw)

def rod_x(mat, r, x0, x1, y=0, z=0, seg=12, **kw):
    """Cylinder along game x."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=r, depth=abs(x1 - x0), location=B((x0 + x1) / 2, y, z),
                                        rotation=(0, math.pi / 2, 0))
    o = bpy.context.object
    bpy.ops.object.transform_apply(rotation=True)
    return tag(o, mat, **kw)

def octagon(w, h, cy, cx=0.0, k=0.42):
    """An [x, y] octagon cross-section w x h centred (cx, cy); k = corner cut as a share of the half size."""
    a, b = w / 2, h / 2
    ca, cb = a * k, b * k
    return [(cx - a + ca, cy + b), (cx + a - ca, cy + b), (cx + a, cy + b - cb), (cx + a, cy - b + cb),
            (cx + a - ca, cy - b), (cx - a + ca, cy - b), (cx - a, cy - b + cb), (cx - a, cy + b - cb)]

def rod(mat, r, z0, z1, x=0, y=0, seg=16, r1=None, flat=False, **kw):
    """Cylinder along game z (from z0 to z1), optional taper r -> r1."""
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r, radius2=r if r1 is None else r1,
                                    depth=abs(z1 - z0), location=B(x, y, (z0 + z1) / 2),
                                    rotation=(math.pi / 2, math.pi / seg if flat else 0, 0))
    o = bpy.context.object
    bpy.ops.object.transform_apply(rotation=True)
    return tag(o, mat, **kw)

def tube(mat, rout, rin, z0, z1, x=0, y=0, seg=24, **kw):
    """Hollow tube along game z, built directly (booleans on thin rings are unreliable)."""
    za, zb = min(z0, z1), max(z0, z1)
    v = []
    for r, z in ((rout, za), (rout, zb), (rin, za), (rin, zb)):
        for i in range(seg):
            a = 2 * math.pi * (i + 0.5) / seg
            v.append(B(x + r * math.cos(a), y + r * math.sin(a), z))
    O0, O1, I0, I1 = 0, seg, 2 * seg, 3 * seg
    f = []
    for i in range(seg):
        j = (i + 1) % seg
        f.append([O0 + i, O0 + j, O1 + j, O1 + i])      # outer wall
        f.append([I0 + j, I0 + i, I1 + i, I1 + j])      # inner wall
        f.append([O0 + j, O0 + i, I0 + i, I0 + j])      # rear annulus
        f.append([O1 + i, O1 + j, I1 + j, I1 + i])      # front annulus
    return tag(mesh_obj('tube', v, f), mat, **kw)

def _inset(poly, d, cap=3.5):
    """Offset a closed 2D polygon inward by d (mitred, the mitre clamped to cap * d)."""
    n = len(poly)
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sgn = 1 if area > 0 else -1          # CCW: inward is the left normal
    out = []
    for i in range(n):
        p0, p1, p2 = np.array(poly[i - 1]), np.array(poly[i]), np.array(poly[(i + 1) % n])
        e0 = (p1 - p0) / np.linalg.norm(p1 - p0); e1 = (p2 - p1) / np.linalg.norm(p2 - p1)
        n0 = sgn * np.array([-e0[1], e0[0]]); n1 = sgn * np.array([-e1[1], e1[0]])
        b = n0 + n1
        if np.linalg.norm(b) < 1e-6:
            b = n0
        b /= np.linalg.norm(b)
        k = d / max(np.dot(b, n0), 1e-3)
        out.append(tuple(p1 + b * min(k, cap * d)))
    return out

def blade(outline, mat, cx=0.0, t=0.003, e=0.0007, d=0.004, axis='x'):
    """A knife-edged plate: [z, y] outline (game space), spine half-thickness t at x = cx,
    tapering over a chamfer d wide to half-thickness e at the rim. The chamfers are flagged
    for the edge highlight (the bright bevels of a polished blade).
    axis='y': the outline is [z, x] and the plate lies flat, centred on y = cx."""
    n = len(outline)
    inner = _inset(outline, d)
    P = (lambda off, a, z: B(cx + off, a, z)) if axis == 'x' else (lambda off, a, z: B(a, cx + off, z))
    v = ([P(e, y, z) for z, y in outline] + [P(-e, y, z) for z, y in outline] +
         [P(t, y, z) for z, y in inner] + [P(-t, y, z) for z, y in inner])
    OP, OM, IP, IM = 0, n, 2 * n, 3 * n
    f = [[IP + i for i in range(n)], [IM + i for i in range(n)][::-1]]
    flag = []
    for i in range(n):
        j = (i + 1) % n
        flag += [len(f), len(f) + 1]
        f.append([OP + i, OP + j, IP + j, IP + i])
        f.append([OM + j, OM + i, IM + i, IM + j])
        f.append([OM + i, OM + j, OP + j, OP + i])
    o = tag(mesh_obj('blade', v, f), mat, bevel=0)
    o['flag'] = flag
    return o

def ribbon(points, w, mat, cx, th=0.0012):
    """A thin strip w wide along a [z, y] polyline, th thick at x = cx (glow channels)."""
    P = [np.array(p, float) for p in points]
    up, dn = [], []
    for i, p in enumerate(P):
        a = P[max(i - 1, 0)]; b = P[min(i + 1, len(P) - 1)]
        t = (b - a) / np.linalg.norm(b - a)
        nrm = np.array([-t[1], t[0]]) * w / 2
        up.append(tuple(p + nrm)); dn.append(tuple(p - nrm))
    return side(up + dn[::-1], th, mat, cx=cx, bevel=0)

def loft(stations, mat, kt=0.18, kb=0.5, rm=0.5, ridge=True):
    """A faceted solid along game z (the sculpted gold forms of the skins): each station is
    (z, y_top, y_bottom, half_width[, cx[, rm]]) and its cross-section a hexagon - a narrow flat
    top kt*hw wide, the widest ridge at rm of the height, a bottom kb*hw wide. A station with
    tiny width and height ends the form in a point. The top flats are flagged for the edge
    highlight (the bright ridge of a polished blade)."""
    rings = []
    for st in stations:
        z, yt, yb, hw = st[:4]
        cx = st[4] if len(st) > 4 else 0.0
        r = st[5] if len(st) > 5 else rm
        hw = max(hw, 0.0004)
        if yt - yb < 0.0004:
            yb = yt - 0.0004
        ym = yb + r * (yt - yb)
        rings.append([B(cx - kt * hw, yt, z), B(cx + kt * hw, yt, z), B(cx + hw, ym, z),
                      B(cx + kb * hw, yb, z), B(cx - kb * hw, yb, z), B(cx - hw, ym, z)])
    v = [p for r in rings for p in r]
    f, flag = [], []
    for i in range(len(rings) - 1):
        a, b = 6 * i, 6 * (i + 1)
        for k in range(6):
            j = (k + 1) % 6
            if k == 0 and ridge:
                flag.append(len(f))
            f.append([a + k, a + j, b + j, b + k])
    f.append(list(range(6))[::-1])
    f.append([6 * (len(rings) - 1) + k for k in range(6)])
    o = tag(mesh_obj('loft', v, f), mat, bevel=0)
    o['flag'] = flag
    o['smooth'] = 10     # every facet reads: the light breaks across them like cut metal
    return o

def strip3(points, w, mat, th=0.0008):
    """A thin glow strip w tall along (x, y, z) points, lying in the side plane (thin along x):
    for channels that follow a curved surface."""
    P = [np.array(p, float) for p in points]
    up, dn = [], []
    for i, p in enumerate(P):
        a = P[max(i - 1, 0)]; b = P[min(i + 1, len(P) - 1)]
        t = np.array([b[2] - a[2], b[1] - a[1]]); t /= np.linalg.norm(t)
        n = np.array([-t[1], t[0]]) * w / 2            # in the z-y plane
        up.append((p[0], p[1] + n[1], p[2] + n[0])); dn.append((p[0], p[1] - n[1], p[2] - n[0]))
    n = len(P)
    v = [B(x - th / 2, y, z) for x, y, z in up + dn[::-1]] + [B(x + th / 2, y, z) for x, y, z in up + dn[::-1]]
    m = 2 * n
    f = [list(range(m))[::-1], list(range(m, 2 * m))]
    for i in range(m):
        j = (i + 1) % m
        f.append([i, j, m + j, m + i])
    return tag(mesh_obj('strip', v, f), mat, bevel=0)

def frame_tube(mat, outer, rin, z0, z1, x=0, y=0, seg=32, **kw):
    """A hollow sight body along game z: round bore rin, outside the [x, y] polygon `outer`
    (relative to the axis), so the ADS window stays a clean circle inside an angular housing."""
    def hit(a):
        d = np.array([math.cos(a), math.sin(a)])
        best = 1e9
        for i in range(len(outer)):
            p = np.array(outer[i]); q = np.array(outer[(i + 1) % len(outer)])
            m = np.array([[d[0], p[0] - q[0]], [d[1], p[1] - q[1]]])
            if abs(np.linalg.det(m)) < 1e-12:
                continue
            t, u = np.linalg.solve(m, p)
            if t > 0 and -1e-9 <= u <= 1 + 1e-9:
                best = min(best, t)
        return d * best
    za, zb = min(z0, z1), max(z0, z1)
    v = []
    for which, z in ((0, za), (0, zb), (1, za), (1, zb)):
        for i in range(seg):
            a = 2 * math.pi * (i + 0.5) / seg
            px, py = hit(a) if which == 0 else (rin * math.cos(a), rin * math.sin(a))
            v.append(B(x + px, y + py, z))
    O0, O1, I0, I1 = 0, seg, 2 * seg, 3 * seg
    f = []
    for i in range(seg):
        j = (i + 1) % seg
        f.append([O0 + i, O0 + j, O1 + j, O1 + i])
        f.append([I0 + j, I0 + i, I1 + i, I1 + j])
        f.append([O0 + j, O0 + i, I0 + i, I0 + j])
        f.append([O1 + i, O1 + j, I1 + j, I1 + i])
    return tag(mesh_obj('frame', v, f), mat, **kw)

def hexbolt(mat, x, y, z, r=0.0026, h=0.0016, side=1):
    """A hex rivet head on a side face (side = +1 right, -1 left)."""
    return rod_x(mat, r, x, x + side * h, y=y, z=z, seg=6, bevel=0.0004)

def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = op
    m.object = cutter
    m.solver = 'EXACT'
    activate(target)
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)
    return target

def cut(target, *cutters):
    for c in cutters:
        boolean(target, c)
    return target

def finish(o):
    """Chamfer, applied. Faces meeting at > 35 deg stay hard: big panels shade flat,
    round parts (barrels, multi-segment fillets) shade smooth."""
    activate(o)
    me = o.data
    me.use_auto_smooth = True
    me.auto_smooth_angle = math.radians(o.get('smooth', 35))
    for p in me.polygons:
        p.use_smooth = True
    w = o.get('bev', 0.0015)
    if w > 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = w
        m.segments = o.get('segs', 1)
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(o.get('ang', 40))
        m.use_clamp_overlap = True
        m.miter_outer = 'MITER_ARC'
        bpy.ops.object.modifier_apply(modifier='bev')
    # flag the chamfer faces the bevel made (narrow strips) so the bake can light them
    flag = me.attributes.new('chamfer', 'INT', 'FACE')
    lim = max(w * 1.9, 0.0012) if w > 0 else 0
    vals = [0] * len(me.polygons)
    for p in me.polygons:
        vs = [me.vertices[v].co for v in p.vertices]
        per = sum((vs[i] - vs[(i + 1) % len(vs)]).length for i in range(len(vs)))
        vals[p.index] = 1 if lim and 2 * p.area / max(per, 1e-9) < lim else 0
    for i in o.get('flag', []):   # faces a builder marked by hand (blade knife edges)
        vals[i] = 1
    flag.data.foreach_set('value', vals)
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    if n > 250:
        print(f'[guns]   piece {o["mat"]} {n} tris at', tuple(round(v, 3) for v in o.matrix_world.translation), tuple(round(v, 3) for v in o.dimensions))
    return o

_mats = {}
def material(name):
    if name not in _mats:
        _mats[name] = bpy.data.materials.new(name)
    return _mats[name]

def assemble(name, objs):
    """Bevel every piece, give it its slot material, join into one object."""
    for o in objs:
        finish(o)
        o.data.materials.clear()
        o.data.materials.append(material(o['mat']))
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    o.data.name = name
    return o

# -------------------------------------------------------------------- rifle --
def rifle():
    g = 'rifle'
    ACC = 'lp_accent_rifle'
    bore = 0.075
    body = []
    # upper receiver: flat top, rounded rear, a step at the front where the handguard nut sits
    up = side([[0.056, 0.060], [0.056, 0.094], [0.047, 0.1036], [-0.146, 0.1036], [-0.146, 0.062], [-0.05, 0.058]], 0.032, 'lp_body', bevel=0.003)
    # ejection port recess on the right and the dust-cover ledge under it
    cut(up, box('x', 0.012, 0.015, 0.04, x=0.017, y=0.0795, z=-0.054))
    body.append(up)
    body.append(box('lp_dark', 0.004, 0.014, 0.038, x=0.0122, y=0.0795, z=-0.054, bevel=0))
    body.append(box('lp_body', 0.004, 0.004, 0.044, x=0.0165, y=0.0705, z=-0.054, bevel=0.0012))
    # forward assist boss
    body.append(rod('lp_metal', 0.0068, -0.006, 0.018, x=0.0175, y=0.086, seg=12, bevel=0.0015))
    body.append(rod('lp_dark', 0.005, 0.017, 0.021, x=0.0175, y=0.086, seg=12, bevel=0.001))
    # lower receiver with magwell and a flared lip
    lo = side([[0.052, 0.059], [0.052, 0.036], [0.034, 0.030], [-0.016, 0.030], [-0.022, 0.006], [-0.128, 0.006],
               [-0.134, 0.040], [-0.140, 0.059]], 0.029, 'lp_body', bevel=0.003)
    body.append(lo)
    body.append(side([[-0.018, 0.016], [-0.016, 0.002], [-0.132, 0.002], [-0.13, 0.016]], 0.034, 'lp_body', bevel=0.003))
    # side panels: a recessed accent strip on each side of the lower (the gun's colour band)
    for sx in (-1, 1):
        body.append(side([[-0.028, 0.050], [-0.12, 0.050], [-0.124, 0.024], [-0.032, 0.024]], 0.002, ACC, cx=sx * 0.0148, bevel=0.0008, segs=1))
    # trigger guard (a closed loop with a rounded inside)
    tg = side([[0.050, 0.032], [0.050, 0.010], [0.040, 0.002], [-0.014, 0.002], [-0.022, 0.006], [-0.022, 0.032]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.042, 0.04], [0.038, 0.012], [0.030, 0.009], [-0.008, 0.009], [-0.014, 0.014], [-0.014, 0.04]], 0.03, 'x'))
    body.append(tg)
    # pistol grip: raked, rounded, finger swell, accent cap at the bottom
    body.append(side([[0.050, 0.032], [0.088, 0.036], [0.124, -0.062], [0.12, -0.072], [0.084, -0.072],
                      [0.07, -0.04], [0.064, -0.02], [0.054, -0.012], [0.05, 0.004]], 0.027, 'lp_grip', bevel=0.005, segs=3, angle=30))
    body.append(side([[0.082, -0.068], [0.121, -0.068], [0.125, -0.077], [0.118, -0.084], [0.084, -0.084], [0.08, -0.076]], 0.029, ACC, bevel=0.003))
    # rail: base and teeth, receiver to the end of the handguard
    body.append(box('lp_metal', 0.022, 0.007, 0.43, y=0.1005, z=-0.163, bevel=0.0012, segs=1))
    for i in range(18):
        body.append(box('lp_metal', 0.024, 0.0035, 0.012, y=0.1055, z=0.044 - i * 0.0235, bevel=0.0008, segs=1))
    # buffer tube and castle nut
    body.append(rod('lp_metal', 0.0155, 0.05, 0.19, y=bore, seg=16, bevel=0.002))
    body.append(rod('lp_dark', 0.0185, 0.054, 0.064, y=bore, seg=8, flat=True, bevel=0.0012))
    # stock: chunky, with a lightening window, a cheek riser and a rubber pad
    st = side([[0.128, 0.097], [0.236, 0.106], [0.242, 0.1], [0.242, 0.012], [0.228, 0.004], [0.196, 0.028],
               [0.16, 0.05], [0.128, 0.056]], 0.036, ACC, bevel=0.004, segs=2)
    cut(st, side([[0.186, 0.078], [0.222, 0.086], [0.222, 0.036], [0.204, 0.036]], 0.05, 'x'))
    body.append(st)
    body.append(side([[0.15, 0.104], [0.226, 0.111], [0.226, 0.1], [0.15, 0.095]], 0.026, 'lp_body', bevel=0.003))
    body.append(box('lp_grip', 0.039, 0.1, 0.014, y=0.055, z=0.248, bevel=0.004, segs=2))
    # handguard: octagonal tube, slotted on the sides and bottom (the barrel shows through)
    hg = front([(-0.0092, 0.0972), (0.0092, 0.0972), (0.0222, 0.0840), (0.0222, 0.0660), (0.0092, 0.0528),
                (-0.0092, 0.0528), (-0.0222, 0.0660), (-0.0222, 0.0840)], -0.14, -0.386, ACC, bevel=0.0025)
    cut(hg, rod('x', 0.017, -0.13, -0.4, y=bore, seg=8, flat=True))
    for sx in (-1, 1):
        for i in range(4):
            cut(hg, box('x', 0.02, 0.008, 0.034, x=sx * 0.02, y=bore, z=-0.175 - i * 0.053, bevel=0))
    for i in range(3):
        cut(hg, box('x', 0.008, 0.02, 0.04, y=0.056, z=-0.19 - i * 0.07, bevel=0))
    body.append(hg)
    # handguard nut / barrel collar
    body.append(rod('lp_dark', 0.0205, -0.132, -0.146, y=bore, seg=12, bevel=0.0012))
    # barrel, gas block, muzzle brake (ported) with an accent crown
    body.append(rod('lp_metal', 0.0072, -0.13, -0.47, y=bore, seg=12, bevel=0.0006))
    body.append(box('lp_body', 0.016, 0.022, 0.016, y=0.08, z=-0.395, bevel=0.0025))
    br = rod('lp_dark', 0.0118, -0.463, -0.499, y=bore, seg=8, flat=True, bevel=0.0018)
    for i in range(3):
        cut(br, box('x', 0.04, 0.007, 0.0055, y=bore + 0.001, z=-0.47 - i * 0.0095, bevel=0))
    body.append(br)
    body.append(rod(ACC, 0.0105, -0.497, -0.503, y=bore, seg=8, flat=True, bevel=0.001))
    # flip-up rear sight (folded), behind the optic
    body.append(box('lp_body', 0.016, 0.008, 0.014, y=0.112, z=0.04, bevel=0.002))
    # red dot: mount, hollow tube (keeps the ADS window clear), hood, turrets, accent lens ring
    body.append(side([[0.018, 0.1], [0.018, 0.12], [0.008, 0.1257], [-0.02, 0.1257], [-0.024, 0.12], [-0.024, 0.1]], 0.018, 'lp_body', bevel=0.002))
    body.append(tube('lp_body', 0.0176, 0.0158, -0.04, 0.026, y=0.142, seg=20, bevel=0.0008))
    body.append(tube(ACC, 0.0192, 0.0158, -0.047, -0.039, y=0.142, seg=20, bevel=0.0008))
    body.append(box('lp_body', 0.011, 0.006, 0.011, y=0.1625, z=-0.008, bevel=0.0015))
    body.append(box('lp_body', 0.006, 0.011, 0.011, x=0.0205, y=0.142, z=-0.008, bevel=0.0015))
    parts = {'body': assemble('body', body)}

    # ---- moving parts, each in its node frame ----
    # magazine (frame: magSeat): curved box mag, ribbed, accent base plate
    mag = []
    m = side([[0.030, 0.008], [0.030, -0.08], [0.016, -0.150], [0.004, -0.196], [-0.058, -0.186], [-0.046, -0.140],
              [-0.040, -0.075], [-0.040, 0.008]], 0.024, 'lp_dark', bevel=0.0025)
    mag.append(m)
    for sx in (-1, 1):
        mag.append(side([[0.020, -0.012], [0.020, -0.075], [0.008, -0.14], [-0.004, -0.14], [0.006, -0.075], [0.006, -0.012]],
                        0.003, 'lp_dark', cx=sx * 0.0125, bevel=0.0012))
    mag.append(side([[0.012, -0.186], [0.010, -0.2], [0.002, -0.207], [-0.062, -0.196], [-0.066, -0.188], [-0.06, -0.178]],
                    0.028, ACC, bevel=0.003))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving())
    return parts


def ar_moving(charging=True):
    """Charging handle, bolt, trigger and selector of the rifle rig (rifle, shotgun, sniper).
    charging=False: the gun has no AR charging handle, so the part is a small block hidden in the receiver."""
    parts = {}
    if not charging:
        parts['charging'] = assemble('charging', [box('lp_metal', 0.006, 0.006, 0.02, bevel=0.001)])
    # charging handle (frame: chargeRest): a shaft along the top, T latch behind the receiver
    ch = [box('lp_metal', 0.008, 0.006, 0.1, z=-0.005, bevel=0.001),
          side([[0.044, 0.005], [0.058, 0.004], [0.058, -0.006], [0.044, -0.007]], 0.05, 'lp_body', cx=-0.004, bevel=0.002),
          box('lp_metal', 0.008, 0.006, 0.012, x=-0.026, y=0.001, z=0.05, bevel=0.0012)]
    if charging:
        parts['charging'] = assemble('charging', ch)
    else:
        for o in ch:
            bpy.data.objects.remove(o)
    # bolt carrier (frame: boltRest), seen through the ejection port
    bo = [rod('lp_metal', 0.0125, -0.13, 0.028, seg=12, bevel=0.0015),
          box('lp_dark', 0.006, 0.006, 0.03, x=0.0105, y=0.003, z=-0.075, bevel=0.001)]
    parts['bolt'] = assemble('bolt', bo)
    # trigger (frame: triggerPivot)
    parts['trigger'] = assemble('trigger', [side([[0.004, 0.004], [0.004, -0.004], [0.0005, -0.014], [-0.004, -0.0205],
                                                  [-0.0062, -0.0185], [-0.0025, -0.009], [-0.0035, 0.004]], 0.0055, 'lp_metal', bevel=0.0008)])
    # fire selector (frame: selectorPivot): a lever on the left
    parts['selector'] = assemble('selector', [box('lp_metal', 0.036, 0.005, 0.005, bevel=0.001),
                                              side([[0.003, 0.0035], [-0.022, 0.0025], [-0.024, -0.001], [0.003, -0.0035]], 0.003, 'lp_body', cx=-0.0175, bevel=0.0008)])
    return parts


def lower_rig(body, acc, guard=True):
    """The rifle rig's lower half (shotgun, sniper): lower receiver, magwell lip, guard, grip."""
    body.append(side([[0.052, 0.059], [0.052, 0.036], [0.034, 0.030], [-0.016, 0.030], [-0.022, 0.006], [-0.128, 0.006],
                      [-0.134, 0.040], [-0.140, 0.059]], 0.030, 'lp_body', bevel=0.003))
    body.append(side([[-0.018, 0.016], [-0.016, 0.002], [-0.132, 0.002], [-0.13, 0.016]], 0.034, 'lp_body', bevel=0.003))
    tg = side([[0.050, 0.032], [0.050, 0.010], [0.040, 0.002], [-0.014, 0.002], [-0.022, 0.006], [-0.022, 0.032]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.042, 0.04], [0.038, 0.012], [0.030, 0.009], [-0.008, 0.009], [-0.014, 0.014], [-0.014, 0.04]], 0.03, 'x'))
    body.append(tg)
    body.append(side([[0.050, 0.032], [0.088, 0.036], [0.124, -0.062], [0.12, -0.072], [0.084, -0.072],
                      [0.07, -0.04], [0.064, -0.02], [0.054, -0.012], [0.05, 0.004]], 0.027, 'lp_grip', bevel=0.005, segs=3, angle=30))
    body.append(side([[0.082, -0.068], [0.121, -0.068], [0.125, -0.077], [0.118, -0.084], [0.084, -0.084], [0.08, -0.076]], 0.029, acc, bevel=0.003))


def red_dot(body, acc, y, zc, rin, rout, length, ring_z, base_top):
    """Hollow red-dot tube (keeps the ADS window clear), accent lens ring, turrets, mount down to base_top."""
    top = y - rin - 0.0005   # meets the tube wall, never pokes into the sight window
    body.append(side([[zc + 0.018, base_top], [zc + 0.018, top - 0.004], [zc + 0.008, top],
                      [zc - 0.02, top], [zc - 0.024, top - 0.004], [zc - 0.024, base_top]], 0.018, 'lp_body', bevel=0.002))
    body.append(tube('lp_body', rout, rin, zc - length / 2, zc + length / 2, y=y, seg=20, bevel=0.0008))
    body.append(tube(acc, rout + 0.0016, rin, ring_z - 0.004, ring_z + 0.004, y=y, seg=20, bevel=0.0008))
    body.append(box('lp_body', 0.011, 0.006, 0.011, y=y + rout + 0.0025, z=zc - 0.005, bevel=0.0015))
    body.append(box('lp_body', 0.006, 0.011, 0.011, x=rout + 0.0025, y=y, z=zc - 0.005, bevel=0.0015))


def rail(body, y, z0, z1, n, w=0.022):
    body.append(box('lp_metal', w, 0.007, z0 - z1, y=y, z=(z0 + z1) / 2, bevel=0.0012))
    step = (z0 - z1 - 0.01) / max(n - 1, 1)
    for i in range(n):
        body.append(box('lp_metal', w + 0.002, 0.0035, 0.011, y=y + 0.005, z=z0 - 0.005 - i * step, bevel=0.0008))


def slotted(o, sides, y, z0, step, n, w=0.008, l=0.032, depth=0.04):
    for sx in sides:
        for i in range(n):
            cut(o, box('x', depth, w, l, x=sx * depth / 2, y=y, z=z0 - i * step, bevel=0))
    return o


# ---------------------------------------------------------------------- smg --
def smg():
    ACC = 'lp_accent_smg'
    bore = 0.068
    body = []
    up = side([[0.045, 0.05], [0.045, 0.084], [0.038, 0.091], [-0.172, 0.091], [-0.178, 0.084], [-0.178, 0.05]], 0.030, 'lp_body', bevel=0.003)
    cut(up, box('x', 0.012, 0.013, 0.03, x=0.016, y=0.07, z=-0.042))
    body.append(up)
    body.append(box('lp_dark', 0.004, 0.012, 0.028, x=0.0115, y=0.07, z=-0.042, bevel=0))
    # receiver side grooves (a cut line along each side)
    for sx in (-1, 1):
        body.append(box('lp_dark', 0.002, 0.003, 0.15, x=sx * 0.0152, y=0.081, z=-0.075, bevel=0))
    lo = side([[0.04, 0.05], [0.04, 0.03], [0.004, 0.024], [-0.026, 0.024], [-0.03, 0.004], [-0.098, 0.004], [-0.104, 0.03], [-0.12, 0.05]],
              0.027, 'lp_body', bevel=0.003)
    body.append(lo)
    body.append(side([[-0.028, 0.012], [-0.026, 0.0], [-0.102, 0.0], [-0.1, 0.012]], 0.031, ACC, bevel=0.0025))
    tg = side([[0.034, 0.026], [0.034, 0.008], [0.026, 0.0], [-0.022, 0.0], [-0.028, 0.004], [-0.028, 0.026]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.027, 0.03], [0.024, 0.008], [0.018, 0.006], [-0.016, 0.006], [-0.021, 0.01], [-0.021, 0.03]], 0.03, 'x'))
    body.append(tg)
    body.append(side([[0.03, 0.026], [0.06, 0.028], [0.09, -0.064], [0.086, -0.073], [0.058, -0.073], [0.046, -0.044], [0.04, -0.02], [0.03, 0.0]],
                     0.026, 'lp_grip', bevel=0.005, segs=3, angle=30))
    body.append(side([[0.056, -0.068], [0.087, -0.068], [0.09, -0.077], [0.084, -0.083], [0.058, -0.083], [0.055, -0.076]], 0.028, ACC, bevel=0.003))
    rail(body, 0.0935, 0.04, -0.17, 9, w=0.02)
    # charging tube (the handle slides on it)
    body.append(rod('lp_metal', 0.006, -0.03, -0.17, x=-0.016, y=0.077, seg=10, bevel=0.0008))
    # shroud: octagonal, vented, with a vertical foregrip under it
    sh = front(octagon(0.04, 0.04, bore), -0.172, -0.292, ACC, bevel=0.0022)
    cut(sh, rod('x', 0.015, -0.16, -0.3, y=bore, seg=8, flat=True))
    slotted(sh, (-1, 1), bore, -0.2, 0.05, 2, w=0.007, l=0.03)
    for i in range(3):
        cut(sh, box('x', 0.012, 0.008, 0.008, y=bore + 0.02, z=-0.19 - i * 0.04, bevel=0))
    body.append(sh)
    body.append(rod('lp_metal', 0.007, -0.17, -0.3, y=bore, seg=12, bevel=0.0006))
    body.append(side([[-0.19, 0.05], [-0.222, 0.05], [-0.226, -0.026], [-0.214, -0.032], [-0.198, -0.032], [-0.19, -0.026]], 0.022, 'lp_grip',
                     bevel=0.004, segs=3, angle=30))
    body.append(side([[-0.196, -0.028], [-0.224, -0.028], [-0.222, -0.04], [-0.198, -0.04]], 0.024, ACC, bevel=0.002))
    # flash hider (slotted) + accent crown
    fh = rod('lp_dark', 0.0105, -0.29, -0.338, y=bore, seg=8, flat=True, bevel=0.0015)
    for a in range(3):
        cut(fh, box('x', 0.003, 0.03, 0.03, y=bore, z=-0.326, rz=a * math.pi / 3, bevel=0))
    body.append(fh)
    body.append(rod(ACC, 0.0095, -0.337, -0.342, y=bore, seg=8, flat=True, bevel=0.001))
    # skeleton stock: two struts, a hinge block and a butt plate
    body.append(box('lp_body', 0.024, 0.06, 0.02, y=0.06, z=0.052, bevel=0.003))
    body.append(rod('lp_metal', 0.0055, 0.05, 0.218, y=0.08, seg=10, bevel=0.0008))
    body.append(rod('lp_metal', 0.0055, 0.05, 0.218, y=0.034, seg=10, bevel=0.0008))
    body.append(box(ACC, 0.032, 0.1, 0.012, y=0.054, z=0.216, bevel=0.003))
    body.append(box('lp_grip', 0.03, 0.092, 0.008, y=0.054, z=0.225, bevel=0.0025))
    red_dot(body, ACC, 0.123, 0.005, 0.0128, 0.0142, 0.045, -0.018, 0.094)
    parts = {'body': assemble('body', body)}
    # moving: stick mag (magSeat), side charging knob, bolt, trigger, selector
    mag = [side([[0.016, 0.008], [0.016, -0.16], [0.012, -0.166], [-0.034, -0.166], [-0.036, -0.16], [-0.036, 0.008]], 0.021, 'lp_dark', bevel=0.0022)]
    for sx in (-1, 1):
        mag.append(box('lp_dark', 0.003, 0.13, 0.008, x=sx * 0.011, y=-0.08, z=-0.01, bevel=0.001))
    mag.append(side([[0.019, -0.162], [0.019, -0.174], [0.014, -0.178], [-0.036, -0.178], [-0.04, -0.172], [-0.04, -0.162]], 0.025, ACC, bevel=0.0025))
    parts['magazine'] = assemble('magazine', mag)
    parts['charging'] = assemble('charging', [rod('lp_metal', 0.0078, -0.02, 0.02, x=-0.003, seg=10, bevel=0.001),
                                              box('lp_body', 0.02, 0.008, 0.01, x=-0.016, z=-0.012, bevel=0.0015),
                                              box(ACC, 0.008, 0.012, 0.014, x=-0.025, z=-0.012, bevel=0.002)])
    parts['bolt'] = assemble('bolt', [rod('lp_metal', 0.011, -0.0775, 0.0, seg=12, bevel=0.0012),
                                      box('lp_dark', 0.005, 0.005, 0.02, x=0.009, y=0.002, z=-0.035, bevel=0.0008)])
    ar = ar_moving()
    for k in ('charging', 'bolt'):
        bpy.data.objects.remove(ar.pop(k))
        parts[k].name = k
    parts.update(ar)
    return parts


# ------------------------------------------------------------------- pistol --
def pistol():
    ACC = 'lp_accent_pistol'
    body = []
    fr = side([[0.058, 0.014], [0.058, 0.025], [-0.127, 0.025], [-0.127, 0.011], [-0.04, 0.008], [-0.034, 0.012], [-0.006, 0.012],
               [0.004, 0.0], [0.022, -0.004]], 0.022, 'lp_body', bevel=0.0022)
    body.append(fr)
    # accessory rail under the dust cover
    for i in range(3):
        body.append(box('lp_body', 0.02, 0.004, 0.008, y=0.007, z=-0.07 - i * 0.016, bevel=0.0008))
    tg = side([[0.004, 0.004], [0.004, -0.032], [-0.03, -0.032], [-0.04, -0.024], [-0.04, 0.009], [-0.032, 0.009]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[-0.002, 0.012], [-0.002, -0.026], [-0.026, -0.026], [-0.033, -0.02], [-0.033, 0.012]], 0.03, 'x'))
    body.append(tg)
    # grip (raked) with a textured panel and an accent backstrap
    body.append(side([[0.016, 0.008], [0.058, 0.014], [0.086, -0.088], [0.078, -0.094], [0.046, -0.094], [0.036, -0.06],
                      [0.03, -0.034], [0.022, -0.026], [0.012, -0.004]], 0.028, 'lp_grip', bevel=0.004, segs=3, angle=30))
    for sx in (-1, 1):
        body.append(side([[0.03, -0.012], [0.054, -0.008], [0.072, -0.076], [0.05, -0.08], [0.04, -0.05]], 0.0025, 'lp_grip', cx=sx * 0.0141, bevel=0.0008))
    body.append(side([[0.058, 0.014], [0.066, 0.017], [0.093, -0.086], [0.086, -0.091]], 0.024, ACC, bevel=0.002))
    parts = {'body': assemble('body', body)}
    # slide (frame: slideRest = bore at rest): serrations, port, sights, slide-mounted reflex
    top = 0.014
    sl = side([[0.05, -0.01], [0.05, top - 0.004], [0.044, top], [-0.12, top], [-0.13, top - 0.008], [-0.13, -0.01]], 0.024, 'lp_metal', bevel=0.0022)
    for i in range(5):
        for sx in (-1, 1):
            cut(sl, box('x', 0.004, 0.016, 0.0022, x=sx * 0.012, y=0.002, z=0.042 - i * 0.0055, bevel=0))
            cut(sl, box('x', 0.004, 0.012, 0.0022, x=sx * 0.012, y=0.004, z=-0.1 - i * 0.0055, bevel=0))
    cut(sl, box('x', 0.012, 0.01, 0.03, x=0.012, y=0.006, z=-0.006, bevel=0))
    cut(sl, rod('x', 0.0062, -0.12, -0.14, seg=10))
    slide = [sl, box('lp_dark', 0.004, 0.009, 0.028, x=0.0095, y=0.006, z=-0.006, bevel=0),
             rod('lp_dark', 0.0062, -0.1, -0.128, seg=10, bevel=0.0006),
             box('lp_dark', 0.004, 0.006, 0.006, y=top + 0.003, z=-0.115, bevel=0.001)]
    oz = 0.02
    slide += [box('lp_body', 0.022, 0.006, 0.034, y=top + 0.003, z=oz, bevel=0.0015),
              box('lp_body', 0.0035, 0.02, 0.03, x=-0.0095, y=0.026, z=oz, bevel=0.001),
              box('lp_body', 0.0035, 0.02, 0.03, x=0.0095, y=0.026, z=oz, bevel=0.001),
              box(ACC, 0.0225, 0.0035, 0.032, y=0.0372, z=oz, bevel=0.001)]
    parts['slide'] = assemble('slide', slide)
    mag = [side([[0.016, 0.006], [0.016, -0.1], [-0.016, -0.1], [-0.016, 0.006]], 0.019, 'lp_dark', bevel=0.002),
           side([[0.02, -0.098], [0.02, -0.11], [0.016, -0.113], [-0.018, -0.113], [-0.02, -0.108], [-0.02, -0.098]], 0.023, ACC, bevel=0.002)]
    parts['magazine'] = assemble('magazine', mag)
    parts['trigger'] = assemble('trigger', [side([[0.004, 0.004], [0.004, -0.004], [0.0005, -0.014], [-0.004, -0.0205],
                                                  [-0.0062, -0.0185], [-0.0025, -0.009], [-0.0035, 0.004]], 0.0055, 'lp_metal', bevel=0.0008)])
    return parts


# ------------------------------------------------------------------ shotgun --
def shotgun():
    ACC = 'lp_accent_shotgun'
    body = []
    lower_rig(body, ACC)
    rc = side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.108], [-0.16, 0.108], [-0.17, 0.098], [-0.17, 0.056]], 0.036, 'lp_body', bevel=0.003)
    cut(rc, box('x', 0.012, 0.018, 0.05, x=0.02, y=0.08, z=-0.06))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.017, 0.048, x=0.0148, y=0.08, z=-0.06, bevel=0))
    for sx in (-1, 1):
        body.append(side([[-0.07, 0.098], [-0.15, 0.098], [-0.152, 0.07], [-0.07, 0.07]], 0.002, ACC, cx=sx * 0.0181, bevel=0.0008))
    body.append(box('lp_dark', 0.022, 0.003, 0.06, y=0.0545, z=-0.05, bevel=0))
    body.append(rod('lp_metal', 0.0118, -0.165, -0.535, y=0.088, seg=14, bevel=0.0008))
    body.append(rod('lp_dark', 0.0125, -0.165, -0.465, y=0.058, seg=12, bevel=0.0008))
    body.append(box('lp_body', 0.03, 0.05, 0.016, y=0.073, z=-0.47, bevel=0.003))
    body.append(rod('lp_dark', 0.0135, -0.53, -0.56, y=0.088, seg=12, bevel=0.0012))
    body.append(rod(ACC, 0.0138, -0.556, -0.56, y=0.088, seg=12, bevel=0.0008))
    body.append(ball(ACC, 0.003, y=0.104, z=-0.545))
    # vent rib on posts
    body.append(box('lp_metal', 0.009, 0.003, 0.37, y=0.1035, z=-0.35, bevel=0.0008))
    for i in range(6):
        body.append(box('lp_metal', 0.004, 0.004, 0.006, y=0.1005, z=-0.19 - i * 0.065, bevel=0))
    st = side([[0.05, 0.1], [0.236, 0.106], [0.236, 0.004], [0.2, 0.004], [0.13, 0.042], [0.05, 0.04]], 0.038, ACC, bevel=0.004, segs=2)
    body.append(st)
    body.append(box('lp_grip', 0.04, 0.104, 0.018, y=0.055, z=0.245, bevel=0.004, segs=2))
    red_dot(body, ACC, 0.142, -0.004, 0.0145, 0.016, 0.04, -0.024, 0.106)
    parts = {'body': assemble('body', body)}
    # pump (frame: pumpRest): ribbed sleeve round the magazine tube, action bar
    pump = [front(octagon(0.046, 0.042, -0.012), -0.085, 0.085, ACC, bevel=0.003)]
    for i in range(6):
        pump.append(front(octagon(0.049, 0.045, -0.012), 0.062 - i * 0.025, 0.07 - i * 0.025, 'lp_dark', bevel=0.001))
    pump.append(box('lp_dark', 0.006, 0.006, 0.12, x=0.022, y=0.0, z=-0.01, bevel=0.001))
    parts['pump'] = assemble('pump', pump)
    parts['magazine'] = assemble('magazine', [rod_y(ACC, 0.0105, 0.0, -0.055, seg=12, bevel=0.0008),
                                              rod_y('lp_metal', 0.0115, -0.054, -0.069, seg=12, bevel=0.0008)])
    parts.update(ar_moving(charging=False))
    return parts


# ------------------------------------------------------------------- sniper --
def sniper():
    ACC = 'lp_accent_sniper'
    bore = 0.075
    body = []
    lower_rig(body, ACC)
    rc = rod('lp_metal', 0.019, 0.05, -0.15, y=bore + 0.004, seg=16, bevel=0.0015)
    cut(rc, box('x', 0.012, 0.014, 0.05, x=0.02, y=bore + 0.008, z=-0.04))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.012, 0.048, x=0.0155, y=bore + 0.008, z=-0.04, bevel=0))
    body.append(box('lp_body', 0.034, 0.014, 0.2, y=0.062, z=-0.05, bevel=0.003))
    fe = side([[-0.15, 0.092], [-0.48, 0.092], [-0.5, 0.078], [-0.48, 0.05], [-0.15, 0.048]], 0.044, ACC, bevel=0.003)
    slotted(fe, (-1, 1), 0.07, -0.2, 0.075, 4, w=0.012, l=0.05, depth=0.006)
    body.append(fe)
    body.append(box('lp_metal', 0.022, 0.006, 0.18, y=0.095, z=-0.3, bevel=0.0012))
    body.append(rod('lp_metal', 0.0085, -0.725, -0.475, y=bore, seg=12, r1=0.0105, bevel=0.0008))
    br = box('lp_dark', 0.024, 0.03, 0.052, y=bore, z=-0.71, bevel=0.003)
    for i in range(3):
        cut(br, box('x', 0.04, 0.016, 0.008, y=bore, z=-0.695 - i * 0.015, bevel=0))
    body.append(br)
    body.append(box(ACC, 0.026, 0.032, 0.005, y=bore, z=-0.7355, bevel=0.0012))
    st = side([[0.05, 0.1], [0.236, 0.104], [0.236, 0.01], [0.215, 0.004], [0.16, 0.03], [0.13, 0.06], [0.1, 0.06], [0.05, 0.04]], 0.036, ACC,
              bevel=0.004, segs=2)
    body.append(st)
    body.append(box('lp_body', 0.028, 0.012, 0.09, y=0.11, z=0.17, bevel=0.003))
    body.append(box('lp_grip', 0.04, 0.1, 0.016, y=0.055, z=0.244, bevel=0.004, segs=2))
    # scope
    for z in (-0.075, 0.01):
        body.append(box('lp_body', 0.012, 0.03, 0.016, y=0.116, z=z, bevel=0.002))
    body.append(tube('lp_body', 0.0165, 0.0148, -0.11, 0.05, y=0.142, seg=20, bevel=0.0008))
    body.append(tube('lp_body', 0.025, 0.022, -0.165, -0.105, y=0.142, seg=20, bevel=0.0012))
    body.append(tube('lp_body', 0.024, 0.0148, -0.107, -0.101, y=0.142, seg=20, bevel=0.0008))
    body.append(tube('lp_body', 0.0195, 0.016, 0.045, 0.085, y=0.142, seg=20, bevel=0.001))
    body.append(tube(ACC, 0.0262, 0.022, -0.172, -0.164, y=0.142, seg=20, bevel=0.0008))
    body.append(rod_y('lp_metal', 0.008, 0.156, 0.172, z=-0.03, seg=12, bevel=0.001))
    body.append(rod_x('lp_metal', 0.008, 0.015, 0.031, y=0.142, z=-0.03, seg=12, bevel=0.001))
    parts = {'body': assemble('body', body)}
    # bolt handle (frame: boltHandlePivot): bolt body, arm, knob
    parts['boltHandle'] = assemble('boltHandle', [rod('lp_metal', 0.0085, -0.013, 0.037, seg=12, bevel=0.001),
                                                  box('lp_metal', 0.034, 0.006, 0.008, x=0.03, y=-0.008, rz=-0.5, bevel=0.001),
                                                  ball('lp_dark', 0.008, x=0.046, y=-0.018)])
    parts['magazine'] = assemble('magazine', [side([[0.026, 0.008], [0.026, -0.088], [-0.036, -0.088], [-0.036, 0.008]], 0.024, 'lp_dark', bevel=0.002),
                                              side([[0.028, -0.086], [0.028, -0.097], [0.024, -0.1], [-0.036, -0.1], [-0.04, -0.096], [-0.04, -0.086]], 0.028, ACC, bevel=0.002)])
    parts.update(ar_moving(charging=False))
    return parts


# ------------------------------------------------------ skin: GILDED EDGE --
def rifle_gilded():
    """GILDED EDGE rifle: a black rifle wrapped in mirror-gold knife blades, satin-gold
    hardware, white-gold energy channels and its own sight. Same rig as the rifle.
    Materials: lp_accent_rifle polished gold, lp_metal satin gold (hardware, moving parts),
    lp_body / lp_dark / lp_grip blacks, lp_glow energy. Rules from the game:
      - nothing forward of the optic rises above y 0.105 (it would show in the ADS window)
      - the handguard's lower half (z -0.15 .. -0.30) stays clear for the support hand
      - the blades flank the muzzle, never cover it (flash and tracers start there)
      - the sight's reticle is the viewmodel's, styled by the skin (skins.js reticle)"""
    ACC = 'lp_accent_rifle'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    bore = 0.075
    sy = 0.142
    body = []
    # ---- black core: receiver ----
    up = side([[0.056, 0.060], [0.056, 0.094], [0.047, 0.1036], [-0.146, 0.1036], [-0.146, 0.062], [-0.05, 0.058]], 0.032, 'lp_body', bevel=0.003)
    cut(up, box('x', 0.012, 0.015, 0.04, x=0.017, y=0.0795, z=-0.054))
    body.append(up)
    body.append(box('lp_dark', 0.004, 0.014, 0.038, x=0.0122, y=0.0795, z=-0.054, bevel=0))
    lo = side([[0.052, 0.059], [0.052, 0.036], [0.034, 0.030], [-0.016, 0.030], [-0.022, 0.006], [-0.128, 0.006],
               [-0.134, 0.040], [-0.140, 0.059]], 0.029, 'lp_body', bevel=0.003)
    body.append(lo)
    body.append(side([[-0.018, 0.016], [-0.016, 0.002], [-0.132, 0.002], [-0.13, 0.016]], 0.034, 'lp_body', bevel=0.003))
    # satin-gold inlay lines along the upper receiver, hex rivets
    for sx in (-1, 1):
        body.append(ribbon([[0.05, 0.0985], [-0.142, 0.0985]], 0.0022, SAT, cx=sx * 0.0163, th=0.0008))
        for z in (0.03, -0.11):
            body.append(hexbolt(SAT, sx * 0.016, 0.091, z, side=sx))
    tg = side([[0.050, 0.032], [0.050, 0.010], [0.040, 0.002], [-0.014, 0.002], [-0.022, 0.006], [-0.022, 0.032]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.042, 0.04], [0.038, 0.012], [0.030, 0.009], [-0.008, 0.009], [-0.014, 0.014], [-0.014, 0.04]], 0.03, 'x'))
    body.append(tg)
    body.append(side([[0.050, 0.032], [0.088, 0.036], [0.124, -0.062], [0.12, -0.072], [0.084, -0.072],
                      [0.07, -0.04], [0.064, -0.02], [0.054, -0.012], [0.05, 0.004]], 0.027, 'lp_grip', bevel=0.005, segs=3, angle=30))
    for sx in (-1, 1):   # satin side plates on the grip
        body.append(side([[0.066, 0.02], [0.084, 0.024], [0.108, -0.034], [0.098, -0.05], [0.078, -0.048], [0.07, -0.02]],
                         0.0016, SAT, cx=sx * 0.0138, bevel=0.0005))
    body.append(blade([[0.080, -0.064], [0.121, -0.066], [0.152, -0.100], [0.112, -0.088], [0.082, -0.084]], ACC, t=0.0145, e=0.006, d=0.004))
    # rail under the sight: black base, satin-gold teeth
    body.append(box('lp_body', 0.022, 0.007, 0.15, y=0.1005, z=-0.02, bevel=0.0012, segs=1))
    for i in range(6):
        body.append(box(SAT, 0.024, 0.0035, 0.012, y=0.1055, z=0.044 - i * 0.0235, bevel=0.0008, segs=1))
    body.append(rod('lp_dark', 0.0155, 0.05, 0.19, y=bore, seg=16, bevel=0.002))
    body.append(rod(SAT, 0.0185, 0.054, 0.064, y=bore, seg=8, flat=True, bevel=0.0012))
    # ---- stock: swept black body, satin spine, gold cheek blade past the butt, spur below ----
    st = side([[0.122, 0.096], [0.2, 0.104], [0.25, 0.112], [0.257, 0.104], [0.252, 0.012], [0.238, 0.0], [0.2, 0.026],
               [0.158, 0.048], [0.122, 0.054]], 0.03, 'lp_body', bevel=0.003)
    cut(st, side([[0.168, 0.084], [0.226, 0.092], [0.226, 0.03], [0.205, 0.032]], 0.05, 'x'))
    body.append(st)
    body.append(box('lp_grip', 0.034, 0.1, 0.012, y=0.056, z=0.257, bevel=0.003, segs=2))
    body.append(blade([[0.10, 0.100], [0.16, 0.1045], [0.236, 0.112], [0.322, 0.127], [0.244, 0.0975], [0.16, 0.092], [0.11, 0.092]],
                      ACC, t=0.0195, e=0.006, d=0.006))
    body.append(blade([[0.14, 0.1045], [0.2, 0.111], [0.27, 0.1215], [0.21, 0.1075], [0.15, 0.1015]], SAT, t=0.0105, e=0.003, d=0.003))
    body.append(blade([[0.188, 0.036], [0.236, 0.012], [0.31, -0.036], [0.246, -0.002], [0.198, 0.022]], ACC, t=0.012, e=0.004, d=0.005))
    # ---- handguard: black octagon, slotted underneath; glowing chevrons on top ----
    hg = front([(-0.0092, 0.0972), (0.0092, 0.0972), (0.0222, 0.0840), (0.0222, 0.0660), (0.0092, 0.0528),
                (-0.0092, 0.0528), (-0.0222, 0.0660), (-0.0222, 0.0840)], -0.14, -0.386, 'lp_body', bevel=0.0025)
    cut(hg, rod('x', 0.017, -0.13, -0.4, y=bore, seg=8, flat=True))
    for i in range(3):
        cut(hg, box('x', 0.008, 0.02, 0.04, y=0.056, z=-0.19 - i * 0.07, bevel=0))
    body.append(hg)
    for i in range(3):
        z = -0.20 - i * 0.05
        body.append(blade([[z + 0.012, 0.0], [z - 0.008, 0.0068], [z - 0.004, 0.0068], [z + 0.016, 0.0], [z - 0.004, -0.0068], [z - 0.008, -0.0068]],
                          GLOW, cx=0.0975, t=0.0006, e=0.0004, d=0.0008, axis='y'))
    body.append(rod(SAT, 0.0205, -0.132, -0.146, y=bore, seg=12, bevel=0.0012))
    # barrel, black bridge with satin cap tying the blade fronts together, ported muzzle with a gold crown
    body.append(rod('lp_dark', 0.0072, -0.13, -0.47, y=bore, seg=12, bevel=0.0006))
    body.append(box('lp_body', 0.046, 0.016, 0.034, y=0.087, z=-0.412, bevel=0.003))
    body.append(box(SAT, 0.03, 0.003, 0.026, y=0.0955, z=-0.412, bevel=0.001))
    br = rod('lp_dark', 0.0118, -0.463, -0.499, y=bore, seg=8, flat=True, bevel=0.0018)
    for i in range(3):
        cut(br, box('x', 0.04, 0.007, 0.0055, y=bore + 0.001, z=-0.47 - i * 0.0095, bevel=0))
    body.append(br)
    body.append(rod(ACC, 0.0106, -0.497, -0.504, y=bore, seg=8, flat=True, bevel=0.001))
    body.append(rod(SAT, 0.0122, -0.46, -0.464, y=bore, seg=8, flat=True, bevel=0.0006))
    # ---- sight: angular black housing around a round bore, gold bezels, a glowing ring at the eye end,
    #      swept wings, gold hood ----
    body.append(side([[0.018, 0.1], [0.018, 0.12], [0.008, 0.1257], [-0.02, 0.1257], [-0.024, 0.12], [-0.024, 0.1]], 0.018, 'lp_body', bevel=0.002))
    for sx in (-1, 1):
        body.append(hexbolt(SAT, sx * 0.009, 0.112, -0.003, r=0.0022, side=sx))
    shell = [(-0.011, 0.0205), (0.011, 0.0205), (0.0215, 0.0115), (0.0215, -0.009), (0.012, -0.0195), (-0.012, -0.0195),
             (-0.0215, -0.009), (-0.0215, 0.0115)]
    body.append(frame_tube('lp_body', shell, 0.0158, -0.037, 0.024, y=sy, seg=32, bevel=0.0012))
    body.append(tube(ACC, 0.0181, 0.0158, 0.0235, 0.0272, y=sy, seg=32, bevel=0.0006))
    body.append(tube(GLOW, 0.01635, 0.0158, 0.0270, 0.0282, y=sy, seg=32, bevel=0))
    body.append(tube(ACC, 0.0198, 0.0158, -0.045, -0.0365, y=sy, seg=32, bevel=0.0008))
    for sx in (-1, 1):   # swept wings off the housing's sides, just below the sight line
        body.append(blade([[-0.034, sx * 0.0212], [-0.004, sx * 0.0212], [0.016, sx * 0.0286], [-0.002, sx * 0.0252], [-0.03, sx * 0.0234]],
                          ACC, cx=sy - 0.0045, t=0.0011, e=0.0004, d=0.0012, axis='y'))
    body.append(blade([[0.028, 0.1612], [0.0, 0.1685], [-0.03, 0.1725], [-0.05, 0.1745], [-0.04, 0.1615]], ACC, t=0.006, e=0.002, d=0.003))
    body.append(ribbon([[0.014, 0.1648], [-0.032, 0.1688]], 0.0018, GLOW, cx=0.0062, th=0.0006))
    body.append(ribbon([[0.014, 0.1648], [-0.032, 0.1688]], 0.0018, GLOW, cx=-0.0062, th=0.0006))
    body.append(rod_x(SAT, 0.0042, 0.021, 0.0255, y=sy + 0.0062, z=-0.008, seg=6, bevel=0.0006))
    for sx in (-1, 1):
        # receiver armour: two layers wrapping the lower receiver, swept back past the grip
        body.append(blade([[-0.168, 0.050], [-0.13, 0.0615], [-0.06, 0.0625], [0.0, 0.0655], [0.078, 0.076],
                           [0.034, 0.052], [-0.018, 0.0355], [-0.12, 0.0335]],
                          ACC, cx=sx * 0.0178, t=0.0028, e=0.0006, d=0.0035))
        body.append(blade([[-0.05, 0.0585], [0.012, 0.0615], [0.064, 0.0705], [0.022, 0.0515], [-0.03, 0.0465]],
                          SAT, cx=sx * 0.0212, t=0.0011, e=0.0004, d=0.0016))
        body.append(ribbon([[-0.14, 0.0455], [-0.03, 0.0465], [0.03, 0.058]], 0.0018, GLOW, cx=sx * 0.0209, th=0.0008))
        # hero blade along the handguard's upper half, past the muzzle to a point; two layers over it
        body.append(blade([[-0.098, 0.084], [-0.13, 0.0975], [-0.30, 0.1005], [-0.44, 0.0975], [-0.598, 0.086],
                           [-0.50, 0.071], [-0.405, 0.061], [-0.33, 0.0745], [-0.14, 0.0765]],
                          ACC, cx=sx * 0.0248, t=0.0038, e=0.0009, d=0.0045))
        body.append(blade([[-0.104, 0.0905], [-0.16, 0.0995], [-0.372, 0.0975], [-0.21, 0.0868], [-0.124, 0.0848]],
                          ACC, cx=sx * 0.0294, t=0.0018, e=0.0005, d=0.0025))
        body.append(blade([[-0.42, 0.0905], [-0.47, 0.0935], [-0.566, 0.0872], [-0.5, 0.0818], [-0.44, 0.0835]],
                          SAT, cx=sx * 0.0291, t=0.0014, e=0.0004, d=0.0018))
        body.append(ribbon([[-0.118, 0.0817], [-0.34, 0.0817], [-0.40, 0.0805], [-0.548, 0.0782]], 0.0026, GLOW, cx=sx * 0.0289))
        body.append(ribbon([[-0.335, 0.0505], [-0.43, 0.0505], [-0.535, 0.055]], 0.003, GLOW, cx=sx * 0.0078))
    body.append(blade([[-0.31, 0.056], [-0.405, 0.055], [-0.578, 0.059], [-0.46, 0.041], [-0.392, 0.03], [-0.372, 0.006],
                       [-0.352, 0.032], [-0.322, 0.046]], ACC, t=0.0068, e=0.002, d=0.0035))
    parts = {'body': assemble('body', body)}

    # magazine (frame: magSeat): gold frame around a black core, a glow line in the window, satin ribs
    mag = [side([[0.026, 0.006], [0.026, -0.08], [0.014, -0.14], [0.002, -0.172], [-0.052, -0.164], [-0.042, -0.13],
                 [-0.036, -0.075], [-0.036, 0.006]], 0.021, 'lp_dark', bevel=0.002)]
    fr = side([[0.030, 0.008], [0.030, -0.08], [0.017, -0.145], [0.004, -0.18], [-0.058, -0.17], [-0.046, -0.13],
               [-0.040, -0.075], [-0.040, 0.008]], 0.026, ACC, bevel=0.0025)
    cut(fr, side([[0.017, -0.012], [0.017, -0.085], [0.006, -0.13], [-0.026, -0.124], [-0.026, -0.075], [-0.026, -0.012]], 0.05, 'x'))
    mag.append(fr)
    for sx in (-1, 1):
        mag.append(ribbon([[-0.004, -0.02], [-0.004, -0.08], [-0.012, -0.118]], 0.0026, GLOW, cx=sx * 0.0109, th=0.0008))
        for i in range(3):
            mag.append(box(SAT, 0.0014, 0.0035, 0.01, x=sx * 0.0137, y=-0.03 - i * 0.03, z=0.024, bevel=0.0004))
    mag.append(blade([[0.016, -0.172], [0.006, -0.19], [-0.07, -0.184], [-0.06, -0.168]], ACC, t=0.0145, e=0.005, d=0.004))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving())
    return parts


def gilded_lower(body, ACC, SAT):
    """GILDED EDGE lower half (shotgun, sniper): black lower receiver and guard, black grip
    with satin side plates, a gold blade at the grip heel. Same outline as the rifle rig."""
    body.append(side([[0.052, 0.059], [0.052, 0.036], [0.034, 0.030], [-0.016, 0.030], [-0.022, 0.006], [-0.128, 0.006],
                      [-0.134, 0.040], [-0.140, 0.059]], 0.029, 'lp_body', bevel=0.003))
    body.append(side([[-0.018, 0.016], [-0.016, 0.002], [-0.132, 0.002], [-0.13, 0.016]], 0.034, 'lp_body', bevel=0.003))
    tg = side([[0.050, 0.032], [0.050, 0.010], [0.040, 0.002], [-0.014, 0.002], [-0.022, 0.006], [-0.022, 0.032]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.042, 0.04], [0.038, 0.012], [0.030, 0.009], [-0.008, 0.009], [-0.014, 0.014], [-0.014, 0.04]], 0.03, 'x'))
    body.append(tg)
    body.append(side([[0.050, 0.032], [0.088, 0.036], [0.124, -0.062], [0.12, -0.072], [0.084, -0.072],
                      [0.07, -0.04], [0.064, -0.02], [0.054, -0.012], [0.05, 0.004]], 0.027, 'lp_grip', bevel=0.005, segs=3, angle=30))
    for sx in (-1, 1):
        body.append(side([[0.066, 0.02], [0.084, 0.024], [0.108, -0.034], [0.098, -0.05], [0.078, -0.048], [0.07, -0.02]],
                         0.0016, SAT, cx=sx * 0.0138, bevel=0.0005))
    body.append(blade([[0.080, -0.064], [0.121, -0.066], [0.152, -0.100], [0.112, -0.088], [0.082, -0.084]], ACC, t=0.0145, e=0.006, d=0.004))


def gilded_stock(body, ACC, SAT, top=0.104):
    """GILDED EDGE stock: swept black body with a window, rubber pad, gold cheek blade past the
    butt, satin spine, gold spur below. `top` = height of the stock's front top edge."""
    st = side([[0.05, top], [0.2, top + 0.004], [0.25, 0.112], [0.257, 0.104], [0.252, 0.012], [0.238, 0.0], [0.2, 0.024],
               [0.13, 0.042], [0.05, 0.042]], 0.032, 'lp_body', bevel=0.003)
    cut(st, side([[0.158, 0.086], [0.224, 0.093], [0.224, 0.03], [0.196, 0.034], [0.158, 0.054]], 0.05, 'x'))
    body.append(st)
    body.append(box('lp_grip', 0.036, 0.1, 0.012, y=0.056, z=0.257, bevel=0.003, segs=2))
    body.append(blade([[0.10, top - 0.004], [0.16, top + 0.0005], [0.236, 0.112], [0.322, 0.127], [0.244, 0.0975], [0.16, top - 0.012],
                       [0.11, top - 0.012]], ACC, t=0.0195, e=0.006, d=0.006))
    body.append(blade([[0.14, top + 0.0005], [0.2, top + 0.007], [0.27, 0.1215], [0.21, top + 0.0035], [0.15, top - 0.0025]], SAT,
                      t=0.0105, e=0.003, d=0.003))
    body.append(blade([[0.188, 0.036], [0.236, 0.012], [0.31, -0.036], [0.246, -0.002], [0.198, 0.022]], ACC, t=0.012, e=0.004, d=0.005))


def gilded_dot(body, ACC, SAT, GLOW, sy, base):
    """GILDED EDGE red-dot: angular black housing round a clean round bore, gold bezels, glow eye
    ring, slim gold wings below the sight line, gold hood fin with glow lines (the rifle's sight)."""
    body.append(side([[0.018, base], [0.018, 0.12], [0.008, 0.1257], [-0.02, 0.1257], [-0.024, 0.12], [-0.024, base]], 0.018, 'lp_body', bevel=0.002))
    for sx in (-1, 1):
        body.append(hexbolt(SAT, sx * 0.009, 0.112, -0.003, r=0.0022, side=sx))
    shell = [(-0.011, 0.0205), (0.011, 0.0205), (0.0215, 0.0115), (0.0215, -0.009), (0.012, -0.0195), (-0.012, -0.0195),
             (-0.0215, -0.009), (-0.0215, 0.0115)]
    body.append(frame_tube('lp_body', shell, 0.0158, -0.037, 0.024, y=sy, seg=32, bevel=0.0012))
    body.append(tube(ACC, 0.0181, 0.0158, 0.0235, 0.0272, y=sy, seg=32, bevel=0.0006))
    body.append(tube(GLOW, 0.01635, 0.0158, 0.0270, 0.0282, y=sy, seg=32, bevel=0))
    body.append(tube(ACC, 0.0198, 0.0158, -0.045, -0.0365, y=sy, seg=32, bevel=0.0008))
    for sx in (-1, 1):
        body.append(blade([[-0.034, sx * 0.0212], [-0.004, sx * 0.0212], [0.016, sx * 0.0286], [-0.002, sx * 0.0252], [-0.03, sx * 0.0234]],
                          ACC, cx=sy - 0.0045, t=0.0011, e=0.0004, d=0.0012, axis='y'))
    body.append(blade([[0.028, 0.1612], [0.0, 0.1685], [-0.03, 0.1725], [-0.05, 0.1745], [-0.04, 0.1615]], ACC, t=0.006, e=0.002, d=0.003))
    for sx in (-1, 1):
        body.append(ribbon([[0.014, 0.1648], [-0.032, 0.1688]], 0.0018, GLOW, cx=sx * 0.0062, th=0.0006))
    body.append(rod_x(SAT, 0.0042, 0.021, 0.0255, y=sy + 0.0062, z=-0.008, seg=6, bevel=0.0006))


def shotgun_gilded():
    """GILDED EDGE shotgun: black pump gun, gold axe-head plates on the receiver, a pump
    wrapped in gold scales, twin gold fangs at the muzzle, the rifle's gilded red-dot.
    Same rig as the shotgun. Rules: nothing forward of the sight rises above y 0.105;
    the pump (pumpRest, slides back PUMP_TRAVEL 0.075) keeps its sleeve free (x +-0.025,
    y 0.04..0.085); the fangs flank the muzzle, never cover it."""
    ACC = 'lp_accent_shotgun'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    by = 0.088          # barrel axis
    body = []
    gilded_lower(body, ACC, SAT)
    # ---- receiver: black, top sloping down toward the front, port on the right ----
    rc = side([[0.055, 0.056], [0.055, 0.1], [0.046, 0.108], [-0.02, 0.108], [-0.165, 0.1], [-0.172, 0.094], [-0.172, 0.056]],
              0.038, 'lp_body', bevel=0.003)
    cut(rc, box('x', 0.012, 0.018, 0.05, x=0.021, y=0.08, z=-0.06))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.017, 0.048, x=0.0158, y=0.08, z=-0.06, bevel=0))
    body.append(box('lp_dark', 0.022, 0.003, 0.06, y=0.0545, z=-0.05, bevel=0))
    for sx in (-1, 1):
        body.append(ribbon([[0.05, 0.1015], [-0.02, 0.1015], [-0.16, 0.0945]], 0.0022, SAT, cx=sx * 0.0193, th=0.0008))
        for z in (0.03, -0.13):
            body.append(hexbolt(SAT, sx * 0.019, 0.093 if z > 0 else 0.088, z, side=sx))
        # axe head: a gold crescent wrapping the receiver's lower side, its edge sweeping up behind
        # the port and forward into a hook above the pump
        body.append(blade([[0.056, 0.058], [0.062, 0.084], [0.05, 0.1035], [0.026, 0.0985], [0.004, 0.0705], [-0.1, 0.0675],
                           [-0.162, 0.0745], [-0.192, 0.0965], [-0.222, 0.1012], [-0.18, 0.0862], [-0.168, 0.0575],
                           [-0.1, 0.0535], [0.0, 0.0535]], ACC, cx=sx * 0.0207, t=0.0028, e=0.0006, d=0.0035))
        body.append(blade([[0.044, 0.064], [0.048, 0.082], [0.04, 0.0955], [0.024, 0.0905], [0.01, 0.068]],
                          SAT, cx=sx * 0.0241, t=0.0011, e=0.0004, d=0.0016))
        body.append(ribbon([[-0.15, 0.0625], [-0.06, 0.0605], [0.008, 0.0625]], 0.0018, GLOW, cx=sx * 0.0237, th=0.0008))
    # ---- barrel and magazine tube (black), barrel band with a satin cap ----
    body.append(rod('lp_dark', 0.0118, -0.165, -0.535, y=by, seg=14, bevel=0.0008))
    body.append(rod('lp_dark', 0.0125, -0.165, -0.465, y=0.058, seg=12, bevel=0.0008))
    body.append(rod(SAT, 0.0132, -0.462, -0.472, y=0.058, seg=12, flat=True, bevel=0.0008))
    body.append(box('lp_body', 0.034, 0.052, 0.02, y=0.073, z=-0.478, bevel=0.003))
    body.append(box(SAT, 0.036, 0.004, 0.012, y=0.073, z=-0.478, bevel=0.001))
    # vent rib: black, on satin posts
    body.append(box('lp_body', 0.009, 0.003, 0.36, y=0.1032, z=-0.345, bevel=0.0008))
    for i in range(6):
        body.append(box(SAT, 0.005, 0.004, 0.006, y=0.1003, z=-0.19 - i * 0.065, bevel=0))
    # ---- side blades along the barrel, above the pump; a gold layer and a glow line over them ----
    for sx in (-1, 1):
        body.append(blade([[-0.168, 0.0875], [-0.2, 0.1008], [-0.36, 0.1028], [-0.46, 0.1002], [-0.505, 0.0925],
                           [-0.45, 0.0868], [-0.36, 0.0872], [-0.2, 0.0868]], ACC, cx=sx * 0.0205, t=0.0032, e=0.0008, d=0.004))
        body.append(blade([[-0.21, 0.0975], [-0.26, 0.1012], [-0.40, 0.1005], [-0.30, 0.0962], [-0.23, 0.0948]],
                          SAT, cx=sx * 0.0241, t=0.0011, e=0.0004, d=0.0015))
        body.append(ribbon([[-0.2, 0.0905], [-0.36, 0.091], [-0.47, 0.0918]], 0.0022, GLOW, cx=sx * 0.0239))
    # ---- muzzle: ported black brake, gold crown, twin fangs flanking it ----
    br = rod('lp_dark', 0.0142, -0.527, -0.562, y=by, seg=8, flat=True, bevel=0.0018)
    for i in range(3):
        cut(br, box('x', 0.04, 0.007, 0.006, y=by + 0.001, z=-0.534 - i * 0.0095, bevel=0))
    body.append(br)
    body.append(rod(ACC, 0.0128, -0.56, -0.566, y=by, seg=8, flat=True, bevel=0.001))
    body.append(rod(SAT, 0.0148, -0.522, -0.527, y=by, seg=8, flat=True, bevel=0.0006))
    for sx in (-1, 1):
        body.append(blade([[-0.495, 0.1032], [-0.548, 0.1005], [-0.585, 0.093], [-0.632, 0.0745], [-0.592, 0.0775],
                           [-0.556, 0.0735], [-0.52, 0.0715], [-0.498, 0.08]], ACC, cx=sx * 0.0178, t=0.0034, e=0.0008, d=0.0038))
        body.append(ribbon([[-0.505, 0.0915], [-0.55, 0.0895], [-0.585, 0.083]], 0.0018, GLOW, cx=sx * 0.0215, th=0.0008))
    # keel under the barrel band
    body.append(blade([[-0.44, 0.048], [-0.48, 0.047], [-0.54, 0.054], [-0.5, 0.036], [-0.468, 0.022], [-0.452, 0.034]],
                      ACC, t=0.006, e=0.002, d=0.0032))
    gilded_stock(body, ACC, SAT, top=0.106)
    gilded_dot(body, ACC, SAT, GLOW, 0.142, 0.106)
    parts = {'body': assemble('body', body)}

    # pump (frame: pumpRest): black sleeve wrapped in gold scales, glow line below, satin action bar
    pump = [front(octagon(0.046, 0.042, -0.012), -0.085, 0.085, 'lp_body', bevel=0.003)]
    for i in range(4):
        z = 0.062 - i * 0.04
        for sx in (-1, 1):
            pump.append(blade([[z + 0.018, 0.0045], [z - 0.008, 0.0045], [z - 0.026, -0.009], [z - 0.008, -0.0245],
                               [z + 0.018, -0.0245], [z + 0.004, -0.009]], ACC, cx=sx * 0.0235, t=0.0022, e=0.0006, d=0.0028))
    for sx in (-1, 1):
        pump.append(ribbon([[0.08, -0.0285], [-0.08, -0.0285]], 0.0018, GLOW, cx=sx * 0.0206, th=0.0008))
    pump.append(front(octagon(0.05, 0.046, -0.012), 0.078, 0.086, SAT, bevel=0.001))
    pump.append(front(octagon(0.05, 0.046, -0.012), -0.086, -0.078, SAT, bevel=0.001))
    pump.append(box(SAT, 0.006, 0.006, 0.12, x=0.022, y=0.0, z=-0.01, bevel=0.001))
    parts['pump'] = assemble('pump', pump)
    # shell (frame: magSeat): black hull, glow band, satin-gold base
    parts['magazine'] = assemble('magazine', [rod_y('lp_dark', 0.0105, 0.0, -0.055, seg=12, bevel=0.0008),
                                              rod_y(GLOW, 0.0108, -0.014, -0.02, seg=12, bevel=0),
                                              rod_y(SAT, 0.0115, -0.054, -0.069, seg=12, bevel=0.0008)])
    parts.update(ar_moving(charging=False))
    return parts


def sniper_gilded():
    """GILDED EDGE sniper, traced from its model sheet (side, top, 3/4, close-ups): a black bolt
    gun carried by sculpted gold forms - a long faceted shroud over the barrel, a swooping forend
    with a glow channel and a fin below, split spear heads at the muzzle, a beaked gold scope
    hood over a glowing lens, gold crests and a blade under the skeleton stock, a gold pommel.
    Same rig as the sniper. Sheet pixels -> game: ZF (front of the magazine), ZR (rear),
    Y (heights, bore = sheet y 258), SZ/SY (the scope, centred on the sight line)."""
    ACC = 'lp_accent_sniper'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    ZF = lambda px: -0.74 + (px - 200) / 1300
    ZR = lambda px: -0.022 + (px - 1240) / 1505
    Y = lambda py: 0.075 + (258 - py) / 1400
    SZ = lambda px: -0.2 + (px - 880) / 1400
    SY = lambda py: 0.142 + (175 - py) / 1400
    bore = 0.075
    sy = 0.142
    body = []
    # ---- lower: black lower receiver, guard and grip, gold pommel ----
    body.append(side([[0.052, 0.059], [0.052, 0.036], [0.034, 0.030], [-0.016, 0.030], [-0.022, 0.006], [-0.128, 0.006],
                      [-0.134, 0.040], [-0.140, 0.059]], 0.029, 'lp_body', bevel=0.003))
    body.append(side([[-0.018, 0.016], [-0.016, 0.002], [-0.132, 0.002], [-0.13, 0.016]], 0.034, 'lp_body', bevel=0.003))
    tg = side([[0.050, 0.032], [0.050, 0.010], [0.040, 0.002], [-0.014, 0.002], [-0.022, 0.006], [-0.022, 0.032]], 0.011, 'lp_body', bevel=0.002)
    cut(tg, side([[0.042, 0.04], [0.038, 0.012], [0.030, 0.009], [-0.008, 0.009], [-0.014, 0.014], [-0.014, 0.04]], 0.03, 'x'))
    body.append(tg)
    body.append(side([[0.050, 0.032], [0.088, 0.036], [0.124, -0.062], [0.12, -0.072], [0.084, -0.072],
                      [0.07, -0.04], [0.064, -0.02], [0.054, -0.012], [0.05, 0.004]], 0.027, 'lp_grip', bevel=0.005, segs=3, angle=30))
    for sx in (-1, 1):   # textured side panels
        body.append(side([[0.068, 0.014], [0.086, 0.018], [0.11, -0.044], [0.1, -0.058], [0.082, -0.056], [0.072, -0.026]],
                         0.0014, 'lp_dark', cx=sx * 0.0137, bevel=0.0005))
    body.append(blade([[0.078, -0.064], [0.122, -0.064], [0.162, -0.042], [0.134, -0.076], [0.094, -0.09], [0.078, -0.08]],
                      ACC, t=0.0145, e=0.005, d=0.004))
    # ---- action: black round receiver, dark collars, bolt port on the right; rail with gold inlays ----
    rc = rod('lp_body', 0.0165, 0.055, -0.19, y=bore + 0.004, seg=16, bevel=0.0015)
    cut(rc, box('x', 0.012, 0.014, 0.05, x=0.018, y=bore + 0.008, z=-0.04))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.012, 0.048, x=0.0135, y=bore + 0.008, z=-0.04, bevel=0))
    for z0, z1 in ((-0.19, -0.176), (0.04, 0.055)):
        body.append(rod('lp_dark', 0.0176, z0, z1, y=bore + 0.004, seg=16, bevel=0.001))
    body.append(box('lp_body', 0.03, 0.014, 0.2, y=0.062, z=-0.05, bevel=0.003))
    body.append(box('lp_body', 0.02, 0.006, 0.19, y=0.0985, z=-0.065, bevel=0.0012))
    for z in (-0.112, -0.012):
        body.append(box(ACC, 0.0215, 0.0022, 0.03, y=0.1018, z=z, bevel=0.0006, segs=1))
    # ---- barrel: black, a collar near the front, short muzzle between the spear heads ----
    body.append(rod('lp_dark', 0.0072, -0.71, -0.19, y=bore, seg=12, bevel=0.0006))
    body.append(rod('lp_dark', 0.0088, ZF(332), ZF(346), y=bore, seg=12, bevel=0.0008))
    body.append(rod('lp_dark', 0.0092, ZF(195), ZF(248), y=bore, seg=8, flat=True, bevel=0.0012))
    # ---- spear heads at the muzzle: one above, a split pair below (flanking the bore) ----
    body.append(loft([(ZF(100), 0.0832, 0.0828, 0.0005), (ZF(245), Y(236), 0.0815, 0.014),
                      (ZF(336), 0.1007, 0.0818, 0.009), (ZF(342), 0.0995, 0.0822, 0.006)], ACC, kt=0.15, rm=0.4, kb=0.3))
    for sx in (-1, 1):
        c = sx * 0.0068
        body.append(loft([(ZF(100), 0.0672, 0.0668, 0.0005, c), (ZF(245), 0.0688, 0.0593, 0.0075, c * 1.2),
                          (ZF(336), 0.0682, 0.0493, 0.0058, c * 1.6), (ZF(342), 0.0678, 0.0505, 0.004, c * 1.6)],
                         ACC, kt=0.3, rm=0.55, kb=0.12))
    # ---- upper shroud: a long faceted blade over the barrel, widest in front of the scope ----
    body.append(loft([(ZF(245), 0.0835, 0.0829, 0.0005), (ZF(400), Y(238), 0.0828, 0.0107), (ZF(550), Y(232), 0.083, 0.018),
                      (ZF(700), Y(225), 0.0835, 0.021), (ZF(820), Y(212), 0.087, 0.024), (ZF(870), Y(205), 0.096, 0.02),
                      (ZF(896), Y(209) + 0.0004, Y(209), 0.0006)], ACC, kt=0.12, rm=0.3, kb=0.85))
    # ---- forend: the swooping gold body under the action, glow channel along its ridge, fin below ----
    FE = [(ZF(440), Y(280) + 0.0004, Y(280), 0.0006), (ZF(520), Y(272), Y(286), 0.008), (ZF(600), Y(268), Y(300), 0.014),
          (ZF(700), Y(262), Y(305), 0.019), (ZF(800), Y(258), Y(315), 0.021), (ZF(900), Y(255), Y(328), 0.022),
          (ZF(960), Y(253), Y(345), 0.022), (ZF(1000), Y(252), Y(336), 0.021), (ZF(1040), Y(251), Y(310), 0.019)]
    FK = dict(kt=0.55, rm=0.6, kb=0.35)
    body.append(loft(FE, ACC, **FK))

    def surf_x(st, z, y, k):
        """x of the loft's side face at (z, y), for laying a channel on it."""
        for a, b in zip(st, st[1:]):
            if b[0] <= z <= a[0] or a[0] <= z <= b[0]:
                u = (z - a[0]) / (b[0] - a[0])
                yt, yb, hw = (a[i] + u * (b[i] - a[i]) for i in (1, 2, 3))
                ym = yb + k['rm'] * (yt - yb)
                if y >= ym:
                    return hw - hw * (1 - k['kt']) * (y - ym) / max(yt - ym, 1e-6)
                return hw - hw * (1 - k['kb']) * (ym - y) / max(ym - yb, 1e-6)
        return 0.0
    for sx in (-1, 1):
        path = [(ZF(640), Y(266)), (ZF(700), Y(266)), (ZF(765), Y(266)), (ZF(790), Y(275)), (ZF(820), Y(286)),
                (ZF(880), Y(290)), (ZF(940), Y(290))]
        pts = [(sx * (surf_x(FE, z, y, FK) + 0.0006), y, z) for z, y in path]
        body.append(strip3(pts, 0.0026, GLOW))
        # a thin gold blade running back along the action from the forend
        body.append(blade([[-0.24, 0.0742], [-0.17, 0.0806], [-0.04, 0.0818], [-0.008, 0.0832], [-0.06, 0.0768], [-0.17, 0.0738]],
                          ACC, cx=sx * 0.0192, t=0.0026, e=0.0006, d=0.003))
    body.append(blade([[ZF(512), Y(292)], [ZF(618), Y(300)], [ZF(601), Y(349)]], ACC, t=0.005, e=0.0012, d=0.003))
    body.append(box('lp_body', 0.024, 0.016, 0.034, y=Y(278), z=ZF(567), bevel=0.002))
    for sx in (-1, 1):
        body.append(hexbolt(SAT, sx * 0.012, Y(278), ZF(567), r=0.0024, side=sx))
    # ---- stock: black skeleton (beam, brace, concave butt), gold crests on top, a blade under the butt ----
    st = side([[0.035, 0.0705], [0.228, 0.0705], [0.252, 0.0775], [0.24, 0.032], [0.262, -0.044], [0.24, -0.041], [0.222, 0.0],
               [0.206, 0.025], [0.12, 0.033], [0.095, 0.028], [0.075, 0.04], [0.052, 0.05], [0.035, 0.05]], 0.028, 'lp_body', bevel=0.0025)
    cut(st, side([[0.112, 0.058], [0.214, 0.058], [0.206, 0.034], [0.125, 0.041]], 0.05, 'x'))
    body.append(st)
    body.append(loft([(ZR(1475), 0.0712, 0.0702, 0.003), (0.16, 0.088, 0.0705, 0.014), (0.19, 0.0965, 0.071, 0.018),
                      (0.23, 0.093, 0.076, 0.012), (ZR(1655), 0.0895, 0.0885, 0.0008)], ACC, kt=0.12, rm=0.35, kb=0.9))
    body.append(loft([(0.18, 0.0745, 0.0705, 0.004), (0.215, 0.0885, 0.0705, 0.017), (0.255, 0.0925, 0.072, 0.016),
                      (ZR(1705), 0.0938, 0.0928, 0.0008)], ACC, kt=0.12, rm=0.35, kb=0.9))
    body.append(loft([(0.168, 0.0075, 0.0035, 0.004), (0.205, 0.0005, -0.009, 0.012), (0.245, -0.018, -0.028, 0.011),
                      (ZR(1705), Y(425) + 0.0004, Y(425), 0.0008)], ACC, kt=0.2, rm=0.55, kb=0.2))
    # ---- scope: black tube, a beaked gold hood and jaw round a glowing lens, gold fins at the eyepiece ----
    for z in (-0.09, -0.025):
        body.append(side([[z + 0.009, 0.1015], [z + 0.009, 0.122], [z + 0.004, 0.128], [z - 0.008, 0.128], [z - 0.011, 0.122],
                          [z - 0.011, 0.1015]], 0.014, 'lp_body', bevel=0.0018))
        for sx in (-1, 1):
            body.append(hexbolt(SAT, sx * 0.007, 0.112, z - 0.001, r=0.0019, side=sx))
    body.append(rod('lp_body', 0.0165, SZ(900), SZ(1215), y=sy, seg=20, bevel=0.001))
    body.append(rod('lp_body', 0.0195, -0.203, -0.17, y=sy, seg=24, bevel=0.0012))
    body.append(tube(ACC, 0.0207, 0.018, -0.2058, -0.1995, y=sy, seg=24, bevel=0.0006))
    body.append(tube(GLOW, 0.0182, 0.0150, -0.2048, -0.2028, y=sy, seg=24, bevel=0))
    body.append(rod('lp_dark', 0.0152, -0.2035, -0.2005, y=sy, seg=24, bevel=0))
    body.append(rod('lp_body', 0.0185, 0.035, 0.066, y=sy, seg=20, bevel=0.0012))
    body.append(rod('lp_dark', 0.0172, 0.066, 0.07, y=sy, seg=20, bevel=0.0008))
    body.append(rod_x(SAT, 0.0065, 0.016, 0.026, y=sy, z=-0.06, seg=10, bevel=0.0008))
    body.append(loft([(SZ(845), SY(120), SY(120) - 0.003, 0.025), (-0.205, 0.1805, 0.1475, 0.0262), (-0.15, 0.1792, 0.1475, 0.0255),
                      (-0.09, 0.1775, 0.151, 0.0215), (-0.035, 0.1765, 0.16, 0.013), (SZ(1150), 0.1757, 0.1749, 0.0008)],
                     ACC, kt=0.14, rm=0.38, kb=0.8))
    body.append(loft([(-0.2045, 0.13, 0.1225, 0.019), (-0.18, 0.1335, 0.1215, 0.0205), (-0.14, 0.1395, 0.124, 0.019),
                      (SZ(1012), 0.1478, 0.147, 0.0008)], ACC, kt=0.4, rm=0.75, kb=0.2))
    for sx in (-1, 1):
        body.append(loft([(SZ(1112), 0.1455, 0.1435, 0.0006, sx * 0.017), (0.015, 0.162, 0.13, 0.0045, sx * 0.0195),
                          (SZ(1255), SY(136), SY(198), 0.005, sx * 0.0205)], ACC, kt=0.5, rm=0.5, kb=0.5))
    parts = {'body': assemble('body', body)}
    # bolt handle (frame: boltHandlePivot): black bolt and arm, gold ball knob
    parts['boltHandle'] = assemble('boltHandle', [rod('lp_dark', 0.0085, -0.013, 0.037, seg=12, bevel=0.001),
                                                  box('lp_body', 0.034, 0.006, 0.008, x=0.03, y=-0.008, rz=-0.5, bevel=0.001),
                                                  ball(ACC, 0.0088, x=0.046, y=-0.018)])
    # magazine (frame: magSeat): black core, gold frame round a window, thick gold base
    mag = [side([[0.022, 0.006], [0.022, -0.084], [-0.032, -0.084], [-0.032, 0.006]], 0.021, 'lp_dark', bevel=0.002)]
    fr = side([[0.026, 0.008], [0.026, -0.086], [-0.036, -0.086], [-0.036, 0.008]], 0.025, ACC, bevel=0.002)
    cut(fr, side([[0.014, -0.012], [0.014, -0.072], [-0.02, -0.072], [-0.03, -0.03], [-0.03, -0.012]], 0.05, 'x'))
    mag.append(fr)
    mag.append(side([[0.03, -0.082], [0.03, -0.098], [0.026, -0.102], [-0.038, -0.102], [-0.042, -0.098], [-0.042, -0.082]],
                    0.029, ACC, bevel=0.002))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving(charging=False))
    return parts


BUILDERS = {'rifle': rifle, 'smg': smg, 'pistol': pistol, 'shotgun': shotgun, 'sniper': sniper, 'rifle@gilded': rifle_gilded,
            'shotgun@gilded': shotgun_gilded, 'sniper@gilded': sniper_gilded}

# ------------------------------------------------------------- uv + bake --
def uv_world(o, metres=0.1):
    """UVMap: smart projection scaled so 1 uv unit = `metres` in the world."""
    activate(o)
    me = o.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # rescale by area ratio
    bm = bmesh.new(); bm.from_mesh(me)
    uv = bm.loops.layers.uv['UVMap']
    a3 = sum(f.calc_area() for f in bm.faces)
    au = 0.0
    for f in bm.faces:
        pts = [l[uv].uv for l in f.loops]
        s = 0.0
        for i in range(len(pts)):
            x0, y0 = pts[i]; x1, y1 = pts[(i + 1) % len(pts)]
            s += x0 * y1 - x1 * y0
        au += abs(s) / 2
    k = math.sqrt(a3 / max(au, 1e-12)) / metres
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = l[uv].uv * k
    bm.to_mesh(me); bm.free()

def uv_shade(objs):
    """shade: one packed atlas across all of a gun's parts."""
    for o in objs:
        o.data.uv_layers.new(name='shade')
        o.data.uv_layers['shade'].active = True
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.004, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in objs:
        o.data.uv_layers['UVMap'].active = True
        o.data.uv_layers['UVMap'].active_render = True

NODE_OF = {'magazine': 'magSeat', 'charging': 'chargeRest', 'bolt': 'boltRest', 'trigger': 'triggerPivot',
           'selector': 'selectorPivot', 'slide': 'slideRest', 'pump': 'pumpRest', 'boltHandle': 'boltHandlePivot'}

def _euler(rx, ry, rz):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return X @ Y @ Z   # three.js 'XYZ'

def _tris(o, gun):
    """Triangles of one part, placed at its rest node, in GAME space: pos (n,3,3), nrm (n,3,3), uv (n,3,2), width (n)."""
    me = o.data
    me.calc_loop_triangles()
    try:
        me.calc_normals_split()
    except Exception:
        pass
    nt = len(me.loop_triangles)
    vi = np.zeros(nt * 3, int); li = np.zeros(nt * 3, int); pi = np.zeros(nt, int)
    me.loop_triangles.foreach_get('vertices', vi)
    me.loop_triangles.foreach_get('loops', li)
    me.loop_triangles.foreach_get('polygon_index', pi)
    co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ln = np.zeros(len(me.loops) * 3); me.loops.foreach_get('normal', ln); ln = ln.reshape(-1, 3)
    uv = np.zeros(len(me.loops) * 2); me.uv_layers['shade'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    # face "width": 2 * area / perimeter (a bevel strip of width w gives ~w)
    width = np.zeros(len(me.polygons))
    for p in me.polygons:
        vs = [co[v] for v in p.vertices]
        per = sum(np.linalg.norm(vs[i] - vs[(i + 1) % len(vs)]) for i in range(len(vs)))
        width[p.index] = 2 * p.area / max(per, 1e-9)
    g = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)   # blender -> game
    P = g(co[vi]); N = g(ln[li])
    node = RIG[gun.split('@')[0]]['nodes'].get(NODE_OF.get(o.name, ''), None)
    if node:
        R = _euler(*node.get('rot', [0, 0, 0]))
        P = P @ R.T + np.array(node['pos']); N = N @ R.T
    return P.reshape(-1, 3, 3), N.reshape(-1, 3, 3), uv[li].reshape(-1, 3, 2), width[pi]

def edges(gun, objs, bvh, rays=16):
    """Per-face 'edge' colour attribute: 1 on convex chamfers (lit up in game), 0 elsewhere.
    A chamfer in an inside corner is occluded, so the AO test drops it."""
    from mathutils import Vector
    rng = np.random.default_rng(3)
    r1, r2 = rng.random(rays), rng.random(rays)
    local = np.stack([np.sqrt(r1) * np.cos(2 * np.pi * r2), np.sqrt(r1) * np.sin(2 * np.pi * r2), np.sqrt(1 - r1)], 1)
    g = lambda v: np.array([v[0], v[2], -v[1]])
    total = 0
    for o in objs:
        me = o.data
        node = RIG[gun.split('@')[0]]['nodes'].get(NODE_OF.get(o.name, ''), None)
        R = _euler(*node.get('rot', [0, 0, 0])) if node else np.eye(3)
        T = np.array(node['pos']) if node else np.zeros(3)
        at = me.color_attributes.new('edge', 'BYTE_COLOR', 'CORNER')
        vals = np.zeros(len(me.loops) * 4); vals[3::4] = 1
        cf = np.zeros(len(me.polygons), int); me.attributes['chamfer'].data.foreach_get('value', cf)
        for p in me.polygons:
            if not cf[p.index]:
                continue
            c = R @ g(p.center) + T; n = R @ g(p.normal)
            t = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); t /= np.linalg.norm(t)
            bt = np.cross(n, t)
            hit = sum(bvh.ray_cast(Vector(c + n * 2e-4), Vector(t * d[0] + bt * d[1] + n * d[2]), 0.012)[0] is not None for d in local)
            if hit / rays > 0.3:
                continue
            total += 1
            for li in p.loop_indices:
                vals[li * 4:li * 4 + 3] = 1
        at.data.foreach_set('color', vals.astype(np.float32))
        me.color_attributes.active_color = at
    print(f'[guns] {gun}: {total} lit chamfer faces')

def bake(gun, objs, size=256, rays=24, dist=0.03):
    """AO x bevel highlight, rasterised into the shade atlas (Cycles baking is not usable here)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    data = [_tris(o, gun) for o in objs]
    P = np.concatenate([d[0] for d in data]); N = np.concatenate([d[1] for d in data])
    U = np.concatenate([d[2] for d in data]); W = np.concatenate([d[3] for d in data])
    bvh = BVHTree.FromPolygons([tuple(v) for v in P.reshape(-1, 3)], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(P))], epsilon=0.0)
    # rasterise: one sample per texel centre (conservative by half a texel)
    samples_p, samples_n, samples_e, texel = [], [], [], []
    owner = -np.ones((size, size), int)
    for t in range(len(P)):
        uv = U[t] * size
        x0, y0 = np.floor(uv.min(0) - 0.5).astype(int); x1, y1 = np.ceil(uv.max(0) + 0.5).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a, b, c = uv
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l2 = 1 - l0 - l1
        # half-texel tolerance in barycentric units
        e = 0.5 / max(np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c), 1e-6)
        m = (l0 >= -e) & (l1 >= -e) & (l2 >= -e)
        px = (xs[m] - 0.5).astype(int); py = (ys[m] - 0.5).astype(int)
        free = owner[py, px] < 0
        px, py = px[free], py[free]
        if not len(px):
            continue
        L = np.clip(np.stack([l0[m][free], l1[m][free], l2[m][free]], 1), 0, 1)
        L /= np.maximum(L.sum(1, keepdims=True), 1e-9)
        owner[py, px] = t
        samples_p.append(L @ P[t]); samples_n.append(L @ N[t])
        samples_e.append(np.full(len(px), W[t])); texel.append(np.stack([py, px], 1))
    SP = np.concatenate(samples_p); SN = np.concatenate(samples_n); SW = np.concatenate(samples_e); TX = np.concatenate(texel)
    SN /= np.maximum(np.linalg.norm(SN, axis=1, keepdims=True), 1e-9)
    # cosine-weighted hemisphere directions (fixed set, rotated per texel)
    rng = np.random.default_rng(7)
    r1, r2 = rng.random(rays), rng.random(rays)
    local = np.stack([np.sqrt(r1) * np.cos(2 * np.pi * r2), np.sqrt(r1) * np.sin(2 * np.pi * r2), np.sqrt(1 - r1)], 1)
    ao = np.zeros(len(SP))
    for i in range(len(SP)):
        n = SN[i]
        t = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); t /= np.linalg.norm(t)
        bt = np.cross(n, t)
        o = Vector(SP[i] + n * 2e-4)
        hit = 0
        for d in local:
            hv = Vector(t * d[0] + bt * d[1] + n * d[2])
            if bvh.ray_cast(o, hv, dist)[0] is not None:
                hit += 1
        ao[i] = 1 - hit / rays
    edges(gun, objs, bvh)
    img = np.full((size, size, 2), np.nan)
    img[TX[:, 0], TX[:, 1], 0] = ao
    img[TX[:, 0], TX[:, 1], 1] = 0
    # dilate islands by 8 texels so filtering and mips never pull in the background
    for _ in range(8):
        hole = np.isnan(img[..., 0])
        if not hole.any():
            break
        acc = np.zeros_like(img); cnt = np.zeros(img.shape[:2])
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1)
            ok = ~np.isnan(sh[..., 0])
            acc[ok] += sh[ok]; cnt[ok] += 1
        fill = hole & (cnt > 0)
        img[fill] = acc[fill] / cnt[fill][:, None]
    img[np.isnan(img[..., 0])] = (1, 0)
    im = bpy.data.images.new(f'{gun}_shade', size, size, alpha=False)
    px = np.ones((size, size, 4)); px[..., 0] = np.clip(img[..., 0], 0, 1); px[..., 1] = np.clip(img[..., 1], 0, 1); px[..., 2] = 0
    im.pixels.foreach_set(px.ravel().astype(np.float32))
    im.filepath_raw = os.path.join(out, f'{gun}_shade.png')
    im.file_format = 'PNG'
    im.save()
    print(f'[guns] {gun} shade: {len(SP)} texels, ao mean {ao.mean():.2f}')

def export(gun, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{gun}.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_normals=True, export_texcoords=True,
                              export_materials='EXPORT', export_attributes=False, export_colors=True)

for gun in only:
    reset()
    _mats.clear()
    parts = BUILDERS[gun]()
    objs = list(parts.values())
    for o in objs:
        uv_world(o)
    uv_shade(objs)
    bake(gun, objs)
    export(gun, objs)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f'[guns] {gun}: {tris} tris', {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f'{gun}.blend'))
