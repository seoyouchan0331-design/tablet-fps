import { DevPanel, devEnabled } from './dev/panel.js';
import { Engine } from './core/engine.js';
import { createConfig, detectTouch, pickDefaultQuality } from './core/config.js';
import { loadSettings } from './core/settings.js';
import { setBindings } from './core/input.js';

import { RenderSystem } from './render/index.js';
import { LiteRenderSystem } from './render/lite.js';
import { MaterialSystem } from './materials/index.js';
import { SkySystem } from './sky/index.js';
import { ArenaSystem } from './arena/index.js';
import { PracticeSystem } from './practice/index.js';
import { OpponentSystem } from './opponent/index.js';
import { MatchSystem } from './match/index.js';
import { PartySystem } from './party/index.js';
import { StatsSystem } from './stats/index.js';
import { ShopSystem } from './shop/index.js';
import { ChatSystem } from './ui/chat.js';
import { UnstuckSystem } from './player/unstuck.js';
import { PickupSystem } from './world/healthpacks.js';
import { BarrierSystem } from './world/barrier.js';
import { GadgetSystem } from './world/gadgets.js';
import { OrbitalSystem } from './weapons/orbital.js';
import { KillcamSystem } from './match/replay.js';
import { PotgSystem } from './match/potg.js';
import { FriendsSystem } from './net/friends.js';
import { MeleeSystem } from './weapons/knife.js';
import { PhysicsSystem } from './physics/index.js';
import { PlayerSystem } from './player/index.js';
import { WeaponSystem } from './weapons/index.js';
import { GrenadeSystem } from './weapons/grenades.js';
import { FxSystem } from './fx/index.js';
import { BlastSystem } from './fx/blast.js';
import { UiSystem } from './ui/index.js';
import { DuelAudioSystem } from './audio/duel.js';

import { installShotApi } from './dev/shots.js';

// A long press anywhere (HUD, buttons, the game) must not open the browser's
// menu (copy / download / share): only text boxes keep it.
addEventListener('contextmenu', (e) => {
  if (!/^(INPUT|TEXTAREA)$/.test(e.target?.tagName ?? '')) e.preventDefault();
}, { capture: true });
import { prewarm } from './core/prewarm.js';
import { registerSkin, skinsFor } from './weapons/skins.js';

const params = new URLSearchParams(location.search);

// A page left open (or kept by an in-app browser) across a deploy asks for
// code chunks that no longer exist (their names change every build). When a
// lazily loaded chunk fails to load, reload once to pick up the new build.
const RELOAD_KEY = 'tfps-chunk-reload';
function reloadForNewBuild() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 30000) return false; // already tried: don't loop
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* no storage: reload anyway */
  }
  const u = new URL(location.href);
  u.searchParams.set('v', String(Date.now() % 1e8)); // past any cached copy of the page
  location.replace(u.toString());
  return true;
}
addEventListener('vite:preloadError', (e) => {
  if (reloadForNewBuild()) e.preventDefault?.();
});
addEventListener('unhandledrejection', (e) => {
  if (/dynamically imported module|Importing a module script failed|error loading dynamically imported/i.test(String(e.reason?.message ?? e.reason))) reloadForNewBuild();
});
globalThis.__reloadForNewBuild = reloadForNewBuild;

// Installable app (PWA): the service worker caches the game so the home-screen
// app opens fast, and keeps old builds' chunks so a stale page still loads.
// Not in tests (webdriver), inside a frame (claude.ai artifact) or over plain http.
const installable = !navigator.webdriver && window.top === window && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost');
if (installable) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
// Android Chrome offers an install prompt; keep it for the lobby's INSTALL APP button.
globalThis.__install = { prompt: null, standalone: matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true };
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  globalThis.__install.prompt = e;
  globalThis.__install.changed?.();
});
addEventListener('appinstalled', () => {
  globalThis.__install.prompt = null;
  globalThis.__install.standalone = true;
  globalThis.__install.changed?.();
});
const capture = params.get('capture') === '1';
// Deterministic shutter for the pixel gate: the engine does not schedule its own
// frames, the driver advances exactly N of them through window.__PUMP__. Opt-in,
// because tools that measure real frame pacing (tools/perf.mjs) need the loop to
// free-run. See the long comment in src/dev/shots.js.
const lockstep = capture && params.get('lockstep') === '1';

const touch = !capture && detectTouch(params);
const config = createConfig({
  quality: params.get('q') ?? pickDefaultQuality({ touch }),
  deterministic: capture,
  touch,
  // `?dynres=0` turns it off for A/B measurement on the device.
  dynamicResolution: !capture && (params.get('dynres') ?? '1') === '1',
});

// `?fast=1` — automated tests on a machine without a GPU: the same renderer,
// shaders and code paths, but far fewer pixels and a smaller shadow map so a
// software rasteriser can keep up. Never set by players.
if (params.get('fast') === '1') {
  config.q.pixelBudget = 3.2e5;
  config.q.shadowMapSize = 512;
}

