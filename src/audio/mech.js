/**
 * Weapon handling sounds, synthesised: no recordings to license or load.
 *
 * Every sound is built from three parts:
 *   tick   - a 1-3 ms broadband transient (the metal-on-metal contact)
 *   ring   - a few decaying sine partials (steel parts ringing after it)
 *   body   - a low decaying tone + low-passed noise (the gun's mass)
 * plus a band-passed noise scrape for things that slide.
 *
 *   magout       release button click + the magazine sliding out
 *   magin        the magazine seating: a hard clack
 *   slap         palm slapping the magazine home
 *   grab         fingers taking the charging handle
 *   pull         the charging handle dragged back (spring + friction)
 *   charge       the handle hitting its rear stop
 *   boltrelease  the bolt slamming home: the loud "chk-chak"
 */

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

function tick(d, sr, at, amp, ms, seed) {
  const n = rng(seed);
  const i0 = Math.floor(at * sr);
  const len = Math.floor((ms / 1000) * sr);
  for (let i = 0; i < len && i0 + i < d.length; i++) d[i0 + i] += n() * amp * Math.exp((-i / len) * 4);
}

function ring(d, sr, at, amp, partials, decay) {
  const i0 = Math.floor(at * sr);
  for (let i = 0; i0 + i < d.length; i++) {
    const t = i / sr;
    const env = Math.exp(-t / decay);
    if (env < 1e-3) break;
    let v = 0;
    for (const [f, a] of partials) v += Math.sin(2 * Math.PI * f * t) * a;
    d[i0 + i] += v * amp * env;
  }
}

function body(d, sr, at, amp, freq, decay, seed) {
  const n = rng(seed);
  const i0 = Math.floor(at * sr);
  let lp = 0;
  for (let i = 0; i0 + i < d.length; i++) {
    const t = i / sr;
    const env = Math.exp(-t / decay);
    if (env < 1e-3) break;
    lp += (n() - lp) * 0.06;
    d[i0 + i] += (Math.sin(2 * Math.PI * freq * t) * 0.8 + lp * 1.4) * amp * env;
  }
}

/** Band-passed noise between t0 and t1, centre sweeping f0 -> f1, with an amplitude shape. */
function scrape(d, sr, t0, t1, amp, f0, f1, q, shape, seed) {
  const n = rng(seed);
  const i0 = Math.floor(t0 * sr), i1 = Math.min(d.length, Math.floor(t1 * sr));
  let y1 = 0, y2 = 0;
  for (let i = i0; i < i1; i++) {
    const u = (i - i0) / (i1 - i0);
    const f = f0 + (f1 - f0) * u;
    const w = (2 * Math.PI * f) / sr;
    const a = Math.sin(w) / (2 * q), c = Math.cos(w);
    const y = (a * n() + 2 * c * y1 - (1 - a) * y2) / (1 + a);
    y2 = y1;
    y1 = y;
    // friction: the level jitters as the parts catch and slip
    const grit = 0.75 + 0.25 * Math.sin(i * 0.013) * Math.sin(i * 0.0071);
    d[i] += y * amp * shape(u) * grit;
  }
}

const STEEL = [[2350, 0.5], [3890, 0.32], [5620, 0.18]];
const STEEL_LOW = [[1480, 0.55], [2710, 0.3], [4120, 0.15]];

export const MECH_LENGTH = { magout: 0.2, magin: 0.22, slap: 0.16, grab: 0.06, pull: 0.16, charge: 0.12, boltrelease: 0.3 };
export const MECH_LEVEL = { magout: 0.55, magin: 0.8, slap: 0.6, grab: 0.3, pull: 0.45, charge: 0.5, boltrelease: 0.95 };

