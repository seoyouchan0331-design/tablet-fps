/**
 * IMPACT gauntlet clips. The hand is inside the gauntlet, so the weapon track
 * moves the whole fist; nothing else.
 *
 *  blast    a short jab out at the crosshair with each knuckle blast
 *  charge   ROCKET PUNCH wind-up: the fist draws back and in, cocked, and
 *           shudders while it is held (1.4 s, the longest hold)
 *  punch    released: driven straight out at the crosshair, held through the
 *           flight, back to the guard
 *  leap     SEISMIC SLAM in the air: the fist goes up overhead
 *  smash    landing: down into the ground, a bounce, back to the guard
 *  reload   wrist turned up to the eye, the knuckle row checked, two pumps
 *  draw     up from below with a hook, settles into the guard
 *  holster  dropped out of sight
 *  inspect  barrels to the camera, flex, palm up, a slow turn, a jab, guard
 */
import { Clip } from './clips.js';

const v3 = (x, y, z) => [x, y, z];
const rest = { p: v3(0, 0, 0), r: v3(0, 0, 0) };
const k = (t, p, r, ease) => ({ t, p, r, ease });

export function buildFistClips(nodes, def) {
  const blast = new Clip('blast', 0.32, {
    weapon: [k(0, rest.p, rest.r), k(0.04, v3(-0.01, 0.01, -0.06), v3(-0.05, 0.04, 0), 'out'), k(0.32, rest.p, rest.r, 'smooth')],
    events: [],
  });

  // wound back; the shudder grows with the hold
  const cock = v3(0.05, -0.04, 0.12);
  const cockR = v3(0.25, -0.45, 0.35);
  const charge = [k(0, rest.p, rest.r), k(0.28, cock, cockR, 'out')];
  for (let i = 0; i < 11; i++) {
    const t = 0.32 + i * 0.1;
    const a = 0.003 + i * 0.0008;
    charge.push(k(t, v3(cock[0] + (i % 2 ? a : -a), cock[1] + (i % 3 ? a : -a), cock[2]), cockR));
  }
  charge.push(k(1.45, cock, cockR));
  const chargeClip = new Clip('charge', 1.45, { weapon: charge, events: [] });

  const out = v3(-0.05, 0.035, -0.2);
  const outR = v3(-0.08, 0.25, -0.1);
  const punch = new Clip('punch', 0.5, {
    weapon: [k(0, cock, cockR), k(0.05, out, outR, 'out'), k(0.28, v3(out[0], out[1], out[2] + 0.02), outR), k(0.5, rest.p, rest.r, 'smooth')],
    events: [],
  });

  const up = v3(-0.02, 0.16, 0.02);
  const upR = v3(1.0, 0.1, 0.2);
  const leap = new Clip('leap', 2.0, {
    weapon: [k(0, rest.p, rest.r), k(0.22, up, upR, 'out'), k(2.0, up, upR)],
    events: [],
  });
  const smash = new Clip('smash', 0.55, {
    weapon: [k(0, up, upR), k(0.06, v3(-0.03, -0.12, -0.12), v3(-0.9, 0.1, 0.1), 'in'), k(0.14, v3(-0.02, -0.08, -0.1), v3(-0.7, 0.05, 0.05), 'out'),
      k(0.55, rest.p, rest.r, 'smooth')],
    events: [],
  });

  const R = def.reloadTac ?? 1.0;
  const t = (x) => x * R;
  const reloadWeapon = [
    k(0, rest.p, rest.r),
    k(t(0.2), v3(-0.03, 0.06, 0.06), v3(0.6, -0.5, 1.2), 'out'),
    k(t(0.45), v3(-0.03, 0.065, 0.06), v3(0.65, -0.55, 1.25)),
    k(t(0.55), v3(-0.01, 0.02, -0.04), v3(0.1, 0, 0.2), 'out'),
    k(t(0.65), v3(0, 0, 0.01), v3(0, 0, 0.05)),
    k(t(0.75), v3(-0.01, 0.015, -0.05), v3(0.05, 0.05, 0), 'out'),
    k(R, rest.p, rest.r, 'smooth'),
  ];
  const events = [{ t: t(0.02), name: 'start' }, { t: t(0.55), name: 'slap' }, { t: t(0.75), name: 'slap' }, { t: R * 0.995, name: 'end' }];
  const reload = new Clip('reloadTac', R, { weapon: reloadWeapon, events });
  const reloadEmpty = new Clip('reloadEmpty', R, { weapon: reloadWeapon, events });

  const D = def.drawTime ?? 0.6;
  const draw = new Clip('draw', D, {
    weapon: [k(0, v3(0.08, -0.3, 0.05), v3(-0.6, 0.4, 0.6)), k(0.5 * D, v3(-0.02, 0.02, -0.04), v3(0.15, -0.1, -0.2), 'out'), k(D, rest.p, rest.r, 'smooth')],
    events: [{ t: 0.995 * D, name: 'end' }],
  });
  const H = def.holsterTime ?? 0.3;
  const holster = new Clip('holster', H, {
    weapon: [k(0, rest.p, rest.r), k(H, v3(0.08, -0.3, 0.08), v3(-0.8, 0.3, 0.5), 'in')],
    events: [{ t: 0.995 * H, name: 'end' }],
  });

  const I = def.inspectTime ?? 3.2;
  const s = (x) => (x * I) / 3.2;
  const inspect = new Clip('inspect', I, {
    weapon: [
      k(0, rest.p, rest.r),
      // knuckle row turned to the camera
      k(s(0.35), v3(-0.06, 0.04, 0.02), v3(0.1, 1.1, 0.1), 'out'),
      k(s(0.9), v3(-0.06, 0.045, 0.02), v3(0.12, 1.15, 0.12)),
      // flex: a squeeze
      k(s(1.0), v3(-0.06, 0.035, 0.03), v3(0.2, 1.1, 0.05), 'out'),
      k(s(1.1), v3(-0.06, 0.045, 0.02), v3(0.12, 1.15, 0.12)),
      // palm up and a slow turn
      k(s(1.55), v3(-0.04, 0.05, 0.03), v3(0.3, 0.2, 2.6), 'smooth'),
      k(s(2.3), v3(-0.03, 0.05, 0.02), v3(0.2, -0.2, 2.4), 'smooth'),
      // back to the guard, a jab
      k(s(2.6), v3(0.03, -0.02, 0.06), v3(0.2, -0.3, 0.2), 'smooth'),
      k(s(2.72), v3(-0.04, 0.03, -0.18), v3(-0.05, 0.2, -0.05), 'out'),
      k(I, rest.p, rest.r, 'smooth'),
    ],
    events: [{ t: 0.995 * I, name: 'end' }],
  });

  return { blast, charge: chargeClip, punch, leap, smash, reloadTac: reload, reloadEmpty, inspect, draw, holster };
}
