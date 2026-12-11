/**
 * Gun pictures for the inventory: each gun (or knife) wearing a skin, drawn
 * side-on by one small renderer of its own into an image URL.
 *
 *   gunThumb('rifle', 'default')  -> Promise<string>  (a data: URL, cached)
 *
 * The renderer is made for a batch and let go right after (a tablet keeps only a
 * few WebGL contexts): pictures asked for together are drawn together.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildGun, skinGun } from '../opponent/gun.js';
import { buildKnife, loadKnife } from '../weapons/knife.js';
import { loadSkinPack } from '../weapons/skinpacks.js';

const W = 480;
const H = 200;
const cache = new Map(); // `${gun}:${skin}` -> data URL
let queue = []; // [{ gun, skin, resolve }]
let timer = 0;

export function gunThumb(gun, skin) {
  const key = `${gun}:${skin}`;
  const got = cache.get(key);
  if (got) return Promise.resolve(got);
  // a skin with its own model: draw it once that model is here (skinpacks.js)
  const pack = gun === 'knife' ? loadKnife(skin) : loadSkinPack(gun, skin);
  return pack.then(() => new Promise((resolve) => {
    queue.push({ gun, skin, key, resolve });
    if (!timer) timer = setTimeout(drawQueue, 0);
  }));
}

function drawQueue() {
  timer = 0;
  const jobs = queue;
  queue = [];
  let r = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.25;
    const scene = new THREE.Scene();
    // reflections for metal skins (mirror gold reads black without something to reflect)
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.8;
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight(0xe8f4ff, 0x2a3440, 2.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(-2, 3, 2);
    const rim = new THREE.DirectionalLight(0x9fe8ff, 1.6);
    rim.position.set(2, 1, -3);
    scene.add(key, rim);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
    for (const j of jobs) {
      if (cache.has(j.key)) { j.resolve(cache.get(j.key)); continue; }
      const obj = build(j.gun, j.skin);
      scene.add(obj);
      frame(obj, cam);
      r.render(scene, cam);
      const url = canvas.toDataURL('image/png');
      cache.set(j.key, url);
      scene.remove(obj);
      j.resolve(url);
    }
  } catch {
    for (const j of jobs) j.resolve(cache.get(j.key) ?? '');
  } finally {
    if (r) {
      r.dispose();
      r.forceContextLoss?.();
    }
  }
}

/** The gun side-on, muzzle to the left, turned a little toward the camera. */
function build(gun, skin) {
  const holder = new THREE.Group();
  let g;
  if (gun === 'knife') {
    g = buildKnife({ skin }); // blade along -Z like a gun's barrel
  } else {
    g = buildGun(gun);
    skinGun(g, gun, skin);
  }
  holder.add(g);
  holder.rotation.y = Math.PI / 2 - 0.14; // -Z (the muzzle) to screen left, a quarter view
  holder.rotation.x = 0.08;
  holder.updateMatrixWorld(true);
  return holder;
}

const _box = new THREE.Box3();
const _c = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Fit the orthographic camera to the object with a margin, keeping the picture's shape. */
function frame(obj, cam) {
  _box.setFromObject(obj);
  _box.getCenter(_c);
  _box.getSize(_s);
  const aspect = W / H;
  let hw = _s.x * 0.53;
  let hh = _s.y * 0.56;
  if (hw / hh > aspect) hh = hw / aspect;
  else hw = hh * aspect;
  cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
  cam.position.set(_c.x, _c.y, _c.z + 5);
  cam.lookAt(_c);
  cam.updateProjectionMatrix();
}
