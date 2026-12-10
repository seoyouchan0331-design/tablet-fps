/**
 * GILDED EDGE finisher: the kill that ends a round or a match (every kill on the
 * practice dummy). The body turns to gold where it fell, glints, is cut by two gold
 * strokes and bursts into gold shards.
 *
 *   gildedFinisher(ctx, avatar, play) -> { update(dt) -> true while running, stop() }
 *     play(name)   rings one of the skin's sounds ('shatter')
 *
 * Drawn for the player who made the kill (other players' skins are not shown).
 */
import * as THREE from 'three';
import { P } from '../../fx/atlas.js';
import { resetSpawn } from '../../fx/particles.js';

let GOLD = null;
function goldMaterial() {
  GOLD ??= new THREE.MeshStandardMaterial({ color: 0xffc24a, metalness: 1, roughness: 0.24, emissive: 0xff9a18, emissiveIntensity: 0.5 });
  return GOLD;
}

const HOLD = 0.85;   // gold statue, then the cut
const CUT = 0.72;    // the strokes cross just before it shatters

export function gildedFinisher(ctx, avatar, play) {
  const fx = ctx.peek('fx');
  const mat = goldMaterial();
  avatar.statue(mat);
  const box = new THREE.Box3().setFromObject(avatar.root);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const h = Math.max(1.2, Math.min(2.6, size.y));
  const r = Math.max(0.35, Math.min(0.8, Math.max(size.x, size.z) / 2));
  const base = box.min.y;
  let t = 0;
  let cut = false;
  let burst = false;
  let glints = 0;
  const rng = fx?.rng;
  const rnd = () => (rng ? rng.float() : Math.random());

  const glint = () => {
    if (!fx) return;
    const s = resetSpawn();
    s.x = c.x + (rnd() - 0.5) * r * 1.6; s.y = base + rnd() * h; s.z = c.z + (rnd() - 0.5) * r * 1.6;
    s.tile = P.SPARK;
    s.size0 = 0.02; s.size1 = 0.16; s.sizeCurve = 0.4;
    s.spin = 4;
    s.life = 0.22;
    s.r0 = 1; s.g0 = 0.95; s.b0 = 0.75; s.i0 = 22;
    s.r1 = 1; s.g1 = 0.7; s.b1 = 0.2; s.i1 = 0;
    s.soft = 0.05;
    s.seed = rnd();
    fx.emitAdd(s);
  };

  const strokes = () => {
    if (!fx) return;
    for (const side of [-1, 1]) {
      const s = resetSpawn();
      // a long gold streak across the body, corner to corner
      s.x = c.x - side * r * 1.6; s.y = base + h * 1.05; s.z = c.z;
      s.vx = side * r * 16; s.vy = -h * 9; s.vz = 0;
      s.tile = P.STREAK;
      s.size0 = 0.12; s.size1 = 0.06;
      s.stretch = 1.6;
      s.life = 0.16;
      s.drag = 0;
      s.r0 = 1; s.g0 = 0.9; s.b0 = 0.6; s.i0 = 40;
      s.r1 = 1; s.g1 = 0.65; s.b1 = 0.15; s.i1 = 10;
      s.soft = 0.08;
      s.seed = rnd();
      fx.emitAdd(s);
    }
  };

  const shatter = () => {
    avatar.endStatue(true);
    if (!fx) return;
    // gold shards: lit chips flung out and falling, catching the light as they spin
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2;
      const y = base + rnd() * h;
      const out = 1.5 + rnd() * 3.5;
      const s = resetSpawn();
      s.x = c.x + Math.cos(a) * r * 0.6; s.y = y; s.z = c.z + Math.sin(a) * r * 0.6;
      s.vx = Math.cos(a) * out; s.vy = 1 + rnd() * 3.2; s.vz = Math.sin(a) * out;
      s.tile = i % 3 ? P.CHIP : P.SPLINTER;
      s.size0 = 0.05 + rnd() * 0.07; s.size1 = s.size0 * 0.8;
      s.rot = rnd() * 6; s.spin = (rnd() - 0.5) * 16;
      s.life = 0.9 + rnd() * 0.7;
      s.drag = 0.8;
      s.gravity = -9;
      s.r0 = 1; s.g0 = 0.74; s.b0 = 0.25; s.i0 = 1.4;
      s.r1 = 0.9; s.g1 = 0.6; s.b1 = 0.18; s.i1 = 1.1;
      s.alphaCurve = 2.5;
      s.soft = 0.05;
      s.seed = rnd();
      fx.emitLit(s);
    }
    // glints among them
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2;
      const out = 1 + rnd() * 4;
      const s = resetSpawn();
      s.x = c.x; s.y = base + rnd() * h; s.z = c.z;
      s.vx = Math.cos(a) * out; s.vy = rnd() * 3; s.vz = Math.sin(a) * out;
      s.tile = P.SPARK;
      s.size0 = 0.05; s.size1 = 0.01;
      s.life = 0.4 + rnd() * 0.5;
      s.drag = 1.5;
      s.gravity = -5;
      s.r0 = 1; s.g0 = 0.9; s.b0 = 0.6; s.i0 = 20;
      s.r1 = 1; s.g1 = 0.65; s.b1 = 0.2; s.i1 = 4;
      s.soft = 0.05;
      s.seed = rnd();
      fx.emitAdd(s);
    }
    // a flash where it stood, and a gold ring on the ground
    let s = resetSpawn();
    s.x = c.x; s.y = base + h * 0.55; s.z = c.z;
    s.tile = P.FLASH_CORE;
    s.size0 = 0.4; s.size1 = 1.6;
    s.life = 0.16;
    s.r0 = 1; s.g0 = 0.85; s.b0 = 0.5; s.i0 = 12;
    s.r1 = 1; s.g1 = 0.6; s.b1 = 0.15; s.i1 = 0;
    s.seed = rnd();
    fx.emitAdd(s);
    s = resetSpawn();
    s.x = c.x; s.y = base + 0.05; s.z = c.z;
    s.tile = P.RING;
    s.size0 = 0.3; s.size1 = 2.6; s.sizeCurve = 0.5;
    s.life = 0.45;
    s.r0 = 1; s.g0 = 0.8; s.b0 = 0.35; s.i0 = 6;
    s.r1 = 1; s.g1 = 0.6; s.b1 = 0.15; s.i1 = 0;
    s.seed = rnd();
    fx.emitAdd(s);
  };

  return {
    update(dt) {
      if (burst) return false;
      t += dt;
      // turned to gold with a flash that settles
      mat.emissiveIntensity = 0.45 + 2.2 * Math.max(0, 1 - t / 0.25) ** 2;
      // glints run over the statue while it stands
      while (glints < Math.floor(t / 0.09) && t < CUT) {
        glints++;
        glint();
      }
      if (!cut && t >= CUT - 0.06) {
        cut = true;
        play?.('shatter');
        strokes();
      }
      if (t >= HOLD) {
        burst = true;
        shatter();
        return false;
      }
      return true;
    },
    stop() {
      if (!burst) avatar.endStatue(false);
      burst = true;
    },
  };
}
