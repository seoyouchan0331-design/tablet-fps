"""
The butterfly knife's first-person motions, keyed in Blender and baked for the game.

  node tools/butterfly-poses.mjs > /tmp/bf_poses.json
  blender -b -P tools/blender/butterfly_anim.py -- /tmp/bf_poses.json

Writes src/weapons/models/butterfly-anim.json (every clip sampled at 60 Hz) and
tools/blender/butterfly_anim.blend (the rig, one Action per clip: open it,
pick the action on "Hand" and edit the curves in the Graph Editor; then run
this script with --from-blend to bake what is in the file instead of the
keys below).

The scene is the view camera's own space (three.js: x right, y up, -z ahead):
the Blender camera sits at the origin looking down -Z, 60 deg tall, 16:9.
Channels, all on the empty "Hand":
  location             where pin a is
  rotation_quaternion  how handle a (the one in the fist) is turned
  ["s"]                the blade against handle a (0 open, pi shut)
  ["b"]                handle b against the blade (0 open, pi shut)
A real balisong's parts turn only half a turn each, so s and b stay in 0..pi.
A swing is keyed to arrive at speed (a "hit": the curve runs straight into the
key, nothing eases it out) and knock back a little off the stop.
"""
import bpy, json, math, sys, os

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_JSON = os.path.join(ROOT, 'src/weapons/models/butterfly-anim.json')
OUT_BLEND = os.path.join(ROOT, 'tools/blender/butterfly_anim.blend')
FPS = 60
PI = math.pi
from_blend = '--from-blend' in args
if from_blend:
    GSTEPS = json.loads(bpy.data.texts['finger_steps'].as_string())

