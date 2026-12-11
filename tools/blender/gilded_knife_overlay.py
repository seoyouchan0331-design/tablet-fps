"""
Draw gilded_knife_trace.json over the side view it was traced from, to check
the trace by eye:
  python3 -I tools/blender/gilded_knife_overlay.py tools/blender/gilded_knife_trace.json tools/blender/ref/gilded_knife_design.jpg out.png
"""
import cv2, json, math, sys
import numpy as np

T = json.load(open(sys.argv[1]))
im = cv2.imread(sys.argv[2])
tip, pom = T['image']['tip'], T['image']['pommel']
ang = math.degrees(math.atan2(pom[1] - tip[1], pom[0] - tip[0]))
M = cv2.getRotationMatrix2D(tuple(tip), ang, 1.0)
r = cv2.warpAffine(im, M, (im.shape[1], im.shape[0]), flags=cv2.INTER_CUBIC, borderValue=(40, 38, 38))
L = int(math.hypot(pom[0] - tip[0], pom[1] - tip[1]))
S = 3
crop = r[tip[1] - 100:tip[1] + 100, tip[0] - 20:tip[0] + L + 20]
crop = cv2.resize(crop, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
P = lambda x, y: (int((x + 20) * S), int((100 - y) * S))
def poly(pts, col):
    pts = [P(p[0], p[1]) for p in pts]
    cv2.polylines(crop, [np.array(pts, np.int32)], True, col, 1, cv2.LINE_AA)
for b in T['blade']: poly(b['pts'], (255, 255, 0))
poly(T['tang']['pts'], (255, 0, 255))
for k in ('body', 'upper_plate', 'lobe'): poly(T[k]['pts'], (0, 255, 0))
for g in T['gold']: poly(g['pts'], (0, 0, 255))
for g in T['steel']: poly(g['pts'], (255, 128, 0))
R = T['ring']
for k, col in (('hole', (255, 255, 255)), ('lip', (0, 200, 255)), ('glow', (0, 255, 255)), ('hub', (0, 255, 0))):
    cv2.circle(crop, P(*R['c']), int(R[k] * S), col, 1, cv2.LINE_AA)
cv2.imwrite(sys.argv[3], crop)
