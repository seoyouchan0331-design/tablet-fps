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

def loft(stations, mat, kt=0.18, kb=0.5, rm=0.5, ridge=True, sub=3, bulge=0.05):
    """A sculpted gold form along game z: each station is (z, y_top, y_bottom, half_width[, cx[, rm]]).
    Its cross-section is a hexagon - a narrow top kt*hw wide, the widest ridge at rm of the height,
    a bottom kb*hw wide - whose six panels bulge out a little (bulge x their width), so a panel
    shades as a soft curve while the ridges between panels stay knife-sharp. The stations are
    smoothed through a spline (sub rings per span) so the form flows instead of kinking.
    A station with tiny width and height ends the form in a point. The top panels are flagged
    for the edge highlight (the bright ridge of a polished blade)."""
    S = []
    for st in stations:
        z, yt, yb, hw = st[:4]
        S.append(np.array([z, yt, yb, max(hw, 0.0004), st[4] if len(st) > 4 else 0.0, st[5] if len(st) > 5 else rm], float))
    D = []
    for i in range(len(S) - 1):
        p0, p1, p2, p3 = S[max(i - 1, 0)], S[i], S[i + 1], S[min(i + 2, len(S) - 1)]
        for k in range(sub):
            t = k / sub
            q = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            if k:   # keep the spline's widths and heights inside the neighbours' range (no overshoot)
                for j in (1, 2, 3):
                    q[j] = min(max(q[j], min(p1[j], p2[j])), max(p1[j], p2[j]))
            D.append(q)
    D.append(S[-1])
    rings = []
    for z, yt, yb, hw, cx, r in D:
        hw = max(hw, 0.0004)
        if yt - yb < 0.0004:
            yb = yt - 0.0004
        ym = yb + r * (yt - yb)
        base = [(cx - kt * hw, yt), (cx + kt * hw, yt), (cx + hw, ym), (cx + kb * hw, yb), (cx - kb * hw, yb), (cx - hw, ym)]
        c = np.array([cx, ym])
        ring = []
        for k in range(6):
            a, b = np.array(base[k]), np.array(base[(k + 1) % 6])
            m = (a + b) / 2
            n = m - c
            e = b - a
            nn = np.array([e[1], -e[0]])
            if np.dot(nn, n) < 0:
                nn = -nn
            L = np.linalg.norm(e)
            m = m + (nn / max(np.linalg.norm(nn), 1e-9)) * L * bulge if L > 1e-6 else m
            ring += [B(a[0], a[1], z), B(m[0], m[1], z)]
        rings.append(ring)
    N = 12
    v = [p for r in rings for p in r]
    f, flag = [], []
    for i in range(len(rings) - 1):
        a, b = N * i, N * (i + 1)
        for k in range(N):
            j = (k + 1) % N
            if k in (0, 1) and ridge:
                flag.append(len(f))
            f.append([a + k, a + j, b + j, b + k])
    f.append(list(range(N))[::-1])
    f.append([N * (len(rings) - 1) + k for k in range(N)])
    o = tag(mesh_obj('loft', v, f), mat, bevel=0)
    o['flag'] = flag
    o['smooth'] = 22     # panels and their run along the form shade smooth; the ridges (~50 deg) stay hard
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
        if o.get('capx') and abs(p.normal.x) > 0.98:   # a traced plate's flat face, triangulated: never a chamfer
            vals[p.index] = 0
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


def gilded_dot(body, ACC, SAT, GLOW, sy, base, seg=32):
    """GILDED EDGE red-dot: angular black housing round a clean round bore, gold bezels, glow eye
    ring, slim gold wings below the sight line, gold hood fin with glow lines (the rifle's sight)."""
    body.append(side([[0.018, base], [0.018, 0.12], [0.008, 0.1257], [-0.02, 0.1257], [-0.024, 0.12], [-0.024, base]], 0.018, 'lp_body', bevel=0.002))
    for sx in (-1, 1):
        body.append(hexbolt(SAT, sx * 0.009, 0.112, -0.003, r=0.0022, side=sx))
    shell = [(-0.011, 0.0205), (0.011, 0.0205), (0.0215, 0.0115), (0.0215, -0.009), (0.012, -0.0195), (-0.012, -0.0195),
             (-0.0215, -0.009), (-0.0215, 0.0115)]
    body.append(frame_tube('lp_body', shell, 0.0158, -0.037, 0.024, y=sy, seg=seg, bevel=0.0012))
    body.append(tube(ACC, 0.0181, 0.0158, 0.0235, 0.0272, y=sy, seg=seg, bevel=0.0006))
    body.append(tube(GLOW, 0.01635, 0.0158, 0.0270, 0.0282, y=sy, seg=seg, bevel=0))
    body.append(tube(ACC, 0.0198, 0.0158, -0.045, -0.0365, y=sy, seg=seg, bevel=0.0008))
    for sx in (-1, 1):
        body.append(blade([[-0.034, sx * 0.0212], [-0.004, sx * 0.0212], [0.016, sx * 0.0286], [-0.002, sx * 0.0252], [-0.03, sx * 0.0234]],
                          ACC, cx=sy - 0.0045, t=0.0011, e=0.0004, d=0.0012, axis='y'))
    body.append(blade([[0.028, 0.1612], [0.0, 0.1685], [-0.03, 0.1725], [-0.05, 0.1745], [-0.04, 0.1615]], ACC, t=0.006, e=0.002, d=0.003))
    for sx in (-1, 1):
        body.append(ribbon([[0.014, 0.1648], [-0.032, 0.1688]], 0.0018, GLOW, cx=sx * 0.0062, th=0.0006))
    body.append(rod_x(SAT, 0.0042, 0.021, 0.0255, y=sy + 0.0062, z=-0.008, seg=6, bevel=0.0006))


def _inside(pt, poly):
    z, y = pt; c = False
    for i in range(len(poly)):
        (z0, y0), (z1, y1) = poly[i - 1], poly[i]
        if (y0 > y) != (y1 > y) and z < z0 + (y - y0) * (z1 - z0) / (y1 - y0):
            c = not c
    return c

def _seg_dist(p, a, b):
    p, a, b = np.array(p), np.array(a), np.array(b)
    t = np.clip(np.dot(p - a, b - a) / max(np.dot(b - a, b - a), 1e-12), 0, 1)
    return float(np.linalg.norm(p - a - t * (b - a)))

def roof(outline, ridge, mat, hw, e=0.0007, cx=0.0, cores=(), smooth=14):
    """A traced gold piece as a cut-gold plate: the [z, y] outline is its knife rim (half-thickness e),
    the ridge points (z, y, distance to the rim) its spine, raised to half-thickness hw at the widest
    point and in proportion elsewhere - every face is a plane from the rim to the spine, so the piece
    reads as faceted gold with creases running into its corners. `cores` are round parts the piece
    wraps ((y, r, z0, z1) along z): its surface stays outside them."""
    from mathutils import geometry as G, Vector
    n = len(outline)
    pts = [tuple(p) for p in outline]
    hs = [e] * n
    dmax = max([r[2] for r in ridge] or [1e-3])
    for z, y, d in ridge:
        if _inside((z, y), outline) and min(_seg_dist((z, y), outline[i - 1], outline[i]) for i in range(n)) > 0.0012:
            pts.append((z, y)); hs.append(e + (hw - e) * d / dmax)
    for i, (z, y) in enumerate(pts):
        for cy, r, z0, z1 in cores:
            if z0 <= z <= z1 and abs(y - cy) < r:
                hs[i] = max(hs[i], math.sqrt(r * r - (y - cy) ** 2))
    vs, _, fs, vo, _, _ = G.delaunay_2d_cdt([Vector(p) for p in pts], [], [list(range(n))], 1, 1e-6, True)
    H = [hs[o[0]] if o else e for o in vo]
    m = len(vs)
    v = [B(cx + h, p[1], p[0]) for p, h in zip(vs, H)] + [B(cx - h, p[1], p[0]) for p, h in zip(vs, H)]
    f = [list(t) for t in fs] + [[m + i for i in t][::-1] for t in fs]
    o2n = {}
    for i, o in enumerate(vo):
        for k in o:
            if k < n:
                o2n[k] = i
    for i in range(n):           # the rim
        a, b = o2n.get(i), o2n.get((i + 1) % n)
        if a is not None and b is not None and a != b:
            f.append([a, b, m + b, m + a])
    o = tag(mesh_obj('roof', v, f), mat, bevel=0)
    o['smooth'] = smooth
    return o

def plate(outline, mat, hw, ch, cx=0.0):
    """A traced piece as a clean cut-metal plate: flat faces, a chamfer ch wide all round (clamped where the
    piece narrows, so its points stay knife-sharp)."""
    o = side(outline, 2 * hw, mat, cx=cx, bevel=ch, segs=1, angle=25)
    o['smooth'] = 20
    return o

def _span(poly, x):
    ys = []
    for i in range(len(poly)):
        (x0, y0), (x1, y1) = poly[i - 1], poly[i]
        if (x0 <= x < x1) or (x1 <= x < x0):
            ys.append(y0 + (x - x0) * (y1 - y0) / (x1 - x0))
    return (min(ys), max(ys)) if len(ys) >= 2 else None

def jaw(poly, up, wk, Z, Y, axis, mat, n=10):
    """A gold shell clamped over (up) or under the scope tube: its side silhouette is the [px, py] sheet polygon,
    its half-width follows the top view (wk: [(px, w)]), its cross-section a peaked arch - flat sides, two
    facets up to a sharp crest - closed against the tube (axis: (y, r))."""
    xs = [p[0] for p in poly]
    x0, x1 = min(xs), max(xs)
    tip0 = min(poly, key=lambda p: p[0]); tip1 = max(poly, key=lambda p: p[0])
    ay, ar = axis
    v, rings = [B(0, Y(tip0[1]), Z(tip0[0]))], []
    for i in range(1, n):
        x = x0 + (x1 - x0) * i / n
        sp = _span(poly, x)
        if not sp:
            continue
        yt, yl = Y(sp[0]), Y(sp[1])            # sheet y grows downward
        h = yt - yl
        w = float(np.interp(x, [a for a, _ in wk], [b for _, b in wk]))
        if up:
            sec = [(w, yl), (w, yl + 0.45 * h), (0.4 * w, yt - 0.12 * h), (0, yt), (-0.4 * w, yt - 0.12 * h), (-w, yl + 0.45 * h),
                   (-w, yl), (0, min(yl, ay + ar * 0.6))]
        else:
            sec = [(w, yt), (w, yt - 0.45 * h), (0.4 * w, yl + 0.12 * h), (0, yl), (-0.4 * w, yl + 0.12 * h), (-w, yt - 0.45 * h),
                   (-w, yt), (0, max(yt, ay - ar * 0.6))]
        rings.append(len(v))
        v += [B(sx, sy_, Z(x)) for sx, sy_ in sec]
    v.append(B(0, Y(tip1[1]), Z(tip1[0])))
    k = 8
    f = [[0, rings[0] + (j + 1) % k, rings[0] + j] for j in range(k)]
    for a, b in zip(rings, rings[1:]):
        f += [[a + j, a + (j + 1) % k, b + (j + 1) % k, b + j] for j in range(k)]
    last = len(v) - 1
    f += [[rings[-1] + j, rings[-1] + (j + 1) % k, last] for j in range(k)]
    o = tag(mesh_obj('jaw', v, f), mat, bevel=0.0012, segs=1, angle=25)
    o['smooth'] = 20
    return o

def lathe(profile, mat, y, seg=24, **kw):
    """Turned part along game z: profile [(z, r)], closed at both ends."""
    v = []
    for z, r in profile:
        for i in range(seg):
            a = 2 * math.pi * (i + 0.5) / seg
            v.append(B(r * math.cos(a), y + r * math.sin(a), z))
    n = len(profile)
    f = [list(range(seg))[::-1], [(n - 1) * seg + i for i in range(seg)]]
    for j in range(n - 1):
        f += [[j * seg + i, j * seg + (i + 1) % seg, (j + 1) * seg + (i + 1) % seg, (j + 1) * seg + i] for i in range(seg)]
    return tag(mesh_obj('lathe', v, f), mat, **kw)


def blade_loft(outline, mat, hw, e=0.0006, step=0.014, ridge=0.5):
    """Volume for a traced piece: stations across its long axis, each a faceted lens across the piece's
    height there - knife rims, two shoulder facets and a crest - so the gold reads as cut and swelling,
    not as a cut-out. Follows the widest span (fins and notches stay on the plate under it).
    Returns the object and its (verts, faces) for laying channels on it."""
    P = np.array(outline, float)
    c = P.mean(0)
    w_, V_ = np.linalg.eigh(np.cov((P - c).T))
    u_ax = V_[:, 1]; v_ax = np.array([-u_ax[1], u_ax[0]])
    U = (P - c) @ u_ax; Vv = (P - c) @ v_ax
    i0, i1 = int(U.argmin()), int(U.argmax())
    n = int(np.clip((U[i1] - U[i0]) / step, 7, 20))
    def spans(u):
        vs = []
        for i in range(len(P)):
            a, b = i - 1, i
            if (U[a] <= u < U[b]) or (U[b] <= u < U[a]):
                vs.append(Vv[a] + (u - U[a]) * (Vv[b] - Vv[a]) / (U[b] - U[a]))
        vs.sort()
        return [(vs[k], vs[k + 1]) for k in range(0, len(vs) - 1, 2)]
    st, prev = [], None
    for i in range(1, n):
        u = U[i0] + (U[i1] - U[i0]) * i / n
        sp = spans(u)
        if not sp:
            continue
        if prev is None:
            s = max(sp, key=lambda q: q[1] - q[0])
        else:
            s = max(sp, key=lambda q: min(q[1], prev[1]) - max(q[0], prev[0]) + 0.3 * (q[1] - q[0]))
        prev = s
        st.append((u, s[0], s[1]))
    # ease the stations (a traced outline wobbles; the forms should not)
    sm = [list(q) for q in st]
    for i in range(1, len(st) - 1):
        for j in (1, 2):
            sm[i][j] = 0.25 * st[i - 1][j] + 0.5 * st[i][j] + 0.25 * st[i + 1][j]
    st = [tuple(q) for q in sm]
    hmax = max(b - a for _, a, b in st)
    to = lambda u, v: c + u * u_ax + v * v_ax
    verts = [B(0, *to(U[i0], Vv[i0])[::-1])]
    rings = []
    for u, a, b in st:
        h = b - a
        W = hw * min(1.0, 1.15 * (h / hmax) ** 0.5)
        vr = a + ridge * h
        sec = [(b, e), (b - 0.22 * h, 0.72 * W), (vr, W), (a + 0.22 * h, 0.72 * W), (a, e),
               (a, -e), (a + 0.22 * h, -0.72 * W), (vr, -W), (b - 0.22 * h, -0.72 * W), (b, -e)]
        rings.append(len(verts))
        for v, x in sec:
            zz, yy = to(u, v)
            verts.append(B(x, yy, zz))
    verts.append(B(0, *to(U[i1], Vv[i1])[::-1]))
    k = 10
    f = [[0, rings[0] + (j + 1) % k, rings[0] + j] for j in range(k)]
    for r0, r1 in zip(rings, rings[1:]):
        f += [[r0 + j, r0 + (j + 1) % k, r1 + (j + 1) % k, r1 + j] for j in range(k)]
    last = len(verts) - 1
    f += [[rings[-1] + j, rings[-1] + (j + 1) % k, last] for j in range(k)]
    o = tag(mesh_obj('bloft', verts, f), mat, bevel=0)
    o['smooth'] = 32
    return o, (verts, f)

