import * as THREE from 'three';

/**
 * THUNDERFALL, the cinematic part (weapons/maul.js does the move, fx/storm.js
 * the bolts themselves; this file asks storm for bolts and adds the rest).
 * First person only, and no ring meshes: everything that spreads is lightning,
 * cracks, dust or debris.
 *
 *   sky      a storm dome around the eye: the world goes dark navy, clouds
 *            roll on the upper half, every strike lights it up for a moment
 *   rise     the hammer is raised: a bolt out of the sky into it, arcs crawl
 *            over the hand, the screen edges close in
 *   dive     lightning gathers on the ground where you will land and streaks
 *            past you on the way down
 *   impact   a white flash, a huge bolt out of the sky onto the spot, lightning
 *            racing out along fresh cracks, the cracks glowing then cooling to
 *            black, chunks of floor thrown up, dust rolling out, a scorch decal
 *   leader   a sky bolt on its way: a stepped leader feeling its way down and
 *            arcs on the ground under the target
 *   strike   a smaller ground burst where a sky bolt lands
 */

const CYAN = 0x8ff6ff;
const WHITE = 0xeafcff;
const PALE = 0xc6f8ff;
const BURSTS = 4;
const CRACKS = 180;
const DEBRIS = 20;
const DUST = 12;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _DOWN = new THREE.Vector3(0, -1, 0);

function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const softTex = (inner, outer) => canvasTex(64, 64, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, inner);
  r.addColorStop(1, outer);
  g.fillStyle = r;
  g.fillRect(0, 0, w, w);
});

/* ----------------------------------------------------------------- sky -- */

const SKY_VS = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FS = `
uniform float uK;      // 0..1 how dark
uniform float uFlash;  // 0..1 lightning lighting the clouds
uniform float uTime;
varying vec3 vDir;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, -1.0, 1.0);
  // clouds on the upper half: a flat deck seen from below, rolling
  float cloud = 0.0;
  if (up > 0.02) {
    vec2 q = d.xz / (up + 0.18) * 1.6 + vec2(uTime * 0.07, uTime * 0.03);
    cloud = n(q) * 0.55 + n(q * 2.3 + 7.1) * 0.3 + n(q * 5.1 - 3.7) * 0.15;
    cloud = smoothstep(0.32, 0.85, cloud) * smoothstep(0.02, 0.35, up);
  }
  vec3 dark = mix(vec3(0.02, 0.035, 0.08), vec3(0.05, 0.07, 0.13), cloud);
  vec3 lit = mix(vec3(0.42, 0.55, 0.78), vec3(0.75, 0.88, 1.0), cloud);
  vec3 col = mix(dark, lit, uFlash * (0.35 + 0.65 * max(up, 0.0)));
  // darker overhead, lighter at the horizon and below (the ground stays readable)
  float a = uK * mix(0.42, 0.78, smoothstep(-0.2, 0.6, up));
  a = mix(a, a * 0.55, uFlash);
  gl_FragColor = vec4(col, a);
}`;

/* -------------------------------------------------------------- bursts -- */

