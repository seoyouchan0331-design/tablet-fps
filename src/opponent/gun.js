/**
 * Third-person guns for the duel opponent: the same low-poly models the
 * player holds (weapons/models/lowpoly.js), merged into one mesh per material
 * so each gun is a handful of draw calls. Weapon-local frame: origin at the
 * web of the shooting hand, -Z toward the muzzle (same as the viewmodel).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lowpoly } from '../weapons/models/lowpoly.js';
import { LOWPOLY_PALETTE, paintSlot } from '../weapons/materials.js';
import { slotOf, modelOf } from '../weapons/skins.js';
import { LIMB_ROOT, TIP } from '../weapons/bow.js';
import { shadeMaterial, withShadeUv } from '../weapons/models/sculpted.js';

export const GUN_IDS = ['rifle', 'smg', 'shotgun', 'sniper', 'prey', 'lmg', 'kick', 'rail', 'beam', 'star', 'twin', 'fist', 'bow', 'rocket', 'maul', 'blade', 'pistol', 'hook'];

/** Where the hands go on each gun (weapon-local metres). */
export const HOLD = {
  rifle: { right: [0.0, -0.035, 0.06], left: [0.0, 0.045, -0.24], mag: [0.0, -0.06, -0.06] },
  smg: { right: [0.0, -0.035, 0.05], left: [0.0, 0.0, -0.21], mag: [0.0, -0.06, -0.03] },
  shotgun: { right: [0.0, -0.035, 0.06], left: [0.0, 0.045, -0.27], mag: [0.0, -0.06, -0.06] },
  sniper: { right: [0.0, -0.035, 0.06], left: [0.0, 0.05, -0.3], mag: [0.0, -0.06, -0.06] },
  rail: { right: [0.0, -0.035, 0.06], left: [0.0, 0.045, -0.26], mag: [0.0, -0.06, -0.06] },
  beam: { right: [0.0, -0.035, 0.06], left: [0.0, 0.04, -0.24], mag: [0.0, -0.06, -0.06] },
  star: { right: [0.0, -0.035, 0.06], left: [0.0, 0.04, -0.2], mag: [0.0, -0.06, -0.06] },
  kick: { right: [0.0, -0.035, 0.06], left: [0.0, 0.04, -0.2], mag: [0.0, -0.06, -0.06] },
  lmg: { right: [0.0, -0.035, 0.06], left: [0.0, 0.04, -0.27], mag: [0.03, -0.06, -0.06] },
  rocket: { right: [0.0, -0.035, 0.06], left: [0.0, 0.05, -0.24], mag: [0.0, -0.06, -0.06] },
  bow: { right: [0.0, -0.02, 0.07], left: [-0.01, 0.035, 0.24], mag: [0.0, -0.06, 0.06] },
  pistol: { right: [0.0, -0.04, 0.03], left: [0.0, -0.045, 0.045], mag: [0.0, -0.08, 0.03] },
  hook: { right: [0.0, -0.04, 0.03], left: [0.0, -0.045, 0.045], mag: [0.0, -0.08, 0.03] },
  maul: { right: [0.0, -0.04, 0.03], left: [0.0, -0.045, 0.045], mag: [0.0, -0.08, 0.03] },
  blade: { right: [0.0, -0.04, 0.03], left: [0.0, -0.045, 0.045], mag: [0.0, -0.08, 0.03] },
};

const _mats = new Map();
function mat(key) {
  if (!_mats.has(key)) {
    const p = LOWPOLY_PALETTE[key] ?? LOWPOLY_PALETTE.lp_body;
    const m = new THREE.MeshStandardMaterial({ color: p[0], roughness: p[1], metalness: p[2] });
    m.name = `tp_${key}`;
    _mats.set(key, m);
  }
  return _mats.get(key);
}

const KEEP = ['position', 'normal', 'uv', 'shadeUv', 'edge'];
function place(geoMap, node, out) {
  const m4 = new THREE.Matrix4();
  if (node) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(node.rot ?? [0, 0, 0]));
    m4.compose(new THREE.Vector3().fromArray(node.pos), q, new THREE.Vector3(1, 1, 1));
  }
  for (const [k, g] of geoMap) {
    if (node) g.applyMatrix4(m4);
    // merge needs matching attribute sets: position, normal, uv, shadeUv
    withShadeUv(g);
    for (const a of Object.keys(g.attributes)) if (!KEEP.includes(a)) g.deleteAttribute(a);
    const key = k.startsWith('lp_') ? k : 'lp_dark';
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(g.index ? g.toNonIndexed() : g);
  }
}

/** A gun's slot material wearing a skin: shared by every player wearing it. */
function skinMat(key, gun, skin) {
  const slot = slotOf(key);
  if (!slot) return mat(key);
  const ck = `${gun}:${skin}:${slot}:${modelOf(gun, skin)}`; // its shading atlas follows the model drawn
  if (!_mats.has(ck)) {
    const m = new THREE.MeshStandardMaterial();
    m.name = `tp_${ck}`;
    paintSlot(m, gun, skin, slot);
    shadeMaterial(m, modelOf(gun, skin));
    _mats.set(ck, m);
  }
  return _mats.get(ck);
}

/**
 * Put a skin on a gun buildGun made (its meshes take that skin's materials).
 * A skin with its own model swaps the meshes; the group itself stays (parent, pose).
 */
export function skinGun(g, gun, skin) {
  const key = modelOf(gun, skin);
  if ((g.userData.model ?? gun) !== key) {
    const fresh = buildGun(gun, skin);
    for (const mesh of [...g.children]) {
      if (!mesh.userData.key) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    for (const mesh of [...fresh.children]) g.add(mesh);
    g.userData.model = key;
    g.userData.muzzle = fresh.userData.muzzle;
  }
  for (const mesh of g.children) if (mesh.userData.key) mesh.material = skinMat(mesh.userData.key, gun, skin);
}

/** One gun as a THREE.Group (body + magazine + slide), shadows on. */
export function buildGun(id, skin = 'default') {
  const model = modelOf(id, skin);
  const m = lowpoly(id, model);
  const by = new Map();
  place(m.body.build(), null, by);
  const n = m.nodes;
  if (m.moving.magazine && !m.looseRound) place(m.moving.magazine.build(), n.magSeat, by);
  if (m.moving.pump && n.pumpRest) place(m.moving.pump.build(), n.pumpRest, by);
  if (m.moving.slide) place(m.moving.slide.build(), n.slideRest, by);
  if (m.moving.bolt && n.boltRest) place(m.moving.bolt.build(), n.boltRest, by);
  if (m.moving.warhead) place(m.moving.warhead.build(), { pos: [0, n.muzzle[1], -0.44] }, by);
  if (m.moving.limbTop) {
    // the bow at rest: both limbs on, the string straight between the tips
    place(m.moving.limbTop.build(), { pos: LIMB_ROOT }, by);
    place(m.moving.limbBot.build(), { pos: [LIMB_ROOT[0], -LIMB_ROOT[1], LIMB_ROOT[2]] }, by);
    const str = new THREE.BoxGeometry(0.006, TIP[1] * 2, 0.006);
    str.translate(0, 0, TIP[2]);
    place(new Map([['lp_glow', str]]), null, by);
  }
  const g = new THREE.Group();
  g.name = `tp-${id}`;
  for (const [key, list] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), skinMat(key, id, skin));
    mesh.userData.key = key;
    mesh.castShadow = true;
    g.add(mesh);
    for (const x of list) x.dispose();
  }
  g.userData.muzzle = new THREE.Vector3().fromArray(n.muzzle);
  g.userData.model = model;
  return g;
}
