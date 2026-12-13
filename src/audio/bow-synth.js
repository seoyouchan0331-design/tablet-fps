/**
 * STORMBOW sounds, made here (no recordings of a bow in the pack):
 *   twang  the string let go: a low plucked note that bends down, a thump of the limbs,
 *          a hiss of air off the vanes
 *   creak  drawing: a dry stretched creak, looped while the draw is held
 *   zap    the storm in it: a short electric crackle on a full-draw shot
 */

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

export function synthTwang(sr, v = 1) {
  const n = Math.floor(sr * 0.55);
  const out = new Float32Array(n);
  const r = rng(0x5eed + v * 977);
  let ph = 0, ph2 = 0, lp = 0, hp = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // the string: ~150 Hz bending down to ~95 Hz, a strong 2nd harmonic, quick decay
    const f = 95 + 60 * Math.exp(-t * 18) + v * 3;
    ph += (2 * Math.PI * f) / sr;
    ph2 += (2 * Math.PI * f * 2.01) / sr;
    const str = (Math.sin(ph) + 0.45 * Math.sin(ph2) + 0.2 * Math.sign(Math.sin(ph)) ) * Math.exp(-t * 9);
    // the limbs: a dull thump in the first 40 ms
    const thump = Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 55) * 1.2;
    // air: high-passed noise, a fast swell and fade
    const nz = r();
    hp = nz - prev + 0.9 * hp;
    prev = nz;
    lp += (hp - lp) * 0.35;
    const air = lp * Math.min(1, t * 120) * Math.exp(-t * 14) * 0.55;
    out[i] = (str * 0.55 + thump + air) * 0.8;
  }
  return out;
}

export function synthCreak(sr) {
  const n = Math.floor(sr * 0.9);
  const out = new Float32Array(n);
  const r = rng(0xc4ee);
  let lp = 0, bp1 = 0, bp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // a stick-slip creak: clicks at a rate that wanders 40-70 Hz, through a woody resonance
    const rate = 55 + 15 * Math.sin(t * 7.3) + 8 * Math.sin(t * 19);
    const click = Math.max(0, Math.sin(2 * Math.PI * rate * t)) ** 18;
    const src = click * (0.7 + 0.3 * r()) + r() * 0.04;
    // two-pole resonator ~900 Hz
    const f = 900, q = 0.94;
    const w = (2 * Math.PI * f) / sr;
    const y = src + 2 * q * Math.cos(w) * bp1 - q * q * bp2;
    bp2 = bp1;
    bp1 = y;
    lp += (y - lp) * 0.5;
    // loop-safe fade at both ends
    const edge = Math.min(1, t / 0.04, (n / sr - t) / 0.04);
    out[i] = lp * 0.09 * edge;
  }
  return out;
}

export function synthZap(sr) {
  const n = Math.floor(sr * 0.35);
  const out = new Float32Array(n);
  const r = rng(0x2a9);
  let hold = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // crackle: sample-and-hold noise at a jittering rate, gated in bursts
    if (cnt-- <= 0) {
      hold = r();
      cnt = Math.floor(sr / (1800 + 2400 * Math.abs(r())));
    }
    const gate = Math.sin(t * 2 * Math.PI * 23) > -0.2 ? 1 : 0.2;
    const buzz = Math.sin(2 * Math.PI * (220 - 120 * t) * t) * 0.3;
    out[i] = (hold * gate + buzz) * Math.exp(-t * 10) * 0.35;
  }
  return out;
}
