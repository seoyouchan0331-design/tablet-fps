// Map props live in src/arena/props/: one file per group, downloaded only for a map
// that uses them (arena/shapes.js loadProps), plus meta.json (every prop's bounds,
// bundled: layouts place props by their size before any geometry is here).
//
//   node tools/props-merge.mjs <glb2json output.json> [...]   add / replace props
//
// A prop goes to the file its name picks (GROUPS below); everything else to kit.json.
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src/arena/props');
const GROUPS = [
  [/^sl[_-]/, 'seoul'],
  [/^pz[_-]/, 'piazza'],
  [/^sw[_-]/, 'saltworks'],
];
export const groupOf = (name) => GROUPS.find(([re]) => re.test(name))?.[1] ?? 'kit';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: node tools/props-merge.mjs <glb2json output.json> [...]');
  process.exit(1);
}
fs.mkdirSync(DIR, { recursive: true });
const files = new Map();
const read = (g) => {
  if (!files.has(g)) {
    const f = path.join(DIR, `${g}.json`);
    files.set(g, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  }
  return files.get(g);
};
for (const f of fs.readdirSync(DIR)) if (f.endsWith('.json') && f !== 'meta.json') read(f.slice(0, -5));
let n = 0;
for (const a of args) {
  for (const [name, p] of Object.entries(JSON.parse(fs.readFileSync(a, 'utf8')))) {
    for (const [g, d] of files) if (g !== groupOf(name)) delete d[name]; // a renamed group: one home only
    read(groupOf(name))[name] = p;
    n++;
  }
}
const meta = {};
for (const [g, d] of [...files].sort()) {
  fs.writeFileSync(path.join(DIR, `${g}.json`), JSON.stringify(d));
  for (const [name, p] of Object.entries(d)) meta[name] = { f: g, min: p.min, max: p.max };
}
const sorted = Object.fromEntries(Object.entries(meta).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(path.join(DIR, 'meta.json'), JSON.stringify(sorted));
console.log(`${n} props merged;`, [...files].map(([g, d]) => `${g} ${Object.keys(d).length}`).join(', '));
