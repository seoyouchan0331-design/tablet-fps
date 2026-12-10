/**
 * GILDED EDGE extras: what a kill made with a GILDED gun sounds and looks like.
 * Downloaded with the skin's pack (weapons/skinpacks.js), never in the main bundle.
 *
 *   sound     public/sfx/skins/gilded_*.mp3 (made by tools/sfx/gilded.py): a drawn
 *             blade and a gold sparkle, climbing a step a kill; the 5th a gold chord
 *   Banner    two gold blades cross over a black diamond, a glint runs across,
 *             ELIMINATED in gold; five blade pips for the run
 *   finisher  the kill that ends a round or a match (see finisher below)
 *
 * Like the standard banner, only transform and opacity animate.
 */
import { el, setStyle, setText } from '../../ui/util.js';
import { gildedFinisher } from './gilded-finisher.js';

const GOLD = '#ffb330';

const CSS = `
.gk { position: fixed; left: 50%; top: 62%; z-index: 6; pointer-events: none; display: none; transform: translate(-50%, -50%);
  text-align: center; font-family: var(--ff-d); }
.gk .emb { position: relative; width: 92px; height: 92px; margin: 0 auto 6px; }
.gk .dia { position: absolute; inset: 20px; transform: rotate(45deg); background: linear-gradient(135deg, #22252c, #0b0c0f 70%);
  border: 3px solid #e9b24a; box-shadow: 0 0 0 1px #5a3d0c, 0 0 18px rgba(255,179,48,.55); }
.gk .bl { position: absolute; left: 50%; top: 50%; width: 92px; height: 92px; margin: -46px 0 0 -46px; }
.gk .bl svg { width: 100%; height: 100%; display: block; overflow: visible; }
.gk .num { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff4d6; font-weight: 800;
  font-size: 26px; text-shadow: 0 0 8px rgba(255,190,80,.9), 0 2px 0 #3b2805; }
.gk .glint { position: absolute; inset: 0; overflow: hidden; clip-path: polygon(50% 18%, 82% 50%, 50% 82%, 18% 50%); }
.gk .glint i { position: absolute; top: -20%; left: 0; width: 22px; height: 140%; background: linear-gradient(90deg, transparent, rgba(255,250,225,.95), transparent);
  transform: translateX(-40px) rotate(20deg); }
.gk .pips { display: flex; gap: 5px; justify-content: center; margin-bottom: 7px; }
.gk .pip { width: 18px; height: 6px; transform: skewX(-30deg); background: rgba(255,255,255,.2); }
.gk .pip.on { background: linear-gradient(90deg, #8a5a12, #ffd36e 55%, #fff1c4); box-shadow: 0 0 6px rgba(255,179,48,.7); }
.gk .t { font-weight: 800; font-size: 22px; letter-spacing: .2em; padding-left: .2em;
  background: linear-gradient(180deg, #fff4d2 0%, #ffd36e 42%, #c98a1e 60%, #ffe39a 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 2px 0 rgba(30,18,2,.85)); }
.gk .s { color: #ffd36e; font-weight: 700; font-size: 12px; letter-spacing: .3em; margin-top: 3px; padding-left: .3em; text-shadow: 0 1px 0 #000; }
.gk.max .t { font-size: 28px; }
.gk .rays { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
.gk .rays b { position: absolute; left: -2px; top: -70px; width: 4px; height: 26px; background: linear-gradient(#fff3c8, rgba(255,179,48,0));
  transform-origin: 2px 70px; opacity: 0; }
`;

// a blade: long gold leaf with a dark spine, pointing up from the centre
const BLADE = `<path d="M46 4 L53 40 L48 58 L46 74 L44 58 L39 40 Z" fill="url(#gkg)" stroke="#5a3a08" stroke-width="1.2"/>
<path d="M46 8 L49 40 L46 66 Z" fill="#fff3cf" opacity=".55"/>`;
const SVG = (rot) => `<svg viewBox="0 0 92 92"><defs><linearGradient id="gkg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#fff2c6"/><stop offset=".45" stop-color="#ffc24a"/><stop offset=".7" stop-color="#a86a12"/><stop offset="1" stop-color="#ffd77a"/></linearGradient></defs>
<g transform="rotate(${rot} 46 46)">${BLADE}</g></svg>`;

const LIFE = 2.1;
const TITLES = ['', 'ELIMINATED', 'ELIMINATED', 'ELIMINATED', 'ELIMINATED', 'UNSTOPPABLE'];

