/**
 * Controls screen (from the pause menu): keyboard bindings, touch look speed,
 * and the entry to touch-button layout editing. Changes apply immediately and
 * are saved per device (src/core/settings.js).
 */
import { el } from './util.js';
import { BINDABLE, ACTION_LABELS, DEFAULT_BINDINGS, LOOK_SENS, KNIFE_SKIN_IDS, rebind, keyLabel, saveSettings, defaultSettings } from '../core/settings.js';
import { setBindings } from '../core/input.js';
import { KILL_PACKS, PACK_IDS } from '../audio/killsounds.js';

const CSS = `
.ow-controls { position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-start; justify-content: center;
  overflow-y: auto; padding: 28px max(5vw,16px) 40px; background: linear-gradient(180deg, rgba(18,24,36,.97), rgba(22,28,40,.95)); color: var(--ink);
  font-family: var(--ff-b); touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.ow-controls[hidden] { display: none; }
.ow-controls .wrap { width: min(640px, 100%); display: flex; flex-direction: column; gap: 14px; }
.ow-controls h2 { font: 800 var(--fs-xl)/1 var(--ff-d); letter-spacing: .04em; text-transform: uppercase; }
.ow-controls h3 { font: 700 var(--fs-s) var(--ff-d); color: var(--mute); letter-spacing: .18em; text-transform: uppercase; margin-top: 10px; padding-bottom: 4px; border-bottom: 1px solid var(--line-2); }
.ow-controls .row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 12px; align-items: center;
  padding: 6px 0; border-bottom: 1px solid var(--line); font: 600 var(--fs-m) var(--ff-b); }
.ow-controls button { min-height: 44px; min-width: 96px; padding: 0 16px; border-radius: 0; border: 1px solid var(--line-2);
  background: #1b2232; color: var(--ink); font: 700 var(--fs-m) var(--ff-d); letter-spacing: .06em; text-transform: uppercase; cursor: pointer;
  transition: transform .08s ease-out, filter .12s; }
.ow-controls button:active { transform: scale(.97); filter: brightness(1.15); }
.ow-controls button.wait { border-color: #ffc21f; color: #ffc21f; }
.ow-controls button.primary { background: var(--go); color: var(--go-ink); border-color: var(--go); }
.ow-controls .bar { display: flex; gap: 12px; flex-wrap: wrap; }
.ow-controls input[type=range] { width: min(260px, 50vw); }
.ow-controls .note { font: 500 var(--fs-s)/1.35 var(--ff-b); color: var(--mute); }
.ow-controls input[type=range] { accent-color: var(--sel); }
.ow-controls button.pack { min-width: 0; flex: 1 1 110px; }
.ow-controls button.pack.on { background: rgba(30,40,58,.95); color: var(--ink); box-shadow: inset 0 -4px 0 var(--pc); }
`;

