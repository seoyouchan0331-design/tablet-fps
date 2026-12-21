"""
PREYSIGHT parts, split by hand: every part of the concept side view (ref/preysight_side.png) gets one or
more seed points placed by hand (sheet pixels) with its name and material; a marker watershed grows each
part out to the drawn ink lines, so the outlines follow the artist's edges and the material is never
guessed from brightness.
  python3 -I tools/blender/preysight_parts.py <overlay.png> [parts.npz]
writes ref/preysight_parts.json (polygons per part) for guns.py's sniper_preysight.
"""
import sys
import cv2, numpy as np

SRC = __file__.rsplit('/', 1)[0] + '/ref/preysight_side.png'
BONE, BLACK, GLOW, HOLE = 'bone', 'black', 'glow', 'hole'
WINDOWS = {'brk_win', 'fe_glow', 'sc_lens', 'eye'}   # lit glass: whole, reflections and all

# name: (material, [(x, y), ...])
SEEDS = {
    # ---- muzzle brake ----
    'brk_top':   (BLACK, [(95, 460), (60, 450)]),
    'brk_bot':   (BLACK, [(220, 550), (150, 570)]),
    'brk_win':   (GLOW,  [(170, 497), (300, 490), (385, 488)]),
    'brk_plate': (BONE,  [(320, 425), (470, 445), (515, 470), (640, 490)]),
    'brk_low':   (BONE,  [(370, 590), (520, 560)]),
    'spk1':      (BLACK, [(450, 380), (420, 395)]),
    'collar':    (BLACK, [(540, 425), (495, 530), (600, 520)]),
    'spk2':      (BONE,  [(680, 410)]),
    'spk3':      (BONE,  [(675, 580), (640, 565)]),
    'brk_dia':   (GLOW,  [(740, 487), (700, 484)]),
    # ---- barrel, forend ----
    'barrel':    (BLACK, [(890, 480), (1000, 490), (1100, 480), (1300, 445)]),
    'fe_cres':   (BONE,  [(1440, 460), (1300, 420), (1300, 545)]),
    'fe_spike':  (BLACK, [(1030, 625), (950, 618), (1110, 660), (1160, 625), (1230, 690), (1260, 715)]),
    'forend':    (BLACK, [(1580, 410), (1680, 385), (1800, 420), (2100, 410), (1600, 560), (2000, 575)]),
    # the underside: grey metal in shadow (same plates as the bone, only darker in the sheet)
    'under_fe':  (BONE,  [(1750, 620), (1950, 625), (2100, 630), (2200, 670)]),
    'fe_belly':  (BLACK, [(1250, 590), (1300, 630), (1420, 640), (1520, 640), (1600, 650), (1200, 560), (1520, 595)]),
    'fe_blade_lo':(BONE, [(1420, 605), (1470, 600)]),
    'fe_b2':     (BONE,  [(1580, 585), (1650, 580), (1700, 565)]),
    'fe_b3':     (BONE,  [(1780, 570), (1900, 585), (1990, 590)]),
    'fe_slot':   (BLACK, [(1950, 540), (2000, 530)]),
    'fe_glow':   (GLOW,  [(1660, 500), (1710, 505), (1750, 512), (1780, 500), (1820, 495), (1880, 490)]),
    'fe_b4':     (BONE,  [(1850, 520), (1950, 495), (2050, 480), (2130, 480), (2180, 470)]),
    'fe_b6':     (BONE,  [(2240, 680), (2280, 700)]),
    'seam1':     (GLOW,  [(2350, 535), (2420, 550)]),
    'seam2':     (GLOW,  [(2380, 650), (2500, 750)]),
    'mag_low':   (BONE,  [(2450, 820), (2530, 840)]),
    'mag':       (BLACK, [(2450, 810), (2400, 750)]),
    # ---- receiver, skull ----
    'skull':     (BONE,  [(2520, 440), (2500, 580), (2650, 410), (2680, 550), (2800, 460), (2800, 540)]),
    'eye':       (GLOW,  [(2650, 500)]),
    'jaw_glow':  (GLOW,  [(2580, 640), (2590, 670), (2575, 610)]),
    'body':      (BLACK, [(2600, 630), (2750, 700), (3200, 520), (2900, 470), (3050, 560), (2300, 470), (2450, 600)]),
    'top_blade': (BONE,  [(3000, 380), (3120, 350), (2850, 410)]),
    'top_blade2':(BONE,  [(2900, 357), (2860, 372)]),
    'rcv_glow':  (GLOW,  [(2950, 515), (2990, 630)]),
    # ---- trigger guard, grip ----
    'guard':     (BONE,  [(2800, 730), (2900, 780), (3000, 730), (3050, 630), (3120, 630), (3020, 920), (3150, 1000), (3320, 880),
                      (2790, 770), (2850, 860), (2950, 910), (3060, 990), (3200, 960), (3280, 900), (2745, 740), (2760, 790), (2795, 690)]),
    'trigger':   (BLACK, [(2980, 660)]),
    'grip':      (BLACK, [(3170, 800)]),
    # ---- stock ----
    'stock':     (BLACK, [(3400, 630), (3400, 410), (3750, 700), (3700, 600), (3620, 730)]),
    'stk_low':   (BLACK, [(3620, 720), (3660, 740)]),
    'stk_spike': (BONE,  [(3550, 330), (3530, 340)]),
    'stk_plate': (BONE,  [(3780, 450), (3660, 430), (3690, 520)]),
    'stk_glow':  (GLOW,  [(3620, 560), (3660, 650), (3860, 650), (3850, 740), (3730, 680)]),
    'butt':      (BLACK, [(3950, 550), (3900, 950)]),
    # ---- scope ----
    # the scope is a round tube in sections (front hood, bone collar, tube, turret dial, rear bell, mounts)
    'sc_hood':   (BLACK, [(1664, 171), (1740, 320), (1760, 190), (1814, 229), (1700, 165), (1720, 300), (1690, 250), (1780, 175)]),
    'sc_tube':   (BLACK, [(2014, 257), (2171, 257), (1990, 210), (2200, 300)]),
    'sc_dial':   (BLACK, [(2290, 220), (2340, 300), (2280, 280)]),
    'sc_tube2':  (BLACK, [(2429, 230), (2400, 300)]),
    'sc_bell':   (BLACK, [(2571, 271), (2700, 300), (2550, 200), (2780, 200)]),
    'sc_lens':   (GLOW,  [(1736, 250)]),
    'sc_line':   (GLOW,  [(1850, 287)]),
    'sc_b1':     (BONE,  [(1936, 279), (1971, 193), (1910, 205), (1880, 318)]),
    'sc_turret': (GLOW,  [(2314, 264)]),
    'sc_spike1': (BLACK, [(2429, 157)]),
    'sc_b2':     (BONE,  [(2679, 236), (2607, 250)]),
    'sc_spike2': (BLACK, [(2740, 175)]),
    'sc_glow':   (GLOW,  [(2654, 289)]),
    'rail':      (BLACK, [(2171, 350), (2410, 345), (2030, 345)]),
    # ---- see-through holes ----
    'holes':     (HOLE,  [(2220, 600), (2890, 670), (3300, 620), (3000, 820), (2920, 800), (3080, 940), (3150, 455), (3500, 550)]),
}