if not from_blend:
    POSES = json.load(open(args[0]))
    MODEL = json.load(open(os.path.join(ROOT, 'src/weapons/models/butterfly.json')))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720

    # the view camera
    cam = bpy.data.objects.new('ViewCam', bpy.data.cameras.new('ViewCam'))
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle = math.radians(60)
    cam.data.clip_start = 0.005
    sc.collection.objects.link(cam)
    sc.camera = cam

    def empty(name, parent=None, loc=(0, 0, 0)):
        o = bpy.data.objects.new(name, None)
        o.empty_display_size = 0.02
        o.parent = parent
        o.location = loc
        sc.collection.objects.link(o)
        return o

    def drive(obj, path, idx, src, prop, expr='var'):
        d = obj.driver_add(path, idx).driver
        d.type = 'SCRIPTED'
        v = d.variables.new()
        v.name = 'var'
        v.targets[0].id = src
        v.targets[0].data_path = f'["{prop}"]'
        d.expression = expr

    hand = empty('Hand')
    hand.rotation_mode = 'QUATERNION'
    hand['s'] = 0.0
    hand['b'] = 0.0
    hand['a'] = 0.0
    for prop in ('s', 'a', 'b'):
        hand.id_properties_ui(prop).update(min=-30.0, max=30.0)
    # the knife turns with s about pin a (and is drawn half as big again, as in the game)
    knife = empty('Knife', hand)
    knife.rotation_mode = 'XYZ'
    knife.scale = (1.5,) * 3
    drive(knife, 'rotation_euler', 0, hand, 's')
    pa, pb = MODEL['pins']['a'], MODEL['pins']['b']
    ha = empty('HandleA', knife)  # stays in the fist: turned back by -s
    drive(ha, 'rotation_euler', 0, hand, 'a')
    hb = empty('HandleB', knife, [pb[i] - pa[i] for i in range(3)])
    drive(hb, 'rotation_euler', 0, hand, 'b')

    def mesh(name, part, parent, origin):
        verts = part['positions']
        v = [(verts[i] - origin[0], verts[i + 1] - origin[1], verts[i + 2] - origin[2]) for i in range(0, len(verts), 3)]
        ix = part['indices']
        f = [tuple(ix[i:i + 3]) for i in range(0, len(ix), 3)]
        me = bpy.data.meshes.new(name)
        me.from_pydata(v, [], f)
        o = bpy.data.objects.new(name, me)
        o.parent = parent
        sc.collection.objects.link(o)

    for mat, part in MODEL['blade'].items():
        mesh(f'blade.{mat}', part, knife, pa)
    for mat, part in MODEL['a'].items():
        mesh(f'a.{mat}', part, ha, pa)
    for mat, part in MODEL['b'].items():
        mesh(f'b.{mat}', part, hb, pb)

    # ---------- the clips ----------
    # S: the blade's own turn in the hand (absolute; a whole-knife twirl turns it
    # round and round). a: handle a against the blade (0 open, -pi shut).
    # b: handle b against the blade (0 open, pi shut). While the fist holds
    # handle a still, a = A - S with A where handle a lies (a whole turn of a
    # twirl moves A on by 2 pi).
    class Clip:
        def __init__(self, shut=False):
            self.h, self.s, self.a, self.b = [], [], [], []
            self.g = [(0, 'fist')]  # the hand's fingers (a step at each key)
            self.A = 0.0  # where the fist holds handle a
            self.cur = PI if shut else 0.0  # the blade, against A
            self.S(0, self.A + self.cur); self.a.append((0, -self.cur, False)); self.B(0, PI if shut else 0)
            self.smooth = False  # hand keys on smooth (unclamped) curves: the wrist never stops at a key
        def G(self, t, pose):
            self.g.append((t, pose))
        def H(self, t, pose, p=None, hit=False):
            self.h.append((t, pose, p, hit))
        def S(self, t, v, hit=False):
            self.s.append((t, v, hit))
        def B(self, t, v, hit=False):
            self.b.append((t, v, hit))
        def held(self, t, rel, hit=False):
            """The blade at `rel` against the handle in the fist (0 open, pi shut)."""
            self.S(t, self.A + rel, hit)
            self.a.append((t, -rel, hit))
            self.cur = rel
        # the blade swings to `to` against handle a and knocks back `knock` off the stop
        def swing(self, t0, to, d, knock=0.14):
            frm = self.cur
            self.held(t0, frm)
            self.held(t0 + d, to, True)
            back = -knock if to > frm else knock
            self.held(t0 + d + 0.035, to + back)
            self.held(t0 + d + 0.07, to)
        def swingB(self, t0, frm, to, d, knock=0.14):
            self.B(t0, frm)
            self.B(t0 + d, to, True)
            self.B(t0 + d + 0.035, to + (-knock if to > frm else knock))
            self.B(t0 + d + 0.07, to)
        def _flip(self, t0, t1, fn):
            """Key the blade and both handles every frame from fn(time since t0) ->
            (blade, handle b), both absolute against the fist's handle: exact
            curves, so handle b can carry straight on round while the blade stops."""
            n = max(2, int(round((t1 - t0) * FPS)))
            for k in range(n + 1):
                tau = (t1 - t0) * k / n
                th, ph = fn(tau)
                self.S(t0 + tau, self.A + th)
                self.a.append((t0 + tau, -th, False))
                self.B(t0 + tau, min(PI, max(0.0, ph - th)))
        # a rollover shut. The wrist throws blade and handle b up together; the
        # blade stops dead on its pin after half a turn (a small knock), handle b
        # flies straight on round, slowing a little, and slaps onto handle a
        def close(self, t0, d=0.085, pose='palm', knock=0.14):
            w = 2 * PI / d  # the blade's speed as it hits the stop
            T = 0.625 * d  # handle b's second half: in at 0.6 of that speed
            dec = 0.4 * w / T
            kb = min(knock, 0.1) * 0.6
            bump = lambda x: kb * math.sin(PI * x / 0.06) if 0 <= x < 0.06 else 0.0
            def fn(tau):
                if tau <= d:
                    th = PI * (tau / d) ** 2
                    return th, th
                x = tau - d
                th = PI - bump(x)
                ph = PI + w * x - 0.5 * dec * x * x if x <= T else 2 * PI - bump(x - T)
                return th, ph
            self._flip(t0, t0 + d + T + 0.06, fn)
            self.cur = PI
            self.G(t0, 'bfSafe'); self.G(t0 + d + 0.3 * T, 'bfFlick'); self.G(t0 + d + T, 'fist')  # pinch, open for handle b, caught
            self.H(t0 + d, pose)
        # a rollover open: handle b drops out and round, picking up speed, catches
        # the blade up and carries it round with it; the blade knocks on its stop
        # with handle b home in the fist
        def open(self, t0, d=0.085, pose='palmL', knock=0.14):
            T1 = 1.1 * d  # long enough that the whip tops out near the close's speed
            acc = 2 * PI / (T1 * T1)
            v1 = acc * T1
            T2 = PI / v1
            kb = min(knock, 0.1) * 0.6
            def fn(tau):
                if tau <= T1:
                    return PI, 2 * PI - 0.5 * acc * tau * tau
                if tau <= T1 + T2:
                    ph = PI - v1 * (tau - T1)
                    return ph, ph
                x = tau - T1 - T2
                th = kb * math.sin(PI * x / 0.06) if x < 0.06 else 0.0
                return th, th
            self._flip(t0, t0 + T1 + T2 + 0.06, fn)
            self.cur = 0.0
            self.G(t0, 'bfSafe'); self.G(t0 + 0.3 * T1, 'bfFlick'); self.G(t0 + T1 + T2, 'fist')  # let go, open, caught
            self.H(t0 + d, pose)
        # the whole knife spun round the finger: every part keeps its place on the others
        def twirl(self, t0, t1, turns):
            self.S(t0, self.A + self.cur)
            self.a.append((t0, -self.cur, False))
            self.A -= 2 * PI * turns
            self.G(t0, 'bfTwirl'); self.G(t1, 'fist')
            self.S(t1, self.A + self.cur, True)
            self.a.append((t1, -self.cur, False))
        # after a swing (20% slower than a bare rollover): shut, open, on show, the rest
        # a fan: the open hand lets the whole knife spin round the fingers, the
        # handles flaring apart mid-spin (an X) and closing up again as it is caught
        def fan(self, t0, t1, turns):
            self.S(t0, self.A + self.cur)
            self.A -= 2 * PI * turns
            self.S(t1, self.A + self.cur, True)
            u = lambda k: t0 + (t1 - t0) * k
            self.a += [(t0, -self.cur, False), (u(0.3), -0.85, False), (u(0.7), -0.4, False), (t1, -self.cur, False)]
            self.B(t0, 0); self.B(u(0.3), 1.2); self.B(u(0.7), 0.5); self.B(t1, 0)
            self.G(t0, 'bfTwirl'); self.G(t1 - 0.03, 'fist')
        # a fan from where it is (shut or open) to `shut`: the knife spins round the
        # fingers at a steady rate, flaring into an X (blade across the handles,
        # the handles near opposite) on the way and closing up as it is caught
        def fanX(self, t0, t1, turns, shut, flare=1.0):
            r0, b0 = self.cur, (PI if self.cur > 1 else 0.0)
            r1 = PI if shut else 0.0
            A0 = self.A
            self.A = A0 - 2 * PI * turns
            for u, f, rel, bb in ((0, 0, r0, b0), (0.12, 0.06, None, None), (0.5, 0.5, 1.45, 1.6), (0.88, 0.94, None, None)):
                if rel is None:  # on the way into / out of the X
                    w = 0.45 * flare
                    rel = (r0 if u < 0.5 else r1) * (1 - w) + 1.45 * w
                    bb = (b0 if u < 0.5 else r1) * (1 - w) + 1.6 * w
                elif u == 0.5:
                    rel = r0 + (1.45 - r0) * flare if flare < 1 else 1.45
                    bb = 1.6 * flare + (b0 + r1) / 2 * (1 - flare)
                t = t0 + (t1 - t0) * u
                self.S(t, A0 - 2 * PI * turns * f + rel)
                self.a.append((t, -rel, False))
                self.B(t, bb)
            self.S(t1, self.A + r1, True); self.a.append((t1, -r1, True)); self.B(t1, r1, True)
            self.cur = r1
            self.G(t0, 'bfTwirl'); self.G(t1 - 0.025, 'fist')
        def flourish(self, t0):
            self.close(t0, 0.102)
            self.open(t0 + 0.29, 0.102)
            self.H(t0 + 0.66, 'show')
            self.H(t0 + 1.0, 'idle')

    def cam_pt(u, v, d):  # as butterfly-pose.js scr()
        d *= 1.45
        tan = math.tan(PI / 6)
        return [(u * 2 - 1) * d * tan * 16 / 9, (1 - v * 2) * d * tan, -d]

    C = {}
    # draw: up from below shut, spun once round the finger by the handle in the
    # fist, let go open: it flies round, knocks off the stop and bounces, then
    # snaps home in the fist
    c = C['draw'] = Clip(shut=True)
    c.H(0, 'shut', cam_pt(0.86, 1.25, 0.27)); c.H(0.12, 'show')
    c.twirl(0.06, 0.32, 1)
    c.swingB(0.3, PI, 0, 0.07, 0.6)  # handle b flung out: a big knock
    c.swing(0.34, 0, 0.08, 0.55)  # the blade round: a big bounce off the stop
    c.H(0.34, 'palmL')
    c.held(0.56, 0); c.held(0.6, 0.0)  # snapped home
    c.G(0.29, 'bfFlick'); c.G(0.5, 'bfSafe'); c.G(0.57, 'fist')  # flung open, fingers off it; caught as it settles
    c.H(0.55, 'show'); c.H(0.85, 'idle')

    # the left click combo, after a reference clip: each swing ends in its own
    # return, X fans out right, a rollover shut and open, stood up, back down
    # (a next click within chainAt cuts the return short)
    def ret(c, t0):
        c.H(t0 + 0.12, 'hfanR'); c.fanX(t0 + 0.08, t0 + 0.5, 2, False); c.H(t0 + 0.3, 'hfanR')
        c.H(t0 + 0.55, 'insUp'); c.close(t0 + 0.6, 0.09, 'insUp', 0.1)
        c.open(t0 + 0.82, 0.09, 'show', 0.1)
        c.H(t0 + 1.1, 'show'); c.H(t0 + 1.4, 'idle')
    # one: pulled back low right, a fast thrust at the crosshair, held a moment
    c = C['stab1'] = Clip()
    c.smooth = True
    c.H(0, 'idle'); c.H(0.1, 'v1back'); c.H(0.15, 'v1stab', hit=True); c.H(0.26, 'v1hold'); c.H(0.4, 'guard')
    ret(c, 0.4)
    # two: swung down low left, cut up through the middle, stood up there
    c = C['stab2'] = Clip()
    c.smooth = True
    c.H(0, 'guard'); c.H(0.12, 'v2wind'); c.H(0.17, 'v2cut', hit=True); c.H(0.3, 'v2end')
    ret(c, 0.32)
    # three: carried out left, a flat sweep round through dead ahead and on out right
    c = C['stab3'] = Clip()
    c.smooth = True
    c.H(0, 'v2end'); c.H(0.08, 'v3wind'); c.H(0.13, 'v3mid', hit=True); c.H(0.19, 'v3end'); c.H(0.32, 'guard')
    ret(c, 0.34)
    c = C['heavy'] = Clip()
    # heavy, after a reference clip (times are its own): a twist of the wrist,
    # drawn back low right, driven dead ahead with the left hand on the fist,
    # leaned on; snapped down left for a rollover shut and open over the left
    # palm; to the middle for a long fan, up right, a second fan that shuts;
    # caught upright in the fist, flicked open, the rest
    c.smooth = True
    c.H(0, 'idle'); c.H(0.13, 'hpre'); c.H(0.23, 'hback'); c.H(0.29, 'hthrust', hit=True)
    c.H(0.45, 'hthrust2'); c.H(0.58, 'hthrust2')
    c.H(0.67, 'hlowL')
    c.close(0.7, 0.09, 'hlowL', 0.1); c.H(0.88, 'hlowL2')
    c.open(0.9, 0.09, 'hlowL', 0.1); c.H(1.1, 'hlowL')
    c.H(1.28, 'hmid'); c.fanX(1.16, 1.7, 2, False); c.H(1.55, 'hfanR')
    c.H(1.78, 'hmid'); c.fanX(1.8, 2.3, 2, True); c.H(2.1, 'hfanR')
    c.H(2.38, 'alignV'); c.G(2.3, 'bfFlick')
    c.H(2.48, 'finale', hit=True); c.G(2.46, 'fist')
    c.H(2.6, 'finale2'); c.H(2.72, 'finale2')
    c.open(2.76, 0.1, 'show', 0.1)
    c.H(3.05, 'show'); c.H(3.4, 'idle')

    # inspect, after a reference clip of a real combo, read off its slow motion
    # every 1/60 s of real time (the times below are the reference's):
    # shut lying left, swung up, a flash open and shut, stood up side on; a V
    # open into a long fan on the fingers (the X), shut hanging down, laid
    # left; a second fan into a Y, shut and hidden as the wrist drops; out
    # again lying left, a third fan; rollovers down-left and back; a fan on
    # the diagonal; shut down-left, flicked up open; rollovers stood up; a last
    # spin, everything lined up and snapped shut upright in the fist, held a
    # beat; flicked open; the rest
    c = C['inspect'] = Clip()
    c.smooth = True
    K = 0.07  # small knocks: the reference barely bounces
    c.H(0, 'idle')
    c.close(0.02, 0.08, 'insLeft', K); c.H(0.2, 'insLeft')
    c.H(0.3, 'pUL'); c.H(0.44, 'insUpSide')
    c.open(0.52, 0.09, 'pUL', K)
    c.H(0.8, 'fanPalm'); c.fanX(0.74, 1.42, 2, True); c.H(1.1, 'fanPalm2'); c.H(1.4, 'insDownV')
    c.H(1.55, 'insLeft')
    c.H(1.75, 'fanPalm'); c.fanX(1.58, 2.3, 2, True); c.H(2.05, 'fanY'); c.H(2.28, 'insDown')
    c.H(2.42, 'fistDown')
    c.H(2.53, 'pUL'); c.H(2.64, 'insLeft')
    c.H(2.8, 'fanPalm'); c.fanX(2.66, 2.98, 1, False, 0.7); c.H(3.02, 'insLeftEdge')
    c.close(3.06, 0.07, 'insDown', K)
    c.H(3.26, 'pFlat')
    c.open(3.27, 0.08, 'insLeft', K)
    c.H(3.64, 'diag'); c.fanX(3.48, 3.84, 1, False, 0.8)
    # three even, rolling flips before the last fan (was five crammed into 0.9 s)
    c.close(3.9, 0.11, 'insDown', K); c.H(4.12, 'insDownV')
    c.open(4.3, 0.11, 'insUp', K); c.H(4.52, 'insUpSide')
    c.close(4.68, 0.11, 'insUp', K)
    c.H(5.02, 'fanPalm'); c.fanX(4.94, 5.18, 1, True, 0.9)
    c.H(5.22, 'alignV'); c.G(5.18, 'bfFlick')  # lined up, fingers off it
    c.H(5.32, 'finale', hit=True); c.G(5.3, 'fist')  # snapped into the fist
    c.H(5.44, 'finale2')
    c.H(5.62, 'finale2')  # held a beat, lined up
    c.open(5.66, 0.1, 'show', K)  # flicked open
    c.H(5.95, 'show')
    c.H(6.3, 'idle')

    def fc(act, path, idx=0):
        return act.fcurves.find(path, index=idx) or act.fcurves.new(path, index=idx, action_group='Hand')

    def put(curve, t, v, hit=False, smooth=False):
        k = curve.keyframe_points.insert(t * FPS, v, options={'FAST'})
        k.interpolation = 'BEZIER'
        k.handle_left_type = 'VECTOR' if hit else ('AUTO' if smooth else 'AUTO_CLAMPED')
        k.handle_right_type = 'AUTO' if smooth else 'AUTO_CLAMPED'
        if hit: HITS.setdefault(curve, set()).add(round(t * FPS, 3))

    HITS = {}
    for name, c in C.items():
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        prev = None
        for t, pose, p, hit in sorted(c.h, key=lambda k: k[0]):
            smooth = c.smooth and not hit
            P = POSES[pose]
            loc = p or P['p']
            x, y, z, w = P['q']
            if prev and (w * prev[0] + x * prev[1] + y * prev[2] + z * prev[3]) < 0:
                x, y, z, w = -x, -y, -z, -w
            prev = (w, x, y, z)
            for i in range(3):
                put(fc(act, 'location', i), t, loc[i], hit, smooth)
            for i, v in enumerate((w, x, y, z)):
                put(fc(act, 'rotation_quaternion', i), t, v, hit, smooth)
        for t, v, hit in sorted(c.s, key=lambda k: k[0]):
            put(fc(act, '["s"]'), t, v, hit)
        for t, v, hit in sorted(c.b, key=lambda k: k[0]):
            put(fc(act, '["b"]'), t, v, hit)
        for t, v, hit in sorted(c.a, key=lambda k: k[0]):
            put(fc(act, '["a"]'), t, v, hit)
        for cu in act.fcurves:
            cu.update()
            # update() may reset handles: put the hits back (arrive at speed)
            for k in cu.keyframe_points:
                if round(k.co[0], 3) in HITS.get(cu, ()):
                    k.handle_left_type = 'VECTOR'
            cu.update()

    GSTEPS = {name: sorted(c.g, key=lambda k: k[0]) for name, c in C.items()}
    # the finger steps go in the file too (a text block), so --from-blend keeps them
    bpy.data.texts.new('finger_steps').write(json.dumps(GSTEPS))
    hand.animation_data_create()
    hand.animation_data.action = bpy.data.actions['inspect']
    sc.frame_start, sc.frame_end = 0, int(6.3 * FPS)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