def surface_x(mesh, y, z, x0=0.2):
    """+x surface of a mesh (verts, faces in blender space) at game (y, z)."""
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    t = BVHTree.FromPolygons([Vector(v) for v in mesh[0]], mesh[1])
    hit = t.ray_cast(Vector(B(x0, y, z)), Vector((-1, 0, 0)))
    return hit[0].x if hit[0] is not None else None


def sniper_gilded():
    """GILDED EDGE sniper, from its model sheet (tools/blender/ref/gilded_sniper_sheet.png). gilded_trace.py
    takes every gold piece's outline and top-view thickness and the black chassis outline from the sheet; the
    builder makes them clean cut-metal plates (flat faces, chamfered rims). The scope is modelled from the
    sheet's side and top views: a turned black tube with an objective bell and an eyepiece, two gold jaws
    clamped over and under the lens (a beak round the glowing ring), two more round the eyepiece.
    Same rig as the sniper."""
    ACC = 'lp_accent_sniper'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    T = json.load(open(os.path.join(HERE, 'ref', 'gilded_sniper.json')))
    M = T['map']
    xa = [a for a, _ in M['xmap']]; za = [b for _, b in M['xmap']]
    Z = lambda px: float(np.interp(px, xa, za)) if xa[0] <= px <= xa[-1] else \
        (za[0] + (px - xa[0]) * (za[1] - za[0]) / (xa[1] - xa[0]) if px < xa[0] else za[-1] + (px - xa[-1]) * (za[-1] - za[-2]) / (xa[-1] - xa[-2]))
    Y = lambda py: 0.075 + (M['bore'] - py) / M['ppm']
    YS = lambda py: Y(py) + M['scope']['lift']          # the scope band sits on the sight line
    bore, sy = 0.075, 0.142
    rr = 0.0138                                  # receiver
    ry = Y(241)
    body = []
    # ---- gold plates: every traced piece but the scope's (modelled below) ----
    fe = max(T['gold'], key=lambda g: (g['px'][1] - g['px'][0]) * (g['px'][3] - g['px'][2]))   # the forend
    for g in T['gold']:
        if g['minor'] < 0.002 or g['scope']:
            continue
        hw = g['hw']
        # a thin chamfered plate carries the exact outline; the faceted loft over it gives the volume
        body.append(plate(g['outline'], ACC, 0.4 * hw, min(0.3 * hw, 0.004)))
        if g['minor'] > 0.004:
            o, m = blade_loft(g['outline'], ACC, hw)
            body.append(o)
            if g is fe:
                fem = m
    # glow channel along the forend's upper lip, laid on its surface
    for sx in (-1, 1):
        pts = []
        for px, py in ((690, 271), (725, 270), (760, 270), (792, 270), (822, 271), (848, 277), (868, 287)):
            x = surface_x(fem, Y(py), Z(px))
            pts.append((sx * ((x if x is not None else fe['hw']) + 0.0004), Y(py), Z(px)))
        body.append(strip3(pts, 0.0026, GLOW))
    # ---- black: the traced chassis (lower, guard, grip, skeleton stock) ----
    ch = max(T['black'], key=lambda k: k['px'][1] - k['px'][0])
    o = side(ch['outline'], 0.028, 'lp_body', bevel=0.0035, segs=1, angle=25)
    cut(o, side([[Z(1440), Y(301)], [Z(1590), Y(301)], [Z(1590), Y(343)]], 0.06, 'x'))   # the stock's window
    for h in ch['holes']:
        cut(o, side(h, 0.06, 'x'))
    body.append(o)
    for sx in (-1, 1):   # grip panels
        body.append(side([[Z(px), Y(py)] for px, py in ((1262, 345), (1312, 340), (1318, 395), (1290, 425), (1262, 425))],
                         0.0015, 'lp_dark', cx=sx * 0.0142, bevel=0.0005))
    # clamp under the barrel at the forend's front
    body.append(side([[Z(px), Y(py)] for px, py in ((636, 272), (688, 266), (702, 279), (692, 297), (642, 297))],
                     0.02, 'lp_body', bevel=0.0018))
    # ---- barrel ----
    body.append(rod('lp_dark', 0.0068, -0.742, Z(905), y=bore, seg=12, bevel=0.0006))
    body.append(tube('lp_dark', 0.0085, 0.0045, -0.746, -0.728, y=bore, seg=12, bevel=0.0004))
    for px in (330, 560):
        body.append(rod('lp_dark', 0.0082, Z(px), Z(px + 14), y=bore, seg=12, bevel=0.0006))
    # ---- receiver: turned body, front ring, stepped rear, ejection port ----
    body.append(lathe([(Z(902), rr + 0.0016), (Z(930), rr + 0.0016), (Z(931), rr), (Z(1222), rr), (Z(1223), rr - 0.002),
                       (Z(1262), rr - 0.002)], 'lp_body', ry, seg=16, bevel=0.0008, angle=35))
    body.append(box('lp_dark', 0.004, 0.008, Z(1130) - Z(1010), x=rr - 0.0015, y=ry + 0.003, z=(Z(1010) + Z(1130)) / 2, bevel=0.0005))
    # rail on top, gold-capped ends, two ring mounts up to the scope
    rt = YS(203)
    body.append(box('lp_body', 0.016, rt - (ry + rr - 0.003), Z(1170) - Z(870), y=(rt + ry + rr - 0.003) / 2, z=(Z(870) + Z(1170)) / 2, bevel=0.0015))
    for i in range(9):
        body.append(box('lp_body', 0.018, 0.003, 0.012, y=rt + 0.0012, z=Z(890) + i * (Z(1150) - Z(890)) / 8, bevel=0.0006))
    st = 0.0135
    for px in (1000, 1095):
        body.append(box('lp_body', 0.018, sy - st - rt + 0.003, 0.014, y=(rt + sy - st) / 2 + 0.001, z=Z(px), bevel=0.0015))
        body.append(rod_x(SAT, 0.0032, 0.009, 0.014, y=(rt + sy - st) / 2, z=Z(px), seg=8, bevel=0.0005))
    # ---- scope: turned tube (objective bell, tube, eyepiece), lens ring, gold jaws ----
    rb, re_ = 0.0195, 0.019
    zl = Z(874)
    body.append(lathe([(zl + 0.002, rb - 0.002), (zl + 0.004, rb), (Z(935), rb), (Z(962), st), (Z(1235), st), (Z(1250), re_),
                       (Z(1292), re_), (Z(1294), re_ - 0.0035)], 'lp_body', sy, seg=24, bevel=0.0008, angle=30))
    body.append(tube(GLOW, rb - 0.0006, rb - 0.0028, zl + 0.0012, zl + 0.0024, y=sy, seg=24, bevel=0))
    body.append(rod('lp_dark', rb - 0.0028, zl + 0.002, zl + 0.004, y=sy, seg=24, bevel=0))
    for px in (1010, 1080):        # turrets
        body.append(rod_y('lp_body', 0.0058, sy + st - 0.002, sy + st + 0.007, z=Z(px), seg=12, bevel=0.0008))
    ax = (sy, st)
    body.append(jaw([(849, 121), (1000, 126), (1147, 134), (1050, 152), (960, 166), (900, 163)], True,
                    [(849, 0.0215), (940, 0.0285), (1040, 0.024), (1147, 0.008)], Z, YS, ax, ACC))
    body.append(jaw([(877, 209), (905, 185), (1000, 172), (1066, 157), (1000, 188), (940, 200)], False,
                    [(877, 0.0215), (960, 0.025), (1066, 0.011)], Z, YS, ax, ACC))
    body.append(jaw([(1122, 157), (1200, 140), (1283, 125), (1265, 148), (1170, 165)], True,
                    [(1122, 0.012), (1200, 0.0185), (1283, 0.0235)], Z, YS, ax, ACC))
    body.append(jaw([(1150, 166), (1235, 172), (1272, 208), (1215, 198)], False,
                    [(1150, 0.012), (1272, 0.0225)], Z, YS, ax, ACC))
    parts = {'body': assemble('body', body)}
    # bolt handle (frame: boltHandlePivot): black bolt and arm, gold ball knob
    parts['boltHandle'] = assemble('boltHandle', [rod('lp_dark', 0.0085, -0.013, 0.037, seg=12, bevel=0.001),
                                                  box('lp_body', 0.034, 0.006, 0.008, x=0.03, y=-0.008, rz=-0.5, bevel=0.001),
                                                  ball(ACC, 0.0088, x=0.046, y=-0.018)])
    # magazine (frame: magSeat): the traced black body and gold frame
    mag = []
    for k in T['mag']['black']:
        o = side(k['outline'], 0.021, 'lp_body', bevel=0.0015)
        for h in k['holes']:
            cut(o, side(h, 0.05, 'x'))
        mag.append(o)
    for g in T['mag']['gold']:
        mag.append(plate(g['outline'], ACC, 0.0135, 0.004))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving(charging=False))
    # the bolt rides inside the raised receiver (it only shows when it cycles out the back)
    bpy.data.objects.remove(parts['bolt'])
    parts['bolt'] = assemble('bolt', [rod('lp_dark', 0.0085, -0.1, 0.0, y=ry - bore, seg=12, bevel=0.001)])
    return parts


def helix_band(mat, r, th, w, z0, pitch, a0, turns, y, seg=20):
    """A flat band wound round a cylinder along game z (radius r, raised th, w wide along z): starts at angle a0
    (0 = +x, pi/2 = up) at z0 and climbs `pitch` per turn."""
    v, n = [], int(seg * turns) + 1
    for i in range(n):
        t = turns * i / (n - 1)
        a, z = a0 + 2 * math.pi * t, z0 + pitch * t
        for rr, dz in ((r, -w / 2), (r + th, -w / 2), (r + th, w / 2), (r, w / 2)):
            v.append(B(rr * math.cos(a), y + rr * math.sin(a), z + dz))
    f = [[0, 1, 2, 3], [4 * (n - 1) + 3, 4 * (n - 1) + 2, 4 * (n - 1) + 1, 4 * (n - 1)]]
    for i in range(n - 1):
        a, b = 4 * i, 4 * (i + 1)
        f += [[a + k, b + k, b + (k + 1) % 4, a + (k + 1) % 4] for k in range(4)]
    o = tag(mesh_obj('helix', v, f), mat, bevel=0)
    o['smooth'] = 40
    return o


# rig nodes a skin model moves (its own proportions): written next to the model, guns2json puts them in its entry
NODES = {}


