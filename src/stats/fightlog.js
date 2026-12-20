/**
 * Play log for weapon balance: what really happens in fights, kept by the
 * party host (who judges every hit anyway) and exported as a JSON file.
 *
 * The unit is a FIGHT: two players trading damage, from the first hit until
 * one dies or 3 s pass with no damage between them. Per fight:
 *   a, b      the first to hit and the one hit; wa, wb their held weapons
 *   d, dy     distance and height difference (a over b) at the first hit
 *   ha, hb    their health at the start (b's before that first hit)
 *   da, db    damage each dealt; ba, bb damage each dealt in their first 1 s
 *   hda, hdb  head hits; win 'a' | 'b' | 'x' (third party) | null (broke off)
 *   t         seconds the fight lasted; src damage by source (ability ids too)
 * Per match and player: seconds held per weapon, shots fired per weapon, and
 * damage dealt / taken per weapon, so pick rate and damage per shot fall out.
 */
const KEY = 'tfps.playlog';
const GAP = 3; // seconds without damage that end a fight
const KEEP = 200; // matches kept

const now = () => performance.now() / 1000;
const r1 = (v) => Math.round(v * 10) / 10;

export class FightLog {
  constructor() {
    this.m = null; // the match being logged
    this._open = new Map(); // "lo|hi" -> fight
    this._acc = 0;
  }

  /** Make sure a match is open (idempotent). */
  begin(info) {
    if (this.m) return;
    this.m = { v: 1, at: new Date().toISOString(), map: info.map, mode: info.mode, players: info.players, fights: [], per: {} };
    this._open.clear();
  }

  /** Forget an unfinished match (a new one is starting). */
  drop() {
    this.m = null;
    this._open.clear();
    this._acc = 0;
  }

  _per(id, w) {
    const p = (this.m.per[id] ??= {});
    return (p[w] ??= { held: 0, shots: 0, dmg: 0, taken: 0, kills: 0, deaths: 0 });
  }

  /** Once a frame: every second, add a second to what each living player holds (held() -> [[id, weapon]]). */
  tick(dt, held) {
    if (!this.m) return;
    this._acc += dt;
    if (this._acc < 1) return;
    this._acc -= 1;
    for (const [id, w] of held()) if (w) this._per(id, w).held++;
    this._sweep(now());
  }

  shot(id, w) {
    if (this.m && w) this._per(id, w).shots++;
  }

  /** A hit the host applied: a hit b with held weapons wa/wb, from source src. */
  hit(h) {
    if (!this.m || h.a === h.b || !(h.amount > 0)) return;
    const t = now();
    this._sweep(t);
    const k = h.a < h.b ? `${h.a}|${h.b}` : `${h.b}|${h.a}`;
    let f = this._open.get(k);
    if (!f) {
      f = {
        a: h.a, b: h.b, wa: h.wa, wb: h.wb, d: r1(h.dist), dy: r1(h.dy), ha: Math.round(h.hpA), hb: Math.round(h.hpB),
        da: 0, db: 0, ba: 0, bb: 0, hda: 0, hdb: 0, win: null, t0: t, last: t, fa: t, fb: null, src: {},
      };
      this._open.set(k, f);
    }
    const side = h.a === f.a ? 'a' : 'b';
    if (side === 'b' && f.fb == null) f.fb = t;
    const first = side === 'a' ? f.fa : f.fb;
    f['d' + side] += h.amount;
    if (t - first <= 1) f['b' + side] += h.amount;
    if (h.head) f['hd' + side]++;
    f.src[h.src] = (f.src[h.src] ?? 0) + Math.round(h.amount);
    f.last = t;
    this._per(h.a, h.wa).dmg += h.amount;
    this._per(h.b, h.wb).taken += h.amount;
    if (h.killed) {
      this._per(h.a, h.wa).kills++;
      this._per(h.b, h.wb).deaths++;
      this._close(k, f, side);
      // the victim's other fights: someone else finished them
      for (const [k2, f2] of this._open) if (f2.a === h.b || f2.b === h.b) this._close(k2, f2, 'x');
    }
  }

  _close(k, f, win) {
    this._open.delete(k);
    f.win = win;
    f.t = r1(f.last - f.t0);
    f.da = Math.round(f.da); f.db = Math.round(f.db); f.ba = Math.round(f.ba); f.bb = Math.round(f.bb);
    delete f.t0; delete f.last; delete f.fa; delete f.fb;
    this.m.fights.push(f);
  }

  _sweep(t) {
    for (const [k, f] of this._open) if (t - f.last > GAP) this._close(k, f, null);
  }

  /** The match ended: close what's open and store it. */
  end(winner) {
    if (!this.m) return;
    for (const [k, f] of this._open) this._close(k, f, null);
    this.m.winner = winner ?? null;
    for (const p of Object.values(this.m.per)) for (const w of Object.values(p)) { w.dmg = Math.round(w.dmg); w.taken = Math.round(w.taken); }
    if (this.m.fights.length) save(this.m);
    this.m = null;
  }
}

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
function save(m) {
  let all = load();
  all.push(m);
  if (all.length > KEEP) all = all.slice(-KEEP);
  for (let i = 0; i < 4; i++) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); return; } catch { all = all.slice(Math.ceil(all.length / 2)); }
  }
}

/** How many matches are logged on this device. */
export const playLogCount = () => load().length;

/** Download the log as a JSON file. */
export function exportPlayLog() {
  const blob = new Blob([JSON.stringify(load())], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `playlog-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
