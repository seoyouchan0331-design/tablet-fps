// First-person look at a gun in the practice range (dev server on 5174): node tools/guns/fp.mjs <out-prefix> [gun] [old|-] [skin]
import { chromium, devices } from 'playwright';
const [out, gun = 'rifle', oldArg, skin] = process.argv.slice(2);
const old = oldArg && oldArg !== '-';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
if (old) await p.addInitScript(() => { globalThis.__noSculpt = true; });
await p.goto('http://127.0.0.1:5174/?fast=1', { waitUntil: 'commit' });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 600000, polling: 2000 });
await p.waitForSelector('[data-act=practice]', { timeout: 30000 });
await p.evaluate(() => document.querySelector('[data-act=practice]').click());
await p.waitForTimeout(400);
await p.evaluate((g) => { const c = [...document.querySelectorAll('.ow-loadout .card')].find((c) => c.textContent.toLowerCase().includes(g)); c?.click(); document.querySelector('.ow-loadout .start').click(); }, gun);
await p.waitForTimeout(2500);
if (skin) { await p.evaluate(([g, s]) => window.__ENGINE__.ctx.peek('weapons').setSkin(g, s), [gun, skin]); await p.waitForTimeout(800); }
if (gun === 'pistol') { await p.keyboard.press('KeyZ'); await p.waitForTimeout(1500); }
await p.screenshot({ path: `${out}-hip.png` });
await p.evaluate(() => { const e = window.__ENGINE__; const pl = e.ctx.peek('player'); pl.yaw = (pl.yaw ?? 0) + 1.2; });
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}-hip2.png` });
await p.keyboard.down('KeyX');
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}-ads.png` });
await b.close();
