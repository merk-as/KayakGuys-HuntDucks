// Flies flocks without a browser and prints how they behave, so you can tune js/core/flight.js.
// Usage: node tools/flight-sim.mjs [species ...]     (default: a few that fly differently)
//
// Each row is 60 flocks. Times are seconds.
//   near    closest the lead bird came, in yards        in40    time it spent in the air within 40 yards
//   behind  time spent behind the blind                 landed  share of flocks that sat down
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis; // the game's files expect a browser
for (const f of ['js/data/species.js', 'js/core/flight.js']) (0, eval)(readFileSync(join(root, f), 'utf8'));
const { Flight, makePlace } = globalThis.Flight, SP = Object.fromEntries(globalThis.SPECIES.map((s) => [s.id, s]));
const rng = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function fly(id, kind, from, seed) {
  const r = rng(seed), side = r() < 0.5 ? -1 : 1, ahead = from === 'ahead';
  const place = makePlace({ wind: ahead ? [side * 0.22, 1] : [side, 0.35], hole: { X: r() * 2 - 1, Z: 18 + 4 * r() }, from, climb: ahead ? 26 : 24, channel: 0.6 });
  const birds = Array.from({ length: 1 + Math.floor(r() * 5) }, () => ({ birdId: true, alive: true, ph: r() * 10 }));
  const f = new Flight({ place, sp: SP[id], birds, kind, side: r() < 0.5 ? -1 : 1, r }), b = birds[0], out = { time: 0, near: 1e9, in40: 0, behind: 0, landed: 0 };
  for (const dt = 1 / 30; !f.done; out.time += dt) {
    f.update(dt); const d = Math.hypot(...b.pos);
    if (b.pos.some(Number.isNaN)) throw new Error(`${id} ${kind}: the bird's position is not a number (seed ${seed})`);
    out.near = Math.min(out.near, d); if (d < 40 && b.act !== 'sit') out.in40 += dt; if (b.pos[2] < 0 && d < 70) out.behind += dt; if (b.act === 'sit') out.landed = 1;
  }
  return out;
}
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['mallard', 'green_winged_teal', 'wood_duck', 'canvasback'];
const table = {};
for (const from of ['sides', 'ahead']) for (const id of ids) for (const kind of ['work', 'buzz', 'pass', 'high']) {
  const runs = Array.from({ length: 60 }, (_, i) => fly(id, kind, from, (i + 1) * 77));
  table[`${from} ${id} ${kind}`] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, +(runs.reduce((s, x) => s + x[k], 0) / runs.length).toFixed(2)]));
}
console.table(table);
