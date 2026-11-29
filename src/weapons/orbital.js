/**
 * OrbitalSystem — the orbital laser, a power weapon a map places
 * (layout.power: { x, y, z }).
 *
 * It appears on its spot (a glowing orb in a light column). Whoever walks
 * into it holds it, and a LASER button shows (key F):
 *   1. LASER: the view leaves your body for the sky high over the base,
 *      looking down. Drag (or the move stick) pans a target ring over the
 *      map; your body stays where it is, unable to walk or shoot.
 *   2. FIRE: a wide beam strikes the ring for BEAM.time seconds. Its foot
 *      slowly follows the ring (BEAM.speed m/s), burning everyone within
 *      BEAM.radius. Everyone sees it.
 *   BACK leaves the sky view before firing (you keep the laser).
 * Die holding it and it drops where you fell, for a little while.
 *
 * Who decides:
 *   - in a party match, the host (party/index.js `_hostPower`): spawns,
 *     pickups, the beam's life and its damage; this system draws what the
 *     host says (`setState`) and, for the holder, runs the sky view and
 *     reports the beam's foot (`party.orbitalAim`);
 *   - alone (practice), this system runs the same life cycle locally (no
 *     damage: there is nobody to burn).
 */
import * as THREE from 'three';

export const BEAM = { time: 6, speed: 4, radius: 4, tick: 0.25, damage: 10, every: 90, first: 30, drop: 10, warn: 10 };
/**
 * Does a beam whose foot is at b burn someone standing at q? Within its
 * radius, and on the level it struck: the beam stops at the first surface
 * it meets (a roof shields the room under it), but it scorches a couple of
 * metres up and down there (stairs, crates, a jump).
 */
export function burns(b, q) {
  return Math.hypot(q.x - b[0], q.z - b[2]) <= BEAM.radius && q.y > b[1] - 2.0 && q.y < b[1] + 3.0;
}

const BEAM_DROP = 0.25; // seconds for the beam to fall out of the sky
const SKY = { height: 44, back: 14, pan: 30, stick: 16 }; // the sky view: metres up and behind, pan per radian / per second

const CSS = `
.ow-orbital { position: fixed; z-index: 30; height: 52px; border-radius: 26px; border: 2px solid #ff5a3c;
  background: rgba(40,8,4,.72); color: #ffd9cf; font: 800 15px "Inter","Helvetica Neue",Arial,sans-serif;
  letter-spacing: .08em; display: none; align-items: center; justify-content: center; padding: 0 20px;
  box-shadow: 0 0 18px rgba(255,90,60,.55); touch-action: none; user-select: none; -webkit-user-select: none; cursor: pointer; }
.ow-orbital.main { right: calc(7% + 270px); bottom: calc(26% + 150px); min-width: 112px; }
.ow-orbital.back { left: 24px; top: 24px; min-width: 80px; height: 44px; border-color: #c9d3dc; color: #e8f0f6; background: rgba(10,16,22,.7); box-shadow: none; }
.ow-orbital.on { display: flex; }
.ow-orbital.fire { background: #ff5a3c; color: #1a0400; min-width: 150px; height: 64px; border-radius: 32px; font-size: 18px; }
.ow-orbital.firing { background: #7a2416; color: #ffd9cf; }
.ow-orbital-hint { position: fixed; z-index: 29; left: 50%; top: 18px; transform: translateX(-50%); display: none;
  padding: 6px 14px; border-radius: 8px; background: rgba(10,16,22,.7); color: #ffd9cf;
  font: 700 13px "Inter","Helvetica Neue",Arial,sans-serif; letter-spacing: .06em; pointer-events: none; }
.ow-orbital-hint.on { display: block; }
body.ow-sky .ow-touch .tb { display: none !important; }
.ow-orbital.main.fire { right: calc(7% + 40px); bottom: calc(26% + 20px); }
`;

export class OrbitalSystem {
  static id = 'orbital';
  static deps = ['world', 'player', 'physics'];

