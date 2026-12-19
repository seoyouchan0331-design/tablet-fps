/**
 * Selective glow for the lite (tablet) renderer: bloom on the effects only.
 *
 * Meshes that should glow live on layer GLOW_LAYER only (markGlow). Both
 * cameras see that layer, so they draw normally. After the frame, when any
 * glow mesh is visible:
 *   1. a quarter-res target gets the world as black (depth only, so a glow
 *      behind a wall stays hidden) and then the glow meshes on top;
 *   2. the viewmodel's glow meshes (no occlusion) are added;
 *   3. three Kawase blur passes ping-pong at quarter res;
 *   4. the result is added onto the canvas.
 * Nothing runs on frames with no glow mesh in view, so it costs nothing at rest.
 */
import * as THREE from 'three';

export const GLOW_LAYER = 3;
const glowing = new Set();

/** Put `obj` (and its meshes) on the glow layer. Returns obj. */
export function markGlow(obj) {
  obj.traverse((o) => {
    if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
      o.layers.set(GLOW_LAYER);
      glowing.add(o);
    }
  });
  return obj;
}

export function unmarkGlow(obj) {
  obj.traverse((o) => glowing.delete(o));
}

function shown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return !!o.parent;
}

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const KAWASE = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uOff; varying vec2 vUv;
void main() {
  vec2 o = uTexel * (uOff + 0.5);
  vec3 c = texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;
const ADD = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tSharp; uniform float uStrength; varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uStrength + texture2D(tSharp, vUv).rgb * 0.35, 1.0); }`;

export class Glow {
  constructor(renderer) {
    this.renderer = renderer;
    this.strength = 1.6;
    const opt = { type: THREE.UnsignedByteType, depthBuffer: true, samples: 0, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtA = new THREE.WebGLRenderTarget(4, 4, opt);
    this.rtB = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false });
    this.rtC = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false });
    this.black = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.blur = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: KAWASE, depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uOff: { value: 0 } },
    });
    this.add = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: ADD, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { tSrc: { value: null }, tSharp: { value: null }, uStrength: { value: 1 } },
    });
    this.quad = new THREE.Mesh(geo, this.blur);
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene();
    this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._w = 0;
  }

  setSize(w, h) {
    const qw = Math.max(1, Math.floor(w / 4));
    const qh = Math.max(1, Math.floor(h / 4));
    if (qw === this._w && qh === this._h) return;
    this._w = qw;
    this._h = qh;
    this.rtA.setSize(qw, qh);
    this.rtB.setSize(qw, qh);
    this.rtC.setSize(qw, qh);
  }

  /** any glow mesh in the world / in the viewmodel shown right now? */
  _active(scene, view) {
    let w = false;
    let v = false;
    for (const o of glowing) {
      if (!o.parent) { glowing.delete(o); continue; }
      if (!shown(o)) continue;
      let root = o;
      while (root.parent) root = root.parent;
      if (root === view) v = true;
      else if (root === scene) w = true;
      if (w && v) break;
    }
    return { w, v };
  }

  render(scene, camera, view, viewCamera) {
    const { w, v } = this._active(scene, view);
    if (!w && !v) return false;
    const r = this.renderer;
    const tm = r.toneMapping;
    const bg = scene.background;
    const vbg = view.background;
    const camMask = camera.layers.mask;
    const vMask = viewCamera.layers.mask;
    r.toneMapping = THREE.NoToneMapping;
    scene.background = null;
    view.background = null;
    r.setRenderTarget(this.rtA);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    if (w) {
      // the world as black depth, then the glow meshes tested against it
      camera.layers.set(0);
      scene.overrideMaterial = this.black;
      r.render(scene, camera);
      scene.overrideMaterial = null;
      camera.layers.set(GLOW_LAYER);
      r.render(scene, camera);
    }
    if (v) {
      r.clearDepth();
      viewCamera.layers.set(GLOW_LAYER);
      r.render(view, viewCamera);
    }
    camera.layers.mask = camMask;
    viewCamera.layers.mask = vMask;
    scene.background = bg;
    view.background = vbg;

    // blur: A -> B -> C -> B
    const bl = this.blur.uniforms;
    bl.uTexel.value.set(1 / this._w, 1 / this._h);
    this.quad.material = this.blur;
    let src = this.rtA;
    const outs = [this.rtB, this.rtC, this.rtB];
    const offs = [0.5, 1.5, 2.5];
    for (let i = 0; i < 3; i++) {
      bl.tSrc.value = src.texture;
      bl.uOff.value = offs[i];
      r.setRenderTarget(outs[i]);
      r.render(this.qScene, this.qCam);
      src = outs[i];
    }
    // add onto the canvas: wide blur + a little of the sharp core (a halo hugging the shape)
    r.setRenderTarget(null);
    this.quad.material = this.add;
    this.add.uniforms.tSrc.value = src.texture;
    this.add.uniforms.tSharp.value = this.rtA.texture;
    this.add.uniforms.uStrength.value = this.strength;
    r.render(this.qScene, this.qCam);
    r.toneMapping = tm;
    return true;
  }

  dispose() {
    this.rtA.dispose(); this.rtB.dispose(); this.rtC.dispose();
    this.blur.dispose(); this.add.dispose(); this.black.dispose();
  }
}
