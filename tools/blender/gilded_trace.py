"""
GILDED EDGE skins: trace a model sheet (orthographic side view on top, top view
below it, on a dark studio gradient) into part outlines in game metres, for
the '<gun>@gilded' builders in tools/blender/guns.py.
  python3 -I tools/blender/gilded_trace.py sniper tools/blender/ref/gilded_sniper_sheet.png tools/blender/ref/gilded_sniper.json

Side view -> outlines: every gold piece (split where pieces only touch), the
black body (minus the round parts the builder makes as rods: barrel, action,
scope tube), the magazine (gold and black, in its magSeat frame).
Top view -> each gold piece's half-width (its thickness in the game).
Sheet pixels map to game space piecewise along the gun (anchors per gun pin the
muzzle, the magazine, the trigger guard and the butt to the rig), uniformly in
height (the bore line is the anchor); the scope band is lifted onto the rig's
sight line.
"""
import json, sys, math
import cv2, numpy as np

gun, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
CFG = {
    'sniper': dict(
        side=(60, 110, 1760, 500), top=(60, 540, 1760, 760),
        xmap=[(200, -0.74), (1175, -0.03), (1290, -0.0055), (1660, 0.257)],   # muzzle, magazine rear, trigger, butt
        bore=258, ppm=1400,
        scope=dict(x=(820, 1290), y=(110, 212), lift=0.008),     # scope band: lifted onto the sight line
        rods=[(0, 560, 244, 286), (560, 905, 246, 270), (905, 1262, 222, 260), (870, 1262, 148, 203)],  # barrel, action, scope tube
        mag=(972, 1182, 328, 432),
        cuts=[[(560, 259), (700, 263), (850, 265), (900, 261), (1040, 257)]],   # the upper shroud only touches the forend
        mag_seat=([0, 0.061, -0.058], 0.08),
        fill=[(845, 110, 965, 210, 35)],     # the scope hood round its lens: the lens shows in its bore, not as a notch
    ),
    'shotgun': dict(
        side=(20, 860, 1790, 1420), top=(60, 345, 1340, 530),
        top_map=(89 - 74 * 0.7289, 0.7289),              # top view is drawn smaller: side px -> top px
        xmap=[(1240, 0.052), (1745, 0.2815)],           # uniform 2200 px/m, the grip's front on the rig's grip
        bore=1049, ppm=2200,                            # grip top at y .02: the shroud stays under the ADS window (y .105)
        rods=[(60, 330, 1088, 1124)],                   # barrel (modelled)
        pump=(295, 650, 1122, 1202),                    # the striped forend: its own moving part (modelled)
        cuts=[], seams=22, eps=6.0,     # drawn big: 6 px is still under 3 mm
    ),
}[gun]
CFG.setdefault('eps', 3.0)
CFG.setdefault('scope', dict(x=(0, -1), y=(0, 0), lift=0))
CFG.setdefault('mag', (0, 0, 0, 0))
CFG.setdefault('top_map', (0.0, 1.0))
CFG.setdefault('mag_seat', ([0, 0.061, -0.058], 0.08))

im = cv2.imread(src)

