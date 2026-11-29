/**
 * PowerHost — the host's side of the orbital laser (weapons/orbital.js),
 * shared by a party match (party/index.js) and a duel (match/index.js):
 * when it spawns, who picks it up, where it drops, the beam's life and who
 * it burns. The game mode plugs in how to find players and how to hurt them:
 *
 *   new PowerHost({
 *     layout,                      the map (layout.power: the spot)
 *     players: () => [{ id, bot }],
 *     alive: (id) => bool,
 *     where: (id) => { x, y, z } | null,
 *     canHit: (attacker, victim) => bool,
 *     damage: (attacker, victim, amount, [x, y, z]),
 *     send: (state) => void,       broadcast { at, holder, beam, say } (and apply it here)
 *   })
 *   host.tick()                    every frame
 *   host.fire(id, [x, y, z])       the holder pressed FIRE at the target ring
 *   host.aim(id, [x, y, z])        the holder's beam foot moved
 */
import { BEAM, burns } from './orbital.js';

export class PowerHost {
  constructor(opts) {
    Object.assign(this, opts);
    const now = performance.now() / 1000;
    this.s = { at: null, holder: null, beam: null, until: 0, next: now + BEAM.first, drop: 0, warned: false, tick: 0, sent: 0 };
  }

  tick() {
    const L = this.layout, spot = L?.power;
    if (!spot) return;
    const now = performance.now() / 1000;
    const P = this.s;
    let say = null, changed = false;
    if (!P.at && P.holder == null && !P.beam) {
      if (!P.warned && now >= P.next - BEAM.warn) { P.warned = true; say = 'soon'; }
      if (now >= P.next) { P.at = [spot.x, spot.y, spot.z]; P.drop = 0; say = 'ready'; changed = true; }
    }
    if (P.at) {
      if (P.drop && now > P.drop) {
        Object.assign(P, { at: null, drop: 0, next: now + BEAM.first, warned: false });
        changed = true;
      } else {
        for (const p of this.players()) {
          if (p.bot || !this.alive(p.id)) continue;
          const q = this.where(p.id);
          if (!q || Math.hypot(q.x - P.at[0], q.z - P.at[2]) > 1.3 || Math.abs(q.y - P.at[1]) > 1.5) continue;
          Object.assign(P, { holder: p.id, at: null, drop: 0 });
          say = 'taken';
          changed = true;
          break;
        }
      }
    }
    if (P.holder != null && !this.alive(P.holder)) {
      if (P.beam) Object.assign(P, { beam: null, next: now + BEAM.every, warned: false });
      else {
        // dropped where they fell (unless that was into the void)
        const q = this.where(P.holder);
        const ok = q && (L.killY == null || q.y > L.killY + 2);
        Object.assign(P, ok ? { at: [q.x, q.y, q.z], drop: now + BEAM.drop } : { at: null, next: now + BEAM.first, warned: false });
      }
      P.holder = null;
      changed = true;
    }
    if (P.beam) {
      if (now >= P.until) {
        Object.assign(P, { beam: null, holder: null, next: now + BEAM.every, warned: false });
        changed = true;
      } else {
        if (now >= P.tick) {
          P.tick = now + BEAM.tick;
          const [bx, by, bz] = P.beam;
          for (const p of this.players()) {
            if (p.id === P.holder || !this.alive(p.id) || !this.canHit(P.holder, p.id)) continue;
            const q = this.where(p.id);
            if (q && burns(P.beam, q)) this.damage(P.holder, p.id, BEAM.damage, [bx, by, bz]);
          }
        }
        if (now - P.sent > 0.1) changed = true; // the foot moves: everyone draws it
      }
    }
    if (changed || say) {
      P.sent = now;
      this.send({ at: P.at, holder: P.holder, beam: P.beam, say });
    }
  }

  fire(id, b) {
    const P = this.s, L = this.layout;
    if (P.holder !== id || P.beam || !this.alive(id)) return;
    const ok = Array.isArray(b) && b.length === 3 && b.every(Number.isFinite) && L &&
      Math.abs(b[0]) < L.size / 2 && Math.abs(b[2]) < (L.depth ?? L.size) / 2 && b[1] > -20 && b[1] < 40;
    const q = ok ? { x: b[0], y: b[1], z: b[2] } : this.where(id);
    if (!q) return;
    const now = performance.now() / 1000;
    Object.assign(P, { beam: [q.x, q.y, q.z], until: now + BEAM.time, tick: now + 0.3, sent: 0 });
  }

  aim(id, b) {
    const P = this.s;
    if (!P.beam || P.holder !== id || !Array.isArray(b) || !b.every(Number.isFinite)) return;
    const d = Math.hypot(b[0] - P.beam[0], b[2] - P.beam[2]);
    const max = BEAM.speed * 0.5 + 1.5; // no faster than the beam can follow (reports come ~10 a second)
    const k = d > max ? max / d : 1;
    P.beam = [P.beam[0] + (b[0] - P.beam[0]) * k, b[1], P.beam[2] + (b[2] - P.beam[2]) * k];
  }
}
