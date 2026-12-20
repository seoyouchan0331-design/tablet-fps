import * as THREE from 'three';

/**
 * VOLTMAUL's lock-on volley (weapons/maul.js: hold FIRE, let go): what shows
 * while it locks and while the hammer goes after each locked one.
 *
 *   marks    a cyan diamond on each locked body with its number in the
 *            volley; it pops in with a flash when it locks, bursts when hit
 *   locking  a thin bolt from the hand to each new lock, arcs crackling over
 *            the locked ones and over the hand while FIRE is held
 *   tether   while it flies the volley, a thin flickering line of lightning
 *            from the hand to the hammer: it is being thrown around by the hand
 *
 * No rings: the marks are diamonds (DOM), everything else is bolts (fx/storm.js).
 */

const CYAN = 0x8ff6ff;
const PALE = 0xc6f8ff;
const MARKS = 3;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class SeekFx {
  constructor(ctx, storm) {
    this.ctx = ctx;
    this.storm = storm;
    this.dom = null;
    this._arcT = 0;
    this._tetherT = 0;
    this._pop = [0, 0, 0];
    this._burst = [0, 0, 0];
    this.stats = { locks: 0, hits: 0 };
    const ev = ctx.events;
    this._off = [
      ev.on('maul:locked', (e) => this._locked(e)),
      ev.on('maul:hit', (e) => e?.seek && this._hit(e)),
      ev.on('maul:lock', (e) => e?.on && this._dom()),
    ];
  }

  _rand() {
    return this.storm._rand();
  }

  _kit() {
    return this.ctx.peek('weapons')?.maul ?? null;
  }

  _dom() {
    if (this.dom || typeof document === 'undefined') return;
    const root = document.createElement('div');
    root.className = 'ms-fx';
    Object.assign(root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 24, overflow: 'hidden' });
    const css = document.createElement('style');
    css.textContent = `
      .ms-fx .mk { position:absolute; left:0; top:0; width:44px; height:44px; margin:-22px 0 0 -22px; display:none; }
      .ms-fx .mk .d { position:absolute; inset:9px; transform: rotate(45deg); border:2px solid #9ff6ff; border-radius:3px;
        box-shadow: 0 0 8px #49e6ff, 0 0 2px #fff inset; background: rgba(120,240,255,.12); }
      .ms-fx .mk .d::after { content:''; position:absolute; inset:7px; background:#e9fdff; border-radius:1px; box-shadow:0 0 8px #8ff6ff; }
      .ms-fx .mk .n { position:absolute; left:50%; top:44px; transform:translateX(-50%); font:800 12px/1 system-ui, sans-serif;
        color:#dffbff; text-shadow:0 0 6px #2fd8ff, 0 1px 2px #000; letter-spacing:.06em; }
      .ms-fx .cnt { position:absolute; left:50%; top:50%; margin:26px 0 0 0; transform:translateX(-50%); display:none;
        font:800 12px/1 system-ui, sans-serif; color:#dffbff; letter-spacing:.14em; text-shadow:0 0 6px #2fd8ff, 0 1px 2px #000; }
      .ms-fx .cnt i { display:inline-block; width:8px; height:8px; margin:0 3px; transform:rotate(45deg); border:1.5px solid #9ff6ff; vertical-align:1px; }
      .ms-fx .cnt i.on { background:#dffbff; box-shadow:0 0 6px #49e6ff; }
    `;
    root.append(css);
    const marks = [];
    for (let i = 0; i < MARKS; i++) {
      const d = document.createElement('div');
      d.className = 'mk';
      d.innerHTML = `<div class="d"></div><div class="n">${i + 1}</div>`;
      root.append(d);
      marks.push({ d, shown: false });
    }
    const cnt = document.createElement('div');
    cnt.className = 'cnt';
    cnt.innerHTML = '<i></i><i></i><i></i>';
    root.append(cnt);
    document.body.appendChild(root);
    this.dom = { root, marks, cnt, pips: [...cnt.querySelectorAll('i')], shownCnt: false, lit: -1 };
  }

  _locked(e) {
    this.stats.locks++;
    this._dom();
    const i = (e.n ?? 1) - 1;
    if (i >= 0 && i < MARKS) {
      this._pop[i] = 1;
      this._burst[i] = 0;
    }
    if (e.from && e.pos) {
      // from 1.5 m out along the line (a kink right at the hand fills the view)
      const d = e.pos.distanceTo(e.from);
      if (d > 2.5) this.storm.bolt(_a.copy(e.from).lerp(e.pos, 1.5 / d).clone(), e.pos, { color: CYAN, life: 0.16, width: 0.018, jag: 0.1, branches: 1 });
      this.storm._sparks(e.pos.clone(), PALE, 4, 0.4);
    }
  }

  _hit(e) {
    this.stats.hits++;
    const i = e.k ?? 0;
    if (i >= 0 && i < MARKS) this._burst[i] = 1;
  }

  update(dt) {
    const kit = this._kit();
    if (!kit) return;
    const locking = !!kit._press?.lock;
    const seeking = kit.state === 'seek';
    const L = kit.locks;
    // crackle: over the hand while locking, over the locked ones
    if ((locking || seeking) && (this._arcT -= dt) <= 0) {
      this._arcT = 0.07;
      if (locking) {
        const h = kit._handPoint?.(_c);
        if (h) {
          _a.set(this._rand() - 0.5, this._rand() - 0.3, this._rand() - 0.5).multiplyScalar(0.12).add(h);
          _b.set(this._rand() - 0.5, this._rand() - 0.3, this._rand() - 0.5).multiplyScalar(0.24).add(h);
          this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.08, width: 0.006, jag: 0.35 });
        }
      }
      for (let i = 0; i < L.length; i++) {
        if (L[i].gone || (seeking && i < kit.seekI)) continue;
        const p = L[i].pos;
        _a.set(p.x + (this._rand() - 0.5) * 0.5, p.y + (this._rand() - 0.5) * 1.2, p.z + (this._rand() - 0.5) * 0.5);
        _b.set(p.x + (this._rand() - 0.5) * 0.9, p.y + (this._rand() - 0.5) * 1.4, p.z + (this._rand() - 0.5) * 0.9);
        this.storm.bolt(_a.clone(), _b.clone(), { color: CYAN, life: 0.09, width: 0.02, jag: 0.3 });
      }
    }
    // the tether: hand to hammer while the volley flies
    if (seeking && (this._tetherT -= dt) <= 0) {
      this._tetherT = 0.05;
      const h = kit._handPoint?.(_c);
      const d = h ? kit.pos.distanceTo(h) : 0;
      if (d > 2) this.storm.bolt(_a.copy(h).lerp(kit.pos, 0.8 / d).clone(), kit.pos.clone(), { color: PALE, life: 0.06, width: 0.01, jag: 0.05 });
    }
    this._stepDom(dt, kit, locking, seeking);
  }

  _stepDom(dt, kit, locking, seeking) {
    const d = this.dom;
    if (!d) return;
    const L = kit.locks;
    const cam = this.ctx.camera;
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < MARKS; i++) {
      const m = d.marks[i];
      const l = L[i];
      this._pop[i] = Math.max(0, this._pop[i] - dt * 5);
      if (this._burst[i] > 0) this._burst[i] = Math.max(0, this._burst[i] - dt * 4);
      const hitDone = seeking && i < kit.seekI && this._burst[i] <= 0;
      const show = !!l && !l.gone && (locking || seeking || this._burst[i] > 0) && !hitDone && cam;
      if (!show) {
        if (m.shown) {
          m.d.style.display = 'none';
          m.shown = false;
        }
        continue;
      }
      _a.copy(l.pos).project(cam);
      if (_a.z > 1) {
        m.d.style.display = 'none';
        m.shown = false;
        continue;
      }
      const x = (_a.x * 0.5 + 0.5) * W, y = (-_a.y * 0.5 + 0.5) * H;
      const b = this._burst[i];
      const s = b > 0 ? 1 + (1 - b) * 1.2 : 1 + this._pop[i] * 0.9;
      const op = b > 0 ? b : 1;
      m.d.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)})`;
      m.d.style.opacity = op.toFixed(3);
      if (!m.shown) {
        m.d.style.display = 'block';
        m.shown = true;
      }
    }
    // the count under the crosshair while locking
    if (locking !== d.shownCnt) {
      d.cnt.style.display = locking ? 'block' : 'none';
      d.shownCnt = locking;
    }
    if (locking && d.lit !== L.length) {
      d.lit = L.length;
      d.pips.forEach((p, i) => p.classList.toggle('on', i < L.length));
    }
  }

  dispose() {
    for (const off of this._off) off?.();
    this.dom?.root?.remove();
  }
}
