import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRifle } from '../src/weapons/models/rifle.js';
import { buildSmg } from '../src/weapons/models/smg.js';
import { buildPistol } from '../src/weapons/models/pistol.js';
import { lowpoly } from '../src/weapons/models/lowpoly.js';

const stats = (map) => {
  const b = new THREE.Box3(); let tris = 0; const keys = [];
  for (const [k, g] of map) { keys.push(k); g.computeBoundingBox(); b.union(g.boundingBox); tris += (g.index ? g.index.count : g.attributes.position.count) / 3; }
  return { b, tris, keys };
};

for (const [id, build] of [['rifle', buildRifle], ['smg', buildSmg], ['pistol', buildPistol]]) {
  test(`${id}: low-poly keeps the rig contract (nodes + moving parts)`, () => {
    const ref = build();
    const lp = lowpoly(id);
    assert.equal(lp.id, id);
    assert.deepEqual(Object.keys(lp.moving).sort(), Object.keys(ref.moving).sort());
    assert.deepEqual(JSON.stringify(lp.nodes), JSON.stringify(ref.nodes));
  });

  test(`${id}: low-poly body is cheap, uses lp_ materials, and spans the same length`, () => {
    const ref = stats(build().body.build());
    const lp = lowpoly(id);
    const s = stats(lp.body.build());
    // the Blender-sculpted guns (models/sculpted.js) carry chamfers: a bigger, still tablet-sized budget
    assert.ok(s.tris < (lp.sculpted ? 6000 : 3000), `${s.tris} tris`);
    assert.ok(s.tris > 300, `${s.tris} tris: too crude to read as a gun`);
    for (const k of s.keys) assert.ok(k.startsWith('lp_') || k === 'glass', k);
    assert.ok(Math.abs(s.b.min.z - ref.b.min.z) < 0.012, `muzzle ${s.b.min.z} vs ${ref.b.min.z}`);
    assert.ok(Math.abs(s.b.max.z - ref.b.max.z) < 0.03, `rear ${s.b.max.z} vs ${ref.b.max.z}`);
  });

  test(`${id}: low-poly moving parts fit inside their detailed bounds (+5 mm)`, () => {
    const ref = build();
    const lp = lowpoly(id);
    for (const k of Object.keys(ref.moving)) {
      const rb = stats(ref.moving[k].build()).b.expandByScalar(0.005);
      const lb = stats(lp.moving[k].build()).b;
      assert.ok(rb.containsBox(lb), `${k} out of bounds`);
    }
  });
}

// ADS looks down the sight axis: nothing on the gun may block it.
const sightClear = (id) => {
  const m = lowpoly(id);
  const meshes = [];
  const add = (asm, offset) => {
    for (const [k, g] of asm.build()) {
      if (k === 'lp_reticle') continue; // the reticle dot is meant to be seen
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      if (offset) mesh.position.fromArray(offset);
      mesh.updateMatrixWorld();
      meshes.push(mesh);
    }
  };
  add(m.body);
  if (m.moving.slide) add(m.moving.slide, m.nodes.slideRest.pos);
  const [sx, sy, sz] = m.nodes.sight;
  // A small bundle of rays (within 6 mm of the axis) from 20 cm behind the
  // sight point, straight down -Z for 50 cm. Exactly on-axis rays can slip
  // through the degenerate centre vertex of a lathe cap, so offset them.
  const hits = [];
  for (const [dx, dy] of [[0.002, 0.001], [-0.004, 0.003], [0.003, -0.004], [-0.001, -0.002], [0.005, 0.002]]) {
    const rc = new THREE.Raycaster(new THREE.Vector3(sx + dx, sy + dy, sz + 0.2), new THREE.Vector3(0, 0, -1), 0, 0.5);
    hits.push(...rc.intersectObjects(meshes, false));
  }
  return hits;
};

for (const id of ['rifle', 'smg', 'pistol']) {
  test(`${id}: the sight picture is not blocked (hollow optic)`, () => {
    const hits = sightClear(id);
    assert.equal(hits.length, 0, hits.map((h) => `${h.object.geometry.uuid.slice(0, 4)} @ z=${h.point.z.toFixed(3)}`).join(', '));
  });

  test(`${id}: has a reticle dot on the sight axis`, () => {
    const m = lowpoly(id);
    const part = m.moving.slide ?? m.body;
    assert.ok(part.build().has('lp_reticle'));
  });
}

