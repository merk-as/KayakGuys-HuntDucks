// Checks the game before a pull request is merged. Run it with:  node tools/check.mjs
// It needs only Node.js 18+ (no npm install). GitHub runs it on every pull request.
//
// What it checks:
//  1. every JavaScript file parses
//  2. every script in index.html exists, and every hunt file is listed in index.html
//  3. every hunt is filled in correctly (species exist, limits make sense, sky is known, decoys exist)
//  4. species data is complete enough for the field guide
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdtempSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [], notes = [];
const err = (m) => errors.push(m);
const read = (p) => readFileSync(join(root, p), 'utf8');

function walk(dir) {
  const out = [];
  for (const f of readdirSync(join(root, dir))) {
    const p = join(dir, f);
    if (statSync(join(root, p)).isDirectory()) { if (f !== 'vendor') out.push(...walk(p)); } else if (f.endsWith('.js') || f.endsWith('.mjs')) out.push(p);
  }
  return out;
}

// 1. syntax
const tmp = mkdtempSync(join(tmpdir(), 'kgcheck-'));
for (const f of [...walk('js'), ...walk('tools')]) {
  const src = read(f);
  const isModule = /^\s*(import|export)\s/m.test(src) || f.endsWith('.mjs');
  const file = isModule ? join(tmp, relative(root, f).replace(/[\\/]/g, '_') + '.mjs') : join(root, f);
  if (isModule) writeFileSync(file, src);
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (e) { err(`${f} does not parse:\n${String(e.stderr || e.message).split('\n').slice(0, 6).join('\n')}`); }
}

