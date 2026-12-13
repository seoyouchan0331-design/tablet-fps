import { P } from './atlas.js';
import { resetSpawn } from './particles.js';

/**
 * Skin shot effects: a skin's own tracer, muzzle and landing for the local
 * player's shots (skins.js `fx`). Other players' shots keep the standard look.
 *
 *   sf = { tracer: [r, g, b], glint: [r, g, b], shards: n }
 *
 *   tracer   the streak and its afterglow, in the skin's colour
 *   glints   sparkles left along the path, winking out behind the round
 *   landing  a small star of glints where the round lands
 *   muzzle   a ring of shards flicked out of the crown with the flash
 */

const MIN_SPEED = 55;
const MAX_SPEED = 340;

export function skinTracer(fx, from, to, speed, sf) {
  const rng = fx.rng;
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  let dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.35) return;
  dx /= dist;
  dy /= dist;
  dz /= dist;
  const v = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed || 260));
  const life = dist / v;
  const ox = from.x + dx * 0.25;
  const oy = from.y + dy * 0.25;
  const oz = from.z + dz * 0.25;
  const [tr, tg, tb] = sf.tracer;
  const [gr, gg, gb] = sf.glint;

  // core streak: hot white-gold, a touch longer than the standard round
  let s = resetSpawn();
  s.x = ox; s.y = oy; s.z = oz;
  s.vx = dx * v; s.vy = dy * v; s.vz = dz * v;
  s.tile = P.STREAK;
  s.size0 = 0.06; s.size1 = 0.045;
  s.stretch = 0.34;
  s.life = life;
  s.drag = 0.02;
  s.r0 = sf.core?.[0] ?? 1; s.g0 = sf.core?.[1] ?? 0.3 + 0.7 * tg; s.b0 = sf.core?.[2] ?? 0.2 + 0.6 * tb; s.i0 = 26;
  s.r1 = tr; s.g1 = tg; s.b1 = tb; s.i1 = 18;
  s.alphaCurve = 0.25;
  s.soft = 0.1;
  s.seed = rng.float();
  fx.emitAdd(s);

  // afterglow ribbon
  s = resetSpawn();
  s.x = ox; s.y = oy; s.z = oz;
  s.vx = dx * v; s.vy = dy * v; s.vz = dz * v;
  s.tile = P.STREAK;
  s.size0 = 0.1; s.size1 = 0.08;
  s.stretch = 0.9;
  s.life = life;
  s.drag = 0.02;
  s.r0 = tr; s.g0 = tg; s.b0 = tb; s.i0 = 7;
  s.r1 = tr; s.g1 = tg * 0.8; s.b1 = tb * 0.6; s.i1 = 3;
  s.alphaCurve = 0.3;
  s.soft = 0.14;
  s.seed = rng.float();
  fx.emitAdd(s);

  // glints along the path, each lit as the round passes it
  const n = Math.min(14, Math.max(3, Math.round(dist / 2.2)));
  for (let i = 1; i <= n; i++) {
    const f = (i - 0.3 * rng.float()) / (n + 1);
    s = resetSpawn();
    s.x = ox + (to.x - ox) * f + (rng.float() - 0.5) * 0.06;
    s.y = oy + (to.y - oy) * f + (rng.float() - 0.5) * 0.06;
    s.z = oz + (to.z - oz) * f + (rng.float() - 0.5) * 0.06;
    s.vx = (rng.float() - 0.5) * 0.3; s.vy = 0.15 + rng.float() * 0.25; s.vz = (rng.float() - 0.5) * 0.3;
    s.delay = life * f;
    s.tile = P.SPARK;
    s.size0 = 0.05 + rng.float() * 0.03; s.size1 = 0.005;
    s.sizeCurve = 0.6;
    s.spin = (rng.float() - 0.5) * 6;
    s.life = 0.28 + rng.float() * 0.22;
    s.drag = 2;
    s.gravity = -0.4;
    s.r0 = gr; s.g0 = gg; s.b0 = gb; s.i0 = 16;
    s.r1 = tr; s.g1 = tg; s.b1 = tb; s.i1 = 4;
    s.alphaCurve = 0.5;
    s.soft = 0.08;
    s.seed = rng.float();
    fx.emitAdd(s);
  }

  // landing: a small star of glints when the round arrives
  const k = 8;
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2 + rng.float() * 0.4;
    const up = rng.float() * 2 - 0.6;
    const sp = 2.2 + rng.float() * 2.4;
    s = resetSpawn();
    s.x = to.x - dx * 0.04; s.y = to.y - dy * 0.04; s.z = to.z - dz * 0.04;
    s.vx = Math.cos(a) * sp - dx * 1.2; s.vy = up * sp * 0.7; s.vz = Math.sin(a) * sp - dz * 1.2;
    s.delay = life;
    s.tile = P.SPARK;
    s.size0 = 0.045; s.size1 = 0.01;
    s.stretch = 0.08;
    s.life = 0.22 + rng.float() * 0.16;
    s.drag = 4;
    s.gravity = -6;
    s.r0 = gr; s.g0 = gg; s.b0 = gb; s.i0 = 20;
    s.r1 = tr; s.g1 = tg; s.b1 = tb; s.i1 = 3;
    s.alphaCurve = 0.4;
    s.soft = 0.06;
    s.seed = rng.float();
    fx.emitAdd(s);
  }
  s = resetSpawn();
  s.x = to.x - dx * 0.05; s.y = to.y - dy * 0.05; s.z = to.z - dz * 0.05;
  s.delay = life;
  s.tile = P.FLASH_CORE;
  s.size0 = 0.06; s.size1 = 0.18;
  s.life = 0.09;
  s.drag = 10;
  s.r0 = gr; s.g0 = gg; s.b0 = gb; s.i0 = 14;
  s.r1 = tr; s.g1 = tg; s.b1 = tb; s.i1 = 0;
  s.soft = 0.1;
  s.seed = rng.float();
  fx.emitAdd(s);
}

