/**
 * Developer panel (?dev=1): opens, loads every map, draws every gun, and the
 * feedback buttons run without errors. Screenshot: shots/dev-panel.png.
 *   CHROME_PATH=/opt/pw-browsers/chromium node tools/dev-e2e.mjs [--port=4173]
 */
import { chromium } from 'playwright';
import { ipad, gameUrl, logicUrl } from './lib/env.mjs';
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) ?? '--port=4173').split('=')[1]);
let failed = false;
const fail = (m) => { console.error('FAIL', m); failed = true; };
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext(ipad())).newPage();
p.on('pageerror', (e) => fail('page error ' + String(e).slice(0, 200)));
await p.goto(logicUrl(`http://127.0.0.1:${PORT}/?dev=1`), { waitUntil: 'commit' });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 600000, polling: 2000 });
await p.evaluate(() => document.querySelector('[data-act=practice]').click());
await p.waitForTimeout(400);
await p.evaluate(() => document.querySelector('.ow-loadout .start')?.click());
await p.waitForTimeout(600);
const click = (act) => p.evaluate((a) => document.querySelector(`[data-act="dev-${a}"]`)?.click(), act);
await p.evaluate(() => document.querySelector('.dev-btn').click());
for (const id of ['grid', 'lanes', 'blocks', 'town', 'field']) {
  await click(`map-${id}`);
  await p.waitForTimeout(300);
  const m = await p.evaluate(() => window.__ENGINE__.ctx.peek('world').mapId);
  if (m !== id) fail(`map ${id} not loaded (${m})`);
}
console.log('maps ok');
for (const id of ['rifle', 'smg', 'shotgun', 'sniper', 'pistol']) {
  await click(`weapon-${id}`);
  await p.waitForTimeout(200);
  if ((await p.evaluate(() => window.__ENGINE__.ctx.peek('weapons').activeId)) !== id) fail(`weapon ${id}`);
}
console.log('weapons ok');
for (const a of ['god', 'ammo', 'hitboxes', 'dummy-ahead', 'kill-3', 'kill-5', 'recap', 'killcam', 'speed-0.5', 'speed-1']) await click(a);
await p.waitForTimeout(1200);
const st = await p.evaluate(() => ({ hb: !!window.__DEVPANEL__._hb, frozen: window.__DEVPANEL__.flags.freeze, stats: document.querySelector('.dev-panel .stats')?.textContent }));
console.log('state', JSON.stringify(st));
if (!st.hb || !st.frozen) fail('hitboxes / dummy freeze not active');
await p.screenshot({ path: 'shots/dev-panel.png' });

// ---- FLY: up with jump held, along the look, no gravity; off again, it falls back ----
await click('fly');
const fly = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const mv = e.peek('player').movement; const inp = e.input;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const y0 = mv.position.y;
  const act = inp.action.bind(inp);
  inp.action = (a) => a === 'jump' || act(a); // hold jump
  await wait(800);
  inp.action = act;
  const y1 = mv.position.y;
  await wait(600); // released: it hangs there
  const y2 = mv.position.y, flag = mv.fly;
  return { y0: +y0.toFixed(2), y1: +y1.toFixed(2), y2: +y2.toFixed(2), flag };
});
console.log('fly', JSON.stringify(fly));
if (!fly.flag || !(fly.y1 - fly.y0 > 3) || Math.abs(fly.y2 - fly.y1) > 0.3) fail('FLY should rise with jump held and hang in the air');
await click('fly');
await p.waitForFunction(() => { const mv = window.__ENGINE__.ctx.peek('player').movement; return !mv.fly && mv.grounded; }, null, { timeout: 15000, polling: 200 })
  .catch(() => fail('FLY off should drop the player back to the ground'));

// ---- never trapped: inside a box, or out of the map, the player is moved back ----
for (const [what, place] of [
  ['inside a box', () => { const e = window.__ENGINE__.ctx; const b = e.peek('world').layout.boxes.find((x) => !x.wall && !x.floor && !x.deco && !x.hidden && !x.ramp && !x.ry && x.w > 1.5 && x.d > 1.5 && x.h > 2 && x.y - x.h / 2 < 0.05); const mv = e.peek('player').movement; mv.teleport(b.x, b.y - b.h / 2 + 0.1, b.z); const P = mv.position; const inside = !mv.character.checkCapsule(P.x, P.y + 0.02, P.z) || e.peek('unstuck').insideSolid(e.peek('world').layout, P.x, P.y + 0.5, P.z); return [b.x, b.z, b.w, b.h, inside ? 'inside' : 'clear?!']; }],
  ['under the map', () => { const mv = window.__ENGINE__.ctx.peek('player').movement; mv.teleport(3, -20, 3); return [3, 3, mv.position.y < -1 ? 'below' : 'not below?!']; }],
]) {
  const from = await p.evaluate(place);
  if (String(from.at(-1)).includes('?!')) fail(`the test did not put the player ${what}`);
  const ok = await p.waitForFunction(() => { const e = window.__ENGINE__.ctx; const mv = e.peek('player').movement; const P = mv.position; return P.y > -1 && mv.character.checkCapsule(P.x, P.y + 0.02, P.z) && !e.peek('unstuck').insideSolid(e.peek('world').layout, P.x, P.y + 0.5, P.z); }, null, { timeout: 20000, polling: 200 })
    .then(() => true).catch(() => false);
  const at = await p.evaluate(() => { const P = window.__ENGINE__.ctx.peek('player').movement.position; return [P.x.toFixed(1), P.y.toFixed(1), P.z.toFixed(1)]; });
  console.log(`${what} at ${from}: ${ok ? 'freed' : 'STILL STUCK'} -> ${at}`);
  if (!ok) fail(`player left ${what}`);
}

