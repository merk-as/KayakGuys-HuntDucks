/* Duck3D geometry: procedural meshes for a duck in flight, in centimetres.
 * Bird frame: x forward (bill), y up, z right wing.
 * Body + head = one lofted superellipse tube; bill = second loft; wings = cambered,
 * thick surfaces built over a feather planform; tail = polar fan; feet = small rigid parts.
 */
(function (G) {
  'use strict';
  const D3 = G.D3 = G.D3 || {};

  // ---------- monotone cubic interpolation over x (PCHIP) ----------
  function pchip(xs, ys) {
    const n = xs.length, d = new Array(n), m = new Array(n - 1);
    for (let i = 0; i < n - 1; i++) m[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    d[0] = m[0]; d[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (m[i - 1] * m[i] <= 0) d[i] = 0;
      else {
        const h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i];
        const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
        d[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
      }
    }
    return function (x) {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * d[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * d[i + 1];
    };
  }
  D3.pchip = pchip;

  // ---------- loft profile: stations [x, yc, w, top, bottom, n] ----------
  function profile(st) {
    const xs = st.map(s => s[0]);
    const f = k => pchip(xs, st.map(s => s[k]));
    return { x0: xs[0], x1: xs[xs.length - 1], yc: f(1), w: f(2), t: f(3), b: f(4), n: f(5) };
  }
  D3.profile = profile;

  // point on a cross-section; theta 0 = dorsal, pi/2 = right side (+z), pi = ventral
  function secPoint(P, x, th, out) {
    const yc = P.yc(x), w = P.w(x), t = P.t(x), b = P.b(x), e = 2 / P.n(x);
    const c = Math.cos(th), s = Math.sin(th);
    const z = w * Math.sign(s) * Math.pow(Math.abs(s), e);
    const y = yc + (c >= 0 ? t : b) * Math.sign(c) * Math.pow(Math.abs(c), e);
    out[0] = x; out[1] = y; out[2] = z; return out;
  }
  D3.secPoint = secPoint;

  // arc length per radian of theta at (x, theta) - used to keep feathers isotropic in texture space
  D3.arcRate = function (P, x, th) {
    const a = [0, 0, 0], b = [0, 0, 0], h = 0.01;
    secPoint(P, x, th - h, a); secPoint(P, x, th + h, b);
    return Math.hypot(b[1] - a[1], b[2] - a[2]) / (2 * h);
  };

  // smooth normals for an (nu+1) x (nv+1) grid stored row-major (u outer)
  function gridNormals(pos, nu, nv, nor, flip) {
    const idx = (i, j) => (i * (nv + 1) + j) * 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nu, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nv, j + 1);
      const a = idx(i1, j), b = idx(i0, j), c = idx(i, j1), d = idx(i, j0);
      const ux = pos[a] - pos[b], uy = pos[a + 1] - pos[b + 1], uz = pos[a + 2] - pos[b + 2];
      const vx = pos[c] - pos[d], vy = pos[c + 1] - pos[d + 1], vz = pos[c + 2] - pos[d + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const L = Math.hypot(nx, ny, nz) || 1, k = idx(i, j);
      nor[k] = nx / L * flip; nor[k + 1] = ny / L * flip; nor[k + 2] = nz / L * flip;
    }
  }
  D3.gridNormals = gridNormals;

  /* Spine bend for lofted meshes (heads-up decoys): the body is built from x-slices, so a raised neck is made by
   * bending the finished mesh. theta(x) ramps up by B.up degrees over [a,b] (neck rises) and by B.down over [c,d]
   * (head levels off again); beyond d the head and bill move rigidly. Points keep their offset from the
   * centreline, rotated with it, so the tube keeps its section. */
  D3.bendTable = function (P, B) {
    const DEG = Math.PI / 180, ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const th = x => (B.up * ss(B.a, B.b, x) + (B.down || 0) * ss(B.c, B.d, x)) * DEG;
    const yr = x => P.yc(Math.max(P.x0, Math.min(P.x1, x)));
    const h = 0.02, n = Math.ceil(60 / h), CX = new Float64Array(n + 1), CY = new Float64Array(n + 1);
    CX[0] = B.a; CY[0] = yr(B.a);
    for (let i = 0; i < n; i++) {
      const x0 = B.a + i * h, t = th(x0 + h / 2), dy = yr(x0 + h) - yr(x0), c = Math.cos(t), s = Math.sin(t);
      CX[i + 1] = CX[i] + c * h - s * dy; CY[i + 1] = CY[i] + s * h + c * dy;
    }
    const map = (x, y, out) => {
      if (x <= B.a) { out[0] = x; out[1] = y; out[2] = 0; return out; }
      const f = Math.min(n - 1e-6, (x - B.a) / h), i = Math.floor(f), u = f - i;
      const cx = CX[i] + (CX[i + 1] - CX[i]) * u, cy = CY[i] + (CY[i + 1] - CY[i]) * u, t = th(x), dy = y - yr(x);
      out[0] = cx - Math.sin(t) * dy; out[1] = cy + Math.cos(t) * dy; out[2] = t; return out;
    };
    return { map, th };
  };
  // bend a loftMesh result in place (grid of (nu+1)x(nv+1), optional two cap centres after it)
  D3.bendMesh = function (m, T, nu, nv) {
    const o = [0, 0, 0], pos = m.pos, nor = m.nor, N = (nu + 1) * (nv + 1);
    for (let k = 0; k < pos.length; k += 3) {
      T.map(pos[k], pos[k + 1], o);
      if (k >= N * 3) { const c = Math.cos(o[2]), s = Math.sin(o[2]), nx = nor[k], ny = nor[k + 1]; nor[k] = c * nx - s * ny; nor[k + 1] = s * nx + c * ny; }
      pos[k] = o[0]; pos[k + 1] = o[1];
    }
    gridNormals(pos.subarray(0, N * 3), nu, nv, nor.subarray(0, N * 3), -1);
    for (let i = 0; i <= nu; i++) {
      const a = (i * (nv + 1)) * 3, b = (i * (nv + 1) + nv) * 3;
      for (let c = 0; c < 3; c++) { const mm = (nor[a + c] + nor[b + c]) / 2; nor[a + c] = mm; nor[b + c] = mm; }
    }
    return m;
  };

  function gridIndices(nu, nv, base, arr) {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = base + i * (nv + 1) + j, b = a + nv + 1;
      arr.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return arr;
  }
  D3.gridIndices = gridIndices;

  // ---------- lofted tube (body+head, bill) ----------
  // returns {pos, nor, uv, idx}; u along x (0 at x0), v = theta / 2pi
  D3.loftMesh = function (P, nu, nv, closeEnds) {
    const N = (nu + 1) * (nv + 1);
    const pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), p = [0, 0, 0];
    for (let i = 0; i <= nu; i++) {
      // ease sampling a little toward both ends where curvature is high
      const s = i / nu, x = P.x0 + (P.x1 - P.x0) * s;
      for (let j = 0; j <= nv; j++) {
        const th = (j / nv) * Math.PI * 2, k = i * (nv + 1) + j;
        secPoint(P, x, th, p);
        pos[k * 3] = p[0]; pos[k * 3 + 1] = p[1]; pos[k * 3 + 2] = p[2];
        uv[k * 2] = s; uv[k * 2 + 1] = j / nv;
      }
    }
    const nor = new Float32Array(N * 3);
    gridNormals(pos, nu, nv, nor, -1);
    // seam: average normals at j=0 and j=nv so the dorsal line has no crease
    for (let i = 0; i <= nu; i++) {
      const a = (i * (nv + 1)) * 3, b = (i * (nv + 1) + nv) * 3;
      for (let c = 0; c < 3; c++) { const m = (nor[a + c] + nor[b + c]) / 2; nor[a + c] = m; nor[b + c] = m; }
    }
    const idx = gridIndices(nu, nv, 0, []);
    let P2 = pos, N2 = nor, U2 = uv;
    if (closeEnds) {
      // add two centre vertices and fan caps
      const ext = (arr, extra) => { const o = new Float32Array(arr.length + extra.length); o.set(arr); o.set(extra, arr.length); return o; };
      const c0 = [P.x0 - 0.15, P.yc(P.x0), 0], c1 = [P.x1 + 0.15, P.yc(P.x1), 0];
      P2 = ext(pos, [...c0, ...c1]); N2 = ext(nor, [-1, 0, 0, 1, 0, 0]); U2 = ext(uv, [0, 0.5, 1, 0.5]);
      const i0 = N, i1 = N + 1;
      for (let j = 0; j < nv; j++) {
        idx.push(i0, j + 1, j);
        const a = nu * (nv + 1) + j; idx.push(i1, a, a + 1);
      }
    }
    return { pos: P2, nor: N2, uv: U2, idx: new Uint16Array(idx) };
  };

  // ---------- wing ----------
  // Planform from the painted feather layout: envelope LE(r)/TE(r) in planform coords
  // (r spanwise from shoulder, x forward). Returns sampled functions.
  D3.wingEnvelope = function (outlines, rMax) {
    const bin = 0.5, nb = Math.ceil((rMax + 1) / bin) + 1;
    const hi = new Array(nb).fill(-1e9), lo = new Array(nb).fill(1e9);
    for (const ol of outlines) for (let k = 0; k < ol.length; k++) {
      const a = ol[k], b = ol[(k + 1) % ol.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
      for (let s = 0; s <= steps; s++) {
        const r = a[0] + (b[0] - a[0]) * s / steps, x = a[1] + (b[1] - a[1]) * s / steps;
        const i = Math.round(r / bin); if (i < 0 || i >= nb) continue;
        if (x > hi[i]) hi[i] = x; if (x < lo[i]) lo[i] = x;
      }
    }
    let last = 0; for (let i = 0; i < nb; i++) if (hi[i] > -1e8) last = i;
    const rs = [], LE = [], TE = [];
    for (let i = 0; i <= last; i++) {
      if (hi[i] < -1e8) continue;
      rs.push(i * bin); LE.push(hi[i]); TE.push(lo[i]);
    }
    // smooth a touch
    const sm = a => a.map((v, i) => (i > 0 && i < a.length - 1) ? (a[i - 1] + 2 * v + a[i + 1]) / 4 : v);
    return { rs, LE: sm(LE), TE: sm(TE), rTip: rs[rs.length - 1] };
  };

  // Build a wing grid (upper + lower surfaces) over the envelope.
  // Vertex attribs kept on CPU: planform (r, x), side, thickness offset; positions recomputed per pose.
  D3.wingMesh = function (env, opt) {
    const NR = opt.nr || 44, NC = opt.nc || 14;
    const fLE = pchip(env.rs, env.LE.map(v => v + 0.02)), fTE = pchip(env.rs, env.TE.map(v => v - 0.15));
    const rT = env.rTip + 0.1;
    const rsamp = [];
    for (let i = 0; i <= NR; i++) { const s = i / NR; rsamp.push(rT * (1 - Math.pow(1 - s, 1.35))); } // denser toward the tip
    const csamp = []; for (let j = 0; j <= NC; j++) csamp.push((1 - Math.cos(Math.PI * j / NC)) / 2);
    const N = (NR + 1) * (NC + 1);
    const plan = new Float32Array(N * 2), cam = new Float32Array(N), thk = new Float32Array(N), uv = new Float32Array(N * 2);
    const tex = opt.tex; // {r0, r1, x0(bottom), x1(top)}
    for (let i = 0; i <= NR; i++) {
      const r = Math.min(rsamp[i], rT - 0.02), le = fLE(r), te = Math.min(fTE(r), le);
      const T = opt.thick(r), C = opt.camber(r);
      for (let j = 0; j <= NC; j++) {
        const v = csamp[j], x = le + (te - le) * v, k = i * (NC + 1) + j;
        plan[k * 2] = r; plan[k * 2 + 1] = x;
        // airfoil half-thickness: rounded LE (sqrt), thin TE
        const th = T * 1.6 * Math.sqrt(v) * Math.pow(1 - v, 1.6);
        cam[k] = C * 4 * v * (1 - v); thk[k] = th; // camber line and thickness
        uv[k * 2] = (r - tex.r0) / (tex.r1 - tex.r0);
        uv[k * 2 + 1] = (tex.x1 - x) / (tex.x1 - tex.x0);
      }
    }
    const idx = [];
    gridIndices(NR, NC, 0, idx);          // upper
    gridIndices(NR, NC, N, idx);          // lower
    return { NR, NC, N, plan, cam, thk, uv, idx: new Uint16Array(idx), rTip: rT };
  };

  // ---------- tail fan ----------
  // two layers (upper and lower surface of the stacked rectrices), thick at the base, thin at the tip
  D3.tailMesh = function (nA, nR) {
    const N = (nA + 1) * (nR + 1), uv = new Float32Array(N * 4);
    for (let i = 0; i <= nA; i++) for (let j = 0; j <= nR; j++) {
      const k = i * (nR + 1) + j; uv[k * 2] = i / nA; uv[k * 2 + 1] = j / nR; uv[(N + k) * 2] = i / nA; uv[(N + k) * 2 + 1] = j / nR;
    }
    const idx = gridIndices(nA, nR, 0, []); gridIndices(nA, nR, N, idx);
    return { nA, nR, N, uv, idx: new Uint16Array(idx) };
  };

  // ---------- simple rigid meshes ----------
  // Tube along a polyline with radius list (for legs, drake curl)
  D3.tubeMesh = function (pts, radii, nv, flatten) {
    const nu = pts.length - 1, N = (nu + 1) * (nv + 1);
    const pos = new Float32Array(N * 3), uv = new Float32Array(N * 2);
    for (let i = 0; i <= nu; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(nu, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // reference perpendicular
      let rx = 0, ry = 0, rz = 1; if (Math.abs(tz) > 0.9) { rx = 1; rz = 0; }
      let nx = ty * rz - tz * ry, ny = tz * rx - tx * rz, nz = tx * ry - ty * rx; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      for (let j = 0; j <= nv; j++) {
        const an = j / nv * Math.PI * 2, c = Math.cos(an) * radii[i], s = Math.sin(an) * radii[i] * (flatten || 1), k = i * (nv + 1) + j;
        pos[k * 3] = pts[i][0] + nx * c + bx * s; pos[k * 3 + 1] = pts[i][1] + ny * c + by * s; pos[k * 3 + 2] = pts[i][2] + nz * c + bz * s;
        uv[k * 2] = i / nu; uv[k * 2 + 1] = j / nv;
      }
    }
    const nor = new Float32Array(N * 3); gridNormals(pos, nu, nv, nor, -1);
    return { pos, nor, uv, idx: new Uint16Array(gridIndices(nu, nv, 0, [])) };
  };

  // webbed foot: flat fan of 3 toes in its own frame (x along toes, z across), origin at ankle
  D3.footMesh = function (len, spread) {
    const nA = 8, nR = 5, N = (nA + 1) * (nR + 1);
    const pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), nor = new Float32Array(N * 3);
    for (let i = 0; i <= nA; i++) for (let j = 0; j <= nR; j++) {
      const a = (i / nA - 0.5) * spread, rr = (j / nR) * len * (0.82 + 0.18 * Math.cos((i / nA - 0.5) * Math.PI * 2 * 1.5) ** 2);
      const k = i * (nR + 1) + j;
      pos[k * 3] = Math.cos(a) * rr; pos[k * 3 + 1] = -0.25 * Math.sin(j / nR * Math.PI) * 0.6; pos[k * 3 + 2] = Math.sin(a) * rr;
      nor[k * 3 + 1] = 1; uv[k * 2] = i / nA; uv[k * 2 + 1] = j / nR;
    }
    return { pos, nor, uv, idx: new Uint16Array(gridIndices(nA, nR, 0, [])) };
  };
})(window);

/* Duck3D painter: procedural plumage textures.
 * Every surface gets two textures:
 *   albedo RGBA  (A = coverage, used to cut out feather tips)
 *   material RGBA (R = iridescence, G = gloss, B = translucency, A = height for bump shading)
 * Feathers are drawn as real feather shapes (rachis + outer/inner vane) so overlap, tips and
 * patterns read like a field guide plate up close and blend correctly at distance (mipmaps).
 */
(function (G) {
  'use strict';
  const D3 = G.D3 = G.D3 || {};

  // ---------- small utils ----------
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  function hex(h) { h = h.replace('#', ''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function css(c, k = 1, a = 1) { const f = v => clamp(Math.round(v * k), 0, 255); return `rgba(${f(c[0])},${f(c[1])},${f(c[2])},${a})`; }
  function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
  // value noise
  function makeNoise(seed) {
    const r = rng(seed), P = new Float32Array(512);
    for (let i = 0; i < 512; i++) P[i] = r();
    const h = (x, y) => P[((x * 374761 + y * 668265) >>> 0) % 512];
    return function (x, y) {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }
  function fbm(n, x, y, oct) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
  D3.util = { clamp, smooth, lerp, hex, mixc, css, rng, makeNoise, fbm };

  // works on the main thread and in a Web Worker (OffscreenCanvas)
  function mk(w, h) { if (typeof document === 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // ---------- Surface: albedo + material + height canvases painted in lockstep ----------
  function Surface(w, h) {
    this.w = w; this.h = h; this.k = (G.D3 && G.D3.TEXK) || 1;
    this.A = mk(w, h); this.a = this.A.getContext('2d');
    this.M = mk(w, h); this.m = this.M.getContext('2d');   // R irid, G gloss, B trans (opaque)
    this.H = mk(w, h); this.hh = this.H.getContext('2d');  // height (gray, opaque)
    this.m.fillStyle = 'rgb(0,50,0)'; this.m.fillRect(0, 0, w, h);
    this.hh.fillStyle = 'rgb(110,110,110)'; this.hh.fillRect(0, 0, w, h);
  }
  // s: {c:[r,g,b] | CanvasGradient fn, k: shade, irid, gloss, trans, h0, h1 (height root->tip), g0, g1 (gradient pts)}
  Surface.prototype.fill = function (path, s) {
    const a = this.a;
    a.fillStyle = typeof s.c === 'function' ? s.c(a) : css(s.c, s.k || 1, s.alpha == null ? 1 : s.alpha);
    a.fill(path);
    if (s.irid != null || s.gloss != null || s.trans != null) {
      this.m.fillStyle = `rgb(${Math.round((s.irid || 0) * 255)},${Math.round((s.gloss == null ? 0.2 : s.gloss) * 255)},${Math.round((s.trans || 0) * 255)})`;
      this.m.fill(path);
    }
    if (s.h0 != null) {
      if (s.g0) {
        const g = this.hh.createLinearGradient(s.g0[0], s.g0[1], s.g1[0], s.g1[1]);
        const c0 = Math.round(s.h0 * 255), c1 = Math.round(s.h1 * 255);
        g.addColorStop(0, `rgb(${c0},${c0},${c0})`); g.addColorStop(0.82, `rgb(${c1},${c1},${c1})`);
        const c2 = Math.round(Math.max(0, s.h1 - 0.12) * 255); g.addColorStop(1, `rgb(${c2},${c2},${c2})`);
        this.hh.fillStyle = g;
      } else { const c = Math.round(s.h0 * 255); this.hh.fillStyle = `rgb(${c},${c},${c})`; }
      this.hh.fill(path);
    }
  };
  // Export: dilate albedo colour into transparent texels (avoids dark mip fringes), pack material.
  Surface.prototype.finish = function (opaque) {
    const w = this.w, h = this.h;
    const A = this.a.getImageData(0, 0, w, h).data, M = this.m.getImageData(0, 0, w, h).data, H = this.hh.getImageData(0, 0, w, h).data;
    const alb = new Uint8Array(w * h * 4), mat = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const al = A[i * 4 + 3];
      alb[i * 4] = A[i * 4]; alb[i * 4 + 1] = A[i * 4 + 1]; alb[i * 4 + 2] = A[i * 4 + 2];
      alb[i * 4 + 3] = opaque ? 255 : al;
      mat[i * 4] = M[i * 4]; mat[i * 4 + 1] = M[i * 4 + 1]; mat[i * 4 + 2] = M[i * 4 + 2]; mat[i * 4 + 3] = H[i * 4];
    }
    if (!opaque) dilate(alb, w, h, 10);
    return { w, h, alb, mat };
  };
  function dilate(px, w, h, iters) {
    let known = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) known[i] = px[i * 4 + 3] > 8 ? 1 : 0;
    for (let it = 0; it < iters; it++) {
      const nk = known.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (known[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx; if (!known[j]) continue;
          r += px[j * 4]; g += px[j * 4 + 1]; b += px[j * 4 + 2]; n++;
        }
        if (n) { px[i * 4] = r / n; px[i * 4 + 1] = g / n; px[i * 4 + 2] = b / n; nk[i] = 1; }
      }
      known = nk;
    }
    // fill anything still unknown with the mean colour
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (known[i]) { r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; n++; }
    if (n) for (let i = 0; i < w * h; i++) if (!known[i]) { px[i * 4] = r / n; px[i * 4 + 1] = g / n; px[i * 4 + 2] = b / n; }
  }
  D3.Surface = Surface;

  // ---------- feather geometry (in any 2D frame; outer vane on the left of the rachis) ----------
  // f: {root:[a,b], tip:[a,b], wo, wi, curve, tipK, point}
  function featherOutline(f, S) {
    S = S || 18;
    const dx = f.tip[0] - f.root[0], dy = f.tip[1] - f.root[1], L = Math.hypot(dx, dy) || 1;
    const d = [dx / L, dy / L], o = [-d[1], d[0]];
    const k = f.tipK || 0.22, pt = f.point || 0;
    const prof = (t, side) => {
      let w = Math.pow(Math.min(1, t / 0.1), 0.6);
      const kk = side > 0 ? k * (1 + pt * 0.6) : k;     // outer vane narrows earlier on pointed feathers
      if (t > 1 - kk) { const u = (t - (1 - kk)) / kk; w *= Math.pow(Math.max(0, 1 - u * u), 0.5 + pt * 0.5); }
      return w;
    };
    const P = t => { const c = (f.curve || 0) * L * Math.sin(Math.PI * t); return [f.root[0] + d[0] * L * t + o[0] * c, f.root[1] + d[1] * L * t + o[1] * c]; };
    const out = [];
    for (let i = 0; i <= S; i++) { const t = i / S, p = P(t), w = f.wo * prof(t, 1); out.push([p[0] + o[0] * w, p[1] + o[1] * w]); }
    for (let i = S; i >= 0; i--) { const t = i / S, p = P(t), w = f.wi * prof(t, -1); out.push([p[0] - o[0] * w, p[1] - o[1] * w]); }
    return { pts: out, P, d, o, L };
  }
  D3.featherOutline = featherOutline;

  function pathOf(pts, toPx) {
    const p = new Path2D();
    pts.forEach((q, i) => { const v = toPx(q); i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1]); });
    p.closePath(); return p;
  }
  // band across a feather between t0..t1 (full width), as a path (to be clipped by the feather)
  function bandPath(fo, t0, t1, toPx, wide) {
    const W = wide || 6, p = new Path2D(), a = fo.P(t0), b = fo.P(t1), o = fo.o;
    const q = [[a[0] + o[0] * W, a[1] + o[1] * W], [b[0] + o[0] * W, b[1] + o[1] * W], [b[0] - o[0] * W, b[1] - o[1] * W], [a[0] - o[0] * W, a[1] - o[1] * W]];
    q.forEach((v, i) => { const s = toPx(v); i ? p.lineTo(s[0], s[1]) : p.moveTo(s[0], s[1]); }); p.closePath();
    return p;
  }
  // inner (dark-centre) shape: a scaled copy of the feather around its tip region
  function innerPath(f, t0, t1, ws, toPx) {
    const fo = featherOutline(f), A = fo.P(t0), B = fo.P(t1);
    const g = { root: A, tip: B, wo: f.wo * ws, wi: f.wi * ws, curve: 0, tipK: 0.45, point: f.point || 0 };
    return pathOf(featherOutline(g, 12).pts, toPx);
  }

  // Draw a whole feather with optional bands. st: {base, bands:[{t0,t1,c,irid,gloss}], shaft, edge, trans, gloss, irid, h:[h0,h1]}
  function drawFeather(S, f, st, toPx) {
    const fo = featherOutline(f), path = pathOf(fo.pts, toPx);
    const r0 = toPx(f.root), r1 = toPx(f.tip);
    S.fill(path, { c: st.base, k: st.k || 1, irid: st.irid || 0, gloss: st.gloss == null ? 0.2 : st.gloss, trans: st.trans || 0, h0: st.h ? st.h[0] : 0.35, h1: st.h ? st.h[1] : 0.7, g0: r0, g1: r1 });
    const clipDo = fn => { for (const c of [S.a, S.m]) { c.save(); c.clip(path); } fn(); for (const c of [S.a, S.m]) c.restore(); };
    clipDo(() => {
      if (st.ov) {
        // outer vane (leading side of the rachis) in its own colour
        const half = new Path2D(); const pts = [];
        for (let i = 0; i <= 16; i++) { const t = i / 16, p = fo.P(t); pts.push([p[0] + fo.o[0] * 9, p[1] + fo.o[1] * 9]); }
        for (let i = 16; i >= 0; i--) { const t = i / 16; pts.push(fo.P(t)); }
        pts.forEach((q, i) => { const v = toPx(q); i ? half.lineTo(v[0], v[1]) : half.moveTo(v[0], v[1]); }); half.closePath();
        S.a.fillStyle = css(st.ov.c, 1, st.ov.a == null ? 1 : st.ov.a); S.a.fill(half);
      }
      if (st.bands) for (const b of st.bands) {
        const bp = bandPath(fo, b.t0, b.t1, toPx);
        if (b.grad) { // soft ramp from transparent at t0 to colour at t1
          const A = toPx(fo.P(b.t0)), B = toPx(fo.P(Math.min(1, b.t1))), g = S.a.createLinearGradient(A[0], A[1], B[0], B[1]);
          g.addColorStop(0, css(b.c, 1, 0)); g.addColorStop(1, css(b.c, 1, b.a == null ? 1 : b.a));
          S.a.fillStyle = g;
        } else S.a.fillStyle = css(b.c, 1, b.a == null ? 1 : b.a);
        S.a.fill(bp);
        if (b.irid != null || b.gloss != null || b.trans != null) {
          S.m.fillStyle = `rgb(${Math.round((b.irid || 0) * 255)},${Math.round((b.gloss == null ? 0.2 : b.gloss) * 255)},${Math.round((b.trans == null ? (st.trans || 0) : b.trans) * 255)})`;
          S.m.fill(bp);
        }
      }
      if (st.mark) { // dark centre / chevron
        const mp = innerPath(f, st.mark.t0, st.mark.t1, st.mark.w, toPx);
        S.a.fillStyle = css(st.mark.c, 1, st.mark.a == null ? 1 : st.mark.a); S.a.fill(mp);
        if (st.mark.pale) { // pale inner streak / V inside the dark centre
          const m2 = innerPath(f, lerp(st.mark.t0, st.mark.t1, 0.25), lerp(st.mark.t0, st.mark.t1, 0.8), st.mark.w * 0.3, toPx);
          S.a.fillStyle = css(st.mark.pale, 1, 0.8); S.a.fill(m2);
        }
      }
      if (st.edge) { // pale or dark fringe along the free edge
        S.a.strokeStyle = css(st.edge.c, 1, st.edge.a == null ? 0.9 : st.edge.a);
        S.a.lineWidth = st.edge.w * S.k; S.a.stroke(path);
      }
      if (st.barbs) { // faint barbs angled from the rachis toward the tip
        const n = st.barbs.n || 26, bl = st.barbs.len || 0.12;
        S.a.lineWidth = (st.barbs.w || 1) * S.k;
        for (let i = 1; i < n; i++) {
          const t = i / n, p = fo.P(t);
          for (const sd of [1, -1]) {
            const w = (sd > 0 ? f.wo : f.wi) * 1.05, q = fo.P(Math.min(1, t + bl));
            const e = [q[0] + fo.o[0] * w * sd, q[1] + fo.o[1] * w * sd];
            const A = toPx(p), B = toPx(e);
            S.a.strokeStyle = css(st.barbs.c, 1, st.barbs.a * (0.6 + 0.8 * ((i * 7919 + (sd > 0 ? 3 : 0)) % 13) / 13));
            S.a.beginPath(); S.a.moveTo(A[0], A[1]); S.a.lineTo(B[0], B[1]); S.a.stroke();
          }
        }
      }
      if (st.shaft) {
        const sp = new Path2D(); for (let i = 0; i <= 12; i++) { const v = toPx(fo.P(i / 12 * 0.97)); i ? sp.lineTo(v[0], v[1]) : sp.moveTo(v[0], v[1]); }
        S.a.strokeStyle = css(st.shaft, 1, 0.7); S.a.lineWidth = (st.shaftW || 1.1) * S.k; S.a.stroke(sp);
      }
    });
    return fo;
  }
  D3.drawFeather = drawFeather;
  D3.pathOf = pathOf;
})(window);

/* Mallard (Anas platyrhynchos): shape, feather layout and plumage painters for drake and hen.
 * Sizes in cm, matched to measurements: length ~58 cm, wingspan ~90 cm,
 * folded wing (wrist to tip) ~28 cm, bill ~5.5 cm.
 */
(function (G) {
  'use strict';
  const D3 = G.D3, U = D3.util;
  const { clamp, smooth, lerp, hex, mixc, css, rng, makeNoise, fbm } = U;
  const TAU = Math.PI * 2;

  const M = {};
  // x, yc, halfWidth, top, bottom, superellipse n
  M.body = [
    [-25.2, 1.15, 1.0, 0.24, 0.2, 2.6],
    [-23.9, 1.16, 1.9, 0.72, 0.6, 2.6],
    [-22.6, 1.15, 2.4, 1.12, 0.98, 2.6],
    [-21.0, 1.02, 3.0, 1.1, 1.45, 2.5],
    [-18.6, 0.75, 4.1, 2.25, 2.85, 2.3],
    [-15.2, 0.4, 5.4, 3.35, 4.4, 2.25],
    [-10.5, 0.2, 6.8, 4.2, 5.5, 2.3],
    [-4.5, 0.1, 7.6, 4.7, 6.55, 2.3],
    [1.0, 0.1, 7.8, 4.85, 7.1, 2.3],
    [6.0, 0.3, 7.35, 4.55, 7.05, 2.25],
    [10.0, 0.8, 6.0, 3.85, 5.85, 2.2],
    [13.0, 1.45, 4.1, 2.95, 4.0, 2.1],
    [15.4, 2.05, 2.85, 2.4, 2.55, 2.0],
    [16.6, 2.45, 2.62, 2.3, 2.4, 2.0],
    [18.0, 2.8, 2.32, 2.08, 2.06, 2.0],
    [19.5, 3.05, 2.12, 1.98, 1.92, 2.0],
    [20.4, 3.32, 2.02, 2.42, 2.02, 2.0],
    [21.8, 3.45, 2.16, 2.78, 2.18, 2.05],
    [23.2, 3.4, 2.08, 2.66, 2.06, 2.1],
    [24.4, 3.15, 1.84, 2.22, 1.78, 2.15],
    [25.4, 2.86, 1.56, 1.62, 1.46, 2.2],
    [26.15, 2.62, 1.42, 1.1, 1.1, 2.3],
  ];
  M.bill = [
    [25.75, 2.62, 1.4, 1.281, 1.196, 2.6],
    [26.9, 2.38, 1.16, 0.889, 0.775, 2.7],
    [28.4, 2.16, 1.22, 0.593, 0.524, 2.5],
    [29.9, 2.02, 1.38, 0.403, 0.382, 2.4],
    [30.9, 1.98, 1.34, 0.35, 0.318, 2.4],
    [31.35, 1.98, 0.84, 0.297, 0.265, 2.6],
    [31.6, 1.98, 0.15, 0.106, 0.085, 2.2],
  ];
  M.shoulder = [3.0, 3.0, 5.0];   // wing pivot (x, y, |z|); planform x is relative to shoulder x
  M.tailBase = [-19.6, 1.15];
  M.tailBaseW = 5.0;
  M.tailLen = 10.2;
  M.wingTex = { w: 1024, h: 512, r0: -0.6, r1: 45.5, x0: -14.4, x1: 6.9 };
  M.lengthCm = 60;
  M.curl = true;
  M.wristR = 13 * 1.035;
  M.hz = 5.8;

  // ---------------- wing feather layout (planform: [r, x]) ----------------
  // Leading edge: arm from the shoulder to the wrist, then the hand edge runs straight to the tip.
  const LE_ARM = r => 5.95 - 0.04 * r;
  const LE_HAND = r => 5.4 - 0.41 * (r - 13.5);
  const LE0 = r => r < 13.5 ? LE_ARM(r) : LE_HAND(r);
  const WS = 1.035;                      // span scale (wingspan ~94 cm for a 60 cm bird)
  const LE = r => LE0(r / WS);
  M.LE = LE;
  function wingLayout() {
    const P = [], S = [], T = [];
    const pTips = [[20.4, -12.0], [23.1, -12.05], [25.9, -11.85], [28.6, -11.5], [31.3, -11.0], [34.0, -10.3], [36.5, -9.45], [38.6, -8.4], [40.1, -7.2], [40.95, -6.05]];
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const rt = [lerp(12.9, 24.2, t), lerp(1.6, 0.25, t)], tp = [rt[0] + (pTips[i][0] - rt[0]) * 1.07, rt[1] + (pTips[i][1] - rt[1]) * 1.03];
      P.push({ id: 'P' + (i + 1), root: rt, tip: tp, wo: lerp(0.95, 0.55, t), wi: lerp(2.55, 2.0, t), curve: -0.022, tipK: lerp(0.07, 0.11, t), point: lerp(0.0, 0.25, t) });
    }
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      S.push({ id: 'S' + (i + 1), root: [lerp(12.2, 2.5, t), lerp(1.55, 1.05, t)], tip: [lerp(17.7, 3.5, t), lerp(-12.15, -12.45, t)], wo: 0.85, wi: 1.25, curve: -0.01, tipK: 0.065 });
    }
    T.push({ id: 'T1', root: [2.1, 1.2], tip: [2.6, -12.2], wo: 0.95, wi: 1.3, curve: 0.02, tipK: 0.22 });
    T.push({ id: 'T2', root: [1.3, 1.35], tip: [1.5, -12.5], wo: 1.0, wi: 1.35, curve: 0.03, tipK: 0.22 });
    T.push({ id: 'T3', root: [0.4, 1.5], tip: [0.4, -12.0], wo: 0.95, wi: 1.3, curve: 0.04, tipK: 0.24 });
    const at = (f, t) => [lerp(f.root[0], f.tip[0], t), lerp(f.root[1], f.tip[1], t)];
    const GSC = S.map((s, i) => ({ id: 'GSC' + (i + 1), root: [s.root[0] + 0.25, s.root[1] + 1.6], tip: at(s, 0.52), wo: 0.8, wi: 1.0, tipK: 0.2 }));
    const GTC = T.map((s, i) => ({ id: 'GTC' + (i + 1), root: [s.root[0] + 0.2, s.root[1] + 1.8], tip: at(s, 0.36), wo: 0.95, wi: 1.2, tipK: 0.42 }));
    const GPC = P.map((p, i) => ({ id: 'GPC' + (i + 1), root: [p.root[0] - 0.3, p.root[1] + 1.2], tip: at(p, 0.31), wo: 0.6, wi: 0.95, tipK: 0.36, point: 0.15 }));
    // rows of coverts whose tips sit a fixed depth behind the leading edge
    function row(id, r0, r1, depth, len, sp, w, dirFn) {
      const out = [], n = Math.max(1, Math.round((r1 - r0) / sp));
      for (let k = 0; k <= n; k++) {
        const r = lerp(r0, r1, k / n), d = dirFn(r), dl = Math.hypot(d[0], d[1]), dx = d[0] / dl, dy = d[1] / dl;
        const tip = [r, LE0(r) - depth];
        out.push({ id: id + k, root: [tip[0] - dx * len, tip[1] - dy * len], tip, wo: w * 0.48, wi: w * 0.52, tipK: 0.5 });
      }
      return out;
    }
    const dir = r => r < 13.5 ? [0.1, -1] : [lerp(0.1, 0.42, Math.min(1, (r - 13.5) / 4)), -1];
    const MED = row('MC', 0.5, 13.6, 6.6, 3.6, 1.0, 1.6, dir);
    const LES = [
      row('LC1', 0.5, 17.0, 5.15, 2.9, 0.95, 1.35, dir),
      row('LC2', 0.5, 19.5, 3.85, 2.4, 0.85, 1.2, dir),
      row('LC3', 0.5, 22.0, 2.7, 2.1, 0.8, 1.05, dir),
    ];
    const MAR = row('MAR', 0.5, 24.5, 1.45, 1.4, 0.62, 0.9, dir);
    const ALU = [
      { id: 'AL1', root: [13.4, 5.0], tip: [17.2, 3.55], wo: 0.25, wi: 0.45, tipK: 0.4, point: 0.4 },
      { id: 'AL2', root: [13.4, 4.9], tip: [16.4, 3.65], wo: 0.22, wi: 0.4, tipK: 0.4, point: 0.4 },
    ];
    const AX = [0, 1, 2, 3, 4].map(i => ({ id: 'AX' + i, root: [lerp(0.2, 2.2, i / 4), 2.4], tip: [lerp(0.4, 3.0, i / 4), lerp(-8.8, -7.6, i / 4)], wo: 0.6, wi: 0.7, tipK: 0.5, point: 0.3 }));
    const out = { P, S, T, GSC, GTC, GPC, MED, LES, MAR, ALU, AX, HLC: [], HMAR: [] };
    const sc = f => { f.root = [f.root[0] * WS, f.root[1]]; f.tip = [f.tip[0] * WS, f.tip[1]]; };
    for (const k in out) for (const f of out[k]) Array.isArray(f) ? f.forEach(sc) : sc(f);
    return out;
  }
  M.wingLayout = wingLayout;

  // all outlines (for the mesh envelope)
  M.wingOutlines = function () {
    const L = wingLayout(), out = [];
    const all = [].concat(L.P, L.S, L.T, L.GSC, L.GPC, L.MED, L.MAR, L.ALU, ...L.LES);
    for (const f of all) out.push(D3.featherOutline(f, 10).pts);
    return out;
  };

  // ---------------- plumage colours ----------------
  M.plumage = {
    drake: {
      sex: 'drake',
      iriBody: [[0.035, 0.36, 0.14], [0.09, 0.15, 0.5]],   // head: green at normal incidence -> blue/violet at grazing
      iriWing: [[0.12, 0.2, 0.85], [0.38, 0.14, 0.72]],   // speculum: blue -> violet
      wing: {
        prim: '#5d5852', primOV: '#4e4a45', primShaft: '#8d877d',
        pcov: '#77716a', cov: '#8b847a', covEdge: '#9a9389', marg: '#7c766d',
        gscBase: '#8a8378', white: '#f2f0e9', black: '#121212', spec: '#1d2352',
        tert: '#7f7464', tertOV: '#6a5e4f', tertEdge: null, alula: '#6a655d',
        // underwing
        uPrim: '#adacaa', uPrimTip: '#8e8d8a', uSec: '#b5b4b0', uSecTip: '#efefed', uTert: '#c4c5c6',
        uGcov: '#eeeeea', uGpc: '#c9c9c6', uCov: '#f4f3ef', uMarg: '#8a857d', uAx: '#f7f7f4',
      },
      tail: { outer: '#f0eee8', inner: '#d6d3cc', centre: '#9a948a', mark: null, covert: '#141414', covertEdge: '#2a2a2a', covertGloss: 0.45 },
      bill: { base: '#b5ab3d', tip: '#c2b844', nail: '#22211b', saddle: null, gape: '#6f6a2a' },
      feet: '#cf6a2c',
    },
    hen: {
      sex: 'hen',
      iriBody: [[0.1, 0.7, 0.3], [0.2, 0.3, 0.9]],
      iriWing: [[0.12, 0.2, 0.85], [0.38, 0.14, 0.72]],
      wing: {
        prim: '#5c534a', primOV: '#4d453d', primShaft: '#8a7f72',
        pcov: '#6c5f51', cov: '#76685a', covEdge: '#a08a6c', marg: '#6a5d4e',
        gscBase: '#75685a', white: '#f1eee6', black: '#141210', spec: '#1d2352',
        tert: '#6b5947', tertOV: '#4f4133', tertEdge: '#a88d69', alula: '#55493e',
        uPrim: '#adacaa', uPrimTip: '#8e8d8a', uSec: '#b5b4b0', uSecTip: '#efefed', uTert: '#c4c5c6',
        uGcov: '#eeeeea', uGpc: '#c9c9c6', uCov: '#f4f3ef', uMarg: '#8a857d', uAx: '#f7f7f4',
      },
      tail: { outer: '#ece5d7', inner: '#d6c6a8', centre: '#8e7457', mark: '#5a4430', covert: '#9c8463', covertEdge: '#c3ab86' },
      bill: { base: '#d8823a', tip: '#dd8a40', nail: '#3a2e24', saddle: '#3d3128', gape: '#7a4a22' },
      feet: '#c9672c',
    },
  };

  // =====================================================================
  //  WING TEXTURES
  // =====================================================================
  function paintWing(pl, under) {
    const T = M.wingTex, TK = D3.TEXK || 1, TW = Math.round(T.w * TK), TH = Math.round(T.h * TK), Sf = new D3.Surface(TW, TH);
    const KU = TW / (T.r1 - T.r0), KV = TH / (T.x1 - T.x0);
    const toPx = q => [(q[0] - T.r0) * KU, (T.x1 - q[1]) * KV];
    const L = wingLayout(), c = pl.wing, H = hex, R = rng(under ? 77 : 33);
    const hen = pl.sex === 'hen';
    const jit = (col, a) => { const k = 1 + (R() - 0.5) * a; return H(col).map(v => v * k); };
    const DF = (f, st) => D3.drawFeather(Sf, f, st, toPx);
    const soft = a => ({ c: [0, 0, 0], w: 1.0, a });
    const leBand = col => { // smooth leading edge: the silhouette there is skin and tiny marginal coverts
      const p = new Path2D(), pts = [];
      const wd = r => r < 22 ? 1.7 : 1.7 * Math.max(0.12, 1 - (r - 22) / 16);
      for (let r = -0.6; r <= 40.0; r += 0.4) pts.push([r, LE(r) + 0.02]);
      for (let r = 40.0; r >= -0.6; r -= 0.4) pts.push([r, LE(r) - wd(r)]);
      pts.forEach((q, i) => { const v = toPx(q); i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1]); }); p.closePath();
      Sf.fill(p, { c: col, irid: 0, gloss: 0.2, trans: 0.05, h0: 0.55 });
    };
    const barbs = (col, a) => ({ c: col, a, n: 30, len: 0.1, w: 1 });
    // smooth covert base: from the leading edge back to just inside the greater-covert tips,
    // so rows of small coverts never leave stair-steps where they end
    const covBase = (col, trans) => {
      const tips = [].concat(L.GTC, L.GSC, L.GPC).map(f => f.tip).sort((a, b) => a[0] - b[0]);
      const pts = [];
      for (let r = -0.6; r <= 27.0; r += 0.4) pts.push([r, LE(r) - 0.05]);
      const back = [];
      for (const t of tips) back.push([t[0], t[1] + 1.4]);
      back.push([-0.6, back[0][1]]);
      back.sort((a, b) => b[0] - a[0]);
      const sm = back.map((q, i) => { const a = back[Math.max(0, i - 1)], c = back[Math.min(back.length - 1, i + 1)]; return [q[0], (a[1] + 2 * q[1] + c[1]) / 4]; });
      const all = pts.concat(sm.filter(q => q[0] <= 27.0));
      const p = new Path2D(); all.forEach((q, i) => { const v = toPx(q); i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1]); }); p.closePath();
      Sf.fill(p, { c: col, irid: 0, gloss: 0.2, trans, h0: 0.5 });
    };
    if (!under) {
      // primaries (P10 bottom ... P1 top)
      for (let i = 9; i >= 0; i--) DF(L.P[i], { base: jit(c.prim, 0.04), ov: { c: H(c.primOV), a: 0.8 }, shaft: H(c.primShaft), shaftW: 1.3, trans: 0.72, gloss: 0.28, h: [0.3, 0.72], edge: soft(0.12), barbs: barbs([0, 0, 0], 0.07) });
      // secondaries: iridescent speculum, black subterminal band, white tip
      for (let i = 0; i < 12; i++) DF(L.S[i], {
        base: H(c.spec), irid: 1, gloss: 0.5, trans: 0.6, h: [0.32, 0.7],
        bands: [
          { t0: 0.0, t1: 0.25, c: H(c.gscBase), irid: 0, gloss: 0.2 },
          { t0: 0.86, t1: 0.915, c: H(c.black), irid: 0, gloss: 0.3 },
          { t0: 0.915, t1: 1.01, c: H(c.white), irid: 0, gloss: 0.2, trans: 0.75 },
        ], edge: soft(0.15), barbs: barbs([0, 0, 0], 0.06),
      });
      for (let i = 0; i < 3; i++) DF(L.T[i], { base: jit(c.tert, 0.04), ov: { c: H(c.tertOV), a: 0.85 }, shaft: mixc(H(c.tert), [255, 255, 255], 0.12), trans: 0.35, h: [0.3, 0.72],
        edge: c.tertEdge ? { c: H(c.tertEdge), w: 2.4, a: 0.8 } : soft(0.2) });
      // greater coverts (on a smooth covert base)
      covBase(H(c.cov), 0.15);
      for (let i = 9; i >= 0; i--) DF(L.GPC[i], { base: jit(c.pcov, 0.04), ov: { c: mixc(H(c.pcov), [0, 0, 0], 0.08) }, trans: 0.25, h: [0.36, 0.7], edge: soft(0.15) });
      for (let i = 0; i < 3; i++) DF(L.GTC[i], { base: jit(c.tert, 0.04), trans: 0.2, h: [0.36, 0.7], edge: c.tertEdge ? { c: H(c.tertEdge), w: 2, a: 0.7 } : soft(0.15) });
      for (let i = 0; i < 12; i++) DF(L.GSC[i], { base: jit(c.gscBase, 0.04), trans: 0.2, h: [0.36, 0.72],
        bands: [{ t0: 0.76, t1: 0.9, c: H(c.white) }, { t0: 0.9, t1: 1.01, c: H(c.black) }], edge: soft(0.1) });
      // median, lesser and marginal coverts, back to front; low contrast (drake) / pale fringes (hen)
      const covSt = (col, k) => ({ base: jit(col, 0.035).map(v => v * k), trans: 0.15, h: [0.4, 0.68],
        edge: hen ? { c: H(c.covEdge), w: 2.0, a: 0.5 } : { c: H(c.covEdge), w: 1.2, a: 0.12 } });
      leBand(H(c.marg));
      for (const f of L.MED) DF(f, covSt(c.cov, 1.0));
      for (const r of L.LES) for (const f of r) DF(f, covSt(c.cov, 0.985));
      for (const f of L.MAR) DF(f, Object.assign(covSt(c.marg, 1), { trans: 0.06 }));
      for (let i = L.ALU.length - 1; i >= 0; i--) DF(L.ALU[i], { base: jit(c.alula, 0.04), trans: 0.2, h: [0.36, 0.68], edge: soft(0.15) });
    } else {
      // UNDERWING: reverse stacking; silvery flight feathers, white linings
      for (let i = 2; i >= 0; i--) DF(L.T[i], { base: jit(c.uTert, 0.02), trans: 0.45, h: [0.35, 0.7], edge: soft(0.08) });
      for (let i = 11; i >= 0; i--) DF(L.S[i], { base: jit(c.uSec, 0.02), shaft: H('#f4f3ef'), trans: 0.72, h: [0.32, 0.7], bands: [{ t0: 0.91, t1: 1.01, c: H(c.uSecTip) }], edge: soft(0.06), barbs: barbs([255, 255, 255], 0.12) });
      for (let i = 0; i < 10; i++) DF(L.P[i], { base: jit(c.uPrim, 0.02), shaft: H('#ecebe6'), shaftW: 1.3, trans: 0.78, h: [0.3, 0.72],
        bands: [{ t0: 0.35, t1: 1.0, c: H(c.uPrimTip), a: 0.85, grad: true }], edge: soft(0.07), barbs: barbs([255, 255, 255], 0.1) });
      covBase(H(c.uCov), 0.25);
      for (let i = 0; i < 10; i++) DF(L.GPC[i], { base: jit(c.uGpc, 0.01), trans: 0.35, h: [0.48, 0.55], edge: soft(0.03) });
      for (let i = 11; i >= 0; i--) DF(L.GSC[i], { base: jit(c.uGcov, 0.01), trans: 0.35, h: [0.48, 0.55], edge: soft(0.03) });
      for (let i = 2; i >= 0; i--) DF(L.GTC[i], { base: jit(c.uGcov, 0.015), trans: 0.3, h: [0.36, 0.7] });
      leBand(mixc(H(c.uMarg), H('#d6d2c9'), 0.45));
      for (const f of L.MED) DF(f, { base: jit(c.uCov, 0.01), trans: 0.3, h: [0.5, 0.52], edge: soft(0.02) });
      for (const r of L.LES) for (const f of r) DF(f, { base: jit(c.uCov, 0.01), trans: 0.25, h: [0.5, 0.52], edge: soft(0.02) });
      // marginal underwing coverts: mottled grey-brown leading edge
      for (const f of L.MAR) DF(f, { base: mixc(H(c.uMarg), H('#d6d2c9'), 0.4 + R() * 0.25), trans: 0.05, h: [0.45, 0.6], edge: { c: H('#e8e5de'), w: 1.2, a: 0.15 } });
      for (const f of L.ALU) DF(f, { base: jit(c.uMarg, 0.05), trans: 0.15, h: [0.35, 0.68] });
      for (const f of L.AX) DF(f, { base: jit(c.uAx, 0.015), trans: 0.35, h: [0.38, 0.7], edge: soft(0.05) });
    }
    return Sf.finish(false);
  }

  // =====================================================================
  //  BODY TEXTURE  (u: tail -> bill base along x; v: theta, 0 = dorsal)
  // =====================================================================
  function bodyGeom() { if (!M._P) M._P = D3.profile(M.body); return M._P; }
  M.eyeSpot = function () {
    const P = bodyGeom(), xe = 23.45;
    let best = 1, bd = 1e9; const p = [0, 0, 0];
    for (let d = 0.4; d < 1.8; d += 0.005) {
      D3.secPoint(P, xe, d, p);
      const target = P.yc(xe) + 0.45 * P.t(xe);
      if (Math.abs(p[1] - target) < bd) { bd = Math.abs(p[1] - target); best = d; }
    }
    return { x: xe, d: best, ar: D3.arcRate(P, xe, best) };
  };

  function boxBlur(px, w, h, rad) {
    const tmp = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let k = -rad; k <= rad; k++) { const xx = Math.min(w - 1, Math.max(0, x + k)), j = (y * w + xx) * 4; r += px[j]; g += px[j + 1]; b += px[j + 2]; n++; }
      const o = (y * w + x) * 3; tmp[o] = r / n; tmp[o + 1] = g / n; tmp[o + 2] = b / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let k = -rad; k <= rad; k++) { const yy = (y + k + h) % h, j = (yy * w + x) * 3; r += tmp[j]; g += tmp[j + 1]; b += tmp[j + 2]; n++; }
      const o = (y * w + x) * 4; px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n;
    }
  }

  function paintBody(pl) {
    const P = bodyGeom(), W = Math.round(1024 * (D3.TEXK || 1)), Hh = Math.round(512 * (D3.TEXK || 1)), Sf = new D3.Surface(W, Hh);
    const x0 = P.x0, x1 = P.x1, KU = W / (x1 - x0);
    const drake = pl.sex === 'drake';
    const nz = makeNoise(drake ? 11 : 23), nz2 = makeNoise(drake ? 12 : 24), R = rng(drake ? 5 : 9);
    const eye = M.eyeSpot();
    const C = hex;
    // boundary wobble so plumage regions meet along natural, uneven lines
    let WV = null; // per-call cached boundary noise (set while painting a texel)
    const wob = (x, th, a) => ((WV != null ? WV : fbm(nz2, x * 0.55, th * 2.2, 3)) - 0.5) * a;
    const ringX = d => 17.95 + 0.35 * Math.cos(d);
    const dc = {
      head: C('#132519'), ring: C('#f1efe8'), breast: C('#43211a'), breastL: C('#4e281d'), mantle: C('#706455'), back: C('#5d5347'),
      scap: C('#a8a398'), flank: C('#c2bfb7'), belly: C('#cdcac3'), black: C('#101010'), white: C('#e6e3dc'),
    };
    const hc = {
      base: C('#7f6449'), back: C('#56412f'), belly: C('#9a8266'), crown: C('#3a2a1e'), brow: C('#b8a07f'),
      stripe: C('#35261a'), cheek: C('#a68d6f'), throat: C('#c2ad8e'), neck: C('#94795b'), under: C('#c1b298'),
    };
    // zone: returns [rgb, irid, gloss, region]
    function zone(x, d, th) {
      if (drake) {
        const rx = ringX(d) + wob(x, th, 0.25);
        const headM = smooth(rx + 0.2, rx + 0.4, x);
        const ringM = (1 - headM) * smooth(rx - 0.4, rx - 0.18, x) * smooth(0.55, 0.95, d);
        const nk = smooth(12, 15, x), dors = 1 - smooth(0.72 + wob(x, th, 0.2) + 0.3 * smooth(5, 11, x) - 0.5 * nk, 1.12 + 0.3 * smooth(5, 11, x) - 0.62 * nk, d);
        const bb = 7.6 + 1.4 * Math.sin(d) + wob(x, th, 2.0);
        const breastM = smooth(bb - 0.5, bb + 0.5, x);
        let c = mixc(dc.flank, dc.belly, smooth(2.1, 2.9, d)), reg = d > 2.35 ? 'belly' : 'flank';
        let man = mixc(dc.back, dc.mantle, smooth(-3, 4, x));
        const rump = 1 - smooth(-11.2 + wob(x, th, 1.0), -9.4, x);
        man = mixc(man, dc.black, rump);
        c = mixc(c, man, dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'mantle';
        const scapM = smooth(0.62, 0.84, d) * (1 - smooth(1.18, 1.4, d)) * smooth(-8, -5.5, x) * (1 - smooth(7.0, 9.5, x));
        c = mixc(c, dc.scap, scapM * 0.85); if (scapM > 0.5) reg = 'scap';
        const bm = breastM * (1 - dors * 0.92);
        c = mixc(c, mixc(dc.breast, dc.breastL, smooth(1.4, 2.6, d) * 0.6), bm); if (bm > 0.5) reg = 'breast';
        const sternM = (1 - smooth(-14.0 + wob(x, th, 0.8), -13.4, x)) * Math.max(smooth(0.95, 1.2, d), 1 - smooth(-16.0, -15.0, x));
        c = mixc(c, dc.black, sternM); if (sternM > 0.5) reg = 'stern';
        c = mixc(c, dc.ring, ringM); if (ringM > 0.5) reg = 'ring';
        c = mixc(c, dc.head, headM); if (headM > 0.5) reg = 'head';
        const blackish = Math.max(sternM, dors * rump);
        return [c, headM + blackish * 0.12, 0.16 + headM * 0.3 + blackish * 0.3, reg];
      }
      const dors = 1 - smooth(0.8 + wob(x, th, 0.25), 1.25, d), ven = smooth(2.0, 2.8, d);
      let c = mixc(hc.base, hc.back, dors * 0.85), reg = dors > 0.5 ? (x < -9 ? 'rump' : 'back') : 'flank';
      if (!dors && d < 1.35 && x > -8 && x < 8) reg = 'scap';
      if (d < 1.35 && d > 0.8 && x > -8 && x < 8) reg = 'scap';
      c = mixc(c, hc.belly, ven); if (ven > 0.5) reg = 'belly';
      const und = (1 - smooth(-14.5 + wob(x, th, 1.6), -10.5, x)) * smooth(1.0, 1.4, d);
      c = mixc(c, hc.under, und); if (und > (WV != null ? 0.5 : 0.25 + 0.5 * R())) reg = 'under';
      const breastX = 10.5 - 1.5 * Math.sin(d) + wob(x, th, 1.5);
      if (x > breastX && dors < 0.5) reg = 'breast';
      const neckZ = smooth(13.8, 15.2, x); if (neckZ > 0.5) reg = 'neck';
      const headZ = smooth(16.6, 18.4, x);
      if (headZ > 0) {
        const de = eye.d, xs = x - eye.x;
        let h = mixc(hc.neck, hc.back, dors * 0.55);
        const cr = 1 - smooth(de - 0.5, de - 0.34, d);
        const brow = smooth(de - 0.48, de - 0.34, d) * (1 - smooth(de - 0.15, de - 0.08, d)) * smooth(-3.5, -1.5, xs);
        // eye line: narrow, from the bill base through the eye, fading 2.5 cm behind it
        const lineD = de + 0.02 + xs * 0.012;
        const st = (1 - smooth(0.045, 0.11, Math.abs(d - lineD))) * smooth(-3.0, -1.2, xs);
        const thr = smooth(2.05, 2.45, d);
        let hh = mixc(hc.cheek, hc.crown, cr);
        hh = mixc(hh, hc.brow, brow * 0.75);
        hh = mixc(hh, hc.stripe, st * 0.92);
        hh = mixc(hh, hc.throat, thr);
        h = mixc(h, hh, smooth(18.0, 20.0, x));
        c = mixc(c, h, headZ);
        if (headZ > 0.5) reg = 'head';
      }
      return [c, 0, 0.16, reg];
    }

    // ---- pass 1: base colour per texel
    const img = Sf.a.createImageData(W, Hh), D = img.data, mimg = Sf.m.createImageData(W, Hh), MD = mimg.data;
    const WVc = new Float32Array(W * Hh), REG = new Uint8Array(W * Hh), RN = ['flank', 'belly', 'mantle', 'rump', 'scap', 'breast', 'stern', 'ring', 'head', 'back', 'under', 'neck'];
    const RI = {}; RN.forEach((n, i) => RI[n] = i);
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      for (let px = 0; px < W; px++) {
        const x = x0 + (px + 0.5) / KU, j = py * W + px;
        WV = fbm(nz2, x * 0.55, th * 2.2, 3); WVc[j] = WV;
        const z = zone(x, d, th), i = j * 4; REG[j] = RI[z[3]] || 0;
        D[i] = z[0][0]; D[i + 1] = z[0][1]; D[i + 2] = z[0][2]; D[i + 3] = 255;
        MD[i] = clamp(z[1], 0, 1) * 255; MD[i + 1] = clamp(z[2], 0, 1) * 255; MD[i + 2] = 0; MD[i + 3] = 255;
      }
    }
    Sf.a.putImageData(img, 0, 0); Sf.m.putImageData(mimg, 0, 0);
    WV = null;

    // ---- pass 2: feathers (rear first so forward feathers overlap those behind)
    const shade = (c, k) => c.map(v => clamp(v * k, 0, 255));
    function style(x, d, th) {
      const z = zone(x, d, th), reg = z[3], r = R(), s = 0.85 + R() * 0.3;
      if (drake && (reg === 'flank' || reg === 'belly') && z[1] > 0.04) return null;
      const c = drake ? ({ breast: dc.breast, mantle: x > 0 ? dc.mantle : dc.back, scap: dc.scap, rump: dc.black, stern: dc.black, belly: dc.belly, flank: dc.flank }[reg] || z[0]) : z[0];
      if (reg === 'head' || reg === 'ring') return null;
      if (drake) {
        switch (reg) {
          case 'breast': return { L: 1.05 * s, W: 1.2 * s, base: shade(c, 0.94 + r * 0.12), mark: { t0: 0.2, t1: 0.8, w: 0.7, c: shade(c, 0.86), a: 0.35 }, edge: { c: shade(c, 1.25), w: 1.3, a: 0.3 }, h: [0.4, 0.66] };
          case 'mantle': return { L: 1.5 * s, W: 1.6 * s, base: shade(c, 0.95 + r * 0.1), edge: { c: shade(c, 1.12), w: 1.2, a: 0.15 }, h: [0.38, 0.68] };
          case 'scap': return { L: 2.4 * s, W: 2.1 * s, base: shade(c, 0.96 + r * 0.08), edge: { c: shade(c, 1.12), w: 1.2, a: 0.3 }, h: [0.36, 0.7] };
          case 'rump': case 'stern': return { L: 1.3 * s, W: 1.35 * s, base: shade(c, 0.9 + r * 0.4), edge: { c: [60, 60, 58], w: 1, a: 0.15 }, h: [0.4, 0.66] };
          default: return { L: 2.2 * s, W: 2.3 * s, base: shade(c, 0.97 + r * 0.06), edge: { c: shade(c, 0.88), w: 1, a: 0.12 }, h: [0.38, 0.68] };
        }
      }
      const dkc = mixc(C('#45311f'), C('#5a4029'), R()), pale = C('#b9a07c'), fr = C('#c6a880');
      const base = shade(c, 0.93 + r * 0.14), a = 0.72 + R() * 0.18, q = R();
      switch (reg) {
        case 'neck': return { L: 0.8 * s, W: 0.85 * s, base, mark: { type: 'streak', t0: 0.15, t1: 0.95, w: 0.2, c: dkc, a: 0.55 }, h: [0.42, 0.64] };
        case 'breast': return { L: 0.9 * s, W: 1.0 * s, base: shade(base, 1.02), mark: q < 0.5 ? { t0: 0.35, t1: 0.9, w: 0.32 + r * 0.12, c: dkc, a: a * 0.85, soft: 0.3 } : { type: 'chev', t0: 0.3, t1: 0.95, w: 0.55, c: dkc, a: a * 0.85, soft: 0.25 }, edge: { c: fr, w: 1.3, a: 0.25 }, h: [0.4, 0.66] };
        case 'back': return { L: 1.75 * s, W: 1.85 * s, base: shade(base, 0.92), mark: { t0: 0.12, t1: 0.92, w: 0.66, c: dkc, a: 0.85, soft: 0.3, pale: C('#a98a62') }, edge: { c: fr, w: 1.7, a: 0.4 }, h: [0.38, 0.68] };
        case 'scap': return { L: 2.1 * s, W: 1.9 * s, base, mark: { t0: 0.15, t1: 0.9, w: 0.62, c: dkc, a: 0.85, soft: 0.3, pale, loop: q < 0.6 }, edge: { c: fr, w: 1.9, a: 0.45 }, h: [0.36, 0.7] };
        case 'rump': return { L: 1.5 * s, W: 1.6 * s, base: shade(base, 0.85), mark: { t0: 0.2, t1: 0.92, w: 0.7, c: C('#3a291c'), a: 0.85, soft: 0.25 }, edge: { c: C('#a3835e'), w: 1.5, a: 0.4 }, h: [0.38, 0.68] };
        case 'belly': return { L: 1.25 * s, W: 1.35 * s, base, mark: q < 0.35 ? null : { t0: 0.35, t1: 0.88, w: 0.3 + r * 0.22, c: C('#6b4f34'), a: 0.45 + r * 0.2, soft: 0.4 }, h: [0.4, 0.66] };
        case 'under': return { L: 1.1 * s, W: 1.0 * s, base: shade(base, 1.05), mark: { type: 'streak', t0: 0.3, t1: 0.92, w: 0.2, c: C('#5d432c'), a: 0.7 }, h: [0.42, 0.66] };
        default:
          if (q < 0.45) return { L: 1.85 * s, W: 1.95 * s, base, mark: { t0: 0.15, t1: 0.9, w: 0.58 + r * 0.1, c: dkc, a, soft: 0.3, pale, loop: true }, edge: { c: fr, w: 2, a: 0.45 }, h: [0.36, 0.7] };
          if (q < 0.75) return { L: 1.85 * s, W: 1.95 * s, base, mark: { t0: 0.2, t1: 0.88, w: 0.48 + r * 0.12, c: dkc, a, soft: 0.3, pale: C('#b8976b') }, edge: { c: fr, w: 2, a: 0.45 }, h: [0.36, 0.7] };
          return { L: 1.85 * s, W: 1.95 * s, base, mark: { type: 'chev', t0: 0.25, t1: 0.95, w: 0.7, c: dkc, a, soft: 0.25 }, edge: { c: fr, w: 2, a: 0.45 }, h: [0.36, 0.7] };
      }
    }
    // draws one body feather with soft-edged marks
    function bodyFeather(geo, st, toPx) {
      const mk = st.mark;
      const st2 = { base: st.base, edge: st.edge, h: st.h, gloss: null };
      D3.drawFeather(Sf, geo, st2, toPx);
      if (!mk) return;
      const fo = D3.featherOutline(geo), clip = D3.pathOf(fo.pts, toPx);
      Sf.a.save(); Sf.a.clip(clip);
      const A = fo.P(mk.t0), B = fo.P(mk.t1), jx = (R() - 0.5) * 0.12;
      const shp = (w, a, t0f, t1f) => {
        const g = { root: [lerp(A[0], B[0], t0f) + jx, lerp(A[1], B[1], t0f)], tip: [lerp(A[0], B[0], t1f), lerp(A[1], B[1], t1f)], wo: geo.wo * w * (0.9 + R() * 0.2), wi: geo.wi * w * (0.9 + R() * 0.2), tipK: 0.5 };
        Sf.a.fillStyle = css(mk.c, 1, a); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      };
      if (mk.soft) shp(mk.w * 1.22, mk.a * mk.soft, -0.05, 1.04);
      shp(mk.w, mk.a, 0, 1);
      if (mk.type === 'chev') { // cover the base of the mark with feather colour, leaving a subterminal crescent
        const g = { root: [lerp(A[0], B[0], -0.3), lerp(A[1], B[1], -0.3)], tip: [lerp(A[0], B[0], 0.78), lerp(A[1], B[1], 0.78)], wo: geo.wo * mk.w * 1.15, wi: geo.wi * mk.w * 1.15, tipK: 0.5 };
        Sf.a.fillStyle = css(st.base, 1, 0.92); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      }
      if (mk.pale) {
        const g = { root: [lerp(A[0], B[0], 0.05), lerp(A[1], B[1], 0.05)], tip: [lerp(A[0], B[0], mk.loop ? 0.72 : 0.6), lerp(A[1], B[1], mk.loop ? 0.72 : 0.6)], wo: geo.wo * mk.w * (mk.loop ? 0.5 : 0.25), wi: geo.wi * mk.w * (mk.loop ? 0.5 : 0.25), tipK: 0.55 };
        Sf.a.fillStyle = css(mk.pale, 1, 0.55); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      }
      Sf.a.restore();
    }
    let x = x0 + 0.4, row = 0;
    const xEnd = drake ? 17.6 : 17.6;
    while (x < xEnd) {
      const probe = style(x, Math.PI * 0.6, Math.PI * 0.6) || { L: 0.9, W: 0.9 };
      const Lr = probe.L;
      let th = (row % 2) * 0.5 * (probe.W * 0.78) / D3.arcRate(P, x, 1.0) + R() * 0.05;
      while (th < TAU) {
        const d = th > Math.PI ? TAU - th : th, ar = D3.arcRate(P, x, th);
        const xc = x + (R() - 0.5) * Lr * (drake ? 0.22 : 0.4);
        const f = style(xc, d, th);
        if (f) {
          const tilt = (R() - 0.5) * (drake ? 0.22 : 0.55) + (d > 0.4 && d < 2.6 ? (th < Math.PI ? 0.14 : -0.14) : 0);
          const geo = { root: [xc + f.L * 0.55, -tilt * f.L * 0.5], tip: [xc - f.L * 0.45, tilt * f.L * 0.45], wo: f.W * 0.5, wi: f.W * 0.5, tipK: 0.5 };
          for (const off of [0, -TAU, TAU]) {
            const tth = th + off; if (tth < -0.7 || tth > TAU + 0.7) continue;
            const toPx = q => [(q[0] - x0) * KU, ((tth + q[1] / ar) / TAU) * Hh];
            bodyFeather(geo, f, toPx);
          }
        }
        th += (f ? f.W : probe.W) * 0.72 / ar * (drake ? 0.88 + R() * 0.24 : 0.8 + R() * 0.4);
      }
      x += Lr * 0.4 * (0.9 + R() * 0.2); row++;
    }

    // ---- pass 3: soften, then per-texel detail (vermiculation, streaks, ring, head, eye)
    const img2 = Sf.a.getImageData(0, 0, W, Hh), E = img2.data;
    boxBlur(E, W, Hh, 1);
    const mimg2 = Sf.m.getImageData(0, 0, W, Hh), ME = mimg2.data;
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      const ay = Math.cos(th) * 6.5, az = Math.sin(th) * 6.5;
      for (let px = 0; px < W; px++) {
        const x = x0 + (px + 0.5) / KU, i = (py * W + px) * 4;
        let r = E[i], g = E[i + 1], b = E[i + 2];
        const j = py * W + px; WV = WVc[j];
        if (drake) {
          const reg = RN[REG[j]];
          const vk = reg === 'flank' ? 0.13 : reg === 'belly' ? 0.08 : reg === 'scap' ? 0.22 : reg === 'mantle' ? 0.2 : 0;
          if (vk > 0) {
            // vermiculation: fine, wavy, broken dark lines running around the body
            const warp = fbm(nz, x * 1.6, (ay + az) * 0.55, 3) * 2.4 + fbm(nz2, x * 4, (ay - az) * 1.6, 2) * 0.5;
            const w = Math.cos((x * 4.4 + warp) * TAU);
            const brk = smooth(0.25, 0.55, nz(x * 5, (ay + az) * 2.2));
            const line = smooth(0.45, 0.95, w) * vk * brk;
            r *= 1 - line; g *= 1 - line; b *= 1 - line * 0.95;
          }
          const rx = ringX(d) + wob(x, th, 0.25);
          const headM = smooth(rx + 0.2, rx + 0.4, x);
          const ringM = (1 - headM) * smooth(rx - 0.4, rx - 0.18, x) * smooth(0.55, 0.95, d) * (0.82 + 0.18 * nz(x * 9, th * 30));
          if (ringM > 0.01) { r = lerp(r, 241, ringM); g = lerp(g, 239, ringM); b = lerp(b, 232, ringM); }
          if (headM > 0.01) {
            const n = 0.8 + 0.4 * fbm(nz, x * 7, th * 26, 2);
            r = lerp(r, 18 * n, headM); g = lerp(g, 36 * n, headM); b = lerp(b, 24 * n, headM);
          }
        } else {
          // hen: fine dark streaks on head and neck (finer on the face, none on the throat)
          const hz = smooth(14.0, 16.0, x);
          if (hz > 0.01) {
            const Rh = 2.4, arc = th * Rh;
            const ln = Math.sin((arc * 3.4 + fbm(nz, x * 0.7, th * 2.5, 2) * 1.4 + x * 0.08) * TAU);
            const brk = smooth(0.35, 0.6, nz(x * 2.2, th * 14));
            const dark = smooth(0.55, 0.95, ln) * brk * 0.45 * hz * (1 - smooth(2.0, 2.4, d) * 0.85);
            r *= 1 - dark; g *= 1 - dark; b *= 1 - dark * 1.05;
          }
        }
        // eye
        const ed = Math.hypot(x - eye.x, (d - eye.d) * eye.ar);
        if (ed < 0.6) {
          const k = smooth(0.6, 0.34, ed);
          r = lerp(r, 28, k); g = lerp(g, 19, k); b = lerp(b, 13, k);
          if (ed < 0.38) { ME[i] = 0; ME[i + 1] = 245; }
        }
        // low-frequency mottling so large areas are not flat
        const v = 0.95 + 0.1 * nz(x * 0.6, th * 3);
        E[i] = clamp(r * v, 0, 255); E[i + 1] = clamp(g * v, 0, 255); E[i + 2] = clamp(b * v, 0, 255);
      }
    }
    WV = null;
    Sf.a.putImageData(img2, 0, 0); Sf.m.putImageData(mimg2, 0, 0);
    return Sf.finish(true);
  }

  // =====================================================================
  //  TAIL (polar: u = across fan, v = base -> tip)
  // =====================================================================
  function paintTail(pl) {
    const W = Math.round(512 * (D3.TEXK || 1)), Hh = Math.round(512 * (D3.TEXK || 1)), Sf = new D3.Surface(W, Hh), c = pl.tail, R = rng(pl.sex === 'drake' ? 3 : 4), H = hex;
    const toPx = q => [q[0] * W, q[1] * Hh];
    const n = 18;
    // under-layer so the fan never shows gaps between feathers
    const base = new Path2D(); base.rect(0.02 * W, 0, 0.96 * W, 0.6 * Hh);
    Sf.fill(base, { c: H(c.inner), trans: 0.45, h0: 0.45 });
    const order = []; for (let k = 0; k < n / 2; k++) order.push(k, n - 1 - k);   // outer first, centre on top
    for (const i of order) {
      const u = (i + 0.5) / n, off = Math.abs(u - 0.5) * 2;
      const len = 0.985 - 0.16 * Math.pow(off, 1.7);
      const f = { root: [u, -0.05], tip: [u + (u - 0.5) * 0.03, len], wo: 0.05, wi: 0.06, tipK: 0.09 };
      const centre = off < 0.12, inner = off < 0.45;
      const col = centre ? c.centre : inner ? c.inner : c.outer;
      const st = { base: H(col).map(v => v * (1 + (R() - 0.5) * 0.05)), trans: 0.5, h: [0.4, 0.66],
        ov: { c: mixc(H(col), H(c.outer), 0.5), a: 0.3 },
        edge: { c: mixc(H(col), [0, 0, 0], 0.2), w: 1.2, a: 0.1 }, barbs: { c: [0, 0, 0], a: 0.025, n: 22, len: 0.08, w: 1 } };
      if (c.mark) st.mark = centre ? { t0: 0.2, t1: 0.9, w: 0.55, c: H(c.mark), a: 0.8 } : { t0: 0.45, t1: 0.88, w: 0.4, c: H(c.mark), a: inner ? 0.6 : 0.25 };
      D3.drawFeather(Sf, f, st, toPx);
    }
    // upper/under tail coverts overlapping the base of the fan (black on the drake, mottled on the hen)
    const nc = 11;
    for (let k = 0; k < nc; k++) {
      const u = (k + 0.5) / nc, off = Math.abs(u - 0.5) * 2, len = 0.46 - 0.12 * off * off + (R() - 0.5) * 0.04;
      const f = { root: [u, -0.1], tip: [u + (u - 0.5) * 0.02, len], wo: 0.07, wi: 0.075, tipK: 0.35 };
      const col = c.covert, st = { base: H(col).map(v => v * (0.92 + R() * 0.16)), trans: 0.1, gloss: c.covertGloss || 0.2, h: [0.45, 0.75], edge: { c: H(c.covertEdge || col), w: 2.2, a: 0.5 } };
      if (c.mark) st.mark = { t0: 0.3, t1: 0.9, w: 0.5, c: H(c.mark), a: 0.7 };
      D3.drawFeather(Sf, f, st, toPx);
    }
    return Sf.finish(false);
  }

  // =====================================================================
  //  BILL (u along x, v = theta)
  // =====================================================================
  function paintBill(pl) {
    const W = Math.round(256 * Math.max(0.5, D3.TEXK || 1)), Hh = Math.round(128 * Math.max(0.5, D3.TEXK || 1)), Sf = new D3.Surface(W, Hh), c = pl.bill, B = D3.profile(M.bill);
    const img = Sf.a.createImageData(W, Hh), D = img.data, mi = Sf.m.createImageData(W, Hh), MD = mi.data;
    const nz = makeNoise(pl.sex === 'drake' ? 41 : 42);
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      for (let px = 0; px < W; px++) {
        const x = B.x0 + (px + 0.5) / W * (B.x1 - B.x0) - (B.x0 - 24.85), i = (py * W + px) * 4;
        let col = mixc(hex(c.base), hex(c.tip), smooth(25, 30, x));
        // lower mandible slightly duller
        col = mixc(col, mixc(col, [70, 60, 30], 0.35), smooth(1.55, 1.75, d));
        // gape line
        const gape = Math.exp(-Math.pow((d - 1.62) / 0.05, 2)) * smooth(30.4, 29.5, x);
        col = mixc(col, hex(c.gape), gape * 0.8);
        // nail
        const nail = smooth(29.85, 30.15, x) * (1 - smooth(0.8, 1.15, d));
        col = mixc(col, hex(c.nail), nail);
        // nostril
        const nd = Math.hypot((x - 26.55) / 0.42, (d - 0.62) / 0.16);
        col = mixc(col, [30, 25, 18], smooth(1.0, 0.7, nd));
        // hen saddle: dark irregular blotch along the culmen
        if (c.saddle) {
          const n = nz(x * 2.2, d * 6);
          const sad = smooth(25.5, 26.2, x) * (1 - smooth(29.3, 29.9, x)) * (1 - smooth(1.05 + n * 0.45, 1.25 + n * 0.45, d));
          col = mixc(col, hex(c.saddle), sad * 0.95);
          // freckles
          if (nz(x * 9, d * 20) > 0.72 && d < 1.5) col = mixc(col, hex(c.saddle), 0.6);
        }
        D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255;
        MD[i] = 0; MD[i + 1] = 110 + nail * 60; MD[i + 2] = 0; MD[i + 3] = 128;
      }
    }
    Sf.a.putImageData(img, 0, 0); Sf.m.putImageData(mi, 0, 0);
    const out = Sf.finish(true);
    for (let i = 0; i < W * Hh; i++) out.mat[i * 4 + 3] = 128;
    return out;
  }

  function solid(col, gloss) {
    const W = 8, out = { w: W, h: W, alb: new Uint8Array(W * W * 4), mat: new Uint8Array(W * W * 4) }, cc = hex(col);
    for (let i = 0; i < W * W; i++) { out.alb.set([cc[0], cc[1], cc[2], 255], i * 4); out.mat.set([0, gloss * 255, 40, 128], i * 4); }
    return out;
  }

  M.paint = function (sex) {
    const pl = M.plumage[sex], T = {}, tm = (k, f) => { const t = performance.now(); const r = f(); T[k] = Math.round(performance.now() - t); return r; };
    const out = {
      body: tm('body', () => paintBody(pl)), wingUp: tm('wingUp', () => paintWing(pl, false)), wingDn: tm('wingDn', () => paintWing(pl, true)),
      tail: tm('tail', () => paintTail(pl)), bill: tm('bill', () => paintBill(pl)), feet: solid(pl.feet, 0.25), black: solid('#111111', 0.5),
      iriBody: pl.iriBody, iriWing: pl.iriWing,
    };
    if (D3.PROFILE) console.log('paint ' + sex + ' ' + JSON.stringify(T));
    return out;
  };

  D3.SPECIES = D3.SPECIES || {};
  D3.SPECIES.mallard = M;
})(window);