/** Shards flicked out of the crown with the flash (`view`: into the viewmodel layer). */
export function skinMuzzle(fx, pos, dir, view, sf) {
  const rng = fx.rng;
  const emit = view ? fx.emitViewAdd : fx.emitAdd;
  const [tr, tg, tb] = sf.tracer;
  const [gr, gg, gb] = sf.glint;
  // a frame perpendicular to the bore
  let ax = -dir.z, ay = 0, az = dir.x;
  let al = Math.hypot(ax, az);
  if (al < 1e-4) { ax = 1; az = 0; al = 1; }
  ax /= al; az /= al;
  const bx = dir.y * az - dir.z * ay, by = dir.z * ax - dir.x * az, bz = dir.x * ay - dir.y * ax;
  const n = sf.shards ?? 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.float() * 0.5;
    const c = Math.cos(a), sn = Math.sin(a);
    const sp = 1.6 + rng.float() * 1.4;
    const s = resetSpawn();
    s.x = pos.x + dir.x * 0.02; s.y = pos.y + dir.y * 0.02; s.z = pos.z + dir.z * 0.02;
    s.vx = (ax * c + bx * sn) * sp + dir.x * 2.5;
    s.vy = (ay * c + by * sn) * sp + dir.y * 2.5;
    s.vz = (az * c + bz * sn) * sp + dir.z * 2.5;
    s.tile = P.SPARK;
    s.size0 = 0.022; s.size1 = 0.004;
    s.stretch = 0.05;
    s.life = 0.12 + rng.float() * 0.08;
    s.drag = 6;
    s.r0 = gr; s.g0 = gg; s.b0 = gb; s.i0 = 22;
    s.r1 = tr; s.g1 = tg; s.b1 = tb; s.i1 = 4;
    s.alphaCurve = 0.35;
    s.soft = 0.05;
    s.seed = rng.float();
    emit.call(fx, s);
  }
}

/** A skin's `fx` colours (0xRRGGBB) as the [r, g, b] the particles take; cached on the object. */
export function shotStyle(fxDef) {
  if (!fxDef) return null;
  if (fxDef._style) return fxDef._style;
  const rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
  Object.defineProperty(fxDef, '_style', {
    value: { tracer: rgb(fxDef.tracer), glint: rgb(fxDef.glint ?? fxDef.tracer), shards: fxDef.shards },
    enumerable: false,
  });
  return fxDef._style;
}
