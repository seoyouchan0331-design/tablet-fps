import * as THREE from 'three';
import { GRAVITY } from '../player/tuning.js';

/**
 * ROCKET PUNCH knockback.
 *
 * The puncher books the hit with a velocity (`kb`); the host checks it and
 * hands it out: the host's own player is thrown here, a remote player gets a
 * message and throws itself, a bot is flown by `knockBot` each tick.
 * A throw that slams the target into a wall costs it more HP: the host keeps
 * what that is worth (`wallDamage`) and pays it out when the thrown one
 * reports the wall (a player) or `knockBot` meets it (a bot).
 */
export const KNOCK = { speed: [14, 24], lift: [2, 3.2], time: 0.42, wall: [20, 40] };
export const KNOCK_MAX = 27; // m/s: the host refuses anything faster

/** a claimed knock velocity, clamped; null if it is not one */
export function cleanKnock(kb) {
  if (!Array.isArray(kb) || kb.length !== 3 || !kb.every(Number.isFinite)) return null;
  const s = Math.hypot(kb[0], kb[1], kb[2]);
  if (s < 0.1) return null;
  const k = Math.min(1, KNOCK_MAX / s);
  return [kb[0] * k, kb[1] * k, kb[2] * k];
}

/** the punch's charge (0..1) read back from its throw speed */
export function knockCharge(v) {
  const hs = Math.hypot(v[0], v[2]);
  return Math.max(0, Math.min(1, (hs - KNOCK.speed[0]) / (KNOCK.speed[1] - KNOCK.speed[0])));
}

/** HP a slam into a wall costs, for a throw of velocity `v` */
export function wallDamage(v) {
  const k = knockCharge(v);
  return KNOCK.wall[0] + (KNOCK.wall[1] - KNOCK.wall[0]) * k;
}

/** throw this player (the one I play) */
export function knockMe(ctx, v) {
  const mv = ctx.peek('player')?.movement;
  if (!mv || !v) return;
  mv.knock(v[0], v[1], v[2], KNOCK.time);
  ctx.events.emit('impact:knocked', { v });
}

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/** start a bot's flight */
export function startBotKnock(bot, v) {
  const hs = Math.hypot(v[0], v[2]) || 1;
  bot._kb = { x: v[0] / hs, z: v[2] / hs, s: hs, vy: v[1], t: 0, own: KNOCK.time, wall: null };
  bot.path = null;
  bot._sideGoal = null;
}

/**
 * one step of a knocked bot: driven along the throw, gravity on; a wall in the
 * way stops it dead (bot._kb.wall = the spot). Returns 'wall' on that step,
 * false once the flight is over, true while it flies.
 */
export function knockBot(bot, dt, physics) {
  const k = bot._kb;
  if (!k) return false;
  k.t += dt;
  const mask = physics?.MASK?.WORLD;
  let hitWall = false;
  if (k.s > 0.05 && physics) {
    const step = k.s * dt;
    _d.set(k.x, 0, k.z);
    for (const hy of [0.5, 1.3]) {
      _o.set(bot.x, bot.y + hy, bot.z);
      const h = physics.raycast(_o, _d, step + 0.45, mask);
      if (h?.hit && !h.actor) {
        const back = Math.max(0, h.distance - 0.45);
        bot.x += k.x * back;
        bot.z += k.z * back;
        k.wall = { x: bot.x + k.x * 0.45, y: bot.y + 1.1, z: bot.z + k.z * 0.45 };
        k.s = 0;
        hitWall = true;
        break;
      }
    }
  }
  if (!hitWall) {
    bot.x += k.x * k.s * dt;
    bot.z += k.z * k.s * dt;
  }
  // the throw owns the speed for its time, then it skids out
  if (k.t > k.own) k.s *= Math.max(0, 1 - 10 * dt);
  k.vy += GRAVITY * dt;
  const dy = k.vy * dt;
  let ground = null;
  if (physics) {
    _o.set(bot.x, bot.y + 0.6, bot.z);
    const h = physics.raycast(_o, DOWN, 0.6 + Math.max(0, -dy) + 0.05, mask);
    if (h?.hit) ground = h.point.y;
  }
  if (k.vy <= 0 && ground !== null) {
    bot.y = ground;
    k.vy = 0;
    if (k.t > k.own && k.s < 1) bot._kb = null;
  } else bot.y += dy;
  if (k.t > 3) bot._kb = null; // never fly forever (a void map's kill floor takes it)
  if (hitWall) return 'wall';
  return !!bot._kb;
}
