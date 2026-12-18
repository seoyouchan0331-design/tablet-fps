/**
 * Shotgun + sniper + duel audio (iPad emulation, practice range):
 *   shotgun  one trigger pull = several pellets landing on the dummy
 *   sniper   scoping zooms the camera and shows the scope picture
 *   audio    shots and footsteps reach the new audio system, nothing else runs
 *   CHROME_PATH=/opt/pw-browsers/chromium node tools/weapons-e2e.mjs [--port=4173]
 */
import { chromium, devices } from 'playwright';
import { ipad, gameUrl } from './lib/env.mjs';
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) ?? '--port=4173').split('=')[1]);
let failed = false;
const fail = (m) => { console.error('FAIL', m); failed = true; };
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext(ipad());
const p = await ctx.newPage();
p.on('pageerror', (e) => fail('page error ' + String(e).slice(0, 200)));
const frames = (n) => p.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
await p.goto(gameUrl(`http://127.0.0.1:${PORT}/`), { waitUntil: 'commit' });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 600000, polling: 2000 });
await p.waitForSelector('[data-act=practice]', { timeout: 30000 });
await p.evaluate(() => document.querySelector('[data-act=practice]').click());
await p.waitForTimeout(400);
const cards = await p.evaluate(() => [...document.querySelectorAll('.ow-loadout .card b')].map((x) => x.textContent));
console.log('loadout cards', cards.join(', '));
if (!cards.includes('SHOTGUN') || !cards.includes('SNIPER')) fail('new guns missing from the picker');
await p.evaluate(() => { [...document.querySelectorAll('.ow-loadout .card')].find((c) => c.textContent.includes('SHOTGUN')).click(); document.querySelector('.ow-loadout .start').click(); });
await p.waitForTimeout(1500);
await p.mouse.click(5, 5); // a gesture: starts audio
await p.keyboard.press('Shift'); // keydown gesture too
await frames(10);

const setup = await p.evaluate(() => {
  const e = window.__ENGINE__; const pl = e.ctx.peek('player');
  window.__hits = 0; window.__fires = 0;
  e.ctx.events.on('damage:dealt', (ev) => { if (ev.target?.isAvatar) window.__hits++; });
  e.ctx.events.on('weapon:fire', () => window.__fires++);
  { const pr = e.ctx.peek('practice'); pr.update = (dt) => pr.avatar.tick(dt); } // hold the dummy still (still animating): its strafe can carry it behind cover
  const a = e.ctx.peek('practice').avatar.position;
  const ph = e.ctx.peek('physics'); const V = pl.position.constructor;
  // stand 5 m from the dummy with a clear line
  for (let k = 0; k < 16; k++) {
    const ang = (k / 16) * Math.PI * 2; const x = a.x + Math.cos(ang) * 5, z = a.z + Math.sin(ang) * 5;
    const gy = e.ctx.peek('world').groundHeight(x, z);
    if (ph.lineOfSight(new V(x, gy + 1.6, z), new V(a.x, a.y + 1.15, a.z))) { pl.movement.teleport(x, gy + 0.03, z); return { active: e.ctx.peek('weapons').activeId }; }
  }
  return { active: e.ctx.peek('weapons').activeId, noSpot: true };
});
console.log('setup', JSON.stringify(setup));
if (setup.active !== 'shotgun') fail('shotgun not drawn');
const aim = (dy = 1.1) => p.evaluate((dy) => {
  const e = window.__ENGINE__; const pl = e.ctx.peek('player'); const a = e.ctx.peek('practice').avatar.position;
  const eye = pl.eyePosition; const dx = a.x - eye.x, h = a.y + dy - eye.y, dz = a.z - eye.z;
  pl.movement.yaw = Math.atan2(-dx, -dz); pl.movement.pitch = Math.atan2(h, Math.hypot(dx, dz));
}, dy);
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('weapons').canFire(), null, { timeout: 30000 });
for (let i = 0; i < 4; i++) { await aim(); await frames(1); }
await p.keyboard.down('KeyF'); await frames(2); await p.keyboard.up('KeyF');
for (let i = 0; i < 20; i++) { await aim(); await frames(1); }
const sg = await p.evaluate(() => ({ fires: window.__fires, hits: window.__hits }));
console.log('shotgun one pull', JSON.stringify(sg));
// keep shooting until the dummy drops (a pull that lands 6 of 8 leaves it on 4 hp)
for (let n = 0; n < 4; n++) {
  const k = await p.evaluate(() => window.__AUDIO__.report().kills ?? 0);
  if (k > 0) break;
  await p.waitForFunction(() => window.__ENGINE__.ctx.peek('weapons').canFire(), null, { timeout: 30000 });
  await aim(); await p.keyboard.down('KeyF'); await frames(2); await p.keyboard.up('KeyF');
  for (let i = 0; i < 8; i++) { await aim(); await frames(1); }
}
await p.screenshot({ path: 'shots/kill-banner.png' });
const kb = await p.evaluate(() => ({
  count: window.__ENGINE__.ctx.peek('ui').killBanner.count ?? 0,
  title: document.querySelector('.ow-kb .t').textContent,
  pips: document.querySelectorAll('.ow-kb .pip.on').length,
  kills: window.__AUDIO__.report().kills ?? 0,
}));
console.log('kill banner', JSON.stringify(kb));
if (kb.count < 1 || kb.pips < 1) fail('kill banner not shown');
if (kb.kills < 1) fail('kill sound not played');
await p.waitForTimeout(600);
await p.screenshot({ path: 'shots/shotgun.png' });
if (sg.fires !== 1) fail(`one pull fired ${sg.fires} times`);
if (sg.hits < 4) fail(`only ${sg.hits} pellets landed at 5 m`);
if (sg.hits > 8) fail(`${sg.hits} hits from 8 pellets: a pellet counted twice`);

