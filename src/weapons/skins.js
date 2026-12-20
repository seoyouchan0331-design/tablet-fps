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
 *   glow    energy channels                 (lp_glow, only on skin models)
 *
 * A skin names any of them as { color, rough, metal, glow, edge } — `glow` is an
 * emissive strength (0..2) in the slot's own colour, for neon parts; `edge` how
 * far the bevel highlight lifts toward white (0.2 standard; low on black parts). Slots it
 * leaves out keep the standard look. The 'default' skin of every gun is the
 * standard look itself.
 *
 * A premium skin can also bring its own model: `model: 'gilded'` builds the gun
 * from 'rifle@gilded' (tools/blender/guns.py -> models/skins/rifle-gilded.json)
 * instead of the standard sculpt, same rig. That file is downloaded only for the
 * player's own skins and the inventory (weapons/skinpacks.js); other players'
 * guns keep the standard model in the skin's paint. `reticle: { color, shape: 'dot'|'chevron' }` styles
 * the sight's reticle. `bundle` groups skins sold together.
 *
 * `fx: { tracer, glint, shards }` (0xRRGGBB) gives the player's own shots the skin's
 * tracer, glints and muzzle shards (fx/skinfx.js). `extras: 'gilded'` names the skin's
 * kill sound, kill banner and finisher (weapons/extras/<id>.js), downloaded with its
 * pack and used for kills made with that gun.
 *
 *   skinsFor('rifle')            every skin of a gun, default first (skins still in the
 *                                works, `dev: true`, only in a dev build: the dev artifact
 *                                or ?dev=1 - dev builds carry every skin)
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
export const GUNS = ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'sniper', 'prey', 'kick', 'rail', 'beam', 'star', 'hook', 'twin', 'fist', 'bow', 'rocket', 'maul', 'blade'];

/** Inventory columns: [label, weapon ids]. */
export const CATEGORIES = [
  ['SIDEARMS', ['pistol', 'hook']],
  ['SMGS', ['smg', 'twin']],
  ['SHOTGUNS', ['shotgun', 'kick', 'fist']],
  ['RIFLES', ['rifle', 'beam', 'star']],
  ['LMGS', ['lmg', 'rocket', 'maul']],
  ['SNIPERS', ['sniper', 'prey', 'rail', 'bow']],
  ['MELEE', ['blade', 'knife']],
];

export const SLOTS = ['body', 'accent', 'metal', 'dark', 'grip', 'glow'];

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
  glow: [0xfff2d0, 0.4, 0.0],
};
export const ACCENT = { rifle: 0xff7a1f, smg: 0x19c3d6, pistol: 0xffc21f, shotgun: 0xe0413a, sniper: 0x6fd36a, lmg: 0xb26bff, kick: 0xff5fa8, rail: 0x3a8dff, beam: 0x8a4dff, star: 0x3ddc3d, hook: 0xffa53a, twin: 0x3fd8ff, fist: 0xff7a2a, bow: 0x8b5cff, rocket: 0xff6a2a, maul: 0xff7a1f, blade: 0xd8283a, prey: 0xdcd8d0 };

/** Guns whose standard look has its own energy colour (the railgun's coils). */
const GLOW = { rail: [0x4fdcff, 0.4, 0.0], beam: [0xff3a5c, 0.4, 0.0], star: [0x45e83a, 0.4, 0.0], twin: [0x4ff0ff, 0.4, 0.0], fist: [0xff8a2a, 0.45, 0.0], bow: [0x6fe8ff, 0.4, 0.0], rocket: [0x4ff0ff, 0.4, 0.0], maul: [0x6ff4ff, 0.4, 0.0], blade: [0xff2a3a, 0.4, 0.0], prey: [0xc8000e, 0.4, 0.0] };
/** Guns whose standard look has its own base slots (the grapple revolver: polished steel, walnut grip). */
const GUN_BASE = {
  hook: { body: [0x5c636d, 0.32, 0.8], metal: [0x9aa3ae, 0.22, 0.9], grip: [0x6b3a22, 0.6, 0.0] },
  // FLICKER: a white upper shell over a charcoal lower
  twin: { metal: [0xe9edf2, 0.38, 0.15], body: [0x24282e, 0.5, 0.2], grip: [0x1b1e22, 0.8, 0.0] },
  // IMPACT: gunmetal steel fist, deep navy armour plates
  fist: { metal: [0x8a929c, 0.35, 0.7], body: [0x23304a, 0.5, 0.3], dark: [0x15181d, 0.6, 0.3] },
  // STORMBOW: graphite riser, steel fittings, a charcoal grip wrap
  bow: { body: [0x2b2f38, 0.45, 0.35], metal: [0xa8b0bc, 0.3, 0.8], grip: [0x1a1c21, 0.85, 0.0], dark: [0x17191e, 0.5, 0.3] },
  // SCRAPPER: a graphite launcher with orange bands
  rocket: { body: [0x3a4048, 0.5, 0.35], metal: [0x8a929c, 0.35, 0.7], dark: [0x1c1f24, 0.55, 0.25] },
  // VOLTMAUL: a graphite stone head, a brushed steel handle
  maul: { body: [0x3b3f46, 0.7, 0.15], metal: [0xa3acb8, 0.3, 0.8], dark: [0x1a1d22, 0.6, 0.2] },
  // KAGEBLADE: a near-black blade and guard, a dark wrap
  blade: { body: [0x14161a, 0.3, 0.6], metal: [0x2a2e35, 0.3, 0.7], dark: [0x101215, 0.5, 0.3], grip: [0x1d1a1c, 0.85, 0.0] },
};

