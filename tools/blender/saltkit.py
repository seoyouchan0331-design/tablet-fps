"""
SALTWORKS kit: the salt refinery's props, modelled from code in Blender after
the user's prop sheet (shipping containers, dock crane, salt tank, lighthouse,
salt sacks on a pallet, roller door, conveyor, box truck). Each prop is ONE
colour in the game (the map paints it), so a prop with several materials is
split: sw_container (painted steel) + sw_containertrim (frame, door bars),
sw_tank (white) + sw_tankband (yellow) + sw_tankpipe (steel), and so on.
Run:   blender -b -P tools/blender/saltkit.py -- <out_dir>
then   python3 tools/blender/glb2json.py <out_dir> <tmp.json>
       node tools/props-merge.mjs <tmp.json>   (into src/arena/props/)
Conventions as kit.py: +Y up after export, origin at the footprint centre on
the floor; f = distance toward Blender -Y (the game's +Z).
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector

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


def cyl(r, depth, x=0.0, f=0.0, z=0.0, verts=16, axis='Z', r2=None):
    rot = {'Z': (0, 0, 0), 'F': (math.pi / 2, 0, 0), 'X': (0, math.pi / 2, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, -f, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, -f, z), rotation=rot)
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def ring(r, t, h, z, verts=24):
    """A band round a drum: a tube r..r+t, h tall, its centre at z."""
    o = cyl(r + t, h, z=z, verts=verts)
    c = cyl(r, h + 0.1, z=z, verts=verts)
    m = o.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(c)
    return o


def beam(a, b, t, t2=None):
    """A square bar from point a to point b (x, f, z), t thick."""
    A = Vector((a[0], -a[1], a[2])); B = Vector((b[0], -b[1], b[2]))
    d = B - A
    bpy.ops.mesh.primitive_cube_add(size=1, location=(A + B) / 2)
    o = bpy.context.object
    o.scale = (d.length, t, t2 if t2 is not None else t)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('X', 'Z')
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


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


# ------------------------------------------------------------ container ----
# A 20 ft box, 6.06 x 2.44 x 2.59, long side along x. The corrugated skin is
# sw_container; the frame (corner posts, rails, door bars) is sw_containertrim.
CL, CW, CH = 6.06, 2.44, 2.59
reset()
box(CL - 0.3, CW - 0.12, CH - 0.3, z=CH / 2)
n = 18
for i in range(n):
    x = -CL / 2 + 0.3 + (CL - 0.6) * (i + 0.5) / n
    for s in (-1, 1):
        box(0.14, 0.06, CH - 0.34, x=x, f=s * (CW / 2 - 0.05), z=CH / 2)
    box(0.14, CW - 0.3, 0.05, x=x, z=CH - 0.13)  # roof ribs
# the door end: two leaves, a seam; the far end: ribs across
box(0.06, CW - 0.3, CH - 0.34, x=CL / 2 - 0.14, z=CH / 2)
for k in range(5):
    box(0.06, 0.12, CH - 0.34, x=-CL / 2 + 0.14, f=-CW / 2 + 0.3 + k * (CW - 0.6) / 4, z=CH / 2)
export('sw_container')

reset()
for sx in (-1, 1):
    for sf in (-1, 1):
        box(0.17, 0.17, CH, x=sx * (CL / 2 - 0.085), f=sf * (CW / 2 - 0.085), z=CH / 2)
    for z in (0.08, CH - 0.08):
        box(0.16, CW - 0.34, 0.16, x=sx * (CL / 2 - 0.08), z=z)
for sf in (-1, 1):
    for z in (0.08, CH - 0.08):
        box(CL - 0.34, 0.16, 0.16, f=sf * (CW / 2 - 0.08), z=z)
for k in range(4):  # door locking bars and handles on the +x end
    f = -CW / 2 + 0.36 + k * (CW - 0.72) / 3
    box(0.05, 0.05, CH - 0.3, x=CL / 2 + 0.03, f=f, z=CH / 2)
    box(0.05, 0.22, 0.06, x=CL / 2 + 0.06, f=f + 0.1, z=1.1)
box(0.18, 0.4, 0.2, x=-CL / 2 + 0.6, f=0, z=0.0 + 0.1)  # fork pockets
box(0.18, 0.4, 0.2, x=CL / 2 - 0.6, f=0, z=0.1)
export('sw_containertrim')

# ---------------------------------------------------------------- crane ----
# A portal dock crane: a braced gantry 6 x 6 on four legs to 8 m, a slewing
# ring, a machinery house with a cab at the front, a lattice jib reaching +x
# (the map turns it out over the water). sw_crane is the yellow steel,
# sw_cranedark the cables, hook block, cab glass and the bogies.
reset()
L = 3.0  # half the gantry
for sx in (-1, 1):
    for sf in (-1, 1):
        beam((sx * L, sf * L, 0.4), (sx * (L - 0.9), sf * (L - 0.9), 8.0), 0.55)
for s in (-1, 1):  # braces: an X on each face, a girder round the top
    beam((s * L, -L, 0.8), (s * (L - 0.6), L, 6.2), 0.22)
    beam((s * L, L, 0.8), (s * (L - 0.6), -L, 6.2), 0.22)
    beam((-L, s * L, 0.8), (L, s * (L - 0.6), 6.2), 0.22)
    beam((L, s * L, 0.8), (-L, s * (L - 0.6), 6.2), 0.22)
    beam((-L + 0.6, s * (L - 0.75), 7.6), (L - 0.6, s * (L - 0.75), 7.6), 0.5)
    beam((s * (L - 0.75), -L + 0.6, 7.6), (s * (L - 0.75), L - 0.6, 7.6), 0.5)
    beam((-L, s * L, 0.6), (L, s * L, 0.6), 0.35)
box(4.6, 4.6, 0.5, z=8.1)  # deck
cyl(1.6, 0.8, z=8.75, verts=20)  # slewing ring
box(4.2, 3.4, 3.0, x=-0.6, z=10.7)  # machinery house
box(1.6, 2.2, 2.3, x=2.1, z=10.4)  # cab
box(4.6, 3.8, 0.25, x=-0.4, z=12.3)  # roof
box(1.2, 1.4, 2.2, x=-2.2, z=13.5)  # A-frame head
beam((-2.4, -0.6, 12.4), (-1.6, 0, 15.6), 0.2); beam((-2.4, 0.6, 12.4), (-1.6, 0, 15.6), 0.2)
# the jib: a lattice from the cab's foot (1.6, 9.4) to the tip (15, 15.5)
J0, J1 = Vector((1.6, 0, 10.0)), Vector((14.5, 0, 15.2))
for s in (-1, 1):
    for up in (0, 1):
        a = (J0.x, s * 0.55 * (1 - up * 0.4), J0.z + up * 0.9)
        b = (J1.x, s * 0.3, J1.z + up * 0.5)
        beam(a, b, 0.16)
k = 12
for i in range(k):
    t0, t1 = i / k, (i + 1) / k
    p0 = J0.lerp(J1, t0); p1 = J0.lerp(J1, t1)
    w0 = 0.55 + (0.3 - 0.55) * t0
    h1 = 0.9 + (0.5 - 0.9) * t1
    for s in (-1, 1):
        beam((p0.x, s * w0, p0.z), (p1.x, s * w0, p1.z + h1), 0.07)
    beam((p0.x, -w0, p0.z), (p0.x, w0, p0.z), 0.07)
box(0.8, 0.9, 0.7, x=J1.x + 0.3, z=J1.z + 0.2)  # sheave head
# a counterweight at the back
box(1.6, 2.6, 1.6, x=-3.3, z=10.2)
export('sw_crane')

reset()
for sx in (-1, 1):
    for sf in (-1, 1):
        box(1.2, 0.9, 0.5, x=sx * L, f=sf * L, z=0.25)  # bogies
beam((-1.6, 0, 15.6), (J1.x + 0.4, 0, J1.z + 0.4), 0.05)  # luffing rope
beam((-1.6, 0, 15.6), (6.0, 0, 13.0), 0.05)
beam((J1.x + 0.5, 0, J1.z), (J1.x + 0.5, 0, 9.2), 0.06)  # hoist rope
box(0.6, 0.45, 0.8, x=J1.x + 0.5, z=8.8)  # hook block
cyl(0.22, 0.1, x=J1.x + 0.5, z=8.2, verts=10, axis='F')
box(1.65, 2.25, 1.0, x=2.15, z=10.9)  # cab glass band
export('sw_cranedark')

# ----------------------------------------------------------------- tank ----
# A salt tank: a drum r 2.6, 7 m to the roof edge, a shallow cone roof; yellow
# bands and a roof railing (sw_tankband); pipes down one side (sw_tankpipe).
TR, TH = 2.6, 7.0
reset()
cyl(TR, TH, z=TH / 2, verts=28)
cyl(TR, 0.7, z=TH + 0.35, verts=28, r2=1.0)
cyl(0.7, 0.5, z=TH + 0.95, verts=12)
export('sw_tank')

reset()
for z in (0.25, 2.6, 4.9, TH - 0.12):
    ring(TR - 0.02, 0.09, 0.22, z, verts=28)
for i in range(12):  # roof rail posts and a top ring
    a = i * math.tau / 12
    box(0.06, 0.06, 1.0, x=math.cos(a) * (TR - 0.15), f=math.sin(a) * (TR - 0.15), z=TH + 0.5)
ring(TR - 0.2, 0.06, 0.06, TH + 1.0, verts=28)
ring(TR - 0.2, 0.05, 0.05, TH + 0.55, verts=28)
for k in range(9):  # a ladder up the -x side
    box(0.06, 0.5, 0.05, x=-TR - 0.2, z=0.6 + k * 0.72)
box(0.05, 0.05, TH, x=-TR - 0.2, f=0.25, z=TH / 2); box(0.05, 0.05, TH, x=-TR - 0.2, f=-0.25, z=TH / 2)
export('sw_tankband')

reset()
for f in (-0.5, 0.5):  # two pipes down the +x side, an elbow into the drum at the top
    cyl(0.16, TH - 0.6, x=TR + 0.35, f=f, z=(TH - 0.6) / 2, verts=10)
    cyl(0.16, 0.5, x=TR + 0.15, f=f, z=TH - 0.6, verts=10, axis='X')
    for z in (1.2, 3.6, 6.0):
        cyl(0.22, 0.1, x=TR + 0.35, f=f, z=z, verts=10)  # flanges
cyl(0.25, 0.06, x=TR + 0.6, f=0.5, z=1.6, verts=12, axis='X')  # valve wheel
export('sw_tankpipe')

# ------------------------------------------------------------ lighthouse ----
# A tapered tower r 3.2 -> 2.4 to 20 m (sw_lighthouse, white), three red bands,
# the gallery and its rail, the lantern roof (sw_lhred), the lantern glass
# (sw_lhglass), an octagonal stone plinth with a door (sw_lhbase).
reset()
cyl(3.2, 20.0, z=10.0, verts=24, r2=2.4)
cyl(1.6, 0.4, z=23.6, verts=16)
export('sw_lighthouse')

reset()
for z0, z1 in ((3.5, 6.5), (9.5, 12.5), (15.5, 18.5)):
    r0 = 3.2 + (2.4 - 3.2) * z0 / 20 + 0.04
    r1 = 3.2 + (2.4 - 3.2) * z1 / 20 + 0.04
    o = cyl(r0, z1 - z0, z=(z0 + z1) / 2, verts=24, r2=r1)
cyl(3.1, 0.35, z=20.15, verts=24)  # the gallery deck
for i in range(20):
    a = i * math.tau / 20
    box(0.07, 0.07, 1.0, x=math.cos(a) * 2.95, f=math.sin(a) * 2.95, z=20.8)
ring(2.92, 0.07, 0.07, 21.3, verts=24)
cyl(2.0, 1.6, z=24.6, verts=16, r2=0.3)  # lantern roof
bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.35, location=(0, 0, 25.6))
export('sw_lhred')

reset()
cyl(1.75, 3.0, z=21.85, verts=16)
export('sw_lhglass')

reset()
cyl(4.2, 1.4, z=0.7, verts=8)
box(1.6, 1.0, 2.4, x=0, f=3.4, z=1.2)  # porch
for k in range(4):
    box(1.6, 0.35, 0.18 * (k + 1), f=4.0 + (3 - k) * 0.35, z=0.09 * (k + 1))
export('sw_lhbase')

# ---------------------------------------------------------------- sacks ----
# Salt sacks on a pallet (sw_sacks), the pallet (sw_pallet): 1.2 x 1.0 x 1.25.
reset()
for layer in range(4):
    z = 0.16 + layer * 0.27
    turn = layer % 2
    for i in range(2):
        for j in range(2 if turn else 3):
            if turn:
                x, f, sx, sf = -0.28 + i * 0.56, -0.25 + j * 0.5, 0.54, 0.46
            else:
                x, f, sx, sf = -0.28 + i * 0.56, -0.33 + j * 0.33, 0.54, 0.31
            o = box(sx, sf, 0.25, x=x, f=f, z=z + 0.125)
            bev = o.modifiers.new('bev', 'BEVEL'); bev.width = 0.06; bev.segments = 1
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier='bev')
export('sw_sacks')

reset()
for j in range(5):
    box(1.2, 0.14, 0.03, f=-0.43 + j * 0.215, z=0.145)
for j in range(3):
    box(1.2, 0.12, 0.1, f=-0.44 + j * 0.44, z=0.08)
for i in range(3):
    box(0.1, 1.0, 0.03, x=-0.55 + i * 0.55, z=0.015)
export('sw_pallet')

# ---------------------------------------------------------- roller door ----
# A roller door 4 m wide, 3.2 high, slats; its origin is the wall face, the
# door sits 0.05 proud (+f). sw_rolldoor yellow; sw_doorframe stone surround.
reset()
for k in range(16):
    box(3.8, 0.06, 0.18, f=0.05, z=0.1 + k * 0.19)
box(4.0, 0.4, 0.45, f=0.2, z=3.25)  # the drum box
export('sw_rolldoor')

reset()
for s in (-1, 1):
    box(0.4, 0.25, 3.8, x=s * 2.2, f=0.12, z=1.9)
box(4.8, 0.25, 0.4, f=0.12, z=3.8)
box(0.6, 0.15, 0.12, f=0.32, z=3.45)  # a lamp over the door
export('sw_doorframe')

# ------------------------------------------------------------- conveyor ----
# A conveyor 6 m long rising 1.4 m along +x: the yellow frame (sw_conveyor),
# the belt and rollers (sw_belt).
reset()
a, b = Vector((-3, 0, 0.9)), Vector((3, 0, 2.3))
for s in (-1, 1):
    beam((a.x, s * 0.55, a.z), (b.x, s * 0.55, b.z), 0.14, 0.3)
for t in (0.1, 0.5, 0.9):
    p = a.lerp(b, t)
    for s in (-1, 1):
        beam((p.x, s * 0.55, 0), (p.x, s * 0.55, p.z - 0.1), 0.14)
    beam((p.x, -0.55, 0.4), (p.x, 0.55, 0.4), 0.1)
export('sw_conveyor')

reset()
beam((a.x, 0, a.z + 0.12), (b.x, 0, b.z + 0.12), 0.04, 0.95)
for t in (0.0, 1.0):
    p = a.lerp(b, t)
    cyl(0.16, 1.0, x=p.x, z=p.z + 0.05, verts=10, axis='F')
export('sw_belt')

# ---------------------------------------------------------------- truck ----
# A box truck along +f: the cargo box and cab (sw_truck, white), the glass,
# bumper, wheels and chassis (sw_truckdark). 2.4 wide, 8.6 long, 3.2 high.
reset()
box(2.4, 6.0, 2.7, f=-1.2, z=0.75 + 1.35)  # cargo box
box(2.3, 1.9, 1.7, f=2.9, z=0.75 + 0.85)  # cab
export('sw_truck')

reset()
box(2.1, 8.2, 0.35, f=0.2, z=0.62)  # chassis
for f in (-3.2, -2.1, 2.9):
    for s in (-1, 1):
        cyl(0.5, 0.35, x=s * 1.0, f=f, z=0.5, verts=14, axis='X')
box(2.32, 0.1, 0.8, f=3.86, z=1.95)  # windscreen
for s in (-1, 1):
    box(0.1, 0.9, 0.6, x=s * 1.16, f=3.0, z=2.05)  # side windows
box(2.4, 0.2, 0.35, f=4.25, z=0.9)  # bumper
export('sw_truckdark')

print('salt kit exported to', out)
