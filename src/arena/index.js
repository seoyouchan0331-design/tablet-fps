/**
 * ArenaSystem — the 1v1 grey-box arena. Replaces the street WorldSystem and
 * registers under the same id ('world') so player, render, minimap and prewarm
 * keep finding the API they already use:
 *
 *   root, bounds, spawnPoints, spawn(i), groundHeight(x,z), isOpen(x,z), stats,
 *   buildings (empty), levelToWorld / worldToLevel (identity), prewarmMaterials()
 *
 * Look: flat grey boxes, neon edge lines, a faint floor grid for a sense of
 * speed. Everything merges into one mesh + two line batches (3 draw calls).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAPS } from './layout.js';
import { pieceGeometry, edgeGeometries, topAt, insideXZ, loadProps, propsReady } from './shapes.js';

const GREY = 0x8a8f96;
/** Floor is darker than the boxes so the ground plane never washes out to white under the sun. */
const FLOOR = 0x2c3137;
const GRID = new THREE.Color(0.24, 0.95, 1.0).multiplyScalar(0.6);
const GRID_STEP = 2;
const KILL_Y = -10;

export class ArenaSystem {
  static id = 'world';
  static deps = ['physics'];

  async init(ctx) {
    this.ctx = ctx;
    this.buildings = [];
    this.root = new THREE.Group();
    this.root.name = 'arena';
    this.root.userData.staticShadow = true; // the lite renderer bakes its shadow once per map
    this._chunks = [];
    // Materials live for the whole session: swapping maps only swaps geometry,
    // so no shader program is ever compiled after boot.
    // one vertex-coloured material per layer: maps paint their own colours
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0 });
    this.floorMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0 });
    // b.over (windows, frames, signs laid on a wall): the same look, pulled toward the camera
    // in depth so it always wins over the wall behind it. A tablet's depth buffer can't tell
    // apart faces a few cm apart at 20 m; without this they flicker in stripes.
    this.overMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    const lite = !!ctx.config.q?.lite;
    // edge colours come per piece (vertex colours); the full renderer pushes them into HDR
    this.lineMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(lite ? 1 : 3), vertexColors: true, toneMapped: false });
    this.gridMaterial = new THREE.LineBasicMaterial({ color: GRID, toneMapped: false });
    // a soft halo round every neon edge (a wider bar, added): the glow of the art, without a bloom pass
    this.haloMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: lite ? 0.15 : 0.1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    // panel seams drawn on every wall and top (world-space, no UVs): a map turns them on with layout.panels
    this._panels = { value: 0 };
    this._surface = { value: 0 };
    panelShader(this.material, this._panels, this._surface);
    panelShader(this.overMaterial, this._panels, this._surface);
    floorShader(this.floorMaterial, this._surface);
    ctx.scene.add(this.root);
    this.mapId = null;
    this.load('grid');
    const render = ctx.get('render');
    if (render) render.probeDisabled = true;
    render?.patchMaterials?.(this.root);
    this._spawnIndex = 0;
  }

  /** Is map `id` ready to build (its prop meshes downloaded)? */
  ready(id) {
    return propsReady((MAPS[id] ?? MAPS.grid).layout);
  }

  /**
   * Download what map `id` needs before load() (its prop files: only the maps
   * played are ever fetched). Resolves true when ready, false if it failed.
   */
  prepare(id) {
    return loadProps((MAPS[id] ?? MAPS.grid).layout).catch((e) => {
      console.warn(`[arena] map ${id}: props not loaded`, e);
      return false;
    });
  }

  /**
   * Build map `id` (layout.js MAPS), replacing the current one: meshes,
   * physics statics, spawns, bounds. Cheap (a few ms); done between matches.
   * The map must be ready (prepare); when it is not, the current map stays and
   * `id` is built once its files are here.
   * @returns {boolean} whether the map changed
   */
  load(id) {
    const map = MAPS[id] ?? MAPS.grid;
    const key = MAPS[id] ? id : 'grid';
    this._want = key;
    if (key === this.mapId) return false;
    if (!this.ready(key)) {
      console.warn(`[arena] map ${key} loaded before prepare(): building it once its props arrive`);
      this.prepare(key).then((ok) => ok && this._want === key && this.load(key));
      return false;
    }
    const ctx = this.ctx;
    const physics = ctx.get('physics');
    if (this.mesh) {
      physics.removeStatic(this.mesh);
      physics.removeStatic(this.floor);
      if (this.clip) physics.removeStatic(this.clip);
      for (const o of [this.mesh, this.floor, this.edges, this.grid, this.deco, this.over, this.clip, this.halo]) {
        if (!o) continue;
        this.root.remove(o);
        o.geometry.dispose();
      }
      for (const m of this._chunks) {
        this.root.remove(m);
        m.geometry.dispose();
      }
      this._chunks.length = 0;
      this.deco = this.over = this.clip = this.halo = null;
    }
    const layout = map.layout;
    this.layout = layout;
    this.mapId = key;

    // solid pieces collide and draw; deco pieces only draw (railings, shutters,
    // awnings: no snagging, nothing for physics to test); hidden pieces only
    // collide (the smooth ramp under a flight of drawn steps)
    const boxGeos = [];
    const decoGeos = [];
    const overGeos = [];
    const clipGeos = [];
    const edgeGeos = [];
    const floorGeos = []; // usually one slab; a map with a sunken canal has several
    const haloGeos = [];
    // (layout.far: scenery outside the bounds, drawn only: clouds, distant islands)
    for (const b of layout.far ? [...layout.boxes, ...layout.far] : layout.boxes) {
      if (b.floor && !b.hidden) floorGeos.push(pieceGeometry(b, layout.floorColor ?? FLOOR)); // a hidden floor (under a model) only collides
      else if (b.hidden) clipGeos.push(pieceGeometry(b, GREY));
      else (b.over ? overGeos : b.deco ? decoGeos : boxGeos).push(plain(contactShade(pieceGeometry(b, layout.color ?? GREY), b), b));
      if (!b.hidden) edgeGeos.push(...edgeGeometries(b, b.floor ? 0.08 : 0.045, layout.edgeColor));
      if (!b.hidden && !b.prop && !b.floor && layout.halo) haloGeos.push(...edgeGeometries(b, 0.13, layout.edgeColor));
    }
    this._panels.value = layout.panels ? 1 : 0;
    this._surface.value = layout.surface ? 1 : 0;
    this.mesh = new THREE.Mesh(mergeGeometries(boxGeos), this.material);
    this.mesh.name = 'arena-boxes';
    this.mesh.userData.surface = 'concrete';
    // drawn as chunks (below), so what is off screen is culled; this whole one is physics' copy
    this.mesh.visible = false;
    const floorGeo = floorGeos.length > 1 ? mergeGeometries(floorGeos) : floorGeos[0];
    this.floor = new THREE.Mesh(floorGeo, this.floorMaterial);
    this.floor.name = 'arena-floor';
    this.floor.receiveShadow = true;
    this.edges = new THREE.Mesh(edgeGeos.length ? mergeGeometries(edgeGeos) : new THREE.BufferGeometry(), this.lineMaterial); // (a map may draw no edge lines)
    this.edges.name = 'arena-neon';
    this.edges.userData.owNoShadow = true;
    this.grid = new THREE.LineSegments(gridGeometry(layout.size, GRID_STEP, layout.depth ?? layout.size), this.gridMaterial);
    this.grid.visible = layout.grid !== false;
    this.grid.userData.owNoShadow = true;
    this.root.add(this.mesh, this.floor, this.edges, this.grid);
    if (haloGeos.length) {
      this.halo = new THREE.Mesh(mergeGeometries(haloGeos), this.haloMaterial);
      this.halo.name = 'arena-halo';
      this.halo.userData.owNoShadow = true;
      this.halo.renderOrder = 2;
      this.root.add(this.halo);
      for (const g of haloGeos) g.dispose();
    }
    this._setSky(layout);
    // solid and deco pieces share a material: one set of chunks draws both
    this._addChunks(decoGeos.length ? mergeGeometries([this.mesh.geometry, ...decoGeos]) : this.mesh.geometry, this.material, 'arena-boxes', decoGeos.length > 0);
    if (overGeos.length) this._addChunks(mergeGeometries(overGeos), this.overMaterial, 'arena-over', true);
    if (clipGeos.length) {
      this.clip = new THREE.Mesh(mergeGeometries(clipGeos), this.material);
      this.clip.name = 'arena-clip';
      this.clip.visible = false;
      this.root.add(this.clip);
    }
    for (const g of [...decoGeos, ...overGeos, ...clipGeos]) g.dispose();
    for (const g of boxGeos) g.dispose();
    for (const g of edgeGeos) g.dispose();
    this.root.updateMatrixWorld(true);

    physics.addStatic(this.mesh, 'concrete');
    physics.addStatic(this.floor, 'concrete');
    if (this.clip) physics.addStatic(this.clip, 'concrete');
    physics.rebuildStatic();

    const h = layout.size / 2, hz = (layout.depth ?? layout.size) / 2;
    this.bounds = new THREE.Box3(new THREE.Vector3(-h, -1, -hz), new THREE.Vector3(h, 8, hz));
    this.spawnPoints = layout.spawns.map((s, i) => ({
      position: new THREE.Vector3(s.x, s.y, s.z),
      yaw: s.yaw,
      tag: i === 0 ? 'A' : 'B',
    }));
    this.stats = {
      staticTris: (this.mesh.geometry.attributes.position.count + this.floor.geometry.attributes.position.count) / 3,
      instTris: 0,
      instances: 0,
      drawCalls: 3 + this._chunks.length,
    };
    // shadows cover the whole map (and redraw once if the shadow map is frozen)
    const render = ctx.peek?.('render');
    render?.fitShadow?.(Math.max(layout.size, layout.depth ?? layout.size) / 2);
    if (render?.sun) render.sun.shadow.needsUpdate = true;
    // the minimap bakes the level once: ask for a fresh bake
    const mm = ctx.peek?.('ui')?.minimap;
    if (mm) {
      mm.bakeDone = false;
      mm.bakeTries = 0;
    }
    ctx.events?.emit?.('world:map', { id: key });
    console.info(`[arena] map ${key}: ${layout.boxes.length} boxes · ${this.stats.staticTris} tris`);
    return true;
  }

  /**
   * Draw a merged geometry as CHUNK x CHUNK m pieces: the camera culls each one, so a map's
   * far side (and the half behind you) costs nothing. Every triangle goes to the cell of its
   * centre; a piece's bounds come from its own vertices, so culling stays exact.
   */
  _addChunks(geo, material, name, dispose = false) {
    const L = this.layout;
    for (const g of splitCells(geo, CHUNK, L.size / 2 + 2, (L.depth ?? L.size) / 2 + 2)) {
      const m = new THREE.Mesh(g, material);
      m.name = name;
      m.castShadow = m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.root.add(m);
      this._chunks.push(m);
    }
    if (dispose) geo.dispose();
  }

  async prewarmMaterials(ctx = this.ctx) {
    const render = ctx.peek?.('render');
    const renderer = render?.renderer;
    if (!renderer) return { ok: false, reason: 'no renderer' };
    try {
      await renderer.compileAsync(ctx.scene, ctx.camera);
    } catch {
      /* boot proceeds; programs compile on first draw */
    }
    return { ok: true };
  }

  lateUpdate() {
    const player = this.ctx.peek('player');
    const p = player?.position;
    if (p && p.y < KILL_Y) player.respawn(this._spawnIndex);
  }

  spawn(i = 0) {
    const n = this.spawnPoints.length;
    return this.spawnPoints[((i % n) + n) % n];
  }

  /**
   * A map's own sky on the tablet renderer (layout.sky: { top, horizon, below,
   * fog: [near, far] }): a gradient dome and distance haze. Other maps get the
   * renderer's plain sky back.
   */
  _setSky(layout) {
    const scene = this.ctx.scene;
    const lite = !!this.ctx.config.q?.lite;
    if (this.skyDome) {
      scene.remove(this.skyDome);
      this.skyDome.geometry.dispose();
      this.skyDome.material.dispose();
      this.skyDome = null;
    }
    if (this._fogSet) {
      scene.fog = null;
      this._fogSet = false;
    }
    const sky = layout.sky;
    if (!sky || !lite) return;
    const g = new THREE.SphereGeometry(900, 32, 16);
    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const top = new THREE.Color(sky.top), hor = new THREE.Color(sky.horizon), low = new THREE.Color(sky.below), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const v = pos.getY(i) / 900; // -1 .. 1
      if (v >= 0) c.copy(hor).lerp(top, Math.pow(v, 0.6));
      else c.copy(hor).lerp(low, Math.min(1, -v * 3));
      cols.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.skyDome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
    this.skyDome.name = 'arena-sky';
    this.skyDome.renderOrder = -10;
    this.skyDome.frustumCulled = false;
    this.skyDome.userData.owNoShadow = true;
    scene.add(this.skyDome);
    if (sky.fog) {
      scene.fog = new THREE.Fog(new THREE.Color(sky.horizon), sky.fog[0], sky.fog[1]);
      this._fogSet = true;
    }
  }

  /** Top of the highest piece under (x, z) (ramps by their slope), or the floor's own height. */
  groundHeight(x, z) {
    let floor = -Infinity;
    for (const b of this.layout.boxes) if (b.floor) floor = Math.max(floor, topAt(b, x, z));
    let top = Number.isFinite(floor) ? floor : 0;
    for (const b of this.layout.boxes) {
      if (b.wall || b.floor) continue;
      top = Math.max(top, topAt(b, x, z));
    }
    return top;
  }

  isOpen(x, z, margin = 0.4) {
    const h = this.layout.size / 2 - 1 - margin;
    const hz = (this.layout.depth ?? this.layout.size) / 2 - 1 - margin;
    if (Math.abs(x) > h || Math.abs(z) > hz) return false;
    for (const b of this.layout.boxes) {
      if (b.wall || b.floor || b.deco) continue;
      if (insideXZ(b, x, z, margin)) return false;
    }
    return true;
  }

  levelToWorld(x, y, z, out = new THREE.Vector3()) {
    return out.set(x, y, z);
  }

  worldToLevel(x, y, z, out = new THREE.Vector3()) {
    return out.set(x, y, z);
  }

  dispose() {
    this.ctx.scene.remove(this.root);
    this.mesh.geometry.dispose();
    for (const m of this._chunks) m.geometry.dispose();
    this.floor.geometry.dispose();
    this.floorMaterial.dispose();
    this.edges.geometry.dispose();
    this.grid.geometry.dispose();
    this.material.dispose();
    this.overMaterial.dispose();
    this.lineMaterial.dispose();
    this.gridMaterial.dispose();
  }
}

