"""
SEOUL's old town, from the empty-space plan. Every hanok lot has a role (src/arena/seoul.js,
roleOf): houses and garden walls, courtyard houses and walled gardens (the A long block),
the lotus pond garden, the palace corridor (haengak) with its pine garden, the hanok shops
on the market lane, the hanok cafe, and the fortress wall on the map's west and north edges.
Also the far mountains beyond the north and west edges.
  node tools/seoul-lots.mjs                      (writes tools/blender/seoul_lots.json)
  blender -b -P tools/blender/seoulvillage.py -- <out_dir>
One GLB per colour, in world coordinates (placed in the map at 0, 0):
Blender X = game x, Blender Y = -game z, Z = game y.

A role changes only what is drawn: each lot's collider is its whole block (seoul.js). The
yards stand on the lot's stone plinth (lot.base); every wall, wing, tree and jar is drawn
here. Roofs are hip-and-gable (pure hip on a square plan), the ridge along the long side;
eaves overhang a path 0.55 m, run 0.3 m over a neighbouring roof that is no higher, and
stop flush against a higher one or at the map's edge.
"""
import bpy, bmesh, math, sys, os, json, random
from collections import defaultdict
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')
ALL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'seoul_lots.json')))
HANOK = [l for l in ALL if l['kind'] == 'hanok' and l['role'] != 'capped']
OH = 0.55  # eave overhang over a path
VALLEY = 0.3  # eave overhang into a neighbouring roof of the same height or lower
B = defaultdict(bmesh.new)  # colour -> geometry in world coordinates (everything but the roofs)
SPECS = []  # the roofs: dict(m, R, ends, kind)


# ------------------------------------------------------------- neighbours, eaves --
def rect(l):
    return l['x0'], l['x1'], l['z0'], l['z1']


def neighbours(r, side):
    """The lots that touch a rectangle's side."""
    x0, x1, z0, z1 = r
    for o in ALL:
        if rect(o) == r:
            continue
        if side in 'ns':
            line = z0 if side == 'n' else z1
            if (o['z1'] if side == 'n' else o['z0']) == line and o['x0'] < x1 and o['x1'] > x0:
                yield o
        else:
            line = x0 if side == 'w' else x1
            if (o['x1'] if side == 'w' else o['x0']) == line and o['z0'] < z1 and o['z1'] > z0:
                yield o


def can_overlap(T, r, side):
    """Whether an eave at height T may run over the neighbours on that side (they are no
    higher, so it won't cut into a wall)."""
    nb = list(neighbours(r, side))
    if not nb:
        return False
    for o in nb:
        if o['type'] in ('house', 'wall'):
            if o['top'] > T + 0.3:
                return False
        elif (o['cap'] if o['type'] == 'capped' else o.get('h', o['top'])) > T - 0.4:
            return False
    return True


def at_edge(r, side):
    x0, x1, z0, z1 = r
    return {'w': x0 <= -72, 'e': x1 >= 72, 'n': z0 <= -50, 's': z1 >= 50}[side]


def side_oh(lot, side, path_oh=OH):
    """The eave's overhang past one side of a lot."""
    r = rect(lot)
    if at_edge(r, side):
        return -0.2  # the ridges' ends stay inside the map
    if lot['sides'][side]:
        return path_oh
    return VALLEY if can_overlap(lot['top'], r, side) else 0.0


def spec(x0, x1, z0, z1, T, oh, kind='house', rise=None):
    """A roof over a rectangle: eaves at T - 0.15 (a wall's cap at T - 0.1), overhangs per side.
    Built in a local frame whose x runs along the long side."""
    cx, cy = (x0 + x1) / 2, -(z0 + z1) / 2
    if x1 - x0 >= z1 - z0:
        m = Matrix.Translation((cx, cy, 0))
        A, Bh, o = (x1 - x0) / 2, (z1 - z0) / 2, [oh['w'], oh['e'], oh['s'], oh['n']]
    else:  # long along game z (Blender y): local x -> world +y (north)
        m = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z')
        A, Bh, o = (z1 - z0) / 2, (x1 - x0) / 2, [oh['s'], oh['n'], oh['e'], oh['w']]
    o0, o1, o2, o3 = o
    if kind == 'wall':
        R = dict(ox0=-A - o0, ox1=A + o1, oy0=-Bh - o2, oy1=Bh + o3, ix0=-A - o0, ix1=A + o1, iy0=0.0, iy1=0.0,
                 z_out=T - 0.1, z_in=T - 0.1 + (rise or 0.45), lift=0.0)
        SPECS.append(dict(m=m, R=R, ends=0.0, kind=kind))
        return
    rise = rise if rise is not None else min(0.9 * Bh, 3.0)
    ix = max(A - Bh, 0.0)
    R = dict(ox0=-A - o0, ox1=A + o1, oy0=-Bh - o2, oy1=Bh + o3, ix0=-ix, ix1=ix, iy0=0.0, iy1=0.0,
             z_out=T - 0.15, z_in=T - 0.15 + rise, lift=min(0.4, 0.1 * Bh + 0.1))
    SPECS.append(dict(m=m, R=R, ends=(0.5 if ix > 0.3 else 1.0), kind=kind))


