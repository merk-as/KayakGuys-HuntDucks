/* The map screen, in two steps. First the whole hunt from above: put the kayak anywhere along the cover and turn
 * it. Then the water in front of you, bow up: drag decoys around, pick a ready-made spread, or swap what kind they
 * are. It shows where ducks will want to land and which way they'll come from. The map is js/core/marsh-map.js, how
 * it looks from above is marsh-paint.js, and how ducks read the decoys is spread.js; this file moves things. */
(function (root) {
  'use strict';
  const S = root.Spread, MM = root.MarshMap, DEG = Math.PI / 180, $ = (q) => document.querySelector(q);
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
    let st = null, R = null, sel = null, keepAt = null, drag = null, on = false, W = 1, H = 1, K = 7, cx = 0, dpr = 1, ground = null, mode = 'kayak';
    const px = (X) => cx + X * K, py = (Z) => H - (Z - Z0) * K;

    function size() {
      const b = cv.getBoundingClientRect(), r = Math.min(2, root.devicePixelRatio || 1); if (!b.width || !b.height) return;
      if (ground && b.width === W && b.height === H && r === dpr) return;
      dpr = r; W = b.width; H = b.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      K = H / (Z1 - Z0); cx = W / 2; k2 = Math.min(W, H * 1.25) / st.map.across; ground = null;
      if (R) draw(root.performance.now() / 1000); // a new size wipes the canvas, so fill it before it can show blank
    }
    // the whole map: north up, k2 pixels to the yard
    let k2 = 1; const mx = (x) => W / 2 + x * k2, my = (y) => H / 2 - y * k2;

    // ---------- the map ----------
    // water, cover, yardage rings and the kayak don't move, so they are drawn once
    let over = { id: '' }; // the last whole map, kept between visits (only one: phones run out of canvas memory)
    function paintGround() {
      ground = document.createElement('canvas'); ground.width = cv.width; ground.height = cv.height;
      const c = ground.getContext('2d'), q = Math.min(dpr, 1.5), soft = document.createElement('canvas'); soft.width = Math.round(W * q); soft.height = Math.round(H * q);
      if (mode === 'kayak') {
        const id = `${st.map.id} ${cv.width} ${cv.height}`; if (over.id === id) { ground = over.ground; return; }
        root.MarshPaint.paint(soft, st.map, { x: 0, y: 0, h: 0, k: k2 * q });
        c.drawImage(soft, 0, 0, cv.width, cv.height); c.scale(dpr, dpr);
        // everywhere the kayak can go
        c.fillStyle = 'rgba(255,226,140,0.9)'; c.strokeStyle = 'rgba(15,23,28,0.45)'; c.lineWidth = 1; const put = [];
        for (const s of st.map.seats) { const x = mx(s.x), y = my(s.y); if (put.some((q) => Math.hypot(q[0] - x, q[1] - y) < 8)) continue; put.push([x, y]); c.beginPath(); c.arc(x, y, 1.9, 0, 7); c.stroke(); c.fill(); }
        over = { id, ground }; return;
      }
      root.MarshPaint.paint(soft, st.map, { x: st.pose.x, y: st.pose.y, h: st.pose.h, k: K * q, px: cx * q, py: py(0) * q });
      c.drawImage(soft, 0, 0, cv.width, cv.height); c.scale(dpr, dpr);
      // yardage
      c.font = "700 11px KGText, system-ui, sans-serif"; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const d of [10, 20, 30, 40]) {
        c.strokeStyle = d === 40 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.28)'; c.setLineDash(d === 40 ? [5, 5] : []); c.lineWidth = 1;
        c.beginPath(); c.arc(cx, py(0), d * K, Math.PI * 1.12, Math.PI * 1.88); c.stroke(); c.setLineDash([]);
        const a = Math.min(0.5, Math.asin(Math.min(1, (W / 2 - 24) / (d * K)))); c.fillStyle = '#fff'; c.strokeStyle = 'rgba(15,23,28,0.55)'; c.lineWidth = 3;
        const lx = cx + Math.sin(a) * d * K, ly = py(0) - Math.cos(a) * d * K, t = d === 40 ? '40 yd' : String(d); c.strokeText(t, lx, ly); c.fillText(t, lx, ly);
      }
      // you, in the kayak, bow out
      boat(c, cx, py(0), 0, Math.max(K, 6.5));
      c.fillStyle = '#fff'; c.strokeStyle = 'rgba(15,23,28,0.6)'; c.lineWidth = 3; c.strokeText('You', cx, py(0) + 3.4 * K); c.fillText('You', cx, py(0) + 3.4 * K);
    }

    // the kayak from above, bow toward heading a; k: pixels per yard
    function boat(c, x, y, a, k) {
      c.save(); c.translate(x, y); c.rotate(a);
      c.beginPath(); c.moveTo(0, -3.4 * k); c.quadraticCurveTo(1.05 * k, -1.2 * k, 0.75 * k, 1.2 * k); c.quadraticCurveTo(0, 2 * k, -0.75 * k, 1.2 * k); c.quadraticCurveTo(-1.05 * k, -1.2 * k, 0, -3.4 * k);
      c.fillStyle = '#5a5f3a'; c.fill(); c.strokeStyle = '#23271a'; c.lineWidth = 1.5; c.stroke();
      c.fillStyle = '#2f3320'; c.beginPath(); c.ellipse(0, 0, 0.42 * k, 0.8 * k, 0, 0, 7); c.fill(); c.fillStyle = '#c9a883'; c.beginPath(); c.arc(0, 0, 0.3 * k, 0, 7); c.fill(); c.restore();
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

    // wind: streaks running across the water, (sx, sy) the way it blows on the screen
    function streaks(t, sx, sy) {
      const n = 26, span = Math.hypot(W, H) + 60, sp = 26 + st.wind.k * 46; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const across = ((i * 0.618) % 1 - 0.5) * span, along = ((i * 0.377 + t * sp / span) % 1 - 0.5) * span, x = W / 2 + sx * along - sy * across, y = H / 2 + sy * along + sx * across, l = 14 + st.wind.k * 16;
        g.strokeStyle = 'rgba(255,255,255,0.42)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * l, y + sy * l); g.stroke();
      }
    }
    // the wind, in words
    function windLabel(sx, sy) {
      g.font = "700 13px KGText, system-ui, sans-serif"; const label = S.windText(st.wind), tw = g.measureText(label).width;
      g.fillStyle = 'rgba(15,23,28,0.72)'; g.beginPath(); g.roundRect(8, 8, tw + 48, 32, 10); g.fill();
      g.save(); g.translate(26, 24); g.rotate(Math.atan2(sx, -sy)); g.fillStyle = '#ffcf4a'; g.beginPath(); g.moveTo(0, -10); g.lineTo(6, 3); g.lineTo(1.6, 1.5); g.lineTo(1.6, 10); g.lineTo(-1.6, 10); g.lineTo(-1.6, 1.5); g.lineTo(-6, 3); g.closePath(); g.fill(); g.restore();
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, 44, 24.5);
    }
    // the named spot the kayak is at, or -1 for a spot of your own
    const near = (s) => Math.hypot(s.x - st.pose.x, s.y - st.pose.y) < 6, named = () => st.map.spots.findIndex(near), spotName = () => (named() < 0 ? 'Your own spot' : st.map.spots[named()].name);
    // the knob you drag to turn the kayak
    const REACH = 66, knob = () => [mx(st.pose.x) + Math.sin(st.pose.h) * REACH, my(st.pose.y) - Math.cos(st.pose.h) * REACH];

    function drawMap(t) {
      if (!ground) paintGround();
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(ground, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [wx, wy] = st.mapWind, x = mx(st.pose.x), y = my(st.pose.y), h = st.pose.h; streaks(t, wx, -wy);
      // the water you'd be hunting, out to 40 yards
      const R0 = 40 * k2, a0 = h - Math.PI / 2; g.beginPath(); g.moveTo(x, y); g.arc(x, y, R0, a0 - 0.72, a0 + 0.72); g.closePath();
      g.fillStyle = 'rgba(255,207,74,0.2)'; g.fill(); g.strokeStyle = 'rgba(255,207,74,0.95)'; g.lineWidth = 1.6; g.stroke();
      for (const d of st.decoys) { const q = st.view.toMap(d.X, d.Z); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(15,23,28,0.8)'; g.lineWidth = 1; g.beginPath(); g.arc(mx(q[0]), my(q[1]), 2, 0, 7); g.stroke(); g.fill(); }
      // good spots to try
      g.font = "700 13px KGText, system-ui, sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
      st.map.spots.forEach((s, i) => { if (near(s)) return; g.beginPath(); g.arc(mx(s.x), my(s.y), 12, 0, 7); g.fillStyle = 'rgba(15,23,28,0.78)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = '#fff'; g.fillText(String(i + 1), mx(s.x), my(s.y) + 0.5); });
      const [ux, uy] = knob(), hot = drag && drag.turn; g.strokeStyle = '#ffcf4a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(ux, uy); g.stroke();
      g.beginPath(); g.arc(x, y, 20 + (drag && !hot ? 6 : 0), 0, 7); g.fillStyle = 'rgba(255,255,255,0.3)'; g.fill();
      boat(g, x, y, h, 6);
      g.beginPath(); g.arc(ux, uy, hot ? 17 : 14, 0, 7); g.fillStyle = '#ffcf4a'; g.fill(); g.strokeStyle = 'rgba(15,23,28,0.7)'; g.lineWidth = 1.5; g.stroke();
      g.save(); g.translate(ux, uy); g.rotate(h); g.strokeStyle = '#23271a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-3, -5); g.lineTo(-8, 0); g.lineTo(-3, 5); g.moveTo(3, -5); g.lineTo(8, 0); g.lineTo(3, 5); g.stroke(); g.restore();
      // what this spot is called, on the side of the kayak away from the knob
      const name = spotName(); g.textAlign = 'center'; const nw = g.measureText(name).width / 2 + 8, lx = clamp(x, nw + 6, W - nw - 6), ly = Math.cos(h) >= 0 ? Math.min(y + 36, H - 16) : Math.max(y - 36, 64);
      g.fillStyle = '#ffcf4a'; g.beginPath(); g.roundRect(lx - nw, ly - 11, nw * 2, 22, 8); g.fill(); g.fillStyle = '#23271a'; g.fillText(name, lx, ly + 0.5);
      windLabel(wx, -wy);
      // north, and how far 50 yards is
      g.fillStyle = 'rgba(15,23,28,0.72)'; g.beginPath(); g.roundRect(W - 42, 8, 34, 42, 10); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(W - 25, 13); g.lineTo(W - 19, 27); g.lineTo(W - 25, 23.5); g.lineTo(W - 31, 27); g.closePath(); g.fill(); g.textAlign = 'center'; g.fillText('N', W - 25, 39);
      const L = 50 * k2; g.strokeStyle = 'rgba(15,23,28,0.6)'; g.lineWidth = 5; g.beginPath(); g.moveTo(14, H - 14); g.lineTo(14 + L, H - 14); g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.textAlign = 'left'; g.lineWidth = 3; g.strokeStyle = 'rgba(15,23,28,0.6)'; g.strokeText('50 yd', 14, H - 26); g.fillText('50 yd', 14, H - 26);
    }

    function draw(t) {
      if (mode === 'kayak') { drawMap(t); return; }
      if (!ground) paintGround();
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(ground, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = R.W, sx = w[0], sy = -w[1]; // the wind on the map
      streaks(t, sx, sy);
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
      windLabel(sx, sy);
    }
    const lerpz = (q) => 0.75 + 0.45 * q; // a little bigger while they are up high

    // ---------- moving decoys ----------
    const spot = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', (e) => {
      if (!on || drag) return; e.preventDefault();
      const [x, y] = spot(e);
      if (mode === 'kayak') {
        const [ux, uy] = knob(), a = Math.hypot(ux - x, uy - y), b = Math.hypot(mx(st.pose.x) - x, my(st.pose.y) - y); let pin = null;
        for (const s of st.map.spots) if (Math.hypot(mx(s.x) - x, my(s.y) - y) < 22 && !near(s)) pin = s;
        if (a < 32 && a <= b) drag = { turn: true, id: e.pointerId };
        else if (pin && b > 26) { moveTo(pin); return; }
        else { drag = { boat: true, id: e.pointerId, dx: b < 34 ? mx(st.pose.x) - x : 0, dy: b < 34 ? my(st.pose.y) - y : 0 }; if (b >= 34) slide(x, y); } // tap anywhere to go there
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        return;
      }
      let best = null, bd = 30; // px: a thumb is not a mouse
      for (const d of st.decoys) { const q = Math.hypot(px(d.X) - x, py(d.Z) - y); if (q < bd) { bd = q; best = d; } }
      if (!best) { sel = null; tools(); return; }
      drag = { d: best, id: e.pointerId, dx: px(best.X) - x, dy: py(best.Z) - y, x, y, moved: false, was: sel }; sel = best; tools();
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (mode === 'kayak') { const [x, y] = spot(e); if (drag.turn) turnTo(Math.atan2(x - mx(st.pose.x), my(st.pose.y) - y)); else slide(x + drag.dx, y + drag.dy); return; }
      const [x, y] = spot(e); if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
      drag.moved = true;
      const up = e.pointerType === 'touch' ? 26 : 0; // lift it clear of the thumb so you can see it
      drag.lift = Math.min(up, (drag.lift || 0) + 4);
      Object.assign(drag.d, st.view.fit((x + drag.dx - cx) / K, (H - (y + drag.dy - drag.lift)) / K + Z0));
      S.settle(st.view, st.decoys, drag.d); st.shape = 'own'; reread();
    });
    const drop = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (mode === 'kayak') { drag = null; return; }
      if (!drag.moved && drag.was === drag.d) sel = null; else if (drag.moved) { sel = null; save(); } // a tap picks one out; a drag just moves it
      drag = null; tools();
    };
    cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);

    // ---------- moving the kayak ----------
    function moveTo(p) { env.setPose(st, p); sel = null; reread(); }
    // it slides along the edge of the cover, turned to the best water there
    function slide(x, y) {
      const q = MM.nearestSeat(st.map, (x - W / 2) / k2, (H / 2 - y) / k2); if (q.x === st.pose.x && q.y === st.pose.y) return;
      const keep = MM.room(st.map, q.x, q.y, st.pose.h) > 0.8; // still good water that way: don't spin the boat
      moveTo({ x: q.x, y: q.y, h: keep ? st.pose.h : MM.openHeading(st.map, q, q.h) });
    }
    // turn as far as there is open water to hunt; it stops at the cover
    function turnTo(h) {
      const at = st.pose; let d = Math.atan2(Math.sin(h - at.h), Math.cos(h - at.h)), best = at.h;
      if (MM.room(st.map, at.x, at.y, h) >= MM.TURN_NEED) best = h; else for (let k = 1; k <= 24; k++) { const a = at.h + d * k / 24; if (MM.room(st.map, at.x, at.y, a) < MM.TURN_NEED) break; best = a; }
      if (Math.abs(best - at.h) > 0.002) moveTo({ x: at.x, y: at.y, h: Math.atan2(Math.sin(best), Math.cos(best)) });
    }
    function setMode(m) {
      mode = m; sel = drag = ground = null;
      $('#ovSpread').dataset.step = m; $('#sStepK').classList.toggle('on', m === 'kayak'); $('#sStepD').classList.toggle('on', m === 'decoys');
      $('#sStepK').setAttribute('aria-pressed', m === 'kayak'); $('#sStepD').setAttribute('aria-pressed', m === 'decoys');
      if (m === 'kayak') { const box = $('#sSpots'); box.innerHTML = ''; st.map.spots.forEach((s, i) => button(box, `${i + 1}. ${s.name}`, 'ghost', () => moveTo(s))); }
      tools();
    }
    $('#sStepK').addEventListener('click', () => setMode('kayak')); $('#sStepD').addEventListener('click', () => setMode('decoys')); $('#sNext').addEventListener('click', () => setMode('decoys'));
    for (const [id, d] of [['#sLeft', -15], ['#sRight', 15]]) $(id).addEventListener('click', () => turnTo(st.pose.h + d * DEG));

    // ---------- the tools ----------
    function save() { env.store.set('spread', st.decoys.map((d) => [Math.round(d.X * 10) / 10, Math.round(d.Z * 10) / 10])); }
    function mine() { const m = env.store.get('spread', null); return Array.isArray(m) && m.length >= S.MIN && m.length <= S.MAX && m.every((q) => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])) ? m : null; }
    function useMine() {
      const old = st.decoys; st.shape = 'own';
      st.decoys = S.settle(st.view, mine().map((q, i) => Object.assign(st.view.fit(+q[0], +q[1]), { key: old[i] ? old[i].key : env.decoyKey(i) })));
    }
    function button(box, html, cls, fn, label) { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); box.appendChild(b); return b; }
    function reread() {
      R = S.read(st.decoys, st.wind, st.view); const a = S.advice(R);
      if (mode === 'kayak') {
        const at = named();
        $('#sHead').textContent = `${spotName()}, facing ${MM.compass(st.pose.h)}, ${S.windText(st.wind).toLowerCase()}.`; $('#sTip').textContent = a.head; $('#sRead').className = 't-' + a.tone;
        [...$('#sSpots').children].forEach((b, i) => b.classList.toggle('on', i === at)); return;
      }
      $('#sRead').className = 't-' + a.tone; $('#sHead').textContent = a.head; $('#sTip').textContent = a.tip;
      for (const b of $('#sShapes').children) b.classList.toggle('on', b.dataset.k === st.shape);
    }
    const kindB = {};
    function tools() {
      const box = $('#sShapes'); box.innerHTML = '';
      for (const k in S.SHAPES) button(box, S.SHAPES[k].name, 'ghost', () => { env.setShape(st, k); sel = null; tools(); }).dataset.k = k;
      if (mine()) button(box, 'My last', 'ghost', () => { useMine(); sel = null; tools(); }).dataset.k = 'own';
      $('#sCount').textContent = st.decoys.length; $('#sLess').disabled = st.decoys.length <= S.MIN; $('#sMore').disabled = st.decoys.length >= S.MAX;
      $('#sWho').textContent = sel ? 'Change this decoy:' : 'Change all of them, or tap one:';
      const kb = $('#sKinds'), keep = kb.scrollLeft, row = [];
      const has = (id) => (sel ? [sel] : st.decoys).some((d) => d.key.replace(/_(drake|hen)$/, '') === id);
      const rank = (k) => (has(k.id) ? 1000 : 0) + ((st.hunt && st.hunt.mix[k.sp.id]) || 0);
      for (const k of env.kinds().sort((a, b) => rank(b) - rank(a))) // what's out already comes first, then what's flying here
        for (const sex of sel ? ['drake', 'hen'] : ['drake']) {
        // each button is made once and kept, so its picture doesn't blink
        const id = `${k.id}_${sex}${sel ? ' one' : ''}`, b = kindB[id] || (kindB[id] = button(kb, `${env.thumb(`${k.sp.id}_${sex}`)}${env.shortName(k.sp.name)}${sel ? ` ${sex}` : ''}`, '', () => {
          if (sel) sel.key = `${k.id}_${sex}`; else for (const d of st.decoys) d.key = k.id + d.key.match(/_(drake|hen)$/)[0];
          tools();
        }));
        b.type = 'button'; b.classList.toggle('on', sel ? sel.key === `${k.id}_${sex}` : has(k.id)); row.push(b);
      }
      if (row.length !== kb.children.length || row.some((b, i) => kb.children[i] !== b)) kb.replaceChildren(...row);
      kb.scrollLeft = keepAt === sel ? keep : 0; keepAt = sel; reread();
    }
    $('#sLess').addEventListener('click', () => { if (st.decoys.length <= S.MIN) return; const i = sel ? st.decoys.indexOf(sel) : st.decoys.length - 1; st.decoys.splice(i, 1); sel = null; st.shape = 'own'; save(); tools(); });
    $('#sMore').addEventListener('click', () => {
      if (st.decoys.length >= S.MAX) return;
      const i = st.decoys.length, d = Object.assign(st.view.fit((i % 2 ? 1 : -1) * 4, 10), { key: sel ? sel.key : env.decoyKey(i) }); // set down close to you, ready to move
      st.decoys.push(d); S.settle(st.view, st.decoys); sel = d; st.shape = 'own'; save(); tools();
    });
    $('#sDone').addEventListener('click', () => { on = false; sel = drag = null; env.done(); });
    new ResizeObserver(() => { if (on) size(); }).observe(cv);

    function tick(now) {
      if (!on) return;
      if (!$('#ovSpread').classList.contains('show')) { on = false; return; }
      draw(now / 1000); root.requestAnimationFrame(tick);
    }
    return { setMode, open(setup) { st = setup; sel = drag = null; on = true; setMode('kayak'); size(); root.requestAnimationFrame(tick); }, draw, get state() { return { st, R, sel, K, cx, H }; }, px, py };
  }
  root.SpreadMenu = { create };
})(window);