// ---- pump action: the forend works after a shot; shells go in one by one, and a pull fires out of it
const pump = await p.evaluate(async () => {
  const e = window.__ENGINE__; const w = e.ctx.peek('weapons'); const vm = w.viewmodel;
  const until = (f, ms) => new Promise((r) => { const t0 = performance.now(); const k = () => (f() || performance.now() - t0 > ms ? r(f()) : requestAnimationFrame(k)); k(); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cyc = []; const ins = [];
  e.ctx.events.on('weapon:cycle', (x) => cyc.push(x.phase));
  e.ctx.events.on('weapon:reload', (x) => x.phase === 'magin' && ins.push(performance.now()));
  await until(() => w.canFire(), 5000);
  const s = w.state; s.mag = 3; s.chambered = true; s.reserve = 20;
  const rest = vm.active.model.nodes.pumpRest.pos[2];
  let travel = 0, blocked = true;
  w.tryFire();
  const t0 = performance.now();
  while (performance.now() - t0 < 900) {
    travel = Math.max(travel, vm.active.parts.pump.position.z - rest);
    if (performance.now() - t0 < 500 && w.canFire()) blocked = false;
    await new Promise((r) => requestAnimationFrame(r));
  }
  const afterShot = { mag: s.mag, cyc: [...cyc], travel: +travel.toFixed(3), blocked };
  // a reload: shells in one at a time, then a pull fires out of it
  await until(() => w.canFire(), 3000);
  w.reload();
  await sleep(1150);
  const midReload = { reloading: w.reloading, mag: s.mag, shells: ins.length };
  const fired0 = w.stats.fired;
  w.tryFire();
  const interrupted = { fired: w.stats.fired - fired0, reloading: w.reloading };
  // dry: tube and chamber empty, a full reload ends with the pump chambering a round
  await until(() => !w.reloading && w._fireTimer <= 0, 3000);
  vm.stopClip(); s.mag = 0; s.chambered = false; s.reserve = 3; cyc.length = 0;
  w.reload();
  await until(() => s.chambered && cyc.includes('pumpfwd'), 4000);
  return { afterShot, midReload, interrupted, dry: { mag: s.mag, chambered: s.chambered, pumped: cyc.includes('pumpback') } };
});
console.log('pump', JSON.stringify(pump));
if (!pump.afterShot.cyc.includes('pumpback') || !pump.afterShot.cyc.includes('pumpfwd')) fail('no pump after the shot');
if (pump.afterShot.travel < 0.05) fail(`the forend moved ${pump.afterShot.travel} m`);
if (!pump.afterShot.blocked) fail('fired again before the pump was done');
if (!pump.midReload.reloading || pump.midReload.shells < 1 || pump.midReload.shells > 3) fail(`shells after 1.15 s: ${pump.midReload.shells}`);
if (pump.interrupted.fired !== 1 || pump.interrupted.reloading) fail('a pull did not fire out of the shell reload');
if (pump.dry.mag !== 2 || !pump.dry.chambered || !pump.dry.pumped) fail('a dry reload did not end with a pumped round');

// ---- sniper: scope view ---------------------------------------------------------
await p.evaluate(() => window.__ENGINE__.ctx.events.emit('loadout:set', { primary: 'sniper' }));
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('weapons').canFire(), null, { timeout: 30000 });
await p.waitForTimeout(400);
await p.screenshot({ path: 'shots/sniper.png' });
const fov0 = await p.evaluate(() => window.__ENGINE__.ctx.camera.fov);
await p.keyboard.down('KeyX');
await p.waitForTimeout(2200);
const sc = await p.evaluate(() => ({
  fov: window.__ENGINE__.ctx.camera.fov,
  overlay: getComputedStyle(document.querySelector('.ow-scope')).display,
  vm: window.__ENGINE__.ctx.viewScene.visible,
  ads: window.__ENGINE__.ctx.peek('weapons').adsProgress,
}));
console.log('sniper scoped', JSON.stringify({ fov0, ...sc }));
await p.screenshot({ path: 'shots/sniper-scope.png' });
if (!(sc.fov < fov0 * 0.45)) fail('sniper did not zoom');
if (sc.overlay !== 'block' || sc.vm) fail('scope picture not shown');
// one scoped shot: the camera recoil right after the shot, and how slowly it returns
const kick = await p.evaluate(() => new Promise((done) => {
  const e = window.__ENGINE__.ctx; const rig = e.peek('player').rig;
  const off = e.events.on('weapon:fire', () => {
    off?.();
    done({ peakDeg: (rig.recoilPitch.spring.value + rig.recoilPitch.residual) * 57.3, freq: rig.recoilPitch.spring.freq });
  });
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
  setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF' })), 50);
}));
console.log('sniper kick', JSON.stringify(kick));
if (!(kick.freq < 5)) fail('sniper recoil returns as fast as the rifle');
if (!(kick.peakDeg > 3)) fail(`sniper kick only ${kick.peakDeg.toFixed(2)} deg`);
await p.keyboard.up('KeyX');
await p.waitForTimeout(700);
const un = await p.evaluate(() => ({ overlay: getComputedStyle(document.querySelector('.ow-scope')).display, vm: window.__ENGINE__.ctx.viewScene.visible }));
if (un.overlay !== 'none' || !un.vm) fail('scope picture stuck after release');

// ---- kick shotgun: a shot into the floor is a jump, a flat shot a dash ---------
await p.evaluate(() => window.__ENGINE__.ctx.events.emit('loadout:set', { primary: 'kick' }));
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'kick' && w.canFire(); }, null, { timeout: 30000 });
const kickShot = (pitch) => p.evaluate(async (pt) => {
  const c = window.__ENGINE__.ctx; const m = c.peek('player').movement; const w = c.peek('weapons');
  // land first (the floor shot flies for seconds), then start from the range spawn
  for (let i = 0; i < 80 && !m.grounded; i++) await new Promise((r) => setTimeout(r, 50));
  c.peek('player').teleport(m.position.clone().set(0, m.eyeHeight, 12), Math.PI / 2);
  m.pitch = pt; m.yaw = Math.PI / 2; w.refillAll();
  await new Promise((r) => setTimeout(r, 400));
  const y0 = m.position.y, x0 = m.position.x, z0 = m.position.z;
  const ok = w.tryFire();
  let rise = 0;
  for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 25)); rise = Math.max(rise, m.position.y - y0); }
  await new Promise((r) => setTimeout(r, 900));
  return { ok, rise: +rise.toFixed(2), moved: +Math.hypot(m.position.x - x0, m.position.z - z0).toFixed(2) };
}, pitch);
const kAmmo = await p.evaluate(async () => {
  const w = window.__ENGINE__.ctx.peek('weapons'); w.refillAll();
  const full = w.ammo.mag; const hud = w.getHudState().ammo;
  let shots = 0;
  for (let i = 0; i < 6; i++) { if (w.tryFire()) shots++; await new Promise((r) => setTimeout(r, 400)); }
  return { full, hud, shots };
});
console.log('kick ammo', JSON.stringify(kAmmo));
if (kAmmo.full !== 3 || kAmmo.hud !== 3 || kAmmo.shots !== 3) fail(`kick shotgun should hold 3 shells ${JSON.stringify(kAmmo)}`);
const kj = await kickShot(-1.4);
const kd = await kickShot(0);
console.log('kick', JSON.stringify({ floor: kj, flat: kd }));
if (!kj.ok || kj.rise < 6) fail(`kick into the floor rose ${kj.rise} m`);
if (!kd.ok || kd.moved < 6) fail(`flat kick moved ${kd.moved} m`);

