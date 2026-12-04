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
`;

let installed = false;
export function installTheme() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const st = document.createElement('style');
  st.dataset.theme = 'ui';
  st.textContent = CSS;
  document.head.prepend(st);
}