/* Duck3D species engine: data-driven species built on the same pipeline as the mallard.
 * A species definition supplies its shape (loft stations), wing proportions and plumage
 * (zone function + feather styles per region + head pattern + wing/tail/bill colours).
 * D3.defineSpecies(id, def) registers an object the renderer can build models from.
 */
(function (G) {
  'use strict';
  const D3 = G.D3, U = D3.util;
  const { clamp, smooth, lerp, hex, mixc, css, rng, makeNoise, fbm } = U;
  const TAU = Math.PI * 2;
  const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
  const shade = (c, k) => c.map(v => clamp(v * k, 0, 255));
  const col = v => typeof v === 'string' ? hex(v) : v;

  // ---------------------------------------------------------------------
  //  Shape helpers
  // ---------------------------------------------------------------------
  // scale a station list: sx along x (about x=0), sw width, sd depth (top/bottom), sy centre height
  D3.scaleStations = function (st, sx, sw, sd, sy) {
    return st.map(r => [r[0] * sx, r[1] * (sy == null ? sd : sy), r[2] * sw, r[3] * sd, r[4] * sd, r[5]]);
  };

  // Morph the mallard's body/bill stations into another species' proportions.
  // o: { bodyW, bodyD, bodyDb, neckL, neckW, headS, headW, headTop, headUp, forehead, crown, crest, nape,
  //      billL, billW, billD, billTipW, rearL, rearD }
  // Returns { body, bill, k } where k holds key x positions (neck base, head start, head end, eye).
  const smooth01 = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  D3.morph = function (o) {
    const MB = [[-25.2, 1.15, 1.0, 0.24, 0.2, 2.6], [-23.9, 1.16, 1.9, 0.72, 0.6, 2.6], [-22.6, 1.15, 2.4, 1.12, 0.98, 2.6], [-21.0, 1.02, 3.0, 1.10, 1.45, 2.5], [-18.6, 0.75, 4.1, 2.25, 2.85, 2.3], [-15.2, 0.40, 5.4, 3.35, 4.40, 2.25], [-10.5, 0.20, 6.8, 4.20, 5.50, 2.3], [-4.5, 0.10, 7.6, 4.70, 6.55, 2.3], [1.0, 0.10, 7.8, 4.85, 7.10, 2.3], [6.0, 0.30, 7.35, 4.55, 7.05, 2.25], [10.0, 0.80, 6.0, 3.85, 5.85, 2.2], [13.0, 1.45, 4.1, 2.95, 4.0, 2.1], [15.4, 2.05, 2.85, 2.40, 2.55, 2.0], [16.8, 2.45, 2.40, 2.15, 2.25, 2.0], [18.3, 2.80, 2.12, 1.90, 1.90, 2.0], [19.7, 3.05, 1.98, 1.86, 1.80, 2.0], [21.0, 3.32, 2.02, 2.42, 2.02, 2.0], [22.4, 3.45, 2.16, 2.78, 2.18, 2.05], [23.8, 3.40, 2.08, 2.66, 2.06, 2.1], [25.0, 3.15, 1.84, 2.22, 1.78, 2.15], [26.0, 2.86, 1.56, 1.62, 1.46, 2.2], [26.75, 2.62, 1.42, 1.10, 1.10, 2.3]];
    const MBL = [[26.35, 2.62, 1.4, 1.281, 1.196, 2.6], [27.5, 2.38, 1.16, 0.889, 0.775, 2.7], [29.0, 2.16, 1.12, 0.593, 0.524, 2.8], [30.5, 2.02, 1.22, 0.403, 0.382, 2.9], [31.5, 1.98, 1.16, 0.35, 0.318, 2.9], [31.95, 1.98, 0.84, 0.297, 0.265, 2.6], [32.2, 1.98, 0.15, 0.106, 0.085, 2.2]];
    o = Object.assign({ bodyW: 1, bodyD: 1, bodyDb: null, neckL: 1, neckW: 1, headS: 1, headW: 1, headTop: 1, headUp: 0, forehead: 0, crown: 0, crest: 0, nape: 0, billL: 1, billW: 1, billD: 1, billTipW: 1, rearL: 1, rearD: 1, billUp: 0, wedge: 0 }, o);
    const NB = 13.0, HS = 19.7, dx = (HS - NB) * (o.neckL - 1), yc0 = 3.05;
    const body = [];
    for (const r of MB) {
      let [x, yc, w, t, b, n] = r;
      if (x <= NB) {
        w *= o.bodyW; t *= o.bodyD; b *= (o.bodyDb || o.bodyD);
        if (x < -15) { const k = Math.min(1, (-15 - x) / 10); x = -15 + (x + 15) * (1 + (o.rearL - 1) * k); t *= 1 + (o.rearD - 1) * k; b *= 1 + (o.rearD - 1) * k; }
        body.push([x, yc, w, t, b, n]);
      } else if (x <= HS) {
        const f = (x - NB) / (HS - NB), nw = 1 + (o.neckW - 1) * Math.min(1, f * 1.6);
        body.push([NB + (x - NB) * o.neckL, yc + o.headUp * f, w * nw, t * nw, b * nw, n]);
      } else {
        const X = HS + dx + (x - HS) * o.headS, f = (x - HS) / (26.75 - HS);
        let T = t * o.headS * o.headTop, Bm = b * o.headS;
        T += o.crown * Math.exp(-Math.pow((f - 0.45) / 0.22, 2)) + o.forehead * Math.exp(-Math.pow((f - 0.82) / 0.14, 2)) + o.crest * Math.exp(-Math.pow((f - 0.25) / 0.2, 2)) + o.nape * Math.exp(-Math.pow((f - 0.05) / 0.15, 2));
        body.push([X, yc0 + (yc - yc0) * o.headS + o.headUp, w * o.headS * o.headW, T, Bm, n]);
      }
    }
    if (o.mane) { // crest hanging back over the nape: lift the top of the upper neck
      for (const r of body) {
        const u = (r[0] - (HS + dx)) / (o.mane.len * o.headS); if (u <= -1 || u > 0.3) continue;
        const prof = o.mane.plateau ? smooth01((u + 1) / 0.3) : Math.pow(Math.max(0, 1 + Math.min(0, u)), 1.4);
        r[3] += o.mane.h * prof * (u > 0 ? 1 - u / 0.3 : 1);
      }
    }
    const headEnd = body[body.length - 1][0], billBase = headEnd - 0.4 * o.headS;
    const ycB = yc0 + (2.62 - yc0) * o.headS + o.headUp;
    const bill = o.billSt ? o.billSt.map(r => [billBase + r[0] * o.headS, ycB + r[1] * o.headS, r[2] * o.headS, r[3] * o.headS, r[4] * o.headS, r[5]]) : MBL.map((r, i) => {
      const f = i / (MBL.length - 1), tw = 1 + (o.billTipW - 1) * Math.pow(f, 1.2);
      return [billBase + (r[0] - 26.35) * o.billL * o.headS, yc0 + (r[1] - yc0) * o.headS + o.headUp + o.billUp * f, r[2] * o.billW * o.headS * tw, r[3] * o.billD * o.headS, r[4] * o.billD * o.headS, r[5]];
    });
    { // the face closes onto the bill base, so a small bill does not leave a ledge of feathers around it
      const hb = body[body.length - 1], h2 = body[body.length - 2], b0 = bill[0];
      hb[2] = Math.min(hb[2], b0[2] * 1.12); if (!o.wedge) hb[3] = Math.min(hb[3], b0[3] * 1.1);
      h2[2] = Math.min(h2[2], b0[2] * 1.5);
    }
    if (o.wedge) { // straight culmen-to-crown line (canvasback "ski-jump" profile)
      let ci = -1, cy = -1e9;
      body.forEach((r, i) => { if (r[0] >= HS + dx && r[1] + r[3] > cy) { cy = r[1] + r[3]; ci = i; } });
      const be = bill[bill.length - 3], x0 = body[ci][0], x1 = be[0], y1 = be[1] + be[3];
      const line = x => cy + (y1 - cy) * (x - x0) / (x1 - x0);
      for (let i = ci + 1; i < body.length; i++) { const r = body[i]; r[3] = Math.max(0.3, lerp(r[3], line(r[0]) - r[1], o.wedge)); }
      for (let i = 0; i < bill.length - 3; i++) { const r = bill[i]; r[3] = Math.max(0.1, lerp(r[3], line(r[0]) - r[1], o.wedge)); }
    }
    const k = { neckBase: NB, headStart: HS + dx, headEnd, billBase, eyeX: HS + dx + (24.05 - HS) * o.headS, ring: NB + (18.25 - NB) * o.neckL };
    return { body, bill, k };
  };

  // ---------------------------------------------------------------------
  //  Wing layout (same feather plan as the mallard, scaled per species)
  // ---------------------------------------------------------------------
  function makeLayout(wg) {
    const WS = wg.ws, CS = wg.cs, HAND = wg.hand;
    const LE0 = r => r < 13.5 ? 5.95 - 0.04 * r : 5.4 - 0.41 * (r - 13.5);
    const LE = r => CS * LE0(r / WS);
    function layout() {
      const P = [], S = [], T = [];
      const pTips = wg.pTips || [[20.4, -12.0], [23.1, -12.05], [25.9, -11.85], [28.6, -11.5], [31.3, -11.0], [34.0, -10.3], [36.5, -9.45], [38.6, -8.4], [40.1, -7.2], [40.95, -6.05]];
      for (let i = 0; i < 10; i++) {
        const t = i / 9, hk = 1 + (HAND - 1) * (0.5 + 0.5 * t);
        const rt = [lerp(12.9, 24.2, t), lerp(1.6, 0.25, t)], tp = [rt[0] + (pTips[i][0] - rt[0]) * hk, rt[1] + (pTips[i][1] - rt[1]) * 1.03];
        P.push({ id: 'P' + (i + 1), root: rt, tip: tp, wo: lerp(0.95, 0.55, t), wi: lerp(2.55, 2.0, t), curve: -0.022, tipK: lerp(0.07, 0.11, t) * (wg.tipRound || 1), point: lerp(0.0, 0.25, t) + (wg.point || 0) });
      }
      for (let i = 0; i < 12; i++) {
        const t = i / 11;
        S.push({ id: 'S' + (i + 1), root: [lerp(12.2, 2.5, t), lerp(1.55, 1.05, t)], tip: [lerp(17.7, 3.5, t), lerp(-12.15, -12.45, t)], wo: 0.85, wi: 1.25, curve: -0.01, tipK: 0.065 });
      }
      T.push({ id: 'T1', root: [2.1, 1.2], tip: [2.6, -12.2], wo: 0.95, wi: 1.3, curve: 0.02, tipK: 0.22 });
      T.push({ id: 'T2', root: [1.3, 1.35], tip: [1.5, -12.5], wo: 1.0, wi: 1.35, curve: 0.03, tipK: 0.22 });
      T.push({ id: 'T3', root: [0.4, 1.5], tip: [0.4, -12.0], wo: 0.95, wi: 1.3, curve: 0.04, tipK: 0.24 });
      const at = (f, t) => [lerp(f.root[0], f.tip[0], t), lerp(f.root[1], f.tip[1], t)];
      const gscT = wg.gscT || 0.52;
      const GSC = S.map((s, i) => ({ id: 'GSC' + (i + 1), root: [s.root[0] + 0.25, s.root[1] + 1.6], tip: at(s, gscT), wo: 0.8, wi: 1.0, tipK: 0.2 }));
      const GTC = T.map((s, i) => ({ id: 'GTC' + (i + 1), root: [s.root[0] + 0.2, s.root[1] + 1.8], tip: at(s, 0.36), wo: 0.95, wi: 1.2, tipK: 0.42 }));
      const GPC = P.map((p, i) => ({ id: 'GPC' + (i + 1), root: [p.root[0] - 0.3, p.root[1] + 1.2], tip: at(p, 0.31), wo: 0.6, wi: 0.95, tipK: 0.36, point: 0.15 }));
      function row(id, r0, r1, depth, len, sp, w, dirFn) {
        const out = [], n = Math.max(1, Math.round((r1 - r0) / sp));
        for (let k = 0; k <= n; k++) {
          const r = lerp(r0, r1, k / n), d = dirFn(r), dl = Math.hypot(d[0], d[1]), dx = d[0] / dl, dy = d[1] / dl;
          const tip = [r, LE0(r) - depth];
          out.push({ id: id + k, root: [tip[0] - dx * len, tip[1] - dy * len], tip, wo: w * 0.48, wi: w * 0.52, tipK: 0.5 });
        }
        return out;
      }
      const dir = r => r < 13.5 ? [0.1, -1] : [lerp(0.1, 0.42, Math.min(1, (r - 13.5) / 4)), -1];
      const MED = row('MC', 0.5, 13.6, 6.6, 3.6, 1.0, 1.6, dir);
      const LES = [row('LC1', 0.5, 17.0, 5.15, 2.9, 0.95, 1.35, dir), row('LC2', 0.5, 19.5, 3.85, 2.4, 0.85, 1.2, dir), row('LC3', 0.5, 22.0, 2.7, 2.1, 0.8, 1.05, dir)];
      const MAR = row('MAR', 0.5, 24.5, 1.45, 1.4, 0.62, 0.9, dir);
      const ALU = [
        { id: 'AL1', root: [13.4, 5.2], tip: [17.8, 3.35], wo: 0.3, wi: 0.6, tipK: 0.4, point: 0.4 },
        { id: 'AL2', root: [13.4, 5.0], tip: [16.9, 3.5], wo: 0.28, wi: 0.55, tipK: 0.4, point: 0.4 },
      ];
      const AX = [0, 1, 2, 3, 4].map(i => ({ id: 'AX' + i, root: [lerp(0.2, 2.2, i / 4), 2.4], tip: [lerp(0.4, 3.0, i / 4), lerp(-8.8, -7.6, i / 4)], wo: 0.6, wi: 0.7, tipK: 0.5, point: 0.3 }));
      const out = { P, S, T, GSC, GTC, GPC, MED, LES, MAR, ALU, AX };
      const sc = f => { f.root = [f.root[0] * WS, f.root[1] * CS]; f.tip = [f.tip[0] * WS, f.tip[1] * CS]; f.wo *= Math.sqrt(CS); f.wi *= Math.sqrt(CS); };
      for (const k in out) for (const f of out[k]) Array.isArray(f) ? f.forEach(sc) : sc(f);
      return out;
    }
    return { layout, LE };
  }

  // ---------------------------------------------------------------------
  //  Wing painter (upper / under), driven by colour + band specs
  // ---------------------------------------------------------------------
  function paintWing(M, pl, under) {
    const T = M.wingTex, TK = D3.TEXK || 1, TW = Math.round(T.w * TK), TH = Math.round(T.h * TK), Sf = new D3.Surface(TW, TH);
    const KU = TW / (T.r1 - T.r0), KV = TH / (T.x1 - T.x0);
    const toPx = q => [(q[0] - T.r0) * KU, (T.x1 - q[1]) * KV];
    const L = M.wingLayout(), c = pl.wing, H = col, R = rng(hashStr(M.id + pl.sex + (under ? 'u' : 'w')));
    const LE = M.LE;
    const jit = (cc, a) => { const k = 1 + (R() - 0.5) * a; return H(cc).map(v => v * k); };
    const DF = (f, st) => D3.drawFeather(Sf, f, st, toPx);
    const soft = a => ({ c: [0, 0, 0], w: 1.0, a });
    const barbs = (cc, a) => ({ c: cc, a, n: 30, len: 0.1, w: 1 });
    const leBand = cc => {
      const p = new Path2D(), pts = [], rMax = 40 * M.wg.ws;
      const wd = r => r < 22 ? 1.7 : 1.7 * Math.max(0.12, 1 - (r - 22) / 16);
      for (let r = -0.6; r <= rMax; r += 0.4) pts.push([r, LE(r) + 0.02]);
      for (let r = rMax; r >= -0.6; r -= 0.4) pts.push([r, LE(r) - wd(r) * M.wg.cs]);
      pts.forEach((q, i) => { const v = toPx(q); i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1]); }); p.closePath();
      Sf.fill(p, { c: cc, irid: 0, gloss: 0.2, trans: 0.05, h0: 0.55 });
    };
    const covBase = (cc, trans) => {
      const tips = [].concat(L.GTC, L.GSC, L.GPC).map(f => f.tip).sort((a, b) => a[0] - b[0]);
      const pts = [], rMax = 27 * M.wg.ws;
      for (let r = -0.6; r <= rMax; r += 0.4) pts.push([r, LE(r) - 0.05]);
      const back = tips.map(t => [t[0], t[1] + 1.4]); back.push([-0.6, back[0][1]]); back.sort((a, b) => b[0] - a[0]);
      const sm = back.map((q, i) => { const a = back[Math.max(0, i - 1)], d = back[Math.min(back.length - 1, i + 1)]; return [q[0], (a[1] + 2 * q[1] + d[1]) / 4]; });
      const all = pts.concat(sm.filter(q => q[0] <= rMax));
      const p = new Path2D(); all.forEach((q, i) => { const v = toPx(q); i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1]); }); p.closePath();
      Sf.fill(p, { c: cc, irid: 0, gloss: 0.2, trans, h0: 0.5 });
    };
    const bandsOf = (bs, tr) => (bs || []).map(b => Object.assign({ irid: 0, gloss: 0.2 }, b, { c: H(b.c), trans: b.trans == null ? tr : b.trans }));
    if (!under) {
      for (let i = 9; i >= 0; i--) {
        let base = jit(c.prim, 0.04);
        if (c.primPale && i < c.primPale.n) base = mixc(base, H(c.primPale.c), c.primPale.k == null ? 0.75 : c.primPale.k);
        DF(L.P[i], { base, ov: { c: c.primOVfn ? H(c.primOVfn(i)) : H(c.primOV || c.prim), a: 0.8 }, shaft: H(c.primShaft || '#8d877d'), shaftW: 1.3, trans: 0.72, gloss: 0.28, h: [0.3, 0.72], edge: soft(0.12), barbs: barbs([0, 0, 0], 0.07),
          bands: c.primTip ? [{ t0: 0.55, t1: 1.0, c: H(c.primTip), a: 0.8, grad: true }] : null });
      }
      const sec = c.sec;
      for (let i = 0; i < 12; i++) {
        const outer = sec.outer && i < sec.outer.n, sb = sec.fn ? Object.assign({}, sec, sec.fn(i)) : outer ? sec.outer : sec;
        DF(L.S[i], { base: H(sb.base), irid: sb.irid || 0, gloss: sb.irid ? 0.5 : 0.25, trans: 0.6, h: [0.32, 0.7],
          bands: [{ t0: 0.0, t1: 0.25, c: H(c.gsc.base), irid: 0, gloss: 0.2 }].concat(bandsOf(sb.bands, 0.6)), edge: soft(0.15), barbs: barbs([0, 0, 0], 0.06) });
      }
      for (let i = 0; i < 3; i++) DF(L.T[i], { base: jit(c.tert, 0.04), ov: { c: H(c.tertOV || c.tert), a: 0.85 }, shaft: mixc(H(c.tert), [255, 255, 255], 0.12), trans: 0.35, h: [0.3, 0.72],
        edge: c.tertEdge ? { c: H(c.tertEdge), w: 2.4, a: 0.8 } : soft(0.2), bands: c.tertBands ? bandsOf(c.tertBands, 0.35) : null });
      covBase(H(c.forewing ? c.forewing.c : c.cov), 0.15);
      for (let i = 9; i >= 0; i--) DF(L.GPC[i], { base: jit(c.pcov, 0.04), ov: { c: mixc(H(c.pcov), [0, 0, 0], 0.08) }, trans: 0.25, h: [0.36, 0.7], edge: soft(0.15) });
      for (let i = 0; i < 3; i++) DF(L.GTC[i], { base: jit(c.gtc || c.tert, 0.04), trans: 0.2, h: [0.36, 0.7], edge: c.tertEdge ? { c: H(c.tertEdge), w: 2, a: 0.7 } : soft(0.15) });
      for (let i = 0; i < 12; i++) { const gs = c.gsc.fn ? Object.assign({}, c.gsc, c.gsc.fn(i)) : c.gsc;
        DF(L.GSC[i], { base: jit(gs.base, 0.04), trans: 0.2, h: [0.36, 0.72], bands: bandsOf(gs.bands, 0.2), edge: gs.edge ? { c: H(gs.edge), w: 1.6, a: 0.5 } : soft(0.1), irid: gs.irid || 0, gloss: gs.irid ? 0.45 : null }); }
      const fw = c.forewing;
      const covSt = (cc, k, edgeC, edgeA, edgeW) => ({ base: jit(cc, 0.035).map(v => v * k), trans: 0.15, h: [0.4, 0.68], edge: { c: H(edgeC), w: edgeW || 1.2, a: edgeA }, irid: c.covIrid || 0, gloss: c.covIrid ? 0.4 : c.covGloss != null ? c.covGloss : null });
      const cC = fw ? fw.c : c.cov, eC = fw ? (fw.edge || fw.c) : (c.covEdge || c.cov), eA = fw ? (fw.edgeA == null ? 0.1 : fw.edgeA) : (c.covEdgeA == null ? 0.12 : c.covEdgeA), eW = c.covEdgeW || (c.covEdgeA > 0.3 ? 2.0 : 1.2);
      leBand(H(fw ? (fw.marg || fw.c) : c.marg));
      // fw.med colours the median coverts; fw.medR (wing-radius units, mallard scale) limits it to the inner wing and
      // carries it into the first lesser-covert row (gadwall's chestnut patch)
      const inMed = f => fw && fw.med && (fw.medR == null || f.tip[0] < fw.medR * M.wg.ws);
      for (const f of L.MED) DF(f, covSt(inMed(f) ? fw.med : cC, 1.0, eC, eA, eW));
      L.LES.forEach((r, ri) => { for (const f of r) DF(f, covSt(ri <= (fw && fw.medRows || 0) && fw && fw.medR != null && inMed(f) ? fw.med : cC, 0.985, eC, eA, eW)); });
      for (const f of L.MAR) DF(f, Object.assign(covSt(fw ? (fw.marg || fw.c) : c.marg, 1, eC, eA, eW), { trans: 0.06 }));
      for (let i = L.ALU.length - 1; i >= 0; i--) DF(L.ALU[i], { base: jit(c.alula || c.prim, 0.04), trans: 0.2, h: [0.36, 0.68], edge: soft(0.15) });
    } else {
      const u = c.u;
      for (let i = 2; i >= 0; i--) DF(L.T[i], { base: jit(u.tert, 0.02), trans: 0.45, h: [0.35, 0.7], edge: soft(0.08) });
      for (let i = 11; i >= 0; i--) DF(L.S[i], { base: jit(u.sec, 0.02), shaft: H('#f4f3ef'), trans: 0.72, h: [0.32, 0.7], bands: u.secTip ? [{ t0: 0.91, t1: 1.01, c: H(u.secTip) }] : null, edge: soft(0.06), barbs: barbs([255, 255, 255], 0.12) });
      for (let i = 0; i < 10; i++) DF(L.P[i], { base: jit(u.prim, 0.02), shaft: H('#ecebe6'), shaftW: 1.3, trans: 0.78, h: [0.3, 0.72],
        bands: [{ t0: 0.35, t1: 1.0, c: H(u.primTip), a: 0.85, grad: true }], edge: soft(0.07), barbs: barbs([255, 255, 255], 0.1) });
      covBase(H(u.cov), 0.25);
      for (let i = 0; i < 10; i++) DF(L.GPC[i], { base: jit(u.gpc, 0.02), trans: 0.35, h: [0.36, 0.7], edge: soft(0.07) });
      for (let i = 11; i >= 0; i--) DF(L.GSC[i], { base: jit(u.gcov, 0.015), trans: 0.35, h: [0.36, 0.7], edge: soft(0.05) });
      for (let i = 2; i >= 0; i--) DF(L.GTC[i], { base: jit(u.gcov, 0.015), trans: 0.3, h: [0.36, 0.7] });
      leBand(mixc(H(u.marg), H(u.cov), 0.45));
      for (const f of L.MED) DF(f, { base: jit(u.cov, 0.02), trans: 0.3, h: [0.4, 0.68], edge: soft(0.04) });
      for (const r of L.LES) for (const f of r) DF(f, { base: f.tip[0] > 15 ? jit(u.gcov, 0.02) : jit(u.cov, 0.02), trans: 0.25, h: [0.4, 0.68], edge: soft(0.04) });
      for (const f of L.MAR) DF(f, { base: mixc(H(u.marg), H(u.cov), 0.4 + R() * 0.25), trans: 0.05, h: [0.45, 0.6], edge: { c: H('#e8e5de'), w: 1.2, a: 0.15 } });
      for (const f of L.ALU) DF(f, { base: jit(u.marg, 0.05), trans: 0.15, h: [0.35, 0.68] });
      for (const f of L.AX) DF(f, { base: jit(u.ax, 0.015), trans: 0.35, h: [0.38, 0.7], edge: soft(0.05) });
    }
    return Sf.finish(false);
  }

  // ---------------------------------------------------------------------
  //  Body painter
  // ---------------------------------------------------------------------
  function boxBlur(px, w, h, rad) {
    const tmp = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let k = -rad; k <= rad; k++) { const xx = Math.min(w - 1, Math.max(0, x + k)), j = (y * w + xx) * 4; r += px[j]; g += px[j + 1]; b += px[j + 2]; n++; }
      const o = (y * w + x) * 3; tmp[o] = r / n; tmp[o + 1] = g / n; tmp[o + 2] = b / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let k = -rad; k <= rad; k++) { const yy = (y + k + h) % h, j = (yy * w + x) * 3; r += tmp[j]; g += tmp[j + 1]; b += tmp[j + 2]; n++; }
      const o = (y * w + x) * 4; px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n;
    }
  }
  function eyeSpot(M, P) {
    const xe = M.eyeX, p = [0, 0, 0];
    let best = 1, bd = 1e9;
    for (let d = 0.4; d < 1.8; d += 0.005) {
      D3.secPoint(P, xe, d, p);
      const target = P.yc(xe) + (M.eyeH || 0.45) * P.t(xe);
      if (Math.abs(p[1] - target) < bd) { bd = Math.abs(p[1] - target); best = d; }
    }
    return { x: xe, d: best, ar: D3.arcRate(P, xe, best) };
  }
  function makeStyle(rs, base, R) {
    const s = 0.85 + R() * 0.3, r = R(), q = R();
    const L = rs.L * s, W = rs.W * s, b = shade(base, 1 + (r - 0.5) * 0.12 * (rs.var == null ? 1 : rs.var));
    const dk = rs.dk ? mixc(col(rs.dk), col(rs.dk2 || rs.dk), R()) : null;
    const h = [0.38, 0.68];
    switch (rs.preset) {
      case 'scaled': return { L, W, base: b, edge: { c: col(rs.fr), w: rs.frW || 1.8, a: rs.frA == null ? 0.5 : rs.frA }, h };
      case 'mottled': return { L, W, base: b, h, edge: rs.fr ? { c: col(rs.fr), w: 2, a: rs.frA == null ? 0.45 : rs.frA } : null,
        mark: { t0: 0.15, t1: 0.9, w: (rs.markW || 0.6) + r * 0.08, c: dk, a: rs.markA || 0.85, soft: 0.3, pale: rs.pale ? col(rs.pale) : null, loop: q < (rs.loop == null ? 0.5 : rs.loop) } };
      case 'spotted': return { L, W, base: b, h, edge: rs.fr ? { c: col(rs.fr), w: 1.4, a: rs.frA || 0.3 } : null,
        mark: q < (rs.spotP == null ? 1 : rs.spotP) ? { t0: rs.t0 || 0.5, t1: rs.t1 || 0.92, w: (rs.markW || 0.32) + r * 0.1, c: dk, a: rs.markA || 0.85, soft: 0.35 } : null };
      case 'streak': return { L, W, base: b, h, mark: { type: 'streak', t0: 0.15, t1: 0.95, w: rs.markW || 0.2, c: dk, a: rs.markA || 0.6 } };
      case 'chev': return { L, W, base: b, h, edge: rs.fr ? { c: col(rs.fr), w: 1.6, a: rs.frA || 0.35 } : null, mark: { type: 'chev', t0: 0.25, t1: 0.95, w: rs.markW || 0.7, c: dk, a: rs.markA || 0.85, soft: 0.25 } };
      default: return { L, W, base: b, h, edge: { c: shade(base, rs.edgeK || 1.12), w: 1.2, a: rs.edgeA == null ? 0.18 : rs.edgeA } };
    }
  }

  function paintBody(M, pl) {
    const P = D3.profile(M.body), W = Math.round(1024 * (D3.TEXK || 1)), Hh = Math.round(512 * (D3.TEXK || 1)), Sf = new D3.Surface(W, Hh);
    const x0 = P.x0, x1 = P.x1, KU = W / (x1 - x0), seed = hashStr(M.id + pl.sex + 'b');
    const nz = makeNoise(seed), nz2 = makeNoise(seed + 7), R = rng(seed + 13), eye = eyeSpot(M, P), B = pl.body;
    let WV = null;
    const c = { C: hex, smooth, mixc, lerp, clamp, fbm, nz, nz2, eye, P, TAU, M,
      wob: (x, th, a) => ((WV != null ? WV : fbm(nz2, x * 0.55, th * 2.2, 3)) - 0.5) * a };
    const regs = B.regions || {};
    const RN = Object.keys(regs).concat(['head', 'none']), RI = {}; RN.forEach((n, i) => RI[n] = i);
    const TT = [performance.now()];
    // pass 1
    const img = Sf.a.createImageData(W, Hh), D = img.data, mimg = Sf.m.createImageData(W, Hh), MD = mimg.data;
    const WVc = new Float32Array(W * Hh), REG = new Uint8Array(W * Hh);
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      for (let px = 0; px < W; px++) {
        const x = x0 + (px + 0.5) / KU, j = py * W + px;
        WV = fbm(nz2, x * 0.55, th * 2.2, 3); WVc[j] = WV;
        const z = B.zone(x, d, th, c), i = j * 4; REG[j] = RI[z[3]] == null ? RI.none : RI[z[3]];
        D[i] = z[0][0]; D[i + 1] = z[0][1]; D[i + 2] = z[0][2]; D[i + 3] = 255;
        MD[i] = clamp(z[1] || 0, 0, 1) * 255; MD[i + 1] = clamp(z[2] == null ? 0.16 : z[2], 0, 1) * 255; MD[i + 2] = 0; MD[i + 3] = 255;
      }
    }
    Sf.a.putImageData(img, 0, 0); Sf.m.putImageData(mimg, 0, 0);
    WV = null;
    TT.push(performance.now());
    // pass 2: feathers, rear first
    function style(x, d, th) {
      const z = B.zone(x, d, th, c), rs = regs[z[3]];
      if (!rs || rs.none) return null;
      if (rs.skipIf && rs.skipIf(z)) return null;
      return makeStyle(rs, rs.pure ? col(rs.pure) : z[0], R);
    }
    function bodyFeather(geo, st, toPx) {
      const mk = st.mark;
      D3.drawFeather(Sf, geo, { base: st.base, edge: st.edge, h: st.h, gloss: null }, toPx);
      if (!mk) return;
      const fo = D3.featherOutline(geo), clip = D3.pathOf(fo.pts, toPx);
      Sf.a.save(); Sf.a.clip(clip);
      const A = fo.P(mk.t0), Bp = fo.P(mk.t1), jx = (R() - 0.5) * 0.12;
      const shp = (w, a, t0f, t1f) => {
        const g = { root: [lerp(A[0], Bp[0], t0f) + jx, lerp(A[1], Bp[1], t0f)], tip: [lerp(A[0], Bp[0], t1f), lerp(A[1], Bp[1], t1f)], wo: geo.wo * w * (0.9 + R() * 0.2), wi: geo.wi * w * (0.9 + R() * 0.2), tipK: 0.5 };
        Sf.a.fillStyle = css(mk.c, 1, a); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      };
      if (mk.soft) shp(mk.w * 1.22, mk.a * mk.soft, -0.05, 1.04);
      shp(mk.w, mk.a, 0, 1);
      if (mk.type === 'chev') {
        const g = { root: [lerp(A[0], Bp[0], -0.3), lerp(A[1], Bp[1], -0.3)], tip: [lerp(A[0], Bp[0], 0.78), lerp(A[1], Bp[1], 0.78)], wo: geo.wo * mk.w * 1.15, wi: geo.wi * mk.w * 1.15, tipK: 0.5 };
        Sf.a.fillStyle = css(st.base, 1, 0.92); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      }
      if (mk.pale) {
        const g = { root: [lerp(A[0], Bp[0], 0.05), lerp(A[1], Bp[1], 0.05)], tip: [lerp(A[0], Bp[0], mk.loop ? 0.72 : 0.6), lerp(A[1], Bp[1], mk.loop ? 0.72 : 0.6)], wo: geo.wo * mk.w * (mk.loop ? 0.5 : 0.25), wi: geo.wi * mk.w * (mk.loop ? 0.5 : 0.25), tipK: 0.55 };
        Sf.a.fillStyle = css(mk.pale, 1, 0.55); Sf.a.fill(D3.pathOf(D3.featherOutline(g, 10).pts, toPx));
      }
      Sf.a.restore();
    }
    const xEnd = B.featherEnd == null ? 17.6 : B.featherEnd, jitter = B.jitter == null ? 0.3 : B.jitter;
    let x = x0 + 0.4, row = 0;
    while (x < xEnd) {
      const probe = style(x, Math.PI * 0.6, Math.PI * 0.6) || { L: 0.9, W: 0.9 };
      const Lr = probe.L;
      let th = (row % 2) * 0.5 * (probe.W * 0.78) / D3.arcRate(P, x, 1.0) + R() * 0.05;
      while (th < TAU) {
        const d = th > Math.PI ? TAU - th : th, ar = D3.arcRate(P, x, th);
        const xc = x + (R() - 0.5) * Lr * jitter;
        const f = style(xc, d, th);
        if (f) {
          const tilt = (R() - 0.5) * jitter + (d > 0.4 && d < 2.6 ? (th < Math.PI ? 0.14 : -0.14) : 0);
          const geo = { root: [xc + f.L * 0.55, -tilt * f.L * 0.5], tip: [xc - f.L * 0.45, tilt * f.L * 0.45], wo: f.W * 0.5, wi: f.W * 0.5, tipK: 0.5 };
          for (const off of [0, -TAU, TAU]) {
            const tth = th + off; if (tth < -0.7 || tth > TAU + 0.7) continue;
            bodyFeather(geo, f, q => [(q[0] - x0) * KU, ((tth + q[1] / ar) / TAU) * Hh]);
          }
        }
        th += (f ? f.W : probe.W) * 0.72 / ar * (0.85 + R() * 0.3);
      }
      x += Lr * 0.4 * (0.9 + R() * 0.2); row++;
    }
    TT.push(performance.now());
    // pass 3: soften, then per-texel detail
    const img2 = Sf.a.getImageData(0, 0, W, Hh), E = img2.data;
    boxBlur(E, W, Hh, 1);
    const mimg2 = Sf.m.getImageData(0, 0, W, Hh), ME = mimg2.data;
    const eyeC = hex(pl.eye || '#2a1a10'), eyeR = M.eyeR || 0.4;
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      const ay = Math.cos(th) * 6.5, az = Math.sin(th) * 6.5;
      for (let px = 0; px < W; px++) {
        const x = x0 + (px + 0.5) / KU, i = (py * W + px) * 4, j = py * W + px;
        WV = WVc[j];
        let r = E[i], g = E[i + 1], b = E[i + 2];
        const reg = RN[REG[j]], rs = regs[reg];
        if (rs && rs.vermic) {
          const warp = fbm(nz, x * 1.6, (ay + az) * 0.55, 3) * 2.4 + fbm(nz2, x * 4, (ay - az) * 1.6, 2) * 0.5;
          const w = Math.cos((x * (rs.vermicF || 4.4) + warp) * TAU);
          const brk = smooth(0.25, 0.55, nz(x * 5, (ay + az) * 2.2));
          const line = smooth(0.45, 0.95, w) * rs.vermic * brk;
          r *= 1 - line; g *= 1 - line; b *= 1 - line * 0.95;
        }
        if (rs && rs.streak) { // fine streaks (hen heads and necks)
          const arc = th * 2.4, ln = Math.sin((arc * 3.4 + fbm(nz, x * 0.7, th * 2.5, 2) * 1.4 + x * 0.08) * TAU);
          const brk = smooth(0.35, 0.6, nz(x * 2.2, th * 14)), dark = smooth(0.55, 0.95, ln) * brk * rs.streak;
          r *= 1 - dark; g *= 1 - dark; b *= 1 - dark * 1.05;
        }
        if (B.head) {
          const hh = B.head(x, d, th, c);
          if (hh) {
            const a = hh.a == null ? 1 : hh.a, cc = hh.c;
            if (a > 0.001) {
              const n = hh.tex ? (0.85 + 0.3 * fbm(nz, x * 7, th * 26, 2)) : 1;
              r = lerp(r, cc[0] * n, a); g = lerp(g, cc[1] * n, a); b = lerp(b, cc[2] * n, a);
              if (hh.irid != null) ME[i] = lerp(ME[i], hh.irid * 255, a);
              if (hh.gloss != null) ME[i + 1] = lerp(ME[i + 1], hh.gloss * 255, a);
            }
          }
        }
        // eye: iris colour with dark pupil
        const ed = Math.hypot(x - eye.x, (d - eye.d) * eye.ar);
        if (ed < eyeR * 1.5) {
          const k = smooth(eyeR * 1.5, eyeR * 0.85, ed);
          const ec = ed < eyeR * 0.5 ? [12, 10, 8] : eyeC;
          r = lerp(r, ec[0], k); g = lerp(g, ec[1], k); b = lerp(b, ec[2], k);
          if (ed < eyeR) { ME[i] = 0; ME[i + 1] = 245; }
        }
        const v = 0.95 + 0.1 * nz(x * 0.6, th * 3);
        E[i] = clamp(r * v, 0, 255); E[i + 1] = clamp(g * v, 0, 255); E[i + 2] = clamp(b * v, 0, 255);
      }
    }
    WV = null;
    Sf.a.putImageData(img2, 0, 0); Sf.m.putImageData(mimg2, 0, 0);
    TT.push(performance.now()); const FIN = Sf.finish(true); TT.push(performance.now());
    if (D3.PROFILE) console.log("body passes " + TT.slice(1).map((t, i) => (t - TT[i]).toFixed(0)).join(" "));
    return FIN;
  }

  // ---------------------------------------------------------------------
  //  Tail
  // ---------------------------------------------------------------------
  function paintTail(M, pl) {
    const W = Math.round(512 * (D3.TEXK || 1)), Hh = Math.round(512 * (D3.TEXK || 1)), Sf = new D3.Surface(W, Hh), c = pl.tail, R = rng(hashStr(M.id + pl.sex + 't')), H = col;
    const toPx = q => [q[0] * W, q[1] * Hh];
    const n = 18, shape = c.shape || 'round';
    const lenOf = (off, i) => {
      if (shape === 'pin') return off < 0.12 ? 0.99 : (c.pinBase || 0.5) - 0.12 * Math.pow(off, 1.5);
      if (shape === 'pointed') return 0.99 - 0.4 * Math.pow(off, 1.1);
      if (shape === 'wedge') return 0.99 - 0.28 * off;
      if (shape === 'square') return 0.97 - 0.06 * off * off;
      return 0.985 - 0.16 * Math.pow(off, 1.7);
    };
    const base = new Path2D(); base.rect(0.02 * W, 0, 0.96 * W, (shape === 'pin' ? 0.32 : 0.6) * Hh);
    Sf.fill(base, { c: H(c.inner), trans: 0.45, h0: 0.45 });
    const order = []; for (let k = 0; k < n / 2; k++) order.push(k, n - 1 - k);
    for (const i of order) {
      const u = (i + 0.5) / n, off = Math.abs(u - 0.5) * 2;
      const len = lenOf(off, i);
      const pinF = shape === 'pin' && off < 0.12;
      const f = { root: [u, -0.05], tip: [u + (u - 0.5) * 0.03 * (pinF ? 0 : 1), len], wo: pinF ? 0.035 : 0.05, wi: pinF ? 0.04 : 0.06, tipK: pinF || shape === 'pointed' ? 0.3 : 0.09, point: pinF ? 0.8 : shape === 'pointed' ? 0.5 : 0 };
      const centre = off < (c.centreW || 0.12), inner = off < 0.45;
      const cc = centre ? c.centre : inner ? c.inner : c.outer;
      const st = { base: H(cc).map(v => v * (0.95 + R() * 0.1)), trans: 0.5, h: [0.4, 0.66], ov: { c: mixc(H(cc), H(c.outer), 0.5), a: 0.3 },
        edge: { c: mixc(H(cc), [0, 0, 0], 0.2), w: 1.2, a: 0.1 }, barbs: { c: [0, 0, 0], a: 0.025, n: 22, len: 0.08, w: 1 } };
      if (c.mark) st.mark = centre ? { t0: 0.2, t1: 0.9, w: 0.55, c: H(c.mark), a: 0.8 } : { t0: 0.45, t1: 0.88, w: 0.4, c: H(c.mark), a: inner ? 0.6 : 0.25 };
      if (c.edgeC) st.edge = { c: H(c.edgeC), w: 3, a: 0.6 };
      D3.drawFeather(Sf, f, st, toPx);
    }
    const nc = 11, cl = c.covertLen || (shape === 'pin' ? 0.26 : 0.46);
    for (let k = 0; k < nc; k++) {
      const u = (k + 0.5) / nc, off = Math.abs(u - 0.5) * 2, len = cl - 0.12 * off * off + (R() - 0.5) * 0.04;
      const f = { root: [u, -0.1], tip: [u + (u - 0.5) * 0.02, len], wo: 0.07, wi: 0.075, tipK: 0.35 };
      const st = { base: H(c.covert).map(v => v * (0.92 + R() * 0.16)), trans: 0.1, gloss: c.covertGloss || 0.2, h: [0.45, 0.75], edge: { c: H(c.covertEdge || c.covert), w: 2.2, a: 0.5 } };
      if (c.covertMark) st.mark = { t0: 0.3, t1: 0.9, w: 0.5, c: H(c.covertMark), a: 0.7 };
      D3.drawFeather(Sf, f, st, toPx);
    }
    return Sf.finish(false);
  }

  // ---------------------------------------------------------------------
  //  Bill (u along the bill 0..1 base->tip, v = theta)
  // ---------------------------------------------------------------------
  function paintBill(M, pl) {
    const W = Math.round(256 * Math.max(0.5, D3.TEXK || 1)), Hh = Math.round(128 * Math.max(0.5, D3.TEXK || 1)), Sf = new D3.Surface(W, Hh), c = pl.bill, B = D3.profile(M.bill);
    const img = Sf.a.createImageData(W, Hh), D = img.data, mi = Sf.m.createImageData(W, Hh), MD = mi.data;
    const nz = makeNoise(hashStr(M.id + pl.sex + 'bill'));
    for (let py = 0; py < Hh; py++) {
      const th = (py + 0.5) / Hh * TAU, d = th > Math.PI ? TAU - th : th;
      for (let px = 0; px < W; px++) {
        const u = (px + 0.5) / W, i = (py * W + px) * 4;
        let cc = mixc(hex(c.base), hex(c.tip || c.base), smooth(0.0, 0.85, u));
        if (c.lower) cc = mixc(cc, hex(c.lower), smooth(1.55, 1.75, d));
        else cc = mixc(cc, mixc(cc, [70, 60, 30], 0.3), smooth(1.55, 1.75, d));
        const gape = Math.exp(-Math.pow((d - 1.62) / 0.05, 2)) * smooth(0.95, 0.8, u);
        cc = mixc(cc, hex(c.gape || '#3a3a30'), gape * 0.8);
        if (c.sides) { // coloured edges, dark culmen (gadwall / shoveler hen)
          const n = nz(u * 9, d * 6);
          const sd = c.sidesD || [0.95, 1.25];
          cc = mixc(cc, hex(c.sides), smooth(sd[0] + n * 0.25, sd[1] + n * 0.25, d) * smooth(0.0, 0.1, u));
          if (c.spots && d < sd[1] + 0.1 && nz(u * 46, d * 18) > 0.74) cc = mixc(cc, hex(c.spots), 0.7);
        }
        if (c.saddle) {
          const n = nz(u * 13, d * 6);
          const sad = smooth(0.11, 0.24, u) * (1 - smooth(0.76, 0.86, u)) * (1 - smooth(1.05 + n * 0.45, 1.25 + n * 0.45, d));
          cc = mixc(cc, hex(c.saddle), sad * 0.95);
          if (nz(u * 50, d * 20) > 0.72 && d < 1.5) cc = mixc(cc, hex(c.saddle), 0.6);
        }
        if (c.stripe) cc = mixc(cc, hex(c.stripe), (1 - smooth(0.35, 0.55, d)) * smooth(0.05, 0.15, u)); // culmen stripe (pintail)
        if (c.ring) cc = mixc(cc, hex(c.ring), Math.exp(-Math.pow((u - (c.ringU || 0.72)) / 0.035, 2)) * 0.95);
        if (c.tipBlack) cc = mixc(cc, hex(c.tipBlack), smooth((c.ringU || 0.72) + 0.04, (c.ringU || 0.72) + 0.08, u));
        if (c.baseC) cc = mixc(cc, hex(c.baseC), 1 - smooth(0.12, 0.2, u));  // wood duck red base
        if (c.baseRing) cc = mixc(cc, hex(c.baseRing), Math.exp(-Math.pow((u - 0.04) / 0.035, 2)));
        if (c.fn) cc = c.fn(u, d, cc, { smooth, mixc, hex, nz });
        const nail = smooth(0.84, 0.9, u) * (1 - smooth(0.8, 1.15, d));
        cc = mixc(cc, hex(c.nail || '#2a2a24'), nail);
        const nd = Math.hypot((u - 0.29) / 0.07, (d - 0.62) / 0.16);
        cc = mixc(cc, [30, 25, 18], smooth(1.0, 0.7, nd));
        D[i] = cc[0]; D[i + 1] = cc[1]; D[i + 2] = cc[2]; D[i + 3] = 255;
        MD[i] = 0; MD[i + 1] = (c.gloss != null ? c.gloss * 255 : 110) + nail * 60; MD[i + 2] = 0; MD[i + 3] = 128;
      }
    }
    Sf.a.putImageData(img, 0, 0); Sf.m.putImageData(mi, 0, 0);
    const out = Sf.finish(true);
    for (let i = 0; i < W * Hh; i++) out.mat[i * 4 + 3] = 128;
    return out;
  }

  function solid(cc, gloss) {
    const W = 8, out = { w: W, h: W, alb: new Uint8Array(W * W * 4), mat: new Uint8Array(W * W * 4) }, h = hex(cc);
    for (let i = 0; i < W * W; i++) { out.alb.set([h[0], h[1], h[2], 255], i * 4); out.mat.set([0, gloss * 255, 40, 128], i * 4); }
    return out;
  }

  // ---------------------------------------------------------------------
  //  Shared hen-face helper: crown, brow, eye line, cheek, throat
  // ---------------------------------------------------------------------
  D3.henFace = function (x, d, c, o) {
    const de = c.eye.d, xs = x - c.eye.x;
    const crown = 1 - smooth(de - (o.crownD || 0.5), de - (o.crownD || 0.5) + 0.16, d);
    const brow = smooth(de - 0.48, de - 0.34, d) * (1 - smooth(de - 0.15, de - 0.08, d)) * smooth(-3.5, -1.5, xs);
    const lineD = de + 0.02 + xs * 0.012;
    const st = o.stripe ? (1 - smooth(o.stripeW || 0.045, (o.stripeW || 0.045) + 0.065, Math.abs(d - lineD))) * smooth(-3.0, -1.2, xs) : 0;
    const thr = smooth(o.throatD || 2.05, (o.throatD || 2.05) + 0.4, d);
    let h = mixc(hex(o.cheek), hex(o.crown), crown);
    if (o.brow) h = mixc(h, hex(o.brow), brow * 0.75);
    if (o.stripe) h = mixc(h, hex(o.stripe), st * 0.92);
    h = mixc(h, hex(o.throat), thr);
    return h;
  };

  // ---------------------------------------------------------------------
  //  Generic hen / plain-bodied plumage: dorsal, flank, breast, belly, rump, undertail, neck, face.
  // ---------------------------------------------------------------------
  D3.henBody = function (k, o) {
    o = Object.assign({ dorsD: 0.85, bellyD: 2.25, bb: 7.2, preset: 'mottled', underD: 1.4, underX: -14.5 }, o);
    const zone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(o.dorsD + wob(x, th, 0.25), o.dorsD + 0.4, d);
      let col = mixc(C(o.flank), C(o.back), dors * 0.9), reg = dors > 0.5 ? 'back' : 'flank';
      if (o.breast) { const bm = smooth(o.bb - 0.8 + wob(x, th, 1.6), o.bb + 0.8, x) * (1 - dors * 0.6); col = mixc(col, C(o.breast), bm); if (bm > 0.5 && reg === 'flank') reg = 'breast'; }
      if (o.belly) { const bel = smooth(o.bellyD + wob(x, th, 0.25), o.bellyD + 0.45, d) * smooth(-16.5, -14, x) * (1 - smooth(o.bellyX || 9, (o.bellyX || 9) + 2.5, x)); col = mixc(col, C(o.belly), bel); if (bel > 0.5) reg = 'belly'; }
      if (o.rump) { const rm = (1 - smooth(-12.5 + wob(x, th, 1), -10.5, x)) * dors; col = mixc(col, C(o.rump), rm); if (rm > 0.5) reg = 'rump'; }
      if (o.under) { const und = (1 - smooth(o.underX - 1 + wob(x, th, 0.8), o.underX + 1, x)) * smooth(o.underD, o.underD + 0.3, d); col = mixc(col, C(o.under), und); if (und > 0.5) reg = 'under'; }
      const nx = o.neckX == null ? k.neckBase - 0.5 : o.neckX, nk = smooth(nx + wob(x, th, 0.8), nx + 3, x);
      if (nk > 0) { col = mixc(col, C(o.neck || o.face.cheek), nk * (o.neckK == null ? 0.85 : o.neckK)); if (nk > 0.5) reg = 'neck'; }
      const headZ = smooth(k.headStart - 2.0, k.headStart - 0.4, x);
      if (headZ > 0) { const f = D3.henFace(x, d, c, o.face); col = mixc(col, f, headZ); if (headZ > 0.5) reg = 'head'; }
      if (o.extra) { const r = o.extra(x, d, th, c, col, reg); if (r) { col = r[0]; reg = r[1]; } }
      return [col, 0, o.gloss || 0.16, reg];
    };
    const P = o.preset, dk = o.dk, pale = o.pale, fr = o.fr;
    const regions = Object.assign({
      flank: { L: 1.9, W: 2.0, preset: P, dk, dk2: o.dk2, pale, fr, frA: o.frA, markW: o.markW || 0.6, markA: o.markA },
      back: { L: 1.6, W: 1.7, preset: P, dk: o.dkBack || dk, pale, fr, frA: o.frA, markW: (o.markW || 0.6) + 0.08, markA: o.markA },
      breast: { L: 1.2, W: 1.3, preset: P, dk, pale, fr, frA: o.frA, markW: (o.markW || 0.6) - 0.1, markA: o.markA },
      belly: { L: 1.1, W: 1.2, preset: 'plain', edgeA: 0.05 },
      rump: { L: 1.4, W: 1.5, preset: P, dk: o.dkBack || dk, fr, frA: o.frA, markW: 0.5 },
      under: { L: 1.0, W: 1.0, preset: 'streak', dk: o.dkUnder || dk, markW: 0.18, markA: 0.5 },
      neck: { L: 0.8, W: 0.85, preset: 'streak', dk: o.dkNeck || dk, markA: 0.45, streak: o.neckStreak == null ? 0.28 : o.neckStreak },
      head: { none: true, streak: o.headStreak == null ? 0.38 : o.headStreak },
    }, o.regions || {});
    return { zone, regions, featherEnd: k.headStart - 1.2, head: o.head };
  };

  // Sharp face marks for head(): eye ring / teardrop, loral spot, generic ellipses. Over-composited.
  D3.faceMarks = function (x, d, c, o) {
    const { smooth } = c, e = c.eye, layers = [];
    if (o.eyeRing) {
      const r = o.eyeRing, xs = x - e.x, back = xs < 0 ? (r.tear || 1) : 1;
      let ed = Math.hypot(xs / back, (d - e.d) * e.ar);
      if (r.tear && xs < 0) { const L = r.r * r.tear, q = Math.min(1, -xs / L); ed = Math.abs((d - e.d) * e.ar) / Math.max(0.01, 1 - Math.pow(q, 1.3)) ; ed = Math.max(ed, -xs / L * r.r); }
      let w = r.fill ? smooth(r.r + 0.1, r.r - 0.04, ed) : smooth(r.r - r.w - 0.06, r.r - r.w + 0.04, ed) * smooth(r.r + 0.08, r.r - 0.02, ed);
      if (r.broken) { const ang = Math.atan2((d - e.d) * e.ar, xs); w *= 0.25 + 0.75 * Math.pow(Math.abs(Math.sin(ang)), 0.6); }
      layers.push([r.c, w * (r.a == null ? 1 : r.a)]);
    }
    if (o.loral) {
      const l = o.loral, xb = o.billBase, n = c.wob(x, d, 0.25);
      const w = smooth(xb - l.w - (l.soft || 0.15), xb - l.w + (l.soft || 0.15), x + n) * smooth(l.dLo - (l.softD || 0.12), l.dLo + (l.softD || 0.12), d) * (1 - smooth(l.dHi - (l.softD || 0.12), l.dHi + (l.softD || 0.12), d));
      layers.push([l.c, w * (l.a == null ? 1 : l.a)]);
    }
    for (const el of (o.ells || [])) { // {c, x, d, rx, rd, a, soft}
      const q = Math.pow((x - el.x) / el.rx, 2) + Math.pow((d - el.d) / el.rd, 2);
      layers.push([el.c, smooth(1 + (el.soft || 0.3), 1 - (el.soft || 0.3) * 0.5, q) * (el.a == null ? 1 : el.a)]);
    }
    let a = 0; const cc = [0, 0, 0];
    for (const [col0, w] of layers) { if (w <= 0.001) continue; const h = hex(col0); for (let i = 0; i < 3; i++) cc[i] = cc[i] * (1 - w) + h[i] * w; a = a * (1 - w) + w; }
    if (a < 0.002) return null;
    return { c: cc.map(v => v / a), a };
  };

  // Band from the eye back toward the nape (teal / wigeon head patch). Returns weight 0..1.
  // o: { len (x units back from the front), h0 (half-height at the eye, d units), h1 (max half-height), rise (d shift toward the
  //      top of the head at the back), d0 (offset of the centre line at the eye), x0 (front of the band relative to the eye), soft }
  D3.eyeBand = function (x, d, c, o) {
    const { smooth } = c, e = c.eye, xs = x - e.x, x0 = o.x0 == null ? 0.25 : o.x0, s = o.soft || 0.05;
    if (xs > x0 + 0.2 || xs < x0 - o.len - 0.2) return 0;
    const t = Math.min(1, Math.max(0, (x0 - xs) / o.len));
    const dc = e.d + (o.d0 || 0) - (o.rise || 0) * Math.pow(t, o.riseP || 2.4);
    const h = (o.h0 + (o.h1 - o.h0) * Math.sin(Math.PI / 2 * Math.min(1, t * 1.6))) * (1 - smooth(0.68, 1.0, t)) + 0.01;
    let w = smooth(h + s, h - s, Math.abs(d - dc));
    const rr = o.h0 * e.ar;
    if (xs > x0 - rr) w = Math.min(w, smooth(1.12, 0.88, Math.pow((xs - (x0 - rr)) / rr, 2) + Math.pow((d - dc) / o.h0, 2)));
    return w;
  };

  // ---------------------------------------------------------------------
  //  defineSpecies
  // ---------------------------------------------------------------------
  D3.defineSpecies = function (id, def) {
    const M = { id, def };
    M.body = def.body; M.bill = def.bill; M.shoulder = def.shoulder || [3.0, 3.0, 5.0];
    M.tailBase = def.tailBase; M.tailBaseW = def.tailBaseW; M.tailLen = def.tailLen;
    M.lengthCm = def.lengthCm; M.curl = !!def.curl; M.hip = def.hip || [-5.0, -3.0, 2.6]; M.hz = def.hz || 5.5;
    M.eyeX = def.eyeX; M.eyeH = def.eyeH; M.eyeR = def.eyeR;
    M.footSize = def.footSize || 1;
    const wg = M.wg = Object.assign({ ws: 1.035, cs: 1, hand: 1.07 }, def.wing || {});
    M.wristR = 13 * wg.ws;
    M.wingTex = { w: 1024, h: 512, r0: -0.6, r1: 44.5 * wg.ws * (1 + (wg.hand - 1.07) * 0.6), x0: -14.4 * wg.cs - 0.3, x1: 6.9 * wg.cs + 0.2 };
    const lay = makeLayout(wg);
    M.wingLayout = lay.layout; M.LE = lay.LE;
    M.wingOutlines = function () {
      const L = lay.layout(), out = [];
      const all = [].concat(L.P, L.S, L.T, L.GSC, L.GPC, L.MED, L.MAR, L.ALU, ...L.LES);
      for (const f of all) out.push(D3.featherOutline(f, 10).pts);
      return out;
    };
    M.plumage = def.plumage;
    M.paint = function (sex) {
      const pl = Object.assign({ sex }, def.plumage[sex]), T = {}, tm = (k, f) => { const t = performance.now(); const r = f(); T[k] = Math.round(performance.now() - t); return r; };
      const out = {
        body: tm('body', () => paintBody(pl.bodyShape ? Object.assign(Object.create(M), { body: pl.bodyShape }) : M, pl)), wingUp: tm('wingUp', () => paintWing(M, pl, false)), wingDn: tm('wingDn', () => paintWing(M, pl, true)),
        tail: tm('tail', () => paintTail(M, pl)), bill: tm('bill', () => paintBill(M, pl)), feet: solid(pl.feet || '#cf6a2c', 0.25), black: solid('#111111', 0.5),
        iriBody: pl.iriBody || [[0, 0, 0], [0, 0, 0]], iriWing: pl.iriWing || [[0, 0, 0], [0, 0, 0]],
      };
      if (D3.PROFILE) console.log('paint ' + id + ' ' + sex + ' ' + JSON.stringify(T));
      return out;
    };
    M.k = def.k; M.bend = def.bend; M.noTail = def.noTail; M.tailSpreadK = def.tailSpreadK; M.sizeIn = def.sizeIn; M.stroke = def.stroke; M.posture = def.posture;
    M.modelLen = D3.modelLen(M);
    D3.SPECIES = D3.SPECIES || {};
    D3.SPECIES[id] = M;
    return M;
  };
  // bill tip to tail tip in model units (drake tail)
  D3.modelLen = function (M) {
    const tl = (M.plumage && M.plumage.drake && M.plumage.drake.tailLen) || M.tailLen;
    return M.bill[M.bill.length - 1][0] - (M.tailBase[0] - tl);
  };
  // wing scale from real proportions: span/length relative to the mallard (35/23), corrected for model length
  if (D3.SPECIES && D3.SPECIES.mallard) { const MM = D3.SPECIES.mallard; MM.sizeIn = 23; MM.modelLen = D3.modelLen(MM); }
  D3.wsFor = function (spanIn, sizeIn, modelLen) { return 1.035 * (spanIn / sizeIn) / (35 / 23) * (modelLen / 61.4); };
})(window);

