/* MarshMap: the lie of the land for each hunt, seen from straight above. No drawing in here, so it can be
 * tested on its own.
 *
 * A hunt file describes its map as a few simple shapes (pools, channels, islands). This turns them into one
 * field, water(x, y): how many yards a point is from the nearest edge of cover, plus on the water and minus
 * in the cover. The 3D scene, the map screen, the decoys and the birds all read that same field, so what you
 * see from above is what you see from the kayak.
 *
 * Two frames, both in yards:
 *   map     x east, y north, (0, 0) in the middle of the map. Directions are compass degrees (0 north, 90 east).
 *   kayak   X right, Z ahead, you at (0, 0) with the bow along +Z. The game, the ducks and the 3D scene use this.
 * view(map, pose) is the bridge between them. Move or turn the kayak and everything follows.
 *
 * map: { across, water: [shape], land: [shape], open: [shape], potholes, rafts, rough, rows, spots: [{ name, at, face }] }
 * shape: { at: [x, y], r: [rx, ry], turn } is a pool or an island; { path: [[x, y], ...], wide } a channel. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const DEG = Math.PI / 180;

  // smooth value noise, 0..1
  function noise2(seed) {
    let a = seed >>> 0; const R = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const tab = new Float32Array(4096).map(() => R()), h = (i, j) => tab[(Math.imul(i, 374761393) + Math.imul(j, 668265263) >>> 0) % 4096];
    return (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
    };
  }
  // a smooth curve through the points of a path, as short straight pieces: [x, y, half width, distance along]
  function curve(path, wide, step = 4) {
    const P = path, n = P.length, w = (i) => (Array.isArray(wide) ? wide[Math.min(i, wide.length - 1)] : wide) / 2, out = [];
    for (let i = 0; i < n - 1; i++) {
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)], m = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
      for (let k = 0; k < m; k++) {
        const t = k / m, q = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
        out.push([q(0), q(1), lerp(w(i), w(i + 1), t), 0]);
      }
    }
    out.push([P[n - 1][0], P[n - 1][1], w(n - 1), 0]);
    for (let i = 1; i < out.length; i++) out[i][3] = out[i - 1][3] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
    return out;
  }
  // yards inside a shape (minus outside)
  function shapeField(s) {
    if (s.path) {
      const C = curve(s.path, s.wide, 6);
      return (x, y) => {
        let best = -1e9;
        for (let i = 0; i < C.length - 1; i++) {
          const a = C[i], b = C[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          best = Math.max(best, lerp(a[2], b[2], t) - Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
        }
        return best;
      };
    }
    const c = Math.cos((s.turn || 0) * DEG), n = Math.sin((s.turn || 0) * DEG), rx = s.r[0], ry = s.r[1];
    return (x, y) => {
      const dx = x - s.at[0], dy = y - s.at[1], u = (dx * c - dy * n) / rx, v = (dx * n + dy * c) / ry, q = Math.hypot(u, v);
      if (q < 1e-3) return Math.min(rx, ry);
      return (1 - q) * q / Math.hypot(u / rx, v / ry); // close to the true distance near the edge
    };
  }

  // ---------------------------------------------------------------------
  //  A river: a winding channel with a steep cut bank outside each bend and a sandbar inside it
  // ---------------------------------------------------------------------
  function makeRiver(spec, seed) {
    const C = curve(spec.path, spec.wide, 3), n = C.length, nz = noise2(seed * 7 + 5);
    // square to the channel (pointing right of the way it runs), and which side the cut bank is on (1 right, -1 left)
    const N = C.map((p, i) => { const a = C[Math.max(0, i - 1)], b = C[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; });
    const turn = C.map((p, i) => { const a = N[Math.max(0, i - 9)], b = N[Math.min(n - 1, i + 9)]; return a[0] * b[1] - a[1] * b[0]; }); // plus: bends left
    const cut = C.map((p, i) => { let s = 0, w = 0; for (let k = -13; k <= 13; k++) { const j = clamp(i + k, 0, n - 1), g = 14 - Math.abs(k); s += turn[j] * g; w += g; } return clamp(s / w * 3.2, -1, 1); });
    // each edge wanders a little on its own
    const half = (i, sd) => C[i][2] + 2.6 * (nz(C[i][3] * 0.045, sd > 0 ? 3.3 : 9.7) - 0.5) + 1.2 * (nz(C[i][3] * 0.2, sd > 0 ? 1.1 : 7.9) - 0.5);
    /* where a point sits on the river: { e: yards past the water's edge (minus on the water), side: 1 right or -1 left of
     * the channel, cut: 1 on a cut bank, 0 on a sandbar, t: 0 at the shallow side .. 1 at the deep side, s: yards along } */
    function at(x, y) {
      let bi = 0, bt = 0, bd = 1e9;
      for (let i = 0; i < n - 1; i++) {
        const a = C[i], b = C[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2;
        if (d < bd) { bd = d; bi = i; bt = t; }
      }
      const j = Math.min(n - 1, bi + 1), nx = lerp(N[bi][0], N[j][0], bt), ny = lerp(N[bi][1], N[j][1], bt), px = lerp(C[bi][0], C[j][0], bt), py = lerp(C[bi][1], C[j][1], bt);
      const off = Math.sqrt(bd), side = (x - px) * nx + (y - py) * ny >= 0 ? 1 : -1, h = lerp(half(bi, side), half(j, side), bt), k = lerp(cut[bi], cut[j], bt);
      return { e: off - h, side, cut: smooth(-0.05, 0.6, k * side), t: clamp(0.5 + 0.5 * (off / h) * side * k, 0, 1), s: lerp(C[bi][3], C[j][3], bt) };
    }
    // a point e yards past the water's edge, near step i of the channel
    const beside = (i, side, e) => { const h = half(i, side) + e; return [C[i][0] + N[i][0] * side * h, C[i][1] + N[i][1] * side * h]; };
    // how wide the bare sand is on this side: it pinches out where the bar runs into the cut bank
    const bar = (cut) => 14 * smooth(1, 0.15, cut);
    return { C, N, bar, cut: (i, side) => smooth(-0.05, 0.6, cut[i] * side), at, beside, half, n };
  }

  // ---------------------------------------------------------------------
  //  Build a map
  // ---------------------------------------------------------------------
  const cache = new Map();
  function make(hunt) {
    if (cache.has(hunt.id)) return cache.get(hunt.id);
    const M = build(hunt.map || PLAIN, hunt.scene || {}, hunt.id || 'x'); cache.set(hunt.id, M); return M;
  }
  // for a hunt with no map of its own: one round pool
  const PLAIN = { across: 280, water: [{ at: [0, 0], r: [70, 55] }, { path: [[0, 0], [90, 60], [200, 90]], wide: 24 }], potholes: 0.5, spots: [{ name: 'South bank', at: [0, -52], face: 0 }] };

  function build(spec, scene, id) {
    let seed = 7; for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0; seed %= 9973;
    const river = scene.water === 'river' ? makeRiver(spec.water[0], seed) : null, ice = scene.ice > 0;
    const water = spec.water.map(shapeField), land = (spec.land || []).map(shapeField), open = (spec.open || []).map(shapeField);
    if (river) { // asked for a lot, so the river's answers are kept on the grid too
      const exact = river.at, across = spec.across || 300, S = across * 1.5, G = 320, cell = S / G, n = G + 1, A = new Float32Array(n * n * 3);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = exact(i * cell - S / 2, j * cell - S / 2), k = (j * n + i) * 3; A[k] = q.e; A[k + 1] = q.cut; A[k + 2] = q.t; }
      river.at = (x, y) => {
        const u = (x + S / 2) / cell, v = (y + S / 2) / cell; if (!(u >= 0 && v >= 0 && u < G && v < G)) return exact(x, y);
        const i = u | 0, j = v | 0, p = u - i, q = v - j, k = (j * n + i) * 3, m = k + n * 3, get = (o) => (A[k + o] * (1 - p) + A[k + 3 + o] * p) * (1 - q) + (A[m + o] * (1 - p) + A[m + 3 + o] * p) * q;
        return { e: get(0), cut: get(1), t: get(2) };
      };
    }
    const rough = spec.rough == null ? 1 : spec.rough, n1 = noise2(seed + 1), n2 = noise2(seed + 2), n3 = noise2(seed + 3);
    const max = (list, x, y) => { let m = -1e9; for (const f of list) m = Math.max(m, f(x, y)); return m; };
    // edges on a real marsh are ragged at every size, so the point is nudged about before it is measured
    const warp = (x, y) => { // each size is turned a little, so the wobbles never line up in rows
      const a = x * 0.8 - y * 0.6, b = x * 0.6 + y * 0.8, c = x * 0.92 + y * 0.39, d = -x * 0.39 + y * 0.92;
      return [
        x + rough * (22 * (n1(x / 44, y / 44) - 0.5) + 12 * (n2(a / 17, b / 17) - 0.5) + 6 * (n3(c / 6.5, d / 6.5) - 0.5) + 2.6 * (n1(a / 2.7, b / 2.7) - 0.5)),
        y + rough * (22 * (n1(x / 44 + 50, y / 44) - 0.5) + 12 * (n2(a / 17 + 50, b / 17) - 0.5) + 6 * (n3(c / 6.5 + 50, d / 6.5) - 0.5) + 2.6 * (n1(a / 2.7 + 50, b / 2.7) - 0.5))];
    };
    const holes = spec.potholes || 0, tufts = spec.rafts || 0;
    function rawWater(x, y) {
      if (river) { let w = -river.at(x, y).e; for (const f of land) w = Math.min(w, -f(x, y)); return w; }
      const [u, v] = warp(x, y); let w = max(water, u, v);
      if (land.length) w = Math.min(w, -max(land, u, v));
      if (tufts && w > 5 && w < 40) { const q = (n2(x * 0.075 + y * 0.045 + 300, y * 0.075 - x * 0.045) * 0.7 + n3(x / 5, y / 5 + 90) * 0.3 - (0.9 - 0.2 * tufts)) * 34; if (q > -9) w = Math.min(w, Math.max(-q, 9 - w)); } // rafts of cover standing out in the water
      if (holes && w < -9) { const q = (n1(x / 26 + 200, y / 26) * 0.75 + n2(x / 11 + 200, y / 11) * 0.25 - (0.86 - 0.22 * holes)) * 46; w = Math.max(w, Math.min(q, -w - 9)); } // little ponds back in the marsh
      return w;
    }
    const rawOpen = (x, y) => { const [u, v] = warp(x, y); return max(open, u, v) + 1.6 * (n3(x / 2.2, y / 2.2) - 0.5); };
    // worked out once on a grid; past its edges it is worked out on the spot
    const across = spec.across || 300, S = across * 1.5, G = 320, cell = S / G, grid = (f) => {
      const a = new Float32Array((G + 1) * (G + 1)); for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) a[j * (G + 1) + i] = f(i * cell - S / 2, j * cell - S / 2);
      const get = (x, y) => {
        const u = (x + S / 2) / cell, v = (y + S / 2) / cell; if (!(u >= 0 && v >= 0 && u < G && v < G)) return f(x, y);
        const i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * (G + 1) + i;
        return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + G + 1] * (1 - p) + a[k + G + 2] * p) * q;
      };
      get.a = a; return get;
    };
    const w = grid(rawWater), op = ice && open.length ? grid(rawOpen) : null;
    const M = { id, spec, scene, across, seed, river, ice, water: w, open: op, usable: op ? (x, y) => Math.min(w(x, y), op(x, y)) : w, noise: [n1, n2, n3], rows: (spec.rows || 0) * DEG };
    if (scene.timber) { // flooded timber: the trees standing in the water round the hole, one to a square of a loose grid
      const C = M.TREE = 6.6, kept = new Map(), rnd = (i, j, k) => { let h = Math.imul(i + 700, 374761393) + Math.imul(j + 900, 668265263) + Math.imul(k + seed, 2147483647) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ h >>> 13) >>> 0) / 4294967296; };
      M.tree = (i, j) => {
        const id = i * 4096 + j; if (kept.has(id)) return kept.get(id);
        const x = (i + 0.1 + rnd(i, j, 1) * 0.8) * C, y = (j + 0.1 + rnd(i, j, 2) * 0.8) * C, k = rnd(i, j, 3);
        const t = M.water(x, y) > -1.2 || rnd(i, j, 4) > 0.86 ? null : { x, y, k, h: 20 + 9 * k }; kept.set(id, t); return t;
      };
    }
    const lines = {};
    M.contour = (level) => lines[level] || (lines[level] = contour(w.a, G, cell, S, level));
    M.seats = findSeats(M);
    M.spots = (spec.spots || []).map((s) => { const q = nearestSeat(M, s.at[0], s.at[1], true); return { name: s.name, x: q.x, y: q.y, h: openHeading(M, q, s.face == null ? q.h : s.face * DEG) }; });
    if (!M.spots.length) { const q = M.seats.reduce((a, b) => (b.room > a.room ? b : a)); M.spots.push({ name: 'Best water', x: q.x, y: q.y, h: q.h }); }
    return M;
  }

  // lines of equal distance from the edge, as lists of [x, y] in map yards (marching squares, joined up)
  function contour(a, G, cell, S, level) {
    const segs = new Map(), W = G + 1, key = (i, j, up) => (j * W + i) * 2 + up;
    const pt = (k) => { const up = k & 1, c = k >> 1, i = c % W, j = (c / W) | 0, v0 = a[c] - level, v1 = a[c + (up ? W : 1)] - level, t = v0 / (v0 - v1); return [(i + (up ? 0 : t)) * cell - S / 2, (j + (up ? t : 0)) * cell - S / 2]; };
    const link = (p, q) => { (segs.get(p) || segs.set(p, []).get(p)).push(q); (segs.get(q) || segs.set(q, []).get(q)).push(p); };
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const k = j * W + i, A = a[k] > level, B = a[k + 1] > level, C = a[k + W + 1] > level, D = a[k + W] > level, e = [];
      if (A !== B) e.push(key(i, j, 0)); if (B !== C) e.push(key(i + 1, j, 1)); if (C !== D) e.push(key(i, j + 1, 0)); if (D !== A) e.push(key(i, j, 1));
      if (e.length === 2) link(e[0], e[1]); else if (e.length === 4) { link(e[0], e[1]); link(e[2], e[3]); }
    }
    const out = [], used = new Set();
    const walk = (s) => { const L = [s]; used.add(s); let c = s; for (;;) { const nx = segs.get(c).find((q) => !used.has(q)); if (nx == null) break; used.add(nx); L.push(nx); c = nx; } return L; };
    for (const pass of [1, 2]) for (const [k, q] of segs) { // open lines from their ends first, then the closed loops
      if (used.has(k) || (pass === 1 && q.length !== 1)) continue;
      const L = walk(k), P = L.map(pt); if (L.length > 2 && segs.get(k).includes(L[L.length - 1])) P.push(P[0].slice());
      if (P.length > 3) out.push(P);
    }
    return out;
  }

  // ---------------------------------------------------------------------
  //  Places to put the kayak: along the edge of the cover, where there is water to hunt
  // ---------------------------------------------------------------------
  // share of the water in front of you (10 to 34 yards, about 25 degrees each way) that is open and in sight
  function room(M, x, y, h) {
    let ok = 0, all = 0;
    for (let a = -2; a <= 2; a++) {
      const s = Math.sin(h + a * 0.21), c = Math.cos(h + a * 0.21); let clear = true;
      for (let r = 5; r <= 34; r += 2.5) { const f = M.usable(x + s * r, y + c * r); if (r > 6 && f < 0) clear = false; if (r >= 10) { all++; if (clear && f > 1) ok++; } }
    }
    return ok / all;
  }
  const LEVEL = { river: 1.9 }, NEED = 0.62, TURN_NEED = 0.5;
  function findSeats(M) {
    const out = [], lim = M.across * 0.46;
    for (const L of M.contour(LEVEL[M.scene.water] || 0.4)) {
      let last = null;
      for (const [x, y] of L) {
        if (Math.abs(x) > lim || Math.abs(y) > lim || (last && Math.hypot(x - last[0], y - last[1]) < 2.4)) continue; last = [x, y];
        if (M.open && M.open(x, y) < -6) continue; // frozen in
        let best = 0, bs = -1; const v = []; for (let k = 0; k < 24; k++) v.push(room(M, x, y, k * 15 * DEG));
        for (let k = 0; k < 24; k++) { const s = v[k] + 0.6 * (v[(k + 1) % 24] + v[(k + 23) % 24]) + 0.3 * (v[(k + 2) % 24] + v[(k + 22) % 24]); if (s > bs && v[k] >= NEED) { bs = s; best = k; } }
        if (bs > 0) out.push({ x, y, h: best * 15 * DEG, room: v[best] });
      }
    }
    return out;
  }
  function nearestSeat(M, x, y) { let b = M.seats[0], d = 1e9; for (const s of M.seats) { const q = (s.x - x) ** 2 + (s.y - y) ** 2; if (q < d) { d = q; b = s; } } return b; }
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // the closest heading to the one you want that still has water to hunt in front of it
  function openHeading(M, p, h) {
    for (let d = 0; d <= 180; d += 3) for (const s of d ? [1, -1] : [1]) if (room(M, p.x, p.y, h + s * d * DEG) >= TURN_NEED) return wrap(h + s * d * DEG);
    return p.h == null ? h : p.h;
  }

  // ---------------------------------------------------------------------
  //  The map from where you sit
  // ---------------------------------------------------------------------
  const NEAR = 9, FAR = 40, WIDE = 72 * DEG; // how close in, how far out and how far round to the side a decoy can go
  function view(M, pose) {
    const s = Math.sin(pose.h), c = Math.cos(pose.h);
    const toMap = (X, Z) => [pose.x + c * X + s * Z, pose.y - s * X + c * Z];
    const toKayak = (x, y) => { const dx = x - pose.x, dy = y - pose.y; return [dx * c - dy * s, dx * s + dy * c]; };
    const f = (X, Z) => M.water(pose.x + c * X + s * Z, pose.y - s * X + c * Z), u = (X, Z) => M.usable(pose.x + c * X + s * Z, pose.y - s * X + c * Z);
    // how far you can see over open water, by direction, before cover gets in the way
    const NA = 240, see = new Float32Array(NA + 1);
    for (let i = 0; i <= NA; i++) { const a = (i / NA - 0.5) * Math.PI, sa = Math.sin(a), ca = Math.cos(a); let r = 5; for (; r < 62; r += 0.5) if (r > 7 && f(sa * r, ca * r) < 0) break; see[i] = r; }
    const sight = (X, Z) => { const a = Math.atan2(X, Z); if (Math.abs(a) > Math.PI / 2) return 0; const q = (a / Math.PI + 0.5) * NA, i = Math.min(NA - 1, Math.floor(q)); return Math.min(see[i], see[i + 1]); };
    // open water in plain sight: pad = yards to keep off the edge
    const onWater = (X, Z, pad = 0) => { const r = Math.hypot(X, Z); return Z > 1 && r > 4 && r < sight(X, Z) - pad && u(X, Z) > 0.8 + pad; };
    const canSet = (X, Z) => { const r = Math.hypot(X, Z); return r >= NEAR - 0.01 && r <= FAR + 0.5 && Math.abs(Math.atan2(X, Z)) <= WIDE && onWater(X, Z, 0.4); };
    const cells = []; for (let Z = 2; Z <= FAR + 1; Z++) for (let X = -FAR; X <= FAR; X++) if (canSet(X, Z)) cells.push([X, Z]);
    if (!cells.length) cells.push([0, 20]);
    // the nearest spot a decoy can actually go
    function fit(X, Z) {
      if (canSet(X, Z)) return { X, Z };
      let b = cells[0], d = 1e9; for (const q of cells) { const e = (q[0] - X) ** 2 + (q[1] - Z) ** 2; if (e < d) { d = e; b = q; } }
      // slide from there back toward where you wanted it, up to the edge
      let lo = 0, hi = 1; for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (canSet(lerp(b[0], X, m), lerp(b[1], Z, m))) lo = m; else hi = m; }
      return { X: lerp(b[0], X, lo), Z: lerp(b[1], Z, lo) };
    }
    // the middle of the best open water in front of you, about 20 yards out: where a spread goes when you don't move it
    let mid = { X: 0, Z: 20 }, bs = -1e9;
    for (const [X, Z] of cells) { const r = Math.hypot(X, Z); if (r < 17 || r > 24) continue; const e = Math.min(u(X, Z), sight(X, Z) - r, 9) - Math.abs(r - 20) * 0.5 - Math.abs(Math.atan2(X, Z)) * 9; if (e > bs) { bs = e; mid = { X, Z }; } }
    /* the river's course from here, for birds that follow the water: from far out ahead, past you, to behind.
     * Upstream or downstream, whichever is more in front of you. */
    let course = null;
    if (M.river) {
      const C = M.river.C, here = C.reduce((b, p, i) => { const d = Math.hypot(p[0] - pose.x, p[1] - pose.y); return d < b[0] ? [d, i] : b; }, [1e9, 0])[1];
      const along = (dir, d) => { let i = here; while (i + dir >= 0 && i + dir < C.length && Math.abs(C[i][3] - C[here][3]) < d) i += dir; const q = toKayak(C[i][0], C[i][1]), L = Math.abs(C[i][3] - C[here][3]); if (L < d - 4) { const e = toKayak(C[i - dir][0], C[i - dir][1]), n = Math.hypot(q[0] - e[0], q[1] - e[1]) || 1; return [q[0] + (q[0] - e[0]) / n * (d - L), q[1] + (q[1] - e[1]) / n * (d - L)]; } return q; };
      const ahead = along(1, 80)[1] > along(-1, 80)[1] ? 1 : -1, line = (dir) => [170, 115, 78, 48, 18].map((d) => along(dir, d));
      course = line(ahead).concat([along(1, 0)], line(-ahead).reverse());
    }
    return { map: M, pose, toMap, toKayak, water: f, usable: u, open: M.open && ((X, Z) => { const [x, y] = toMap(X, Z); return M.open(x, y); }), onWater, canSet, fit, mid, sight, course, far: FAR,
      contour: (level) => M.contour(level).map((L) => L.map((p) => toKayak(p[0], p[1]))) };
  }
  // a direction (dx, dz) from the kayak's frame to the map's and back
  const turnToMap = (pose, X, Z) => [Math.cos(pose.h) * X + Math.sin(pose.h) * Z, -Math.sin(pose.h) * X + Math.cos(pose.h) * Z];
  const turnToKayak = (pose, x, y) => [x * Math.cos(pose.h) - y * Math.sin(pose.h), x * Math.sin(pose.h) + y * Math.cos(pose.h)];
  const compass = (h) => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round((((h / DEG) % 360) + 360) % 360 / 45) % 8];

  root.MarshMap = { make, build, view, room, nearestSeat, openHeading, turnToMap, turnToKayak, compass, noise2, NEAR, FAR, TURN_NEED };
})(typeof window !== 'undefined' ? window : globalThis);
