"""
SALTWORKS hero pieces, zone by zone (after the user's eye-level concept art).
C, the lighthouse plaza: the compass rose set in the paving, the arched
underpass front (a facade panel with an elliptical arch and its stone trim),
red banners, the loggia front of the house on the terrace (three round
arches on piers), a shrub cluster for the planters.
Same conventions as saltkit.py (one colour per prop, origin at the footprint
centre on the floor, f = toward Blender -Y = the game's +Z).
Run:   blender -b -P tools/blender/saltkit2.py -- <out_dir>
"""
import bpy, bmesh, math, sys, os, random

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


def cyl(r, depth, x=0.0, f=0.0, z=0.0, verts=16, axis='Z', sz=1.0):
    rot = {'Z': (0, 0, 0), 'F': (math.pi / 2, 0, 0), 'X': (0, math.pi / 2, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, -f, z), rotation=rot)
    o = bpy.context.object
    if sz != 1.0:
        o.scale = (1, 1, sz) if axis == 'F' else (1, 1, 1)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        o.scale = (1, 1, sz)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def ell(rx, rz, depth, x=0.0, f=0.0, z=0.0, verts=24):
    """An elliptical prism along f (an arch's head): rx across, rz up."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=1, depth=depth, location=(x, -f, z), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.scale = (rx, 1, rz)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def cut(target, cutter):
    m = target.modifiers.new('b', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cutter)


def arch_hole(target, w, spring, rz, depth, x=0.0, f=0.0):
    """An opening w wide: straight jambs to `spring`, an elliptical head rz high."""
    cut(target, box(w, depth, spring + 0.02, x=x, f=f, z=spring / 2 - 0.01))
    cut(target, ell(w / 2, rz, depth, x=x, f=f, z=spring))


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
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_normals=True,
                              export_materials='NONE', export_texcoords=False)
    print('exported', name, len(o.data.polygons))


def star(points, r_out, r_in, h, z=0.0, rot=0.0):
    """A flat star prism (points tips), h thick, its top at z + h."""
    bm = bmesh.new()
    n = points * 2
    top, bot = [], []
    for i in range(n):
        a = rot + i * math.pi / points
        r = r_out if i % 2 == 0 else r_in
        top.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z + h)))
        bot.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
    ct = bm.verts.new((0, 0, z + h)); cb = bm.verts.new((0, 0, z))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((ct, top[i], top[j]))
        bm.faces.new((cb, bot[j], bot[i]))
        bm.faces.new((top[i], bot[i], bot[j], top[j]))
    me = bpy.data.meshes.new('star'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('star', me); bpy.context.collection.objects.link(o)
    return o


def annulus(r0, r1, h, z=0.0, verts=48):
    o = cyl(r1, h, z=z + h / 2, verts=verts)
    c = cyl(r0, h + 0.1, z=z + h / 2, verts=verts)
    cut(o, c)
    return o


# -------------------------------------------------------------- compass ----
# Set in the paving: a dark ring band (r 6.4..7.0) and an inner band (r 2.6..2.8)
# (sw_compass_ring), an eight-point star, long N/E/S/W tips (sw_compass_star).
# Both 2 cm proud of the floor.
reset()
annulus(6.4, 7.0, 0.02)
annulus(2.6, 2.8, 0.02)
export('sw_compass_ring')

reset()
star(4, 5.9, 1.0, 0.025)
star(4, 3.6, 0.9, 0.02, rot=math.pi / 4)
export('sw_compass_star')

# ------------------------------------------------------ underpass front ----
# The face of the terrace over C hell: a panel 12 wide, 4.2 high, 0.5 thick
# (its back face on f = 0, the front at f = 0.5) with an opening 8 wide,
# jambs to 2.5 m and an elliptical head 1.5 high (crown 4.0 is too close to
# the top: the crown is at 3.9). sw_c_arch is the panel; sw_c_archtrim is the
# raised stone ring round the opening, a keystone, two pilasters and the
# cornice along the top that carries the balustrade.
AW, SPR, RZ = 8.0, 2.45, 1.45
reset()
p = box(12.0, 0.5, 4.2, f=0.25, z=2.1)
arch_hole(p, AW, SPR, RZ, 1.2, f=0.25)
export('sw_c_arch')

reset()
ring = ell(AW / 2 + 0.45, RZ + 0.45, 0.14, f=0.57, z=SPR)
cut(ring, ell(AW / 2, RZ, 0.4, f=0.57, z=SPR))
cut(ring, box(AW + 2, 0.4, SPR, f=0.57, z=SPR / 2))
for s in (-1, 1):
    box(0.45, 0.14, SPR, x=s * (AW / 2 + 0.225), f=0.57, z=SPR / 2)  # jamb trim
    box(0.9, 0.24, 4.2, x=s * 5.55, f=0.62, z=2.1)  # pilasters
    box(1.1, 0.34, 0.35, x=s * 5.55, f=0.62, z=0.175)  # plinths
box(0.7, 0.24, 0.75, f=0.62, z=SPR + RZ + 0.1)  # keystone
box(12.6, 0.5, 0.3, f=0.6, z=4.05)  # cornice
box(12.2, 0.3, 0.2, f=0.55, z=3.8)
export('sw_c_archtrim')

# ---------------------------------------------------------------- banner ----
# A hanging banner 1.1 wide, 2.4 long, its top bar at z 0 (the map hangs it),
# a swallowtail foot. sw_banner red; sw_banneremb the emblem (a white star in
# a ring) and the gold rod.
reset()
bm = bmesh.new()
pts = [(-0.55, 0), (0.55, 0), (0.55, -2.2), (0.0, -2.45), (-0.55, -2.2)]
fr = [bm.verts.new((x, -0.04, z)) for x, z in pts]
bk = [bm.verts.new((x, 0.0, z)) for x, z in pts]
bm.faces.new(fr); bm.faces.new(list(reversed(bk)))
for i in range(len(pts)):
    j = (i + 1) % len(pts)
    bm.faces.new((fr[i], bk[i], bk[j], fr[j]))
me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free()
o = bpy.data.objects.new('b', me); bpy.context.collection.objects.link(o)
o.location = (0, 0, 0)
export('sw_banner')

reset()
s = star(4, 0.32, 0.1, 0.02, z=0.0)
s.rotation_euler = (math.pi / 2, 0, 0); s.location = (0, -0.07, -1.2)
bpy.context.view_layer.objects.active = s
bpy.ops.object.select_all(action='DESELECT'); s.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
r = annulus(0.38, 0.44, 0.02)
r.rotation_euler = (math.pi / 2, 0, 0); r.location = (0, -0.06, -1.2)
bpy.ops.object.select_all(action='DESELECT'); r.select_set(True); bpy.context.view_layer.objects.active = r
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
cyl(0.04, 1.4, f=0.02, z=0.02, verts=8, axis='X')  # rod
export('sw_banneremb')

# --------------------------------------------------------------- loggia ----
# The front of the house on the C terrace: 20 m of arcade, three round arches
# 3.6 wide (crown 3.7) between square piers, an entablature to 4.6, origin at
# the middle of the front face (the face on f = 0, 0.5 deep toward -f).
reset()
w = box(20.0, 0.5, 4.6, f=-0.25, z=2.3)
for x in (-6.6, 0.0, 6.6):
    arch_hole(w, 3.6, 1.9, 1.8, 1.2, x=x, f=-0.25)
for x in (-10.0, -3.3, 3.3, 10.0):  # pier caps and bases
    box(1.2, 0.7, 0.3, x=x, f=-0.2, z=1.75)
    box(1.3, 0.75, 0.35, x=x, f=-0.2, z=0.175)
box(20.6, 0.8, 0.35, f=-0.25, z=4.45)  # cornice
export('sw_c_loggia')

# ---------------------------------------------------------------- shrub ----
# A clump of leafy blobs for a planter, about 2.8 x 1.0 x 0.9 (low poly).
reset()
random.seed(3)
for i in range(9):
    x = -1.25 + i * 0.31 + random.uniform(-0.08, 0.08)
    r = random.uniform(0.32, 0.46)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, random.uniform(-0.15, 0.15), 0.25 + r * 0.7))
    o = bpy.context.object
    o.scale = (1.0, 1.0, 0.8)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
export('sw_shrub')

print('salt kit 2 exported to', out)

# ----------------------------------------------------------------- pine ----
# A stylised pine 7 m tall: a trunk (sw_pinetrunk) and four stacked cones
# (sw_pine), low poly.
reset()
for i, (r, z, h) in enumerate(((2.2, 1.6, 2.6), (1.8, 3.0, 2.4), (1.35, 4.3, 2.2), (0.85, 5.5, 1.9))):
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r, radius2=0.05, depth=h, location=(0, 0, z + h / 2))
export('sw_pine')
reset()
cyl(0.22, 2.0, z=1.0, verts=6)
export('sw_pinetrunk')
print('pines exported')

# ---------------------------------------------------------------- rocks ----
# Cliff chunks for the rock behind C (stylised: lumpy, with ledges). Each is
# a subdivided box pushed by noise and partly stepped in height, scaled to its
# size (w across, h tall, d deep), its base flat on z = 0.
from mathutils import noise, Vector
ROCKS = [('sw_cliff1', 9, 20, 8, 1), ('sw_cliff2', 7, 15, 7, 2), ('sw_cliff3', 10, 24, 9, 3), ('sw_boulder', 4, 2.6, 3.4, 4)]
for name, w, h, d, seed in ROCKS:
    reset()
    bpy.ops.mesh.primitive_cube_add(size=2)
    o = bpy.context.object
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.7))
    for v in bm.verts:
        p = v.co.copy()
        if p.z < -0.99:  # (local coords: the box is -1..1) the base stays flat
            v.co.x *= 1.05; v.co.y *= 1.05
            continue
        r = p.normalized()
        n = noise.noise(p * 1.3 + off) * 0.28 + noise.noise(p * 3.1 + off) * 0.1
        v.co = p + r * n
        v.co.x *= 1 - 0.18 * max(0, p.z); v.co.y *= 1 - 0.18 * max(0, p.z)  # narrower toward the top
        z = v.co.z
        v.co.z = z * 0.5 + (round(z * 3) / 3) * 0.5  # ledges
    bm.to_mesh(o.data); bm.free()
    o.scale = (w / 2, d / 2, h / 2)
    o.location = (0, 0, h / 2)  # the base on z = 0
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    export(name)
print('rocks exported')
