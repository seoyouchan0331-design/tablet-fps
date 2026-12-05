/**
 * BOMB — rounds, no respawns. Run by the host as a pure state machine like
 * Deathmatch (rules.js), with the same surface (start, kill, add, remove,
 * tick, canHit, scores, teamScores, standings, restore) so the party code
 * drives either one.
 *
 *   countdown -> prep -> live -> post -> prep ... -> end
 *
 * Two teams; one attacks, one defends, sides swap after `rounds - 1` rounds.
 * Every round everybody spawns once (their side of the map) and stays dead
 * when killed. One attacker carries the bomb; it drops where the carrier
 * dies and any attacker picks it up by walking over it. Planting (hold use
 * inside a site for `plantTime`) starts the fuse; a defender holding use at
 * the bomb for `defuseTime` defuses it.
 *
 * A round goes to the attackers when the bomb goes off or every defender is
 * dead (before a defuse), to the defenders when the clock runs out without a
 * plant, the bomb is defused, or every attacker is dead before a plant.
 * First to `rounds` round wins takes the match.
 *
 * Events (for the host to broadcast), besides Deathmatch's countdown/kill/end:
 *   { type: 'round', n, attack, wins, prep }   a round starts: everybody respawns (then 'respawn' each)
 *   { type: 'live', time }                     the round's clock starts
 *   { type: 'bomb', state, carrier, pos, site, fuse }   the bomb changed hands / was planted
 *   { type: 'act', id, kind, dur }             someone started planting/defusing (id null: stopped)
 *   { type: 'rend', winner, reason, wins, pos } a round is over (pos: where it blew, for 'detonated')
 */