// ---- railgun: hold to charge, release fires a beam; a tap is a weak shot -------
await p.evaluate(() => window.__ENGINE__.ctx.events.emit('loadout:set', { primary: 'rail' }));
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'rail' && w.canFire(); }, null, { timeout: 30000 });
const railShot = (holdMs) => p.evaluate((ms) => new Promise((done) => {
  const c = window.__ENGINE__.ctx; const w = c.peek('weapons'); const fx = c.peek('fx');
  const beams0 = fx.beams.stats.fired; let peak = 0; let speed = 1;
  const tick = setInterval(() => { peak = Math.max(peak, w.charge); speed = Math.min(speed, w.moveScale); }, 20);
  const off = c.events.on('weapon:fire', (e) => {
    off?.(); clearInterval(tick);
    setTimeout(() => done({ charge: +e.charge.toFixed(2), peak: +peak.toFixed(2), beams: fx.beams.stats.fired - beams0, speed: +speed.toFixed(2) }), 50);
  });
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
  setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF' })), ms);
  setTimeout(() => { clearInterval(tick); done({ none: true, peak }); }, ms + 3000);
}), holdMs);
const rFull = await railShot(1300);
await p.waitForTimeout(1200);
const rTap = await railShot(60);
console.log('rail', JSON.stringify({ full: rFull, tap: rTap }));
if (rFull.none || rFull.charge < 0.95 || rFull.beams < 1) fail(`full rail charge ${JSON.stringify(rFull)}`);
if (!(rFull.speed < 0.8)) fail('charging did not slow the shooter');
if (rTap.none || rTap.charge > 0.3) fail(`tap rail ${JSON.stringify(rTap)}`);

