"""
HELLFIRE skins: trace a model sheet (orthographic side view on top, top view below it, on a flat mid-grey
backdrop) into the black body's outlines in game metres, for the '<gun>@hellfire' builders in
tools/blender/guns.py.
  python3 -I tools/blender/hellfire_trace.py rifle tools/blender/ref/hellfire_rifle_sheet.jpg tools/blender/ref/hellfire_rifle.json

Only the silhouette is traced (the backdrop is flat, so it is exact): the body split into the zones that get
their own width (receiver, grip, stock: widths from the top view), with its holes, and the magazine in its
magSeat frame. The chrome plates, glow lines and the modelled parts (barrel, sight post, engine, exhaust,
chain, socket) are drawn by the builder in sheet pixels, through the same map, which is written out here.
"""
import json, sys, math
import cv2, numpy as np

gun, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
CFG = {
    'rifle': dict(
        side=(0, 30, 1480, 460), top=(0, 470, 1536, 610),
        # one scale (1800 px/m) all along, the grip's front on the rig's grip: the butt ends at z .336
        xmap=[(28, -0.458), (925, 0.04)],
        bore=119, ppm=1800,
        clip_x=338,                                   # ahead of the receiver: barrel, sight post (modelled)
        mag=[(665, 198), (742, 210), (764, 262), (752, 300), (722, 350), (662, 402), (592, 446), (528, 342), (560, 318),
             (612, 268), (650, 226)],                 # the magazine's region (outline drawn wide; the mask decides)
        zones={'grip': (895, 1115, 212, 999), 'stock': (1040, 1480, 0, 999)},      # in order: a zone takes what is left
        # not body: the chain (modelled), the trigger guard's opening and the guard (modelled)
        erase=[[(436, 50), (515, 50), (520, 66), (436, 70)], [(515, 179), (590, 179), (590, 220), (515, 220)],
               [(784, 212), (900, 212), (905, 266), (784, 266)]],
        mag_seat=([0, 0.061, -0.058], 0.08),
        glow_skip=[(820, 970, 50, 135), (0, 125, 0, 999)],      # the socket ring, the muzzle (modelled)
    ),
}[gun]

im = cv2.imread(src)

def silhouette(box):
    x0, y0, x1, y1 = box
    s = im[y0:y1, x0:x1].astype(np.float32)
    bg = np.median(s[:12].reshape(-1, 3), 0)
    m = (np.abs(s - bg).max(2) > 14).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, l, st, _ = cv2.connectedComponentsWithStats(m)
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    keep = np.zeros_like(m)
    for i in range(1, n):     # the gun, and anything touching it (the chain, the sight post)
        if i == big or st[i, cv2.CC_STAT_AREA] > 0.02 * st[big, cv2.CC_STAT_AREA]:
            keep[l == i] = 1
    return (cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1.5) > 0.5).astype(np.uint8)

xa = np.array([a for a, _ in CFG['xmap']], float); za = np.array([b for _, b in CFG['xmap']], float)
def Z(px):
    if px <= xa[0]: return za[0] + (px - xa[0]) * (za[1] - za[0]) / (xa[1] - xa[0])
    if px >= xa[-1]: return za[-1] + (px - xa[-1]) * (za[-1] - za[-2]) / (xa[-1] - xa[-2])
    return float(np.interp(px, xa, za))
def Yg(py):
    return 0.075 + (CFG['bore'] - py) / CFG['ppm']
def game(p):
    return [round(Z(p[0]), 5), round(Yg(p[1]), 5)]

sx0, sy0 = CFG['side'][:2]
obj = silhouette(CFG['side'])

def contours(mask, eps, min_area):
    cs, hier = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    res = []
    for i, c in enumerate(cs):
        if hier[0][i][3] != -1 or cv2.contourArea(c) < min_area:
            continue
        hs, j = [], hier[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) > 60:
                h = cv2.approxPolyDP(cs[j], eps, True)[:, 0, :]
                if len(h) >= 3:
                    hs.append(h)
            j = hier[0][j][0]
        p = cv2.approxPolyDP(c, eps, True)[:, 0, :]
        if len(p) >= 3:
            res.append((p, hs))
    return res

def to_game(poly):
    return [game((float(p[0]) + sx0, float(p[1]) + sy0)) for p in poly]

H, W = obj.shape
magm = np.zeros_like(obj)
cv2.fillPoly(magm, [np.array([(x - sx0, y - sy0) for x, y in CFG['mag']], np.int32)], 1)
body = obj.copy(); body[magm > 0] = 0; body[:, :CFG['clip_x'] - sx0] = 0
for e in CFG.get('erase', []):
    cv2.fillPoly(body, [np.array([(x - sx0, y - sy0) for x, y in e], np.int32)], 0)
body = cv2.morphologyEx(body, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))

zones = {}
rest = body.copy()
for name, (x0, x1, y0, y1) in CFG['zones'].items():
    zm = np.zeros_like(body)
    zm[max(y0 - sy0, 0):max(y1 - sy0, 0), max(x0 - sx0, 0):max(x1 - sx0, 0)] = 1
    zones[name] = rest & zm
    rest = rest & (1 - zm)
