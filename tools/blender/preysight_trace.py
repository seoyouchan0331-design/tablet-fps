"""
PREYSIGHT sniper: trace the concept's side view (tools/blender/ref/preysight_side.png, flat grey
backdrop) into sculpt-ready pieces for sniper_preysight() in guns.py.
  python3 -I tools/blender/preysight_trace.py tools/blender/ref/preysight_side.png tools/blender/ref/preysight.json

Not one extruded slab: every piece is a "chamfer pillow" - its side outline is exact, its half-width
grows from a thin rim along a 45-degree chamfer to a flat face, capped per zone (scope, muzzle,
barrel, forend, grip, stock) with widths measured off the turntable's end-on frame. Thin parts (spikes,
blades) stay thin by themselves: the chamfer never reaches the cap. Bone plates and glow seams ride on
the black core's surface (their half-width = core + their own), so they read as plates laid on a body.

Output per piece: v [[z, y, h]...] (game metres, h = half-width), t triangles, loops (outline and
holes, vertex indices in order), mat. The builder mirrors each piece to both sides and closes the rim.
"""
import json, sys
import cv2, numpy as np
from scipy.spatial import Delaunay

src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src)
f = im.astype(np.float32)
V = f.mean(2); Bc, Gc, Rc = f[..., 0], f[..., 1], f[..., 2]

# ---------------------------------------------------------------- masks --
Gr = np.hypot(cv2.Sobel(V, cv2.CV_32F, 1, 0), cv2.Sobel(V, cv2.CV_32F, 0, 1))
bgc = ((np.abs(V - 185) < 14) & (Gr < 40) & (np.abs(Rc - Gc) < 12)).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(bgc)
border = set(np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])) - {0}
ok = [i for i in range(1, n) if i in border or (st[i, 4] > 1500 and V[lab == i].std() < 5)]   # backdrop + see-through holes
obj = (~np.isin(lab, ok)).astype(np.uint8)
obj = cv2.morphologyEx(obj, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
obj = (cv2.GaussianBlur(obj.astype(np.float32), (0, 0), 2) > 0.5).astype(np.uint8)
red = (((Rc - np.maximum(Gc, Bc)) > 45) & (Rc > 110)).astype(np.uint8)
red = cv2.morphologyEx(red, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) & obj
bone = ((V >= 95) & (red == 0) & (obj > 0)).astype(np.uint8)
# hysteresis: keep only grey areas that reach real bone-white somewhere (grey highlights on black metal never do)
nb_, lb_ = cv2.connectedComponents(bone)
lit = np.unique(lb_[(V >= 165) & (bone > 0)])
bone = np.isin(lb_, lit[lit > 0]).astype(np.uint8)
bone = cv2.morphologyEx(bone, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
bone = cv2.morphologyEx(bone, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)) & obj
def clean(m, sigma, area):
    m = (cv2.GaussianBlur(m.astype(np.float32), (0, 0), sigma) > 0.5).astype(np.uint8) & obj
    n, l, st, _ = cv2.connectedComponentsWithStats(m)
    return np.isin(l, [i for i in range(1, n) if st[i, 4] >= area]).astype(np.uint8)
bone = clean(bone, 3, 500)
red = clean(red, 1.5, 150) & (1 - bone)

# ------------------------------------------------------------ sheet -> game --
ys, xs = np.nonzero(obj)
X0, X1 = xs.min(), xs.max()
TRIG = (2970, 648)                   # the trigger blade's top in the sheet -> rig triggerPivot
col = obj[:, 1000:1300].sum(1)        # the bare barrel: its centre row is the bore
rows = np.nonzero(obj[:, 1150])[0]
BORE = float(np.median(rows[(rows > 400) & (rows < 540)]))
PPM = (TRIG[0] - X0) / (0.759 - 0.0055)          # muzzle tip at z -0.759
Z = lambda px: -0.0055 + (px - TRIG[0]) / PPM
Y = lambda py: 0.075 + (BORE - py) / PPM
print(f'bbox x {X0}..{X1}  bore row {BORE:.0f}  ppm {PPM:.0f}  muzzle z {Z(X0):.3f}  butt z {Z(X1):.3f}  top y {Y(ys.min()):.3f}  bottom y {Y(ys.max()):.3f}')

# ------------------------------------------------- half-width cap per zone --
H, W = obj.shape
zz = Z(np.arange(W))[None, :].repeat(H, 0)
yy = Y(np.arange(H))[:, None].repeat(W, 1)
cap = np.full((H, W), 0.019, np.float32)                     # forend / receiver
cap[(zz < -0.40) & (np.abs(yy - 0.075) < 0.014)] = 0.0085    # bare barrel (square bar)
cap[zz < -0.62] = 0.016                                      # muzzle brake
cap[(yy > 0.108)] = 0.019                                    # scope tube
cap[(yy > 0.108) & (zz < -0.33)] = 0.024                     # scope front hood
cap[(zz > -0.02) & (yy < 0.04)] = 0.0145                     # grip, guard
cap[(zz > 0.085)] = 0.018                                    # stock
cap[(zz > 0.085) & (yy < 0.0)] = 0.013                       # stock toe
cap = cv2.GaussianBlur(cap, (0, 0), 0.008 * PPM)             # no steps between zones

def dist(mask):
    return cv2.distanceTransform(np.pad(mask, 1), cv2.DIST_L2, 5)[1:-1, 1:-1] / PPM   # metres to the outline

Dcore = dist(obj)
def core_h(D, c):
    h0 = np.minimum(0.45 * c, 0.0042)                        # rim half-height
    return np.minimum(c, h0 + D * 0.95)
HC = core_h(Dcore, cap)
# the core sinks under the bone (away from the plates' rims), so no core facet pokes through a plate
under = cv2.GaussianBlur(cv2.erode(bone, np.ones((int(0.0035 * PPM),) * 2, np.uint8)).astype(np.float32), (0, 0), 0.001 * PPM)
HCs = HC - 0.0022 * under

# ------------------------------------------------------------- meshing --
EDGE = 0.002     # outline spacing (m)
def piece(mask, hfun, mat, fine=0.003, coarse=0.009, band=None, min_area=0.00002):
    """Triangulate one mask: resampled outline + holes, interior points dense on the chamfer band."""
    mask = mask.astype(np.uint8)
    if mask.sum() / PPM ** 2 < min_area:
        return None
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    loops, pts = [], []
    for c in cs:
        c = c[:, 0, :].astype(np.float32)
        if len(c) < 12:
            continue
        k = int(max(1, 0.0006 * PPM))       # smooth the pixel steps along the outline
        c = np.stack([np.convolve(np.r_[c[-k:, i], c[:, i], c[:k, i]], np.ones(2 * k + 1) / (2 * k + 1), 'valid') for i in (0, 1)], 1)
        seg = np.r_[0, np.cumsum(np.hypot(*np.diff(np.r_[c, c[:1]], axis=0).T))]
        L = seg[-1]; m = max(8, int(L / (EDGE * PPM)))
        s = np.linspace(0, L, m, endpoint=False)
        cc = np.r_[c, c[:1]]
        q = np.stack([np.interp(s, seg, cc[:, 0]), np.interp(s, seg, cc[:, 1])], 1)
        loops.append(list(range(len(pts), len(pts) + len(q))))
        pts.extend(q.tolist())
    if not loops:
        return None
    D = dist(mask)
    b = band if band is not None else 0.012
    for sp in (fine, coarse):
        g = sp * PPM
        gy, gx = np.mgrid[g / 2:H:g, g / 2:W:g]
        gx = gx.ravel(); gy = gy.ravel()
        iy, ix = gy.astype(int), gx.astype(int)
        d = D[iy, ix]
        sel = (d > 0.6 * sp) & ((d < b) if sp == fine else (d >= b))
        pts.extend(np.stack([gx[sel], gy[sel]], 1).tolist())
    P = np.array(pts)
    tri = Delaunay(P).simplices
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8))     # the smoothed outline may sit a pixel or two outside
    cen = P[tri].mean(1)
    keep = mask[np.clip(cen[:, 1].astype(int), 0, H - 1), np.clip(cen[:, 0].astype(int), 0, W - 1)] > 0
    # also drop slivers bridging a notch: every edge's midpoint inside
    for a, bb in ((0, 1), (1, 2), (2, 0)):
        mid = (P[tri[:, a]] + P[tri[:, bb]]) / 2
        keep &= mask[np.clip(mid[:, 1].astype(int), 0, H - 1), np.clip(mid[:, 0].astype(int), 0, W - 1)] > 0
    tri = tri[keep]
    ix = np.clip(P[:, 0].astype(int), 0, W - 1); iy = np.clip(P[:, 1].astype(int), 0, H - 1)
    h = hfun(ix, iy, P)
    onl = np.zeros(len(P), bool)
    for l in loops:
        onl[l] = True
    v = [[round(Z(x), 5), round(Y(y), 5), round(float(hh), 5)] for (x, y), hh in zip(P, h)]
    return dict(mat=mat, v=v, t=tri.tolist(), loops=loops)

