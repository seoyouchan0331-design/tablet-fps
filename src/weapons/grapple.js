/**
 * The grapple revolver's hook (HK-6 TETHER, `def.grapple`).
 *
 *   idle  → fire(): a ray finds what the hook will bite within `range`;
 *   fly   → the hook travels to it at `speed`, the rope paying out behind;
 *   pull  → it bit: the player is reeled in (see pull()) until close, out of
 *           time, jumped off, released by pressing again, or the line is cut;
 *   reel  → it missed: the hook falls back to the gun on a slack line.
 *
 * The pull is what makes it feel like a rope and not a teleport:
 *   - the reel force ramps in over 0.15 s (no snap on the first frame);
 *   - the rope only PULLS: its length shortens at `reel` m/s and any speed
 *     away from the anchor past that length is removed, so moving sideways
 *     swings you around the anchor like a pendulum;
 *   - most of gravity is held off while reeling, but not all: the arc sags;
 *   - letting go keeps the speed (momentum carries you over a ledge), with a
 *     small hop when the anchor is above you so you clear the lip.
 */
import * as THREE from 'three';
import { MASK } from '../physics/surfaces.js';
import { GRAVITY } from '../player/tuning.js';
import { Rope } from '../fx/rope.js';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Vector3();

export class Grapple {
  constructor(ctx, physics) {
    this.ctx = ctx;
    this.physics = physics;
    this.state = 'idle';
    this.hook = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, -1);
    this.target = new THREE.Vector3();
    this.anchor = new THREE.Vector3();
    this.hand = new THREE.Vector3();
    this.hit = false;
    this.t = 0;
    this.cooldown = 0;
    this.ropeLen = 0;
    this.time = 0;
    this._twang = 0;
    this._los = 0;
    this.rope = ctx.scene ? new Rope(ctx.scene) : null;
    this.stats = { fired: 0, bit: 0, released: '' };
  }

  get busy() {
    return this.state !== 'idle';
  }

  /** Is a player being pulled (net: draw their rope)? */
  get attached() {
    return this.state === 'pull';
  }

  /** Throw the hook from `hand` along the aim (`eye`, `aim`). */
  fire(cfg, eye, aim, hand) {
    if ((this.state !== 'idle' && this.state !== 'reel') || this.cooldown > 0) return false;
    const h = this.physics?.raycast?.(eye, aim, cfg.range, MASK.WORLD);
    this.hit = !!h?.hit;
    if (this.hit) this.target.copy(h.point).addScaledVector(aim, -0.05);
    else this.target.copy(eye).addScaledVector(aim, cfg.range);
    this.hook.copy(hand);
    this.hand.copy(hand);
    this.dir.subVectors(this.target, hand).normalize();
    this.state = 'fly';
    this.t = 0;
    this.stats.fired++;
    this.ctx.events?.emit?.('grapple:fire', { hit: this.hit, target: this.target });
    return true;
  }

  /** Let go (keeps the player's speed). `why` is for tests and the dev panel. */
  release(why = 'release') {
    if (this.state === 'pull' || this.state === 'fly') {
      this.state = 'reel';
      this.t = 0;
      this.stats.released = why;
      this.ctx.events?.emit?.('grapple:release', { why });
    }
  }

  /** Drop everything at once (death, round reset, weapon gone). */
  reset() {
    this.state = 'idle';
    this.cooldown = 0;
    this.rope?.hide();
  }

  /**
   * Per frame: move the hook, draw the rope. `hand` is the gun's muzzle in
   * world space; `cam` the eye (for the rope strip).
   */
  update(dt, cfg, hand, cam) {
    this.time += dt;
    if (this.cooldown > 0 && this.state === 'idle') this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.state === 'idle') {
      this.rope?.hide();
      return;
    }
    this.t += dt;
    this.hand.copy(hand);
    let slack = 0, wave = 0, twang = 0;
    if (this.state === 'fly') {
      const left = this.hook.distanceTo(this.target);
      const step = cfg.speed * dt;
      if (step >= left) {
        this.hook.copy(this.target);
        if (this.hit) {
          this.state = 'pull';
          this.t = 0;
          this.anchor.copy(this.target);
          this.ropeLen = Infinity; // set from the real distance on the first pull step
          this._twang = 1;
          this.stats.bit++;
          // the cooldown only starts once it has bitten: a miss can be thrown again at once
          this.cooldown = cfg.cooldown;
          this.ctx.events?.emit?.('grapple:bite', { at: this.anchor });
        } else {
          this.state = 'reel';
          this.t = 0;
        }
      } else {
        this.hook.addScaledVector(this.dir, step);
      }
      const f = Math.min(1, this.t / 0.35);
      slack = 0.12 + 0.25 * f; // pays out: hangs a little more the further it goes
      wave = 1 - 0.6 * f;
    } else if (this.state === 'pull') {
      this._twang = Math.max(0, this._twang - dt * 3.2);
      twang = this._twang;
      slack = this.t < 0.08 ? 0.3 * (1 - this.t / 0.08) : 0; // the line snaps taut
    } else if (this.state === 'reel') {
      // back to the gun on a slack line, faster as it comes
      _v.subVectors(hand, this.hook);
      const d = _v.length();
      const sp = 30 + 60 * Math.min(1, this.t / 0.3);
      if (d <= sp * dt || this.t > 1.2) {
        this.state = 'idle';
        this.rope?.hide();
        return;
      }
      this.hook.addScaledVector(_v.divideScalar(d), sp * dt);
      slack = Math.min(0.55, 0.3 + this.t * 1.5);
    }
    if (this.rope && cam) {
      const dir = this.state === 'reel' ? _c.subVectors(this.hook, hand) : this.dir;
      this.rope.draw(hand, this.hook, { slack, wave, twang, time: this.time, dir, cam });
    }
  }

  /**
   * Fixed step, before the player moves: reel the player in. `mv` is the
   * player's Movement; `jump` whether jump was pressed this step.
   */
  pull(h, cfg, mv, jump) {
    if (this.state !== 'pull' || !mv) return;
    const p = mv.position;
    _c.set(p.x, p.y + mv.eyeHeight * 0.8, p.z); // the chest
    _n.subVectors(this.anchor, _c);
    const dist = _n.length();
    _n.divideScalar(Math.max(1e-4, dist));
    const v = mv.velocity;
    if (dist < cfg.release) return this._letGo(mv, 'arrived');
    if (this.t > cfg.hold) return this._letGo(mv, 'time');
    if (jump) {
      v.y = Math.max(v.y, 0) + 4.5;
      return this._letGo(mv, 'jump');
    }
    // the line is cut when something comes between (checked a few times a second)
    if ((this._los += h) > 0.1) {
      this._los = 0;
      _v.copy(_n);
      const hit = this.physics?.raycast?.(_c, _v, dist - 0.4, MASK.WORLD);
      if (hit?.hit) return this._letGo(mv, 'blocked');
    }
    if (this.ropeLen === Infinity) this.ropeLen = dist;
    this.ropeLen = Math.max(cfg.release, Math.min(this.ropeLen, dist) - cfg.reel * h);
    const ramp = Math.min(1, this.t / 0.08);
    // reel force along the rope, up to the reel speed; easing off over the last
    // few metres so the player arrives at the anchor instead of slamming into it
    const top = Math.min(cfg.maxSpeed, 4 + dist * 3.2);
    let along = v.dot(_n);
    if (along < top) v.addScaledVector(_n, Math.min(top - along, cfg.accel * ramp * h));
    else v.addScaledVector(_n, -Math.min(along - top, cfg.accel * 1.6 * h));
    // hold off most of gravity (movement adds it back this step)
    v.y -= GRAVITY * 0.62 * ramp * h;
    // the rope only pulls: past its length, no speed away from the anchor
    along = v.dot(_n);
    if (dist > this.ropeLen && along < 0) v.addScaledVector(_n, -along);
    // damping across the rope: a little while far (the swing settles instead of
    // orbiting), more over the last metres, where the rope swings round to point
    // up at the anchor and the speed it built would otherwise fling you past it
    along = v.dot(_n);
    const near = Math.max(0, 1 - dist / 6);
    const k = Math.min(1, (0.5 + 24 * near * near) * h);
    v.x -= (v.x - _n.x * along) * k;
    v.z -= (v.z - _n.z * along) * k;
    v.y -= (v.y - _n.y * along) * k * near;
    // off the ground: friction would eat the pull
    if (mv.grounded) {
      v.y = Math.max(v.y, _n.y > -0.4 ? 2.6 : v.y);
      mv.launch(v.x, v.y, v.z);
    }
    // speed cap (keeps it a traversal tool, not a cannon)
    const s = v.length();
    if (s > cfg.maxSpeed * 1.15) v.multiplyScalar((cfg.maxSpeed * 1.15) / s);
  }

  _letGo(mv, why) {
    const v = mv.velocity;
    // reaching a ledge above: a small hop to clear its lip
    if (why === 'arrived' && this.anchor.y > mv.position.y + 0.4) v.y = Math.max(v.y, 5.2);
    this.release(why);
  }

  dispose() {
    this.rope?.dispose();
  }
}