# the zones overlap the receiver by a few px so their seams close
zones['receiver'] = cv2.dilate(rest, np.ones((1, 9), np.uint8)) & body

res = {}
for name, m in zones.items():
    res[name] = [{'outline': to_game(p), 'holes': [to_game(h) for h in hs],
                  'px': [int(p[:, 0].min() + sx0), int(p[:, 0].max() + sx0), int(p[:, 1].min() + sy0), int(p[:, 1].max() + sy0)]}
                 for p, hs in contours(m, 2.0, 300)]

# ---- top view: half-width of the body along the gun (in side px), for the zone widths ----
tobj = silhouette(CFG['top'])
cols = np.where(tobj.any(0))[0]
mid = np.median([np.mean(np.where(tobj[:, c])[0]) for c in cols])
def half_width(px0, px1):
    v = [max(abs(np.where(tobj[:, c])[0].min() - mid), abs(np.where(tobj[:, c])[0].max() - mid)) / CFG['ppm']
         for c in range(px0, px1) if 0 <= c < tobj.shape[1] and tobj[:, c].any()]
    return round(float(np.median(v)), 4) if v else 0.015
widths = {'receiver': half_width(400, 820), 'grip': half_width(940, 1000), 'stock': half_width(1100, 1400)}

# ---- magazine, in its seat's frame ----
(sp, srx) = CFG['mag_seat']
cr, sr = math.cos(srx), math.sin(srx)
def seat(p):
    z, y = p[0] - sp[2], p[1] - sp[1]
    # the inverse of the node's turn about x (three.js: y' = y c - z s, z' = y s + z c)
    return [round(z * cr - y * sr, 5), round(y * cr + z * sr, 5)]
mag = [{'outline': [seat(q) for q in to_game(p)], 'holes': []} for p, _ in contours(obj & magm, 2.0, 200)]

# ---- glow: the sheet's orange, as it is (the builder lays it on the sides); the socket and muzzle are modelled ----
full = im[sy0:sy0 + H, sx0:sx0 + W].astype(np.float32)
Bc, Gc, Rc = full[..., 0], full[..., 1], full[..., 2]
gl = (((Rc - Bc) > 70) & (Rc > 140)).astype(np.uint8)
hot = ((full.mean(2) > 215) & (cv2.dilate(gl, np.ones((5, 5), np.uint8)) > 0)).astype(np.uint8)   # white-hot cores
gl = cv2.morphologyEx(gl | hot, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) & cv2.dilate(obj, np.ones((3, 3), np.uint8))
gl = (cv2.GaussianBlur(gl.astype(np.float32), (0, 0), 1.6) > 0.45).astype(np.uint8)   # smooth, not speckled
for x0, x1, y0, y1 in CFG['glow_skip']:
    gl[max(y0 - sy0, 0):y1 - sy0, max(x0 - sx0, 0):x1 - sx0] = 0
glows, mag_glow = [], []
for p, _ in contours(gl & (1 - magm), 1.4, 70):
    cx = p[:, 0].mean() + sx0; cy = p[:, 1].mean() + sy0
    zone = 'stock' if cx > 1040 and cy < 400 and not (895 < cx < 1115 and cy > 212) else ('grip' if 895 < cx < 1115 and cy > 212 else 'receiver')
    glows.append({'outline': to_game(p), 'zone': zone})
for p, _ in contours(gl & magm, 1.4, 70):
    mag_glow.append([seat(q) for q in to_game(p)])

# ---- overlay ----
ov = im.copy()
def back(q):
    zx = xa[0] + (q[0] - za[0]) * (xa[-1] - xa[0]) / (za[-1] - za[0])
    return (int(zx), int(CFG['bore'] - (q[1] - 0.075) * CFG['ppm']))
col = {'receiver': (255, 0, 255), 'grip': (0, 255, 255), 'stock': (255, 255, 0)}
for name, ps in res.items():
    for p in ps:
        cv2.polylines(ov, [np.array([back(q) for q in p['outline']], np.int32)], True, col[name], 2)
        for h in p['holes']:
            cv2.polylines(ov, [np.array([back(q) for q in h], np.int32)], True, (0, 0, 255), 2)
x0_, y0_, x1_, y1_ = CFG['side']
cv2.imwrite(out.replace('.json', '_overlay.png'), ov[y0_:y1_, x0_:x1_])

json.dump({'map': {k: CFG[k] for k in ('xmap', 'bore', 'ppm')}, 'widths': widths, 'body': res, 'mag': mag, 'glow': glows, 'mag_glow': mag_glow,
           'mag_seat': CFG['mag_seat']}, open(out, 'w'), indent=0)
print(gun, 'widths', widths, 'mag pieces', len(mag), 'glow', len(glows), 'mag glow', len(mag_glow))
for name, ps in res.items():
    for p in ps:
        print(' ', name, p['px'], len(p['outline']), 'holes', len(p['holes']))
