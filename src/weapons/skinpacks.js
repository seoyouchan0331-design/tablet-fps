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
 * A pack is the skin's own gun model (models/skins/<gun>-<skin>.json) and its
 * extras (extras/<id>.js: kill sound, kill banner, finisher; the sounds themselves
 * are public/sfx/skins files the audio fetches when asked), each its own file in the
 * build, so a skin's extras never sit in the main download. The shot effects are a
 * few colours on the skin itself (skins.js `fx`).
 *
 *   skinExtras('rifle', 'gilded')  -> the extras module once here, else null
 */
import { addSculpted } from './models/sculpted.js';
import { setKnifeModel } from './models/knifepacks.js';
import { getSkin, packModel, markModelLoaded } from './skins.js';

// the build makes each skin file its own chunk; node (tests, tools) has no bundler and imports the file itself
let GLOB = null;
let XGLOB = null;
try {
  GLOB = import.meta.glob('./models/skins/*.json', { import: 'default' });
  XGLOB = import.meta.glob(['./extras/*.js', '!./extras/*-*.js'], { import: 'default' });
} catch {
  GLOB = XGLOB = null;
}
function fetchModel(file) {
  if (GLOB) {
    const f = GLOB[`./models/skins/${file}.json`];
    return f ? f() : Promise.reject(new Error(`no file for ${file}`));
  }
  const spec = './models/skins/' + file + '.json';
  return import(spec, { with: { type: 'json' } }).then((m) => m.default);
}
function fetchExtras(id) {
  if (XGLOB) {
    const f = XGLOB[`./extras/${id}.js`];
    return f ? f() : Promise.reject(new Error(`no extras ${id}`));
  }
  const spec = './extras/' + id + '.js';
  return import(spec).then((m) => m.default);
}

const _done = new Set();
const _loading = new Map();
const EXTRAS = new Map(); // extras id -> its module (weapons/extras/<id>.js)

/** What a pack holds: [model key | null, extras id | null]. */
function parts(gun, id) {
  return [packModel(gun, id), getSkin(gun, id).id === id ? getSkin(gun, id).extras ?? null : null];
}

export function skinReady(gun, id) {
  const [key, ex] = parts(gun, id);
  return (!key || _done.has(key)) && (!ex || EXTRAS.has(ex));
}

/** The skin's kill sound / banner / finisher (weapons/extras/<id>.js) once downloaded, else null. */
export function skinExtras(gun, id) {
  const ex = id ? parts(gun, id)[1] : null;
  return (ex && EXTRAS.get(ex)) ?? null;
}

export function loadSkinPack(gun, id) {
  const [key, ex] = parts(gun, id);
  const jobs = [];
  if (key && !_done.has(key)) jobs.push(once(key, () => fetchModel(key.replace('@', '-')).then((models) => {
    if (gun === 'knife') setKnifeModel(id, models); // a knife's parts (weapons/knife.js)
    else addSculpted(models);
    markModelLoaded(key);
    _done.add(key);
  })));
  if (ex && !EXTRAS.has(ex)) jobs.push(once(`x:${ex}`, () => fetchExtras(ex).then((m) => {
    EXTRAS.set(ex, m);
  })));
  if (!jobs.length) return Promise.resolve(true);
  return Promise.all(jobs).then((r) => r.every(Boolean));
}

/** One download per file however many ask; resolves true once it is in, false if it failed. */
function once(name, run) {
  if (_loading.has(name)) return _loading.get(name);
  const p = run()
    .then(() => true)
    .catch((e) => {
      console.warn(`[skins] ${name}: not loaded`, e);
      return false;
    })
    .finally(() => _loading.delete(name));
  _loading.set(name, p);
  return p;
}