pieces = []
# the core: the whole silhouette in black
pieces.append(piece(obj, lambda ix, iy, P: HCs[iy, ix], 'lp_body'))

# bone plates: on the core, each its own piece
nb, lb, sb, _ = cv2.connectedComponentsWithStats(bone)
for i in range(1, nb):
    m = (lb == i).astype(np.uint8)
    Db = dist(m)
    pc = piece(m, lambda ix, iy, P, Db=Db: HC[iy, ix] + np.minimum(0.0026, 0.0012 + Db[iy, ix] * 0.6), 'lp_accent_sniper',
               fine=0.0024, coarse=0.006, band=0.004)
    if pc:
        pieces.append(pc)

# glow seams: a skin of light laid on the core
nr, lr, sr, _ = cv2.connectedComponentsWithStats(red)
for i in range(1, nr):
    if sr[i, 4] < 120:
        continue
    m = (lr == i).astype(np.uint8)
    pc = piece(m, lambda ix, iy, P: HC[iy, ix] + 0.0007, 'lp_glow', fine=0.0025, coarse=0.005, band=0.002, min_area=0.000005)
    if pc:
        pieces.append(pc)

pieces = [p for p in pieces if p]
ntri = sum(len(p['t']) for p in pieces) * 2 + sum(len(l) * 2 for p in pieces for l in p['loops'])
print(f'{len(pieces)} pieces, ~{ntri} tris')
json.dump(dict(ppm=PPM, bore=BORE, pieces=pieces), open(out, 'w'))
