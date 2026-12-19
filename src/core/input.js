/**
 * Input aggregation: keyboard, mouse (pointer-locked), and gamepad, exposed as
 * a stable per-frame snapshot so gameplay never touches raw DOM events.
 *
 * Edge queries (`pressed`, `released`) are valid only during the frame in which
 * the transition happened — read them in update(), not fixedUpdate().
 */

import { TouchState } from './touch.js';

export const ACTIONS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space', 'TouchJump'],
  crouch: ['ControlLeft', 'KeyC', 'TouchCrouch'],
  sprint: ['ShiftLeft', 'TouchSprint'],
  reload: ['KeyR', 'TouchReload'],
  dash: ['KeyV', 'TouchDash'],
  leanLeft: ['KeyQ', 'TouchLeanL'],
  leanRight: ['KeyE', 'TouchLeanR'],
  skill1: ['KeyZ', 'TouchSkill1'],
  skill2: ['KeyT', 'TouchSkill2'],
  ult: ['KeyG', 'TouchUlt'],
  fire: ['KeyF'],
  ads: ['KeyX'],
  swapWeapon: ['TouchSwap'], // touch only: 1 / 2 on a keyboard
  knife: ['Digit3', 'TouchKnife'],
  use: ['Digit4', 'TouchUse'], // bomb mode: hold to plant / defuse
  pause: ['Escape'],
};

/** Virtual codes the touch overlay presses; they stay bound whatever the keyboard map is. */
const TOUCH_CODES = {
  sprint: ['TouchSprint'], dash: ['TouchDash'], jump: ['TouchJump'], crouch: ['TouchCrouch'],
  reload: ['TouchReload'], swapWeapon: ['TouchSwap'], skill1: ['TouchSkill1'], skill2: ['TouchSkill2'], ult: ['TouchUlt'], knife: ['TouchKnife'], use: ['TouchUse'],
  leanLeft: ['TouchLeanL'], leanRight: ['TouchLeanR'],
};
const LEAN_TOUCH = ['TouchLeanL', 'TouchLeanR'];

/** Apply keyboard bindings (src/core/settings.js) to the live action map. */
export function setBindings(bindings) {
  for (const [action, codes] of Object.entries(bindings)) {
    if (!Array.isArray(codes)) continue;
    ACTIONS[action] = [...codes, ...(TOUCH_CODES[action] ?? [])];
  }
}

/** The free cursor's edge turn: the band at each screen edge, and the turn at its outer limit (px of look per second). */
const EDGE_BAND = 0.08;
const EDGE_SPEED = 1100;

export class Input {
  constructor(canvas, config) {
    this.canvas = canvas;
    this.config = config;

    this.down = new Set(); // codes currently held
    this._pressed = new Set(); // went down this frame
    this._released = new Set(); // went up this frame
    this._pendingDown = new Set();
    this._pendingUp = new Set();

    /** Accumulated pointer delta for this frame, in radians after sensitivity. */
    this.look = { x: 0, y: 0 };
    this._rawLook = { x: 0, y: 0 };
    this.wheel = 0;
    this._pendingWheel = 0;

    this.pointerLocked = false;
    // No Pointer Lock API at all (Safari on iPad with a mouse or trackpad): the
    // free cursor looks from the start, and turns on at the screen's edge.
    this._lockRefused = !canvas?.requestPointerLock;
    this._lockAsked = 0; // when a lock was last asked for (0: none pending)
    this._cursor = { x: 0, y: 0, in: false }; // the free cursor, while over the game
    this._lastFrame = 0;
    this._uiOpen = false;
    this._lastTouch = -1e9;
    // The pointer type of the latest pointer event. Mouse events follow a pointer event of
    // their own kind, so this tells a real mouse from the mouse events a tap makes up; and
    // Safari on an iPad turns a mouse click into a touch as well (touchClickFromMouse).
    this._ptrType = '';
    this._ptrDownAt = -1e9;
    this._ptrDown = { type: '', x: 0, y: 0 };
    this._ptrBtnAt = [];
    /** Mouse buttons held (so touch fire syncing never lets go of a held mouse button). */
    this._mouseBtn = new Set();
    this._noCursor = false;
    this._uiCheck = 0;
    this.enabled = true;
    /** Set true by capture mode so scripted shots aren't fought by real input. */
    this.frozen = false;

    /** Touch-first device: on-screen controls drive look/fire/move. */
    this.touch = !!config.touch;
    this.touchState = new TouchState();
    this._touchSprint = false;
    /** This frame's touch look, already in radians (subset of `look`). */
    this.touchLook = { x: 0, y: 0 };
    this._adsToggled = false;
    /** Lean: -1 left, 0, +1 right, latched by a toggle press (touch or keys). */
    this._leanLatch = 0;
    /** 'hold' | 'toggle' per device (settings.lean); set from main.js / Controls. */
    this.leanModes = { touch: 'toggle', keys: 'hold' };

    this.gamepadIndex = null;
    this.stick = { moveX: 0, moveY: 0, lookX: 0, lookY: 0 };

    this._bound = {
      keydown: this._onKeyDown.bind(this),
      keyup: this._onKeyUp.bind(this),
      mousedown: this._onMouseDown.bind(this),
      mouseup: this._onMouseUp.bind(this),
      pointer: this._onPointer.bind(this),
      mousemove: this._onMouseMove.bind(this),
      wheel: this._onWheel.bind(this),
      lockchange: this._onLockChange.bind(this),
      lockerror: () => {
        // refused twice in a row (not just "too soon after Esc"): the page may
        // never capture the mouse here; look with the free cursor instead
        this._lockAsked = 0;
        this._lockErrors = (this._lockErrors ?? 0) + 1;
        if (this._lockErrors >= 2) this._lockRefused = true;
      },
      touchstart: () => {
        this._lastTouch = performance.now();
      },
      mouseout: (e) => {
        if (!e.relatedTarget) this._cursor.in = false; // left the window
      },
      blur: this._onBlur.bind(this),
      contextmenu: (e) => e.preventDefault(),
    };
  }

