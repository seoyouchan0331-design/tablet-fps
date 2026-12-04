"""
Butterfly knife (balisong): trace the side view (a transparent PNG) into part
outlines in metres, for tools/blender/butterfly.py.
  python3 -I tools/blender/butterfly_trace.py tools/blender/ref/butterfly_side.png <out.json>

Three moving parts, as on a real balisong:
  blade  a clip-point blade with thumb serrations, a hole, the tang and the kicker
  a      the upper handle, hinged on pin a: skeletonised (two holes), a milled slot
  b      the lower handle, hinged on pin b: the same
Each carries material regions (loops in metres): blade -> edge (the dark
grind); a/b -> slot.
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
v = im[..., :3].astype(np.float32).mean(axis=2)
vs = cv2.GaussianBlur(v, (0, 0), 1.5 * K)
yy, xx = np.mgrid[0:H, 0:W].astype(float) / K  # art pixels

# read off the art (512 px wide)
PA, PB = np.array([262.0, 88.0]), np.array([258.0, 128.0])  # the two pivot pins
BUTT = np.array([505.0, 30.0])
BLADE_HOLE, BLADE_HOLE_R = (222.0, 118.0), 5.5  # drawn dark, not see-through
d = BUTT - (PA + PB) / 2; d /= np.linalg.norm(d)  # handle axis
n = np.array([-d[1], d[0]])
if n[1] < 0: n = -n  # across it, toward the lower edge (image y down)
# the gap between the handles (read per column), run on between the heads
SEAM = [(230, 112), (262, 108), (280, 99), (295, 92), (310, 86), (340, 74), (355, 67), (370, 61), (385, 55), (400, 50),
        (415, 45), (430, 41), (445, 38), (460, 35), (475, 34), (520, 30)]
seam_y = np.interp(xx, [p[0] for p in SEAM], [p[1] for p in SEAM])
R_HEAD = 12.0  # the handle heads round their pins

def along(p):
    return (xx - p[0]) * d[0] + (yy - p[1]) * d[1]
def across(p):
    return (xx - p[0]) * n[0] + (yy - p[1]) * n[1]
def disk(p, rr):
    return np.hypot(xx - p[0], yy - p[1]) <= rr

A = alpha & (yy < seam_y) & ((along(PA) >= 0) | disk(PA, R_HEAD))
# the kicker hangs below handle b's head: b ends along its lower edge there
B = alpha & (yy >= seam_y) & ((along(PB) >= 0) | disk(PB, R_HEAD)) & ~((xx < 300) & (across(PB) > R_HEAD))
blade = alpha & ~A & ~B
# the tang runs on under the heads, round both pins
tang = disk(PA, 13) | disk(PB, 13) | ((along(PB) > -6) & (along(PB) < 10) & (across(PA) > -10) & (across(PB) < 10))
blade = (blade | tang) & ~disk(BLADE_HOLE, BLADE_HOLE_R)

def clean(m, k=5):
    m = m.astype(np.uint8)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    return cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, ker), cv2.MORPH_OPEN, ker).astype(bool)

def largest(m):
    nl, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    if nl <= 1: return m.astype(bool)
    return lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))

blade, A, B = [largest(clean(m)) for m in (blade, A, B)]
B &= ~A

# origin: the middle of the grip (both handles)
gy, gx = np.nonzero(A | B)
O = np.array([gx.mean(), gy.mean()]) / K
L = 0.25  # overall length, metres
ay, ax = np.nonzero(alpha)
proj = (ax / K) * d[0] + (ay / K) * d[1]
S = L / (proj.max() - proj.min())  # metres per art pixel

def m(p):  # art px -> Blender (Y toward the tip, Z up)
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
# the blade's dark grind: its lower half, along the cutting edge
edge = clean(blade & (vs < 105) & (xx < 250) & (yy > 140), 9)
# the handles' milled slots: the long dark grooves
# (a long rounded groove down the middle of each, between the holes)
slotA = clean(inner(A, int(4.5 * K)) & (along(PA) > 102) & (along(PA) < 214), 4 * K + 1)
slotB = clean(inner(B, int(4.5 * K)) & (along(PB) > 102) & (along(PB) < 214), 4 * K + 1)
data = {
    'scale': S, 'origin': O.tolist(),
    'pins': {'a': m(PA), 'b': m(PB)},
    'pin_r': 6.5 * S, 'head_r': R_HEAD * S,
    'blade': {'body': loops(blade), 'edge': loops(edge, 0.8, 30)},
    'a': {'body': loops(A), 'slot': loops(slotA, 0.8, 30)},
    'b': {'body': loops(B), 'slot': loops(slotB, 0.8, 30)},
}
json.dump(data, open(out, 'w'))
print('mm/px', round(S * 1000, 3), 'pins', data['pins'],
      {k: {kk: [len(g) for g in vv] for kk, vv in data[k].items()} for k in ('blade', 'a', 'b')})
vis = np.full((H, W, 3), 255, np.uint8)
vis[blade] = (190, 190, 190); vis[A] = (80, 160, 80); vis[B] = (160, 90, 60)
vis[edge] = (90, 90, 90); vis[slotA | slotB] = (30, 30, 30)
for p in (PA, PB): cv2.circle(vis, tuple(int(c * K) for c in p), int(6.5 * K), (0, 0, 255), -1)
cv2.imwrite(out.replace('.json', '.png'), cv2.resize(vis, (W // 2, H // 2)))