// ---- execution beam: 20 ticks a second, heats up on target, triple damage under half hp ----
await p.evaluate(() => window.__ENGINE__.ctx.events.emit('loadout:set', { primary: 'beam' }));
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'beam' && w.canFire(); }, null, { timeout: 30000 });
await p.evaluate(() => {
  const e = window.__ENGINE__; const pl = e.ctx.peek('player'); const pr = e.ctx.peek('practice');
  pr.avatar.setAlive(true); pr.dummy.hp = 100;
  const a = pr.avatar.position; const ph = e.ctx.peek('physics'); const V = pl.position.constructor;
  for (let k = 0; k < 16; k++) {
    const ang = (k / 16) * Math.PI * 2; const x = a.x + Math.cos(ang) * 8, z = a.z + Math.sin(ang) * 8;
    const gy = e.ctx.peek('world').groundHeight(x, z);
    if (ph.lineOfSight(new V(x, gy + 1.6, z), new V(a.x, a.y + 1.15, a.z))) { pl.movement.teleport(x, gy + 0.03, z); pl.movement.velocity?.set?.(0, 0, 0); return; }
  }
});
await frames(4);
await p.evaluate(() => {
  window.__beam = []; const c = window.__ENGINE__.ctx; const pr = c.peek('practice');
  window.__beamOff = c.events.on('damage:dealt', (ev) => { if (ev.target === pr.dummy) window.__beam.push([+(c.time.elapsed).toFixed(2), +ev.amount.toFixed(1), pr.dummy.hp]); });
});
for (let i = 0; i < 4; i++) { await aim(1.0); await frames(1); }
await p.keyboard.down('KeyF');
const t0 = Date.now();
while (Date.now() - t0 < 1500) { await aim(1.0); await frames(1); }
await p.keyboard.up('KeyF');
const beam = await p.evaluate(() => { window.__beamOff(); const fx = window.__ENGINE__.ctx.peek('fx'); return { hits: window.__beam, beams: fx.beams.stats.fired }; });
console.log('beam', JSON.stringify({ n: beam.hits.length, first: beam.hits.slice(0, 3), last: beam.hits.slice(-3), beams: beam.beams }));
{
  const h = beam.hits;
  if (h.length < 6) fail(`beam landed only ${h.length} ticks`);
  else {
    if (!(h[0][1] < 12)) fail(`beam should start cool (${h[0][1]})`);
    if (!(Math.max(...h.map((x) => x[1])) >= 18)) fail('beam never ramped/executed past 18 a tick');
    if (h[h.length - 1][2] > 0) fail(`beam did not finish the dummy (hp ${h[h.length - 1][2]})`);
    const dur = h[h.length - 1][0] - h[0][0];
    console.log('beam time to kill', dur.toFixed(2), 's');
  }
}