# ------------------------------------------------------------------ the parts kit --
def qb(c, x0, x1, z0, z1, y0, y1):
    """A box in game coordinates (x, z, height y) into colour c."""
    quad_box(B[c], x0, x1, -z1, -z0, y0, y1)


def ico(c, x, z, y, r, sub=1, squash=1.0):
    bmesh.ops.create_icosphere(B[c], subdivisions=sub, radius=r,
                               matrix=Matrix.Translation((x, -z, y)) @ Matrix.Diagonal((1, 1, squash, 1)))


def cone(c, x, z, y0, h, r1, r2, seg=8):
    bmesh.ops.create_cone(B[c], cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h,
                          matrix=Matrix.Translation((x, -z, y0 + h / 2)))


def on_face(c, face, a0, a1, y0, y1, d0, d1):
    """A box on a wall face (Blender coordinates): a0..a1 along it, y0..y1 up, d0..d1 out from it."""
    axis, fixed, out = face[:3]
    if axis == 'x':
        quad_box(B[c], a0, a1, fixed + d0 if out > 0 else fixed - d1, fixed + d1 if out > 0 else fixed - d0, y0, y1)
    else:
        quad_box(B[c], fixed + d0 if out > 0 else fixed - d1, fixed + d1 if out > 0 else fixed - d0, a0, a1, y0, y1)


def slope(c, face, a0, a1, y_wall, y_out, reach, th=0.05):
    """A sloping slab out from a wall face (an awning)."""
    axis, fixed, out = face[:3]
    P = (lambda a, d, y: (a, fixed + out * d, y)) if axis == 'x' else (lambda a, d, y: (fixed + out * d, a, y))
    bm = B[c]
    v = [bm.verts.new(P(a, d, y + t)) for t in (0, th) for (a, d, y) in ((a0, 0, y_wall), (a1, 0, y_wall), (a1, reach, y_out), (a0, reach, y_out))]
    for f in [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]:
        bm.faces.new([v[i] for i in f])


def wface(side, x0, x1, z0, z1):
    """A rectangle's side as a face: (axis, fixed, out, a0, a1) in Blender coordinates."""
    return {'n': ('x', -z0, 1, x0, x1), 's': ('x', -z1, -1, x0, x1),
            'w': ('y', x0, -1, -z1, -z0), 'e': ('y', x1, 1, -z1, -z0)}[side]


def path_faces(lot, only=None):
    """The runs of path along a lot's sides, as faces: (axis, fixed, out, a0, a1, path level)."""
    x0, x1, z0, z1 = rect(lot)
    for side, runs in lot['sides'].items():
        if only is not None and side not in only:
            continue
        for u0, u1, lv in runs:
            if lv is None:
                continue
            if side == 'n': yield ('x', -z0, 1, u0, u1, lv)
            if side == 's': yield ('x', -z1, -1, u0, u1, lv)
            if side == 'w': yield ('y', x0, -1, -u1, -u0, lv)
            if side == 'e': yield ('y', x1, 1, -u1, -u0, lv)


def window(face, w0, w1, y0, y1, pane='paper'):
    on_face(pane, face, w0, w1, y0, y1, 0, 0.02)
    f = 0.06
    on_face('frame', face, w0 - f, w1 + f, y0 - f, y0, 0, 0.07)
    on_face('frame', face, w0 - f, w1 + f, y1, y1 + f, 0, 0.07)
    on_face('frame', face, w0 - f, w0, y0, y1, 0, 0.07)
    on_face('frame', face, w1, w1 + f, y0, y1, 0, 0.07)
    if pane == 'paper':
        for i in range(1, 4):
            c = w0 + (w1 - w0) * i / 4
            on_face('frame', face, c - 0.015, c + 0.015, y0, y1, 0.02, 0.05)
        for i in range(1, max(2, round((y1 - y0) / 0.45))):
            c = y0 + (y1 - y0) * i / max(2, round((y1 - y0) / 0.45))
            on_face('frame', face, w0, w1, c - 0.015, c + 0.015, 0.02, 0.05)


AWN = ['awn_r', 'awn_b', 'awn_y']


