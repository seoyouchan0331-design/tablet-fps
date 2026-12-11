/**
 * Knife models that come in skin packs (weapons/skinpacks.js puts them here
 * once downloaded; weapons/knife.js builds from them). Kept apart so the
 * knife code and the pack loader need not import each other.
 */
const MODELS = new Map();
export const setKnifeModel = (id, model) => MODELS.set(id, model);
export const knifeModel = (id) => MODELS.get(id) ?? null;
