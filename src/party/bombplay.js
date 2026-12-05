/**
 * The party side of BOMB (rules in bomb.js): what every device shows and
 * sends, and what the host adds on top.
 *
 * Everyone: the two sites (a ring on the ground and an A/B marker), the bomb
 * (a marker, and a box on the ground once dropped or planted), the HUD
 * (round, side, who is left, the plant/defuse bar, the hold button), and
 * the use key sent to the host when it changes ('p.use').
 * Host: who holds use, spawns by side, and the bots' errands (carry the
 * bomb to a site and plant it, escort it, pick it up, guard the sites,
 * defuse).
 */
import * as THREE from 'three';
import { MAPS } from '../arena/layout.js';
import { BOMB, bombSites } from './bomb.js';
import { pickSpawn } from './rules.js';
import { BombHud } from '../ui/bomb.js';

const SITE_COLOR = 0xffd25a;

export class BombPlay {
  /** @param {import('./index.js').PartySystem} party */
  constructor(party) {
    this.party = party;
    this.ctx = party.ctx;
    const L = MAPS[party.settings.map].layout;
    this.sites = bombSites(L, party._spawnCands());
    this.round = 0;
    this.attack = 0;
    this.wins = [0, 0];
    this.prep = false;
    this.bomb = { state: 'none', carrier: null, pos: null, site: null };
    this.act = null; // { id, kind, dur, t0 }
    this.using = new Set(); // host: who holds use
    this._myUse = false;
    this._plan = null; // host: this round's target site for the attackers' bots
    this.hud = new BombHud(document.getElementById('ui') ?? document.body, {
      use: (down) => this.ctx.input?.touchButton?.('TouchUse', down),
    });
    this._meshes = [];
    // the setup line (layout.prepWalls): defenders may not cross it before 'live'
    const walls = L.prepWalls ?? [];
    const R = 0.4; // the player's radius
    this._fenceBoxes = walls.map((b) => [b.x - b.w / 2 - R, b.x + b.w / 2 + R, b.y - b.h / 2, b.y + b.h / 2, b.z - b.d / 2 - R, b.z + b.d / 2 + R]);
    this._fence = (x, y, z) => this._fenceBoxes.some((f) => x > f[0] && x < f[1] && y > f[2] - 1.8 && y < f[3] && z > f[4] && z < f[5]);
    this._lineMat = new THREE.MeshBasicMaterial({ color: 0xff4a3a, toneMapped: false, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    this._line = new THREE.Group();
    for (const b of walls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.06, b.w - 0.3), 3, Math.max(0.06, b.d - 0.3)), this._lineMat);
      m.position.set(b.x, 0, b.z);
      m.userData.y0 = b.y - b.h / 2;
      this._line.add(m);
    }
    this._line.visible = false;
    this.ctx.scene.add(this._line);
    for (const s of this.sites) {
      const g = new THREE.RingGeometry(s.r - 0.2, s.r, 48);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: SITE_COLOR, toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false }));
      m.position.set(s.x, (s.y ?? 0) + 0.05, s.z);
      m.renderOrder = 2;
      this.ctx.scene.add(m);
      this._meshes.push(m);
    }
    // the bomb itself, on the ground (dropped or planted)
    this.box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.3), new THREE.MeshBasicMaterial({ color: 0xff4630, toneMapped: false }));
    this.box.visible = false;
    this.ctx.scene.add(this.box);
    this._objs = this.sites.map((s) => ({ id: `site-${s.label}`, label: s.label, name: 'SITE', position: new THREE.Vector3(s.x, (s.y ?? 0) + 1.2, s.z) }));
    this._bombObj = { id: 'bomb', label: '!', name: 'BOMB', position: new THREE.Vector3() };
    this._setObjectives();
  }

  dispose() {
    this._setFence(false);
    this.ctx.scene.remove(this._line);
    for (const m of this._line.children) m.geometry.dispose();
    this._lineMat.dispose();
    for (const m of [...this._meshes, this.box]) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    this.hud.dispose();
    this.ctx.peek('ui')?.setObjectives?.([]);
    this.ctx.input?.touchButton?.('TouchUse', false);
  }

  /** The setup line: solid (and shown) for me while I defend in a round's setup. */
  _setFence(on) {
    const mv = this.ctx.peek('player')?.movement;
    on = on && this._fenceBoxes.length > 0;
    if (mv) mv.fence = on ? this._fence : null;
    this._line.visible = on;
    if (on) {
      // stand each panel on the ground under it (the line crosses several levels)
      const phys = this.ctx.peek('physics');
      for (const m of this._line.children) {
        const hit = phys?.raycast?.(new THREE.Vector3(m.position.x, 30, m.position.z), new THREE.Vector3(0, -1, 0), 40);
        m.position.y = (hit?.hit ? hit.point.y : 0) + 1.5;
      }
    }
  }

  get myTeam() {
    return this.party.players.get(this.party.me)?.team ?? 0;
  }

  get attacking() {
    return this.myTeam === this.attack;
  }

  /** A host event this mode owns; true if handled. */
  event(ev) {
    const party = this.party;
    const ui = this.ctx.peek('ui');
    const player = this.ctx.peek('player');
    switch (ev.type) {
      case 'round':
        this.round = ev.n;
        this.attack = ev.attack;
        this.wins = ev.wins ?? this.wins;
        this.prep = true;
        this.act = null;
        this.bomb = { state: 'none', carrier: null, pos: null, site: null };
        party._teams = [...this.wins];
        party._hud();
        party._deadUntil = null;
        party._killcam = null;
        this.ctx.peek('killcam')?.stop();
        party._endOut(); // a new round: the report and spectating end, a fresh report starts
        party.ui.hideBoard();
        party.live = false;
        player?.setControlEnabled?.(!this.attacking);
        this._setFence(!this.attacking);
        party._roundEndsAt = performance.now() / 1000 + (ev.prep ?? BOMB.prep);
        const names = this.sites.map((s) => s.label).join(this.sites.length > 2 ? ', ' : ' and ');
        ui?.banner?.show(`Round ${ev.n}`, this.attacking ? 'ATTACK: wait for the setup, then plant the bomb' : `DEFEND: take position at ${names}`);
        this.newRound();
        return true;
      case 'live':
        this.prep = false;
        this._setFence(false);
        party.live = true;
        if (party.alive[party.me] !== false) player?.setControlEnabled?.(true);
        party._roundEndsAt = performance.now() / 1000 + (ev.time ?? BOMB.roundTime);
        ui?.banner?.show('Go!', '');
        return true;
      case 'bomb': {
        const was = this.bomb.state;
        this.bomb = { state: ev.state, carrier: ev.carrier, pos: ev.pos, site: ev.site };
        if (ev.state === 'planted') {
          party._roundEndsAt = performance.now() / 1000 + (ev.fuse || BOMB.fuse);
          ui?.banner?.show(`Bomb planted at ${ev.site ?? ''}`, this.attacking ? 'Guard it' : 'Defuse it!');
          this.ctx.events.emit('bomb:planted', { site: ev.site });
        } else if (ev.state === 'dropped' && was === 'carried' && this.attacking) ui?.banner?.show('Bomb dropped', 'Pick it up');
        else if (ev.state === 'carried' && ev.carrier === party.me && this.round && !this.prep) ui?.banner?.show('You have the bomb', 'Plant it at A or B');
        else if (ev.state === 'defused') this.ctx.events.emit('bomb:defused', {});
        else if (ev.state === 'exploded' && ev.pos) {
          this.ctx.events.emit('explosion', { position: new THREE.Vector3(ev.pos.x, ev.pos.y + 0.5, ev.pos.z), radius: 14, visualOnly: true, grenade: true });
        }
        this._setObjectives();
        return true;
      }
      case 'act':
        this.act = ev.id == null ? null : { id: ev.id, kind: ev.kind, dur: ev.dur, t0: performance.now() / 1000 };
        return true;
      case 'rend': {
        this.wins = ev.wins ?? this.wins;
        party._teams = [...this.wins];
        party._hud();
        party.live = false;
        this.act = null;
        this._setFence(false);
        player?.setControlEnabled?.(false);
        party._roundEndsAt = null;
        const won = ev.winner === this.myTeam;
        const why = { eliminated: 'Team eliminated', detonated: 'The bomb went off', defused: 'Bomb defused', time: 'Time ran out' }[ev.reason] ?? '';
        ui?.banner?.show(won ? 'Round won' : 'Round lost', `${why} · ${this.wins[this.myTeam]}–${this.wins[1 - this.myTeam]}`);
        this.ctx.events.emit('bomb:round', { win: won, reason: ev.reason });
        return true;
      }
    }
    return false;
  }

  /** The sites, plus the bomb where my side can see it (attackers always; defenders once it is down). */
  _setObjectives() {
    const ui = this.ctx.peek('ui');
    if (!ui?.setObjectives) return;
    const list = [...this._objs];
    const b = this.bomb;
    this.box.visible = false;
    if ((b.state === 'dropped' && this.attacking) || b.state === 'planted') {
      this._bombObj.position.set(b.pos.x, b.pos.y + 0.8, b.pos.z);
      this._bombObj.name = b.state === 'planted' && !this.attacking ? 'BOMB · DEFUSE' : 'BOMB';
      list.push(this._bombObj);
      this.box.position.set(b.pos.x, b.pos.y + 0.11, b.pos.z);
      this.box.visible = true;
    }
    ui.setObjectives(list);
  }

  /** Every frame: HUD, the carrier's marker for attackers, my use key to the host. */
  update() {
    const party = this.party;
    const now = performance.now() / 1000;
    const me = party.me;
    const pos = this.ctx.peek('player')?.position;
    // the carrier, followed by a marker for the attackers
    if (this.bomb.state === 'carried' && this.attacking && this.bomb.carrier !== me) {
      const av = this.ctx.peek('opponent')?.get(this.bomb.carrier)?.avatar;
      if (av?.position) {
        this._bombObj.position.set(av.position.x, av.position.y + 2.3, av.position.z);
        this._bombObj.name = 'BOMB';
        const ui = this.ctx.peek('ui');
        if (ui?._objectives && !ui._objectives.includes(this._bombObj)) ui.setObjectives([...this._objs, this._bombObj]);
      }
    }
    if (this.planted) this.box.material.color.setHex(Math.floor(now * (this._fuseLeft(now) < 10 ? 6 : 2)) % 2 ? 0xff4630 : 0x401008);
    // what my use key would do right now
    let use = null;
    const alive = party.alive[me] !== false && party.live;
    if (alive && pos) {
      const b = this.bomb;
      if (b.state === 'carried' && b.carrier === me && this.siteAt(pos)) use = 'PLANT';
      else if (b.state === 'planted' && !this.attacking && Math.hypot(pos.x - b.pos.x, pos.z - b.pos.z) <= BOMB.reach && Math.abs(pos.y - b.pos.y) < 2) use = 'DEFUSE';
    }
    const held = !!this.ctx.input?.action?.('use') && alive;
    if (held !== this._myUse) {
      this._myUse = held;
      party._send({ type: 'p.use', on: held }, true);
    }
    const counts = this._alive();
    const t = this.myTeam;
    const b = this.bomb;
    let status = '';
    if (b.state === 'planted') status = `BOMB PLANTED · ${b.site ?? ''}`;
    else if (b.state === 'dropped') status = this.attacking ? 'BOMB DROPPED' : '';
    else if (b.state === 'carried' && b.carrier === me) status = 'YOU HAVE THE BOMB';
    const act = this.act ? { label: `${this.act.id === me ? '' : 'ENEMY '}${this.act.kind === 'plant' ? 'PLANTING' : 'DEFUSING'}`.trim(), p: (now - this.act.t0) / this.act.dur } : null;
    // an enemy at work shows only to the side it threatens... everyone hears it; show mine and my team's
    const actShown = act && (this.act.id === me || party.players.get(this.act.id)?.team === t || this.act.kind === 'defuse') ? act : null;
    this.hud.show({
      round: this.round, attack: this.attacking,
      us: counts.n[t], usAlive: counts.a[t], them: counts.n[1 - t], themAlive: counts.a[1 - t],
      status, hot: b.state === 'planted', act: actShown, use,
    });
  }

  get planted() {
    return this.bomb.state === 'planted';
  }

  _fuseLeft(now) {
    return Math.max(0, (this.party._roundEndsAt ?? now) - now);
  }

  _alive() {
    const n = [0, 0], a = [0, 0];
    for (const p of this.party.players.values()) {
      const t = p.team === 1 ? 1 : 0;
      n[t]++;
      if (this.party.alive[p.id] !== false) a[t]++;
    }
    return { n, a };
  }

  siteAt(q) {
    return this.sites.find((s) => Math.hypot(q.x - s.x, q.z - s.z) <= s.r && Math.abs(q.y - (s.y ?? 0)) < 2.5) ?? null;
  }

  // ---------------------------------------------------------------- host --

  /** A spawn on my side's end of the map, apart from teammates spawned this round. */
  spawn(id) {
    const party = this.party;
    const L = MAPS[party.settings.map].layout;
    const sp = L.spawns?.[0] ?? { x: 1, z: 0 };
    const len = Math.hypot(sp.x, sp.z) || 1;
    const ax = { x: sp.x / len, z: sp.z / len };
    const team = party.players.get(id)?.team ?? 0;
    const att = team === this.attack;
    const along = (c) => (c.x * ax.x + c.z * ax.z) / len;
    const cands = party._spawnCands();
    // a map can name its spawn areas (layout.bombSpawns: rects [x0, x1, z0, z1]); otherwise
    // attackers start at the far end, defenders behind their sites
    const zones = L.bombSpawns?.[att ? 'attack' : 'defend'];
    let pool = zones ? cands.filter((c) => zones.some(([x0, x1, z0, z1]) => c.x >= x0 && c.x <= x1 && c.z >= z0 && c.z <= z1)) : [];
    if (pool.length < 3) pool = cands.filter((c) => (att ? along(c) >= 0.55 : along(c) <= -0.45));
    if (pool.length < 3) pool = cands.filter((c) => (att ? along(c) > 0.2 : along(c) < -0.2));
    if (!pool.length) pool = cands;
    this._roundTaken ??= {};
    const mates = Object.entries(this._roundTaken).filter(([pid]) => (party.players.get(Number(pid))?.team ?? 0) === team).map(([, s]) => s);
    // near the team's end but not on each other: pick among the closest third to the side's centre
    const s = pickSpawn(pool, mates, { side: 0 });
    // face the far end of the map
    s.yaw = Math.atan2(att ? ax.x : -ax.x, att ? ax.z : -ax.z);
    this._roundTaken[id] = s;
    return s;
  }

  /** Host: a guest's (or my) use key. */
  setUse(id, on) {
    if (on) this.using.add(id);
    else this.using.delete(id);
  }

  /**
   * Host: where a bot heads when nobody is in sight, and whether it holds use.
   * @returns {{goal:{x:number,y:number,z:number}|null, use:boolean}}
   */
  botPlan(id, bot) {
    const party = this.party;
    const R = party.rules;
    const team = party.players.get(id)?.team ?? 0;
    const att = team === R.attack;
    const B = R.bomb;
    const here = { x: bot.x, y: bot.y, z: bot.z };
    if (!this._planPicked || !this._plan) {
      // this round the attacking bots all go for one site, picked at random
      this._planPicked = true;
      this._plan = this.sites[Math.floor(Math.random() * this.sites.length)] ?? this.sites[0];
    }
    const calm = bot._target == null; // nobody to fight: free to plant / defuse
    const jitter = (p, k = 1.6) => ({ x: p.x + (((id * 2.3) % 3) - 1.5) * k, y: p.y ?? 0, z: p.z + (((id * 1.7) % 3) - 1.5) * k });
    if (att) {
      if (B.state === 'carried' && B.carrier === id) {
        const s = R.siteAt(here);
        if (s) return { goal: here, use: calm }; // in a site: plant
        return { goal: this._plan, use: false };
      }
      if (B.state === 'dropped' && B.pos) {
        // the nearest living attacker goes for it, the rest go to the site
        let best = null, bd = Infinity;
        for (const [bid, b] of party._bots ?? []) {
          if (party.alive[bid] === false || (party.players.get(bid)?.team ?? 0) !== R.attack) continue;
          const d = Math.hypot(b.x - B.pos.x, b.z - B.pos.z);
          if (d < bd) { bd = d; best = bid; }
        }
        if (best === id) return { goal: B.pos, use: false };
      }
      if (B.state === 'planted' && B.pos) return { goal: jitter(B.pos, 2.4), use: false };
      return { goal: jitter(this._plan, 2.2), use: false };
    }
    // defending
    if (B.state === 'planted' && B.pos) {
      const close = Math.hypot(here.x - B.pos.x, here.z - B.pos.z) <= BOMB.reach * 0.8;
      return { goal: close ? here : B.pos, use: close && calm };
    }
    const mine = this.sites[id % this.sites.length];
    return { goal: jitter(mine, 2), use: false };
  }

  /** Host, a new round: forget last round's plan. */
  newRound() {
    this.using.clear();
    this._planPicked = false;
    this._roundTaken = {};
  }
}
