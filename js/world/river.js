/* River: a shallow, sandy prairie river for the River Slough hunt (scene.water = 'river').
 *
 * Built from reference photos of Kansas and Nebraska rivers late in the season: a steep cut bank
 * on the outside of the bend with cottonwoods and cedars on top, a low sandbar with willow thickets
 * on the inside, and water a foot or two deep over a rippled sand bottom that you can see into
 * when you look down from the kayak.
 *
 * World3D calls buildRiver() instead of laying out the marsh. Everything here is in yards, in the
 * game's frame (X right, Z ahead, water at Y = 0); three.js gets (X, Y, -Z).
 */
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgb = (c, k = 1, a = 1) => `rgba(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))},${a})`;
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// smooth value noise, 0..1
function noise2(seed) {
  let a = seed >>> 0; const R = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const tab = new Float32Array(4096).map(() => R());
  const h = (i, j) => tab[(Math.imul(i, 374761393) + Math.imul(j, 668265263) >>> 0) % 4096];
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  };
}

// ---------------------------------------------------------------------
//  The lie of the land
// ---------------------------------------------------------------------
// The course of the river, its cut banks (outside each bend) and sandbars (inside) come from the hunt's map
// (js/core/marsh-map.js). This turns them into heights, in the kayak's frame.
export function riverShape(V) {
  const M = V.map, rv = M.river, [n1, n2, n3] = M.noise;
  const near = (X, Z) => { const [x, y] = V.toMap(X, Z); return rv.at(x, y); };
  const bankTop = (x, y) => 3.3 + 1.5 * n1(x * 0.025, y * 0.025) + 0.4 * n3(x * 0.1, y * 0.1);
  // height of the ground (or the river bottom, when below 0) at a point
  function H(X, Z) {
    const [x, y] = V.toMap(X, Z), q = rv.at(x, y), e = q.e;
    const dune = 0.045 * Math.sin(x * 0.9 + y * 0.35 + n1(x * 0.2, y * 0.2) * 6) + 0.05 * (n2(x * 0.15, y * 0.15) - 0.5);
    let h;
    if (e >= 0) {
      // the cut bank and the bottomland on top of it
      const lip = 1.0 + 0.6 * n3(x * 0.3, y * 0.3), face = sstep(0, lip, e); // how far the face runs before it tops out
      const slump = 0.35 * sstep(0, 0.5, e) * (1 - face) * n2((x + y) * 0.3, 3.1); // blocks of bank that have caved in
      const cut = lerp(0.15, bankTop(x, y) + 0.006 * Math.min(e, 120), face) + slump;
      // the sandbar, then a low bank into the willows and the bottomland behind
      const w = rv.bar(q.cut), bar = -0.2 + 0.042 * Math.min(e, 13) + dune * 0.6 + lerp(0, 1.3, sstep(w - 2, w + 4, e)) + sstep(w + 4, w + 46, e) * (0.4 + 0.8 * n1(x * 0.03, y * 0.03));
      h = lerp(bar, cut, q.cut);
    } else { // the channel: shallow on the sandbar side, deepest (about 2.5 ft) along the cut bank
      const bed = -(0.2 + 0.68 * Math.pow(q.t, 1.4)) + dune;
      h = lerp(bed, lerp(bed, lerp(-0.2, 0.15, q.cut), sstep(-2.5, 0, e)), 1); // sand slumped off the foot of the bank
    }
    const u = Math.max(0, Math.abs(Z - 1.35) - 2.2), d = Math.hypot(X, u); // the kayak floats: no ground pokes up through it
    return Math.min(h, lerp(-0.22, h, sstep(0.7, 1.9, d)));
  }
  // walk both banks: fn(X, Z, e, cut) at e yards back from the water, for every step of the channel within reach
  function banks(R, fn, reach = 280) {
    for (let i = 0; i < rv.n; i++) for (const side of [-1, 1]) {
      const p0 = V.toKayak(rv.C[i][0], rv.C[i][1]); if (Math.hypot(p0[0], p0[1]) > reach) continue;
      fn((e) => { const t = R(), j = Math.min(rv.n - 1, i + 1), a = rv.beside(i, side, e), b = rv.beside(j, side, e); return V.toKayak(lerp(a[0], b[0], t), lerp(a[1], b[1], t)); }, rv.cut(i, side), i, side);
    }
  }
  return { H, near, banks, bankTop, n1, n2, n3 };
}