/** one ground burst: cracks (dark + glowing), debris, dust, a flare; pooled */
class Burst {
  constructor(scene, shared) {
    this.t = Infinity;
    this.big = false;
    const g = (this.root = new THREE.Group());
    g.name = 'thunder-burst';
    g.visible = false;
    const mk = (opts) => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, ...opts });
    // cracks: one quad per piece, a dark wide one under a thin glowing one
    this._dp = new Float32Array(CRACKS * 12);
    this._gp = new Float32Array(CRACKS * 12);
    const idx = [];
    for (let i = 0; i < CRACKS; i++) { const k = i * 4; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const geo = (arr) => {
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      b.setIndex(idx);
      return b;
    };
    this.dark = new THREE.Mesh(geo(this._dp), mk({ color: 0x07090d }));
    this.dark.renderOrder = 1;
    this.glow = new THREE.Mesh(geo(this._gp), mk({ color: 0x9ff6ff, blending: THREE.AdditiveBlending }));
    this.glow.renderOrder = 3;
    for (const m of [this.dark, this.glow]) m.frustumCulled = false;
    g.add(this.dark, this.glow);
    // the flare: a soft white-cyan bloom on the spot (a sprite, faces the eye)
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: shared.flareTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    this.flare.renderOrder = 6;
    g.add(this.flare);
    // debris: lit chunks of floor, a few still glowing
    this.debris = [];
    for (let i = 0; i < DEBRIS; i++) {
      const m = new THREE.Mesh(shared.chunk, i % 5 === 0 ? shared.hot : shared.stone);
      m.userData = { v: new THREE.Vector3(), w: new THREE.Vector3(), s: 0.1, t: 0, ground: 0 };
      m.visible = false;
      g.add(m);
      this.debris.push(m);
    }
    // dust: puffs rolling out over the ground
    this.dust = [];
    for (let i = 0; i < DUST; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: shared.dustTex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.renderOrder = 2;
      s.userData = { a: 0, r: 1 };
      g.add(s);
      this.dust.push(s);
    }
    this.paths = []; // crack polylines: the impact's lightning races out along them
    scene.add(g);
  }

  fire(p, big, rand, r0 = 0.5) {
    this.big = big;
    this.t = 0;
    this.p = p.clone();
    this.root.visible = true;
    const y = p.y;
    const reach = big ? 6.8 : 2.2;
    // cracks
    const dp = this._dp, gp = this._gp;
    let n = 0;
    const seg = (x0, z0, x1, z1, wd) => {
      if (n >= CRACKS) return;
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      const yy = y + 0.035;
      const w0 = wd, w1 = wd * 0.7;
      dp.set([x0 - nx * w0, yy, z0 - nz * w0, x0 + nx * w0, yy, z0 + nz * w0, x1 - nx * w1, yy, z1 - nz * w1, x1 + nx * w1, yy, z1 + nz * w1], n * 12);
      const g0 = w0 * 0.42, g1 = w1 * 0.42, yg = yy + 0.004;
      gp.set([x0 - nx * g0, yg, z0 - nz * g0, x0 + nx * g0, yg, z0 + nz * g0, x1 - nx * g1, yg, z1 - nz * g1, x1 + nx * g1, yg, z1 + nz * g1], n * 12);
      n++;
    };
    this.paths.length = 0;
    const B = big ? 13 : 6;
    for (let b = 0; b < B; b++) {
      const a = (b / B) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      let x = p.x + Math.cos(a) * 0.35, z = p.z + Math.sin(a) * 0.35;
      const len = reach * (0.6 + rand() * 0.4);
      const steps = big ? 9 : 5;
      let wd = big ? 0.13 : 0.07;
      const path = [new THREE.Vector3(x, y + 0.06, z)];
      for (let i = 0; i < steps; i++) {
        const ja = a + (rand() - 0.5) * 0.9;
        const st = len / steps;
        const nx = x + Math.cos(ja) * st, nz = z + Math.sin(ja) * st;
        seg(x, z, nx, nz, wd);
        if (rand() < 0.32) {
          const fa = ja + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.7);
          const fl = st * (0.7 + rand() * 0.6);
          seg(nx, nz, nx + Math.cos(fa) * fl, nz + Math.sin(fa) * fl, wd * 0.6);
        }
        x = nx;
        z = nz;
        wd *= 0.86;
        path.push(new THREE.Vector3(x, y + 0.06, z));
      }
      this.paths.push(path);
    }
    dp.fill(0, n * 12);
    gp.fill(0, n * 12);
    for (const m of [this.dark, this.glow]) m.geometry.attributes.position.needsUpdate = true;
    this.flare.position.set(p.x, y + (big ? 0.9 : 0.5), p.z);
    // debris
    const nd = big ? DEBRIS : 8;
    for (let i = 0; i < DEBRIS; i++) {
      const m = this.debris[i];
      const u = m.userData;
      m.visible = i < nd;
      if (!m.visible) continue;
      const a = rand() * Math.PI * 2;
      const sp = (big ? 3.5 : 2) + rand() * (big ? 6 : 3);
      u.v.set(Math.cos(a) * sp, (big ? 6 : 4) + rand() * (big ? 7 : 3), Math.sin(a) * sp);
      u.w.set(rand() * 14, rand() * 14, rand() * 14);
      u.s = (big ? 0.08 : 0.05) + rand() * (big ? 0.17 : 0.08);
      u.t = 0;
      u.ground = y;
      m.position.set(p.x + Math.cos(a) * r0, y + 0.15, p.z + Math.sin(a) * r0);
      m.scale.set(u.s, u.s * (0.5 + rand() * 0.6), u.s * (0.7 + rand() * 0.5));
    }
    for (let i = 0; i < DUST; i++) {
      const s = this.dust[i];
      s.userData.a = (i / DUST) * Math.PI * 2 + rand() * 0.4;
      s.userData.r = 0.8 + rand() * 0.4;
      s.visible = big || i % 2 === 0;
    }
  }

  update(dt) {
    if (this.t > 7) {
      if (this.root.visible) this.root.visible = false;
      return;
    }
    this.t += dt;
    const t = this.t, big = this.big;
    const life = big ? 7 : 4;
    // cracks: they open as the lightning runs out (0.35 s), glow white-cyan,
    // flicker, cool off; the dark seams stay a while
    const open = Math.min(1, t / 0.35);
    this.dark.material.opacity = 0.85 * open * (1 - Math.max(0, (t - life + 2) / 2));
    const cool = big ? 2.6 : 1.4;
    const gl = Math.max(0, 1 - Math.max(0, t - 0.2) / cool);
    this.glow.material.opacity = open * gl * gl * (0.75 + 0.25 * Math.abs(Math.sin(t * 47)));
    // flare
    const fk = t / (big ? 0.32 : 0.2);
    this.flare.material.opacity = fk < 1 ? (1 - fk) ** 1.5 : 0;
    const fs = (big ? 3 : 1.4) + (big ? 9 : 3) * Math.min(1, fk * 2);
    this.flare.scale.set(fs, fs * 0.7, 1);
    // debris
    for (const m of this.debris) {
      if (!m.visible) continue;
      const u = m.userData;
      u.t += dt;
      u.v.y -= 22 * dt;
      m.position.addScaledVector(u.v, dt);
      m.rotation.x += u.w.x * dt;
      m.rotation.z += u.w.z * dt;
      if (m.position.y < u.ground + u.s * 0.4 && u.v.y < 0) {
        m.position.y = u.ground + u.s * 0.4;
        u.v.multiplyScalar(0.35);
        u.v.y = -u.v.y * 0.35;
        u.w.multiplyScalar(0.5);
      }
      if (u.t > 2.2) m.scale.multiplyScalar(Math.max(0, 1 - dt * 3));
      if (u.t > 3) m.visible = false;
    }
    // dust rolls out and thins
    const reach = big ? 6.5 : 2.4;
    const run = 1 - (1 - Math.min(1, t / 0.9)) ** 3;
    for (const s of this.dust) {
      if (!s.visible) continue;
      const r = (0.5 + (reach - 0.5) * run) * s.userData.r;
      const a = s.userData.a;
      s.position.set(this.p.x + Math.cos(a) * r, this.p.y + 0.35 + run * 0.3, this.p.z + Math.sin(a) * r);
      const sz = (big ? 1.6 : 0.9) + t * (big ? 2.4 : 1.2);
      s.scale.set(sz, sz * 0.62, 1);
      s.material.opacity = (big ? 0.5 : 0.35) * Math.min(1, t / 0.08) * Math.max(0, 1 - t / (big ? 1.8 : 1.1));
    }
  }
}