const DEFAULT = { id: 'default', label: 'STANDARD', rarity: 'base', parts: {} };

/** gun -> skins (default first). Filled below and by registerSkin. */
const SKINS = new Map(GUNS.map((g) => [g, [DEFAULT]]));

/** The knife's looks, mirrored from knife.js (ids must match KNIFE_SKINS). */
const KNIVES = [
  { id: 'combat', label: 'COMBAT', rarity: 'base' },
  { id: 'karambit', label: 'KARAMBIT', rarity: 'epic' },
  { id: 'butterfly', label: 'BUTTERFLY', rarity: 'legend' },
  // its model comes in a skin pack (models/skins/knife-gilded.json), its kill sound,
  // banner and finisher with it, like the GILDED guns
  { id: 'gilded', label: 'GILDED EDGE', rarity: 'epic', model: 'gilded', bundle: 'gilded-edge', extras: 'gilded' },
];
SKINS.set('knife', KNIVES);

/**
 * Bundles: skins sold together in the SHOP (shop/index.js), for `discount` off
 * their own prices. Their skins also carry `bundle: id`. `items` lists every
 * skin of the set: a bundle goes on sale (outside dev builds) only once all of
 * them are finished.
 */
export const BUNDLES = {
  'gilded-edge': {
    label: 'GILDED EDGE',
    tagline: 'Black steel, mirror-gold blades.',
    color: '#ffb330',
    discount: 0.2,
    items: [['rifle', 'gilded'], ['shotgun', 'gilded'], ['sniper', 'gilded'], ['knife', 'gilded']],
  },
  hellfire: {
    label: 'HELLFIRE',
    tagline: 'Black iron, chrome and chains. It burns.',
    color: '#ff5a14',
    discount: 0.2,
    items: [['rifle', 'hellfire'], ['shotgun', 'hellfire'], ['sniper', 'hellfire'], ['knife', 'hellfire']],
  },
};

// GILDED EDGE: mirror gold blades on a black gun, white-gold energy channels.
const GILDED = {
  body: { color: 0x1a1c21, rough: 0.42, metal: 0.55, edge: 0.05 },
  accent: { color: 0xf2c25a, rough: 0.27, metal: 0.95, edge: 0.3 },
  metal: { color: 0xc99a45, rough: 0.34, metal: 1.0, edge: 0.18 },
  dark: { color: 0x0f1013, rough: 0.5, metal: 0.3, edge: 0.04 },
  grip: { color: 0x141518, rough: 0.8, metal: 0.0, edge: 0.03 },
  glow: { color: 0xffe2a0, rough: 0.4, metal: 0.0, glow: 2.2 },
};
// its shots (fx/skinfx.js): white-gold tracers that leave glints, gold shards at the muzzle
const GILDED_FX = { tracer: 0xffb330, glint: 0xffd98a, shards: 7 };
SKINS.get('rifle').push({
  id: 'gilded', label: 'GILDED EDGE', rarity: 'epic', model: 'gilded', bundle: 'gilded-edge', parts: GILDED, fx: GILDED_FX, extras: 'gilded',
  reticle: { color: 0xffb526, shape: 'chevron' },
});
SKINS.get('shotgun').push({
  id: 'gilded', label: 'GILDED EDGE', rarity: 'epic', model: 'gilded', bundle: 'gilded-edge', parts: GILDED, fx: GILDED_FX, extras: 'gilded',
  reticle: { color: 0xffb526, shape: 'chevron' },
});
SKINS.get('sniper').push({
  id: 'gilded', label: 'GILDED EDGE', rarity: 'epic', model: 'gilded', bundle: 'gilded-edge', parts: GILDED, fx: GILDED_FX, extras: 'gilded',
});