// `?norender=1` — logic tests (walking routes, party rules, the laser): the
// game runs as usual but draws only one frame a second. On a machine without
// a GPU, drawing is most of the cost. Never set by players.
if (params.get('norender') === '1') config.norender = true;

// Per-device player settings: key bindings, touch layout, touch look speed.
const settings = capture ? null : loadSettings();
if (settings) {
  setBindings(settings.bindings);
  config.touchSensitivityBase = config.touchSensitivity;
  config.touchSensitivity *= settings.touch.lookSens;
}

const canvas = document.getElementById('game');

const engine = new Engine({ canvas, config });
if (settings) {
  engine.ctx.settings = settings;
  engine.ctx.input.leanModes = settings.lean;
}

// Registration order is irrelevant — Registry topo-sorts on static deps.
// Tablets get the lite forward renderer and no sky (see src/render/lite.js).
const lite = !!config.q.lite;
engine
  .add(lite ? LiteRenderSystem : RenderSystem)
  .add(MaterialSystem)
  .add(ArenaSystem)
  .add(PracticeSystem)
  .add(OpponentSystem)
  .add(PhysicsSystem)
  .add(PlayerSystem)
  .add(WeaponSystem)
  .add(GrenadeSystem)
  .add(FxSystem)
  .add(BlastSystem)
  .add(UiSystem)
  .add(DuelAudioSystem)
  .add(StatsSystem)
  .add(ShopSystem)
  .add(ChatSystem)
  .add(UnstuckSystem)
  .add(PickupSystem)
  .add(BarrierSystem)
  .add(GadgetSystem)
  .add(OrbitalSystem)
  .add(KillcamSystem)
  .add(PotgSystem)
  .add(MeleeSystem)
  .add(MatchSystem)
  .add(PartySystem)
  .add(FriendsSystem);
if (!lite) engine.add(SkySystem);

try {
  await engine.init();
} catch (err) {
  console.error('[boot] init failed', err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:0;padding:2rem;color:#f66;background:#000;
       font:12px/1.5 ui-monospace,monospace;overflow:auto;z-index:9999;white-space:pre-wrap">
BOOT FAILURE\n\n${err.stack ?? err.message}</pre>`
  );
  throw err;
}

const shotApi = installShotApi(engine, { capture, lockstep });

// Compile every shader permutation before the frame loop starts. Measured: without
// this, 86 programs compile lazily during play, up to 30 on one frame, producing
// 3.1-3.9 SECOND stalls. See src/core/prewarm.js.
//
// ON BY DEFAULT since the capture path was made frame-deterministic; opt out with
// `?prewarm=0`. It is now PROVEN pixel-neutral: `tools/baseline.mjs` with
// `--query=prewarm=0` vs `--query=prewarm=1` reports identical:true on all 11
// shots (0 changed pixels, maxDelta 0). The two things that previously made the
// ~1.4 s pre-warm spend look like a visual change were both boot-duration
// couplings OUTSIDE the subsystems: (1) the shutter frame index was latency-bound
// because the engine kept stepping through the driver's round trips — fixed by
// lockstep in src/dev/shots.js; (2) `will-change: transform` on the compass strip
// cached a composited-layer raster taken at a wall-clock-dependent moment — fixed
// in src/ui/style.js.
const warmup = params.get('prewarm') === '0' ? { ok: false, reason: 'disabled by ?prewarm=0' } : await prewarm(engine);
console.info('[boot] prewarm', warmup);
window.__PREWARM__ = warmup;

engine.start();

// Developer test panel (?dev=1, or window.__DEV__ in the dev artifact).
if (devEnabled(params)) new DevPanel(engine);

// Capture harness handshake: only flag ready once a frame has actually landed.
//
// BOOT_FRAMES is deliberately a frame COUNT, not a rAF race. In lockstep mode the
// engine has no loop of its own, so we hand-pump exactly this many frames and only
// then raise __READY__; the shot is therefore always applied at engine frame 3, no
// matter how long boot (or pre-warm) took in wall-clock terms.
const BOOT_FRAMES = 3;
if (lockstep) {
  await shotApi.pump(BOOT_FRAMES);
  window.__READY__ = true;
} else {
  let warm = 0;
  const readyProbe = () => {
    if (++warm >= BOOT_FRAMES) {
      window.__READY__ = true;
      return;
    }
    requestAnimationFrame(readyProbe);
  };
  requestAnimationFrame(readyProbe);
}

window.__ENGINE__ = engine;
// the skin registry, for tests and skin authoring in the console (looks only)
engine.skins = { registerSkin, skinsFor };

if (import.meta.hot) {
  import.meta.hot.dispose(() => engine.dispose());
}