def facade(face, floor, top, style='window', seed=0):
    """Timber framing on a plaster wall: the plate under the eave, the sill, posts every
    ~2.4 m, and in the bays: lattice windows (window), paper doors (doors, toward a yard),
    shopfronts with signboards and awnings (shop), glazing (glass), or high windows between
    red posts (haengak)."""
    u0, u1 = face[3], face[4]
    if u1 - u0 < 1.5 or top - floor < 2.0:
        return
    post = 'red' if style == 'haengak' else 'wood'
    on_face('wood', face, u0, u1, top - 0.3, top, 0, 0.07)
    on_face('wood', face, u0, u1, floor - 0.1, floor + 0.06, 0, 0.06)
    n = max(1, round((u1 - u0) / 2.4))
    posts = [u0 + (u1 - u0) * k / n for k in range(n + 1)]
    for u in posts:
        a = min(max(u - 0.11, u0), u1 - 0.22)
        on_face(post, face, a, a + 0.22, floor, top - 0.3, 0, 0.09)
    two = top - floor >= 4.1 and style == 'window'
    if two:
        on_face('wood', face, u0, u1, floor + 2.1, floor + 2.28, 0, 0.07)
    for k in range(n):
        a, b = posts[k], posts[k + 1]
        if b - a < 1.6:
            continue
        mid = (a + b) / 2
        if style == 'window':
            if (k + seed) % 2:
                continue
            for y0, y1 in [(floor + 0.6, floor + 1.5)] + ([(floor + 2.7, floor + 3.5)] if two else []):
                y1 = min(y1, top - 0.45)
                if y1 - y0 >= 0.5:
                    window(face, mid - 0.55, mid + 0.55, y0, y1)
        elif style == 'doors':
            y1 = min(floor + 2.1, top - 0.45)
            window(face, a + 0.25, mid - 0.03, floor + 0.2, y1)
            window(face, mid + 0.03, b - 0.25, floor + 0.2, y1)
        elif style == 'haengak':
            y1 = min(floor + 2.2, top - 0.45)
            if y1 - floor - 1.4 >= 0.4:
                window(face, mid - 0.6, mid + 0.6, floor + 1.4, y1)
        elif style == 'glass':
            y1 = top - 0.5
            window(face, a + 0.2, b - 0.2, floor + 0.15, y1, pane='glass')
            on_face('frame', face, mid - 0.03, mid + 0.03, floor + 0.15, y1, 0, 0.06)
        elif style == 'shop':
            y_awn = floor + 2.45
            on_face('shop', face, a + 0.2, b - 0.2, floor + 0.12, y_awn - 0.1, 0, 0.03)
            on_face('glass', face, mid - 0.45, mid + 0.45, floor + 0.12, floor + 2.1, 0.03, 0.05)
            on_face('frame', face, a + 0.2, b - 0.2, y_awn - 0.16, y_awn - 0.08, 0, 0.06)
            on_face('wood', face, mid - 0.85, mid + 0.85, y_awn + 0.35, y_awn + 0.8, 0.03, 0.13)  # the signboard
            slope(AWN[(k + seed) % 3], face, a + 0.15, b - 0.15, y_awn + 0.2, y_awn - 0.15, 1.0)


def wing_body(x0, x1, z0, z1, L, T):
    """A house wing's plaster walls up to the eaves, with the eaves' dark band."""
    qb('plaster', x0, x1, z0, z1, L, T - 0.45)
    qb('band', x0, x1, z0, z1, T - 0.45, T - 0.2)


def pwall(x0, x1, z0, z1, L, h=2.3):
    """A garden wall (its own thin rectangle) with a tiled cap."""
    qb('plaster', x0, x1, z0, z1, L, L + h)
    qb('wood', x0 - 0.01, x1 + 0.01, z0 - 0.01, z1 + 0.01, L, L + 0.12)  # a dark footing course
    long_x = x1 - x0 >= z1 - z0
    oh = {'n': 0.15, 's': 0.15, 'w': 0.0, 'e': 0.0} if long_x else {'n': 0.0, 's': 0.0, 'w': 0.15, 'e': 0.15}
    spec(x0, x1, z0, z1, L + h + 0.1, oh, 'wall', rise=0.3)


WT = 0.36  # a garden wall's thickness


def walls_round(lot, skip=(), cut=None):
    """Garden walls along a lot's sides, inside its edge; cut = {side: (a0, a1)} leaves out
    a stretch of a side (where a wing stands)."""
    x0, x1, z0, z1 = rect(lot)
    L = lot['base']
    cut = cut or {}
    spans = {'n': (x0, x1), 's': (x0, x1), 'w': (z0 + WT, z1 - WT), 'e': (z0 + WT, z1 - WT)}
    for side in 'nswe':
        if side in skip:
            continue
        a0, a1 = spans[side]
        segs = [(a0, a1)]
        if side in cut:
            c0, c1 = cut[side]
            segs = [(a0, min(a1, c0)), (max(a0, c1), a1)]
        for b0, b1 in segs:
            if b1 - b0 < 0.3:
                continue
            if side == 'n': pwall(b0, b1, z0, z0 + WT, L)
            if side == 's': pwall(b0, b1, z1 - WT, z1, L)
            if side == 'w': pwall(x0, x0 + WT, b0, b1, L)
            if side == 'e': pwall(x1 - WT, x1, b0, b1, L)


