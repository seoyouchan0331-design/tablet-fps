"""
SEOUL's modern side: the street buildings on the modern lots, from the empty-space plan.
Each modern lot has a role and a drawn height h (src/arena/seoul.js, streetRole):

  mixed   a 3-storey mixed-use block: shops on the street, punched windows above
  conv    a convenience store under two floors of flats (a coloured band, no brand)
  brick   red brick with white-framed windows
  office  grey panels with ribbon windows
  row     the one-storey shop row facing the road: shopfronts, awnings, signboards
  end     the west edge's blocks (like mixed)
  tower   the stone tower in the north-east corner: vertical window strips
  apt     apartments on the east edge: balcony slabs and rails on every floor
  glass   the glass office on C, a billboard on its roof
  station the station buildings: stone cladding, a dark canopy
  lobby   a glazed ground floor under a plastered block
  low     the low blocks by the overpass: their tops stay, a parapet and roof units

  node tools/seoul-lots.mjs                      (writes tools/blender/seoul_lots.json)
  blender -b -P tools/blender/seoulstreet.py -- <out_dir>
One GLB per colour (sl_s_<colour>), in world coordinates (placed in the map at 0, 0):
Blender X = game x, Blender Y = -game z, Z = game y.

Only what a player can see gets detail: a side gets windows where it rises above its
neighbours, and a ground floor (shopfronts, a lobby) where a path runs along it. Sides on the
map's edge face away from the map and stay plain. The collider is the lot's block raised
to h (seoul.js); everything here is drawn only.
"""
import bpy, bmesh, sys, os, json
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hanoklib import *  # noqa: E402,F403

init(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.')
ALL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'seoul_lots.json')))
FH = 3.2
B = defaultdict(bmesh.new)

# role -> (body colour, window style, ground floor, top)
STYLE = {
    'mixed': ('conc', 'punch', 'shop', 'parapet'),
    'end': ('conc', 'punch', 'shop', 'parapet'),
    'conv': ('white', 'punch', 'conv', 'parapet'),
    'brick': ('brick', 'framed', 'shop', 'parapet'),
    'office': ('grey', 'ribbon', 'lobby', 'units'),
    'row': ('cream', None, 'shop', 'parapet'),
    'tower': ('stone', 'strips', 'lobby', 'crown'),
    'apt': ('white', 'balcony', 'plain', 'units'),
    'glass': ('curtain', 'curtain', 'lobby', 'billboard'),
    'station': ('stone', None, 'canopy', 'parapet'),
    'lobby': ('cream', 'ribbon', 'lobby', 'units'),
    'low': ('cream', None, 'plain', 'units'),
}
LOTS = [l for l in ALL if l['role'] in STYLE]


def clamped_box(bm, x0, x1, y0, y1, z0, z1):
    """quad_box kept inside the map (x -72..72, Blender y -50..50): nothing pokes past its edge."""
    x0, x1 = max(x0, -72.0), min(x1, 72.0)
    y0, y1 = max(y0, -50.0), min(y1, 50.0)
    if x1 - x0 > 1e-3 and y1 - y0 > 1e-3:
        quad_box(bm, x0, x1, y0, y1, z0, z1)


def qb(c, x0, x1, z0, z1, y0, y1):
    """A box in game coordinates (x, z, height y) into colour c."""
    clamped_box(B[c], x0, x1, -z1, -z0, y0, y1)


def on_face(c, face, a0, a1, y0, y1, d0, d1):
    """A box on a wall face (Blender coordinates): a0..a1 along it, y0..y1 up, d0..d1 out from it."""
    axis, fixed, out = face[:3]
    if axis == 'x':
        clamped_box(B[c], a0, a1, fixed + d0 if out > 0 else fixed - d1, fixed + d1 if out > 0 else fixed - d0, y0, y1)
    else:
        clamped_box(B[c], fixed + d0 if out > 0 else fixed - d1, fixed + d1 if out > 0 else fixed - d0, a0, a1, y0, y1)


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


def along(side, u0, u1):
    """A run along a side (game x or z) -> the face's a-range."""
    return (u0, u1) if side in 'ns' else (-u1, -u0)


def at_edge(l, side):
    return {'w': l['x0'] <= -72, 'e': l['x1'] >= 72, 'n': l['z0'] <= -50, 's': l['z1'] >= 50}[side]


