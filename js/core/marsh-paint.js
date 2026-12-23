/* MarshPaint: draws a hunt's map (js/core/marsh-map.js) the way it would look from a plane. Used by the map
 * and decoy screens. Every pixel asks the map what is there, so the picture always matches the 3D scene. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

  /* cv: a canvas, already sized in real pixels. look: { x, y } the map point at pixel (px, py), h: the compass
   * heading that points up (radians), k: pixels per yard. */
  function paint(cv, M, look) {
    const W = cv.width, H = cv.height, g = cv.getContext('2d'), im = g.createImageData(W, H), D = im.data;
    const { k, h } = look, s = Math.sin(h), c = Math.cos(h), px = look.px == null ? W / 2 : look.px, py = look.py == null ? H / 2 : look.py;
    const colour = colours(M, k);
    for (let j = 0; j < H; j++) {
      const Z = (py - j) / k;
      for (let i = 0; i < W; i++) {
        const X = (i - px) / k, q = colour(look.x + c * X + s * Z, look.y - s * X + c * Z), o = (j * W + i) * 4;
        D[o] = q[0]; D[o + 1] = q[1]; D[o + 2] = q[2]; D[o + 3] = 255;
      }
    }
    g.putImageData(im, 0, 0);
  }

  function colours(M, k) {
    const sc = M.scene, [n1, n2, n3] = M.noise, season = sc.season == null ? 0.45 : sc.season, snow = sc.snow || 0, corn = sc.water === 'field', fine = 1 / k;
    // cover: lumpy, with the light from the northwest
    const lump = (x, y) => { const u = x * 0.8 - y * 0.6, v = x * 0.6 + y * 0.8; return n1(u / 7, v / 7) * 0.42 + n2(x / 2.9, y / 2.9) * 0.3 + n3(v / 1.3, u / 1.3) * 0.2 + (k > 2 ? n1(x / 0.55, y / 0.55) * 0.12 : 0.06); };
    const lit = (x, y) => { const d = Math.max(0.7, fine); return clamp((lump(x, y) - lump(x - d, y + d)) / d * 0.62, -0.45, 0.45); };
    const green = [88, 98, 50], tan = [158, 136, 88], reed = [98, 82, 50], white = [222, 227, 230];
    const deep = sc.water === 'big' ? [48, 66, 76] : M.ice ? [38, 54, 64] : corn ? [92, 92, 78] : [50, 66, 66], shallow = corn ? [122, 110, 82] : [98, 100, 74];
    const cover = (x, y, w) => {
      const u = x * 0.77 + y * 0.64, v = y * 0.77 - x * 0.64, a = n1(u / 34 + 9, v / 34) * 0.62 + n3(x / 11, y / 11) * 0.26 + n2(u / 4, v / 4) * 0.12, b = n2(u / 19 + 4, v / 19) * 0.65 + n3(x / 6 + 30, y / 6) * 0.35; // stands of cattail, patches gone brown
      let q = mix(mix(green, tan, clamp(season * 0.9 + (b - 0.5) * 0.9, 0, 1)), reed, smooth(0.48, 0.64, a) * 0.7);
      const wet = smooth(-7, -0.5, w); q = mix(q, [84, 88, 44], wet * 0.4 * (1 - season * 0.7)); // greener by the water
      if (snow) q = mix(q, white, snow * clamp(0.35 + lump(x + 40, y) * 0.8, 0, 0.85));
      const l = 1 + lit(x, y) * 1.25; return [q[0] * l, q[1] * l, q[2] * l];
    };
    const water = (x, y, w) => {
      let q = mix(shallow, deep, smooth(0, 7, w)); const m = 0.94 + 0.12 * n1(x / 19, y / 19); q = [q[0] * m, q[1] * m, q[2] * m];
      if (M.water(x - 1.1, y + 1.1) < 0) q = [q[0] * 0.62, q[1] * 0.64, q[2] * 0.66]; // the cover's shadow
      return q;
    };
    if (corn) {
      const rs = Math.sin(M.rows), rc = Math.cos(M.rows), gap = k > 4 ? 0.84 : 3.4; // rows too fine to see from up high are drawn wider apart
      return (x, y) => {
        const w = M.water(x, y), u = (x * rc - y * rs) / gap, f = Math.abs(u - Math.round(u)) * 2; // 0 on the row, 1 between
        if (w > 0) { const q = water(x, y, w), st = (1 - smooth(0.2, 0.5, f)) * smooth(0.42, 0.7, n3(x / 1.4, y / 1.4)) * 0.55 * (0.5 + 0.5 * smooth(9, 0, w)); return mix(q, [186, 164, 116], st); }
        const l = (0.72 + 0.42 * (1 - smooth(0.15, 0.95, f))) * (0.86 + 0.28 * lump(x, y)), q = mix([190, 164, 104], [150, 128, 78], n1(x / 30, y / 30)); return [q[0] * l, q[1] * l, q[2] * l];
      };
    }
    if (M.tree) return timberColours(M, lump);
    if (M.river) return riverColours(M, k, lit, lump);
    if (M.open) return (x, y) => {
      const w = M.water(x, y); if (w <= 0) return cover(x, y, w);
      const o = M.open(x, y); if (o > 0) { const q = water(x, y, Math.min(w, o + 3)); return o < 0.7 ? mix(q, [150, 166, 174], 0.4) : q; }
      const crack = Math.abs(n1(x / 9 + 70, y / 9) - 0.5) < 0.007 ? 0.88 : 1, q = mix([152, 170, 180], white, clamp(smooth(0, -5, o) * 0.7 + (n2(x / 6, y / 6) - 0.4) * 0.7, 0, 0.95)), sh = M.water(x - 1.1, y + 1.1) < 0 ? 0.82 : 1;
      return [q[0] * crack * sh, q[1] * crack * sh, q[2] * crack * sh];
    };
    return (x, y) => {
      const w = M.water(x, y); if (w <= 0) return cover(x, y, w);
      const q = water(x, y, w), em = smooth(3.4, 0, w) * smooth(0.5, 0.72, n3(x / 1.3, y / 1.3)); // smartweed and stems standing in the shallows
      return em > 0 ? mix(q, cover(x, y, 0), em * 0.8) : q;
    };
  }

  // flooded timber: dark water with bare crowns standing over it, and an open hole
  function timberColours(M, lump) {
    const [n1, n2, n3] = M.noise, C = M.TREE;
    return (x, y) => {
      const w = M.water(x, y), m = 0.92 + 0.16 * n1(x / 19, y / 19), deep = mix([84, 82, 66], [54, 70, 72], smooth(-4, 6, w)); let col = [deep[0] * m, deep[1] * m, deep[2] * m];
      if (w > 12) return col;
      let best = null, shade = 1; const ci = Math.floor(x / C), cj = Math.floor(y / C);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const t = M.tree(i, j); if (!t) continue; const r = 2.6 + t.k * 1.7, d = Math.hypot(x - t.x, y - t.y) + (n3(x / 1.5, y / 1.5) - 0.5) * 2.6;
        if (d < r && (!best || d / r < best.d)) best = { d: d / r, l: ((y - t.y) - (x - t.x)) / r };
        if (Math.hypot(x - t.x - 2.8, y - t.y + 2.8) < r) shade = 0.7;
      }
      col = [col[0] * shade, col[1] * shade, col[2] * shade];
      if (best) { const li = 1 + best.l * 0.22, b = mix([142, 128, 110], [100, 88, 74], lump(x, y)); col = mix([b[0] * li, b[1] * li, b[2] * li], col, smooth(0.55, 1, best.d) * 0.55 + 0.22 * n2(x, y)); }
      return col;
    };
  }

  function riverColours(M, k, lit, lump) {
    const [n1, n2, n3] = M.noise, sand = [204, 184, 144], season = M.scene.season == null ? 0.6 : M.scene.season;
    // bare timber from above: soft gray crowns with a shadow to the southeast
    const trees = new Map();
    const tree = (i, j, C) => { // the tree in one square of a loose grid, if one grows there
      const id = i * 4096 + j; let t = trees.get(id); if (t !== undefined) return t;
      const a = hash(i, j), b = hash(i + 91, j), r = 2.4 + hash(i, j + 77) * 3.4, tx = (i + 0.15 + a * 0.7) * C, ty = (j + 0.15 + b * 0.7) * C, q = M.river.at(tx, ty);
      t = q.e < M.river.bar(q.cut) + r * 0.7 || hash(i + 5, j + 31) > 0.8 ? null : { x: tx, y: ty, r, cedar: a > 0.82 }; trees.set(id, t); return t;
    };
    const crown = (x, y) => {
      const C = 9; let best = null, shade = 1; const ci = Math.floor(x / C), cj = Math.floor(y / C);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const t = tree(i, j, C); if (!t) continue; const { x: tx, y: ty, r } = t;
        const d = Math.hypot(x - tx, y - ty) + (n3(x / 1.6, y / 1.6) - 0.5) * 2.2; if (d < r && (!best || d / r < best.d)) best = { d: d / r, dx: (x - tx) / r, dy: (y - ty) / r, cedar: t.cedar };
        if (Math.hypot(x - tx - 3.2, y - ty + 3.2) < r) shade = 0.72;
      }
      return [best, shade];
    };
    return (x, y) => {
      const q = M.river.at(x, y), w = M.water(x, y), [t, shade] = crown(x, y); let col;
      if (w > 0) {
        const dep = clamp(q.t * 0.85 + 0.1, 0, 1) * smooth(0, 5, w) + (n2(x / 8, y / 4) - 0.5) * 0.3; // sand showing through where it's shallow
        col = mix([176, 162, 122], [70, 92, 88], clamp(dep * 1.15, 0, 1));
        if (q.cut > 0.4 && w < 1.6 && q.t > 0.5) col = mix(col, [44, 52, 46], 0.6); // under the cut bank
      } else {
        const e = -w, grass = mix([112, 108, 62], [172, 146, 96], clamp(season + (n2(x / 12, y / 12) - 0.5), 0, 1)), l = 1 + lit(x, y);
        const bar = mix(sand, [184, 160, 118], n2(x / 5, y / 5) * 0.8), veg = [grass[0] * l, grass[1] * l, grass[2] * l];
        const onBar = mix(bar, veg, smooth(-2, 1.5, e - M.river.bar(q.cut) + (n1(x / 9, y / 9) - 0.5) * 6)), onCut = e < 1.1 ? [126, 102, 72] : veg;
        col = mix(onBar, onCut, smooth(0.6, 0.85, q.cut)); if (M.spec.land && q.e < 0) col = bar;
      }
      col = [col[0] * shade, col[1] * shade, col[2] * shade];
      if (t) { const li = 1 + (t.dy - t.dx) * 0.24, b = t.cedar ? [62, 72, 46] : mix([126, 114, 100], [96, 86, 74], lump(x, y)); col = mix([b[0] * li, b[1] * li, b[2] * li], col, t.cedar ? 0 : smooth(0.55, 1, t.d) * 0.6 + 0.12); }
      return col;
    };
  }
  root.MarshPaint = { paint };
})(window);
