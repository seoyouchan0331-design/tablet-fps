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

# the ring: its hole (a circle) and the gap in the art closed into a full ring
RC, RR = (1922, 719), 134
sil = alpha.astype(np.uint8)
ring = np.zeros_like(sil)
cv2.circle(ring, RC, RR + 46, 1, -1)
cv2.circle(ring, RC, RR, 0, -1)
sil = np.maximum(sil, ring)
sil[(np.hypot(*np.meshgrid(np.arange(W) - RC[0], np.arange(H) - RC[1])) < RR)] = 0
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

blade = polys(clean(sil.astype(bool) & left), 2.0, 5000, True)[0]
frame = polys(clean(sil.astype(bool) & ~left), 2.0, 5000, True)[0]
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
data = {
    'scale': S, 'origin': O,
    'blade': [m(p) for p in blade], 'edge': edge,
    'frame': [m(p) for p in frame],
    'wrap': [m(p) for p in wpoly],
    'glow': glow,
    'bolster': [m(p) for p in bolster],
    'hole': hole,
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
