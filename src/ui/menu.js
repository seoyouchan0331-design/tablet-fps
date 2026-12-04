import { el, setText, setStyle, clamp, damp, ease } from './util.js';
import { installTheme } from './theme.js';

/**
 * Pause / settings menu.
 *
 * Wired straight into `ctx.config`: there is no graphics setting (every
 * device plays on the mobile preset); the sliders write `config.sensitivity` and `config.fov`
 * (and push the FOV into the live camera), and every change is announced on the
 * event bus so render/player can react without importing this module.
 *
 * Events emitted: `ui:pause` {paused},
 * `ui:sensitivity` {value}, `ui:fov` {value}, `ui:setting` {key, value}.
 */
export class PauseMenu {
  constructor(parent, ctx) {
    this.ctx = ctx;
    installTheme();
    this.root = el('div', 'ow-menu', parent);
    // left: title, sections, leave at the bottom; right: the settings rows and RESUME
    const side = el('div', 'pm-side', this.root);
    el('h1', null, side, 'PAUSED');
    this.nav = el('div', 'pm-nav', side);
    this.foot = el('div', 'pm-foot', side);
    const main = el('div', 'pm-main', this.root);
    el('div', 'ui-lbl pm-h', main, 'GAME');
    this.addNav('Game', 'pm-game', () => {}).classList.add('on');

    this.rows = el('div', 'pm-rows', main);
    const inner = main;

    // ---- sensitivity -----------------------------------------------------
    this.sens = this._slider('Mouse Sensitivity', 0.2, 3.0, 0.01, (v) => {
      this.ctx.config.sensitivity = 0.0022 * v;
      this.ctx.events.emit('ui:sensitivity', { value: this.ctx.config.sensitivity, multiplier: v });
      return v.toFixed(2);
    });

    // ---- field of view ---------------------------------------------------
    this.fov = this._slider('Field Of View', 65, 120, 1, (v) => {
      this.ctx.config.fov = v;
      const cam = this.ctx.camera;
      if (cam) {
        cam.fov = v;
        cam.updateProjectionMatrix();
      }
      this.ctx.events.emit('ui:fov', { value: v });
      return String(v | 0);
    });

    // ---- invert look -----------------------------------------------------
    const invRow = this._row('Invert Look');
    const invSeg = el('div', 'ow-seg', invRow);
    this.invBtns = [];
    for (const [label, val] of [
      ['off', false],
      ['on', true],
    ]) {
      const b = el('button', null, invSeg, label);
      b.type = 'button';
      b.addEventListener('click', () => {
        this.ctx.config.invertY = val;
        this.ctx.events.emit('ui:setting', { key: 'invertY', value: val });
        this.syncFromConfig();
      });
      this.invBtns.push([b, val]);
    }

    // ---- aim assist (touch) ---------------------------------------------
    const aaRow = this._row('Aim Assist');
    const aaSeg = el('div', 'ow-seg', aaRow);
    this.aaBtns = [];
    for (const val of ['off', 'low', 'medium']) {
      const b = el('button', null, aaSeg, val);
      b.type = 'button';
      b.addEventListener('click', () => {
        this.ctx.config.aimAssist = val;
        this.ctx.events.emit('ui:setting', { key: 'aimAssist', value: val });
        this.syncFromConfig();
      });
      this.aaBtns.push([b, val]);
    }

    // ---- buttons ---------------------------------------------------------
    const btns = el('div', 'pm-btns', inner);
    this.resumeBtn = el('button', 'ui-btn go pm-resume', btns, 'Resume');
    this.resumeBtn.type = 'button';
    this.resumeBtn.dataset.act = 'resume';
    this.resumeBtn.addEventListener('click', () => this.close());
    const reset = el('button', 'ui-btn', btns, 'Defaults');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      this.sens.set(1);
      this.fov.set(80);
      this.ctx.config.invertY = false;
      this.syncFromConfig();
    });
    // trapped somewhere? the nearest spot on the main walkable area
    this.addNav('Stuck? Move me', 'unstuck', () => {
      this.ctx.peek('unstuck')?.rescue();
      this.close();
    });

    this.open = false;
    this.shown = 0;
    setStyle(this.root, 'display', 'none');
    setStyle(this.root, 'cursor', 'default');
    this.syncFromConfig();
  }

  /** A section button on the left; `danger` ones sit at the bottom in red. */
  addNav(label, act, fn, { danger = false } = {}) {
    const b = el('button', `pm-nav-b${danger ? ' bad' : ''}`, danger ? this.foot : this.nav, label);
    b.type = 'button';
    b.dataset.act = act;
    b.addEventListener('click', fn);
    return b;
  }

  _row(name) {
    const r = el('div', 'ow-row', this.rows);
    el('div', 'name', r, name.toUpperCase());
    return r;
  }

  _slider(name, min, max, step, apply) {
    const row = this._row(name);
    const wrap = el('div', 'ow-slider', row);
    el('div', 'track', wrap);
    const fill = el('div', 'fill', wrap);
    const knob = el('div', 'knob', wrap);
    const input = el('input', null, wrap);
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const val = el('div', 'val', row, '');

    const paint = (v) => {
      const t = (v - min) / (max - min);
      setStyle(fill, 'width', (t * 100).toFixed(2) + '%');
      setStyle(knob, 'left', (t * 100).toFixed(2) + '%');
      setText(val, apply(v) ?? String(v));
    };
    input.addEventListener('input', () => paint(parseFloat(input.value)));
    const api = {
      set: (v) => {
        const c = clamp(v, min, max);
        input.value = String(c);
        paint(c);
      },
    };
    return api;
  }

  syncFromConfig() {
    const cfg = this.ctx.config;
    for (const [b, v] of this.invBtns) b.classList.toggle('on', !!cfg.invertY === v);
    for (const [b, v] of this.aaBtns) b.classList.toggle('on', (cfg.aimAssist ?? 'off') === v);
    this.sens?.set((cfg.sensitivity ?? 0.0022) / 0.0022);
    this.fov?.set(cfg.fov ?? 80);
  }

  toggle() {
    this.open ? this.close() : this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.root.classList.remove('ow-closing');
    this.syncFromConfig();
    setStyle(this.root, 'display', '');
    document.body.classList.add('ow-pm-on');
    document.exitPointerLock?.();
    const t = this.ctx.time;
    // In a live duel the other player keeps playing: never freeze game time.
    const inDuel = this.ctx.peek('match')?.phase === 'match' || this.ctx.peek('party')?.phase === 'match';
    if (t && !inDuel) {
      this._prevScale = t.scale;
      t.scale = 0;
    }
    this.ctx.peek('player')?.setControlEnabled?.(false);
    this.ctx.events.emit('ui:pause', { paused: true });
  }

  close() {
    if (!this.open) return;
    this.open = false;
    // Stop catching touches now, not when the fade-out ends: children carry
    // their own pointer-events:auto, so the class switches off the whole tree.
    setStyle(this.root, 'pointer-events', 'none');
    this.root.classList.add('ow-closing');
    document.body.classList.remove('ow-pm-on');
    const t = this.ctx.time;
    if (t && this._prevScale !== undefined) t.scale = this._prevScale;
    this._prevScale = undefined;
    this.ctx.peek('player')?.setControlEnabled?.(true);
    this.ctx.input?.requestPointerLock?.();
    this.ctx.events.emit('ui:pause', { paused: false });
  }

  /** Driven with unscaled time so the fade still runs while the game is frozen. */
  update(rawDt) {
    this.shown = damp(this.shown, this.open ? 1 : 0, 14, rawDt);
    if (this.shown < 0.004) {
      setStyle(this.root, 'display', 'none');
      setStyle(this.root, 'pointer-events', 'none');
      return;
    }
    setStyle(this.root, 'display', '');
    setStyle(this.root, 'pointer-events', this.open ? 'auto' : 'none');
    setStyle(this.root, 'opacity', ease.outQuad(this.shown).toFixed(3));
  }

  dispose() {
    this.root.remove();
  }
}
