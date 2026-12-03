"""
Karambit: trace the side view (a transparent PNG) into part outlines in
metres, for tools/blender/karambit.py.
  python3 -I tools/blender/karambit_trace.py tools/blender/ref/karambit_side.png <out.json>

Parts: blade (left of the guard line), frame (the handle, the ring closed),
wrap (the dark cord grip), glow (the cyan inlays, each tagged blade/frame),
bolster (the dark wedge at the guard), hole (the ring's hole).
Blender frame: +Y toward the tip (the image's left), +Z up, origin in the
middle of the grip; 24 mm across the ring's hole sets the scale.
"""
import json, sys
import cv2, numpy as np

src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
im = cv2.resize(im, (2170, 966), interpolation=cv2.INTER_CUBIC)  # the stored reference is half size
H, W = im.shape[:2]
alpha = im[..., 3] > 128
b, g, r = [im[..., i].astype(int) for i in range(3)]
v = (r + g + b) / 3

# the ring: an open claw, as drawn; its hole sets the scale (24 mm across)
RC, RR = (1922, 719), 134
sil = alpha.astype(np.uint8)
S = 0.024 / (2 * RR)  # metres per pixel

# guard line: left of it is the blade
def blade_side(x, y):
    # through (760, 60) and (1010, 430)
    return x < 760 + (y - 60) * (250 / 370)
yy, xx = np.mgrid[0:H, 0:W]
left = blade_side(xx, yy)
cyan = alpha & (g > 140) & (b > 140) & (r < 140) & (g - r > 50)
vb = cv2.GaussianBlur(v.astype(np.float32), (0, 0), 6)
dark = alpha & ~cyan & (vb < 62) & ~left & (xx > 1040) & (xx < 1760) & (yy > 150) & (yy < 640)

def clean(m, k=9):
    m = m.astype(np.uint8)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    return cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, ker), cv2.MORPH_OPEN, ker)

def polys(mask, eps=2.5, min_area=200, largest=False):
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cs = [c for c in cs if cv2.contourArea(c) >= min_area]
    if largest: cs = sorted(cs, key=cv2.contourArea)[-1:]
    return [cv2.approxPolyDP(c, eps, True)[:, 0, :] for c in cs]