/* Teal: green-winged and blue-winged. Normalized to mallard scale (proportions only). */
(function (G) {
  'use strict';
  const D3 = G.D3, H = D3.util.hex;

  // =====================================================================
  //  GREEN-WINGED TEAL
  // =====================================================================
  (function () {
    const m = D3.morph({ headS: 1.12, neckL: 0.72, neckW: 1.06, bodyW: 1.03, bodyD: 1.03, billL: 0.66, billW: 0.8, billD: 0.82, crown: 0.12, rearL: 0.9 });
    const k = m.k, hs = 1.12;
    const tailX = -15 + (-19.6 + 15) * 0.954;
    const UNDER = { prim: '#a3a19e', primTip: '#7e7c79', sec: '#b0afab', secTip: '#e6e5e0', tert: '#bdbcb8', gcov: '#d9d8d3', gpc: '#bdbcb8', cov: '#ecebe7', marg: '#7c766e', ax: '#f2f1ed' };
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const headB = k.ring - 0.2 + wob(x, th, 0.4);
      const headM = smooth(headB - 0.3, headB + 0.3, x);
      const dors = 1 - smooth(0.8 + wob(x, th, 0.15), 1.15, d);
      const bb = 7.2 + 1.2 * Math.sin(d) + wob(x, th, 1.4);
      const belly = smooth(2.25, 2.7, d);
      let col = C('#908f89'), reg = 'flank';
      col = mixc(col, C('#ecebe6'), belly); if (belly > 0.5) reg = 'belly';
      const rump = 1 - smooth(-11.5 + wob(x, th, 1), -9.5, x);
      col = mixc(col, mixc(C('#7c7b76'), C('#4f4c48'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      // scapular stripe: cream line edged black along the upper side
      const sc = smooth(-9, -7.5, x) * (1 - smooth(3, 5, x));
      const cream = sc * smooth(0.86, 0.9, d) * (1 - smooth(0.98, 1.02, d)), blk = sc * smooth(0.98, 1.02, d) * (1 - smooth(1.07, 1.11, d));
      col = mixc(col, C('#e6dfc8'), cream * 0.6); col = mixc(col, C('#2a2826'), blk * 0.6); if (cream > 0.5 || blk > 0.5) reg = 'scap';
      const bm = smooth(bb - 0.4, bb + 0.4, x) * (1 - dors * 0.9);
      col = mixc(col, C('#d7bea2'), bm); if (bm > 0.5) reg = 'breast';
      // vertical white shoulder bar in front of the wing
      const bx = bb - 1.0;
      const bar = smooth(bx - 0.7, bx - 0.45, x) * (1 - smooth(bx + 0.45, bx + 0.7, x)) * smooth(1.0, 1.2, d) * (1 - smooth(2.2, 2.4, d));
      col = mixc(col, C('#f4f2ec'), bar); if (bar > 0.5) reg = 'bar';
      // black stern with a creamy-yellow triangle on each side
      const stern = (1 - smooth(-14.2 + wob(x, th, 0.8), -13.5, x)) * Math.max(smooth(1.0, 1.2, d), 1 - smooth(-17.5, -16.5, x));
      col = mixc(col, C('#151413'), stern); if (stern > 0.5) reg = 'stern';
      const yel = (1 - smooth(-14.6, -14.1, x)) * smooth(-19.2, -18.6, x) * smooth(1.25, 1.45, d) * (1 - smooth(2.0, 2.25, d));
      col = mixc(col, C('#dcc77e'), yel); if (yel > 0.5) reg = 'yellow';
      col = mixc(col, C('#5f2e1f'), headM); if (headM > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.25 * stern, reg];
    };
    const BAND = { len: (k.eyeX - k.headStart) + 0.9, h0: 0.2, h1: 0.36, rise: 0.55, d0: 0.06, x0: 0.3 };
    const BORDER = Object.assign({}, BAND, { h0: 0.27, h1: 0.43, x0: 0.42, len: BAND.len + 0.15 });
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye;
      // crisp white vertical bar on the side of the breast, with a thin black line behind it
      const bx = 7.2 + 1.2 * Math.sin(d) - 1.0, dv = smooth(1.0, 1.1, d) * (1 - smooth(2.3, 2.4, d));
      const bar = smooth(bx - 0.55, bx - 0.42, x) * (1 - smooth(bx + 0.42, bx + 0.55, x)) * dv;
      const bl = smooth(bx - 0.8, bx - 0.7, x) * (1 - smooth(bx - 0.6, bx - 0.5, x)) * dv;
      if (bar + bl > 0.01) return { c: bar > bl ? C('#f6f4ee') : C('#1c1b1a'), a: Math.max(bar, bl * 0.9), irid: 0, gloss: 0.15 };
      const hm = smooth(k.ring - 0.5, k.ring + 0.1, x);
      if (hm <= 0) return null;
      // green band from the eye back to the nape, with a thin buff border below
      const patch = D3.eyeBand(x, d, c, BAND), bord = Math.max(0, D3.eyeBand(x, d, c, BORDER) - patch) * (d > e.d ? 0.85 : 0.3);
      let cc = mixc(C('#5f2e1f'), C('#d4c48d'), bord * 0.85);
      cc = mixc(cc, C('#173d2a'), patch);
      return { c: cc, a: hm, irid: patch * 0.75, gloss: 0.2 + 0.25 * patch, tex: true };
    };
    const henZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.85 + wob(x, th, 0.25), 1.25, d), belly = smooth(2.25, 2.7, d);
      let col = mixc(C('#71604f'), C('#544435'), dors * 0.9), reg = dors > 0.5 ? 'back' : 'flank';
      col = mixc(col, C('#e9e3d7'), belly); if (belly > 0.5) reg = 'belly';
      const und = (1 - smooth(-15.8, -14.6, x)) * smooth(-18.8, -18.0, x) * smooth(1.55, 1.68, d) * (1 - smooth(1.82, 1.95, d));
      col = mixc(col, C('#e3d8c0'), und); if (und > 0.5) reg = 'under';
      const neck = smooth(k.neckBase + 1.5, k.neckBase + 3, x); if (neck > 0.5) reg = 'neck';
      const headZ = smooth(k.headStart - 2.0, k.headStart - 0.4, x);
      if (headZ > 0) {
        const f = D3.henFace(x, d, c, { cheek: '#9a8064', crown: '#3e3024', brow: '#a99179', stripe: '#33281c', throat: '#b8a184', crownD: 0.48 });
        col = mixc(col, f, headZ); if (headZ > 0.5) reg = 'head';
      }
      return [col, 0, 0.16, reg];
    };
    D3.defineSpecies('green_winged_teal', {
      sizeIn: 14, hz: 8.8, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.15], tailBaseW: 4.6, tailLen: 8.6,
      eyeX: k.eyeX, eyeH: 0.47, eyeR: 0.42 * hs,
      wing: { ws: 1.06, cs: 0.9, hand: 1.1, point: 0.1, gscT: 0.55 },
      plumage: {
        drake: {
          iriBody: [[0.04, 0.42, 0.18], [0.1, 0.25, 0.45]], iriWing: [[0.05, 0.42, 0.18], [0.12, 0.3, 0.35]],
          eye: '#2a1d15', feet: '#7e8486',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.ring - 0.4,
            regions: {
              flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: 0.22, vermicF: 5, edgeA: 0.08 }, back: { L: 1.6, W: 1.7, preset: 'plain', vermic: 0.25, vermicF: 5 },
              belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 }, rump: { L: 1.4, W: 1.4, preset: 'plain' },
              breast: { L: 0.9, W: 1.0, preset: 'spotted', dk: '#2a211b', markW: 0.26, t0: 0.55, t1: 0.9, spotP: 0.9 },
              bar: { L: 1.0, W: 1.0, preset: 'plain', pure: '#f2f0ea', edgeA: 0.05 }, stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#161514' },
              yellow: { L: 1.0, W: 1.0, preset: 'plain', pure: '#dcc77e', edgeA: 0.08 }, scap: { L: 2.0, W: 1.2, preset: 'plain', edgeA: 0.05 },
              head: { none: true },
            },
          },
          wing: {
            prim: '#5f5a53', primOV: '#524d47', pcov: '#6e685f', cov: '#7a736a', covEdge: '#8a837a', marg: '#77716a', alula: '#5f5a53',
            gsc: { base: '#7a736a', bands: [{ t0: 0.7, t1: 1.01, c: '#bf9365' }] },
            sec: { base: '#163a28', irid: 1, bands: [{ t0: 0.93, t1: 1.01, c: '#ebe8e1' }], outer: { n: 5, base: '#141414', irid: 0, bands: [{ t0: 0.93, t1: 1.01, c: '#ebe8e1' }] } },
            tert: '#9a958c', tertOV: '#252321', u: UNDER,
          },
          tail: { shape: 'pointed', outer: '#8b867e', inner: '#7b766f', centre: '#6b665f', covert: '#2a2826', covertEdge: '#3a3835' },
          bill: { base: '#2c2c2c', tip: '#262626', nail: '#151515', gape: '#1a1a1a' },
        },
        hen: {
          eye: '#2a1d15', feet: '#7e8486',
          iriWing: [[0.05, 0.42, 0.18], [0.12, 0.3, 0.35]],
          body: {
            zone: henZone, featherEnd: k.headStart - 1.2,
            regions: {
              flank: { L: 1.7, W: 1.8, preset: 'mottled', dk: '#3d2e21', dk2: '#4d3a29', pale: '#b59c7a', fr: '#bfa781', markW: 0.6 },
              back: { L: 1.5, W: 1.6, preset: 'mottled', dk: '#33271c', pale: '#9c8466', fr: '#ab9472', markW: 0.68 },
              belly: { L: 1.1, W: 1.2, preset: 'spotted', dk: '#8a7258', markW: 0.25, spotP: 0.5, markA: 0.5 },
              under: { L: 1.0, W: 1.0, preset: 'streak', dk: '#6a5440', markW: 0.18 },
              neck: { L: 0.8, W: 0.85, preset: 'streak', dk: '#3a2c20', markA: 0.55, streak: 0.3 },
              head: { none: true, streak: 0.4 },
            },
          },
          wing: {
            prim: '#5c554d', primOV: '#4f4841', pcov: '#6a6056', cov: '#73685c', covEdge: '#968770', covEdgeA: 0.45, marg: '#6b6055', alula: '#5c554d',
            gsc: { base: '#73685c', bands: [{ t0: 0.7, t1: 1.01, c: '#e2d6bf' }] },
            sec: { base: '#163a28', irid: 1, bands: [{ t0: 0.93, t1: 1.01, c: '#e9e6df' }], outer: { n: 5, base: '#151414', irid: 0, bands: [{ t0: 0.93, t1: 1.01, c: '#e9e6df' }] } },
            tert: '#6e6152', tertOV: '#4d4237', tertEdge: '#a68f6f', u: UNDER,
          },
          tail: { shape: 'pointed', outer: '#7c6c5a', inner: '#6d5c4a', centre: '#5e4e3e', mark: '#3e3024', covert: '#5f4a36', covertEdge: '#9c8466', covertMark: '#3a2c20' },
          bill: { base: '#353739', tip: '#2e3032', nail: '#1c1c1c', gape: '#222', gloss: 0.15 },
        },
      },
    });
  })();

  // =====================================================================
  //  BLUE-WINGED TEAL
  // =====================================================================
  (function () {
    const hs = 1.06;
    const m = D3.morph({ headS: hs, neckL: 0.8, neckW: 1.0, bodyW: 1.0, bodyD: 1.0, billL: 0.84, billW: 0.84, billD: 0.86, crown: 0.06, rearL: 0.92 });
    const k = m.k, tailX = -15 + (-19.6 + 15) * 0.96, tailLen = 8.8;
    const ws = D3.wsFor(23, 15.5, m.bill[m.bill.length - 1][0] - (tailX - tailLen));
    const UNDER = { prim: '#a19f9b', primTip: '#7a7874', sec: '#aeaca8', secTip: '#aeaca8', tert: '#bdbcb8', gcov: '#dcdad5', gpc: '#b5b3ae', cov: '#eeede9', marg: '#6c665e', ax: '#f2f1ed' };
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.82 + wob(x, th, 0.2), 1.15, d);
      let col = C('#967558'), reg = 'flank';
      const bb = 7.0 + 1.0 * Math.sin(d) + wob(x, th, 1.4);
      const bm = smooth(bb - 0.5, bb + 0.5, x); if (bm > 0.5) reg = 'breast';
      col = mixc(col, C('#9a7a5e'), bm);
      const belly = smooth(2.3, 2.7, d); if (belly > 0.5 && bm < 0.5) reg = 'belly';
      const rump = 1 - smooth(-11.5 + wob(x, th, 1), -9.5, x);
      col = mixc(col, mixc(C('#6a5644'), C('#2a2520'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      // white patch on the side of the rump, then black stern
      const wq = Math.pow((x + 13.3) / 1.6, 2) + Math.pow((d - 1.7) / 0.62, 2), wp = smooth(1.1, 0.85, wq + wob(x, th, 0.12));
      col = mixc(col, C('#f2f0ea'), wp); if (wp > 0.5) reg = 'patch';
      const stern = (1 - smooth(-14.6 + wob(x, th, 0.6), -14.1, x));
      col = mixc(col, C('#1a1918'), stern); if (stern > 0.5) reg = 'stern';
      const headM = smooth(k.ring - 0.6 + wob(x, th, 0.5), k.ring + 0.2, x);
      col = mixc(col, C('#5f6678'), headM); if (headM > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.2 * stern, reg];
    };
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye;
      const hm = smooth(k.ring - 0.5, k.ring + 0.2, x);
      if (hm <= 0) return null;
      // slate head, blackish crown and forehead, white crescent in front of the eye
      let cc = C('#565d6d');
      const crown = 1 - smooth(e.d - 0.5, e.d - 0.25, d);
      cc = mixc(cc, C('#2b2c31'), crown * smooth(k.headStart - 0.5, k.headStart + 1, x));
      // crescent from forehead to chin, half-way between eye and bill, bowing back toward the eye; blackish in front of it
      const xb = k.billBase, mid = xb - 0.62 * hs - 0.5 * hs * Math.exp(-Math.pow((d - (e.d + 0.3)) / 0.85, 2));
      const hw = 0.27 * hs, cres = smooth(hw + 0.07, hw - 0.05, Math.abs(x - mid)) * smooth(0.05, 0.2, d) * (1 - smooth(2.6, 2.8, d));
      cc = mixc(cc, C('#24252a'), smooth(mid + hw - 0.1, mid + hw + 0.15, x) * 0.9);
      cc = mixc(cc, C('#f3f1ea'), cres);
      return { c: cc, a: hm, irid: 0.35 * (1 - cres), gloss: 0.2, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#75634f', back: '#5e4e3f', breast: '#82705b', belly: '#a69580', bellyD: 2.35, under: '#887663', rump: '#554536',
      dk: '#3f3124', dk2: '#4c3a2a', pale: '#a89070', fr: '#b49c7c', markW: 0.62,
      face: { cheek: '#a99583', crown: '#4a3a2c', brow: '#b8a691', stripe: '#3f3124', stripeW: 0.05, throat: '#d9cfc0', crownD: 0.5 },
      head: (x, d, th, c) => D3.faceMarks(x, d, c, { billBase: k.billBase, eyeRing: { c: '#f1ece2', r: 0.58 * hs, w: 0.17, broken: true, a: 1 }, loral: { c: '#ebe5d8', w: 0.7 * hs, dLo: c.eye.d + 0.15, dHi: c.eye.d + 0.9, a: 0.95, soft: 0.18 } }),
    });
    D3.defineSpecies('blue_winged_teal', {
      sizeIn: 15.5, hz: 8.1, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.15], tailBaseW: 4.6, tailLen,
      eyeX: k.eyeX, eyeH: 0.46, eyeR: 0.42 * hs,
      wing: { ws, cs: 0.95, hand: 1.08, point: 0.06, gscT: 0.55 },
      plumage: {
        drake: {
          iriBody: [[0.14, 0.12, 0.3], [0.08, 0.2, 0.28]], iriWing: [[0.05, 0.4, 0.2], [0.1, 0.32, 0.3]],
          eye: '#2a1d15', feet: '#d6a03c',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.ring - 0.4,
            regions: {
              flank: { L: 1.9, W: 2.0, preset: 'spotted', dk: '#2a1f17', markW: 0.42, t0: 0.3, t1: 0.92, spotP: 1, fr: '#a88767', frA: 0.22 },
              breast: { L: 1.1, W: 1.2, preset: 'spotted', dk: '#2a1f17', markW: 0.36, t0: 0.4, t1: 0.9, spotP: 1 },
              belly: { L: 1.3, W: 1.4, preset: 'spotted', dk: '#3a2a1e', markW: 0.32, t0: 0.4, t1: 0.9, spotP: 0.8, markA: 0.7 },
              back: { L: 1.6, W: 1.7, preset: 'scaled', fr: '#b09068', frA: 0.55 }, rump: { L: 1.3, W: 1.3, preset: 'plain' },
              patch: { L: 1.0, W: 1.0, preset: 'plain', pure: '#f2f0ea', edgeA: 0.05 }, stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#1a1918' },
              head: { none: true },
            },
          },
          wing: {
            prim: '#5c5751', primOV: '#4f4a44', pcov: '#655f58', cov: '#6a87a3', marg: '#67839e', alula: '#5c5751', covGloss: 0.05,
            forewing: { c: '#6a87a3', edge: '#7893ad', edgeA: 0.1, marg: '#65819c' },
            gsc: { base: '#5e5850', bands: [{ t0: 0.64, t1: 1.01, c: '#f2f0ea' }] },
            sec: { base: '#2c5c42', irid: 0.9, bands: [], outer: { n: 4, base: '#433f3a', irid: 0, bands: [] } },
            tert: '#3c3a36', tertOV: '#2c2a27', tertEdge: '#b39a6e', u: UNDER,
          },
          tail: { shape: 'round', outer: '#665d53', inner: '#5e564d', centre: '#544c44', covert: '#2c2723', covertEdge: '#5a4c3e' },
          bill: { base: '#262626', tip: '#222', nail: '#141414', gape: '#181818' },
        },
        hen: {
          eye: '#2a1d15', feet: '#b8a167', iriWing: [[0.04, 0.2, 0.12], [0.06, 0.15, 0.12]],
          body: hen,
          wing: {
            prim: '#5c5751', primOV: '#4f4a44', pcov: '#665f57', cov: '#6f7d8a', marg: '#687582', alula: '#5c5751', covGloss: 0.05,
            forewing: { c: '#6f7d8a', edge: '#7c8995', edgeA: 0.1, marg: '#66737f' },
            gsc: { base: '#5c544b', bands: [{ t0: 0.74, t1: 1.01, c: '#c4bbab' }, { t0: 0.8, t1: 0.9, c: '#7a6f60', a: 0.45 }] },
            sec: { base: '#38362f', irid: 0.15, bands: [], outer: { n: 4, base: '#433f3a', irid: 0, bands: [] } },
            tert: '#5a4e42', tertOV: '#4a4036', tertEdge: '#a08a6c', u: UNDER,
          },
          tail: { shape: 'round', outer: '#73655a', inner: '#6b5d4e', centre: '#5e5144', mark: '#3e3024', covert: '#5c4a3a', covertEdge: '#9c8466', covertMark: '#3a2c20' },
          bill: { base: '#3a3d40', tip: '#333638', nail: '#1c1c1c', gape: '#222' },
        },
      },
    });
  })();
})(window);