def covers(l, side):
    """The neighbours along a side: (a0, a1, top) in the face's coordinates, their drawn tops."""
    x0, x1, z0, z1 = l['x0'], l['x1'], l['z0'], l['z1']
    out = []
    for o in ALL:
        if o is l:
            continue
        if side in 'ns':
            line = z0 if side == 'n' else z1
            if (o['z1'] if side == 'n' else o['z0']) == line and o['x0'] < x1 and o['x1'] > x0:
                out.append((max(o['x0'], x0), min(o['x1'], x1), o.get('h', o['top'])))
        else:
            line = x0 if side == 'w' else x1
            if (o['x1'] if side == 'w' else o['x0']) == line and o['z0'] < z1 and o['z1'] > z0:
                u0, u1 = max(o['z0'], z0), min(o['z1'], z1)
                out.append((-u1, -u0, o.get('h', o['top'])))
    return out


def segments(face, cov, g):
    """The face cut where its neighbours change: (a0, a1, shown) with the wall showing above shown."""
    a0, a1 = face[3], face[4]
    cuts = sorted({a0, a1, *[c for c0, c1, _ in cov for c in (c0, c1) if a0 < c < a1]})
    out = []
    for b0, b1 in zip(cuts, cuts[1:]):
        m = (b0 + b1) / 2
        top = max([h for c0, c1, h in cov if c0 <= m <= c1], default=g)
        if out and abs(out[-1][2] - top) < 0.01:
            out[-1] = (out[-1][0], b1, top)  # merge runs at the same height
        else:
            out.append((b0, b1, max(top, g)))
    return out


def ground(l):
    """The lowest street beside the lot (its ground floor stands there)."""
    lv = [r[2] for runs in l['sides'].values() for r in runs if r[2] is not None]
    return min(lv) if lv else l['low']


def bays(a0, a1, w=2.6):
    n = max(1, round((a1 - a0) / w))
    return [(a0 + (a1 - a0) * k / n, a0 + (a1 - a0) * (k + 1) / n) for k in range(n)]


# ------------------------------------------------------------------ the parts --
# How far each layer stands out from the wall. Every visible face is at least 3 cm from any
# other face it overlaps: closer, a tablet's depth buffer can't tell them apart at range and
# they shimmer (z-fighting). Panes stand proud of the wall (no glass flush with it).
GLASS, FRAME, TRIM, SIGND = 0.06, 0.11, 0.14, 0.18

def windows(face, style, a0, a1, y0, y1, body, seed):
    """One storey's windows across a face, y0..y1 the storey."""
    if style == 'punch' or style == 'framed':
        for k, (b0, b1) in enumerate(bays(a0, a1)):
            m = (b0 + b1) / 2
            hw = 0.75 if (k + seed) % 3 else 0.55
            on_face('win', face, m - hw, m + hw, y0 + 0.9, y1 - 0.55, 0, GLASS)
            if style == 'framed':
                on_face('trim', face, m - hw - 0.1, m + hw + 0.1, y0 + 0.78, y0 + 0.9, 0, TRIM)  # the sill
                on_face('trim', face, m - hw - 0.1, m + hw + 0.1, y1 - 0.55, y1 - 0.43, 0, TRIM)  # the lintel
            else:
                on_face('mull', face, m - 0.03, m + 0.03, y0 + 0.9, y1 - 0.55, GLASS, FRAME)
                on_face('sill', face, m - hw - 0.06, m + hw + 0.06, y0 + 0.82, y0 + 0.9, 0, TRIM)
    elif style == 'ribbon':
        on_face('win', face, a0 + 0.5, a1 - 0.5, y0 + 0.9, y1 - 0.45, 0, GLASS)
        for b0, b1 in bays(a0 + 0.5, a1 - 0.5, 1.6)[1:]:
            on_face('mull', face, b0 - 0.04, b0 + 0.04, y0 + 0.9, y1 - 0.45, GLASS, FRAME)
        on_face('coping', face, a0, a1, y1 - 0.12, y1, 0, TRIM)  # the floor line
    elif style == 'strips':
        for b0, b1 in bays(a0 + 0.6, a1 - 0.6, 2.0):
            m = (b0 + b1) / 2
            on_face('win', face, m - 0.45, m + 0.45, y0 + 0.4, y1 - 0.25, 0, GLASS)
            on_face('trim', face, m - 0.55, m + 0.55, y0 + 0.28, y0 + 0.4, 0, TRIM)
    elif style == 'curtain':
        on_face('curtain', face, a0 + 0.1, a1 - 0.1, y0 + 0.1, y1 - 0.1, 0, GLASS)
        for b0, b1 in bays(a0, a1, 1.5)[1:]:
            on_face('mull', face, b0 - 0.04, b0 + 0.04, y0 + 0.1, y1 - 0.1, GLASS, FRAME)
        on_face('mull', face, a0, a1, y1 - 0.1, y1 + 0.1, 0, TRIM)
    elif style == 'balcony':
        for k, (b0, b1) in enumerate(bays(a0 + 0.4, a1 - 0.4, 3.4)):
            on_face('win', face, b0 + 0.3, b1 - 0.3, y0 + 0.15, y1 - 0.5, 0, GLASS)
            on_face(body, face, b0 - 0.05, b0 + 0.12, y0 + 0.15, y1 - 0.05, 0, 0.88)  # the dividing wall
        on_face('slab', face, a0 + 0.3, a1 - 0.3, y0 - 0.05, y0 + 0.15, 0, 1.02)  # the balcony floor
        on_face('rail', face, a0 + 0.3, a1 - 0.3, y0 + 0.15, y0 + 1.05, 0.92, 0.98)  # its glass/steel front