def shotgun_gilded():
    """GILDED EDGE shotgun, from its model sheet (tools/blender/ref/gilded_shotgun_sheet.png). gilded_trace.py
    splits the gold into its pieces (on the dark seams between them) and traces the black chassis; the builder
    makes each piece a chamfered plate with a faceted loft for volume. The sheet is drawn at one scale (2200
    px/m) with its grip on the rig's grip, so its forend sits further forward and lower than the standard
    shotgun's: the skin moves the rig nodes that follow it (muzzle, pump and the hand on it, trigger).
    Modelled, not traced: barrel and muzzle, magazine tube, turned receiver, the red-dot (the rifle's gilded
    sight, on the rig's sight line), the pump - a black sleeve with gold caps and four gold bands wound round it.
    Nothing ahead of the sight rises into the ADS window (y .1045 forward of z -.085)."""
    ACC = 'lp_accent_shotgun'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    T = json.load(open(os.path.join(HERE, 'ref', 'gilded_shotgun.json')))
    M = T['map']
    (x0_, z0_), (x1_, z1_) = M['xmap'][0], M['xmap'][-1]
    Z = lambda px: z0_ + (px - x0_) * (z1_ - z0_) / (x1_ - x0_)
    Y = lambda py: 0.075 + (M['bore'] - py) / M['ppm']
    body = []
    GRIP = lambda k: k['px'][0] >= 1185 and k['px'][2] >= 1150 and k['px'][1] <= 1380   # modelled whole, below
    # ---- gold: every traced piece (the sheet's sight fin is replaced by the red-dot) ----
    for g in T['gold']:
        x0, x1, y0, y1 = g['px']
        if g['minor'] < 0.002 or (x0 > 840 and x1 < 960 and y0 < 945) or GRIP(g):
            continue
        hw = max(g['hw'], 0.0125) if g['minor'] > 0.006 else g['hw']
        # small pieces: a plain cut plate (the chamfer would not show at their size)
        body.append(plate(g['outline'], ACC, 0.4 * hw, min(0.3 * hw, 0.004) if g['minor'] > 0.006 else 0))
        if g['minor'] > 0.0105:           # the small pieces stay plates: the budget goes to the big blades
            o, _ = blade_loft(g['outline'], ACC, hw, step=0.03)
            body.append(o)
    # ---- black: the traced chassis (receiver line, rail, lower, guard, grip, skeleton stock) ----
    for k in T['black']:
        if k['px'][1] - k['px'][0] < 200 or GRIP(k):
            continue
        o = side(k['outline'], 0.022, 'lp_body', bevel=0.003, segs=1, angle=25)
        for h in k['holes']:
            cut(o, side(h, 0.06, 'x'))
        body.append(o)
    # ---- grip (the seams cut the sheet's into slivers): a black core, one gold back-strap with its spur ----
    P = lambda pts: [[Z(px), Y(py)] for px, py in pts]
    body.append(side(P(((1186, 1248), (1215, 1238), (1268, 1256), (1294, 1300), (1288, 1345), (1262, 1372), (1238, 1378),
                        (1232, 1345), (1218, 1295), (1200, 1265))), 0.024, 'lp_body', bevel=0.003, segs=1, angle=25))
    body.append(plate(P(((1285, 1160), (1278, 1190), (1285, 1225), (1310, 1265), (1335, 1302), (1378, 1305), (1350, 1345),
                         (1300, 1385), (1250, 1398), (1225, 1388), (1262, 1372), (1290, 1345), (1296, 1300), (1270, 1258),
                         (1235, 1238), (1205, 1240), (1240, 1205), (1262, 1178))), ACC, 0.0135, 0.0035))
    for sx in (-1, 1):   # grip panels
        body.append(side(P(((1222, 1268), (1262, 1258), (1272, 1330), (1250, 1366), (1230, 1330))),
                         0.0015, 'lp_dark', cx=sx * 0.0125, bevel=0.0005))
    # ---- barrel, muzzle, magazine tube ----
    by, mz = Y(1105), Z(104)
    body.append(rod('lp_dark', 0.0078, mz + 0.004, Z(905), y=by, seg=12, bevel=0.0006))
    body.append(tube('lp_body', 0.0102, 0.0062, mz, mz + 0.014, y=by, seg=12, bevel=0.0008))
    body.append(tube(SAT, 0.0106, 0.0098, mz + 0.016, mz + 0.019, y=by, seg=12, bevel=0))
    py_ = Y(1162)
    body.append(rod('lp_dark', 0.0092, Z(290), Z(905), y=py_, seg=10, bevel=0.0006))
    # ---- receiver: a turned black action with a front ring, ejection port on the right ----
    ry = Y(1060)
    body.append(lathe([(Z(893), 0.0165), (Z(905), 0.0172), (Z(907), 0.0158), (Z(1062), 0.0158), (Z(1066), 0.0135)], 'lp_body', ry,
                      seg=14, bevel=0.0008, angle=35))
    body.append(box('lp_dark', 0.004, 0.009, Z(1040) - Z(960), x=0.0146, y=ry + 0.002, z=(Z(960) + Z(1040)) / 2, bevel=0.0005))
    # ---- the red-dot on the rig's sight line, on a black riser ----
    gilded_dot(body, ACC, SAT, GLOW, 0.142, 0.1, seg=24)
    # ---- glow: the lit edge along the blade over the trigger ----
    gb = next(g for g in T['gold'] if g['px'][:2] == [862, 1045])
    for sx in (-1, 1):
        body.append(ribbon([[Z(px), Y(py)] for px, py in ((884, 1098), (950, 1089), (1010, 1082), (1040, 1080))], 0.0018, GLOW,
                           cx=sx * (0.4 * gb['hw'] + 0.0004), th=0.0006))
    # nothing ahead of the sight in the ADS window
    for o in body:
        for v in o.data.vertices:
            if v.co.y > 0.085 and v.co.z > 0.1035:      # blender y = -game z, z = game y
                v.co.z = 0.1035
    parts = {'body': assemble('body', body)}

    # ---- pump (frame: pumpRest, moved to the sheet's forend): black sleeve, gold caps, four wound bands ----
    pz, L, r = Z(472), (645 - 300) / M['ppm'], 0.0148
    pump = [lathe([(-L / 2 + 0.012, r - 0.002), (-L / 2 + 0.014, r), (L / 2 - 0.014, r), (L / 2 - 0.012, r - 0.002)],
                  'lp_body', 0.0, seg=14, bevel=0.0006)]
    for za, zb in ((-L / 2, -L / 2 + 0.013), (L / 2 - 0.013, L / 2)):
        pump.append(lathe([(za, r - 0.001), (za + 0.002, r + 0.0016), (zb - 0.002, r + 0.0016), (zb, r - 0.001)], ACC, 0.0,
                          seg=14, bevel=0.0005))
    for i in range(4):
        pump.append(helix_band(ACC, r - 0.0004, 0.0022, 0.0075, -0.05 + i * 0.027, 0.052, -math.pi / 2, 1.0, 0.0, seg=12))
    parts['pump'] = assemble('pump', pump)
    # shell (frame: magSeat): black hull, glow band, satin-gold base
    parts['magazine'] = assemble('magazine', [rod_y('lp_dark', 0.0105, 0.0, -0.055, seg=12, bevel=0.0008),
                                              rod_y(GLOW, 0.0108, -0.014, -0.02, seg=12, bevel=0),
                                              rod_y(SAT, 0.0115, -0.054, -0.069, seg=12, bevel=0.0008)])
    parts.update(ar_moving(charging=False))
    # the rig nodes that follow the sheet
    rn = RIG['shotgun']['nodes']
    rest = rn.get('pumpRest', {}).get('pos', [0, 0.075, -0.27])
    gl = rn['gripL']
    NODES['shotgun@gilded'] = {
        'muzzle': [0, round(by, 4), round(mz, 4)],
        'pumpRest': {'pos': [0, round(py_, 4), round(pz, 4)], 'rot': [0, 0, 0]},
        # the support hand moves with the pump
        'gripL': {**gl, 'pos': [gl['pos'][0], round(gl['pos'][1] + py_ - rest[1], 4), round(gl['pos'][2] + pz - rest[2], 4)]},
        'triggerPivot': {'pos': [0, round(Y(1186), 4), round(Z(1160), 4)], 'rot': [0, 0, 0]},
    }
    return parts



# ------------------------------------------------------------------ HELLFIRE --
def _bv(v):
    from mathutils import Vector
    return Vector(B(*v))

def seg_rod(mat, r, p0, p1, seg=12, r1=None, **kw):
    """Cylinder (or cone, r -> r1) between two game-space points (x, y, z)."""
    a, b = _bv(p0), _bv(p1)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r, radius2=r if r1 is None else r1, depth=d.length,
                                    location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    bpy.ops.object.transform_apply(rotation=True)
    return tag(o, mat, **kw)

def pipe(mat, pts, r, seg=10, rs=None, smooth=50):
    """A round pipe swept along game-space points (x, y, z); rs: a radius per point (flares, tapers)."""
    from mathutils import Vector
    P = [Vector(p) for p in pts]
    rs = rs or [r] * len(P)
    v, prev_n = [], None
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = Vector((1, 0, 0)) if prev_n is None else prev_n
        n = (n - t * n.dot(t)).normalized()
        if n.length < 1e-6:
            n = Vector((0, 1, 0))
        prev_n = n
        bnm = t.cross(n)
        for k in range(seg):
            a = 2 * math.pi * k / seg
            q = p + (n * math.cos(a) + bnm * math.sin(a)) * rs[i]
            v.append(B(q.x, q.y, q.z))
    m = len(P)
    f = [list(range(seg))[::-1], [(m - 1) * seg + k for k in range(seg)]]
    for i in range(m - 1):
        f += [[i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k] for k in range(seg)]
    o = tag(mesh_obj('pipe', v, f), mat, bevel=0)
    o['smooth'] = smooth
    return o

def chain(mat, pts, R=0.0042, wire=0.00125, stretch=1.45):
    """Real chain: oval links along game-space points, every other link turned a quarter round the line."""
    from mathutils import Vector, Matrix
    P = [Vector(p) for p in pts]
    L = [0.0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    step = 2 * (R * stretch - wire) * 0.92          # inner length of a link: the next one hooks through it
    links, s, k = [], 0.0, 0
    while s <= L[-1]:
        i = max(j for j in range(len(L) - 1) if L[j] <= s) if s < L[-1] else len(L) - 2
        u = (s - L[i]) / max(L[i + 1] - L[i], 1e-9)
        c = P[i].lerp(P[i + 1], u)
        t = (P[i + 1] - P[i]).normalized()
        n0 = Vector((1, 0, 0))
        n0 = (n0 - t * n0.dot(t)).normalized() if abs(t.dot(n0)) < 0.95 else Vector((0, 1, 0))
        n = n0 if k % 2 == 0 else t.cross(n0)
        y = n.cross(t)
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=wire, major_segments=10, minor_segments=4,
                                         location=(0, 0, 0))
        o = bpy.context.object
        o.scale = (stretch, 1, 1)
        bpy.ops.object.transform_apply(scale=True)
        tb, yb, nb = _bv(t), _bv(y), _bv(n)
        M = Matrix(((tb.x, yb.x, nb.x), (tb.y, yb.y, nb.y), (tb.z, yb.z, nb.z))).to_4x4()
        M.translation = _bv(c)
        o.matrix_world = M
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        tag(o, mat, bevel=0)
        o['smooth'] = 60
        links.append(o)
        s += step; k += 1
    return links

def ering(mat, C, tilt, ao, bo, ai, bi, h0, h1, seg=36, **kw):
    """An elliptical ring (or, with ai = bi = 0, a solid elliptical slab) on a plane through C (game x, y, z)
    tilted `tilt` rad from level toward the back (+z): a runs along the gun, b across it; from h0 to h1 along
    the plane's normal."""
    ct, st_ = math.cos(tilt), math.sin(tilt)
    nrm = (0, ct, st_); u = (0, -st_, ct)
    def at(a, b, h, ang):
        x = b * math.sin(ang); w = a * math.cos(ang)
        return B(C[0] + x, C[1] + u[1] * w + nrm[1] * h, C[2] + u[2] * w + nrm[2] * h)
    v = []
    solid = ai <= 0
    for (a, b) in ((ao, bo),) + (() if solid else ((ai, bi),)):
        for h in (h0, h1):
            v += [at(a, b, h, 2 * math.pi * k / seg) for k in range(seg)]
    f = []
    O0, O1 = 0, seg
    for k in range(seg):
        j = (k + 1) % seg
        f.append([O0 + k, O0 + j, O1 + j, O1 + k])
    if solid:
        f += [list(range(seg))[::-1], list(range(seg, 2 * seg))]
    else:
        I0, I1 = 2 * seg, 3 * seg
        for k in range(seg):
            j = (k + 1) % seg
            f.append([I0 + j, I0 + k, I1 + k, I1 + j])
            f.append([O0 + j, O0 + k, I0 + k, I0 + j])
            f.append([O1 + k, O1 + j, I1 + j, I1 + k])
    return tag(mesh_obj('ering', v, f), mat, **kw)

def quilt(mat, rivet, poly, Zf, Yf, x0, sx, hd, h, px0=None, out=None):
    """Diamond-quilted leather on a side face (x = sx * x0): pillow pads (low pyramids, shaded round) on a
    diamond lattice of half-diagonal hd sheet px, every pad wholly inside the [px, py] polygon; rivets
    where four pads meet."""
    xs = [q[0] for q in poly]; ys = [q[1] for q in poly]
    v, f, corners = [], [], set()
    j = 0
    y = min(ys)
    while y <= max(ys):
        x = min(xs) + (j % 2) * hd
        while x <= max(xs):
            cs = [(x - hd, y), (x, y - hd), (x + hd, y), (x, y + hd)]
            if all(_inside(c, poly) for c in cs):
                b = len(v)
                for cxp, cyp in cs:
                    v.append(B(sx * x0, Yf(cyp), Zf(cxp)))
                v.append(B(sx * (x0 + h), Yf(y), Zf(x)))
                f += [[b + i, b + (i + 1) % 4, b + 4] if sx > 0 else [b + (i + 1) % 4, b + i, b + 4] for i in range(4)]
                f.append([b + 3, b + 2, b + 1, b] if sx > 0 else [b, b + 1, b + 2, b + 3])
                corners.update(cs)
            x += 2 * hd
        y += hd; j += 1
    o = tag(mesh_obj('quilt', v, f), mat, bevel=0)
    o['smooth'] = 70
    objs = [o]
    for cxp, cyp in corners:
        n = sum(1 for dx, dy in ((hd, 0), (-hd, 0), (0, hd), (0, -hd)) if (round(cxp + dx, 3), round(cyp + dy, 3)) in
                {(round(a, 3), round(b, 3)) for a, b in corners})
        if n >= 3:
            objs.append(ball(rivet, 0.0011, x=sx * (x0 + 0.0003), y=Yf(cyp), z=Zf(cxp)))
    return objs

def hellfire_dot(body, ACC, SAT, GLOW, sy):
    """HELLFIRE sight: a chrome motorcycle headlamp - black housing round a clean round bore, a deep chrome
    bezel with a glow ring, a chrome visor over the top, two swept chrome fins; on a black riser."""
    body.append(side([[0.014, 0.096], [0.014, 0.121], [0.006, 0.1262], [-0.03, 0.1262], [-0.038, 0.121], [-0.044, 0.096]],
                     0.018, 'lp_body', bevel=0.002))
    for sx in (-1, 1):
        body.append(ribbon([[0.012, 0.1215], [-0.034, 0.1215]], 0.0016, ACC, cx=sx * 0.0093, th=0.0008))
        body.append(hexbolt(SAT, sx * 0.009, 0.110, -0.012, r=0.0021, side=sx))
    shell = [(-0.012, 0.0205), (0.012, 0.0205), (0.0205, 0.012), (0.0205, -0.010), (0.011, -0.0195), (-0.011, -0.0195),
             (-0.0205, -0.010), (-0.0205, 0.012)]
    body.append(frame_tube('lp_body', shell, 0.0158, -0.037, 0.021, y=sy, seg=32, bevel=0.0012))
    # the lamp's bezel: a deep chrome cup, stepped, with the glow ring on its face
    body.append(tube(ACC, 0.0236, 0.0158, -0.052, -0.036, y=sy, seg=32, bevel=0.0012))
    body.append(tube(ACC, 0.0212, 0.0158, -0.036, -0.031, y=sy, seg=32, bevel=0.0006))
    body.append(tube(GLOW, 0.0206, 0.0172, -0.0528, -0.0516, y=sy, seg=32, bevel=0))
    body.append(tube(ACC, 0.0196, 0.0158, 0.020, 0.026, y=sy, seg=32, bevel=0.0006))
    body.append(tube(GLOW, 0.0178, 0.0158, 0.0256, 0.0266, y=sy, seg=32, bevel=0))
    # visor over the lamp
    body.append(blade([[0.016, 0.1615], [-0.012, 0.1655], [-0.044, 0.1688], [-0.064, 0.1702], [-0.05, 0.1612], [-0.02, 0.1605]],
                      ACC, t=0.0075, e=0.0022, d=0.003))
    for sx in (-1, 1):
        body.append(ribbon([[0.01, 0.1632], [-0.046, 0.1668]], 0.0016, GLOW, cx=sx * 0.0074, th=0.0006))
        # swept fins on the lamp's flanks
        body.append(blade([[-0.044, sx * 0.0222], [-0.012, sx * 0.0212], [0.022, sx * 0.0302], [0.002, sx * 0.0246], [-0.036, sx * 0.0236]],
                          ACC, cx=sy - 0.004, t=0.0012, e=0.0004, d=0.0012, axis='y'))