const CHUNK = 32;

/**
 * An indexed geometry cut into one geometry per CELL x CELL m column (by triangle centre);
 * what lies outside the map (|x| > hx or |z| > hz: far hills, clouds) is one piece of its own.
 */
function splitCells(geo, cell, hx, hz) {
  const index = geo.index?.array;
  const pos = geo.attributes.position.array;
  const tris = index ? index.length / 3 : pos.length / 9;
  const vi = (t, k) => (index ? index[t * 3 + k] : t * 3 + k);
  const cells = new Map();
  for (let t = 0; t < tris; t++) {
    const a = vi(t, 0) * 3, b = vi(t, 1) * 3, c = vi(t, 2) * 3;
    const x = (pos[a] + pos[b] + pos[c]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    const key = Math.abs(x) > hx || Math.abs(z) > hz ? -1 : (Math.floor(x / cell) + 512) * 1024 + (Math.floor(z / cell) + 512);
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(t);
  }
  const names = Object.keys(geo.attributes);
  const remap = new Int32Array(geo.attributes.position.count).fill(-1);
  const out = [];
  for (const list of cells.values()) {
    const used = [];
    const idx = new Uint32Array(list.length * 3);
    for (let i = 0; i < list.length; i++) {
      for (let k = 0; k < 3; k++) {
        const v = vi(list[i], k);
        if (remap[v] < 0) {
          remap[v] = used.length;
          used.push(v);
        }
        idx[i * 3 + k] = remap[v];
      }
    }
    const g = new THREE.BufferGeometry();
    for (const n of names) {
      const src = geo.attributes[n], size = src.itemSize, arr = src.array;
      const dst = new arr.constructor(used.length * size);
      for (let j = 0; j < used.length; j++) for (let q = 0; q < size; q++) dst[j * size + q] = arr[used[j] * size + q];
      g.setAttribute(n, new THREE.BufferAttribute(dst, size, src.normalized));
    }
    g.setIndex(new THREE.BufferAttribute(used.length > 65535 ? idx : new Uint16Array(idx), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    out.push(g);
    for (const v of used) remap[v] = -1;
  }
  return out;
}

function gridGeometry(size, step, depth = size) {
  const h = size / 2 - 1, hz = depth / 2 - 1;
  const pts = [];
  for (let v = -h; v <= h + 1e-6; v += step) pts.push(v, 0.01, -hz, v, 0.01, hz);
  for (let v = -hz; v <= hz + 1e-6; v += step) pts.push(-h, 0.01, v, h, 0.01, v);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

/**
 * Contact shading baked into the vertex colours: the foot of every wall is
 * darker than its top (light from the sky, shade where it meets the ground).
 * Cheap stand-in for ambient occlusion; tops and undersides are left alone.
 */
function contactShade(g, b) {
  if (b.prop && !PROP_SHADE) return g;
  const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color;
  if (!pos || !nor || !col) return g;
  const y0 = b.y - b.h / 2, h = Math.max(0.5, b.h);
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.5) continue; // tops and undersides
    const u = Math.min(1, Math.max(0, (pos.getY(i) - y0) / Math.min(h, 3)));
    const k = 0.7 + 0.3 * u;
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  return g;
}
const PROP_SHADE = true;

/**
 * b.plain (cloth, leaves, a clock face...): the surface shader leaves it its
 * flat colour. Flagged in the vertex colour itself (red + 2, which no colour
 * reaches) so the merged mesh needs no extra attribute; the shader takes it off.
 */
function plain(g, b) {
  if (!b.plain) return g;
  const col = g.attributes.color;
  for (let i = 0; i < col.count; i++) col.setX(i, col.getX(i) + 2);
  return g;
}

/** Panel seams on the shared box material: dark joints every 1.6 m across, 1.2 m up, in world space. */
// Painted surfaces (layout.surface): cheap world-space noise, no textures, so
// nothing extra to download and no extra draw calls. The piece's colour says
// what it is: terracotta slopes get barrel tiles, brick walls get courses,
// pale stone gets ashlar blocks, wood gets grain, the rest is plaster with
// mottling, a dark foot and bare-stone patches; the floor gets paving.
const SURF_NOISE = `
  float sfH(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float sfN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(sfH(i), sfH(i + vec3(1,0,0)), f.x), mix(sfH(i + vec3(0,1,0)), sfH(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(sfH(i + vec3(0,0,1)), sfH(i + vec3(1,0,1)), f.x), mix(sfH(i + vec3(0,1,1)), sfH(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float sfF(vec3 p){ return sfN(p) * 0.6 + sfN(p * 2.7) * 0.4; }
  float sfJoint(vec2 f, vec2 w){ return smoothstep(0.0, w.x, f.x) * smoothstep(0.0, w.x, 1.0 - f.x) * smoothstep(0.0, w.y, f.y) * smoothstep(0.0, w.y, 1.0 - f.y); }`;
const SURF_WALLS = `
  if (uSurface > 0.5 && !plainPx) {
    vec3 P = vPanelPos, N = normalize(vPanelN), c = diffuseColor.rgb;
    float lum = dot(c, vec3(0.3, 0.59, 0.11));
    vec2 wall = abs(N.x) > abs(N.z) ? vec2(P.z, P.y) : vec2(P.x, P.y);
    float n = sfF(P * 1.2);
    if (lum < 0.06) {
      // glass, iron: leave them
    } else if (c.g < c.r * 0.3 && N.y > 0.2) {
      vec2 h = normalize(N.xz + 1e-4);
      float across = dot(P.xz, vec2(-h.y, h.x));
      float rib = 0.5 + 0.5 * sin(across * 6.2832 / 0.3);
      float course = fract(P.y / 0.24);
      c *= (0.5 + 0.6 * rib) * mix(0.62, 1.0, smoothstep(0.0, 0.2, course)) * (0.8 + 0.35 * sfN(P * 2.5));
    } else if (c.g < c.r * 0.3) {
      vec2 q = wall / vec2(0.25, 0.085); q.x += 0.5 * mod(floor(q.y), 2.0);
      c *= mix(1.5, 1.0, sfJoint(fract(q), vec2(0.07, 0.13))) * (0.82 + 0.32 * sfH(vec3(floor(q), 1.0)));
    } else if (c.b > c.r * 0.5 && c.g > c.r * 0.75) {
      vec2 q = (abs(N.y) > 0.6 ? P.xz : wall) / vec2(0.62, 0.31); q.x += 0.5 * mod(floor(q.y), 2.0);
      c *= mix(0.62, 1.0, sfJoint(fract(q), vec2(0.04, 0.08))) * (0.84 + 0.26 * sfH(vec3(floor(q), 2.0))) * (0.9 + 0.2 * n);
    } else if (c.r < 0.35 && c.b < c.r * 0.35) {
      c *= 0.72 + 0.4 * sfN(vec3(P.x * 0.7, P.y * 16.0, P.z * 0.7));
    } else if (c.g > c.r) {
      c *= 0.85 + 0.25 * n;
    } else {
      c *= 0.84 + 0.3 * n;
      c *= mix(0.74, 1.0, smoothstep(0.0, 1.1, P.y));
      float bare = smoothstep(0.7, 0.74, sfF(P * 0.6 + 7.0)) * step(abs(N.y), 0.5);
      vec2 q = wall / vec2(0.5, 0.26); q.x += 0.5 * mod(floor(q.y), 2.0);
      vec3 stone = vec3(0.47, 0.40, 0.31) * mix(0.6, 1.0, sfJoint(fract(q), vec2(0.05, 0.09))) * (0.85 + 0.3 * sfH(vec3(floor(q), 4.0)));
      c = mix(c, stone, bare * 0.85);
      if (P.y < 0.6 && abs(N.y) < 0.5) c = mix(c, stone * 0.8, 0.85);
      // hairline cracks where a slow noise crosses its middle, only in some patches
      float crack = 1.0 - smoothstep(0.0, 0.012, abs(sfN(P * vec3(1.7, 0.9, 1.7)) - 0.5));
      c *= 1.0 - 0.45 * crack * smoothstep(0.62, 0.7, sfN(P * 0.33 + 3.0)) * step(abs(N.y), 0.5);
    }
    diffuseColor.rgb = c;
  }`;

function floorShader(material, flag) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uSurface = flag;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFloorPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSurface;\nvarying vec3 vFloorPos;' + SURF_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (uSurface > 0.5) {
        vec2 q = vFloorPos.xz / vec2(0.9, 0.6); q.x += 0.5 * mod(floor(q.y), 2.0);
        float tone = sfH(vec3(floor(q), 3.0));
        diffuseColor.rgb *= (0.8 + 0.3 * tone) * mix(0.55, 1.0, sfJoint(fract(q), vec2(0.06, 0.09))) * (0.88 + 0.24 * sfN(vFloorPos * 1.3));
      }`);
  };
  material.customProgramCacheKey = () => 'arena-floor';
}

function panelShader(material, flag, surface) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uPanels = flag;
    sh.uniforms.uSurface = surface;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPanelPos;\nvarying vec3 vPanelN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPanelPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPanelN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPanels;\nuniform float uSurface;\nvarying vec3 vPanelPos;\nvarying vec3 vPanelN;' + SURF_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
      bool plainPx = diffuseColor.r > 1.5;
      if (plainPx) diffuseColor.r -= 2.0;
      if (uPanels > 0.5) {
        vec3 an = abs(vPanelN);
        vec2 q = an.y > 0.6 ? vPanelPos.xz : (an.x > an.z ? vPanelPos.zy : vPanelPos.xy);
        vec2 cell = an.y > 0.6 ? vec2(1.6, 1.6) : vec2(1.6, 1.2);
        vec2 d = abs(fract(q / cell + 0.5) - 0.5) * cell;
        vec2 w = fwidth(q) * 1.5 + 0.01;
        float seam = 1.0 - min(smoothstep(0.0, w.x, d.x), smoothstep(0.0, w.y, d.y));
        diffuseColor.rgb *= 1.0 - 0.16 * seam;
      }` + SURF_WALLS);
  };
  material.customProgramCacheKey = () => 'arena-panels';
}