export class ControlsPanel {
  /** @param {{ onEditLayout: Function, onClose: Function }} on */
  constructor(host, ctx, on) {
    this.ctx = ctx;
    this.on = on;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'ow-controls', host);
    this.root.hidden = true;
    this.open = false;
    this._capture = null;
  }

  get settings() {
    return this.ctx.settings ?? (this.ctx.settings = defaultSettings());
  }

  show() {
    this.open = true;
    this.root.hidden = false;
    this.render();
  }

  hide() {
    this._stopCapture();
    this.open = false;
    this.root.hidden = true;
  }

  /** HOLD / TAP choice for lean on touch or keys (settings.lean). */
  _leanMode(w, which, label) {
    const s = this.settings;
    s.lean ??= { touch: 'toggle', keys: 'hold' };
    const r = el('div', 'row', w);
    el('span', null, r, label);
    const bar = el('div', 'bar', r);
    for (const [mode, text] of [['hold', 'HOLD'], ['toggle', 'TAP ON/OFF']]) {
      const b = el('button', 'pack', bar, text);
      b.type = 'button';
      b.dataset.act = `lean-${which}-${mode}`;
      b.style.setProperty('--pc', '#3df2ff');
      b.classList.toggle('on', s.lean[which] === mode);
      b.addEventListener('click', () => {
        s.lean[which] = mode;
        if (this.ctx.input) this.ctx.input.leanModes = s.lean;
        this.ctx.input?.clearLean?.();
        saveSettings(s);
        this.render();
      });
    }
  }

  _commit() {
    setBindings(this.settings.bindings);
    saveSettings(this.settings);
  }

  render() {
    const s = this.settings;
    this.root.replaceChildren();
    const w = el('div', 'wrap', this.root);
    el('h2', null, w, 'Controls');

    if (this.ctx.config.touch) {
      el('h3', null, w, 'TOUCH');
      const edit = el('button', 'primary', el('div', 'bar', w), 'EDIT BUTTON LAYOUT');
      edit.type = 'button';
      edit.dataset.act = 'edit-layout';
      edit.addEventListener('click', () => this.on.onEditLayout());
      const r = el('div', 'row', w);
      el('span', null, r, 'Look speed');
      const sens = el('input', null, r);
      sens.type = 'range';
      sens.min = String(LOOK_SENS.min);
      sens.max = String(LOOK_SENS.max);
      sens.step = '0.05';
      sens.value = String(s.touch.lookSens);
      sens.dataset.act = 'look-speed';
      sens.addEventListener('input', () => {
        s.touch.lookSens = Number(sens.value);
        this.ctx.config.touchSensitivity = (this.ctx.config.touchSensitivityBase ?? 0.0045) * s.touch.lookSens;
        saveSettings(s);
      });
      this._leanMode(w, 'touch', 'Lean buttons');
    }

    el('h3', null, w, 'KILL SOUND');
    el('div', 'note', w, 'Each kill in a match climbs a step; the 5th gets a finale. Tap to hear it.');
    const packs = el('div', 'bar', w);
    for (const id of PACK_IDS) {
      const pk = KILL_PACKS[id];
      const btn = el('button', 'pack', packs, pk.label);
      btn.type = 'button';
      btn.dataset.act = `kill-sound-${id}`;
      btn.style.setProperty('--pc', pk.color);
      btn.classList.toggle('on', (s.killSound ?? 'neon') === id);
      btn.addEventListener('click', () => {
        s.killSound = id;
        saveSettings(s);
        const audio = this.ctx.peek?.('audio');
        audio?.setKillPack?.(id);
        // preview: a 1st kill, then the 5th
        audio?.confirm?.('kill', { level: 1, pack: id });
        setTimeout(() => audio?.confirm?.('kill', { level: 5, pack: id }), 650);
        this.render();
      });
    }

    el('h3', null, w, 'KNIFE');
    el('div', 'note', w, 'Looks only: every knife hits the same.');
    const knives = el('div', 'bar', w);
    for (const id of KNIFE_SKIN_IDS) {
      const btn = el('button', 'pack', knives, id.toUpperCase());
      btn.type = 'button';
      btn.dataset.act = `knife-skin-${id}`;
      btn.style.setProperty('--pc', id === 'karambit' ? '#3df2ff' : id === 'butterfly' ? '#9b6bff' : '#c9d1d9');
      btn.classList.toggle('on', (s.knifeSkin ?? 'combat') === id);
      btn.addEventListener('click', () => {
        s.knifeSkin = id;
        saveSettings(s);
        this.ctx.peek?.('melee')?.setSkin?.(id);
        this.ctx.peek?.('party')?.skinsChanged?.();
        this.render();
      });
    }

    el('h3', null, w, 'KEYBOARD');
    el('div', 'note', w, 'Tap an action, then press the new key. Esc cancels.');
    this._leanMode(w, 'keys', 'Lean keys');
    for (const a of BINDABLE) {
      const r = el('div', 'row', w);
      el('span', null, r, ACTION_LABELS[a]);
      const b = el('button', null, r, (s.bindings[a] ?? []).map(keyLabel).join(' / ') || '—');
      b.type = 'button';
      b.dataset.act = `bind-${a}`;
      b.addEventListener('click', () => this._startCapture(a, b));
    }

    const bar = el('div', 'bar', w);
    const reset = el('button', null, bar, 'RESET KEYS');
    reset.type = 'button';
    reset.dataset.act = 'reset-keys';
    reset.addEventListener('click', () => {
      s.bindings = Object.fromEntries(Object.entries(DEFAULT_BINDINGS).map(([k, v]) => [k, [...v]]));
      this._commit();
      this.render();
    });
    const close = el('button', 'primary', bar, 'DONE');
    close.type = 'button';
    close.dataset.act = 'controls-done';
    close.addEventListener('click', () => {
      this.hide();
      this.on.onClose();
    });
  }

  _startCapture(action, btn) {
    this._stopCapture();
    btn.textContent = 'Press a key…';
    btn.classList.add('wait');
    const onKey = (e) => {
      // capture phase + stop: the game must not also act on this key
      e.preventDefault();
      e.stopImmediatePropagation();
      this._stopCapture();
      if (e.code !== 'Escape') {
        this.settings.bindings = rebind(this.settings.bindings, action, e.code);
        this._commit();
      }
      this.render();
    };
    this._capture = onKey;
    addEventListener('keydown', onKey, true);
  }

  _stopCapture() {
    if (this._capture) removeEventListener('keydown', this._capture, true);
    this._capture = null;
  }

  dispose() {
    this._stopCapture();
    this.root.remove();
    this.style.remove();
  }
}