# ---------- bake every action at 60 Hz ----------
POSE_IX = {'fist': 0, 'bfFlick': 1, 'bfSafe': 2, 'bfTwirl': 3}  # the skin's `poses` in knife.js

# Keyed hand poses meet at sharp corners: the wrist slams to a stop at each key
# and starts again, which reads as a stutter between flips. A short Gaussian
# over the baked hand path rounds those corners; near the catch the window
# shrinks so it still lands "딱".
SMOOTH_HAND = {'inspect': (3.0, [5.32], 0.07), 'heavy': (2.5, [0.29, 2.48], 0.06), 'stab1': (2.0, [0.15], 0.05), 'stab2': (2.0, [0.17], 0.05), 'stab3': (2.0, [0.13], 0.05)}  # sigma (frames), sharp times (s), radius (s)

def smooth_hand(P, Q, n, sig, sharp, rad):
    def sg(j):
        d = min((abs(j / FPS - t) for t in sharp), default=9)
        return 0.6 + (sig - 0.6) * min(1.0, d / rad)
    def run(V, k):
        out = []
        for j in range(n):
            sj = sg(j); r = int(3 * sj) + 1
            acc = [0.0] * k; wt = 0.0
            for i in range(max(0, j - r), min(n, j + r + 1)):
                w = math.exp(-0.5 * ((i - j) / sj) ** 2) * (1.0 if sg(i) > 0.6 + 1e-9 or i == j else 0.3)
                wt += w
                for c in range(k): acc[c] += w * V[k * i + c]
            out += [a / wt for a in acc]
        return out
    P2 = run(P, 3); Q2 = run(Q, 4)
    for j in range(n):
        q = Q2[4 * j:4 * j + 4]; l = math.sqrt(sum(v * v for v in q)) or 1
        Q2[4 * j:4 * j + 4] = [v / l for v in q]
    # ends ease back to the keyed path (the blend in and out of the clip)
    for j in range(n):
        u = min(1.0, j / 12, (n - 1 - j) / 12); u = u * u * (3 - 2 * u)
        for c in range(3): P2[3 * j + c] = P[3 * j + c] + (P2[3 * j + c] - P[3 * j + c]) * u
        q = [Q[4 * j + c] + (Q2[4 * j + c] - Q[4 * j + c]) * u for c in range(4)]
        l = math.sqrt(sum(v * v for v in q)) or 1
        Q2[4 * j:4 * j + 4] = [v / l for v in q]
    return [round(v, 5) for v in P2], [round(v, 5) for v in Q2]

