"""
The karambit's leather grip: a soft, domed cushion over the panel outline
(karambit_trace.py's `wrap`), set into the 1.2 mm pocket karambit.py cuts in
the frame. Added to the model json as the part `dark` (drawn smooth-shaded).
  python3 -I tools/blender/karambit_leather.py <trace.json> src/weapons/models/karambit.json

A height field: the thickness rises from the pocket floor at the outline to
2.4 mm above it, easing in over 4.5 mm (a padded, rounded edge).
"""
import json, sys
import cv2, numpy as np

T = json.load(open(sys.argv[1]))
out = sys.argv[2]
model = json.load(open(out))
HF = 0.0085
FLOOR = HF - 0.0012          # the pocket's floor (karambit.py)
RISE, EASE = 0.0024, 0.0045  # the dome: how high, over how far in
R = 0.00012                  # metres per raster pixel

# the outline in the game frame: (z, y) = (-blender y, blender z)
poly = np.array([[-p[0], p[1]] for p in T['wrap']])
lo = poly.min(0) - 0.002
size = ((poly.max(0) + 0.002 - lo) / R).astype(int) + 1
pix = ((poly - lo) / R).round().astype(np.int32)
mask = np.zeros((size[1], size[0]), np.uint8)
cv2.fillPoly(mask, [pix], 1)
dist = cv2.distanceTransform(mask, cv2.DIST_L2, 5) * R
Hh, Ww = mask.shape

# points: the outline, resampled evenly, and a staggered grid inside
seg = np.linalg.norm(np.diff(np.vstack([pix, pix[:1]]).astype(float), axis=0), axis=1)
acc = np.concatenate([[0], np.cumsum(seg)])
closed = np.vstack([pix, pix[:1]]).astype(float)
STEP = 12  # px (1.4 mm)
tt = np.linspace(0, acc[-1], max(8, int(acc[-1] / (STEP * 0.6))), endpoint=False)
pts = list(zip(np.interp(tt, acc, closed[:, 0]), np.interp(tt, acc, closed[:, 1])))
gy, gx = np.mgrid[STEP // 2:Hh:STEP, STEP // 2:Ww:STEP]
gx = np.clip(gx + (gy // STEP) % 2 * (STEP // 2), 0, Ww - 1)
keep = dist[gy, gx] > STEP * R * 0.6
pts += list(zip(gx[keep].tolist(), gy[keep].tolist()))
P = np.array(pts, np.float32).astype(float)
sub = cv2.Subdiv2D((-2, -2, Ww + 4, Hh + 4))
index = {}
for i, p in enumerate(P):
    index[(round(p[0], 2), round(p[1], 2))] = i
    sub.insert((float(p[0]), float(p[1])))
soft = cv2.dilate(mask, np.ones((3, 3), np.uint8)).astype(bool)
tris = []
for t in sub.getTriangleList():
    t = [float(x) for x in t]
    k = [index.get((round(t[2 * j], 2), round(t[2 * j + 1], 2))) for j in range(3)]
    if None in k: continue
    a, b, c = P[k]
    if all(soft[int(round(q[1])), int(round(q[0]))] for q in ((a + b + c) / 3, (a + b) / 2, (b + c) / 2, (a + c) / 2)):
        tris.append(k)
d = dist[np.clip(P[:, 1].round().astype(int), 0, Hh - 1), np.clip(P[:, 0].round().astype(int), 0, Ww - 1)]
u = np.clip(d / EASE, 0, 1)
h = FLOOR + RISE * (1 - (1 - u) ** 2)

pos, idx = [], []
zy = P * R + lo
for side in (1, -1):
    base = len(pos) // 3
    for (z, y), hh in zip(zy, h):
        pos += [round(float(side * hh), 4), round(float(y), 4), round(float(z), 4)]
    for k in tris:
        A, B, C = (np.array(pos[3 * (base + j):3 * (base + j) + 3]) for j in k)
        n = np.cross(B - A, C - A)
        if n[0] * side < 0: k = [k[0], k[2], k[1]]
        idx += [base + j for j in k]
model['dark'] = {'positions': pos, 'indices': idx}
json.dump(model, open(out, 'w'), separators=(',', ':'))
print('leather', len(pos) // 3, 'verts', len(idx) // 3, 'tris')
