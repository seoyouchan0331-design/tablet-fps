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
 *  (no reload: the rounds come back by themselves; the reload clips stay only
 *   so the clip table is complete)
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

  // ROCKET PUNCH wind-up (ref. frames 0.3-1.6 s): the fist swings back to the
  // right edge and up, turned so its side faces the eye; the shudder grows
  // with the hold
  const cock = v3(0.075, 0.035, 0.11);
  const cockR = v3(0.18, -0.95, 0.3);
  const charge = [k(0, rest.p, rest.r), k(0.16, v3(0.03, -0.01, 0.05), v3(0.05, -0.4, 0.15), 'out'), k(0.36, cock, cockR, 'smooth')];
  for (let i = 0; i < 11; i++) {
    const t = 0.42 + i * 0.09;
    const a = 0.002 + i * 0.0011;
    charge.push(k(t, v3(cock[0] + (i % 2 ? a : -a), cock[1] + (i % 3 ? a : -a) * 0.8, cock[2] + (i % 2 ? -a : a) * 0.5), v3(cockR[0] + (i % 2 ? a : -a) * 2, cockR[1], cockR[2])));
  }
  charge.push(k(1.45, cock, cockR));
  const chargeClip = new Clip('charge', 1.45, { weapon: charge, events: [] });

  // released (ref. 1.7-2.1 s): driven out to just right of the crosshair,
  // knuckles leading, held through the rush, then back to the guard
  const out = v3(-0.065, 0.04, -0.23);
  const outR = v3(-0.06, 0.32, -0.18);
  const punch = new Clip('punch', 0.62, {
    weapon: [k(0, cock, cockR), k(0.045, out, outR, 'out'), k(0.3, v3(out[0] + 0.005, out[1] - 0.005, out[2] + 0.02), outR), k(0.62, rest.p, rest.r, 'smooth')],
    events: [],
  });

  // SEISMIC SLAM (ref. 0.3-1.0 s): the fist goes up and out of the top
  // right as the jump starts and stays raised in the air
  const up = v3(0.01, 0.2, 0.03);
  const upR = v3(1.2, 0.1, 0.3);
  const leap = new Clip('leap', 2.0, {
    weapon: [k(0, rest.p, rest.r), k(0.08, v3(0.02, -0.03, 0.04), v3(-0.2, 0, 0.1), 'out'), k(0.3, up, upR, 'smooth'), k(2.0, v3(up[0], up[1] + 0.01, up[2]), upR)],
    events: [],
  });
  // landing (ref. 1.0-1.5 s): swung down to the middle, knuckles to the
  // ground and facing the eye; a short bounce, back to the guard
  const smash = new Clip('smash', 0.6, {
    weapon: [k(0, up, upR), k(0.06, v3(-0.1, -0.03, -0.12), v3(-1.3, 0.05, 0.1), 'in'), k(0.16, v3(-0.09, -0.01, -0.11), v3(-1.15, 0.05, 0.08), 'out'),
      k(0.6, rest.p, rest.r, 'smooth')],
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
