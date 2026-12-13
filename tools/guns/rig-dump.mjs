// Dump each low-poly gun's rig (nodes, moving-part bounds, body bounds) for the Blender gun script.
//   node tools/guns/rig-dump.mjs > tools/guns/rig.json
import * as THREE from 'three';
globalThis.__noSculpt = true; // the rig of the code-built models, not of the sculpted ones
const { lowpoly } = await import('../../src/weapons/models/lowpoly.js');

const bounds = (asm) => {
  const b = new THREE.Box3();
  for (const [k, g] of asm.build()) { g.computeBoundingBox(); b.union(g.boundingBox); }
  return { min: b.min.toArray().map((v) => +v.toFixed(4)), max: b.max.toArray().map((v) => +v.toFixed(4)) };
};
const out = {};
for (const id of ['rifle', 'smg', 'pistol', 'shotgun', 'sniper', 'lmg', 'kick', 'rail', 'beam', 'star', 'hook', 'twin', 'fist', 'bow', 'rocket']) {
  const m = lowpoly(id);
  const moving = {};
  for (const [k, a] of Object.entries(m.moving)) moving[k] = { ...bounds(a), slots: [...a.build().keys()] };
  out[id] = { nodes: m.nodes, body: bounds(m.body), moving };
}
console.log(JSON.stringify(out, null, 1));
