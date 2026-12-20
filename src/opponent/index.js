/**
 * OpponentSystem — the other players.
 *
 * Duel: one remote player, `avatar` / `target` / `push(t, state)`.
 * Party (3-8 players): any number of remote players by id, through
 * `add(id, opts)` / `pushFor(id, t, state)` / `remove(id)`; `others` lists
 * them all (duel included), `aimTarget()` picks the enemy nearest the
 * crosshair for aim assist.
 *
 * Each remote player is drawn as the neon Avatar, 100 ms behind its newest
 * state snapshot (SnapshotBuffer), so 30 Hz updates move smoothly at 60 fps.
 * Its colliders report its `target` as the hit actor: the local weapon's
 * bullets emit `damage:dealt` with that target, which MatchSystem / PartySystem
 * turn into a hit claim for the host (a remote player's HP is never changed
 * locally).
 */
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Avatar, loadCharacterModel } from './avatar.js';
import { SnapshotBuffer } from '../match/interp.js';
import { Rope } from '../fx/rope.js';
import * as THREE from 'three';

const _hand = new THREE.Vector3();
const _dir = new THREE.Vector3();

const DELAY = 0.1; // seconds behind the newest snapshot, at least
const DELAY_MAX = 0.35;
export const ENEMY_ACCENT = 0xff5a36;
export const TEAM_ACCENT = 0x2fd8ff;

/** One remote player: avatar + snapshot buffer + its hit-actor identity. */
class Remote {
  constructor(ctx, model, { id, name, enemy = true, accent }) {
    this.id = id;
    this.enemy = enemy;
    this.target = { name: name ?? 'OPPONENT', isOpponent: true, remoteId: id };
    this.avatar = new Avatar(ctx.scene, ctx.get('physics'), {
      owner: this.target,
      name: `remote-${id}`,
      lite: !!ctx.config.q?.lite,
      model,
      clone: cloneSkinned,
      accent: accent ?? (enemy ? ENEMY_ACCENT : TEAM_ACCENT),
    });
    this.target.avatar = this.avatar;
    this.buffer = new SnapshotBuffer();
    this._ctx = ctx;
    this._rope = null; // made the first time this player grapples
    this._hookT = 0;
    this._hook = new THREE.Vector3();
    this._s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: 'rifle', rl: false, alive: false, air: false, crouch: false, ln: 0 };
    this.delay = DELAY;
  }

  step(dt, now, replay = false) {
    const s = this._s;
    const av = this.avatar;
    // how far behind to draw: far enough to cover this link's jitter (SnapshotBuffer.late),
    // eased (time runs up to 50% slower or 5% faster while it moves) so nothing jumps
    if (!replay) {
      const want = Math.min(DELAY_MAX, Math.max(DELAY, this.buffer.late + 0.07));
      const d = want - this.delay;
      this.delay += d > 0 ? Math.min(d, dt * 0.5) : Math.max(d, -dt * 0.05);
    }
    if (this.buffer.sample(now - (replay ? DELAY : this.delay), s)) {
      if (av.alive !== !!s.alive) av.setAlive(!!s.alive);
      if (s.alive) av.setPose(s.x, s.y, s.z, s.yaw);
      av.setAir(s.air);
      av.setCrouch(s.crouch);
      av.setLean?.(s.ln ?? 0);
      av.setAim(s.pitch ?? 0);
      if (s.w) av.setWeapon(s.w);
      av.setReloading(!!s.rl);
      av.setCloak?.(!!s.ck && !!s.alive); // PREYSIGHT's cloak: only a shimmer
    }
    av.tick(dt);
    this._grapple(dt);
  }

  /** Their rope: the hook flies out to the anchor, then the line stays taut to their gun. */
  _grapple(dt) {
    const s = this._s;
    const av = this.avatar;
    const on = !!s.g && !!s.alive && av.root?.visible !== false;
    if (!on) {
      this._hookT = 0;
      this._rope?.hide();
      return;
    }
    if (!this._rope) this._rope = new Rope(this._ctx.scene);
    av.muzzleWorld?.(_hand) ?? _hand.set(s.x, s.y + 1.3, s.z);
    this._hook.set(s.gx, s.gy, s.gz);
    const fly = Math.min(1, (this._hookT += dt) / 0.18);
    if (fly < 1) this._hook.lerpVectors(_hand, this._hook, fly);
    _dir.subVectors(this._hook, _hand);
    const cam = this._ctx.camera?.position ?? _hand;
    this._rope.draw(_hand, this._hook, { slack: fly < 1 ? 0.3 : 0, wave: fly < 1 ? 0.6 : 0, twang: fly < 1 ? 0 : Math.max(0, 1 - (this._hookT - 0.18) * 3), time: this._hookT, dir: _dir, cam });
  }
}