out = {'fps': FPS, 'clips': {}}
for act in bpy.data.actions:
    end = max(k.co[0] for cu in act.fcurves for k in cu.keyframe_points)
    n = int(math.ceil(end)) + 1
    def ev(path, idx=0, default=0.0):
        cu = act.fcurves.find(path, index=idx)
        return (lambda f: cu.evaluate(f)) if cu else (lambda f: default)
    loc = [ev('location', i) for i in range(3)]
    rot = [ev('rotation_quaternion', i, 1.0 if i == 0 else 0.0) for i in range(4)]
    fs, fb, fa = ev('["s"]'), ev('["b"]'), ev('["a"]')
    P, Q, S, Bv, Av = [], [], [], [], []
    prev = None
    for j in range(n):
        f = min(j, end)
        P += [round(loc[i](f), 5) for i in range(3)]
        w, x, y, z = (rot[i](f) for i in range(4))
        l = math.sqrt(w * w + x * x + y * y + z * z) or 1
        q = [x / l, y / l, z / l, w / l]  # three.js order
        if prev and sum(a * b for a, b in zip(q, prev)) < 0:
            q = [-v for v in q]
        prev = q
        Q += [round(v, 5) for v in q]
        S.append(round(fs(f), 4))
        Bv.append(round(fb(f), 4))
        Av.append(round(fa(f), 4))
    if act.name in SMOOTH_HAND:
        P, Q = smooth_hand(P, Q, n, *SMOOTH_HAND[act.name])
    G = GSTEPS.get(act.name, [(0, 'fist')])
    Gv = [POSE_IX[max((k for k in G if k[0] * FPS <= j + 1e-6), key=lambda k: k[0])[1]] for j in range(n)]
    out['clips'][act.name] = {'T': round(end / FPS, 4), 'p': P, 'q': Q, 's': S, 'a': Av, 'b': Bv, 'g': Gv}
    bad = [j for j in range(n) if not (-PI - 0.02 <= Av[j] <= 0.02 and -0.02 <= Bv[j] <= PI + 0.02)]
    if bad: print('OUT OF RANGE', act.name, [(j, Av[j], Bv[j]) for j in bad[:5]])
json.dump(out, open(OUT_JSON, 'w'), separators=(',', ':'))
print('baked', {k: (v['T'], len(v['s'])) for k, v in out['clips'].items()})