def rod(c, p, q, r1, r2, seg=6):
    """A tapered limb from p to q (game coordinates x, z, height y)."""
    a, b = Vector((p[0], -p[1], p[2])), Vector((q[0], -q[1], q[2]))
    d = b - a
    rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(B[c], cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=d.length,
                          matrix=Matrix.Translation((a + b) / 2) @ rot)


def puff(c, x, z, y, r, squash=0.85):
    """A soft leaf cluster: a rounder sphere than the faceted icosahedron."""
    ico(c, x, z, y, r, 2, squash)


def tree(x, z, y, kind='leaf', s=1.0):
    """A stylised tree: a flared trunk that forks into limbs, a crown of soft clusters over
    darker ones (the shade inside it). Pines lean, with flat pads of needles on bare limbs."""
    rnd = random.Random(int(x * 31 + z * 7))
    turn = rnd.uniform(0, 6.28)
    at = lambda u, v: (x + (u * math.cos(turn) - v * math.sin(turn)) * s, z + (u * math.sin(turn) + v * math.cos(turn)) * s)
    if kind == 'pine':
        # a red pine: the trunk bends twice; limbs reach out level; a pad of needles on each
        pts = [(0, 0, 0), (0.1, 0.0, 1.4), (0.38, 0.1, 2.6), (0.3, 0.22, 3.5), (0.05, 0.3, 4.2)]
        P = [(*at(u, v), y + h * s) for u, v, h in pts]
        for k in range(len(P) - 1):
            rod('trunk', P[k], P[k + 1], (0.2 - 0.035 * k) * s, (0.2 - 0.035 * (k + 1)) * s)
        for (u0, v0, h0), (u1, v1, h1), r in [((0.35, 0.12, 2.7), (1.5, 0.35, 3.1), 0.95), ((0.3, 0.2, 3.3), (-1.2, -0.25, 3.7), 0.9),
                                               ((0.2, 0.27, 3.9), (0.6, 1.25, 4.25), 0.75)]:
            a, b = (*at(u0, v0), y + h0 * s), (*at(u1, v1), y + h1 * s)
            rod('trunk', a, b, 0.07 * s, 0.04 * s, 5)
            puff('pine', b[0], b[1], b[2] + 0.12 * s, r * s, 0.38)
        top = P[-1]
        puff('pine', top[0], top[1], top[2] + 0.25 * s, 0.85 * s, 0.45)
        return
    # broadleaf / persimmon: a flared trunk, two limbs into the crown
    cone('trunk', x, z, y, 0.35 * s, 0.24 * s, 0.15 * s, 7)
    cone('trunk', x, z, y + 0.35 * s, 1.75 * s, 0.15 * s, 0.11 * s, 7)
    fork = (x, z, y + 2.0 * s)
    for u, v, h in ((0.55, 0.15, 2.85), (-0.45, -0.3, 2.8), (0.05, -0.1, 3.2)):
        rod('trunk', fork, (*at(u, v), y + h * s), 0.1 * s, 0.05 * s, 5)
    cy = y + 3.05 * s
    puff('leaf2', x, z, cy - 0.4 * s, 1.0 * s, 0.55)  # the shade under the crown
    puff('leaf', x, z, cy + 0.15 * s, 0.95 * s)
    for k in range(3):
        a = turn + 0.6 + k * 2.094
        puff('leaf', x + math.cos(a) * 0.72 * s, z + math.sin(a) * 0.72 * s, cy - 0.05 * s + 0.12 * math.sin(k * 2.1) * s, 0.68 * s)
    if kind == 'kaki':
        for _ in range(8):
            a, q = rnd.random() * 6.28, rnd.uniform(0.85, 1.25) * s
            ico('fruit', x + math.cos(a) * q, z + math.sin(a) * q, cy + rnd.uniform(-0.45, 0.35) * s, 0.12, 1)