export class OpponentSystem {
  static id = 'opponent';
  static deps = ['physics', 'world'];

  async init(ctx) {
    this.ctx = ctx;
    this.model = await loadCharacterModel();
    // the duel opponent: always there, hidden outside a duel
    this.duel = new Remote(ctx, this.model, { id: 'opp', name: 'OPPONENT' });
    this.target = this.duel.target;
    this.avatar = this.duel.avatar;
    this.visible = false;
    this.avatar.hide();
    /** party players by id */
    this.party = new Map();
    /** Killcam replay: when set, every remote is drawn at this past time instead of now. */
    this.replayAt = null;
    this._ghost = null;
    // built now, while loading: making it at the first death froze the game ~1 s
    this.ghost();
  }

  /** The duel opponent ('opp') or a party player, by id. */
  remote(id) {
    if (id === 'me') return this._ghost; // my stand-in (killcam / Play of the Game replays)
    return id === 'opp' ? this.duel : this.party.get(id) ?? null;
  }

  /**
   * A stand-in for ME, seen from the killer's eyes in the killcam. Fed with my
   * own recorded states; never hittable.
   */
  ghost() {
    if (!this._ghost) {
      this._ghost = new Remote(this.ctx, this.model, { id: 'me', name: 'YOU', enemy: true });
      this._ghost.avatar.noHit = true;
      this._ghost.avatar.hide();
    }
    return this._ghost;
  }

  /** Every remote player currently in play (the duel opponent or the party). */
  get others() {
    if (this.party.size) return [...this.party.values()];
    return this.visible ? [this.duel] : [];
  }

  // ------------------------------------------------------------------ duel --
  /** New authoritative state for the duel opponent (t in seconds, sender clock rebased by MatchSystem). */
  push(t, state) {
    this.duel.buffer.push(t, state, this.ctx.time.raw);
  }

  /** Show/hide the duel opponent entirely (menus, lobby, between matches). */
  setVisible(v) {
    this.visible = v;
    if (!v) {
      this.avatar.hide();
      this.duel.buffer = new SnapshotBuffer();
    }
  }

  // ----------------------------------------------------------------- party --
  /** Add (or recolour) a party player. */
  add(id, { name, enemy = true } = {}) {
    const old = this.party.get(id);
    if (old && old.enemy === enemy) {
      old.target.name = name ?? old.target.name;
      return old;
    }
    if (old) this.remove(id);
    const r = new Remote(this.ctx, this.model, { id, name, enemy });
    r.avatar.hide();
    // teammates can't be hit (no friendly fire): my bullets pass through them
    r.avatar.noHit = !enemy;
    this.party.set(id, r);
    return r;
  }

  get(id) {
    return this.party.get(id) ?? null;
  }

  pushFor(id, t, state) {
    this.party.get(id)?.buffer.push(t, state, this.ctx.time.raw);
  }

  remove(id) {
    const r = this.party.get(id);
    if (!r) return;
    r.avatar.dispose();
    this.party.delete(id);
  }

  clearParty() {
    for (const id of [...this.party.keys()]) this.remove(id);
  }

  /**
   * The living enemy closest to the crosshair (smallest angle from the view
   * direction), or null. eye: {x,y,z}; yaw/pitch: the player's view.
   */
  aimTarget(eye, yaw) {
    let best = null, bestA = Infinity;
    for (const r of this.others) {
      const av = r.avatar;
      if (!r.enemy || !av.alive || !av.root?.visible || av.cloaked) continue; // aim assist never finds a cloaked hunter
      const dx = av.position.x - eye.x, dz = av.position.z - eye.z;
      let a = Math.atan2(-dx, -dz) - yaw;
      a -= Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
      if (Math.abs(a) < bestA) {
        bestA = Math.abs(a);
        best = av;
      }
    }
    return best;
  }

  update(dt, ctx) {
    const step = ctx.time.dt || dt;
    const now = this.replayAt ?? ctx.time.raw;
    const replay = this.replayAt != null;
    if (this.visible) this.duel.step(step, now, replay);
    for (const r of this.party.values()) r.step(step, now, replay);
    if (replay && this._ghost) this._ghost.step(step, now, true);
  }

  dispose() {
    this.duel.avatar.dispose();
    this.clearParty();
  }
}
