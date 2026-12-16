/* Kayak Guys - Duck Hunting ID. Mobile-first, single page.
 * The marsh is a real 3D world (js/world3d.js, three.js); the ducks are drawn by the D3 engine. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const app = $('#app'), cv = $('#scene'), uc = $('#under'), sctx = uc.getContext('2d'), fgc = $('#fg'), fctx = fgc.getContext('2d');
  let ctx = sctx; // 2D drawing goes to the water layer (under the birds) or the effects layer (over everything)
  const W3 = window.World3D; // the 3D marsh: #scene behind the birds, #fg3 (kayak + close cover) in front of them
  let savedOpt = {}; try { savedOpt = JSON.parse(localStorage.getItem('kg_duck_opt')) || {}; } catch (e) { /* none saved */ }
  try { W3.init(cv, $('#fg3'), { quality: savedOpt.quality || 'high' }); } catch (e) { console.error(e); }
  const SPECIES = window.SPECIES || [];
  const SP = {}; SPECIES.forEach(s => SP[s.id] = s);
  const B3 = window.Birds3D, D3 = window.D3, THUMBS = window.THUMBS || {};
  let FL = null; // the 3D flock renderer
  try { FL = new B3.Flock($('#birds'), 20); } catch (e) { console.error(e); }
  if (!FL) { const m = $('#nogl'); if (m) m.style.display = 'flex'; }
  function hexToRgb(h) { h = (h || '#888888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgbS(a, k = 1, alpha = 1) { const [r, g, b] = Array.isArray(a) ? a : hexToRgb(a); const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return alpha >= 1 ? `rgb(${f(r)},${f(g)},${f(b)})` : `rgba(${f(r)},${f(g)},${f(b)},${alpha})`; }
  const CONFUSION = window.CONFUSION || [];

  // ---------- utils ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const store = {
    get(k, d) { try { const v = localStorage.getItem('kg_duck_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('kg_duck_' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  // player options (Options screen), saved on this device
  const OPT = Object.assign({ look: 1, invert: false, birds: 'normal', quality: 'high' }, store.get('opt', {}));
  const BIRD_SIZES = { large: 4.5, normal: 3.2, real: 1.8 };
  const parseLook = x => { const [id, sex] = String(x).split(':'); return { id: id.replace(/[_ ](drake|hen)$/, ''), sex: sex || (/hen$/.test(x) ? 'hen' : /drake$/.test(x) ? 'drake' : null) }; };
  const label = (sp, sex, eclipse) => eclipse && sex === 'drake' ? `${sp.name} (eclipse drake)` : `${sex === 'hen' ? 'Hen' : 'Drake'} ${sp.name}`;
  const shortName = n => n.replace('American ', 'Am. ').replace('Northern ', '');

  // ---------- hunts ----------
  // hunts live in js/hunts/ (one file each, loaded by index.html in menu order)
  const HUNTS = (window.KG_HUNTS || []).map(h => { h.mix = Object.fromEntries(Object.entries(h.mix).filter(([k]) => SP[k])); return h; });

  // ---------- canvas / projection ----------
  // EYE: your eye height sitting in a kayak, in yards. BIRD_K: birds are drawn bigger than life so you can
  // read field marks on a phone (1 = true size). Decoys and birds on the water get a smaller boost.
  let W = 390, H = 844, DPR = 1, EYE = W3.eye, bgKey = '';
  let BIRD_K = BIRD_SIZES[OPT.birds] || BIRD_SIZES.normal; const WATER_K = 0.8;
  function resize() {
    const r = app.getBoundingClientRect();
    W = r.width; H = r.height; DPR = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(W * DPR), ph = Math.round(H * DPR);
    for (const c of [uc, fgc]) { c.width = pw; c.height = ph; }
    if (FL) { FL.canvas.width = pw; FL.canvas.height = ph; }
    W3.resize(W, H, DPR);
  }
  // game (X right, Y up, Z ahead; yards) -> screen px through the 3D camera; vis is false behind you
  const project = (X, Y, Z) => W3.project(X, Y, Z);
  const lenPx = (sp, range) => (sp.sizeIn / 36) * W3.focal() * BIRD_K / Math.max(4, range);

  // ---------- background ----------
  // the marsh for each hunt's sky is built in 3D (World3D.build); this only rebuilds it when the sky changes
  let skyName = 'dawn', sceneOpts = null; // sceneOpts: the hunt's own marsh (water, season, plants)
  function buildBackground(seed) {
    if (bgKey === skyName && seed == null) return; bgKey = skyName;
    W3.build(skyName, seed == null ? 7 : seed, sceneOpts);
  }

  // ---------- ambient scene ----------
  // decoy spreads: mallards on the puddle-duck hunts, a diver spread on big water
  function decoySet(hunt) {
    return (hunt && hunt.decoys) || { drake: ['decoy_mallard_drake'], hen: ['decoy_mallard_hen'] };
  }
  // every model a hunt needs: its birds (eclipse drakes use the hen look) and its decoys
  function huntKeys(hunt) {
    const keys = [];
    for (const id of Object.keys(hunt.mix)) { keys.push(id + '_hen'); if (!hunt.eclipse) keys.push(id + '_drake'); }
    const ds = decoySet(hunt); keys.push(...ds.drake, ...ds.hen);
    return [...new Set(keys)].filter(k => D3 && D3.SPECIES[k.slice(0, k.lastIndexOf('_'))]);
  }
  let decoys = [], reeds = [], clouds = [];
  function buildScene(seed) {
    const r = mulberry(seed);
    decoys = [];
    buildBackground(seed); // the 3D marsh for this hunt's sky
    wind0(r); W3.setView(0, -0.04); // place the spread from the straight-ahead view
    // a hunter's spread: two loose pods either side of an open landing hole, a few stragglers trailing out.
    // Placed in screen space so decoys sit apart the way they do on the water instead of piling up.
    const hole = { X: (r() - 0.5) * 2, Z: lerp(18, 22, r()) };
    const wind = WIND.side; // decoys swing on their anchors and all face into the wind
    const dk = (X, Z) => { const p = project(X, 0, Z); return { sx: p.sx, sy: p.sy, L: lenPx({ sizeIn: 23 }, Math.hypot(X, Z)) * DECOY_K * WATER_K }; };
    const placed = [];
    for (let tries = 0; placed.length < 9 && tries < 2500; tries++) {
      const Z = placed.length < 2 ? lerp(10.5, 13, r()) : lerp(15, 34, Math.pow(r(), 0.8)); // two close in, where you can see the paint
      const X = (r() - 0.5) * Z * 0.7;
      const ldx = (X - hole.X) / (0.16 * Z), ldz = (Z - hole.Z) / 4.5;
      if (ldx * ldx + ldz * ldz < 1) continue; // keep the hole open
      const q = dk(X, Z);
      if (q.sx < W * 0.1 || q.sx > W * 0.9) continue; // mostly clear of the grass at the screen edges
      if (placed.some(o => { const m = (q.L + o.L) / 2; return Math.abs(q.sx - o.sx) < m * 0.6 && Math.abs(q.sy - o.sy) < m * 0.15; })) continue;
      placed.push(Object.assign(q, { X, Z }));
    }
    for (const q of placed) decoys.push({ X: q.X, Z: q.Z, hen: r() < 0.38, ph: r() * 6.28 });
    const set = decoySet(G.hunt);
    decoys.forEach((d, i) => { d.key = d.hen ? set.hen[i % set.hen.length] : set.drake[i % set.drake.length]; d.yaw = wind * (60 + (r() - 0.5) * 50); }); // each swings a little differently on its anchor
    decoys.push({ X: hole.X, Z: hole.Z, jerk: true, ph: 0 });
    decoys.sort((a, b) => b.Z - a.Z);
  }
  // wind for the hunt: one side or the other, light to moderate. Reeds, ripples and decoys follow it.
  const WIND = { side: 1 };
  function wind0(r) { WIND.side = r() < 0.5 ? -1 : 1; W3.setWind(WIND.side, 0.35, 0.45 + r() * 0.5); return WIND.side; }


  const DECOY_K = 0.8; // decoys a touch under life size so the spread doesn't swamp a phone screen
  function drawDecoy(d, t) {
    const p = project(d.X, 0, d.Z);
    const bob = Math.sin(t * 1.4 + d.ph) * 0.6;
    if (d.jerk) { // jerk-rig ripples
      const k = (t * 0.6) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - k)})`; ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) { const kk = (k + i * 0.5) % 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 6 + kk * 40, 2 + kk * 9, 0, 0, Math.PI * 2); ctx.stroke(); }
      return;
    }
    // the decoy itself is a 3D model (draw3D); here only its dark reflection, a ring on the water and the anchor line
    const L = lenPx(SP.mallard || { sizeIn: 23 }, Math.hypot(d.X, d.Z)) * DECOY_K * WATER_K;
    ctx.fillStyle = 'rgba(10,16,20,0.16)'; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + bob * 0.3 + L * 0.04, L * 0.46, L * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + L * 0.04, L * 0.56, L * 0.075, 0, 0, Math.PI * 2); ctx.stroke();
    // anchor cord from the keel, slanting down into the water ahead of the decoy
    const dir = Math.sin((d.yaw || 0) * Math.PI / 180) >= 0 ? 1 : -1, ax = p.sx + dir * L * 0.32, ay = p.sy + L * 0.05 + bob * 0.3;
    const ag = ctx.createLinearGradient(ax, ay, ax + dir * L * 0.3, ay + L * 0.2);
    ag.addColorStop(0, 'rgba(20,22,20,0.45)'); ag.addColorStop(1, 'rgba(20,22,20,0)');
    ctx.strokeStyle = ag; ctx.lineWidth = Math.max(0.6, L * 0.012); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + dir * L * 0.3, ay + L * 0.2); ctx.stroke();
  }


  // centripetal Catmull-Rom: follows the points without the loops and overshoots the plain version makes
  // when the points are spaced unevenly (those showed up as birds darting or jumping)
  function crPoint(p0, p1, p2, p3, u) {
    const kn = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));
    const t1 = kn(p0, p1), t2 = t1 + kn(p1, p2), t3 = t2 + kn(p2, p3), t = t1 + (t2 - t1) * u;
    const L = (a, b, ta, tb) => a.map((v, i) => ((tb - t) * v + (t - ta) * b[i]) / (tb - ta));
    const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
    const B1 = L(A1, A2, 0, t2), B2 = L(A2, A3, t1, t3);
    return L(B1, B2, t1, t2);
  }
  function makePath(kind, side, r, sp) {
    const fast = sp.group === 'teal' || sp.flight.style === 'fast_direct';
    const spd = (sp.flight.speed || 1) * (fast ? 1.15 : 1);
    let pts;
    const F = (G.hunt && G.hunt.flight) || {}; // the hunt's own flight lines (see CONTRIBUTING.md)
    if (F.from === 'ahead') { // a river: birds come up or down the channel and climb out over the timber
      const up = F.climb || 24, dir = r() < 0.5 ? 1 : -1; // dir: passing birds head away from you or come over you
      // some birds follow the water round the bend (low, over the river), the rest come straight over the timber
      const bd = F.bend || -1, water = r() < (F.channel == null ? 0.5 : F.channel);
      if (kind === 'work') {
        const z0 = lerp(22, 28, r());
        pts = (water ? [
          { p: [bd * 98, 17, 140], v: 13, m: 'flap', roll: 0 },
          { p: [bd * 42, 12, 108], v: 12, m: 'flap', roll: 0.2 },          // round the bend, low over the water...
          { p: [bd * 12, 8, 78], v: 10, m: 'flap', roll: 0.3 },
          { p: [-bd * 3, 6, 52], v: 9, m: 'cup', roll: 0.5 },               // ...and straight up the channel to the decoys
        ] : [
          { p: [side * 6, up + 10, 150], v: 13, m: 'flap', roll: 0 },
          { p: [side * 3, up + 3, 95], v: 12, m: 'flap', roll: 0.2 },      // over the timber at the bend...
          { p: [-side * 2, 10, 56], v: 9, m: 'cup', roll: 0.5 },           // ...then dropping down into the channel
        ]).concat([
          { p: [side * 1.5, 4.5, z0 + 8], v: 7, m: 'cup', roll: 0.3 },
          { p: [-side * 1, 3.2, z0], v: 5.5, m: 'cup', roll: 0.1, feet: true },
          { p: [-side * 3, 7, z0 + 4], v: 8, m: 'flap', roll: -0.1 },        // flare...
          { p: [-side * 6, up * 0.6, z0 + 16], v: 10, m: 'flap', roll: 0 },   // ...climb straight up the river...
          { p: [-side * 18, up, z0 + 34], v: 12, m: 'flap', roll: 0.3 },      // ...and only turn off over the bank once above the trees
          { p: [-side * 45, up + 6, z0 + 50], v: 13, m: 'flap', roll: 0 },
        ]);
      } else if (kind === 'buzz') { // low and fast up the channel, right over the decoys and out over your head
        const z = lerp(15, 26, r()), y = lerp(2.5, 5, r());
        pts = [...(water ? [{ p: [bd * 100, y + 9, 142], v: 15 }] : []), { p: water ? [bd * 42, y + 6, 108] : [side * 5, up + 4, 105], v: 15 }, { p: water ? [bd * 8, y + 3, z + 45] : [side * 3, y + 2, z + 40], v: 15 }, { p: [side * 1, y, z], v: 15 }, { p: [-side * 1, y + 5, z - 14], v: 15 }, { p: [-side * 3, up, -18], v: 14 }];
      } else { // pass / high: following the river past you, at a height that clears the timber
        const z = kind === 'high' ? lerp(30, 60, r()) : lerp(18, 45, r()), y = kind === 'high' ? lerp(up, up + 8, r()) : lerp(9, 16, r());
        const a = water ? [bd * lerp(36, 48, r()), y + 2, 108] : [side * lerp(2, 8, r()), Math.max(y + 3, up + 6), z + 95], b = [side * lerp(0, 3, r()), y, z], c = [-side * lerp(1, 6, r()), Math.max(y + 4, up * 0.8), -30];
        const line = water ? [[bd * 100, a[1] + 3, 142], a, b, c] : [a, b, c]; // on the water route, follow the channel round the bend
        pts = (dir > 0 ? line : line.reverse()).map((p) => ({ p, v: kind === 'high' ? 12 : 11 }));
      }
    } else if (kind === 'work') {
      const z0 = lerp(22, 28, r());
      pts = [
        { p: [-side * 62, 26, 80], v: 13, m: 'flap', roll: 0 },
        { p: [-side * 24, 18, 55], v: 12, m: 'flap', roll: 0.4 },
        { p: [side * 10, 11, 38], v: 9, m: 'cup', roll: 0.95 },
        { p: [side * 5, 6, z0 + 6], v: 7, m: 'cup', roll: 0.5 },
        { p: [-side * 1.5, 3.2, z0], v: 5.5, m: 'cup', roll: 0.1, feet: true },
        { p: [-side * 7, 6.5, z0 + 2], v: 8, m: 'flap', roll: -0.2 },
        { p: [-side * 34, 22, 48], v: 13, m: 'flap', roll: 0 }
      ];
    } else if (kind === 'buzz') {
      const z = lerp(15, 26, r()), y = lerp(2.5, 6, r());
      pts = [{ p: [-side * (z * 0.8 + 8), y + 1, z + 3], v: 15 }, { p: [0, y, z], v: 15 }, { p: [side * (z * 0.8 + 8), y + 1.5, z - 2], v: 15 }];
    } else if (kind === 'high') {
      const z = lerp(55, 80, r()), y = lerp(20, 27, r());
      pts = [{ p: [-side * (z * 0.75 + 10), y, z], v: 12 }, { p: [0, y + 1, z - 3], v: 12 }, { p: [side * (z * 0.75 + 10), y + 2, z - 5], v: 12 }];
    } else { // pass
      const z = lerp(32, 62, r()), y = lerp(7, 17, r());
      pts = [{ p: [-side * (z * 0.75 + 8), y + 2, z + 6], v: 11 }, { p: [0, y, z], v: 11 }, { p: [side * (z * 0.75 + 8), y + 3, z - 4], v: 11 }];
    }
    // fly in from far off and leave the same way, so birds never pop in or out of view
    const LEAD = 140, ext = (a, b, up) => { const d = a.map((v, i) => v - b[i]), L = Math.hypot(...d) || 1; const o = a.map((v, i) => v + d[i] / L * LEAD); o[1] += up; return o; };
    pts.unshift({ p: ext(pts[0].p, pts[1].p, 14), v: pts[0].v * 1.1, m: 'flap', roll: 0 });
    pts.push({ p: ext(pts[pts.length - 1].p, pts[pts.length - 2].p, 16), v: pts[pts.length - 1].v * 1.15, m: 'flap', roll: 0 });
    pts.forEach(q => { q.v *= spd; q.m = q.m || 'flap'; q.roll = q.roll || 0; q.p[1] += EYE - 1; }); // paths were laid out for a 1 yd eye
    return samplePath(pts);
  }
  // Walk the curve in small steps and time it by distance, so speed follows the path smoothly.
  // Speeds ease between the points and are limited by how fast a duck can really speed up or brake.
  const ACCEL = 3.5, BRAKE = 5.5; // yd/s per second
  function samplePath(pts) {
    const n = pts.length, P = k => pts[clamp(k, 0, n - 1)].p;
    const ghost = (a, b) => a.map((v, i) => 2 * v - b[i]); // extra point past each end
    const S = [], V = [], seg = [], uu = [];
    for (let i = 0; i < n - 1; i++) {
      const p0 = i === 0 ? ghost(P(0), P(1)) : P(i - 1), p3 = i + 2 >= n ? ghost(P(n - 1), P(n - 2)) : P(i + 2);
      const chord = Math.hypot(...P(i + 1).map((v, k) => v - P(i)[k])), steps = Math.max(4, Math.ceil(chord / 0.6));
      for (let j = (i === 0 ? 0 : 1); j <= steps; j++) {
        const u = j / steps, e = u * u * (3 - 2 * u);
        S.push(crPoint(p0, P(i), P(i + 1), p3, u)); V.push(lerp(pts[i].v, pts[i + 1].v, e)); seg.push(i); uu.push(u);
      }
    }
    const D = [0]; for (let k = 1; k < S.length; k++) D.push(D[k - 1] + Math.hypot(S[k][0] - S[k - 1][0], S[k][1] - S[k - 1][1], S[k][2] - S[k - 1][2]));
    for (let k = 1; k < S.length; k++) V[k] = Math.min(V[k], Math.sqrt(V[k - 1] * V[k - 1] + 2 * ACCEL * (D[k] - D[k - 1]))); // can't speed up too fast
    for (let k = S.length - 2; k >= 0; k--) V[k] = Math.min(V[k], Math.sqrt(V[k + 1] * V[k + 1] + 2 * BRAKE * (D[k + 1] - D[k]))); // or brake too hard
    const T = [0]; for (let k = 1; k < S.length; k++) T.push(T[k - 1] + (D[k] - D[k - 1]) / Math.max(1, (V[k] + V[k - 1]) / 2));
    return { pts, S, T, seg, uu, dur: T[T.length - 1] };
  }
  function pathAt(path, t) {
    const { pts, S, T, seg, uu } = path; t = clamp(t, 0, path.dur - 1e-6);
    let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
    const f = (t - T[lo]) / Math.max(1e-6, T[hi] - T[lo]);
    const pos = S[lo].map((v, i) => v + (S[hi][i] - v) * f);
    const i = seg[lo], u = uu[lo], a = pts[i], b = pts[i + 1];
    return { pos, mode: u < 0.85 ? a.m : b.m, roll: lerp(a.roll, b.roll, u), feet: !!(a.feet || (b.feet && u > 0.6)) };
  }

  // ---------- tunables: fixed for now, meant to improve with levels later ----------
  const TUNE = {
    retrieveSec: 1.8,        // hold time to retrieve one bird
    reloadSecPerShell: 1.5,  // time to load each shell
    shells: 3,               // magazine size
  };

  // ---------- game state ----------
  const G = { state: 'menu', hunt: HUNTS[0], daily: false, seed: 1, t: 0, time: 90, flocks: [], fallers: [], floaters: [], fx: [], schedule: [],
    score: 0, bag: [], shells: 3, reloadT: 0, reloading: false, retrieve: [], hold: null, limitHit: false, shots: [], passes: 0, calls: [0, 0], ended: false, rng: Math.random, attractT: 0 };

  function weightedPick(mix, r) {
    const tot = Object.values(mix).reduce((a, b) => a + b, 0); let x = r() * tot;
    for (const [k, w] of Object.entries(mix)) { x -= w; if (x <= 0) return k; } return Object.keys(mix)[0];
  }

  function spawnFlock(r, attract) {
    const hunt = G.hunt;
    let mix = hunt.mix;
    if (attract) { // menu background: only species already painted
      mix = Object.fromEntries(Object.entries(hunt.mix).filter(([k]) => FL && FL.has(k + '_drake') && FL.has(k + '_hen')));
      if (!Object.keys(mix).length) return;
    }
    const id = weightedPick(mix, r); const sp = SP[id];
    const side = r() < 0.5 ? -1 : 1;
    let kind = r() < 0.48 ? 'work' : r() < 0.55 ? 'pass' : 'high';
    if (sp.group === 'teal' && r() < 0.35) kind = 'buzz';
    if (attract) kind = r() < 0.5 ? 'pass' : 'high';
    const path = makePath(kind, side, r, sp);
    const [fmin, fmax] = sp.flight.flock || [2, 6];
    const n = clamp(Math.round(lerp(fmin, Math.min(fmax, sp.group === 'teal' ? 7 : 5), r())), 1, 7);
    const birds = [];
    const tight = sp.group === 'teal' ? 0.55 : 1;
    for (let i = 0; i < n; i++) birds.push(makeBird(id, r() < 0.56 ? 'drake' : 'hen', i, r, tight));
    // mixed flocks: a look-alike tags along
    if (r() < 0.22) {
      const pool = (sp.lookalikes || []).map(x => parseLook(x).id).filter(x => mix[x] && x !== id);
      const other = pool.length ? pool[Math.floor(r() * pool.length)] : weightedPick(mix, r);
      if (SP[other]) birds.push(makeBird(other, r() < 0.5 ? 'drake' : 'hen', n, r, tight));
    }
    G.flocks.push({ id, sp, path, t: 0, birds, kind, came: false, shotAt: false, viol: false, attract });
  }
  function makeBird(id, sex, i, r, tight) {
    const sp = SP[id];
    return { id, sp, sex, key: `${id}_${(G.hunt.eclipse && sex === 'drake') ? 'hen' : sex}`, eclipse: !!G.hunt.eclipse,
      off: [(r() - 0.5) * 7 * tight + (i % 2 ? 1 : -1) * i * 0.9 * tight, (r() - 0.5) * 3 * tight, (r() - 0.5) * 5 * tight - i * 0.6],
      ph: r() * 10, wob: sp.flight.style === 'erratic' ? 0.8 : 0.3, alive: true, lastFlip: false, minRange: 999 };
  }

  function birdWorld(fl, b, t) {
    const st = pathAt(fl.path, t);
    const w = b.wob;
    const pos = [st.pos[0] + b.off[0] + Math.sin(t * 1.7 + b.ph) * w, st.pos[1] + b.off[1] + Math.sin(t * 2.3 + b.ph * 1.3) * w * 0.6, st.pos[2] + b.off[2]];
    pos[1] = Math.max(0.8, pos[1]);
    return { pos, st };
  }

  // ---------- rules ----------
  function legality(bird) {
    const R = G.hunt.rules, bagged = G.bag;
    const total = bagged.length;
    const nm = bird.sp.name;
    if (R.only && !R.only.includes(bird.id)) return { ok: false, why: `${nm} is closed in this hunt`, short: 'closed this hunt' };
    const lim = (R.limits || {})[bird.id];
    if (lim && lim.max === 0) return { ok: false, why: `${nm} season is closed`, short: 'season closed' };
    if (total >= R.bag) return { ok: false, why: `Over your ${R.bag}-duck bag limit`, short: 'you were at your bag limit' };
    if (lim) {
      const n = bagged.filter(x => x.id === bird.id).length;
      if (n >= lim.max) return { ok: false, why: `Over the ${nm.toLowerCase()} limit of ${lim.max}`, short: `${nm.toLowerCase()} limit already filled` };
      if (lim.hen != null && bird.sex === 'hen' && bagged.filter(x => x.id === bird.id && x.sex === 'hen').length >= lim.hen)
        return { ok: false, why: `Over the hen ${nm.toLowerCase()} limit of ${lim.hen}`, short: `hen ${nm.toLowerCase()} limit already filled` };
    }
    return { ok: true, why: '', short: '' };
  }

  // ---------- shooting ----------
  function fire(tx, ty) {
    if (G.state !== 'play' || G.bust) return;
    if (G.shells <= 0) {
      sfx.dry(); toast(G.retrieve.length ? 'Click. Empty: retrieve your birds, then reload' : 'Click. Empty: tap Reload', 'info', 1300);
      updateReloadUI(); const rb = $('#reloadBtn'); rb.classList.remove('nudge'); void rb.offsetWidth; rb.classList.add('nudge');
      return;
    }
    if (G.reloading) stopReload(); // firing interrupts loading
    G.shells--; updateShells(); updateReloadUI();
    sfx.shot(); if (navigator.vibrate) try { navigator.vibrate(18); } catch (e) { /* no haptics */ }
    G.fx.push({ k: 'flash', t: 0 });
    G.fx.push({ k: 'ring', x: tx, y: ty, t: 0 });
    // find birds in the pattern
    // The pattern is a cone: about 19 inches across at 40 yards with life-size birds, so it covers the same
    // share of the flock at any range. Only the bird closest to your tap gets a little touch-screen help.
    const cone = 0.013 * Math.sqrt(BIRD_K / BIRD_SIZES.real) * W3.focal(); // pattern radius in px
    const assist = 10 + BIRD_K * 3.5; // px of slack for a finger on the bird you aimed at
    const cands = [];
    for (const fl of G.flocks) for (const b of fl.birds) {
      if (!b.alive) continue;
      const { pos } = birdWorld(fl, b, fl.t);
      const p = project(...pos); const L = lenPx(b.sp, p.range);
      const R = L * 0.4 + cone; // in the pattern if the shot cone touches the bird's body
      const d = Math.hypot(p.sx - tx, p.sy - ty);
      if (d < Math.max(R, assist) * 1.9) cands.push({ fl, b, pos, p, d, R });
    }
    cands.sort((a, b) => a.d - b.d);
    const near = cands[0];
    if (near) near.R = Math.max(near.R, assist);
    let outcome = 'miss';
    if (near) G.fx.push({ k: 'txt', x: tx, y: ty - 26, t: 0, s: `${Math.round(near.p.range)} yds`, c: near.p.range > 45 ? '#ff6b5b' : near.p.range > 35 ? '#ffcf4a' : '#ffffff' });
    const hits = cands.filter(c => c.d < c.R);
    let anyHit = false, skybust = false, legalKills = 0, illegal = false;
    hits.forEach((c, i) => {
      const r = c.p.range;
      if (r > 45) skybust = true;
      const pk = r <= 35 ? 0.95 : r <= 45 ? 0.62 : 0.1;
      if (Math.random() < pk * (i === 0 ? 1 : 0.6)) { if (kill(c)) legalKills++; else illegal = true; anyHit = true; }
      c.fl.shotAt = true;
    });
    if (!hits.length && near) near.fl.shotAt = true;
    if (skybust) { G.score -= 50; toast('Skybusting: too far, −50', 'bad'); outcome = 'sky'; }
    // hidden bonus: more than one legal bird with one shot
    if (!illegal && !G.bust && legalKills >= 3) bonus('Triple!', 150, '3 birds, 1 shot');
    else if (!illegal && !G.bust && legalKills === 2) bonus('Double!', 50, '2 birds, 1 shot');
    if (anyHit) outcome = G.shots.length && G.shots[G.shots.length - 1] === 'pending' ? outcome : 'hit';
    G.shots.push(anyHit ? (G.lastShotViolation ? 'viol' : 'legal') : skybust ? 'sky' : 'miss');
    G.lastShotViolation = false;
    updateHud();
  }

  function kill(c) {
    const { fl, b, pos, p } = c;
    b.alive = false;
    const st = pathAt(fl.path, fl.t), st2 = pathAt(fl.path, fl.t + 0.05);
    const vel = st2.pos.map((v, i) => (v - st.pos[i]) / 0.05 * 0.45);
    G.fallers.push({ b, pos: pos.slice(), vel: [vel[0], 2.5, vel[2]], spin: (Math.random() - 0.5) * 6, rot: 0, t: 0, flip: b.lastFlip, yaw0: b.yaw3 || 0 });
    sfx.thud();
    const leg = legality(b);
    const entry = { id: b.id, sex: b.sex, key: b.key, range: Math.round(p.range), ok: leg.ok, why: leg.why, eclipse: b.eclipse };
    G.bag.push(entry);
    let verdict;
    if (leg.ok) {
      let pts = 100, extra = '';
      if (p.range >= 20 && p.range <= 35) { pts += 25; extra = ' · clean shot +25'; }
      verdict = { pts, msg: `+${pts} ${label(b.sp, b.sex, b.eclipse)}${extra}`, kind: 'good', ms: 1900 };
    } else {
      fl.viol = true; G.lastShotViolation = true;
      verdict = { pts: -200, msg: `Violation −200: ${label(b.sp, b.sex, b.eclipse)}. ${leg.why}`, kind: 'bad', ms: 3400 };
      // a ticket ends the hunt on the spot, with a score of 0
      G.bust = { bird: label(b.sp, b.sex, b.eclipse), why: leg.why }; G.bustT = 1.9;
      stopReload(); closeCallIt(); sfx.blip(false);
      toast(`Ticket! ${G.bust.bird}: ${leg.why}`, 'bad', 3000);
      updateHud(); return false;
    }
    // the verdict names the bird, so it waits until the bird is retrieved (in hand)
    queueRetrieve(b, verdict);
    updateHud();
    if (G.bag.length >= G.hunt.rules.bag && !G.limitHit) { G.limitHit = true; G.limitAt = 90 - G.time; toast('Limited out. Retrieve your birds', 'good', 1800); }
    return true;
  }
  function applyVerdict(v) { G.score += v.pts; toast(v.msg, v.kind, v.ms); updateHud(); }

  // ---------- hidden bonuses: not in the rules on purpose, players find them by playing ----------
  const bonusQ = [];
  let bonusBusy = false;
  function bonus(name, pts, sub) {
    G.score += pts; G.bonuses.push({ name, pts }); updateHud();
    bonusQ.push({ name, pts, sub }); if (!bonusBusy) nextBonus();
  }
  function nextBonus() {
    const b = bonusQ.shift(), el = $('#bonus');
    if (!b) { bonusBusy = false; el.className = ''; return; }
    bonusBusy = true; sfx.blip(true);
    el.innerHTML = `<div class="bn">${b.name}</div><div class="bp">+${b.pts}</div><div class="bs">${b.sub}</div>`;
    el.className = ''; void el.offsetWidth; el.className = 'show';
    setTimeout(nextBonus, 1200);
  }
  // checked once every bird of the limit is in hand; returns how many were earned
  function limitBonuses() {
    let n = 0;
    if (G.bag.length && G.bag.every(b => b.ok && b.sex === 'drake')) { bonus('All drakes!', 100, 'Every bird in the bag a drake'); n++; }
    if (G.limitAt <= 45) { bonus('Fast limit!', 100, `Limited in ${Math.round(G.limitAt)} seconds`); n++; }
    else if (G.limitAt >= 70) { bonus('Buzzer beater!', 100, 'Limited in the last 20 seconds'); n++; }
    return n;
  }

  // ---------- retrieve: hold the right bird's button, first down first in ----------
  function retrieveOptions(b) {
    const ecl = b.eclipse && G.hunt.eclipse;
    const correct = label(b.sp, b.sex, b.eclipse);
    const pool = [];
    const add = x => { if (x !== correct && !pool.includes(x)) pool.push(x); };
    // same species, other sex: sexing matters for hen limits (not in eclipse season)
    if (!ecl) add(label(b.sp, b.sex === 'drake' ? 'hen' : 'drake', false));
    // true look-alikes, same sex first
    const looks = (b.sp.lookalikes || []).map(parseLook).filter(l => SP[l.id] && l.id !== b.id);
    looks.filter(l => !l.sex || l.sex === b.sex).forEach(l => add(label(SP[l.id], b.sex, ecl)));
    looks.forEach(l => add(label(SP[l.id], l.sex || b.sex, ecl)));
    Object.keys(G.hunt.mix).forEach(id => { if (id !== b.id) add(label(SP[id], b.sex, ecl)); });
    return { correct, opts: [correct, ...pool.slice(0, 2)].sort(() => Math.random() - 0.5) };
  }
  function queueRetrieve(b, verdict) {
    const { correct, opts } = retrieveOptions(b);
    G.retrieve.push({ b, verdict, correct, opts, wrong: new Set(), first: true });
    if (G.retrieve.length === 1) renderRetrieve(); else updateRetrieveTitle();
    updateReloadUI();
  }
  function updateRetrieveTitle() {
    const n = G.retrieve.length;
    $('#callit .q').textContent = n > 1 ? `Hold to retrieve · ${n} birds down` : 'Hold to retrieve';
  }
  function renderRetrieve() {
    cancelHold();
    const it = G.retrieve[0], card = $('#callit');
    if (!it || G.state !== 'play') { card.style.display = 'none'; updateReloadUI(); return; }
    updateRetrieveTitle();
    const box = $('#callit .opts'); box.innerHTML = '';
    it.opts.forEach(o => {
      const bt = document.createElement('button'); bt.className = 'opt hold';
      const bad = it.wrong.has(o);
      bt.innerHTML = `<span class="fill"></span><span class="txt">${bad ? `Not a ${o}` : `Retrieve ${o}`}</span>`;
      if (bad) { bt.classList.add('wrong'); bt.disabled = true; }
      const end = () => { if (G.hold && G.hold.bt === bt) cancelHold(); };
      bt.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault();
        if (bt.disabled || G.state !== 'play' || G.retrieve[0] !== it) return;
        cancelHold(); G.hold = { it, o, bt, t: 0 };
        try { bt.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }
      });
      bt.addEventListener('pointerup', end); bt.addEventListener('pointercancel', end); bt.addEventListener('lostpointercapture', end);
      bt.addEventListener('contextmenu', e => e.preventDefault());
      box.appendChild(bt);
    });
    card.style.display = 'block';
  }
  function cancelHold() { if (G.hold) { G.hold.bt.style.setProperty('--fill', 0); G.hold = null; } }
  function updateHold(dt) {
    const h = G.hold;
    h.t = Math.min(1, h.t + dt / TUNE.retrieveSec);
    h.bt.style.setProperty('--fill', h.t.toFixed(3));
    const landed = G.floaters.some(f => f.b === h.it.b);
    if (h.t >= 1 && landed) finishHold(); // a bird still falling can't be picked up yet
  }
  function finishHold() {
    const { it, o, bt } = G.hold; G.hold = null;
    if (o !== it.correct) {
      it.wrong.add(o); it.first = false;
      bt.classList.add('wrong'); bt.disabled = true; bt.style.setProperty('--fill', 0); bt.querySelector('.txt').textContent = `Not a ${o}`;
      sfx.blip(false); toast(`That's not a ${o}. Pick the right bird`, 'info', 1600);
      return;
    }
    G.retrieve.shift();
    G.floaters = G.floaters.filter(f => f.b !== it.b);
    G.calls[1]++;
    if (it.first) { G.calls[0]++; G.score += 25; toast(`Retrieved: ${it.correct} · ID'd right +25`, 'good', 1500); }
    else toast(`Retrieved: ${it.correct}`, 'info', 1500);
    sfx.blip(true);
    setTimeout(() => { if (G.state === 'play') applyVerdict(it.verdict); }, 380);
    updateHud(); renderRetrieve(); updateReloadUI();
  }
  function closeCallIt() { cancelHold(); $('#callit').style.display = 'none'; }

  // ---------- reload: tap to load one shell at a time; not while birds are down ----------
  function startReload() {
    if (G.state !== 'play' || G.reloading) return;
    if (G.retrieve.length) { sfx.blip(false); toast('Retrieve your birds before you reload', 'info', 1500); return; }
    if (G.shells >= TUNE.shells) return;
    G.reloading = true; G.reloadT = TUNE.reloadSecPerShell; updateReloadUI();
  }
  function stopReload() { G.reloading = false; G.reloadT = 0; updateReloadUI(); }
  function updateReload(dt) {
    if (!G.reloading) return;
    if (G.retrieve.length) { stopReload(); return; }
    G.reloadT -= dt;
    if (G.reloadT <= 0) {
      G.shells = Math.min(TUNE.shells, G.shells + 1); updateShells(); sfx.load();
      if (G.shells >= TUNE.shells) { stopReload(); return; }
      G.reloadT += TUNE.reloadSecPerShell;
    }
    $('#reloadBtn').style.setProperty('--fill', (1 - G.reloadT / TUNE.reloadSecPerShell).toFixed(3));
  }
  function updateReloadUI() {
    const rb = $('#reloadBtn'); if (!rb) return;
    const st = G.reloading ? 'loading' : G.retrieve.length ? 'blocked' : G.shells >= TUNE.shells ? 'full' : G.shells === 0 ? 'empty' : 'ready';
    rb.className = 'reloadbtn ' + st;
    rb.querySelector('.txt').textContent = { loading: 'Loading', blocked: 'Birds down', full: 'Loaded', empty: 'Reload!', ready: 'Reload' }[st];
    if (!G.reloading) rb.style.setProperty('--fill', 0);
  }

  // ---------- update ----------
  function startHunt(hunt, daily, seed) {
    G.hunt = hunt; G.daily = daily; G.seed = seed >>> 0; G.rng = mulberry(G.seed);
    skyName = hunt.sky; sceneOpts = hunt.scene || null; bgKey = ''; buildScene(G.seed ^ 0x9e37); W3.setView(0, -0.04);
    Object.assign(G, { state: 'play', t: 0, time: 90, flocks: [], fallers: [], floaters: [], fx: [], score: 0, bag: [], shells: TUNE.shells, reloadT: 0, reloading: false, retrieve: [], hold: null, limitHit: false, shots: [], passes: 0, calls: [0, 0], ended: false, limitTimer: 0, bust: null, bustT: 0, bonuses: [], limitAt: 0 });
    bonusQ.length = 0; $('#bonus').className = '';
    // flock schedule (deterministic for the daily hunt)
    const r = G.rng; G.schedule = [];
    let t = 0.5; while (t < 72) { G.schedule.push(t); t += lerp(5.2, 8.5, r()); }
    G.spawnR = mulberry(G.seed ^ 0xabcdef);
    showOnly(null); $('#hud').style.display = 'block'; $('#shells').style.display = 'flex'; $('#reloadBtn').style.display = 'block'; closeCallIt(); updateReloadUI();
    updateShells(); updateHud();
    sfx.ambience(true);
  }

  function update(dt) {
    G.t += dt;
    if (G.state === 'play') {
      G.time -= dt;
      while (G.schedule.length && G.schedule[0] <= 90 - G.time) { G.schedule.shift(); spawnFlock(G.spawnR, false); if (G.spawnR() < 0.5) sfx.quack(); }
      if (G.bust) { G.bustT -= dt; if (G.bustT <= 0) endHunt(false); }
      updateReload(dt);
      if (G.hold && !G.bust) updateHold(dt);
      // limited out: the hunt ends once every bird is in hand
      if (G.limitHit && !G.limitTimer && !G.retrieve.length && !G.fallers.length && !G.bust) G.limitTimer = 1.8 + limitBonuses() * 1.2;
      if (G.limitTimer > 0) { G.limitTimer -= dt; if (G.limitTimer <= 0) endHunt(true); }
      if (G.time <= 0 && !G.ended) { G.time = 0; endHunt(false); }
      updateTimer();
    } else if (G.state === 'menu' || G.state === 'brief' || G.state === 'end') {
      G.attractT -= dt;
      if (G.attractT <= 0 && G.flocks.length < 2) { G.attractT = 4 + Math.random() * 4; spawnFlock(Math.random, true); }
    }
    if (G.state === 'paused') return;
    // flocks
    for (const fl of G.flocks) {
      fl.t += dt;
      for (const b of fl.birds) if (b.alive) { const { pos } = birdWorld(fl, b, fl.t); b.minRange = Math.min(b.minRange, Math.hypot(...pos)); }
    }
    const done = G.flocks.filter(f => f.t >= f.path.dur || f.birds.every(b => !b.alive));
    for (const fl of done) if (!fl.attract && G.state === 'play') flockLeft(fl);
    G.flocks = G.flocks.filter(f => !done.includes(f));
    // fallers
    for (const f of G.fallers) {
      f.t += dt; f.vel[1] -= 10.5 * dt;
      f.pos = f.pos.map((v, i) => v + f.vel[i] * dt); f.rot += f.spin * dt;
      if (f.pos[1] <= 0) { f.pos[1] = 0; f.done = true; const xm = 0.42 * Math.max(2, f.pos[2]); f.pos[0] = clamp(f.pos[0], -xm, xm); /* keep it on screen to retrieve */ G.floaters.push({ b: f.b, X: f.pos[0], Z: f.pos[2], flip: f.flip, t: 0, yaw: f.yaw0 + f.rot * 30 + (Math.random() - 0.5) * 60, belly: Math.random() < 0.4, tilt: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8) }); G.fx.push({ k: 'splash', X: f.pos[0], Z: f.pos[2], t: 0 }); sfx.splash(); }
    }
    G.fallers = G.fallers.filter(f => !f.done);
    for (const e of G.fx) e.t += dt;
    G.fx = G.fx.filter(e => e.t < (e.k === 'splash' ? 1.6 : e.k === 'txt' ? 1.1 : e.k === 'flash' ? 0.12 : 0.45));
    for (const fl of G.floaters) fl.t += dt;
  }

  function flockLeft(fl) {
    const close = fl.birds.filter(b => b.alive && b.minRange <= 40);
    if (!close.length) return;
    // good pass: an illegal bird came in range and you let it go
    if (!fl.viol) {
      const passed = close.find(b => !legality(b).ok);
      if (passed) {
        G.passes++; G.score += 25;
        toast(`Good pass +25 · ${label(passed.sp, passed.sex, passed.eclipse)}: ${legality(passed).short}`, 'good', 2600);
        updateHud(); return;
      }
    }
  }

  // ---------- render ----------
  const hazeBase = () => skyName === 'overcast' ? 0.0042 : skyName === 'dawn' ? 0.0045 : 0.0026;
  function huntProgress() { return G.state === 'play' || G.state === 'paused' ? clamp(1 - G.time / 90, 0, 1) : G.state === 'end' ? 1 : 0.4; }
  function render(dt) {
    buildBackground();
    const t = G.t, prog = huntProgress();
    W3.render(t);
    ctx = sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, uc.width, uc.height); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const d of decoys) drawDecoy(d, t);

    // splash rings on the water (droplets go on the foreground layer)
    for (const e of G.fx) if (e.k === 'splash') {
      const p = project(e.X, 0, e.Z), k = e.t / 1.6;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 6 + k * 46, 2 + k * 10, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // wakes around birds left on the water
    for (const f of G.floaters) { const p = project(f.X, 0, f.Z), L = lenPx(f.b.sp, p.range) * WATER_K * 1.15; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + L * 0.03, L * 0.62, L * 0.08, 0, 0, Math.PI * 2); ctx.stroke(); }
    draw3D(t, dt || 0, prog);
    W3.renderFg(); // the kayak and the reeds right around you, in front of the birds
    // effects layer: splash droplets, muzzle flash, shot rings, yardage
    ctx = fctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, fgc.width, fgc.height); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const e of G.fx) if (e.k === 'splash' && e.t < 0.4) {
      const p = project(e.X, 0, e.Z);
      ctx.fillStyle = `rgba(255,255,255,${0.8 - e.t * 2})`; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(p.sx + (i - 3) * 4, p.sy - Math.sin((i + 1) * 0.9) * 22 * (0.4 - e.t) * 3, 2, 0, Math.PI * 2); ctx.fill(); }
    }
    // (over the decoys) the next bird to retrieve gets a pulsing ring on the water
    if (G.state === 'play' && G.retrieve.length) {
      const f = G.floaters.find(q => q.b === G.retrieve[0].b);
      if (f) { const p = project(f.X, 0, f.Z), L = lenPx(f.b.sp, p.range) * WATER_K * 1.15, k = 0.5 + 0.5 * Math.sin(t * 5);
        ctx.strokeStyle = `rgba(255,207,74,${0.45 + 0.4 * k})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.sx, p.sy, L * (0.62 + 0.06 * k), L * (0.62 + 0.06 * k) * clamp(EYE / Math.max(4, f.Z) * 1.6, 0.12, 0.5), 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    for (const e of G.fx) {
      if (e.k === 'flash') { const k = 1 - e.t / 0.12; const rg = ctx.createRadialGradient(W / 2, H, 10, W / 2, H, H * 0.5); rg.addColorStop(0, `rgba(255,210,140,${0.55 * k})`); rg.addColorStop(1, 'rgba(255,210,140,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); }
      if (e.k === 'ring') { const k = e.t / 0.45; ctx.strokeStyle = `rgba(255,255,255,${0.75 * (1 - k)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y, 8 + k * 30, 0, Math.PI * 2); ctx.stroke(); }
      if (e.k === 'txt') { const k = e.t / 1.1; ctx.globalAlpha = 1 - k; ctx.font = `700 15px KGBody, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(e.s, e.x, e.y - k * 18); ctx.fillStyle = e.c; ctx.fillText(e.s, e.x, e.y - k * 18); ctx.globalAlpha = 1; }
    }
    ctx = sctx;
  }

  // 3D layer: decoys, birds on the water, flying and falling birds, drawn far to near
  const spOfKey = k => k.slice(0, k.lastIndexOf('_'));
  function draw3D(t, dt, prog) {
    if (!FL) return;
    const R = FL.R;
    R.begin(B3.lightFor(skyName, prog));
    const items = [];
    for (const d of decoys) if (!d.jerk) items.push({ kind: 'decoy', d, key: d.key, X: d.X, Y: 0, Z: d.Z });
    for (const f of G.floaters) items.push({ kind: 'float', f, b: f.b, key: f.b.key, X: f.X, Y: 0, Z: f.Z });
    for (const fl of G.flocks) for (const b of fl.birds) if (b.alive) { const w = birdWorld(fl, b, fl.t); items.push({ kind: 'fly', fl, b, key: b.key, st: w.st, X: w.pos[0], Y: w.pos[1], Z: w.pos[2] }); }
    for (const f of G.fallers) items.push({ kind: 'fall', f, b: f.b, key: f.b.key, X: f.pos[0], Y: f.pos[1], Z: f.pos[2] });
    for (const it of items) it.p = project(it.X, it.Y, it.Z);
    items.sort((a, b) => b.p.range - a.p.range);
    for (const it of items) {
      if (!FL.has(it.key) || it.Z < 1.6) continue;
      const id = spOfKey(it.key), S = D3.SPECIES[id], sp = SP[id] || SP[id.replace('decoy_', '').replace('scaup', 'lesser_scaup')] || { sizeIn: S.sizeIn || 23 };
      const p = it.p; if (!p.vis) continue;
      const L = lenPx(sp, p.range) * (it.kind === 'decoy' ? DECOY_K * WATER_K : it.kind === 'float' ? WATER_K * 1.15 : 1);
      if (p.sx < -L * 1.5 || p.sx > W + L * 1.5 || p.sy < -L * 1.2 || p.sy > H + L * 0.3) continue;
      const k = L / 61 * (61.4 / (S.modelLen || 61.4)) * DPR;
      const o = { cx: p.sx * DPR, cy: p.sy * DPR, k, ray: [it.X, it.Y - EYE, Math.max(0.5, it.Z)], haze: 1 - Math.exp(-p.range * hazeBase()), hazeCol: W3.hazeAt(p.sx, p.sy) };
      if (it.kind === 'fly') {
        const b = it.b, ahead = birdWorld(it.fl, b, it.fl.t + 0.05).pos;
        const v = [(ahead[0] - it.X) / 0.05, (ahead[1] - it.Y) / 0.05, (ahead[2] - it.Z) / 0.05], hs = Math.hypot(v[0], v[2]);
        const yaw = Math.atan2(v[0], v[2]) / B3.DEG;
        if (b.yaw3 == null) b.yaw3 = yaw;
        let dy = yaw - b.yaw3; while (dy > 180) dy -= 360; while (dy < -180) dy += 360;
        b.turn3 = (b.turn3 || 0) + ((dt > 0 ? dy / dt : 0) - (b.turn3 || 0)) * Math.min(1, dt * 4);
        b.yaw3 = yaw;
        const cupped = it.st.mode === 'cup' && Math.sin(G.t * 0.9 + b.ph) > -0.6;
        const mode = cupped ? 'cupped' : 'flap', rl = cupped ? 18 : 45;
        const pose = B3.flyPose(b, mode, dt, t, S);
        if (pose.feet > 0) pose.feet = it.st.feet ? pose.feet : 0;
        o.yaw = yaw; o.pitch = Math.atan2(v[1], Math.max(1, hs)) / B3.DEG * 0.7; o.roll = clamp(-b.turn3 * 0.35, -rl, rl); o.pose = pose;
      } else if (it.kind === 'fall') {
        const f = it.f;
        o.yaw = f.yaw0 + f.rot * 40; o.roll = f.rot * 55; o.pitch = -15 - Math.min(60, f.t * 70); o.pose = B3.tumblePose(f.t, it.b.ph || 0);
      } else if (it.kind === 'float') {
        const f = it.f;
        // a downed bird: belly-up or tipped on its side, head low, wings spread on the water
        o.yaw = f.yaw; o.pitch = -7; o.roll = (f.belly ? 172 : f.tilt) + 3 * Math.sin(t * 1.1 + f.X); o.pose = B3.floatPose(t, f.X); o.clipY = f.belly ? -0.8 : -1.6;
      } else {
        const d = it.d;
        o.yaw = d.yaw + 4 * Math.sin(t * 0.4 + d.ph); o.pitch = 2 * Math.sin(t * 1.4 + d.ph); o.roll = 3 * Math.sin(t * 1.1 + d.ph * 1.3);
        o.pose = B3.restPose; o.noWings = true; o.noTail = true; o.clipY = -2.6; o.cy += Math.sin(t * 1.4 + d.ph) * 0.6 * DPR;
        // its reflection first: mirrored about the waterline, tinted to the water and broken up by ripples
        R.drawDuck(it.key, Object.assign({}, o, { refl: { a: 0.55, col: W3.waterAt(p.sx, p.sy + L * 0.08), wob: [0.9 * DPR, 6.283 / (5 * DPR), t * 2.6 + d.ph] } }));
      }
      R.drawDuck(it.key, o);
    }
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (G.state !== 'paused') update(dt);
    render(G.state === 'paused' ? 0 : dt);
    if (gd.active) drawGuideDetail(now / 1000);
    requestAnimationFrame(loop);
  }

  // ---------- HUD / UI ----------
  function updateHud() {
    $('#score').innerHTML = `<span class="lbl">Score</span>${G.score}`;
    $('#bag').innerHTML = `<span class="lbl">Bag</span>${G.bag.length}/${G.hunt.rules.bag}`;
  }
  function updateTimer() { const s = Math.ceil(G.time); $('#timer').innerHTML = `<span class="lbl">Time</span>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function updateShells() { document.querySelectorAll('.shell').forEach((el, i) => el.classList.toggle('spent', i >= G.shells)); updateReloadUI(); }
  function toast(msg, kind = 'info', ms = 1800) {
    const box = $('#toasts'); const el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = msg;
    box.appendChild(el); while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, ms);
  }
  function showOnly(id) {
    document.querySelectorAll('.ov').forEach(o => o.classList.toggle('show', o.id === id));
    $('#bMute').style.display = (id === 'ovTitle' || id === 'ovPause') ? 'block' : 'none';
  }
  const navStack = [];
  function go(id) { navStack.push(id); showOnly(id); }
  function back() { navStack.pop(); const prev = navStack[navStack.length - 1] || 'ovTitle'; if (prev === 'ovGDetail') { gd.active = false; } showOnly(prev); if (prev !== 'ovGDetail') gd.active = false; }

  // "From the blind": a different Kayak Guys article after each hunt (js/data/articles.js), in turn
  function showArticle() {
    const list = window.KG_ARTICLES || []; if (!list.length) return;
    const n = store.get('art', 0), a = list[n % list.length]; store.set('art', n + 1);
    const u = new URL(a.url); u.searchParams.set('utm_source', 'huntducks'); u.searchParams.set('utm_medium', 'game'); u.searchParams.set('utm_campaign', 'from_the_blind'); u.searchParams.set('utm_content', a.id);
    $('#fbHead').textContent = a.head; $('#fbBlurb').textContent = a.blurb;
    const l = $('#fbLink'); l.textContent = a.cta; l.href = u.toString();
  }
  function endHunt(limited) {
    if (G.ended) return; G.ended = true;
    for (const it of G.retrieve) G.score += it.verdict.pts; // still scored (and still a violation) if left on the water
    G.retrieve = []; stopReload(); setTimeout(() => { $('#toasts').innerHTML = ''; }, 700);
    bonusQ.length = 0; setTimeout(() => { if (!bonusBusy) $('#bonus').className = ''; }, 700);
    if (limited) { G.score += 150; }
    if (G.bust) G.score = 0; // ticketed: the whole hunt scores zero
    G.state = 'end'; sfx.ambience(false);
    closeCallIt(); $('#hud').style.display = 'none'; $('#shells').style.display = 'none'; $('#reloadBtn').style.display = 'none';
    const legal = G.bag.filter(b => b.ok).length, viol = G.bag.filter(b => !b.ok).length;
    const best = store.get('best', {}); const prevBest = best[G.hunt.id] || 0;
    if (G.score > prevBest) { best[G.hunt.id] = G.score; store.set('best', best); }
    $('#endKicker').textContent = 'Hunt over';
    $('#endTitle').textContent = G.bust ? 'Ticketed. Hunt over' : limited ? 'Limited out!' : legal ? 'Good hunt' : 'Tough morning';
    const eb = $('#endBust'); eb.style.display = G.bust ? 'block' : 'none';
    if (G.bust) eb.innerHTML = `<h3 class="head">The warden stopped your hunt</h3><p><b>${G.bust.bird}</b>: ${G.bust.why}. Any violation ends the hunt with a score of 0. If you're not sure, let it fly.</p>`;
    $('#endScore').textContent = G.score + (G.score > prevBest && prevBest ? '  (new best)' : '');
    $('#endLegal').textContent = `${legal}/${G.hunt.rules.bag}`;
    $('#endViol').textContent = viol;
    $('#endCalls').textContent = `${G.calls[0]}/${G.calls[1]}`;
    $('#endPass').textContent = G.passes;
    $('#endShots').textContent = G.shots.length;
    const got = G.bust ? [] : G.bonuses;
    $('#endShotsRow').style.border = got.length ? '' : '0';
    $('#endBonuses').innerHTML = got.map((b, i) => `<div class="stat"${i === got.length - 1 ? ' style="border:0"' : ''}><span>Bonus: ${b.name.replace('!', '')}</span><b>+${b.pts}</b></div>`).join('');
    $('#endGrid').textContent = emojiGrid() || '—';
    const bl = $('#endBag'); bl.innerHTML = G.bag.length ? '' : '<p class="small">No birds this time.</p>';
    G.bag.forEach(b => {
      const row = document.createElement('div'); row.className = 'bagitem';
      row.insertAdjacentHTML('beforeend', thumb(b.key));
      const d = document.createElement('div');
      d.innerHTML = `<div>${label(SP[b.id], b.sex, b.eclipse)} <span class="${b.ok ? 'ok' : 'no'}">${b.ok ? '✓ legal' : '✗ violation'}</span></div><div class="why">${b.ok ? `${b.range} yds` : b.why}</div>`;
      row.appendChild(d); bl.appendChild(row);
    });
    // learning card: the confusion that bit you, else the hunt tip
    const viols = G.bag.filter(b => !b.ok).map(b => b.id);
    const pair = CONFUSION.find(p => viols.includes(p.a) || viols.includes(p.b)) || CONFUSION.find(p => G.hunt.mix[p.a] && G.hunt.mix[p.b]);
    $('#endLearn').innerHTML = pair ? `<h3 class="head">ID lesson: ${pair.title}</h3><p>${pair.tip}</p>` : `<h3 class="head">ID lesson</h3><p>${G.hunt.tip}</p>`;
    showArticle();
    setFacebookLink();
    setTimeout(() => { navStack.length = 0; navStack.push('ovEnd'); showOnly('ovEnd'); }, 600);
  }
  function emojiGrid() { return G.shots.map(s => ({ legal: '🟩', viol: '🟥', sky: '🟨', miss: '⬜' }[s] || '⬜')).join(''); }
  function dateKey() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

  function brief(hunt, daily) {
    G.pending = { hunt, daily };
    $('#briefKicker').textContent = 'Hunt';
    $('#briefName').textContent = hunt.name;
    $('#briefSub').textContent = hunt.sub;
    $('#briefBagH').textContent = `Bag limit: ${hunt.rules.bag}`;
    $('#briefRules').innerHTML = hunt.text.filter(x => !/^Bag limit:/.test(x)).map(x => `<li>${x}</li>`).join('');
    $('#briefTip').textContent = hunt.tip;
    const box = $('#briefBirds'); box.innerHTML = '';
    Object.keys(hunt.mix).forEach(id => {
      const sp = SP[id]; const it = document.createElement('div'); it.className = 'gitem';
      const legalTag = hunt.rules.only ? (hunt.rules.only.includes(id) ? 'legal' : 'closed') : ((hunt.rules.limits || {})[id] ? `limit ${(hunt.rules.limits || {})[id].max}` : 'legal');
      it.innerHTML = `${thumb(`${id}_${hunt.eclipse ? 'hen' : 'drake'}`)}<div>${shortName(sp.name)} <span class="tag ${legalTag === 'closed' ? 'closed' : ''}">${legalTag}</span></div>`;
      box.appendChild(it);
      it.addEventListener('click', () => openGuide(id));
    });
    go('ovBrief');
    readyBirds(hunt);
  }

  // paint every bird the hunt needs before it starts (they keep painting while you read the rules)
  let readyToken = 0;
  function readyBirds(hunt) {
    const bt = $('#bStart'), tok = ++readyToken;
    if (!FL) { bt.disabled = true; bt.textContent = 'This device can\u2019t show the 3D birds'; return; }
    const keys = huntKeys(hunt); FL.pin('hunt', keys); FL.unpin('next');
    const left = keys.filter(k => !FL.has(k)).length;
    if (!left) { bt.disabled = false; bt.textContent = 'Start hunt'; return; }
    bt.disabled = true; bt.textContent = `Getting the birds ready\u2026`;
    FL.need(keys, (d, n) => { if (tok === readyToken) bt.textContent = `Getting the birds ready\u2026 ${Math.round(100 * d / n)}%`; })
      .then(() => { if (tok === readyToken) { bt.disabled = false; bt.textContent = 'Start hunt'; } });
  }
  function huntList() {
    const best = store.get('best', {}); const box = $('#huntList'); box.innerHTML = '';
    HUNTS.forEach((h, i) => {
      const unlocked = true; // every hunt is open from the start
      const bt = document.createElement('button'); bt.className = 'hunt' + (unlocked ? '' : ' locked');
      bt.innerHTML = `<div><div class="t">${unlocked ? '' : '🔒 '}${h.name}</div><div class="d">${h.sub}</div></div><div class="best">${best[h.id] != null ? 'Best ' + best[h.id] : ''}</div>`;
      bt.addEventListener('click', () => { if (unlocked) brief(h, false); else toast(`Score 500 in ${HUNTS[i - 1].name} to unlock`, 'info'); });
      box.appendChild(bt);
    });
  }

  // ---------- field guide ----------
  const gd = { active: false, id: null, birds: { drake: { ph: 0 }, hen: { ph: 0.4 } }, last: 0 };
  const thumb = key => THUMBS[key] ? `<img class="thumb" src="${THUMBS[key]}" alt="">` : '<div class="thumb"></div>';
  // the field guide's live birds: their own small renderer, drawn into the two card canvases
  let GDF = null;
  function guideFlock() { if (GDF === null) { try { GDF = new B3.Flock(document.createElement('canvas'), 4); } catch (e) { GDF = false; } } return GDF; }
  const thumbImg = {};
  function thumbOf(key) { if (!THUMBS[key]) return null; if (!thumbImg[key]) { const im = new Image(); im.src = THUMBS[key]; thumbImg[key] = im; } return thumbImg[key]; }
  function guideList() {
    const box = $('#guideList'); box.innerHTML = '';
    SPECIES.forEach(sp => {
      const it = document.createElement('div'); it.className = 'gitem';
      it.innerHTML = `${thumb(`${sp.id}_drake`)}<div>${sp.name}</div>`;
      box.appendChild(it);
      it.addEventListener('click', () => openGuide(sp.id));
    });
    $('#pairs').innerHTML = CONFUSION.length ? `<h3 class="head">Commonly confused</h3>` + CONFUSION.map(p => `<p><b>${p.title}.</b> ${p.tip}</p>`).join('') : '';
  }
  function openGuide(id) {
    const sp = SP[id]; gd.id = id; gd.active = true;
    $('#gdName').textContent = sp.name;
    $('#gdDrakeMarks').innerHTML = (sp.plumages.drake.fieldMarks || []).map(x => `<li>${x}</li>`).join('');
    $('#gdHenMarks').innerHTML = (sp.plumages.hen.fieldMarks || []).map(x => `<li>${x}</li>`).join('');
    $('#gdTip').textContent = sp.idTip || '';
    $('#gdFlight').textContent = sp.flight.note ? `Flight: ${sp.flight.note}` : '';
    const lk = (sp.lookalikes || []).map(x => { const i = parseLook(x).id; return SP[i] ? SP[i].name : null; }).filter(Boolean);
    $('#gdLook').textContent = lk.length ? `Often confused with: ${[...new Set(lk)].join(', ')}` : '';
    if (sp.earlySeasonNote) $('#gdLook').textContent += `  Early season: ${sp.earlySeasonNote}`;
    go('ovGDetail');
    for (const sel of ['#gdDrake', '#gdHen']) { const c = $(sel); const r = c.getBoundingClientRect(); c.width = r.width * DPR; c.height = r.height * DPR; }
    const gf = guideFlock(); if (gf) { const ks = [`${id}_drake`, `${id}_hen`]; gf.pin('guide', ks); gf.need(ks); }
  }
  function drawGuideDetail(t) {
    const dt = gd.last ? Math.min(0.05, t - gd.last) : 0; gd.last = t;
    const gf = guideFlock();
    for (const [sel, sex] of [['#gdDrake', 'drake'], ['#gdHen', 'hen']]) {
      const c = $(sel); const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      const key = `${gd.id}_${sex}`;
      if (gf && gf.has(key)) {
        if (gf.canvas.width !== c.width || gf.canvas.height !== c.height) { gf.canvas.width = c.width; gf.canvas.height = c.height; }
        const S = D3.SPECIES[gd.id], b = gd.birds[sex];
        gf.R.begin(B3.lightFor('clear', 1));
        // slow turning flight so both the upperwing and the underwing come round
        const pose = B3.flyPose(b, 'flap', dt * 0.45, t, S);
        gf.R.drawDuck(key, { cx: c.width * 0.5, cy: c.height * 0.52, k: c.width * 0.5 / (S.modelLen || 61.4), ray: [0, 0.32, 0.95],
          yaw: 90 + 42 * Math.sin(t * 0.33), roll: 28 * Math.sin(t * 0.47 + 0.6), pitch: 0, pose, lodPx: 1 });
        g.drawImage(gf.canvas, 0, 0);
      } else {
        const im = thumbOf(key);
        if (im && im.complete && im.naturalWidth) { const s = Math.min(c.width / im.naturalWidth, c.height / im.naturalHeight); const w = im.naturalWidth * s, h = im.naturalHeight * s; g.globalAlpha = 0.85; g.drawImage(im, (c.width - w) / 2, (c.height - h) / 2, w, h); g.globalAlpha = 1; }
      }
    }
  }

  // ---------- audio (synthesised, no files) ----------
  const sfx = (() => {
    let ac = null, muted = store.get('muted', false), amb = null;
    const ok = () => { if (muted) return null; try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { return null; } return ac; };
    const noise = (a, dur) => { const b = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = a.createBufferSource(); s.buffer = b; return s; };
    return {
      unlock() { ok(); },
      setMuted(m) { muted = m; store.set('muted', m); if (m && amb) { try { amb.stop(); } catch (e) { /* already stopped */ } amb = null; } },
      get muted() { return muted; },
      shot() { const a = ok(); if (!a) return; const t = a.currentTime;
        const n = noise(a, 0.6), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'lowpass'; f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(380, t + 0.45);
        g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55); n.connect(f).connect(g).connect(a.destination); n.start(t);
        const o = a.createOscillator(), og = a.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.25); og.gain.setValueAtTime(0.7, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(og).connect(a.destination); o.start(t); o.stop(t + 0.32); },
      splash() { const a = ok(); if (!a) return; const t = a.currentTime + 0.05; const n = noise(a, 0.5), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45); n.connect(f).connect(g).connect(a.destination); n.start(t); },
      thud() { },
      dry() { const a = ok(); if (!a) return; const t = a.currentTime; const n = noise(a, 0.05), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'highpass'; f.frequency.value = 2400; g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); n.connect(f).connect(g).connect(a.destination); n.start(t); },
      load() { const a = ok(); if (!a) return; const t = a.currentTime; for (const [dt, fq] of [[0, 1800], [0.09, 900]]) { const n = noise(a, 0.06), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = 2; g.gain.setValueAtTime(0.3, t + dt); g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.06); n.connect(f).connect(g).connect(a.destination); n.start(t + dt); } },
      quack() { const a = ok(); if (!a) return; let t = a.currentTime + 0.1;
        for (let i = 0; i < 3; i++) { const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(300 - i * 20, t); o.frequency.exponentialRampToValueAtTime(210, t + 0.16); f.type = 'bandpass'; f.frequency.value = 1150; f.Q.value = 3; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 - i * 0.03, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.17); o.connect(f).connect(g).connect(a.destination); o.start(t); o.stop(t + 0.2); t += 0.21 + i * 0.03; } },
      blip(good) { const a = ok(); if (!a) return; const t = a.currentTime; const o = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(good ? 660 : 220, t); o.frequency.exponentialRampToValueAtTime(good ? 990 : 160, t + 0.12); g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.18); },
      ambience(on) { const a = ok(); if (!a) return; if (!on) { if (amb) { try { amb.stop(); } catch (e) { /* ignore */ } amb = null; } return; } if (amb) return;
        const n = noise(a, 4), f = a.createBiquadFilter(), g = a.createGain(); n.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.05; n.connect(f).connect(g).connect(a.destination); n.start(); amb = n; }
    };
  })();

  // ---------- share ----------
  // Shares a link to /share (functions/share.js), which gives Facebook and other apps a preview card with
  // the score, the hunt and a picture of it, then sends whoever taps it on to the game.
  const PLAY_URL = 'https://huntducks.kayakguys.com/';
  const shareUrl = () => `${PLAY_URL}share?hunt=${encodeURIComponent(G.hunt.id)}&score=${Math.max(0, G.score)}`;
  async function share() {
    const legal = G.bag.filter(b => b.ok).length, viol = G.bag.filter(b => !b.ok).length;
    const score = Math.max(0, G.score);
    const url = shareUrl();
    const line1 = G.bust ? `Ticketed by the warden on ${G.hunt.name} 😬` : `I scored ${score} on ${G.hunt.name} in Duck Hunting ID 🦆`;
    const line2 = `${legal}/${G.hunt.rules.bag} legal · ${viol} violation${viol === 1 ? '' : 's'}${G.passes ? ` · ${G.passes} good pass${G.passes === 1 ? '' : 'es'}` : ''}`;
    const text = [line1, line2, emojiGrid(), 'Play now, free:'].filter(Boolean).join('\n');
    try { if (navigator.share) { await navigator.share({ title: `I scored ${score} on ${G.hunt.name}`, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Score and link copied. Paste it anywhere.', 'good'); } catch (e) { toast('Could not open sharing here', 'info'); }
  }

  // Facebook's app ignores the card when it gets a link from the phone's share menu, so this button is a
  // plain link to Facebook's own share page, which reads the card from /share. It's a real link (not
  // window.open) so iPhones never block it as a popup.
  function setFacebookLink() {
    $('#bFacebook').href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl())}`;
  }

  // ---------- input ----------
  // drag anywhere to look around; a quick tap (or click) shoots at that spot
  const look = { id: null, x: 0, y: 0, x0: 0, y0: 0, t0: 0, moved: 0 };
  const lookSens = () => (OPT.look || 1) * 0.0042 * (W3.camera ? W3.camera.fov / 55 : 1);
  app.addEventListener('pointerdown', e => {
    if (G.state !== 'play' && G.state !== 'menu') return;
    if (e.target !== app && e.target !== uc && e.target !== cv && !e.target.closest('#hud') && !e.target.closest('#toasts') && !(G.state === 'menu' && e.target.closest('#ovTitle') && !e.target.closest('.sheet'))) return;
    if (look.id != null) return;
    look.id = e.pointerId; look.x = look.x0 = e.clientX; look.y = look.y0 = e.clientY; look.t0 = performance.now(); look.moved = 0;
    try { app.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    e.preventDefault();
  }, { passive: false });
  app.addEventListener('pointermove', e => {
    if (e.pointerId !== look.id) return;
    const dx = e.clientX - look.x, dy = e.clientY - look.y; look.x = e.clientX; look.y = e.clientY;
    look.moved = Math.max(look.moved, Math.hypot(e.clientX - look.x0, e.clientY - look.y0));
    if (look.moved > 9) { const k = lookSens(); W3.look(-dx * k, (OPT.invert ? -dy : dy) * k); }
  });
  const lookEnd = e => {
    if (e.pointerId !== look.id) return;
    look.id = null;
    if (e.type === 'pointerup' && look.moved <= 9 && performance.now() - look.t0 < 450 && G.state === 'play') {
      const r = app.getBoundingClientRect(); fire(look.x0 - r.left, look.y0 - r.top);
    }
  };
  app.addEventListener('pointerup', lookEnd); app.addEventListener('pointercancel', lookEnd);
  window.addEventListener('keydown', e => {
    if (G.state !== 'play') return;
    const k = 0.06;
    if (e.key === 'ArrowLeft') W3.look(-k, 0); else if (e.key === 'ArrowRight') W3.look(k, 0);
    else if (e.key === 'ArrowUp') W3.look(0, k); else if (e.key === 'ArrowDown') W3.look(0, -k);
    else if (e.key === 'r' || e.key === 'R') startReload();
    else if (e.key === 'Escape' || e.key === 'p') pause();
    else return;
    e.preventDefault();
  });
  $('#reloadBtn').addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); startReload(); });
  function pause() { if (G.state !== 'play') return; G.state = 'paused'; navStack.length = 0; showOnly('ovPause'); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  $('#bResume').addEventListener('click', () => { G.state = 'play'; showOnly(null); last = performance.now(); });
  $('#bQuit').addEventListener('click', () => { G.state = 'menu'; G.flocks = []; G.fallers = []; G.floaters = []; G.retrieve = []; stopReload(); $('#hud').style.display = 'none'; $('#shells').style.display = 'none'; $('#reloadBtn').style.display = 'none'; closeCallIt(); sfx.ambience(false); navStack.length = 0; go('ovTitle'); });
  $('#bHunts').addEventListener('click', () => { sfx.unlock(); huntList(); go('ovHunts'); });
  $('#bGuide').addEventListener('click', () => { guideList(); go('ovGuide'); });
  $('#bHow').addEventListener('click', () => go('ovHow'));
  $('#bStart').addEventListener('click', () => { sfx.unlock(); const { hunt, daily } = G.pending; startHunt(hunt, false, (Math.random() * 2 ** 31) | 0); });
  $('#bAgain').addEventListener('click', () => brief(G.hunt, false));
  $('#bHome').addEventListener('click', () => { G.state = 'menu'; G.floaters = []; navStack.length = 0; go('ovTitle'); });
  $('#bShare').addEventListener('click', share);
  $('#gdBack').addEventListener('click', () => { gd.active = false; back(); });
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));
  const mb = $('#bMute'); const setMuteLabel = () => mb.textContent = `Sound: ${sfx.muted ? 'off' : 'on'}`; setMuteLabel();
  mb.addEventListener('click', () => { sfx.setMuted(!sfx.muted); setMuteLabel(); renderOpts(); });

  // ---------- options ----------
  const BIRD_LABEL = { large: 'Large', normal: 'Normal', real: 'Life size' };
  function saveOpts() { store.set('opt', OPT); }
  function renderOpts() {
    $('#oSound').textContent = sfx.muted ? 'Off' : 'On';
    $('#oBirds').textContent = BIRD_LABEL[OPT.birds] || 'Normal';
    $('#oLook').value = OPT.look;
    $('#oInvert').textContent = OPT.invert ? 'On' : 'Off';
    $('#oQuality').textContent = OPT.quality === 'low' ? 'Low' : 'High';
  }
  $('#bOpts').addEventListener('click', () => { sfx.unlock(); renderOpts(); go('ovOpts'); });
  $('#oSound').addEventListener('click', () => { sfx.setMuted(!sfx.muted); setMuteLabel(); renderOpts(); });
  $('#oBirds').addEventListener('click', () => {
    const order = ['large', 'normal', 'real']; OPT.birds = order[(order.indexOf(OPT.birds) + 1) % order.length];
    BIRD_K = BIRD_SIZES[OPT.birds]; saveOpts(); renderOpts();
  });
  $('#oLook').addEventListener('input', e => { OPT.look = +e.target.value; saveOpts(); });
  $('#oInvert').addEventListener('click', () => { OPT.invert = !OPT.invert; saveOpts(); renderOpts(); });
  $('#oQuality').addEventListener('click', () => {
    OPT.quality = OPT.quality === 'low' ? 'high' : 'low'; saveOpts(); renderOpts();
    W3.setQuality(OPT.quality); bgKey = ''; buildScene(7); // rebuild the marsh at the new detail level
  });
  $('#oReset').addEventListener('click', () => { store.set('best', {}); toast('Best scores cleared', 'info'); });

  // ---------- boot ----------
  window.addEventListener('resize', resize);
  resize(); skyName = 'dawn'; buildScene(7); navStack.push('ovTitle');
  G.attractT = 0.3;
  if (FL) { FL.pin('menu', ['decoy_mallard_drake', 'decoy_mallard_hen', 'mallard_drake', 'mallard_hen']); FL.need(['decoy_mallard_drake', 'decoy_mallard_hen', 'mallard_drake', 'mallard_hen']).then(() => { const h = HUNTS[0]; if (!FL.pins.hunt) { FL.pin('next', huntKeys(h)); return FL.need(huntKeys(h)); } }); } // the first hunt paints ahead
  requestAnimationFrame(loop);

  // test hooks (harmless in production)
  window.KG = { W3, OPT, G, HUNTS, TUNE, startReload, FL: () => FL, setSky: n => { skyName = n; bgKey = ''; }, decoys: () => decoys.map(d => [d.key, Math.round(d.Z), Math.round(d.X)]), huntKeys, readyBirds, brief, startHunt, fire, project, birdWorld, lenPx, update, render, legality, endHunt, bonus, spawnFlock, mulberry };
})();
