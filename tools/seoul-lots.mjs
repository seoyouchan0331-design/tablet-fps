// Writes SEOUL's hanok building lots (houses and garden walls) for the village model:
//   node tools/seoul-lots.mjs   ->  tools/blender/seoul_lots.json
// then: blender -b -P tools/blender/seoulvillage.py -- <out_dir>  (and glb2json, merge into props.json)
import { writeFileSync } from 'node:fs';
import { SEOUL_LOTS } from '../src/arena/seoul.js';

// every lot (the village model reads its neighbours' heights; it builds on houses and walls)
const lots = SEOUL_LOTS;
writeFileSync(new URL('./blender/seoul_lots.json', import.meta.url), JSON.stringify(lots, null, 0));
console.log(`${lots.length} lots -> tools/blender/seoul_lots.json`);