def jars(x, z, y, n=5):
    """Sauce jars on a stone platform (x, z its north-west corner)."""
    cols = 3
    rows = (n + cols - 1) // cols
    qb('stone', x - 0.15, x + cols * 0.75 + 0.15, z - 0.15, z + rows * 0.75 + 0.15, y, y + 0.18)
    for i in range(n):
        cx, cz = x + 0.375 + (i % cols) * 0.75, z + 0.375 + (i // cols) * 0.75
        big = 0.27 if i % 2 == 0 else 0.22
        cone('jar', cx, cz, y + 0.18, big * 1.6, big * 0.8, big, 10)
        cone('jar', cx, cz, y + 0.18 + big * 1.6, big * 0.5, big, big * 0.55, 10)
        cone('jar', cx, cz, y + 0.18 + big * 2.1, 0.06, big * 0.6, big * 0.6, 10)


def well(x, z, y):
    cone('stone', x, z, y, 0.75, 0.6, 0.6, 12)
    cone('water', x, z, y + 0.75, 0.02, 0.45, 0.45, 12)
    for dx in (-0.55, 0.55):
        qb('wood', x + dx - 0.06, x + dx + 0.06, z - 0.06, z + 0.06, y + 0.75, y + 2.0)
    qb('wood', x - 0.7, x + 0.7, z - 0.07, z + 0.07, y + 1.95, y + 2.1)


# ------------------------------------------------------------------------ roles --
def house(lot, style='window'):
    T, L = lot['top'], lot['base']
    x0, x1, z0, z1 = rect(lot)
    spec(x0, x1, z0, z1, T, {k: side_oh(lot, k) for k in 'nswe'}, rise=lot['rise'])
    for f in path_faces(lot):
        if T - f[5] < 3.0:
            continue
        facade(f[:5], f[5] + 0.9, T - 0.2, style, seed=int(abs(f[3])))


def garden_wall(lot):
    T = lot['top']
    x0, x1, z0, z1 = rect(lot)
    spec(x0, x1, z0, z1, T, {k: side_oh(lot, k, 0.2) for k in 'nswe'}, 'wall', rise=lot['rise'])
    for f in path_faces(lot):
        if T - f[5] >= 3.6:
            facade(f[:5], f[5] + 0.9, T - 0.2, 'window', seed=int(abs(f[3])))


def fort(lot):
    """Stone merlons along the path side(s) of a fortress wall, a coping over its top."""
    T = lot['top']
    x0, x1, z0, z1 = rect(lot)
    qb('stone', x0, x1, z0, z1, T, T + 0.12)
    for side in 'nswe':
        if not lot['sides'][side]:
            continue
        horiz = side in 'ns'
        a0, a1 = (x0, x1) if horiz else (z0, z1)
        k = a0 + 0.3
        while k + 0.8 <= a1 - 0.2:
            if horiz:
                zz = (z0, z0 + 0.5) if side == 'n' else (z1 - 0.5, z1)
                qb('stone', k, k + 0.8, *zz, T + 0.12, T + 0.75)
            else:
                xx = (x0, x0 + 0.5) if side == 'w' else (x1 - 0.5, x1)
                qb('stone', *xx, k, k + 0.8, T + 0.12, T + 0.75)
            k += 1.5


def wings_of(lot, deep, side_deep):
    """The wing rectangles of a courtyard lot: along the paths (up to two sides), else an L."""
    x0, x1, z0, z1 = rect(lot)
    paths = sorted([s for s in 'nswe' if lot['sides'][s]], key=lambda s: -sum(r[1] - r[0] for r in lot['sides'][s]))[:2]
    paths.sort(key=lambda s: 'nswe'.index(s))  # n / s first: the w / e wing then shortens to meet it
    W = []
    for s in paths:
        d = deep if s in 'ns' else side_deep
        r = {'n': (x0, x1, z0, z0 + d), 's': (x0, x1, z1 - d, z1), 'w': (x0, x0 + d, z0, z1), 'e': (x1 - d, x1, z0, z1)}[s]
        abut = set()
        for t, rt, _ in W:  # meet a wing already along n / s
            if s in 'we' and t in 'ns':
                if t == 'n': r = (r[0], r[1], rt[3], r[3]); abut.add('n')
                else: r = (r[0], r[1], r[2], rt[2]); abut.add('s')
        W.append((s, r, abut))
    if len(W) == 1:  # one wing: a short wing round the corner makes an L
        s, r0, _ = W[0]
        if s in 'we':
            xa = r0[1] if s == 'w' else r0[0] - 4.5
            W.append(('n', (xa, xa + 4.5, z0, z0 + 3.4), {'w' if s == 'w' else 'e'}))
        else:
            za = r0[3] if s == 'n' else r0[2] - 4.5
            W.append(('w', (x0, x0 + 3.4, za, za + 4.5), {'n' if s == 'n' else 's'}))
    return W


def courtyard(lot, style, deep=3.6, side_deep=3.6, seed=0):
    """Houses along the paths round a yard: wings, the yard, garden walls on the other sides."""
    T, L = lot['top'], lot['base']
    x0, x1, z0, z1 = rect(lot)
    qb('yard', x0, x1, z0, z1, L, L + 0.03)
    W = wings_of(lot, deep, side_deep)
    for s, r, abut in W:
        wx0, wx1, wz0, wz1 = r
        oh = {}
        for k in 'nswe':
            on_edge = {'n': wz0 == z0, 's': wz1 == z1, 'w': wx0 == x0, 'e': wx1 == x1}[k]
            oh[k] = 0.0 if k in abut else side_oh(lot, k) if on_edge else 0.5
        spec(wx0, wx1, wz0, wz1, T, oh)
        wing_body(wx0, wx1, wz0, wz1, L, T)
        inner = {'n': 's', 's': 'n', 'w': 'e', 'e': 'w'}[s]
        f = wface(inner, *r)
        facade((f[0], f[1], f[2], f[3] + 0.3, f[4] - 0.3), L - 0.1, T - 0.2, 'doors', seed)
    for f in path_faces(lot, only=[s for s, _, _ in W]):
        facade(f[:5], L - 0.1, T - 0.2, style, seed=int(abs(f[3])) + seed)
    paths = [s for s in 'nswe' if lot['sides'][s]]
    cut = {s: ((r[0], r[1]) if s in 'ns' else (r[2], r[3])) for s, r, _ in W if s not in paths}
    walls_round(lot, skip=[s for s, _, _ in W if s in paths], cut=cut)
    # the yard: what is left inside the wings
    yx0 = max([x0 + WT] + [r[1] for s, r, _ in W if s == 'w'])
    yx1 = min([x1 - WT] + [r[0] for s, r, _ in W if s == 'e'])
    yz0 = max([z0 + WT] + [r[3] for s, r, _ in W if s == 'n'])
    yz1 = min([z1 - WT] + [r[2] for s, r, _ in W if s == 's'])
    return yx0, yx1, yz0, yz1


def court(lot):
    seed = int(lot['x0'] * 3 + lot['z0'])
    rnd = random.Random(seed)
    yx0, yx1, yz0, yz1 = courtyard(lot, 'window', seed=seed)
    L = lot['base']
    if yx1 - yx0 > 3 and yz1 - yz0 > 3:
        tree((yx0 + yx1) / 2 + rnd.uniform(-0.6, 0.6), (yz0 + yz1) / 2 + rnd.uniform(-0.6, 0.6), L, rnd.choice(['kaki', 'pine', 'leaf']), 0.9)
        jars(yx1 - 2.6, yz1 - 1.8, L, 5)


def garden(lot):
    """An inner lot: a walled yard with trees, a lawn, a well, sauce jars and a storehouse."""
    x0, x1, z0, z1 = rect(lot)
    L = lot['base']
    rnd = random.Random(int(x0 * 5 + z0))
    qb('yard', x0, x1, z0, z1, L, L + 0.03)
    qb('grass', x0 + WT, x0 + (x1 - x0) * 0.45, z0 + WT, z1 - WT, L, L + 0.05)
    walls_round(lot)
    sx0, sx1, sz0, sz1 = x1 - WT - 4.2, x1 - WT, z0 + WT, z0 + WT + 3.0
    wing_body(sx0, sx1, sz0, sz1, L, L + 2.9)
    spec(sx0, sx1, sz0, sz1, L + 2.9, {'n': 0.0, 'e': 0.0, 's': 0.4, 'w': 0.4})
    facade(wface('s', sx0, sx1, sz0, sz1), L - 0.1, L + 2.7, 'doors')
    for k in range(3):
        tree(x0 + 2.0 + rnd.uniform(0, (x1 - x0) * 0.2), z0 + 2.4 + k * (z1 - z0 - 4.8) / 2, L, rnd.choice(['pine', 'kaki', 'leaf']), 0.85)
    well(x1 - 2.6, (z0 + z1) / 2 + 0.8, L)
    jars(x1 - 3.4, z1 - 2.6, L, 6)


POND = (-37.5, -32.0, -37.0, -30.5)
PAVILION = (-33.6, -31.0, -37.4, -34.8)


def pond(lot):
    x0, x1, z0, z1 = rect(lot)
    L = lot['base']
    qb('yard', x0, x1, z0, z1, L, L + 0.03)
    qb('grass', x0 + WT, x1 - WT, z0 + WT, z1 - WT, L, L + 0.05)
    shared = [s for s in 'nswe' if any(o.get('role') == 'pond' for o in neighbours(rect(lot), s))]
    walls_round(lot, skip=shared)
    px0, px1, pz0, pz1 = max(POND[0], x0), min(POND[1], x1), max(POND[2], z0), min(POND[3], z1)
    if px1 > px0 and pz1 > pz0:
        qb('water', px0, px1, pz0, pz1, L, L + 0.09)
        r = 0.35  # the stone rim, the parts of it in this lot
        for (a0, a1, b0, b1) in ((POND[0] - r, POND[1] + r, POND[2] - r, POND[2]), (POND[0] - r, POND[1] + r, POND[3], POND[3] + r),
                                 (POND[0] - r, POND[0], POND[2], POND[3]), (POND[1], POND[1] + r, POND[2], POND[3])):
            c0, c1, d0, d1 = max(a0, x0), min(a1, x1), max(b0, z0), min(b1, z1)
            if c1 > c0 and d1 > d0:
                qb('stone', c0, c1, d0, d1, L, L + 0.3)
        rnd = random.Random(3)
        for _ in range(9):
            lx, lz = rnd.uniform(POND[0] + 0.5, POND[1] - 0.5), rnd.uniform(POND[2] + 0.5, POND[3] - 0.5)
            if x0 < lx < x1 and z0 < lz < z1 and not (PAVILION[0] - 0.3 < lx < PAVILION[1] + 0.3 and PAVILION[2] - 0.3 < lz < PAVILION[3] + 0.3):
                cone('leaf', lx, lz, L + 0.1, 0.03, 0.4, 0.4, 10)
                ico('lotus', lx + 0.1, lz, L + 0.2, 0.1, 0)
    ax0, ax1, az0, az1 = PAVILION
    if x0 <= ax0 and ax1 <= x1 and z0 <= az0 and az1 <= z1:  # the little pavilion over the water
        qb('wood', ax0, ax1, az0, az1, L + 0.35, L + 0.5)
        for (px, pz) in ((ax0 + 0.2, az0 + 0.2), (ax1 - 0.2, az0 + 0.2), (ax1 - 0.2, az1 - 0.2), (ax0 + 0.2, az1 - 0.2)):
            cone('red', px, pz, L, 2.7, 0.1, 0.09, 8)
        spec(ax0, ax1, az0, az1, L + 2.85, {k: 0.55 for k in 'nswe'}, rise=1.4)
    for (tx, tz) in ((-37.6, -28.2), (-31.8, -27.8), (-35.5, -38.0)):
        if x0 < tx < x1 and z0 < tz < z1:
            tree(tx, tz, L, 'pine', 0.85)


def haengak(lots):
    """The palace corridor along the CT mid path: one long roof, a closed outer wall with red
    posts and high windows, open toward a pine garden behind."""
    T, L = lots[0]['top'], lots[0]['base']
    z0, z1 = min(l['z0'] for l in lots), max(l['z1'] for l in lots)
    x0, xd, x1 = 22, 26.2, 36
    spec(x0, xd, z0, z1, T, {'w': OH, 'e': 0.5, 'n': 0.0, 's': 0.0})
    wing_body(x0, x0 + 0.4, z0, z1, L, T)
    qb('band', xd - 0.3, xd, z0, z1, T - 0.45, T - 0.2)
    qb('red', xd - 0.3, xd, z0, z1, T - 0.75, T - 0.45)  # the beam over the colonnade
    qb('stone', x0 + 0.4, xd, z0, z1, L, L + 0.3)
    qb('plaster', x0 + 0.4, xd, z0, z0 + 0.4, L, T - 0.45); qb('plaster', x0 + 0.4, xd, z1 - 0.4, z1, L, T - 0.45)
    z = z0 + 1.2
    while z < z1 - 0.8:
        cone('red', xd - 0.15, z, L + 0.3, T - 0.75 - L - 0.3, 0.16, 0.15, 10)
        z += 2.4
    for l in lots:
        for f in path_faces(l, only='w'):
            facade(f[:5], L - 0.1, T - 0.2, 'haengak')
    # the garden
    qb('grass', xd, x1, z0, z1, L, L + 0.05)
    pwall(x1 - WT, x1, z0, z1, L)
    pwall(xd, x1 - WT, z0, z0 + WT, L)
    pwall(xd, x1 - WT, z1 - WT, z1, L)
    pts = [(28.0, -36), (31.0, -30), (28.5, -24), (31.5, -17), (29.0, -10)]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):  # a gravel walk
        n = 8
        for i in range(n):
            t = i / n
            cx, cz = ax + (bx - ax) * t, az + (bz - az) * t
            qb('yard', cx - 0.5, cx + 0.5, cz - 0.5, cz + 0.5, L, L + 0.07)
    for (tx, tz, k) in ((29.5, -33.5, 'pine'), (33.5, -27.5, 'pine'), (29.0, -21.5, 'leaf'), (33.2, -14.5, 'pine'), (29.2, -11.5, 'kaki'), (33.8, -34.5, 'leaf')):
        tree(tx, tz, L, k, 1.1)