def rifle_hellfire():
    """HELLFIRE rifle (legendary), from its model sheet (tools/blender/ref/hellfire_rifle_sheet.jpg): a black
    chopper turned into a rifle - chrome trim, quilted leather, a finned engine, exhaust pipes, a chain, and a
    glowing socket on top that holds the skull (a separate model). hellfire_trace.py traces the black body's
    silhouette (receiver, grip, stock: their widths from the top view) and the magazine; the chrome plates and
    glow lines are drawn here in sheet px through the same map; everything round is modelled.
    Materials: lp_accent_rifle mirror chrome, lp_metal dark chrome (hardware), lp_body black paint,
    lp_grip black leather, lp_dark gunmetal, lp_glow hellfire orange.
    The sheet is drawn at one height scale (1800 px/m) with its grip on the rig's grip; its long stock is
    pressed to the rig's length. Nodes that follow it: muzzle, trigger, the support hand's handguard."""
    ACC = 'lp_accent_rifle'
    SAT = 'lp_metal'
    GLOW = 'lp_glow'
    T = json.load(open(os.path.join(HERE, 'ref', 'hellfire_rifle.json')))
    M = T['map']
    xa = [a for a, _ in M['xmap']]; za = [b for _, b in M['xmap']]
    def Z(px):
        if px <= xa[0]: return za[0] + (px - xa[0]) * (za[1] - za[0]) / (xa[1] - xa[0])
        if px >= xa[-1]: return za[-1] + (px - xa[-1]) * (za[-1] - za[-2]) / (xa[-1] - xa[-2])
        return float(np.interp(px, xa, za))
    Y = lambda py: 0.075 + (M['bore'] - py) / M['ppm']
    P = lambda pts: [[Z(px), Y(py)] for px, py in pts]
    G = lambda px, py, x=0.0: (x, Y(py), Z(px))
    bore, sy = 0.075, 0.142
    HW = {'receiver': 0.0165, 'grip': 0.0135, 'stock': 0.0195}
    body = []

    # ---- black body: the traced silhouette, each zone at its width ----
    rec = None
    for zone, pieces in T['body'].items():
        for k in pieces:
            mat = 'lp_body'
            o = side(k['outline'], 2 * HW[zone], mat, bevel=0.003, segs=1, angle=25)
            for h in k['holes']:
                cut(o, side(h, 0.08, 'x'))
            if zone == 'receiver':
                rec = o
            body.append(o)
    # the socket: an elliptical pit in the receiver's top where the sheet's ring is, flush with the top, tilted
    # to face the shooter (the skull, a separate model, sits in it; the ring stays under the ADS window)
    sc = (0.0, 0.1, Z(893))
    tilt = 0.5
    pit = lambda: ering('x', sc, tilt, 0.0245, 0.0152, 0, 0, -0.016, 0.03)
    cut(rec, pit())
    body.append(ering('lp_dark', sc, tilt, 0.0247, 0.0154, 0, 0, -0.0165, -0.0145, bevel=0))
    body.append(ering(ACC, sc, tilt, 0.0315, 0.0205, 0.0243, 0.015, -0.006, 0.0022, bevel=0.0012))
    body.append(ering(GLOW, sc, tilt, 0.0247, 0.0154, 0.0228, 0.0138, -0.009, 0.0016, bevel=0))
    body.append(ering(GLOW, sc, tilt, 0.0228, 0.0138, 0.0205, 0.012, -0.0155, -0.0135, bevel=0))   # a glow rim in the pit
    # ---- chrome plates (sheet px), each raised past its zone's side and chamfered; the big ones swell ----
    def chrome(pts, zone, loft=0.0, ch=0.0012, holes=()):
        hw = HW[zone] + 0.0018
        o = plate(P(pts), ACC, hw, ch)
        for h in holes:
            cut(o, side(P(h), 0.09, 'x'))
        body.append(o)
        if loft:
            lo, _ = blade_loft(P(pts), ACC, HW[zone] + loft, step=0.012)
            body.append(lo)
        return o
    # the plates as drawn on the sheet (ref/hellfire_rifle_chrome.json, checked against it with sheet_overlay.py)
    CH = json.load(open(os.path.join(HERE, 'ref', 'hellfire_rifle_chrome.json')))
    for zone, loft, pts in CH['plates']:
        xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
        o = chrome(pts, zone, loft=loft)
        if max(xs) > 830 and min(xs) < 960 and min(ys) < 140:       # round the socket
            cut(o, pit())
    panel, gpanel = CH['panels']['stock'], CH['panels']['grip']
    for pts, zone, d in ((panel, 'stock', 0.0045), (gpanel, 'grip', 0.0022)):     # each panel's chrome rim
        r_ = plate(_inset(P(pts), -d), ACC, HW[zone] + 0.0016, 0.0012)
        cut(r_, side(P(pts), 0.09, 'x'))
        body.append(r_)
    # quilted leather, both sides
    for sx in (-1, 1):
        body += quilt('lp_grip', SAT, panel, Z, Y, HW['stock'], sx, 22, 0.0026)
        body += quilt('lp_grip', SAT, gpanel, Z, Y, HW['grip'], sx, 16, 0.0022)

    # ---- spikes off the plates' tips ----
    for (px, py), (dx, dy), L in (((1024, 64), (0.2, -1), 0.011), ((1430, 98), (0.6, -0.8), 0.01), ((1456, 352), (0.25, 1), 0.012),
                                  ((1100, 350), (1, 0.15), 0.01), ((530, 342), (-1, -0.2), 0.009), ((903, 160), (0, 1), 0.007),
                                  ((871, 270), (0, 1), 0.006)):
        n = math.hypot(dx, dy)
        b = G(px, py)
        tip = (0.0, b[1] - dy / n * L, b[2] + dx / n * L * (1 if px < 925 else 1))
        tip = (0.0, Y(py) - dy / n * L, Z(px) + dx / n * L)
        body.append(seg_rod(ACC, 0.0042, b, tip, seg=4, r1=0.0002, bevel=0))

    # ---- rivets along the chrome ----
    riv = [(760, 86, 'receiver'), (960, 66, 'receiver'), (1000, 116, 'receiver'), (650, 140, 'receiver'), (742, 228, 'receiver'),
           (1150, 106, 'stock'), (1250, 103, 'stock'), (1350, 106, 'stock'), (1425, 200, 'stock'), (1440, 300, 'stock'),
           (1330, 246, 'stock'), (1230, 240, 'stock'), (1000, 362, 'grip'), (1060, 352, 'grip'), (566, 340, 'receiver'),
           (356, 90, 'receiver'), (356, 176, 'receiver')]
    for px, py, zone in riv:
        for sx in (-1, 1):
            body.append(ball(SAT, 0.0016, x=sx * (HW[zone] + 0.0021), y=Y(py), z=Z(px)))

    # ---- glow: the sheet's orange regions as they are, laid over the sides (just proud of the chrome) ----
    for g in T['glow']:
        body.append(side(g['outline'], 2 * (HW[g['zone']] + 0.0022), GLOW, bevel=0))

    # ---- engine: a finned cylinder through the lower receiver, standing out both sides ----
    e0, e1 = (772, 204), (816, 152)
    for sx in (-1, 1):
        x = sx * (HW['receiver'] - 0.002)
        a, b = G(*e0, x), G(*e1, x)
        d = [b[i] - a[i] for i in range(3)]
        body.append(seg_rod(SAT, 0.0085, a, b, seg=14, bevel=0.0006))
        for i in range(6):
            t = 0.12 + 0.76 * i / 5
            c = tuple(a[k] + d[k] * t for k in range(3))
            n = math.sqrt(sum(q * q for q in d))
            h = tuple(0.0011 * q / n for q in d)
            body.append(seg_rod(ACC, 0.0175 - 0.002 * abs(i - 2.5) / 2.5, tuple(c[k] - h[k] for k in range(3)),
                                tuple(c[k] + h[k] for k in range(3)), seg=16, bevel=0))
        cap = tuple(b[k] + d[k] * 0.06 for k in range(3))
        body.append(seg_rod(ACC, 0.0098, b, cap, seg=14, bevel=0.0008))
        body.append(seg_rod(SAT, 0.003, cap, tuple(cap[k] + d[k] * 0.12 for k in range(3)), seg=8, bevel=0))   # spark plug

    # ---- exhaust: a pipe down each side, out of the engine and forward along the handguard, flared tips ----
    for sx in (-1, 1):
        xo = sx * (HW['receiver'] + 0.0042)
        path = [G(784, 200, sx * HW['receiver'] * 0.6), G(764, 200, xo), G(720, 192, xo), G(640, 184, xo), G(540, 180, xo),
                G(430, 178, xo), G(380, 176, xo), G(364, 175, xo)]
        rs = [0.0042] * 6 + [0.0055, 0.0062]
        body.append(pipe(ACC, path, 0.0042, seg=12, rs=rs))
        body.append(pipe('lp_dark', [G(370, 175.5, xo), G(361, 175, xo)], 0.0048, seg=12))      # the dark bore of the tip
        for px in (600, 470):    # clamps
            body.append(seg_rod(SAT, 0.0055, G(px + 4, 181, xo), G(px - 4, 181, xo), seg=10, bevel=0.0004))

    # ---- barrel, gas block, sight post, gas tube, muzzle brake ----
    body.append(rod('lp_dark', 0.0078, Z(115), Z(340), y=bore, seg=14, bevel=0.0006))
    body.append(lathe([(Z(188), 0.0095), (Z(192), 0.0118), (Z(214), 0.0118), (Z(218), 0.0095)], ACC, bore, seg=16, bevel=0.0006))
    body.append(side(P([(214, 168), (252, 168), (256, 142), (262, 104), (266, 74), (250, 72), (242, 92), (232, 118), (218, 134)]),
                     0.012, ACC, bevel=0.0015))
    body.append(rod(ACC, 0.0058, Z(250), Z(340), y=Y(157), seg=12, bevel=0.0005))
    mz = Z(26)
    body.append(lathe([(mz, 0.0105), (mz + 0.003, 0.0122), (Z(80), 0.0122), (Z(100), 0.0108), (Z(118), 0.0098)], ACC, bore,
                      seg=8, bevel=0.0008, angle=30))
    body.append(tube(GLOW, 0.0112, 0.0062, mz - 0.0008, mz + 0.0004, y=bore, seg=16, bevel=0))
    for i in range(3):     # glowing ports
        for sx in (-1, 1):
            body.append(box(GLOW, 0.0016, 0.007, 0.0048, x=sx * 0.0118, y=bore, z=mz + 0.008 + i * 0.0085, bevel=0))

    # ---- the sight on the rig's sight line ----
    hellfire_dot(body, ACC, SAT, GLOW, sy)

    # ---- the chain: over the top of the handguard and down the left side, hanging off below ----
    xl = -(HW['receiver'] + 0.004)
    path = [G(426, 66, 0.008), G(444, 60, 0.0), G(462, 62, -0.012), G(478, 72, xl), G(494, 96, xl), G(510, 122, xl),
            G(528, 150, xl - 0.001), G(546, 176, xl - 0.002), G(560, 196, xl - 0.004), G(566, 206, xl - 0.006)]
    body += chain(ACC, path)

    # nothing ahead of the sight in the ADS window
    for o in body:
        for v in o.data.vertices:
            if v.co.y > 0.085 and v.co.z > 0.1035:      # blender y = -game z, z = game y
                v.co.z = 0.1035
    parts = {'body': assemble('body', body)}

    # ---- magazine (frame: magSeat): the traced black body, chrome cap, ribs, glow edges ----
    (sp, srx) = T['mag_seat']
    cr, sr = math.cos(srx), math.sin(srx)
    # game -> the seat's frame: the inverse of its turn about x (three.js: y' = y c - z s, z' = y s + z c)
    seat = lambda q, cr=cr, sr=sr: [(q[0] - sp[2]) * cr - (q[1] - sp[1]) * sr, (q[1] - sp[1]) * cr + (q[0] - sp[2]) * sr]
    S = lambda pts: [seat(q) for q in P(pts)]
    mag = []
    for k in T['mag']:
        mag.append(side(k['outline'], 0.026, 'lp_body', bevel=0.002, segs=1, angle=25))
    for pts in CH['mag']:
        mag.append(plate(S(pts), ACC, 0.0148, 0.0012))
    for sx in (-1, 1):
        for a, b in (((640, 230), (575, 330)), ((680, 240), (612, 360)), ((716, 250), (650, 380))):
            mag.append(ribbon(S([a, ((a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2), b]), 0.0028, 'lp_dark', cx=sx * 0.0131, th=0.0012))
        mag.append(ball(SAT, 0.0014, x=sx * 0.0152, y=seat(P([(575, 352)])[0])[1], z=seat(P([(575, 352)])[0])[0]))
    for g in T['mag_glow']:
        mag.append(side(g, 0.0302, GLOW, bevel=0))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving(charging=False))
    # the trigger: a chrome hook (frame: triggerPivot, moved to the sheet's)
    old = parts.pop('trigger'); me = old.data
    bpy.data.objects.remove(old); bpy.data.meshes.remove(me)
    tp = (868, 206)
    parts['trigger'] = assemble('trigger', [side([[Z(px) - Z(tp[0]), Y(py) - Y(tp[1])] for px, py in
                                                  ((862, 204), (874, 204), (879, 220), (874, 236), (862, 246), (852, 248), (862, 236), (867, 220))],
                                                 0.0055, ACC, bevel=0.0008)])
    rn = RIG['rifle']['nodes']
    hg = rn['handguard']
    NODES['rifle@hellfire'] = {
        'muzzle': [0, bore, round(mz - 0.001, 4)],
        'triggerPivot': {'pos': [0, round(Y(tp[1]), 4), round(Z(tp[0]), 4)], 'rot': [0, 0, 0]},
        # the support hand holds the receiver's front (the sheet has no handguard ahead of it)
        'handguard': {**hg, 'r': 0.031, 'z0': -0.15, 'z1': round(Z(345), 4)},
    }
    return parts


