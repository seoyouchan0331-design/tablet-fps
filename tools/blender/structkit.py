"""
(helpers copied from civickit.py)
PIAZZA centre: the civic block and its bell tower, after the user's
elevation sheet, piazza view and detail sheet.

  pz_tower       brick: a 4.8 x 6 m lower stage flush with the block's faces,
                 a 4.4 m shaft to 15 m, a belfry with an arch right through
                 on every side, a slit window low on the front and back
  pz_towertrim   stone: plinth, quoins up every corner, the band at the
                 block's eaves, the square clock frames, a corbelled cornice
                 under the belfry and another under the roof, the belfry
                 arches (jambs, imposts, voussoirs, keystone), the slit frame
  pz_clock       clock faces (4)          pz_clockhands  ticks and hands
  pz_bell        the bell and its yoke
  pz_civwall     plaster: one half of the block (x -9..-2.4, z -3..3, 6.4 high)
                 with its arched passage at x = -5.5 cut right through
  pz_civstone    stone of that half: plinth, corner quoins, string course,
                 corbelled cornice, the passage's voussoirs, jambs and imposts
The tower is point-symmetric (one prop on the centre); the block half is
placed once and mirrored by the map. Coordinates are the map's: x, f = the
game's z, z = up.
Run:   blender -b -P tools/blender/civickit.py -- <out_dir>
"""
import bpy, math, sys, os
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def box(sx, sf, sz, x=0.0, f=0.0, z=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -f, z))
    o = bpy.context.object
    o.scale = (sx, sf, sz)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def span(x0, x1, f0, f1, z0, z1):
    x0, x1 = sorted((x0, x1)); f0, f1 = sorted((f0, f1)); z0, z1 = sorted((z0, z1))
    return box(x1 - x0, f1 - f0, z1 - z0, x=(x0 + x1) / 2, f=(f0 + f1) / 2, z=(z0 + z1) / 2)


def cyl(r, depth, x=0.0, f=0.0, z=0.0, verts=16, axis='Z', r2=None):
    rot = {'Z': (0, 0, 0), 'F': (math.pi / 2, 0, 0), 'X': (0, math.pi / 2, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, -f, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, -f, z), rotation=rot)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return bpy.context.object


def cut(target, cutter):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)


def arch_cut(target, w, h, depth, f=0.0, x=0.0, z0=0.0, axis='F', verts=20):
    """Round-headed opening w wide, crown h above z0, through target along axis."""
    spring = h - w / 2
    if axis == 'F':
        cut(target, box(w, depth, spring + 0.02, x=x, f=f, z=z0 + spring / 2 - 0.01))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='F'))
    else:
        cut(target, box(depth, w, spring + 0.02, x=x, f=f, z=z0 + spring / 2 - 0.01))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='X'))


def turn(objs, ang):
    """Rotate objects about the world z axis (the game's y)."""
    bpy.context.view_layer.update()
    R = Matrix.Rotation(ang, 4, 'Z')
    for o in objs:
        o.matrix_world = R @ o.matrix_world


def tilt_y(o, ang):
    o.rotation_euler = (0, ang, 0)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return o


def arch_ring(x, f, spring, rin, rout, depth, n=9, key=True, sign=1):
    """Voussoirs round a semicircular head in the wall plane f (sticking out toward sign)."""
    parts = []
    rm, t = (rin + rout) / 2, rout - rin
    for i in range(n):
        a = math.pi * (i + 0.5) / n
        mid = i == n // 2 and key
        v = box(math.pi * rm / n - 0.012, depth + (0.05 if mid else 0), t + (0.12 if mid else 0),
                f=f + sign * (depth / 2 + (0.025 if mid else 0)))
        tilt_y(v, math.pi / 2 - a)
        v.location = (x - math.cos(a) * rm, -(f + sign * (depth / 2 + (0.025 if mid else 0))), spring + math.sin(a) * rm)
        parts.append(v)
    return parts