// ---- TRI-STAR: FIRE throws three in a line, the aim button three in a fan; each star is drawn in flight ----
await p.evaluate(() => window.__ENGINE__.ctx.events.emit('loadout:set', { primary: 'star' }));
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'star' && w.canFire(); }, null, { timeout: 30000 });
const starRun = (alt) => p.evaluate((alt) => new Promise((done) => {
  const c = window.__ENGINE__.ctx; const w = c.peek('weapons'); const fx = c.peek('fx');
  const f0 = w.sim.stats.fired; const m0 = w.state.mag + (w.state.chambered ? 1 : 0); let drawn = 0;
  const tick = setInterval(() => { drawn = Math.max(drawn, fx.stars.stats.drawn); }, 5);
  if (alt) w._altFanThrow(w.current);
  else { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF' })), 40); }
  setTimeout(() => { clearInterval(tick); done({ fired: w.sim.stats.fired - f0, used: m0 - w.state.mag - (w.state.chambered ? 1 : 0), drawn }); }, 700);
}), alt);
const sv = await starRun(false);
await p.waitForTimeout(800);
const sf = await starRun(true);
console.log('star', JSON.stringify({ volley: sv, fan: sf }));
if (sv.fired !== 3 || sv.used !== 3) fail(`star volley ${JSON.stringify(sv)}`);
if (sf.fired !== 3 || sf.used !== 3) fail(`star fan ${JSON.stringify(sf)}`);
if (!(sv.drawn >= 1 && sf.drawn >= 2)) fail('stars not drawn in flight');

// ---- grapple revolver: the aim button throws the hook, the rope pulls the player in -----
await p.evaluate(() => { const w = window.__ENGINE__.ctx.peek('weapons'); w.setLoadout('rifle', 'hook'); w.setWeapon('hook'); });
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'hook' && w.canFire(); }, null, { timeout: 30000 });
const hook = await p.evaluate(() => new Promise((done) => {
  const c = window.__ENGINE__.ctx; const w = c.peek('weapons'); const pl = c.peek('player'); const m = pl.movement;
  const ph = c.peek('physics'); const THREE_V = pl.eyePosition.clone();
  pl.teleport(THREE_V.clone().set(0, m.eyeHeight, 12), 0); // back to the range spawn (the kick test throws us far)
  // face a wall 6..28 m away, a little above the eye
  let found = null;
  for (let i = 0; i < 24 && !found; i++) {
    const yaw = (i / 24) * Math.PI * 2; const pitch = 0.18;
    const d = THREE_V.clone().set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const h = ph.raycast(pl.eyePosition, d, 30, 3);
    if (h.hit && h.distance > 6 && h.distance < 28) found = { yaw, pitch, dist: h.distance };
  }
  if (!found) return done({ noWall: true, at: m.position.toArray().map((v) => +v.toFixed(1)), d: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const yaw = (i / 8) * Math.PI * 2; const h = ph.raycast(pl.eyePosition, THREE_V.clone().set(-Math.sin(yaw), 0.18, -Math.cos(yaw)).normalize(), 60, 3); return h.hit ? +h.distance.toFixed(1) : -1; }) });
  m.yaw = found.yaw; m.pitch = found.pitch;
  const g = w.grapple; const p0 = m.position.clone(); let ads = 0; let bit = false; let closest = Infinity;
  setTimeout(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyX' })), 60);
    const t = setInterval(() => {
      ads = Math.max(ads, w.adsProgress);
      if (g.state === 'pull') { bit = true; closest = Math.min(closest, m.position.distanceTo(g.anchor)); }
    }, 16);
    setTimeout(() => { clearInterval(t); done({ wall: +found.dist.toFixed(1), bit, moved: +m.position.distanceTo(p0).toFixed(2), state: g.state, why: g.stats.released, ads: +ads.toFixed(2), rope: g.stats.fired }); }, 3200);
  }, 300);
}));
console.log('hook', JSON.stringify(hook));
if (hook.noWall) fail(`no wall to hook in the range ${JSON.stringify(hook)}`);
else {
  if (!hook.bit) fail(`hook did not bite ${JSON.stringify(hook)}`);
  if (hook.moved < 2) fail(`grapple pulled only ${hook.moved} m`);
  if (hook.ads > 0.05) fail('the aim button aimed instead of hooking');
  if (hook.state === 'pull') fail('still hanging on the rope after 3 s');
}

