/**
 * BarrierSystem — the see-through walls that hold players before a round goes live
 * (as in tactical shooters: you can walk, look and switch weapons in your spawn, the
 * walls drop when the round starts).
 *
 *   barrier.rects(list, y)          walls round rectangles [x0, x1, z0, z1] whose floor is
 *                                   at height y; the local player can't leave them. A wall
 *                                   stands only where the ground beyond is open (not along
 *                                   a building's face).
 *   barrier.circle(x, z, r, y, { hold = true })
 *                                   a ring of wall round a spawn point; hold: false draws
 *                                   it without holding me (the other player's spawn)
 *   barrier.lines(boxes, color)     walls along boxes {x, y, z, w, h, d} (a bomb map's setup
 *                                   line, layout.prepWalls) that I can't step into
 *   barrier.clear()                 everything down, nobody held
 *   barrier.active                  true while something is up
 *
 * Holding is the player's movement fence (movement.fence(x, y, z) -> blocked): a step
 * that would end outside is undone, so nothing can push you through.
 */
import * as THREE from 'three';
import { insideXZ } from '../arena/shapes.js';

const H = 3.4; // wall height
const R = 0.4; // the player's radius
const ATTACK = 0x58c8ff;

/** Diagonal bands, tiled along each wall and scrolled for a shimmer. */
function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 7;
  for (let i = -64; i <= 128; i += 32) {
    g.beginPath();
    g.moveTo(i, 64);
    g.lineTo(i + 64, 0);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class BarrierSystem {
  static id = 'barrier';
  static deps = ['world', 'player'];

  async init(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = 'barrier';
    ctx.scene.add(this.group);
    this._tex = stripeTexture();
    this._mats = new Map(); // color -> { wall, edge }
    this._holds = []; // (x, z) -> true when that spot is allowed (rects, circles) …
    this._blocks = []; // … or blocked (lines)
    this.active = false;
    this._t = 0;
    this._fence = (x, y, z) => {
      if (this._blocks.some((f) => f(x, y, z))) return true;
      return this._holds.length > 0 && !this._holds.some((f) => f(x, z));
    };
  }

  _mat(color) {
    let m = this._mats.get(color);
    if (!m) {
      const common = { transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false };
      m = {
        wall: new THREE.MeshBasicMaterial({ ...common, color, map: this._tex, opacity: 0.42, blending: THREE.AdditiveBlending }),
        edge: new THREE.MeshBasicMaterial({ ...common, color, opacity: 0.95 }),
      };
      this._mats.set(color, m);
    }
    return m;
  }

  /** One wall from (ax, az) to (bx, bz), standing on y. */
  _wall(ax, az, bx, bz, y, color) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const M = this._mat(color);
    const g = new THREE.PlaneGeometry(len, H);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 1.6, uv.getY(i) * H / 1.6);
    const wall = new THREE.Mesh(g, M.wall);
    wall.position.set((ax + bx) / 2, y + H / 2, (az + bz) / 2);
    wall.rotation.y = -Math.atan2(bz - az, bx - ax);
    wall.renderOrder = 3;
    this.group.add(wall);
    for (const [hy, th] of [[0.03, 0.06], [H, 0.04]]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(len, th, th), M.edge);
      e.position.set(wall.position.x, y + hy, wall.position.z);
      e.rotation.y = wall.rotation.y;
      e.renderOrder = 3;
      this.group.add(e);
    }
    this.active = true;
  }

  /** Is (x, z) at floor height y open ground (no solid piece of the map standing there)? */
  _open(x, y, z) {
    const boxes = this.ctx.peek('world')?.layout?.boxes ?? [];
    const yy = y + 1.0;
    for (const b of boxes) {
      if (b.deco || b.floor || b.wall) continue;
      if (yy < b.y - b.h / 2 || yy > b.y + b.h / 2) continue;
      if (insideXZ(b, x, z, 0)) return false;
    }
    return true;
  }

  rects(list, y = 0, color = ATTACK) {
    for (const [x0, x1, z0, z1] of list) {
      // each side in ~1 m steps: a wall where both sides of the line are open ground
      const sides = [
        [x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0],
      ];
      for (const [ax, az, bx, bz, nx, nz] of sides) {
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len));
        let run = null;
        for (let i = 0; i <= n; i++) {
          let open = false;
          if (i < n) {
            const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
            open = this._open(x - nx * 0.5, y, z - nz * 0.5) && this._open(x + nx * 0.6, y, z + nz * 0.6);
          }
          if (open && run == null) run = i;
          if (!open && run != null) {
            this._wall(ax + (bx - ax) * run / n, az + (bz - az) * run / n, ax + (bx - ax) * i / n, az + (bz - az) * i / n, y, color);
            run = null;
          }
        }
      }
      this._holds.push((x, z) => x > x0 + R && x < x1 - R && z > z0 + R && z < z1 - R);
    }
    this._apply();
  }

  circle(x, z, r, y = 0, { hold = true, color = ATTACK } = {}) {
    const n = Math.max(12, Math.round(r * 3));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const ax = x + Math.cos(a0) * r, az = z + Math.sin(a0) * r, bx = x + Math.cos(a1) * r, bz = z + Math.sin(a1) * r;
      if (this._open((ax + bx) / 2, y, (az + bz) / 2)) this._wall(ax, az, bx, bz, y, color);
    }
    if (hold) this._holds.push((px, pz) => Math.hypot(px - x, pz - z) < r - R);
    this._apply();
  }

  lines(boxes, color = 0xff5a48) {
    const physics = this.ctx.peek('physics');
    for (const b of boxes) {
      // stand the wall on the ground under its middle (a line can cross several levels)
      const hit = physics?.raycast?.(b.x, b.y + b.h / 2, b.z, 0, -1, 0, b.h + 2);
      const y = hit?.hit ? hit.point.y : 0;
      if (b.w >= b.d) this._wall(b.x - b.w / 2 + 0.15, b.z, b.x + b.w / 2 - 0.15, b.z, y, color);
      else this._wall(b.x, b.z - b.d / 2 + 0.15, b.x, b.z + b.d / 2 - 0.15, y, color);
      const f = [b.x - b.w / 2 - R, b.x + b.w / 2 + R, b.y - b.h / 2, b.y + b.h / 2, b.z - b.d / 2 - R, b.z + b.d / 2 + R];
      this._blocks.push((x, py, z) => x > f[0] && x < f[1] && py > f[2] - 1.8 && py < f[3] && z > f[4] && z < f[5]);
    }
    this._apply();
  }

  _apply() {
    const mv = this.ctx.peek('player')?.movement;
    if (mv) mv.fence = this._holds.length || this._blocks.length ? this._fence : null;
  }

  clear() {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      o.geometry.dispose();
    }
    this._holds = [];
    this._blocks = [];
    this.active = false;
    const mv = this.ctx.peek('player')?.movement;
    if (mv && mv.fence === this._fence) mv.fence = null;
  }

  update(dt) {
    if (!this.active) return;
    this._t += dt;
    this._tex.offset.set(this._t * 0.12, this._t * 0.05);
    const pulse = 0.36 + 0.08 * Math.sin(this._t * 3.2);
    for (const m of this._mats.values()) m.wall.opacity = pulse;
  }
}
