"""
The karambit, meshed straight from the side view (tools/blender/ref/karambit_side.png)
with sculpted thickness, written as src/weapons/models/karambit.json (the format
knife2json.py writes: per part, positions in the game's weapon frame + indices).
  python3 -I tools/blender/karambit_mesh.py tools/blender/ref/karambit_side.png src/weapons/models/karambit.json

Each part is a height field over its outline: the thickness grows with the
distance in from the outline, so the handle has chamfered sides and a flat,
raised middle, and the blade is ground from a ridge down to a zero edge on its
hollow side and chamfered along the spine. Parts: blade (ground to the edge),
grip (frame and ring), dark (the inset panel, recessed), guard (the bolster),
glow (cyan inlays, on the surfaces). Game frame: -Z toward the tip, +Y up,
X the thickness, origin in the middle of the grip panel. The ring's hole is
24 mm across: that sets the scale.
"""
import json, sys
import cv2, numpy as np

src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
H, W = im.shape[:2]
alpha = im[..., 3] > 128
b, g, r = [im[..., i].astype(int) for i in range(3)]
yy, xx = np.mgrid[0:H, 0:W]

RC, RR = (961, 359), 67  # the ring's hole
S = 0.024 / (2 * RR)     # metres per pixel
sil = alpha.copy()
ring = (np.hypot(xx - RC[0], yy - RC[1]) < RR + 23)
sil |= ring                                  # close the ring
sil &= np.hypot(xx - RC[0], yy - RC[1]) >= RR  # its hole

GX, GY, GDX, GDY = 380, 30, 125, 185         # the guard line, through (380,30) along (125,185)
gd = ((xx - GX) * GDY - (yy - GY) * GDX) / np.hypot(GDX, GDY)  # signed px from it, + toward the handle
left = gd < 0

def clean(m, k=5):
    m = m.astype(np.uint8)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    return cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, ker), cv2.MORPH_OPEN, ker).astype(bool)

def fill_holes(m, max_area=3000):
    inv = (~m).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    out = m.copy()
    for k in range(1, n):
        x, y, w, h, a = st[k]
        if a < max_area and x > 0 and y > 0 and x + w < W and y + h < H:
            out |= lab == k
    return out

def largest(m):
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    if n <= 1: return m
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    return lab == k

cyan = alpha & (g > 140) & (b > 140) & (r < 140) & (g - r > 50)
v = cv2.GaussianBlur(((r + g + b) / 3).astype(np.float32), (0, 0), 3)
blade = largest(clean(sil & left))
handle = largest(clean(sil & ~left))
dark = alpha & ~cyan & (v < 62) & ~left & (xx > 520) & (xx < 880) & (yy > 75) & (yy < 320)
wrap = largest(clean(dark, 13))
wrap = cv2.erode(wrap.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))).astype(bool)
bolster = largest(clean(sil & (np.abs(gd) < 13)))
wrap = fill_holes(wrap, 10 ** 6)
wrap = cv2.GaussianBlur(wrap.astype(np.float32), (0, 0), 4) > 0.5  # a smooth inset line
blade, handle, bolster = fill_holes(blade), fill_holes(handle), fill_holes(bolster)
frame = handle & ~wrap
M = cv2.moments(wrap.astype(np.uint8))
O = (M['m10'] / M['m00'], M['m01'] / M['m00'])

def dist(m):
    d = np.maximum(cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5) - 0.5, 0)
    return cv2.GaussianBlur(d, (0, 0), 1.5) * S