def masks(box):
    x0, y0, x1, y1 = box
    s = im[y0:y1, x0:x1].astype(np.float32)
    hsv = cv2.cvtColor(s.astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    V = s.mean(2)
    G = cv2.GaussianBlur(np.hypot(cv2.Sobel(V, cv2.CV_32F, 1, 0), cv2.Sobel(V, cv2.CV_32F, 0, 1)), (0, 0), 4)
    # the backdrop: a smooth gradient, fitted where the picture is flat, grey and mid-dark
    cand = (V > 24) & (V < 62) & (hsv[..., 1] < 60) & (G < 6)
    yy, xx = np.mgrid[0:V.shape[0], 0:V.shape[1]]
    X = np.stack([np.ones_like(xx), xx, yy, xx * xx, yy * yy, xx * yy], -1).astype(np.float64) / [1, 1e3, 1e3, 1e6, 1e6, 1e6]
    c, *_ = np.linalg.lstsq(X[cand], V[cand], rcond=None)
    bg = X @ c
    gold = (hsv[..., 0] >= 6) & (hsv[..., 0] <= 32) & (((hsv[..., 1] > 70) & (V > 45)) | ((hsv[..., 1] > 105) & (V > 24)))   # lit and shadowed facets
    hi = (V > 185) & (hsv[..., 1] < 90)                    # highlights (on gold, mostly) and glow
    k5 = np.ones((5, 5), np.uint8)
    gold = cv2.morphologyEx((gold | (hi & (cv2.dilate(gold.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0))).astype(np.uint8),
                            cv2.MORPH_CLOSE, k5)
    # the object: GrabCut, seeded by contrast against the backdrop and by edges (black parts on a dark
    # backdrop are found by their texture and rim light, not by a threshold)
    edge = cv2.GaussianBlur(np.hypot(cv2.Sobel(V, cv2.CV_32F, 1, 0), cv2.Sobel(V, cv2.CV_32F, 0, 1)), (0, 0), 2)
    fg = ((np.abs(V - bg) > 14) | (edge > 25) | (gold > 0) | hi).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    gc = np.full(V.shape, cv2.GC_PR_BGD, np.uint8)
    gc[cv2.dilate(fg, np.ones((31, 31), np.uint8)) == 0] = cv2.GC_BGD
    gc[fg > 0] = cv2.GC_PR_FGD
    gc[cv2.erode(fg, np.ones((9, 9), np.uint8)) > 0] = cv2.GC_FGD
    cv2.grabCut(s.astype(np.uint8), gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    obj = ((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD)).astype(np.uint8)
    return obj, gold

xa = np.array([a for a, _ in CFG['xmap']], float); za = np.array([b for _, b in CFG['xmap']], float)
def Z(px):
    if px <= xa[0]: return za[0] + (px - xa[0]) * (za[1] - za[0]) / (xa[1] - xa[0])
    if px >= xa[-1]: return za[-1] + (px - xa[-1]) * (za[-1] - za[-2]) / (xa[-1] - xa[-2])
    return float(np.interp(px, xa, za))
def Yg(py, px=None):
    y = 0.075 + (CFG['bore'] - py) / CFG['ppm']
    sc = CFG['scope']
    if px is not None and sc['x'][0] <= px <= sc['x'][1] and py <= sc['y'][1]:
        y += sc['lift']
    return y
def game(p):
    return [round(Z(p[0]), 5), round(Yg(p[1], p[0]), 5)]

sx0, sy0 = CFG['side'][:2]
obj, gold = masks(CFG['side'])
tobj, tgold = masks(CFG['top'])
H, W = obj.shape

def contours(mask, eps, min_area, holes=False):
    mode = cv2.RETR_CCOMP if holes else cv2.RETR_EXTERNAL
    cs, hier = cv2.findContours(mask.astype(np.uint8), mode, cv2.CHAIN_APPROX_NONE)
    res = []
    for i, c in enumerate(cs):
        if holes and hier[0][i][3] != -1:
            continue
        if cv2.contourArea(c) < min_area:
            continue
        hs = []
        if holes:
            j = hier[0][i][2]
            while j != -1:
                if cv2.contourArea(cs[j]) > min_area * 1.5:
                    hs.append(cv2.approxPolyDP(cs[j], eps, True)[:, 0, :])
                j = hier[0][j][0]
        res.append((cv2.approxPolyDP(c, eps, True)[:, 0, :], hs))
    return res

def to_game(poly):
    return [game((float(p[0]) + sx0, float(p[1]) + sy0)) for p in poly]

def ridge(poly, conv=None, step=14, keep=0.4):
    """The piece's medial axis (thinned skeleton of its outline), sampled every `step` px, each point with its
    distance to the rim in metres: the builder raises the plate along it, so every piece gets a faceted
    hip-roof form (creases running to its corners) like the sheet's cut-gold panels."""
    x0, y0 = poly.min(0) - 4
    w, h = poly.max(0) - poly.min(0) + 9
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [(poly - (x0, y0)).astype(np.int32)], 255)
    dt = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    sk = cv2.ximgproc.thinning(m)
    ys, xs = np.where((sk > 0) & (dt >= max(2.5, keep * dt.max())))   # the spine, without the spurs into every corner
    order = np.argsort(-dt[ys, xs])
    pts = []
    for i in order:
        q = np.array([xs[i], ys[i]], float)
        if all(np.hypot(*(q - p[:2])) >= step for p in pts):
            pts.append(np.array([q[0], q[1], dt[ys[i], xs[i]]]))
    conv = conv or (lambda g: g)
    return [conv(game((p[0] + x0 + sx0, p[1] + y0 + sy0))) + [round(float(p[2]) / CFG['ppm'], 5)] for p in pts]

# ---- gold pieces: split where they only touch (erode, label, grow back inside the mask) ----
mx0, mx1, my0, my1 = CFG['mag']
inmag = np.zeros_like(gold); inmag[my0 - sy0:my1 - sy0, mx0 - sx0:mx1 - sx0] = 1
inpump = np.zeros_like(gold)
if 'pump' in CFG:
    px0_, px1_, py0_, py1_ = CFG['pump']
    inpump[py0_ - sy0:py1_ - sy0, px0_ - sx0:px1_ - sx0] = 1
g = gold.copy(); g[(inmag > 0) | (inpump > 0)] = 0
if CFG.get('seams'):
    # the thin dark lines where gold pieces meet (and only those: long, thin, darker than both sides)
    x0s, y0s, x1s, y1s = CFG['side']
    Vs = im[y0s:y1s, x0s:x1s].astype(np.float32).mean(2)
    bh = cv2.morphologyEx(Vs, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    sm = ((bh > CFG['seams']) & (g > 0)).astype(np.uint8)
    n_, l_, st_, _ = cv2.connectedComponentsWithStats(sm)
    for i in range(1, n_):
        if max(st_[i, 2], st_[i, 3]) >= 25:
            g[cv2.dilate((l_ == i).astype(np.uint8), np.ones((2, 2), np.uint8)) > 0] = 0
for cl in CFG.get('cuts', []):
    cv2.polylines(g, [np.array([(x - sx0, y - sy0) for x, y in cl], np.int32)], False, 0, 3)
for fx0, fy0, fx1, fy1, k in CFG.get('fill', []):
    sub = g[fy0 - sy0:fy1 - sy0, fx0 - sx0:fx1 - sx0]
    sub |= cv2.morphologyEx(sub, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
seeds = cv2.erode(g, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
n, lab = cv2.connectedComponents(seeds)
markers = lab.astype(np.int32); markers[(g == 0)] = -1
ws = cv2.watershed(cv2.cvtColor((g * 255).astype(np.uint8), cv2.COLOR_GRAY2BGR), np.where(markers < 0, 0, markers).astype(np.int32))
top_hw = {}
tx0, ty0 = CFG['top'][:2]
cols = np.where(tobj.any(0))[0]
mid = np.median([np.mean(np.where(tobj[:, c])[0]) for c in cols])
ta, tb = CFG['top_map']
def half_width(px0, px1):
    vals = []
    for c in range(int(ta + tb * px0) - tx0, int(ta + tb * px1) - tx0):
        if 0 <= c < tgold.shape[1] and tgold[:, c].any():
            r = np.where(tgold[:, c])[0]
            vals.append(max(abs(r.min() - mid), abs(r.max() - mid)) / tb / CFG['ppm'])
    return float(np.median(vals)) if vals else 0.008
golds = []
for k in range(1, n):
    m = ((ws == k) & (g > 0)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = (cv2.GaussianBlur(m.astype(np.float32), (0, 0), 2.5) > 0.5).astype(np.uint8)   # smooth the mask's pixel noise
    for poly, _ in contours(m, CFG['eps'], 250):
        xs = poly[:, 0] + sx0
        area = cv2.contourArea(poly) / CFG['ppm'] ** 2
        per = cv2.arcLength(poly.reshape(-1, 1, 2), True) / CFG['ppm']
        minor = 2 * area / per                      # the piece's mean thickness in the side view
        hw = min(0.9 * half_width(xs.min(), xs.max()), 0.7 * minor + 0.004)
        sc = CFG['scope']
        cxp, cyp = xs.mean(), poly[:, 1].mean() + sy0
        inscope = sc['x'][0] <= cxp <= sc['x'][1] and cyp <= sc['y'][1]
        if inscope and minor > 0.008:
            hw = max(hw, 0.0235)                     # sight housings wrap the tube
        golds.append({'outline': to_game(poly), 'hw': round(max(hw, 0.003), 4), 'minor': round(minor, 4), 'scope': bool(inscope), 'ridge': ridge(poly),
                      'px': [int(xs.min()), int(xs.max()), int(poly[:, 1].min() + sy0), int(poly[:, 1].max() + sy0)]})

# ---- black body: everything else, minus the rods and the magazine ----
blk = ((obj > 0) & (gold == 0)).astype(np.uint8)
for x0, x1, y0, y1 in CFG['rods']:
    blk[max(y0 - sy0, 0):y1 - sy0, max(x0 - sx0, 0):x1 - sx0] = 0
blk[(inmag > 0) | (inpump > 0)] = 0
blk = cv2.morphologyEx(blk, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
blk = cv2.morphologyEx(blk, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
blk = (cv2.GaussianBlur(blk.astype(np.float32), (0, 0), 1.5) > 0.5).astype(np.uint8)
blacks = []
for poly, hs in contours(blk, CFG['eps'], 400, holes=True):
    xs = poly[:, 0] + sx0
    blacks.append({'outline': to_game(poly), 'holes': [to_game(h) for h in hs], 'ridge': ridge(poly),
                   'px': [int(xs.min()), int(xs.max()), int(poly[:, 1].min() + sy0), int(poly[:, 1].max() + sy0)]})

# ---- magazine, in its seat's frame ----
(sp, srx) = CFG['mag_seat']
cr, sr = math.cos(srx), math.sin(srx)
def seat(p):   # game -> magSeat frame (rotation about x by srx, then translate)
    z, y = p[0] - sp[2], p[1] - sp[1]
    return [round(y * sr + z * cr, 5), round(y * cr - z * sr, 5)]
mag = {}
for name, mk in (('gold', gold), ('black', (obj > 0) & (gold == 0))):
    mm = (mk > 0) & (inmag > 0)
    mag[name] = [{'outline': [seat(q) for q in to_game(p)], 'holes': [[seat(q) for q in to_game(h)] for h in hs],
                  'ridge': ridge(p, seat)}
                 for p, hs in contours(mm.astype(np.uint8), 1.5, 80, holes=True)]

# ---- a picture to check the trace against the sheet ----
ov = im.copy()
def back(q):   # game -> sheet px (inverse of game())
    zs = np.array([b for _, b in CFG['xmap']]); xs_ = np.array([a for a, _ in CFG['xmap']])
    k = (xs_[-1] - xs_[0]) / (zs[-1] - zs[0])
    return (int(xs_[0] + (q[0] - zs[0]) * k), int(CFG['bore'] - (q[1] - 0.075) * CFG['ppm']))
for g_ in golds:
    cv2.polylines(ov, [np.array([back(q) for q in g_['outline']], np.int32)], True, (0, 255, 255), 2)
for b_ in blacks:
    cv2.polylines(ov, [np.array([back(q) for q in b_['outline']], np.int32)], True, (255, 0, 255), 2)
x0_, y0_, x1_, y1_ = CFG['side']
cv2.imwrite(out.replace('.json', '_overlay.png'), ov[y0_:y1_, x0_:x1_])

json.dump({'map': {k: CFG[k] for k in ('xmap', 'bore', 'ppm', 'scope')}, 'gold': golds, 'black': blacks, 'mag': mag},
          open(out, 'w'), indent=0)
print(f'{gun}: {len(golds)} gold pieces, {len(blacks)} black, mag {len(mag["gold"])} gold / {len(mag["black"])} black')
for g_ in golds:
    print('  gold', g_['px'], 'hw', g_['hw'], 'minor', g_['minor'], len(g_['outline']))
for b_ in blacks:
    print('  black', b_['px'], len(b_['outline']), 'holes', len(b_['holes']))