def shop(lot):
    seed = int(lot['x0'])
    yx0, yx1, yz0, yz1 = courtyard(lot, 'shop', deep=5.5, side_deep=4.5, seed=seed)
    L = lot['base']
    if yx1 - yx0 > 2.5 and yz1 - yz0 > 2.5:
        jars(yx0 + 0.6, yz1 - 1.8, L, 3)
        tree(yx1 - 1.6, yz0 + 1.8, L, 'leaf', 0.75)


def mountains():
    """Far ridges past the north and west edges (drawn only; the fog greys them)."""
    bm = B['mtn']

    def strip(xa, xb, ya, yb, nx, ny, h):
        rows = [[bm.verts.new((xa + (xb - xa) * i / nx, ya + (yb - ya) * j / ny, h(xa + (xb - xa) * i / nx, ya + (yb - ya) * j / ny)))
                 for i in range(nx + 1)] for j in range(ny + 1)]
        for j in range(ny):
            for i in range(nx):
                bm.faces.new([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]])

    def ridge(u, t):
        env = max(0.0, math.sin(math.pi * t)) ** 0.8
        return -6 + env * (38 + 22 * math.sin(u * 0.021 + 1.0) + 13 * math.sin(u * 0.057 + 2.0) + 7 * math.sin(u * 0.13 + 0.5))

    # north: Blender y 115..330 (game z -115..-330); west: x -330..-115
    strip(-340, 340, 115, 330, 68, 20, lambda x, y: ridge(x, (y - 115) / 215))
    strip(-330, -115, -220, 300, 20, 52, lambda x, y: ridge(y + 400, (-115 - x) / 215))