SIGN = ['sign_r', 'sign_b', 'sign_y', 'sign_g']
AWN = ['awn_r', 'awn_b', 'awn_y']


def ground_floor(face, kind, a0, a1, g, l, seed):
    """The street level along an open run (g: the street's height there)."""
    top = g + FH
    if kind == 'shop':
        for k, (b0, b1) in enumerate(bays(a0, a1, 3.6)):
            if b1 - b0 < 2.2:
                continue
            on_face('win', face, b0 + 0.25, b1 - 0.25, g + 0.05, g + 2.4, 0, GLASS)
            on_face('mull', face, b0 + 0.15, b1 - 0.15, g + 2.4, g + 2.55, 0, FRAME)
            on_face('mull', face, (b0 + b1) / 2 - 0.05, (b0 + b1) / 2 + 0.05, g + 0.05, g + 2.4, GLASS, FRAME)
            on_face(SIGN[(k + seed) % 4], face, b0 + 0.25, b1 - 0.25, g + 2.65, g + 3.05, 0, SIGND)  # the signboard
            if (k + seed) % 2 == 0:
                slope(AWN[(k + seed) % 3], face, b0 + 0.2, b1 - 0.2, g + 2.6, g + 2.25, 1.0)
            on_face('mull', face, b0 - 0.1, b0 + 0.1, g, top, 0, TRIM)  # the pier between shops
    elif kind == 'conv':
        on_face('win', face, a0 + 0.4, a1 - 0.4, g + 0.05, g + 2.5, 0, GLASS)
        for b0, b1 in bays(a0 + 0.4, a1 - 0.4, 1.4)[1:]:
            on_face('mull', face, b0 - 0.03, b0 + 0.03, g + 0.05, g + 2.5, GLASS, FRAME)
        on_face('stripe', face, a0, a1, g + 2.55, g + 2.8, 0, SIGND)
        on_face('sign_w', face, a0, a1, g + 2.8, g + 3.15, 0, SIGND)
        on_face('stripe_o', face, a0, a1, g + 3.15, g + 3.25, 0, SIGND)
    elif kind == 'lobby':
        on_face('win', face, a0 + 0.3, a1 - 0.3, g + 0.05, g + 3.0, 0, GLASS)
        for b0, b1 in bays(a0 + 0.3, a1 - 0.3, 1.8)[1:]:
            on_face('mull', face, b0 - 0.05, b0 + 0.05, g + 0.05, g + 3.0, GLASS, FRAME)
        on_face('mull', face, a0, a1, g + 3.0, g + 3.2, 0, 0.5)  # a shallow canopy
    elif kind == 'canopy':
        for b0, b1 in bays(a0 + 0.3, a1 - 0.3, 3.0):
            on_face('win', face, b0 + 0.3, b1 - 0.3, g + 0.05, g + 2.3, 0, GLASS)
        on_face('mull', face, a0, a1, g + 2.55, g + 2.75, 0, 1.6)  # the station's deep canopy
        on_face('sign_b', face, (a0 + a1) / 2 - 1.6, (a0 + a1) / 2 + 1.6, g + 2.75, g + 3.2, 1.2, 1.4)
    elif kind == 'plain':
        on_face('coping', face, a0, a1, g, g + 0.35, 0, GLASS)  # a plinth
        for b0, b1 in bays(a0 + 1, a1 - 1, 6.0):
            m = (b0 + b1) / 2
            on_face('mull', face, m - 0.55, m + 0.55, g, g + 2.2, 0, FRAME)  # a service door