/* Dabblers: northern pintail, gadwall, American wigeon, northern shoveler, wood duck.
 * Normalized to mallard scale (proportions only); D3.wsFor sets wing span from real span/length. */
(function (G) {
  'use strict';
  const D3 = G.D3;
  const tipX = m => m.bill[m.bill.length - 1][0];
  // standard white underwing (dark leading edge, grey flight feathers)
  const WHITE_U = { prim: '#a6a4a0', primTip: '#84827e', sec: '#b3b1ad', secTip: '#b3b1ad', tert: '#c4c3bf', gcov: '#e4e3de', gpc: '#bebdb8', cov: '#f1f0ec', marg: '#837e76', ax: '#f4f3ef' };

  // =====================================================================
  //  NORTHERN PINTAIL
  // =====================================================================
  (function () {
    const hs = 0.9;
    const m = D3.morph({ headS: hs, headW: 0.92, neckL: 1.45, neckW: 0.72, bodyW: 0.86, bodyD: 0.9, billL: 1.08, billW: 0.74, billD: 0.84, rearL: 1.05, crown: 0.06, forehead: 0.1 });
    const k = m.k, tailX = -15 + (-19.6 + 15) * 1.04;
    const ws = D3.wsFor(34, 24, tipX(m) - (tailX - 19));
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.85 + wob(x, th, 0.2), 1.15, d);
      let col = C('#acaba5'), reg = 'flank';
      const belly = smooth(2.2 + wob(x, th, 0.2), 2.55, d); col = mixc(col, C('#f1efe9'), belly); if (belly > 0.5) reg = 'belly';
      const rump = 1 - smooth(-12 + wob(x, th, 1), -10, x);
      col = mixc(col, mixc(C('#8f8f8a'), C('#5e5e5a'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      // long black-centred scapulars along the top of the side
      const sc = smooth(-9.5, -7.5, x) * (1 - smooth(3.5, 5.5, x)) * smooth(0.7, 0.85, d) * (1 - smooth(1.08, 1.2, d));
      if (sc > 0.5) { reg = 'scap'; col = mixc(col, C('#cfc8b4'), sc); }
      // white breast and foreneck
      const bb = 7.4 + 0.8 * Math.sin(d) + wob(x, th, 1.2);
      const bm = smooth(bb - 0.5, bb + 0.5, x) * smooth(0.55 + wob(x, th, 0.2), 0.85, d);
      col = mixc(col, C('#f4f2ec'), bm); if (bm > 0.5) reg = 'breast';
      // neck: dark hindneck, white front running up the side
      const nf = smooth(k.neckBase - 1.5, k.neckBase + 0.5, x);
      if (nf > 0) {
        const f = Math.min(1, Math.max(0, (x - k.neckBase) / (k.headStart - k.neckBase)));
        const bD = 0.98 + 0.22 * f + wob(x, th, 0.1);
        const white = smooth(bD - 0.06, bD + 0.06, d);
        const nc = mixc(C('#4b3a2e'), C('#f4f2ec'), white);
        col = mixc(col, nc, nf * (bm > 0.5 && white > 0.5 ? 0 : 1)); reg = nf > 0.5 ? (white > 0.5 ? 'neckW' : 'neck') : reg;
      }
      // creamy patch before the black stern
      const cp = (1 - smooth(-13.2 + wob(x, th, 0.6), -12.4, x)) * smooth(-15.1, -14.6, x) * smooth(1.0, 1.25, d) * (1 - smooth(2.2, 2.45, d));
      col = mixc(col, C('#d6c497'), cp); if (cp > 0.5) reg = 'cream';
      const stern = 1 - smooth(-15.1 + wob(x, th, 0.6), -14.6, x);
      col = mixc(col, C('#161515'), stern); if (stern > 0.5) reg = 'stern';
      const headZ = smooth(k.headStart - 0.6, k.headStart + 0.3, x); if (headZ > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.2 * stern, reg];
    };
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye, NB = k.neckBase, HX = k.headStart;
      if (x < NB - 0.6) return null;
      const n = c.wob(x, th, 0.3);
      // brown head and throat only, with a feathered edge onto the neck
      const hoodX = HX - 0.15, hood = smooth(hoodX - 0.25 + n, hoodX + 0.25 + n, x);
      // neck: dark hindneck band (about a third of the neck's depth), white foreneck and neck sides
      const bD = 1.12 + n * 0.1;
      let cc = mixc(C('#38332e'), C('#f4f2ec'), smooth(bD - 0.05, bD + 0.05, d));
      const hoodC = mixc(mixc(C('#5a3f2e'), C('#45301f'), 1 - smooth(e.d - 0.5, e.d - 0.2, d)), C('#38332e'), (1 - smooth(0.8, 1.1, d)) * (1 - smooth(HX + 0.2, HX + 1.4, x)));
      cc = mixc(cc, hoodC, hood);
      // the white of the neck side continues as a finger up behind the cheek, tapering out at eye level
      const xEnd = e.x - 1.15 * hs, t = Math.min(1, Math.max(0, (x - hoodX) / (xEnd - hoodX)));
      const sC = (bD + 0.24) - (bD + 0.24 - e.d) * Math.pow(t, 0.8), sW = 0.22 * (1 - Math.pow(t, 1.4)) + 0.015;
      const stripe = smooth(sW + 0.04, sW - 0.02, Math.abs(d - sC)) * (1 - smooth(xEnd - 0.1, xEnd + 0.12, x)) * smooth(hoodX - 0.5, hoodX - 0.1, x);
      cc = mixc(cc, C('#f4f2ec'), stripe);
      const white = Math.max(stripe, (1 - hood) * smooth(bD - 0.05, bD + 0.05, d));
      return { c: cc, a: smooth(NB - 0.6, NB + 0.4, x), irid: 0.1 * (1 - white) * hood, gloss: 0.15, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#6f6253', back: '#5c4f41', breast: '#7f705e', belly: '#e6e0d3', bellyD: 2.2, under: '#a39478', rump: '#544739',
      preset: 'scaled', fr: '#a39478', frA: 0.45, dk: '#3f342a', neck: '#86786a', neckK: 0.9,
      regions: {
        flank: { L: 2.0, W: 2.1, preset: 'chev', dk: '#3f342a', fr: '#a8987c', frA: 0.45, markW: 0.55 },
        back: { L: 1.7, W: 1.8, preset: 'chev', dk: '#352b22', fr: '#9c8c70', frA: 0.45, markW: 0.62 },
        breast: { L: 1.2, W: 1.3, preset: 'scaled', fr: '#a89a80', frA: 0.4 },
      },
      face: { cheek: '#8b7d6d', crown: '#6e6152', throat: '#a89b8a', crownD: 0.45 }, headStreak: 0.3, neckStreak: 0.22,
    });
    const UNDER = { prim: '#8a8782', primTip: '#6d6a66', sec: '#8f8c86', secTip: '#e6e4de', tert: '#9a9792', gcov: '#aaa7a1', gpc: '#8f8c86', cov: '#9f9c96', marg: '#6f6c67', ax: '#dad8d2' };
    D3.defineSpecies('northern_pintail', {
      sizeIn: 24, hz: 5.3, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.1], tailBaseW: 4.0, tailLen: 11, tailSpreadK: 0.75,
      eyeX: k.eyeX, eyeH: 0.46, eyeR: 0.4 * hs,
      wing: { ws, cs: 0.82, hand: 1.18, point: 0.2, gscT: 0.55 },
      plumage: {
        drake: {
          tailLen: 19, iriBody: [[0.05, 0.06, 0.05], [0.08, 0.06, 0.1]], iriWing: [[0.22, 0.17, 0.05], [0.12, 0.2, 0.1]],
          eye: '#2a1d15', feet: '#7d8589',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.headStart - 1.5,
            regions: {
              flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: 0.26, vermicF: 5.5, edgeA: 0.06 }, back: { L: 1.7, W: 1.8, preset: 'plain', vermic: 0.3, vermicF: 5 },
              scap: { L: 3.4, W: 1.25, preset: 'streak', dk: '#1d1c1b', markW: 0.42, markA: 0.92 },
              belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 }, rump: { L: 1.4, W: 1.4, preset: 'plain', vermic: 0.2 },
              breast: { L: 1.0, W: 1.1, preset: 'plain', pure: '#f4f2ec', edgeA: 0.05 }, neckW: { L: 0.8, W: 0.8, preset: 'plain', pure: '#f4f2ec', edgeA: 0.04 },
              neck: { L: 0.8, W: 0.8, preset: 'plain', edgeA: 0.06 },
              cream: { L: 1.0, W: 1.0, preset: 'plain', pure: '#d6c497', edgeA: 0.06 }, stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#161515' },
              head: { none: true },
            },
          },
          wing: {
            prim: '#5f5d59', primOV: '#53514d', pcov: '#7a7974', cov: '#8d8c87', covEdge: '#9c9b96', marg: '#84837e', alula: '#5f5d59',
            gsc: { base: '#8d8c87', bands: [{ t0: 0.83, t1: 1.01, c: '#a7835c' }] },
            sec: { base: '#2f3426', irid: 0.75, bands: [{ t0: 0.8, t1: 0.89, c: '#161616' }, { t0: 0.89, t1: 1.01, c: '#f2f0ea' }], outer: { n: 3, base: '#3a3936', irid: 0, bands: [{ t0: 0.92, t1: 1.01, c: '#e6e4de' }] } },
            tert: '#8f8e89', tertOV: '#262624', u: UNDER,
          },
          tail: { shape: 'pin', pinBase: 0.44, outer: '#8a8a86', inner: '#5e5d5a', centre: '#1b1b1b', covert: '#3a3a38', covertEdge: '#a2a29e', covertLen: 0.22 },
          bill: { base: '#8a9cab', tip: '#8a9cab', stripe: '#1b1b1b', nail: '#141414', lower: '#3a4046', gape: '#222' },
        },
        hen: {
          eye: '#2a1d15', feet: '#7d8589', iriWing: [[0.08, 0.1, 0.05], [0.1, 0.08, 0.08]], tailLen: 13,
          body: hen,
          wing: {
            prim: '#5f5a54', primOV: '#544f49', pcov: '#6e665c', cov: '#7f7465', covEdge: '#a8987f', covEdgeA: 0.45, marg: '#766b5d', alula: '#5f5a54',
            gsc: { base: '#7f7465', bands: [{ t0: 0.9, t1: 1.01, c: '#b8a684' }] },
            sec: { base: '#4f4436', irid: 0.2, bands: [{ t0: 0.9, t1: 1.01, c: '#f2efe8' }], outer: { n: 3, base: '#4f463d', irid: 0, bands: [{ t0: 0.92, t1: 1.01, c: '#e6e2da' }] } },
            tert: '#7d6a55', tertOV: '#5e4f3f', tertEdge: '#b8a585', u: UNDER,
          },
          tail: { shape: 'pointed', outer: '#8a7258', inner: '#7a6450', centre: '#6a5644', mark: '#4a3826', covert: '#7a6248', covertEdge: '#c4ae8c', covertMark: '#4a3826' },
          bill: { base: '#4a5157', tip: '#3e444a', nail: '#1c1c1c', gape: '#222' },
        },
      },
    });
  })();

  // =====================================================================
  //  GADWALL
  // =====================================================================
  (function () {
    const hs = 0.97;
    const m = D3.morph({ headS: hs, headW: 0.95, neckL: 0.95, neckW: 0.86, billL: 0.84, billW: 0.8, billD: 0.92, forehead: 0.48, crown: 0.2, bodyW: 0.97 });
    const k = m.k, tailX = -19.6, tailLen = 9.6;
    const ws = D3.wsFor(33, 20, tipX(m) - (tailX - tailLen));
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.85 + wob(x, th, 0.2), 1.15, d);
      let col = C('#78746e'), reg = 'flank';
      const belly = smooth(2.3 + wob(x, th, 0.2), 2.65, d) * smooth(-15, -12, x); col = mixc(col, C('#efede7'), belly); if (belly > 0.5) reg = 'belly';
      col = mixc(col, C('#6c6660'), dors); if (dors > 0.5) reg = 'back';
      const sc = smooth(-8, -6, x) * (1 - smooth(3, 5, x)) * smooth(0.65, 0.8, d) * (1 - smooth(1.02, 1.15, d));
      if (sc > 0.5) { reg = 'scap'; col = mixc(col, C('#a99c88'), sc); }
      const bb = 7.0 + 1.1 * Math.sin(d) + wob(x, th, 1.4);
      const bm = smooth(bb - 0.5, bb + 0.5, x); col = mixc(col, C('#3b3936'), bm); if (bm > 0.5) reg = 'breast';
      // black rear end (rump, tail coverts, undertail)
      const stern = 1 - smooth(-13.4 + wob(x, th, 0.8) + 1.4 * (1 - smooth(0.4, 1.2, d)), -12.8 + 1.4 * (1 - smooth(0.4, 1.2, d)), x);
      col = mixc(col, C('#171615'), stern); if (stern > 0.5) reg = 'stern';
      const headZ = smooth(k.neckBase + 0.2 + wob(x, th, 0.6), k.neckBase + 1.4, x);
      if (headZ > 0) { const f = D3.henFace(x, d, c, { cheek: '#857869', crown: '#5c4f42', throat: '#958879', crownD: 0.42 }); col = mixc(col, f, headZ); if (headZ > 0.5) reg = x > k.headStart - 1 ? 'head' : 'neck'; }
      return [col, 0, 0.16 + 0.2 * stern, reg];
    };
    const hen = D3.henBody(k, {
      flank: '#7a6652', back: '#655444', breast: '#867260', belly: '#efede7', bellyD: 2.3, under: '#94806c', rump: '#574739',
      dk: '#3e2e20', dk2: '#4b392a', pale: '#ad9474', fr: '#bca385', markW: 0.6,
      face: { cheek: '#a99881', crown: '#5f4f3e', brow: '#b3a38c', stripe: '#5a4836', stripeW: 0.04, throat: '#c4b8a6', crownD: 0.44 },
    });
    const secFn = (inner, black, colors) => i => i >= 12 - inner ? { base: colors[0], irid: 0, bands: [] } : i >= 12 - inner - black ? { base: colors[1], irid: 0.2, bands: [] } : { base: colors[2], irid: 0, bands: [] };
    D3.defineSpecies('gadwall', {
      sizeIn: 20, hz: 6.3, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.15], tailBaseW: 4.8, tailLen,
      eyeX: k.eyeX, eyeH: 0.47, eyeR: 0.4 * hs,
      wing: { ws, cs: 0.95, hand: 1.1, point: 0.08 },
      plumage: {
        drake: {
          iriWing: [[0.02, 0.02, 0.02], [0.05, 0.05, 0.06]], eye: '#2a1d15', feet: '#d6a640',
          body: {
            zone: drakeZone, featherEnd: k.headStart - 1.2,
            regions: {
              flank: { L: 1.9, W: 2.0, preset: 'plain', vermic: 0.36, vermicF: 7, edgeA: 0.06 }, back: { L: 1.6, W: 1.7, preset: 'plain', vermic: 0.28, vermicF: 6 },
              scap: { L: 2.6, W: 1.3, preset: 'plain', edgeA: 0.18, edgeK: 1.18 },
              belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 },
              breast: { L: 0.85, W: 0.95, preset: 'scaled', fr: '#cfccc5', frA: 0.48, frW: 1.4 },
              stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#171615' },
              neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.08, streak: 0.3 }, head: { none: true, streak: 0.42 },
            },
          },
          wing: {
            prim: '#625e58', primOV: '#57534e', pcov: '#6a665f', cov: '#7d7770', marg: '#77726b', alula: '#625e58',
            forewing: { c: '#7d7770', edge: '#8c867f', edgeA: 0.12, marg: '#77726b', med: '#58301f', medR: 15, medRows: 1 },
            gsc: { base: '#77726b', fn: i => i >= 5 ? { base: '#1d1c1b', bands: [] } : { base: '#77726b', bands: [] } },
            sec: { base: '#6e6a65', fn: secFn(5, 2, ['#f2f0ea', '#1b1b1b', '#6e6a65']) },
            tert: '#8f8a84', tertOV: '#7e7973', u: WHITE_U,
          },
          tail: { shape: 'round', outer: '#8e877e', inner: '#837b72', centre: '#776f66', covert: '#1b1b1b', covertEdge: '#2a2928', covertGloss: 0.35 },
          bill: { base: '#2f3033', tip: '#2a2b2e', nail: '#151515', gape: '#1a1a1a' },
        },
        hen: {
          eye: '#2a1d15', feet: '#d2a24a', body: hen,
          wing: {
            prim: '#5f5a54', primOV: '#544f49', pcov: '#6a6056', cov: '#73685d', covEdge: '#9c8b74', covEdgeA: 0.42, marg: '#6d6257', alula: '#5f5a54',
            forewing: { c: '#73685d', edge: '#9c8b74', edgeA: 0.4, marg: '#6d6257' },
            gsc: { base: '#73685d', fn: i => i >= 7 ? { base: '#2e2c2a', bands: [] } : { base: '#73685d', bands: [] } },
            sec: { base: '#6a625a', fn: secFn(4, 1, ['#ebe8e1', '#2a2826', '#615a53']) },
            tert: '#7a6d60', tertOV: '#64584c', tertEdge: '#a8987f', u: WHITE_U,
          },
          tail: { shape: 'round', outer: '#857664', inner: '#7c6d5e', centre: '#6d5f50', mark: '#3e2e20', covert: '#6e5a47', covertEdge: '#bca385', covertMark: '#3e2e20' },
          bill: { base: '#3a3530', tip: '#3a3530', sides: '#c47a3a', sidesD: [1.3, 1.5], spots: '#2e2a26', nail: '#2a2622', gape: '#2a2622', gloss: 0.2 },
        },
      },
    });
  })();

  // =====================================================================
  //  AMERICAN WIGEON
  // =====================================================================
  (function () {
    const hs = 1.0;
    const m = D3.morph({ headS: hs, neckL: 0.85, neckW: 0.95, billL: 0.6, billW: 0.78, billD: 0.86, forehead: 0.42, crown: 0.16, bodyW: 1.03, bodyD: 1.02 });
    const k = m.k, tailX = -19.6, tailLen = 10.4;
    const ws = D3.wsFor(33, 20, tipX(m) - (tailX - tailLen));
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.85 + wob(x, th, 0.2), 1.15, d);
      let col = C('#6f574d'), reg = 'flank';
      const belly = smooth(2.25 + wob(x, th, 0.2), 2.6, d) * smooth(-15, -12, x) * (1 - smooth(8.5, 10.5, x)); col = mixc(col, C('#f2f0ea'), belly); if (belly > 0.5) reg = 'belly';
      const rump = 1 - smooth(-12 + wob(x, th, 1), -10, x);
      col = mixc(col, mixc(C('#8a7a6c'), C('#7f7a73'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      const bb = 7.2 + 1.0 * Math.sin(d) + wob(x, th, 1.4);
      const bm = smooth(bb - 0.6, bb + 0.6, x); col = mixc(col, C('#735a4f'), bm); if (bm > 0.5) reg = 'breast';
      const wp = (1 - smooth(-12.8 + wob(x, th, 0.5), -12.0, x)) * smooth(-14.6, -14.1, x) * smooth(1.05, 1.25, d) * (1 - smooth(2.3, 2.5, d));
      col = mixc(col, C('#f2f0ea'), wp); if (wp > 0.5) reg = 'patch';
      const stern = 1 - smooth(-14.6 + wob(x, th, 0.6), -14.1, x);
      col = mixc(col, C('#171615'), stern); if (stern > 0.5) reg = 'stern';
      const headZ = smooth(k.neckBase + 0.5 + wob(x, th, 0.6), k.neckBase + 1.8, x);
      if (headZ > 0) { col = mixc(col, mixc(C('#a29d95'), C('#938e86'), smooth(1.6, 2.4, d)), headZ); if (headZ > 0.5) reg = x > k.headStart - 1 ? 'head' : 'neck'; }
      return [col, 0, 0.16 + 0.2 * stern, reg];
    };
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye;
      const hm = smooth(k.headStart - 1.2, k.headStart, x);
      if (hm <= 0) return null;
      const xs = x - e.x;
      // broad dark-green band from the eye back to the nape
      const patch = D3.eyeBand(x, d, c, { len: (k.eyeX - k.headStart) + 2.2, h0: 0.24, h1: 0.46, rise: 0.4, d0: 0.1, x0: 0.35 });
      // bright white crown stripe: bill base over the forehead to the rear crown
      const cw = (1 - smooth(0.55 + c.wob(x, th, 0.05), 0.66, d)) * smooth(-3.6 * hs, -2.8 * hs, xs) * (1 - smooth(k.billBase + 0.05 - e.x, k.billBase + 0.3 - e.x, xs));
      let cc = null, a = 0;
      if (patch > 0.01) { cc = C('#0e2a1c'); a = patch; }
      if (cw > 0.01) { cc = cc ? mixc(cc, C('#f6f4ee'), cw) : C('#f6f4ee'); a = Math.max(a, cw); }
      if (!cc) return null;
      return { c: cc, a: a * hm, irid: patch * 0.5, gloss: 0.15 + 0.25 * patch };
    };
    const hen = D3.henBody(k, {
      flank: '#6e4c37', back: '#54443a', breast: '#714f3b', belly: '#f2f0ea', bellyD: 2.25, bellyX: 8.5, under: '#d9d2c5', underD: 1.5, rump: '#665a50',
      preset: 'mottled', fr: '#8a6a52', frA: 0.3, dk: '#3a281d', pale: '#866650', neck: '#8a827a', neckK: 1,
      regions: { back: { L: 1.6, W: 1.7, preset: 'scaled', fr: '#8f7a66', frA: 0.5 }, flank: { L: 2.0, W: 2.1, preset: 'mottled', dk: '#3a281d', pale: '#866650', fr: '#8a6a52', frA: 0.3, markW: 0.55 } },
      face: { cheek: '#958d83', crown: '#6b6259', throat: '#a8a096', crownD: 0.42 }, headStreak: 0.5,
      head: (x, d, th, c) => D3.faceMarks(x, d, c, { ells: [{ c: '#4a3f36', x: c.eye.x - 0.5 * hs, d: c.eye.d + 0.02, rx: 1.3 * hs, rd: 0.3, a: 0.75, soft: 0.6 }] }),
    });
    D3.defineSpecies('american_wigeon', {
      sizeIn: 20, hz: 6.5, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.15], tailBaseW: 4.6, tailLen,
      eyeX: k.eyeX, eyeH: 0.47, eyeR: 0.4 * hs,
      wing: { ws, cs: 0.95, hand: 1.1, point: 0.1 },
      plumage: {
        drake: {
          iriBody: [[0.04, 0.42, 0.18], [0.1, 0.25, 0.45]], iriWing: [[0.05, 0.4, 0.18], [0.1, 0.25, 0.35]],
          eye: '#2a1d15', feet: '#6e7477',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.headStart - 1.0,
            regions: {
              flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: 0.12, vermicF: 7, edgeA: 0.06 }, breast: { L: 1.1, W: 1.2, preset: 'plain', edgeA: 0.08 },
              back: { L: 1.6, W: 1.7, preset: 'plain', vermic: 0.3, vermicF: 6 }, rump: { L: 1.4, W: 1.4, preset: 'plain', vermic: 0.2 },
              belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 }, patch: { L: 1.0, W: 1.0, preset: 'plain', pure: '#f2f0ea', edgeA: 0.05 },
              stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#171615' },
              neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.06, streak: 0.62 }, head: { none: true, streak: 0.72 },
            },
          },
          wing: {
            prim: '#5e5a55', primOV: '#53504b', pcov: '#6a6660', cov: '#f0eee8', marg: '#7d7a75', alula: '#5e5a55',
            forewing: { c: '#f0eee8', edge: '#ffffff', edgeA: 0.08, marg: '#827f7a', med: '#f2f0ea' },
            gsc: { base: '#f2f0ea', bands: [{ t0: 0.82, t1: 1.01, c: '#1b1b1b' }] },
            sec: { base: '#1a3326', irid: 0.6, bands: [], outer: { n: 6, base: '#1d1d1c', irid: 0, bands: [] } },
            tert: '#2b2a28', tertOV: '#1e1d1c', tertEdge: '#ecebe5', u: Object.assign({}, WHITE_U, { cov: '#eceae4', gcov: '#e2e0da' }),
          },
          tail: { shape: 'pointed', outer: '#5a5652', inner: '#4a4744', centre: '#3e3b38', covert: '#6a645e', covertEdge: '#8a837a' },
          bill: { base: '#9aa8b4', tip: '#9aa8b4', ringU: 0.76, tipBlack: '#1b1b1b', baseRing: '#2a2a2a', nail: '#141414', lower: '#7d8a96', gape: '#2a2a2a' },
        },
        hen: {
          eye: '#2a1d15', feet: '#6e7477', iriWing: [[0.03, 0.15, 0.08], [0.05, 0.1, 0.12]],
          body: hen,
          wing: {
            prim: '#5e5a55', primOV: '#53504b', pcov: '#6a6560', cov: '#6e665e', covEdge: '#a49a8e', covEdgeA: 0.45, marg: '#65605a', alula: '#5e5a55',
            forewing: { c: '#6e665e', edge: '#a49a8e', edgeA: 0.45, marg: '#65605a' },
            gsc: { base: '#cdc7bc', bands: [{ t0: 0.82, t1: 1.01, c: '#2a2826' }] },
            sec: { base: '#1f2622', irid: 0.25, bands: [], outer: { n: 6, base: '#2a2826', irid: 0, bands: [] } },
            tert: '#4d4640', tertOV: '#3e3833', tertEdge: '#c2bab0', u: Object.assign({}, WHITE_U, { cov: '#e6e4de', gcov: '#dcdad4' }),
          },
          tail: { shape: 'pointed', outer: '#6a625a', inner: '#5b544d', centre: '#4c4640', covert: '#6f5c4c', covertEdge: '#a8917a' },
          bill: { base: '#8d98a2', tip: '#8d98a2', ringU: 0.76, tipBlack: '#1b1b1b', baseRing: '#2a2a2a', nail: '#141414', lower: '#737e88', gape: '#2a2a2a' },
        },
      },
    });
  })();

  // =====================================================================
  //  NORTHERN SHOVELER
  // =====================================================================
  (function () {
    const hs = 0.96;
    // spoon bill: longer than the head, tip half about twice the base width, rounded end, slight droop
    const SPOON = [[0, 0, 1.3, 1.2, 1.1, 2.4], [1.2, -0.25, 1.12, 1.0, 0.92, 2.5], [2.6, -0.5, 1.28, 0.92, 0.84, 2.7], [4.0, -0.72, 1.7, 0.88, 0.8, 2.9],
      [5.2, -0.9, 2.08, 0.86, 0.76, 3.0], [6.1, -1.02, 2.16, 0.84, 0.72, 3.0], [6.75, -1.1, 1.9, 0.8, 0.68, 2.8], [7.15, -1.14, 1.3, 0.66, 0.56, 2.5], [7.35, -1.15, 0.55, 0.36, 0.3, 2.2]];
    const m = D3.morph({ headS: hs, neckL: 0.9, neckW: 0.92, billSt: SPOON, forehead: 0.1, bodyW: 1.0, headUp: -0.5 });
    const k = m.k, tailX = -19.6, tailLen = 9.2;
    const ws = D3.wsFor(30, 19, tipX(m) - (tailX - tailLen));
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.75 + wob(x, th, 0.2), 1.0, d);
      let col = C('#6f3720'), reg = 'flank';
      const rump = 1 - smooth(-12 + wob(x, th, 1), -10, x);
      col = mixc(col, mixc(C('#4d4a45'), C('#1d1c1b'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      // white scapular stripe from the breast back along the top of the side
      const sc = smooth(-6 + wob(x, th, 1), -4, x) * smooth(0.6, 0.72, d) * (1 - smooth(0.98, 1.1, d));
      col = mixc(col, C('#eeece6'), sc); if (sc > 0.5) reg = 'scap';
      const bb = 6.4 + 1.5 * Math.sin(d) + wob(x, th, 1.4);
      const bm = smooth(bb - 0.4, bb + 0.4, x); col = mixc(col, C('#f4f2ec'), bm); if (bm > 0.5) reg = 'breast';
      const wp = (1 - smooth(-12.8 + wob(x, th, 0.5), -12.2, x)) * smooth(-14.6, -14.1, x) * smooth(0.95, 1.15, d);
      col = mixc(col, C('#f2f0ea'), wp); if (wp > 0.5) reg = 'patch';
      const stern = 1 - smooth(-14.6 + wob(x, th, 0.6), -14.1, x);
      col = mixc(col, C('#161515'), stern); if (stern > 0.5) reg = 'stern';
      const headM = smooth(k.ring - 0.5 + wob(x, th, 0.5), k.ring + 0.2, x);
      col = mixc(col, C('#1f4535'), headM); if (headM > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.2 * stern, reg];
    };
    const drakeHead = (x, d, th, c) => {
      const { smooth, C } = c;
      const hm = smooth(k.ring - 0.5, k.ring + 0.2, x);
      if (hm <= 0) return null;
      return { c: C('#1d4232'), a: hm, irid: 1, gloss: 0.5, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#8d6e50', back: '#6b5541', breast: '#9a7b5c', belly: '#a3876b', bellyD: 2.4, under: '#a08668', rump: '#5f4b38',
      dk: '#3d2d1f', dk2: '#4b3828', pale: '#b29878', fr: '#c0a684', markW: 0.62,
      face: { cheek: '#a08a70', crown: '#5d4a38', brow: '#b09a80', stripe: '#4a3828', stripeW: 0.04, throat: '#bba98f', crownD: 0.46 },
    });
    D3.defineSpecies('northern_shoveler', {
      sizeIn: 19, hz: 6.7, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.15], tailBaseW: 4.8, tailLen,
      eyeX: k.eyeX, eyeH: 0.5, eyeR: 0.38 * hs,
      wing: { ws, cs: 0.95, hand: 1.1, point: 0.08, gscT: 0.55 },
      plumage: {
        drake: {
          iriBody: [[0.035, 0.36, 0.14], [0.09, 0.15, 0.5]], iriWing: [[0.05, 0.4, 0.2], [0.1, 0.32, 0.3]],
          eye: '#d9b43a', feet: '#e07b30',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.ring - 0.4,
            regions: {
              flank: { L: 2.0, W: 2.1, preset: 'plain', edgeA: 0.1, vermic: 0.08, vermicF: 6 }, back: { L: 1.6, W: 1.7, preset: 'scaled', fr: '#7a756c', frA: 0.4 },
              scap: { L: 2.6, W: 1.3, preset: 'plain', pure: '#eeece6', edgeA: 0.06 }, rump: { L: 1.3, W: 1.3, preset: 'plain' },
              breast: { L: 1.0, W: 1.1, preset: 'plain', pure: '#f4f2ec', edgeA: 0.05 },
              patch: { L: 1.0, W: 1.0, preset: 'plain', pure: '#f2f0ea', edgeA: 0.05 }, stern: { L: 1.1, W: 1.1, preset: 'plain', pure: '#161515' },
              head: { none: true },
            },
          },
          wing: {
            prim: '#55524d', primOV: '#4b4844', pcov: '#5f5c57', cov: '#6a87a3', marg: '#67839e', alula: '#55524d', covGloss: 0.05,
            forewing: { c: '#6a87a3', edge: '#7893ad', edgeA: 0.1, marg: '#65819c' },
            gsc: { base: '#5f5c57', bands: [{ t0: 0.64, t1: 1.01, c: '#f4f2ec' }] },
            sec: { base: '#2c5c42', irid: 0.9, bands: [], outer: { n: 4, base: '#3b3a36', irid: 0, bands: [] } },
            tert: '#3b3d38', tertOV: '#1f2a24', tertEdge: '#dedcd4', u: WHITE_U,
          },
          tail: { shape: 'round', outer: '#d6d2ca', inner: '#bcb8b0', centre: '#6f6a62', covert: '#1b1b1b', covertEdge: '#2a2a28', covertGloss: 0.4 },
          bill: { base: '#1f1f1f', tip: '#1c1c1c', nail: '#111', gape: '#141414' },
        },
        hen: {
          eye: '#4a3524', feet: '#d9843d', iriWing: [[0.04, 0.22, 0.12], [0.06, 0.18, 0.15]],
          body: hen,
          wing: {
            prim: '#58534d', primOV: '#4d4843', pcov: '#655d54', cov: '#73818d', marg: '#6b7884', alula: '#58534d', covGloss: 0.05,
            forewing: { c: '#73818d', edge: '#7f8c97', edgeA: 0.1, marg: '#6b7884' },
            gsc: { base: '#655d54', bands: [{ t0: 0.76, t1: 1.01, c: '#d9d3c8' }] },
            sec: { base: '#3a4438', irid: 0.4, bands: [], outer: { n: 4, base: '#46413b', irid: 0, bands: [] } },
            tert: '#5c5247', tertOV: '#4a4239', tertEdge: '#a08a6c', u: WHITE_U,
          },
          tail: { shape: 'round', outer: '#c4b8a4', inner: '#b9ac98', centre: '#8a7a66', mark: '#5a4632', covert: '#6b5541', covertEdge: '#c0a684', covertMark: '#3d2d1f' },
          bill: { base: '#4d4a3a', tip: '#4d4a3a', sides: '#c27c3f', sidesD: [1.3, 1.5], lower: '#b9733a', spots: '#3a382c', nail: '#2a221c', gape: '#2a221c', gloss: 0.2 },
        },
      },
    });
  })();

  // =====================================================================
  //  WOOD DUCK
  // =====================================================================
  (function () {
    const hs = 1.04;
    const shape = o => D3.morph(Object.assign({ headS: hs, headW: 0.88, neckL: 0.95, neckW: 0.84, headUp: 1.6, billL: 0.66, billW: 0.74, billD: 0.96, billUp: -0.7, crest: 1.0, nape: 1.1, mane: { len: 2.7, h: 1.5, plateau: true }, crown: 0.1, forehead: 0.18, bodyW: 0.92, bodyD: 0.95, rearL: 1.0 }, o || {}));
    const m = shape(), mh = shape({ crest: 0.75, nape: 0.55, mane: { len: 1.8, h: 0.5 } });
    const k = m.k, tailX = -19.6, tailLen = 13.6;
    const ws = D3.wsFor(27.5, 19.5, tipX(m) - (tailX - tailLen));
    const drakeZone = (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.82 + wob(x, th, 0.15), 1.0, d);
      let col = C('#a69273'), reg = 'flank';
      const belly = smooth(2.2 + wob(x, th, 0.2), 2.5, d) * smooth(-14, -12, x); col = mixc(col, C('#f2f0ea'), belly); if (belly > 0.5) reg = 'belly';
      // black-and-white scalloped border along the top of the flank
      const fb = smooth(0.95, 1.0, d) * (1 - smooth(1.08, 1.14, d)) * smooth(-12, -10, x);
      col = mixc(col, C('#f0ece4'), fb * 0.9); if (fb > 0.5) reg = 'fbar';
      const fb2 = smooth(1.0, 1.04, d) * (1 - smooth(1.05, 1.09, d)) * smooth(-12, -10, x);
      col = mixc(col, C('#181818'), fb2 * 0.9);
      const rump = 1 - smooth(-11.5 + wob(x, th, 1), -9.5, x);
      col = mixc(col, mixc(C('#2d3230'), C('#141414'), rump), dors); if (dors > 0.5) reg = rump > 0.5 ? 'rump' : 'back';
      // maroon rump sides and undertail
      const mr = (1 - smooth(-12.2 + wob(x, th, 0.6), -11.4, x)) * smooth(0.95, 1.2, d);
      col = mixc(col, C('#5a3540'), mr); if (mr > 0.5) reg = 'maroon';
      const bb = 6.8 + 1.0 * Math.sin(d) + wob(x, th, 0.4);
      // white and black vertical bars between flank and breast
      const wbar = smooth(bb - 0.95, bb - 0.75, x) * (1 - smooth(bb - 0.45, bb - 0.3, x)) * smooth(0.95, 1.15, d) * (1 - smooth(2.15, 2.35, d));
      const kbar = smooth(bb - 0.4, bb - 0.25, x) * (1 - smooth(bb + 0.05, bb + 0.2, x)) * smooth(0.95, 1.15, d) * (1 - smooth(2.15, 2.35, d));
      const bm = smooth(bb + 0.05, bb + 0.25, x);
      col = mixc(col, C('#5a2727'), bm); if (bm > 0.5) reg = 'breast';
      col = mixc(col, C('#f4f2ec'), wbar); col = mixc(col, C('#141414'), kbar);
      const headM = smooth(k.neckBase + 1.5 + wob(x, th, 0.6), k.neckBase + 2.6, x);
      col = mixc(col, C('#2b2735'), headM); if (headM > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.25 * dors, reg];
    };
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye;
      // continuous white then black vertical bars between breast and flank
      const bb = 6.8 + 1.0 * Math.sin(d), dv = smooth(0.95, 1.08, d) * (1 - smooth(2.2, 2.32, d));
      const wb = smooth(bb - 0.95, bb - 0.82, x) * (1 - smooth(bb - 0.48, bb - 0.36, x)) * dv;
      const kb = smooth(bb - 0.42, bb - 0.3, x) * (1 - smooth(bb + 0.02, bb + 0.14, x)) * dv;
      if (wb + kb > 0.01) return { c: wb > kb ? C('#f4f2ec') : C('#141414'), a: Math.max(wb, kb), irid: 0, gloss: 0.2 };
      const hm = smooth(k.neckBase + 1.6, k.neckBase + 2.6, x);
      if (hm <= 0) return null;
      const xs = x - e.x, xb = k.billBase;
      // purple-black face; glossy green-purple crown and crest
      const upper = 1 - smooth(e.d - 0.28, e.d - 0.05, d);
      let cc = mixc(C('#2a2440'), C('#22463a'), upper * 0.9), irid = 0.35 + 0.5 * upper;
      // thin white lines: bill base over the eye to the crest tip, and from behind the eye along the lower crest
      const l1d = e.d - 0.36 + 0.03 * xs, l1 = smooth(0.06, 0.025, Math.abs(d - l1d)) * smooth(-7.2 * hs, -6.2 * hs, xs) * (1 - smooth(xb - e.x - 0.4, xb - e.x, xs));
      const l2d = e.d - 0.02 + 0.07 * Math.max(0, -xs - 0.6), l2 = smooth(0.055, 0.02, Math.abs(d - l2d)) * smooth(-6.8 * hs, -5.8 * hs, xs) * (1 - smooth(-0.9, -0.5, xs));
      // white throat; a broad spur curving up the cheek toward the eye, and a narrower bar up the side of the neck behind it
      const thr = smooth(2.0, 2.12, d) * smooth(k.neckBase + 2.4, k.neckBase + 3.0, x);
      const s1c = e.x - 1.15 * hs - 0.55 * (d - 1.5) * hs, s1 = smooth(0.34 * hs, 0.22 * hs, Math.abs(x - s1c)) * smooth(1.28, 1.4, d);
      const s2c = k.headStart + 0.1 * hs - 0.3 * (d - 1.6), s2 = smooth(0.2, 0.12, Math.abs(x - s2c)) * smooth(1.2, 1.32, d);
      const white = Math.min(1, Math.max(l1, l2, thr, s1, s2));
      cc = mixc(cc, C('#f2efe8'), white); irid *= 1 - white;
      // red eye ring
      const ed = Math.hypot(xs, (d - e.d) * e.ar), ring = smooth(0.7 * hs, 0.55 * hs, ed);
      cc = mixc(cc, C('#b8352a'), ring * 0.9); irid *= 1 - ring;
      return { c: cc, a: hm, irid, gloss: 0.25 + 0.2 * (1 - white), tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#5e5345', back: '#463f36', breast: '#685748', belly: '#f2f0ea', bellyD: 2.2, bellyX: 7, under: '#e0dbd2', underD: 1.5, rump: '#3b3631',
      preset: 'streak', dk: '#d8cfc2', neck: '#6c675f', neckK: 1,
      regions: {
        flank: { L: 2.0, W: 2.1, preset: 'scaled', fr: '#857560', frA: 0.4 }, back: { L: 1.6, W: 1.7, preset: 'plain', edgeA: 0.12 },
        breast: { L: 0.9, W: 1.0, preset: 'spotted', dk: '#d8cfc2', markW: 0.26, t0: 0.55, t1: 0.9, spotP: 1, markA: 0.75 },
        rump: { L: 1.3, W: 1.3, preset: 'plain' }, neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.06 },
      },
      face: { cheek: '#837e77', crown: '#4f4a44', throat: '#f0ede7', throatD: 2.0, crownD: 0.5 }, headStreak: 0.12,
      head: (x, d, th, c) => {
        const fm = D3.faceMarks(x, d, c, { eyeRing: { c: '#f4f2ec', r: 0.7 * hs, fill: true, tear: 3.4 } });
        const thr = c.smooth(1.95, 2.1, d) * c.smooth(k.neckBase + 2.4, k.neckBase + 3.0, x);
        if (!fm && thr < 0.01) return null;
        const a = fm ? fm.a : 0, cc = fm ? fm.c : c.C('#f0ede7');
        return { c: c.mixc(cc, c.C('#f0ede7'), thr * (1 - a)), a: Math.max(a, thr) };
      },
    });
    const UNDER = { prim: '#5a5855', primTip: '#484644', sec: '#5c5a57', secTip: '#c8c6c0', tert: '#5f5c58', gcov: '#625e59', gpc: '#55524e', cov: '#504c48', marg: '#3c3936', ax: '#6a655f' };
    D3.defineSpecies('wood_duck', {
      sizeIn: 19.5, hz: 6.5, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.2], tailBaseW: 5.4, tailLen, tailSpreadK: 0.8,
      eyeX: k.eyeX, eyeH: 0.47, eyeR: 0.44 * hs,
      wing: { ws, cs: 1.06, hand: 1.02, point: 0.0, tipRound: 1.4, gscT: 0.52 },
      plumage: {
        drake: {
          iriBody: [[0.1, 0.36, 0.22], [0.26, 0.1, 0.45]], iriWing: [[0.08, 0.2, 0.45], [0.22, 0.1, 0.42]],
          eye: '#b83a2a', feet: '#c9a24a',
          body: {
            zone: drakeZone, head: drakeHead, featherEnd: k.neckBase + 1.8,
            regions: {
              flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: 0.32, vermicF: 7, edgeA: 0.06 }, fbar: { L: 1.2, W: 1.4, preset: 'plain', edgeA: 0.05 },
              back: { L: 1.6, W: 1.7, preset: 'plain', edgeA: 0.1 }, rump: { L: 1.3, W: 1.3, preset: 'plain' }, maroon: { L: 1.2, W: 1.2, preset: 'plain', edgeA: 0.08 },
              belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 },
              breast: { L: 0.75, W: 0.8, preset: 'spotted', dk: '#efe8de', markW: 0.24, t0: 0.62, t1: 0.9, spotP: 1, markA: 0.85 },
              wbar: { L: 0.8, W: 1.0, preset: 'plain', pure: '#f4f2ec', edgeA: 0.04 }, kbar: { L: 0.8, W: 1.0, preset: 'plain', pure: '#141414' },
              head: { none: true },
            },
          },
          wing: {
            prim: '#4a4d50', primOV: '#626d78', primShaft: '#3a3c3e', pcov: '#33383a', cov: '#2f3433', covEdge: '#3b4442', marg: '#2b2f2f', alula: '#4a4d50', covIrid: 0.22,
            gsc: { base: '#2b3436', irid: 0.8, bands: [{ t0: 0.86, t1: 0.94, c: '#141414' }, { t0: 0.94, t1: 1.01, c: '#e6e4de' }] },
            sec: { base: '#283e5c', irid: 0.7, bands: [{ t0: 0.91, t1: 1.01, c: '#f2f0ea' }], outer: { n: 4, base: '#3a3e42', irid: 0.2, bands: [{ t0: 0.92, t1: 1.01, c: '#d9d7d1' }] } },
            tert: '#1f2a2a', tertOV: '#151c1c', u: UNDER,
          },
          tail: { shape: 'square', outer: '#2a2e2d', inner: '#222625', centre: '#1b1f1e', covert: '#262b2a', covertEdge: '#3a4240', covertGloss: 0.45 },
          bill: {
            base: '#c8574a', tip: '#c8574a', stripe: '#1b1b1b', ringU: 0.62, tipBlack: '#1b1b1b', baseRing: '#d8c45a', nail: '#111', lower: '#a8463c', gape: '#3a1a16',
            fn: (u, d, cc, h) => h.mixc(cc, h.hex('#efe6dc'), h.smooth(0.08, 0.14, u) * (1 - h.smooth(0.36, 0.44, u)) * h.smooth(0.5, 0.7, d) * (1 - h.smooth(1.35, 1.55, d))),
          },
        },
        hen: {
          bodyShape: mh.body, eye: '#3a2a20', feet: '#a99a6a', iriBody: [[0.04, 0.18, 0.1], [0.12, 0.06, 0.2]], iriWing: [[0.06, 0.14, 0.32], [0.16, 0.08, 0.3]],
          body: hen,
          wing: {
            prim: '#4a4d50', primOV: '#5d646c', primShaft: '#3a3c3e', pcov: '#3e3d3b', cov: '#3e3d3b', covEdge: '#4a4846', marg: '#383735', alula: '#4a4d50', covIrid: 0.3,
            gsc: { base: '#363a3a', irid: 0.5, bands: [{ t0: 0.94, t1: 1.01, c: '#e0ded8' }] },
            sec: { base: '#3a5280', irid: 0.8, bands: [{ t0: 0.91, t1: 1.01, c: '#f2f0ea' }], outer: { n: 4, base: '#3e3f42', irid: 0.1, bands: [{ t0: 0.92, t1: 1.01, c: '#d4d2cc' }] } },
            tert: '#3a3533', tertOV: '#2d2927', u: UNDER,
          },
          tail: { shape: 'square', outer: '#524d48', inner: '#4a4642', centre: '#423e3a', covert: '#4a4540', covertEdge: '#5d5750' },
          bill: { base: '#4d4f52', tip: '#454749', nail: '#1c1c1c', gape: '#222' },
        },
      },
    });
  })();
})(window);