  async init(ctx) {
    this.ctx = ctx;
    this._map = null;
    /** What everyone sees: { at: [x,y,z] | null, holder: id | null, beam: [x,y,z] | null } */
    this.state = { at: null, holder: null, beam: null };
    this.me = 'me'; // my id in this state (a party id in a match)
    this.mode = 'none'; // mine: 'none' | 'aim' (sky view) | 'beam' (sky view, firing)
    this.reticle = new THREE.Vector3();
    this._foot = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._local = null; // practice: { next, until }

    const root = (this.root = new THREE.Group());
    root.name = 'orbital';
    ctx.scene.add(root);
    const red = (this._red = new THREE.MeshBasicMaterial({ color: 0xff5a3c, toneMapped: false, side: THREE.DoubleSide }));
    const glow = (this._glowMat = new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    this._white = new THREE.MeshBasicMaterial({ color: 0xfff0e8, toneMapped: false });
    this._aimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false, side: THREE.DoubleSide });
    // the pickup: an orb in a column of light
    this._geos = [];
    const geo = (g) => (this._geos.push(g), g);
    this.orb = new THREE.Group();
    const orb = new THREE.Mesh(geo(new THREE.IcosahedronGeometry(0.42, 1)), red);
    orb.position.y = 1.1;
    const col = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.55, 0.7, 6, 20, 1, true)), glow);
    col.position.y = 3;
    this.orb.add(orb, col);
    this.orb.visible = false;
    this._orbMesh = orb;
    // the beam: a core and a wide halo from high in the sky to its foot, a burning ring on the ground
    const ringGeo = geo(new THREE.RingGeometry(BEAM.radius - 0.25, BEAM.radius, 48));
    ringGeo.rotateX(-Math.PI / 2);
    const discGeo = geo(new THREE.CircleGeometry(BEAM.radius, 48));
    discGeo.rotateX(-Math.PI / 2);
    this.beam = new THREE.Group();
    const core = new THREE.Mesh(geo(new THREE.CylinderGeometry(1.2, 1.2, 1, 20, 1, true)), this._white);
    const halo = new THREE.Mesh(geo(new THREE.CylinderGeometry(BEAM.radius * 0.8, BEAM.radius, 1, 32, 1, true)), glow);
    const ring = new THREE.Mesh(ringGeo, red);
    const disc = new THREE.Mesh(discGeo, glow);
    const rings = [0, 1, 2, 3].map(() => {
      const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      this.beam.add(r);
      return r;
    });
    this._beamParts = { core, halo, ring, disc, rings };
    this.beam.add(core, halo, ring, disc);
    this._tmpFoot = new THREE.Vector3();
    this._jit = new THREE.Vector3();
    this.beam.visible = false;
    // my target ring in the sky view (drawn over everything)
    this.aim = new THREE.Group();
    const aimRing = new THREE.Mesh(ringGeo, this._aimMat);
    const cross = [new THREE.BoxGeometry(1.6, 0.02, 0.12), new THREE.BoxGeometry(0.12, 0.02, 1.6)].map((g) => new THREE.Mesh(geo(g), this._aimMat));
    this.aim.add(aimRing, ...cross);
    this.aim.renderOrder = 10;
    this.aim.visible = false;
    root.add(this.orb, this.beam, this.aim);

    // buttons: LASER / FIRE, and BACK in the sky view; key F presses the main one
    this._style = document.createElement('style');
    this._style.textContent = CSS;
    document.head.appendChild(this._style);
    const button = (cls, text, act, fn) => {
      const b = document.createElement('div');
      b.className = `ow-orbital ${cls}`;
      b.textContent = text;
      b.dataset.act = act;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
      document.body.appendChild(b);
      return b;
    };
    this.button = button('main', 'LASER', 'orbital', () => this.press());
    this.backButton = button('back', 'BACK', 'orbital-back', () => this.leaveSky());
    this.hint = document.createElement('div');
    this.hint.className = 'ow-orbital-hint';
    this.hint.textContent = 'DRAG TO AIM · FIRE';
    document.body.appendChild(this.hint);
    this._onKey = (e) => {
      if (e.code === 'KeyF' && !e.repeat) this.press();
      if (e.code === 'Escape' && this.mode === 'aim') this.leaveSky();
    };
    addEventListener('keydown', this._onKey);
  }

  get aiming() {
    return this.mode !== 'none';
  }

  /** Who decides: a party match or a duel (their host), or null (alone: this system). */
  _party() {
    const party = this.ctx.peek('party');
    if (party?.phase === 'match') return party;
    const duel = this.ctx.peek('match');
    return duel?.phase === 'match' ? duel : null;
  }

  /** The host's word (party): what to draw and who holds it. */
  setState(s, me) {
    const was = this.state;
    this.state = { at: s.at ?? null, holder: s.holder ?? null, beam: s.beam ?? null };
    this.me = me;
    // my own beam: the host only relays it; keep my local foot so it doesn't jump back
    if (this.state.holder === me && this.state.beam) {
      if (!was.beam) this._foot.set(...this.state.beam);
      this.state.beam = [this._foot.x, this._foot.y, this._foot.z];
    }
  }

  /** The main button: LASER (go up), then FIRE. */
  press() {
    const s = this.state;
    if (s.holder !== this.me || s.beam) return;
    if (this.mode === 'none') return this._enterSky();
    if (this.mode !== 'aim') return;
    const at = [this.reticle.x, this.reticle.y, this.reticle.z];
    this._foot.set(...at);
    this.mode = 'beam';
    const party = this._party();
    if (party) return party.orbitalFire(at);
    s.beam = at; // practice
    this._local.until = this._clock + BEAM.time;
  }

  _enterSky() {
    const player = this.ctx.peek('player');
    if (!player || player.health?.dead) return;
    const P = player.position;
    // start the ring a little ahead of where you look
    const f = player.forward;
    this.reticle.set(P.x + f.x * 12, P.y, P.z + f.z * 12);
    this._ground(this.reticle);
    this.mode = 'aim';
    this._hadControl = player.controlEnabled;
    player.setControlEnabled(false);
    if (this.ctx.viewScene) this.ctx.viewScene.visible = false;
  }

  /** Back to your own eyes. */
  leaveSky() {
    if (this.mode === 'none') return;
    if (this.mode === 'aim' || !this.state.beam) this.mode = 'none';
    else return; // a fired beam runs its course
    this._restore();
  }

  _restore() {
    this.mode = 'none';
    const player = this.ctx.peek('player');
    if (player && this._hadControl && !player.health?.dead) player.setControlEnabled(true);
    this._hadControl = false;
    if (this.ctx.viewScene) this.ctx.viewScene.visible = true;
  }

  /** Drop a point onto whatever is under it (a roof, the deck), or leave it. */
  _ground(v) {
    const physics = this.ctx.peek('physics');
    const hit = physics?.raycast(v.x, 60, v.z, 0, -1, 0, 120, physics.MASK?.WORLD);
    if (hit?.hit) v.y = hit.point.y;
    return v;
  }

  _practice() {
    const L = this.ctx.peek('world')?.layout;
    const s = this.state;
    this._local ??= { next: this._clock + 3, until: 0 };
    const loc = this._local;
    if (!L?.power) return;
    this.me = 'me';
    if (!s.at && s.holder == null && this._clock >= loc.next) s.at = [L.power.x, L.power.y, L.power.z];
    const P = this.ctx.peek('player')?.position;
    if (s.at && P && Math.hypot(P.x - s.at[0], P.z - s.at[2]) < 1.3 && Math.abs(P.y - s.at[1]) < 1.5) {
      s.at = null;
      s.holder = 'me';
      this.ctx.peek('ui')?.banner?.show?.('Orbital laser', 'Press LASER');
    }
    // the practice dummy burns (alone, nobody else decides)
    const pr = this.ctx.peek('practice');
    if (s.beam && pr?.active !== false && pr?.avatar?.alive && this._clock >= (loc.tick ?? 0)) {
      loc.tick = this._clock + BEAM.tick;
      const q = pr.avatar.position;
      if (burns(s.beam, q)) this.ctx.events.emit('damage:dealt', { target: pr.dummy, amount: BEAM.damage, headshot: false, point: q, weapon: 'laser' });
    }
    if (s.beam && this._clock >= loc.until) {
      s.beam = null;
      s.holder = null;
      loc.next = this._clock + 10; // practice: back soon
    }
  }

  update(dt, ctx) {
    this._clock = (this._clock ?? 0) + dt;
    const world = ctx.peek('world');
    if (world?.mapId !== this._map) {
      this._map = world?.mapId;
      this.state = { at: null, holder: null, beam: null };
      this._local = null;
      if (this.mode !== 'none') this._restore();
    }
    const party = this._party();
    if (!party && world?.layout?.power) this._practice();
    else if (!party) this.state = { at: null, holder: null, beam: null };

    const s = this.state;
    const player = ctx.peek('player');
    const dead = !!player?.health?.dead;
    // lost it (died, the beam ended, the match ended): back to my eyes
    if (this.mode !== 'none' && (dead || s.holder !== this.me || (this.mode === 'beam' && !s.beam))) this._restore();

    if (this.mode !== 'none') {
      // pan the ring: look drags (radians) and the move stick
      const input = ctx.input;
      const look = input?.look ?? { x: 0, y: 0 };
      const mvec = input?.moveVector?.({ x: 0, y: 0 }) ?? { x: 0, y: 0 };
      this.reticle.x += -look.x * SKY.pan + mvec.x * SKY.stick * dt;
      this.reticle.z += -look.y * SKY.pan - mvec.y * SKY.stick * dt;
      const L = world?.layout;
      if (L) {
        const hx = L.size / 2 - 2, hz = (L.depth ?? L.size) / 2 - 2;
        this.reticle.x = Math.max(-hx, Math.min(hx, this.reticle.x));
        this.reticle.z = Math.max(-hz, Math.min(hz, this.reticle.z));
      }
      this._ground(this.reticle);
      // the camera, high over the ring and a little behind it, looking down
      const cam = ctx.camera;
      cam.position.set(this.reticle.x, this.reticle.y + SKY.height, this.reticle.z + SKY.back);
      cam.lookAt(this.reticle.x, this.reticle.y, this.reticle.z);
    }

    // my beam: its foot slowly follows the ring
    if (this.mode === 'beam' && s.beam && s.holder === this.me) {
      const d = this._dir.subVectors(this.reticle, this._foot);
      d.y = 0;
      const len = d.length();
      const step = BEAM.speed * dt;
      if (len > step) this._foot.addScaledVector(d, step / len);
      else this._foot.set(this.reticle.x, this._foot.y, this.reticle.z);
      this._ground(this._foot);
      s.beam = [this._foot.x, this._foot.y, this._foot.z];
      party?.orbitalAim?.(s.beam);
    }

    // draw
    this.orb.visible = !!s.at;
    if (s.at) {
      this.orb.position.set(s.at[0], s.at[1], s.at[2]);
      this._orbMesh.rotation.y += dt * 1.5;
      this._orbMesh.position.y = 1.1 + Math.sin(this._clock * 2.2) * 0.12;
    }
    this.beam.visible = !!s.beam;
    if (s.beam) {
      const H = 120;
      const { core, halo, ring, disc, rings } = this._beamParts;
      // the strike: the beam drops out of the sky in a quarter second, then lands
      const age = (this._beamAge = (this._beamAge ?? -1) < 0 ? 0 : this._beamAge + dt);
      const drop = Math.min(1, age / BEAM_DROP);
      const len = H * drop, bottom = H - len;
      this.beam.position.set(s.beam[0], s.beam[1], s.beam[2]);
      const pulse = 1 + Math.sin(this._clock * 34) * 0.14;
      core.scale.set(pulse, Math.max(0.01, len), pulse);
      core.position.y = bottom + len / 2;
      halo.scale.set(1 + 0.08 * Math.sin(this._clock * 11), Math.max(0.01, len), 1 + 0.08 * Math.sin(this._clock * 11));
      halo.position.y = bottom + len / 2;
      ring.visible = disc.visible = drop >= 1;
      ring.position.y = 0.08;
      ring.rotation.y += dt * 3;
      disc.position.y = 0.05;
      disc.material.opacity = 0.22 + 0.1 * Math.sin(this._clock * 20);
      // rings of light sliding down the beam
      rings.forEach((r, i) => {
        const v = (this._clock * 0.9 + i / rings.length) % 1;
        r.position.y = 18 * (1 - v);
        r.scale.setScalar(BEAM.radius * (0.55 + 0.5 * v));
        r.material.opacity = 0.7 * v * (drop >= 1 ? 1 : 0);
      });
      const blast = ctx.peek('blast');
      const foot = this._tmpFoot.set(s.beam[0], s.beam[1], s.beam[2]);
      if (drop >= 1 && !this._struck) {
        this._struck = true;
        blast?.burst(foot, { radius: BEAM.radius * 1.3, power: 2.4, tint: 0xffb0a0 });
        blast?.star(foot, 16);
        blast?.arcs(foot, BEAM.radius, 4);
        blast?.scorch(foot.x, foot.y, foot.z, BEAM.radius * 0.9, 16);
        this._lastScorch = foot.clone();
      }
      if (this._struck) {
        // the foot boils: small blasts and sparks, and a scorched trail where it passes
        this._sparkT = (this._sparkT ?? 0) - dt;
        if (this._sparkT <= 0) {
          this._sparkT = 0.12;
          this._jit.set(foot.x + (Math.sin(this._clock * 13.1) * BEAM.radius) * 0.5, foot.y + 0.3, foot.z + (Math.cos(this._clock * 9.7) * BEAM.radius) * 0.5);
          blast?.burst(this._jit, { radius: 1.6, power: 0.5, tint: 0xffc0b0, flash: false, smoke: false, sparks: false });
          blast?.arcs(foot, BEAM.radius, 2);
        }
        if (this._lastScorch && this._lastScorch.distanceTo(foot) > 1.2) {
          blast?.scorch(foot.x, foot.y, foot.z, BEAM.radius * 0.7, 14);
          this._lastScorch.copy(foot);
        }
        // the ground shakes near it
        const cam = ctx.camera.position;
        const d = Math.hypot(cam.x - foot.x, cam.z - foot.z);
        if (d < 18 && this.mode === 'none') ctx.peek('player')?.addTrauma?.(Math.min(0.5, (1 - d / 18) * 0.06));
      }
    } else {
      this._beamAge = -1;
      this._struck = false;
    }
    this.aim.visible = this.mode !== 'none';
    if (this.aim.visible) this.aim.position.set(this.reticle.x, this.reticle.y + 0.1, this.reticle.z);

    const mine = s.holder === this.me && !dead;
    const b = this.button;
    b.classList.toggle('on', mine);
    b.classList.toggle('fire', mine && this.mode === 'aim');
    b.classList.toggle('firing', mine && this.mode === 'beam');
    const label = this.mode === 'aim' ? 'FIRE' : this.mode === 'beam' ? 'FIRING' : 'LASER';
    if (b.textContent !== label) b.textContent = label;
    this.backButton.classList.toggle('on', this.mode === 'aim');
    document.body.classList.toggle('ow-sky', this.mode !== 'none');
    this.hint.classList.toggle('on', this.mode === 'aim');
  }

  dispose() {
    if (this.mode !== 'none') this._restore();
    this.ctx.scene.remove(this.root);
    removeEventListener('keydown', this._onKey);
    document.body.classList.remove('ow-sky');
    for (const el of [this.button, this.backButton, this.hint, this._style]) el.remove();
    for (const g of this._geos) g.dispose();
    for (const m of [this._red, this._glowMat, this._white, this._aimMat]) m.dispose();
  }
}