# ---------------------------------------------------------------------- lmg --
def lmg():
    """HX-100 light machine gun on the rifle rig: long boxy receiver, hinged feed cover,
    ventilated heat shroud, folded bipod, skeleton stock and a 100-round box (magazine)."""
    ACC = 'lp_accent_lmg'
    bore = 0.075
    body = []
    lower_rig(body, ACC)
    # receiver: a long slab, ejection port on the right, belt window on the left
    rc = side([[0.055, 0.056], [0.055, 0.098], [0.046, 0.104], [-0.2, 0.104], [-0.212, 0.096], [-0.212, 0.056]], 0.042, 'lp_body', bevel=0.003)
    cut(rc, box('x', 0.012, 0.016, 0.05, x=0.022, y=0.08, z=-0.07))
    cut(rc, box('x', 0.012, 0.014, 0.05, x=-0.022, y=0.088, z=-0.12))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.015, 0.048, x=0.0165, y=0.08, z=-0.07, bevel=0))
    body.append(box('lp_dark', 0.004, 0.013, 0.048, x=-0.0165, y=0.088, z=-0.12, bevel=0))
    # brass belt links showing in the left window
    for i in range(4):
        body.append(rod_x('lp_metal', 0.0032, -0.02, -0.006, y=0.088, z=-0.103 - i * 0.012, seg=8, bevel=0))
    # side ribs and the gun's colour band
    for sx in (-1, 1):
        body.append(side([[-0.02, 0.07], [-0.19, 0.07], [-0.19, 0.064], [-0.02, 0.064]], 0.002, 'lp_metal', cx=sx * 0.0215, bevel=0.0006))
        body.append(side([[0.04, 0.096], [-0.005, 0.096], [-0.005, 0.074], [0.04, 0.074]], 0.002, ACC, cx=sx * 0.0215, bevel=0.0006))
    # charging handle on the right
    body.append(box('lp_metal', 0.014, 0.008, 0.016, x=0.027, y=0.09, z=-0.16, bevel=0.0015))
    # hinged feed cover (accent), its hinge pin at the rear, latch at the front
    fc = side([[0.035, 0.104], [0.03, 0.111], [-0.19, 0.111], [-0.198, 0.104]], 0.038, ACC, bevel=0.002)
    body.append(fc)
    body.append(rod_x('lp_metal', 0.0045, -0.022, 0.022, y=0.106, z=0.03, seg=10, bevel=0.0006))
    body.append(box('lp_dark', 0.03, 0.005, 0.01, y=0.112, z=-0.19, bevel=0.001))
    # rail on the cover behind the shroud and the red dot on it
    rail(body, 0.1145, 0.03, -0.08, 5)
    red_dot(body, ACC, 0.142, -0.004, 0.0145, 0.016, 0.04, -0.024, 0.118)
    # ventilated octagonal heat shroud over the barrel
    hs = front(octagon(0.05, 0.05, bore), -0.205, -0.5, ACC, bevel=0.003)
    cut(hs, rod('x', 0.016, -0.19, -0.52, y=bore, seg=8, flat=True))
    for sx in (-1, 1):
        for i in range(6):
            cut(hs, box('x', 0.02, 0.012, 0.03, x=sx * 0.023, y=bore, z=-0.24 - i * 0.044, bevel=0))
    for i in range(5):
        cut(hs, box('x', 0.012, 0.02, 0.026, y=bore + 0.024, z=-0.262 - i * 0.044, bevel=0))
    body.append(hs)
    body.append(rod('lp_dark', 0.0265, -0.2, -0.214, y=bore, seg=12, bevel=0.0012))
    body.append(rod('lp_dark', 0.0245, -0.494, -0.506, y=bore, seg=12, bevel=0.0012))
    # heavy barrel, front sight post, slotted flash hider and an accent crown
    body.append(rod('lp_metal', 0.0105, -0.2, -0.58, y=bore, seg=14, bevel=0.0008))
    body.append(box('lp_body', 0.008, 0.016, 0.01, y=bore + 0.031, z=-0.49, bevel=0.0015))
    fh = rod('lp_dark', 0.0125, -0.578, -0.618, y=bore, seg=8, flat=True, bevel=0.0015)
    for a in range(3):
        cut(fh, box('x', 0.003, 0.03, 0.026, y=bore, z=-0.604, rz=a * math.pi / 3, bevel=0))
    body.append(fh)
    body.append(rod(ACC, 0.0128, -0.615, -0.62, y=bore, seg=8, flat=True, bevel=0.0008))
    # folded bipod: clamp under the shroud's front, two legs swept back
    body.append(box('lp_body', 0.034, 0.014, 0.022, y=bore - 0.031, z=-0.485, bevel=0.002))
    for sx in (-1, 1):
        body.append(rod('lp_metal', 0.0042, -0.48, -0.31, x=sx * 0.011, y=bore - 0.036, seg=8, bevel=0))
        body.append(rod('lp_grip', 0.0058, -0.33, -0.3, x=sx * 0.011, y=bore - 0.036, seg=8, bevel=0.001))
    # skeleton stock with a cheek rest and a thick pad
    st = side([[0.05, 0.1], [0.24, 0.106], [0.244, 0.1], [0.244, 0.008], [0.21, 0.004], [0.16, 0.032], [0.1, 0.05], [0.05, 0.044]],
              0.032, 'lp_body', bevel=0.004, segs=2)
    cut(st, side([[0.09, 0.088], [0.205, 0.092], [0.205, 0.03], [0.17, 0.036], [0.1, 0.058]], 0.05, 'x'))
    body.append(st)
    body.append(side([[0.12, 0.106], [0.226, 0.112], [0.226, 0.1], [0.12, 0.096]], 0.03, ACC, bevel=0.003))
    body.append(box('lp_grip', 0.04, 0.104, 0.018, y=0.055, z=0.25, bevel=0.004, segs=2))
    parts = {'body': assemble('body', body)}
    # 100-round box (frame: magSeat): a neck into the magwell, a squat ribbed box, accent lid
    mag = [box('lp_dark', 0.022, 0.04, 0.058, y=-0.012, z=-0.006, bevel=0.002),
           box('lp_dark', 0.06, 0.09, 0.104, x=0.006, y=-0.075, z=-0.012, bevel=0.004, segs=2)]
    for sx in (-1, 1):
        for i in range(3):
            mag.append(box('lp_dark', 0.003, 0.07, 0.008, x=0.006 + sx * 0.031, y=-0.078, z=-0.05 + i * 0.038, bevel=0.0008))
    mag.append(box(ACC, 0.064, 0.012, 0.108, x=0.006, y=-0.122, z=-0.012, bevel=0.003))
    mag.append(box('lp_metal', 0.012, 0.006, 0.03, x=0.006, y=-0.03, z=-0.068, bevel=0.001))
    parts['magazine'] = assemble('magazine', mag)
    parts.update(ar_moving(charging=False))
    return parts


# --------------------------------------------------------------------- kick --
def kick():
    """KICK-2 blast shotgun on the rifle rig: short receiver, twin stubby barrels inside a vented
    block, a flared blast cup at the muzzle (it reads as what throws you back), compact stock, 2-shell clip."""
    ACC = 'lp_accent_kick'
    bore = 0.075
    body = []
    lower_rig(body, ACC)
    rc = side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.108], [-0.15, 0.108], [-0.162, 0.098], [-0.162, 0.056]], 0.046, 'lp_body', bevel=0.003)
    cut(rc, box('x', 0.012, 0.016, 0.044, x=0.024, y=0.082, z=-0.06))
    body.append(rc)
    body.append(box('lp_dark', 0.004, 0.015, 0.042, x=0.0215, y=0.082, z=-0.06, bevel=0))
    for sx in (-1, 1):
        body.append(side([[0.04, 0.098], [-0.14, 0.098], [-0.14, 0.088], [0.04, 0.088]], 0.002, ACC, cx=sx * 0.0236, bevel=0.0006))
    # twin barrels
    for sx in (-1, 1):
        body.append(rod('lp_metal', 0.0112, -0.155, -0.41, x=sx * 0.0125, y=bore, seg=14, bevel=0.0008))
    # vented barrel block: an accent jacket with deep cross slots
    bl = front(octagon(0.058, 0.054, bore, k=0.3), -0.16, -0.36, ACC, bevel=0.004)
    for sx in (-1, 1):
        cut(bl, rod('x', 0.0122, -0.15, -0.37, x=sx * 0.0125, y=bore, seg=12))
    for i in range(5):
        cut(bl, box('x', 0.07, 0.008, 0.014, y=bore + 0.02, z=-0.19 - i * 0.034, bevel=0))
        cut(bl, box('x', 0.07, 0.008, 0.014, y=bore - 0.02, z=-0.19 - i * 0.034, bevel=0))
    body.append(bl)
    # flared blast cup: a short cone opening forward, dark inside, accent lip
    body.append(rod('lp_dark', 0.03, -0.37, -0.43, y=bore, seg=16, r1=0.036, bevel=0.002))
    body.append(tube(ACC, 0.0375, 0.032, -0.426, -0.432, y=bore, seg=24, bevel=0.0008))
    for sx in (-1, 1):
        body.append(tube('lp_dark', 0.0105, 0.0085, -0.427, -0.431, x=sx * 0.0125, y=bore, seg=12, bevel=0))
    # top heat fins over the block (low: clear of the sight window)
    for i in range(4):
        body.append(box('lp_metal', 0.044, 0.006, 0.006, y=bore + 0.031, z=-0.2 - i * 0.04, bevel=0.001))
    # compact stock with a thick pad
    st = side([[0.05, 0.1], [0.2, 0.102], [0.204, 0.096], [0.204, 0.022], [0.17, 0.018], [0.1, 0.05], [0.05, 0.044]], 0.036, ACC, bevel=0.004, segs=2)
    cut(st, side([[0.11, 0.086], [0.18, 0.088], [0.18, 0.04], [0.15, 0.044]], 0.05, 'x'))
    body.append(st)
    body.append(box('lp_grip', 0.04, 0.09, 0.02, y=0.06, z=0.212, bevel=0.004, segs=2))
    red_dot(body, ACC, 0.142, -0.004, 0.0145, 0.016, 0.04, -0.024, 0.108)
    parts = {'body': assemble('body', body)}
    # 2-shell clip (frame: magSeat): a stubby block with two shell heads showing at the top
    clip = [box('lp_dark', 0.03, 0.07, 0.05, y=-0.03, z=-0.006, bevel=0.003),
            box(ACC, 0.034, 0.012, 0.054, y=-0.068, z=-0.006, bevel=0.002)]
    for sz in (-0.018, 0.006):
        clip.append(rod_y('lp_metal', 0.0085, 0.004, 0.008, z=sz, seg=12, bevel=0))
    parts['magazine'] = assemble('magazine', clip)
    parts.update(ar_moving(charging=False))
    return parts


# --------------------------------------------------------------------- rail --
def rail():
    """RG-7 VOLT railgun on the rifle rig: a boxy receiver, two flat rails over and under the bore with
    glowing coil rings between them (lp_glow: the game drives their glow with the charge), a muzzle yoke,
    a power cell for a magazine and a compact stock."""
    ACC = 'lp_accent_rail'
    GLOW = 'lp_glow'
    bore = 0.075
    body = []
    lower_rig(body, ACC)
    rc = side([[0.055, 0.056], [0.055, 0.1], [0.044, 0.106], [-0.17, 0.106], [-0.182, 0.096], [-0.182, 0.05]], 0.044, 'lp_body', bevel=0.003)
    cut(rc, box('x', 0.012, 0.012, 0.06, x=0.023, y=0.09, z=-0.08))
    body.append(rc)
    body.append(box(GLOW, 0.004, 0.006, 0.058, x=0.0205, y=0.09, z=-0.08, bevel=0))
    body.append(box(GLOW, 0.004, 0.006, 0.058, x=-0.0205, y=0.09, z=-0.08, bevel=0))
    for sx in (-1, 1):
        body.append(side([[0.04, 0.072], [-0.16, 0.072], [-0.16, 0.06], [0.04, 0.06]], 0.002, ACC, cx=sx * 0.0225, bevel=0.0006))
    # capacitor housing where the rails leave the receiver
    body.append(front(octagon(0.056, 0.064, bore, k=0.35), -0.17, -0.215, ACC, bevel=0.004))
    # the two rails: flat bars with a bevelled edge, a slot of light between them along the bore
    for dy in (-1, 1):
        r = box('lp_metal', 0.03, 0.01, 0.45, y=bore + dy * 0.0225, z=-0.435, bevel=0.002, segs=2)
        for i in range(7):
            cut(r, box('x', 0.034, 0.004, 0.012, y=bore + dy * 0.0275, z=-0.25 - i * 0.055, bevel=0))
        body.append(r)
    body.append(box(GLOW, 0.006, 0.033, 0.43, y=bore, z=-0.44, bevel=0))
    # coil rings: square loops wrapping both rails, glowing
    for i in range(5):
        z = -0.25 - i * 0.075
        body.append(front([(-0.022, bore + 0.034), (0.022, bore + 0.034), (0.022, bore - 0.034), (-0.022, bore - 0.034)],
                          z - 0.006, z + 0.006, GLOW, bevel=0.0015))
        for sx in (-1, 1):
            body.append(box('lp_dark', 0.004, 0.06, 0.016, x=sx * 0.0235, y=bore, z=z, bevel=0.001))
    # muzzle yoke closing the rails, accent, with a glowing aperture ring
    yk = box(ACC, 0.046, 0.066, 0.02, y=bore, z=-0.655, bevel=0.004)
    cut(yk, rod('x', 0.008, -0.64, -0.67, y=bore, seg=12))
    body.append(yk)
    body.append(tube(GLOW, 0.011, 0.008, -0.666, -0.664, y=bore, seg=16, bevel=0))
    # cable running from the cell up to the capacitor on the left
    body.append(rod('lp_dark', 0.0035, -0.03, -0.17, x=-0.024, y=0.06, seg=8, bevel=0))
    # compact stock
    st = side([[0.05, 0.1], [0.22, 0.104], [0.224, 0.098], [0.224, 0.014], [0.19, 0.01], [0.12, 0.05], [0.05, 0.044]], 0.034, ACC, bevel=0.004, segs=2)
    cut(st, side([[0.1, 0.088], [0.2, 0.09], [0.2, 0.03], [0.17, 0.034], [0.11, 0.06]], 0.05, 'x'))
    body.append(st)
    body.append(box('lp_grip', 0.04, 0.094, 0.018, y=0.058, z=0.232, bevel=0.004, segs=2))
    red_dot(body, ACC, 0.142, -0.004, 0.0145, 0.016, 0.04, -0.024, 0.106)
    parts = {'body': assemble('body', body)}
    # power cell (frame: magSeat)
    cell = [box('lp_dark', 0.028, 0.1, 0.05, y=-0.045, z=-0.006, bevel=0.003),
            box(GLOW, 0.03, 0.05, 0.02, y=-0.05, z=-0.006, bevel=0.001),
            box(ACC, 0.032, 0.012, 0.054, y=-0.098, z=-0.006, bevel=0.002)]
    parts['magazine'] = assemble('magazine', cell)
    parts.update(ar_moving(charging=False))
    return parts