class GildedBanner {
  constructor(host) {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = el('div', 'gk', host);
    const emb = el('div', 'emb', this.root);
    this.rays = el('div', 'rays', emb);
    this.rayEls = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const r = el('b', null, this.rays);
      r.style.transform = `rotate(${i * 45 + 22.5}deg)`;
      return r;
    });
    el('div', 'dia', emb);
    this.bl1 = el('div', 'bl', emb);
    this.bl1.innerHTML = SVG(-38);
    this.bl2 = el('div', 'bl', emb);
    this.bl2.innerHTML = SVG(38);
    const gl = el('div', 'glint', emb);
    this.glint = el('i', null, gl);
    this.num = el('div', 'num', emb, '1');
    const pips = el('div', 'pips', this.root);
    this.pips = [0, 1, 2, 3, 4].map(() => el('div', 'pip', pips));
    this.title = el('div', 't', this.root, '');
    this.sub = el('div', 's', this.root, '');
    this.t = LIFE;
    this.level = 1;
  }

  show(level, headshot) {
    this.level = level;
    setText(this.num, String(level));
    this.pips.forEach((p, i) => p.classList.toggle('on', i < level));
    setText(this.title, TITLES[level] ?? 'ELIMINATED');
    setText(this.sub, headshot ? 'HEADSHOT' : 'GILDED EDGE');
    this.root.classList.toggle('max', level >= 5);
    this.t = 0;
    setStyle(this.root, 'display', 'block');
  }

  hide() {
    this.t = LIFE;
    setStyle(this.root, 'display', 'none');
  }

  update(dt) {
    if (this.t >= LIFE) return;
    this.t = Math.min(LIFE, this.t + dt);
    const t = this.t;
    if (t >= LIFE) {
      setStyle(this.root, 'display', 'none');
      return;
    }
    const big = this.level >= 5 ? 1.22 : 1;
    // the banner drops in from a little big; fades over the last 0.4 s
    const pop = Math.min(1, t / 0.22);
    const back = 1 + 2.4 * (pop - 1) ** 3 + 1.4 * (pop - 1) ** 2;
    const s = (1.5 - 0.5 * back) * big;
    const a = t < 0.07 ? t / 0.07 : t > LIFE - 0.4 ? (LIFE - t) / 0.4 : 1;
    setStyle(this.root, 'opacity', a.toFixed(3));
    setStyle(this.root, 'transform', `translate(-50%, -50%) scale(${s.toFixed(3)})`);
    // the blades swing in and cross (a little overshoot), like two drawn swords
    const k = Math.min(1, t / 0.26);
    const e = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;
    const sw = (1 - e) * 70;
    setStyle(this.bl1, 'transform', `rotate(${(-sw).toFixed(1)}deg) scale(${(0.6 + 0.4 * e).toFixed(3)})`);
    setStyle(this.bl2, 'transform', `rotate(${sw.toFixed(1)}deg) scale(${(0.6 + 0.4 * e).toFixed(3)})`);
    setStyle(this.bl1, 'opacity', Math.min(1, t / 0.08).toFixed(3));
    setStyle(this.bl2, 'opacity', Math.min(1, t / 0.08).toFixed(3));
    // a glint runs across the emblem once they cross
    const g = (t - 0.24) / 0.32;
    setStyle(this.glint, 'transform', `translateX(${(-40 + Math.max(0, Math.min(1, g)) * 140).toFixed(1)}px) rotate(20deg)`);
    setStyle(this.glint, 'opacity', g > 0 && g < 1 ? '1' : '0');
    // gold rays flare out as the blades cross (twice on the 5th)
    const rt = (t - 0.2) / 0.45;
    const on = rt > 0 && rt < (this.level >= 5 ? 2 : 1);
    const r = rt % 1;
    for (let i = 0; i < this.rayEls.length; i++) {
      const ray = this.rayEls[i];
      setStyle(ray, 'opacity', on ? (1 - r).toFixed(3) : '0');
      setStyle(ray, 'transform', `rotate(${i * 45 + 22.5}deg) translateY(${(-r * 18).toFixed(1)}px) scaleY(${(0.6 + r * 0.8).toFixed(3)})`);
    }
  }

  dispose() {
    this.root.remove();
    this.style.remove();
  }
}

export default {
  id: 'gilded',
  label: 'GILDED EDGE',
  color: GOLD,
  sound: { kill: 'skins/gilded_kill', final: 'skins/gilded_final', head: 'skins/gilded_head', shatter: 'skins/gilded_shatter' },
  Banner: GildedBanner,
  finisher: gildedFinisher,
};
