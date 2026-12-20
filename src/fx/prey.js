/**
 * PREYSIGHT's light (the gameplay is weapons/prey.js):
 *
 *   shot      a red bolt that hangs in the air ~0.6 s where the round flew,
 *             thinning out, with embers drifting off it; a red flash at the
 *             crown. The ambush shot out of the cloak is fatter and hotter
 *   cloak     mine: the gun and hands turn to clear shimmer, the screen edge
 *             ripples (colourless). Someone else's: their body is the shimmer
 *             (opponent/avatar.js setCloak); a puff of glints as it starts/ends
 *   pounce    dust thrown off the feet, a landing puff
 *   the hunt  every enemy red through walls (avatar setXray) while I or a
 *             teammate hunts; the screen's edge glows red, a timer counts down.
 *             Hunted by an enemy: a warning
 *   trophy    a headshot kill: a flash and TROPHY +25
 */
import * as THREE from 'three';
import { P } from './atlas.js';
import { resetSpawn } from './particles.js';
import { tickCloak } from '../opponent/avatar.js';

const RED = 0xd4000f;
const CSS = `
.ow-prey { position: fixed; inset: 0; pointer-events: none; z-index: 4; opacity: 0; transition: opacity .25s; }
.ow-prey.on { opacity: 1; }
.ow-prey-cloak { background:
  radial-gradient(ellipse at 50% 50%, rgba(255,255,255,0) 52%, rgba(220,228,236,.10) 70%, rgba(235,240,246,.30) 100%);
  box-shadow: inset 0 0 90px rgba(225,232,240,.28); }
.ow-prey-cloak::before { content: ''; position: absolute; inset: 0;
  background: repeating-linear-gradient(180deg, rgba(255,255,255,0) 0 7px, rgba(240,245,250,.07) 8px, rgba(255,255,255,0) 10px);
  -webkit-mask: radial-gradient(ellipse at 50% 50%, transparent 45%, #000 85%); mask: radial-gradient(ellipse at 50% 50%, transparent 45%, #000 85%);
  animation: owPreyRipple 1.1s linear infinite; }
@keyframes owPreyRipple { from { transform: translateY(0) skewX(0deg); } 50% { transform: translateY(-5px) skewX(.6deg); } to { transform: translateY(-10px) skewX(0deg); } }
.ow-prey-flash { background: radial-gradient(ellipse at 50% 50%, rgba(255,255,255,0) 30%, rgba(240,246,252,.55) 100%); transition: opacity .5s; }
.ow-prey-hunt { background: radial-gradient(ellipse at 50% 50%, rgba(120,0,8,0) 55%, rgba(150,0,12,.22) 82%, rgba(170,0,14,.42) 100%);
  animation: owPreyPulse 1.2s ease-in-out infinite; }
@keyframes owPreyPulse { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
.ow-prey-tag { position: fixed; left: 50%; top: 11%; transform: translateX(-50%); pointer-events: none; z-index: 6;
  font: 800 15px/1 var(--ow-font, system-ui, sans-serif); letter-spacing: .28em; color: #ff2a36; text-shadow: 0 0 10px rgba(255,20,30,.7), 0 1px 0 #000;
  opacity: 0; transition: opacity .2s; white-space: nowrap; }
.ow-prey-tag.on { opacity: 1; }
.ow-prey-tag.warn { color: #fff; background: rgba(150,0,12,.75); padding: 7px 12px; border-radius: 4px; top: 17%; font-size: 13px; text-shadow: none; }
.ow-prey-trophy { position: fixed; left: 50%; top: 58%; transform: translate(-50%, 0) scale(.9); pointer-events: none; z-index: 6;
  font: 900 18px/1 var(--ow-font, system-ui, sans-serif); letter-spacing: .22em; color: #efe9df; text-shadow: 0 0 12px rgba(255,30,40,.9), 0 2px 0 #3a0006;
  opacity: 0; transition: opacity .35s, transform .35s; }
.ow-prey-trophy.on { opacity: 1; transform: translate(-50%, -8px) scale(1); }
`;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();

