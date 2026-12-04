// The butterfly knife's hand poses (src/weapons/butterfly-pose.js) as positions and
// quaternions, for tools/blender/butterfly_anim.py.
//   node tools/butterfly-poses.mjs > /tmp/poses.json
import * as THREE from 'three';
import { POSE as BUTTERFLY_POSE } from '../src/weapons/butterfly-pose.js';
const out = {};
const e = new THREE.Euler(), q = new THREE.Quaternion();
for (const [name, [p, r]] of Object.entries(BUTTERFLY_POSE)) {
  q.setFromEuler(e.set(r[1], r[0], r[2], 'YXZ'));
  out[name] = { p, q: [q.x, q.y, q.z, q.w] };
}
console.log(JSON.stringify(out));
