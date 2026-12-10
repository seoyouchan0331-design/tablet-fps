/**
 * The UI's one look, shared by every screen (main menu, pause, scoreboard,
 * results...). Rules:
 *
 *   - fonts: Barlow Condensed (titles, buttons, labels, numbers) and Barlow
 *     (body text). Bundled in public/fonts (OFL), no network.
 *   - sizes: --fs-xl titles, --fs-l buttons / tabs, --fs-m rows, --fs-s labels.
 *   - colour means something: --go (lime) the one main action, --sel (cyan)
 *     selected / my team, --foe (orange) the other team, --bad (red) leave /
 *     danger, --ink white text, --mute secondary text. Nothing else glows.
 *   - surfaces: --panel (solid dark), --line (1px hairline). Square corners.
 *
 * Call installTheme() once; screens use the custom properties and the .ui-*
 * helper classes.
 */
const FONTS = [
  ['Barlow Condensed', 600, 'bc-600'], ['Barlow Condensed', 700, 'bc-700'], ['Barlow Condensed', 800, 'bc-800'],
  ['Barlow', 500, 'barlow-500'], ['Barlow', 600, 'barlow-600'], ['Barlow', 700, 'barlow-700'],
];

const CSS = `
${FONTS.map(([f, w, file]) => `@font-face { font-family: "${f}"; font-weight: ${w}; font-style: normal; font-display: swap; src: url("fonts/${file}.woff2") format("woff2"); }`).join('\n')}
:root {
  --ff-d: "Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif;
  --ff-b: "Barlow", "Helvetica Neue", Arial, sans-serif;
  --bg: #1a2130; --panel: rgba(22,28,40,.94); --panel-2: #232c3d; --line: rgba(255,255,255,.14); --line-2: rgba(255,255,255,.32);
  --ink: #f1f4f8; --mute: #94a0b4; --dim: #5f6a7d;
  --go: #d8f34c; --go-ink: #141a06; --sel: #3fd8f2; --foe: #ff8a3d; --bad: #ff4d4d; --gold: #ffd35a;
  --fs-xl: 44px; --fs-l: 22px; --fs-m: 17px; --fs-s: 13px;
}
@media (max-height: 560px) { :root { --fs-xl: 30px; --fs-l: 16px; --fs-m: 14px; --fs-s: 11px; } }
.ui-btn { appearance: none; border: 1px solid var(--line-2); background: rgba(22,28,40,.82); color: var(--ink); border-radius: 0;
  font: 700 var(--fs-l)/1 var(--ff-d); letter-spacing: .06em; text-transform: uppercase; padding: 0 22px; min-height: 52px; cursor: pointer; }
.ui-btn:active { transform: translateY(1px); filter: brightness(1.15); }
.ui-btn.go { background: var(--go); border-color: var(--go); color: var(--go-ink); font-weight: 800; }
.ui-btn.bad { border-color: rgba(255,77,77,.6); color: var(--bad); }
.ui-btn:disabled { opacity: .4; cursor: default; }
.ui-lbl { font: 700 var(--fs-s)/1 var(--ff-d); letter-spacing: .18em; text-transform: uppercase; color: var(--mute); }
/* screen changes: the curtain (menu -> match, match -> menu) */
.ui-curtain { position: fixed; inset: 0; z-index: 90; pointer-events: none; overflow: hidden; }
.ui-curtain .ghost { position: absolute; inset: 0; }
.ui-curtain .dark { position: absolute; inset: 0; background: linear-gradient(180deg, #141a26, #1a2130 55%, #121722); }
.ui-curtain .card { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.ui-curtain .card b { font: 800 clamp(40px, 8vw, 96px)/1 var(--ff-d); letter-spacing: .04em; color: var(--ink); }
.ui-curtain .card span { font: 700 var(--fs-l)/1 var(--ff-d); letter-spacing: .3em; color: var(--sel); }
.ui-curtain .card i { display: block; height: 4px; width: min(420px, 60vw); background: var(--go); transform-origin: left center; }
`;

const EASE = 'cubic-bezier(.2,.8,.2,1)';
/** False when the player asked for less motion (or there is no Web Animations API). */
export function motionOk() {
  if (typeof document === 'undefined' || !document.body?.animate) return false;
  return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * New screen content slides up into place, one block after another.
 * @param {Iterable<Element>} els
 * @param {{dy?:number, dx?:number, step?:number, ms?:number, delay?:number}} [o]
 */
export function enter(els, { dy = 14, dx = 0, step = 40, ms = 280, delay = 0 } = {}) {
  if (!motionOk()) return;
  let i = 0;
  for (const e of els) {
    if (!e?.animate || e.hidden) continue;
    e.animate([{ opacity: 0, transform: `translate(${dx}px, ${dy}px)` }, { opacity: 1, transform: 'none' }],
      { duration: ms, delay: delay + i++ * step, easing: EASE, fill: 'backwards' });
  }
}

let curtainEl = null;
function curtainRoot() {
  curtainEl?.remove();
  curtainEl = document.createElement('div');
  curtainEl.className = 'ui-curtain';
  curtainEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(curtainEl);
  return curtainEl;
}

/**
 * Leaving a screen for the game: the screen (moved here as a ghost) zooms
 * away into a dark card with the title, which holds while the map loads,
 * then fades to show the game. Never takes clicks.
 * @param {{from?:Element, title?:string, sub?:string}} o
 */
export function curtainOut({ from = null, title = '', sub = '' } = {}) {
  if (!motionOk()) return;
  const C = curtainRoot();
  let ghost = null;
  if (from && from.childNodes.length) {
    ghost = document.createElement('div');
    ghost.className = `ghost ${from.className}`;
    ghost.hidden = false;
    ghost.append(...from.childNodes);
    for (const e of ghost.querySelectorAll('[data-act],[id]')) { e.removeAttribute('data-act'); e.removeAttribute('id'); }
    ghost.inert = true;
    C.appendChild(ghost);
  }
  const dark = document.createElement('div');
  dark.className = 'dark';
  C.appendChild(dark);
  const card = document.createElement('div');
  card.className = 'card';
  if (title) {
    const b = document.createElement('b');
    b.textContent = title;
    card.appendChild(b);
  }
  if (sub) {
    const s = document.createElement('span');
    s.textContent = sub;
    card.appendChild(s);
  }
  card.appendChild(document.createElement('i'));
  C.appendChild(card);
  ghost?.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
  dark.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1300, easing: 'ease-in-out', fill: 'forwards' });
  for (const [k, e] of [...card.children].entries()) {
    e.animate([{ opacity: 0, transform: e.tagName === 'I' ? 'scaleX(0)' : 'translateX(-40px)' }, { opacity: 1, transform: 'none', offset: 0.35 },
      { opacity: 1, transform: 'none', offset: 0.75 }, { opacity: 0, transform: e.tagName === 'I' ? 'none' : 'translateX(40px)' }],
    { duration: 1250, delay: 120 + k * 50, easing: EASE, fill: 'both' });
  }
  const me = C;
  setTimeout(() => { if (curtainEl === me) { me.remove(); curtainEl = null; } }, 1500);
}

/** Back to a menu from the game: dark first, fading to the new screen. */
export function curtainIn() {
  if (!motionOk()) return;
  const C = curtainRoot();
  const dark = document.createElement('div');
  dark.className = 'dark';
  C.appendChild(dark);
  dark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => { if (curtainEl === C) { C.remove(); curtainEl = null; } }, 480);
}

let installed = false;
export function installTheme() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const st = document.createElement('style');
  st.dataset.theme = 'ui';
  st.textContent = CSS;
  document.head.prepend(st);
}