export class PreyFx {
  constructor(ctx, fx) {
    this.ctx = ctx;
    this.fx = fx;
    this.stats = { trails: 0, embers: 0, cloakSwaps: 0, xray: 0 };
    this._t = 0;
    this._dom = null;
    this._glass = null;
    this._vmSwap = null; // [mesh, material, ...] of my viewmodel while cloaked
    this._myHunt = false;
    this._wasCk = new Map(); // remote id -> was cloaked
    this._huntOn = false;
    this._ambushShot = false;
    const ev = ctx.events;
    this._off = [
      ev.on('prey:cloak', (e) => this._cloak(!!e?.on, e?.why)),
      ev.on('prey:hunt', (e) => (this._myHunt = !!e?.on)),
      ev.on('prey:leap', () => this._dust(1)),
      ev.on('prey:land', () => this._dust(0.6)),
      ev.on('prey:trophy', () => this._trophy()),
    ];
  }

  _ensureDom() {
    if (this._dom || typeof document === 'undefined') return this._dom;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    const mk = (cls, text) => {
      const d = document.createElement('div');
      d.className = cls;
      if (text) d.textContent = text;
      document.body.appendChild(d);
      return d;
    };
    this._dom = {
      style: st,
      cloak: mk('ow-prey ow-prey-cloak'),
      flash: mk('ow-prey ow-prey-flash'),
      hunt: mk('ow-prey ow-prey-hunt'),
      tag: mk('ow-prey-tag'),
      warn: mk('ow-prey-tag warn', '◆ HUNTED — THEY SEE YOU'),
      trophy: mk('ow-prey-trophy', 'TROPHY  +25'),
    };
    return this._dom;
  }

  _rnd() {
    return this.fx.rng.float();
  }

  /* --------------------------------------------------------------- shot -- */

