"""
PIAZZA kit: the hilltop town's hero props, modelled from code in Blender
after the user's prop sheet (brick bell tower, two-tier fountain, covered
wooden bridge, cypress, barrel, floating rock). Each prop is ONE colour in
the game (the map paints it), so a prop that needs two materials is split:
pz_tower (brick) + pz_towertrim (stone), pz_fountain (stone) + pz_water.
Run:   blender -b -P tools/blender/piazzakit.py -- <out_dir>
then   python3 tools/blender/glb2json.py <out_dir> <tmp.json>
       node tools/props-merge.mjs <tmp.json>   (into src/arena/props/)
Conventions as kit.py: +Y up after export, origin at the footprint centre on
the floor; f = distance toward Blender -Y (the game's +Z).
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


def cyl(r, depth, x=0.0, f=0.0, z=0.0, verts=16, axis='Z', r2=None):
    rot = {'Z': (0, 0, 0), 'F': (math.pi / 2, 0, 0), 'X': (0, math.pi / 2, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, -f, z), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=(x, -f, z), rotation=rot)
    o = bpy.context.object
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


def arch_cut(target, w, h, depth, f=0.0, x=0.0, z0=0.0, axis='F', verts=16):
    """Round-headed opening w wide, crown h above z0, through target along axis."""
    spring = h - w / 2
    if axis == 'F':
        cut(target, box(w, depth, spring, x=x, f=f, z=z0 + spring / 2))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='F'))
    else:
        cut(target, box(depth, w, spring, x=x, f=f, z=z0 + spring / 2))
        cut(target, cyl(w / 2, depth, x=x, f=f, z=z0 + spring, verts=verts, axis='X'))


def rot_z(o, ang):
    o.rotation_euler = (0, 0, ang)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)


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
    print('exported', name)


# ---------------------------------------------------------------- tower ----
# Brick shaft 4.4 m square, 15 m to the eaves. A belfry at 11.6..14.6 with a
# round-headed opening on each face; two narrow arched windows lower down on
# each face (recessed 0.12). The stone (plinth, bands, sills, cornice) is
# pz_towertrim; the pyramid roof is a map roof piece.
TW, TH = 4.4, 15.0
reset()
shaft = box(TW, TW, TH - 1.2, z=1.2 + (TH - 1.2) / 2)
for k in range(4):
    a = k * math.pi / 2
    dx, df = math.sin(a), math.cos(a)
    # belfry: an opening right through
    c = box(1.3, 1.6, 1.9, x=dx * TW / 2, f=df * TW / 2, z=12.35)
    rot_z(c, -a); cut(shaft, c)
    c = cyl(0.65, 1.6, x=dx * TW / 2, f=df * TW / 2, z=13.3, verts=14, axis='F'); rot_z(c, -a)
    c.location = (dx * TW / 2, -df * TW / 2, 13.3); cut(shaft, c)
    # windows: blind arches 0.12 deep
    for zc in (4.3, 8.2):
        c = box(0.55, 0.24, 1.1, x=dx * TW / 2, f=df * TW / 2, z=zc)
        rot_z(c, -a); c.location = (dx * TW / 2, -df * TW / 2, zc); cut(shaft, c)
        c = cyl(0.275, 0.24, z=zc + 0.55, verts=10, axis='F'); rot_z(c, -a)
        c.location = (dx * TW / 2, -df * TW / 2, zc + 0.55); cut(shaft, c)
export('pz_tower')

reset()
parts = [box(TW + 0.5, TW + 0.5, 1.2, z=0.6),                 # plinth
         box(TW + 0.7, TW + 0.7, 0.18, z=1.29)]                # plinth cap
for zb in (5.9, 10.2, 11.5):                                    # string courses
    parts.append(box(TW + 0.24, TW + 0.24, 0.26, z=zb))
parts.append(box(TW + 0.5, TW + 0.5, 0.35, z=TH - 0.17))      # eaves cornice
parts.append(box(TW + 0.3, TW + 0.3, 0.2, z=TH - 0.45))
for sx in (-1, 1):                                              # corner quoins up the shaft
    for sf in (-1, 1):
        for k in range(9):
            z = 1.6 + k * 1.15
            parts.append(box(0.34 if k % 2 else 0.5, 0.5 if k % 2 else 0.34, 0.5,
                             x=sx * (TW / 2 - 0.12), f=sf * (TW / 2 - 0.12), z=z))
for k in range(4):                                              # sills and arch rings
    a = k * math.pi / 2
    dx, df = math.sin(a), math.cos(a)
    for zc, w in ((11.35, 1.7), (3.72, 0.85), (7.62, 0.85)):
        s = box(w, 0.3, 0.14, z=zc); rot_z(s, -a); s.location = (dx * (TW / 2 + 0.06), -df * (TW / 2 + 0.06), zc); parts.append(s)
    ring = cyl(0.85, 0.16, verts=16, axis='F'); rot_z(ring, -a); ring.location = (dx * (TW / 2 + 0.05), -df * (TW / 2 + 0.05), 13.3)
    hole = cyl(0.66, 0.4, verts=16, axis='F'); rot_z(hole, -a); hole.location = ring.location; cut(ring, hole)
    lower = box(2.0, 0.6, 1.0, z=12.8); rot_z(lower, -a); lower.location = (ring.location.x, ring.location.y, 12.8); cut(ring, lower)
    parts.append(ring)
export('pz_towertrim')

# ------------------------------------------------------------- fountain ----
# Round basin (r 2.3, 0.75 high, hollow), a pedestal with a lower bowl
# (r 1.15 at 1.35), a column and an upper bowl (r 0.6 at 2.15), a finial.
reset()
basin = cyl(2.3, 0.75, z=0.375, verts=24)
cut(basin, cyl(2.0, 0.8, z=0.55, verts=24))
lip = cyl(2.42, 0.12, z=0.78, verts=24)
cut(lip, cyl(1.95, 0.3, z=0.78, verts=24))
step = cyl(2.6, 0.12, z=0.06, verts=24)
ped = cyl(0.42, 1.0, z=0.8, verts=12, r2=0.3)
bowl = cyl(0.35, 0.3, z=1.2, verts=16, r2=1.15)
cut(bowl, cyl(1.05, 0.2, z=1.42, verts=16))
col = cyl(0.17, 0.6, z=1.6, verts=10)
bowl2 = cyl(0.18, 0.22, z=1.95, verts=14, r2=0.6)
cut(bowl2, cyl(0.52, 0.12, z=2.07, verts=14))
fin = cyl(0.14, 0.45, z=2.3, verts=8, r2=0.02)
export('pz_fountain')

reset()
cyl(2.0, 0.04, z=0.62, verts=24)
cyl(1.05, 0.04, z=1.37, verts=16)
cyl(0.52, 0.03, z=2.06, verts=14)
export('pz_water')

# --------------------------------------------------------------- bridge ----
# Covered wooden bridge, 7 m along x, 3 m wide (f), deck top at 0 (the map
# lays it on the walkway slab at 3.2). Posts every 1.75 m to a roof plate at
# 2.6, a rail at 1.0 with vertical balusters, beams under the deck and a
# curved bracket at each end dropping 2.4 m to the wall. Wood only; the roof
# is a map roof piece.
BL, BW = 7.0, 3.0
reset()
parts = [box(BL, BW, 0.28, z=-0.14)]                          # deck
for sf in (-1, 1):
    parts.append(box(BL, 0.22, 0.3, f=sf * (BW / 2 - 0.05), z=-0.42))   # side beams
    parts.append(box(BL, 0.14, 0.12, f=sf * (BW / 2 - 0.1), z=1.0))    # handrail
    parts.append(box(BL, 0.1, 0.08, f=sf * (BW / 2 - 0.1), z=0.12))    # bottom rail
    parts.append(box(BL + 0.3, 0.22, 0.22, f=sf * (BW / 2 - 0.1), z=2.6))  # roof plate
    for k in range(5):
        x = -BL / 2 + 0.1 + k * (BL - 0.2) / 4
        parts.append(box(0.2, 0.2, 2.6, x=x, f=sf * (BW / 2 - 0.1), z=1.3))  # posts
        if k < 4:                                                       # balusters
            for j in range(1, 6):
                xb = x + j * (BL - 0.2) / 4 / 6
                parts.append(box(0.05, 0.05, 0.85, x=xb, f=sf * (BW / 2 - 0.1), z=0.58))
        # knee braces under the roof plate
        if 0 < k < 4:
            for s in (-1, 1):
                b = box(0.09, 0.09, 0.7, x=x + s * 0.28, f=sf * (BW / 2 - 0.1), z=2.25)
                b.rotation_euler = (0, s * 0.8, 0); bpy.context.view_layer.objects.active = b
                bpy.ops.object.transform_apply(rotation=True)
                parts.append(b)
for k in range(6):                                              # cross beams under the deck
    parts.append(box(0.18, BW, 0.22, x=-BL / 2 + 0.4 + k * (BL - 0.8) / 5, z=-0.4))
for k in range(4):                                              # roof rafters
    parts.append(box(0.12, BW + 0.2, 0.12, x=-BL / 2 + 0.3 + k * (BL - 0.6) / 3, z=2.72))
# curved brackets at both ends: a quarter arc of short segments from the wall up under the deck
for sx in (-1, 1):
    for sf in (-1, 1):
        R, n = 2.2, 7
        for i in range(n):
            a0, a1 = i * (math.pi / 2) / n, (i + 1) * (math.pi / 2) / n
            # arc centred at the deck end, 2.2 down and 2.2 in: from the wall (vertical) to the deck (horizontal)
            p0 = (R - R * math.cos(a0), -R + R * math.sin(a0))
            p1 = (R - R * math.cos(a1), -R + R * math.sin(a1))
            mx, mz = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
            L = math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + 0.05
            seg = box(0.2, 0.2, L, x=0, f=sf * (BW / 2 - 0.15), z=0)
            ang = math.atan2(p1[0] - p0[0], p1[1] - p0[1])
            seg.rotation_euler = (0, ang * -sx, 0)
            seg.location = (sx * (BL / 2 - mx), -sf * (BW / 2 - 0.15), mz - 0.5)
            bpy.context.view_layer.objects.active = seg
            bpy.ops.object.transform_apply(rotation=True)
            parts.append(seg)
export('pz_bridge')

# -------------------------------------------------------------- cypress ----
# A slim flame of foliage, 3.4 m, from stacked eight-sided tufts.
reset()
random.seed(7)
tufts = [cyl(0.12, 0.6, z=0.3, verts=6)]                      # trunk
for i, (z, r) in enumerate([(0.9, 0.62), (1.45, 0.66), (2.0, 0.58), (2.5, 0.46), (2.95, 0.32), (3.3, 0.16)]):
    t = cyl(r, 0.75, z=z, verts=8, r2=r * 0.72)
    t.rotation_euler = (0, 0, i * 0.4); bpy.context.view_layer.objects.active = t
    bpy.ops.object.transform_apply(rotation=True)
    tufts.append(t)
tufts.append(cyl(0.16, 0.45, z=3.6, verts=8, r2=0.0))
export('pz_cypress')

# --------------------------------------------------------------- barrel ----
reset()
b = cyl(0.36, 1.0, z=0.5, verts=14)
mid = cyl(0.42, 0.5, z=0.5, verts=14)
for z in (0.12, 0.88):
    cyl(0.38, 0.06, z=z, verts=14)
cyl(0.43, 0.06, z=0.34, verts=14); cyl(0.43, 0.06, z=0.66, verts=14)
export('pz_barrel')

# ----------------------------------------------------------------- rock ----
# Floating island chunk: a flat, slightly tilted top over a jagged underside.
reset()
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0)
o = bpy.context.object
random.seed(11)
for v in o.data.vertices:
    x, y, z = v.co
    k = 0.75 + random.random() * 0.45
    if z > 0.2:
        v.co = (x * 1.25 * k, y * 1.25 * k, 0.35 + z * 0.15)
    else:
        v.co = (x * k * (0.6 + 0.4 * (z + 1)), y * k * (0.6 + 0.4 * (z + 1)), z * 1.6 * k - 0.2)
o.location = (0, 0, 2.2)
bpy.ops.object.transform_apply(location=True)
export('pz_rock')


# ======================================================= facade details ====
# Wall-mounted: back on the wall plane, sticking out toward f (the game's +Z),
# centred on x = 0, base at z = 0 = the opening's sill (windows) or the floor
# (doors). Each material is its own prop; the map lays them together.
WO, WH = 0.95, 1.35   # window opening

def frame_parts(w, h, t=0.2, out=0.07):
    return [box(w + 2 * t, out, t, f=out / 2, z=h + t / 2),             # lintel
            box(t, out, h, x=-(w / 2 + t / 2), f=out / 2, z=h / 2),     # jambs
            box(t, out, h, x=(w / 2 + t / 2), f=out / 2, z=h / 2)]

reset()   # stone surround, sill on corbels, keystone
frame_parts(WO, WH)
box(WO + 0.6, 0.2, 0.1, f=0.1, z=-0.05)
for x in (-0.38, 0.38): box(0.14, 0.14, 0.16, x=x, f=0.07, z=-0.18)
box(0.24, 0.09, 0.26, f=0.045, z=WH + 0.1)
export('pz_winframe')

reset()   # glass (dark) behind a wooden casement cross
box(WO, 0.02, WH, f=0.01, z=WH / 2)
export('pz_winglass')

reset()   # casement: frame bars and the cross
box(WO, 0.05, 0.06, f=0.03, z=0.03); box(WO, 0.05, 0.06, f=0.03, z=WH - 0.03)
box(0.06, 0.05, WH, x=-WO / 2 + 0.03, f=0.03, z=WH / 2); box(0.06, 0.05, WH, x=WO / 2 - 0.03, f=0.03, z=WH / 2)
box(0.05, 0.05, WH, f=0.03, z=WH / 2); box(WO, 0.05, 0.05, f=0.03, z=WH * 0.62)
export('pz_casement')

reset()   # two shutters folded back against the wall, slatted
for sx in (-1, 1):
    x = sx * (WO / 2 + 0.2 + 0.27)
    box(0.52, 0.035, WH + 0.05, x=x, f=0.04, z=WH / 2)
    for k in range(9):
        box(0.46, 0.03, 0.035, x=x, f=0.07, z=0.12 + k * (WH - 0.2) / 8)
    box(0.52, 0.04, 0.06, x=x, f=0.08, z=0.04); box(0.52, 0.04, 0.06, x=x, f=0.08, z=WH)
export('pz_shutters')

DW, DH = 1.15, 2.45   # door opening, crown height
reset()   # arched stone surround: voussoirs round the head, a step
spring = DH - DW / 2
box(0.26, 0.1, spring, x=-(DW / 2 + 0.13), f=0.05, z=spring / 2)
box(0.26, 0.1, spring, x=(DW / 2 + 0.13), f=0.05, z=spring / 2)
n = 9
for i in range(n):
    a = math.pi * (i + 0.5) / n
    r = DW / 2 + 0.13
    v = box(0.24, 0.1, 0.27, x=-math.cos(a) * r, f=0.05, z=spring + math.sin(a) * r)
    v.rotation_euler = (0, math.pi / 2 - a, 0); bpy.context.view_layer.objects.active = v
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
box(DW + 0.7, 0.35, 0.12, f=0.17, z=0.06)
export('pz_doorframe')

reset()   # the door: an arched slab of planks, iron straps
slab_ = box(DW, 0.06, spring, f=0.03, z=spring / 2)
top = cyl(DW / 2, 0.06, f=0.03, z=spring, verts=16, axis='F')
cut(top, box(DW + 0.1, 0.2, DW / 2 + 0.05, z=spring - DW / 4 - 0.02))
for k in range(5):
    box(0.025, 0.08, DH - 0.1 - (0 if 0 < k < 4 else 0.25), x=-DW / 2 + DW * (k + 0.5) / 5 - DW / 10 + 0.11, f=0.04, z=(DH - 0.1) / 2 - 0.1)
export('pz_door')

reset()   # iron straps, ring and studs (dark)
for z in (0.5, 1.5):
    box(DW * 0.8, 0.08, 0.07, f=0.07, z=z)
r = cyl(0.09, 0.03, x=0.25, f=0.09, z=1.05, verts=10, axis='F'); cut(r, cyl(0.065, 0.1, x=0.25, f=0.09, z=1.05, verts=10, axis='F'))
export('pz_iron')

reset()   # flower box under a window
box(1.15, 0.26, 0.24, f=0.16, z=-0.32)
for x in (-0.4, 0.4): box(0.08, 0.2, 0.14, x=x, f=0.1, z=-0.5)
export('pz_flowerbox')

def blobs(pts, r0, seed, flat=1.0, sub=1):
    random.seed(seed)
    out = []
    for (x, f, z) in pts:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r0 * (0.75 + random.random() * 0.5), location=(x, -f, z))
        o = bpy.context.object; o.scale = (1, flat, 1); bpy.ops.object.transform_apply(scale=True)
        out.append(o)
    return out

reset()   # leaves spilling over the box
random.seed(3)
blobs([(-0.5 + i * 0.1, 0.2 + (i % 3) * 0.05, -0.16 + (i % 2) * 0.06) for i in range(11)], 0.11, 3)
blobs([(-0.45 + i * 0.18, 0.3, -0.33) for i in range(6)], 0.08, 4)
export('pz_leaves')

reset()   # flowers on top
blobs([(-0.46 + i * 0.115, 0.2 + ((i * 7) % 3) * 0.05, -0.04 + ((i * 5) % 3) * 0.04) for i in range(9)], 0.065, 5)
export('pz_flowers')

reset()   # ivy: a mat of leaves at the top, strands hanging, 1.2 wide x 2.6 tall
random.seed(9)
pts = []
for i in range(16): pts.append((-0.6 + random.random() * 1.2, 0.06, -random.random() * 0.4))
for s_ in range(7):
    x = -0.55 + s_ * 0.18 + random.random() * 0.06
    L = 0.8 + random.random() * 1.8
    for k in range(int(L / 0.17)):
        pts.append((x + math.sin(k * 0.9 + s_) * 0.05, 0.05, -0.35 - k * 0.17))
blobs(pts, 0.085, 9, flat=0.45, sub=1)
export('pz_ivy')

reset()   # striped awning over a door: two props, alternate stripes
AW, AP = 2.1, 0.95
for name, which in (('pz_awning_a', 0), ('pz_awning_b', 1)):
    reset()
    n = 8
    for i in range(n):
        if i % 2 != which: continue
        x = -AW / 2 + AW * (i + 0.5) / n
        b = box(AW / n, AP, 0.03, x=x, f=AP / 2 * math.cos(0.42), z=-AP / 2 * math.sin(0.42))
        b.rotation_euler = (-0.42, 0, 0); bpy.context.view_layer.objects.active = b
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        v = box(AW / n, 0.03, 0.22, x=x, f=AP * math.cos(0.42), z=-AP * math.sin(0.42) - 0.11)
    export(name)

print('piazza kit exported to', out)
