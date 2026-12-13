import * as THREE from 'three';
import { GRAVITY } from '../player/tuning.js';

/**
 * ROCKET PUNCH knockback.
 *
 * The puncher books the hit with a velocity (`kb`); the host checks it and
 * hands it out: the host's own player is launched here, a remote player gets a
 * message and launches itself, a bot is flown by `knockBot` each tick.
 */
export const KNOCK_MAX = 24; // m/s: the host refuses anything faster

/** a claimed knock velocity, clamped; null if it is not one */
export function cleanKnock(kb) {
  if (!Array.isArray(kb) || kb.length !== 3 || !kb.every(Number.isFinite)) return null;
  const s = Math.hypot(kb[0], kb[1], kb[2]);
  if (s < 0.1) return null;
  const k = Math.min(1, KNOCK_MAX / s);
  return [kb[0] * k, kb[1] * k, kb[2] * k];
}

/** launch this player (the one I play) */
export function knockMe(ctx, v) {
  const mv = ctx.peek('player')?.movement;
  if (!mv || !v) return;
  mv.launch(v[0], v[1], v[2]);
  ctx.events.emit('impact:knocked', { v });
}

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/** start a bot's flight */
export function startBotKnock(bot, v) {
  bot._kb = { vx: v[0], vy: v[1], vz: v[2], t: 0 };
  bot.path = null;
  bot._sideGoal = null;
}

/**
 * one step of a knocked bot: flies with gravity, stops flat against walls,
 * lands on whatever is under it. Returns false once the flight is over.
 */
export function knockBot(bot, dt, physics) {
  const k = bot._kb;
  if (!k) return false;
  k.t += dt;
  const mask = physics?.MASK?.WORLD;
  // across: stop at a wall (keep 0.4 m off it)
  const hs = Math.hypot(k.vx, k.vz);
  if (hs > 1e-3 && physics) {
    const step = hs * dt;
    _d.set(k.vx / hs, 0, k.vz / hs);
    for (const hy of [0.4, 1.3]) {
      _o.set(bot.x, bot.y + hy, bot.z);
      const h = physics.raycast(_o, _d, step + 0.4, mask);
      if (h?.hit && !h.actor) {
        k.vx = k.vz = 0;
        k.wall = true;
        break;
      }
    }
  }
  bot.x += k.vx * dt;
  bot.z += k.vz * dt;
  // up and down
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
    // on the ground it skids to a stop
    const f = Math.max(0, 1 - 9 * dt);
    k.vx *= f;
    k.vz *= f;
    k.vy = 0;
    if (Math.hypot(k.vx, k.vz) < 1 || k.t > 1.6) {
      bot._kb = null;
      return false;
    }
  } else {
    bot.y += dy;
  }
  if (k.t > 3) bot._kb = null; // never fly forever (a void map's kill floor takes it)
  return !!bot._kb;
}