def split():
    im = cv2.imread(SRC)
    f = im.astype(np.float32)
    V = f.mean(2)
    Gr = np.hypot(cv2.Sobel(V, cv2.CV_32F, 1, 0), cv2.Sobel(V, cv2.CV_32F, 0, 1))
    bgc = ((np.abs(V - 185) < 14) & (Gr < 40) & (np.abs(f[..., 2] - f[..., 1]) < 12)).astype(np.uint8)
    n, lab = cv2.connectedComponents(bgc)
    border = set(np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])) - {0}
    bg = np.isin(lab, list(border))
    markers = np.zeros(V.shape, np.int32)
    st = cv2.connectedComponentsWithStats(bgc)[2]
    # big flat backdrop-grey pockets inside the outline are see-through holes (trigger guard, stock, forend)
    inner = np.isin(lab, [i for i in range(1, n) if i not in border and st[i, 4] > 2500
                          and st[i, 0] > 1000])
    markers[cv2.erode((bg | inner).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0] = 1
    names = list(SEEDS)
    for i, name in enumerate(names):
        for x, y in SEEDS[name][1]:
            cv2.circle(markers, (x, y), 5, i + 2, -1)
    ws = cv2.watershed(cv2.bilateralFilter(im, 7, 40, 7), markers.copy())
    # glow is the one material colour tells apart for sure: keep a glow part only where the sheet is red,
    # the rest goes to the nearest black/bone part
    red = (((f[..., 2] - np.maximum(f[..., 1], f[..., 0])) > 30) & (f[..., 2] > 90)).astype(np.uint8)
    red = cv2.dilate(red, np.ones((3, 3), np.uint8))
    lost = np.zeros(V.shape, bool)
    for i, name in enumerate(names):
        if SEEDS[name][0] == GLOW and name not in WINDOWS:
            g = ws == i + 2
            lost |= g & (red == 0)
            ws[g & (red == 0)] = 0
    solid = np.isin(ws, [i + 2 for i, nm in enumerate(names) if SEEDS[nm][0] in (BLACK, BONE)])
    src = np.where(solid, 0, 1).astype(np.uint8)
    _, near = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    idx = np.zeros(near.max() + 1, np.int32)
    idx[near[solid]] = ws[solid]
    ws[lost] = idx[near[lost]]
    parts = {}
    for i, name in enumerate(names):
        m = (ws == i + 2).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        parts[name] = m
    return im, parts


def overlay(im, parts, out):
    COL = {BONE: (235, 235, 235), GLOW: (40, 40, 255), HOLE: (255, 200, 0)}
    rng = np.random.default_rng(3)
    o = im.copy()
    fill = np.zeros_like(im)
    for name, m in parts.items():
        mat = SEEDS[name][0]
        c = COL.get(mat) or tuple(int(v) for v in rng.integers(40, 110, 3))
        fill[m > 0] = c
    o = cv2.addWeighted(im, 0.35, fill, 0.65, 0)
    for name, m in parts.items():
        cs, _ = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(o, cs, -1, (0, 255, 255) if SEEDS[name][0] == BONE else (0, 200, 0), 2)
        for x, y in SEEDS[name][1][:1]:
            cv2.putText(o, name, (x - 20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 0, 255), 2)
    cv2.imwrite(out, o)


# sheet px -> game metres (same mapping as preysight_trace.py: trigger at z -0.0055, bore row at y 0.075)
PPM, TX, BORE = 3899.0, 2970, 484
def to_game(x, y):
    return [round(-0.0055 + (x - TX) / PPM, 5), round(0.075 + (BORE - y) / PPM, 5)]

# the scope is turned (guns.py builds it as lathes from these profiles: an eight-sided hood and rear bell, a
# round tube between), raised so its axis meets the rig's sight line; its bone claws, glows and spikes follow
SCOPE = {'sc_hood', 'sc_tube', 'sc_dial', 'sc_tube2', 'sc_bell', 'sc_lens'}
SCOPE_AXIS = 260                      # sheet row of the scope's axis
# (sheet x, radius px), front to back, read off the sheet and the turntable by hand
SCOPE_HOOD = [(1660, 70), (1648, 70), (1648, 90), (1662, 94), (1790, 94), (1800, 76)]
SCOPE_TUBE = [(1800, 76), (1950, 72), (1960, 50), (2000, 50), (2000, 70), (2060, 70), (2060, 78), (2100, 78), (2100, 70),
              (2180, 70), (2180, 76), (2220, 76), (2220, 70), (2270, 70), (2270, 72), (2360, 72), (2360, 66), (2505, 66)]
SCOPE_BELL = [(2500, 70), (2512, 76), (2780, 92), (2800, 84), (2800, 60)]
# the scope's side outline (sheet x, top row, bottom row), read off the sheet: a slanted front hood, the tube with
# its rings and saddle, the turret, the flared rear bell. guns.py lofts eight-sided sections through these
SCOPE_SECT = [(1672, 150, 205), (1700, 138, 262), (1725, 140, 312), (1745, 142, 334), (1800, 150, 334), (1850, 156, 330),
              (1900, 166, 318), (1940, 186, 306), (1962, 202, 302), (1995, 204, 304), (1997, 183, 312), (2062, 183, 312),
              (2064, 199, 316), (2128, 199, 316), (2130, 196, 312), (2138, 176, 316), (2265, 176, 316), (2270, 210, 312),
              (2370, 210, 316), (2378, 200, 330), (2440, 196, 332), (2470, 196, 340), (2560, 194, 344), (2660, 192, 344),
              (2730, 186, 340), (2775, 182, 330), (2795, 192, 318)]
SCOPE_DIAL = (2310, 265, 48)          # the turret knob on its side: centre x, y, radius px
BODY_SKIP = SCOPE | {'barrel', 'rail', 'trigger', 'mag', 'mag_low'}
# half-width of the black body along the sheet (x px, m), from the turntable; the stock thins toward its foot
HW_X = [(0, .011), (300, .014), (700, .014), (800, .010), (1150, .014), (1500, .016), (2300, .020), (2650, .026),
        (2950, .024), (3150, .017), (3350, .018), (3800, .019), (4080, .017)]
BONE_PEAK = {'skull': .008, 'fe_cres': .0055, 'stk_plate': .0055}

# hand-drawn bone plates (sheet px): smooth curves through the points, (x, y, 1) is a sharp corner (a tip).
# layer lifts a plate over the ones below it; peak is its thickness at the ridge / flat top
def _ellipse(cx, cy, rx, ry, deg, n=20):
    a = np.radians(deg)
    return [(cx + rx * np.cos(t) * np.cos(a) - ry * np.sin(t) * np.sin(a),
             cy + rx * np.cos(t) * np.sin(a) + ry * np.sin(t) * np.cos(a)) for t in np.linspace(0, 2 * np.pi, n, endpoint=False)]


HAND = {
    'skull_main': {'layer': 0, 'peak': .007, 'holes': [_ellipse(2662, 505, 80, 28, -18)], 'outer': [
        (2578, 425), (2620, 404), (2665, 396), (2705, 389), (2718, 376, 1), (2726, 392), (2765, 392),
        (2800, 386), (2850, 370), (2900, 355), (2950, 344), (3000, 335), (3050, 328), (3100, 325), (3150, 326),
        (3200, 331), (3227, 335, 1), (3195, 339), (3150, 347), (3105, 362), (3082, 382), (3070, 402), (3066, 426, 1),
        (3045, 418), (3010, 414), (2975, 412), (2925, 418), (2885, 434), (2864, 455), (2860, 472), (2872, 487),
        (2898, 500), (2914, 507, 1), (2870, 512), (2830, 522), (2805, 542), (2788, 575), (2768, 604), (2732, 627, 1),
        (2722, 600), (2706, 576), (2680, 562), (2650, 566), (2625, 579), (2608, 597), (2600, 620), (2594, 645),
        (2590, 667, 1), (2576, 650), (2558, 627), (2538, 605), (2513, 591), (2485, 586), (2452, 582, 1), (2478, 568),
        (2505, 553), (2525, 535, 1), (2550, 490), (2562, 460), (2572, 440)]},
    'skull_horn': {'layer': 1, 'peak': .006, 'outer': [
        (2468, 428, 1), (2500, 413), (2545, 401), (2585, 389), (2603, 375, 1), (2600, 398), (2590, 422), (2577, 448),
        (2562, 478), (2548, 508), (2541, 520, 1), (2534, 492), (2527, 465), (2513, 445), (2495, 434)]},
    'skull_fin': {'layer': 1, 'peak': .0045, 'outer': [
        (2785, 394), (2850, 367), (2910, 347), (2957, 331, 1), (2947, 343), (2905, 362), (2855, 381), (2815, 397)]},
}
HAND_REPLACES = {'skull', 'top_blade', 'top_blade2'}


def curve(pts, n=8):
    """closed Catmull-Rom curve through the points; a point with a third value is a sharp corner"""
    P = [np.array(p[:2], float) for p in pts]
    S = [len(p) > 2 for p in pts]
    N, out = len(P), []
    for i in range(N):
        p1, p2 = P[i], P[(i + 1) % N]
        p0 = 2 * p1 - p2 if S[i] else P[i - 1]
        p3 = 2 * p2 - p1 if S[(i + 1) % N] else P[(i + 2) % N]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return np.array(out)


def hand_mask(hp, shape):
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.round(curve(hp['outer']) * 4).astype(np.int32)], 1, cv2.LINE_8, 2)
    for h in hp.get('holes', []):
        cv2.fillPoly(m, [np.round(np.array(h) * 4).astype(np.int32)], 0, cv2.LINE_8, 2)
    return m