// ---------------------------------------------------------------------
//  Painted textures
// ---------------------------------------------------------------------
export function canvasTex(w, h, paint, repeat = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
// rippled river sand: current ripples, darker troughs with bits of leaf and twig caught in them
function sandTex(R) {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#b09670'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = rgb(R() < 0.5 ? [196, 176, 140] : [140, 118, 86], 1, 0.08 + R() * 0.1); g.beginPath(); g.ellipse(R() * w, R() * h, 4 + R() * 30, 3 + R() * 14, R() * 3, 0, 7); g.fill(); }
    // ripples: wavy crests every ~40 px (about 4 in), each with a lit side and a shaded trough
    for (let k = 0; k < 13; k++) {
      const y0 = k * h / 13, ph = R() * 6, amp = 4 + R() * 5;
      const path = (dy) => { g.beginPath(); for (let x = -8; x <= w + 8; x += 8) { const y = y0 + dy + Math.sin(x * 0.023 + ph) * amp + Math.sin(x * 0.071 + ph * 2) * 2; x === -8 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); };
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(90,70,44,0.28)'; g.lineWidth = 12; path(10);
      g.strokeStyle = 'rgba(70,54,34,0.3)'; g.lineWidth = 4; path(5);
      g.strokeStyle = 'rgba(232,214,178,0.35)'; g.lineWidth = 7; path(-2);
      for (let i = 0; i < 6; i++) { // detritus in the trough
        const x = R() * w, y = y0 + 9 + Math.sin(x * 0.023 + ph) * amp;
        g.fillStyle = rgb([[62, 46, 30], [88, 64, 36], [52, 44, 34]][(R() * 3) | 0], 1, 0.6); g.beginPath(); g.ellipse(x, y, 2 + R() * 5, 1 + R() * 2, R() * 3, 0, 7); g.fill();
      }
    }
    for (let i = 0; i < 2500; i++) { g.fillStyle = rgb(R() < 0.6 ? [70, 58, 44] : [230, 222, 200], 1, 0.35); g.fillRect(R() * w, R() * h, 1.5, 1.5); } // grains
  });
}
// the cut bank face: stacked sand, silt and clay laid down in floods, dark topsoil and roots at the top,
// runnels where rain has washed down it, and swallow holes. v = 0 at the water, 1 at the top of the bank.
function bankTex(R) {
  return canvasTex(512, 512, (g, w, h) => {
    const layers = [ // from the top down: [thickness share, colour]
      [0.1, [74, 60, 44]], [0.05, [104, 86, 62]], [0.12, [150, 128, 96]], [0.04, [118, 104, 88]], [0.14, [170, 148, 112]],
      [0.05, [128, 108, 84]], [0.09, [156, 138, 108]], [0.06, [112, 96, 78]], [0.12, [176, 156, 120]], [0.05, [136, 118, 92]], [0.18, [150, 128, 96]],
    ];
    let y = 0;
    for (const [th, c] of layers) {
      const hh = th * h;
      for (let x = 0; x < w; x += 4) { // wavy, uneven beds
        const off = Math.sin(x * 0.02 + y) * 3 + Math.sin(x * 0.07 + y * 2) * 1.5;
        g.fillStyle = rgb(mixc(c, [146, 126, 96], 0.35), 0.93 + R() * 0.1); g.fillRect(x, y + off, 4, hh + 6); // muted: the beds read, but not as stripes
      }
      y += hh;
    }
    // fine laminations
    for (let i = 0; i < 160; i++) { const yy = R() * h; g.strokeStyle = rgb(R() < 0.5 ? [96, 80, 60] : [196, 178, 140], 1, 0.12 + R() * 0.12); g.lineWidth = 1 + R(); g.beginPath(); g.moveTo(0, yy); for (let x = 0; x <= w; x += 16) g.lineTo(x, yy + Math.sin(x * 0.03 + yy) * 2); g.stroke(); }
    // runnels: streaks running down, a little darker in the groove, lighter on the ridge
    for (let i = 0; i < 70; i++) {
      const x = R() * w, y0 = R() * h * 0.3, len = h * (0.3 + R() * 0.7), wd = 3 + R() * 10;
      const gr = g.createLinearGradient(0, y0, 0, y0 + len); gr.addColorStop(0, 'rgba(60,46,32,0)'); gr.addColorStop(0.3, `rgba(60,46,32,${0.15 + R() * 0.15})`); gr.addColorStop(1, 'rgba(60,46,32,0)');
      g.fillStyle = gr; g.fillRect(x, y0, wd, len);
      g.fillStyle = 'rgba(210,192,156,0.12)'; g.fillRect(x + wd, y0, 2, len);
    }
    const cx = R() * w; for (let i = 0; i < 7; i++) { const x = cx + (R() - 0.5) * 120, yy = h * (0.2 + R() * 0.12); g.fillStyle = 'rgba(30,22,16,0.8)'; g.beginPath(); g.ellipse(x, yy, 2.5 + R() * 1.5, 2 + R(), 0, 0, 7); g.fill(); } // a few bank swallow holes in one band
    for (let i = 0; i < 40; i++) { const x = R() * w, yy = R() * h, rw = 20 + R() * 70; const gr = g.createRadialGradient(x, yy, 1, x, yy, rw); const dk = R() < 0.6; gr.addColorStop(0, dk ? 'rgba(70,56,40,0.22)' : 'rgba(210,190,150,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rw, yy - rw, rw * 2, rw * 2); } // damp and dry patches
    // roots hanging out of the topsoil
    g.lineCap = 'round';
    for (let i = 0; i < 55; i++) {
      let x = R() * w, yy = h * (0.04 + R() * 0.08); const len = 20 + R() * 120, thick = 1 + R() * 3;
      g.strokeStyle = rgb(R() < 0.5 ? [58, 44, 32] : [96, 78, 58], 1, 0.9); g.lineWidth = thick; g.beginPath(); g.moveTo(x, yy);
      for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 10; yy += len / 6; g.lineTo(x, yy); } g.stroke();
    }
    // wet at the bottom where the river laps it
    const gw = g.createLinearGradient(0, h * 0.86, 0, h); gw.addColorStop(0, 'rgba(50,40,28,0)'); gw.addColorStop(1, 'rgba(50,40,28,0.55)');
    g.fillStyle = gw; g.fillRect(0, 0, w, h);
  });
}
// bottomland from above: matted dead grass, leaf litter
function groundTex(R) {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#86704e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { g.fillStyle = rgb([[120, 100, 66], [96, 80, 54], [140, 118, 80], [104, 96, 60]][(R() * 4) | 0], 1, 0.25); g.beginPath(); g.ellipse(R() * w, R() * h, 10 + R() * 50, 6 + R() * 26, R() * 3, 0, 7); g.fill(); }
    g.lineCap = 'round';
    for (let i = 0; i < 4000; i++) {
      const x = R() * w, y = R() * h, a = R() * 6.28, L = 6 + R() * 18;
      g.strokeStyle = rgb([[170, 146, 100], [150, 126, 84], [120, 98, 64], [186, 164, 118], [110, 104, 70]][(R() * 5) | 0], 0.85 + R() * 0.3, 0.7);
      g.lineWidth = 1 + R() * 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
    }
    for (let i = 0; i < 300; i++) { g.fillStyle = rgb([[120, 74, 40], [150, 110, 52], [90, 60, 36]][(R() * 3) | 0], 1, 0.7); g.beginPath(); g.ellipse(R() * w, R() * h, 3 + R() * 3, 2 + R() * 2, R() * 3, 0, 7); g.fill(); } // fallen leaves
  });
}