/* Diving ducks: canvasback, redhead, lesser scaup. Chunkier bodies, legs set far back, small fast wings. */
(function (G) {
  'use strict';
  const D3 = G.D3;
  const tipX = m => m.bill[m.bill.length - 1][0];
  const PALE_U = { prim: '#b2b0ab', primTip: '#8a8883', sec: '#c4c2bd', secTip: '#c4c2bd', tert: '#d0cec9', gcov: '#e3e1db', gpc: '#c9c7c2', cov: '#eceae4', marg: '#9a968f', ax: '#f2f0ea' };
  const HIP = [-9.5, -2.8, 2.3];

  // shared diver drake: black chest, body colour, black stern, head handled by head()
  function diverDrakeZone(k, o) {
    return (x, d, th, c) => {
      const { smooth, mixc, wob, C } = c;
      const dors = 1 - smooth(0.85 + wob(x, th, 0.2), 1.15, d);
      let col = C(o.flank), reg = 'flank';
      const belly = smooth(2.3 + wob(x, th, 0.2), 2.65, d) * smooth(-14, -11, x); col = mixc(col, C(o.belly), belly); if (belly > 0.5) reg = 'belly';
      col = mixc(col, C(o.back), dors); if (dors > 0.5) reg = 'back';
      const bb = (o.bb || 6.6) + 1.1 * Math.sin(d) + wob(x, th, 1.0);
      const bm = smooth(bb - 0.35, bb + 0.35, x); col = mixc(col, C(o.breast), bm); if (bm > 0.5) reg = 'breast';
      const sx = o.sternX || -13.2, lift = 1.6 * (1 - smooth(0.4, 1.2, d));
      const stern = 1 - smooth(sx + wob(x, th, 0.7) + lift, sx + 0.5 + lift, x);
      col = mixc(col, C(o.stern), stern); if (stern > 0.5) reg = 'stern';
      const hx = o.headX == null ? k.ring - 0.6 : o.headX, headM = smooth(hx + wob(x, th, 0.5), hx + 0.8, x);
      col = mixc(col, C(o.head), headM); if (headM > 0.5) reg = 'head';
      return [col, 0, 0.16 + 0.2 * Math.max(stern, bm), reg];
    };
  }
  const diverRegions = (o) => Object.assign({
    flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: o.vermic == null ? 0.3 : o.vermic, vermicF: 7, edgeA: 0.06 },
    back: { L: 1.6, W: 1.7, preset: 'plain', vermic: o.vermicBack == null ? 0.38 : o.vermicBack, vermicF: 6 },
    belly: { L: 1.2, W: 1.3, preset: 'plain', edgeA: 0.05 },
    breast: { L: 1.0, W: 1.1, preset: 'plain', edgeA: 0.05, edgeK: 1.6 }, stern: { L: 1.1, W: 1.1, preset: 'plain', edgeA: 0.05, edgeK: 1.6 },
    head: { none: true },
  }, o.regions || {});

  // =====================================================================
  //  CANVASBACK
  // =====================================================================
  (function () {
    const hs = 1.02;
    const m = D3.morph({ headS: hs, headW: 0.9, headTop: 0.95, neckL: 1.12, neckW: 1.04, wedge: 1, crown: 0.35, nape: 0.05, billL: 1.3, billW: 0.72, billD: 1.0, billTipW: 0.85, billUp: -0.1, bodyW: 1.05, bodyD: 1.08, rearL: 0.85, rearD: 1.05 });
    const k = m.k, tailX = -15 + (-19.6 + 15) * 0.85, tailLen = 8.0;
    const ws = D3.wsFor(33, 21, tipX(m) - (tailX - tailLen));
    const drakeHead = (x, d, th, c) => {
      const { smooth, mixc, C } = c, e = c.eye;
      const hm = smooth(k.neckBase + 0.6, k.neckBase + 1.4, x);
      if (hm <= 0) return null;
      const front = smooth(e.x - 0.6 * hs, e.x + 0.9 * hs, x), cap = 1 - smooth(e.d - 0.5, e.d - 0.1, d);
      let cc = mixc(C('#542015'), C('#1a110e'), Math.max(front * 0.95, cap * smooth(k.headStart, e.x, x) * 0.8));
      return { c: cc, a: hm, irid: 0, gloss: 0.1, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#a9a39a', back: '#a19b92', breast: '#4f3f32', belly: '#e8e4dc', bellyD: 2.35, under: '#6e655c', underX: -13.8, underD: 1.1, rump: '#645b53',
      preset: 'plain', bb: 6.8, neck: '#7a6553', neckK: 1, neckX: k.neckBase + 1.2,
      regions: {
        flank: { L: 2.0, W: 2.1, preset: 'plain', vermic: 0.16, vermicF: 7, edgeA: 0.08 }, back: { L: 1.6, W: 1.7, preset: 'plain', vermic: 0.2, vermicF: 6, edgeA: 0.08 },
        breast: { L: 1.1, W: 1.2, preset: 'scaled', fr: '#8a7058', frA: 0.4 }, rump: { L: 1.3, W: 1.3, preset: 'plain' },
        under: { L: 1.0, W: 1.0, preset: 'plain', edgeA: 0.1 }, neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.06 },
      },
      face: { cheek: '#7d6a58', crown: '#655341', throat: '#8a7764', crownD: 0.45 }, headStreak: 0.06,
      head: (x, d, th, c) => D3.faceMarks(x, d, c, { ells: [{ c: '#94826e', x: c.eye.x + 0.2, d: c.eye.d + 0.15, rx: 0.9 * hs, rd: 0.18, a: 0.5, soft: 0.6 }] }),
    });
    D3.defineSpecies('canvasback', {
      sizeIn: 21, hz: 7.7, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.1], tailBaseW: 4.6, tailLen, hip: HIP, footSize: 1.25,
      eyeX: k.eyeX, eyeH: 0.5, eyeR: 0.4 * hs, stroke: [46, -34],
      wing: { ws, cs: 0.9, hand: 1.08, point: 0.1 },
      plumage: {
        drake: {
          eye: '#b8372a', feet: '#6f7a80',
          body: { zone: diverDrakeZone(k, { flank: '#d8d6d0', back: '#d2d0ca', belly: '#e6e4de', breast: '#1a1a1a', stern: '#1a1a1a', head: '#542015', bb: 6.8, sternX: -13.4, headX: k.neckBase + 0.6 }), head: drakeHead, featherEnd: k.ring - 0.4,
            regions: diverRegions({ vermic: 0.22, vermicBack: 0.28 }) },
          wing: {
            prim: '#6f6d69', primOV: '#62605c', primPale: { n: 6, c: '#a9a7a2', k: 0.55 }, pcov: '#8f8d88', cov: '#cfcdc7', covEdge: '#e2e0da', covEdgeA: 0.15, marg: '#c4c2bc', alula: '#6f6d69',
            gsc: { base: '#c9c7c1', bands: [] },
            sec: { base: '#bcbab4', bands: [], outer: { n: 4, base: '#9a9893', bands: [] } },
            tert: '#d6d4ce', tertOV: '#c9c7c1', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#45433f', inner: '#3b3a38', centre: '#33322f', covert: '#1a1a1a', covertEdge: '#262626' },
          bill: { base: '#1d1d1d', tip: '#1b1b1b', nail: '#101010', gape: '#151515' },
        },
        hen: {
          eye: '#3a2a20', feet: '#6f7a80', body: hen,
          wing: {
            prim: '#6a6661', primOV: '#5e5a56', primPale: { n: 6, c: '#9c9891', k: 0.5 }, pcov: '#7d7871', cov: '#8e8880', covEdge: '#a39d94', covEdgeA: 0.2, marg: '#878179', alula: '#6a6661',
            gsc: { base: '#9a948c', bands: [] },
            sec: { base: '#a9a59e', bands: [], outer: { n: 4, base: '#8e8a84', bands: [] } },
            tert: '#8e8880', tertOV: '#7f7a73', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#555049', inner: '#4a4642', centre: '#413d39', covert: '#6e655c', covertEdge: '#8a8178' },
          bill: { base: '#1d1d1d', tip: '#1b1b1b', nail: '#101010', gape: '#151515' },
        },
      },
    });
  })();

  // =====================================================================
  //  REDHEAD
  // =====================================================================
  (function () {
    const hs = 1.08;
    const m = D3.morph({ headS: hs, headW: 1.04, headTop: 1.04, neckL: 0.84, neckW: 1.12, forehead: 0.62, crown: 0.42, billL: 0.9, billW: 0.92, billD: 0.95, bodyW: 1.06, bodyD: 1.07, rearL: 0.85, rearD: 1.05 });
    const k = m.k, tailX = -15 + (-19.6 + 15) * 0.85, tailLen = 8.0;
    const ws = D3.wsFor(30, 19.5, tipX(m) - (tailX - tailLen));
    const drakeHead = (x, d, th, c) => {
      const { smooth, C } = c;
      const hm = smooth(k.neckBase + 0.9, k.neckBase + 1.7, x);
      if (hm <= 0) return null;
      return { c: C('#6e2c1a'), a: hm, irid: 0.04, gloss: 0.12, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#705e4d', back: '#5a4b3e', breast: '#634d3c', belly: '#e6e1d8', bellyD: 2.35, under: '#c4bbad', underX: -13.8, underD: 1.4, rump: '#5f5043',
      preset: 'scaled', fr: '#9a8068', frA: 0.3, bb: 6.8, neck: '#7d6550', neckK: 1, neckX: k.neckBase + 0.8,
      regions: { neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.06 }, under: { L: 1.0, W: 1.0, preset: 'plain', edgeA: 0.08 } },
      face: { cheek: '#857058', crown: '#664e3a', throat: '#a8937a', crownD: 0.48 }, headStreak: 0.05,
      head: (x, d, th, c) => D3.faceMarks(x, d, c, { billBase: k.billBase, eyeRing: { c: '#cfc5b6', r: 0.52 * hs, w: 0.1, a: 0.55 }, loral: { c: '#cdbfaa', w: 0.9 * hs, dLo: 0.5, dHi: 2.6, a: 0.55, soft: 0.45, softD: 0.3 } }),
    });
    D3.defineSpecies('redhead', {
      sizeIn: 19.5, hz: 8.0, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.1], tailBaseW: 4.6, tailLen, hip: HIP, footSize: 1.25,
      eyeX: k.eyeX, eyeH: 0.48, eyeR: 0.42 * hs, stroke: [46, -34],
      wing: { ws, cs: 0.92, hand: 1.08, point: 0.08 },
      plumage: {
        drake: {
          eye: '#d8b43a', feet: '#6f7a80',
          body: { zone: diverDrakeZone(k, { flank: '#7e7d79', back: '#71706c', belly: '#ebe9e3', breast: '#1a1a1a', stern: '#1a1a1a', head: '#6e2c1a', bb: 6.6, headX: k.neckBase + 0.9 }), head: drakeHead, featherEnd: k.ring - 0.4,
            regions: diverRegions({ vermic: 0.34, vermicBack: 0.4 }) },
          wing: {
            prim: '#5a5956', primOV: '#52514e', primOVfn: i => i < 5 ? '#8e8c87' : '#52514e', primPale: { n: 5, c: '#8e8c87', k: 0.95 }, pcov: '#62615d', cov: '#6b6a66', covEdge: '#777672', marg: '#666561', alula: '#5e5d5a',
            gsc: { base: '#6b6a66', bands: [] },
            sec: { base: '#8e8c87', bands: [{ t0: 0.86, t1: 1.01, c: '#4f4e4b' }] },
            tert: '#6b6a66', tertOV: '#62615d', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#575552', inner: '#4e4c49', centre: '#454340', covert: '#1a1a1a', covertEdge: '#262626' },
          bill: { base: '#8fa3b3', tip: '#8fa3b3', ring: '#ece9e2', ringU: 0.72, tipBlack: '#1b1b1b', nail: '#101010', lower: '#6f8090', gape: '#2a2a2a' },
        },
        hen: {
          eye: '#5a3f28', feet: '#6f7a80', body: hen,
          wing: {
            prim: '#77746f', primOV: '#5f5c58', primOVfn: i => i < 6 ? '#98958f' : '#5f5c58', primTip: '#4f4e4b', primPale: { n: 7, c: '#aaa7a0', k: 0.65 }, pcov: '#6f665c', cov: '#7a6f64', covEdge: '#8e8276', marg: '#74695e', alula: '#6a6560',
            gsc: { base: '#7a6f64', bands: [] },
            sec: { base: '#aeaca5', bands: [{ t0: 0.86, t1: 1.01, c: '#4f4e4b' }] },
            tert: '#6e6458', tertOV: '#62584d', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#625a52', inner: '#5a524b', centre: '#514a44', covert: '#6e5c4c', covertEdge: '#8a7866' },
          bill: { base: '#6f7b85', tip: '#6f7b85', ring: '#c9c6be', ringU: 0.72, tipBlack: '#1b1b1b', nail: '#101010', lower: '#59646d', gape: '#2a2a2a' },
        },
      },
    });
  })();

  // =====================================================================
  //  LESSER SCAUP
  // =====================================================================
  (function () {
    const hs = 1.1;
    const m = D3.morph({ headS: hs, headW: 0.94, neckL: 0.6, neckW: 1.14, crest: 1.0, crown: -0.06, forehead: -0.05, nape: -0.1, billL: 0.86, billW: 0.98, billD: 0.92, billTipW: 1.1, bodyW: 1.06, bodyD: 1.05, rearL: 0.85, rearD: 1.05 });
    const k = m.k, tailX = -15 + (-19.6 + 15) * 0.85, tailLen = 7.8;
    const ws = D3.wsFor(29, 16.5, tipX(m) - (tailX - tailLen));
    const drakeHead = (x, d, th, c) => {
      const { smooth, C } = c;
      const hm = smooth(k.ring - 0.6, k.ring + 0.2, x);
      if (hm <= 0) return null;
      return { c: C('#19181c'), a: hm, irid: 0.35, gloss: 0.18, tex: true };
    };
    const hen = D3.henBody(k, {
      flank: '#5c4e43', back: '#3d322b', breast: '#45362b', belly: '#ebe7df', bellyD: 2.35, under: '#665a4f', underX: -13.8, underD: 1.2, rump: '#322a24',
      preset: 'scaled', fr: '#76685c', frA: 0.3, bb: 6.6, neck: '#3a2e25', neckK: 1,
      regions: { neck: { L: 0.8, W: 0.85, preset: 'plain', edgeA: 0.06 }, under: { L: 1.0, W: 1.0, preset: 'plain', edgeA: 0.08 } },
      face: { cheek: '#36291f', crown: '#2c221b', throat: '#3d3025', crownD: 0.45 }, headStreak: 0.04,
      head: (x, d, th, c) => D3.faceMarks(x, d, c, { billBase: k.billBase, loral: { c: '#f2efe8', w: 0.75 * hs, dLo: 0.15, dHi: 2.75, a: 0.97, soft: 0.1, softD: 0.18 } }),
    });
    D3.defineSpecies('lesser_scaup', {
      sizeIn: 16.5, hz: 8.6, body: m.body, bill: m.bill,
      tailBase: [tailX, 1.1], tailBaseW: 4.6, tailLen, hip: HIP, footSize: 1.25,
      eyeX: k.eyeX, eyeH: 0.48, eyeR: 0.42 * hs, stroke: [46, -34],
      wing: { ws, cs: 0.9, hand: 1.08, point: 0.1 },
      plumage: {
        drake: {
          iriBody: [[0.08, 0.05, 0.14], [0.05, 0.1, 0.14]], iriWing: [[0.04, 0.12, 0.08], [0.06, 0.08, 0.1]],
          eye: '#e0c23a', feet: '#6f7a80',
          body: { zone: diverDrakeZone(k, { flank: '#e0ded8', back: '#a6a6a2', belly: '#f2f0ea', breast: '#1a1a1c', stern: '#1a1a1a', head: '#1c1b20', bb: 6.4 }), head: drakeHead, featherEnd: k.ring - 0.4,
            regions: diverRegions({ vermic: 0.17, vermicBack: 0.5 }) },
          wing: {
            prim: '#4d4b48', primOV: '#45433f', primTip: '#3a3936', primPale: { n: 6, c: '#9a9792', k: 0.6 }, pcov: '#45433f', cov: '#454441', covEdge: '#57554f', marg: '#3f3e3b', alula: '#4d4b48',
            gsc: { base: '#3f3e3c', bands: [] },
            sec: { base: '#efede7', bands: [{ t0: 0.86, t1: 1.01, c: '#2e2e2c' }], outer: { n: 3, base: '#a3a19c', bands: [{ t0: 0.86, t1: 1.01, c: '#3a3936' }] } },
            tert: '#3a3937', tertOV: '#2f2e2c', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#45433f', inner: '#3b3a38', centre: '#33322f', covert: '#1a1a1a', covertEdge: '#262626' },
          bill: { base: '#9fb2c2', tip: '#9fb2c2', nail: '#161616', lower: '#7d8f9e', gape: '#2a2a2a' },
        },
        hen: {
          eye: '#a88a3c', feet: '#6f7a80', body: hen,
          wing: {
            prim: '#4d4844', primOV: '#45403c', primTip: '#3a3632', primPale: { n: 6, c: '#8f8a84', k: 0.55 }, pcov: '#4a423b', cov: '#4f453c', covEdge: '#5f554b', marg: '#4a4038', alula: '#4d4844',
            gsc: { base: '#4a413a', bands: [] },
            sec: { base: '#ebe9e3', bands: [{ t0: 0.86, t1: 1.01, c: '#2e2e2c' }], outer: { n: 3, base: '#9a958f', bands: [{ t0: 0.86, t1: 1.01, c: '#3a3632' }] } },
            tert: '#4a413a', tertOV: '#3e3631', u: PALE_U,
          },
          tail: { shape: 'round', outer: '#504842', inner: '#4a423b', centre: '#423b35', covert: '#4a3d33', covertEdge: '#64554a' },
          bill: { base: '#6f7d88', tip: '#6f7d88', nail: '#161616', lower: '#5a6671', gape: '#2a2a2a' },
        },
      },
    });
  })();
})(window);