export const BOMB = {
  rounds: [3, 5, 7],
  def: 5,
  roundTime: 100,
  prep: 10, // the setup before a round: attackers wait in spawn, defenders take position
  post: 4.5,
  plantTime: 4,
  defuseTime: 7,
  fuse: 40,
  pickup: 1.5, // metres from a dropped bomb to grab it
  reach: 2, // metres from a planted bomb to defuse it
  siteR: 4.5, // a site's radius
};

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Demolition {
  /**
   * @param {{rounds?:number, sites?:{x:number,y:number,z:number,r?:number,label?:string}[], countdown?:number,
   *          roundTime?:number, prep?:number, post?:number, plantTime?:number, defuseTime?:number, fuse?:number, rng?:()=>number}} o
   */
  constructor(o = {}) {
    this.mode = 'bomb';
    this.team = true;
    this.rounds = o.rounds ?? BOMB.def;
    this.sites = (o.sites ?? []).map((s, i) => ({ r: BOMB.siteR, label: 'ABC'[i] ?? String(i + 1), ...s }));
    this.countdown = o.countdown ?? 3;
    this.roundTime = o.roundTime ?? BOMB.roundTime;
    this.prep = o.prep ?? BOMB.prep;
    this.post = o.post ?? BOMB.post;
    this.plantTime = o.plantTime ?? BOMB.plantTime;
    this.defuseTime = o.defuseTime ?? BOMB.defuseTime;
    this.fuse = o.fuse ?? BOMB.fuse;
    this.rng = o.rng ?? Math.random;
    this.state = 'idle';
    this.clock = 0;
    this.timeLeft = 0;
    this.wins = [0, 0];
    this.round = 0;
    this.attack = 0;
    this.bomb = { state: 'none', carrier: null, pos: null, site: null, fuse: 0 };
    this.act = null; // { id, kind, t }
    this.lastWinner = null;
    this.winner = null;
    /** @type {Map<number, {id:number, team:number, kills:number, deaths:number, alive:boolean}>} */
    this.players = new Map();
  }

  /** @param {{id:number, team?:number}[]} roster */
  start(roster) {
    this.players.clear();
    for (const p of roster) this.players.set(p.id, { id: p.id, team: p.team === 1 ? 1 : 0, kills: 0, deaths: 0, assists: 0, alive: true });
    this.wins = [0, 0];
    this.round = 0;
    this.attack = 0;
    this.clock = 0;
    this.state = 'countdown';
    this.timeLeft = this.countdown;
    this.winner = null;
    return [{ type: 'countdown', time: this.countdown }];
  }

  /**
   * Pick the match up after a host migration: the scores and round wins as
   * every player knew them; the interrupted round is replayed from its start.
   */
  restore(s) {
    this.players.clear();
    for (const p of s.players) this.players.set(p.id, { id: p.id, team: p.team === 1 ? 1 : 0, kills: p.kills, deaths: p.deaths, assists: p.assists ?? 0, alive: false });
    this.wins = [...(s.wins ?? [0, 0])];
    this.round = Math.max(0, (s.round ?? 1) - 1);
    this.attack = s.attack ?? 0;
    if (this.round + 1 === this.rounds) this.attack = 1 - this.attack; // _nextRound swaps it back
    this.clock = 0;
    this.winner = null;
    if (s.state === 'end') {
      this.state = 'end';
      return;
    }
    this.state = 'post';
    this.timeLeft = 0.5;
  }

  scores() {
    const out = {};
    for (const p of this.players.values()) out[p.id] = [p.kills, p.deaths, p.assists ?? 0];
    return out;
  }

  teamScores() {
    return [...this.wins];
  }

  alive(team) {
    let n = 0;
    for (const p of this.players.values()) if (p.alive && p.team === team) n++;
    return n;
  }

  canHit(shooter, target) {
    if (this.state !== 'live' || shooter === target) return false;
    const a = this.players.get(shooter), b = this.players.get(target);
    return !!(a && b && a.alive && b.alive && a.team !== b.team);
  }

  /**
   * @param {number} killer
   * @param {number} victim
   * @param {{x:number,y:number,z:number}} [at] where the victim fell (the bomb drops there)
   */
  kill(killer, victim, at, assists = []) {
    const v = this.players.get(victim);
    if (this.state !== 'live' || !v?.alive) return [];
    v.alive = false;
    v.deaths++;
    const k = this.players.get(killer);
    if (k && killer !== victim && k.team !== v.team) k.kills++;
    for (const id of assists) {
      const a = this.players.get(id);
      if (a && id !== killer && id !== victim && a.team !== v.team) a.assists = (a.assists ?? 0) + 1;
    }
    const out = [{ type: 'kill', killer, victim, scores: this.scores(), teams: this.teamScores() }];
    if (this.act?.id === victim) {
      this.act = null;
      out.push({ type: 'act', id: null });
    }
    if (this.bomb.state === 'carried' && this.bomb.carrier === victim) {
      this.bomb = { state: 'dropped', carrier: null, pos: at ? { x: at.x, y: at.y, z: at.z } : this.bomb.pos, site: null, fuse: 0 };
      if (!this.bomb.pos) this._handTo();
      else out.push(this._bombEv());
    }
    out.push(...this._checkElimination());
    return out;
  }

  /** A player joined mid-match: they sit out the round and play the next. */
  add(id, team = 0) {
    if (this.players.has(id) || this.state === 'idle' || this.state === 'end') return;
    this.players.set(id, { id, team: team === 1 ? 1 : 0, kills: 0, deaths: 0, assists: 0, alive: false });
  }

  remove(id) {
    const p = this.players.get(id);
    if (!p || this.state === 'idle' || this.state === 'end') {
      this.players.delete(id);
      return [];
    }
    this.players.delete(id);
    const teams = new Set([...this.players.values()].map((q) => q.team));
    if (this.players.size < 2 || teams.size < 2) return [this._end()];
    const out = [];
    if (this.act?.id === id) {
      this.act = null;
      out.push({ type: 'act', id: null });
    }
    if (this.bomb.state === 'carried' && this.bomb.carrier === id) out.push(...this._handTo());
    if (this.state === 'live') out.push(...this._checkElimination());
    return out;
  }

  /**
   * @param {number} dt
   * @param {{where?:(id:number)=>({x:number,y:number,z:number}|null), using?:Set<number>|number[]}} [w]
   *   where: a player's position; using: who holds the use key (plant / defuse)
   */
  tick(dt, w = {}) {
    if (this.state === 'idle' || this.state === 'end') return [];
    this.clock += dt;
    this.timeLeft -= dt;
    const out = [];
    if (this.state === 'countdown' || (this.state === 'post' && this.timeLeft <= 1e-9)) {
      if (this.timeLeft > 1e-9) return out;
      if (this.state === 'post' && Math.max(...this.wins) >= this.rounds) {
        out.push(this._end());
        return out;
      }
      return this._nextRound();
    }
    if (this.state === 'prep') {
      if (this.timeLeft <= 1e-9) {
        this.state = 'live';
        this.timeLeft = this.roundTime;
        out.push({ type: 'live', time: this.roundTime });
      }
      return out;
    }
    if (this.state !== 'live') return out;
    const where = w.where ?? (() => null);
    const using = w.using instanceof Set ? w.using : new Set(w.using ?? []);
    const B = this.bomb;
    // a dropped bomb: the first living attacker over it picks it up
    if (B.state === 'dropped' && B.pos) {
      for (const p of this.players.values()) {
        if (!p.alive || p.team !== this.attack) continue;
        const q = where(p.id);
        if (q && flat(q, B.pos) <= BOMB.pickup && Math.abs(q.y - B.pos.y) < 2) {
          this.bomb = { state: 'carried', carrier: p.id, pos: null, site: null, fuse: 0 };
          out.push(this._bombEv());
          break;
        }
      }
    }
    // plant / defuse: one at a time, held, in place
    const can = (id) => {
      const p = this.players.get(id);
      if (!p?.alive || !using.has(id)) return null;
      const q = where(id);
      if (!q) return null;
      if (B.state === 'carried' && B.carrier === id) {
        const s = this.siteAt(q);
        return s ? 'plant' : null;
      }
      if (B.state === 'planted' && p.team !== this.attack && flat(q, B.pos) <= BOMB.reach && Math.abs(q.y - B.pos.y) < 2) return 'defuse';
      return null;
    };
    if (this.act && can(this.act.id) !== this.act.kind) {
      this.act = null;
      out.push({ type: 'act', id: null });
    }
    if (!this.act) {
      for (const id of using) {
        const kind = can(id);
        if (kind) {
          this.act = { id, kind, t: 0 };
          out.push({ type: 'act', id, kind, dur: kind === 'plant' ? this.plantTime : this.defuseTime });
          break;
        }
      }
    }
    if (this.act) {
      this.act.t += dt;
      const done = this.act.kind === 'plant' ? this.plantTime : this.defuseTime;
      if (this.act.t >= done) {
        const { id, kind } = this.act;
        this.act = null;
        out.push({ type: 'act', id: null });
        if (kind === 'plant') {
          const q = where(id);
          const s = this.siteAt(q);
          this.bomb = { state: 'planted', carrier: null, pos: { x: q.x, y: q.y, z: q.z }, site: s?.label ?? null, fuse: this.fuse };
          this.timeLeft = this.fuse;
          out.push(this._bombEv());
          out.push(...this._checkElimination());
        } else {
          this.bomb = { ...B, state: 'defused' };
          out.push(this._bombEv());
          out.push(this._roundEnd(1 - this.attack, 'defused'));
        }
        return out;
      }
    }
    if (this.timeLeft <= 1e-9) {
      if (this.bomb.state === 'planted') {
        this.bomb = { ...this.bomb, state: 'exploded' };
        out.push(this._bombEv());
        out.push(this._roundEnd(this.attack, 'detonated'));
      } else out.push(this._roundEnd(1 - this.attack, 'time'));
    }
    return out;
  }

  /** The site a point stands in, or null. */
  siteAt(q) {
    if (!q) return null;
    return this.sites.find((s) => flat(q, s) <= s.r && Math.abs(q.y - (s.y ?? 0)) < 2.5) ?? null;
  }

  /** Is this player on the attacking side this round? */
  attacking(id) {
    return this.players.get(id)?.team === this.attack;
  }

  standings() {
    return [...this.players.values()]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id)
      .map((p) => ({ id: p.id, team: p.team, kills: p.kills, deaths: p.deaths, assists: p.assists ?? 0 }));
  }

  // ---------------------------------------------------------------------------

  _nextRound() {
    this.round++;
    // sides swap at the half (after rounds - 1 rounds)
    if (this.round === this.rounds) this.attack = 1 - this.attack;
    this.state = 'prep';
    this.timeLeft = this.prep;
    this.act = null;
    for (const p of this.players.values()) p.alive = true;
    const out = [{ type: 'round', n: this.round, attack: this.attack, wins: [...this.wins], prep: this.prep }];
    for (const p of this.players.values()) out.push({ type: 'respawn', id: p.id });
    this.bomb = { state: 'none', carrier: null, pos: null, site: null, fuse: 0 };
    out.push(...this._handTo());
    return out;
  }

  /** Give the bomb to a living attacker (round start, or its carrier left). */
  _handTo() {
    const att = [...this.players.values()].filter((p) => p.alive && p.team === this.attack);
    if (!att.length) {
      this.bomb = { state: 'none', carrier: null, pos: null, site: null, fuse: 0 };
      return [];
    }
    const c = att[Math.floor(this.rng() * att.length)];
    this.bomb = { state: 'carried', carrier: c.id, pos: null, site: null, fuse: 0 };
    return [this._bombEv()];
  }

  _bombEv() {
    const B = this.bomb;
    return { type: 'bomb', state: B.state, carrier: B.carrier, pos: B.pos ? { ...B.pos } : null, site: B.site, fuse: B.state === 'planted' ? this.timeLeft : 0 };
  }

  _checkElimination() {
    if (this.state !== 'live') return [];
    const att = this.alive(this.attack), def = this.alive(1 - this.attack);
    if (def === 0) return [this._roundEnd(this.attack, 'eliminated')];
    // a planted bomb still has to be defused, whoever is left
    if (att === 0 && this.bomb.state !== 'planted') return [this._roundEnd(1 - this.attack, 'eliminated')];
    return [];
  }

  _roundEnd(winner, reason) {
    this.wins[winner]++;
    this.lastWinner = winner;
    this.state = 'post';
    this.timeLeft = this.post;
    if (this.act) this.act = null;
    const pos = reason === 'detonated' && this.bomb.pos ? { ...this.bomb.pos } : null;
    return { type: 'rend', winner, reason, wins: [...this.wins], n: this.round, pos };
  }

  _end() {
    this.state = 'end';
    const st = this.standings();
    const teams = this.teamScores();
    const winner = teams[0] === teams[1] ? null : teams[0] > teams[1] ? 0 : 1;
    this.winner = winner;
    return { type: 'end', winner, standings: st, teams };
  }
}

