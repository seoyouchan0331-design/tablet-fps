"""
Read the SALTWORKS top-view plan (the user's concept image, 1670 x 940 = 230 x 130 m)
into clean building rectangles on a 1 m grid for src/arena/saltworks.js
(BLDG: buildings and walls), inside the island drawn by hand below.
The image is a painting: its blocks have soft edges, drawn outlines and specks.
A pixel-exact trace turns those into slivers, notches and stray boxes, so each
mask is cleaned (majority at 1 m, opened, specks dropped) and every connected
block is fitted with a few axis rectangles.

Run:  python3 tools/saltworks/rects.py <top-view.png> [preview.png]
      (needs numpy, scipy, pillow)
Writes src/arena/saltworks-rects.js.
"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

src = sys.argv[1]
W_M, D_M = 230, 130
im = np.asarray(Image.open(src).convert('RGB').resize((1670, 940))).astype(int)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
lum = (r + g + b) / 3
# per pixel: paving (light, neutral), warm (sites, roofs), planters, CT blue, water; the rest is dark
paving = (lum >= 150) & (b - r < 18)
warm = (r > 150) & (r - b > 40)
green = (g > r + 10) & (g > b) & (lum < 120)
ctblue = (b > 150) & (r < 60)
water = (b - r > 35) & (lum > 45) & (lum < 130) & (g > r + 15)
light = (paving | warm | green | ctblue).astype(float)

# 1 m cells: the share of light / water pixels in each
H, W = lum.shape
def cells(mask):
    out = np.zeros((D_M, W_M))
    for k in range(D_M):
        for i in range(W_M):
            out[k, i] = mask[k * H // D_M:(k + 1) * H // D_M, i * W // W_M:(i + 1) * W // W_M].mean()
    return out
lf, wf = cells(light), cells(water.astype(float))

# ---- drawn by hand from the top view: the island's ground, the harbour water, the piers
# [x0, x1, z0, z1] in metres (x east, z south). The painting's cliff rocks have its roofs'
# colour, so the island's outline cannot be read off it.
ISLAND = [
    [-112, -48, -31, 4.5], [-80, -40, -36, -31], [-66, -58, -44, -36],  # the A quay, the crane pier
    [-48, 62, -46, 18], [-33, -6, -58, -46], [-6, 24, -64, -46], [24, 44, -58, -46], [40, 55, -56, -36],  # mid, B, the CT side
    [55, 66, -20, 18], [60, 92, 12, 31],  # on to C, the street under it
    [-84, -48, 22, 54], [-48, -5, 15, 57], [-5, 18, 15, 64], [18, 58, 15, 57], [58, 60, 15, 31],  # the T side
]
HARBOUR = [[-112, -80, -48, -31], [-80, -48, -48, -36], [-112, -105, -31, -8], [-112, -48, 4.5, 22]]
PIERS = [[-107, -104, 4, 11], [-95, -92, 4, 11], [-80, -77, 4, 11], [-69, -66, 4, 11],
         [-111, -105, -29, -25], [-111, -105, -21, -17], [-111, -105, -14, -10], [-66, -58, -44, -36]]


def rect_mask(lst):
    m = np.zeros((D_M, W_M), bool)
    for x0, x1, z0, z1 in lst:
        m[int(np.floor(z0 + D_M / 2)):int(np.ceil(z1 + D_M / 2)), int(np.floor(x0 + W_M / 2)):int(np.ceil(x1 + W_M / 2))] = True
    return m


island = rect_mask(ISLAND) & ~(rect_mask(HARBOUR) & ~rect_mask(PIERS))
walk = (lf >= 0.3) & island
building = island & ~walk & ~rect_mask(PIERS)
# drawn outlines are 1 m lines: opening with 2 x 2 drops them; specks under 6 m2 go
building = nd.binary_opening(building, np.ones((2, 2)))
lab, n = nd.label(building)
building = np.isin(lab, [i + 1 for i, s in enumerate(nd.sum(building, lab, range(1, n + 1))) if s >= 6])
# 1 m slits between two blocks (a drawn outline between roofs, not a lane): closed
building |= nd.binary_closing(building, np.ones((1, 3))) | nd.binary_closing(building, np.ones((3, 1)))
building &= island
# paving pockets under 12 m2 walled in by buildings: part of the block
walk = island & ~building
lab, n = nd.label(walk)
building |= np.isin(lab, [i + 1 for i, s in enumerate(nd.sum(walk, lab, range(1, n + 1))) if s < 12])


def fit(mask, fill=0.82, min_cells=4):
    """Axis rectangles covering each connected block of mask (cells), [i0, i1, k0, k1)."""
    out = []
    lab, n = nd.label(mask)
    for sl in nd.find_objects(lab):
        comp = (lab[sl] > 0) & mask[sl]
        split(comp, sl[1].start, sl[0].start, fill, min_cells, out, 0)
    return out


def split(m, i0, k0, fill, min_cells, out, depth):
    ks, is_ = np.nonzero(m)
    if len(ks) < min_cells:
        return
    a, b_, c, d = is_.min(), is_.max() + 1, ks.min(), ks.max() + 1
    m = m[c:d, a:b_]
    i0, k0 = i0 + a, k0 + c
    tot = m.sum()
    if tot / m.size >= fill or depth > 40:
        out.append((i0, i0 + m.shape[1], k0, k0 + m.shape[0]))
        return
    # the cut that leaves the least empty space in the two halves' boxes
    best = None
    for axis in (0, 1):
        for cut in range(1, m.shape[axis]):
            p, q = (m[:cut], m[cut:]) if axis == 0 else (m[:, :cut], m[:, cut:])
            waste = 0
            for part in (p, q):
                kk, ii = np.nonzero(part)
                if len(kk):
                    waste += (kk.max() - kk.min() + 1) * (ii.max() - ii.min() + 1) - len(kk)
            if best is None or waste < best[0]:
                best = (waste, axis, cut)
    _, axis, cut = best
    if axis == 0:
        split(m[:cut], i0, k0, fill, min_cells, out, depth + 1)
        split(m[cut:], i0, k0 + cut, fill, min_cells, out, depth + 1)
    else:
        split(m[:, :cut], i0, k0, fill, min_cells, out, depth + 1)
        split(m[:, cut:], i0 + cut, k0, fill, min_cells, out, depth + 1)


to_world = lambda rc: [rc[0] - W_M // 2, rc[1] - W_M // 2, rc[2] - D_M // 2, rc[3] - D_M // 2]
BLDG = [to_world(x) for x in fit(building, 0.97, 4)]

dst = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'arena', 'saltworks-rects.js')
with open(dst, 'w') as f:
    f.write('// generated by tools/saltworks/rects.py from the top-view concept: [x0, x1, z0, z1] in metres\n')
    for name, lst in (('ISLAND', ISLAND), ('HARBOUR', HARBOUR), ('PIERS', PIERS), ('BLDG', BLDG)):
        f.write(f'export const {name} = [\n')
        for j in range(0, len(lst), 6):
            f.write('  ' + ' '.join(f'[{a:g}, {b_:g}, {c:g}, {d:g}],' for a, b_, c, d in lst[j:j + 6]) + '\n')
        f.write('];\n')
print('wrote', dst, len(BLDG), 'building rects')

if len(sys.argv) > 2:
    S = 6
    base = Image.open(src).convert('RGB').resize((W_M * S, D_M * S))
    dr = ImageDraw.Draw(base, 'RGBA')
    px = lambda x, z: ((x + W_M / 2) * S, (z + D_M / 2) * S)
    for col, lst in (((255, 0, 255, 110), BLDG),):
        for x0, x1, z0, z1 in lst:
            dr.rectangle([px(x0, z0), px(x1, z1)], fill=col, outline=col[:3] + (255,))
    base.save(sys.argv[2])