# ---- the sharpened edge: the hollow side of the blade's outline ----
cs, _ = cv2.findContours(blade.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
c = max(cs, key=cv2.contourArea)[:, 0, :].astype(float)
C = np.array([500.0, 525.0])
n = len(c)
flag = np.zeros(n, bool)
for i in range(n):
    t = c[(i + 6) % n] - c[i - 6]; t /= np.linalg.norm(t) + 1e-9
    nr = np.array([t[1], -t[0]])
    p = c[i] + nr * 3
    if blade[int(np.clip(p[1], 0, H - 1)), int(np.clip(p[0], 0, W - 1))]: nr = -nr
    d = C - c[i]; d /= np.linalg.norm(d)
    flag[i] = np.dot(nr, d) > 0.3
best, run, st = (0, 0), 0, 0
for k in range(2 * n):
    if flag[k % n]:
        if run == 0: st = k
        run += 1
        if best[0] < run <= n: best = (run, st)
    else: run = 0
edge_line = np.ones((H, W), np.uint8)
for k in range(best[0]):
    x, y = c[(best[1] + k) % n].astype(int)
    edge_line[y, x] = 0
dE = cv2.GaussianBlur(cv2.distanceTransform(edge_line, cv2.DIST_L2, 5), (0, 0), 2) * S   # from the sharpened edge
dS = dist(blade)                                            # from any outline
dH = dist(handle | bolster)                                 # the handle, as one piece

# ---- thickness (half, metres) ----
x_tip = xx[blade].min()
def blade_h(px, py):
    u = np.clip((GX + 60 - px) / (GX + 60 - x_tip), 0, 1)
    hb = 0.0036 + (0.0011 - 0.0036) * u
    return np.minimum.reduce([np.full_like(px, hb, dtype=float) if np.ndim(hb) == 0 else hb,
                              hb * dE[py, px] / 0.0055,
                              0.0008 + dS[py, px] * 0.9])
GRIND = 0.0055
def handle_h(px, py):
    hmax = 0.0085 - 0.0017 * np.clip((px - 820) / 110, 0, 1)   # slimmer round the ring
    return np.minimum(hmax, 0.42 * hmax + dH[py, px] * 1.0)     # 45° chamfers, a flat top

# ---- meshing a height field over a mask ----
STEP = 14  # px between interior samples (about 2.5 mm)
def field(mask, hfun, part_of=None):
    """-> verts (N,3 game frame), tris (front and back), walls; part_of(tri px) -> name."""
    m8 = mask.astype(np.uint8)
    cs, hier = cv2.findContours(m8, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    loops = []
    pts = []
    for cc in cs:
        cc = cc[:, 0, :].astype(float)
        if len(cc) < 12: continue
        # smooth the pixel staircase (circular), then resample evenly
        k = 5
        ext = np.vstack([cc[-k:], cc, cc[:k]])
        ker = np.ones(2 * k + 1) / (2 * k + 1)
        sm = np.stack([np.convolve(ext[:, 0], ker, 'valid'), np.convolve(ext[:, 1], ker, 'valid')], 1)
        seg = np.linalg.norm(np.diff(np.vstack([sm, sm[:1]]), axis=0), axis=1)
        acc = np.concatenate([[0], np.cumsum(seg)])
        m_ = max(8, int(acc[-1] / 6))
        tt = np.linspace(0, acc[-1], m_, endpoint=False)
        closed = np.vstack([sm, sm[:1]])
        lp = np.stack([np.interp(tt, acc, closed[:, 0]), np.interp(tt, acc, closed[:, 1])], 1)
        loops.append((len(pts), len(lp)))
        pts += [(float(p[0]), float(p[1])) for p in lp]
    dt = cv2.distanceTransform(m8, cv2.DIST_L2, 5)
    gy, gx = np.mgrid[STEP // 2:H:STEP, STEP // 2:W:STEP]
    off = (gy // STEP) % 2 * (STEP // 2)  # staggered rows
    gx = np.clip(gx + off, 0, W - 1)
    keep = dt[gy, gx] > STEP * 0.65
    pts += list(zip(gx[keep].tolist(), gy[keep].tolist()))
    P = np.array(pts, np.float32).astype(float)  # Subdiv2D hands back float32 coordinates
    sub = cv2.Subdiv2D((-2, -2, W + 4, H + 4))
    index = {}
    for i, p in enumerate(P):
        index[(round(p[0], 2), round(p[1], 2))] = i
        sub.insert((float(p[0]), float(p[1])))
    soft = cv2.dilate(m8, np.ones((5, 5), np.uint8)).astype(bool)  # the smoothed outline can sit a pixel out
    tris = []
    for t in sub.getTriangleList():
        t = [float(x) for x in t]
        k = [index.get((round(t[0], 2), round(t[1], 2))), index.get((round(t[2], 2), round(t[3], 2))), index.get((round(t[4], 2), round(t[5], 2)))]
        if None in k: continue
        a, b_, c_ = P[k[0]], P[k[1]], P[k[2]]
        ok = True
        for q in ((a + b_ + c_) / 3, (a + b_) / 2, (b_ + c_) / 2, (a + c_) / 2):
            qx, qy = int(round(q[0])), int(round(q[1]))
            if not (0 <= qx < W and 0 <= qy < H and soft[qy, qx]): ok = False; break
        if ok: tris.append(k)
    px = np.clip(P[:, 0].round().astype(int), 0, W - 1)
    py = np.clip(P[:, 1].round().astype(int), 0, H - 1)
    h = np.maximum(hfun(px, py), 0.0)
    return P, h, tris, loops, True, mask

parts = {}
def emit(name, P, h, tris, loops, walls=True, mask=None):
    pos, idx = parts.setdefault(name, ([], []))
    def vert(i, side):
        y = -(P[i, 1] - O[1]) * S
        z = (P[i, 0] - O[0]) * S
        pos.extend([round(float(side * h[i]), 4), round(float(y), 4), round(float(z), 4)])
        return len(pos) // 3 - 1
    vf, vb = {}, {}
    F = lambda i: vf.setdefault(i, vert(i, 1))
    B = lambda i: vb.setdefault(i, vert(i, -1))
    def tri(a, b_, c_, want):  # wind so the normal's x has the sign of `want`
        A, Bv, Cv = (np.array(pos[3 * k:3 * k + 3]) for k in (a, b_, c_))
        nx = np.cross(Bv - A, Cv - A)
        if (nx[0] if want else 0) * want < 0: b_, c_ = c_, b_
        idx.extend([a, b_, c_])
    for k in tris:
        tri(F(k[0]), F(k[1]), F(k[2]), 1)
        tri(B(k[0]), B(k[2]), B(k[1]), -1)
    if not walls: return
    for s, L in loops:
        for j in range(L):
            i0, i1 = s + j, s + (j + 1) % L
            if h[i0] < 1e-5 and h[i1] < 1e-5: continue
            a, b_, c_, d = F(i0), F(i1), B(i1), B(i0)
            # outward: the side of the segment away from the mask
            mid = (P[i0] + P[i1]) / 2
            t = P[i1] - P[i0]
            nrm = np.array([t[1], -t[0]]) / (np.linalg.norm(t) + 1e-9)
            q = (mid + nrm * 2.5).round().astype(int)
            out_side = not (0 <= q[0] < W and 0 <= q[1] < H and mask[q[1], q[0]])
            # (y, z) of that normal in the game frame: y = -py, z = px
            ny, nz = (-nrm[1], nrm[0]) if out_side else (nrm[1], -nrm[0])
            A, Bv, Cv = (np.array(pos[3 * k:3 * k + 3]) for k in (a, b_, c_))
            fn = np.cross(Bv - A, Cv - A)
            if fn[1] * ny + fn[2] * nz < 0:
                idx.extend([a, c_, b_, a, d, c_])
            else:
                idx.extend([a, b_, c_, a, c_, d])

# blade: the grind (edge) and the body split per triangle
P, h, tris, loops, _, _ = field(blade, blade_h)
emit('blade', P, h, tris, loops, True, blade)  # one piece: the grind reads from the shading
emit('grip', *field(frame, handle_h))
emit('dark', *field(wrap, lambda px, py: np.full(px.shape, 0.0085 - 0.0012)))  # a flat recessed panel
emit('guard', *field(bolster, lambda px, py: np.minimum(0.0089, 0.0035 + dist(bolster)[py, px] * 1.0)))
gl = clean(cyan, 3)
def glow_h(px, py):
    on_blade = gd[py, px] < 0
    return np.where(on_blade, blade_h(px, py), handle_h(px, py)) + 0.00035
STEP = 6
emit('glow', *field(gl & (blade | handle), glow_h))

res = {k: {'positions': p, 'indices': i} for k, (p, i) in parts.items()}
for k, v in res.items():
    ps = v['positions']
    print(k, len(ps) // 3, 'verts', len(v['indices']) // 3, 'tris', 'x', min(ps[0::3]), max(ps[0::3]))
json.dump(res, open(out, 'w'), separators=(',', ':'))
