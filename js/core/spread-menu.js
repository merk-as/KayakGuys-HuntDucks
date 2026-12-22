/* The spread screen: your decoys from above. Drag them around, pick a ready-made spread, or swap what kind
 * they are. The map shows where ducks will want to land and which way they'll come from. How ducks read the
 * decoys is in spread.js; this file only draws it and moves things. */
(function (root) {
  'use strict';
  const S = root.Spread, $ = (q) => document.querySelector(q);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const Z0 = -11, Z1 = 44; // the map runs from behind the kayak to past the last decoy

  // decoys from above: body, head (drakes; hens are all brown)
  const PAINT = {
    mallard: ['#a9a79c', '#1f5b3a'], gadwall: ['#8b8680', '#8a7355'], american_wigeon: ['#a5806f', '#e8e2d2'], northern_pintail: ['#a4a6a6', '#5a3a26'],
    northern_shoveler: ['#9c5a36', '#23503c'], green_winged_teal: ['#8f8d88', '#8a4526'], blue_winged_teal: ['#94714f', '#5b6a78'], wood_duck: ['#5a4036', '#2b4a3c'],
    canvasback: ['#e9e6de', '#7a2f1d'], redhead: ['#9b9a97', '#a3442a'], lesser_scaup: ['#c4c4bf', '#23262b'],
  };

  function create(env) {
    const cv = $('#spreadMap'), g = cv.getContext('2d');
    let st = null, R = null, sel = null, keepAt = null, drag = null, on = false, W = 1, H = 1, K = 7, cx = 0, dpr = 1, ground = null;
    const px = (X) => cx + X * K, py = (Z) => H - (Z - Z0) * K;

    function size() {
      const b = cv.getBoundingClientRect(); if (!b.width || !b.height) return;
      dpr = Math.min(2, root.devicePixelRatio || 1); W = b.width; H = b.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      K = H / (Z1 - Z0); cx = W / 2; ground = null;
    }

    // ---------- the map ----------
    // water, cover, yardage rings and the kayak don't move, so they are drawn once
    function paintGround() {
      ground = document.createElement('canvas'); ground.width = cv.width; ground.height = cv.height;
      const c = ground.getContext('2d'); c.scale(dpr, dpr);
      const sc = st.scene || {}, kind = sc.water, ice = sc.ice > 0;
      const land = ice ? '#e4e9ec' : kind === 'field' ? '#c8b06c' : kind === 'river' ? '#cdbb92' : '#a3a273', water = ice ? '#54707c' : kind === 'river' ? '#7c9288' : '#5f7f88';
      c.fillStyle = land; c.fillRect(0, 0, W, H);
      const rnd = (() => { let a = 7; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
      // open water: out to the edges you can use, wide open beyond the decoys
      c.beginPath(); const L = [], Q = [];
      for (let Z = 3; Z <= Z1 + 2; Z += 0.5) { const [l, r] = S.edges(st.scene, Z); if (r - l < 2) continue; const w = (a) => ice ? 0 : 0.5 * Math.sin(Z * 0.45 + a) + 0.2 * Math.sin(Z * 1.3 + a * 3); L.push([px(l - 1.2 + w(1)), py(Z)]); Q.push([px(r + 1.2 + w(4)), py(Z)]); }
      c.moveTo(px(-1.6), py(-2.5)); for (const p of L) c.lineTo(p[0], p[1]); for (const p of Q.reverse()) c.lineTo(p[0], p[1]); c.lineTo(px(1.6), py(-2.5)); c.closePath();
      c.fillStyle = water; c.fill();
      // cover: little tufts, kept off the water
      if (!ice) for (let i = 0; i < W * H / 90; i++) {
        const x = rnd() * W, y = rnd() * H, X = (x - cx) / K, Z = (H - y) / K + Z0, e = S.edges(st.scene, Math.max(3, Z));
        if (Z > 1 && X > e[0] - 1.9 && X < e[1] + 1.9) continue; if (Math.abs(X) < 2.2 && Z > -3) continue;
        c.strokeStyle = ['rgba(74,87,26,0.45)', 'rgba(110,96,44,0.45)', 'rgba(246,245,239,0.28)'][i % 3]; c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 5); c.stroke();
      }
      // yardage
      c.font = "700 11px KGText, system-ui, sans-serif"; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const d of [10, 20, 30, 40]) {
        c.strokeStyle = d === 40 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.28)'; c.setLineDash(d === 40 ? [5, 5] : []); c.lineWidth = 1;
        c.beginPath(); c.arc(cx, py(0), d * K, Math.PI * 1.12, Math.PI * 1.88); c.stroke(); c.setLineDash([]);
        const a = Math.min(0.5, Math.asin(Math.min(1, (W / 2 - 24) / (d * K)))); c.fillStyle = '#fff'; c.strokeStyle = 'rgba(15,23,28,0.55)'; c.lineWidth = 3;
        const lx = cx + Math.sin(a) * d * K, ly = py(0) - Math.cos(a) * d * K, t = d === 40 ? '40 yd' : String(d); c.strokeText(t, lx, ly); c.fillText(t, lx, ly);
      }
      // you, in the kayak, bow out
      c.save(); c.translate(cx, py(0)); const k = Math.max(K, 6.5);
      c.beginPath(); c.moveTo(0, -3.4 * k); c.quadraticCurveTo(1.05 * k, -1.2 * k, 0.75 * k, 1.2 * k); c.quadraticCurveTo(0, 2 * k, -0.75 * k, 1.2 * k); c.quadraticCurveTo(-1.05 * k, -1.2 * k, 0, -3.4 * k);
      c.fillStyle = '#5a5f3a'; c.fill(); c.strokeStyle = '#2f3320'; c.lineWidth = 1.5; c.stroke();
      c.fillStyle = '#2f3320'; c.beginPath(); c.ellipse(0, 0, 0.42 * k, 0.8 * k, 0, 0, 7); c.fill(); c.fillStyle = '#c9a883'; c.beginPath(); c.arc(0, 0, 0.3 * k, 0, 7); c.fill(); c.restore();
      c.fillStyle = '#fff'; c.strokeStyle = 'rgba(15,23,28,0.6)'; c.lineWidth = 3; c.strokeText('You', cx, py(0) + 3.4 * K); c.fillText('You', cx, py(0) + 3.4 * K);
    }

    function drawDecoy(d, t) {
      const id = d.key.replace(/^decoy_|_(drake|hen)$/g, '').replace(/^scaup$/, 'lesser_scaup'), hen = /_hen$/.test(d.key), p = PAINT[id] || PAINT.mallard;
      const size = (env.kinds().find((k) => d.key.startsWith(k.id)) || { sp: { sizeIn: 23 } }).sp.sizeIn;
      const L = clamp(K * 2.2, 14, 27) * Math.pow(size / 23, 0.6), big = d === (drag && drag.d) ? 1.35 : 1;
      g.save(); g.translate(px(d.X), py(d.Z));
      if (d === sel) { g.strokeStyle = '#ffcf4a'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, L * 0.85 * big, 0, 7); g.stroke(); }
      const a = Math.atan2(-R.W[0], -R.W[1]); // bill into the wind
      g.rotate(a + 0.14 * Math.sin(t * 0.9 + d.X * 3 + d.Z)); g.scale(L * big, L * big);
      g.fillStyle = 'rgba(10,16,20,0.25)'; g.beginPath(); g.ellipse(0.05, 0.08, 0.27, 0.46, 0, 0, 7); g.fill();
      g.fillStyle = hen ? '#8a6a44' : p[0]; g.beginPath(); g.moveTo(0, 0.55); g.quadraticCurveTo(0.34, 0.2, 0.22, -0.2); g.quadraticCurveTo(0, -0.42, -0.22, -0.2); g.quadraticCurveTo(-0.34, 0.2, 0, 0.55); g.fill();
      g.lineWidth = 0.05; g.strokeStyle = 'rgba(20,20,20,0.55)'; g.stroke();
      g.fillStyle = '#d9a32c'; g.fillRect(-0.055, -0.66, 0.11, 0.2);
      g.fillStyle = hen ? '#6f5334' : p[1]; g.beginPath(); g.ellipse(0, -0.36, 0.14, 0.17, 0, 0, 7); g.fill(); g.stroke();
      g.restore();
    }

    function draw(t) {
      if (!ground) paintGround();
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(ground, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = R.W, sx = w[0], sy = -w[1]; // the wind on the map
      // wind: streaks running across the water
      const n = 26, span = Math.hypot(W, H) + 60, sp = 26 + st.wind.k * 46; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const across = ((i * 0.618) % 1 - 0.5) * span, along = ((i * 0.377 + t * sp / span) % 1 - 0.5) * span, x = W / 2 + sx * along - sy * across, y = H / 2 + sy * along + sx * across, l = 14 + st.wind.k * 16;
        g.strokeStyle = 'rgba(255,255,255,0.42)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * l, y + sy * l); g.stroke();
      }
      // where they want to land, and the way in
      const h = R.hole, hx = px(h.X), hy = py(h.Z), r = 3.2 * K, tone = { good: '76,195,107', ok: '255,207,74', bad: '255,107,91' }[S.advice(R).tone];
      g.fillStyle = `rgba(${tone},${0.24 + 0.08 * Math.sin(t * 3)})`; g.beginPath(); g.arc(hx, hy, r, 0, 7); g.fill(); g.strokeStyle = `rgba(${tone},0.95)`; g.lineWidth = 2; g.stroke();
      const x0 = hx + sx * r, y0 = hy + sy * r, len = 26 * K; g.setLineDash([2, 7]); g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + sx * len, y0 + sy * len); g.stroke(); g.setLineDash([]);
      for (const d of st.decoys) if (!drag || d !== drag.d) drawDecoy(d, t);
      // a small bunch coming in, wings set
      const f = (t * 0.28) % 1.15, q = 1 - Math.min(1, f), al = clamp(Math.min(f * 6, (1.15 - f) * 6), 0, 1);
      for (const [a, b] of [[0, 0], [1.7, 1.5], [2.1, -1.6]]) {
        const u = (q * 26 + a) * K, x = hx + sx * u - sy * b * K, y = hy + sy * u + sx * b * K, z = K * lerpz(q);
        g.save(); g.translate(x, y); g.rotate(Math.atan2(-sx, sy)); g.globalAlpha = al; g.fillStyle = '#1d2420';
        g.beginPath(); g.moveTo(0, -1.1 * z); g.lineTo(0.22 * z, -0.4 * z); g.lineTo(1.35 * z, 0.05 * z); g.lineTo(0.3 * z, 0.25 * z); g.lineTo(0.2 * z, 0.8 * z); g.lineTo(-0.2 * z, 0.8 * z); g.lineTo(-0.3 * z, 0.25 * z); g.lineTo(-1.35 * z, 0.05 * z); g.lineTo(-0.22 * z, -0.4 * z); g.closePath(); g.fill(); g.restore();
      }
      if (drag) drawDecoy(drag.d, t);
      // the wind, in words
      g.font = "700 13px KGText, system-ui, sans-serif"; const label = S.windText(st.wind), tw = g.measureText(label).width;
      g.fillStyle = 'rgba(15,23,28,0.72)'; g.beginPath(); g.roundRect(8, 8, tw + 48, 32, 10); g.fill();
      g.save(); g.translate(26, 24); g.rotate(Math.atan2(sx, -sy)); g.fillStyle = '#ffcf4a'; g.beginPath(); g.moveTo(0, -10); g.lineTo(6, 3); g.lineTo(1.6, 1.5); g.lineTo(1.6, 10); g.lineTo(-1.6, 10); g.lineTo(-1.6, 1.5); g.lineTo(-6, 3); g.closePath(); g.fill(); g.restore();
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, 44, 24.5);
    }
    const lerpz = (q) => 0.75 + 0.45 * q; // a little bigger while they are up high

    // ---------- moving decoys ----------
    const spot = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', (e) => {
      if (!on || drag) return; e.preventDefault();
      const [x, y] = spot(e); let best = null, bd = 30; // px: a thumb is not a mouse
      for (const d of st.decoys) { const q = Math.hypot(px(d.X) - x, py(d.Z) - y); if (q < bd) { bd = q; best = d; } }
      if (!best) { sel = null; tools(); return; }
      drag = { d: best, id: e.pointerId, dx: px(best.X) - x, dy: py(best.Z) - y, x, y, moved: false, was: sel }; sel = best; tools();
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const [x, y] = spot(e); if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
      drag.moved = true;
      const up = e.pointerType === 'touch' ? 26 : 0; // lift it clear of the thumb so you can see it
      drag.lift = Math.min(up, (drag.lift || 0) + 4);
      Object.assign(drag.d, S.fit(st.scene, (x + drag.dx - cx) / K, (H - (y + drag.dy - drag.lift)) / K + Z0));
      S.settle(st.scene, st.decoys, drag.d); st.shape = 'own'; reread();
    });
    const drop = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && drag.was === drag.d) sel = null; else if (drag.moved) { sel = null; save(); } // a tap picks one out; a drag just moves it
      drag = null; tools();
    };
    cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);

    // ---------- the tools ----------
    function save() { env.store.set('spread', st.decoys.map((d) => [Math.round(d.X * 10) / 10, Math.round(d.Z * 10) / 10])); }
    function mine() { const m = env.store.get('spread', null); return Array.isArray(m) && m.length >= S.MIN && m.length <= S.MAX && m.every((q) => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])) ? m : null; }
    function useMine() {
      const old = st.decoys; st.shape = 'own';
      st.decoys = S.settle(st.scene, mine().map((q, i) => Object.assign(S.fit(st.scene, +q[0], +q[1]), { key: old[i] ? old[i].key : env.decoyKey(i) })));
    }
    function button(box, html, cls, fn, label) { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); box.appendChild(b); return b; }
    function reread() {
      R = S.read(st.decoys, st.wind, st.scene); const a = S.advice(R);
      $('#sRead').className = 't-' + a.tone; $('#sHead').textContent = a.head; $('#sTip').textContent = a.tip;
      for (const b of $('#sShapes').children) b.classList.toggle('on', b.dataset.k === st.shape);
    }
    function tools() {
      const box = $('#sShapes'); box.innerHTML = '';
      for (const k in S.SHAPES) button(box, S.SHAPES[k].name, 'ghost', () => { env.setShape(st, k); sel = null; tools(); }).dataset.k = k;
      if (mine()) button(box, 'My last', 'ghost', () => { useMine(); sel = null; tools(); }).dataset.k = 'own';
      $('#sCount').textContent = st.decoys.length; $('#sLess').disabled = st.decoys.length <= S.MIN; $('#sMore').disabled = st.decoys.length >= S.MAX;
      $('#sWho').textContent = sel ? 'Change this decoy:' : 'Change all of them, or tap one:';
      const kb = $('#sKinds'), keep = kb.scrollLeft; kb.innerHTML = '';
      const has = (id) => (sel ? [sel] : st.decoys).some((d) => d.key.replace(/_(drake|hen)$/, '') === id);
      const rank = (k) => (has(k.id) ? 1000 : 0) + ((st.hunt && st.hunt.mix[k.sp.id]) || 0);
      for (const k of env.kinds().sort((a, b) => rank(b) - rank(a))) // what's out already comes first, then what's flying here
        for (const sex of sel ? ['drake', 'hen'] : ['drake']) {
        const b = button(kb, `${env.thumb(`${k.sp.id}_${sex}`)}${env.shortName(k.sp.name)}${sel ? ` ${sex}` : ''}`, (sel ? sel.key === `${k.id}_${sex}` : has(k.id)) ? 'on' : '', () => {
          if (sel) sel.key = `${k.id}_${sex}`; else for (const d of st.decoys) d.key = k.id + d.key.match(/_(drake|hen)$/)[0];
          tools();
        }); b.type = 'button';
      }
      kb.scrollLeft = keepAt === sel ? keep : 0; keepAt = sel; reread();
    }
    $('#sLess').addEventListener('click', () => { if (st.decoys.length <= S.MIN) return; const i = sel ? st.decoys.indexOf(sel) : st.decoys.length - 1; st.decoys.splice(i, 1); sel = null; st.shape = 'own'; save(); tools(); });
    $('#sMore').addEventListener('click', () => {
      if (st.decoys.length >= S.MAX) return;
      const i = st.decoys.length, d = Object.assign(S.fit(st.scene, (i % 2 ? 1 : -1) * 4, 10), { key: sel ? sel.key : env.decoyKey(i) }); // set down close to you, ready to move
      st.decoys.push(d); S.settle(st.scene, st.decoys); sel = d; st.shape = 'own'; save(); tools();
    });
    $('#sDone').addEventListener('click', () => { on = false; sel = drag = null; env.done(); });
    new ResizeObserver(() => { if (on) size(); }).observe(cv);

    function tick(now) {
      if (!on) return;
      if (!$('#ovSpread').classList.contains('show')) { on = false; return; }
      draw(now / 1000); root.requestAnimationFrame(tick);
    }
    return { open(setup) { st = setup; sel = drag = null; on = true; tools(); size(); root.requestAnimationFrame(tick); }, draw, get state() { return { st, R, sel, K, cx, H }; }, px, py };
  }
  root.SpreadMenu = { create };
})(window);