for (const id of ['shotgun', 'sniper', 'lmg', 'kick', 'rail', 'beam']) {
  test(`${id}: rides the rifle rig with its own muzzle`, () => {
    const ref = buildRifle();
    const lp = lowpoly(id);
    assert.equal(lp.id, id);
    // the sniper adds its own bolt handle, the shotgun its pump forend (worked after every shot)
    const extra = id === 'sniper' ? ['boltHandle'] : id === 'shotgun' ? ['pump'] : [];
    assert.deepEqual(Object.keys(lp.moving).sort(), [...Object.keys(ref.moving), ...extra].sort());
    if (id === 'sniper') assert.ok(lp.nodes.boltHandlePivot, 'bolt handle pivot');
    if (id === 'shotgun') assert.ok(lp.nodes.pumpRest && lp.looseRound, 'pump rest node, shells loaded by hand');
    assert.deepEqual(lp.nodes.sight, ref.nodes.sight);
    assert.deepEqual(lp.nodes.gripR, ref.nodes.gripR);
    const s = stats(lp.body.build());
    assert.ok(s.tris > 300 && s.tris < (lp.sculpted ? 6000 : 3500), `${s.tris} tris`);
    for (const k of s.keys) assert.ok(k.startsWith('lp_'), k);
    assert.ok(Math.abs(s.b.min.z - lp.nodes.muzzle[2]) < 0.012, `muzzle node ${lp.nodes.muzzle[2]} vs body ${s.b.min.z}`);
  });
}

test('sculpted guns: every part has the shading attributes, and code-built extras are unshaded', async () => {
  const { hasSculpted } = await import('../src/weapons/models/sculpted.js');
  for (const id of ['rifle', 'smg', 'pistol', 'shotgun', 'sniper', 'lmg', 'kick', 'rail', 'beam', 'hook']) {
    assert.ok(hasSculpted(id), id);
    const lp = lowpoly(id);
    assert.ok(lp.sculpted, id);
    for (const asm of [lp.body, ...Object.values(lp.moving)]) {
      for (const [k, g] of asm.build()) {
        for (const a of ['position', 'normal', 'uv', 'shadeUv', 'edge']) assert.ok(g.getAttribute(a), `${id} ${asm.name} ${k} ${a}`);
        const su = g.getAttribute('shadeUv').array;
        if (k === 'lp_reticle') assert.equal(su[0], -1, 'the reticle stays unshaded');
        else assert.ok(su.every((v) => v >= 0 && v <= 1), `${id} ${asm.name} ${k}: shade uv in the atlas`);
      }
    }
  }
});

for (const gun of ['rifle', 'shotgun', 'sniper']) {
  test(`a skin with its own model (GILDED EDGE ${gun}) keeps the ${gun} rig and stays within budget`, async () => {
    const { modelOf, skinsFor } = await import('../src/weapons/skins.js');
    const skin = skinsFor(gun, true).find((s) => s.model);
    assert.ok(skin, `a ${gun} skin with a model`);
    // the skin's model is its own download: the standard one until it has arrived
    assert.equal(modelOf(gun, skin.id), gun);
    const { loadSkinPack, skinReady } = await import('../src/weapons/skinpacks.js');
    assert.equal(await loadSkinPack(gun, skin.id), true);
    assert.ok(skinReady(gun, skin.id));
    const key = modelOf(gun, skin.id);
    assert.equal(key, `${gun}@${skin.model}`);
    assert.equal(modelOf(gun, 'default'), gun);
    const ref = lowpoly(gun);
    const lp = lowpoly(gun, key);
    assert.equal(lp.modelKey, key);
    // same rig; a model drawn to its own proportions may move nodes the rig already has (muzzle, pump...)
    const { sculptedNodes } = await import('../src/weapons/models/sculpted.js');
    const moved = sculptedNodes(key) ?? {};
    for (const k of Object.keys(moved)) assert.ok(k in ref.nodes, `${key} moves ${k}, a node the ${gun} rig has`);
    assert.deepEqual(Object.keys(lp.nodes).sort(), Object.keys(ref.nodes).sort(), 'same rig nodes');
    for (const k of Object.keys(ref.nodes)) assert.deepEqual(lp.nodes[k], moved[k] ?? ref.nodes[k], `node ${k}`);
    assert.deepEqual(Object.keys(lp.moving).sort(), Object.keys(ref.moving).sort());
    let tris = 0;
    const keys = new Set();
    for (const asm of [lp.body, ...Object.values(lp.moving)]) {
      const s = stats(asm.build());
      tris += s.tris;
      s.keys.forEach((k) => keys.add(k));
    }
    assert.ok(tris < 9000, `${tris} tris`); // one gun in first person; premium skins may spend more
    assert.ok(keys.has('lp_glow') && keys.has(`lp_accent_${gun}`) && !keys.has('lp_reticle'), [...keys].join()); // the skin styles the viewmodel's reticle
    if (gun === 'sniper') return; // its ADS is the full-screen scope
    // nothing ahead of the optic rises into the ADS window (y > 0.105 forward of the tube and its rail)
    const body = lp.body.build();
    for (const [k, g] of body) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (p.getZ(i) < -0.085) assert.ok(p.getY(i) < 0.105, `${k} vertex at z ${p.getZ(i).toFixed(3)} y ${p.getY(i).toFixed(3)}`);
      }
    }
  });
}
