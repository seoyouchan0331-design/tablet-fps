/**
 * STORMBOW arrows in flight, and stuck where they land.
 *
 * My own arrows ride the real projectiles (weapons.sim.live, marked `vis`),
 * drawn from the bow on screen and eased onto the real path over the first
 * metres. Someone else's arrows fly from their bow on their aim, with the same
 * drop, until they meet something (the real hit is theirs to claim).
 * An arrow that strikes a wall stays in it, quivering, for a few seconds.
 *
 * Each arrow: a dark shaft, a steel head, a cyan collar and fletching, and a
 * short cyan streak behind it so it reads at range. Pooled, nothing allocated
 * per shot.
 */
import * as THREE from 'three';

const POOL = 32;
const EASE = 5; // metres to blend from the bow onto the real path
const LEN = 0.85; // drawn a little longer than a real arrow: it must read at range
const GRAV = 9.81 * 0.55;
const STUCK_T = 6;

const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, -1);

function buildArrow(mats) {
  const g = new THREE.Group();
  const shaft = new THREE.CylinderGeometry(0.008, 0.008, LEN, 6);
  shaft.rotateX(Math.PI / 2);
  shaft.translate(0, 0, -LEN / 2 + 0.02);
  g.add(new THREE.Mesh(shaft, mats.dark));
  const head = new THREE.ConeGeometry(0.022, 0.09, 4);
  head.rotateX(-Math.PI / 2);
  head.translate(0, 0, -LEN - 0.02);
  g.add(new THREE.Mesh(head, mats.metal));
  const collar = new THREE.CylinderGeometry(0.012, 0.012, 0.022, 6);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0, -LEN + 0.05);
  g.add(new THREE.Mesh(collar, mats.glow));
  // three vanes at the back
  const vane = new THREE.BufferGeometry();
  vane.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.0, 0, 0, -0.13, 0, 0.035, -0.02, 0, 0, -0.13, 0, 0.03, -0.11, 0, 0.035, -0.02], 3));
  vane.computeVertexNormals();
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(vane, mats.fletch);
    m.rotation.z = (i / 3) * Math.PI * 2;
    g.add(m);
  }
  // the streak behind it
  const streak = new THREE.PlaneGeometry(0.03, 1.4);
  streak.rotateX(-Math.PI / 2);
  streak.translate(0, 0, 0.7);
  const s1 = new THREE.Mesh(streak, mats.streak);
  const s2 = new THREE.Mesh(streak, mats.streak);
  s2.rotation.z = Math.PI / 2;
  s1.name = s2.name = 'streak';
  g.add(s1, s2);
  return g;
}

function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(160,250,255,1)');
  gr.addColorStop(0.25, 'rgba(90,220,255,0.6)');
  gr.addColorStop(1, 'rgba(60,120,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 8, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Arrows {
  constructor(scene, physics) {
    this.physics = physics;
    this.mats = {
      dark: new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.6, metalness: 0.3 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xc9d2dc, roughness: 0.25, metalness: 0.9 }),
      glow: new THREE.MeshBasicMaterial({ color: 0x6fe8ff, toneMapped: false }),
      fletch: new THREE.MeshBasicMaterial({ color: 0x9b7bff, side: THREE.DoubleSide, toneMapped: false }),
      streak: new THREE.MeshBasicMaterial({ map: streakTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    };
    this.items = [];
    for (let i = 0; i < POOL; i++) {
      const m = buildArrow(this.mats);
      m.visible = false;
      m.traverse((o) => (o.frustumCulled = false));
      scene.add(m);
      this.items.push(m);
    }
    this.remote = [];
    this.stuck = [];
    this.stats = { drawn: 0, remote: 0, stuck: 0 };
  }

  /** Someone else loosed an arrow: fly it from their bow with the drop. */
  loose(from, dir, speed = 95) {
    const r = this.remote.length < 16 ? { pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0 } : this.remote.shift();
    r.pos.copy(from);
    r.vel.copy(dir).normalize().multiplyScalar(speed);
    r.age = 0;
    this.remote.push(r);
    this.stats.remote++;
  }

  /** An arrow struck a wall (not a body): it stays there for a while. */
  stick(pos, dir, actor) {
    if (actor) return;
    const s = this.stuck.length < 12 ? { pos: new THREE.Vector3(), dir: new THREE.Vector3(), t: 0 } : this.stuck.shift();
    s.dir.copy(dir).normalize();
    // the head buried, the shaft standing out of the wall
    s.pos.copy(pos).addScaledVector(s.dir, -(LEN - 0.08));
    s.t = 0;
    this.stuck.push(s);
    this.stats.stuck++;
  }

  _place(m, pos, dir, streak, wobble = 0) {
    m.position.copy(pos);
    _q.setFromUnitVectors(_Z, dir);
    m.quaternion.copy(_q);
    if (wobble) {
      m.rotateX(wobble);
      m.rotateY(wobble * 0.6);
    }
    for (const c of m.children) if (c.name === 'streak') c.visible = streak;
    m.visible = true;
  }

  update(dt, sim) {
    let n = 0;
    for (const p of sim?.live ?? []) {
      if (!p.vis || n >= POOL || p.weapon?.projectile !== 'arrow') continue;
      const k = Math.min(1, p.travelled / EASE);
      _p.copy(p.pos).addScaledVector(p.visFrom, 1 - k);
      this._place(this.items[n++], _p, _d.copy(p.vel).normalize(), k > 0.3);
    }
    const ph = this.physics;
    for (let i = this.remote.length - 1; i >= 0; i--) {
      const r = this.remote[i];
      r.age += dt;
      r.vel.y -= GRAV * dt;
      _a.copy(r.vel).multiplyScalar(dt);
      const step = _a.length();
      let hit = null;
      if (ph?.raycast && step > 1e-4) {
        _d.copy(_a).divideScalar(step);
        hit = ph.raycast(r.pos, _d, step, ph.MASK?.BULLET);
      }
      if (hit?.hit || r.age > 4) {
        if (hit?.hit) this.stick(_p.copy(r.pos).addScaledVector(_d, hit.distance), _d, hit.actor);
        this.remote.splice(i, 1);
        continue;
      }
      r.pos.add(_a);
      if (n < POOL) this._place(this.items[n++], r.pos, _d.copy(r.vel).normalize(), r.age > 0.04);
    }
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i];
      s.t += dt;
      if (s.t > STUCK_T) {
        this.stuck.splice(i, 1);
        continue;
      }
      // the shaft quivers for a moment after it strikes
      const wob = 0.09 * Math.sin(s.t * 55) * Math.exp(-s.t * 7);
      if (n < POOL) this._place(this.items[n++], s.pos, s.dir, false, wob);
    }
    this.stats.drawn = n;
    for (let i = n; i < POOL; i++) this.items[i].visible = false;
  }

  dispose() {
    for (const m of this.items) m.removeFromParent();
    for (const mat of Object.values(this.mats)) {
      mat.map?.dispose();
      mat.dispose();
    }
  }
}