// 2. index.html scripts
const html = read('index.html');
const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).filter((s) => !/^https?:/.test(s)).map((s) => s.split('?')[0]);
// every local script and style.css carries the same ?v= so phones load fresh code after an update
const versions = new Set([...html.matchAll(/(?:src|href)="(?:js\/[^"]+\.js|style\.css)(\?v=[^"]*)?"/g)].map((m) => m[1] || 'none'));
if (versions.size !== 1 || versions.has('none')) err(`index.html: every js/ script and style.css needs the same ?v= (found ${[...versions].join(', ')})`);
for (const s of srcs) if (!existsSync(join(root, s))) err(`index.html loads ${s}, but that file does not exist`);
const importMap = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (importMap) for (const p of Object.values(JSON.parse(importMap[1]).imports)) if (!existsSync(join(root, p))) err(`import map points at ${p}, which does not exist`);
const huntFiles = readdirSync(join(root, 'js/hunts')).filter((f) => f.endsWith('.js'));
for (const f of huntFiles) if (!srcs.includes(`js/hunts/${f}`)) err(`js/hunts/${f} is not loaded: add <script defer src="js/hunts/${f}"></script> to index.html`);
const order = srcs.map((s) => s.replace(/^\.\//, ''));
const gi = order.indexOf('js/core/game.js');
for (const f of huntFiles) { const i = order.indexOf(`js/hunts/${f}`); if (i > gi) err(`js/hunts/${f} must be listed before js/core/game.js in index.html`); }

// 3 + 4. load the data the way the browser does, then validate it
const sandbox = { window: {}, console, Math, JSON, Object, Array, Set, Map, Float32Array, Float64Array, Uint8Array, Uint16Array, Int16Array, Uint32Array, Number, String, Boolean, Error };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
const load = (f) => { try { vm.runInContext(`(function(window){${read(f)}\n})(window);`, sandbox, { filename: f }); } catch (e) { err(`${f} failed to load: ${e.message}`); } };
for (const f of ['js/data/species.js', 'js/data/confusion.js', 'js/data/thumbs.js', 'js/data/articles.js', 'js/core/d3engine.js', 'js/core/marsh-map.js', 'js/core/dog.js']) load(f);
for (const f of huntFiles) load(`js/hunts/${f}`);
const W = sandbox.window;
const SPECIES = W.SPECIES || [], SP = Object.fromEntries(SPECIES.map((s) => [s.id, s]));
const D3SP = (W.D3 && W.D3.SPECIES) || {};
if (!SPECIES.length) err('js/data/species.js defined no species');

// "From the blind" articles: complete, and only links to kayakguys.com
{ const seen = new Set();
  for (const a of W.KG_ARTICLES || []) {
    const where = `article "${a.id || a.head || '?'}" (js/data/articles.js)`;
    for (const k of ['id', 'head', 'blurb', 'cta', 'url']) if (typeof a[k] !== 'string' || !a[k].trim()) err(`${where} needs "${k}" (text)`);
    if (a.id) { if (seen.has(a.id)) err(`${where}: the id is used twice`); seen.add(a.id); }
    if (typeof a.url === 'string' && !/^https:\/\/kayakguys\.com\//.test(a.url)) err(`${where}: url must start with https://kayakguys.com/`);
  } }

for (const sp of SPECIES) {
  const where = `species "${sp.id}"`;
  for (const k of ['id', 'name', 'group', 'sizeIn', 'flight', 'plumages']) if (sp[k] == null) err(`${where} is missing "${k}"`);
  for (const sex of ['drake', 'hen']) {
    const pl = sp.plumages && sp.plumages[sex];
    if (!pl) { err(`${where} has no ${sex} plumage`); continue; }
    if (!Array.isArray(pl.fieldMarks) || !pl.fieldMarks.length) err(`${where} ${sex} needs at least one field mark`);
  }
  if (!D3SP[sp.id]) err(`${where} has no 3D model in js/core/d3engine.js`);
  if (W.THUMBS && !W.THUMBS[`${sp.id}_drake`]) notes.push(`${where} has no field guide picture (images/thumbs/${sp.id}_drake.webp)`);
}
for (const p of W.CONFUSION || []) for (const k of ['a', 'b']) if (!SP[p[k]]) err(`confusion pair "${p.title}" names unknown species "${p[k]}"`);
for (const [k, v] of Object.entries(W.THUMBS || {})) if (!existsSync(join(root, v))) err(`thumbnail for ${k} points at ${v}, which does not exist`);

// decoys drawn from files: every model and paint sheet must be there
for (const S of Object.values(D3SP)) if (S.glb) {
  for (const sex of ['drake', 'hen']) for (const f of [S.glb[sex], ...((S.sheets && S.sheets[sex]) || [])]) {
    if (!f || !existsSync(join(root, f.split('?')[0]))) err(`decoy "${S.id}" ${sex} needs ${f}, but that file does not exist`);
  }
}

const HUNTS = W.KG_HUNTS || [];
if (!HUNTS.length) err('no hunts were registered (js/hunts/*.js)');
const ids = new Set();
for (const h of HUNTS) {
  const where = `hunt "${h.id || h.name || '?'}"`;
  if (!h.id || typeof h.id !== 'string') err(`${where} needs an id`);
  else if (ids.has(h.id)) err(`${where}: the id is used by another hunt`); else ids.add(h.id);
  for (const k of ['name', 'sub', 'tip']) if (typeof h[k] !== 'string' || !h[k].trim()) err(`${where} needs "${k}" (text)`);
  if (!['dawn', 'clear', 'overcast', 'first', 'fog'].includes(h.sky)) err(`${where}: sky must be dawn, clear, overcast, first or fog`);
  if (h.unlock != null && !(Number.isInteger(h.unlock) && h.unlock > 0 && h.unlock <= 1300)) err(`${where}: unlock must be a whole number from 1 to 1300 (a score players can reach)`);
  if (h.flight != null) { // optional: where the birds come from
    const fl = h.flight;
    if (typeof fl !== 'object') err(`${where}: flight must be an object`);
    else {
      if (fl.from != null && !['sides', 'ahead'].includes(fl.from)) err(`${where}: flight.from must be sides or ahead`);
      if (fl.over != null && !(fl.over >= 5 && fl.over <= 30)) err(`${where}: flight.over must be between 5 and 30 (yards)`);
      if (fl.climb != null && !(fl.climb >= 8 && fl.climb <= 40)) err(`${where}: flight.climb must be between 8 and 40 (yards)`);
      if (fl.bend != null && ![-1, 1].includes(fl.bend)) err(`${where}: flight.bend must be -1 (the river bends left) or 1 (right)`);
      if (fl.channel != null && !(fl.channel >= 0 && fl.channel <= 1)) err(`${where}: flight.channel must be between 0 and 1`);
    }
  }
  if (h.map != null) { // optional: the lie of the land, js/core/marsh-map.js
    const m = h.map, num = (v) => typeof v === 'number' && isFinite(v), pt = (p) => Array.isArray(p) && p.length === 2 && p.every(num), before = errors.length;
    if (!(m.across >= 120 && m.across <= 600)) err(`${where}: map.across must be between 120 and 600 (yards)`);
    if (!Array.isArray(m.water) || !m.water.length) err(`${where}: map.water needs at least one shape`);
    for (const k of ['water', 'land', 'open']) for (const s of m[k] || []) {
      if (s.path) { if (!(Array.isArray(s.path) && s.path.length > 1 && s.path.every(pt) && [].concat(s.wide).every((w) => w > 0))) err(`${where}: a path in map.${k} needs two or more [x, y] points and "wide"`); }
      else if (!(pt(s.at) && pt(s.r) && s.r.every((v) => v > 0))) err(`${where}: a shape in map.${k} needs at: [x, y] and r: [across, down]`);
    }
    if (h.scene && h.scene.water === 'river' && !(m.water && m.water[0] && m.water[0].path)) err(`${where}: a river's first map.water shape must be a path`);
    for (const s of m.spots || []) if (!s.name || !pt(s.at)) err(`${where}: every map spot needs a name and at: [x, y]`);
    if (errors.length === before) {
      const M = W.MarshMap.make(h); if (M.seats.length < 20) err(`${where}: the map has hardly anywhere to put the kayak (${M.seats.length} places). It needs more open water beside cover`);
      else M.spots.forEach((q, i) => { const s = m.spots && m.spots[i]; if (s && Math.hypot(q.x - s.at[0], q.y - s.at[1]) > 30) notes.push(`${where}: map spot "${s.name}" is a long way from any usable edge, so it moved to ${Math.round(q.x)}, ${Math.round(q.y)}`); });
    }
  }
  if (h.scene != null) { // optional: the hunt's own marsh
    const sc = h.scene, PLANTS = ['smartweed', 'sedge', 'millet', 'bulrush', 'cattail', 'stubble', 'willow'];
    if (typeof sc !== 'object') err(`${where}: scene must be an object`);
    else {
      if (sc.water != null && !['pond', 'marsh', 'big', 'river', 'field'].includes(sc.water)) err(`${where}: scene.water must be pond, marsh, big, river or field`);
      for (const k of ['ice', 'snow', 'snowfall']) if (sc[k] != null && !(sc[k] >= 0 && sc[k] <= 1)) err(`${where}: scene.${k} must be between 0 and 1`);
      if (sc.season != null && !(sc.season >= 0 && sc.season <= 1)) err(`${where}: scene.season must be between 0 (green) and 1 (brown)`);
      if (sc.hide != null && !(sc.hide >= 0.3 && sc.hide <= 2)) err(`${where}: scene.hide must be between 0.3 and 2`);
      for (const [k, v] of Object.entries(sc.plants || {})) {
        if (!PLANTS.includes(k)) err(`${where}: scene.plants has unknown plant "${k}" (known: ${PLANTS.join(', ')})`);
        else if (!(v >= 0 && v <= 1)) err(`${where}: scene.plants.${k} must be between 0 and 1`);
      }
    }
  }
  if (!h.mix || typeof h.mix !== 'object' || !Object.keys(h.mix).length) err(`${where} needs a "mix" of species`);
  else for (const [id, w] of Object.entries(h.mix)) {
    if (!SP[id]) err(`${where}: mix has unknown species "${id}" (known: ${Object.keys(SP).join(', ')})`);
    if (!(typeof w === 'number' && w > 0)) err(`${where}: mix weight for ${id} must be a number above 0`);
  }
  const r = h.rules || {};
  if (!Number.isInteger(r.bag) || r.bag < 1 || r.bag > 25) err(`${where}: rules.bag must be a whole number from 1 to 25`);
  if (r.only) { if (!Array.isArray(r.only)) err(`${where}: rules.only must be a list`); else for (const id of r.only) if (!SP[id]) err(`${where}: rules.only has unknown species "${id}"`); }
  for (const [id, lim] of Object.entries(r.limits || {})) {
    if (!SP[id]) err(`${where}: rules.limits has unknown species "${id}"`);
    if (!Number.isInteger(lim.max) || lim.max < 0) err(`${where}: limit for ${id} needs max (0 or more)`);
    if (lim.hen != null && (!Number.isInteger(lim.hen) || lim.hen < 0 || lim.hen > lim.max)) err(`${where}: hen limit for ${id} must be between 0 and its max`);
    if (lim.max > r.bag) err(`${where}: limit for ${id} is bigger than the bag limit`);
  }
  if (!Array.isArray(h.text) || !h.text.length) err(`${where} needs "text": the rules shown on the briefing screen`);
  if (h.decoys) for (const sex of ['drake', 'hen']) {
    const list = h.decoys[sex];
    if (!Array.isArray(list) || !list.length) { err(`${where}: decoys.${sex} must be a list`); continue; }
    for (const k of list) { const id = k.slice(0, k.lastIndexOf('_')); if (!D3SP[id]) err(`${where}: decoy "${k}" has no 3D model`); }
  }
  const legal = Object.keys(h.mix || {}).filter((id) => (!r.only || r.only.includes(id)) && !((r.limits || {})[id] && r.limits[id].max === 0));
  if (!legal.length) err(`${where}: no species in the mix is legal to shoot`);
}

// report
// share previews (functions/share.js): every hunt should have its own line and picture
{ const fn = read('functions/share.js');
  for (const h of HUNTS) if (h.id && !new RegExp(`\\b${h.id}:\\s*\\{\\s*name:`).test(fn)) notes.push(`hunt "${h.id}" has no share preview yet: add it to HUNTS in functions/share.js with a picture in images/share/ (it shares with the general picture until then)`);
  for (const [, img] of fn.matchAll(/image:\s*'([^']+)'/g)) if (!existsSync(join(root, 'images/share', img))) err(`functions/share.js uses images/share/${img}, but that file does not exist`);
  if (!existsSync(join(root, 'images/share/general.jpg'))) err('images/share/general.jpg is missing (the share preview for hunts without their own picture)'); }

for (const n of notes) console.log('note: ' + n);
if (errors.length) {
  console.error(`\n${errors.length} problem${errors.length === 1 ? '' : 's'} found:\n`);
  for (const e of errors) console.error(' - ' + e.replace(/\n/g, '\n   '));
  process.exit(1);
}
console.log(`All good: ${SPECIES.length} species, ${HUNTS.length} hunts (${HUNTS.map((h) => h.id).join(', ')}).`);