# --------------------------------------------------------------------- beam --
def beam():
    """EX-9 VERDICT execution beam projector on the rifle rig: a squat receiver with a glass core
    window (lp_glow: the game drives its glow with the beam's heat), a finned heat-sink shroud,
    a short emitter barrel with a glowing lens and three prongs around it, a compact stock and
    the power cell for a magazine."""
    ACC = 'lp_accent_beam'
    GLOW = 'lp_glow'
    bore = 0.075
    body = []
    lower_rig(body, ACC)
    rc = side([[0.055, 0.056], [0.055, 0.104], [0.044, 0.112], [-0.13, 0.112], [-0.142, 0.1], [-0.142, 0.05]], 0.05, 'lp_body', bevel=0.003)
    # core window on both flanks and the top
    for sx in (-1, 1):
        cut(rc, box('x', 0.012, 0.022, 0.09, x=sx * 0.026, y=0.086, z=-0.06))
    body.append(rc)
    body.append(rod(GLOW, 0.016, -0.015, -0.105, y=0.086, seg=12, bevel=0))
    for i in range(3):
        body.append(tube('lp_dark', 0.019, 0.0165, -0.028 - i * 0.03, -0.034 - i * 0.03, y=0.086, seg=16, bevel=0))
    for sx in (-1, 1):
        body.append(side([[0.04, 0.062], [-0.13, 0.062], [-0.13, 0.054], [0.04, 0.054]], 0.002, ACC, cx=sx * 0.0255, bevel=0.0006))
    # heat-sink shroud: an accent octagon jacket with deep fins
    sh = front(octagon(0.062, 0.07, bore, k=0.32), -0.14, -0.31, ACC, bevel=0.004)
    for i in range(6):
        cut(sh, box('x', 0.08, 0.09, 0.008, y=bore, z=-0.16 - i * 0.026, bevel=0))
    body.append(sh)
    body.append(front(octagon(0.05, 0.058, bore, k=0.32), -0.14, -0.31, 'lp_dark', bevel=0.002))
    # emitter barrel, lens ring and glowing lens
    body.append(rod('lp_metal', 0.022, -0.31, -0.43, y=bore, seg=16, bevel=0.0015))
    body.append(tube(ACC, 0.026, 0.02, -0.33, -0.345, y=bore, seg=20, bevel=0.0008))
    body.append(tube('lp_metal', 0.024, 0.016, -0.43, -0.445, y=bore, seg=20, bevel=0.0008))
    body.append(rod(GLOW, 0.016, -0.428, -0.438, y=bore, seg=16, bevel=0))
    # three emitter prongs reaching past the lens
    for i in range(3):
        a = math.pi / 2 + i * 2 * math.pi / 3
        px, py = math.cos(a) * 0.032, bore + math.sin(a) * 0.032
        body.append(box(ACC, 0.01, 0.01, 0.1, x=px, y=py, z=-0.48, rz=a, bevel=0.002))
        body.append(box(GLOW, 0.004, 0.004, 0.012, x=px * 0.85, y=bore + (py - bore) * 0.85, z=-0.525, rz=a, bevel=0))
    # cable from the cell to the shroud
    body.append(rod('lp_dark', 0.0035, -0.03, -0.15, x=0.026, y=0.06, seg=8, bevel=0))
    st = side([[0.05, 0.1], [0.21, 0.104], [0.214, 0.098], [0.214, 0.016], [0.18, 0.012], [0.11, 0.05], [0.05, 0.044]], 0.034, ACC, bevel=0.004, segs=2)
    cut(st, side([[0.1, 0.088], [0.19, 0.09], [0.19, 0.032], [0.16, 0.036], [0.11, 0.06]], 0.05, 'x'))
    body.append(st)
    body.append(box('lp_grip', 0.04, 0.094, 0.018, y=0.058, z=0.222, bevel=0.004, segs=2))
    red_dot(body, ACC, 0.146, -0.004, 0.0145, 0.016, 0.04, -0.024, 0.112)
    parts = {'body': assemble('body', body)}
    cell = [box('lp_dark', 0.028, 0.1, 0.05, y=-0.045, z=-0.006, bevel=0.003),
            box(GLOW, 0.03, 0.05, 0.02, y=-0.05, z=-0.006, bevel=0.001),
            box(ACC, 0.032, 0.012, 0.054, y=-0.098, z=-0.006, bevel=0.002)]
    parts['magazine'] = assemble('magazine', cell)
    parts.update(ar_moving(charging=False))
    return parts

# --------------------------------------------------------------------- star --
def _qbez(p0, p1, p2, n):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in [i / n for i in range(n)]]

def blade_outline(k=1.0, s=1.0):
    """One hooked star blade (fx/stars.js bladeShape), +v outward, as a closed [u, v] polygon."""
    a, c1, b = (-0.34 * k, 0.28), (-0.08 * k, 0.62), (0.42 * k, 1.0)
    c2, d = (0.12 * k, 0.6), (0.3 * k, 0.24)
    pts = _qbez(a, c1, b, 6) + _qbez(b, c2, d, 6) + [d]
    return [(u * s, v * s) for u, v in pts]

def flat_poly(pts, y0, y1, mat, cx=0.0, cz=0.0, rot=0.0, **kw):
    """A [u, v] outline lying flat (game xz plane, v toward -z before `rot`), from y0 to y1."""
    cr, sr = math.cos(rot), math.sin(rot)
    xz = [(cx + u * cr - v * sr, cz - (u * sr + v * cr)) for u, v in pts]
    n = len(xz)
    v = [B(x, y0, z) for x, z in xz] + [B(x, y1, z) for x, z in xz]
    f = [list(range(n)), list(range(n, 2 * n))[::-1]]
    for i in range(n):
        j = (i + 1) % n
        f.append([i, n + i, n + j, j])
    o = tag(mesh_obj('flat', v, f), mat, **kw)
    # face winding depends on the outline's direction: let Blender sort the normals out
    activate(o)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    return o

def star_flat(out, r, x, y, z, edge, spin=0.0):
    """A three-bladed star lying flat at (x, y, z), radius r: gunmetal blades over green cutting edges,
    a dark hub with a glowing ring (the user's TRI-STAR design)."""
    for i in range(3):
        rot = spin + i * 2 * math.pi / 3
        out.append(flat_poly(blade_outline(1.15, r * 1.12), y - 0.0035, y + 0.0035, edge, cx=x, cz=z, rot=rot - 0.16, bevel=0.0006))
        out.append(flat_poly(blade_outline(1.0, r), y - 0.005, y + 0.005, 'lp_metal', cx=x, cz=z, rot=rot, bevel=0.0012))
    out.append(rod_y('lp_dark', r * 0.34, y - r * 0.11, y + r * 0.11, x=x, z=z, seg=16, bevel=0.001))
    out.append(rod_y('lp_glow', r * 0.23, y + r * 0.11, y + r * 0.125, x=x, z=z, seg=16, bevel=0))
    out.append(rod_y('lp_dark', r * 0.15, y + r * 0.11, y + r * 0.13, x=x, z=z, seg=16, bevel=0))

HOOK_HINGE = (0.0, 0.0, -0.04)      # lowpoly.js HOOK_HINGE: the break-top hinge
HOOK_HAMMER = (0.0, 0.03, 0.05)     # lowpoly.js HOOK_HAMMER: the hammer pivot

def shift(o, frame):
    """Move a part authored in weapon space into its node's frame (subtract the node position)."""
    from mathutils import Matrix
    x, y, z = frame
    o.data.transform(Matrix.Translation(B(-x, -y, -z)))
    return o

def hook():
    """HK-6 TETHER grapple revolver, a long-barrel break-top six-shooter. The fixed half is the lower frame,
    standing breech with the stirrup latch, trigger guard and a curved walnut grip with a steel butt; the
    `break` part (barrel, top strap, cylinder, hook launcher) tips down on the hinge in front of the trigger
    guard to reload. The hook rides in the launcher mouth under the muzzle (its own part)."""
    ACC = 'lp_accent_hook'
    body = []
    # lower frame + standing breech (the top strap of the break latches onto it)
    fr = side([[0.058, 0.014], [0.05, 0.052], [0.026, 0.056], [0.016, 0.052], [0.016, 0.006], [-0.034, 0.005],
               [-0.044, 0.002], [-0.046, -0.006], [-0.006, -0.004], [0.004, -0.002], [0.022, -0.004]], 0.02, 'lp_body', bevel=0.002)
    cut(fr, rod_x('x', 0.0058, -0.02, 0.02, y=0.0, z=-0.04, seg=12))
    body.append(fr)
    body.append(rod('lp_dark', 0.0035, 0.016, 0.02, y=0.024, seg=10, bevel=0))
    # hinge knuckles either side of the break's lug, and the pin
    for sx in (-1, 1):
        body.append(rod_x('lp_body', 0.0062, sx * 0.0065, sx * 0.0105, y=0.0, z=-0.04, seg=14, bevel=0.0006))
    body.append(rod_x('lp_metal', 0.0026, -0.0115, 0.0115, y=0.0, z=-0.04, seg=10, bevel=0))
    # stirrup latch on the standing breech, its arms down the frame sides
    body.append(box('lp_metal', 0.02, 0.006, 0.012, y=0.058, z=0.022, bevel=0.0015))
    for sx in (-1, 1):
        body.append(box('lp_metal', 0.003, 0.018, 0.006, x=sx * 0.0105, y=0.048, z=0.024, bevel=0.0008))
    body.append(rod_x('lp_dark', 0.0022, -0.0125, 0.0125, y=0.044, z=0.024, seg=8, bevel=0))
    # trigger guard (round bow)
    tg = side([[0.004, 0.004], [0.004, -0.028], [-0.006, -0.036], [-0.026, -0.034], [-0.034, -0.022], [-0.036, -0.004]], 0.009, 'lp_body', bevel=0.002)
    cut(tg, side([[-0.002, 0.008], [-0.002, -0.025], [-0.009, -0.03], [-0.023, -0.028], [-0.029, -0.019], [-0.031, 0.008]], 0.03, 'x'))
    body.append(tg)
    # curved walnut grip: the backstrap sweeps back and rolls under into a rounded butt
    body.append(side([[0.016, 0.008], [0.058, 0.014], [0.068, -0.02], [0.08, -0.06], [0.088, -0.086], [0.08, -0.098],
                      [0.062, -0.1], [0.048, -0.094], [0.042, -0.06], [0.032, -0.032], [0.022, -0.024], [0.012, -0.004]],
                     0.029, 'lp_grip', bevel=0.0055, segs=3, angle=30))
    # steel grip frame: backstrap and butt cap, a lanyard ring, the grip screw
    body.append(side([[0.058, 0.014], [0.064, 0.016], [0.074, -0.02], [0.093, -0.086], [0.087, -0.09], [0.068, -0.02]], 0.022, 'lp_metal', bevel=0.0015))
    body.append(side([[0.046, -0.094], [0.064, -0.1], [0.082, -0.099], [0.09, -0.09], [0.093, -0.098], [0.082, -0.106], [0.062, -0.107], [0.044, -0.1]],
                     0.026, 'lp_metal', bevel=0.0015))
    body.append(tube('lp_metal', 0.0055, 0.0035, 0.002, -0.002, x=0, y=-0.11, seg=12, bevel=0))
    for sx in (-1, 1):
        body.append(rod_x('lp_metal', 0.0032, sx * 0.0145, sx * 0.0156, y=-0.05, z=0.058, seg=10, bevel=0))
        body.append(rod_x(ACC, 0.0016, sx * 0.0153, sx * 0.0162, y=-0.05, z=0.058, seg=8, bevel=0))
    parts = {'body': assemble('body', body)}

    # ---- the break: everything that tips on the hinge
    br = []
    cy = 0.024
    cyl = rod('lp_metal', 0.019, 0.014, -0.031, y=cy, seg=6, bevel=0.0018, segs=2)
    for i in range(6):
        a = math.pi / 6 + i * math.pi / 3
        cut(cyl, rod('x', 0.0042, 0.02, -0.04, x=math.cos(a) * 0.0205, y=cy + math.sin(a) * 0.0205, seg=8))
        a2 = math.pi / 2 + i * math.pi / 3
        cut(cyl, rod('x', 0.0036, -0.026, -0.04, x=math.cos(a2) * 0.0115, y=cy + math.sin(a2) * 0.0115, seg=8))
    br.append(cyl)
    br.append(tube(ACC, 0.0196, 0.0165, -0.029, -0.033, y=cy, seg=24, bevel=0))
    br.append(rod('lp_dark', 0.004, -0.031, -0.036, y=cy, seg=8, bevel=0))
    # top strap with the rear sight notch at its tail (it latches over the standing breech)
    ts = box('lp_body', 0.016, 0.009, 0.064, y=0.0505, z=-0.012, bevel=0.0018)
    cut(ts, box('x', 0.003, 0.006, 0.014, y=0.056, z=0.016))
    br.append(ts)
    # frame front: the barrel lug that runs down to the hinge knuckle
    lug = side([[-0.031, 0.002], [-0.031, 0.056], [-0.048, 0.053], [-0.05, 0.03], [-0.046, 0.006], [-0.04, -0.005], [-0.034, -0.004]], 0.012, 'lp_body', bevel=0.0015)
    br.append(lug)
    for sx in (-1, 1):
        br.append(side([[-0.031, 0.008], [-0.031, 0.056], [-0.046, 0.054], [-0.048, 0.01]], 0.003, 'lp_body', cx=sx * 0.0085, bevel=0.0008))
    # long round barrel, slight taper, crowned muzzle; a ventless top rib and a blade sight
    bl = rod('lp_metal', 0.0088, -0.046, -0.172, y=0.036, r1=0.0078, seg=16, bevel=0.001)
    cut(bl, rod('x', 0.0042, -0.16, -0.18, y=0.036, seg=10))
    br.append(bl)
    br.append(rod('lp_metal', 0.0094, -0.044, -0.052, y=0.036, seg=16, bevel=0.0008))
    br.append(box('lp_body', 0.005, 0.0075, 0.118, y=0.0465, z=-0.105, bevel=0.0012))
    br.append(side([[-0.158, 0.05], [-0.162, 0.058], [-0.168, 0.058], [-0.168, 0.05]], 0.0028, ACC, bevel=0.0005))
    # the hook launcher in place of an ejector housing: tube under the barrel, web to it, accent mouth, line spool
    br.append(tube('lp_dark', 0.0098, 0.0066, -0.05, -0.148, y=0.016, seg=16, bevel=0))
    br.append(box('lp_body', 0.006, 0.012, 0.09, y=0.026, z=-0.098, bevel=0.001))
    br.append(tube(ACC, 0.0116, 0.007, -0.146, -0.153, y=0.016, seg=16, bevel=0))
    br.append(rod('lp_metal', 0.0082, -0.062, -0.084, x=0.012, y=0.014, seg=12, bevel=0.0008))
    br.append(rod(ACC, 0.0085, -0.069, -0.077, x=0.012, y=0.014, seg=12, bevel=0))
    parts['break'] = shift(assemble('break', br), HOOK_HINGE)

    # hammer: a long checkered spur, in its pivot frame
    hx, hy, hz = HOOK_HAMMER
    hm = side([[0.046, 0.026], [0.056, 0.05], [0.066, 0.06], [0.076, 0.062], [0.078, 0.057], [0.068, 0.05], [0.062, 0.038], [0.058, 0.024]],
              0.006, 'lp_metal', bevel=0.0012)
    for i in range(3):
        cut(hm, box('x', 0.01, 0.0012, 0.003, y=0.0605 + i * 0.0006, z=0.068 + i * 0.0035, bevel=0))
    parts['slide'] = shift(assemble('slide', [hm, rod_x('lp_dark', 0.0035, -0.0035, 0.0035, y=hy, z=hz, seg=10, bevel=0)]), HOOK_HAMMER)
    # speed loader (magSeat frame: the cylinder's rear face): six brass rounds, a dark plate, a knob
    ld = [rod(ACC, 0.0042, -0.001, -0.031, x=math.cos(math.pi / 2 + i * math.pi / 3) * 0.0115, y=math.sin(math.pi / 2 + i * math.pi / 3) * 0.0115,
              seg=8, bevel=0.0006) for i in range(6)]
    ld.append(rod('lp_dark', 0.014, 0.0, 0.006, seg=12, bevel=0.001))
    ld.append(rod('lp_metal', 0.005, 0.006, 0.016, seg=10, bevel=0.001))
    parts['magazine'] = assemble('magazine', ld)
    parts['trigger'] = assemble('trigger', [side([[0.004, 0.004], [0.004, -0.004], [0.0005, -0.014], [-0.004, -0.0205],
                                                  [-0.0062, -0.0185], [-0.0025, -0.009], [-0.0035, 0.004]], 0.0055, 'lp_metal', bevel=0.0008)])
    # the hook, folded in the launcher's mouth (weapon frame): a cone nose and three swept prongs
    hz0, hy0 = -0.153, 0.016
    hk = [rod('lp_metal', 0.0062, hz0 + 0.006, hz0 - 0.004, y=hy0, seg=10, bevel=0.0006),
          rod('lp_metal', 0.0062, hz0 - 0.004, hz0 - 0.016, y=hy0, r1=0.0015, seg=10, bevel=0)]
    for i in range(3):
        a = math.pi / 2 + i * 2 * math.pi / 3
        px, py = math.cos(a), math.sin(a)
        hk.append(seg_rod(ACC, 0.0018, (px * 0.004, hy0 + py * 0.004, hz0 - 0.01), (px * 0.0095, hy0 + py * 0.0095, hz0 + 0.004), seg=6))
        hk.append(seg_rod(ACC, 0.0016, (px * 0.0095, hy0 + py * 0.0095, hz0 + 0.004), (px * 0.0085, hy0 + py * 0.0085, hz0 + 0.01), seg=6))
    parts['hook'] = assemble('hook', hk)
    return parts

