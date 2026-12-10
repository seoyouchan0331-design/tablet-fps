/**
 * Skin packs: what a skin brings beyond its paint, downloaded only when needed.
 *
 * Fetched for the local player's own skins (weapons/index.js) and for what the
 * inventory shows (ui/gunthumbs.js); never for other players. Their guns are
 * drawn with the standard model in the skin's paint, so a match costs no
 * downloads however many skins exist.
 *
 *   loadSkinPack('rifle', 'gilded')  -> Promise<boolean>  (true once it is all here)
 *   skinReady('rifle', 'gilded')     -> boolean
 *
 * A pack today is the skin's own gun model (models/skins/<gun>-<skin>.json, its own
 * file in the build). Kill banner, kill sound, effects and finisher motion go the
 * same way: a field on the skin (skins.js), a file per skin, loaded here, so a
 * skin's extras never sit in the main download.
 */
import { addSculpted } from './models/sculpted.js';
import { packModel, markModelLoaded } from './skins.js';

// the build makes each skin file its own chunk; node (tests, tools) has no bundler and imports the file itself
let GLOB = null;
try {
  GLOB = import.meta.glob('./models/skins/*.json', { import: 'default' });
} catch {
  GLOB = null;
}
function fetchModel(file) {
  if (GLOB) {
    const f = GLOB[`./models/skins/${file}.json`];
    return f ? f() : Promise.reject(new Error(`no file for ${file}`));
  }
  const spec = './models/skins/' + file + '.json';
  return import(spec, { with: { type: 'json' } }).then((m) => m.default);
}

const _done = new Set();
const _loading = new Map();

export function skinReady(gun, id) {
  const key = packModel(gun, id);
  return !key || _done.has(key);
}

export function loadSkinPack(gun, id) {
  const key = packModel(gun, id);
  if (!key || _done.has(key)) return Promise.resolve(true);
  if (_loading.has(key)) return _loading.get(key);
  const file = key.replace('@', '-');
  const p = fetchModel(file)
    .then((models) => {
      addSculpted(models);
      markModelLoaded(key);
      _done.add(key);
      return true;
    })
    .catch((e) => {
      console.warn(`[skins] ${key}: model not loaded`, e);
      return false;
    })
    .finally(() => _loading.delete(key));
  _loading.set(key, p);
  return p;
}