/* Sculpted decoys: a real moulded shape, not a stretched tube.
 * The decoy is modelled like a sculptor would block it out: a body, a full chest, a rump and an upswept
 * tail, two folded wings lying on the back with the primaries crossing over the rump, a short neck, a
 * head with cheeks, a long flat bill and a glass eye. Each part is a simple solid; they are blended
 * together (smooth union) into one signed distance field, so the joints are soft where a real decoy is
 * soft (chest into body) and crisp where it is moulded crisp (the edge of the folded wing).
 * The mesh is extracted from that field (surface nets). The paint is baked into a texture atlas with
 * three projections (body, head and neck, bill): every texel finds its point on the surface and is painted
 * from that 3D point and the part it belongs to, so the paint follows the moulding the way it does on a
 * real decoy. The paint also writes a height map (feather relief) and bakes in a little ambient occlusion.
 * Both the mesh (main thread) and the paint (paint workers) are built from the same field. */
(function (G) {
  'use strict';
  const D3 = G.D3, U = D3.util, smooth = U.smooth, clamp = U.clamp, lerp = U.lerp, hex = U.hex, mixc = U.mixc;
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

  // ---------- primitives ----------
  // rotation: yaw about y, then pitch about z (nose up = +), then roll about the part's own x
  function rotM(yaw, pitch, roll) {
    const cy = Math.cos(yaw * DEG), sy = Math.sin(yaw * DEG), cp = Math.cos(pitch * DEG), sp = Math.sin(pitch * DEG), cr = Math.cos(roll * DEG), sr = Math.sin(roll * DEG);
    // local -> world = Ry * Rz * Rx ; store world -> local (transpose)
    const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rz = [[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]], Rx = [[1, 0, 0], [0, cr, -sr], [0, sr, cr]];
    const mul = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
    const L = mul(mul(Ry, Rz), Rx);
    return [L[0][0], L[1][0], L[2][0], L[0][1], L[1][1], L[2][1], L[0][2], L[1][2], L[2][2]];
  }
  function Ell(c, r, yaw, pitch, roll) { return { t: 0, c, r, M: rotM(yaw || 0, pitch || 0, roll || 0) }; }
  function Cone(a, b, ra, rb) { return { t: 1, a, b, ra, rb }; }
  function toLocal(P, x, y, z, o) {
    const dx = x - P.c[0], dy = y - P.c[1], dz = z - P.c[2], M = P.M;
    o[0] = M[0] * dx + M[1] * dy + M[2] * dz; o[1] = M[3] * dx + M[4] * dy + M[5] * dz; o[2] = M[6] * dx + M[7] * dy + M[8] * dz; return o;
  }
  const L3 = [0, 0, 0];
  function sdPrim(P, x, y, z) {
    if (P.t === 0) {
      const q = toLocal(P, x, y, z, L3), r = P.r;
      const k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]), k1 = Math.hypot(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
      return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r[0], r[1], r[2]);
    }
    // round cone (capsule with two radii)
    const a = P.a, b = P.b, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
    const L2 = bx * bx + by * by + bz * bz, t = clamp((px * bx + py * by + pz * bz) / L2, 0, 1);
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - lerp(P.ra, P.rb, t);
  }
  const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

  // ---------- the model: parts blended in order ----------
  // part: { n: name, p: primitive, k: blend radius into what came before }
  function Model(parts, opt) {
    this.parts = parts; this.opt = opt || {};
    this.dist = new Float64Array(parts.length);
    // bounding spheres: a part far from the point can't change the blend, so it is skipped
    this.bs = parts.map(pt => { const P = pt.p; if (P.t === 0) return [P.c[0], P.c[1], P.c[2], Math.max(P.r[0], P.r[1], P.r[2])];
      return [(P.a[0] + P.b[0]) / 2, (P.a[1] + P.b[1]) / 2, (P.a[2] + P.b[2]) / 2, Math.hypot(P.b[0] - P.a[0], P.b[1] - P.a[1], P.b[2] - P.a[2]) / 2 + Math.max(P.ra, P.rb)]; });
  }
  // signed distance (mirror-symmetric about z = 0)
  Model.prototype.d = function (x, y, z) {
    z = Math.abs(z);
    const P = this.parts; let d = 1e9;
    for (let i = 0; i < P.length; i++) {
      const b = this.bs[i], lb = Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3];
      if (i && lb - d > P[i].k + 0.5) { this.dist[i] = 1e9; continue; }
      const di = sdPrim(P[i].p, x, y, z); this.dist[i] = di; d = i ? smin(d, di, P[i].k) : di;
    }
    return d;
  };
  // distance to the model without some parts (the body projection looks past the head and neck)
  Model.prototype.dSkip = function (x, y, z, skip) {
    z = Math.abs(z);
    const P = this.parts; let d = 1e9, first = true;
    for (let i = 0; i < P.length; i++) { if (skip.has(i)) continue; const di = sdPrim(P[i].p, x, y, z); d = first ? di : smin(d, di, P[i].k); first = false; }
    return d;
  };
  // which part a surface point belongs to (smallest own distance), after a call to d()
  Model.prototype.part = function () { let best = 0, bd = 1e9; for (let i = 0; i < this.dist.length; i++) if (this.dist[i] < bd) { bd = this.dist[i]; best = i; } return best; };
  Model.prototype.grad = function (x, y, z, o) {
    const e = 0.04; // tetrahedral differences: four samples instead of six
    const a = this.d(x + e, y - e, z - e), b = this.d(x - e, y - e, z + e), c = this.d(x - e, y + e, z - e), d = this.d(x + e, y + e, z + e);
    o[0] = a - b - c + d; o[1] = -a - b + c + d; o[2] = -a + b - c + d;
    const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return o;
  };
  // ambient occlusion from the field: how much solid sits just above the surface along the normal
  Model.prototype.ao = function (x, y, z, n) {
    let occ = 0, w = 1;
    for (let i = 1; i <= 3; i++) { const h = 0.5 * i; occ += w * Math.max(0, h - this.d(x + n[0] * h, y + n[1] * h, z + n[2] * h)); w *= 0.6; }
    return clamp(1 - occ * 0.55, 0, 1);
  };

  // ---------- charts: three projections packed side by side in one texture ----------
  // body: cylinder around the x axis (u = x, v = angle, seam underneath in the water)
  // head: sphere around the middle of the head and neck (u = latitude, v = longitude, seam at the back of the neck)
  // bill: cylinder around the bill (u = along it, v = angle)
  function makeCharts(o) {
    const B = o.bodyAxis, Hc = o.headC, Bl = o.billAxis;
    const bdir = [Math.cos(Bl.pitch * DEG), Math.sin(Bl.pitch * DEG), 0];
    return {
      U0: [0, 0.62, 0.9], U1: [0.62, 0.9, 1],
      // point -> [chart, u (0..1 inside the chart), v (turns)]
      body(x, y, z) { return [(x - B.x0) / (B.x1 - B.x0), Math.atan2(z, y - B.y) / TAU + 0.5]; },
      head(x, y, z) { const dx = x - Hc[0], dy = y - Hc[1], dz = z - Hc[2], r = Math.hypot(dx, dy, dz) || 1e-6; return [Math.asin(clamp(dy / r, -1, 1)) / Math.PI + 0.5, Math.atan2(dz, dx) / TAU + 0.5]; },
      bill(x, y, z) { const px = x - Bl.a[0], py = y - Bl.a[1], t = px * bdir[0] + py * bdir[1], ry = -px * bdir[1] + py * bdir[0]; return [t / Bl.len, Math.atan2(z, ry) / TAU + 0.5]; },
      // chart (u, v) -> a ray to march along to find the surface: origin, direction, start, end
      ray(ch, u, v, out) {
        const a = (v - 0.5) * TAU;
        if (ch === 0) { const x = lerp(B.x0, B.x1, u); out.o = [x, B.y, 0]; out.dir = [0, Math.cos(a), Math.sin(a)]; out.inside = false; out.r0 = 14; }
        else if (ch === 1) { const lat = (u - 0.5) * Math.PI; out.o = Hc.slice(); out.dir = [Math.cos(lat) * Math.cos(a), Math.sin(lat), Math.cos(lat) * Math.sin(a)]; out.inside = true; out.r0 = 12; }
        else { const t = u * Bl.len, cx = Bl.a[0] + bdir[0] * t, cy = Bl.a[1] + bdir[1] * t; out.o = [cx, cy, 0]; out.dir = [-bdir[1] * Math.cos(a), bdir[0] * Math.cos(a), Math.sin(a)]; out.inside = false; out.r0 = 4; }
        return out;
      },
      bdir,
    };
  }
  // find the surface along a chart ray. Outside-in rays return the outermost (visible) surface;
  // inside-out rays (head chart) return the first exit from the middle of the head.
  function hit(M, R) {
    const o = R.o, d = R.dir;
    if (!R.inside) {
      let t = R.r0;
      for (let i = 0; i < 80; i++) {
        const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t, s = R.skip ? M.dSkip(x, y, z, R.skip) : M.d(x, y, z);
        if (s < 0.004) return [x, y, z];
        t -= Math.max(s * 0.9, 0.01); if (t < 0) break;
      }
      return [o[0], o[1], o[2]];
    }
    let t = 0, prev = M.d(o[0], o[1], o[2]);
    for (let i = 0; i < 200; i++) {
      const tn = t + Math.max(Math.abs(prev) * 0.7, 0.02), x = o[0] + d[0] * tn, y = o[1] + d[1] * tn, z = o[2] + d[2] * tn, s = M.d(x, y, z);
      if (s >= 0) { // bisect the crossing
        let lo = t, hi = tn;
        for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (M.d(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) < 0) lo = m; else hi = m; }
        return [o[0] + d[0] * hi, o[1] + d[1] * hi, o[2] + d[2] * hi];
      }
      t = tn; prev = s; if (t > R.r0) break;
    }
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  }

  // ---------- mesh: naive surface nets ----------
  function buildMesh(S, h) {
    const M = S.sculpt.model, CH = S.sculpt.charts, chartOf = S.sculpt.chartOf;
    const bb = S.sculpt.bounds, x0 = bb[0], y0 = bb[1], z0 = 0;
    const nx = Math.ceil((bb[3] - x0) / h) + 1, ny = Math.ceil((bb[4] - y0) / h) + 1, nzh = Math.ceil(bb[5] / h) + 1;
    // grid is symmetric in z: sample z >= 0 only, mirror
    const nz = nzh * 2 - 1, zOff = nzh - 1;
    const F = new Float32Array(nx * ny * nz), id = (i, j, k) => (k * ny + j) * nx + i;
    for (let k = 0; k < nzh; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = M.d(x0 + i * h, y0 + j * h, k * h);
      F[id(i, j, zOff + k)] = v; F[id(i, j, zOff - k)] = v;
    }
    const P = (i, j, k) => [x0 + i * h, y0 + j * h, (k - zOff) * h];
    const cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), cid = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i;
    const vx = [], g = [0, 0, 0];
    const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const cv = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let neg = 0;
      for (let c = 0; c < 8; c++) { const q = corners[c]; cv[c] = F[id(i + q[0], j + q[1], k + q[2])]; if (cv[c] < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of edges) {
        if ((cv[a] < 0) === (cv[b] < 0)) continue;
        const t = cv[a] / (cv[a] - cv[b]), qa = corners[a], qb = corners[b];
        sx += qa[0] + (qb[0] - qa[0]) * t; sy += qa[1] + (qb[1] - qa[1]) * t; sz += qa[2] + (qb[2] - qa[2]) * t; n++;
      }
      let p = [x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, (k - zOff + sz / n) * h];
      for (let it = 0; it < 3; it++) { const d = M.d(p[0], p[1], p[2]); M.grad(p[0], p[1], p[2], g); p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d]; } // onto the surface
      cell[cid(i, j, k)] = vx.length; vx.push(p);
    }
    // quads across every grid edge with a sign change
    const tris = [];
    const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { // x edges
      const a = F[id(i, j, k)], b = F[id(i + 1, j, k)]; if ((a < 0) === (b < 0)) continue;
      quad(cell[cid(i, j - 1, k - 1)], cell[cid(i, j, k - 1)], cell[cid(i, j, k)], cell[cid(i, j - 1, k)], a < 0);
    }
    for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { // y edges
      const a = F[id(i, j, k)], b = F[id(i, j + 1, k)]; if ((a < 0) === (b < 0)) continue;
      quad(cell[cid(i - 1, j, k - 1)], cell[cid(i - 1, j, k)], cell[cid(i, j, k)], cell[cid(i, j, k - 1)], a < 0);
    }
    for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { // z edges
      const a = F[id(i, j, k)], b = F[id(i, j, k + 1)]; if ((a < 0) === (b < 0)) continue;
      quad(cell[cid(i - 1, j - 1, k)], cell[cid(i, j - 1, k)], cell[cid(i, j, k)], cell[cid(i - 1, j, k)], a < 0);
    }
    // chart per triangle (by its centre), vertices duplicated per chart; the seam in v is unwrapped per triangle
    const pos = [], nor = [], uv = [], idx = [], key = new Map();
    const vChart = vx.map(p => chartOf(p[0], p[1], p[2]));
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      const cx = (vx[a][0] + vx[b][0] + vx[c][0]) / 3, cy = (vx[a][1] + vx[b][1] + vx[c][1]) / 3, cz = (vx[a][2] + vx[b][2] + vx[c][2]) / 3;
      const ch = chartOf(cx, cy, cz);
      const fn = ch === 0 ? CH.body : ch === 1 ? CH.head : CH.bill;
      const uvs = [a, b, c].map(v => fn(vx[v][0], vx[v][1], vx[v][2]));
      const vmin = Math.min(uvs[0][1], uvs[1][1], uvs[2][1]), vmax = Math.max(uvs[0][1], uvs[1][1], uvs[2][1]);
      const wrap = vmax - vmin > 0.5;
      for (let q = 0; q < 3; q++) {
        const v = [a, b, c][q], u = uvs[q], vv = wrap && u[1] < 0.5 ? u[1] + 1 : u[1];
        const kk = v * 8 + ch * 2 + (wrap && u[1] < 0.5 ? 1 : 0);
        let ix = key.get(kk);
        if (ix == null) {
          ix = pos.length / 3; key.set(kk, ix);
          const p = vx[v]; pos.push(p[0], p[1], p[2]); M.grad(p[0], p[1], p[2], g); nor.push(g[0], g[1], g[2]);
          uv.push(lerp(CH.U0[ch], CH.U1[ch], clamp(u[0], 0.002, 0.998)), vv);
        }
        idx.push(ix);
      }
    }
    if (pos.length / 3 > 65535) throw new Error('decoy mesh too big: ' + pos.length / 3);
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint16Array(idx) };
  }
  D3.sculptMesh = buildMesh;

  // ---------- paint bake ----------
  function bakePaint(S, sex) {
    const sc = S.sculpt, M = sc.model, CH = sc.charts, pl = S.plumage[sex];
    const K = D3.TEXK || 1, W = Math.round(1024 * K), H = Math.round(512 * K);
    const alb = new Uint8Array(W * H * 4), mat = new Uint8Array(W * H * 4);
    const nz = U.makeNoise(hashStr(S.id + sex + 'sculpt')), R = {}, n = [0, 0, 0];
    const ctx = { nz, smooth, mixc, lerp, clamp, C: hex, M, S };
    for (let ch = 0; ch < 3; ch++) {
      const px0 = Math.round(CH.U0[ch] * W), px1 = Math.round(CH.U1[ch] * W);
      for (let py = 0; py < H; py++) {
        const v = (py + 0.5) / H;
        for (let px = px0; px < px1; px++) {
          const u = (px + 0.5 - px0) / (px1 - px0);
          CH.ray(ch, u, v, R); R.skip = ch === 0 ? sc.headIdx : null;
          const p = hit(M, R);
          M.d(p[0], p[1], p[2]); const part = sc.names[M.part()];
          M.grad(p[0], p[1], p[2], n);
          const r = pl.paint(p, n, part, ctx);   // { c: [r,g,b], gloss, h (0..1 relief), irid }
          const ao = M.ao(p[0], p[1], p[2], n), k = 0.62 + 0.38 * ao;
          const i = (py * W + px) * 4;
          alb[i] = clamp(r.c[0] * k, 0, 255); alb[i + 1] = clamp(r.c[1] * k, 0, 255); alb[i + 2] = clamp(r.c[2] * k, 0, 255); alb[i + 3] = 255;
          mat[i] = (r.irid || 0) * 255; mat[i + 1] = clamp(r.gloss == null ? 0.1 : r.gloss, 0, 1) * 255; mat[i + 2] = 0; mat[i + 3] = 128 + clamp(r.h || 0, -1, 1) * 60;
        }
      }
    }
    return { w: W, h: H, alb, mat };
  }

  D3.defineSculpt = function (id, def) {
    const parts = def.parts, names = parts.map(p => p.n);
    const model = new Model(parts), charts = makeCharts(def.charts);
    const headParts = new Set(def.headParts), billParts = new Set(def.billParts);
    const chartOf = (x, y, z) => { model.d(x, y, z); const n = names[model.part()]; return billParts.has(n) ? 2 : headParts.has(n) ? 1 : 0; };
    const S = {
      id, sculpt: { model, charts, names, chartOf, bounds: def.bounds, headIdx: new Set(names.map((n, i) => headParts.has(n) || billParts.has(n) ? i : -1).filter(i => i >= 0)) }, plumage: def.plumage, sizeIn: def.sizeIn || 18, modelLen: def.modelLen,
      shoulder: [0, -50, 0], hip: [0, 0, 0], wingTex: { r0: 0, r1: 1 }, noTail: true, bump: def.bump || 0.05,
      wingOutlines: () => [], body: null, bill: null,
    };
    S.paint = function (sex) {
      // one baked texture is all a sculpted decoy uses (each array is sent from the paint worker once)
      return { body: bakePaint(S, sex), iriBody: def.plumage[sex].iri || [[0, 0, 0], [0, 0, 0]], iriWing: [[0, 0, 0], [0, 0, 0]] };
    };
    D3.SPECIES[id] = S;
    return S;
  };
})(window);