/* --------------------------------------------------------------- main -- */

export class ThunderFx {
  constructor(ctx, storm) {
    this.ctx = ctx;
    this.storm = storm;
    this.built = false;
    this.stats = { begins: 0, impacts: 0, leaders: 0, strikes: 0 };
    this._sky = { k: 0, want: 0, flash: 0, until: 0, time: 0 };
    this._now = 0;
    this._jobs = []; // { at, fn }
    this._crawl = []; // lightning running along a crack: { path, i, t, step }
    this._leaders = []; // { pos, t, delay, tip }
    this._mine = null; // my own ult in flight: { phase, t }
    this._burstRR = 0;
  }

  _rand() {
    return this.storm._rand();
  }

  _build() {
    if (this.built) return;
    this.built = true;
    const scene = this.ctx.scene;
    // the storm sky: a unit sphere at the eye, drawn over the world (not over the bolts)
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 }, uFlash: { value: 0 }, uTime: { value: 0 } },
        vertexShader: SKY_VS, fragmentShader: SKY_FS,
        transparent: true, depthTest: false, depthWrite: false, side: THREE.BackSide, fog: false, toneMapped: false,
      }),
    );
    this.sky.renderOrder = 2; // after the world's own see-through bits, before the bolts (5)
    this.sky.frustumCulled = false;
    this.sky.visible = false;
    scene.add(this.sky);
    const shared = {
      chunk: new THREE.DodecahedronGeometry(1, 0),
      stone: new THREE.MeshStandardMaterial({ color: 0x585c66, roughness: 0.95, metalness: 0 }),
      hot: new THREE.MeshBasicMaterial({ color: 0xaaf8ff, toneMapped: false }),
      flareTex: softTex('rgba(255,255,255,1)', 'rgba(120,230,255,0)'),
      dustTex: softTex('rgba(170,180,195,0.8)', 'rgba(170,180,195,0)'),
    };
    this.bursts = [];
    for (let i = 0; i < BURSTS; i++) this.bursts.push(new Burst(scene, shared));
    this._domBuild();
  }

  _domBuild() {
    if (typeof document === 'undefined') return;
    const root = document.createElement('div');
    root.className = 'tf-fx';
    Object.assign(root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 24, overflow: 'hidden' });
    const css = document.createElement('style');
    css.textContent = `
      .tf-fx .vig { position:absolute; inset:0; opacity:0; transition:opacity .25s;
        background: radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(2,10,30,.55) 78%, rgba(0,4,16,.9) 100%); }
      .tf-fx .edge { position:absolute; inset:0; opacity:0;
        box-shadow: inset 0 0 70px 12px rgba(110,235,255,.55), inset 0 0 12px 2px rgba(220,252,255,.7); }
      .tf-fx .white { position:absolute; inset:0; background:#f2fdff; opacity:0; }
    `;
    root.append(css);
    const el = (cls) => {
      const d = document.createElement('div');
      d.className = cls;
      root.append(d);
      return d;
    };
    this.dom = { root, vig: el('vig'), edge: el('edge'), white: el('white'), w: 0, e: 0 };
    document.body.appendChild(root);
  }

  _later(dt, fn) {
    this._jobs.push({ at: this._now + dt, fn });
  }

  _player() {
    return this.ctx.peek('player');
  }

  _rig() {
    return this._player()?.rig ?? this._player()?.cameraRig ?? null;
  }

  /** the ground under a point (or the point itself) */
  _ground(p, out, reach = 40) {
    const ph = this.ctx.peek('physics');
    out.copy(p);
    const h = ph?.raycast?.(_c.copy(p).setY(p.y + 0.3), _DOWN, reach, ph.MASK?.WORLD);
    if (h?.hit) out.copy(h.point);
    return out;
  }

  /** the sky goes dark for `hold` s (k: how dark, 0..1) */
  darken(k, hold) {
    this._build();
    const s = this._sky;
    s.want = Math.max(s.want, k);
    s.until = Math.max(s.until, this._now + hold);
  }

  /** lightning lights the clouds */
  skyFlash(f = 1) {
    this._sky.flash = Math.max(this._sky.flash, f);
  }

  /** where the raised hammer's head shows on screen, 0.8 m out from the eye */
  headPoint(out) {
    const cam = this.ctx.camera;
    if (!cam) return out.set(0, 0, 0);
    out.set(0.15, 0.5, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.8).add(cam.position);
    return out;
  }

  /* ---------------------------------------------------------- phases -- */

  /** the ult goes off: at the caster (mine: my eye) */
  begin(at, mine) {
    this._build();
    this.stats.begins++;
    const me = this._player()?.position;
    const far = me && at ? me.distanceTo(at) : 0;
    if (!mine && far > 45) return;
    this.darken(mine ? 1 : 0.7 * (1 - far / 60), 3.2);
    if (mine) {
      this._mine = { phase: 'rise', t: 0, gather: 0, streak: 0, land: new THREE.Vector3() };
      if (this.dom) {
        this.dom.vig.style.opacity = '1';
        this.dom.e = 0.6;
      }
    }
    // the call comes at the top of the jump (mine: maul:hang; theirs: a beat later)
    if (!mine) {
      const ref = at;
      this._later(0.45, () => this.call(_b.set(ref.x, ref.y + 2.6, ref.z).clone(), false));
    }
  }

  /** the call: a bolt out of the sky into the raised hammer (mine: just above my head, out of the eye) */
  call(into, mine) {
    this._build();
    const top = new THREE.Vector3(into.x + (this._rand() - 0.5) * 4, into.y + 40, into.z + (this._rand() - 0.5) * 4);
    const k = mine ? 0.3 : 1; // mine ends at the raised hammer, a hand's length from the eye
    if (mine) {
      const yaw = this._player()?.movement?.yaw ?? 0;
      // out ahead in the storm, high on screen, down into the head
      top.set(into.x - Math.sin(yaw) * 34 + (this._rand() - 0.5) * 10, into.y + 16, into.z - Math.cos(yaw) * 34 + (this._rand() - 0.5) * 10);
    }
    this.storm.bolt(top, into, { color: WHITE, life: 0.42, width: 0.22 * k, jag: 0.06, branches: 4 });
    this.storm.bolt(top, into, { color: CYAN, life: 0.32, width: 0.1 * k, jag: 0.1, branches: 2 });
    this._later(0.08, () => this.storm.bolt(top, into, { color: WHITE, life: 0.25, width: 0.14 * k, jag: 0.07, branches: 2 }));
    if (mine) this._later(0.16, () => this.storm.bolt(top, into, { color: CYAN, life: 0.2, width: 0.1 * k, jag: 0.08, branches: 1 }));
    this.skyFlash(1);
    this.ctx.events.emit('thunder:call', { at: into, mine });
    this.storm.fx?.lights?.flash(into.x, into.y, into.z, 0.7, 0.95, 1, 8, 0.4, 2, 24, 3);
    if (mine) {
      this._rig()?.addTrauma?.(0.2);
      this._handFlash(1.6);
      if (this.dom) this.dom.e = 1;
    }
  }

  /** my dive starts */
  dive() {
    if (this._mine) {
      this._mine.phase = 'dive';
      this._mine.t = 0;
    }
  }

  /** the landing (mine or someone's) */
  impact(p, radius, mine) {
    this._build();
    this.stats.impacts++;
    const me = this._player()?.position;
    const far = me ? me.distanceTo(p) : 0;
    const g = this._ground(p, new THREE.Vector3(), 3);
    // the bolt out of the sky onto the spot, struck three times
    const top = new THREE.Vector3(g.x + (this._rand() - 0.5) * 3, g.y + 48, g.z + (this._rand() - 0.5) * 3);
    const hit = new THREE.Vector3(g.x, g.y + 0.05, g.z);
    // mine: the column comes down right beside the eye, so it is drawn thin
    // (it is still the brightest thing on screen) and lands where the head hit
    const ws = mine ? 0.32 : 1;
    if (mine) {
      const yaw = this._player()?.movement?.yaw ?? 0;
      hit.x -= Math.sin(yaw) * 2.2;
      hit.z -= Math.cos(yaw) * 2.2;
      top.set(hit.x - Math.sin(yaw) * 6, g.y + 48, hit.z - Math.cos(yaw) * 6);
    }
    const strike = (w0, br) => {
      const w = w0 * ws;
      this.storm.bolt(top, hit, { color: WHITE, life: 0.42, width: w, jag: 0.05, branches: br });
      for (let i = 0; i < 2; i++) {
        _a.set(g.x + (this._rand() - 0.5) * 10, g.y + 26 + this._rand() * 12, g.z + (this._rand() - 0.5) * 10);
        // mine: the side bolts land around me, not into the eye
        const ang = this._rand() * Math.PI * 2, rr = mine ? 3 + this._rand() * 3 : 0;
        _b.set(hit.x + Math.cos(ang) * rr, hit.y, hit.z + Math.sin(ang) * rr);
        this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.3, width: w * 0.35, jag: 0.1, branches: 1 });
      }
      this.skyFlash(1);
    };
    strike(0.42, 6);
    this._later(0.09, () => strike(0.26, 3));
    this._later(0.2, () => strike(0.18, 2));
    // the ground
    const b = this.bursts[0];
    b.fire(g, true, () => this._rand(), mine ? 1.8 : 0.5);
    // lightning races out along the cracks (twice: out, then again a beat later)
    const crawl = (life, w) => {
      for (const path of b.paths) this._crawl.push({ path, i: 0, t: 0, step: 0.032, life, w });
    };
    crawl(0.32, 0.045);
    this._later(0.42, () => crawl(0.22, 0.03));
    // arcs jumping up off the ground around the spot (mine: out of the eye's way)
    for (let i = 0; i < 6; i++) {
      const a = this._rand() * Math.PI * 2, r = mine ? 2.5 + this._rand() * 2 : this._rand() * 1.5;
      _a.set(g.x + Math.cos(a) * r, g.y + 0.05, g.z + Math.sin(a) * r);
      _b.set(_a.x + (this._rand() - 0.5) * 1.5, g.y + 1.2 + this._rand() * 2.2, _a.z + (this._rand() - 0.5) * 1.5);
      this.storm.bolt(_a.clone(), _b.clone(), { color: PALE, life: 0.3, width: mine ? 0.03 : 0.04, jag: 0.22, branches: 1 });
    }
    this.storm.fx?.scorch?.(g.x, g.y, g.z, 3.4);
    const L = this.storm.fx?.lights;
    L?.flash(g.x, g.y + 1.5, g.z, 0.75, 0.95, 1, 14, 0.55, 2, 30, 4);
    this.darken(mine ? 1 : Math.max(0.3, 0.7 * (1 - far / 60)), 2.6);
    if (mine) {
      this._mine = null;
      const d = this.dom;
      if (d) {
        d.w = 0.9;
        d.e = 1;
      }
      const rig = this._rig();
      rig?.addTrauma?.(0.85);
      rig?.addRecoil?.(-0.05, 0, (this._rand() - 0.5) * 0.06, 0.04, 1.6);
      rig?.fovKick?.(0.14);
      rig?.fovHold?.(0);
      this._handFlash(2);
    } else if (far < 20) {
      this._rig()?.addTrauma?.(0.5 * (1 - far / 20) + 0.1);
      const d = this.dom;
      if (d && far < 10) d.w = Math.max(d.w, 0.35 * (1 - far / 10));
    }
  }

  /** a sky bolt on its way down (delay s to the strike) */
  leader(pos, delay) {
    this._build();
    this.stats.leaders++;
    this._leaders.push({ pos, t: 0, delay, tick: 0, gx: pos.x + (this._rand() - 0.5) * 2, gz: pos.z + (this._rand() - 0.5) * 2 });
  }

  /** a sky bolt lands: the ground part (storm draws the bolt) */
  strike(p) {
    this._build();
    this.stats.strikes++;
    const g = this._ground(p, new THREE.Vector3(), 3);
    this._burstRR = (this._burstRR % (BURSTS - 1)) + 1; // 0 is the impact's
    const b = this.bursts[this._burstRR];
    b.fire(g, false, () => this._rand());
    for (const path of b.paths) this._crawl.push({ path, i: 0, t: 0, step: 0.03, life: 0.22, w: 0.04 });
    this.storm.fx?.scorch?.(g.x, g.y, g.z, 1.6);
    this.skyFlash(0.85);
  }

  _handFlash(s) {
    const kit = this.ctx.peek('weapons')?.maul;
    const h = kit?._handPoint?.(_c);
    if (!h) return;
    this.storm.fx?.viewFlash?.(h.x, h.y, h.z, 0.55, 0.95, 1, s);
  }

  /* ---------------------------------------------------------- update -- */

  update(dt) {
    this._now += dt;
    if (!this.built) return;
    // queued pieces
    for (let i = this._jobs.length - 1; i >= 0; i--) {
      const j = this._jobs[i];
      if (j.at > this._now) continue;
      this._jobs.splice(i, 1);
      j.fn();
    }
    this._stepSky(dt);
    this._stepMine(dt);
    this._stepCrawl(dt);
    this._stepLeaders(dt);
    for (const b of this.bursts) b.update(dt);
    this._stepDom(dt);
  }

  _stepSky(dt) {
    const s = this._sky;
    if (this._now > s.until) s.want = 0;
    s.k += (s.want - s.k) * Math.min(1, dt * (s.want > s.k ? 5 : 1.4));
    s.flash = Math.max(0, s.flash - dt * 5.5);
    s.time += dt;
    const on = s.k > 0.01;
    this.sky.visible = on;
    if (!on) return;
    const cam = this.ctx.camera;
    if (cam) this.sky.position.copy(cam.position);
    const u = this.sky.material.uniforms;
    u.uK.value = s.k;
    u.uFlash.value = s.flash * (this._rand() < 0.3 ? 0.6 : 1);
    u.uTime.value = s.time;
  }

  /** my own ult while it is in the air */
  _stepMine(dt) {
    const m = this._mine;
    if (!m) return;
    m.t += dt;
    const pl = this._player();
    const kit = this.ctx.peek('weapons')?.maul;
    if (!pl || pl.dead || !kit) {
      this._mine = null;
      this._rig()?.fovHold?.(0);
      return;
    }
    const eye = pl.eyePosition ?? pl.position;
    if (m.phase === 'rise') {
      // arcs crawl over the raised hammer, the hand lit cyan
      this._rig()?.fovHold?.(0.06);
      if ((m.streak -= dt) <= 0) {
        m.streak = 0.16;
        this._handFlash(0.7 + this._rand() * 0.6);
      }
      // little arcs crackle over the raised head
      if ((m.gather -= dt) <= 0) {
        m.gather = 0.04;
        const h = this.headPoint(_c);
        for (let i = 0; i < 2; i++) {
          _a.set(this._rand() - 0.5, this._rand() * 0.8, this._rand() - 0.5).multiplyScalar(0.09).add(h);
          _b.set(this._rand() - 0.5, this._rand() * 0.8 + 0.2, this._rand() - 0.5).multiplyScalar(0.16).add(h);
          this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.08, width: 0.006, jag: 0.35 });
        }
      }
      return;
    }
    // the dive: wide view, lightning gathers where I will land, streaks pass me
    this._rig()?.fovHold?.(0.16);
    this._ground(pl.position, m.land, 60);
    if ((m.gather -= dt) <= 0) {
      m.gather = 0.045;
      const L = m.land;
      const a = this._rand() * Math.PI * 2, r = 3 + this._rand() * 4;
      _a.set(L.x + Math.cos(a) * r, L.y + 0.06, L.z + Math.sin(a) * r);
      _b.set(L.x, L.y + 0.06, L.z);
      this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.16, width: 0.05, jag: 0.18, branches: 1 });
      // the hammer drags a bolt down to the spot ahead of me
      if (this._rand() < 0.5) {
        _a.copy(eye).addScaledVector(_DOWN, 1.4);
        this.storm.bolt(_a.clone(), _b.clone(), { color: PALE, life: 0.1, width: 0.035, jag: 0.12 });
      }
    }
    if ((m.streak -= dt) <= 0) {
      m.streak = 0.06;
      // vertical streaks 2-3.5 m around me, from above to below: the column I ride down
      const a = this._rand() * Math.PI * 2, r = 2 + this._rand() * 1.5;
      _a.set(eye.x + Math.cos(a) * r, eye.y + 5, eye.z + Math.sin(a) * r);
      _b.set(_a.x, eye.y - 6, _a.z);
      this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.09, width: 0.03, jag: 0.04 });
      this._handFlash(0.8);
    }
  }

  _stepCrawl(dt) {
    for (let i = this._crawl.length - 1; i >= 0; i--) {
      const c = this._crawl[i];
      c.t += dt;
      while (c.t >= c.step && c.i < c.path.length - 1) {
        c.t -= c.step;
        const a = c.path[c.i], b = c.path[c.i + 1];
        this.storm.bolt(a, b, { color: CYAN, life: c.life, width: c.w, jag: 0.22, branches: this._rand() < 0.25 ? 1 : 0 });
        c.i++;
      }
      if (c.i >= c.path.length - 1) this._crawl.splice(i, 1);
    }
  }

  _stepLeaders(dt) {
    for (let i = this._leaders.length - 1; i >= 0; i--) {
      const l = this._leaders[i];
      l.t += dt;
      if (l.t >= l.delay) {
        this._leaders.splice(i, 1);
        continue;
      }
      if ((l.tick -= dt) > 0) continue;
      l.tick = 0.055;
      const k = l.t / l.delay;
      const p = l.pos;
      // the leader: from the cloud down to a tip that steps lower
      const tipY = p.y + 3 + 37 * (1 - k) ** 1.4;
      _a.set(l.gx, p.y + 40, l.gz);
      _b.set(p.x + (this._rand() - 0.5) * 1.2, tipY, p.z + (this._rand() - 0.5) * 1.2);
      this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.07, width: 0.035 + 0.03 * k, jag: 0.12, branches: k > 0.5 ? 1 : 0 });
      // the ground under the target crackles harder as it comes
      const n = 1 + Math.round(k * 2);
      for (let j = 0; j < n; j++) {
        const a = this._rand() * Math.PI * 2, r = 0.4 + this._rand() * 1.6;
        _a.set(p.x, p.y + 0.05, p.z);
        _b.set(p.x + Math.cos(a) * r, p.y + 0.05, p.z + Math.sin(a) * r);
        this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.09, width: 0.025, jag: 0.3 });
      }
    }
  }

  _stepDom(dt) {
    const d = this.dom;
    if (!d) return;
    if (!this._mine && d.vig.style.opacity !== '0' && this._sky.k < 0.5) d.vig.style.opacity = '0';
    d.w = Math.max(0, d.w - dt * 3.4);
    d.white.style.opacity = d.w > 0.001 ? (d.w * d.w).toFixed(3) : '0';
    const flick = this._mine ? 0.45 + 0.35 * (this._rand() < 0.4 ? 1 : 0.3) : 0;
    d.e = Math.max(flick, d.e - dt * 1.8);
    d.edge.style.opacity = d.e > 0.01 ? d.e.toFixed(3) : '0';
  }

  /** a death, a round change: drop it all */
  reset() {
    this._mine = null;
    this._jobs.length = 0;
    this._crawl.length = 0;
    this._leaders.length = 0;
    this._sky.want = 0;
    this._rig()?.fovHold?.(0);
  }

  dispose() {
    this.dom?.root?.remove();
  }
}
