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

# the scope tube is turned (guns.py builds it as a lathe from SCOPE_PROFILE), so its black sections are not
# exported as plates; its bone fins, glows and spikes are, raised with it so its axis meets the rig's sight line
SCOPE_TUBE = {'sc_hood', 'sc_tube', 'sc_dial', 'sc_tube2', 'sc_bell', 'sc_lens'}
SCOPE_RAISE = {'sc_b1', 'sc_b2', 'sc_line', 'sc_glow', 'sc_turret', 'sc_spike1', 'sc_spike2'}
SCOPE_AXIS = 260                      # sheet row of the scope's axis
# (sheet x, radius px) along the tube, front to back, read off the sheet by hand
SCOPE_PROFILE = [(1660, 0), (1660, 60), (1648, 64), (1648, 88), (1662, 92), (1790, 92), (1800, 80), (1950, 72), (1960, 48),
                 (2000, 48), (2000, 70), (2060, 70), (2060, 78), (2100, 78), (2100, 70), (2180, 70), (2180, 76), (2220, 76),
                 (2220, 70), (2270, 70), (2270, 72), (2360, 72), (2360, 66), (2500, 66), (2510, 72), (2790, 92), (2800, 80), (2800, 0)]
SCOPE_DIAL = (2310, 265, 48)          # the turret knob on its side: centre x, y, radius px


KNIFE = {'spk1', 'spk2', 'spk3', 'top_blade', 'top_blade2', 'stk_spike', 'fe_spike', 'sc_spike1', 'sc_spike2', 'guard'}
FLAT = {'barrel', 'rail', 'trigger', 'mag', 'mag_low'}


def carve_px(name, mat):
    """How far in from the outline a part's top face starts (sheet px; 0 = a flat plate)."""
    if mat == GLOW or name in FLAT:
        return 0
    if name in KNIFE:
        return 14
    if name in ('sc_b1', 'sc_b2'):
        return 10
    return 30 if mat == BLACK else 22


def export(parts, out, sight_y=0.142):
    """Each part as clean polygons in game space: [z, y] outer rings with their holes. The mask is grown 2 px
    (neighbours overlap a little, so no light shows between plates), softened and simplified, so the outline
    is the artist's ink line without pixel steps."""
    import json
    dy = sight_y - (0.075 + (BORE - SCOPE_AXIS) / PPM)
    res = {'parts': {}, 'scope': {'axisY': sight_y, 'profile': [[to_game(x, 0)[0], r / PPM] for x, r in SCOPE_PROFILE],
                                  'dial': [to_game(SCOPE_DIAL[0], 0)[0], to_game(0, SCOPE_DIAL[1])[1] + dy, SCOPE_DIAL[2] / PPM]},
           'scopeRaise': dy}
    k = np.ones((5, 5), np.uint8)
    for name, m in parts.items():
        mat = SEEDS[name][0]
        if mat == HOLE or name in SCOPE_TUBE:
            continue
        g = cv2.GaussianBlur(cv2.dilate(m * 255, k), (0, 0), 1.6)
        cs, hi = cv2.findContours((g > 127).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        polys = []
        lift = dy if name in SCOPE_RAISE else 0.0
        mm = (g > 127).astype(np.uint8)
        W = carve_px(name, mat)
        ics, ihi = [], None
        if W:
            dt = cv2.distanceTransform(mm, cv2.DIST_L2, 5)
            ics, ihi = cv2.findContours((cv2.GaussianBlur((dt >= W).astype(np.uint8) * 255, (0, 0), 1.5) > 127).astype(np.uint8),
                                        cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        conv = lambda c, e=1.8: [[z, round(y + lift, 5)] for z, y in (to_game(*p[0]) for p in cv2.approxPolyDP(c, e, True))]
        for i, c in enumerate(cs):
            if hi[0][i][3] != -1 or cv2.contourArea(c) < 150:
                continue
            holes, hole_ids = [], []
            j = hi[0][i][2]
            while j != -1:
                if cv2.contourArea(cs[j]) >= 120:
                    holes.append(conv(cs[j])); hole_ids.append(j)
                j = hi[0][j][0]
            # the top face: the part shrunk by its carve width - guns.py raises it and joins it to the outline
            # with one even slope, a wide chamfer all round (narrow parts come to a knife edge)
            inner = []
            if W:
                for kk, ic in enumerate(ics):
                    if cv2.contourArea(ic) < 60:
                        continue
                    q = ic[0][0]
                    if cv2.pointPolygonTest(c, (float(q[0]), float(q[1])), False) > 0 and \
                            not any(cv2.pointPolygonTest(cs[h], (float(q[0]), float(q[1])), False) >= 0 for h in hole_ids if ihi[0][kk][3] == -1):
                        inner.append(conv(ic, 1.5))
            polys.append({'outer': conv(c), 'holes': holes, 'inner': inner})
        if polys:
            res['parts'][name] = {'mat': mat, 'polys': polys}
    json.dump(res, open(out, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    im, parts = split()
    overlay(im, parts, sys.argv[1])
    if len(sys.argv) > 2:
        np.savez_compressed(sys.argv[2], **parts)
    export(parts, __file__.rsplit('/', 1)[0] + '/ref/preysight_parts.json')
