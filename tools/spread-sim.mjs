// Flies seeded hunts over a spread, with no pictures, to see how a change to js/core/spread.js or
// js/core/flight.js plays.  node tools/spread-sim.mjs [hunts per row] [only rows with this in the name]
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), N = +process.argv[2] || 12, only = process.argv[3] || '';
const window = {}; const box = vm.createContext({ window, Math, console });
for (const f of ['js/data/species.js', 'js/core/flight.js', 'js/core/marsh-map.js', 'js/core/spread.js', 'js/hunts/opening-morning.js', 'js/hunts/river-slough.js', 'js/hunts/september-teal.js', 'js/hunts/big-water.js', 'js/hunts/flooded-field.js', 'js/hunts/ice-edge.js', 'js/hunts/flooded-timber.js', 'js/hunts/socked-in.js', 'js/hunts/shooting-light.js']) vm.runInContext(readFileSync(join(root, f), 'utf8'), box, { filename: f });
const MM = window.MarshMap, S = window.Spread, F = window.Flight, SP = Object.fromEntries(window.SPECIES.map((s) => [s.id, s]));
const lerp = (a, b, t) => a + (b - a) * t;
const rng = (a) => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = (mix, r) => { let x = r() * Object.values(mix).reduce((a, b) => a + b, 0); for (const k in mix) { x -= mix[k]; if (x <= 0) return k; } return Object.keys(mix)[0]; };

// spread: a list of decoys, or null for the hole with no opinion of the decoys (how it played before spreads)
function hunt(h, V, wind, spread, seed, shy) {
  const r = rng(seed), fl = h.flight || {}, R = spread && S.read(spread, wind, V), out = { flocks: 0, near: 0, sec: 0, spook: 0, land: 0 };
  let t = 0.5; const due = []; while (t < 72) { due.push(t); t += lerp(5.2, 8.5, r()); }
  const up = [], dt = 0.05;
  for (let now = 0; now < 90; now += dt) {
    while (due.length && due[0] <= now) {
      due.shift(); const id = pick(h.mix, r), sp = SP[id], side = r() < 0.5 ? -1 : 1; let kind = r() < 0.48 ? 'work' : r() < 0.55 ? 'pass' : 'high'; if (sp.group === 'teal' && r() < 0.35) kind = 'buzz';
      const [a, b] = sp.flight.flock || [2, 6], n = Math.max(1, Math.min(7, Math.round(lerp(a, Math.min(b, sp.group === 'teal' ? 7 : 5), r()))));
      const birds = Array.from({ length: n }, () => ({ birdId: true, alive: true, ph: r() * 10 })), o = { near: false, spook: false, land: false }; out.flocks++;
      const hole = R ? S.pickHole(R, r) : V.mid;
      const place = F.makePlace({ wind: [wind.x, wind.z], hole, decoys: spread || [], from: fl.from || 'sides', climb: fl.climb || 24, bend: fl.bend || -1, over: fl.over || 0, channel: fl.channel == null ? 0.5 : fl.channel, eye: 1.3, course: V.course, water: V.onWater, draw: R ? R.draw : undefined, shy: R ? shy : 0 });
      const f = new F.Flight({ place, sp, birds, kind, side, r, on: (w) => { if (w === 'spook') o.spook = true; if (w === 'touch') o.land = true; } });
      if (now < 12) for (let k = now < 4 ? 9 : 5; k > 0; k--) f.update(1);
      up.push({ f, birds, o });
    }
    let inR = false;
    for (const u of up) if (!u.f.done) { u.f.update(dt); for (const b of u.birds) { const d = Math.hypot(...b.pos), az = Math.abs(Math.atan2(b.pos[0], b.pos[2])); if (az < 1.75 && d < 40) inR = true; if (az < 0.9 && d < 35) u.o.near = true; } }
    if (inR) out.sec += dt;
  }
  for (const u of up) for (const k of ['near', 'spook', 'land']) if (u.o[k]) out[k]++;
  return out;
}
const [marsh, river] = window.KG_HUNTS;
const views = new Map(), view = (h, i) => { const k = h.id + i; if (!views.has(k)) { const M = MM.make(h); views.set(k, MM.view(M, M.spots[i])); } return views.get(k); }; // the map as seen from one of its good spots
function row(name, h, wind, make, shy = 0.4, spot = 0) {
  if (!name.includes(only)) return;
  const V = view(h, spot), s = { flocks: 0, near: 0, sec: 0, spook: 0, land: 0 }; let draw = 0;
  for (let i = 0; i < N; i++) { const w = wind || S.windFor(rng(i * 77 + 5), h === river), d = make && make(w, rng(i * 31 + 1), V); if (d) draw += S.read(d, w, V).draw / N; const o = hunt(h, V, w, d, i * 991 + 3, shy); for (const k in s) s[k] += o[k] / N; }
  console.log(name.padEnd(34), 'draw', draw.toFixed(2), ' flocks', s.flocks.toFixed(1), ' in range in front', s.near.toFixed(1), ' seconds in range', s.sec.toFixed(0), ' landed', s.land.toFixed(1), ' spooked', s.spook.toFixed(1));
}
const auto = () => (w, r, V) => S.layout(S.bestShape(w), w, V, S.DEFAULT, r), at = (list) => () => list.map(([X, Z]) => ({ X, Z }));
row('marsh, before spreads', marsh, S.windAt(71));
row('marsh, default spread, any wind', marsh, null, auto(marsh));
for (const [n, d] of [['at your back', 15], ['across', 85], ['in your face', 172]]) row(`marsh, default, wind ${n}`, marsh, S.windAt(d), auto(marsh));
const shift = (dx, dz) => (w, r, V) => auto()(w, r, V).map((q) => V.fit(q.X + dx, q.Z + dz));
row('marsh, in face, moved right 9', marsh, S.windAt(172), shift(9, 4));
row('marsh, across, pulled in 10', marsh, S.windAt(85), shift(0, -10));
row('marsh, across, pushed out 12', marsh, S.windAt(85), shift(0, 12));
row('marsh, across, strung out', marsh, S.windAt(85), at([[-14, 38], [14, 38], [-8, 28], [9, 27], [0, 37], [5, 12], [-4, 11], [-15, 32], [15, 31], [0, 21], [-6, 19], [8, 19]]));
row('marsh, across, one tight clump', marsh, S.windAt(85), at([[-2, 20], [0, 20], [2, 20], [-2, 22], [0, 22], [2, 22], [-2, 24], [0, 24], [2, 24], [-1, 18], [1, 18], [0, 26]]));
row('river, before spreads', river, S.windAt(12));
row('river, default, down the river', river, S.windAt(8), auto(river));
row('river, default, in your face', river, S.windAt(174), auto(river));
// every hunt from each of its good spots, with the default spread
for (const h of window.KG_HUNTS) MM.make(h).spots.forEach((s, i) => row(`${h.id}, ${s.name}`, h, null, auto(), 0.4, i));