def circ_smooth(p, sig):
    """gaussian smoothing along a closed ring of points (n, d)"""
    r = max(1, int(3 * sig))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2)
    k /= k.sum()
    pp = np.concatenate([p[-r:], p, p[:r]])
    return np.stack([np.convolve(pp[:, j], k, 'valid') for j in range(p.shape[1])], 1)


def clean_outline(p, k=6):
    n = len(p)
    if n < 16:
        return p
    a = p[(np.arange(n) - k) % n] - p
    b = p[(np.arange(n) + k) % n] - p
    cos = (a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-9)
    tip = np.nonzero(cos > -0.3)[0]                     # the edge turns sharper than ~107 degrees here
    if len(tip):
        d = np.abs(np.arange(n)[:, None] - tip[None, :])
        d = np.minimum(d, n - d).min(1)
    else:
        d = np.full(n, 99)
    w = np.clip(d / k, 0, 1)[:, None]
    return circ_smooth(p, 1.0) * (1 - w) + circ_smooth(p, 3.5) * w


def sculpt(m_all, mask, height, step=10, eps=1.8, soft=1.4, bands=(5, 13, 24, 36), close=0):
    """One material group as polygons with a height (half-width, m) at every vertex: the outline, its holes, and a
    grid of points inside, so guns.py can mesh a smooth curved surface instead of a flat plate."""
    g = cv2.GaussianBlur(mask * 255, (0, 0), soft)
    mm = (g > 127).astype(np.uint8)
    if close:   # no nicks in the edge
        mm = cv2.morphologyEx(mm, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close, close)))
    cs, hi = cv2.findContours(mm, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    din = cv2.distanceTransform(mm, cv2.DIST_L2, 5)
    H, W = mask.shape
    def at(x, y):
        x, y = min(max(int(round(x)), 0), W - 1), min(max(int(round(y)), 0), H - 1)
        return round(float(height[y, x]), 5)
    def ring(c):
        # the pixel outline made clean: pixel steps smoothed away along the edge, tips (sharp turns) kept where
        # they are, then the depth along the edge evened out so the rim doesn't wobble
        q = cv2.approxPolyDP(c, eps, True)[:, 0, :].astype(np.float64)   # straight runs, crisp corners
        hs = np.array([at(x, y) for x, y in q])
        if len(hs) > 6:
            hs = np.minimum(hs, circ_smooth(hs[:, None], 1.5)[:, 0] + 0.0003)
        return [to_game(float(x), float(y)) + [round(float(h), 5)] for (x, y), h in zip(q, hs)]
    out = []
    for i, c in enumerate(cs):
        if hi[0][i][3] != -1 or cv2.contourArea(c) < 150:
            continue
        holes, hids = [], []
        j = hi[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) >= 80:
                holes.append(ring(cs[j])); hids.append(j)
            j = hi[0][j][0]
        x0, y0, w, h = cv2.boundingRect(c)
        pts = []
        for y in range((y0 // step) * step, y0 + h, step):
            for x in range((x0 // step) * step + (step // 2 if (y // step) % 2 else 0), x0 + w, step):
                if 0 <= x < W and 0 <= y < H and din[y, x] >= 42 and cv2.pointPolygonTest(c, (float(x), float(y)), False) > 0 \
                        and not any(cv2.pointPolygonTest(cs[k], (float(x), float(y)), False) >= 0 for k in hids):
                    pts.append(to_game(x, y) + [at(x, y)])
        # two even bands of points just inside the edge, so the rounded shoulder meshes smoothly
        for lvl in bands:
            bc, _ = cv2.findContours((din >= lvl).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
            for q in bc:
                for x, y in (p[0] for p in cv2.approxPolyDP(q, 2.5, True)):
                    if cv2.pointPolygonTest(c, (float(x), float(y)), False) > 0 and \
                            not any(cv2.pointPolygonTest(cs[k], (float(x), float(y)), False) >= 0 for k in hids):
                        pts.append(to_game(x, y) + [at(x, y)])
        out.append({'outer': ring(c), 'holes': holes, 'pts': pts})
    return out


def prof(t, rim=0.18):
    """the body's shoulder: rim at the edge, rounding up to full width at t = 1"""
    t = np.clip(t, 0, 1)
    return rim + (1 - rim) * (1 - (1 - t) ** 2)


def export(parts, out, sight_y=0.142):
    """The gun as sculpted groups in game space. The black body is one continuous mass: its half-width rises from
    the silhouette with a rounded shoulder (never thicker than its local width allows, so spikes stay thin) to the
    turntable's width at each place. Bone plates ride on it as armour, thicker toward their middle; glow sits in
    a shallow groove. Moving parts and the scope are kept apart for guns.py."""
    import json
    H, W = parts['body'].shape
    mat = {n: SEEDS[n][0] for n in parts}
    pick = lambda f: np.any([parts[n] > 0 for n in parts if f(n)], axis=0).astype(np.uint8)
    k5 = np.ones((5, 5), np.uint8)
    hands = {k: hand_mask(v, (H, W)) for k, v in HAND.items()}
    hand_all = np.any(list(hands.values()), axis=0).astype(np.uint8)
    body_parts = lambda n: n not in BODY_SKIP and n not in HAND_REPLACES and not n.startswith('sc_') and mat[n] != HOLE
    U = cv2.dilate(pick(lambda n: body_parts(n) or n == 'barrel') | hand_all, k5)
    U = (cv2.GaussianBlur(U * 255, (0, 0), 4) > 127).astype(np.uint8)
    dt = cv2.distanceTransform(U, cv2.DIST_L2, 5)
    xs = np.arange(W)
    hwx = np.interp(xs, [a for a, _ in HW_X], [b for _, b in HW_X])[None, :].repeat(H, 0)
    yy = np.arange(H)[:, None].repeat(W, 1)
    stock = (xs[None, :] > 3300)
    hwx = np.where(stock, hwx * (1 - 0.5 * np.clip((yy - 450) / 600, 0, 1)), hwx)
    hwx = cv2.GaussianBlur(hwx.astype(np.float32), (0, 0), 25)
    # faceted: from the silhouette the half-width climbs at a fixed slope (a flat chamfer) to the turntable's
    # width, then stays flat - so spikes stay thin blades with a ridge and the body is a flat-sided slab
    B = np.minimum(hwx, 0.0015 + 0.0005 * dt).astype(np.float32)
    B = cv2.GaussianBlur(B, (0, 0), 2.5)          # no pixel crumple in the chamfers
    black = pick(lambda n: body_parts(n) and mat[n] == BLACK)
    bone = pick(lambda n: body_parts(n) and mat[n] == BONE)
    glow = pick(lambda n: body_parts(n) and mat[n] == GLOW)
    # bone: armour on the body, an edge 0.8 mm proud, thickening inward (never more than a quarter of its width)
    bm = cv2.dilate(bone, k5)
    dtb = cv2.distanceTransform(bm, cv2.DIST_L2, 5)
    peak = np.full((H, W), .0045, np.float32)
    for n, v in BONE_PEAK.items():
        peak[cv2.dilate(parts[n], np.ones((25, 25), np.uint8)) > 0] = v
    peak = cv2.GaussianBlur(peak, (0, 0), 6)
    T = cv2.GaussianBlur(np.minimum(peak, 0.0012 + 0.00025 * dtb).astype(np.float32), (0, 0), 2.0)
    under = cv2.GaussianBlur((bm | hand_all).astype(np.float32), (0, 0), 3)      # the body dips a little under its armour
    gm = cv2.dilate(glow, k5)
    res = {'groups': {
        'black': {'mat': BLACK, 'polys': sculpt(None, cv2.dilate(black | bone | hand_all, k5) & (1 - cv2.erode(glow, np.ones((3, 3), np.uint8))), B - 0.002 * under, step=14, bands=(4, 10, 18, 28, 38), eps=2.5)},
        'bone': {'mat': BONE, 'polys': sculpt(None, bm, B + T, soft=2.5, bands=(4, 10, 18, 28, 38), close=7, eps=3.0)},
        'glow': {'mat': GLOW, 'polys': sculpt(None, gm, np.maximum(B - 0.0012, 0.0005))},
    }}
    for k, hp in HAND.items():
        d = cv2.distanceTransform(hands[k], cv2.DIST_L2, 5)
        h = B + 0.0012 * hp['layer'] + cv2.GaussianBlur(np.minimum(hp['peak'], 0.0012 + 0.00025 * d).astype(np.float32), (0, 0), 2.0)
        res['groups']['h_' + k] = {'mat': BONE, 'polys': sculpt(None, hands[k], h.astype(np.float32), eps=1.0, soft=0.8, bands=(3, 8, 14, 20))}
    for g in res['groups'].values():
        g['ang'] = 35
    # magazine: its own little body
    Um = cv2.dilate(pick(lambda n: n in ('mag', 'mag_low')), k5)
    dm = cv2.distanceTransform(Um, cv2.DIST_L2, 5)
    Bm = (0.017 * prof(dm / 30)).astype(np.float32)
    res['groups']['mag_black'] = {'mat': BLACK, 'polys': sculpt(None, cv2.dilate(parts['mag'], k5), Bm), 'moving': 'magazine'}
    ml = cv2.dilate(parts['mag_low'], k5)
    res['groups']['mag_bone'] = {'mat': BONE, 'polys': sculpt(None, ml, Bm + np.minimum(0.003, 0.0008 + 0.25 * cv2.distanceTransform(ml, cv2.DIST_L2, 5) / PPM)), 'moving': 'magazine'}
    # scope: claws and glows hug the turned tube (radius r(x) about its axis), spikes stand up as thin blades
    dy = sight_y - (0.075 + (BORE - SCOPE_AXIS) / PPM)
    prof_x = sorted({p for p in SCOPE_HOOD + SCOPE_TUBE + SCOPE_BELL})
    rx = np.interp(xs, [a for a, _ in prof_x], [b for _, b in prof_x])[None, :].repeat(H, 0)
    surf = np.sqrt(np.clip((0.95 * rx) ** 2 - (yy - SCOPE_AXIS) ** 2, 0, None)) / PPM
    lift = int(round(dy * PPM))
    def raised(m):                     # the scope's pieces move up with it (in sheet px)
        return np.roll(m, -lift, axis=0)
    scb = raised(cv2.dilate(pick(lambda n: n in ('sc_b1', 'sc_b2')), k5))
    surf_r = raised(surf.astype(np.float32))
    dsb = cv2.distanceTransform(scb, cv2.DIST_L2, 5)
    res['groups']['sc_bone'] = {'mat': BONE, 'polys': sculpt(None, scb, surf_r + np.minimum(0.0035, 0.0008 + 0.3 * dsb / PPM), eps=2.6, soft=3.5)}
    scg = raised(cv2.dilate(pick(lambda n: n in ('sc_line', 'sc_glow')), np.ones((3, 3), np.uint8)))
    res['groups']['sc_glow'] = {'mat': GLOW, 'polys': sculpt(None, scg, surf_r + 0.0006)}
    scs = raised(cv2.dilate(pick(lambda n: n in ('sc_spike1',)), k5))   # sc_spike2 is the rear claw's upper blade (style plates)
    res['groups']['sc_black'] = {'mat': BLACK, 'polys': sculpt(None, scs, np.minimum(0.004, 0.6 * cv2.distanceTransform(scs, cv2.DIST_L2, 5) / PPM + 0.0004).astype(np.float32))}
    # flat cut pieces (rail, trigger) and the round barrel
    flat = {}
    for n in ('rail', 'trigger'):
        flat[n] = [{'outer': [r[:2] for r in pg['outer']], 'holes': [[q[:2] for q in h] for h in pg['holes']]}
                   for pg in sculpt(None, cv2.dilate(parts[n], np.ones((3, 3), np.uint8)), B)]
    ys_, xs_ = np.nonzero(parts['barrel'])
    res['flat'] = flat
    cols = [np.nonzero(parts['barrel'][:, x])[0] for x in range(xs_.min() + 20, xs_.max() - 20, 10)]
    hh = np.median([c.max() - c.min() for c in cols if len(c)]) / 2
    yc = np.median([(c.max() + c.min()) / 2 for c in cols if len(c)])
    res['barrel'] = [to_game(xs_.min(), 0)[0], to_game(xs_.max() + 40, 0)[0], to_game(0, yc)[1], hh / PPM]
    g2 = lambda pf: [[to_game(x, 0)[0], r / PPM] for x, r in pf]
    res['scope'] = {'loft': [[to_game(x, 0)[0], to_game(0, (t + b) / 2)[1] + dy, (b - t) / PPM, 0.9 * (b - t) / PPM] for x, t, b in SCOPE_SECT],
                    'axisY': sight_y, 'hood': g2(SCOPE_HOOD), 'tube': g2(SCOPE_TUBE), 'bell': g2(SCOPE_BELL),
                    'dial': [to_game(SCOPE_DIAL[0], 0)[0], to_game(0, SCOPE_DIAL[1])[1] + dy, SCOPE_DIAL[2] / PPM]}
    res['style'] = style_export(parts, mat, hands, body_parts, {'bone': scb, 'glow': scg, 'spike': scs, 'r': rx[0], 'lift': lift})
    json.dump(res, open(out, 'w'), separators=(',', ':'))


# the house style (like GILDED): a black core of a few extruded sections, bone as knife-edged blades on its
# sides or standing out as fins, glow as thin inlays - every outline simplified to clean straight runs
# the scope's rear claw (sheet px): from the low point over the bell up to its tip near (2806, 149)
REAR_CLAW = [(2556, 257), (2610, 224), (2656, 193), (2697, 182), (2747, 168), (2806, 149), (2797, 161), (2775, 184),
             (2750, 200), (2720, 215), (2690, 230), (2650, 244), (2600, 254)]
CORE_SECTIONS = [(0, 520, .012), (520, 2380, .017), (2380, 3180, .021), (3180, 4080, .017)]
FIN_HW = .0035
LEDGE = (.0042, .0032)   # the outer rim's ledge (width, drop) at the 17 mm section
MAG_HW = .012
# sheet class: (material, lift over the surface it lies on, terraces (erode px, extra lift))
LAYERS = {2: ('grey', .0010, ()), 3: ('bone', .0016, ((9, .0015), (20, .0013))), 5: ('dred', .0003, ()), 4: ('glow', .0007, ())}


def classes(parts):
    """the side view's material per pixel, read off the sheet: black body, grey metal (bone parts in shadow),
    light bone, glow, deep red. Which parts are bone comes from the seeds; light vs grey and the red from colour"""
    im = cv2.imread(SRC)
    f = cv2.GaussianBlur(im, (0, 0), 1.2).astype(np.float32)
    V = f.mean(2)
    rd = f[..., 2] - np.maximum(f[..., 1], f[..., 0])
    known = np.any([parts[n] > 0 for n in parts if n != 'holes'], axis=0)
    bg = ~known | (parts['holes'] > 0)
    glow = (rd > 60) & (f[..., 2] > 150)
    glow = cv2.morphologyEx(glow.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
    dred = (rd > 35) & (f[..., 2] > 70) & ~glow
    isb = np.any([parts[n] > 0 for n in parts if SEEDS[n][0] == BONE], axis=0)
    cls = np.ones(V.shape, np.uint8)
    cls[isb & (V >= 50)] = 2
    cls[isb & (V >= 150)] = 3
    cls[dred] = 5
    cls[glow] = 4
    cls[bg] = 0
    st = np.stack([cv2.GaussianBlur((cls == k).astype(np.float32), (0, 0), 1.5) for k in range(6)])
    return st.argmax(0).astype(np.uint8)


GRIP_HW = .014



def style_export(parts, mat, hands, body_parts, scope):
    """the side view exactly as drawn: the silhouette is a black core (a few flat-sided sections, thin fins where
    it narrows), every colour region of the sheet a flat plate on it, light bone stepped up in terraces"""
    H, W = parts['body'].shape
    pick = lambda f: np.any([parts[n] > 0 for n in parts if f(n)], axis=0).astype(np.uint8)
    def poly(m, eps, min_area=250, hole_area=600):
        cs, hi = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        out = []
        for i, c in enumerate(cs):
            if hi[0][i][3] != -1 or cv2.contourArea(c) < min_area:
                continue
            holes = []
            j = hi[0][i][2]
            while j != -1:
                if cv2.contourArea(cs[j]) >= hole_area:
                    holes.append([to_game(*p[0]) for p in cv2.approxPolyDP(cs[j], eps, True)])
                j = hi[0][j][0]
            ap = cv2.approxPolyDP(c, eps, True)
            pts = [to_game(*p[0]) for p in ap]
            if len(pts) >= 3:
                out.append({'pts': pts, 'holes': holes, 'x': float(c[:, 0, 0].mean()), 'pp': [tuple(p[0]) for p in ap]})
        return out
    cls = classes(parts)
    magm = cv2.dilate(pick(lambda n: n in ('mag', 'mag_low')), np.ones((3, 3), np.uint8))
    excl = cv2.dilate(pick(lambda n: n in SCOPE or n.startswith('sc_') or n in ('rail', 'trigger', 'barrel')),
                      np.ones((3, 3), np.uint8)) | magm
    xs = np.arange(W)[None, :]
    yy = np.arange(H)[:, None]
    def region(sil, hwmap_fn):
        sil = cv2.morphologyEx(sil, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        core = cv2.morphologyEx(sil, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
        hwm = hwmap_fn(core)
        hwm[(sil > 0) & (core == 0)] = FIN_HW
        sec, plates = [], []
        # outer edges (onto anything thinner: the air, a fin, a narrower section) are cut back in a broad flat 45 deg
        # facet, so the body reads as a cut shape rather than a slab; plates on those edges lie on the same facet
        edge = {}
        def dmap(v):
            if v not in edge:
                edge[v] = cv2.distanceTransform((hwm >= v - 1e-6).astype(np.uint8), cv2.DIST_L2, 3)
            return edge[v]
        def piece(m, base, v, rec):
            """m at half-width base on zone v: one flat prism, or (when it reaches an outer edge) a rim a step lower
            all round and the face inside it at full width - a cut ledge, flat planes only"""
            eps, mn, ho = rec.pop('_eps', 1.5), rec.pop('_min', 60), rec.pop('_hole', 80)
            key = 'hw' if 'hw' in rec else 'hw2'
            layers = [(m, base)]
            if v > FIN_HW + 1e-6 and m.sum() > 0:
                k = min(1.0, float(v) / .017)
                cpx, drop = LEDGE[0] * PPM * k, LEDGE[1] * k
                d = dmap(v)
                if d[m > 0].min() < cpx:
                    face = cv2.morphologyEx((m & (d >= cpx)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
                    layers = [(m, base - drop), (face, base)]
                    eps, mn = max(eps, 2.0), max(mn, 120)
            out = []
            for mm, h in layers:
                for p in poly(mm, eps, mn, ho):
                    out.append(dict(rec, pts=p['pts'], holes=p['holes'], **{key: float(h)}))
            return out
        for v in sorted(set(np.unique(hwm)) - {0}):
            m = cv2.morphologyEx((hwm == v).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            for r in piece(m, float(v), v, {'hw': float(v), 'bev': .003 if v > .01 else .0012, '_eps': 2.0, '_min': 150, '_hole': 300}):
                sec.append(r)
        # colour regions on each width zone; light bone in up to three terraces (the skull's relief)
        for k, (mname, lift, steps) in LAYERS.items():
            mk = ((cls == k) & (sil > 0)).astype(np.uint8)
            for v in sorted(set(np.unique(hwm)) - {0}):
                m = mk & (hwm == v)
                if m.sum() < 60:
                    continue
                for r in piece(m, float(v) + lift, v, {'mat': mname, 'hw2': float(v) + lift, 'solid': 1}):
                    plates.append(r)
                up = lift
                for er, dz in steps:
                    me = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * er + 1, 2 * er + 1)))
                    up += dz
                    if me.sum() < 60:
                        continue
                    for r in piece(me, float(v) + up, v, {'mat': mname, 'hw2': float(v) + up, 'solid': 1, '_min': 150}):
                        plates.append(r)
        return sec, plates
    def body_hw(core):
        hwm = np.zeros((H, W), np.float32)
        for x0, x1, hw in CORE_SECTIONS:
            hwm[(core > 0) & (xs >= x0) & (xs < x1)] = hw
        hwm[(core > 0) & (xs > 2950) & (xs < 3450) & (yy > 690)] = GRIP_HW
        return hwm
    sec, plates = region(((cls > 0) & (excl == 0)).astype(np.uint8), body_hw)
    msec, mplates = region(((cls > 0) & (magm > 0)).astype(np.uint8), lambda core: (core > 0).astype(np.float32) * MAG_HW)
    # scope: claws as solid plates through the tube, glow on it, spikes standing up
    rr = lambda x: float(scope['r'][min(max(int(x), 0), W - 1)]) / PPM
    # nothing rises over the tube (it would block the view on the way into the scope)
    yy = np.arange(H)[:, None]
    ax = SCOPE_AXIS - scope['lift']
    top = np.interp(np.arange(W), [a for a, _, _ in SCOPE_SECT], [t for _, t, _ in SCOPE_SECT], left=0, right=0)
    over = np.zeros((H, W), np.uint8)   # claws and spikes stand over the tube as drawn (the eyepiece view is a full overlay)
    for k in ('bone', 'glow', 'spike'):
        scope[k] = scope[k] * (1 - over)
    # the scope's claws and lit glass from their hand-seeded parts (clean outlines), wrapped on the lofted tube
    lifted = lambda names: np.roll(cv2.morphologyEx(pick(lambda n: n in names), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)), -scope['lift'], axis=0)
    glow_px = np.roll((cls == 4).astype(np.uint8), -scope['lift'], axis=0)
    for names, mname, lift, eps in (({'sc_b1', 'sc_b2'}, 'bone', .0016, 2.0), ({'sc_lens'}, 'dred', .0006, 2.0),
                                    ({'sc_line', 'sc_glow'}, 'glow', .0012, 1.5), ({'sc_spike2'}, 'grey', .0010, 2.0)):
        m = lifted(names)
        if mname == 'grey':
            # the rear claw's whole blade, traced by hand from the sheet: it sweeps up and back to a point over the bell
            claw = np.zeros((H, W), np.uint8)
            cv2.fillPoly(claw, [np.array(REAR_CLAW, np.int32)], 1)
            m = m | np.roll(claw, -scope['lift'], axis=0)
        for p in poly(m, eps, 60, 80):
            r = rr(p['x']) * 0.95
            plates.append({'mat': mname, 'pts': p['pts'], 'holes': p['holes'], 'hw2': r + lift, 'cx': r + lift, 'tube': r,
                           'fin': .0035 if mname in ('bone', 'grey') else .0006})
        if mname == 'dred':      # the bright slit in the glass
            for p in poly(m & glow_px, 1.5, 60, 80):
                r = rr(p['x']) * 0.95
                plates.append({'mat': 'glow', 'pts': p['pts'], 'holes': [], 'hw2': r + .0012, 'cx': r + .0012, 'tube': r})
    # bone terraces on the claws
    m = cv2.erode(lifted({'sc_b1', 'sc_b2'}), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
    for p in poly(m, 2.0, 150, 80):
        r = rr(p['x']) * 0.95
        plates.append({'mat': 'bone', 'pts': p['pts'], 'holes': p['holes'], 'hw2': r + .003, 'cx': r + .003, 'tube': r, 'fin': .005})
    for p in poly(scope['spike'], 3, 150):
        plates.append({'mat': 'black', 'pts': p['pts'], 'cx': 0, 't': .003, 'e': .0008, 'd': .0025})
    return {'core': sec, 'plates': plates, 'mag': {'core': msec, 'plates': mplates}, 'scope': 1, 'axisY': 0.142}


if __name__ == '__main__':
    im, parts = split()
    overlay(im, parts, sys.argv[1])
    if len(sys.argv) > 2:
        np.savez_compressed(sys.argv[2], **parts)
    export(parts, __file__.rsplit('/', 1)[0] + '/ref/preysight_parts.json')
