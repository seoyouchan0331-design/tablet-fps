/**
 * Weapon skins: looks only, every skin of a gun shoots the same.
 *
 * A gun skin recolours the low-poly gun (weapons/models/lowpoly.js) slot by
 * slot. The low-poly guns are built from five material buckets:
 *
 *   body    the receiver / frame            (lp_body)
 *   accent  the gun's colour panels         (lp_accent_<gun>)
 *   metal   barrel, bolt, sights            (lp_metal)
 *   dark    ports, slots, magazine          (lp_dark)
 *   grip    grip and stock rubber           (lp_grip)
 *
 * A skin names any of them as { color, rough, metal, glow } — `glow` is an
 * emissive strength (0..2) in the slot's own colour, for neon parts. Slots it
 * leaves out keep the standard look. The 'default' skin of every gun is the
 * standard look itself.
 *
 *   skinsFor('rifle')            every skin of a gun, default first
 *   getSkin('rifle', id)         that skin, or the default when unknown
 *   slotLook('rifle', id, slot)  [color, roughness, metalness, glow]
 *
 * The knife has its own looks (weapons/knife.js KNIFE_SKINS); the inventory
 * lists them under MELEE through the same skinsFor('knife').
 *
 * Kept free of three.js and the DOM, so settings, the menu and the network
 * code can all read it.
 */

/** The guns in the inventory, in menu order. */
export const GUNS = ['pistol', 'smg', 'shotgun', 'rifle', 'sniper'];

/** Inventory columns: [label, weapon ids]. */
export const CATEGORIES = [
  ['SIDEARMS', ['pistol']],
  ['SMGS', ['smg']],
  ['SHOTGUNS', ['shotgun']],
  ['RIFLES', ['rifle']],
  ['SNIPERS', ['sniper']],
  ['MELEE', ['knife']],
];

export const SLOTS = ['body', 'accent', 'metal', 'dark', 'grip'];

/** Rarity tiers: label and colour on the cards. */
export const RARITY = {
  base: { label: 'STANDARD', color: '#8a93a3' },
  rare: { label: 'RARE', color: '#3fb4ff' },
  epic: { label: 'EPIC', color: '#a46bff' },
  legend: { label: 'LEGENDARY', color: '#ffb02e' },
};

/** The standard look of each slot: [colour, roughness, metalness] (same as LOWPOLY_PALETTE). */
const BASE = {
  body: [0x2f353d, 0.55, 0.15],
  metal: [0x7d8692, 0.35, 0.75],
  dark: [0x16191d, 0.6, 0.2],
  grip: [0x23272c, 0.85, 0.0],
};
export const ACCENT = { rifle: 0xff7a1f, smg: 0x19c3d6, pistol: 0xffc21f, shotgun: 0xe0413a, sniper: 0x6fd36a };

const DEFAULT = { id: 'default', label: 'STANDARD', rarity: 'base', parts: {} };

/** gun -> skins (default first). Filled below and by registerSkin. */
const SKINS = new Map(GUNS.map((g) => [g, [DEFAULT]]));

/** The knife's looks, mirrored from knife.js (ids must match KNIFE_SKINS). */
const KNIVES = [
  { id: 'combat', label: 'COMBAT', rarity: 'base' },
  { id: 'karambit', label: 'KARAMBIT', rarity: 'epic' },
  { id: 'butterfly', label: 'BUTTERFLY', rarity: 'legend' },
];
SKINS.set('knife', KNIVES);

const ID_RE = /^[a-z0-9_-]{1,24}$/;

/**
 * Add a skin to a gun (or replace one with the same id).
 * @param {string} gun
 * @param {{id: string, label: string, rarity?: string, parts?: object}} skin
 */
export function registerSkin(gun, skin) {
  const list = SKINS.get(gun);
  if (!list || !skin || !ID_RE.test(skin.id) || skin.id === 'default') return false;
  const s = { rarity: 'rare', parts: {}, ...skin };
  const i = list.findIndex((x) => x.id === s.id);
  if (i >= 0) list[i] = s;
  else list.push(s);
  return true;
}

export function skinsFor(gun) {
  return SKINS.get(gun) ?? [];
}

export function defaultSkin(gun) {
  return gun === 'knife' ? 'combat' : 'default';
}

export function getSkin(gun, id) {
  const list = SKINS.get(gun) ?? [];
  return list.find((s) => s.id === id) ?? list[0] ?? DEFAULT;
}

/** The slot a low-poly material key belongs to, or null (hands, reticle...). */
export function slotOf(key) {
  if (key === 'lp_body') return 'body';
  if (key === 'lp_metal') return 'metal';
  if (key === 'lp_dark') return 'dark';
  if (key === 'lp_grip') return 'grip';
  if (key.startsWith('lp_accent')) return 'accent';
  return null;
}

/** [colour, roughness, metalness, glow] of one slot of a gun wearing a skin. */
export function slotLook(gun, id, slot) {
  const base = slot === 'accent' ? [ACCENT[gun] ?? 0x888888, 0.45, 0.05] : BASE[slot] ?? BASE.body;
  const p = getSkin(gun, id).parts?.[slot];
  return [p?.color ?? base[0], p?.rough ?? base[1], p?.metal ?? base[2], p?.glow ?? 0];
}

/** A saved/received skin map, cleaned: { gun: id } with known ids only. */
export function cleanSkins(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const gun of [...GUNS, 'knife']) {
    const id = raw[gun];
    if (typeof id === 'string' && ID_RE.test(id)) out[gun] = id;
  }
  return out;
}