# --------------------------------------------------------------------- twin --
def twin():
    """FLICKER twin pistol, one of a pair (the left hand holds its mirror image). A compact energy
    sidearm on the pistol rig: a white upper shell with a wedge nose, a cyan light strip down each flank
    and hexagonal cells at the rear; a charcoal lower that runs on under the muzzle into a squat emitter
    lug with a glowing ring; an angular guard; a raked grip with a cyan line up the backstrap; an
    energy cell for a magazine."""
    ACC = 'lp_accent_twin'
    GLOW = 'lp_glow'
    body = []
    # lower frame: under the slide, on past the muzzle into the emitter lug
    fr = side([[0.058, 0.016], [0.058, 0.026], [-0.096, 0.026], [-0.112, 0.022], [-0.122, 0.012], [-0.124, -0.002],
               [-0.116, -0.014], [-0.084, -0.018], [-0.046, -0.014], [-0.04, 0.004], [-0.006, 0.006], [0.004, -0.002],
               [0.022, -0.004]], 0.027, 'lp_body', bevel=0.0026, segs=2)
    # a groove along each flank of the lug, with a light in it
    for sx in (-1, 1):
        cut(fr, box('x', 0.004, 0.004, 0.06, x=sx * 0.0135, y=0.004, z=-0.082, bevel=0))
        body.append(box(GLOW, 0.002, 0.0026, 0.058, x=sx * 0.0128, y=0.004, z=-0.082, bevel=0))
    body.append(fr)
    # emitter ring on the lug's face
    body.append(tube('lp_dark', 0.0085, 0.0048, -0.121, -0.127, y=0.005, seg=20, bevel=0.0006))
    body.append(tube(GLOW, 0.0062, 0.0046, -0.125, -0.128, y=0.005, seg=20, bevel=0))
    # angular trigger guard
    tg = side([[0.004, 0.002], [0.004, -0.03], [-0.008, -0.037], [-0.032, -0.034], [-0.042, -0.02], [-0.042, 0.0]], 0.012, 'lp_body', bevel=0.002)
    cut(tg, side([[-0.002, 0.01], [-0.002, -0.025], [-0.01, -0.03], [-0.029, -0.028], [-0.035, -0.018], [-0.035, 0.01]], 0.03, 'x'))
    body.append(tg)
    # raked grip, a dark panel each side, a cyan line up the backstrap, a heavy butt
    body.append(side([[0.016, 0.008], [0.058, 0.014], [0.084, -0.082], [0.09, -0.092], [0.08, -0.1], [0.046, -0.1],
                      [0.036, -0.06], [0.03, -0.034], [0.022, -0.026], [0.012, -0.004]], 0.029, 'lp_grip', bevel=0.004, segs=3, angle=30))
    for sx in (-1, 1):
        body.append(side([[0.03, -0.014], [0.052, -0.01], [0.07, -0.074], [0.05, -0.08], [0.04, -0.05]], 0.0025, 'lp_dark', cx=sx * 0.0145, bevel=0.0008))
    body.append(side([[0.06, 0.012], [0.064, 0.013], [0.088, -0.08], [0.084, -0.082]], 0.012, GLOW, bevel=0.0006))
    body.append(side([[0.044, -0.096], [0.092, -0.094], [0.094, -0.104], [0.082, -0.11], [0.044, -0.108]], 0.031, ACC, bevel=0.002))
    parts = {'body': assemble('body', body)}

    # ---- slide (frame slideRest: the bore at rest), the white upper shell
    top = 0.017
    sl = side([[0.052, -0.01], [0.052, top - 0.005], [0.046, top], [-0.074, top], [-0.112, 0.006], [-0.13, -0.002], [-0.13, -0.01]],
              0.0262, 'lp_metal', bevel=0.0024, segs=2)
    for sx in (-1, 1):
        # two slanted cuts near the rear, and the groove for the light strip
        for i in range(2):
            cut(sl, box('x', 0.004, 0.02, 0.0028, x=sx * 0.0128, y=0.006, z=0.03 - i * 0.008, rz=0.0, bevel=0))
        cut(sl, box('x', 0.0036, 0.0036, 0.1, x=sx * 0.013, y=-0.002, z=-0.052, bevel=0))
    # the top: two vents toward the nose, a rear notch
    for i in range(2):
        cut(sl, box('x', 0.012, 0.008, 0.008, y=top, z=-0.035 - i * 0.014, bevel=0))
    cut(sl, rod('x', 0.006, -0.12, -0.14, seg=12))
    slide = [sl]
    for sx in (-1, 1):
        slide.append(box(GLOW, 0.0024, 0.0028, 0.098, x=sx * 0.0124, y=-0.002, z=-0.052, bevel=0))
        # hexagonal cell at the rear of each flank, in a dark rim
        slide.append(rod_x('lp_dark', 0.0086, sx * 0.0126, sx * 0.0142, y=0.003, z=0.022, seg=6, bevel=0.0005))
        slide.append(rod_x(GLOW, 0.0058, sx * 0.0138, sx * 0.0148, y=0.003, z=0.022, seg=6, bevel=0))
    for i in range(2):
        slide.append(box(GLOW, 0.01, 0.003, 0.006, y=top - 0.004, z=-0.035 - i * 0.014, bevel=0))
    slide.append(rod('lp_dark', 0.006, -0.11, -0.134, seg=12, bevel=0.0006))
    slide.append(box('lp_dark', 0.012, 0.005, 0.008, y=top + 0.002, z=0.044, bevel=0.001))
    slide.append(box(ACC, 0.0035, 0.004, 0.004, y=top + 0.003, z=-0.066, bevel=0.0006))
    parts['slide'] = assemble('slide', slide)
    # energy cell (frame magSeat): a dark case with a window of light and an accent foot
    mag = [side([[0.016, 0.006], [0.016, -0.1], [-0.016, -0.1], [-0.016, 0.006]], 0.019, 'lp_dark', bevel=0.002),
           box(GLOW, 0.0205, 0.05, 0.012, y=-0.06, z=0.002, bevel=0.0008),
           side([[0.02, -0.098], [0.02, -0.11], [0.016, -0.113], [-0.018, -0.113], [-0.02, -0.108], [-0.02, -0.098]], 0.023, ACC, bevel=0.002)]
    parts['magazine'] = assemble('magazine', mag)
    parts['trigger'] = assemble('trigger', [side([[0.004, 0.004], [0.004, -0.004], [0.0005, -0.014], [-0.004, -0.0205],
                                                  [-0.0062, -0.0185], [-0.0025, -0.009], [-0.0035, 0.004]], 0.0055, 'lp_metal', bevel=0.0008)])
    return parts

def fist():
    """IMPACT gauntlet, worn on the right hand (the hand is inside it). An armoured fist with a
    knuckle plate carrying four short barrels in orange-rimmed ports (the 'slide': it kicks back on a
    blast), segmented finger plates under it, a thumb guard; a dark wrist cuff with a glowing band; an
    octagonal forearm shell with a steel top plate, an orange stripe, a piston down each flank, glowing
    vents, and a power cell on top at the elbow end. Built on the pistol rig: the muzzle is the middle of
    the knuckle row."""
    ACC = 'lp_accent_fist'
    GLOW = 'lp_glow'
    body = []
    # the fist: a rounded block behind the knuckle plate
    body.append(side([[-0.004, 0.062], [-0.098, 0.068], [-0.108, 0.058], [-0.11, -0.022], [-0.1, -0.05], [-0.06, -0.06],
                      [-0.012, -0.052], [-0.004, -0.03]], 0.13, 'lp_metal', bevel=0.006, segs=2))
    # finger plates under the front, one per finger
    for i in range(4):
        body.append(box('lp_body', 0.029, 0.03, 0.052, x=-0.045 + 0.03 * i, y=-0.038, z=-0.088, bevel=0.004))
    # thumb guard on the inside flank, raked
    body.append(box('lp_body', 0.018, 0.05, 0.072, x=-0.071, y=0.004, z=-0.058, rz=0.25, bevel=0.004))
    body.append(box(ACC, 0.006, 0.012, 0.05, x=-0.081, y=0.012, z=-0.058, rz=0.25, bevel=0.0015))
    # knuckle armour on top, a glow seam across it
    body.append(box('lp_body', 0.136, 0.022, 0.082, y=0.072, z=-0.064, bevel=0.005))
    body.append(box(GLOW, 0.12, 0.004, 0.006, y=0.084, z=-0.04, bevel=0))
    # wrist cuff and its band of light
    body.append(rod('lp_dark', 0.058, -0.008, 0.062, y=0.006, seg=10, bevel=0.003))
    body.append(tube(GLOW, 0.0605, 0.055, 0.02, 0.032, y=0.006, seg=10, bevel=0))
    # forearm shell, tapering to the elbow
    body.append(rod('lp_body', 0.066, 0.06, 0.31, r1=0.058, y=0.006, seg=8, bevel=0.004))
    body.append(box('lp_metal', 0.092, 0.02, 0.21, y=0.07, z=0.18, bevel=0.004))
    body.append(box(ACC, 0.022, 0.006, 0.2, y=0.082, z=0.18, bevel=0.0015))
    for sx in (-1, 1):
        body.append(rod('lp_metal', 0.011, 0.07, 0.27, x=sx * 0.067, y=-0.012, seg=10, bevel=0.001))
        body.append(rod('lp_dark', 0.014, 0.065, 0.09, x=sx * 0.067, y=-0.012, seg=10, bevel=0.001))
        for i in range(3):
            body.append(box(GLOW, 0.006, 0.026, 0.01, x=sx * 0.062, y=0.03, z=0.12 + 0.035 * i, bevel=0))
    # power cell on top at the elbow
    body.append(box('lp_dark', 0.052, 0.032, 0.064, y=0.092, z=0.25, bevel=0.004))
    body.append(box(GLOW, 0.04, 0.006, 0.044, y=0.109, z=0.25, bevel=0))
    parts = {'body': assemble('body', body)}

    # ---- knuckle plate (frame slideRest: y 0 is the barrel row), the four barrels
    plate = [box('lp_metal', 0.134, 0.066, 0.03, y=0.0, z=-0.118, bevel=0.005)]
    for i in range(4):
        x = -0.045 + 0.03 * i
        plate.append(tube('lp_dark', 0.0118, 0.0068, -0.142, -0.112, x=x, seg=12, bevel=0.0006))
        plate.append(tube(GLOW, 0.0068, 0.0042, -0.138, -0.118, x=x, seg=12, bevel=0))
        plate.append(tube(ACC, 0.0136, 0.0118, -0.143, -0.137, x=x, seg=12, bevel=0.0004))
    parts['slide'] = assemble('slide', plate)
    return parts

