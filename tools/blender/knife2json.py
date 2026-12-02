"""
knife.glb -> src/weapons/models/knife.json: per material part (node name),
flat positions (0.1 mm) and triangle indices. The game builds flat-shaded
meshes from these; no .glb is fetched at run time.
  python3 tools/blender/knife2json.py <knife.glb> src/weapons/models/knife.json
"""
import json, struct, sys

d = open(sys.argv[1], 'rb').read()
jl = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20 + jl])
bin_ = d[20 + jl + 8:]

def acc(i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    comps = {'SCALAR': 1, 'VEC3': 3}[a['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I'}[a['componentType']]
    stride = bv.get('byteStride', comps * struct.calcsize(fmt))
    out = []
    for k in range(a['count']):
        out.extend(struct.unpack_from('<' + fmt * comps, bin_, off + k * stride))
    return out

parts = {}
for node in j['nodes']:
    if 'mesh' not in node: continue
    t = node.get('translation', [0, 0, 0])
    pos, idx = parts.setdefault(node['name'], ([], []))
    for prim in j['meshes'][node['mesh']]['primitives']:
        p = acc(prim['attributes']['POSITION']); base = len(pos) // 3
        for k in range(0, len(p), 3):
            pos += [round(p[k] + t[0], 4), round(p[k + 1] + t[1], 4), round(p[k + 2] + t[2], 4)]
        idx += [base + i for i in acc(prim['indices'])]
out = {k: {'positions': p, 'indices': i} for k, (p, i) in parts.items()}
for k, v in out.items():
    ps = v['positions']
    print(k, len(ps) // 3, 'verts', len(v['indices']) // 3, 'tris', 'z', min(ps[2::3]), max(ps[2::3]))
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'))