// ---- health pack (practice, CANAL): hurt, step on it, +50, and it's gone ---------
await click('map-canal');
await p.waitForTimeout(500);
const pack = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const pl = e.peek('player'); const pk = e.peek('pickups');
  pl.health.value = 40;
  pl.movement.teleport(0, -3.15, 0);
  const t0 = performance.now();
  while (performance.now() - t0 < 15000 && pl.health.value < 89) await new Promise((r) => setTimeout(r, 100));
  return { packs: pk.packs.length, health: pl.health.value, gone: !pk.ready(0) };
});
console.log('health pack:', JSON.stringify(pack));
if (pack.packs !== 3 || pack.health < 89 || !pack.gone) fail('the health pack did not heal (or did not go away)');

// ---- a grenade at the dummy hurts it (practice) --------------------------------
await click('map-grid');
await p.waitForTimeout(300);
await click('nade-dummy');
const nade = await p.waitForFunction(() => window.__ENGINE__.ctx.peek('practice').dummy.hp < 100 || !window.__ENGINE__.ctx.peek('practice').avatar.alive, null, { timeout: 60000, polling: 250 })
  .then(() => p.evaluate(() => window.__ENGINE__.ctx.peek('practice').dummy.hp)).catch(() => null);
console.log('dummy after a grenade:', nade);
if (nade == null) fail('a grenade at the dummy did no damage');

// ---- solo vs bots, offline ------------------------------------------------------
await click('solo-ffa');
await p.waitForFunction(() => { const P = window.__ENGINE__.ctx.peek('party'); return P.live === true && P.offline; }, null, { timeout: 120000, polling: 500 })
  .catch(() => fail('SOLO FFA did not start an offline match'));