# --------------------------------------------------------------------- build all --
gang = [l for l in HANOK if l['role'] == 'haengak']
for lot in HANOK:
    r = lot['role']
    if r == 'house': house(lot)
    elif r == 'cafe': house(lot, 'glass')
    elif r == 'wall': garden_wall(lot)
    elif r == 'fort': fort(lot)
    elif r == 'court': court(lot)
    elif r == 'garden': garden(lot)
    elif r == 'pond': pond(lot)
    elif r == 'shop': shop(lot)
if gang:
    haengak(sorted(gang, key=lambda l: l['z0']))
mountains()


def framed(build):
    for sp in SPECS:
        before = set(bpy.data.objects)
        build(sp)
        bpy.context.view_layer.update()  # (matrix_world is stale until the scene updates)
        for o in set(bpy.data.objects) - before:
            o.matrix_world = sp['m'] @ o.matrix_world


def tiles(sp):
    bt, bu = bmesh.new(), bmesh.new()
    house_ = sp['kind'] == 'house'
    skirt(bt, bu, **sp['R'], ends=sp['ends'], rows=3 if house_ else 1, period=1.0, amp=0.08, thick=0.18 if house_ else 0.1)
    bu.free()
    mesh_obj(bt, 'tiles', recalc=False)


def soffit(sp):
    bt, bu = bmesh.new(), bmesh.new()
    house_ = sp['kind'] == 'house'
    skirt(bt, bu, **sp['R'], ends=sp['ends'], rows=3 if house_ else 1, period=2.4, thick=0.18 if house_ else 0.1)
    bt.free()
    mesh_obj(bu, 'soffit', recalc=False)


