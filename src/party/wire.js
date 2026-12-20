import { MAUL } from '../weapons/maul.js';

/**
 * Compact player state for the party network: an array of integers instead
 * of a keyed object with 16-digit floats. Sent 20 times a second per player,
 * so this is most of a party's traffic.
 *
 *   [id, t, x, y, z, yaw, pitch, flags, weapon, lean]
 *   t      sender clock, ms
 *   x y z  cm                 (error <= 0.5 cm)
 *   yaw    milliradians       (error <= 0.0005 rad, 0.03 deg)
 *   pitch  milliradians
 *   flags  1 alive, 2 in the air, 4 crouched, 8 reloading, 16 on a grapple rope,
 *          32 guard up, 64 hammer thrown, 128 cloaked, 256 hunting (PREYSIGHT)
 *   weapon index into WEAPONS (or the id itself if unknown)
 *   lean   -100 (left) .. 100 (right); missing from older clients = 0
 *   gx gy gz  grapple anchor, cm (only while flag 16, on the rope)
 *
 * Only how OTHER players are drawn uses this. Hit claims (where I shot from
 * and what I hit) still travel at full precision.
 */
export const WEAPONS = ['rifle', 'smg', 'pistol', 'shotgun', 'sniper', 'knife', 'lmg', 'kick', 'rail', 'hook', 'beam', 'star', 'twin', 'fist', 'bow', 'rocket', 'maul', 'blade', 'prey'];

const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/** @param {{id:number,t:number,x:number,y:number,z:number,yaw:number,pitch:number,alive:boolean,air:boolean,crouch:boolean,rl:boolean,w:string}} s */
export function packState(s) {
  const wi = WEAPONS.indexOf(s.w);
  const out = [
    s.id,
    Math.round(s.t * 1000),
    Math.round(s.x * 100),
    Math.round(s.y * 100),
    Math.round(s.z * 100),
    Math.round(wrap(s.yaw) * 1000),
    Math.round(s.pitch * 1000),
    (s.alive ? 1 : 0) | (s.air ? 2 : 0) | (s.crouch ? 4 : 0) | (s.rl ? 8 : 0) | (s.g ? 16 : 0) | (s.pa ? 32 : 0) | (s.mh ? 64 : 0) | (s.ck ? 128 : 0) | (s.hu ? 256 : 0),
    wi >= 0 ? wi : String(s.w ?? 'rifle'),
    Math.round(Math.max(-1, Math.min(1, Number(s.ln) || 0)) * 100),
  ];
  if (s.g) out.push(Math.round(s.gx * 100), Math.round(s.gy * 100), Math.round(s.gz * 100));
  if (s.mh) out.push(Math.round(s.mx * 100), Math.round(s.my * 100), Math.round(s.mz * 100), Math.max(0, MAUL_STATES.indexOf(s.mh)));
  return out;
}

/** Inverse of packState; null for anything malformed (it came off the network). */
export function unpackState(a) {
  if (!Array.isArray(a) || a.length < 9) return null;
  for (let i = 0; i < 8; i++) if (!Number.isFinite(a[i])) return null;
  const f = a[7];
  return {
    id: a[0],
    t: a[1] / 1000,
    x: a[2] / 100,
    y: a[3] / 100,
    z: a[4] / 100,
    yaw: a[5] / 1000,
    pitch: a[6] / 1000,
    alive: !!(f & 1),
    air: !!(f & 2),
    crouch: !!(f & 4),
    rl: !!(f & 8),
    w: typeof a[8] === 'number' ? (WEAPONS[a[8]] ?? 'rifle') : String(a[8]),
    ln: Number.isFinite(a[9]) ? Math.max(-1, Math.min(1, a[9] / 100)) : 0,
    pa: !!(f & 32),
    ck: !!(f & 128), // PREYSIGHT's cloak
    hu: !!(f & 256), // PREYSIGHT's hunt: their team sees us through walls
    ...maulAt(a, f & 16 ? 13 : 10, f & 64),
    ...(f & 16 && Number.isFinite(a[10]) && Number.isFinite(a[11]) && Number.isFinite(a[12]) ? { g: true, gx: a[10] / 100, gy: a[11] / 100, gz: a[12] / 100 } : { g: false }),
  };
}

/** a thrown VOLTMAUL's states on the wire: flying / stuck / coming back */
export const MAUL_STATES = ['f', 's', 'r'];

function maulAt(a, i, on) {
  if (!on || !Number.isFinite(a[i]) || !Number.isFinite(a[i + 1]) || !Number.isFinite(a[i + 2])) return { mh: '' };
  return { mh: MAUL_STATES[a[i + 3]] ?? 'f', mx: a[i] / 100, my: a[i + 1] / 100, mz: a[i + 2] / 100 };
}

/** My thrown hammer and guard for a state packet: { mh, mx, my, mz, pa }. mh is '' with the hammer in hand. */
export function maulState(ctx) {
  const wp = ctx.peek('weapons');
  const pa = !!wp?.guardActive?.();
  const m = wp?.maul;
  const st = m?.netState?.();
  if (!st) return { mh: '', pa };
  return { mh: st, mx: m.pos.x, my: m.pos.y, mz: m.pos.z, pa };
}

/** VOLTMAUL in hand: damage taken is scaled by this. w is the weapon id, mh the hammer state ('' = in hand). */
export function maulArmor(w, mh) {
  return w === 'maul' && !mh ? MAUL.armor : 1;
}

/** The same for me: hammer drawn (not the knife) and in my hand. */
export function myMaulArmor(ctx) {
  if (ctx.peek('melee')?.active) return 1;
  const wp = ctx.peek('weapons');
  return wp?.activeId === 'maul' && wp.maul?.inHand ? MAUL.armor : 1;
}

/** A received hammer + guard (checked: it came off the network). */
export function maulIn(s) {
  const pa = !!s?.pa;
  if (!s?.mh || !MAUL_STATES.includes(s.mh) || !Number.isFinite(s.mx) || !Number.isFinite(s.my) || !Number.isFinite(s.mz)) return { mh: '', pa };
  return { mh: s.mh, mx: s.mx, my: s.my, mz: s.mz, pa };
}

/** My grapple for a state packet: { g, gx, gy, gz } while I hang on the rope, else { g: false }. */
export function grappleState(ctx) {
  const g = ctx.peek('weapons')?.grapple;
  if (!g?.attached) return { g: false };
  return { g: true, gx: g.anchor.x, gy: g.anchor.y, gz: g.anchor.z };
}

/** A received grapple (checked: it came off the network). */
export function grappleIn(s) {
  if (!s?.g || !Number.isFinite(s.gx) || !Number.isFinite(s.gy) || !Number.isFinite(s.gz)) return { g: false };
  return { g: true, gx: s.gx, gy: s.gy, gz: s.gz };
}