/* Mallard decoys, sculpted. Proportions taken from full-body mallard decoys (product photos in the
 * kayakguys.com decoy articles): seen from the side the chest is the front of the decoy, the head sits
 * set back over the chest (its centre about a third of the way back from the chest front to the
 * shoulder) and only the bill reaches past the chest. The neck is short and thick. The folded wings lie
 * on the upper sides as raised panels, their tips cross over the rump, and the tail sweeps up.
 * Units: cm. x forward, y up, z to the side. The game puts the waterline at y = -2.6. */
(function (G) {
  'use strict';
  const D3 = G.D3, U = D3.util, smooth = U.smooth, clamp = U.clamp, lerp = U.lerp, hex = U.hex, mixc = U.mixc;
  const E = (c, r, yaw, pitch, roll) => ({ t: 0, c, r, M: rot(yaw || 0, pitch || 0, roll || 0) });
  const C2 = (a, b, ra, rb) => ({ t: 1, a, b, ra, rb });
  const DEG = Math.PI / 180;
  function rot(yaw, pitch, roll) {
    const cy = Math.cos(yaw * DEG), sy = Math.sin(yaw * DEG), cp = Math.cos(pitch * DEG), sp = Math.sin(pitch * DEG), cr = Math.cos(roll * DEG), sr = Math.sin(roll * DEG);
    const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rz = [[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]], Rx = [[1, 0, 0], [0, cr, -sr], [0, sr, cr]];
    const mul = (A, B) => A.map((r) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
    const L = mul(mul(Ry, Rz), Rx);
    return [L[0][0], L[1][0], L[2][0], L[0][1], L[1][1], L[2][1], L[0][2], L[1][2], L[2][2]];
  }
  const local = (P, p) => { const dx = p[0] - P.c[0], dy = p[1] - P.c[1], dz = Math.abs(p[2]) - P.c[2], M = P.M; return [M[0] * dx + M[1] * dy + M[2] * dz, M[3] * dx + M[4] * dy + M[5] * dz, M[6] * dx + M[7] * dy + M[8] * dz]; };

  const MALLARD = {
    body: E([-5.4, 1.6, 0], [14.9, 5.7, 8.3], 0, 2),
    chest: E([6.6, -0.3, 0], [7.0, 4.6, 6.7]),
    rump: E([-14.6, 2.8, 0], [6.8, 3.6, 5.2], 0, 12),
    tail: E([-20.6, 4.7, 0], [3.7, 0.65, 2.5], 0, 22),
    wing: E([-4.6, 4.1, 5.0], [12.0, 2.4, 3.4], 5, -5, 24),
    prim: E([-14.0, 5.1, 2.2], [4.8, 0.6, 1.8], 14, -8, 4),
    neck: C2([6.0, 1.6, 0], [7.0, 9.0, 0], 3.1, 2.4),
    head: E([7.9, 10.0, 0], [4.25, 2.7, 2.6], 0, 3),
    cheek: E([9.0, 9.45, 0.8], [2.7, 2.1, 2.1], 0, -6),
    bill: E([13.2, 8.9, 0], [3.8, 0.75, 1.5], 0, -11),
    eye: E([9.4, 10.45, 2.25], [0.46, 0.46, 0.46]),
  };
  // a part's pitch is kept so the bill helpers can follow its slope
  for (const k in MALLARD) if (MALLARD[k].t === 0) MALLARD[k].pitch = 0;
  MALLARD.bill.pitch = -11;

  function kit(P) {
    // ---------- the shape ----------
    const PARTS = [
      { n: 'body', p: P.body, k: 0 }, { n: 'chest', p: P.chest, k: 4.0 }, { n: 'rump', p: P.rump, k: 3.0 }, { n: 'tail', p: P.tail, k: 1.6 },
      { n: 'wing', p: P.wing, k: 0.7 }, { n: 'prim', p: P.prim, k: 0.5 }, { n: 'neck', p: P.neck, k: 2.2 }, { n: 'head', p: P.head, k: 1.4 },
      { n: 'cheek', p: P.cheek, k: 1.0 }, { n: 'bill', p: P.bill, k: 0.7 }, { n: 'eye', p: P.eye, k: 0.12 },
    ];
    const EYE = P.eye.c;
    const billTip = P.bill.c[0] + P.bill.r[0] * Math.cos(-P.bill.pitch * DEG);

    // ---------- paint helpers ----------
    // overlapping feathers in a (u, w) surface frame: u runs toward the head, rounded tips point back (-u).
    // returns { edge: the pale fringe at the tip, core: the dark centre, h: relief (a shingle step at each tip) }
    function feathers(c, u, w, L, Wd, seed) {
      const row = Math.floor(w / Wd), off = (row & 1) * 0.5 + c.nz(row * 1.7 + seed, 0.3) * 0.25;
      const cu = u / L + off, cell = Math.floor(cu), fx = cu - cell, ey = (w / Wd - row) * 2 - 1;
      const r = c.nz(row * 3.1 + seed, cell * 1.9);
      const t = fx - 0.22 * ey * ey - (r - 0.5) * 0.12;       // 0 at the rounded tip edge
      const tt = ((t % 1) + 1) % 1;
      return {
        edge: smooth(0.1, 0.0, tt) + smooth(0.92, 1.0, tt),
        core: smooth(0.18, 0.4, tt) * smooth(0.95, 0.65, tt) * smooth(0.95, 0.55, Math.abs(ey)),
        h: smooth(0.0, 0.3, tt) * 0.8 + 0.2 * smooth(0.6, 1.0, tt), r,
      };
    }
    // hen flank marks: dark V's (point toward the tail) inside each feather, rows that wander
    function chevrons(c, x, v, L, H) {
      v += (c.nz(x * 0.25, 3.3) - 0.5) * H * 0.8;
      const row = Math.floor(v / H), off = (row & 1) * 0.5 + c.nz(row * 1.9, 0.5) * 0.3;
      const cx = x / L + off, cell = Math.floor(cx), u = cx - cell, w = (v / H - row) * 2 - 1;
      const r1 = c.nz(row * 7.1 + 3, cell * 3.7), r2 = c.nz(row * 2.3, cell * 5.9 + 11);
      const tip = 0.18 + (r1 - 0.5) * 0.14, aw = Math.abs(w), arm = 0.55 + r2 * 0.2;
      const d1 = Math.abs(u - (tip + arm * aw * aw * 0.6 + arm * aw * 0.4)), d2 = Math.abs(u - (tip + 0.34 + arm * aw * 0.7));
      const lim = smooth(1.05, 0.8, aw), th1 = 0.13 + r2 * 0.05, th2 = 0.09 + r1 * 0.04;
      const shaft = smooth(0.12, 0.05, aw) * smooth(tip + 0.1, tip + 0.2, u) * smooth(0.95, 0.75, u) * 0.6;
      return { m: Math.max(smooth(th1, th1 * 0.5, d1), smooth(th2, th2 * 0.5, d2) * (0.4 + r1 * 0.6), shaft) * lim, edge: smooth(0.06, 0.0, u) + smooth(0.97, 1.0, u), h: smooth(0, 0.25, u) };
    }
    const dashes = (c, x, v, L, H) => {
      const row = Math.floor(v / H), off = (row & 1) * 0.5, cx = x / L + off, cell = Math.floor(cx), u = cx - cell - 0.5, w = (v / H - row) - 0.5;
      return smooth(0.26, 0.17, Math.hypot(u, w * 1.6)) * (0.6 + c.nz(row * 4.3, cell * 2.1 + 5) * 0.4);
    };
    // fine wavy grey lines (drake flanks and scapulars)
    const vermic = (c, a, b) => smooth(0.55, 0.95, Math.sin(a * 9 + c.nz(a * 0.8, b * 0.9) * 6 + Math.sin(b * 4.5) * 1.5)) * (0.6 + 0.4 * c.nz(a * 2, b * 2));
    // around-the-body coordinate: arc length (cm) from the top of the back
    const around = p => Math.atan2(Math.abs(p[2]), p[1] - 1.5) * 7.2;
    // the folded wing, in its own frame: u along it (front +), w around it (cm), a = angle (top +pi/2, out 0)
    function wingUV(p, Pp) { const q = local(Pp, p); const a = Math.atan2(q[1], q[2]); return { u: q[0], a, w: a * 2.6, q }; }
    const lum = (col, k) => col.map(v => v * k);

    function eyePaint(p, col, gl, iris) {
      const d = Math.hypot(p[0] - EYE[0], p[1] - EYE[1], Math.abs(p[2]) - EYE[2]);
      if (d > 0.62) return null;
      let e = mixc(iris || [58, 34, 16], [8, 6, 4], smooth(0.3, 0.14, d));            // brown glass, dark pupil
      const hl = smooth(0.16, 0.05, Math.hypot(p[0] - EYE[0] - 0.13, p[1] - EYE[1] - 0.16));
      e = mixc(e, [240, 240, 235], hl * 0.9);
      const a = smooth(0.6, 0.5, d);
      return { c: mixc(col, e, a), gloss: lerp(gl, 0.95, a), h: 0 };
    }
    // the bill: drake olive-yellow, hen orange with a dark saddle; a nail at the tip
    function billPaint(c, p, base, nail, saddle) {
      const x = p[0], y = p[1];
      let col = hex(base);
      const top = y > P.bill.c[1] - (x - P.bill.c[0]) * Math.tan(-P.bill.pitch * DEG) + 0.1;
      if (saddle) col = mixc(col, hex(saddle), smooth(0.3, 0.42, c.nz(x * 0.9, Math.abs(p[2]) * 1.3) * 0.5 + 0.25 + 0.3 * smooth(1.3, 0.4, Math.abs(p[2]))) * (top ? 1 : 0) * smooth(10.0, 11.0, x) * smooth(15.8, 14.6, x));
      col = mixc(col, hex(nail), smooth(billTip - 1.0, billTip - 0.7, x) * (top ? 1 : 0.4));
      col = mixc(col, lum(col, 0.7), smooth(0.25, 0.0, Math.abs(y - (P.bill.c[1] - (x - P.bill.c[0]) * Math.tan(-P.bill.pitch * DEG))) ) * 0.5); // the mouth line
      const nost = smooth(0.32, 0.18, Math.hypot(x - 11.6, (Math.abs(p[2]) - 0.55) * 1.4)) * (top ? 1 : 0); // nostril
      col = mixc(col, lum(col, 0.45), nost);
      return { c: col, gloss: 0.35, h: -nost * 0.6 };
    }
    // neck position from its base (0) to the head (1)
    const neckT = p => { const a = P.neck.a, b = P.neck.b, bx = b[0] - a[0], by = b[1] - a[1]; return ((p[0] - a[0]) * bx + (p[1] - a[1]) * by) / (bx * bx + by * by); };

    // ---------- drake ----------
    function drake(p, n, part, c) {
      const x = p[0], y = p[1], z = Math.abs(p[2]), C = hex;
      let col, gl = 0.1, h = 0, irid = 0;
      const greenHead = () => { // painted metallic green: darker at the back of the neck, lighter on the crown and cheek
        let g = mixc(C('#123d1f'), C('#2a6a37'), smooth(5.1, 10.1, x) * 0.6 + smooth(7.5, 10.5, y) * 0.3 + (c.nz(x * 0.5, y * 0.5) - 0.5) * 0.2);
        g = mixc(g, C('#0c2614'), smooth(6.1, 4.1, x) * 0.5);
        return g;
      };
      if (part === 'bill') return billPaint(c, p, '#cfae3c', '#7a6728', null);
      if (part === 'head' || part === 'cheek' || part === 'eye') { col = greenHead(); gl = 0.32; irid = 0.25; }
      else if (part === 'neck') {
        const t = y + (c.nz(z * 2, x) - 0.5) * 0.15 - (x - 6.6) * 0.25;   // ring slopes a little, lower at the front
        col = mixc(mixc(C('#32201b'), C('#3f2620'), c.nz(x, y)), greenHead(), smooth(4.85, 4.95, t));
        col = mixc(col, C('#e8e6df'), smooth(4.3, 4.4, t) * smooth(4.95, 4.85, t));          // the white ring
        gl = t > 4.9 ? 0.32 : 0.14; irid = t > 4.9 ? 0.25 : 0;
      } else if (part === 'chest' || (part === 'body' && x > 6.0 + 0.07 * (y - 1) * (y - 1))) {
        const front = smooth(0.25, 0.6, Math.abs(n[0])), f0 = feathers(c, x * 1.2, around(p), 1.2, 0.85, 3), f1 = feathers(c, -y * 1.2 + 30, p[2] + 20, 1.2, 0.85, 3);
        const f = { core: lerp(f0.core, f1.core, front), edge: lerp(f0.edge, f1.edge, front), h: lerp(f0.h, f1.h, front) };
        col = mixc(C('#3f2620'), C('#2e1c18'), smooth(3, -3, y));
        col = mixc(col, lum(col, 0.75), f.core * 0.35); col = mixc(col, lum(col, 1.25), f.edge * 0.25);
        h = f.h * 0.25; gl = 0.14;
      } else if (part === 'body') {
        const s = around(p);
        col = mixc(C('#bdbcb7'), C('#9a9994'), smooth(-0.5, -3.8, y));                             // pale grey flank, darker at the water
        col = mixc(col, lum(col, 0.8), vermic(c, y * 2.2, x * 0.7) * 0.16);
        col = mixc(col, C('#5e5246'), smooth(4.4, 5.6, y) * smooth(4.4, 3.0, z));                 // the back between the wings
        const f = feathers(c, x, s, 2.3, 1.5, 7); h = f.h * 0.35; col = mixc(col, lum(col, 1.08), f.edge * 0.4);
      } else if (part === 'rump') {
        const blk = smooth(-14.2, -15.2, x + (y - 2) * 0.35);
        col = mixc(mixc(C('#bdbcb7'), C('#9a9994'), smooth(-0.5, -3.8, y)), mixc(C('#151515'), C('#242322'), c.nz(x, y) * 0.5), blk);
        col = mixc(col, lum(col, 0.8), vermic(c, y * 2.2, x * 0.7) * 0.16 * (1 - blk));
        col = mixc(col, C('#e7e5df'), smooth(-13.7, -14.1, x + (y - 2) * 0.35) * smooth(-14.6, -14.2, x + (y - 2) * 0.35) * smooth(4.6, 3.6, y)); // white band in front of the black
        gl = 0.12;
      }
      else if (part === 'tail') {
        const q = local(P.tail, p);
        col = mixc(C('#e4e2dc'), C('#a8a59e'), smooth(0.5, 1.6, Math.abs(q[2])) * 0.3 + smooth(-1, -3.5, q[0]) * 0.4);
        col = mixc(col, C('#1a1a1a'), smooth(1.2, 2.4, q[0]) * smooth(0.0, 0.3, q[1]));          // black upper coverts at the base
        const f = feathers(c, -Math.abs(q[2]) * 1.2, q[0], 0.9, 1.4, 11); col = mixc(col, lum(col, 0.85), f.edge * 0.4); h = f.h * 0.5;
      } else if (part === 'wing' || part === 'prim') {
        const wg = wingUV(p, part === 'wing' ? P.wing : P.prim), u = wg.u;
        if (part === 'prim') {
          col = mixc(C('#2c2621'), C('#3d342c'), c.nz(u, wg.w)); const f = feathers(c, u, wg.w, 4.5, 0.9, 13);
          col = mixc(col, lum(col, 1.5), f.edge * 0.6); h = f.h;
        } else {
          // scapulars (front, pale grey-brown with fine lines) -> tertials (rear, long, dark brown with pale edges)
          const rear = smooth(1.5, -3.5, u);
          const fs = feathers(c, u, wg.w, 2.4, 1.3, 17), ft = feathers(c, u, wg.w, 5.8, 1.1, 19);
          let a = mixc(C('#a08b73'), C('#6a5a4c'), smooth(0.9, -0.2, wg.a)); a = mixc(a, lum(a, 0.85), fs.core * 0.25); a = mixc(a, C('#bfae96'), fs.edge * 0.25);
          let b = mixc(C('#57483c'), C('#2f2822'), ft.core * 0.5 + smooth(-4, -10, u) * 0.5); b = mixc(b, C('#9a8a76'), ft.edge * 0.5);
          col = mixc(a, b, rear); h = lerp(fs.h * 0.7, ft.h, rear);
          // speculum: blue with a white bar each side, along the lower rear edge of the wing
          const sp = smooth(-10.5, -9.6, u) * smooth(-1.4, -2.4, u), aa = wg.a;
          if (sp > 0) {
            const band = smooth(-1.2, -1.1, aa) * smooth(-0.15, -0.25, aa), t = (aa + 1.15) / 0.95;
            const blue = mixc(C('#2a3c96'), C('#4a2f8c'), smooth(0.3, 0.7, c.nz(u * 0.7, 2)) * 0.4);
            col = mixc(col, mixc(C('#e9e8e3'), blue, smooth(0.12, 0.2, t) * smooth(0.88, 0.8, t)), band * sp); gl = lerp(gl, 0.3, band * sp);
          }
          col = mixc(col, lum(col, 0.65), smooth(-1.2, -1.45, wg.a) * 0.6);                    // shadowed lower lip
        }
      } else col = C('#888888');
      const e = eyePaint(p, col, gl); if (e) return e;
      return { c: col, gloss: gl, h, irid };
    }

    // ---------- hen ----------
    function hen(p, n, part, c) {
      const x = p[0], y = p[1], z = Math.abs(p[2]), C = hex;
      let col, gl = 0.08, h = 0;
      const headCol = () => { // buff face with fine dark streaks, dark crown, a dark line through the eye, pale cheek and throat
        const toEye = Math.hypot(x - EYE[0], y - EYE[1]);
        let hc = mixc(C('#9a7f62'), C('#6b533b'), smooth(0.5, 0.85, c.nz(x * 3.4, y * 9 + z * 3)) * 0.65);
        hc = mixc(hc, C('#b39c80'), smooth(EYE[1] - 0.6, EYE[1] - 2.2, y) * smooth(7.1, 9.1, x) * 0.7);   // pale cheek and throat
        hc = mixc(hc, C('#4a3627'), smooth(EYE[1] + 0.9, EYE[1] + 1.6, y + (x - 8.1) * 0.12));          // dark crown
        const line = Math.abs((y - EYE[1]) - (x - EYE[0]) * 0.08);
        hc = mixc(hc, C('#4a3627'), smooth(0.33, 0.18, line) * smooth(5.1, 7.1, x));
        return hc;
      };
      if (part === 'bill') return billPaint(c, p, '#cc742f', '#2e2219', '#3b2c20');
      if (part === 'head' || part === 'cheek' || part === 'eye') col = headCol();
      else if (part === 'neck') {
        const t = neckT(p);
        const body = mixc(C('#7d634a'), C('#5c4632'), smooth(0.5, 0.85, c.nz(x * 3, y * 7)) * 0.8);
        col = mixc(body, headCol(), smooth(0.4, 0.62, t));
      } else if (part === 'body' || part === 'chest' || part === 'rump') {
        const s = around(p);
        col = mixc(C('#8a6b4b'), C('#9c7f5d'), smooth(1, -3.5, y));
        const low = clamp(smooth(-0.4, -2.4, y) + (part === 'chest' ? 0.8 : 0), 0, 1);
        // feathers flow back along the sides; on the chest and stern (facing forward/back) they flow down instead
        const front = smooth(0.25, 0.6, Math.abs(n[0]));
        const ch0 = chevrons(c, x, s, 2.1, 1.45), ch1 = chevrons(c, -y * 1.1 + 30, p[2] + 20, 2.1, 1.45);
        const ch = { m: lerp(ch0.m, ch1.m, front), edge: lerp(ch0.edge, ch1.edge, front), h: lerp(ch0.h, ch1.h, front) };
        const ds = lerp(dashes(c, x, s, 1.0, 0.75), dashes(c, -y * 1.1 + 30, p[2] + 20, 1.0, 0.75), front);
        col = mixc(col, C('#26190f'), (ch.m * (1 - low) + ds * low * 0.85) * 0.95);
        col = mixc(col, C('#a88d6d'), ch.edge * (1 - low) * 0.35);
        h = ch.h * (1 - low) * 0.5;
        if (part === 'rump') col = mixc(col, lum(col, 0.8), 0.4);
      } else if (part === 'tail') {
        const q = local(P.tail, p);
        col = mixc(C('#8a7258'), C('#cbbb9f'), smooth(-0.5, -3, q[0]) * 0.8 + smooth(1.2, 2.4, Math.abs(q[2])) * 0.4);
        const f = feathers(c, -Math.abs(q[2]) * 1.2, q[0], 0.9, 1.4, 11); col = mixc(col, C('#3a2a1e'), f.core * 0.5); h = f.h * 0.5;
      } else if (part === 'wing' || part === 'prim') {
        const wg = wingUV(p, part === 'wing' ? P.wing : P.prim), u = wg.u;
        if (part === 'prim') { col = mixc(C('#3a2c22'), C('#4d3c2e'), c.nz(u, wg.w)); const f = feathers(c, u, wg.w, 4.5, 0.9, 13); col = mixc(col, C('#a98d6c'), f.edge * 0.7); h = f.h; }
        else {
          const f = feathers(c, u, wg.w, lerp(2.2, 4.8, smooth(2, -4, u)), 1.25, 23), ch = chevrons(c, u + 7, wg.w + 3, 2.0, 1.3);
          col = mixc(C('#6b5039'), C('#4c3828'), smooth(0, -9, u) * 0.6 + f.core * 0.4);
          col = mixc(col, C('#2c1e15'), ch.m * 0.75);
          col = mixc(col, C('#b8996f'), f.edge * 0.75); h = f.h;
          const sp = smooth(-10.5, -9.6, u) * smooth(-1.4, -2.4, u), aa = wg.a;
          if (sp > 0) {
            const band = smooth(-1.2, -1.1, aa) * smooth(-0.15, -0.25, aa), t = (aa + 1.15) / 0.95;
            col = mixc(col, mixc(C('#e9e8e3'), C('#2b3d92'), smooth(0.12, 0.2, t) * smooth(0.88, 0.8, t)), band * sp); gl = lerp(gl, 0.3, band * sp);
          }
          col = mixc(col, lum(col, 0.65), smooth(-1.2, -1.45, wg.a) * 0.6);
        }
      } else col = C('#888888');
      const e = eyePaint(p, col, gl); if (e) return e;
      return { c: col, gloss: gl, h };
    }

    return { PARTS, EYE, billTip, drake, hen, local, feathers, chevrons, dashes, vermic, around, wingUV, lum, eyePaint, billPaint, P };
  }
  // build a decoy species from a shape (a copy of MALLARD with changes) and its two paint jobs
  function shapeFrom(base, ch) {
    const P = {};
    for (const k in base) { const q = base[k]; P[k] = q.t === 0 ? Object.assign({}, q, { c: q.c.slice(), r: q.r.slice() }) : Object.assign({}, q, { a: q.a.slice(), b: q.b.slice() }); }
    for (const k in ch || {}) { const v = ch[k]; P[k] = v.t != null ? Object.assign({ pitch: 0 }, v) : Object.assign(P[k], v); }
    return P;
  }
  function define(id, P, paints, iri) {
    const K = kit(P), b = P.bill, pitch = b.pitch || 0, bdir = [Math.cos(pitch * DEG), Math.sin(pitch * DEG)];
    const tailTip = P.tail.c[0] - P.tail.r[0] * Math.cos(22 * DEG);
    const billA = [b.c[0] - bdir[0] * (b.r[0] + 0.6), b.c[1] - bdir[1] * (b.r[0] + 0.6), 0];
    const plumage = {};
    for (const sex in paints) plumage[sex] = { paint: paints[sex](K), iri: iri && iri[sex] };
    D3.defineSculpt(id, {
      parts: K.PARTS, headParts: ['neck', 'head', 'cheek', 'eye'], billParts: ['bill'],
      charts: { bodyAxis: { x0: -25.5, x1: 15.0, y: 1.5 }, headC: [P.neck.b[0], (P.neck.a[1] + P.neck.b[1]) / 2 + 1.3, 0], billAxis: { a: billA, pitch, len: 2 * b.r[0] + 1.4 } },
      bounds: [-27, -7.5, -10, 22, 14.5, 10],
      sizeIn: 18, modelLen: K.billTip - tailTip, bump: 0.06, plumage,
    });
  }

  // The mallard decoys now come from Marcus's Blender models (see D3.defineModel below). The sculpted
  // mallard is kept under its own name: the divers are built from its shape, and it is a fallback.
  define('decoy_mallard_sculpt', MALLARD, { drake: K => K.drake, hen: K => K.hen }, { drake: [[0.05, 0.42, 0.16], [0.12, 0.16, 0.38]] });

  // ---------------- divers ----------------
  // Diving duck decoys ride lower, with a shorter tail held low, a rounder head and their own bills.
  const DIVER = shapeFrom(MALLARD, {
    tail: { c: [-20.2, 3.6, 0], r: [3.2, 0.6, 2.4] },
    rump: { c: [-14.4, 2.4, 0] },
    prim: { c: [-13.8, 4.8, 2.2] },
  });
  const SCAUP = shapeFrom(DIVER, {
    head: E([7.9, 10.1, 0], [4.1, 3.1, 2.75], 0, 6), cheek: E([8.9, 9.4, 0.8], [2.8, 2.3, 2.2], 0, -6),
    bill: Object.assign(E([12.7, 8.85, 0], [3.3, 0.72, 1.75], 0, -9), { pitch: -9 }),
  });
  const REDHEAD = shapeFrom(DIVER, {
    head: E([7.8, 10.3, 0], [3.9, 3.25, 2.75], 0, 8), cheek: E([8.8, 9.5, 0.8], [2.7, 2.3, 2.2], 0, -6),
    bill: Object.assign(E([12.6, 8.9, 0], [3.3, 0.72, 1.5], 0, -10), { pitch: -10 }),
  });
  // canvasback: the long wedge head, forehead running straight down into a long black bill
  const CANVAS = shapeFrom(DIVER, {
    head: E([8.2, 9.8, 0], [4.7, 2.7, 2.5], 0, -12), cheek: E([9.6, 9.0, 0.7], [2.9, 1.9, 2.0], 0, -16),
    bill: Object.assign(E([14.0, 8.05, 0], [4.0, 0.7, 1.15], 0, -22), { pitch: -22 }),
  });

  // diver drake: coloured head, black chest and stern, pale vermiculated sides and back
  const diverDrake = o => K => (p, n, part, c) => {
    const x = p[0], y = p[1], z = Math.abs(p[2]), C = hex, P = K.P;
    let col, gl = 0.1, h = 0, irid = 0;
    const headCol = () => mixc(mixc(C(o.head), C(o.head2 || o.head), smooth(6, 10, x) * 0.5 + (c.nz(x * 0.5, y * 0.5) - 0.5) * 0.3), lum(C(o.head), 0.7), smooth(6.0, 4.0, x) * 0.4);
    const lum = K.lum;
    if (part === 'bill') {
      const by = P.bill.c[1] - (x - P.bill.c[0]) * Math.tan(-P.bill.pitch * DEG), top = y > by + 0.05;
      let bc = C(o.bill);
      if (o.ring) bc = mixc(bc, C('#e8e6e0'), smooth(K.billTip - 1.6, K.billTip - 1.45, x) * smooth(K.billTip - 1.05, K.billTip - 1.2, x));
      bc = mixc(bc, C(o.nail), smooth(K.billTip - (o.ring ? 1.05 : 0.9), K.billTip - (o.ring ? 0.95 : 0.7), x) * (o.ring || top ? 1 : 0.5));
      return { c: bc, gloss: 0.35, h: 0 };
    }
    if (part === 'head' || part === 'cheek' || part === 'eye') { col = headCol(); gl = 0.3; irid = o.iri ? 0.3 : 0; }
    else if (part === 'neck') { const t = y - (x - 6.6) * 0.25; col = mixc(C('#141414'), headCol(), smooth(4.7, 4.9, t)); gl = 0.2; irid = o.iri && t > 4.8 ? 0.3 : 0; }
    else if (part === 'chest' || (part === 'body' && x > 6.0 + 0.07 * (y - 1) * (y - 1))) { col = mixc(C('#161616'), C('#232120'), c.nz(x, y) * 0.5); gl = 0.14; }
    else if (part === 'body') {
      col = mixc(C(o.flank), lum(C(o.flank), 0.85), smooth(-0.5, -3.8, y));
      col = mixc(col, lum(col, 0.62), K.vermic(c, y * 2.2, x * 0.7) * (o.vermFlank || 0.12));
      col = mixc(col, C(o.back), smooth(4.4, 5.6, y) * smooth(4.4, 3.0, z));
    } else if (part === 'rump' || part === 'tail') {
      const blk = part === 'tail' ? 1 : smooth(-13.6, -14.6, x + (y - 2) * 0.35);
      col = mixc(mixc(C(o.flank), lum(C(o.flank), 0.85), smooth(-0.5, -3.8, y)), mixc(C('#151515'), C('#242322'), c.nz(x, y) * 0.5), blk); gl = 0.12;
    } else if (part === 'wing' || part === 'prim') {
      const wg = K.wingUV(p, part === 'wing' ? P.wing : P.prim), u = wg.u;
      if (part === 'prim') { col = mixc(C('#2c2a28'), C('#3d3a37'), c.nz(u, wg.w)); const f = K.feathers(c, u, wg.w, 4.5, 0.9, 13); col = mixc(col, lum(col, 1.5), f.edge * 0.5); h = f.h; }
      else {
        const f = K.feathers(c, u, wg.w, lerp(2.4, 5.6, smooth(1.5, -3.5, u)), 1.2, 17);
        col = mixc(C(o.back), lum(C(o.back), 0.55), smooth(-2, -10, u) * 0.7);
        col = mixc(col, lum(col, 0.6), K.vermic(c, u * 1.6, wg.w * 1.2) * 0.45);
        col = mixc(col, lum(col, 1.2), f.edge * 0.35); h = f.h * 0.8;
        col = mixc(col, lum(col, 0.65), smooth(-1.2, -1.45, wg.a) * 0.6);
      }
    } else col = C('#888888');
    const e = K.eyePaint(p, col, gl, C(o.eye)); if (e) return e;
    return { c: col, gloss: gl, h, irid };
  };
  // diver hen: plain brown, darker back and head, pale flanks; scaup hens have a white face patch at the bill
  const diverHen = o => K => (p, n, part, c) => {
    const x = p[0], y = p[1], z = Math.abs(p[2]), C = hex, P = K.P, lum = K.lum;
    let col, gl = 0.08, h = 0;
    if (part === 'bill') return { c: mixc(C(o.bill), C(o.nail), smooth(K.billTip - 0.9, K.billTip - 0.7, x)), gloss: 0.3, h: 0 };
    if (part === 'head' || part === 'cheek' || part === 'eye' || part === 'neck') {
      col = mixc(C(o.head), lum(C(o.head), 0.85), smooth(0.5, 0.85, c.nz(x * 3, y * 8)) * 0.5);
      if (o.face) col = mixc(col, C(o.face), smooth(2.0, 1.5, Math.hypot(x - (P.bill.c[0] - P.bill.r[0] - 0.2), (y - P.bill.c[1]) * 0.8)));
      if (part === 'neck') col = mixc(C(o.body), col, smooth(4.5, 6.0, y));
    } else if (part === 'wing' || part === 'prim') {
      const wg = K.wingUV(p, part === 'wing' ? P.wing : P.prim), f = K.feathers(c, wg.u, wg.w, part === 'prim' ? 4.5 : lerp(2.4, 5.6, smooth(1.5, -3.5, wg.u)), 1.2, 23);
      col = mixc(C(o.back), lum(C(o.back), 0.7), f.core * 0.4 + smooth(-2, -10, wg.u) * 0.4); col = mixc(col, lum(C(o.body), 1.15), f.edge * 0.5); h = f.h;
      col = mixc(col, lum(col, 0.65), smooth(-1.2, -1.45, wg.a) * 0.6);
    } else {
      const s = K.around(p), front = smooth(0.25, 0.6, Math.abs(n[0]));
      const f0 = K.feathers(c, x, s, 2.0, 1.3, 7), f1 = K.feathers(c, -y * 1.1 + 30, p[2] + 20, 2.0, 1.3, 7);
      const f = { core: lerp(f0.core, f1.core, front), edge: lerp(f0.edge, f1.edge, front), h: lerp(f0.h, f1.h, front) };
      col = mixc(C(o.body), lum(C(o.body), 1.15), smooth(0, -3.5, y));
      col = mixc(col, C(o.back), smooth(4.0, 5.6, y) * smooth(4.6, 3.0, z));
      col = mixc(col, lum(col, 0.8), f.core * 0.35); col = mixc(col, lum(col, 1.18), f.edge * 0.4); h = f.h * 0.5;
      if (part === 'tail' || part === 'rump') col = mixc(col, lum(C(o.back), 0.9), part === 'tail' ? 0.7 : smooth(-13.6, -15.6, x) * 0.6);
    }
    const e = K.eyePaint(p, col, gl, C(o.eye)); if (e) return e;
    return { c: col, gloss: gl, h };
  };

  define('decoy_scaup', SCAUP, {
    drake: diverDrake({ head: '#101012', head2: '#141318', iri: true, flank: '#e9e8e3', back: '#a3a29d', vermFlank: 0.1, bill: '#8fa6ba', nail: '#151515', eye: '#e0bc2a' }),
    hen: diverHen({ body: '#6e5848', back: '#4f3f33', head: '#433429', face: '#eeece5', bill: '#6c7b88', nail: '#151515', eye: '#a88a3c' }),
  }, { drake: [[0.12, 0.05, 0.22], [0.04, 0.22, 0.1]] });
  define('decoy_canvasback', CANVAS, {
    drake: diverDrake({ head: '#6e2b16', head2: '#5a2312', flank: '#eeede8', back: '#e2e1dc', vermFlank: 0.08, bill: '#1b1b1b', nail: '#101010', eye: '#c0392b' }),
  });
  define('decoy_redhead', REDHEAD, {
    drake: diverDrake({ head: '#a03c1c', head2: '#8a3318', flank: '#a3a29e', back: '#8b8a86', vermFlank: 0.25, bill: '#93a8b8', nail: '#1b1b1b', ring: true, eye: '#e0bc2a' }),
    hen: diverHen({ body: '#8a6d53', back: '#6c5440', head: '#8a6c52', face: null, bill: '#6f7b85', nail: '#1b1b1b', eye: '#5a3f28' }),
  });
})(window);

/* Decoys from real 3D models (glTF binary, .glb), exported from Blender.
 * What the loader expects (and what Blender's glTF export gives with these settings): one mesh, one
 * primitive, POSITION + NORMAL + 16-bit indices, metres, Y up, bill toward +X, the flat bottom at y = 0.
 * The paint is either vertex colours (COLOR_0, linear, as glTF stores them) or, for the feathered decoys,
 * TEXCOORD_0 plus two pictures next to the .glb: the paint, and a relief sheet (red = height of the carved
 * feathers, green = gloss). Both sides of a decoy share the same half of the sheet.
 * Nothing is painted in the browser, so these load straight from files instead of going to the paint workers.
 * To change a decoy: replace its files in models/decoys/ and bump DECOY_V below (and ?v= in index.html). */
(function (G) {
  'use strict';
  const D3 = G.D3;
  // read a .glb into engine units: cm, x forward, y up, the waterline at y = -2.6 (where the game clips decoys)
  D3.parseGLB = function (buf, opt) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a .glb file');
    const jsonLen = dv.getUint32(12, true);
    const J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
    const binOff = 20 + jsonLen + 8; // the BIN chunk follows the JSON chunk
    const prim = J.meshes[0].primitives[0], A = prim.attributes;
    const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5126: Float32Array, 5123: Uint16Array, 5121: Uint8Array, 5125: Uint32Array };
    const read = i => {
      const ac = J.accessors[i], bv = J.bufferViews[ac.bufferView], T = TYPES[ac.componentType], n = SIZE[ac.type];
      const start = binOff + (bv.byteOffset || 0) + (ac.byteOffset || 0);
      if (bv.byteStride && bv.byteStride !== n * T.BYTES_PER_ELEMENT) throw new Error('interleaved .glb not supported');
      return { a: new T(buf.slice(start, start + ac.count * n * T.BYTES_PER_ELEMENT)), n, norm: !!ac.normalized, T };
    };
    const P = read(A.POSITION).a, N = read(A.NORMAL).a, C = A.COLOR_0 != null ? read(A.COLOR_0) : null, T = A.TEXCOORD_0 != null ? read(A.TEXCOORD_0).a : null, I = read(prim.indices).a;
    const cnt = P.length / 3, sink = opt.sink == null ? 3.5 : opt.sink;
    let x0 = 1e9, x1 = -1e9;
    const pos = new Float32Array(cnt * 3), col = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      const x = P[i * 3] * 100; x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      pos[i * 3] = x; pos[i * 3 + 1] = P[i * 3 + 1] * 100 - 2.6 - sink; pos[i * 3 + 2] = P[i * 3 + 2] * 100;
      for (let k = 0; k < 3; k++) {
        let v = C ? C.a[i * C.n + k] : 0.5;
        if (C && C.norm) v /= C.T === Uint16Array ? 65535 : 255;
        col[i * 3 + k] = v;
      }
    }
    if (I.length && cnt > 65535) throw new Error('decoy model too big for 16-bit indices');
    return { pos, nor: new Float32Array(N), col, uv: T || new Float32Array(cnt * 2), idx: I instanceof Uint16Array ? I : new Uint16Array(I), len: x1 - x0 };
  };
  // read a picture's pixels
  async function pixels(url) {
    const r = await fetch(url); if (!r.ok) throw new Error(url + ': ' + r.status);
    const bmp = await createImageBitmap(await r.blob());
    const w = bmp.width, h = bmp.height;
    const cv = G.document.createElement('canvas'); cv.width = w; cv.height = h;
    const c2 = cv.getContext('2d', { willReadFrequently: true }); c2.drawImage(bmp, 0, 0); if (bmp.close) bmp.close();
    return { w, h, px: c2.getImageData(0, 0, w, h).data };
  }
  // paint + relief sheet -> the two textures the renderer uses
  async function sheet(paintUrl, reliefUrl) {
    const [a, m] = await Promise.all([pixels(paintUrl), pixels(reliefUrl)]);
    if (a.w !== m.w || a.h !== m.h) throw new Error('decoy paint and relief must be the same size: ' + paintUrl);
    const mat = new Uint8Array(a.px.length);
    for (let i = 0; i < mat.length; i += 4) { mat[i + 1] = m.px[i + 1]; mat[i + 3] = m.px[i]; }
    return { w: a.w, h: a.h, alb: new Uint8Array(a.px.buffer), mat };
  }
  // a decoy species drawn from .glb files, one per sex: { drake: url, hen: url }
  // def.sheets (optional): { drake: [paint url, relief url], hen: [...] }
  D3.defineModel = function (id, def) {
    const S = {
      id, glb: def.files, sheets: def.sheets, sink: def.sink, gloss: def.gloss == null ? 0.25 : def.gloss, sizeIn: def.sizeIn || 18, modelLen: def.modelLen,
      shoulder: [0, -50, 0], hip: [0, 0, 0], wingTex: { r0: 0, r1: 1 }, noTail: true, bump: def.bump || 0,
      wingOutlines: () => [], body: null, bill: null, meshes: {},
    };
    S.paint = () => ({ iriBody: [[0, 0, 0], [0, 0, 0]], iriWing: [[0, 0, 0], [0, 0, 0]] });
    // fetch and read the model for one sex (main thread only)
    S.load = function (sex) {
      if (S.meshes[sex]) return S.meshes[sex];
      const full = u => new URL(u, (G.document && G.document.baseURI) || G.location.href).href, url = full(S.glb[sex]), sh = def.sheets && def.sheets[sex];
      const mesh = fetch(url).then(r => { if (!r.ok) throw new Error(url + ': ' + r.status); return r.arrayBuffer(); }).then(b => D3.parseGLB(b, { sink: S.sink }));
      return (S.meshes[sex] = Promise.all([mesh, sh ? sheet(full(sh[0]), full(sh[1])) : null])
        .then(([m, t]) => { if (t) { m.sheet = t; delete S.meshes[sex]; } return m; }, e => { delete S.meshes[sex]; throw e; })); // the pixels are big: keep them on the GPU only
    };
    D3.SPECIES[id] = S;
    return S;
  };
  /* Marcus's feathered decoys. All of them start from his Blender teal (teal_decoy_v3): the same carved back,
   * wings and tail, reshaped for each species' head, bill, neck and tail. len is the model's length in cm; on the
   * water the game sizes each decoy by its species' sizeIn (js/data/species.js), so teal sit smaller than mallards.
   * own: the drake and hen have their own meshes (the pintail's sprig, the mallard's curl). */
  const DECOY_V = '?v=2026122202', DIR = 'models/decoys/';
  const feathered = (sp, len, o) => {
    const f = n => DIR + n + DECOY_V, own = o && o.own;
    D3.defineModel('decoy_' + sp, {
      files: { drake: f(sp + (own ? '_drake' : '') + '_decoy.glb'), hen: f(sp + (own ? '_hen' : '') + '_decoy.glb') },
      sheets: { drake: [f(sp + '_drake.webp'), f(((o && o.relief) || 'relief_drake') + '.webp')], hen: [f(sp + '_hen.webp'), f('relief_hen.webp')] },
      modelLen: len, sink: len * 0.065, gloss: 0.1, bump: 0.05,
    });
  };
  feathered('mallard', 40, { own: true });
  feathered('gadwall', 37);
  feathered('green_winged_teal', 29, { relief: 'relief_teal' });
  feathered('blue_winged_teal', 31);
  feathered('northern_pintail', 43, { own: true });
  feathered('american_wigeon', 36);
  feathered('northern_shoveler', 37);
})(window);
