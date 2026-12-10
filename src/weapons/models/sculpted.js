/**
 * Guns sculpted in Blender (tools/blender/guns.py -> guns2json.py -> guns.json).
 *
 * A gun here replaces the code-built low-poly one part for part: same rig, same
 * slot materials (lp_body, lp_accent_<gun>, lp_metal, lp_dark, lp_grip). Each
 * geometry carries:
 *   uv       world-scaled (1 = 10 cm), for tiling skin patterns
 *   shadeUv  its place in the gun's baked ambient-occlusion atlas;
 *            parts built in code get shadeUv = -1, which the shader reads as "no shade"
 *   edge     1 on convex chamfer faces: lifted toward white, the stylized edge highlight
 */
import * as THREE from 'three';
import BASE from './guns.json' with { type: 'json' };

/** The base guns (always here) plus the skin models downloaded so far (weapons/skinpacks.js addModel). */
const GUNS = { ...BASE };
/** Register a skin's own model ({ 'rifle@gilded': {...} }, models/skins/*.json) once it has arrived. */
export function addSculpted(models) {
  Object.assign(GUNS, models);
}

/** How dark full occlusion gets, and how far a convex bevel lightens toward white (skins set their own). */
const AO_FLOOR = 0.4;
const EDGE_LIFT = 0.2;

/** The material's bevel-highlight strength (a uniform, so skins change it without a recompile). */
export function edgeUniform(m) {
  return (m.userData.edgeLift ??= { value: EDGE_LIFT });
}

function bytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}

function decode(m) {
  const p = new Int16Array(bytes(m.p));
  const n = new Int8Array(bytes(m.n));
  const u = new Int16Array(bytes(m.u));
  const s = new Uint16Array(bytes(m.s));
  const pos = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) pos[i] = p[i] / 20000;
  const nrm = new Float32Array(n.length);
  for (let i = 0; i < n.length; i++) nrm[i] = n[i] / 127;
  const uv = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) uv[i] = u[i] / 1000;
  const su = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) su[i] = s[i] / 65535;
  const e = new Uint8Array(bytes(m.e));
  const ed = new Float32Array(e.length);
  for (let i = 0; i < e.length; i++) ed[i] = e[i] / 255;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('shadeUv', new THREE.BufferAttribute(su, 2));
  g.setAttribute('edge', new THREE.BufferAttribute(ed, 1));
  g.setIndex(new THREE.BufferAttribute(m.I === 4 ? new Uint32Array(bytes(m.i)) : new Uint16Array(bytes(m.i)), 1));
  return g;
}

const _decoded = new Map();
function parts(id) {
  if (!_decoded.has(id)) {
    const src = GUNS[id];
    const out = {};
    for (const [part, mats] of Object.entries(src.parts)) {
      out[part] = new Map(Object.entries(mats).map(([k, m]) => [k, decode(m)]));
    }
    _decoded.set(id, out);
  }
  return _decoded.get(id);
}

/** Does this gun have a sculpted model? */
export const hasSculpted = (id) => !!GUNS[id];
/** Rig nodes a skin's model moves to fit its own shape (muzzle, pump, the hand on it), or null. */
export const sculptedNodes = (id) => GUNS[id]?.nodes ?? null;
/** Which parts it has (body, magazine, ...). */
export const sculptedParts = (id) => Object.keys(GUNS[id]?.parts ?? {});

/**
 * An Assembly look-alike for one part: build() hands out fresh copies, so every
 * caller (viewmodel, third person, thumbnails) may dispose what it gets.
 * `extra` adds code-built pieces (the red-dot reticle) under their own keys.
 */
export function sculptedPart(id, part, extra = null) {
  return {
    name: `bl-${id}-${part}`,
    buckets: new Map(),
    build() {
      const map = new Map();
      for (const [k, g] of parts(id)[part]) map.set(k, g.clone());
      if (extra) for (const [k, g] of extra()) map.set(k, withShadeUv(g));
      return map;
    },
  };
}

/** Give a code-built geometry the attributes the sculpted ones have (shadeUv -1 = unshaded). */
export function withShadeUv(g) {
  const n = g.getAttribute('position').count;
  if (!g.getAttribute('shadeUv')) g.setAttribute('shadeUv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(-1), 2));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('edge')) g.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

const _tex = new Map();
/** The gun's baked shading atlas; `ready` flips once the PNG has decoded. */
export function shadeTexture(id) {
  if (!GUNS[id]) return null;
  if (!_tex.has(id)) {
    const tex = new THREE.Texture();
    tex.flipY = false; // glTF uv convention
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 4;
    const ready = { value: 0 };
    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        tex.image = img;
        tex.needsUpdate = true;
        ready.value = 1;
      };
      img.src = GUNS[id].shade;
    }
    _tex.set(id, { tex, ready });
  }
  return _tex.get(id);
}

/**
 * Multiply a slot material's albedo by the gun's baked shading. The material
 * stays a plain MeshStandardMaterial (skins keep painting colour/rough/metal/glow).
 */
export function shadeMaterial(m, id) {
  const s = shadeTexture(id);
  if (!s) return m;
  m.userData.shadeKey = id; // a skin with its own model rebinds its atlas (materials.js paint)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.shadeMap = { value: s.tex };
    sh.uniforms.shadeOn = s.ready;
    sh.uniforms.edgeLift = edgeUniform(m);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 shadeUv;\nattribute float edge;\nvarying vec2 vShadeUv;\nvarying float vEdge;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvShadeUv = shadeUv;\n\tvEdge = edge;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D shadeMap;\nuniform float shadeOn;\nuniform float edgeLift;\nvarying vec2 vShadeUv;\nvarying float vEdge;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
\tif (vShadeUv.x >= 0.0) {
\t\tfloat ao = mix(1.0, texture2D(shadeMap, vShadeUv).r, shadeOn);
\t\tdiffuseColor.rgb = mix(diffuseColor.rgb * mix(${AO_FLOOR.toFixed(2)}, 1.0, ao), vec3(1.0), vEdge * edgeLift);
\t}`
      );
  };
  m.customProgramCacheKey = () => 'gun-shade';
  m.needsUpdate = true;
  return m;
}