// ---- SCRAPPER: the trigger lobs a bomb, the aim button throws a mine then sets it off ----
await p.evaluate(() => { const w = window.__ENGINE__.ctx.peek('weapons'); w.setLoadout('rocket'); w.setWeapon('rocket'); });
await p.waitForFunction(() => { const w = window.__ENGINE__.ctx.peek('weapons'); return w.activeId === 'rocket' && w.canFire(); }, null, { timeout: 30000 });
const scrap = await p.evaluate(async () => {
  const c = window.__ENGINE__.ctx; const w = c.peek('weapons'); const G = c.peek('grenades'); const m = c.peek('player').movement;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const kinds = []; const off = c.events.on('grenade:explode', (e) => kinds.push(e.kind));
  m.pitch = 0.3; const mag0 = w.ammo.mag;
  w.tryFire(); await sleep(60);
  const bomb = G.live.some((g) => g.kind === 'bomb'); const mag1 = w.ammo.mag;
  m.pitch = -1.2;
  const throwIt = G.mineButton(c.peek('player').eyePosition, new (m.position.constructor)(0, -1, 0.3).normalize());
  await sleep(500); const stuck = G.live.find((g) => g.kind === 'mine')?.rest === true;
  const det = G.mineButton(c.peek('player').eyePosition, new (m.position.constructor)(0, -1, 0));
  await sleep(1500); off();
  return { bomb, used: mag0 - mag1, throwIt, stuck, det, kinds, alt: w.current.altLabel };
});
console.log('scrapper', JSON.stringify(scrap));
if (!scrap.bomb || scrap.used !== 1) fail(`SCRAPPER did not lob a bomb ${JSON.stringify(scrap)}`);
if (scrap.throwIt !== 'throw' || !scrap.stuck || scrap.det !== 'det') fail(`SCRAPPER mine ${JSON.stringify(scrap)}`);
if (!scrap.kinds.includes('bomb') || !scrap.kinds.includes('mine')) fail(`SCRAPPER blasts ${JSON.stringify(scrap)}`);
if (scrap.alt !== 'MINE') fail('SCRAPPER alt label');

// ---- audio --------------------------------------------------------------------
await p.keyboard.down('KeyW'); await p.waitForTimeout(1200); await p.keyboard.up('KeyW');
const au = await p.evaluate(() => ({ ...window.__AUDIO__.report(), duel: typeof window.__AUDIO__._step === 'function' && !('ambience' in window.__AUDIO__) }));
console.log('audio', JSON.stringify(au));
if (!au.duel) fail('old audio engine still loaded');
if (!au.started) fail('audio did not start on a gesture');
if (au.shots < 1) fail('no gunshot played');
if (au.steps < 1) fail('no footstep played');
if (!(au.fileShots > 0)) fail('recorded gunshot files did not play');

await b.close();
console.log(failed ? 'WEAPONS FAILED' : 'WEAPONS OK');
process.exit(failed ? 1 : 0);
