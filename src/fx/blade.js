/**
 * KAGEBLADE's light (weapons/blade.js is the gameplay). Everything glows
 * (render/glow.js), pools only, nothing is made per frame.
 *
 * In front of the eye (view scene):
 *   trail     a ribbon swept by the blade itself: sampled from the blade's base
 *             and tip each frame while it moves fast, subdivided along the arc
 *             (a cut is a one-frame snap), white-hot at the edge, red outside,
 *             fraying and fading tail-first in 0.14 s; sparks fly off the tip
 *   aura      red flame licking up from the guard along the lower blade,
 *             stronger while a skill is held (deflect, KAGETSUKI's draw, focus)
 *
 * In the world:
 *   waves     a crescent with a black core and a burning red rim: a bowed band
 *             (a moon from behind, a curve from the side), tilted to the cut;
 *             KAGETSUKI's is huge, gouges sparks off the ground, breaks on walls
 *   ghosts    dark afterimages (GALE STEP, the decoy)
 *   cutline   the line a step leaves, bursting a moment later
 *   MUEIKEN   a dark red vignette and a mark on each enemy that fills while the
 *             focus lasts (a red skull once it kills); the draw is one white flash across
 *             the screen, the sheathe bursts every mark
 */
import * as THREE from 'three';
import { GUARD_Y, BLADE_LEN } from '../weapons/models/maul-model.js';
import { markGlow } from '../render/glow.js';
import { Slashes } from './slashes.js';
import { BLADE, MOON_TILT, WAVE_TILT } from '../weapons/blade.js';

const RED = 0xff2236;
const HOT = 0xfff2f4;
const GOLD = 0xffc36a;
const N = 72; // trail samples
const SPARKS = 72;
const WAVES = 6;
const LINES = 3;
const GHOSTS = 20;
const CROSSES = 10;
const TRAIL_LIFE = 0.14;
const FAST = 5; // tip speed (view m/s) that counts as a cut
const CUTTING = new Set(['cut1', 'cut2', 'cut3', 'moonCut', 'dash', 'iai', 'guardHitA', 'guardHitB']);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q0 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.7) * 0.3 + vnoise(p * 4.3 + 9.1) * 0.15; }
`;

/* ------------------------------------------------------------ materials */

function trailMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uLife: { value: TRAIL_LIFE }, uColor: { value: new THREE.Color(RED) }, uHot: { value: new THREE.Color(HOT) } },
    vertexShader: /* glsl */ `
      attribute float aAge; attribute float aSide; attribute float aSeed; attribute float aValid; attribute float aPow;
      varying float vAge; varying float vSide; varying float vSeed; varying float vValid; varying float vPow;
      void main() { vAge = aAge; vSide = aSide; vSeed = aSeed; vValid = aValid; vPow = aPow;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uLife; uniform vec3 uColor; uniform vec3 uHot;
      varying float vAge; varying float vSide; varying float vSeed; varying float vValid; varying float vPow;
      ${NOISE}
      void main() {
        if (vValid < 0.5) discard;
        float k = clamp(vAge / uLife, 0.0, 1.0);
        float s = vSide;
        // a thin crescent band: soft inside, the hot line near the outer edge
        float band = smoothstep(0.0, 0.7, s) * (1.0 - smoothstep(0.9, 1.0, s));
        float core = exp(-pow((s - 0.8) * 12.0, 2.0));
        // frays as it ages: streaks along the sweep, eaten from the old end
        float n = fbm(vec2(vSeed * 90.0, s * 6.0));
        float alive = smoothstep(k * 1.1 - 0.05, k * 1.1 + 0.12, n * 0.8 + 0.2 * s);
        float fade = 1.0 - k;
        vec3 col = mix(uColor, uHot, core * (0.35 + 0.65 * fade));
        float a = band * fade * fade * alive * (1.0 + vPow * 0.6);
        gl_FragColor = vec4(col * a * (0.45 + core * 1.5), 1.0);
      }`,
  });
}

function sparkMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uScale: { value: 300 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute vec3 aCol; varying vec3 vCol;
      uniform float uScale;
      void main() { vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.05, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard;
        float a = (1.0 - r); gl_FragColor = vec4(vCol * a * a * 1.6, 1.0); }`,
  });
}

function auraMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uT: { value: 0 }, uK: { value: 0.4 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uT; uniform float uK; varying vec2 vUv;
      ${NOISE}
      void main() {
        float d = abs(vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float n = fbm(vec2(vUv.x * 3.0, y * 3.5 - uT * 2.6));
        float n2 = fbm(vec2(vUv.x * 6.0 + 4.0, y * 7.0 - uT * 4.1));
        // tongues: thick at the guard, licking up, thinning out
        float body = (1.0 - d * d) * (1.15 - y * (1.1 - 0.35 * uK));
        float f = smoothstep(0.32, 0.75, body + (n - 0.5) * 0.9 + (n2 - 0.5) * 0.35);
        float hot = smoothstep(0.75, 1.0, body + n * 0.3);
        vec3 col = mix(vec3(0.6, 0.02, 0.06), vec3(1.0, 0.16, 0.2), f);
        col = mix(col, vec3(1.0, 0.75, 0.7), hot * 0.6);
        float a = f * (0.35 + 0.75 * uK);
        gl_FragColor = vec4(col * a * 1.4, 1.0);
      }`,
  });
}

/**
 * The crescent (GETSUGA-like): a thick moon, face-on to whoever it flies away
 * from, its horns swept back along the path so it reads as THROWN forward.
 * uv.x along the arc (-1..1), uv.y across (0 inner edge .. 1 leading edge).
 * Unit size: the leading edge's middle at the origin, horns at y -0.68, z -1.
 */
const ARC = 1.25;
function crescentPoint(u, v, out) {
  const a = u * ARC;
  const thick = 0.46 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 1.7)), 0.85);
  const ox = Math.sin(a), oy = Math.cos(a) - 1;
  const ix = Math.sin(a) * (1 - 0.2 * thick), iy = Math.cos(a) - 1 - thick;
  const back = (1 - Math.cos(a)) / (1 - Math.cos(ARC));
  out.x = ix + (ox - ix) * v;
  out.y = iy + (oy - iy) * v;
  out.z = -back - 0.35 * (1 - v) * thick;
  return out;
}
function crescentGeo(seg = 48, rows = 8) {
  const pos = [], uv = [], idx = [];
  const P = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * 2 - 1, v = j / rows;
      crescentPoint(u, v, P);
      pos.push(P.x, P.y, P.z);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
/** the wake: a sheet swept back from the crescent's body (uv.y 0 at the moon .. 1 at the far end) */
function wakeGeo(seg = 32, rows = 6) {
  const pos = [], uv = [], idx = [];
  const P = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * 2 - 1, s = j / rows;
      crescentPoint(u * 0.92, 0.6, P);
      const n = 1 - 0.25 * s;
      pos.push(P.x * n, P.y * n, -s);
      uv.push(u, s);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** kind: 'core' (the black body), 'fire' (the red rim and the white-hot edge), 'wake' (the streak behind) */
function crescentMat(kind) {
  const add = kind !== 'core';
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uT: { value: 0 }, uOp: { value: 1 }, uSeed: { value: 0 }, uBig: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uT; uniform float uOp; uniform float uSeed; uniform float uBig; varying vec2 vUv;
      ${NOISE}
      void main() {
        float u = vUv.x, v = vUv.y, au = abs(u);
        ${kind === 'wake' ? `
        // speed lines: long streaks running back, thinning and darkening
        float n = fbm(vec2(u * 9.0 + uSeed, v * 1.2 - uT * 5.0));
        float streak = smoothstep(0.55, 0.85, n);
        float fall = pow(1.0 - v, 1.6) * smoothstep(0.0, 0.06, v) * (1.0 - smoothstep(0.7, 1.0, au));
        vec3 col = mix(vec3(0.5, 0.0, 0.04), vec3(1.0, 0.18, 0.22), streak);
        gl_FragColor = vec4(col * (0.08 + streak) * fall * uOp * (0.35 + 0.35 * uBig), 1.0);` : kind === 'fire' ? `
        // energy streams out from the middle to the horns (the moon is pushed forward)
        float n = fbm(vec2(au * 4.0 - uT * 6.0 + uSeed, v * 2.5 - uT * 2.0));
        float n2 = fbm(vec2(au * 11.0 - uT * 9.0 + uSeed, v * 6.0));
        float horn = 1.0 - smoothstep(0.62, 1.0, au + (n - 0.5) * 0.25);
        float rim = smoothstep(0.66 - 0.1 * uBig, 0.94, v + (n - 0.5) * (0.35 + 0.2 * uBig));
        float edge = exp(-pow((v - 0.96) * 22.0, 2.0)) * (1.0 - smoothstep(0.5, 0.95, au));
        float back = smoothstep(0.16, 0.0, v + (n2 - 0.5) * 0.2) * 0.3;
        vec3 col = mix(vec3(0.75, 0.0, 0.06), vec3(1.0, 0.22, 0.25), n2) * (rim * 1.25 + back);
        col += vec3(1.0, 0.9, 0.9) * edge * 1.6;
        gl_FragColor = vec4(col * horn * uOp, 1.0);` : `
        // the black body, with dark red veins moving through it
        float n = fbm(vec2(au * 5.0 - uT * 5.0 + uSeed, v * 3.0));
        float horn = 1.0 - smoothstep(0.55, 0.98, au + (n - 0.5) * 0.3);
        float body = smoothstep(0.0, 0.2, v + (n - 0.5) * 0.25) * (1.0 - smoothstep(0.9, 1.0, v));
        float a = body * horn * 0.96 * uOp;
        if (a < 0.01) discard;
        vec3 col = vec3(0.02, 0.0, 0.006) + vec3(0.28, 0.0, 0.03) * smoothstep(0.55, 0.85, n);
        gl_FragColor = vec4(col, a);`}
      }`,
  });
}

/* ------------------------------------------------------------ the fx */

export class BladeFx {
  constructor(ctx, fx) {
    this.ctx = ctx;
    this.fx = fx;
    this._built = false;
    this.waves = [];
    this.lines = [];
    this.ghosts = [];
    this.crosses = [];
    this.stats = { strokes: 0, samples: 0, sparks: 0, waves: 0, lines: 0, ghosts: 0, crosses: 0, bursts: 0, blocks: 0, marks: 0 };
    this._s = Array.from({ length: N }, () => ({ b: new THREE.Vector3(), t: new THREE.Vector3(), born: -9, stroke: -1, pow: 0 }));
    this._n = 0;
    this._stroke = 0;
    this._inStroke = false;
    this._lastB = new THREE.Vector3();
    this._lastT = new THREE.Vector3();
    this._haveLast = false;
    this._pow = 0;
    this._boost = 0;
    this._deflect = false;
    this._moonK = -1;
    this._focus = false;
    this._t = 0;
    this._sp = [];
    this._spi = 0;
    this._slashT = 9;
    this._whiteT = 9;
    this._pendingDt = 0;
    this._hook = () => this._onBlade();
    const ev = ctx.events;
    this._off = [
      ev.on('blade:cut', (e) => (this._pow = e.big ? 1 : e.step === 2 ? 0.5 : 0.2)),
      ev.on('blade:hit', (e) => this._hitFx(e)),
      ev.on('blade:wave', (e) => this._wave(e.pos, e.dir, e)),
      ev.on('blade:wave-wall', (e) => this._wall(e.point, e.big)),
      ev.on('blade:deflect', (e) => (this._deflect = !!e.on)),
      ev.on('blade:block', (e) => this._block(e)),
      ev.on('blade:reflect', (e) => this._reflect(e)),
      ev.on('blade:moon-charge', (e) => (this._moonK = e.on ? 0 : -1)),
      ev.on('blade:moon-k', (e) => (this._moonK = e.k)),
      ev.on('blade:kdash', (e) => this._ghost(e.from, e.yaw, 0.3, 1)),
      ev.on('blade:decoy', (e) => this._ghost(e.pos, e.yaw, e.t ?? 0.7, 2)),
      ev.on('blade:ghost', (e) => this._ghost(e.pos, e.yaw, 0.26, 0)),
      ev.on('blade:kdash-end', (e) => this._gale(e.a, e.b)),
      ev.on('blade:refund', () => this.ctx.peek('player')?.addTrauma?.(0.08)),
      ev.on('blade:focus', (e) => this._setFocus(!!e.on)),
      ev.on('blade:iai', (e) => this._iai(e.targets)),
      ev.on('blade:ult-burst', (e) => this._burst(e.pos, e.dmg)),
      ev.on('blade:sheathe', () => this._sheathe()),
      ev.on('ability:remote', (e) => this._remote(e)),
    ];
  }

