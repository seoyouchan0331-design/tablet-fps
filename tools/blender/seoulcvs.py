"""
SEOUL's convenience store on the C street: the shop front on the west wall (game x 38, facing
+x, centred on z -22), its canopy and sign, and what stands outside it (parasol tables, the
ice-cream freezer, recycling bins, drink crates, a pavement sign). No real brand: a generic
"24" logo, green and orange stripes.
  blender -b -P tools/blender/seoulcvs.py -- <out_dir>
One GLB per colour (sl_cvs_<colour>), origin at the wall face's foot at z -22.
Blender X = out from the wall (game x - 38), Blender Y = -(game z + 22), Z up.
Every face that lies over another stands at least 3 cm in front of it (no depth fighting).
"""
import bpy, bmesh, math, sys, os
from collections import defaultdict
from mathutils import Matrix

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)
B = defaultdict(bmesh.new)


def bx(c, x0, x1, y0, y1, z0, z1):
    """An axis box by its bounds."""
    bmesh.ops.create_cube(B[c], size=1, matrix=Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
                          @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1)))


def cyl(c, x, y, z0, z1, r1, r2=None, seg=10):
    bmesh.ops.create_cone(B[c], cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r1 if r2 is None else r2,
                          depth=z1 - z0, matrix=Matrix.Translation((x, y, (z0 + z1) / 2)))


