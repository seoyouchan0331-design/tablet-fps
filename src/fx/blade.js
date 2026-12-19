/**
 * KAGEBLADE's light in the world (weapons/blade.js is the gameplay; the cut
 * overlay in front of the eye stays in storm.js):
 *
 *   wave      a red crescent flying ahead: flat (the third cut) or tall (the
 *             vertical flash); someone else's too, along their aim
 *   cutline   the line a lunge leaves, bursting 0.3 s later
 *   ghost     a dark afterimage (the lunge, the counter, MUEIKEN)
 *   ult       a shadow and a red cross on each enemy MUEIKEN marks, all burst
 *             at the sheathe
 *
 * Pools only, nothing is made per frame.
 */
import * as THREE from 'three';

const RED = 0xff2a3a;
const WAVES = 6;
const LINES = 3;
const GHOSTS = 18;
const CROSSES = 12;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

function crescentGeo() {
  const g = new THREE.RingGeometry(0.8, 1, 28, 1, -Math.PI * 0.42, Math.PI * 0.84);
  const pos = g.attributes.position;
  const f = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const ang = Math.atan2(pos.getY(i), pos.getX(i));
    f[i] = Math.max(0, 1 - Math.abs(ang) / (Math.PI * 0.42));
  }
  g.setAttribute('fade', new THREE.BufferAttribute(f, 1));
  return g;
}

function glowMat(color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { color: { value: new THREE.Color(color) }, op: { value: 1 } },
    vertexShader: 'attribute float fade; varying float vF; void main(){ vF = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float op; varying float vF; void main(){ gl_FragColor = vec4(color * (0.35 + vF) * op * 1.5, 1.0); }',
  });
}

export class BladeFx {
  constructor(ctx, fx) {
    this.ctx = ctx;
    this.fx = fx;
    this._built = false;
    this.waves = [];
    this.lines = [];
    this.ghosts = [];
    this.crosses = [];
    this.stats = { waves: 0, lines: 0, ghosts: 0, crosses: 0, bursts: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('blade:wave', (e) => this._wave(e.pos, e.dir, e.tall, e.range, e.speed)),
      ev.on('blade:cutline', (e) => this._line(e.a, e.b, e.delay)),
      ev.on('blade:ghost', (e) => this._ghost(e.pos, e.yaw, 0.32)),
      ev.on('blade:counter', (e) => {
        this._ghost(e.from, 0, 0.5);
        this.fx?.storm?.bolt?.(_a.set(e.from.x, e.from.y + 1.1, e.from.z).clone(), e.to.clone(), { color: RED, life: 0.3, width: 0.05, jag: 0.02, flick: false });
      }),
      ev.on('blade:ult-cut', (e) => this._cross(e.pos)),
      ev.on('blade:ult-burst', (e) => this._burst(e.pos)),
      ev.on('blade:sheathe', () => this._sheathe()),
      ev.on('ability:remote', (e) => this._remote(e)),
    ];
  }