  /** run from the blade body's onBeforeRender: sample, write the trail, place the aura */
  _onBlade() {
    if (this._hookT === this._t) return;
    this._hookT = this._t;
    const dt = Math.max(1e-3, this._pendingDt);
    this._pendingDt = 0;
    this._sample(dt);
    this._writeTrail();
  }

  _rand() {
    this._seed = ((this._seed ?? 7) * 16807) % 2147483647;
    return this._seed / 2147483647;
  }

  _ensure() {
    if (this._built) return;
    this._built = true;
    const view = this.ctx.viewScene;
    const scene = this.ctx.scene;
    // the trail: one quad per pair of samples (non-indexed, so a gap is just a dead quad)
    const Q = (N - 1) * 6;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Q * 3), 3));
    for (const name of ['aAge', 'aSide', 'aSeed', 'aValid', 'aPow']) tg.setAttribute(name, new THREE.BufferAttribute(new Float32Array(Q), 1));
    const side = tg.attributes.aSide.array;
    for (let q = 0; q < N - 1; q++) side.set([0, 1, 0, 0, 1, 1], q * 6);
    this.trail = new THREE.Mesh(tg, trailMat());
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 8;
    this.trail.visible = false;
    view?.add(markGlow(this.trail));
    // sparks off the tip
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    sg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SPARKS), 1));
    sg.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    this.sparks = new THREE.Points(sg, sparkMat());
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 9;
    this.sparks.visible = false;
    view?.add(markGlow(this.sparks));
    for (let i = 0; i < SPARKS; i++) this._sp.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, life: 0, size: 0, hot: 0, col: RED });
    // the aura: an axial billboard along the lower blade
    // a child of the blade itself (so it can never lag it): a unit quad, base at y 0
    const ag = new THREE.PlaneGeometry(1, 1);
    ag.translate(0, 0.5, 0);
    this.aura = new THREE.Mesh(ag, auraMat());
    this.aura.frustumCulled = false;
    this.aura.renderOrder = 7;
    this.aura.visible = false;
    view?.add(markGlow(this.aura));
    // waves: the black body and the fire on the same moon, and the wake behind
    const cg = crescentGeo();
    const wg = wakeGeo();
    for (let i = 0; i < WAVES; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(cg, crescentMat('core'));
      const fire = new THREE.Mesh(cg, crescentMat('fire'));
      core.renderOrder = 5;
      fire.renderOrder = 6;
      core.frustumCulled = fire.frustumCulled = false;
      g.add(core, markGlow(fire));
      g.matrixAutoUpdate = false;
      g.visible = false;
      scene.add(g);
      const wake = new THREE.Mesh(wg, crescentMat('wake'));
      wake.matrixAutoUpdate = false;
      wake.frustumCulled = false;
      wake.renderOrder = 4;
      wake.visible = false;
      scene.add(markGlow(wake));
      this.waves.push({ wake, g, core, fire, on: false, pos: new THREE.Vector3(), from: new THREE.Vector3(), dir: new THREE.Vector3(), left: 0, speed: 0, t: 0, endT: -1, w: 1, h: 1, tilt: 0, big: false, gouge: 0 });
    }
    const lg = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < LINES; i++) {
      const m = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ color: RED, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false;
      m.renderOrder = 6;
      scene.add(markGlow(m));
      this.lines.push({ mesh: m, on: false, t: 0, delay: 0, burst: false, a: new THREE.Vector3(), b: new THREE.Vector3() });
    }
    // a shadow: a dark body and head, a red rim
    const body = new THREE.CapsuleGeometry(0.3, 0.85, 3, 8);
    body.translate(0, 0.75, 0);
    const head = new THREE.SphereGeometry(0.2, 10, 8);
    head.translate(0, 1.55, 0);
    for (let i = 0; i < GHOSTS; i++) {
      const g = new THREE.Group();
      const dark = new THREE.MeshBasicMaterial({ color: 0x0b0307, transparent: true, opacity: 0.55, depthWrite: false });
      const rim = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, toneMapped: false });
      g.add(new THREE.Mesh(body, dark), new THREE.Mesh(head, dark));
      const r1 = new THREE.Mesh(body, rim);
      r1.scale.setScalar(1.08);
      const r2 = new THREE.Mesh(head, rim);
      r2.scale.setScalar(1.12);
      g.add(r1, r2);
      g.visible = false;
      g.renderOrder = 5;
      scene.add(g);
      this.ghosts.push({ g, dark, rim, on: false, t: 0, life: 0.3, kind: 0 });
    }
    // MUEIKEN: a red slash cross on each mark, held till the sheathe
    for (let i = 0; i < CROSSES; i++) {
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false });
      const a = new THREE.Mesh(lg, mat);
      a.scale.set(0.05, 2.4, 0.05);
      a.rotation.z = 0.7;
      const b = new THREE.Mesh(lg, mat);
      b.scale.set(0.035, 2.0, 0.035);
      b.rotation.z = -0.85;
      g.add(a, b);
      g.visible = false;
      g.renderOrder = 9;
      scene.add(markGlow(g));
      this.crosses.push({ g, mat, on: false, t: 0 });
    }
    this.slashes = new Slashes(scene);
    this._dom();
  }

  /* ------------------------------------------------------------ DOM: focus + flashes */

  _dom() {
    if (typeof document === 'undefined') return;
    const root = document.createElement('div');
    root.className = 'kb-fx';
    Object.assign(root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 24, overflow: 'hidden' });
    const css = document.createElement('style');
    css.textContent = `
      .kb-fx .vig { position:absolute; inset:0; opacity:0; transition:opacity .18s;
        background: radial-gradient(ellipse at center, rgba(0,0,0,0) 38%, rgba(40,0,6,.55) 72%, rgba(10,0,2,.92) 100%); }
      .kb-fx .vig::after { content:''; position:absolute; inset:0;
        background: repeating-linear-gradient(0deg, rgba(255,30,50,.035) 0 2px, transparent 2px 5px); }
      .kb-fx .tint { position:absolute; inset:0; opacity:0; background: rgba(120,0,20,.14); mix-blend-mode: multiply; transition:opacity .18s; }
      .kb-fx .mk { position:absolute; left:0; top:0; width:64px; height:64px; margin:-32px 0 0 -32px; display:none; }
      .kb-fx .mk .ring { position:absolute; inset:6px; border-radius:50%;
        background: conic-gradient(#ff2236 calc(var(--k) * 1turn), rgba(255,34,54,.15) 0);
        -webkit-mask: radial-gradient(circle, transparent 54%, #000 56%); mask: radial-gradient(circle, transparent 54%, #000 56%); }
      .kb-fx .mk .sk { position:absolute; left:50%; top:50%; width:30px; height:34px; margin:-17px 0 0 -15px; color:rgba(255,235,238,.55);
        filter: drop-shadow(0 0 3px rgba(0,0,0,.8)); transition: color .08s, transform .12s; transform: scale(.85); }
      .kb-fx .mk .sk svg { width:100%; height:100%; display:block; }
      .kb-fx .mk.kill .sk { color:#ff2236; transform: scale(1.15); filter: drop-shadow(0 0 6px #ff2236) drop-shadow(0 0 14px #ff2236); animation: kbpulse .35s ease-in-out infinite alternate; }
      @keyframes kbpulse { to { transform: scale(1.28); } }
      .kb-fx .mk.kill .ring { filter: drop-shadow(0 0 6px #ff2236); }
      .kb-fx .mk .n { position:absolute; left:50%; top:62px; transform:translateX(-50%); font:800 13px/1 system-ui, sans-serif; color:#ffd5da;
        text-shadow:0 0 6px #ff2236; letter-spacing:.04em; }
      .kb-fx .sl { position:absolute; left:-15%; width:130%; height:26px; top:50%; margin-top:-13px; opacity:0; transform-origin: 0 50%;
        filter: drop-shadow(0 0 6px #ff2236) drop-shadow(0 0 22px #ff1030); }
      .kb-fx .sl .core { position:absolute; inset:0; background: linear-gradient(90deg, transparent 0%, #ffd9de 18%, #fff 50%, #ffd9de 82%, transparent 100%);
        clip-path: polygon(0 50%, 46% 0, 100% 50%, 46% 100%); }
      .kb-fx .sl .rift { position:absolute; left:4%; right:4%; top:50%; height:4px; margin-top:-2px; background: linear-gradient(90deg, transparent, #3a0008 12%, #120002 50%, #3a0008 88%, transparent);
        box-shadow: 0 0 10px #ff2236, 0 0 3px #ff6070 inset; clip-path: polygon(0 50%, 50% 0, 100% 50%, 50% 100%); }
      .kb-fx .white { position:absolute; inset:0; background:#fff; opacity:0; }
      .kb-fx .ink { position:absolute; inset:0; opacity:0; background:
        radial-gradient(ellipse at center, rgba(255,20,40,.0) 30%, rgba(120,0,12,.55) 100%); mix-blend-mode: multiply; }
    `;
    root.append(css);
    const el = (cls) => {
      const d = document.createElement('div');
      d.className = cls;
      root.append(d);
      return d;
    };
    this.dom = { root, vig: el('vig'), tint: el('tint'), ink: el('ink'), slashes: [0, 1, 2, 3, 4].map(() => { const e = el('sl'); e.innerHTML = '<div class="rift"></div><div class="core"></div>'; return e; }), white: el('white'), marks: [] };
    for (let i = 0; i < 8; i++) {
      const d = el('mk');
      d.innerHTML = '<div class="ring"></div><div class="sk"><svg viewBox="0 0 30 34" fill="currentColor"><path fill-rule="evenodd" d="M15 1C7.3 1 2 6.4 2 13.4c0 4 1.7 6.8 4.2 8.6V26c0 1.2.9 2 2 2h1.4v3.4c0 .9.7 1.6 1.6 1.6h7.6c.9 0 1.6-.7 1.6-1.6V28h1.4c1.1 0 2-.8 2-2v-4c2.5-1.8 4.2-4.6 4.2-8.6C28 6.4 22.7 1 15 1zM9.6 11.2c2 0 3.6 1.7 3.6 3.8s-1.4 3.2-3.4 3.2S6 17 6 14.9s1.6-3.7 3.6-3.7zm10.8 0c2 0 3.6 1.7 3.6 3.7s-1.8 3.3-3.8 3.3-3.4-1.1-3.4-3.2 1.6-3.8 3.6-3.8zM15 18.6l2 3.6h-4l2-3.6zM12.4 28h1.6v3h-1.6v-3zm3.6 0h1.6v3H16v-3z"/></svg></div><div class="n"></div>';
      this.dom.marks.push({ d, n: d.querySelector('.n'), shown: false, kill: false, txt: '' });
    }
    document.body.appendChild(root);
  }

  _setFocus(on) {
    this._ensure();
    this._focus = on;
    const d = this.dom;
    if (!d) return;
    d.vig.style.opacity = on ? '1' : '0';
    d.tint.style.opacity = on ? '1' : '0';
    if (!on) {
      for (const m of d.marks) {
        m.shown = false;
        m.kill = false;
        m.d.classList.remove('kill');
        m.d.style.display = 'none';
      }
    }
  }

  _stepMarks() {
    const d = this.dom;
    const kit = this.ctx.peek('weapons')?.blade;
    const marks = this._focus ? kit?.marks?.() : null;
    if (!d || !marks) return;
    const cam = this.ctx.camera;
    const W = window.innerWidth, H = window.innerHeight;
    let i = 0;
    for (const m of marks.values()) {
      if (i >= d.marks.length) break;
      const s = d.marks[i++];
      _a.copy(m.pos).project(cam);
      const vis = m.seen && _a.z < 1 && Math.abs(_a.x) < 1.1 && Math.abs(_a.y) < 1.1;
      if (vis !== s.shown) {
        s.shown = vis;
        s.d.style.display = vis ? 'block' : 'none';
      }
      if (!vis) continue;
      const k = Math.min(1, m.dmg / 100);
      s.d.style.transform = `translate(${(((_a.x + 1) / 2) * W).toFixed(1)}px, ${(((1 - _a.y) / 2) * H).toFixed(1)}px)`;
      s.d.style.setProperty('--k', k.toFixed(3));
      const kill = k >= 1;
      if (kill !== s.kill) {
        s.kill = kill;
        s.d.classList.toggle('kill', kill);
        if (kill) {
          this.stats.marks++;
          this.ctx.events.emit('blade:mark-kill', {});
        }
      }
      const txt = String(Math.round(m.dmg));
      if (txt !== s.txt) s.n.textContent = s.txt = txt;
    }
    for (; i < d.marks.length; i++) {
      const s = d.marks[i];
      if (s.shown) {
        s.shown = false;
        s.d.style.display = 'none';
      }
    }
  }

  /* ------------------------------------------------------------ trail */

  _push(b, t, born, pow) {
    if (this._n === N) {
      this._s.push(this._s.shift());
      this._n--;
    }
    const s = this._s[this._n++];
    s.b.copy(b);
    s.t.copy(t);
    s.born = born;
    s.stroke = this._stroke;
    s.pow = pow;
    this.stats.samples++;
  }

  /** sample the blade; subdivide a big swing along the arc (the blade turning about its base) */
  _sample(dt) {
    const wp = this.ctx.peek('weapons');
    if (!wp?.bladeEdge?.(_a, _b)) {
      this._haveLast = false;
      this._inStroke = false;
      return false;
    }
    const now = this._t;
    const speed = this._haveLast ? _c.subVectors(_b, this._lastT).length() / Math.max(1e-3, dt) : 0;
    const fast = speed > FAST && CUTTING.has(wp.viewmodel?.clipName);
    if (fast && !this._inStroke) {
      this._inStroke = true;
      this._stroke++;
      this.stats.strokes++;
      this._push(this._lastB, this._lastT, now - dt, this._pow);
    } else if (this._inStroke && !fast) this._inStroke = false;
    if (this._inStroke && this._haveLast) {
      _x.subVectors(this._lastT, this._lastB);
      const l0 = _x.length() || 1;
      _y.subVectors(_b, _a);
      const l1 = _y.length() || 1;
      _x.divideScalar(l0);
      _y.divideScalar(l1);
      const ang = Math.acos(Math.max(-1, Math.min(1, _x.dot(_y))));
      const steps = Math.max(1, Math.min(14, Math.ceil(ang / 0.07)));
      _q.setFromUnitVectors(_x, _y);
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        _q0.identity().slerp(_q, k);
        _c.lerpVectors(this._lastB, _a, k);
        _z.copy(_x).applyQuaternion(_q0).multiplyScalar(l0 + (l1 - l0) * k).add(_c);
        this._push(_c, _z, now - dt + dt * k, this._pow);
        if (this._rand() < 0.45) this._spark(_z, _y, speed);
      }
    }
    this._lastB.copy(_a);
    this._lastT.copy(_b);
    this._haveLast = true;
    return true;
  }

  _writeTrail() {
    const g = this.trail.geometry;
    const P = g.attributes.position.array;
    const age = g.attributes.aAge.array;
    const seed = g.attributes.aSeed.array;
    const valid = g.attributes.aValid.array;
    const pw = g.attributes.aPow.array;
    const now = this._t;
    let any = false;
    for (let q = 0; q < N - 1; q++) {
      const s0 = this._s[q], s1 = this._s[q + 1];
      const ok = q + 1 < this._n && s0.stroke === s1.stroke && now - s0.born < TRAIL_LIFE;
      const o = q * 6;
      if (!ok) {
        for (let k = 0; k < 6; k++) valid[o + k] = 0;
        continue;
      }
      any = true;
      // a thin band: from three quarters of the blade to a little past the tip
      for (let k = 0; k < 6; k++) {
        const s = k === 0 || k === 1 || k === 4 ? s0 : s1;
        const f = k === 1 || k === 4 || k === 5 ? 1.06 : 0.74;
        _c.lerpVectors(s.b, s.t, f);
        P[(o + k) * 3] = _c.x;
        P[(o + k) * 3 + 1] = _c.y;
        P[(o + k) * 3 + 2] = _c.z;
        age[o + k] = now - s.born;
        seed[o + k] = s.born;
        valid[o + k] = 1;
        pw[o + k] = s.pow;
      }
    }
    if (any || this.trail.visible) for (const n of ['position', 'aAge', 'aSeed', 'aValid', 'aPow']) g.attributes[n].needsUpdate = true;
  }

  _spark(at, dir, speed, color = RED, size = 1) {
    const s = this._sp[this._spi];
    this._spi = (this._spi + 1) % SPARKS;
    s.p.copy(at);
    s.v.set(this._rand() - 0.5, this._rand() - 0.3, this._rand() - 0.5).multiplyScalar(1.4);
    if (dir) s.v.addScaledVector(dir, Math.min(6, speed * 0.05));
    s.t = 0;
    s.life = 0.18 + this._rand() * 0.2;
    s.size = (0.006 + this._rand() * 0.008) * size;
    s.hot = this._rand() < 0.35 ? 1 : 0;
    s.col = color;
    this.stats.sparks++;
  }

  _stepSparks(dt) {
    const g = this.sparks.geometry;
    const P = g.attributes.position.array;
    const S = g.attributes.aSize.array;
    const C = g.attributes.aCol.array;
    let any = false;
    for (let i = 0; i < SPARKS; i++) {
      const s = this._sp[i];
      if (s.t >= s.life) {
        S[i] = 0;
        continue;
      }
      any = true;
      s.t += dt;
      s.v.y -= 2.5 * dt;
      s.v.multiplyScalar(1 - 3 * dt);
      s.p.addScaledVector(s.v, dt);
      const k = 1 - s.t / s.life;
      P[i * 3] = s.p.x;
      P[i * 3 + 1] = s.p.y;
      P[i * 3 + 2] = s.p.z;
      S[i] = s.size * k;
      const col = s.col;
      C[i * 3] = s.hot ? 1 : ((col >> 16) & 255) / 255;
      C[i * 3 + 1] = s.hot ? 0.9 : ((col >> 8) & 255) / 255;
      C[i * 3 + 2] = s.hot ? 0.9 : (col & 255) / 255;
    }
    if (any || this.sparks.visible) {
      g.attributes.position.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aCol.needsUpdate = true;
    }
    this.sparks.visible = any;
  }

  /* ------------------------------------------------------------ aura */

  _stepAura(dt, body) {
    const want = this._focus ? 1 : this._moonK >= 0 ? 0.55 + 0.45 * this._moonK : this._deflect ? 0.7 : this._inStroke ? 0.5 : 0.15;
    this._boost += (want - this._boost) * Math.min(1, dt * 10);
    const aura = this.aura;
    if (!body) {
      aura.visible = false;
      return;
    }
    if (aura.parent !== body) body.add(aura);
    const k = this._boost;
    // along the blade from the guard; turned about the blade to face the eye
    aura.position.set(0, GUARD_Y - 0.01, 0.012);
    aura.scale.set(2 * (0.016 + 0.034 * k), BLADE_LEN * (0.34 + 0.66 * k), 1);
    const vc = this.ctx.viewCamera;
    if (vc) {
      _c.copy(vc.position);
      body.worldToLocal(_c);
      aura.rotation.set(0, Math.atan2(_c.x, _c.z - 0.012), 0);
    }
    aura.material.uniforms.uT.value = this._t;
    aura.material.uniforms.uK.value = k;
    aura.visible = true;
    // embers drifting up off the guard while a skill is held
    if (k > 0.45 && this._rand() < dt * 30 * k) {
      _c.set(0, GUARD_Y + this._rand() * BLADE_LEN * 0.8 * k, 0);
      body.localToWorld(_c);
      this._spark(_c, _up, 0, RED, 0.8);
    }
  }

  /* ------------------------------------------------------------ world */

  _hitFx(e) {
    if (!e?.point) return;
    this.fx?.storm?._sparks?.(e.point, e.power ? HOT : RED, e.power ? 14 : 8, e.power ? 0.7 : 0.5);
    this.ctx.peek('player')?.addTrauma?.(e.power ? 0.22 : 0.1);
  }

  _wave(pos, dir, e) {
    if (!pos || !dir) return;
    this._ensure();
    const w = this.waves.find((x) => !x.on) ?? this.waves[0];
    w.on = true;
    w.t = 0;
    w.endT = -1;
    // drawn from a step ahead of the blade, so it never fills the eye as it leaves
    w.dir.copy(dir).normalize();
    const lead = w.big ? 1.6 : 0.9;
    w.pos.copy(pos).addScaledVector(w.dir, lead);
    w.left = Math.max(0.5, (e.range ?? 12) - lead);
    w.speed = e.speed ?? 38;
    w.big = !!e.big;
    const k = e.k ?? 1;
    w.w = (e.half ?? 1.6) * (w.big ? 1.45 : 1.25);
    w.h = w.w * (w.big ? 1.35 : 0.85);
    w.from.copy(w.pos);
    w.tilt = (e.tilt ?? Math.PI) - Math.PI; // 0 = flat
    w.gouge = 0;
    const physics = this.ctx.peek('physics');
    const h = physics?.raycast?.(pos, w.dir, w.left + lead, physics.MASK?.WORLD);
    if (h?.hit) w.left = Math.max(0.3, h.distance - lead);
    for (const mesh of [w.core, w.fire, w.wake]) {
      mesh.material.uniforms.uBig.value = w.big ? 1 : 0;
      mesh.material.uniforms.uSeed.value = this._rand() * 50;
    }
    w.g.visible = true;
    w.wake.visible = true;
    this.stats.waves++;
    // thrown: the view kicks back with it
    this.ctx.peek('player')?.addKick?.(w.big ? 0.035 : 0.012, 0, 0);
    if (w.big) this.ctx.peek('player')?.addTrauma?.(0.35);
  }

  _wall(point, big) {
    if (!point) return;
    const st = this.fx?.storm;
    const p = new THREE.Vector3(point.x, point.y, point.z);
    st?._sparks?.(p, big ? HOT : RED, big ? 18 : 8, big ? 1.2 : 0.6);
    if (big) {
      st?._sparks?.(p.clone(), RED, 14, 1.6);
      this.ctx.peek('player')?.addTrauma?.(0.2);
    }
  }

  _block(e) {
    this._ensure();
    this.stats.blocks++;
    const wp = this.ctx.peek('weapons');
    if (wp?.bladeEdge?.(_a, _b)) {
      _c.lerpVectors(_a, _b, 0.55);
      const n = e.perfect ? 22 : 10;
      for (let i = 0; i < n; i++) this._spark(_c, null, 0, i % 3 ? GOLD : HOT, e.perfect ? 1.6 : 1.1);
    }
    this.ctx.peek('player')?.addTrauma?.(e.perfect ? 0.25 : 0.12);
    if (e.perfect) this._whiteT = 0;
  }

  _reflect(e) {
    if (!e?.from || !e?.to) return;
    this.fx?.storm?.bolt?.(e.from.clone(), e.to.clone(), { color: GOLD, life: 0.3, width: 0.05, jag: 0.02, flick: false });
    this.fx?.storm?._sparks?.(e.to.clone(), GOLD, 10, 0.6);
  }

  _line(a, b, delay) {
    if (!a || !b) return;
    this._ensure();
    const l = this.lines.find((x) => !x.on) ?? this.lines[0];
    l.on = true;
    l.t = 0;
    l.burst = false;
    l.delay = delay ?? 0.15;
    l.a.set(a.x, a.y + 1.05, a.z);
    l.b.set(b.x, b.y + 1.05, b.z);
    const m = l.mesh;
    _a.subVectors(l.b, l.a);
    const len = Math.max(0.05, _a.length());
    m.position.addVectors(l.a, l.b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_up, _a.divideScalar(len));
    m.scale.set(0.03, len, 0.03);
    m.visible = true;
    this.stats.lines++;
  }

  _randDir(out) {
    out.set(this._rand() * 2 - 1, this._rand() * 2 - 1, this._rand() * 2 - 1);
    if (out.lengthSq() < 1e-3) out.set(1, 0.3, 0);
    return out.normalize();
  }

  /** GALE STEP's wake: the line flashes, then a storm of cuts sweeps along it from start to end */
  _gale(a, b) {
    if (!a || !b) return;
    this._ensure();
    this._line(a, b, 0.1);
    _z.set(b.x - a.x, 0, b.z - a.z);
    const len = Math.max(0.5, _z.length());
    _z.divideScalar(len);
    _x.set(-_z.z, 0, _z.x);
    const n = Math.min(54, 18 + Math.round(len * 4));
    for (let i = 0; i < n; i++) {
      const k = this._rand();
      _c.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + 0.25 + this._rand() * 1.8, a.z + (b.z - a.z) * k).addScaledVector(_x, (this._rand() - 0.5) * 2.6);
      this._randDir(_y).multiplyScalar(0.35 + this._rand() * 0.9);
      this.slashes.spawn(_a.copy(_c).sub(_y), _b.copy(_c).add(_y), 0.12 + k * 0.2 + this._rand() * 0.22, 0.018 + this._rand() * 0.03);
    }
    // and a few long ones through the whole width, last
    for (let i = 0; i < 4; i++) {
      const k = 0.2 + 0.6 * this._rand();
      _c.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + 0.7 + this._rand() * 0.9, a.z + (b.z - a.z) * k);
      this._randDir(_y);
      _y.y *= 0.5;
      _y.normalize().multiplyScalar(1.6 + this._rand());
      this.slashes.spawn(_a.copy(_c).sub(_y), _b.copy(_c).add(_y), 0.4 + i * 0.05, 0.06);
    }
    this._galeT = 0;
  }

  _ghost(pos, yaw, life, kind) {
    if (!pos) return;
    this._ensure();
    const g = this.ghosts.find((x) => !x.on) ?? this.ghosts[0];
    g.on = true;
    g.t = 0;
    g.life = life;
    g.kind = kind;
    g.g.position.set(pos.x, pos.y, pos.z);
    g.g.rotation.y = yaw ?? 0;
    g.g.visible = true;
    this.stats.ghosts++;
  }

  _iai(targets) {
    this._ensure();
    this._slashT = 0;
    this._whiteT = 0;
    const eye = this.ctx.peek('player')?.eyePosition;
    const cam = this.ctx.camera;
    for (const p of targets ?? []) {
      const c = this.crosses.find((x) => !x.on) ?? this.crosses[0];
      c.on = true;
      c.t = 0;
      c.g.position.copy(p);
      if (cam) c.g.quaternion.copy(cam.quaternion);
      c.g.scale.setScalar(0.2);
      c.g.visible = true;
      this.stats.crosses++;
      // the draw passes through each of them: a long cut from me to the mark, then one across it
      if (eye) this.slashes.spawn(_a.copy(eye).addScaledVector(_up, -0.4), _b.copy(p), 0.02, 0.07);
      if (cam) {
        _x.set(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar(1.3);
        _x.y += 0.5;
        this.slashes.spawn(_a.copy(p).sub(_x), _b.copy(p).add(_x), 0.06, 0.09);
      }
    }
    this.ctx.peek('player')?.addTrauma?.(0.3);
  }

  _burst(pos, dmg) {
    if (!pos) return;
    this.stats.bursts++;
    const st = this.fx?.storm;
    const big = (dmg ?? 100) >= 100;
    // torn apart: a storm of cuts through the body, then two huge ones across it
    const n = big ? 22 : 12;
    for (let i = 0; i < n; i++) {
      _c.set(pos.x + (this._rand() - 0.5) * 1.1, pos.y - 0.4 + this._rand() * 1.3, pos.z + (this._rand() - 0.5) * 1.1);
      this._randDir(_x).multiplyScalar(0.7 + this._rand() * 1.1);
      this.slashes.spawn(_a.copy(_c).sub(_x), _b.copy(_c).add(_x), (i / n) * 0.22 + this._rand() * 0.05, 0.03 + this._rand() * 0.03);
    }
    const cam = this.ctx.camera;
    if (cam) {
      _x.set(1, 0, 0).applyQuaternion(cam.quaternion);
      _y.set(0, 1, 0).applyQuaternion(cam.quaternion);
      for (const [sx, sy, d] of [[1, 0.8, 0.26], [1, -0.7, 0.32]]) {
        _z.copy(_x).multiplyScalar(sx * 1.9).addScaledVector(_y, sy * 1.9);
        this.slashes.spawn(_a.copy(pos).sub(_z), _b.copy(pos).add(_z), d, big ? 0.11 : 0.08);
      }
    }
    st?._sparks?.(pos.clone(), big ? HOT : RED, big ? 10 : 6, 0.8);
  }

  _sheathe() {
    for (const c of this.crosses) {
      c.on = false;
      c.g.visible = false;
    }
    this.ctx.peek('player')?.addTrauma?.(0.4);
  }

  /** someone else's wave, KAGETSUKI or step: along their aim */
  _remote(e) {
    const av = e.avatar;
    const s = e.remote?._s;
    if (!av?.position) return;
    const p = av.position;
    if (e.id === 'kdash') return this._ghost(p, s?.yaw ?? 0, 0.5, 1);
    if (e.id !== 'wave' && e.id !== 'kagetsuki') return;
    const yaw = s?.yaw ?? 0, pitch = s?.pitch ?? 0;
    _b.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const big = e.id === 'kagetsuki';
    this._wave(_c.set(p.x, p.y + 1.3, p.z), _b, { big, range: big ? BLADE.moonRange : BLADE.waveRange, speed: big ? BLADE.moonSpeed : BLADE.waveSpeed, half: big ? BLADE.moonHalf : BLADE.waveHalf, tilt: big ? MOON_TILT : WAVE_TILT, k: 1 });
  }

  /* ------------------------------------------------------------ update */

  update(dt) {
    const wp = this.ctx.peek('weapons');
    const hasBlade = wp?.activeId === 'blade';
    if (!this._built && !hasBlade) return;
    this._ensure();
    this._t += dt;
    this._pendingDt += dt;
    // the blade's own frame: sampled as it is drawn (after every system has
    // moved the hands), so the trail and the aura never lag the blade
    const body = hasBlade && !wp.holstered ? wp._bladeBody?.() : null;
    if (body && body !== this._hooked) {
      this._hooked = body;
      body.onBeforeRender = this._hook;
    }
    if (!body) {
      this._haveLast = false;
      this._inStroke = false;
      this._pendingDt = 0;
      this._writeTrail();
    }
    this.trail.visible = !!body;
    this._stepAura(dt, body);
    this._stepSparks(dt);
    this._stepMarks();
    const cam = this.ctx.camera;
    if (cam) this.slashes.update(dt, cam.position);
    // the storm of cuts lands in pulses
    if (this._galeT != null) {
      const t0 = this._galeT;
      this._galeT += dt;
      for (const at of [0.16, 0.28, 0.42]) if (t0 < at && this._galeT >= at) this.ctx.peek('player')?.addTrauma?.(0.07);
      if (this._galeT > 0.6) this._galeT = null;
    }
    const d = this.dom;
    if (d) {
      // the draw: the world drains to black and red, three cuts across the screen,
      if (this._slashT < 1.4) {
        this._slashT += dt;
        const T = this._slashT;
        // five blades across the screen in a blink: each draws from one side,
        // flares white, thins away and leaves a dark red rift that closes slower
        const SL = [[-6, 0, 50], [31, 0.05, 40], [-37, 0.1, 58], [12, 0.15, 33], [-64, 0.2, 52]];
        for (let i = 0; i < SL.length; i++) {
          const [rot, at, top] = SL[i];
          const k = T - at;
          const el = d.slashes[i];
          if (k < 0 || k > 0.75) {
            if (el.style.opacity !== '0') el.style.opacity = '0';
            continue;
          }
          if (k - dt < 0 && k >= 0) this.ctx.peek('player')?.addTrauma?.(0.12);
          el.style.top = top + '%';
          el.style.opacity = '1';
          const draw = Math.min(1, k / 0.03);
          el.style.transform = `rotate(${rot}deg) scaleX(${draw.toFixed(3)})`;
          const c = el.firstChild.nextSibling, r = el.firstChild;
          const flare = k < 0.04 ? 1 : Math.max(0, 1 - (k - 0.04) / 0.22);
          c.style.opacity = flare.toFixed(3);
          c.style.transform = `scaleY(${(0.25 + 1.1 * flare).toFixed(3)})`;
          r.style.opacity = String(k < 0.04 ? 0 : k < 0.45 ? 1 : Math.max(0, 1 - (k - 0.45) / 0.3));
          r.style.transform = `scaleY(${(1 + Math.min(1, k * 4)).toFixed(3)})`;
        }
        const drain = T < 0.5 ? 1 : Math.max(0, 1 - (T - 0.5) / 0.35);
        const cv = this._canvas ??= this.ctx.peek('render')?.renderer?.domElement ?? document.querySelector('canvas');
        if (cv) cv.style.filter = drain > 0.01 ? `grayscale(${drain.toFixed(2)}) contrast(${(1 + 0.5 * drain).toFixed(2)}) brightness(${(1 - 0.25 * drain).toFixed(2)})` : '';
        d.ink.style.opacity = String(drain);
        if (this._slashT >= 1.4 && cv) cv.style.filter = '';
      }
      if (this._whiteT < 0.25) {
        this._whiteT += dt;
        d.white.style.opacity = String(Math.max(0, 0.55 * (1 - this._whiteT / 0.12)));
      } else if (d.white.style.opacity !== '0') d.white.style.opacity = '0';
    }
    const physics = this.ctx.peek('physics');
    for (const w of this.waves) {
      if (!w.on) continue;
      w.t += dt;
      const step = Math.min(w.left, w.speed * dt);
      w.pos.addScaledVector(w.dir, step);
      w.left -= step;
      if (w.left <= 0 && w.endT < 0) w.endT = w.t;
      const fade = w.endT >= 0 ? Math.max(0, 1 - (w.t - w.endT) / 0.2) : Math.min(1, w.t / 0.04);
      if (fade <= 0) {
        w.on = false;
        w.g.visible = false;
        w.wake.visible = false;
        continue;
      }
      // basis: z = travel, x = across (turned about the travel by the cut's tilt)
      _z.copy(w.dir);
      _x.crossVectors(_up, _z);
      if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0);
      _x.normalize();
      _y.crossVectors(_z, _x);
      const ct = Math.cos(w.tilt), st = Math.sin(w.tilt);
      _a.copy(_x).multiplyScalar(ct).addScaledVector(_y, st);
      _b.copy(_y).multiplyScalar(ct).addScaledVector(_x, -st);
      // it leaves the blade small and opens out as it flies; on a wall it bursts wider as it dies
      const lk = Math.min(1, w.t / 0.14);
      let grow = (0.25 + 0.75 * (1 - Math.pow(1 - lk, 3))) * (1 + Math.min(0.25, w.t * 0.35));
      if (w.endT >= 0) grow *= 1 + (w.t - w.endT) * 2.2;
      _a.multiplyScalar(w.w * grow);
      _b.multiplyScalar(w.h * grow);
      _c.copy(_z).multiplyScalar(w.w * (w.big ? 0.5 : 0.55) * grow);
      _m.makeBasis(_a, _b, _c);
      // centred on its flight line (the leading edge rides above it, the horns below)
      _m.setPosition(_y.copy(w.pos).addScaledVector(_b, 0.34));
      w.g.matrix.copy(_m);
      w.g.matrixWorldNeedsUpdate = true;
      // the wake: swept back along the path it flew (never behind where it left the blade)
      const flown = w.pos.distanceTo(w.from);
      const tail = Math.max(0.05, Math.min(flown, w.big ? 9 : 5));
      _c.copy(_z).multiplyScalar(tail);
      w.wake.matrix.makeBasis(_a, _b, _c);
      w.wake.matrix.setPosition(_y.copy(w.pos).addScaledVector(_b, 0.34).addScaledVector(_z, -w.w * 0.25 * grow));
      w.wake.matrixWorldNeedsUpdate = true;
      for (const mesh of [w.core, w.fire, w.wake]) {
        mesh.material.uniforms.uOp.value = fade;
        mesh.material.uniforms.uT.value = w.t;
      }
    }
    for (const l of this.lines) {
      if (!l.on) continue;
      l.t += dt;
      const m = l.mesh;
      if (l.t < l.delay) {
        m.material.color.setHex(RED);
        m.material.opacity = 0.6 + 0.4 * Math.sin(l.t * 70);
        continue;
      }
      if (!l.burst) {
        l.burst = true;
        this.ctx.peek('player')?.addTrauma?.(0.12);
      }
      const k = (l.t - l.delay) / 0.22;
      m.material.color.setHex(HOT);
      m.material.opacity = Math.max(0, 1 - k);
      m.scale.x = m.scale.z = 0.03 + k * 0.3;
      if (k >= 1) {
        l.on = false;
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
      // the decoy holds solid, then fades fast; trail ghosts fade straight away
      const a = g.kind === 2 ? (k < 0.75 ? 1 : (1 - k) / 0.25) : 1 - k;
      // never from inside it (the decoy is left where I stood)
      const cp = this.ctx.camera?.position;
      g.g.visible = !cp || Math.hypot(cp.x - g.g.position.x, cp.z - g.g.position.z) > 0.9;
      g.dark.opacity = (g.kind === 2 ? 0.7 : 0.5) * a;
      g.rim.opacity = (g.kind === 2 ? 0.6 + 0.3 * Math.sin(g.t * 30) : 0.4) * a;
    }
    for (const c of this.crosses) {
      if (!c.on) continue;
      c.t += dt;
      c.g.scale.setScalar(Math.min(1, 0.2 + c.t * 10));
      c.mat.opacity = 0.75 + 0.25 * Math.sin(c.t * 40);
      if (c.t > 2) {
        c.on = false;
        c.g.visible = false;
      }
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    if (this._canvas) this._canvas.style.filter = '';
    this.dom?.root?.remove();
  }
}
