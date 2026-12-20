/**
 * VOLTMAUL and KAGEBLADE first-person clips. One hand on the handle (the
 * pistol grip pose); the whole weapon track moves the arm.
 *
 * VOLTMAUL
 *  throw    the arm cocks back over the shoulder, then whips forward and opens
 *  catch    the handle slaps into the palm: a jolt down and back
 *  spin     the hammer whirls round ahead of the hand (replayed while held)
 *  zap      the empty hand thrust out, palm open, fingers spread
 *  slam     raised high, then driven down
 * KAGEBLADE
 *  slashA   a flat cut right to left
 *  slashB   back the other way, a touch higher
 *  parry    the blade turned flat across the face
 *  lunge    a straight thrust out ahead
 * Both: draw, holster, reload (a twirl: nothing to load), inspect.
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const rest = { p: v3(0, 0, 0), r: v3(0, 0, 0) };
const G = 'grip';

function common(def, inspectKeys) {
  const D = def.drawTime ?? 0.45;
  const draw = new Clip('draw', D, {
    weapon: [
      { t: 0, p: v3(0.05, -0.3, 0.1), r: v3(-0.9, 0.2, -0.5) },
      { t: 0.65 * D, p: v3(0, 0.02, -0.01), r: v3(0.15, -0.05, 0.25), ease: 'out' },
      { t: D, ...rest, ease: 'out' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * D, name: 'end' }],
  });
  const H = def.holsterTime ?? 0.3;
  const holster = new Clip('holster', H, {
    weapon: [
      { t: 0, ...rest },
      { t: H, p: v3(0.05, -0.32, 0.1), r: v3(-0.9, 0.2, -0.5), ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * H, name: 'end' }],
  });
  const R = 0.6;
  const twirl = (name) => new Clip(name, R, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.25 * R, p: v3(0, 0.03, -0.02), r: v3(0.3, 0, 0.6), ease: 'out' },
      { t: 0.6 * R, p: v3(0, 0.02, -0.01), r: v3(-0.2, 0, -0.3), ease: 'smooth' },
      { t: R, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.02, name: 'start' }, { t: R * 0.995, name: 'end' }],
  });
  const I = def.inspectTime ?? 2.4;
  const inspect = new Clip('inspect', I, {
    weapon: [{ t: 0, ...rest }, ...inspectKeys(I), { t: I, ...rest, ease: 'smooth' }],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [{ t: 0.995 * I, name: 'end' }],
  });
  return { draw, holster, reloadTac: twirl('reloadTac'), reloadEmpty: twirl('reloadEmpty'), inspect };
}

export function buildMaulClips(nodes, def) {
  // heavy: the arm goes far back and hangs there a beat, the swing comes
  // through hard (the hammer leaves at 0.14 s, maul.js MAUL.windup) and
  // follows through low before it climbs back
  const T = 0.62;
  const throwClip = new Clip('throw', T, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.09, p: v3(0.06, 0.16, 0.17), r: v3(1.15, 0.14, 0.32), ease: 'out' },
      { t: 0.125, p: v3(0.065, 0.17, 0.18), r: v3(1.22, 0.15, 0.34) },
      { t: 0.17, p: v3(-0.02, 0.0, -0.22), r: v3(-1.0, 0, -0.12), ease: 'in' },
      { t: 0.27, p: v3(-0.045, -0.11, -0.15), r: v3(-1.35, 0, -0.22), ease: 'out' },
      { t: 0.36, p: v3(-0.035, -0.095, -0.12), r: v3(-1.25, 0, -0.2) },
      { t: T, p: v3(0, -0.04, 0), r: v3(-0.2, 0, 0), ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: G },
      { t: 0.145, mag: 0, magVisible: 1, rpose: G },
      { t: 0.155, mag: 0, magVisible: 1, rpose: 'open' },
      { t: T, mag: 0, magVisible: 1, rpose: 'open' },
    ],
    events: [],
  });
  // FIRE pressed: the arm goes back and holds there (a hold locks on, the
  // charge shaking in it); let go: `release`, the swing from that same pose
  const CK = { p: v3(0.065, 0.17, 0.18), r: v3(1.22, 0.15, 0.34) };
  // held past the tap: the hammer sinks back and right, out of the middle of the view (locking on is aiming)
  const HD = { p: v3(0.07, 0.05, 0.1), r: v3(0.7, 0.2, 0.32) };
  const KU = 4;
  const shake = [];
  for (let t = 0.42, i = 0; t < KU; t += 0.07, i++) {
    const a = i % 2 ? 1 : -1;
    shake.push({ t, p: v3(HD.p[0] + a * 0.003, HD.p[1] + (i % 3 ? 0.002 : -0.002), HD.p[2]), r: v3(HD.r[0] + a * 0.012, HD.r[1], HD.r[2] - a * 0.01) });
  }
  const cock = new Clip('cock', KU, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.09, p: v3(0.06, 0.16, 0.17), r: v3(1.15, 0.14, 0.32), ease: 'out' },
      { t: 0.125, ...CK },
      { t: 0.22, ...CK },
      { t: 0.36, ...HD, ease: 'smooth' },
      ...shake,
      { t: KU, ...HD },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const RL = T - 0.125;
  const releaseFrom = (name, from, back) => new Clip(name, RL + back, {
    weapon: [
      { t: 0, ...from },
      ...(back ? [{ t: back, ...CK, ease: 'out' }] : []),
      ...[
        { t: 0.045, p: v3(-0.02, 0.0, -0.22), r: v3(-1.0, 0, -0.12), ease: 'in' },
        { t: 0.145, p: v3(-0.045, -0.11, -0.15), r: v3(-1.35, 0, -0.22), ease: 'out' },
        { t: 0.235, p: v3(-0.035, -0.095, -0.12), r: v3(-1.25, 0, -0.2) },
        { t: RL, p: v3(0, -0.04, 0), r: v3(-0.2, 0, 0), ease: 'smooth' },
      ].map((k) => ({ ...k, t: k.t + back })),
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: G },
      { t: 0.025 + back, mag: 0, magVisible: 1, rpose: G },
      { t: 0.035 + back, mag: 0, magVisible: 1, rpose: 'open' },
      { t: RL + back, mag: 0, magVisible: 1, rpose: 'open' },
    ],
    events: [],
  });
  const release = releaseFrom('release', CK, 0);
  // from the held pose: a quick pull back up into the cock, then the swing
  const releaseHeld = releaseFrom('releaseHeld', HD, 0.06);
  // heavy catch: the weight drives the hand back and down, it bounces up a little, settles
  const C = 0.42;
  const catchClip = new Clip('catch', C, {
    weapon: [
      { t: 0, p: v3(0, 0.02, -0.08), r: v3(-0.3, 0, 0) },
      { t: 0.06, p: v3(0.02, -0.1, 0.1), r: v3(0.55, 0, 0.16), ease: 'out' },
      { t: 0.17, p: v3(-0.005, 0.012, -0.02), r: v3(-0.09, 0, -0.03), ease: 'smooth' },
      { t: C, ...rest, ease: 'smooth' },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 0.03, mag: 0, magVisible: 1, rpose: G },
    ],
    events: [],
  });
  const S = 0.26;
  const spin = new Clip('spin', S, {
    weapon: [
      { t: 0, p: v3(-0.06, 0.06, -0.06), r: v3(0, 0, 0) },
      { t: S * 0.25, p: v3(-0.07, 0.07, -0.06), r: v3(0, 0, -Math.PI * 0.5) },
      { t: S * 0.5, p: v3(-0.06, 0.08, -0.06), r: v3(0, 0, -Math.PI) },
      { t: S * 0.75, p: v3(-0.05, 0.07, -0.06), r: v3(0, 0, -Math.PI * 1.5) },
      { t: S, p: v3(-0.06, 0.06, -0.06), r: v3(0, 0, -Math.PI * 2) },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const Z = 0.25;
  const zap = new Clip('zap', Z, {
    weapon: [
      { t: 0, p: v3(-0.04, 0.04, -0.12), r: v3(-0.1, 0, -0.2) },
      { t: Z * 0.5, p: v3(-0.045, 0.045, -0.13), r: v3(-0.12, 0.02, -0.22) },
      { t: Z, p: v3(-0.04, 0.04, -0.12), r: v3(-0.1, 0, -0.2) },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: 'open' }],
    events: [],
  });
  const L = 0.4;
  const slam = new Clip('slam', L, {
    weapon: [
      { t: 0, p: v3(0, 0.14, 0.04), r: v3(1.1, 0, 0.1) },
      { t: 0.1, p: v3(0, -0.1, -0.14), r: v3(-1.3, 0, 0), ease: 'in' },
      { t: L, ...rest, ease: 'smooth' },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  // THUNDERFALL: the hammer goes up to the sky and shakes with the charge (held
  // through the rise and the hang), then is cocked over the shoulder for the
  // dive; the landing plays `slam`, which starts from that cocked pose
  const RU = 1.4;
  const R = { p: v3(0.05, 0.27, 0.0), r: v3(1.62, 0.1, 0.3) };
  const ultRaise = new Clip('ultRaise', RU, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.16, p: v3(0.055, 0.3, 0.01), r: v3(1.7, 0.1, 0.32), ease: 'out' },
      { t: 0.3, ...R, ease: 'smooth' },
      ...[0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.94, 1.02].map((t, i) => ({
        t, p: v3(R.p[0] + (i % 2 ? 0.004 : -0.004), R.p[1] + (i % 3 ? 0.003 : -0.003), R.p[2]), r: v3(R.r[0] + (i % 2 ? 0.02 : -0.02), R.r[1], R.r[2] + (i % 2 ? -0.015 : 0.015)),
      })),
      { t: RU, ...R },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const DU = 2;
  const ultDive = new Clip('ultDive', DU, {
    weapon: [
      { t: 0, ...R },
      { t: 0.12, p: v3(0, 0.14, 0.04), r: v3(1.1, 0, 0.1), ease: 'out' },
      { t: DU, p: v3(0, 0.15, 0.05), r: v3(1.15, 0, 0.1) },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  const base = common(def, (I) => [
    { t: 0.15 * I, p: v3(-0.06, 0.08, 0.02), r: v3(0.3, 0.6, 0.4), ease: 'out' },
    { t: 0.45 * I, p: v3(-0.06, 0.08, 0.02), r: v3(0.35, 0.7, 0.45) },
    { t: 0.6 * I, p: v3(-0.03, 0.06, 0), r: v3(0.2, -0.5, 0.1), ease: 'smooth' },
    { t: 0.82 * I, p: v3(-0.03, 0.06, 0), r: v3(0.25, -0.55, 0.12) },
  ]);
  return { ...base, throw: throwClip, cock, release, releaseHeld, catch: catchClip, spin, zap, slam, ultRaise, ultDive };
}

export function buildBladeClips(nodes, def) {
  // the left hand on the handle, below the right (two-handed cuts)
  const LH = v3(0.028, -0.1, 0.07);
  const two = (D, pose = 'wrap') => [
    { t: 0, p: LH, pose, weight: 0 },
    { t: 0.035, p: LH, pose, weight: 1 },
    { t: D - 0.06, p: LH, pose, weight: 1 },
    { t: D, p: LH, pose, weight: 0 },
  ];
  const grip = [{ t: 0, mag: 0, magVisible: 1, rpose: G }];
  // the three cuts of the chain (from the reference, frame by frame): the
  // wind-up is reached fast and HELD, the cut itself is a one-frame snap that
  // ends off to the side, the hands hang there, then drift back
  const C = 0.5;
  // a heavy blade: the wind-up is pulled in and creeps a little further back
  // (anticipation), the cut snaps through in 0.04 s and overshoots, the
  // hands hang on the follow-through, then come back slowly
  // poses solved from where the base and tip should sit on screen (the
  // reference, frame by frame): the tip sweeps across the middle of the view,
  // the blade points away into the screen, the arms reach out
  const cut = (name, wind, mid, strike, follow) => {
    const creep = { p: wind.p.map((v, i) => v + [0.0, 0.01, 0.02][i]), r: wind.r.map((v, i) => v + (v - mid.r[i]) * 0.06) };
    return new Clip(name, C, {
      weapon: [
        { t: 0, ...rest },
        { t: 0.08, ...wind, ease: 'out' },
        { t: 0.165, ...creep, ease: 'smooth' },
        { t: 0.185, ...mid, ease: 'in' },
        { t: 0.205, ...strike },
        { t: 0.25, ...follow, ease: 'out' },
        { t: 0.34, p: follow.p.map((v) => v * 0.97), r: follow.r.map((v) => v * 0.97), ease: 'smooth' },
        { t: C, ...rest, ease: 'smooth' },
      ],
      lhand: two(C),
      parts: grip,
      events: [],
    });
  };
  // 1: low on the right, up through the middle to the upper left ("\")
  const cut1 = cut('cut1', { p: v3(-0.08, 0.054, -0.085), r: v3(-0.51, 0.402, -1.273) }, { p: v3(-0.065, 0.039, -0.13), r: v3(0.169, -0.27, 0.214) }, { p: v3(-0.327, 0.158, 0.006), r: v3(0.313, -0.046, 0.651) }, { p: v3(-0.388, 0.124, 0.01), r: v3(0.257, -0.005, 0.798) });
  // 2: raised at the left, flat across the middle to the right
  const cut2 = cut('cut2', { p: v3(-0.358, 0.079, -0.069), r: v3(0.249, 0.075, 0.415) }, { p: v3(-0.287, 0.073, -0.084), r: v3(0.255, 0.871, -0.688) }, { p: v3(-0.069, 0.162, -0.036), r: v3(-0.083, 0.391, -1.392) }, { p: v3(0.003, 0.135, -0.036), r: v3(-0.248, 0.426, -1.448) });
  // 3: raised on the right, down through the middle to the lower left ("/")
  const cut3 = cut('cut3', { p: v3(0.039, 0.096, -0.155), r: v3(0.29, -0.103, -0.661) }, { p: v3(0.028, 0.12, -0.115), r: v3(0.449, -0.92, 0.573) }, { p: v3(-0.284, 0.109, -0.028), r: v3(0.169, -0.398, 1.119) }, { p: v3(-0.336, 0.081, -0.012), r: v3(0.046, -0.26, 1.138) });
  // DEFLECT: the blade across the face, flat side out; held while AIM is
  const GP = { p: v3(0.132, 0.154, -0.057), r: v3(0.256, 0.094, 0.948) };
  const HOLD = 60;
  const guard = new Clip('guard', HOLD, {
    weapon: [{ t: 0, ...rest }, { t: 0.06, ...GP, ease: 'out' }, { t: HOLD, ...GP }],
    lhand: [{ t: 0, p: LH, pose: 'open', weight: 0 }, { t: 0.05, p: LH, pose: 'open', weight: 1 }, { t: HOLD, p: LH, pose: 'open', weight: 1 }],
    parts: grip,
    events: [],
  });
  const guardOut = new Clip('guardOut', 0.16, {
    weapon: [{ t: 0, ...GP }, { t: 0.16, ...rest, ease: 'smooth' }],
    lhand: [{ t: 0, p: LH, pose: 'open', weight: 1 }, { t: 0.16, p: LH, pose: 'open', weight: 0 }],
    parts: grip,
    events: [],
  });
  // a shot turned: knocked back and brought round again (two ways)
  const guardHit = (name, kick) => new Clip(name, HOLD, {
    weapon: [{ t: 0, ...GP }, { t: 0.03, ...kick, ease: 'out' }, { t: 0.14, ...GP, ease: 'smooth' }, { t: HOLD, ...GP }],
    lhand: [{ t: 0, p: LH, pose: 'open', weight: 1 }, { t: HOLD, p: LH, pose: 'open', weight: 1 }],
    parts: grip,
    events: [],
  });
  const guardHitA = guardHit('guardHitA', { p: v3(0.172, 0.194, 0.023), r: v3(0.406, 0.344, 0.798) });
  const guardHitB = guardHit('guardHitB', { p: v3(0.092, 0.124, 0.023), r: v3(0.106, -0.156, 1.068) });
  // KAGETSUKI: drawn up behind the right shoulder (held, shaking a little),
  // then one huge diagonal down to the lower left
  const MD = { p: v3(-0.017, 0.023, -0.159), r: v3(0.128, -0.008, -1.216) };
  const MH = { p: v3(0.011, 0.053, -0.15), r: v3(0.167, -0.038, -1.186) };
  const moonDraw = new Clip('moonDraw', 3, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.14, ...MD, ease: 'out' },
      { t: 0.8, ...MH, ease: 'smooth' },
      { t: 3, ...MH },
    ],
    lhand: two(3),
    parts: grip,
    events: [],
  });
  const moonCut = new Clip('moonCut', 0.62, {
    weapon: [
      { t: 0, ...MH },
      { t: 0.025, ...{ p: v3(0.003, 0.117, -0.09), r: v3(0.028, -0.105, 0.386) }, ease: 'in' },
      { t: 0.05, ...{ p: v3(-0.265, 0.106, -0.008), r: v3(-0.143, -0.195, 1.068) } },
      { t: 0.3, ...{ p: v3(-0.297, 0.083, -0.01), r: v3(-0.135, -0.151, 1.121) }, ease: 'out' },
      { t: 0.62, ...rest, ease: 'smooth' },
    ],
    lhand: two(0.62),
    parts: grip,
    events: [],
  });
  // GALE STEP: low and back on the right through the dash, cut out flat at its end
  const DS = 0.44;
  const dash = new Clip('dash', DS, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.04, ...{ p: v3(-0.062, 0.051, -0.087), r: v3(-0.577, 0.45, -1.328) }, ease: 'out' },
      { t: 0.15, ...{ p: v3(-0.06324, 0.05202, -0.08874), r: v3(-0.58854, 0.459, -1.35456) } },
      { t: 0.165, ...{ p: v3(-0.123, 0.032, -0.099), r: v3(-0.128, 0.247, -0.052) }, ease: 'in' },
      { t: 0.18, ...{ p: v3(-0.318, 0.173, 0.01), r: v3(-0.077, 0.033, 0.931) } },
      { t: 0.26, ...{ p: v3(-0.30846, 0.16781, 0.0097), r: v3(-0.07468999999999999, 0.032010000000000004, 0.90307) }, ease: 'out' },
      { t: DS, ...rest, ease: 'smooth' },
    ],
    lhand: two(DS),
    parts: grip,
    events: [],
  });
  // MUEIKEN: the focus: blade low across the hips, edge out, ready to draw
  const FP = { p: v3(0.162, 0.071, -0.135), r: v3(0.108, -0.003, 0.955) };
  const focus = new Clip('focus', 8, {
    weapon: [{ t: 0, ...rest }, { t: 0.2, ...FP, ease: 'smooth' }, { t: 8, ...FP }],
    lhand: two(8),
    parts: grip,
    events: [],
  });
  // the draw: one flash across, held out, then the slow sheathe (the burst lands at 0.5 s)
  const IA = 0.95;
  const iai = new Clip('iai', IA, {
    weapon: [
      { t: 0, ...FP },
      { t: 0.015, ...{ p: v3(-0.077, 0.069, -0.095), r: v3(-0.099, -0.053, 0.281) }, ease: 'in' },
      { t: 0.03, ...{ p: v3(-0.301, 0.165, 0.003), r: v3(0.03, 0.007, 0.885) } },
      { t: 0.32, ...{ p: v3(-0.30702, 0.1683, 0.0030600000000000002), r: v3(0.0306, 0.0071400000000000005, 0.9027000000000001) } },
      { t: 0.5, ...GP, ease: 'smooth' },
      { t: 0.62, p: [GP.p[0] - 0.08, GP.p[1], GP.p[2]], r: GP.r, ease: 'in' },
      { t: IA, ...rest, ease: 'smooth' },
    ],
    lhand: two(IA),
    parts: grip,
    events: [],
  });
  // the vertical flash: overhead in both hands, straight down
  const H = 0.62;
  const chop = new Clip('chop', H, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.12, p: v3(-0.08, 0.3, 0.15), r: v3(1.5, 0, 0.2), ease: 'out' },
      { t: 0.29, p: v3(-0.08, 0.31, 0.16), r: v3(1.56, 0, 0.2) },
      { t: 0.35, p: v3(-0.15, 0.05, -0.15), r: v3(-0.6, 0, 0.25), ease: 'in' },
      { t: 0.46, p: v3(-0.15, -0.02, -0.15), r: v3(-0.8, 0, 0.25) },
      { t: H, ...rest, ease: 'smooth' },
    ],
    lhand: two(H),
    parts: grip,
    events: [],
  });
  const P = 0.4;
  const parry = new Clip('parry', P, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.05, p: v3(-0.12, 0.14, 0.0), r: v3(0.95, 0, 1.5), ease: 'out' },
      { t: 0.3, p: v3(-0.12, 0.145, 0.0), r: v3(0.95, 0, 1.52) },
      { t: P, ...rest, ease: 'smooth' },
    ],
    lhand: two(P, 'open'),
    parts: grip,
    events: [],
  });
  const L = 0.42;
  const lunge = new Clip('lunge', L, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.06, p: v3(0.0, 0.0, 0.1), r: v3(0.4, 0, 0.3), ease: 'out' },
      { t: 0.14, p: v3(-0.08, 0.08, -0.22), r: v3(-0.6, 0, 0.2), ease: 'in' },
      { t: 0.3, p: v3(-0.08, 0.07, -0.2), r: v3(-0.58, 0, 0.2) },
      { t: L, ...rest, ease: 'smooth' },
    ],
    lhand: two(L),
    parts: grip,
    events: [],
  });
  // MUEIKEN: thrown up out of sight (held there till the catch cuts it short)
  const UT = 3;
  const up = { p: v3(-0.05, 1.7, -0.4), r: v3(4.2, 0, 0.2) };
  const ultThrow = new Clip('ultThrow', UT, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.14, p: v3(-0.05, 0.22, 0.02), r: v3(0.95, 0, 0.2), ease: 'out' },
      { t: 0.3, ...up, ease: 'in' },
      { t: UT, ...up },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: G }, { t: 0.2, mag: 0, magVisible: 1, rpose: 'open' }],
    events: [],
  });
  const UC = 0.55;
  const across = { p: v3(0.02, 0.1, 0.04), r: v3(0.95, 0, 1.45) };
  const ultCatch = new Clip('ultCatch', UC, {
    weapon: [
      { t: 0, p: v3(-0.05, 1.2, -0.2), r: v3(0.95 + Math.PI * 2, 0, 0.2) },
      { t: 0.16, p: v3(-0.04, 0.12, 0.02), r: v3(0.95, 0, 0.2), ease: 'in' },
      { t: 0.26, ...across, ease: 'out' },
      { t: 0.44, p: v3(-0.12, 0.1, 0.05), r: v3(0.95, 0, 1.45), ease: 'in' },
      { t: UC, ...rest, ease: 'smooth' },
    ],
    lhand: [
      { t: 0, p: v3(0, 0.6, 0.02), pose: 'grip', weight: 0 },
      { t: 0.2, p: v3(0, 0.6, 0.02), pose: 'grip', weight: 1 },
      { t: 0.44, p: v3(0, 0.15, 0.02), pose: 'grip', weight: 1 },
      { t: UC, p: v3(0, 0.15, 0.02), pose: 'grip', weight: 0 },
    ],
    parts: [{ t: 0, mag: 0, magVisible: 1, rpose: 'open' }, { t: 0.14, mag: 0, magVisible: 1, rpose: G }],
    events: [],
  });
  // inspect (from the reference): out of the scabbard across the chest, a spin
  // in the hand, flicked forward end over end and caught, held out, sheathed
  const I = def.inspectTime ?? 4.4;
  const TAU = Math.PI * 2;
  const draw0 = { p: v3(-0.12, 0.12, 0.05), r: v3(0.95, 0, 1.45) };
  const draw1 = { p: v3(0.04, 0.12, 0.05), r: v3(0.95, 0, 1.45) };
  const vert = (z) => ({ p: v3(-0.05, 0.1, 0.0), r: v3(0.95, 0, z) });
  const inspect = new Clip('inspect', I, {
    weapon: [
      { t: 0, ...rest },
      { t: 0.25, ...draw0, ease: 'smooth' },
      { t: 1.0, ...draw1, ease: 'smooth' },
      { t: 1.35, ...vert(0.2), ease: 'smooth' },
      // the spin round the hand
      { t: 2.05, ...vert(0.2 + TAU), ease: 'smooth' },
      { t: 2.0505, ...vert(0.2) },
      { t: 2.3, p: v3(-0.15, -0.08, 0.02), r: v3(0.3, 0, 0.9), ease: 'smooth' },
      // flicked forward, end over end, caught
      { t: 2.75, p: v3(-0.08, 0.06, -0.2), r: v3(0.3 - TAU, 0, 0.9), ease: 'smooth' },
      { t: 2.7505, p: v3(-0.08, 0.06, -0.2), r: v3(0.3, 0, 0.9) },
      { t: 2.95, p: v3(-0.04, 0.03, -0.05), r: v3(0.2, 0, 0.5), ease: 'out' },
      { t: 3.35, p: v3(-0.15, 0.06, -0.15), r: v3(0.5, 0, 1.45), ease: 'smooth' },
      // back into the scabbard
      { t: 3.6, ...draw1, ease: 'smooth' },
      { t: 4.15, ...draw0, ease: 'smooth' },
      { t: I, ...rest, ease: 'smooth' },
    ],
    lhand: [
      { t: 0, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 0 },
      { t: 0.2, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: 0.3, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: 1.0, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 1 },
      { t: 1.15, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 0 },
      { t: 3.4, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 0 },
      { t: 3.55, p: v3(0, 0.84, 0.02), pose: 'grip', weight: 1 },
      { t: 4.15, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 1 },
      { t: I, p: v3(0, 0.16, 0.02), pose: 'grip', weight: 0 },
    ],
    parts: [
      { t: 0, mag: 0, magVisible: 1, rpose: G },
      { t: 1.4, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 1.95, mag: 0, magVisible: 1, rpose: G },
      { t: 2.5, mag: 0, magVisible: 1, rpose: 'open' },
      { t: 2.85, mag: 0, magVisible: 1, rpose: G },
    ],
    events: [{ t: 0.995 * I, name: 'end' }],
  });
  const base = common(def, () => []);
  return { ...base, inspect, cut1, cut2, cut3, chop, parry, lunge, ultThrow, ultCatch, guard, guardOut, guardHitA, guardHitB, moonDraw, moonCut, dash, focus, iai };
}

/**
 * KAGEBLADE's scabbard during the inspect and the MUEIKEN catch: how far it
 * has slid off the blade (0 sheathed, 1 off the tip) and whether it shows,
 * from the clip and its time. The weapon system moves the mesh (index.js).
 */
export function scabbardAt(clip, t) {
  if (clip === 'inspect') {
    if (t < 0.15) return 0;
    if (t < 1.0) return smooth((t - 0.15) / 0.85);
    if (t < 1.12) return 1;
    if (t < 3.45) return -1;
    if (t < 4.15) return 1 - smooth((t - 3.45) / 0.7);
    return t < 4.38 ? 0 : -1;
  }
  if (clip === 'ultCatch') {
    if (t < 0.2) return -1;
    if (t < 0.46) return 1 - smooth((t - 0.2) / 0.26);
    return t < 0.53 ? 0 : -1;
  }
  return -1;
}

const smooth = (x) => {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
};