  _ensure() {
    if (this._built) return;
    this._built = true;
    const scene = this.ctx.scene;
    const cg = crescentGeo();
    for (let i = 0; i < WAVES; i++) {
      const m = new THREE.Mesh(cg, glowMat(RED));
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 6;
      m.matrixAutoUpdate = false;
      scene.add(m);
      this.waves.push({ mesh: m, on: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(), side: new THREE.Vector3(), left: 0, speed: 0, t: 0, r: 1 });
    }
    const lg = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < LINES; i++) {
      const m = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ color: RED, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false;
      m.renderOrder = 6;
      scene.add(m);
      this.lines.push({ mesh: m, on: false, t: 0, delay: 0, a: new THREE.Vector3(), b: new THREE.Vector3() });
    }
    // a shadow: a dark body and head, a red rim
    const body = new THREE.CapsuleGeometry(0.3, 0.85, 3, 8);
    body.translate(0, 0.75, 0);
    const head = new THREE.SphereGeometry(0.2, 10, 8);
    head.translate(0, 1.55, 0);
    for (let i = 0; i < GHOSTS; i++) {
      const g = new THREE.Group();
      const dark = new THREE.MeshBasicMaterial({ color: 0x0b0307, transparent: true, opacity: 0.55, depthWrite: false });
      const rim = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
      g.add(new THREE.Mesh(body, dark), new THREE.Mesh(head, dark));
      const r1 = new THREE.Mesh(body, rim);
      r1.scale.setScalar(1.08);
      const r2 = new THREE.Mesh(head, rim);
      r2.scale.setScalar(1.12);
      g.add(r1, r2);
      g.visible = false;
      g.renderOrder = 5;
      scene.add(g);
      this.ghosts.push({ g, dark, rim, on: false, t: 0, life: 0.3 });
    }
    // MUEIKEN's crosses: two thin red bars
    for (let i = 0; i < CROSSES; i++) {
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const a = new THREE.Mesh(lg, mat);
      a.scale.set(0.05, 2.2, 0.05);
      a.rotation.z = 0.75;
      const b = new THREE.Mesh(lg, mat);
      b.scale.set(0.05, 2.2, 0.05);
      b.rotation.z = -0.75;
      g.add(a, b);
      g.visible = false;
      g.renderOrder = 6;
      scene.add(g);
      this.crosses.push({ g, mat, on: false, t: 0 });
    }
  }

  /* -------------------------------------------------------------- spawns -- */

  _wave(pos, dir, tall, range, speed) {
    if (!pos || !dir) return;
    this._ensure();
    const w = this.waves.find((x) => !x.on) ?? this.waves[0];
    w.on = true;
    w.t = 0;
    w.pos.copy(pos);
    w.dir.copy(dir).normalize();
    w.left = range;
    w.speed = speed;
    w.tall = !!tall;
    w.r = tall ? 2.3 : 1.6;
    // stops at the first wall
    const physics = this.ctx.peek('physics');
    const h = physics?.raycast?.(w.pos, w.dir, range, physics.MASK?.WORLD);
    if (h?.hit) w.left = h.distance;
    w.side.crossVectors(w.dir, _up);
    if (w.side.lengthSq() < 1e-4) w.side.set(1, 0, 0);
    w.side.normalize();
    w.mesh.visible = true;
    this.stats.waves++;
  }

  _line(a, b, delay) {
    if (!a || !b) return;
    this._ensure();
    const l = this.lines.find((x) => !x.on) ?? this.lines[0];
    l.on = true;
    l.t = 0;
    l.delay = delay ?? 0.3;
    l.a.set(a.x, a.y + 1.05, a.z);
    l.b.set(b.x, b.y + 1.05, b.z);
    const m = l.mesh;
    _a.subVectors(l.b, l.a);
    const len = Math.max(0.05, _a.length());
    m.position.addVectors(l.a, l.b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_up, _a.divideScalar(len));
    m.scale.set(0.035, len, 0.035);
    m.visible = true;
    this.stats.lines++;
  }

  _ghost(pos, yaw, life) {
    if (!pos) return;
    this._ensure();
    const g = this.ghosts.find((x) => !x.on) ?? this.ghosts[0];
    g.on = true;
    g.t = 0;
    g.life = life;
    g.g.position.set(pos.x, pos.y, pos.z);
    g.g.rotation.y = yaw ?? 0;
    g.g.visible = true;
    this.stats.ghosts++;
  }

  _cross(pos) {
    if (!pos) return;
    this._ensure();
    const c = this.crosses.find((x) => !x.on) ?? this.crosses[0];
    c.on = true;
    c.t = 0;
    c.g.position.set(pos.x, pos.y + 1.05, pos.z);
    const cam = this.ctx.camera;
    if (cam) c.g.quaternion.copy(cam.quaternion);
    c.g.scale.setScalar(0.2);
    c.g.visible = true;
    this._ghost(_a.set(pos.x + 0.7, pos.y, pos.z + 0.4), this.ctx.peek('player')?.movement?.yaw ?? 0, 0.6);
    this.fx?.storm?._sparks?.(_b.set(pos.x, pos.y + 1.1, pos.z).clone(), RED, 4, 0.5);
    this.stats.crosses++;
  }

  _burst(pos) {
    if (!pos) return;
    this.stats.bursts++;
    const st = this.fx?.storm;
    st?._sparks?.(pos.clone(), RED, 12, 1.1);
    st?._ring?.(_a.set(pos.x, pos.y - 1.05, pos.z), 0.2, 2.2, 0.35, RED);
    this.ctx.peek('player')?.addTrauma?.(0.25);
  }

  _sheathe() {
    for (const c of this.crosses) {
      c.on = false;
      c.g.visible = false;
    }
  }

  /** someone else's flat or tall wave: along their aim */
  _remote(e) {
    if (e.id !== 'wave' && e.id !== 'chop') return;
    const av = e.avatar;
    const s = e.remote?._s;
    if (!av?.position) return;
    const yaw = s?.yaw ?? 0, pitch = s?.pitch ?? 0;
    _b.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const p = av.position;
    const tall = e.id === 'chop';
    this._wave(_a.set(p.x, p.y + 1.3, p.z), _b, tall, tall ? 15 : 10, tall ? 40 : 34);
  }

  /* -------------------------------------------------------------- update -- */

  update(dt) {
    if (!this._built) return;
    for (const w of this.waves) {
      if (!w.on) continue;
      w.t += dt;
      const step = Math.min(w.left, w.speed * dt);
      w.pos.addScaledVector(w.dir, step);
      w.left -= step;
      const fade = w.left <= 0 ? Math.max(0, 1 - (w.t - (w.endT ??= w.t)) / 0.12) : Math.min(1, w.t / 0.04);
      if (w.left > 0) w.endT = undefined;
      if (fade <= 0) {
        w.on = false;
        w.endT = undefined;
        w.mesh.visible = false;
        continue;
      }
      // the arc's middle points ahead: x = forward, y = across (side or up)
      _x.copy(w.dir);
      _y.copy(w.tall ? _up : w.side);
      if (w.tall) _y.addScaledVector(_x, -_x.dot(_y)).normalize();
      _z.crossVectors(_x, _y);
      const r = w.r * (1 + Math.min(0.3, w.t * 0.6));
      _m.makeBasis(_x.multiplyScalar(r * 0.55), _y.multiplyScalar(r), _z);
      _m.setPosition(_a.copy(w.pos).addScaledVector(w.dir, -r * 0.5));
      w.mesh.matrix.copy(_m);
      w.mesh.matrixWorldNeedsUpdate = true;
      w.mesh.material.uniforms.op.value = fade;
    }
    for (const l of this.lines) {
      if (!l.on) continue;
      l.t += dt;
      const m = l.mesh;
      if (l.t < l.delay) {
        m.material.color.setHex(RED);
        m.material.opacity = 0.5 + 0.5 * Math.sin(l.t * 60);
        continue;
      }
      if (!l.burst) {
        l.burst = true;
        const st = this.fx?.storm;
        for (let i = 0; i <= 4; i++) st?._sparks?.(_a.lerpVectors(l.a, l.b, i / 4).clone(), RED, 3, 0.6);
        this.ctx.peek('player')?.addTrauma?.(0.2);
      }
      const k = (l.t - l.delay) / 0.2;
      m.material.color.setHex(0xffe0e0);
      m.material.opacity = Math.max(0, 1 - k);
      m.scale.x = m.scale.z = 0.035 + k * 0.25;
      if (k >= 1) {
        l.on = false;
        l.burst = false;
        m.visible = false;
      }
    }
    for (const g of this.ghosts) {
      if (!g.on) continue;
      g.t += dt;
      const k = g.t / g.life;
      if (k >= 1) {
        g.on = false;
        g.g.visible = false;
        continue;
      }
      g.dark.opacity = 0.55 * (1 - k);
      g.rim.opacity = 0.35 * (1 - k);
    }
    for (const c of this.crosses) {
      if (!c.on) continue;
      c.t += dt;
      c.g.scale.setScalar(Math.min(1, 0.2 + c.t * 8));
      c.mat.opacity = 0.7 + 0.3 * Math.sin(c.t * 30);
      if (c.t > 3) {
        c.on = false;
        c.g.visible = false;
      }
    }
  }

  dispose() {
    for (const off of this._off) off?.();
  }
}