// an alpha "card" of any size, with coverage-keeping mipmaps so fine twigs don't vanish far off
function alphaTexWH(w, h, paint, coverageMips) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.mipmaps = coverageMips(cv); t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ---------------------------------------------------------------------
//  Trees, painted branch by branch
// ---------------------------------------------------------------------
// Grows a branching skeleton in abstract units, then fits it to the canvas. Each kind of tree
// differs in how it forks, how wide it spreads and how its outer twigs hang.
const TREES = {
  // plains cottonwood: a short massive trunk that forks low into a few big ascending limbs, a broad,
  // open, irregular crown; pale grey upper limbs, a fine haze of twigs, the odd yellow leaf hanging on
  cottonwood: { trunk: 0.24, w: 0.06, depth: 9, fork: [2, 3, 0.3], prune: 0.06, spread: [0.38, 0.72], shrink: [0.66, 0.84], wk: [0.58, 0.7], up: 0.05, out: 0.014, jag: 0.3,
    bark: [[74, 68, 62], [118, 112, 104], [150, 146, 138]], twigCol: [104, 94, 88] },
  // black willow: several leaning stems from one base, a rounded, finer crown that droops at the edges
  willow: { trunk: 0.16, stems: 3, w: 0.04, depth: 9, fork: [2, 3, 0.35], prune: 0.05, spread: [0.34, 0.6], shrink: [0.66, 0.8], wk: [0.58, 0.68], up: 0.02, out: 0.03, droop: 0.06, jag: 0.38,
    bark: [[60, 52, 46], [92, 82, 72], [120, 110, 96]], twigCol: [124, 98, 66] },
  // hackberry / elm in the understory: smaller, twiggier, darker
  small: { trunk: 0.28, w: 0.05, depth: 9, fork: [2, 3, 0.4], prune: 0.08, spread: [0.45, 0.8], shrink: [0.64, 0.8], wk: [0.58, 0.7], up: 0.03, out: 0.015, jag: 0.42,
    bark: [[66, 62, 58], [98, 92, 86], [128, 122, 116]], twigCol: [92, 80, 74] },
  // pin oak and its kind in bottomland timber: a long straight trunk, then a narrow crown of many limbs
  oak: { trunk: 0.62, w: 0.036, depth: 9, fork: [2, 3, 0.45], prune: 0.05, spread: [0.4, 0.8], shrink: [0.5, 0.86], wk: [0.55, 0.7], up: 0.05, out: 0.004, jag: 0.26, straight: true,
    bark: [[62, 56, 50], [104, 97, 88], [140, 134, 124]], twigCol: [98, 86, 78] },
  // rough-leaf dogwood / buckbrush thicket: many thin red-brown stems from the ground
  brush: { trunk: 0.0, stems: 11, w: 0.018, depth: 6, fork: [2, 2, 0.4], prune: 0.05, spread: [0.25, 0.45], shrink: [0.7, 0.85], wk: [0.6, 0.75], up: 0.06, out: 0.01, jag: 0.3,
    bark: [[86, 50, 40], [118, 72, 56], [140, 96, 74]], twigCol: [112, 68, 52] },
};
export function paintTree(g, W, Hh, R, kind, leafAmt) {
  const T = TREES[kind], segs = [], tips = [];
  const grow = (x, y, a, len, w, d) => {
    const steps = Math.max(2, Math.round(len * 26));
    let cx = x, cy = y;
    for (let s = 0; s < steps; s++) {
      a += (R() - 0.5) * T.jag * (T.straight && d === T.depth ? 0.12 : 1); // crooked
      a -= a * T.up * (d / T.depth) * 2;               // thick limbs turn upward
      a += Math.sign(a) * T.out;                       // outer ones reach out
      if (T.droop && d < 3) a += Math.sign(a) * T.droop; // and willow tips sag
      const nx = cx + Math.sin(a) * len / steps, ny = cy + Math.cos(a) * len / steps;
      segs.push([cx, cy, nx, ny, lerp(w, w * 0.78, s / steps), lerp(w, w * 0.78, (s + 1) / steps), d]);
      cx = nx; cy = ny;
    }
    if (d <= 0 || (d < T.depth - 2 && R() < T.prune)) { tips.push([cx, cy, a]); return; }
    const n = R() < T.fork[2] ? T.fork[1] : T.fork[0];
    const lead = (R() - 0.5) * 0.2; // one fork carries on as the leader, the others angle off it
    for (let k = 0; k < n; k++) {
      const sp = lerp(T.spread[0], T.spread[1], R()) * (k === 0 ? 0.35 : 1) * (k % 2 ? -1 : 1);
      grow(cx, cy, a + lead + sp + (R() - 0.5) * 0.25, len * lerp(T.shrink[0], T.shrink[1], R()) * (k === 0 ? 1.05 : 1),
        w * lerp(T.wk[0], T.wk[1], R()) * (k === 0 ? 1.15 : 0.9), d - 1);
    }
  };
  if (T.stems) {
    for (let k = 0; k < T.stems; k++) grow((R() - 0.5) * 0.06, 0, (k / (T.stems - 1 || 1) - 0.5) * (kind === 'brush' ? 0.7 : 0.9) + (R() - 0.5) * 0.2, kind === 'brush' ? 0.3 : 0.3, T.w * (0.7 + R() * 0.4), T.depth - (R() < 0.5 ? 1 : 0));
  } else grow(0, 0, (R() - 0.5) * 0.15, T.trunk, T.w, T.depth);
  // fit to the canvas: base at the bottom middle
  let x0 = 0, x1 = 0, y1 = 0.01;
  for (const s of segs) { x0 = Math.min(x0, s[2]); x1 = Math.max(x1, s[2]); y1 = Math.max(y1, s[3]); }
  const sc = Math.min((Hh * 0.97) / y1, (W * 0.48) / Math.max(-x0, x1, 0.01));
  const X = (x) => W / 2 + x * sc, Y = (y) => Hh - y * sc;
  g.lineCap = 'round'; g.lineJoin = 'round';
  // thinnest first, so the limbs draw over their own twigs. Fine twigs are see-through: from a distance
  // they add up to the soft grey haze a bare crown makes against the sky.
  segs.sort((a, b) => a[4] - b[4]);
  const litPass = [];
  for (const [ax, ay, bx, by, w0, w1, d] of segs) {
    const pw = (w0 + w1) / 2 * sc, f = clamp(d / T.depth, 0, 1);
    if (pw < 1.6) { // twig
      g.strokeStyle = rgb(mixc(T.twigCol, T.bark[1], f), 1, clamp(0.25 + pw * 0.35, 0.25, 0.85)); g.lineWidth = Math.max(0.7, pw);
      g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke(); continue;
    }
    const base = mixc(T.bark[1], T.bark[0], f * f), lit = mixc(T.bark[2], T.bark[1], f * 0.5);
    g.strokeStyle = rgb(base); g.lineWidth = pw;
    g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke();
    if (pw > 3) litPass.push([ax, ay, bx, by, pw, lit]);
  }
  // the sky lights the upper-left side of a round limb (a second pass, so each limb's pieces join up cleanly)
  for (const [ax, ay, bx, by, pw, lit] of litPass) {
    g.strokeStyle = rgb(lit); g.lineWidth = pw * 0.32;
    g.beginPath(); g.moveTo(X(ax) - pw * 0.22, Y(ay)); g.lineTo(X(bx) - pw * 0.22, Y(by)); g.stroke();
  }
  // deep furrows in the big trunks, drawn along each piece of trunk in an opaque dark line
  for (const [ax, ay, bx, by, w0] of segs) {
    const pw = w0 * sc; if (pw < 9) continue;
    g.strokeStyle = rgb(mixc(T.bark[0], T.bark[1], 0.4), 0.85); g.lineWidth = 1;
    for (let k = 0; k < Math.min(5, pw / 6); k++) { const o = (R() - 0.5) * pw * 0.7; g.beginPath(); g.moveTo(X(ax) + o, Y(ay)); g.lineTo(X(bx) + o, Y(by)); g.stroke(); }
  }
  // the last leaves of the year
  if (leafAmt > 0) for (const [tx, ty] of tips) if (R() < leafAmt) for (let k = 0; k < 1 + (R() * 3 | 0); k++) {
    g.fillStyle = rgb([[196, 160, 74], [170, 132, 64], [142, 112, 68]][(R() * 3) | 0], 0.8 + R() * 0.35, 0.95);
    g.beginPath(); g.ellipse(X(tx) + (R() - 0.5) * 8, Y(ty) + (R() - 0.5) * 8, kind === 'willow' ? 1.1 : 2.2, kind === 'willow' ? 3.4 : 2.6, R() * 3, 0, 7); g.fill();
  }
}
// eastern red cedar: dense, dark, bronzy-green in winter, ragged and conical, a little trunk showing
export function paintCedar(g, W, Hh, R) {
  const cols = [[34, 42, 28], [44, 54, 32], [56, 64, 38], [70, 72, 44], [84, 80, 50]];
  g.fillStyle = rgb([70, 54, 42]); g.fillRect(W / 2 - 3, Hh * 0.86, 6, Hh * 0.14);
  const lean = (R() - 0.5) * 0.12, fat = 0.7 + R() * 0.35, ph = R() * 6;
  // ragged outline: the crown is wider in some tiers than others
  const half = (y) => W * 0.46 * fat * Math.pow(clamp((y / Hh - 0.02) / 0.88, 0, 1), 0.8) * (0.72 + 0.28 * Math.sin(y * 0.045 + ph) * Math.sin(y * 0.017 + ph * 2));
  for (let i = 0; i < 9000; i++) {
    const y = Hh * (0.02 + Math.pow(R(), 0.85) * 0.88), hw = half(y);
    const u = (R() - 0.5) * 2, x = W / 2 + lean * (Hh - y) + u * Math.sqrt(Math.abs(u)) * hw * 0.98;
    const edge = Math.abs(x - W / 2 - lean * (Hh - y)) / Math.max(1, hw);
    const ci = clamp(Math.floor(R() * 2.2 + edge * 1.8 + (x < W / 2 ? 0.7 : -0.5) + (1 - y / Hh) * 0.5), 0, 4);
    g.fillStyle = rgb(cols[ci], 0.85 + R() * 0.3); const a = (R() - 0.5) * 1.2 + (x < W / 2 ? -0.5 : 0.5);
    g.beginPath(); g.ellipse(x, y, 1.2 + R() * 1.8, 2.5 + R() * 3.5, a, 0, 7); g.fill();
  }
}
// a distant wooded horizon for the ring around everything: overlapping crowns of bare timber, a few cedars
function treelineTex(R, p) {
  return canvasTex(2048, 256, (g, w, h) => {
    for (let i = 0; i < 260; i++) { // crowns: soft grey-brown domes of twigs
      const x = R() * w, top = h * (0.08 + R() * 0.4), rw = 20 + R() * 50;
      const gr = g.createRadialGradient(x, top + rw * 0.8, 2, x, top + rw * 0.8, rw * 1.1);
      const c = mixc([112, 100, 92], [140, 126, 112], R());
      gr.addColorStop(0, rgb(c, 0.9, 0.95)); gr.addColorStop(0.7, rgb(c, 1, 0.7)); gr.addColorStop(1, rgb(c, 1, 0));
      g.fillStyle = gr; g.fillRect(x - rw * 1.2, top, rw * 2.4, h - top);
      g.strokeStyle = rgb([84, 76, 70], 1, 0.6); g.lineWidth = 1.5;
      for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + (R() - 0.5) * rw * 1.6, top + R() * rw); g.stroke(); }
    }
    for (let i = 0; i < 30; i++) { const x = R() * w, top = h * (0.35 + R() * 0.35), rw = 6 + R() * 8; g.fillStyle = rgb([58, 66, 46], 1, 0.9); g.beginPath(); g.moveTo(x, top); g.lineTo(x + rw, h); g.lineTo(x - rw, h); g.fill(); }
    g.fillStyle = rgb([92, 82, 70]); g.fillRect(0, h * 0.85, w, h * 0.15);
  }, true);
}
// sandbar willow / coyote willow: straight slender whips in clumps, orange-brown, a few narrow yellow leaves
export function willowCard(seed, p, alphaTex, rngf) {
  const R = rngf(seed);
  return alphaTex(512, (g, S) => {
    g.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.55), h = S * (0.5 + R() * 0.48), lean = (R() - 0.5) * S * 0.25;
      const c = mixc([142, 84, 48], [120, 104, 64], R()), x1 = x0 + lean, y1 = S - h;
      g.strokeStyle = rgb(c, 0.75 + R() * 0.35); g.lineWidth = 2 + R() * 2.5;
      g.beginPath(); g.moveTo(x0, S); g.quadraticCurveTo(x0 + lean * 0.3, S - h * 0.5, x1, y1); g.stroke();
      // side shoots and narrow leaves up the top half
      for (let k = 0; k < 7; k++) {
        const t = 0.35 + R() * 0.65, sx = lerp(x0, x1, t), sy = lerp(S, y1, t), a = (R() < 0.5 ? -1 : 1) * (0.25 + R() * 0.5);
        if (R() < 0.45) { g.lineWidth = 1; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.sin(a) * 26, sy - Math.cos(a) * 26); g.stroke(); }
        if (R() < 0.55 + (1 - (p.mixG || 0.5)) * 0.4) {
          g.fillStyle = rgb([[196, 170, 80], [170, 150, 70], [140, 130, 64], [186, 132, 64]][(R() * 4) | 0], 0.85 + R() * 0.25);
          const L = 12 + R() * 12, la = a * 1.6 + (R() - 0.5) * 0.4;
          g.beginPath(); g.ellipse(sx + Math.sin(la) * L / 2, sy - Math.cos(la) * L / 2, 1.8, L / 2, la, 0, 7); g.fill();
        }
      }
    }
  });
}

