/**
 * Flying shurikens (TRI-STAR): each star in flight is drawn and spinning.
 *
 * My own stars ride the real projectiles (weapons.sim.live, marked `vis`):
 * a star is drawn from the gun on screen and eased onto the real path over
 * its first few metres, since the round itself flies from the eye. Someone
 * else's stars are drawn from their gun along their aim to the first thing
 * in the way (the real hit is theirs to claim).
 *
 * The star: a dark hub with a glowing green ring, three hooked blades in
 * gunmetal with a green cutting edge. It flies face-on along its path and
 * spins about it. Pooled meshes, no allocation per throw.
 */
import * as THREE from 'three';

const POOL = 24;
const SPIN = 38; // rad/s
const EASE = 6; // metres to blend from the gun onto the real path
const R = 0.16; // drawn radius (bigger than a real star: it must read at range)

const _q = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _y = new THREE.Vector3();
const _mb = new THREE.Matrix4();
const _qs = new THREE.Quaternion();
const _z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();

/** One blade: a hooked crescent from the hub out to a point, in the xy plane (+y outward). */
function bladeShape(k = 1) {
  const s = new THREE.Shape();
  s.moveTo(-0.34 * k, 0.28);
  s.quadraticCurveTo(-0.08 * k, 0.62, 0.42 * k, 1.0); // outer edge sweeping to the tip
  s.quadraticCurveTo(0.12 * k, 0.6, 0.3 * k, 0.24); // inner edge back to the hub
  s.lineTo(-0.34 * k, 0.28);
  return s;
}

/** The star mesh, radius 1, facing +z. */
export function buildStar(mats) {
  const g = new THREE.Group();
  const extr = (shape, depth) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: 6 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  };
  const edge = extr(bladeShape(1.15), 0.08);
  edge.scale(1.12, 1.12, 1);
  const blade = extr(bladeShape(1), 0.12);
  for (let i = 0; i < 3; i++) {
    const rz = (i / 3) * Math.PI * 2;
    const e = new THREE.Mesh(edge, mats.glow);
    const b = new THREE.Mesh(blade, mats.metal);
    b.rotation.z = rz;
    e.rotation.z = rz - 0.16; // the green cutting edge shows along one side of each blade
    g.add(e, b);
  }
  const hubGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 16);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, mats.dark);
  const ringGeo = new THREE.TorusGeometry(0.19, 0.045, 6, 20);
  const ring = new THREE.Mesh(ringGeo, mats.glow);
  ring.position.z = 0.11;
  const ring2 = ring.clone();
  ring2.position.z = -0.11;
  g.add(hub, ring, ring2);
  return g;
}

export function starMaterials() {
  return {
    metal: new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.38, metalness: 0.55 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.5, metalness: 0.4 }),
    glow: new THREE.MeshBasicMaterial({ color: 0x45e83a, toneMapped: false }),
  };
}

export class Stars {
  constructor(scene, physics) {
    this.physics = physics;
    this.mats = starMaterials();
    this.items = [];
    for (let i = 0; i < POOL; i++) {
      const m = buildStar(this.mats);
      m.scale.setScalar(R);
      m.visible = false;
      m.traverse((o) => (o.frustumCulled = false));
      scene.add(m);
      this.items.push(m);
    }
    /** stars stuck in a wall: { pos, dir, t } */
    this.stuck = [];
    /** someone else's stars: drawn only */
    this.remote = [];
    this.stats = { drawn: 0, remote: 0 };
  }

  /** Someone else threw a star: from their gun along `dir` to the first thing in the way. */
  throwRemote(from, dir, speed = 90, range = 70) {
    let dist = range;
    const ph = this.physics;
    if (ph?.raycast) {
      const h = ph.raycast(from, dir, range, ph.MASK?.BULLET);
      if (h?.hit) dist = h.distance;
    }
    const r = this.remote.length < 12 ? { pos: new THREE.Vector3(), dir: new THREE.Vector3(), left: 0, speed, age: 0 } : this.remote.shift();
    r.pos.copy(from);
    r.dir.copy(dir).normalize();
    r.left = dist;
    r.speed = speed;
    r.age = 0;
    this.remote.push(r);
    this.stats.remote++;
  }

  /** A star struck a wall (not a body: those it went into): it stays there, buried a little, for a moment. */
  stick(pos, dir, actor) {
    if (actor) return;
    const s = this.stuck.length < 10 ? { pos: new THREE.Vector3(), dir: new THREE.Vector3(), t: 0, spin: 0 } : this.stuck.shift();
    s.pos.copy(pos).addScaledVector(dir, 0.03);
    s.dir.copy(dir);
    s.t = 1.4;
    s.spin = (this.stats.remote + this.stuck.length) * 1.7;
    this.stuck.push(s);
  }

  _place(m, pos, dir, age) {
    m.position.copy(pos);
    // flat, like a thrown plate: the face turned up (square to the flight), spinning about that
    _n.set(0, 1, 0).addScaledVector(dir, -dir.y);
    if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
    _n.normalize();
    _y.crossVectors(_n, dir);
    _mb.makeBasis(dir, _y, _n);
    _q.setFromRotationMatrix(_mb);
    _qs.setFromAxisAngle(_z, -age * SPIN);
    m.quaternion.copy(_q).multiply(_qs);
    m.scale.setScalar(R);
    m.visible = true;
  }

  update(dt, sim) {
    let n = 0;
    for (const p of sim?.live ?? []) {
      if (!p.vis || n >= POOL || p.weapon?.projectile !== 'star') continue;
      const k = Math.min(1, p.travelled / EASE);
      _p.copy(p.pos).addScaledVector(p.visFrom, 1 - k);
      const m = this.items[n++];
      this._place(m, _p, _d.copy(p.vel).normalize(), p.age);
      m.scale.setScalar(R * (0.35 + 0.65 * k)); // small leaving the gun (it is right in front of the eye), full size in flight
    }
    for (let i = this.remote.length - 1; i >= 0; i--) {
      const r = this.remote[i];
      const step = r.speed * dt;
      r.age += dt;
      r.left -= step;
      if (r.left <= 0) {
        this.remote.splice(i, 1);
        continue;
      }
      r.pos.addScaledVector(r.dir, step);
      if (n < POOL) this._place(this.items[n++], r.pos, r.dir, r.age);
    }
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i];
      s.t -= dt;
      if (s.t <= 0) {
        this.stuck.splice(i, 1);
        continue;
      }
      if (n < POOL) this._place(this.items[n++], s.pos, s.dir, s.spin / SPIN);
    }
    this.stats.drawn = n;
    for (let i = n; i < POOL; i++) this.items[i].visible = false;
  }

  dispose() {
    for (const m of this.items) m.removeFromParent();
    for (const mat of Object.values(this.mats)) mat.dispose();
  }
}