# ------------------------------------------------------------- PREYSIGHT --
def sculpted(polys, mat, smooth=0, ang=48, bev=0, segs=1):
    """A sculpted group from preysight_parts.py: outline, holes and inner points each carry a half-width; the
    surface is meshed through them and mirrored, so it curves the way the heights say (smooth-shaded)."""
    from mathutils import geometry as G, Vector
    out = []
    for pg in polys:
        rings = [pg['outer']] + pg['holes']
        pts, loops = [], []
        for r in rings:
            loops.append(list(range(len(pts), len(pts) + len(r))))
            pts += r
        nr = len(pts)
        pts += pg['pts']
        vs, _, fs, vo, _, _ = G.delaunay_2d_cdt([Vector(p[:2]) for p in pts], [], loops, 2, 1e-7, True)
        hv = [max([pts[k][2] for k in o if k < len(pts)] or [pts[0][2]]) for o in vo]
        m = len(vs)
        use = {}
        for t in fs:
            for k in range(3):
                e = tuple(sorted((t[k], t[(k + 1) % 3])))
                use[e] = use.get(e, 0) + 1
        # even out the sampled heights: a few passes of averaging with neighbours, the outline held
        nb = [set() for _ in range(m)]
        for a, b in use:
            nb[a].add(b); nb[b].add(a)
        edge = {i for e, c in use.items() if c == 1 for i in e}
        for _ in range(smooth):
            hv = [h if i in edge or not nb[i] else 0.5 * h + 0.5 * sum(hv[j] for j in nb[i]) / len(nb[i]) for i, h in enumerate(hv)]
        v = [B(h, p[1], p[0]) for p, h in zip(vs, hv)] + [B(-h, p[1], p[0]) for p, h in zip(vs, hv)]
        f = [list(t) for t in fs] + [[m + i for i in t][::-1] for t in fs]
        for t in fs:
            for k in range(3):
                a, b = t[k], t[(k + 1) % 3]
                if use[tuple(sorted((a, b)))] == 1:
                    f.append([b, a, m + a, m + b])
        o = tag(mesh_obj('sculpt', v, f), mat, bevel=bev, segs=segs, angle=40)
        o['smooth'] = ang
        o['capx'] = 1
        out.append(o)
    return out


def sniper_preysight():
    """PREYSIGHT, from its concept side view (tools/blender/ref/preysight_side.png) and turntable: preysight_parts.py
    splits the sheet into hand-seeded parts and sculpts them - one rounded black body, bone armour on it, glow in
    grooves - and here they are meshed. The scope is turned: eight-sided hood and bell, round tube. Same rig as
    the sniper."""
    T = json.load(open(os.path.join(HERE, 'ref', 'preysight_parts.json')))
    n = RIG['sniper']['nodes']
    MAT = {'black': 'lp_body', 'bone': 'lp_accent_sniper', 'glow': 'lp_glow'}
    body, mag = [], []
    S = T.get('style')
    if S:   # the house style: extruded black core, knife-edged bone blades, glow inlays
        def orient(pts, ccw):
            a = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
            return pts if (a > 0) == ccw else pts[::-1]
        GM = {'black': 'lp_body', 'bone': 'lp_accent_sniper', 'glow': 'lp_glow', 'grey': 'lp_metal', 'dred': 'lp_dark'}
        LOFT = T['scope'].get('loft')
        def at_loft(z):
            # the scope's section (centre y, height, width) at game z
            for (z0, c0, h0, w0), (z1, c1, h1, w1) in zip(LOFT, LOFT[1:]):
                if z0 <= z <= z1:
                    t = 0 if z1 == z0 else (z - z0) / (z1 - z0)
                    return c0 + (c1 - c0) * t, h0 + (h1 - h0) * t, w0 + (w1 - w0) * t
            e = LOFT[0] if z < LOFT[0][0] else LOFT[-1]
            return e[1], e[2], e[3]
        def hug(o, p):
            # a scope piece wraps the eight-sided tube: its width follows the section under each vertex
            if 'tube' not in p:
                return o
            add = p['cx'] - p['tube']
            for vv in o.data.vertices:
                cy, hh, ww = at_loft(-vv.co.y)
                a, b = ww / 2 + add, hh / 2 + add
                ca, cb = a * 0.36, b * 0.36
                dy = abs(vv.co.z - cy)
                lim = a if dy <= b - cb else a - ca * min((dy - (b - cb)) / cb, 1.0)
                vv.co.x = math.copysign(min(abs(vv.co.x), max(lim, p.get('fin', 0.0006))), vv.co.x)   # past the tube a claw stays a blade
            return o
        def flat_sheet(D, out):
            for s in D['core']:
                o = side(orient(s['pts'], True), 2 * s['hw'], 'lp_body', bevel=s.get('bev', 0.003), segs=2)
                for h in s['holes']:
                    cut(o, side(orient(h, True), 2 * s['hw'] + 0.03, 'x'))
                out.append(o)
            for p in D['plates']:
                if 'hw2' not in p:
                    continue
                # a colour region of the sheet: a flat plate through the body, a hair proud of what it lies on
                o = side(orient(p['pts'], True), 2 * p['hw2'], GM[p['mat']], bevel=0.0005, segs=1)
                for h in p['holes']:
                    cut(o, side(orient(h, True), 2 * p['hw2'] + 0.02, 'x'))
                out.append(hug(o, p))
        flat_sheet(S, body)
        if 'mag' in S:
            flat_sheet(S['mag'], mag)
        for p in S['plates']:
            pts = orient(p['pts'], False)
            if 'hw2' in p:
                continue
            if p.get('solid'):
                # filled through the core: rim sunk just under the surface, spine standing proud
                c = p['cx']
                if p['mat'] == 'glow':
                    # a lit crack: deep red all over, a hot core inset from its rim, standing a little proud
                    o = side(orient(p['pts'], True), 2 * c, 'lp_dark', bevel=0.0004)
                    body.append(o)
                    k = _inset(pts, 0.0009)
                    a0 = sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))
                    a1 = sum(k[i][0] * k[i - 1][1] - k[i - 1][0] * k[i][1] for i in range(len(k)))
                    if a0 * a1 > 0 and abs(a1) > 0.25 * abs(a0):
                        body.append(hug(side(orient(k, True), 2 * c + 0.0012, 'lp_glow', bevel=0.0005), p))
                    hug(o, p)
                    continue
                # a plain prism, its edges bevelled (a knife-edged blade folds over itself on these winding outlines)
                o = side(orient(p['pts'], True), 2 * (c + 0.0022), GM[p['mat']], bevel=0.0016, segs=2)
                for h in p.get('holes', []):
                    cut(o, side(orient(h, True), 2 * c + 0.02, 'x'))
                body.append(hug(o, p))
                continue
            for sx in ((-1, 1) if p.get('side') else (1,)):
                o = blade(pts, GM[p['mat']], cx=sx * p['cx'], t=p['t'], e=p['e'], d=p['d'])
                body.append(o)
    for name, g in T['groups'].items():
        if S and (name in ('black', 'bone', 'glow') or name.startswith('h_') or (S.get('scope') and name.startswith('sc_')) or ('mag' in S and name.startswith('mag_'))):
            continue
        (mag if g.get('moving') else body).extend(sculpted(g['polys'], MAT[g['mat']], ang=g.get('ang', 48), bev=g.get('bev', 0), segs=g.get('segs', 1)))
    z0, z1, by, br = T['barrel']
    body.append(front(octagon(1.9 * br, 2.1 * br, by, k=0.36), z0, z1, 'lp_body', bevel=0.0007))   # an angular barrel, as in the turntable
    for pg in T['flat']['rail']:
        body.append(side(pg['outer'], 0.02, 'lp_body', bevel=0.0012))
    # scope: hood and rear bell eight-sided (flats on top), the tube round, a big lens in the hood
    sc = T['scope']
    ay = sc['axisY']
    if sc.get('loft'):
        # lofted through eight-sided sections that follow the sheet's outline
        L = sc['loft']
        rings = [octagon(w, h, cy, k=0.36) for z, cy, h, w in L]
        v = [B(x, y, L[i][0]) for i, r in enumerate(rings) for x, y in r]
        f = [list(range(8)), list(range(8 * len(L) - 8, 8 * len(L)))[::-1]]
        for i in range(len(L) - 1):
            for a in range(8):
                b = (a + 1) % 8
                f.append([8 * i + a, 8 * (i + 1) + a, 8 * (i + 1) + b, 8 * i + b])
        o = tag(mesh_obj('scope', v, f), 'lp_body', bevel=0.0006)
        o['smooth'] = 20     # flat facets, crisp edges
        body.append(o)
    else:
        for key, seg in (('hood', 8), ('tube', 16), ('bell', 8)):
            o = lathe([tuple(p) for p in sc[key]], 'lp_body', ay, seg=seg, bevel=0.0008)
            o['smooth'] = 30
            body.append(o)
    zf, rl = sc['hood'][0]
    ly, dw = ay, 0.041
    if sc.get('loft'):
        zf, ly, rl = sc['loft'][0][0], sc['loft'][0][1], 0.5 * min(sc['loft'][0][2], sc['loft'][0][3])
        dz_ = sc['dial'][0]
        dw = 2 * max([w for z, cy, h, w in sc['loft'] if abs(z - dz_) < 0.01] or [0.041]) / 2 + 0.002
    # the lens: a deep red glass with a hot core, like an eye
    for mat_, r_, z_ in ((() if sc.get('loft') else (('lp_dark', 0.9, 0.0004), ('lp_glow', 0.58, -0.0004)))):
        lens = lathe([(zf - 0.0008 + z_, rl * r_), (zf + z_, rl * r_)], mat_, ly, seg=24, bevel=0)
        lens['smooth'] = 60
        body.append(lens)
    # turret knob each side, a red cross on its cap
    dz, dy, dr = sc['dial']
    body.append(rod_x('lp_body', dr, -dw / 2, dw / 2, y=dy, z=dz, seg=16, bevel=0.0008))
    for sx in (-1, 1):
        body.append(box('lp_glow', 0.0012, dr * 1.1, dr * 0.22, x=sx * (dw / 2 + 0.0001), y=dy, z=dz, bevel=0))
        body.append(box('lp_glow', 0.0012, dr * 0.22, dr * 1.1, x=sx * (dw / 2 + 0.0001), y=dy, z=dz, bevel=0))
    for z in (-0.23, -0.15):
        body.append(box('lp_body', 0.012, 0.012, 0.016, y=ay - 0.022, z=z, bevel=0.001))
    parts = {'body': assemble('body', body)}
    # magazine (frame: magSeat) and trigger (frame: triggerPivot)
    sp, srx = n['magSeat']['pos'], n['magSeat']['rot'][0]
    cr, sr = math.cos(srx), math.sin(srx)
    for o in mag:
        for vv in o.data.vertices:
            gx, gy, gz = vv.co.x, vv.co.z, -vv.co.y
            ly, lz = gy - sp[1], gz - sp[2]
            vv.co = B(gx, ly * cr + lz * sr, lz * cr - ly * sr)
    parts['magazine'] = assemble('magazine', mag)
    tp = n['triggerPivot']['pos']
    parts.update(ar_moving(charging=False))
    bpy.data.objects.remove(parts['trigger'])
    parts['trigger'] = assemble('trigger', [side([[q[0] - tp[2], q[1] - tp[1]] for q in pg['outer']], 0.006, 'lp_body', bevel=0.0008)
                                            for pg in T['flat']['trigger']])
    parts['boltHandle'] = assemble('boltHandle', [rod('lp_body', 0.0085, -0.013, 0.037, seg=12, bevel=0.001),
                                                  box('lp_body', 0.034, 0.006, 0.008, x=0.03, y=-0.008, rz=-0.5, bevel=0.001),
                                                  ball('lp_accent_sniper', 0.0088, x=0.046, y=-0.018)])
    bpy.data.objects.remove(parts['bolt'])
    parts['bolt'] = assemble('bolt', [rod('lp_body', 0.0085, -0.1, 0.0, y=0.0, seg=12, bevel=0.001)])
    return parts


BUILDERS = {'rifle': rifle, 'smg': smg, 'pistol': pistol, 'shotgun': shotgun, 'sniper': sniper, 'rifle@gilded': rifle_gilded,
            'shotgun@gilded': shotgun_gilded, 'sniper@gilded': sniper_gilded, 'sniper@preysight': sniper_preysight,
            'rifle@hellfire': rifle_hellfire, 'lmg': lmg, 'kick': kick, 'rail': rail, 'beam': beam, 'hook': hook, 'twin': twin, 'fist': fist}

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
           'selector': 'selectorPivot', 'slide': 'slideRest', 'pump': 'pumpRest', 'boltHandle': 'boltHandlePivot', 'break': 'breakPivot'}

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
    nodes_file = os.path.join(out, f'{gun}_nodes.json')
    if gun in NODES:
        json.dump(NODES[gun], open(nodes_file, 'w'))
    elif os.path.exists(nodes_file):
        os.remove(nodes_file)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f'[guns] {gun}: {tris} tris', {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f'{gun}.blend'))