wrap = clean(dark, 25)
wrap = cv2.erode(wrap, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
wpoly = polys(wrap, 4, 5000, True)[0]
M = cv2.moments(wpoly.astype(np.int32))
O = (M['m10'] / M['m00'], M['m01'] / M['m00'])  # the palm: the grip's centre

def m(p):  # pixel -> Blender (Y toward the tip, Z up)
    return [round(-(float(p[0]) - O[0]) * S, 5), round(-(float(p[1]) - O[1]) * S, 5)]

blade = polys(clean(sil.astype(bool) & left, 3), 1.2, 5000, True)[0]  # a small kernel keeps the hooks' needle tips
frame = polys(clean(sil.astype(bool) & ~left, 3), 1.2, 5000, True)[0]
fmask = np.zeros((H, W), np.uint8)
cv2.fillPoly(fmask, [frame.astype(np.int32)], 1)
# the sharpened edge: blade outline points whose outward normal faces the
# hollow of the curve (its inside, below the arc)
C = np.array([1000.0, 1050.0])
n = len(blade)
edge = []
for i in range(n):
    p0, p1, p2 = blade[i - 1], blade[i], blade[(i + 1) % n]
    t = (p2 - p0).astype(float); t /= np.linalg.norm(t) + 1e-9
    nrm = np.array([t[1], -t[0]])  # outward for a counter-clockwise contour in image space? checked below
    if cv2.pointPolygonTest(blade.astype(np.int32), tuple(map(float, p1 + nrm * 6)), False) > 0: nrm = -nrm
    d = C - p1; d /= np.linalg.norm(d)
    edge.append(bool(np.dot(nrm, d) > 0.35))
glow = []
for pg in polys(clean(cyan, 3), 1.5, 60):
    cx, cy = pg.mean(axis=0)
    glow.append({'on': 'blade' if blade_side(cx, cy) else 'frame', 'pts': [m(p) for p in pg]})
# the bolster: a band across the guard line, cut to the silhouette
gd = ((xx - 760) * 370 - (yy - 60) * 250) / np.hypot(370, 250)
bolster = polys(clean(sil.astype(bool) & (np.abs(gd) < 26)), 2.0, 2000, True)[0]
hole = [m((RC[0] + RR * np.cos(a), RC[1] + RR * np.sin(a))) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]
def chamfered(mask, c, top):
    """A slab over `mask` with crisp 45° chamfers c wide up to a flat top at
    half-thickness `top` (metres): points on the outline (top - c), on the
    flat top's outline (top), and on the ridge where the part is thinner than
    2c (top - c + its half width), joined by Delaunay triangles inside the
    mask. -> {'pts': [[y, z, h]], 'tris': [[i, j, k]], 'loops': [[i...]]} (Blender frame)"""
    m8 = mask.astype(np.uint8)
    dt = cv2.distanceTransform(m8, cv2.DIST_L2, 5) * S
    pts, hs, loops = [], [], []
    cs, _ = cv2.findContours(m8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for cc in cs:
        if cv2.contourArea(cc) < 500: continue
        ap = cv2.approxPolyDP(cc, 1.2, True)[:, 0, :]
        loops.append(list(range(len(pts), len(pts) + len(ap))))
        pts += [tuple(map(float, p)) for p in ap]; hs += [top - c] * len(ap)
    inner = (dt >= c).astype(np.uint8)
    cs, _ = cv2.findContours(inner, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    for cc in cs:
        if len(cc) < 8: continue
        ap = cv2.approxPolyDP(cc, 1.5, True)[:, 0, :]
        pts += [tuple(map(float, p)) for p in ap]; hs += [top] * len(ap)
    # the ridge of the thin parts: local maxima of the distance, under c
    ridge = (dt == cv2.dilate(dt, np.ones((5, 5), np.uint8))) & (dt > 0.0003) & (dt < c * 0.98)
    ry, rx = np.nonzero(ridge)
    seen = set()
    for x, y in zip(rx, ry):
        k = (x // 7, y // 7)
        if k in seen: continue
        seen.add(k)
        pts.append((float(x), float(y))); hs.append(top - c + float(dt[y, x]))
    P = np.array(pts, np.float32).astype(float)
    sub = cv2.Subdiv2D((-2, -2, W + 4, H + 4))
    index = {}
    for i, p in enumerate(P):
        key = (round(float(p[0]), 2), round(float(p[1]), 2))
        if key in index: continue
        index[key] = i
        sub.insert((float(p[0]), float(p[1])))
    soft = cv2.dilate(m8, np.ones((3, 3), np.uint8)).astype(bool)
    tris = []
    for t in sub.getTriangleList():
        t = [float(v) for v in t]
        k = [index.get((round(t[2 * j], 2), round(t[2 * j + 1], 2))) for j in range(3)]
        if None in k: continue
        a, b, c_ = P[k]
        if all(soft[int(round(q[1])), int(round(q[0]))] for q in ((a + b + c_) / 3, (a + b) / 2, (b + c_) / 2, (a + c_) / 2)):
            tris.append(k)
    return {'pts': [m(p) + [round(h, 5)] for p, h in zip(P, hs)], 'tris': tris, 'loops': loops}

# hand-placed shapes, read off the art on a 50 px grid (pixels)
HAND = {
    # the guard: a dark arrowhead over the blade's root, with a triangular window,
    # and the bolster plate below it that sweeps down to the small hook
    'guard_top': [(748, 212), (840, 130), (905, 80), (945, 100), (962, 132), (930, 170), (905, 200)],
    'window': [(812, 188), (880, 138), (872, 186)],
    'guard_body': [(748, 212), (905, 200), (960, 262), (1008, 330), (1035, 396), (1000, 382), (950, 352), (880, 292), (800, 248)],
    # the leather panel (the dark frame round it reads too close to it to segment)
    'wrap': [(1088, 300), (1110, 235), (1160, 180), (1250, 150), (1350, 134), (1450, 140), (1530, 172), (1588, 222), (1614, 300),
             (1615, 400), (1598, 470), (1572, 522), (1500, 470), (1430, 410), (1370, 388), (1300, 362), (1220, 352), (1150, 350), (1100, 358)],
    # the raised silver plate on top of the handle, behind the guard
    'plate': [(900, 200), (1000, 140), (1080, 106), (1200, 94), (1350, 86), (1352, 108), (1200, 134), (1150, 158), (1100, 202), (1090, 232), (1000, 216)],
}
# the leather's cords: centre lines, crossed over the cushion
STRAPS = [
    [(1160, 170), (1215, 225), (1255, 290), (1290, 365)],
    [(1190, 335), (1250, 285), (1310, 235), (1420, 150)],
    [(1340, 140), (1395, 200), (1430, 270), (1462, 390)],
    [(1440, 300), (1530, 282), (1612, 272)],
]
data = {
    'scale': S, 'origin': O,
    'blade': [m(p) for p in blade], 'edge': edge,
    'frame': [m(p) for p in frame],
    'wrap': [m(p) for p in wpoly],
    'glow': glow,
    'bolster': [m(p) for p in bolster],
    'hole': hole,
    'ring': {'c': m(RC), 'r': RR * S},
    **{k: [m(p) for p in v] for k, v in HAND.items()},
    'straps': [[m(p) for p in st] for st in STRAPS],
    'grip_mesh': chamfered(fmask, 0.0026, 0.0085),
}
json.dump(data, open(out, 'w'))
print('blade', len(blade), 'edge pts', sum(edge), 'frame', len(frame), 'wrap', len(wpoly), 'glow', len(glow), 'scale mm/px', round(S * 1000, 4),
      'length m', round((max(p[0] for p in alpha.nonzero()[1:]) if False else W) * S, 3))
# a check picture
vis = np.zeros((H, W, 3), np.uint8)
cv2.fillPoly(vis, [frame.astype(np.int32)], (90, 90, 90))
cv2.fillPoly(vis, [blade.astype(np.int32)], (170, 170, 170))
cv2.fillPoly(vis, [wpoly.astype(np.int32)], (40, 40, 40))
cv2.circle(vis, RC, RR, (0, 0, 0), -1)
for pg in polys(clean(cyan, 3), 1.5, 60): cv2.fillPoly(vis, [pg.astype(np.int32)], (255, 240, 60))
for i, p in enumerate(blade):
    if edge[i]: cv2.circle(vis, tuple(int(c) for c in p), 5, (0, 0, 255), -1)
cv2.circle(vis, (int(O[0]), int(O[1])), 8, (0, 255, 0), -1)
cv2.imwrite(out.replace('.json', '.png'), cv2.resize(vis, (W // 2, H // 2)))