// ---------------------------------------------------------------------
//  Build it
// ---------------------------------------------------------------------
// ctx: { groups, P, p, R, low, rng, coverageMips, cardField, T, KIND, pick, lane, inSight, view }
export function buildRiver(ctx) {
  const { groups, P, p, R, low, rng, coverageMips } = ctx;
  const V = ctx.view, S = riverShape(V), H = S.H;

  // ---- ground: one mesh from under the kayak out to the horizon, on rings that get coarser with distance ----
  {
    const NR = low ? 150 : 230, NA = low ? 320 : 540, RMAX = 650, A = 6.4;
    const pos = new Float32Array((NR + 1) * NA * 3), grass = new Float32Array((NR + 1) * NA), top = new Float32Array((NR + 1) * NA), idx = [];
    for (let i = 0; i <= NR; i++) {
      const r = RMAX * (Math.exp(A * i / NR) - 1) / (Math.exp(A) - 1);
      for (let j = 0; j < NA; j++) {
        const az = j / NA * Math.PI * 2, X = Math.sin(az) * r, Z = Math.cos(az) * r, k = i * NA + j;
        const h = H(X, Z);
        pos[k * 3] = X; pos[k * 3 + 1] = h; pos[k * 3 + 2] = -Z;
        // where grass has grown over the sand: the bottomland, not the bar or the bank face
        const q = S.near(X, Z), [mx, my] = V.toMap(X, Z), w = V.map.river.bar(q.cut);
        grass[k] = q.e <= 0 ? 0 : lerp(sstep(w - 5, w + 3, q.e) * sstep(0.5, 1.2, h), sstep(0.6, 2.2, h), q.cut);
        grass[k] = clamp(grass[k] - 0.35 * (S.n2(mx * 0.08, my * 0.08) - 0.5) * (1 - grass[k]) * 2, 0, 1);
        top[k] = lerp(1.6, S.bankTop(mx, my), q.cut);
        if (i < NR) { const a = k, b = i * NA + (j + 1) % NA, c = a + NA, d = b + NA; idx.push(a, b, c, b, d, c); } // wound so the normals face up
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aGrass', new THREE.BufferAttribute(grass, 1)); geo.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
    geo.setIndex(idx); geo.computeVertexNormals();
    const tSand = sandTex(rng(301)), tBank = bankTex(rng(302)), tGround = groundTex(rng(303));
    const U = { tSand: { value: tSand }, tBank: { value: tBank }, tGround: { value: tGround }, uTime: ctx.timeU,
      uAbs: { value: new THREE.Vector3(0.22, 0.42, 0.85) }, uMurk: { value: new THREE.Color(0.06, 0.05, 0.025) } };
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(0.74, 0.72, 0.7) }); // bare ground takes the full skylight, so it's toned down to sit with the plants
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'attribute float aGrass; attribute float aTop; varying float vGrass; varying float vTop; varying vec3 vWP; varying vec3 vWN;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGrass = aGrass; vTop = aTop; vWP = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normal;');
      sh.fragmentShader = `uniform sampler2D tSand; uniform sampler2D tBank; uniform sampler2D tGround; uniform float uTime; uniform vec3 uAbs; uniform vec3 uMurk;
        varying float vGrass; varying float vTop; varying vec3 vWP; varying vec3 vWN;
        float h2r(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float nzr(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2r(i), h2r(i+vec2(1,0)), f.x), mix(h2r(i+vec2(0,1)), h2r(i+vec2(1,1)), f.x), f.y); }
        ` + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec3 n = normalize(vWN); vec3 tw = pow(abs(n), vec3(6.0)); tw /= (tw.x + tw.y + tw.z);
          float dist = length(vWP - cameraPosition);
          // sand: two scales so it doesn't tile, ripples fade out far off
          vec3 sand = texture2D(tSand, vWP.xz * 0.28).rgb * 0.6 + texture2D(tSand, vWP.xz * 0.07 + 0.3).rgb * 0.4;
          sand = mix(sand, vec3(0.66, 0.57, 0.43), smoothstep(30.0, 140.0, dist) * 0.6);
          vec3 ground = texture2D(tGround, vWP.xz * 0.16).rgb * 0.55 + texture2D(tGround, vWP.xz * 0.037).rgb * 0.45;
          ground *= 0.8 + 0.4 * nzr(vWP.xz * 0.05);
          vec3 flatC = mix(sand, ground, vGrass);
          float v = clamp(vWP.y / max(vTop, 0.5), 0.0, 1.0);
          vec3 bx = texture2D(tBank, vec2(vWP.z * 0.18, v)).rgb, bz = texture2D(tBank, vec2(vWP.x * 0.18, v)).rgb;
          vec3 face = (bx * tw.x + bz * tw.z) / max(tw.x + tw.z, 1e-3);
          float steep = smoothstep(0.62, 0.35, n.y);
          vec3 alb = mix(flatC, face, steep);
          // wet sand at the waterline
          alb *= mix(1.0, 0.68, smoothstep(0.3, 0.02, vWP.y) * (1.0 - vGrass));
          alb *= 1.0 - 0.22 * smoothstep(0.12, 0.45, vWP.y) * (1.0 - vGrass) * (1.0 - steep) * (1.0 - smoothstep(20.0, 60.0, dist)); // dry sand up close: keep it off pure white in low sun
          diffuseColor.rgb *= alb;`)
        .replace('#include <opaque_fragment>', `
          if (vWP.y < 0.0) {
            // under the water: light comes back up through it, losing red least and blue most (tea-coloured river)
            vec3 Vd = normalize(vWP - cameraPosition);
            float path = (-vWP.y) * (1.0 + 1.0 / max(-Vd.y, 0.08));
            vec3 tr = exp(-uAbs * path);
            // caustics: wavy bright lines dancing on the bottom in the shallows
            vec2 q = vWP.xz * 1.7; float c1 = nzr(q + vec2(uTime * 0.4, uTime * 0.25)) + nzr(q * 1.9 - vec2(uTime * 0.3, -uTime * 0.35));
            float caus = pow(1.0 - abs(c1 - 1.0), 6.0) * 0.5 * smoothstep(1.0, 0.1, -vWP.y) * smoothstep(25.0, 4.0, dist);
            outgoingLight = (outgoingLight * (1.0 + caus)) * tr + uMurk * (1.0 - tr);
          }
          #include <opaque_fragment>`);
    };
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
    groups.bg.add(mesh);
  }

  // ---- far wooded horizon ----
  for (const [r, h, sd, rep, op] of [[700, 34, 11, 14, 1], [480, 30, 12, 10, 1]]) {
    const tex = treelineTex(rng(sd), p); tex.repeat.set(rep, 1); tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.mipmaps = coverageMips(tex.image); tex.generateMipmaps = false; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const g = new THREE.CylinderGeometry(r, r, h, 180, 1, true); g.translate(0, h / 2 + 0.5, 0);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, side: THREE.BackSide, alphaTest: 0.5, transparent: false, opacity: op })));
  }

  // ---- trees: painted cards that always face the kayak (you never move, so they never show their edges) ----
  const texs = { cottonwood: [], willow: [], small: [], brush: [], cedar: [] };
  const nVar = low ? { cottonwood: 4, willow: 2, small: 3, brush: 2, cedar: 2 } : { cottonwood: 7, willow: 3, small: 4, brush: 3, cedar: 3 };
  let sd = 900;
  for (const kind in nVar) for (let v = 0; v < nVar[kind]; v++) {
    const Rt = rng(sd++), leaf = kind === 'cottonwood' ? (v % 3 === 0 ? 0.12 : 0.02) : kind === 'willow' ? 0.25 : kind === 'brush' ? 0.03 : 0.05;
    const [w, h] = kind === 'cedar' ? [256, 512] : kind === 'brush' ? [512, 256] : low ? [512, 512] : [1024, 1024];
    const tex = canvasTex(w, h, (g) => (kind === 'cedar' ? paintCedar(g, w, h, Rt) : paintTree(g, w, h, Rt, kind, leaf)), false);
    tex.anisotropy = 4; texs[kind].push({ tex, aspect: w / h });
  }
  const spots = {}; // kind -> variant -> [X, Y, Z, height]
  const add = (kind, X, Z, h) => {
    const y = H(X, Z); if (y < 0.25) return false;
    const v = (R() * texs[kind].length) | 0; ((spots[kind] = spots[kind] || [])[v] = spots[kind][v] || []).push([X, y - 0.15, Z, h]); return true;
  };
  const kindOf = (r) => (r < 0.5 ? 'cottonwood' : r < 0.62 ? 'cedar' : r < 0.8 ? 'small' : 'willow');
  const tall = (k) => ({ cottonwood: lerp(16, 26, R()), cedar: lerp(5, 10, R()), small: lerp(7, 12, R()), willow: lerp(9, 15, R()), brush: lerp(1.6, 3, R()) }[k]);
  // along the top of each cut bank, and behind the sandbars: willows first, then timber
  S.banks(R, (at, cut) => {
    const w = V.map.river.bar(cut), steep = cut > 0.55;
    for (let k = 0; k < (steep ? 3 : 1); k++) {
      const e = steep ? 2.2 + Math.pow(R(), 1.3) * 55 : w + 1.5 + Math.pow(R(), 1.2) * 60, [X, Z] = at(e), r = Math.hypot(X, Z); if (r < 13) continue;
      const kd = steep ? (e < 6 && R() < 0.5 ? 'cottonwood' : kindOf(R())) : e < w + 10 ? (R() < 0.6 ? 'willow' : 'small') : kindOf(R());
      if (S.near(X, Z).e > (steep ? 1.5 : 6)) add(kd, X, Z, tall(kd) * lerp(0.7, 1, sstep(12, 40, r)) * (!steep && e < w + 10 ? 0.8 : 1));
      if (steep && R() < 0.7) { const [bx, bz] = at(1.4 + R() * 12); if (Math.hypot(bx, bz) > 7) add('brush', bx, bz, tall('brush')); }
    }
  });
  // scattered timber across the whole bottom, out to the haze
  for (let i = 0; i < (low ? 220 : 420); i++) {
    const a = R() * Math.PI * 2, r = lerp(70, 380, Math.sqrt(R())), X = Math.sin(a) * r, Z = Math.cos(a) * r;
    const kd = kindOf(R()); if (S.near(X, Z).e > 18) add(kd, X, Z, tall(kd));
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color(), eul = new THREE.Euler();
  const plane = new THREE.PlaneGeometry(1, 1); plane.translate(0, 0.5, 0);
  { const nn = plane.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); } // lit like the grass: by the sky, evenly
  for (const kind in spots) spots[kind].forEach((list, vi) => {
    if (!list || !list.length) return;
    const { tex, aspect } = texs[kind][vi];
    // two passes: the trunk and limbs solid (they hide what's behind), then the fine twigs blended
    // on top as a see-through haze, the way a bare crown looks against the sky
    const tint = new THREE.Color(1, 1, 1).multiplyScalar(kind === 'cedar' ? 0.95 : 0.9);
    const solid = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.6, side: THREE.DoubleSide, color: tint });
    const soft = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.03, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: tint });
    const mesh = new THREE.InstancedMesh(plane, solid, list.length);
    list.forEach(([X, Y, Z, h], i) => {
      eul.set(0, Math.atan2(X, -Z) + Math.PI, 0); q.setFromEuler(eul);  // face the kayak
      const flip = R() < 0.5 ? -1 : 1;                                   // mirror half of them for variety
      v.set(X, Y, -Z); s.set(h * aspect * flip, h, 1); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
      const k = 0.85 + R() * 0.25; mesh.setColorAt(i, col.setRGB(k, k * (0.97 + R() * 0.04), k * (0.94 + R() * 0.06)));
    });
    mesh.frustumCulled = false; groups.bg.add(mesh);
    if (kind !== 'cedar') { const haze = new THREE.InstancedMesh(plane, soft, list.length); haze.instanceMatrix = mesh.instanceMatrix; haze.instanceColor = mesh.instanceColor; haze.renderOrder = 1; haze.frustumCulled = false; groups.bg.add(haze); }
  });

  // ---- drift: dead trees the river has dropped, grey and barkless, half in the water ----
  {
    const parts = [];
    const log = (x0, y0, z0, x1, y1, z1, r0, r1) => {
      const a = new THREE.Vector3(x0, y0, -z0), b = new THREE.Vector3(x1, y1, -z1), len = a.distanceTo(b);
      const g = new THREE.CylinderGeometry(r1, r0, len, 9, 3); g.translate(0, len / 2, 0);
      const pp = g.attributes.position; for (let i = 0; i < pp.count; i++) { const k = 1 + (R() - 0.5) * 0.25; pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k); }
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
      g.translate(a.x, a.y, a.z); parts.push(g.toNonIndexed());
    };
    const snag = (X, Z, ang, L, r, rise) => { // a trunk lying at an angle, roots at the bank end, limbs sticking up
      const dx = Math.sin(ang) * L, dz = Math.cos(ang) * L, y0 = Math.max(H(X, Z), -0.2) + r * 0.4;
      log(X, y0, Z, X + dx, y0 + rise, Z + dz, r, r * 0.45);
      for (let k = 0; k < 5; k++) { const t = 0.3 + R() * 0.65, bx = X + dx * t, bz = Z + dz * t, by = y0 + rise * t; const la = ang + (R() - 0.5) * 2.4, ll = L * (0.12 + R() * 0.22);
        log(bx, by, bz, bx + Math.sin(la) * ll * 0.5, by + ll * (0.5 + R() * 0.6), bz + Math.cos(la) * ll * 0.5, r * 0.35, r * 0.12); }
      for (let k = 0; k < 7; k++) { const la = R() * 6.28, ll = r * (2 + R() * 3); log(X, y0, Z, X + Math.sin(la) * ll * 0.6, y0 + (R() - 0.3) * ll, Z + Math.cos(la) * ll * 0.6, r * 0.3, r * 0.08); } // root wad
    };
    // cottonwoods fallen off the cut banks into the river, and bleached logs up on the sandbars
    const RV = V.map.river, last = { 1: -99, '-1': -99 };
    for (let i = 4; i < RV.n - 4; i++) for (const side of [1, -1]) {
      const c = RV.cut(i, side), k = RV.C[i][3]; if (k - last[side] < 46 || (c > 0.25 && c < 0.75)) continue; last[side] = k + V.map.noise[1](k, side + 3) * 30;
      const steep = c >= 0.75, a = RV.beside(i, side, steep ? 0.4 : 5), [X, Z] = V.toKayak(a[0], a[1]), d = Math.hypot(X, Z); if (d < 16 || d > 240) continue;
      const b = RV.beside(i, side, steep ? -8 : 5.5), f = V.toKayak(b[0] + RV.N[i][1] * (steep ? -4 : 9), b[1] - RV.N[i][0] * (steep ? -4 : 9)), ang = Math.atan2(f[0] - X, f[1] - Z);
      if (steep) snag(X, Z, ang, 7 + R() * 2.5, 0.28, -0.5); else snag(X, Z, ang, 7 + R() * 3, 0.25, 0.3);
    }
    if (parts.length) {
    let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
    const P3 = new Float32Array(n * 3), N3 = new Float32Array(n * 3); let o = 0;
    for (const g of parts) { P3.set(g.attributes.position.array, o * 3); N3.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P3, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N3, 3));
    groups.bg.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(0.34, 0.31, 0.28) })));
    }
  }

  // ---- plants: dry grass on the banks, willow whips at the back of the bar, smartweed at the edge, and the hide ----
  const { pick, lane, inSight } = ctx, hideK = ctx.hide || 1;
  const put = (layer, kind, X, Z, h, y) => ctx.put(layer, kind, X, -Z, h, y); // ctx.put takes three.js z
  const yAt = (X, Z) => Math.max(H(X, Z), 0) - 0.03;
  // grass along the lip of the cut banks, hanging over the edge; on the sandbars, smartweed and millet in drifts
  // near the water, willow whips at the back and grass on the low bank behind
  const k0 = low ? 0.45 : 1;
  S.banks(R, (at, cut) => {
    const w = V.map.river.bar(cut), p0 = at(4), n = (Math.hypot(p0[0], p0[1]) < 90 ? 34 : 14) * k0;
    for (let i = 0; i < n; i++) {
      if (cut > 0.55) {
        const e = 0.9 + Math.pow(R(), 1.6) * 16, [X, Z] = at(e); if (Math.hypot(X, Z) < 5) continue;
        put('bg', 'bankgrass', X, Z, lerp(0.7, 1.3, R()) * (e < 2 ? 1.2 : 1), yAt(X, Z)); continue;
      }
      const e = R() * (w + 20), [X, Z] = at(e), r = Math.hypot(X, Z); if (r < 9 && e < w) continue;
      const [mx, my] = V.toMap(X, Z), patch = S.n3(mx * 0.12, my * 0.12);
      if (e < w - 5) { if (patch < 0.62 || R() < 0.5) continue; put('bg', pick(['smartweed', 'millet', 'sedge']), X, Z, lerp(0.4, 0.9, R()), yAt(X, Z)); }
      else if (e < w + 4) put('bg', 'willow', X, Z, lerp(1.6, 3.0, R()), yAt(X, Z));
      else put('bg', 'bankgrass', X, Z, lerp(0.7, 1.2, R()), yAt(X, Z));
    }
    // a few clumps standing in the shallows at the foot of the cut bank
    if (cut > 0.6 && R() < 0.7 * k0) { const [X, Z] = at(-R() * 1.6), r = Math.hypot(X, Z); if (r > 4 && r < 80) put(r < 8 ? 'fg' : 'bg', pick(['smartweed', 'sedge']), X, Z, lerp(0.6, 1.1, R()), yAt(X, Z)); }
  });
  // the hide: cut willow and dead grass pulled in around the kayak, a lane open over the bow
  const nHide = Math.round((low ? 900 : 1900) * hideK);
  for (let i = 0; i < nHide; i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(0.55, 12, Math.pow(R(), 1.35));
    const gx = Math.sin(az) * r * 1.15, gz = Math.cos(az) * r;
    const u = (gz - 1.35) / 2.2; if (Math.abs(u) < 1 && Math.abs(gx) < 0.42 * Math.sqrt(1 - u * u) + 0.45) continue; // keep clear of the kayak
    if (r < 1.4 && gz > -0.3) continue;
    let h = lerp(0.7, 1.3, R()) * (r < 3 ? 0.65 : 1), kind;
    if (lane(gx, gz, 0.7)) {
      if (gz > 6.5 || gz < 1.4) continue;
      if (gz < 4.2 && Math.abs(gx) < 0.75) continue;
      h = lerp(0.32, 0.6, R()) * (0.75 + gz * 0.05); kind = pick(['sedge', 'smartweed']);
    } else if (gz > 0 && inSight(gx, gz)) { if (R() < 0.5) continue; h = lerp(0.3, 0.55, R()); kind = pick(['sedge', 'smartweed']); }
    else kind = pick(['willow', 'sedge', 'smartweed']);
    const wet = V.water(gx, gz); // the hide hugs the bank; the river side is left open
    if (wet > 5.5 || (wet > 3 && R() < 0.45)) continue;
    put(r < 8 ? 'fg' : 'bg', kind, gx, gz, h, yAt(gx, gz));
  }
  return S;
}
