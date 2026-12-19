/**
 * World-space cut marks: thin lens-shaped slashes that draw themselves along
 * their length in a blink, flare white-hot with a red glow, then fade. One
 * pool, one draw call. Used by KAGEBLADE's GALE STEP (the storm of cuts left
 * behind along the path) and MUEIKEN (every mark torn apart).
 */
import * as THREE from 'three';
import { markGlow } from '../render/glow.js';

const MAX = 128;
const DRAW = 0.045; // the stroke draws in this long
const HOLD = 0.05;
const FADE = 0.24;

const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Vector3();

function mat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aUv; attribute vec2 aK; varying vec2 vUv; varying vec2 vK;
      void main() { vUv = aUv; vK = aK; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec2 vK;
      void main() {
        float u = vUv.x, v = abs(vUv.y);
        if (vK.y <= 0.0 || u > vK.x + 0.02) discard;
        // a lens: pointed ends, widest a little ahead of the middle
        float lens = pow(max(0.0, 1.0 - pow(u * 2.0 - 0.9, 2.0)), 0.6);
        float core = exp(-pow(v / (lens * 0.22 + 0.004), 2.0));
        float glow = exp(-pow(v / (lens * 0.85 + 0.01), 2.0));
        // the head of the stroke burns hottest while it draws
        float head = smoothstep(vK.x - 0.25, vK.x, u) * (1.0 - step(0.999, vK.x));
        vec3 col = vec3(1.0, 0.93, 0.93) * core * (1.0 + head) + vec3(1.0, 0.08, 0.16) * glow * 0.75;
        gl_FragColor = vec4(col * vK.y, 1.0);
      }`,
  });
}

export class Slashes {
  constructor(scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 18), 3));
    g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(MAX * 12), 2));
    g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(MAX * 12), 2));
    const uv = g.attributes.aUv.array;
    // two triangles: (0,-1) (1,-1) (0,1) / (1,-1) (1,1) (0,1)
    const U = [0, -1, 1, -1, 0, 1, 1, -1, 1, 1, 0, 1];
    for (let i = 0; i < MAX; i++) uv.set(U, i * 12);
    this.mesh = new THREE.Mesh(g, mat());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
    scene.add(markGlow(this.mesh));
    this.list = Array.from({ length: MAX }, () => ({ on: false, t: 0, delay: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), w: 0.05 }));
    this._i = 0;
    this.count = 0;
  }

  /** a cut from a to b, `delay` seconds from now, `w` its half width (m) */
  spawn(a, b, delay = 0, w = 0.05) {
    const s = this.list[this._i];
    this._i = (this._i + 1) % MAX;
    s.on = true;
    s.t = 0;
    s.delay = delay;
    s.a.copy(a);
    s.b.copy(b);
    s.w = w;
    this.count++;
    return s;
  }

  update(dt, eye) {
    const g = this.mesh.geometry;
    const P = g.attributes.position.array;
    const K = g.attributes.aK.array;
    let any = false;
    for (let i = 0; i < MAX; i++) {
      const s = this.list[i];
      const o = i * 12;
      if (!s.on) {
        if (K[o + 1] !== 0) for (let j = 0; j < 6; j++) K[o + j * 2 + 1] = 0;
        continue;
      }
      any = true;
      s.t += dt;
      const t = s.t - s.delay;
      let reveal = 0, op = 0;
      if (t > 0) {
        reveal = Math.min(1, t / DRAW);
        op = t < DRAW + HOLD ? 1 : Math.max(0, 1 - (t - DRAW - HOLD) / FADE);
        if (op <= 0) s.on = false;
      }
      for (let j = 0; j < 6; j++) {
        K[o + j * 2] = reveal;
        K[o + j * 2 + 1] = op;
      }
      if (op <= 0) continue;
      // facing the eye: across = along x (eye - middle)
      _d.subVectors(s.b, s.a);
      _m.addVectors(s.a, s.b).multiplyScalar(0.5);
      _v.subVectors(eye, _m);
      _s.crossVectors(_d, _v).normalize().multiplyScalar(s.w * (1 + 0.6 * Math.max(0, t - DRAW)));
      const q = i * 18;
      const put = (k, p, sg) => {
        P[q + k * 3] = p.x + _s.x * sg;
        P[q + k * 3 + 1] = p.y + _s.y * sg;
        P[q + k * 3 + 2] = p.z + _s.z * sg;
      };
      put(0, s.a, -1);
      put(1, s.b, -1);
      put(2, s.a, 1);
      put(3, s.b, -1);
      put(4, s.b, 1);
      put(5, s.a, 1);
    }
    if (any || this.mesh.visible) {
      g.attributes.position.needsUpdate = true;
      g.attributes.aK.needsUpdate = true;
    }
    this.mesh.visible = any;
  }
}
