"""
<out_dir>/<gun>.glb + <gun>_shade.png -> src/weapons/models/guns.json (merged: other guns already there are kept).
  python3 tools/blender/guns2json.py <out_dir> src/weapons/models/guns.json [gun ...]
A skin's own model ('rifle@gilded') goes to its own file beside it, skins/rifle-gilded.json:
the game downloads it only when the player wears that skin (weapons/skinpacks.js).

Per gun: { shade: <png data url>, parts: { <part>: { <material>: { p, n, u, s, i } } }, nodes?: {...} }
  nodes: rig nodes a skin model moves (its own proportions: muzzle, pump...), over the gun's own
  p  Int16  x3  position, metres * 20000
  n  Int8   x3  normal * 127
  u  Int16  x2  pattern uv (1 = 10 cm), * 1000
  s  Uint16 x2  shade-atlas uv * 65535
  e  Uint8       1 on lit chamfer faces (255)
  i  Uint16|Uint32 triangle indices ('I' says which)
all base64, little endian.
"""
import base64, io, json, os, struct, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
guns = sys.argv[3:] or [f[:-4] for f in os.listdir(src) if f.endswith('.glb')]
out = json.load(open(dst)) if os.path.exists(dst) else {}

def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).astype(a.dtype.newbyteorder('<')).tobytes()).decode()

for gun in guns:
    d = open(os.path.join(src, f'{gun}.glb'), 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    bin_ = d[20 + jl + 8:]

    def acc(i):
        a = j['accessors'][i]
        bv = j['bufferViews'][a['bufferView']]
        dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(bin_, dt, a['count'] * n, off).reshape(a['count'], n) if n > 1 else np.frombuffer(bin_, dt, a['count'], off)

    mats = [m['name'] for m in j.get('materials', [])]
    parts = {}
    tris = 0
    for node in j['nodes']:
        if 'mesh' not in node:
            continue
        part = parts.setdefault(node['name'], {})
        for prim in j['meshes'][node['mesh']]['primitives']:
            at = prim['attributes']
            P = acc(at['POSITION']); N = acc(at['NORMAL'])
            U = acc(at['TEXCOORD_0']); S = acc(at['TEXCOORD_1'])
            I = acc(prim['indices']).astype(np.uint32)
            E = acc(at['COLOR_0'])[:, 0] if 'COLOR_0' in at else np.zeros(len(P))
            if E.dtype != np.float32:
                E = E / (65535.0 if E.dtype == np.uint16 else 255.0)
            tris += len(I) // 3
            big = P.shape[0] > 65535
            part[mats[prim['material']]] = {
                'p': b64(np.round(P * 20000).astype(np.int16)),
                'n': b64(np.round(np.clip(N, -1, 1) * 127).astype(np.int8)),
                'u': b64(np.round(np.clip(U, -32, 32) * 1000).astype(np.int16)),
                's': b64(np.round(np.clip(S, 0, 1) * 65535).astype(np.uint16)),
                'e': b64(np.round(np.clip(E, 0, 1) * 255).astype(np.uint8)),
                'i': b64(I.astype(np.uint32 if big else np.uint16)),
                'I': 4 if big else 2,
            }
    im = Image.open(os.path.join(src, f'{gun}_shade.png')).convert('RGB').getchannel('R')
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=True)
    entry = {'shade': 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode(), 'parts': parts}
    nf = os.path.join(src, f'{gun}_nodes.json')
    if os.path.exists(nf):
        entry['nodes'] = json.load(open(nf))   # rig nodes this model moves (guns.py NODES)
    if '@' in gun:
        os.makedirs(os.path.join(os.path.dirname(dst), 'skins'), exist_ok=True)
        own = os.path.join(os.path.dirname(dst), 'skins', gun.replace('@', '-') + '.json')
        json.dump({gun: entry}, open(own, 'w'), separators=(',', ':'))
        out.pop(gun, None)
    else:
        out[gun] = entry
    print(gun, tris, 'tris', {k: list(v) for k, v in parts.items()}, f'png {len(buf.getvalue()) // 1024} KB')

json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(dst, os.path.getsize(dst) // 1024, 'KB')
