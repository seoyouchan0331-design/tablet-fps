"""
butterfly.glb -> src/weapons/models/butterfly.json: the three moving parts,
each {material: {positions, indices}}, plus the two pivot pins (game frame:
x thickness, y up, -z toward the tip).
  python3 tools/blender/butterfly2json.py <butterfly.glb> <trace.json> src/weapons/models/butterfly.json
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

out = {'blade': {}, 'a': {}, 'b': {}}
for node in j['nodes']:
    if 'mesh' not in node: continue
    part, mat = node['name'].split('.')
    t = node.get('translation', [0, 0, 0])
    e = out[part].setdefault(mat, {'positions': [], 'indices': []})
    for prim in j['meshes'][node['mesh']]['primitives']:
        p = acc(prim['attributes']['POSITION']); base = len(e['positions']) // 3
        for k in range(0, len(p), 3):
            e['positions'] += [round(p[k] + t[0], 4), round(p[k + 1] + t[1], 4), round(p[k + 2] + t[2], 4)]
        e['indices'] += [base + i for i in acc(prim['indices'])]
T = json.load(open(sys.argv[2]))
out['pins'] = {k: [0, round(z, 4), round(-y, 4)] for k, (y, z) in T['pins'].items()}
for part in ('blade', 'a', 'b'):
    print(part, {k: len(v['indices']) // 3 for k, v in out[part].items()})
print('pins', out['pins'])
json.dump(out, open(sys.argv[3], 'w'), separators=(',', ':'))
