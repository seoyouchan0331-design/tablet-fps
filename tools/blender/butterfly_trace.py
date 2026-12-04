"""
Butterfly knife (balisong): trace the side view (a transparent PNG, the user's
own design) into part outlines in metres, for tools/blender/butterfly.py.
  python3 -I tools/blender/butterfly_trace.py tools/blender/ref/butterfly_side.png <out.json>

Three moving parts, as on a real balisong:
  blade  the blade, the cross guard and the tang (it runs on under the handle heads)
  a      the upper handle: hinged on pin a, the black wrap, a purple inlay, the latch
  b      the lower handle: hinged on pin b, the purple inlay
Each carries material regions (loops in metres): blade -> etch; a/b -> wrap, inlay.
Frame: Blender +Y toward the tip, +Z up (the spine side), origin in the middle
of the grip; the handle axis (pins to the butt) lies along -Y.
"""
import json, sys
import cv2, numpy as np

src, out = sys.argv[1], sys.argv[2]
K = 4  # trace at 4x: smoother outlines from the 512 px art
im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
im = cv2.resize(im, (im.shape[1] * K, im.shape[0] * K), interpolation=cv2.INTER_CUBIC)
H, W = im.shape[:2]
alpha = im[..., 3] > 128
b, g, r = [im[..., i].astype(int) for i in range(3)]
v = (r + g + b) / 3
yy, xx = np.mgrid[0:H, 0:W].astype(float) / K  # art pixels

# read off the art (512 px wide)
PA, PB = np.array([246.0, 88.0]), np.array([238.0, 125.0])  # the two pivot pins
BUTT = np.array([500.0, 30.0])
d = BUTT - (PA + PB) / 2; d /= np.linalg.norm(d)  # handle axis
n = np.array([-d[1], d[0]])  # across it, toward the lower edge (image y down)
if n[1] < 0: n = -n
# the seam between the handles: the art's transparent gap between them (read
# per column), run on between the two heads
SEAM = [(200, 118), (250, 106), (270, 97), (285, 89), (300, 77), (310, 72), (320, 67), (330, 63.5), (340, 60), (360, 54.5),
        (380, 50.5), (400, 46.5), (420, 44.5), (440, 45), (460, 47.5), (480, 48), (490, 44), (515, 40)]
seam_y = np.interp(xx, [p[0] for p in SEAM], [p[1] for p in SEAM])
R_HEAD = 11.5  # the handle heads round their pins

def along(p):
    return (xx - p[0]) * d[0] + (yy - p[1]) * d[1]
def across(p):
    return (xx - p[0]) * n[0] + (yy - p[1]) * n[1]
def disk(p, rr):
    return np.hypot(xx - p[0], yy - p[1]) <= rr

A = alpha & (yy < seam_y) & ((along(PA) >= 0) | disk(PA, R_HEAD))
# the lower guard spike runs out below handle b's head: cut b off along its lower edge there
B = alpha & (yy >= seam_y) & ((along(PB) >= 0) | disk(PB, R_HEAD)) & ~((xx < 300) & (across(PB) > R_HEAD))
blade = alpha & ~A & ~B
# the tang under the heads
tang = (disk(PA, 13) | disk(PB, 13) | ((along(PB) > -4) & (along(PB) < 14) & (across(PA) > -10) & (across(PB) < 10)))
blade = blade | (tang & ~(alpha & ~(A | B | blade)))

def clean(m, k=5):
    m = m.astype(np.uint8)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    return cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, ker), cv2.MORPH_OPEN, ker)

def largest(m):
    nl, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    if nl <= 1: return m.astype(bool)
    return lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))

def filled(m):  # no pinholes: the art's brightest highlights read as gaps
    cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    f = np.zeros(m.shape, np.uint8); cv2.drawContours(f, cs, -1, 1, -1)
    return f.astype(bool)
blade, A, B = [filled(largest(clean(m))) for m in (blade, A, B)]
B &= ~A

# origin: the middle of the grip (both handles)
gy, gx = np.nonzero(A | B)
O = np.array([gx.mean(), gy.mean()]) / K
L = 0.25  # overall length, metres
span = np.dot(np.array([np.nonzero(alpha)[1].max(), 0]) / K, d) - np.dot(np.array([np.nonzero(alpha)[1].min(), 0]) / K, d)
S = L / span  # metres per art pixel

def m(p):  # art px -> Blender (Y toward the tip = -d, Z up = -n... image y down)
    q = np.array(p, float) - O
    return [round(float(-np.dot(q, d)) * S, 5), round(float(-np.dot(q, n)) * S, 5)]

def loops(mask, eps=0.6, min_area=6):
    """Outer loops and their holes (art px eps): [[outer, hole, ...], ...]."""
    cs, hier = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    res = []
    if hier is None: return res
    for i, c in enumerate(cs):
        if hier[0][i][3] != -1 or cv2.contourArea(c) < min_area * K * K: continue
        grp = [c]
        j = hier[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) >= min_area * K * K: grp.append(cs[j])
            j = hier[0][j][0]
        res.append([[m(p / K) for p in cv2.approxPolyDP(cc, eps * K, True)[:, 0, :]] for cc in grp])
    return res

inner = lambda mask, k: cv2.erode(mask.astype(np.uint8), np.ones((k, k), np.uint8)).astype(bool)
bs, gs, rs = [cv2.GaussianBlur(c.astype(np.float32), (0, 0), 2.5) for c in (b, g, r)]
purple = (bs - gs > 9) & (rs - gs > 2) & (bs > 45)
dark = (cv2.GaussianBlur(v.astype(np.float32), (0, 0), 3) < 58) & ~purple
etch = clean(inner(blade, 4 * K) & (cv2.GaussianBlur(v.astype(np.float32), (0, 0), 2) < 96), 9)
# a's leather: the cushion above its lower rail, up to the purple cap
wrapA = clean(inner(A, 3 * K) & (yy < seam_y - 7) & (xx > 282) & (xx < 436) & ~purple, 9)
data = {
    'scale': S, 'origin': O.tolist(),
    'pins': {'a': m(PA), 'b': m(PB)},
    'pin_r': 4.2 * S, 'head_r': R_HEAD * S,
    'blade': {'body': loops(blade), 'etch': loops(etch & blade, 0.6, 14)},
    'a': {'body': loops(A), 'wrap': loops(wrapA, 0.8, 20), 'inlay': loops(clean(inner(A, 2 * K) & purple, 11), 0.6, 20)},
    'b': {'body': loops(B), 'wrap': loops(clean(inner(B, 2 * K) & dark, 17), 0.8, 45), 'inlay': loops(clean(inner(B, 2 * K) & purple, 11), 0.6, 20)},
}
json.dump(data, open(out, 'w'))
print('mm/px', round(S * 1000, 3), 'pins', data['pins'],
      {k: {kk: len(vv) for kk, vv in data[k].items()} for k in ('blade', 'a', 'b')})
vis = np.full((H, W, 3), 255, np.uint8)
vis[blade] = (170, 170, 170); vis[A] = (80, 160, 80); vis[B] = (160, 90, 60)
vis[(etch > 0) & blade] = (90, 90, 90)
vis[inner(B, 2 * K) & dark] = (30, 30, 30); vis[wrapA > 0] = (10, 10, 10)
vis[inner(A | B, 2 * K) & purple] = (200, 60, 150)
for p in (PA, PB): cv2.circle(vis, tuple(int(c * K) for c in p), int(4.2 * K), (0, 0, 255), -1)
cv2.imwrite(out.replace('.json', '.png'), cv2.resize(vis, (W // 2, H // 2)))