def jamb(x, f, z0, z1, w, depth, sign=1, n=None):
    """Alternating long and short stones up an opening's side (x is the opening edge, w toward the wall)."""
    parts = []
    n = n or max(2, round((z1 - z0) / 0.42))
    h = (z1 - z0) / n
    for k in range(n):
        ww = w if k % 2 == 0 else w * 0.7
        parts.append(span(min(x, x + ww), max(x, x + ww), f, f + sign * depth, z0 + k * h + 0.015, z0 + (k + 1) * h - 0.015))
    return parts


def quoins(x, f, sx, sf, z0, z1, long=0.62, short=0.38, proud=0.07, h=0.42):
    """Corner stones up the corner (x, f) of a wall whose faces point toward sx (x) and sf (f)."""
    parts = []
    n = max(2, round((z1 - z0) / h))
    hh = (z1 - z0) / n
    for k in range(n):
        a, b = (long, short) if k % 2 == 0 else (short, long)
        za, zb = z0 + k * hh + 0.02, z0 + (k + 1) * hh - 0.02
        # the face toward f: runs back along -sx from the corner
        parts.append(span(min(x - sx * a, x + sx * proud), max(x - sx * a, x + sx * proud), f, f + sf * proud, za, zb))
        # the face toward x: runs back along -sf
        parts.append(span(x, x + sx * proud, min(f - sf * b, f), max(f - sf * b, f), za, zb))
    return parts


def corbel_row(x0, x1, f, z_top, sign=1, step=0.55, w=0.17, h=0.26, d=0.24):
    parts = []
    n = max(1, int((x1 - x0) / step))
    for k in range(n):
        x = x0 + (k + 0.5) * (x1 - x0) / n
        parts.append(box(w, d, h, x=x, f=f + sign * d / 2, z=z_top - h / 2))
        parts.append(box(w, d * 0.55, h * 0.45, x=x, f=f + sign * d * 0.275, z=z_top - h - h * 0.22))
    return parts


def export(name):
    objs = list(bpy.data.objects)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_normals=True,
                              export_materials='NONE', export_texcoords=False)
    print('exported', name, len(o.data.polygons))



# =========================================================== structures ====
# Wall-mounted pieces: back on the wall plane f = 0, out toward +f, centred on x.
WOODY = 3.0

# ---- stone balustrade, one 1 m bay: plinth, three bottle balusters, a rail.
# Laid end to end along local x; the map scales a run with sx.
reset()
span(-0.5, 0.5, -0.17, 0.17, 0, 0.16)
for k in range(3):
    x = -0.333 + k * 0.333
    cyl(0.075, 0.1, x=x, z=0.21, verts=8)
    cyl(0.07, 0.3, x=x, z=0.41, verts=8, r2=0.12)
    cyl(0.12, 0.26, x=x, z=0.69, verts=8, r2=0.05)
    cyl(0.06, 0.12, x=x, z=0.88, verts=8)
span(-0.5, 0.5, -0.15, 0.15, 0.94, 1.0)
span(-0.52, 0.52, -0.19, 0.19, 1.0, 1.1)
export('pz_balus')

reset()   # a pier at the ends and corners of a balustrade
span(-0.22, 0.22, -0.22, 0.22, 0, 1.1)
span(-0.27, 0.27, -0.27, 0.27, 1.1, 1.22)
span(-0.15, 0.15, -0.15, 0.15, 1.22, 1.3)
export('pz_baluspier')

# ---- wooden gallery along an upper floor, 10.8 m: deck on brackets, posts,
# a balustered rail, a beam; its lean-to roof is pz_galleryroof.
GL, GD, GY = 10.8, 1.1, 3.0
reset()
span(-GL / 2, GL / 2, 0, GD, GY - 0.14, GY)                      # deck
span(-GL / 2, GL / 2, GD - 0.08, GD + 0.04, GY - 0.36, GY - 0.14)   # fascia
nb = 7
for k in range(nb):
    x = -GL / 2 + 0.2 + k * (GL - 0.4) / (nb - 1)
    span(x - 0.09, x + 0.09, 0, GD - 0.05, GY - 0.4, GY - 0.14)       # joist
    b = box(0.14, 0.12, 1.05, x=x, f=0.42, z=GY - 0.75)               # bracket (a diagonal strut)
    b.rotation_euler = (0.75, 0, 0); bpy.context.view_layer.objects.active = b
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    span(x - 0.08, x + 0.08, GD - 0.18, GD - 0.02, GY, GY + 2.3)      # post
    span(x - 0.13, x + 0.13, GD - 0.23, GD + 0.03, GY + 2.15, GY + 2.3)  # post head
