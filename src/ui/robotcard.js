/**
 * The main menu's player card: the game's own robot, turning slowly on a
 * glowing pedestal, drawn by a small renderer of its own into the card's
 * canvas. It only draws while the card is on screen.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Avatar, loadCharacterModel } from '../opponent/avatar.js';

// the card's robot is never hit: its colliders take any call and do nothing
const NOOP = new Proxy(() => {}, { get: () => NOOP, apply: () => undefined });
const NO_PHYSICS = { LAYER: {}, addCollider: () => NOOP, removeCollider: () => {} };

export class RobotCard {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mm-robot';
    this.on = false;
    this._yaw = -0.5;
    this._raf = 0;
    this._last = 0;
  }

  async _build() {
    if (this._ready || this._building) return;
    this._building = true;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(30, 0.8, 0.1, 20);
      this.camera.position.set(0, 1.1, 3.9);
      this.camera.lookAt(0, 0.8, 0);
      this.scene.add(new THREE.HemisphereLight(0xdff6ff, 0x30404c, 2.2));
      const key = new THREE.DirectionalLight(0xffffff, 2.4);
      key.position.set(2, 4, 3);
      this.scene.add(key);
      const rim = new THREE.DirectionalLight(0x3df2ff, 2.0);
      rim.position.set(-3, 2, -2);
      this.scene.add(rim);
      // the pedestal: a dark disc with a glowing ring
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 0.16, 40), new THREE.MeshStandardMaterial({ color: 0x1b2630, roughness: 0.6, metalness: 0.3 }));
      disc.position.y = -0.08;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0x3df2ff }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.005;
      this.scene.add(disc, ring);
      const model = await loadCharacterModel();
      this.avatar = new Avatar(this.scene, NO_PHYSICS, { model, clone: cloneSkinned, lite: true, accent: 0x2fd8ff, name: 'menu-robot' }); // a teammate's band
      this.avatar.setWeapon('knife');
      this._ready = true;
      this._resize();
    } catch {
      this.canvas.remove(); // no robot: the card keeps its colour
    } finally {
      this._building = false;
    }
  }

  _resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!this.renderer || !w || !h || (w === this._w && h === this._h)) return;
    this._w = w;
    this._h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.on = true;
    this._build();
    if (this._raf) return;
    const loop = (t) => {
      this._raf = this.on ? requestAnimationFrame(loop) : 0;
      if (!this._ready || !this.canvas.isConnected) return;
      const dt = Math.min(0.05, this._last ? (t - this._last) / 1000 : 0);
      this._last = t;
      this._resize();
      this._yaw += dt * 0.45;
      this.avatar.setPose(0, 0, 0, this._yaw);
      this.avatar.tick(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    this.on = false;
    this._last = 0;
  }
}
