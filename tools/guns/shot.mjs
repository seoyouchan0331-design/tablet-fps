// Screenshots of tools/guns/view.html (vite dev server on 5174): node tools/guns/shot.mjs <out.png> "g=rifle&old=1" "g=smg&yaw=-1.2" ...
import { chromium } from 'playwright';
const [out, ...qs] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1200, height: 600 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
const shots = [];
for (const [i, q] of qs.entries()) {
  await p.goto(`http://127.0.0.1:5174/tools/guns/view.html?${q}`);
  const tris = await p.waitForFunction(() => window.__ready, null, { timeout: 60000 }).then((h) => h.jsonValue());
  await p.waitForTimeout(300);
  const f = out.replace('.png', `-${i}.png`);
  await p.screenshot({ path: f });
  console.log(f, q, 'tris', tris);
}
await b.close();