span(-GL / 2, GL / 2, GD - 0.2, GD, GY + 2.3, GY + 2.48)           # beam
span(-GL / 2, GL / 2, GD - 0.16, GD - 0.02, GY + 0.95, GY + 1.05)  # rail
span(-GL / 2, GL / 2, GD - 0.14, GD - 0.04, GY + 0.06, GY + 0.14)  # bottom rail
nbal = int(GL / 0.16)
for k in range(nbal):
    x = -GL / 2 + 0.08 + k * GL / nbal
    span(x - 0.025, x + 0.025, GD - 0.12, GD - 0.07, GY + 0.14, GY + 0.95)
export('pz_gallery')

reset()   # lean-to roof over the gallery: from the wall down to past the posts
r = span(-GL / 2 - 0.2, GL / 2 + 0.2, 0, GD + 0.5, -0.06, 0.06)
r.rotation_euler = (0.42, 0, 0); r.location = (0, -(GD + 0.5) / 2 * math.cos(0.42), GY + 2.95 - (GD + 0.5) / 2 * math.sin(0.42))
bpy.context.view_layer.objects.active = r
export('pz_galleryroof')

# ---- laundry line: a sagging rope between two wall hooks, L long along x,
# and two sets of cloths (white; coloured) pegged on it.
for L, tag in ((8.0, '8'), (3.0, '3')):
    reset()
    segs = 10
    pts = [(-L / 2 + L * i / segs, -0.35 * (1 - (2 * i / segs - 1) ** 2)) for i in range(segs + 1)]
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        s = box(math.hypot(x1 - x0, z1 - z0) + 0.01, 0.025, 0.025, x=(x0 + x1) / 2, z=(z0 + z1) / 2)
        tilt_y(s, -math.atan2(z1 - z0, x1 - x0))
        s.location = ((x0 + x1) / 2, 0, (z0 + z1) / 2)
    export('pz_laundry' + tag)
    sag = lambda x: -0.35 * (1 - (2 * (x + L / 2) / L - 1) ** 2)
    n = 6 if L > 5 else 2
    for which, name in ((0, 'pz_clothw' + tag), (1, 'pz_clothc' + tag)):
        reset()
        for i in range(n):
            if i % 2 != which: continue
            x = -L / 2 + L * (i + 0.5) / n
            w, h = (0.7, 0.9) if i % 3 else (0.5, 0.6)
            c = box(w, 0.02, h, x=x, z=sag(x) - h / 2 - 0.02)
            tilt_y(c, 0.04 * (1 if i % 2 else -1)); c.location = (x, 0, sag(x) - h / 2 - 0.02)
        export(name)

# ---- drain pipe on a wall: a hopper head under the eaves, the pipe, a shoe.
for H, tag in ((6.0, '6'), (9.0, '9')):
    reset()
    cyl(0.065, H - 0.5, f=0.12, z=(H - 0.5) / 2 + 0.15, verts=8)
    span(-0.15, 0.15, 0.02, 0.26, H - 0.45, H - 0.1)                       # hopper head
    cyl(0.09, 0.3, f=0.12, z=H - 0.55, verts=8, r2=0.065)
    for z in (1.5, H / 2, H - 1.4):
        span(-0.1, 0.1, 0, 0.14, z - 0.03, z + 0.03)                       # brackets
    s = cyl(0.065, 0.35, f=0.25, z=0.12, verts=8, axis='F')                # shoe toward the street
    export('pz_drain' + tag)

print('structure kit exported to', out)