def slab_yz(c, pts, x0, x1):
    """A flat plate in the wall's plane (y, z outline), x0..x1 out from the wall."""
    bm = B[c]
    v0 = [bm.verts.new((x0, y, z)) for y, z in pts]
    v1 = [bm.verts.new((x1, y, z)) for y, z in pts]
    n = len(pts)
    bm.faces.new(v1)
    bm.faces.new(list(reversed(v0)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([v0[i], v0[j], v1[j], v1[i]])


# seven-segment digits for the "24" and the "1+1" (segments a..g in a w x h cell)
SEG = {'1': 'bc', '2': 'abged', '4': 'fgbc'}


def digit(c, ch, y0, z0, w, h, t, x0, x1):
    """A blocky digit facing +x, its cell from y0 rightwards (seen from the street, right is +y)."""
    Y = lambda u: y0 + u
    segs = {'a': (0, w, h - t, h), 'g': (0, w, (h - t) / 2, (h + t) / 2), 'd': (0, w, 0, t),
            'f': (0, t, h / 2, h), 'b': (w - t, w, h / 2, h), 'e': (0, t, 0, h / 2), 'c': (w - t, w, 0, h / 2)}
    if ch == '1':  # a centred stroke with a flag
        bx(c, x0, x1, Y((w - t) / 2), Y((w + t) / 2), z0, z0 + h)
        bx(c, x0, x1, Y((w - t) / 2 - 0.08), Y((w - t) / 2), z0 + h - t * 1.6, z0 + h - t * 0.6)
        return
    for s in SEG[ch]:
        u0, u1, v0, v1 = segs[s]
        bx(c, x0, x1, Y(u0), Y(u1), z0 + v0, z0 + v1)


def plus(c, y0, z0, w, t, x0, x1):
    bx(c, x0, x1, y0, y0 + w, z0 + (w - t) / 2, z0 + (w + t) / 2)
    bx(c, x0, x1, y0 + (w - t) / 2, y0 + (w + t) / 2, z0, z0 + w)


# ------------------------------------------------------------------ the shop front --
W = 5.6          # half the front's length (y -5.6 .. 5.6)
TOP = 2.75       # the glass's top
PANEL = 1.4
DOOR = 1.4       # the double sliding door: y -1.4 .. 1.4
GLASS, FRAME, ON = 0.06, 0.14, 0.10   # depth layers out from the wall

bx('dark', 0, FRAME, -W, W, 0, 0.3)                       # the kick plate
bx('glass', 0, GLASS, -W, W, 0.3, TOP)                    # the glass, door leaves included
bx('frame', 0, FRAME, -W - 0.05, W + 0.05, TOP, TOP + 0.16)   # the transom
posts = [-W + PANEL * k for k in range(9)]
for y in posts:
    if abs(y) < 0.01:
        continue  # the door's meeting stiles stand there
    bx('frame', GLASS, FRAME, y - 0.05, y + 0.05, 0.3, TOP)
# the door: two leaves in dark frames, pull bars, a mat
for a, b in ((-DOOR + 0.05, -0.01), (0.01, DOOR - 0.05)):
    for y0, y1 in ((a, a + 0.07), (b - 0.07, b)):
        bx('dark', GLASS, 0.12, y0, y1, 0.3, TOP)
    bx('dark', GLASS, 0.12, a, b, 0.3, 0.45)
    bx('dark', GLASS, 0.12, a, b, TOP - 0.12, TOP)
for y in (-0.2, 0.2):
    bx('frame', 0.12, 0.17, y - 0.02, y + 0.02, 0.85, 1.55)
bx('dark', FRAME, 1.3, -1.25, 1.25, 0, 0.03)

# glare: two slanted streaks on each plain panel
POSTER = {1: 'yellow', 6: 'blue'}
for k in range(8):
    y0 = posts[k] + 0.05
    if abs(posts[k] + PANEL / 2) < DOOR or k in POSTER:
        continue
    for a, w, top in ((0.22, 0.2, 0.62), (0.55, 0.07, 0.6)):
        slab_yz('glare', [(y0 + a, 0.55), (y0 + a + w, 0.55), (y0 + a + w + top, 2.45), (y0 + a + top, 2.45)], GLASS, 0.09)
# posters: "1+1" on yellow, a blue one with a yellow burst
yk = posts[1] + 0.12
bx('yellow', GLASS, ON, yk, yk + 1.16, 1.15, 2.4)
for i, ch in enumerate('1+1'):
    yy = yk + 0.2 + i * 0.27
    if ch == '+':
        plus('red', yy, 1.55, 0.26, 0.07, ON, ON + 0.03)
    else:
        digit('red', ch, yy, 1.45, 0.24, 0.55, 0.07, ON, ON + 0.03)
bx('red', ON, ON + 0.03, yk + 0.08, yk + 1.08, 1.25, 1.35)
yk = posts[6] + 0.12
bx('blue', GLASS, ON, yk, yk + 1.16, 1.15, 2.4)
cyl_m = Matrix.Translation((ON + 0.015, yk + 0.58, 1.95)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
bmesh.ops.create_cone(B['yellow'], cap_ends=True, cap_tris=False, segments=8, radius1=0.32, radius2=0.32, depth=0.03, matrix=cyl_m)
bx('yellow', ON, ON + 0.03, yk + 0.2, yk + 0.96, 1.3, 1.42)

# ------------------------------------------------------------------ canopy and sign --
bx('frame', 0, 1.5, -W - 0.2, W + 0.2, 2.9, 3.05)           # the canopy
bx('green', 1.46, 1.54, -W - 0.2, W + 0.2, 2.87, 3.08)      # its green edge
for y in range(-5, 6, 2):
    cyl('light', 0.8, y, 2.86, 2.92, 0.12)                  # downlights
bx('sign', 0, 0.4, -W - 0.2, W + 0.2, 3.05, 3.95)            # the fascia
bx('green', 0.4, 0.44, -W - 0.2, W + 0.2, 3.05, 3.27)        # its stripes
bx('orange', 0.4, 0.44, -W - 0.2, W + 0.2, 3.27, 3.34)
# the logo: a green square with a white "24", then a long green bar (the name, abstracted)
bx('green', 0.4, 0.46, W - 0.15 - 0.62, W - 0.15, 3.38, 3.9)
digit('sign', '2', W - 0.71, 3.47, 0.2, 0.34, 0.05, 0.46, 0.5)
digit('sign', '4', W - 0.44, 3.47, 0.2, 0.34, 0.05, 0.46, 0.5)
bx('green', 0.4, 0.44, -1.6, W - 1.1, 3.52, 3.76)
bx('orange', 0.4, 0.44, -W + 0.3, -2.0, 3.52, 3.76)
bx('frame', 0, 0.48, -W - 0.25, W + 0.25, 3.95, 4.05)        # the cap
# the blade sign, out over the pavement at the north end, logo on both faces
bx('sign', 0.45, 1.3, W + 0.3, W + 0.42, 3.15, 3.95)
bx('frame', 0.4, 0.5, W + 0.31, W + 0.41, 3.1, 4.0)
for y0, y1 in ((W + 0.27, W + 0.3), (W + 0.42, W + 0.45)):
    bx('green', 0.6, 1.15, y0, y1, 3.3, 3.85)

# ------------------------------------------------------------------ outside --
def table_set(x, y, parasol):
    bx('table', x - 0.4, x + 0.4, y - 0.4, y + 0.4, 0.7, 0.75)
    for dx in (-0.33, 0.33):
        for dy in (-0.33, 0.33):
            bx('table', x + dx - 0.03, x + dx + 0.03, y + dy - 0.03, y + dy + 0.03, 0, 0.7)
    for ang in range(4):
        a = ang * math.pi / 2
        cx, cy = x + math.cos(a) * 0.62, y + math.sin(a) * 0.62
        bx('table', cx - 0.21, cx + 0.21, cy - 0.21, cy + 0.21, 0.42, 0.46)
        for dx in (-0.17, 0.17):
            for dy in (-0.17, 0.17):
                bx('table', cx + dx - 0.02, cx + dx + 0.02, cy + dy - 0.02, cy + dy + 0.02, 0, 0.42)
        bx_ = (cx + math.cos(a) * 0.19, cy + math.sin(a) * 0.19)
        if ang % 2 == 0:
            bx('table', bx_[0] - 0.02, bx_[0] + 0.02, cy - 0.21, cy + 0.21, 0.46, 0.88)
        else:
            bx('table', cx - 0.21, cx + 0.21, bx_[1] - 0.02, bx_[1] + 0.02, 0.46, 0.88)
    cyl('frame', x, y, 0.75, 2.5, 0.025, seg=6)
    cyl(parasol, x, y, 2.12, 2.5, 1.15, 0.05, seg=8)
    cyl('frame', x, y, 2.5, 2.6, 0.05, seg=6)


table_set(2.25, 2.6, 'green')
table_set(2.25, 4.6, 'orange')
# the ice-cream freezer by the door
bx('frame', 0.2, 0.9, -3.1, -1.7, 0, 0.82)
bx('glass', 0.26, 0.84, -3.04, -1.76, 0.82, 0.86)
bx('blue', 0.9, 0.93, -3.0, -1.8, 0.5, 0.68)
# recycling bins: three colours, dark lids with slots
for i, c in enumerate(('blue', 'yellow', 'green')):
    y0 = -4.0 - i * 0.48
    bx(c, 0.15, 0.6, y0 - 0.44, y0, 0, 0.86)
    bx('dark', 0.13, 0.62, y0 - 0.46, y0 + 0.02, 0.86, 0.92)
# drink crates: two stacks at the north end of the wall
for j, (y, n) in enumerate(((6.35, 3), (6.95, 2))):
    for k in range(n):
        c = 'crate' if (j + k) % 2 == 0 else 'crate2'
        z = k * 0.3
        bx(c, 0.15, 0.6, y - 0.27, y + 0.27, z, z + 0.04)          # floor
        for x0, x1, y0, y1 in ((0.15, 0.6, y - 0.27, y - 0.23), (0.15, 0.6, y + 0.23, y + 0.27), (0.15, 0.19, y - 0.27, y + 0.27), (0.56, 0.6, y - 0.27, y + 0.27)):
            bx(c, x0, x1, y0, y1, z, z + 0.28)                       # sides
        for xx in (0.26, 0.37, 0.48):
            for yy in (y - 0.15, y, y + 0.15):
                cyl('bottle', xx, yy, z + 0.04, z + 0.27, 0.045, 0.035, 6)
# the pavement sign (an A-frame) by the freezer
bmesh.ops.create_cone(B['yellow'], cap_ends=True, cap_tris=False, segments=4, radius1=0.42, radius2=0.08, depth=1.0,
                      matrix=Matrix.Translation((1.75, -2.4, 0.5)) @ Matrix.Rotation(math.pi / 4, 4, 'Z') @ Matrix.Diagonal((0.55, 1.0, 1.0, 1)))

# ------------------------------------------------------------------ export --
for c in list(B):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new(c)
    bm = B[c]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    o = bpy.data.objects.new(c, me)
    bpy.context.collection.objects.link(o)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'sl_cvs_' + c + '.glb'), export_format='GLB',
                              use_selection=True, export_apply=True, export_yup=True,
                              export_normals=True, export_materials='NONE', export_texcoords=False)
print('cvs exported to', out, sorted(B))