/**
 * Two bomb sites for a map: its own (layout.sites) or picked from the walk
 * graph's open ground on the defending half (away from spawns[0], where the
 * attackers start): the two candidates furthest apart across the map, in its
 * middle depth so the defenders have room behind them.
 * @param {object} layout
 * @param {{x:number,y:number,z:number}[]} cands open, flat, reachable points (bots.spawnPoints)
 */
export function bombSites(layout, cands) {
  if (Array.isArray(layout.sites) && layout.sites.length >= 2) return layout.sites.slice(0, 3).map((s, i) => ({ y: 0, r: BOMB.siteR, label: 'ABC'[i], ...s }));
  const sp = layout.spawns?.[0] ?? { x: 1, z: 0 };
  const L = Math.hypot(sp.x, sp.z) || 1;
  const ax = { x: sp.x / L, z: sp.z / L }; // toward the attackers
  const side = { x: -ax.z, z: ax.x };
  const along = (c) => c.x * ax.x + c.z * ax.z;
  const across = (c) => c.x * side.x + c.z * side.z;
  let pool = cands.filter((c) => along(c) <= -0.3 * L && along(c) >= -1.05 * L);
  if (pool.length < 2) pool = cands.filter((c) => along(c) < 0);
  if (pool.length < 2) pool = cands;
  if (!pool.length) return [{ x: -sp.x * 0.6, y: 0, z: -sp.z * 0.6, r: BOMB.siteR, label: 'A' }];
  // prefer the middle depth: a site hard against the back wall is no fight
  const mid = -0.65 * L;
  const score = (c, s) => s * across(c) - 0.6 * Math.abs(along(c) - mid);
  const best = (s) => pool.reduce((a, c) => (score(c, s) > score(a, s) ? c : a));
  const A = best(1), B = best(-1);
  return [A, B].map((c, i) => ({ x: c.x, y: c.y ?? 0, z: c.z, r: BOMB.siteR, label: 'AB'[i] }));
}
