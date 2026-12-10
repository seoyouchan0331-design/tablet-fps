// A skin's shot effects in the practice range (dev server on 5174): node tools/guns/fxshot.mjs <out-prefix> [gun] [skin] [metres]
// Stands `metres` from the dummy, holds the trigger and takes a few frames mid-burst.
import { chromium, devices } from 'playwright';
const [out, gun = 'rifle', skin = 'default', metres = '12'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
await p.goto('http://127.0.0.1:5174/?fast=1&dev=1', { waitUntil: 'commit' });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 600000, polling: 2000 });
await p.waitForSelector('[data-act=practice]', { timeout: 30000 });
await p.evaluate(() => document.querySelector('[data-act=practice]').click());
await p.waitForTimeout(400);
await p.evaluate((g) => { const c = [...document.querySelectorAll('.ow-loadout .card')].find((c) => c.textContent.toLowerCase().includes(g)); c?.click(); document.querySelector('.ow-loadout .start').click(); }, gun);
await p.waitForTimeout(2500);
await p.evaluate(([g, s]) => {
  const c = window.__ENGINE__.ctx;
  c.settings.weaponSkins = { ...c.settings.weaponSkins, [g]: s };
  c.peek('weapons').setSkin(g, s);
  const pr = c.peek('practice'); pr.update = (dt) => pr.avatar.tick(dt); // hold the dummy still
}, [gun, skin]);
await p.waitForTimeout(1500);
const spot = await p.evaluate((m) => {
  const e = window.__ENGINE__; const pl = e.ctx.peek('player');
  const a = e.ctx.peek('practice').avatar.position;
  const ph = e.ctx.peek('physics'); const V = pl.position.constructor;
  for (let k = 0; k < 24; k++) {
    const ang = (k / 24) * Math.PI * 2; const x = a.x + Math.cos(ang) * m, z = a.z + Math.sin(ang) * m;
    const gy = e.ctx.peek('world').groundHeight(x, z);
    if (ph.lineOfSight(new V(x, gy + 1.6, z), new V(a.x, a.y + 1.15, a.z))) { pl.movement.teleport(x, gy + 0.03, z); return true; }
  }
  return false;
}, +metres);
if (!spot) console.log('no clear spot');
const aim = () => p.evaluate(() => {
  const e = window.__ENGINE__; const pl = e.ctx.peek('player'); const a = e.ctx.peek('practice').avatar.position;
  const eye = pl.eyePosition; const dx = a.x - eye.x, h = a.y + 1.1 - eye.y, dz = a.z - eye.z;
  pl.movement.yaw = Math.atan2(-dx, -dz) + 0.06; pl.movement.pitch = Math.atan2(h, Math.hypot(dx, dz));
});
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('weapons').canFire(), null, { timeout: 30000 });
await aim();
await p.waitForTimeout(300);
await p.keyboard.down('KeyF');
for (let i = 0; i < 4; i++) {
  await p.waitForTimeout(110 + i * 40);
  await aim();
  await p.screenshot({ path: `${out}-${i}.png` });
}
await p.keyboard.up('KeyF');
await b.close();
