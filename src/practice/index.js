/**
 * PracticeSystem — a strafing dummy at the far spawn, for offline aim practice
 * (and for tuning aim assist before the networked opponent exists).
 *
 * Takes hits through its Avatar colliders: physics emits `damage:dealt` with the
 * avatar as target, this listener applies HP and marks `killed` on the same
 * event object (the pattern ARCHITECTURE.md prescribes: the target applies
 * damage). The listener is prepended so the HUD and audio see `killed`.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Avatar, loadCharacterModel } from '../opponent/avatar.js';
import { applyDamage, MAX_HP } from '../opponent/hitbox.js';
import { blastDamage } from '../weapons/grenades.js';
import { cleanKnock, startBotKnock, knockBot, wallDamage } from '../weapons/knock.js';

const RESPAWN_S = 2;
const STRAFE_HALF = 5; // metres either side of the spawn
const FACE_PLAYER = true;

export class PracticeSystem {
  static id = 'practice';
  static deps = ['physics', 'world'];

  async init(ctx) {
    this.ctx = ctx;
    this.physics = ctx.get('physics');
    this.world = ctx.get('world');
    this.rng = ctx.rng.fork();
    this.dummy = { name: 'DUMMY', isAvatar: true, hp: MAX_HP };
    const model = await loadCharacterModel();
    this.avatar = new Avatar(ctx.scene, this.physics, { owner: this.dummy, name: 'practice-dummy', lite: !!ctx.config.q?.lite, model, clone: cloneSkinned });
    this.dummy.avatar = this.avatar;
    this._deadUntil = 0;
    this._phase = 0;
    this._speed = 0.8;
    this._retarget = 0;
    this.kills = 0;

    // prepend: HUD and audio must see `killed` on the killing shot.
    this._off = ctx.events.prepend('damage:dealt', (e) => {
      if (!e || e.target !== this.dummy || !this.avatar.alive) return;
      const wp = ctx.peek('weapons');
      const def = e.weapon ? wp?.states?.get(e.weapon)?.def : wp?.current;
      const r = applyDamage(this.dummy.hp, e.amount ?? 0, e.headshot ? 'head' : 'body', def);
      this.dummy.hp = r.hp;
      e.amount = r.amount;
      // a rocket punch throws it (a wall at the end of the flight costs more)
      const kv = !r.killed && e.knock ? cleanKnock(e.knock) : null;
      if (kv) {
        const p = this.avatar.position ?? this._pos;
        this._fly = { x: p.x, y: p.y, z: p.z };
        startBotKnock(this._fly, kv);
        this._flyWall = wallDamage(kv);
        this._flyRest = 0;
      }
      if (r.killed) {
        e.killed = true;
        this.kills++;
        this.avatar.setAlive(false);
        this._deadUntil = ctx.time.elapsed + RESPAWN_S;
        ctx.events.emit('actor:death', { actor: this.dummy, point: e.point, impulse: null });
      }
    });
    // my grenades hurt the dummy (online, the host decides; here we are alone)
    this._offBoom = ctx.events.on('grenade:explode', (e) => {
      if (!this.active || !this.avatar.alive || e?.owner !== 'me') return;
      const p = this.avatar.position, b = e.position;
      const chest = new THREE.Vector3(p.x, p.y + 1.0, p.z);
      const d = chest.distanceTo(b);
      const dmg = blastDamage(e.kind, d);
      if (dmg < 1 || !this.physics.lineOfSight(new THREE.Vector3(b.x, b.y + 0.2, b.z), chest)) return;
      ctx.events.emit('damage:dealt', { target: this.dummy, amount: dmg, headshot: false, point: chest, weapon: e.kind === 'rocket' ? 'rocket' : 'grenade' });
    });
    // free play has no match to bring me back: a fall that empties the bar
    // respawns me here (a party or duel takes over before this can fire)
    this._meBackAt = 0;
    this._offMe = ctx.events.on('player:death', () => {
      if (this.active && !ctx.peek('party')?.active) this._meBackAt = ctx.time.elapsed + RESPAWN_S;
    });
    this.active = true;
    this._place(0);
  }

  /** Practice dummy on/off (off during a duel). */
  setActive(on) {
    this.active = on;
    if (on) this.avatar.setAlive(true);
    else this.avatar.hide();
    if (on) this.dummy.hp = MAX_HP;
    this._fly = null;
  }

  update(dt, ctx) {
    if (this._meBackAt && ctx.time.elapsed >= this._meBackAt) {
      this._meBackAt = 0;
      const pl = ctx.peek('player');
      if (pl?.health?.dead) pl.respawn(0);
    }
    if (!this.active) return;
    this.avatar.tick(dt);
    const now = ctx.time.elapsed;
    if (!this.avatar.alive) {
      if (now >= this._deadUntil) {
        this.dummy.hp = MAX_HP;
        this._fly = null;
        this.avatar.setAlive(true);
      } else return;
    }
    if (this._fly) {
      this._flyStep(dt, now);
      return;
    }
    // Deterministic strafe: a sine whose speed changes every 1-2.5 s.
    if (now >= this._retarget) {
      this._speed = this.rng.range(0.5, 1.6);
      this._retarget = now + this.rng.range(1, 2.5);
    }
    this._phase += dt * this._speed;
    this._place(Math.sin(this._phase) * STRAFE_HALF);
  }

  /** thrown by a punch: fly, slam a wall, rest a moment, then strafe again */
  _flyStep(dt, now) {
    const f = this._fly;
    if (f._kb) {
      for (let left = dt; left > 1e-6 && f._kb; left -= 0.05) {
        if (knockBot(f, Math.min(0.05, left), this.physics) === 'wall' && this._flyWall) {
          const w = f._kb?.wall ?? { x: f.x, y: f.y + 1.1, z: f.z };
          const dmg = this._flyWall;
          this._flyWall = 0;
          this.ctx.events.emit('impact:wallslam', { point: new THREE.Vector3(w.x, w.y, w.z) });
          this.ctx.events.emit('damage:dealt', { target: this.dummy, amount: dmg, headshot: false, point: new THREE.Vector3(f.x, f.y + 1.1, f.z), weapon: 'fist' });
          if (!this.avatar.alive) { this._fly = null; return; }
        }
      }
      this.avatar.setPose(f.x, f.y, f.z, this._yaw ?? 0);
      if (!f._kb) this._flyRest = now + 1;
      return;
    }
    if (now >= this._flyRest) this._fly = null;
  }

  _place(offsetX) {
    const sp = this.world.spawn(1);
    const x = sp.position.x + offsetX;
    const z = sp.position.z;
    const y = this.world.groundHeight(x, z);
    let yaw = sp.yaw;
    if (FACE_PLAYER) {
      // The player may not exist yet: practice initialises before it.
      const pl = this.ctx.peek('player');
      const p = pl?.movement ? pl.position : null;
      if (p) yaw = Math.atan2(p.x - x, p.z - z);
    }
    this.avatar.setPose(x, y, z, yaw);
    this._pos = { x, y, z };
    this._yaw = yaw;
  }

  dispose() {
    this._off?.();
    this._offMe?.();
    this.avatar.dispose();
  }
}