/** One sound as a Float32Array at sample rate `sr`. */
export function synthMech(kind, sr) {
  const d = new Float32Array(Math.floor(sr * (MECH_LENGTH[kind] ?? 0.2)));
  switch (kind) {
    case 'magout':
      tick(d, sr, 0, 0.9, 2, 3);
      ring(d, sr, 0, 0.18, STEEL, 0.012);
      scrape(d, sr, 0.015, 0.17, 0.5, 1800, 1100, 2.5, (u) => Math.sin(Math.PI * u), 5);
      break;
    case 'magin':
      scrape(d, sr, 0, 0.05, 0.3, 1200, 1900, 2.5, (u) => u, 7);
      tick(d, sr, 0.05, 1.0, 3, 9);
      ring(d, sr, 0.05, 0.32, STEEL_LOW, 0.03);
      body(d, sr, 0.05, 0.5, 170, 0.035, 11);
      tick(d, sr, 0.068, 0.5, 2, 13);
      break;
    case 'slap':
      body(d, sr, 0, 0.75, 120, 0.03, 17);
      tick(d, sr, 0, 0.45, 4, 19);
      ring(d, sr, 0.002, 0.08, STEEL_LOW, 0.02);
      break;
    case 'grab':
      tick(d, sr, 0, 0.5, 2, 23);
      ring(d, sr, 0, 0.1, STEEL, 0.01);
      break;
    case 'pull':
      // dragged back against the spring: rising level and pitch, a ratchet of small catches
      scrape(d, sr, 0, 0.15, 0.6, 1500, 3200, 3.2, (u) => 0.3 + 0.7 * u, 29);
      for (let k = 0; k < 4; k++) tick(d, sr, 0.025 + k * 0.03, 0.22, 1, 31 + k);
      break;
    case 'charge':
      tick(d, sr, 0, 0.8, 2, 37);
      ring(d, sr, 0, 0.22, STEEL, 0.02);
      body(d, sr, 0, 0.25, 260, 0.02, 41);
      break;
    case 'boltrelease':
      // chk: the handle and carrier slam forward ...
      tick(d, sr, 0, 1.0, 3, 43);
      ring(d, sr, 0, 0.35, STEEL, 0.04);
      body(d, sr, 0, 0.6, 210, 0.04, 47);
      // ... chak: the bolt locks, a beat later, with the gun's mass behind it
      tick(d, sr, 0.028, 1.0, 3, 53);
      ring(d, sr, 0.028, 0.3, STEEL_LOW, 0.07);
      body(d, sr, 0.028, 0.7, 150, 0.06, 59);
      break;
    default:
      break;
  }
  // soft clip: transients stacking must not crack
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 1.2) * 0.9;
  return d;
}

/**
 * The knife: a blade cutting air is a fast, airy swish, high and thin, with a
 * pitch that rises as the blade speeds up and falls away as it passes; the
 * heavy stab is lower and longer. `hit`: the blade landing, a short tearing
 * noise over a dull body thump.
 */
export const KNIFE_LENGTH = { light: 0.2, heavy: 0.3, hit: 0.18 };
export function synthKnife(kind, sr) {
  const d = new Float32Array(Math.floor(sr * (KNIFE_LENGTH[kind] ?? 0.2)));
  const len = d.length / sr;
  if (kind === 'hit') {
    scrape(d, sr, 0, 0.07, 0.8, 3200, 1400, 1.4, (u) => Math.exp(-u * 3), 61);
    body(d, sr, 0, 0.8, 95, 0.05, 67);
    tick(d, sr, 0, 0.5, 3, 71);
  } else {
    const heavy = kind === 'heavy';
    // the swish: peak loudness and pitch two thirds through, a sharp rise and a long tail
    const shape = (u) => {
      const p = 0.62;
      return u < p ? (u / p) ** 2.2 : Math.exp(-((u - p) / (1 - p)) * 3.2);
    };
    scrape(d, sr, 0, len, heavy ? 0.85 : 0.75, heavy ? 900 : 1500, heavy ? 3600 : 5200, heavy ? 1.6 : 1.9, shape, heavy ? 73 : 79);
    // a second, airier band an octave up: the edge itself
    scrape(d, sr, len * 0.25, len, heavy ? 0.3 : 0.35, heavy ? 3000 : 4500, heavy ? 6500 : 8500, 1.2, (u) => shape(0.25 + 0.75 * u), 83);
  }
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 1.3) * 0.9;
  return d;
}

/**
 * A balisong part knocking on its stop, or two handles slapping together: a
 * hard tick and a short bright metallic ring (a few inharmonic partials).
 * `seed` varies the partials a little so repeats do not sound stamped.
 */
export function synthClack(sr, seed = 1) {
  const d = new Float32Array(Math.floor(sr * 0.09));
  tick(d, sr, 0, 0.9, 2.5, 91 + seed);
  const parts = [[2350, 0.35, 0.03], [3890, 0.28, 0.022], [5710, 0.2, 0.015], [7930, 0.12, 0.01]];
  const j = 1 + ((seed * 0.137) % 1 - 0.5) * 0.08;
  for (const [f, a, tau] of parts) {
    const w = (2 * Math.PI * f * j) / sr;
    for (let i = 0; i < d.length; i++) d[i] += a * Math.sin(w * i) * Math.exp(-i / sr / tau);
  }
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 1.2) * 0.9;
  return d;
}