// HELLFIRE (legendary, in the works): a black chopper turned gun - mirror chrome, quilted leather, hellfire glow.
const HELLFIRE = {
  body: { color: 0x121214, rough: 0.38, metal: 0.5, edge: 0.05 },
  accent: { color: 0xaab0ba, rough: 0.16, metal: 1.0, edge: 0.45 },
  metal: { color: 0x7c828c, rough: 0.24, metal: 1.0, edge: 0.25 },
  dark: { color: 0x1b1c20, rough: 0.45, metal: 0.6, edge: 0.05 },
  grip: { color: 0x17171a, rough: 0.7, metal: 0.0, edge: 0.03 },
  glow: { color: 0xff3a00, rough: 0.4, metal: 0.0, glow: 1.8 },
};
const HELLFIRE_FX = { tracer: 0xff5a10, glint: 0xffa040, shards: 8 };
SKINS.get('rifle').push({
  id: 'hellfire', label: 'HELLFIRE', rarity: 'legend', model: 'hellfire', bundle: 'hellfire', parts: HELLFIRE, fx: HELLFIRE_FX,
  reticle: { color: 0xff5a14, shape: 'chevron' }, dev: true,
});

// PREYSIGHT (its own weapon, defs.js `prey`): black hunter's body, bone plates, red glow.
// Its standard look IS this one, on the model drawn for it (the pack sniper@preysight: `base`).
const PREYSIGHT = {
  body: { color: 0x18171b, rough: 0.5, metal: 0.35, edge: 0.06 },
  accent: { color: 0xdcd8d0, rough: 0.24, metal: 0.6, edge: 0.4 },
  metal: { color: 0x8c8a92, rough: 0.26, metal: 0.85, edge: 0.3 },
  dark: { color: 0x5a0410, rough: 0.45, metal: 0.0, glow: 0.55, edge: 0.15 }, // deep red of the lit cracks
  grip: { color: 0x151417, rough: 0.8, metal: 0.0, edge: 0.03 },
  glow: { color: 0xc8000e, rough: 0.4, metal: 0.0, glow: 0.85, edge: 0.4 }, // their hot core
};
const PREY_FX = { tracer: 0xff1426, glint: 0xff5a4a, shards: 10 };
SKINS.set('prey', [{ id: 'default', label: 'PREYSIGHT', rarity: 'legend', model: 'preysight', base: 'sniper', parts: PREYSIGHT, fx: PREY_FX }]);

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

/** A dev build (the dev artifact sets window.__DEV__, or ?dev=1): it lists every skin, finished or not. */
export function devBuild() {
  if (globalThis.__DEV__ === true) return true;
  try { return new URLSearchParams(globalThis.location?.search ?? '').get('dev') === '1'; } catch { return false; }
}

/** The skins a player can pick for a gun; `all` also lists the ones still in the works. */
export function skinsFor(gun, all = devBuild()) {
  const list = SKINS.get(gun) ?? [];
  return all ? list : list.filter((s) => !s.dev);
}

export function defaultSkin(gun) {
  return gun === 'knife' ? 'combat' : 'default';
}

export function getSkin(gun, id) {
  const list = SKINS.get(gun) ?? [];
  return list.find((s) => s.id === id) ?? list[0] ?? DEFAULT;
}

/** The skin's own model key ('rifle@gilded'), or null when it has none. */
export function packModel(gun, id) {
  const s = getSkin(gun, id);
  return s.model ? `${s.base ?? gun}@${s.model}` : null;
}

/** Skin models downloaded so far (weapons/skinpacks.js marks them). */
const LOADED = new Set();
export function markModelLoaded(key) {
  LOADED.add(key);
}

/**
 * The model a gun wears with this skin right now: 'rifle@gilded' once that skin's
 * own model has been downloaded (skinpacks.js), the standard 'rifle' until then.
 */
export function modelOf(gun, id) {
  const key = packModel(gun, id);
  return key && LOADED.has(key) ? key : gun;
}

/** The slot a low-poly material key belongs to, or null (hands, reticle...). */
export function slotOf(key) {
  if (key === 'lp_body') return 'body';
  if (key === 'lp_metal') return 'metal';
  if (key === 'lp_dark') return 'dark';
  if (key === 'lp_grip') return 'grip';
  if (key === 'lp_glow') return 'glow';
  if (key.startsWith('lp_accent')) return 'accent';
  return null;
}

/** [colour, roughness, metalness, glow, edge] of one slot of a gun wearing a skin. */
export function slotLook(gun, id, slot) {
  const base = slot === 'accent' ? [ACCENT[gun] ?? 0x888888, 0.45, 0.05] : (slot === 'glow' && GLOW[gun]) || GUN_BASE[gun]?.[slot] || (BASE[slot] ?? BASE.body);
  const p = getSkin(gun, id).parts?.[slot];
  return [p?.color ?? base[0], p?.rough ?? base[1], p?.metal ?? base[2], p?.glow ?? (slot === 'glow' ? 1.5 : 0), p?.edge ?? 0.2];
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