def building(l, seed):
    role = l['role']
    body, wstyle, gkind, topkind = STYLE[role]
    x0, x1, z0, z1 = l['x0'], l['x1'], l['z0'], l['z1']
    h = l.get('h', l['top'])
    g0 = ground(l)
    qb(body, x0, x1, z0, z1, g0 - 0.3, h - (0.0 if topkind == 'crown' else 0.35))
    if topkind != 'crown':
        # the parapet's coping round the roof's edge: it stands out only where no neighbour is
        # as tall (two copings at one height would overlap and shimmer); the roof's surface
        # 8 cm over the parapet's top, inset
        o = {sd: 0.0 if max([c[2] for c in covers(l, sd)], default=-99) > h - 0.4 else 0.06 for sd in 'nsew'}
        qb('coping', x0 - o['w'], x1 + o['e'], z0 - o['n'], z1 + o['s'], h - 0.35, h - 0.2)
        qb(body, x0, x1, z0, z1, h - 0.2, h)
        qb('roof', x0 + 0.3, x1 - 0.3, z0 + 0.3, z1 - 0.3, h - 0.3, h + 0.08)
    for side in 'nsew':
        if at_edge(l, side):
            continue
        face = wface(side, x0, x1, z0, z1)
        a0, a1 = face[3], face[4]
        runs = [r for r in l['sides'][side] if r[2] is not None]
        g = min((r[2] for r in runs), default=g0)
        # the ground floor along each open run
        for u0, u1, lv in runs:
            b0, b1 = along(side, u0, u1)
            if b1 - b0 >= 2.0:
                ground_floor(face, gkind, b0, b1, lv, l, seed)
        # upper storeys where they show above the neighbours
        if wstyle is None:
            continue
        top = h - 0.5
        n = int((top - g) // FH)
        for s0, s1, shown in segments(face, covers(l, side), g):
            if s1 - s0 < 2.0:
                continue
            for k in range(1 if runs else 0, n):
                y0, y1 = g + k * FH, g + (k + 1) * FH
                if y0 < shown - 0.2 or y1 > top + 0.01:
                    continue
                windows(face, wstyle, s0 + 0.3, s1 - 0.3, y0, y1, body, seed + k)
    # the roof's top
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    if topkind == 'units' and x1 - x0 >= 4 and z1 - z0 >= 4:
        qb('unit', cx - 1.5, cx - 0.2, cz - 0.8, cz + 0.6, h - 0.2, h + 0.9)  # air handlers
        qb('unit', cx + 0.4, cx + 1.4, cz - 0.4, cz + 0.6, h - 0.2, h + 0.7)
        qb('mull', cx - 1.5, cx - 0.2, cz - 0.8, cz + 0.6, h + 0.9, h + 1.0)
    elif topkind == 'crown':
        qb('trim', x0 - 0.15, x1 + 0.15, z0 - 0.15, z1 + 0.15, h - 0.6, h - 0.3)
        qb(body, x0 + 0.6, x1 - 0.6, z0 + 0.6, z1 - 0.6, h - 0.3, h + 1.4)
        qb('trim', x0 + 0.5, x1 - 0.5, z0 + 0.5, z1 - 0.5, h + 1.4, h + 1.6)
    elif topkind == 'billboard':
        bx = max(x0 + 1, cx - 3.5), min(x1 - 1, cx + 3.5)
        for x in (bx[0] + 0.5, bx[1] - 0.5):
            qb('mull', x - 0.1, x + 0.1, cz - 0.1, cz + 0.1, h, h + 1.4)
        qb('bill', bx[0], bx[1], cz - 0.12, cz + 0.12, h + 1.4, h + 4.0)
        qb('mull', bx[0] - 0.1, bx[1] + 0.1, cz - 0.16, cz + 0.16, h + 3.95, h + 4.1)


for i, l in enumerate(LOTS):
    building(l, i)

for c in list(B):
    reset()
    mesh_obj(B[c], c)
    export('sl_s_' + c)
print('street exported to', out, len(LOTS), 'buildings, colours', sorted(B))
