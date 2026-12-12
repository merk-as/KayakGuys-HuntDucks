/* Scene: the marsh around the blind, painted procedurally once per sky and screen size.
 *  - backdrop: sky with sun glow, clouds in perspective, a layered tree line and marsh edge, water that mirrors
 *    it all with wind ripples and (at dawn) a glitter path
 *  - a drifting cloud layer (tiles seamlessly)
 *  - reed and cattail clumps for the screen edges, and the camo kayak bow with its grass blind
 * Everything heavy is done in build(); the per-frame drawing only blits these canvases.
 */
(function (G) {
  'use strict';
  const { clamp, smooth, lerp, makeNoise, fbm } = G.D3.util;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const css = (c, a) => a == null ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const s01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // palettes per sky (sun az/el in radians relative to the view centre and horizon)
  const PAL = {
    dawn: { zen: [40, 60, 104], mid: [150, 128, 150], hz: [246, 198, 140], glow: [255, 220, 168], sun: { az: 0.36, el: 0.02 },
      cloudLit: [255, 190, 150], cloudDark: [96, 94, 124], cover: 0.40, cloudA: 0.9,
      treeFar: [92, 96, 118], treeNear: [38, 42, 50], mist: [214, 176, 160], marsh: [152, 118, 84], deep: [24, 32, 46], glitter: [255, 226, 170],
      hillFar: [150, 128, 146], hill: [98, 80, 92], fields: [170, 116, 82], grass: [188, 140, 90], grassLit: [236, 180, 122], grassDark: [104, 72, 52] },
    clear: { zen: [48, 104, 168], mid: [118, 166, 210], hz: [214, 230, 238], glow: [255, 252, 238], sun: { az: -1.25, el: 0.65 },
      cloudLit: [255, 255, 255], cloudDark: [176, 190, 206], cover: 0.4, cloudA: 0.92,
      treeFar: [104, 126, 124], treeNear: [42, 60, 46], mist: [200, 216, 220], marsh: [178, 158, 104], deep: [28, 50, 64],
      hillFar: [128, 146, 156], hill: [88, 98, 88], fields: [168, 146, 92], grass: [200, 162, 92], grassLit: [232, 200, 128], grassDark: [122, 94, 56] },
    overcast: { zen: [96, 104, 110], mid: [138, 146, 150], hz: [188, 193, 192], glow: null, sun: { az: 0.2, el: 0.5 },
      cloudLit: [186, 191, 192], cloudDark: [104, 112, 118], cover: 0.97, cloudA: 0.96,
      treeFar: [114, 124, 122], treeNear: [56, 66, 62], mist: [176, 182, 180], marsh: [140, 130, 102], deep: [42, 52, 56],
      hillFar: [140, 136, 146], hill: [104, 90, 94], fields: [172, 130, 80], grass: [192, 146, 82], grassLit: [218, 174, 104], grassDark: [122, 88, 52] },
  };

  function skyColor(p, el, az) {
    const t = clamp(el / 0.6, 0, 1);
    let c = t < 0.3 ? mix(p.hz, p.mid, s01(t / 0.3)) : mix(p.mid, p.zen, s01((t - 0.3) / 0.7));
    if (p.glow) {
      const dist = Math.hypot((az - p.sun.az) * 0.85, el - p.sun.el);
      const g = 0.6 * Math.exp(-dist / 0.2) + 0.4 * Math.exp(-dist / 0.05) + 0.12 * Math.exp(-dist / 0.7);
      c = mix(c, p.glow, clamp(g, 0, 1));
    }
    return c;
  }

  // cloud density at a screen pixel, in perspective on a flat deck; tiles across `tile` pixels
  function cloudField(nz, nz2, p, x, el, FX, W, tile) {
    const e = el + 0.025;
    const den = (xx) => {
      const az = (xx - W * 0.5) / FX, u = az / e * 0.55, v = 1 / e;
      const wx = fbm(nz2, u * 0.7, v * 0.35, 3) * 1.4;
      return fbm(nz, u * 0.9 + wx, v * 0.55 + wx * 0.4, 5);
    };
    const w = x / tile, n = den(x) * (1 - w) + den(x - tile) * w;
    const c = p.cover;
    return smooth(1 - c - 0.06, 1 - c + 0.22, n) * smooth(0.0, 0.07, el);
  }

  function build(sky, W, H, DPR, HZ, FX, FY, EYE) {
    const p = PAL[sky] || PAL.dawn, nz = makeNoise(11 + sky.length), nz2 = makeNoise(29), nz3 = makeNoise(57);
    const Q = Math.max(1, DPR * 0.5), QC = Q * 0.6;    // working resolutions for the soft parts
    const w = Math.ceil(W * Q), h = Math.ceil(H * Q), hz = HZ * Q, hzi = Math.floor(hz);
    const sunX = W * 0.5 + p.sun.az * FX;
    const fadeLow = el => smooth(0.045, 0.11, el);   // clouds thin out toward the horizon (they'd sit behind the trees)

    // ---- clouds layer: wider than the screen so it can drift and wrap ----
    const CW = Math.ceil(W * 1.6), cw = Math.ceil(CW * QC), chh = Math.ceil(HZ * QC);
    const cl = mk(cw, chh), cg = cl.getContext('2d'), cimg = cg.createImageData(cw, chh), CD = cimg.data;
    for (let py = 0; py < chh; py++) {
      const el = (HZ - (py + 0.5) / QC) / FY, fl = fadeLow(el);
      if (fl <= 0.001) continue;
      for (let px = 0; px < cw; px++) {
        const x = (px + 0.5) / QC, d = cloudField(nz, nz2, p, x, el, FX, W, CW) * fl;
        if (d < 0.004) continue;
        // lighting: thinner toward the sun means a lit edge; a low sun lights the undersides
        const toward = p.glow ? cloudField(nz, nz2, p, x + Math.sign(p.sun.az) * 7, el + (p.sun.el < 0.2 ? -0.014 : 0.01), FX, W, CW) * fl : d;
        let lit = clamp(0.55 + (d - toward) * 3.2 - d * 0.25, 0, 1);
        if (sky === 'overcast') lit = clamp(0.62 - (d - 0.6) * 0.6 + (fbm(nz3, x * 0.01, el * 9, 3) - 0.5) * 0.7, 0, 1);
        let c = mix(p.cloudDark, p.cloudLit, lit);
        const az = (x - W * 0.5) / FX;
        if (p.glow) { const dist = Math.hypot((az - p.sun.az) * 0.85, el - p.sun.el); c = mix(c, p.glow, clamp(0.5 * Math.exp(-dist / 0.25), 0, 0.6)); }
        c = mix(c, skyColor(p, el, az), clamp(1 - el / 0.16, 0, 1) * 0.55); // distant clouds melt into the horizon haze
        const i = (py * cw + px) * 4; CD[i] = c[0]; CD[i + 1] = c[1]; CD[i + 2] = c[2]; CD[i + 3] = clamp(d * p.cloudA, 0, 1) * 255;
      }
    }
    cg.putImageData(cimg, 0, 0);

    // ---- sky (no clouds; those drift on their own layer) ----
    const base = mk(w, h), g = base.getContext('2d'), img = g.createImageData(w, h), D = img.data, Rd = rng(5);
    for (let py = 0; py <= hzi; py++) {
      const el = (HZ - (py + 0.5) / Q) / FY;
      for (let px = 0; px < w; px++) {
        const az = ((px + 0.5) / Q - W * 0.5) / FX, c = skyColor(p, el, az), i = (py * w + px) * 4, dz = (Rd() - 0.5) * 2.2;
        D[i] = c[0] + dz; D[i + 1] = c[1] + dz; D[i + 2] = c[2] + dz; D[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // a copy with the clouds in, for the reflection
    const refl = mk(w, h), rg = refl.getContext('2d');
    rg.drawImage(base, 0, 0); rg.drawImage(cl, 0, 0, w * QC / Q, chh, 0, 0, w, hz);

    // ---- marsh flats from the horizon to the open water (its near edge ~50 yd out) ----
    const yF0 = HZ - 1.5, yN = HZ + EYE * FY / 50, mTop = Math.floor(yF0 * Q), mH = Math.ceil(yN * Q) + 1 - mTop;
    const marshC = mk(w, mH), mc = marshC.getContext('2d');
    {
      const mi = mc.createImageData(w, mH), M = mi.data;
      for (let py = 0; py < mH; py++) {
        const y = (mTop + py + 0.5) / Q, f = clamp((y - yF0) / (yN - yF0), 0, 1), s = 0.05 + f * f * 0.95;
        const baseC = mix(mix(p.grass, p.hz, 0.6 * Math.pow(1 - f, 2.2)), p.grassDark, 0.08 * f);
        for (let px = 0; px < w; px++) {
          const x = (px + 0.5) / Q, n = fbm(nz3, x * 0.012 / s + 40, y * 0.8 / s, 4), n2 = fbm(nz2, x * 0.05 / s, y * 2.4 / s, 2);
          let c = n > 0.5 ? mix(baseC, p.grassLit, clamp((n - 0.5) * 2.6, 0, 0.75) * (0.4 + 0.6 * f)) : mix(baseC, p.grassDark, clamp((0.5 - n) * 2.4, 0, 0.7) * (0.35 + 0.65 * f));
          c = mix(c, p.grassDark, clamp((n2 - 0.62) * 3, 0, 0.35) * f); // streaks and clumps up close
          const i = (py * w + px) * 4; M[i] = c[0]; M[i + 1] = c[1]; M[i + 2] = c[2]; M[i + 3] = 255;
        }
      }
      mc.putImageData(mi, 0, 0);
      mc.save(); mc.scale(Q, Q); mc.translate(0, -mTop / Q);
      const RM = rng(sky.length * 131 + 7), water = (f) => mix(mix(p.hz, p.mid, 0.25), [255, 255, 255], 0.12 - 0.08 * f);
      // winding channels and pools: thin slivers far off, wider nearer the open water
      for (let i = 0; i < 14; i++) {
        const f = Math.pow(RM(), 0.7), cy = lerp(yF0 + 1.5, yN - 4, f), th = lerp(0.3, 3.4, f * f) * (0.6 + RM() * 0.7);
        const x0 = RM() * W * 1.1 - W * 0.15, x1 = x0 + W * (0.15 + RM() * 0.45), wv = RM() * 10;
        const top = [], bot = [];
        for (let x = x0; x <= x1; x += 2) { const u = (x - x0) / (x1 - x0), e = Math.pow(Math.sin(Math.PI * u), 0.55), dy = (fbm(nz3, x * 0.02 + wv, 5.5, 2) - 0.5) * th * 2.5;
          top.push([x, cy + dy - th * e]); bot.push([x, cy + dy + th * 0.45 * e]); }
        mc.beginPath(); top.forEach(([x, y], k) => k ? mc.lineTo(x, y) : mc.moveTo(x, y)); for (let k = bot.length - 1; k >= 0; k--) mc.lineTo(bot[k][0], bot[k][1]); mc.closePath();
        mc.fillStyle = css(water(f)); mc.fill();
        mc.strokeStyle = css(p.grassDark, 0.55); mc.lineWidth = 0.5 + f * 0.6; // the far bank's shadow
        mc.beginPath(); top.forEach(([x, y], k) => k ? mc.lineTo(x, y) : mc.moveTo(x, y)); mc.stroke();
      }
      // dark clumps of brush out on the flats
      for (let i = 0; i < 14; i++) { const f = Math.pow(RM(), 0.7), x = RM() * W, y = lerp(yF0 + 1, yN - 2, f), r = lerp(0.4, 2.8, f * f) * (0.6 + RM());
        mc.fillStyle = css(mix(p.treeNear, p.grassDark, 0.4), 0.75); mc.beginPath(); mc.ellipse(x, y - r * 0.5, r * 1.6, r * 0.8, 0, 0, Math.PI * 2); mc.fill(); }
      // the near edge: a ragged wall of grass blades standing over a shadowed waterline
      mc.fillStyle = css(p.grassDark, 0.7); mc.fillRect(0, yN - 1.2, W, 2.2);
      for (let x = 0; x < W; x += 0.55) {
        const hh = (2 + 9 * Math.pow(fbm(nz3, x * 0.035, 3.3, 3), 1.6)) * (H / 844) * (0.5 + RM() * 0.9), lean = (RM() - 0.5) * 2.2;
        mc.strokeStyle = css(mix(p.grassDark, p.grassLit, Math.pow(RM(), 0.8)), 0.9); mc.lineWidth = 0.45 + RM() * 0.45;
        mc.beginPath(); mc.moveTo(x, yN + 0.6); mc.quadraticCurveTo(x + lean * 0.2, yN - hh * 0.6, x + lean, yN - hh); mc.stroke();
      }
      mc.restore();
    }

    // ---- far shore: hills, tree line and the marsh (drawn on both canvases) ----
    const shore = gg => {
      const R = rng(sky.length * 977 + 13);
      gg.save(); gg.scale(Q, Q);
      // crowns are clusters of small blobs (leafy, broken edges); conifers are stacked ragged tiers
      const sunSide = Math.sign(p.sun.az) || 1;
      const treeBand = (yBase, col, hMin, hMax, density, x0, x1, conifer, lit) => {
        gg.fillStyle = css(col);
        gg.beginPath(); gg.moveTo(x0, yBase + 2);
        for (let x = x0; x <= x1; x += 1.5) gg.lineTo(x, yBase - hMin * (0.6 + 0.4 * fbm(nz3, x * 0.02, 3.3, 2)) - 1.2 * fbm(nz3, x * 0.4, 7.1, 2));
        gg.lineTo(x1, yBase + 2); gg.closePath(); gg.fill();
        const n = Math.round((x1 - x0) * density), tops = [];
        for (let i = 0; i < n; i++) {
          const x = lerp(x0, x1, R()), r = lerp(hMin * 0.35, hMax * 0.45, Math.pow(R(), 1.6)), top = yBase - hMin * 0.5 - r * (1.1 + R() * 0.8);
          if (conifer && R() < conifer) {
            const tiers = 5 + Math.floor(R() * 3), hgt = yBase - (top - r * 1.1);
            for (let j = 0; j < tiers; j++) {
              const f = j / tiers, ty = top - r * 1.1 + hgt * f, tw = r * (0.18 + 0.5 * (f + 1 / tiers)) * (0.85 + R() * 0.3);
              gg.beginPath(); gg.moveTo(x, ty); gg.lineTo(x - tw, ty + hgt / tiers * 1.5); gg.lineTo(x + tw, ty + hgt / tiers * 1.5); gg.closePath(); gg.fill();
            }
            gg.fillRect(x - r * 0.08, top, r * 0.16, yBase - top);
          } else {
            const cy = top + r * 0.4, rw = r * (0.8 + R() * 0.5), k = 6 + Math.floor(R() * 6);
            gg.fillRect(x - r * 0.45, cy, r * 0.9, yBase - cy);
            for (let j = 0; j < k; j++) {
              const a = R() * Math.PI * 2, d = Math.sqrt(R());
              gg.beginPath(); gg.arc(x + Math.cos(a) * d * rw * 0.7, cy + Math.sin(a) * d * r * 0.6, r * (0.3 + R() * 0.32), 0, Math.PI * 2); gg.fill();
            }
            tops.push([x, cy, rw, r]);
          }
        }
        // sun-side light on the nearer crowns, so the tree line has some form
        if (lit) {
          gg.fillStyle = css(lit, 0.2);
          for (const [x, cy, rw, r] of tops) for (let j = 0; j < 9; j++) {
            const a = -Math.PI / 2 + sunSide * (0.2 + R() * 1.0), d = 0.25 + R() * 0.4;
            gg.beginPath(); gg.arc(x + Math.cos(a) * rw * d, cy + Math.sin(a) * r * d * 0.9, r * (0.1 + R() * 0.14), 0, Math.PI * 2); gg.fill();
          }
        }
      };
      gg.restore();
      gg.drawImage(marshC, 0, mTop);
      gg.save(); gg.scale(Q, Q);
      const hm = gg.createLinearGradient(0, HZ - H * 0.025, 0, HZ + 3);
      hm.addColorStop(0, css(p.mist, 0)); hm.addColorStop(1, css(p.mist, sky === 'clear' ? 0.3 : 0.45));
      gg.fillStyle = hm; gg.fillRect(0, HZ - H * 0.025, W, H * 0.025 + 3);
      gg.restore();

    };
    shore(g); shore(rg);

    // ---- water: mirror sky, clouds and shore with ripples; darker and less reflective up close ----
    const src = rg.getImageData(0, 0, w, h).data, out = g.getImageData(0, 0, w, h), O = out.data;
    const R2 = rng(77), yNq = yN * Q, yNi = Math.floor(yNq);
    for (let py = yNi; py < h; py++) {
      const y = (py + 0.5) / Q, q = clamp((y - HZ) / (H - HZ), 0, 1);
      const R0 = lerp(0.92, 0.3, Math.pow(q, 0.55));
      const amp = (1.2 + 26 * q * q) * Q, fx = 0.012 / (0.06 + q), fy = 0.05 / (0.02 + q);
      for (let px = 0; px < w; px++) {
        const x = (px + 0.5) / Q;
        const rip = fbm(nz, x * fx, y * fy, 3) - 0.5;
        const yr = Math.round(2 * yNq - py - 1 + rip * 1.5 * Q * (0.3 + q)), xs1 = Math.round(px + rip * amp), xs2 = Math.round(px - rip * amp * 0.6 + 1);
        const a = (clamp(yr, 0, yNi - 1) * w + clamp(xs1, 0, w - 1)) * 4, b = (clamp(yr - 1, 0, yNi - 1) * w + clamp(xs2, 0, w - 1)) * 4;
        let c = [(src[a] + src[b]) * 0.5, (src[a + 1] + src[b + 1]) * 0.5, (src[a + 2] + src[b + 2]) * 0.5];
        c = mix(p.deep, mix(c, p.deep, 0.12), R0);
        const st = fbm(nz2, x * 0.003 / (0.15 + q), y * 0.18 / (0.05 + q * 0.6), 3);
        const k = 1 + (st - 0.5) * (0.22 + 0.1 * q) + (R2() - 0.5) * 0.015;
        c = [c[0] * k, c[1] * k, c[2] * k];
        if (p.glow && p.sun.el < 0.2) { // glitter path under a low sun
          const dxs = Math.abs(x - sunX) / (W * (0.05 + 0.22 * q)), path = Math.exp(-dxs * dxs);
          const sp = nz3(x * 0.25 / (0.1 + q), y * 2.2 / (0.05 + q));
          if (sp > 0.8) c = mix(c, p.glitter, clamp(path * (sp - 0.8) * 4 * (0.8 - q * 0.4), 0, 1));
          c = mix(c, p.glitter, path * 0.08 * (1 - q));
        }
        const i = (py * w + px) * 4; O[i] = c[0]; O[i + 1] = c[1]; O[i + 2] = c[2]; O[i + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    // ---- grass points running out from the sides, between the decoys and the far marsh ----
    const mainSide = sky === 'clear' ? 1 : -1;
    const points = [[-mainSide, 44, 0.24, 0.62], [mainSide, 30, 0.34, 0.95]].map(([side, Zw, lenF, hY], j) => {
      const y = HZ + EYE * FY / Zw, len = W * lenF, hh = hY * FY / Zw;
      const edge = u => y - hh * 0.2 * Math.sin(Math.PI * u * 0.5);                // waterline, rising a little toward the tip
      const top = u => edge(u) - hh * Math.pow(1 - u, 0.7) * (0.75 + 0.25 * fbm(nz3, u * 6 + j * 3, 2.2, 2));
      const X = u => side < 0 ? -4 + u * (len + 4) : W + 4 - u * (len + 4);
      return { side, len, edge, top, X, j };
    });
    for (const pt of points) {
      const RP = rng(sky.length * 53 + 5 + pt.j * 17), n = Math.round(pt.len * 2.6);
      g.save(); g.scale(Q, Q);
      const blades = (refl) => {
        for (let k = 0; k < n; k++) {
          const u = Math.pow(RP(), 1.15), x = pt.X(u) + (RP() - 0.5) * 3, y0 = pt.edge(u) + 0.5, hh = (pt.edge(u) - pt.top(u)) * (0.45 + RP() * 0.75) + 1.5;
          const lean = (RP() - 0.5) * hh * 0.5 - pt.side * hh * 0.12 * RP();
          const col = mix(p.grassDark, p.grassLit, Math.pow(RP(), 0.9));
          g.strokeStyle = refl ? css(mix(col, p.deep, 0.45), 0.38) : css(col, 0.95); g.lineWidth = 0.6 + RP() * 0.9;
          const sgn = refl ? 1 : -1;
          g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + lean * 0.2, y0 + sgn * hh * 0.6, x + lean, y0 + sgn * hh); g.stroke();
        }
      };
      blades(true);
      g.fillStyle = css(p.grassDark, 0.85); g.beginPath();
      for (let u = 0; u <= 1.001; u += 0.02) g.lineTo(pt.X(u), pt.edge(u) - (pt.edge(u) - pt.top(u)) * 0.35);
      for (let u = 1; u >= 0; u -= 0.02) g.lineTo(pt.X(u), pt.edge(u) + 0.8);
      g.closePath(); g.fill();
      blades(false);
      g.restore();
    }
    // screen-space test the game uses to keep decoys off (and out from behind) the points (x, y in CSS px)
    const pointHit = (x, y, pad) => points.some(pt => {
      const u = pt.side < 0 ? (x + 4) / (pt.len + 4) : (W + 4 - x) / (pt.len + 4), uc = Math.min(1, Math.max(0, u));
      return u < 1 + (pad || 0) / pt.len && y < pt.edge(uc) + (pad || 0) * 0.35 + 6 && y > pt.top(uc) - 26;
    });
    g.save(); g.scale(Q, Q);
    const sh = g.createLinearGradient(0, yN, 0, yN + H * 0.025); sh.addColorStop(0, 'rgba(0,0,0,0.22)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.fillRect(0, yN, W, H * 0.025);
    g.restore();

    // ---- final backdrop at device resolution ----
    const bg = mk(W * DPR, H * DPR), bgc = bg.getContext('2d');
    bgc.imageSmoothingQuality = 'high';
    bgc.drawImage(base, 0, 0, bg.width, bg.height);
    return { bg, clouds: cl, cloudW: CW, sunX, pal: p, yN, pointHit, reeds: buildReeds(sky, W, H, DPR, p), kayak: buildKayak(W, H, DPR, sky) };
  }

  // ---------------------------------------------------------------------
  //  Reeds, cattails and phragmites at the screen edges (two depth layers per side)
  // ---------------------------------------------------------------------
  function buildReeds(sky, W, H, DPR, p) {
    const out = [];
    const tone = sky === 'overcast' ? 0.9 : sky === 'dawn' ? 0.84 : 1;
    for (const side of [-1, 1]) for (const layer of [0, 1]) {
      const RW = W * 0.38, RH = H * 0.43, c = mk(RW * DPR, RH * DPR), g = c.getContext('2d'); g.scale(DPR, DPR);
      const R = rng(side * 31 + layer * 7 + 101);
      const n = layer ? 150 : 170, base = RH + 4;
      const cols = layer ? [[214, 168, 98], [196, 148, 82], [232, 190, 120], [170, 126, 72], [150, 108, 62]] : [[150, 108, 62], [178, 132, 76], [124, 90, 54], [200, 152, 88], [104, 76, 46]];
      for (let i = 0; i < n; i++) {
        const e = Math.pow(R(), layer ? 1.5 : 1.1), x = side < 0 ? e * RW * 0.85 : RW - e * RW * 0.85;
        const hgt = RH * (layer ? 0.3 + R() * 0.55 : 0.4 + R() * 0.6) * (1 - e * 0.35), lean = (R() - 0.5) * 0.35 - side * 0.12 * R();
        const wd = (layer ? 1.2 : 1.4) + R() * 1.8, col = cols[Math.floor(R() * cols.length)].map(v => v * tone);
        const arch = (R() < 0.45 ? 1 : 0) * (0.15 + R() * 0.35) * (R() < 0.5 ? -1 : 1), tx = x + lean * hgt + arch * hgt * 0.6, ty = base - hgt * (1 - Math.abs(arch) * 0.35), cx = x + lean * hgt * 0.35, cy = base - hgt * 0.8;
        // tapered blade
        g.fillStyle = css(col);
        g.beginPath(); g.moveTo(x - wd / 2, base); g.quadraticCurveTo(cx - wd * 0.3, cy, tx, ty); g.quadraticCurveTo(cx + wd * 0.3, cy, x + wd / 2, base); g.closePath(); g.fill();
        // a lighter edge catching the light
        g.strokeStyle = css(mix(col, [230, 210, 160], 0.25), 0.35); g.lineWidth = 0.6;
        g.beginPath(); g.moveTo(x - wd / 2, base); g.quadraticCurveTo(cx - wd * 0.3, cy, tx, ty); g.stroke();
        const kind = R();
        if (kind < (layer ? 0.035 : 0.02)) { // cattail head
          const hx = lerp(x, tx, 0.86), hy = lerp(base, ty, 0.86), L = 12 + R() * 10, ang = Math.atan2(ty - base, tx - x);
          g.save(); g.translate(hx, hy); g.rotate(ang + Math.PI / 2);
          const hg = g.createLinearGradient(-4, 0, 4, 0); hg.addColorStop(0, css([70, 44, 26].map(v => v * tone))); hg.addColorStop(0.45, css([116, 76, 44].map(v => v * tone))); hg.addColorStop(1, css([54, 34, 20].map(v => v * tone)));
          g.fillStyle = hg; g.beginPath(); g.ellipse(0, -L / 2, 3.6, L / 2, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = css(col); g.lineWidth = 1.1; g.beginPath(); g.moveTo(0, -L); g.lineTo(0, -L - 9); g.stroke();
          g.restore();
        } else if (kind < (layer ? 0.14 : 0.08)) { // seed plume
          g.strokeStyle = css(mix([226, 196, 150], col, 0.3).map(v => v * tone), 0.8); g.lineWidth = 0.7;
          for (let k = 0; k < 16; k++) { const a = Math.atan2(ty - base, tx - x) + (R() - 0.5) * 0.9 - side * 0.3, l = 6 + R() * 12; g.beginPath(); g.moveTo(tx, ty + k * 0.8); g.lineTo(tx + Math.cos(a) * l, ty + k * 0.8 + Math.sin(a) * l); g.stroke(); }
        }
      }
      // shade toward the water: the bases sit in shadow
      g.globalCompositeOperation = 'source-atop';
      const sg = g.createLinearGradient(0, RH * 0.35, 0, RH); sg.addColorStop(0, 'rgba(10,12,8,0)'); sg.addColorStop(1, `rgba(24,16,8,${layer ? 0.4 : 0.55})`);
      g.fillStyle = sg; g.fillRect(0, 0, RW, RH);
      g.globalCompositeOperation = 'source-over';
      out.push({ c, side, layer, RW, RH });
    }
    return out;
  }

  // ---------------------------------------------------------------------
  //  The kayak bow from the seat: camo deck, centre ridge, bungees, carry toggle, grass blind
  // ---------------------------------------------------------------------
  function buildKayak(W, H, DPR, sky) {
    const KH = H * 0.2, c = mk(W * DPR, KH * DPR), g = c.getContext('2d'); g.scale(DPR, DPR);
    const R = rng(4242), nz = makeNoise(77), nz2 = makeNoise(78);
    const tipX = W * 0.5, tipY = KH * 0.1, by = KH + 4;
    const tone = sky === 'overcast' ? 0.82 : sky === 'dawn' ? 0.78 : 1;
    // hull outline: gunwales curving out from the bow toward the paddler
    const edge = (side, u) => { const y = lerp(tipY, by, u), x = tipX + side * (W * 0.62) * Math.pow(u, 0.72); return [x, y]; };
    const hull = new Path2D(); hull.moveTo(tipX, tipY);
    for (let u = 0.02; u <= 1.001; u += 0.02) { const [x, y] = edge(1, u); hull.lineTo(x, y); }
    for (let u = 1; u >= 0.02; u -= 0.02) { const [x, y] = edge(-1, u); hull.lineTo(x, y); }
    hull.closePath();
    // woodland camo painted in screen space, foreshortened toward the bow
    const cam = g.createImageData(Math.ceil(W * DPR), Math.ceil(KH * DPR)), CD = cam.data;
    const camo = [[88, 92, 60], [66, 70, 44], [112, 100, 70], [40, 42, 30]];
    for (let py = 0; py < cam.height; py++) {
      const y = py / DPR, u = clamp((y - tipY) / (by - tipY), 0.001, 1), sx = 1 / (0.25 + u);
      for (let px = 0; px < cam.width; px++) {
        const x = px / DPR, xr = (x - tipX) / (W * 0.62 * Math.pow(u, 0.72) + 1);
        const n1 = fbm(nz, x * 0.018 * sx, y * 0.05 * sx, 3), n2 = fbm(nz2, x * 0.03 * sx + 9, y * 0.08 * sx, 3);
        let col = camo[0];
        if (n1 > 0.56) col = camo[1]; if (n2 > 0.6) col = camo[2]; if (n1 < 0.36 && n2 > 0.45) col = camo[3];
        // rounded deck: the ridge catches the light, the sides fall away into shadow
        const ridge = Math.exp(-xr * xr * 18), side = Math.pow(Math.abs(xr), 1.6);
        const k = tone * (0.86 + 0.32 * ridge - 0.42 * side) * (0.9 + 0.1 * u);
        const i = (py * cam.width + px) * 4; CD[i] = col[0] * k; CD[i + 1] = col[1] * k; CD[i + 2] = col[2] * k; CD[i + 3] = 255;
      }
    }
    const camC = mk(cam.width, cam.height); camC.getContext('2d').putImageData(cam, 0, 0);
    g.save(); g.clip(hull); g.drawImage(camC, 0, 0, W, KH);
    // satin sheen along the ridge
    const sh = g.createLinearGradient(tipX - W * 0.08, 0, tipX + W * 0.08, 0);
    sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, `rgba(255,248,230,${0.1 * tone})`); sh.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sh; g.fillRect(0, 0, W, KH);
    g.restore();
    // gunwale lines
    g.strokeStyle = 'rgba(20,22,14,0.55)'; g.lineWidth = 1.6;
    for (const side of [-1, 1]) { g.beginPath(); for (let u = 0; u <= 1.001; u += 0.02) { const [x, y] = edge(side, u); u ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    // carry toggle at the bow
    g.strokeStyle = 'rgba(18,18,16,0.85)'; g.lineWidth = 1.8; g.beginPath(); g.ellipse(tipX, tipY + 7, 5, 3, 0, 0, Math.PI * 2); g.stroke();
    // deck bungees in a criss-cross with pad eyes
    const bung = (u0, u1) => {
      const a = edge(-1, u0), b = edge(1, u0), c2 = edge(-1, u1), d = edge(1, u1), inset = 0.27;
      const pa = [lerp(a[0], b[0], inset), a[1]], pb = [lerp(a[0], b[0], 1 - inset), b[1]], pc = [lerp(c2[0], d[0], inset), c2[1]], pd = [lerp(c2[0], d[0], 1 - inset), d[1]];
      const cord = (dx, dy) => { g.beginPath(); g.moveTo(pa[0] + dx, pa[1] + dy); g.lineTo(pd[0] + dx, pd[1] + dy); g.moveTo(pb[0] + dx, pb[1] + dy); g.lineTo(pc[0] + dx, pc[1] + dy); g.moveTo(pa[0] + dx, pa[1] + dy); g.lineTo(pb[0] + dx, pb[1] + dy); g.moveTo(pc[0] + dx, pc[1] + dy); g.lineTo(pd[0] + dx, pd[1] + dy); g.stroke(); };
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(10,12,6,0.28)'; g.lineWidth = 2.6; cord(1.2, 2.2);          // shadow on the deck
      g.strokeStyle = 'rgba(16,16,15,0.92)'; g.lineWidth = 1.7; cord(0, 0);            // shock cord
      g.strokeStyle = `rgba(255,250,235,${0.16 * tone})`; g.lineWidth = 0.6; cord(-0.3, -0.5); // light along its top
      for (const q of [pa, pb, pc, pd]) {
        g.fillStyle = 'rgba(10,12,6,0.3)'; g.beginPath(); g.ellipse(q[0] + 1, q[1] + 1.6, 3.6, 2.4, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(34,34,32,1)'; g.beginPath(); g.ellipse(q[0], q[1], 3.4, 2.2, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = `rgba(255,250,235,${0.18 * tone})`; g.beginPath(); g.ellipse(q[0] - 0.6, q[1] - 0.7, 1.6, 0.8, 0, 0, Math.PI * 2); g.fill();
      }
    };
    bung(0.32, 0.55); bung(0.66, 0.95);
    // grass blind: raffia and marsh grass bundles drooping over both gunwales
    for (let i = 0; i < 260; i++) {
      const side = R() < 0.5 ? -1 : 1, u = Math.pow(R(), 0.8), [x, y] = edge(side, u);
      const L = (8 + R() * 30) * (0.5 + u), ang = -Math.PI / 2 + side * (0.4 + R() * 0.9) + (R() - 0.5) * 0.4;
      const col = [[176, 156, 104], [150, 136, 88], [122, 116, 72], [196, 178, 128], [104, 100, 62]][Math.floor(R() * 5)].map(v => v * tone);
      g.strokeStyle = css(col, 0.9); g.lineWidth = 0.8 + R() * 1.2;
      const x0 = x - side * R() * 6, y0 = y + R() * 3, ex = x0 + Math.cos(ang) * L, ey = y0 + Math.sin(ang) * L * 0.6 + L * 0.35;
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + Math.cos(ang) * L * 0.6, y0 + Math.sin(ang) * L * 0.6, ex, ey); g.stroke();
    }
    return { c, KH, W };
  }

  // ---------------------------------------------------------------------
  //  Per-frame drawing
  // ---------------------------------------------------------------------
  function drawClouds(ctx, S, t, W, HZ, DPR) {
    const off = (t * 2.2) % S.cloudW, sw = S.clouds.width, sh = S.clouds.height, sc = S.cloudW / sw;
    ctx.save(); ctx.globalAlpha = 1;
    ctx.drawImage(S.clouds, 0, 0, sw, sh, -off, 0, S.cloudW, HZ);
    ctx.drawImage(S.clouds, 0, 0, sw, sh, S.cloudW - off, 0, S.cloudW, HZ);
    ctx.restore();
  }
  // glints and faint moving ripples on top of the painted water
  function drawWaterLife(ctx, S, t, W, H, HZ, FY, EYE) {
    const R = rng(99);
    ctx.save();
    for (let i = 0; i < 46; i++) {
      const z = lerp(3, 42, Math.pow(R(), 1.5)), y = HZ + EYE * FY / z, x = (R() * 1.2 - 0.1) * W + Math.sin(t * 0.5 + i) * 8, len = 6 + 140 / z;
      const a = 0.08 + 0.08 * Math.sin(t * 1.6 + i * 1.7);
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = z < 10 ? 1.2 : 0.8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
    }
    if (S.pal.glow && S.pal.sun.el < 0.2) { // twinkling sun path
      for (let i = 0; i < 40; i++) {
        const q = Math.pow(R(), 1.4), y = S.yN + 2 + q * (H - S.yN) * 0.7, spread = W * (0.05 + 0.22 * q);
        const x = S.sunX + (R() - 0.5) * 2 * spread, tw = Math.max(0, Math.sin(t * (3 + R() * 4) + i * 2.3));
        if (tw < 0.6) continue;
        ctx.fillStyle = `rgba(255,236,190,${(tw - 0.6) * 2})`; ctx.fillRect(x, y, 1.5 + (1 - q) * 3, 1);
      }
    }
    ctx.restore();
  }
  function drawReeds(ctx, S, t, W, H, DPR) {
    for (const r of S.reeds) {
      const k = Math.sin(t * (r.layer ? 0.9 : 0.7) + r.side * 1.3 + r.layer) * (r.layer ? 0.035 : 0.022);
      const x0 = r.side < 0 ? -W * 0.04 : W - r.RW + W * 0.04, y0 = H - r.RH + (r.layer ? H * 0.03 : 0);
      // sway: shear about the base
      ctx.save(); ctx.translate(x0, y0 + r.RH); ctx.transform(1, 0, -k, 1, 0, 0); ctx.drawImage(r.c, 0, -r.RH, r.RW, r.RH); ctx.restore();
    }
  }
  function drawKayak(ctx, S, t, W, H) {
    const K = S.kayak, bob = Math.sin(t * 1.1) * 1.6, rock = Math.sin(t * 0.8) * 0.006;
    ctx.save(); ctx.translate(W / 2, H + 6); ctx.rotate(rock); ctx.translate(-W / 2, -K.KH - 6 + bob);
    ctx.drawImage(K.c, 0, 0, K.W, K.KH);
    ctx.restore();
  }

  G.Scene = { build, drawClouds, drawWaterLife, drawReeds, drawKayak, PAL };
})(window);