  attach() {
    addEventListener('keydown', this._bound.keydown);
    addEventListener('keyup', this._bound.keyup);
    addEventListener('mousedown', this._bound.mousedown);
    addEventListener('mouseup', this._bound.mouseup);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) addEventListener(t, this._bound.pointer, { capture: true, passive: true });
    if (!document.getElementById('ow-nocursor-css')) {
      const st = document.createElement('style');
      st.id = 'ow-nocursor-css';
      st.textContent = '.ow-nocursor, .ow-nocursor * { cursor: none !important; }';
      document.head.appendChild(st);
    }
    addEventListener('mousemove', this._bound.mousemove);
    addEventListener('wheel', this._bound.wheel, { passive: true });
    addEventListener('blur', this._bound.blur);
    document.addEventListener('mouseout', this._bound.mouseout);
    document.addEventListener('pointerlockchange', this._bound.lockchange);
    document.addEventListener('pointerlockerror', this._bound.lockerror);
    addEventListener('touchstart', this._bound.touchstart, { passive: true, capture: true });
    this.canvas.addEventListener('contextmenu', this._bound.contextmenu);
  }

  detach() {
    removeEventListener('keydown', this._bound.keydown);
    removeEventListener('keyup', this._bound.keyup);
    removeEventListener('mousedown', this._bound.mousedown);
    removeEventListener('mouseup', this._bound.mouseup);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) removeEventListener(t, this._bound.pointer, { capture: true });
    document.documentElement.classList.remove('ow-nocursor');
    removeEventListener('mousemove', this._bound.mousemove);
    removeEventListener('wheel', this._bound.wheel);
    removeEventListener('blur', this._bound.blur);
    document.removeEventListener('mouseout', this._bound.mouseout);
    document.removeEventListener('pointerlockchange', this._bound.lockchange);
    document.removeEventListener('pointerlockerror', this._bound.lockerror);
    removeEventListener('touchstart', this._bound.touchstart, { capture: true });
    this.canvas.removeEventListener('contextmenu', this._bound.contextmenu);
  }

  /**
   * True while something on screen wants clicks (a menu, a picker, a lobby):
   * any visible, clickable button or field. In play on a PC there is none
   * (the touch buttons are off), so the cursor stays free exactly when there
   * is something to click.
   */
  uiNeedsCursor() {
    for (const e of document.querySelectorAll('button, input, select, textarea')) {
      if (e.disabled) continue;
      if (e.closest('[data-hud]')) continue; // play's own buttons (touch controls, the DEV button) are not a menu
      if (!e.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (getComputedStyle(e).pointerEvents === 'none') continue; // a panel fading out
      return true;
    }
    return false;
  }

  requestPointerLock() {
    if (this.uiNeedsCursor()) return;
    if (!this.canvas.requestPointerLock) {
      this._lockRefused = true;
      return;
    }
    this._lockAsked = performance.now();
    // Chrome returns a promise that rejects if the document is not eligible
    // (headless capture, an iframe, a lock request too soon after an exit).
    // An unhandled rejection there shows up as a page error in the harness, so
    // swallow it: failing to lock is not a game error.
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* not eligible — keep running unlocked */
    }
  }

  _onKeyDown(e) {
    if (!this.enabled) return;
    if (e.repeat) return;
    // Let devtools/refresh through; swallow everything else the game binds.
    if (!e.metaKey && !e.ctrlKey) e.preventDefault();
    this._pendingDown.add(e.code);
  }

  _onKeyUp(e) {
    if (!this.enabled) return;
    this._pendingUp.add(e.code);
  }

  /**
   * A real mouse, not the mouse events a browser makes up after a tap. On a
   * tablet with a mouse or trackpad both work: touch on the screen controls,
   * the mouse captured for look and fire like on a PC.
   */
  _realMouse(e) {
    if (this._ptrType) return this._ptrType === 'mouse';
    if (e.sourceCapabilities?.firesTouchEvents) return false;
    return performance.now() - this._lastTouch > 900;
  }

  /**
   * A mouse button goes down on its pointerdown: Safari on an iPad may never send the
   * mousedown (its click also becomes a touch, which the touch controls cancel). The
   * mousedown still counts for a second button pressed while one is held (pointer events
   * send no pointerdown for that).
   */
  _onPointer(e) {
    this._ptrType = e.pointerType || '';
    if (e.type === 'pointerdown') {
      this._ptrDownAt = performance.now();
      const d = this._ptrDown;
      d.type = e.pointerType || '';
      d.x = e.clientX;
      d.y = e.clientY;
      if (e.pointerType === 'mouse') this._mouseDown(e, true);
    } else if (e.type === 'pointerup' && e.pointerType === 'mouse') {
      this._onMouseUp(e);
    }
  }

  /**
   * Is this touch the one a mouse click on an iPad also makes? Only where the mouse just
   * went down, at the same spot: a finger that lands meanwhile (mouse to look and fire,
   * thumb on SWAP) is a real touch.
   */
  touchFromMouse(x, y) {
    const d = this._ptrDown;
    return d.type === 'mouse' && performance.now() - this._ptrDownAt < 400 &&
      Math.abs(x - d.x) < 6 && Math.abs(y - d.y) < 6;
  }

  _mouseDown(e, fromPointer) {
    if (!this.enabled) return;
    const b = e.button, now = performance.now();
    if (fromPointer) this._ptrBtnAt[b] = now;
    else if (now - (this._ptrBtnAt[b] ?? -1e9) < 500) return; // its pointerdown took it already
    if (!this.pointerLocked && !this._onGame(e.target)) return;
    if (!this.pointerLocked && b === 0) this.requestPointerLock();
    this._mouseBtn.add(b);
    this._pendingDown.add(`Mouse${b}`);
  }

  _onMouseDown(e) {
    if (!this.enabled || !this._realMouse(e)) return;
    this._mouseDown(e, false);
  }

  _onMouseUp(e) {
    if (!this.enabled || !this._realMouse(e)) return;
    this._mouseBtn.delete(e.button);
    this._pendingUp.add(`Mouse${e.button}`);
  }

  /** A point in the game itself (or the touch controls' open screen), never a button or panel. */
  _onGame(target) {
    return target === this.canvas || (!!target?.closest?.('[data-hud]') && !target.closest('button, .tb:not(.fire)'));
  }

  _onMouseMove(e) {
    if (!this.enabled || this.frozen) return;
    if (this.pointerLocked) {
      // movementX/Y is already relative and unaffected by cursor clamping.
      this._rawLook.x += e.movementX ?? 0;
      this._rawLook.y += e.movementY ?? 0;
      return;
    }
    // not captured: only where capture is refused for good (iPad Safari, an embed
    // that does not allow it), and only over the game itself, the cursor drives the look
    if (!this._lockRefused || !this._realMouse(e)) return;
    const c = this._cursor;
    const dx = Number.isFinite(e.movementX) ? e.movementX : c.in ? e.clientX - c.x : 0;
    const dy = Number.isFinite(e.movementY) ? e.movementY : c.in ? e.clientY - c.y : 0;
    c.x = e.clientX;
    c.y = e.clientY;
    c.in = this._onGame(e.target);
    if (!c.in) return;
    this._rawLook.x += dx;
    this._rawLook.y += dy;
  }

  /**
   * The free cursor can't move past the screen's edge, so held there it keeps
   * turning: faster the closer it is to the edge (pixels of look per second).
   */
  _edgeTurn(dt) {
    const c = this._cursor;
    if (!this._lockRefused || this.pointerLocked || !c.in || this._uiOpen) return;
    const w = innerWidth, h = innerHeight, bx = w * EDGE_BAND, by = h * EDGE_BAND;
    const ex = c.x < bx ? -(1 - c.x / bx) : c.x > w - bx ? 1 - (w - c.x) / bx : 0;
    const ey = c.y < by ? -(1 - c.y / by) : c.y > h - by ? 1 - (h - c.y) / by : 0;
    this._rawLook.x += ex * EDGE_SPEED * dt;
    this._rawLook.y += ey * EDGE_SPEED * 0.5 * dt;
  }

  _onWheel(e) {
    if (!this.enabled) return;
    this._pendingWheel += Math.sign(e.deltaY);
  }

  _onLockChange() {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (this.pointerLocked) {
      this._lockRefused = false;
      this._lockErrors = 0;
    }
    if (!this.pointerLocked) this._onBlur();
  }

  /** On-screen button press/release, mapped onto the same codes as the keyboard. */
  touchButton(code, down) {
    if (!this.enabled) return;
    (down ? this._pendingDown : this._pendingUp).add(code);
  }

  /** ADS on touch is a toggle (holding a button while aiming is awkward one-handed). */
  toggleAds(on = !this._adsToggled) {
    this._adsToggled = on;
    this.touchButton('Mouse2', on);
  }

  /** Touch lean button: in toggle mode a tap latches that side (tap again or the other side to change). */
  touchLean(side, down) {
    if (!this.enabled) return;
    if (this.leanModes.touch === 'toggle') {
      if (down) this._leanLatch = this._leanLatch === side ? 0 : side;
      return;
    }
    this.touchButton(side < 0 ? 'TouchLeanL' : 'TouchLeanR', down);
  }

  /** Current lean wish: -1 left, 0, +1 right. Call once per frame (update), it reads key edges. */
  lean() {
    const keyCodes = (a) => ACTIONS[a].filter((c) => !LEAN_TOUCH.includes(c));
    if (this.leanModes.keys === 'toggle') {
      for (const [a, side] of [['leanLeft', -1], ['leanRight', 1]]) {
        if (keyCodes(a).some((c) => this._pressed.has(c))) this._leanLatch = this._leanLatch === side ? 0 : side;
      }
    }
    const held = (a) => (this.leanModes.keys === 'hold' ? keyCodes(a).some((c) => this.down.has(c)) : false) ||
      this.down.has(a === 'leanLeft' ? 'TouchLeanL' : 'TouchLeanR');
    const h = (held('leanRight') ? 1 : 0) - (held('leanLeft') ? 1 : 0);
    return h !== 0 ? h : this._leanLatch;
  }

  /** Drop a latched lean (death, respawn, menus). */
  clearLean() {
    this._leanLatch = 0;
  }

  /** Losing focus must release every held key, or the player runs forever. */
  _onBlur() {
    this.touchState.cancelAll();
    this._cursor.in = false;
    this._mouseBtn.clear();
    this._adsToggled = false;
    this._leanLatch = 0;
    for (const code of this.down) this._pendingUp.add(code);
    this._rawLook.x = 0;
    this._rawLook.y = 0;
  }

  beginFrame() {
    this._pressed.clear();
    this._released.clear();

    for (const code of this._pendingDown) {
      if (!this.down.has(code)) {
        this.down.add(code);
        this._pressed.add(code);
      }
    }
    for (const code of this._pendingUp) {
      if (this.down.delete(code)) this._released.add(code);
    }
    this._pendingDown.clear();
    this._pendingUp.clear();

    const now = performance.now();
    const dt = this._lastFrame ? Math.min(0.1, (now - this._lastFrame) / 1000) : 0;
    this._lastFrame = now;
    // a lock request the browser neither granted nor refused: it never will
    if (this.pointerLocked) this._lockAsked = 0;
    else if (this._lockAsked && now - this._lockAsked > 800) {
      this._lockAsked = 0;
      this._bound.lockerror();
    }
    if (this._lockRefused && !this.pointerLocked && ++this._uiCheck >= 10) {
      this._uiCheck = 0;
      this._uiOpen = this.uiNeedsCursor();
    }
    if (!this.frozen) this._edgeTurn(dt);
    // the free cursor (no pointer lock: Safari on an iPad) hides in play, like a captured one
    const hide = this._lockRefused && !this.pointerLocked && !this._uiOpen && this._ptrType === 'mouse' && this._cursor.in;
    if (hide !== this._noCursor) {
      this._noCursor = hide;
      document.documentElement.classList.toggle('ow-nocursor', hide);
    }

    const s = this.config.sensitivity;
    this.look.x = this.frozen ? 0 : this._rawLook.x * s;
    this.look.y = this.frozen ? 0 : this._rawLook.y * s * (this.config.invertY ? -1 : 1);
    this._rawLook.x = 0;
    this._rawLook.y = 0;

    this.wheel = this._pendingWheel;
    this._pendingWheel = 0;

    this._pollGamepad();
    if (this.touch) this._applyTouch();
    // a panel with buttons came up while the mouse was captured: free it
    if (this.pointerLocked && ++this._uiCheck >= 10) {
      this._uiCheck = 0;
      if (this.uiNeedsCursor()) document.exitPointerLock?.();
    }
  }

  _applyTouch() {
    const ts = this.touchState;
    const d = ts.consume();
    this.touchLook.x = this.touchLook.y = 0;
    if (!this.frozen) {
      const k = this.config.touchSensitivity ?? 0.0045;
      this.touchLook.x = d.x * k;
      this.touchLook.y = d.y * k * (this.config.invertY ? -1 : 1);
      this.look.x += this.touchLook.x;
      this.look.y += this.touchLook.y;
    }
    // Same path as the gamepad left stick (moveY is screen-down positive).
    this.stick.moveX += ts.axis.x;
    this.stick.moveY -= ts.axis.y;
    // Fire / sprint as held virtual codes so pressed/released edges still work.
    // a FIRE tap that came and went between two frames still counts as one frame held
    const tap = ts.fireTap;
    ts.fireTap = false;
    this._syncHeld('Mouse0', ts.fire || tap || this._mouseBtn.has(0));
    this._syncHeld('TouchSprint', ts.sprint);
    const altTap = ts.altTap;
    ts.altTap = false;
    this._syncHeld('TouchAlt', ts.alt || altTap);
  }

  _syncHeld(code, want) {
    const has = this.down.has(code);
    if (want && !has) {
      this.down.add(code);
      this._pressed.add(code);
    } else if (!want && has) {
      this.down.delete(code);
      this._released.add(code);
    }
  }

  endFrame() {}

  _pollGamepad() {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = pads[this.gamepadIndex ?? 0] ?? pads.find(Boolean);
    if (!pad) {
      this.stick.moveX = this.stick.moveY = this.stick.lookX = this.stick.lookY = 0;
      return;
    }
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    this.stick.moveX = dz(pad.axes[0] ?? 0);
    this.stick.moveY = dz(pad.axes[1] ?? 0);
    // Cubic response curve on the look stick — fine aim near centre, fast flicks at the edge.
    const curve = (v) => Math.sign(v) * Math.abs(v) ** 2.4;
    this.stick.lookX = curve(dz(pad.axes[2] ?? 0));
    this.stick.lookY = curve(dz(pad.axes[3] ?? 0));
  }

  /** True while any key bound to `action` is held. */
  action(name) {
    const codes = ACTIONS[name];
    if (!codes) return false;
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }

  actionPressed(name) {
    const codes = ACTIONS[name];
    if (!codes) return false;
    for (const c of codes) if (this._pressed.has(c)) return true;
    return false;
  }

  held(code) {
    return this.down.has(code);
  }

  pressed(code) {
    return this._pressed.has(code);
  }

  released(code) {
    return this._released.has(code);
  }

  get fire() {
    return this.down.has('Mouse0') || this.action('fire');
  }

  get firePressed() {
    return this._pressed.has('Mouse0') || this.actionPressed('fire');
  }

  get ads() {
    return this.down.has('Mouse2') || this.down.has('TouchAlt') || this.action('ads');
  }

  /** Normalised WASD + left-stick movement, clamped to the unit disc so
   *  diagonals aren't faster than cardinals. */
  moveVector(out = { x: 0, y: 0 }) {
    let x = (this.action('right') ? 1 : 0) - (this.action('left') ? 1 : 0);
    let y = (this.action('forward') ? 1 : 0) - (this.action('back') ? 1 : 0);
    x += this.stick.moveX;
    y -= this.stick.moveY;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    out.x = x;
    out.y = y;
    return out;
  }
}