const solo = await p.evaluate(() => { const P = window.__ENGINE__.ctx.peek('party'); return { bots: [...P.players.values()].filter((x) => x.bot).length, avatars: window.__ENGINE__.ctx.peek('opponent').party.size, map: window.__ENGINE__.ctx.peek('world').mapId }; });
console.log('solo', JSON.stringify(solo));
if (solo.bots !== 3 || solo.avatars !== 3) fail('solo match should have 3 bots on screen');
// lean: a bot's robot leans right -> its head hitbox moves ~0.3 m to its right
const lean = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party');
  const id = [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false).id;
  for (const bot of P._bots.values()) bot.update = () => ({}); // all held: a bot killing me mid-check spoils it
  P.hp[P.me] = 100;
  const av = e.peek('opponent').party.get(id).avatar;
  const side = () => {
    const h = av.head, yaw = av.root.rotation.y;
    const cx = (h.ax + h.bx) / 2 - av.position.x, cz = (h.az + h.bz) / 2 - av.position.z;
    return cx * Math.cos(yaw) - cz * Math.sin(yaw);
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(300);
  const s0 = side();
  av.setLean(1); av.setLean = () => {}; // hold it leaning against the network state
  await wait(900);
  const s1 = side();
  // my own lean: E held leans right; on touch a tap latches it (toggle)
  const inp = e.input, m = e.peek('player').movement;
  inp.touchLean(1, true); inp.touchLean(1, false);
  await wait(600);
  const latched = m.leanAmount, latchedIn = m.leanInput;
  inp.touchLean(1, true); inp.touchLean(1, false);
  await wait(600);
  return { s0: +s0.toFixed(3), s1: +s1.toFixed(3), latched: +latched.toFixed(2), latchedIn, offIn: m.leanInput };
});
console.log('lean', JSON.stringify(lean));
if (!(lean.s1 - lean.s0 > 0.2)) fail('a leaning robot should move its head hitbox to its side');
if (!(lean.latched > 0.3) || lean.latchedIn !== 1 || lean.offIn !== 0) fail('touch lean should latch on a tap and release on the next');
// killcam: killed by a bot -> a replay of the last ~2 s from that bot's eyes, with my ghost in view
const kc = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const O = e.peek('opponent');
  const id = [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false).id;
  delete P._bots.get(id).update; // let it move again (the lean check held it)
  await new Promise((r) => setTimeout(r, 2500)); // some history to replay
  P.hp[P.me] = 0; P._hostEvents(P.rules.kill(id, P.me).map((x) => (x.type === 'kill' ? { ...x, weapon: 'rifle', headshot: false } : x)));
  const K = e.peek('killcam');
  await new Promise((r) => setTimeout(r, 700));
  const k = O.get(id)._s, cam = e.camera.position;
  // a slow (loaded) page may have finished the replay already: then read what it showed
  const live = K.active, sn = K.seen ?? {};
  const mid = { active: live || K.started >= 1, camToKiller: live ? +Math.hypot(cam.x - k.x, cam.z - k.z).toFixed(2) : +(sn.camToKiller ?? 99).toFixed(2), camY: live ? +(cam.y - k.y).toFixed(2) : 1.6,
    ghost: live ? !!O._ghost?.avatar.root.visible : !!sn.ghost, killerHidden: !live || !O.get(id).avatar.root.visible, replayAt: !live || O.replayAt != null, tag: document.querySelector('.ow-killcam.on .tag')?.textContent };
  const t0 = performance.now();
  while (K.active && performance.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 100));
  return { ...mid, ended: !K.active, replayCleared: O.replayAt == null, vm: e.viewScene.visible };
});
console.log('killcam', JSON.stringify(kc));
if (!kc.active || kc.camToKiller > 0.5 || kc.camY < 0.9 || !kc.ghost || !kc.killerHidden || !kc.replayAt) fail('killcam should replay from the killer\'s eyes with my ghost in view');
if (!kc.ended || !kc.replayCleared || !kc.vm) fail('killcam should end and give the view back');
// my grenade at a bot's feet: the host's blast hurts it (and I get a hit marker)
const botHit = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party');
  const id = [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false).id;
  const b = P._bots.get(id); b.update = () => ({}); // hold it still
  let marker = false;
  e.events.on('damage:dealt', (x) => { if (x.confirmed && x.target?.remoteId === id && !x.killed) marker = true; });
  // dropped on the bot's side toward the middle of the map: never inside a wall it stands against
  const len = Math.hypot(b.x, b.z) || 1;
  e.peek('grenades').spawn({ gid: 'devbot', owner: 'me', origin: [b.x - (b.x / len) * 0.5, b.y + 0.4, b.z - (b.z / len) * 0.5], vel: [0, 0, 0] });
  const t0 = performance.now();
  while (performance.now() - t0 < 40000 && (P.hp[id] ?? 100) >= 100 && P.alive[id] !== false) await new Promise((r) => setTimeout(r, 200));
  return { id, hp: P.hp[id], alive: P.alive[id], marker, at: [b.x, b.y, b.z].map((v) => +v.toFixed(2)) };
});
console.log('bot after my grenade:', JSON.stringify(botHit));
if (botHit.hp >= 100 && botHit.alive !== false) fail("the host's own grenade did not hurt a bot");
// the knife: 3 takes it out; a slash at a bot in reach goes through the host's check and hurts it
const knife = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const M = e.peek('melee'); const pl = e.peek('player'); const mv = pl.movement;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // every bot held still (they would shoot each other, or walk out of reach, mid-check)
  for (const bot of P._bots.values()) bot.update = () => ({});
  const id = [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false && (P.hp[x.id] ?? 100) >= 60)?.id ?? [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false).id;
  P.hp[id] = 100;
  P.hp[P.me] = 100; pl.health.value = 100;
  const tap = async (code) => { e.input.touchButton(code, true); await wait(80); e.input.touchButton(code, false); };
  await tap('TouchKnife');
  await wait(700);
  const out = { id, active: M.active, hud: document.querySelector('.ow-ammo-name')?.textContent, gunHidden: !e.peek('weapons').viewmodel.anchor.visible, w: P._weaponId() };
  const r = P.ctx.peek('opponent').get(id); const at = r.avatar.position;
  // stand 1.2 m from it, facing its chest (from another side if cover or the
  // teleport spoils the line)
  const ph = e.peek('physics'); const cam = e.camera;
  const look = () => { cam.updateMatrixWorld(); const o = cam.position.clone().setFromMatrixPosition(cam.matrixWorld); const f = cam.position.clone().set(0, 0, -1).transformDirection(cam.matrixWorld); return ph.raycast(o, f, 3, ph.MASK.BULLET); };
  for (let i = 0; i < 4; i++) {
    const ang = Math.atan2(at.x, at.z) + i * 1.6;
    mv.teleport(at.x - Math.sin(ang) * 1.2, at.y + 0.05, at.z - Math.cos(ang) * 1.2);
    await wait(300);
    const eye = pl.eyePosition;
    mv.yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z)); mv.pitch = Math.atan2(at.y + 1.0 - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z));
    await wait(200);
    if (look().actor?.remoteId === id) break;
  }
  const hp0 = P.hp[id] ?? 100;
  { const h = look(); out.ray = [h.hit, +h.distance.toFixed(2), !!h.actor, h.actor?.remoteId]; out.at = [at.x, at.y, at.z].map((v) => +v.toFixed(2)); out.me = [mv.position.x, mv.position.y, mv.position.z].map((v) => +v.toFixed(2)); }
  await tap('KeyF'); // fire (touch FIRE drives Mouse0 itself)
  await wait(700);
  out.hp0 = hp0; out.hp1 = P.hp[id] ?? 100; out.hits = M.hits; out.swings = M.swings;
  await tap('TouchKnife'); // back to the gun
  await wait(300);
  out.back = !M.active && e.peek('weapons').viewmodel.anchor.visible;
  return out;
});
console.log('knife', JSON.stringify(knife));
if (!knife.active || knife.hud !== 'KNIFE' || !knife.gunHidden || knife.w !== 'knife') fail('3 / KNIFE should take the knife out instead of the gun');
if (!(knife.swings >= 1 && knife.hits >= 1 && knife.hp1 < knife.hp0)) fail('a knife slash in reach should hurt the bot (through the host)');
if (!knife.back) fail('KNIFE again should put it away for the gun');
// a skin with its own model: not in the main download; worn, it is fetched and swaps in
const gilded = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const W = e.peek('weapons');
  const key = () => W.viewmodel.weapons.get('rifle').model.modelKey;
  const before = key();
  e.settings.weaponSkins ??= {};
  e.settings.weaponSkins.rifle = 'gilded';
  W.setSkin('rifle', 'gilded');
  const t0 = performance.now();
  while (performance.now() - t0 < 20000 && key() !== 'rifle@gilded') await new Promise((r) => setTimeout(r, 100));
  const after = key();
  // its extras come with it: own shot fx, and with the rifle out a kill shows its own banner
  const was = W.activeId;
  W.setWeaponImmediate('rifle');
  const U = e.peek('ui'); const ex = U.killExtras();
  U.killFeedback(2, true);
  const banner = !!document.querySelector('.gk');
  const fx = !!W._shotFx('rifle');
  if (was && was !== 'rifle') W.setWeaponImmediate(was);
  delete e.settings.weaponSkins.rifle;
  W.setSkin('rifle', 'default');
  return { before, after, back: key(), extras: ex?.id ?? null, banner, fx, active: W.activeId };
});
console.log('skin model:', JSON.stringify(gilded));
if (gilded.before === 'rifle@gilded' || gilded.after !== 'rifle@gilded' || gilded.back === 'rifle@gilded') fail('the GILDED rifle model should download when worn and swap in');
if (gilded.extras !== 'gilded' || !gilded.banner || !gilded.fx) fail('the GILDED skin should bring its own kill banner and shot effects');
// the karambit skin brings its own motions (reverse grip, spins on the ring) and still cuts
const karam = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const M = e.peek('melee');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const tap = async (code) => { e.input.touchButton(code, true); await wait(80); e.input.touchButton(code, false); };
  M.setSkin('karambit');
  await tap('TouchKnife');
  await wait(1000);
  // a fresh, still bot 1.2 m ahead (the first may have died or moved)
  const P = e.peek('party'); const pl = e.peek('player'); const mv = pl.movement;
  // any live bot (the knife test before may have hurt them all): topped up so one cut cannot kill it
  const id = [...P.players.values()].find((x) => x.bot && P.alive[x.id] !== false && P._bots.get(x.id))?.id;
  P.hp[id] = 100;
  for (const bot of P._bots.values()) bot.update = () => ({});
  const at = P.ctx.peek('opponent').get(id).avatar.position;
  const ph = e.peek('physics'); const cam = e.camera;
  const look = () => { cam.updateMatrixWorld(); const o = cam.position.clone().setFromMatrixPosition(cam.matrixWorld); const f = cam.position.clone().set(0, 0, -1).transformDirection(cam.matrixWorld); return ph.raycast(o, f, 3, ph.MASK.BULLET); };
  // stand 1.2 m from it, facing its chest (again if the teleport did not take)
  for (let i = 0; i < 4; i++) {
    const ang = Math.atan2(at.x, at.z) + i * 1.6;
    mv.teleport(at.x - Math.sin(ang) * 1.2, at.y + 0.05, at.z - Math.cos(ang) * 1.2);
    await wait(300);
    const eye = pl.eyePosition;
    mv.yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z)); mv.pitch = Math.atan2(at.y + 1.0 - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z));
    await wait(200);
    if (look().actor?.remoteId === id) break;
  }
  const s0 = M.swings, h0 = M.hits;
  await tap('KeyF');
  await wait(40);
  const clip = M.clipName;
  await wait(700);
  const h = look();
  const out = { ray: [h.hit, +h.distance.toFixed(2), h.actor?.remoteId, id], skin: M.knife.userData.skin, clip, combo: M.set.combo, swung: M.swings - s0, hit: M.hits - h0, pivot: M.knife.userData.pivot.length() };
  await wait(600);
  await tap('KeyR'); // R (reload) inspects the knife
  await wait(60);
  out.rInspect = M.clipName;
  await tap('TouchKnife');
  await wait(300);
  M.setSkin('combat');
  return out;
});
console.log('karambit', JSON.stringify(karam));
// the GILDED knife: its model comes in a pack (the combat knife stands in until then), and with
// the knife out a kill uses the skin's own banner
const gk = await p.evaluate(async () => {
  const c = window.__ENGINE__.ctx; const M = c.peek('melee');
  c.settings.knifeSkin = 'gilded';
  M.setSkin('gilded');
  const t0 = performance.now();
  while (performance.now() - t0 < 20000 && !M.knife.userData.ready) await new Promise((r) => setTimeout(r, 100));
  const parts = []; M.knife.traverse((o) => o.isMesh && parts.push(o.name));
  M.equip(true);
  const ex = c.peek('ui').killExtras()?.id ?? null;
  // its inspect spins on the finger until something else plays
  await new Promise((r) => setTimeout(r, 900));
  M._play('inspect');
  await new Promise((r) => setTimeout(r, 2500));
  return { parts, ex, looping: M._clipName === 'inspect' && !!M._clip?.loop, speed: M._inspSpeed };
});
// pressing inspect again spins it faster (Y: the inspect key)
await p.keyboard.press('KeyY');
await p.waitForTimeout(300);
await p.keyboard.press('KeyY');
await p.waitForTimeout(300);
Object.assign(gk, await p.evaluate(async () => {
  const c = window.__ENGINE__.ctx; const M = c.peek('melee');
  const out = { still: M._clipName === 'inspect' && !!M._clip, faster: M._inspSpeed, rate: M._inspRate };
  M.equip(false);
  // the balisong keeps its own model (three moving parts)
  c.settings.knifeSkin = 'butterfly';
  M.setSkin('butterfly');
  out.bf = M.knife.userData.skin === 'butterfly' && !!M.knife.userData.handles?.a;
  c.settings.knifeSkin = 'combat';
  M.setSkin('combat');
  return out;
}));
console.log('gilded knife', JSON.stringify(gk));
if (!gk.looping || !gk.still || !(gk.faster > gk.speed)) fail('the GILDED inspect should loop until something else plays, faster for each press of inspect');
if (!gk.bf) fail('the butterfly knife should keep its own model');
if (!gk.parts.includes('knife-gold') || !gk.parts.includes('knife-glow') || gk.ex !== 'gilded') fail('the GILDED knife should download its model and bring its kill extras');
if (karam.skin !== 'karambit' || karam.clip !== 'slash1' || karam.combo.length !== 3 || !(karam.pivot > 0.04)) fail('the karambit should swing with its own motions about its ring');
if (karam.swung !== 1 || karam.hit < 1) fail('a karambit slash in reach should hit like the knife');
if (karam.rInspect !== 'inspect') fail('R should inspect the knife');
await click('party-kill');
// health packs in a match: the host decides (solo, offline: I am the host)
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
// a solo match: it starts once the map's files are downloaded (world.prepare), so wait for that map
const startSolo = async (opts) => {
  await p.evaluate((o) => window.__ENGINE__.ctx.peek('party').startSolo(o), opts);
  await p.waitForFunction((map) => { const e = window.__ENGINE__.ctx; return e.peek('party').phase === 'match' && e.peek('world').mapId === map; }, opts.map, { timeout: 120000, polling: 250 });
};
await startSolo({ mode: 'ffa', map: 'canal', bots: 1 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
const mp = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const pl = e.peek('player');
  P.hp[P.me] = 30; pl.health.value = 30;
  pl.movement.teleport(0, -3.15, 0);
  const t0 = performance.now();
  while (performance.now() - t0 < 15000 && P.hp[P.me] < 79) await new Promise((r) => setTimeout(r, 100));
  return { hp: P.hp[P.me], bar: pl.health.value };
});
console.log('health pack in a match:', JSON.stringify(mp));
if (mp.hp < 79 || mp.bar < 79) fail('the host did not heal me from the pack');
// a hard landing in a match goes through the host: a deadly drop is a real death
// (it used to empty only my own bar: dead here, alive to the host, no hook, no gun)
const fd = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const pl = e.peek('player');
  const deaths0 = P.stats?.[P.me]?.deaths ?? P.score?.[P.me]?.d ?? null;
  pl.movement.teleport(pl.position.x, pl.position.y + 70, pl.position.z);
  const t0 = performance.now();
  let sawHost = false;
  while (performance.now() - t0 < 12000) {
    if (P.alive[P.me] === false) sawHost = true;
    if (sawHost && P.alive[P.me] !== false && !pl.health.dead) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { sawHost, alive: P.alive[P.me], dead: pl.health.dead, hp: P.hp[P.me], bar: pl.health.value, deaths0 };
});
console.log('fall in a match:', JSON.stringify(fd));
if (!fd.sawHost) fail('a deadly fall in a match was not a death on the host');
if (fd.dead || fd.alive === false) fail('not back after a fall death in a match');
// team deathmatch: a teammate's body takes no bullets (no hit marker, no damage), an enemy's does
await startSolo({ mode: 'tdm', map: 'town', bots: 3 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
const ff = await p.evaluate(() => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const O = e.peek('opponent');
  const mine = P.players.get(P.me).team;
  return [...P.players.values()].filter((x) => x.id !== P.me).map((x) => ({
    team: x.team === mine ? 'mate' : 'enemy',
    hittable: (O.get(x.id)?.avatar.colliders ?? []).some((c) => c.enabled),
  }));
});
console.log('tdm colliders:', JSON.stringify(ff));
if (!ff.some((x) => x.team === 'mate') || ff.some((x) => x.team === 'mate' && x.hittable)) fail('a teammate can be hit');
if (ff.some((x) => x.team === 'enemy' && !x.hittable)) fail('an enemy cannot be hit');
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
// SKYBASE: the orbital laser burns a bot; falling off the edge kills me
await startSolo({ mode: 'ffa', map: 'skybase', bots: 1 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
const sky = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const O = e.peek('orbital'); const mv = e.peek('player').movement;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  P._pw = null; P._hostPower(); P._pw.s.next = 0; // the laser now
  mv.teleport(0, 6.45, 0);
  const t0 = performance.now();
  while (performance.now() - t0 < 8000 && O.state.holder !== P.me) await wait(100);
  out.held = O.state.holder === P.me;
  const botId = [...P.players.values()].find((x) => x.bot).id;
  const bot = P._bots.get(botId);
  const hp0 = P.hp[botId] ?? 100;
  O.press(); // LASER: up into the sky view
  await wait(300);
  out.sky = O.mode === 'aim' && e.camera.position.y > 30;
  O.reticle.set(bot.x, bot.y, bot.z);
  O.press(); // FIRE
  const t1 = performance.now();
  while (performance.now() - t1 < 7000 && (P.hp[botId] ?? 100) >= hp0 && P.alive[botId] !== false) { O.reticle.set(bot.x, bot.y, bot.z); await wait(100); }
  out.beam = !!O.state.beam || P.alive[botId] === false;
  out.botHp = [hp0, P.hp[botId], P.alive[botId]];
  await wait(6500);
  out.afterBeam = { holder: O.state.holder, beam: O.state.beam, mode: O.mode, control: e.peek('player').controlEnabled };
  // over the edge: dead, by the fall
  mv.teleport(30.3, 0.05, 3);
  const t2 = performance.now();
  while (performance.now() - t2 < 6000 && P.alive[P.me] !== false) await wait(100);
  out.fell = P.alive[P.me] === false;
  return out;
});
console.log('skybase laser + fall:', JSON.stringify(sky));
if (!sky.held) fail('walking into the laser did not pick it up');
if (!(sky.botHp[1] < sky.botHp[0] || sky.botHp[2] === false)) fail('the orbital laser did not burn the bot');
if (!sky.sky) fail('LASER did not lift the view into the sky');
if (sky.afterBeam.holder != null || sky.afterBeam.beam || sky.afterBeam.mode !== 'none' || !sky.afterBeam.control) fail('the beam did not end, or the view did not come back');
if (!sky.fell) fail('falling into the void did not kill me in a match');
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
// BOMB: rounds, no respawns; hold use in a site to plant, the defender's defuse, sides swap
await startSolo({ mode: 'bomb', map: 'town', bots: 1 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
const bomb = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const R = P.rules; const B = P._bombPlay;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms && !f()) await wait(100); return f(); };
  const out = { sites: B.sites.length, hud: !document.querySelector('[data-act=bomb-hud]').hidden };
  const botId = [...P.players.values()].find((x) => x.bot).id;
  const bot = P._bots.get(botId);
  const mv = e.peek('player').movement;
  const freeze = () => { bot.place(-34, 0, 0, 0); bot.update = () => ({}); }; // the bot stands still out of the way
  freeze();
  // whoever attacks, I play the attacker this round: give me the bomb, walk into site A, hold use
  R.attack = P.players.get(P.me).team; B.attack = R.attack;
  R.bomb = { state: 'carried', carrier: P.me, pos: null, site: null, fuse: 0 }; P._hostEvents([R._bombEv()]);
  const s = B.sites[0];
  mv.teleport(s.x, (s.y ?? 0) + 0.1, s.z);
  await wait(300);
  out.useShown = !document.querySelector('[data-act=bomb-use]').hidden;
  e.input.touchButton('TouchUse', true);
  out.planted = await until(() => R.bomb.state === 'planted', 7000);
  e.input.touchButton('TouchUse', false);
  out.clockIsFuse = Math.abs(R.timeLeft - 40) < 3;
  // the defender (the bot) dies: a round for the attackers
  P._hostDamage(P.me, botId, 999, 'body', [0, 0, 0], 'rifle');
  out.won = await until(() => R.state === 'post' && R.wins[R.attack] === 1, 3000);
  out.noRespawn = P.alive[botId] === false;
  // next round: everybody back, my side may have swapped
  out.round2 = await until(() => R.round === 2 && R.state === 'live', 25000);
  out.botBack = P.alive[botId] !== false;
  // now I defend: the bot planted at B; I defuse
  freeze();
  R.attack = 1 - P.players.get(P.me).team; B.attack = R.attack;
  const sb = B.sites[1];
  R.bomb = { state: 'planted', carrier: null, pos: { x: sb.x, y: sb.y ?? 0, z: sb.z }, site: 'B', fuse: 40 }; R.timeLeft = 40; P._hostEvents([R._bombEv()]);
  mv.teleport(sb.x + 0.8, (sb.y ?? 0) + 0.1, sb.z);
  await wait(300);
  out.defuseShown = document.querySelector('[data-act=bomb-use]')?.textContent.includes('DEFUSE');
  e.input.touchButton('TouchUse', true);
  out.defused = await until(() => R.state === 'post' && R.wins[1 - R.attack] >= 1 && R.bomb.state === 'defused', 10000);
  e.input.touchButton('TouchUse', false);
  return out;
});
console.log('bomb:', JSON.stringify(bomb));
if (bomb.sites !== 2 || !bomb.hud) fail('bomb mode: no sites or no HUD');
if (!bomb.useShown) fail('bomb: no PLANT button in a site with the bomb');
if (!bomb.planted) fail('bomb: holding use in a site did not plant');
if (!bomb.clockIsFuse) fail('bomb: the clock did not switch to the fuse');
if (!bomb.won || !bomb.noRespawn) fail('bomb: killing the last defender after a plant did not win the round (or it respawned)');
if (!bomb.round2 || !bomb.botBack) fail('bomb: no next round with everybody back');
if (!bomb.defuseShown || !bomb.defused) fail('bomb: the defender could not defuse');
// BOMB setup (SALTWORKS): attackers wait in spawn, defenders move but not past the map's setup line
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
await startSolo({ mode: 'bomb', map: 'saltworks', bots: 1 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').rules?.state === 'prep', null, { timeout: 120000, polling: 250 });
const setup = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const B = P._bombPlay;
  const pl = e.peek('player'); const mv = pl.movement;
  const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const me = P.players.get(P.me).team;
  const out = { prep: P.rules.prep };
  const bar = e.peek('barrier');
  B.event({ type: 'round', n: 1, attack: me, wins: [0, 0], prep: 10 });
  out.attackHeld = pl.controlEnabled === true && !!mv.fence && bar.active && bar.group.children.length > 0;
  B.event({ type: 'round', n: 1, attack: 1 - me, wins: [0, 0], prep: 10 });
  out.defendFree = pl.controlEnabled === true && !!mv.fence && bar.active;
  // walk into the line at mid (z -9.5): held back; without the fence, through
  const push = async () => {
    mv.teleport(17, 0.1, -11.2);
    await frames(5);
    for (let i = 0; i < 60; i++) { mv.velocity.z = 7; await frames(1); }
    return mv.position.z;
  };
  out.heldAt = await push();
  const f = mv.fence; mv.fence = null;
  out.freeAt = await push();
  mv.fence = f;
  B.event({ type: 'live', time: 60 });
  out.liveClear = !mv.fence && !bar.active;
  return out;
});
console.log('bomb setup:', JSON.stringify(setup));
if (setup.prep !== 10) fail('bomb: the setup is not 10 s');
if (!setup.attackHeld) fail('bomb setup: the attackers are not free inside a barrier');
if (!setup.defendFree) fail('bomb setup: the defenders are frozen or have no line');
if (!(setup.heldAt < -9.3 && setup.freeAt > -9)) fail(`bomb setup: the line did not hold a defender (held ${setup.heldAt}, free ${setup.freeAt})`);
if (!setup.liveClear) fail('bomb setup: the line stayed after the round went live');
// SEOUL has a setup line too (the square's north edge, z -6.5), and its attackers start behind the spawn wall
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
// map props are downloaded per map, only when played: SEOUL's are not here until now
const seoulBefore = await p.evaluate(() => window.__ENGINE__.ctx.peek('world').ready('seoul'));
if (seoulBefore) fail('SEOUL props were downloaded before anyone picked SEOUL');
await startSolo({ mode: 'bomb', map: 'seoul', bots: 1 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').rules?.state === 'prep', null, { timeout: 120000, polling: 250 });
const seoulSetup = await p.evaluate(async () => {
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const B = P._bombPlay;
  const mv = e.peek('player').movement;
  const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const me = P.players.get(P.me).team;
  const was = B.attack;
  B.attack = me; // spawn me as an attacker a few times
  const att = Array.from({ length: 6 }, () => B.spawn(P.me));
  B.attack = was;
  const out = { attackInZone: att.every((s) => s.z >= 42 && Math.abs(s.x) <= 6.01) };
  B.event({ type: 'round', n: 1, attack: me, wins: [0, 0], prep: 10 });
  mv.teleport(-11, 0.1, 45);
  await frames(5);
  for (let i = 0; i < 60; i++) { mv.velocity.z = -7; await frames(1); }
  out.attackerHeldAt = mv.position.z;
  out.attackerFree = e.peek('player').controlEnabled === true;
  B.event({ type: 'round', n: 1, attack: 1 - me, wins: [0, 0], prep: 10 });
  out.line = B._prepWalls.length;
  const push = async () => {
    mv.teleport(-1, 0.1, -9.5);
    await frames(5);
    for (let i = 0; i < 60; i++) { mv.velocity.z = 7; await frames(1); }
    return mv.position.z;
  };
  out.heldAt = await push();
  B.event({ type: 'live', time: 60 });
  out.freeAt = await push();
  return out;
});
console.log('seoul setup:', JSON.stringify(seoulSetup));
if (!seoulSetup.attackInZone) fail('seoul: an attacker spawned outside the spawn wall');
if (!(seoulSetup.attackerFree && seoulSetup.attackerHeldAt > 41.5)) fail(`seoul setup: an attacker left the spawn barrier (z ${seoulSetup.attackerHeldAt})`);
if (!(seoulSetup.line > 0 && seoulSetup.heldAt < -6.6 && seoulSetup.freeAt > -5)) fail(`seoul setup: the line did not hold a defender (held ${seoulSetup.heldAt}, free ${seoulSetup.freeAt})`);
// BOMB, out: the combat report and a living teammate's eyes
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
await startSolo({ mode: 'bomb', map: 'town', bots: 3 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
const out = await p.evaluate(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await wait(100); } return false; };
  const e = window.__ENGINE__.ctx; const P = e.peek('party'); const K = e.peek('killcam');
  const team = P.players.get(P.me).team;
  const ps = [...P.players.values()];
  const foe = ps.find((x) => x.team !== team).id, mate = ps.find((x) => x.team === team && x.id !== P.me)?.id;
  P._hostDamage(foe, P.me, 30, 'head', [0, 0, 0], 'rifle');
  P._hostDamage(P.me, foe, 25, 'body', [0, 0, 0], 'rifle');
  P._hostDamage(foe, P.me, 999, 'body', [0, 0, 0], 'rifle');
  const shown = await until(() => document.querySelector('[data-act=combat-report]')?.classList.contains('on'), 6000);
  const r = P._cr.get(foe);
  const res = { shown, mate, follow: K.followId, spec: document.querySelector('[data-act=spectate]')?.classList.contains('on'),
    killer: document.querySelector('[data-act=combat-report]')?.textContent.includes('KILLED YOU'), out: r?.out.dmg, inn: r?.in.dmg };
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' }));
  res.toggled = !document.querySelector('[data-act=combat-report]').classList.contains('on');
  return res;
});
console.log('bomb out:', JSON.stringify(out));
if (!out.shown || !out.killer) fail('bomb: no combat report after dying');
if (!(out.out >= 25 && out.inn > 0)) fail('bomb: the combat report numbers are wrong');
if (out.mate != null && (out.follow !== out.mate || !out.spec)) fail('bomb: not spectating my living teammate');
if (!out.toggled) fail('bomb: N did not hide the report');
await p.evaluate(() => window.__ENGINE__.ctx.peek('party').leave());
await startSolo({ mode: 'ffa', map: 'town', bots: 3 });
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party').live === true, null, { timeout: 120000, polling: 500 });
await click('party-kill');
await p.waitForFunction(() => window.__ENGINE__.ctx.peek('party')._scores?.[0]?.[0] === 1, null, { timeout: 15000, polling: 250 }).catch(() => fail('+1 KILL did not count'));
await click('party-end');
// Play of the Game: my kill is the best play, so it plays (from my eyes) before the results
const potg = await p.waitForFunction(() => window.__ENGINE__.ctx.peek('potg').playing, null, { timeout: 8000, polling: 100 }).then(() => p.evaluate(() => {
  const e = window.__ENGINE__.ctx; return { pid: e.peek('potg').best?.pid, card: !!document.querySelector('.ow-potg.on'), kc: e.peek('killcam').active }; })).catch(() => null);
console.log('potg', JSON.stringify(potg));
if (!potg || potg.pid !== 'me' || !potg.card || !potg.kc) fail('no Play of the Game (my kill) before the results');
await p.waitForSelector('[data-act="result"]', { timeout: 30000 }).catch(() => fail('END MATCH did not end it'));
await p.waitForTimeout(1200);
const crd = await p.evaluate(() => ({ box: document.querySelector('[data-act="results-credits"] b')?.textContent ?? null, parts: document.querySelector('[data-act="results-credits"] .pp')?.textContent ?? '' }));
console.log('results credits:', JSON.stringify(crd));
await p.screenshot({ path: 'shots/results-credits.png' });
if (!crd.box || !/^\+\d/.test(crd.box) || !crd.parts.includes('MATCH +50')) fail('the results screen should show the credits earned this match');
await click('party-leave');
// the menu's VS BOTS: an offline room with 3 bots, no network
await p.waitForSelector('[data-act="mm-mode-bots"]', { timeout: 15000 });
// SHOP as a player (a dev build owns every skin): BUY + CONFIRM pays and owns; the inventory locks what is not owned
const shop = await p.evaluate(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const S = window.__ENGINE__.ctx.peek('shop');
  const saved = { all: S.wallet.all, credits: S.wallet.credits, owned: [...S.wallet.owned] };
  S.wallet.all = false; S.wallet.owned.clear(); S.wallet.credits = 1500;
  document.querySelector('[data-act="tab-inventory"]').click(); await wait(200);
  document.querySelector('[data-act="inv-rifle"]').click(); await wait(200);
  const locked = !!document.querySelector('[data-act="inv-skin-gilded"].lock');
  document.querySelector('[data-act="tab-shop"]').click(); await wait(300);
  const page = !!document.querySelector('[data-act="shop"]') && !!document.querySelector('[data-act="shop-bundle"]');
  document.querySelector('[data-act="shop-rifle-gilded"]').click(); await wait(100);
  const one = S.wallet.credits; // one tap only arms it
  document.querySelector('[data-act="shop-rifle-gilded"]').click(); await wait(300);
  const res = { locked, page, one, after: S.wallet.credits, owns: S.owns('rifle', 'gilded'), shown: document.querySelector('[data-act="shop-credits"]')?.textContent };
  Object.assign(S.wallet, { all: saved.all, credits: saved.credits }); S.wallet.owned = new Set(saved.owned); S.wallet.save();
  document.querySelector('[data-act="tab-play"]').click(); await wait(300);
  return res;
});
console.log('shop:', JSON.stringify(shop));
if (!shop.locked || !shop.page || shop.one !== 1500 || shop.after !== 700 || !shop.owns || shop.shown !== '700') fail('SHOP: buying the GILDED rifle (BUY, CONFIRM) should cost 800 and own it; the inventory should lock it before');
await p.waitForSelector('[data-act="mm-mode-bots"]', { timeout: 15000 });
await p.evaluate(() => document.querySelector('[data-act="mm-mode-bots"]').click());
await p.evaluate(() => document.querySelector('[data-act="start"]').click());
await p.waitForFunction(() => { const P = window.__ENGINE__.ctx.peek('party'); return P.phase === 'match' && P.offline && [...P.players.values()].filter((x) => x.bot).length >= 1; }, null, { timeout: 15000, polling: 250 })
  .catch(() => fail('BOTS + START did not start an offline match with bots'));
console.log('vs bots room:', await p.evaluate(() => document.querySelector('[data-act="net-info"]')?.textContent));
await b.close();
console.log(failed ? 'DEV FAILED' : 'DEV OK');
process.exit(failed ? 1 : 0);
