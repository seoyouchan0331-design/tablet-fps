"""
Check a skin model against its model sheet: an orthographic side render at exactly the sheet's scale and place
(the trace's map), laid over the sheet.
  blender -b -P tools/blender/sheet_overlay.py -- <out_dir> rifle@hellfire tools/blender/ref/hellfire_rifle.json \
      tools/blender/ref/hellfire_rifle_sheet.jpg x0,y0,x1,y1 [nodes.json]
Writes <out_dir>/<key>_ortho.png (the render, flat colours on transparent) and <key>_overlay.png:
  left: sheet at 50% over the render; right: the render's edges (cyan) on the sheet.
Moving parts are put in their node frames (magSeat, triggerPivot ...) from tools/guns/rig.json and the
skin's nodes, as the game does.
"""
import bpy, sys, os, json, math
from mathutils import Euler, Vector

a = sys.argv[sys.argv.index('--') + 1:]
out, key, mapf, sheet, box = a[0], a[1], a[2], a[3], [int(v) for v in a[4].split(',')]
gun = key.split('@')[0]
M = json.load(open(mapf))['map']
HERE = os.path.dirname(os.path.abspath(__file__))
nodes = dict(json.load(open(os.path.join(HERE, '..', 'guns', 'rig.json')))[gun]['nodes'])
nf = os.path.join(out, f'{key}_nodes.json')
if os.path.exists(nf):
    nodes.update(json.load(open(nf)))

(x0p, z0), (x1p, z1) = M['xmap'][0], M['xmap'][-1]
ppm = M['ppm']
def px2game(px, py):
    return z0 + (px - x0p) * (z1 - z0) / (x1p - x0p), 0.075 + (M['bore'] - py) / ppm

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(out, f'{key}.glb'))
FRAME = {'magazine': 'magSeat', 'trigger': 'triggerPivot', 'bolt': 'boltRest', 'charging': 'chargeRest',
         'selector': 'selectorPivot', 'pump': 'pumpRest', 'boltHandle': 'boltHandlePivot'}
COL = {'lp_body': (0.05, 0.05, 0.06), 'lp_dark': (0.12, 0.12, 0.14), 'lp_grip': (0.2, 0.17, 0.15),
       'lp_metal': (0.55, 0.57, 0.6), 'lp_glow': (1.0, 0.35, 0.0)}
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    base = o.name.split('.')[0]
    if base in FRAME and FRAME[base] in nodes:
        n = nodes[FRAME[base]]
        pos, rot = (n['pos'], n.get('rot', [0, 0, 0])) if isinstance(n, dict) else (n, [0, 0, 0])
        # game frame -> blender: the glTF importer already turned the mesh to blender axes (x, -z, y)
        o.location = Vector((pos[0], -pos[2], pos[1]))
        o.rotation_mode = 'XYZ'
        o.rotation_euler = Euler((rot[0], -rot[2], rot[1]), 'XYZ')
    for s in o.material_slots:
        m = s.material
        if not m:
            continue
        nm = m.name.split('.')[0]
        c = COL.get(nm, (0.85, 0.87, 0.9) if nm.startswith('lp_accent') else (0.5, 0.5, 0.5))
        m.diffuse_color = (*c, 1)

sc = bpy.context.scene
W, H = box[2] - box[0], box[3] - box[1]
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'MATERIAL'
sc.render.film_transparent = True
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
cam.data.type = 'ORTHO'
cam.data.ortho_scale = max(W, H) / ppm
zc, yc = px2game((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
# the sheet shows the left side, muzzle to the left: look from -x along +x (screen right = game +z)
cam.location = (-1.0, -zc, yc)
cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
sc.camera = cam
ortho = os.path.join(out, f'{key}_ortho.png')
sc.render.filepath = ortho
bpy.ops.render.render(write_still=True)

import subprocess
subprocess.run([sys.executable if False else 'python3', '-I', '-c', f'''
import cv2, numpy as np
sh = cv2.imread({sheet!r})[{box[1]}:{box[3]}, {box[0]}:{box[2]}].astype(np.float32)
r = cv2.imread({ortho!r}, cv2.IMREAD_UNCHANGED).astype(np.float32)
al = r[..., 3:] / 255
rgb = r[..., :3] * al + sh * (1 - al)
left = 0.5 * sh + 0.5 * rgb
e = cv2.Canny((al[..., 0] * 255).astype(np.uint8), 50, 150) | cv2.Canny(r[..., :3].astype(np.uint8), 60, 160) * (al[..., 0] > 0.5)
right = sh.copy(); right[e > 0] = (255, 255, 0)
cv2.imwrite({os.path.join(out, key + "_overlay.png")!r}, np.vstack([left, right]).astype(np.uint8))
'''], check=True)
print('[overlay]', os.path.join(out, f'{key}_overlay.png'))
