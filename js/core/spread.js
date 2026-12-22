/* Spread: the decoys, the wind, and how ducks read the two together. No drawing in here, so it can be
 * tested on its own (tools/spread-sim.mjs).
 *
 * Ducks land into the wind, in open water, close to other ducks, and they don't like dropping over the top
 * of decoys or right beside a hunter. read() scores every patch of water that way, and flocks pick from
 * the best ones. Nothing here knows about "a U" or "a J-hook": the shapes work for the reasons they work
 * on the water.
 *
 * Frame: X right, Z ahead of the kayak, in yards. wind = { x, z, k }: the way it blows toward, and how hard (0..1).
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  const NEAR = 9, FAR = 40;      // how close in and how far out you can set a decoy
  const MIN = 6, MAX = 16, DEFAULT = 12; // decoys in the spread
  const GAP = 1.5;               // decoys never sit closer than this, so they don't draw through each other

  // ---------------------------------------------------------------------
  //  The water: left and right edges of what you can use at each distance out
  // ---------------------------------------------------------------------
  function edges(scene, Z) {
    const water = (scene && scene.water) || 'marsh';
    let l = -(0.42 * Z + 4), r = 0.42 * Z + 4; // the lane kept clear of cover in every scene
    if (water === 'river') { l = Math.max(l, -3.4 - 11.5 * smooth(2, 36, Z) + 1.6); r = Math.min(r, 19 + 5 * smooth(0, 40, Z) - 2.5); } // sandbar and cut bank: see riverShape in js/world/river.js
    if (scene && scene.ice > 0) { // the open hole in the ice: see "shelf ice" in js/world/world3d.js
      const ha = lerp(60, 17, scene.ice) - 3.5, hb = lerp(60, 19, scene.ice) - 3.5, q = 1 - ((Z - 21) / hb) ** 2, w = q > 0 ? ha * Math.sqrt(q) : 0;
      l = Math.max(l, -w); r = Math.min(r, w);
    }
    return [l, r];
  }
  const farOf = (scene) => (scene && scene.ice > 0 ? Math.min(FAR, 21 + lerp(60, 19, scene.ice) - 5) : FAR);
  function onWater(scene, X, Z, pad = 0) { const [l, r] = edges(scene, Z); return Z >= 4 && r - l > 2 && X > l + pad && X < r - pad; }
  // the nearest spot a decoy can actually go
  function fit(scene, X, Z) {
    const z = clamp(Z, NEAR, farOf(scene)), [l, r] = edges(scene, z);
    return { X: clamp(X, l + 0.6, r - 0.6), Z: z };
  }
  // nudge decoys apart where they overlap; keep = one that stays put (the one under your thumb)
  function settle(scene, list, keep) {
    for (let n = 0; n < 12; n++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j]; let dx = b.X - a.X, dz = b.Z - a.Z, d = Math.hypot(dx, dz);
        if (d >= GAP) continue; moved = true;
        if (d < 0.01) { dx = 0.3 + i * 0.01; dz = 0.2; d = Math.hypot(dx, dz); }
        const ka = a === keep ? 0 : b === keep ? 1 : 0.5, m = (GAP - d + 0.02) / d;
        Object.assign(a, fit(scene, a.X - dx * m * ka, a.Z - dz * m * ka)); Object.assign(b, fit(scene, b.X + dx * m * (1 - ka), b.Z + dz * m * (1 - ka)));
      }
      if (!moved) break;
    }
    return list;
  }

  // ---------------------------------------------------------------------
  //  Wind
  // ---------------------------------------------------------------------
  // the hunt's wind. Down a river it blows along the channel; on the marsh it can come from anywhere,
  // most often across you or off your back, which is how you'd have picked the spot.
  function windFor(r, river) {
    const side = r() < 0.5 ? -1 : 1, pick = r(), k = 0.45 + r() * 0.5;
    let a; // 0 = blowing straight away from you, 180 = straight in your face
    if (river) a = (pick < 0.7 ? 0 : 180) + (r() - 0.5) * 24;
    else a = pick < 0.5 ? lerp(62, 105, r()) : pick < 0.78 ? lerp(8, 45, r()) : lerp(140, 178, r());
    return windAt(a * side, k);
  }
  function windAt(deg, k) { const a = deg * Math.PI / 180; return { x: Math.sin(a), z: Math.cos(a), k: k == null ? 0.6 : k }; }
  const windOut = (w) => { const L = Math.hypot(w.x, w.z) || 1; return [w.x / L, w.z / L]; };
  // 'back' | 'face' | 'cross', and which side of you it blows from
  function windKind(w) { const [x, z] = windOut(w); return { kind: z > 0.72 ? 'back' : z < -0.72 ? 'face' : 'cross', from: x > 0 ? 'left' : 'right', slant: Math.abs(x) > 0.3 }; }
  function windText(w) {
    const { kind, from } = windKind(w), how = w.k < 0.6 ? 'Light wind' : w.k < 0.8 ? 'Steady wind' : 'Stiff wind';
    return `${how} ${kind === 'back' ? 'at your back' : kind === 'face' ? 'in your face' : `from your ${from}`}`;
  }

  // ---------------------------------------------------------------------
  //  How ducks read it
  // ---------------------------------------------------------------------
  // how a duck coming down feels about one spot, 0..1
  function score(X, Z, decoys, W) {
    let near = 99, pull = 0, over = 1;
    for (const d of decoys) {
      const dx = d.X - X, dz = d.Z - Z, q = Math.hypot(dx, dz), u = dx * W[0] + dz * W[1], n = Math.abs(dx * W[1] - dz * W[0]);
      near = Math.min(near, q);
      // company to land with: best a few yards off, upwind or beside them, so they pitch in at the downwind edge
      pull += smooth(1, 4, q) * smooth(15, 6, q) * lerp(1, 0.4, smooth(0, 5, u));
      if (u > 1 && u < 13) over *= 1 - 0.3 * smooth(2.4, 0.8, n) * smooth(13, 6, u); // coming in right over the top of it
    }
    const room = smooth(1.6, 4.4, near);
    const hide = lerp(0.25, 1, smooth(7, 17, Math.hypot(X, Z))); // nobody wants to sit down beside the brush pile that moved
    return room * (1 - Math.exp(-pull / 4)) * over * hide;
  }
  /* What ducks make of the spread: { holes: [{ X, Z, s }], hole, draw, text, tip, tone }
   * holes: up to three landing spots, best first; draw: how much they like it, 0..1 (a good spread is about 0.85). */
  function read(decoys, wind, scene) {
    const W = windOut(wind), set = decoys, all = [];
    for (let Z = 5; Z <= 54; Z += 1) { const [l, r] = edges(scene, Z); for (let X = Math.ceil(l + 1.5); X <= r - 1.5; X += 1) { const s = score(X, Z, set, W); if (s > 0.02) all.push({ X, Z, s }); } }
    all.sort((a, b) => b.s - a.s);
    const holes = [];
    for (const q of all) { if (holes.length >= 3 || (holes.length && q.s < holes[0].s * 0.75)) break; if (holes.every((h) => Math.hypot(h.X - q.X, h.Z - q.Z) > 8)) holes.push(q); }
    if (!holes.length) holes.push({ X: 0, Z: 22, s: 0.02 });
    // sit each one in the middle of its opening
    for (const h of holes) { let x = 0, z = 0, w = 0; for (const q of all) { if (Math.hypot(q.X - h.X, q.Z - h.Z) > 4 || q.s < h.s * 0.85) continue; const k = q.s * q.s; x += q.X * k; z += q.Z * k; w += k; } if (w) { h.X = x / w; h.Z = z / w; } h.range = Math.hypot(h.X, h.Z); }
    const best = holes[0].s, draw = clamp((best - 0.45) / 0.55, 0, 1) * lerp(0.75, 1, smooth(MIN - 2, DEFAULT, set.length));
    return { holes, hole: holes[0], draw, W };
  }
  // flocks don't all choose alike: mostly the best hole, sometimes another good one
  function pickHole(R, r) {
    let tot = 0; for (const h of R.holes) tot += h.s ** 6; let x = r() * tot;
    for (const h of R.holes) { x -= h.s ** 6; if (x <= 0) return h; } return R.holes[0];
  }
  // which way they come in, seen from the kayak
  function approach(R) {
    const x = R.hole.X + R.W[0] * 30, z = R.hole.Z + R.W[1] * 30; // where they line up, downwind
    return z < 4 ? 'behind' : Math.abs(x) < z * 0.6 ? 'front' : x < 0 ? 'left' : 'right';
  }
  // how close the last leg brings them to you
  function closest(R) {
    const h = R.hole, along = clamp(-(h.X * R.W[0] + h.Z * R.W[1]), 0, 50);
    return Math.hypot(h.X + R.W[0] * along, h.Z + R.W[1] * along, 2 + along * 0.19);
  }
  // one plain line for the menu
  function advice(R) {
    const h = R.hole, yd = Math.round(h.range), way = { behind: 'from behind you', front: 'from out front', left: 'from your left', right: 'from your right' }[approach(R)];
    const head = `Ducks want to land ${yd} yards out, coming in ${way}.`;
    if (R.draw < 0.25) return { head, tip: 'Not much here to pull them down. Bunch the decoys up around an open hole.', tone: 'bad' };
    if (h.range > 36) return { head, tip: 'That is out of range. Bring the decoys in closer.', tone: 'bad' };
    if (h.range < 14) return { head, tip: 'That is close. They are likely to see you and flare.', tone: 'bad' };
    if (h.range > 29) return { head, tip: 'That is a long shot. Bring the open water in closer.', tone: 'ok' };
    if (closest(R) < 9) return { head, tip: 'They will pass right over you and some will flare. Slide the spread to one side and they will go by instead.', tone: 'ok' };
    if (R.draw < 0.5) return { head, tip: 'They might finish. A bigger opening on the downwind side would help.', tone: 'ok' };
    return { head, tip: 'Good range and room to land.', tone: 'good' };
  }

  // ---------------------------------------------------------------------
  //  Ready-made spreads, laid out for the wind
  // ---------------------------------------------------------------------
  // spots are [u, n]: u yards downwind and n yards across the wind from the middle of the landing hole
  const SHAPES = {
    pods: { name: 'Two pods', spots: (n) => { const out = []; for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, j = i >> 1; out.push([-1.8 + [0, -2.3, 1.9, -0.6, -3.6, 1.4, -5, 3][j % 8], s * (5 + [0, 0.7, 0.5, 2.5, 2.6, 3.1, 0.6, 4.4][j % 8])]); } return out; } },
    horseshoe: { name: 'Horseshoe', spots: (n) => { const out = [], a0 = 1.85; for (let i = 0; i < n; i++) { const a = lerp(-a0, a0, n > 1 ? i / (n - 1) : 0.5), r = 5.3 + (i % 2) * 1.7; out.push([-Math.cos(a) * r, Math.sin(a) * r]); } return out; } },
    // a hook of decoys round the upwind end and a long leg running downwind, on the side away from you
    hook: { name: 'J-hook', spots: (n, away) => { const out = [], m = Math.ceil(n * 0.62); for (let i = 0; i < m; i++) { const a = lerp(-1.2, 1.35, m > 1 ? i / (m - 1) : 0.5), r = 5.2 + (i % 2) * 1.8; out.push([-Math.cos(a) * r, away * Math.sin(a) * r]); } for (let i = 0; i < n - m; i++) out.push([1 + i * 2.7, away * (5.6 + (i % 2) * 1.5 + i * 0.25)]); return out; } },
    raft: { name: 'Raft', spots: (n) => { const out = [], cols = Math.ceil(Math.sqrt(n * 1.7)); for (let i = 0; i < n; i++) { const row = Math.floor(i / cols), c = i % cols, w = Math.min(cols, n - row * cols); out.push([-5 - row * 2.5 - Math.abs(c - (w - 1) / 2) * 0.35, (c - (w - 1) / 2) * 2.3 + (row % 2) * 0.9]); } return out; } },
  };
  const bestShape = (wind) => ({ face: 'raft', cross: 'hook', back: 'pods' }[windKind(wind).kind]);
  function layout(shape, wind, scene, n, r) {
    const W = windOut(wind), N = [W[1], -W[0]], T = scene && scene.water === 'river' ? { X: 2.5, Z: 20 } : { X: 0, Z: 20 };
    const away = N[1] >= 0 ? 1 : -1;
    const pair = n >= 8 ? 2 : 0; // a couple of singles in close, off to the sides, where you can see the paint
    const out = SHAPES[shape].spots(n - pair, away).map(([u, v]) => { u += (r() - 0.5) * 0.9; v += (r() - 0.5) * 0.9; return fit(scene, T.X + W[0] * u + N[0] * v, T.Z + W[1] * u + N[1] * v); });
    for (let i = 0; i < pair; i++) out.push(fit(scene, (i ? 1 : -1) * lerp(2.3, 3, r()), lerp(10.5, 12.5, r())));
    return settle(scene, out);
  }

  root.Spread = { NEAR, FAR, MIN, MAX, DEFAULT, GAP, edges, onWater, fit, settle, windFor, windAt, windKind, windText, score, read, pickHole, approach, closest, advice, SHAPES, bestShape, layout };
})(typeof window !== 'undefined' ? window : globalThis);