  /** fx/index.js onWeaponFire, for a PREYSIGHT round (mine or anyone's). */
  shot(e, firstPerson) {
    const fx = this.fx;
    const cam = this.ctx.camera;
    const wp = this.ctx.peek('weapons');
    // mine out of the cloak: the ambush (weapons fire before the kit drops the cloak, so ask it now)
    const big = firstPerson && !e.remote && this._ambushShot;
    this._ambushShot = false;
    if (firstPerson && !e.remote) {
      cam.getWorldDirection(_d);
      _a.setFromMatrixPosition(cam.matrixWorld);
    } else {
      _d.copy(e.dir);
      _a.copy(e.origin);
    }
    fx.beams.endPoint(_a, _d, _b, false, 420);
    // the bolt that hangs where it flew
    fx.beams.fire(e.origin, _a, _d, 1, RED, { pierce: false, maxDist: 420, life: big ? 0.9 : 0.65, core: big ? 0.9 : 0.62, base: 0.3, width: big ? 2.8 : 1.9 });
    this.stats.trails++;
    // embers and dark-red wisps drifting off it, lit along the path
    const from = e.origin;
    const dx = _b.x - from.x, dy = _b.y - from.y, dz = _b.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.5) {
      const n = Math.min(big ? 34 : 22, Math.max(5, Math.round(dist / (big ? 1.2 : 1.8))));
      for (let i = 0; i < n; i++) {
        const f = (i + this._rnd()) / n;
        const s = resetSpawn();
        s.x = from.x + dx * f; s.y = from.y + dy * f; s.z = from.z + dz * f;
        s.vx = (this._rnd() - 0.5) * 0.5; s.vy = 0.12 + this._rnd() * 0.35; s.vz = (this._rnd() - 0.5) * 0.5;
        s.delay = f * 0.02;
        const ember = i % 3 !== 0;
        s.tile = ember ? P.SPARK : P.WISP;
        s.size0 = ember ? 0.035 + this._rnd() * 0.03 : 0.12 + this._rnd() * 0.08;
        s.size1 = ember ? 0.004 : 0.3;
        s.spin = (this._rnd() - 0.5) * 3;
        s.life = (ember ? 0.45 : 0.6) + this._rnd() * 0.35;
        s.drag = 1.5;
        s.gravity = -0.25;
        s.r0 = 1; s.g0 = ember ? 0.25 : 0.05; s.b0 = ember ? 0.18 : 0.06; s.i0 = ember ? 14 : 2.2;
        s.r1 = 0.55; s.g1 = 0.0; s.b1 = 0.02; s.i1 = ember ? 2 : 0.4;
        s.alphaCurve = 0.5;
        s.soft = ember ? 0.06 : 0.3;
        s.seed = this._rnd();
        fx.emitAdd(s);
      }
      this.stats.embers += n;
      // the landing: a red star of sparks
      for (let i = 0; i < (big ? 14 : 9); i++) {
        const a = this._rnd() * Math.PI * 2, up = this._rnd() * 2 - 0.5, sp = 2.5 + this._rnd() * 3;
        const s = resetSpawn();
        s.x = _b.x - _d.x * 0.05; s.y = _b.y - _d.y * 0.05; s.z = _b.z - _d.z * 0.05;
        s.vx = Math.cos(a) * sp - _d.x * 1.5; s.vy = up * sp * 0.7; s.vz = Math.sin(a) * sp - _d.z * 1.5;
        s.tile = P.SPARK;
        s.size0 = 0.05; s.size1 = 0.01; s.stretch = 0.08;
        s.life = 0.25 + this._rnd() * 0.2; s.drag = 4; s.gravity = -6;
        s.r0 = 1; s.g0 = 0.45; s.b0 = 0.35; s.i0 = 22; s.r1 = 0.8; s.g1 = 0; s.b1 = 0.02; s.i1 = 3;
        s.alphaCurve = 0.4; s.soft = 0.06; s.seed = this._rnd();
        fx.emitAdd(s);
      }
      const s = resetSpawn();
      s.x = _b.x - _d.x * 0.05; s.y = _b.y - _d.y * 0.05; s.z = _b.z - _d.z * 0.05;
      s.tile = P.FLASH_CORE; s.size0 = 0.1; s.size1 = big ? 0.55 : 0.35; s.life = 0.12; s.drag = 10;
      s.r0 = 1; s.g0 = 0.3; s.b0 = 0.25; s.i0 = 16; s.r1 = 0.9; s.g1 = 0; s.b1 = 0; s.i1 = 0; s.soft = 0.1; s.seed = this._rnd();
      fx.emitAdd(s);
    }
    // a red bloom at the crown (mine in the gun's own layer)
    const view = firstPerson && !e.remote;
    let pos = e.origin, dir = e.dir;
    if (view) {
      fx._toView(e.origin, e.dir);
      pos = fx._p2;
      dir = fx._d2;
    }
    const emit = view ? fx.emitViewAdd : fx.emitAdd;
    for (let i = 0; i < 3; i++) {
      const s = resetSpawn();
      s.x = pos.x + dir.x * (0.03 + i * 0.05); s.y = pos.y + dir.y * (0.03 + i * 0.05); s.z = pos.z + dir.z * (0.03 + i * 0.05);
      s.vx = dir.x * 3; s.vy = dir.y * 3; s.vz = dir.z * 3;
      s.tile = i ? P.FLASH_LOBE : P.FLASH_CORE;
      s.size0 = (view ? 0.05 : 0.12) * (1 + i * 0.4); s.size1 = (view ? 0.11 : 0.3) * (1 + i * 0.3);
      s.life = 0.07 + i * 0.02; s.drag = 12; s.spin = (this._rnd() - 0.5) * 4;
      s.r0 = 1; s.g0 = 0.22; s.b0 = 0.18; s.i0 = big ? 26 : 18; s.r1 = 0.7; s.g1 = 0; s.b1 = 0.02; s.i1 = 0;
      s.soft = 0.1; s.seed = this._rnd();
      emit.call(fx, s);
    }
    if (big) this._flash(0.5);
    if (view) this.ctx.peek('player')?.addTrauma?.(big ? 0.22 : 0.1);
  }

  /* -------------------------------------------------------------- cloak -- */

  _cloak(on, why) {
    const d = this._ensureDom();
    if (d) d.cloak.classList.toggle('on', on);
    if (!on && why === 'shot') this._ambushShot = true; // the gun's fire event comes later this frame
    if (on) {
      this._flash(0.6);
      this._glints(this.ctx.peek('player')?.position ?? null, 1);
    } else {
      this._restoreVm();
      if (why === 'shot' || why === 'hit') this._flash(0.35);
    }
  }

  _glassMat() {
    if (this._glass) return this._glass;
    const m = new THREE.MeshStandardMaterial({ color: 0xe6edf3, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.2, depthWrite: false });
    m.userData.t = { value: 0 };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = m.userData.t;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0);
  float band = 0.6 + 0.4 * sin(vViewPosition.y * 60.0 - uT * 8.0 + vViewPosition.x * 25.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.95, 0.97, 1.0), fr * 0.6);
  gl_FragColor.a = clamp(0.07 + fr * band * 0.55, 0.0, 0.7);`);
    };
    m.name = 'prey-glass';
    return (this._glass = m);
  }

  /** while cloaked: my gun and hands are glass (re-checked each frame: a gun drawn mid-cloak turns too) */
  _glassVm() {
    const root = this.ctx.peek('weapons')?.viewmodel?.anchor;
    if (!root) return;
    const g = this._glassMat();
    this._vmSwap ??= [];
    root.traverseVisible((o) => {
      if (!o.isMesh || o.material === g) return;
      const m = o.material;
      if (Array.isArray(m) || m.blending === THREE.AdditiveBlending || m.isShaderMaterial) return; // reticles, glows
      this._vmSwap.push(o, m);
      o.material = g;
      this.stats.cloakSwaps++;
    });
  }

  _restoreVm() {
    const s = this._vmSwap;
    if (!s) return;
    for (let i = 0; i < s.length; i += 2) if (s[i].material === this._glass) s[i].material = s[i + 1];
    this._vmSwap = null;
  }

  _flash(k) {
    const d = this._ensureDom();
    if (!d) return;
    d.flash.style.transition = 'none';
    d.flash.style.opacity = String(k);
    void d.flash.offsetWidth;
    d.flash.style.transition = '';
    d.flash.style.opacity = '0';
  }

  /** colourless glints round a body: a cloak starting or ending (someone else's, or mine for the others to see) */
  _glints(at, k) {
    if (!at) return;
    const fx = this.fx;
    for (let i = 0; i < 16 * k; i++) {
      const a = this._rnd() * Math.PI * 2, r = 0.25 + this._rnd() * 0.3;
      const s = resetSpawn();
      s.x = at.x + Math.cos(a) * r; s.y = at.y + 0.2 + this._rnd() * 1.6; s.z = at.z + Math.sin(a) * r;
      s.vx = Math.cos(a) * 0.4; s.vy = 0.3 + this._rnd() * 0.5; s.vz = Math.sin(a) * 0.4;
      s.tile = P.SPARK; s.size0 = 0.03 + this._rnd() * 0.03; s.size1 = 0.004; s.spin = (this._rnd() - 0.5) * 6;
      s.life = 0.35 + this._rnd() * 0.3; s.drag = 2;
      s.r0 = 0.92; s.g0 = 0.95; s.b0 = 1; s.i0 = 5; s.r1 = 0.7; s.g1 = 0.75; s.b1 = 0.8; s.i1 = 0.5;
      s.alphaCurve = 0.5; s.soft = 0.06; s.seed = this._rnd();
      fx.emitAdd(s);
    }
  }

  /* ------------------------------------------------------------- pounce -- */

  _dust(k) {
    const p = this.ctx.peek('player')?.position;
    if (!p) return;
    const fx = this.fx;
    for (let i = 0; i < 12 * k; i++) {
      const a = this._rnd() * Math.PI * 2, sp = 1.5 + this._rnd() * 2.5;
      const s = resetSpawn();
      s.x = p.x + Math.cos(a) * 0.3; s.y = p.y + 0.05; s.z = p.z + Math.sin(a) * 0.3;
      s.vx = Math.cos(a) * sp; s.vy = 0.3 + this._rnd() * 0.6; s.vz = Math.sin(a) * sp;
      s.tile = P.DUST; s.size0 = 0.2; s.size1 = 0.6 + this._rnd() * 0.3; s.spin = (this._rnd() - 0.5) * 2;
      s.life = 0.5 + this._rnd() * 0.3; s.drag = 3.5;
      s.r0 = 0.7; s.g0 = 0.68; s.b0 = 0.64; s.i0 = 0.9; s.r1 = 0.6; s.g1 = 0.58; s.b1 = 0.55; s.i1 = 0.2;
      s.alphaCurve = 0.6; s.soft = 0.4; s.seed = this._rnd();
      fx.emitLit(s);
    }
  }

  /* ------------------------------------------------------------- trophy -- */

  _trophy() {
    const d = this._ensureDom();
    if (!d) return;
    d.trophy.classList.add('on');
    clearTimeout(this._trophyT);
    this._trophyT = setTimeout(() => d.trophy.classList.remove('on'), 1300);
  }

  /* ------------------------------------------------------------- update -- */

  update(dt) {
    this._t += dt;
    tickCloak(this._t);
    const wp = this.ctx.peek('weapons');
    const prey = wp?.prey;
    if (prey?.cloaked) {
      this._glassVm();
      if (this._glass) {
        this._glass.userData.t.value = this._t;
        // the last second: it starts to fail
        const left = prey.cloakLeft;
        this._glass.opacity = left < 1 ? (Math.floor(left * 16) % 2 ? 1 : 0.4) : 1;
      }
    } else if (this._vmSwap) this._restoreVm();

    const opp = this.ctx.peek('opponent');
    const others = opp?.others ?? [];
    // someone else's cloak starting / ending: glints and a sound where they stand
    for (const r of others) {
      const ck = !!r._s?.ck && !!r._s?.alive;
      const was = this._wasCk.get(r.id) ?? false;
      if (ck !== was) {
        this._wasCk.set(r.id, ck);
        if (r.avatar?.root?.visible) {
          this._glints(r.avatar.position, ck ? 1 : 0.7);
          this.ctx.events.emit('prey:sfx', { kind: ck ? 'cloak' : 'decloak', at: r.avatar.position, remote: true });
        }
      }
    }
    // THE HUNT: mine or a teammate's shows every enemy; an enemy's warns me
    let shared = false, hunted = false;
    for (const r of others) {
      if (!r._s?.hu || !r._s.alive) continue;
      if (r.enemy) hunted = true;
      else shared = true;
    }
    const on = this._myHunt || shared;
    if (on !== this._huntOn) {
      this._huntOn = on;
      if (on && !this._myHunt) this.ctx.events.emit('prey:sfx', { kind: 'hunt', at: null, ally: true });
    }
    const pr = this.ctx.peek('practice');
    for (const r of others) r.avatar?.setXray?.(on && r.enemy);
    if (pr?.avatar?.setXray) pr.avatar.setXray(on && pr.active !== false);
    if (on) this.stats.xray++;
    const d = (on || hunted || this._dom) ? this._ensureDom() : null;
    if (d) {
      d.hunt.classList.toggle('on', on);
      const tag = this._myHunt ? `◆ HUNT  ${Math.ceil(prey?.huntLeft ?? 0)}` : shared ? '◆ ALLY HUNT' : '';
      if (d.tag.textContent !== tag) d.tag.textContent = tag;
      d.tag.classList.toggle('on', !!tag);
      d.warn.classList.toggle('on', hunted);
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    this._restoreVm();
    this._glass?.dispose();
    if (this._dom) for (const el of Object.values(this._dom)) el.remove();
  }
}