def ridges(sp):
    R = sp['R']
    if sp['kind'] == 'wall':
        box(R['ox1'] - R['ox0'], 0.24 if R['oy1'] - R['oy0'] > 0.8 else 0.16, 0.14, (R['ox0'] + R['ox1']) / 2, 0, R['z_in'] + 0.03)
    else:
        hip_gable_ridges(R, sp['ends'], 0.0, w=0.26, segs=2)


def gables(sp):
    bm = bmesh.new()
    R = sp['R']
    if sp['kind'] == 'wall':
        if R['oy1'] - R['oy0'] > 0.8:
            gable_tris(bm, R, 0.0, 0.0, inset=0.05)
    elif sp['ends'] < 1.0:
        gable_tris(bm, R, sp['ends'], 0.0)
    if len(bm.faces):
        mesh_obj(bm, 'gable')
    else:
        bm.free()


reset(); framed(tiles); export('sl_v_roof')
reset(); framed(soffit); export('sl_v_soffit')
reset(); framed(ridges); mesh_obj(B.pop('band'), 'band'); export('sl_v_ridge')
reset(); framed(gables); export('sl_v_gable')
for c in list(B):
    reset()
    mesh_obj(B[c], c, recalc=c != 'mtn')
    export('sl_far_mtn' if c == 'mtn' else 'sl_v_' + c)
print('village exported to', out, 'roofs', len(SPECS))
