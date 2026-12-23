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
  const MAPS = window.MarshMap, SPREAD = window.Spread, SHY = 0.4; // SHY: how quick ducks are to pick you out up close
  const FLY = window.Flight, caller = new window.Calling.Caller();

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
  // unlocks: js/core/unlocks.js. ?unlock=all opens everything for testing, but not on the live site
  const HUNTS = (window.KG_HUNTS || []).map(h => { h.mix = Object.fromEntries(Object.entries(h.mix).filter(([k]) => SP[k])); return h; });
  const UNLOCK = window.Unlocks.create(store, HUNTS, /[?&]unlock=all\b/.test(location.search) && location.hostname !== 'huntducks.kayakguys.com');
  const DOG = window.Dog, mac = new DOG.Dog(); // js/core/dog.js
  const HILO = HUNTS.slice().sort((a, b) => (a.unlock || 0) - (b.unlock || 0)); // the hunt list: open ones first, then in the order they unlock

  // ---------- canvas / projection ----------
  // EYE: your eye height sitting in a kayak, in yards. BIRD_K: birds are drawn bigger than life so you can
  // read field marks on a phone (1 = true size). Decoys and birds on the water get a smaller boost.
  let W = 390, H = 844, DPR = 1, EYE = W3.eye, bgKey = '';
  let BIRD_K = BIRD_SIZES[OPT.birds] || BIRD_SIZES.normal; const WATER_K = 0.8, SIT_K = 0.8;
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
    const s = setupNow; W3.build(skyName, seed == null ? 7 : seed, sceneOpts, s && s.view, s ? s.decoys.concat(spread.holes) : [], G.dog ? DOG.STAND : null);
  }

  // ---------- ambient scene ----------
  // decoy spreads: mallards on the puddle-duck hunts, a diver spread on big water
  function decoySet(hunt) {
    return (hunt && hunt.decoys) || { drake: ['decoy_mallard_drake'], hen: ['decoy_mallard_hen'] };
  }
  // every model a hunt needs: its birds (eclipse drakes use the hen look) and the decoys that are out
  function huntKeys(hunt, setup) {
    const keys = [];
    for (const id of Object.keys(hunt.mix)) { keys.push(id + '_hen'); if (!hunt.eclipse) keys.push(id + '_drake'); }
    if (UNLOCK.dog()) keys.push(...DOG.KEYS);
    if (setup) keys.push(...setup.decoys.map(d => d.key)); else { const ds = decoySet(hunt); keys.push(...ds.drake, ...ds.hen); }
    return [...new Set(keys)].filter(k => D3 && D3.SPECIES[k.slice(0, k.lastIndexOf('_'))]);
  }
  /* The setup: where the kayak sits on the hunt's map (js/core/marsh-map.js), the wind, and the decoys
   * { X, Z, key }. The hunter can change it on the map screen (js/core/spread-menu.js); left alone, it is a
   * good spot with a sensible spread for the wind. The wind belongs to the map (mapWind, east and north), so
   * moving or turning the kayak changes where it comes from as you sit. */
  function makeSetup(hunt, seed) {
    const r = mulberry(seed ^ 0x51f3), scene = hunt.scene || null, map = MAPS.make(hunt);
    const s = { hunt, scene, map, seed, shape: '', decoys: [] }, at = map.spots[0], w = SPREAD.windFor(r, !!map.river);
    let W = [w.x, w.z];
    s.pose = { x: at.x, y: at.y, h: at.h }; s.view = MAPS.view(map, s.pose);
    if (map.river) { // down a river the wind follows the channel
      const c = s.view.course, dx = c[3][0], dz = c[3][1], L = Math.hypot(dx, dz) || 1; W = [(w.x * dz + w.z * dx) / L, (w.z * dz - w.x * dx) / L];
    }
    s.windK = w.k; s.mapWind = MAPS.turnToMap(s.pose, W[0], W[1]);
    setPose(s, s.pose, SPREAD.DEFAULT); return s;
  }
  // put the kayak somewhere else. A ready-made spread is laid out again for the new spot. One you set yourself
  // comes along with a move; when you only turn, it stays where it is on the water.
  function setPose(s, pose, n) {
    const old = s.view, turned = Math.hypot(pose.x - s.pose.x, pose.y - s.pose.y) < 0.5;
    s.pose = { x: pose.x, y: pose.y, h: pose.h }; s.view = MAPS.view(s.map, s.pose);
    const [x, z] = MAPS.turnToKayak(s.pose, s.mapWind[0], s.mapWind[1]); s.wind = { x, z, k: s.windK };
    if (s.shape !== 'own') { setShape(s, SPREAD.bestShape(s.wind), n); return; }
    for (const d of s.decoys) { if (turned) { const m = old.toMap(d.X, d.Z), q = s.view.toKayak(m[0], m[1]); d.X = q[0]; d.Z = q[1]; } Object.assign(d, s.view.fit(d.X, d.Z)); }
    SPREAD.settle(s.view, s.decoys);
  }
  // lay out one of the ready-made shapes, keeping the decoys you already picked
  function setShape(s, shape, n) {
    const set = decoySet(s.hunt), r = mulberry(s.seed ^ 0x77), old = s.decoys;
    s.shape = shape;
    s.decoys = SPREAD.layout(shape, s.wind, s.view, n || old.length, r).map((q, i) => ({ X: q.X, Z: q.Z, key: old[i] ? old[i].key : decoyKey(set, i) }));
  }
  const decoyKey = (set, i) => i % 5 === 2 || i % 5 === 4 ? set.hen[i % set.hen.length] : set.drake[i % set.drake.length]; // two hens to three drakes
  let decoys = [], spread = null, setupNow = null; // spread: how ducks read it (SPREAD.read)
  function buildScene(seed, setup) {
    const r = mulberry(seed);
    setupNow = setup || makeSetup(G.hunt, seed);
    WIND.x = setupNow.wind.x; WIND.z = setupNow.wind.z; W3.setWind(WIND.x, WIND.z, setupNow.wind.k);
    spread = SPREAD.read(setupNow.decoys, setupNow.wind, setupNow.view);
    buildBackground(seed); // the 3D marsh for this hunt's sky, from where the kayak sits
    const intoWind = Math.atan2(-WIND.x, -WIND.z) * 180 / Math.PI; // decoys swing on their anchors and all face into the wind, the way ducks land
    decoys = setupNow.decoys.map(d => ({ X: d.X, Z: d.Z, key: d.key, ph: r() * 6.28, yaw: intoWind + (r() - 0.5) * 50 })); // each swings a little differently
    decoys.push({ X: spread.hole.X, Z: spread.hole.Z, jerk: true, ph: 0 });
    decoys.sort((a, b) => b.Z - a.Z);
  }
  // the wind blows toward (x, z). Reeds, ripples and decoys follow it, and ducks land into it.
  const WIND = { x: 1, z: 0.35 };

  // the real bird a decoy stands for: 'decoy_gadwall_hen' -> gadwall
  const decoySp = key => { const id = key.replace(/^decoy_|_(drake|hen)$/g, ''); return SP[id === 'scaup' ? 'lesser_scaup' : id] || { id, name: id, sizeIn: 23 }; };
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
    const L = lenPx(decoySp(d.key), Math.hypot(d.X, d.Z)) * DECOY_K * WATER_K;
    ctx.fillStyle = 'rgba(10,16,20,0.16)'; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + bob * 0.3 + L * 0.04, L * 0.46, L * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + L * 0.04, L * 0.56, L * 0.075, 0, 0, Math.PI * 2); ctx.stroke();
    // anchor cord from the keel, slanting down into the water ahead of the decoy
    const dir = Math.sin((d.yaw || 0) * Math.PI / 180) >= 0 ? 1 : -1, ax = p.sx + dir * L * 0.32, ay = p.sy + L * 0.05 + bob * 0.3;
    const ag = ctx.createLinearGradient(ax, ay, ax + dir * L * 0.3, ay + L * 0.2);
    ag.addColorStop(0, 'rgba(20,22,20,0.45)'); ag.addColorStop(1, 'rgba(20,22,20,0)');
    ctx.strokeStyle = ag; ctx.lineWidth = Math.max(0.6, L * 0.012); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + dir * L * 0.3, ay + L * 0.2); ctx.stroke();
  }


  // ---------- flight: js/core/flight.js flies the birds; this gives it the lie of the land ----------
  function flightPlace(sp, r) {
    const F = (G.hunt && G.hunt.flight) || {}, hole = SPREAD.pickHole(spread, r); // the hunt's own flight lines: see CONTRIBUTING.md
    const real = decoys.filter(d => !d.jerk), kin = q => q.id === sp.id || (sp.group !== 'dabbler' && q.group === sp.group);
    return FLY.makePlace({ wind: [WIND.x, WIND.z], hole: { X: hole.X, Z: hole.Z }, decoys: real, from: F.from || 'sides', climb: F.climb || 24, bend: F.bend || -1, over: F.over || 0, channel: F.channel == null ? 0.5 : F.channel, eye: EYE, course: setupNow.view.course, water: setupNow.view.onWater,
      draw: spread.draw, match: real.some(d => kin(decoySp(d.key))), shy: SHY });
  }

  // ---------- tunables: fixed for now, meant to improve with levels later ----------
  const TUNE = {
    retrieveSec: 1.8,        // hold time to retrieve one bird (until Mac is unlocked)
    reloadSecPerShell: 1.5,  // time to load each shell
    shells: 3,               // magazine size
  };

  // ---------- game state ----------
  const G = { state: 'menu', hunt: HUNTS[0], daily: false, seed: 1, t: 0, time: 90, flocks: [], fallers: [], floaters: [], fx: [], schedule: [],
    score: 0, bag: [], shells: 3, reloadT: 0, reloading: false, retrieve: [], hold: null, limitHit: false, shots: [], passes: 0, calls: [0, 0], ended: false, rng: Math.random, attractT: 0, dog: false }; // dog: Mac is along on this hunt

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
    const [fmin, fmax] = sp.flight.flock || [2, 6];
    const n = clamp(Math.round(lerp(fmin, Math.min(fmax, sp.group === 'teal' ? 7 : 5), r())), 1, 7);
    const birds = [];
    for (let i = 0; i < n; i++) birds.push(makeBird(id, r() < 0.56 ? 'drake' : 'hen', i, r));
    // mixed flocks: a look-alike tags along
    if (r() < 0.22) {
      const pool = (sp.lookalikes || []).map(x => parseLook(x).id).filter(x => mix[x] && x !== id);
      const other = pool.length ? pool[Math.floor(r() * pool.length)] : weightedPick(mix, r);
      if (SP[other]) birds.push(makeBird(other, r() < 0.5 ? 'drake' : 'hen', n, r));
    }
    const fl = { id, sp, birds, kind, viol: false, attract, talkT: 1 + Math.random() * 4 };
    fl.flight = new FLY.Flight({ place: flightPlace(sp, r), sp, birds, kind, side, r, on: (what, e) => birdEvent(fl, what, e) });
    if (!attract && G.t < 12) for (let k = G.t < 4 ? 9 : 5; k > 0; k--) fl.flight.update(1); // you were set up before shooting light: the first birds are already on their way
    G.flocks.push(fl);
  }
  function makeBird(id, sex, i, r) {
    return { id, birdId: true, sp: SP[id], sex, key: `${id}_${(G.hunt.eclipse && sex === 'drake') ? 'hen' : sex}`, eclipse: !!G.hunt.eclipse, ph: r() * 10, alive: true, minRange: 999 };
  }
  const onWater = b => b.act === 'sit';
  // how long a live bird is drawn, in px: flying birds get the full size boost, eased down to about the decoys' size as they settle
  const birdLen = (b, range) => lenPx(b.sp, range) * lerp(SIT_K, 1, clamp(b.pos[1] / 6, 0, 1));
  // a bird touched down or jumped: splash, and somebody usually has something to say about it
  function birdEvent(fl, what, e) {
    if (what === 'spook') { if (!fl.attract && G.state === 'play') { const h = fl.birds.find(b => b.alive && b.sex === 'hen'); if (h) sfx.voice(h, 'alarm'); toast('Too close. They saw you', 'info', 1700); } return; }
    const b = e.b, X = b.pos[0], Z = b.pos[2];
    G.fx.push({ k: 'splash', X, Z, t: 0, small: true });
    if (fl.attract) return;
    if (what === 'touch') sfx.land(X, Z);
    else { sfx.flush(X, Z); if (b.sex === 'hen' && Math.random() < 0.6) sfx.voice(b, 'alarm'); }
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
        return lim.hen === 0 ? { ok: false, why: `Hen ${nm.toLowerCase()}s are closed in this hunt`, short: `no hen ${nm.toLowerCase()}s this hunt` } : { ok: false, why: `Over the hen ${nm.toLowerCase()} limit of ${lim.hen}`, short: `hen ${nm.toLowerCase()} limit already filled` };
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
    G.fx.push({ k: 'flash', t: 0 }); mac.excite(0.7);
    G.fx.push({ k: 'ring', x: tx, y: ty, t: 0 });
    // find birds in the pattern
    // The pattern is a cone: about 19 inches across at 40 yards with life-size birds, so it covers the same
    // share of the flock at any range. Only the bird closest to your tap gets a little touch-screen help.
    const cone = 0.013 * Math.sqrt(BIRD_K / BIRD_SIZES.real) * W3.focal(); // pattern radius in px
    const assist = 10 + BIRD_K * 3.5; // px of slack for a finger on the bird you aimed at
    const cands = [];
    for (const fl of G.flocks) for (const b of fl.birds) {
      if (!b.alive) continue;
      const pos = b.pos, p = project(...pos), L = birdLen(b, p.range); if (!p.vis) continue;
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
    let anyHit = false, skybust = false, legalKills = 0, illegal = false; // legalKills: birds shot on the wing
    hits.forEach((c, i) => {
      const r = c.p.range;
      if (r > 45) skybust = true;
      const pk = r <= 35 ? 0.95 : r <= 45 ? 0.62 : 0.1;
      if (Math.random() < pk * (i === 0 ? 1 : 0.6)) { const sat = onWater(c.b); if (!kill(c)) illegal = true; else if (!sat) legalKills++; anyHit = true; }
    });
    for (const fl of G.flocks) fl.flight.shot(hits.some(c => c.fl === fl)); // the gun goes off: everything close flares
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
    const swat = onWater(b), yaw0 = b.psi / B3.DEG;
    if (swat) floatBird(b, pos[0], pos[2], yaw0);
    else {
      const vel = [b.vel[0] * 0.55, 1.6, b.vel[2] * 0.55], tf = (vel[1] + Math.sqrt(vel[1] ** 2 + 21 * pos[1])) / 10.5; // seconds until it hits the water
      // bend the fall so it comes down in front of you, where you can see to retrieve it
      let Z = Math.max(7, pos[2] + vel[2] * tf), X; const xm = 0.7 * Z; X = clamp(pos[0] + vel[0] * tf, -xm, xm);
      const V = setupNow.view; if (!V.onWater(X, Z) && Math.hypot(X, Z) < 60) { const q = V.fit(X, Z); X = q.X; Z = q.Z; } // and on open water, not behind the cover
      vel[0] = (X - pos[0]) / tf; vel[2] = (Z - pos[2]) / tf;
      G.fallers.push({ b, pos: pos.slice(), vel, spin: (Math.random() - 0.5) * 6, rot: 0, t: 0, yaw0 });
    }
    const leg = legality(b);
    const entry = { id: b.id, sex: b.sex, key: b.key, range: Math.round(p.range), ok: leg.ok, why: leg.why, eclipse: b.eclipse };
    G.bag.push(entry);
    let verdict;
    if (leg.ok) {
      let pts = 100, extra = '';
      if (swat) extra = ' · on the water';
      else if (p.range >= 20 && p.range <= 35) { pts += 25; extra = ' · clean shot +25'; }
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
  // a downed bird on the water, belly-up or tipped on its side
  function floatBird(b, X, Z, yaw) {
    G.floaters.push({ b, X, Z, t: 0, yaw: yaw + (Math.random() - 0.5) * 60, belly: Math.random() < 0.4, tilt: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8) });
    G.fx.push({ k: 'splash', X, Z, t: 0 }); sfx.splash(X, Z);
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

  // ---------- retrieve: hold the right bird's button, first down first in. With Mac along, one tap sends him ----------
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
    const how = G.dog ? 'Tap to send Mac' : 'Hold to retrieve';
    $('#callit .q').textContent = n > 1 ? `${how} · ${n} birds down` : how;
  }
  function renderRetrieve() {
    cancelHold();
    const it = G.retrieve[0], card = $('#callit');
    if (!it || G.state !== 'play') { card.style.display = 'none'; updateReloadUI(); return; }
    updateRetrieveTitle();
    const box = $('#callit .opts'); box.innerHTML = '';
    it.opts.forEach(o => {
      const bt = document.createElement('button'); bt.className = 'opt hold';
      const ready = performance.now() + 250; // so a double tap doesn't answer for the next bird too
      const bad = it.wrong.has(o);
      bt.innerHTML = `<span class="fill"></span><span class="txt">${bad ? `Not a ${o}` : `Retrieve ${o}`}</span>`;
      if (bad) { bt.classList.add('wrong'); bt.disabled = true; }
      const end = () => { if (G.hold && G.hold.bt === bt) cancelHold(); };
      bt.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault();
        if (bt.disabled || G.state !== 'play' || G.retrieve[0] !== it) return;
        if (G.dog) { if (performance.now() > ready) pick(it, o, bt); return; }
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
  function finishHold() { const { it, o, bt } = G.hold; G.hold = null; pick(it, o, bt); }
  // you said which bird it is: right, and it comes in (or Mac goes for it); wrong, and you try again
  function pick(it, o, bt) {
    if (o !== it.correct) {
      it.wrong.add(o); it.first = false;
      bt.classList.add('wrong'); bt.disabled = true; bt.style.setProperty('--fill', 0); bt.querySelector('.txt').textContent = `Not a ${o}`;
      sfx.blip(false); toast(`That's not a ${o}. Pick the right bird`, 'info', 1600);
      return;
    }
    G.retrieve.shift();
    if (G.dog) mac.send(it); else G.floaters = G.floaters.filter(f => f.b !== it.b);
    G.calls[1]++;
    const did = G.dog ? `Mac's on it: ${it.correct}` : `Retrieved: ${it.correct}`;
    if (it.first) { G.calls[0]++; G.score += 25; toast(`${did} · ID'd right +25`, 'good', 1500); }
    else toast(did, 'info', 1500);
    sfx.blip(true);
    if (!G.dog) setTimeout(() => { if (G.state === 'play') applyVerdict(it.verdict); }, 380);
    updateHud(); renderRetrieve(); updateReloadUI();
  }
  // what Mac runs into on his way out and back
  const macEnv = {
    decoys: [], watch: null,
    floating: b => G.floaters.find(f => f.b === b),
    on(what, d) {
      if (what === 'in' || what === 'out') { G.fx.push({ k: 'splash', X: d.X, Z: d.Z, t: 0, small: what === 'out' }); if (G.state === 'play') sfx.land(d.X, d.Z); }
      else if (what === 'got') { G.floaters = G.floaters.filter(f => f.b !== d.b); G.fx.push({ k: 'splash', X: mac.X, Z: mac.Z, t: 0, small: true }); }
      else if (what === 'back' && G.state === 'play') { sfx.blip(true); applyVerdict(d.verdict); }
    },
  };
  function updateMac(dt) {
    macEnv.decoys = setupNow.decoys;
    // he watches the next bird to fetch, or else the closest birds in the air
    const down = G.retrieve.length && G.floaters.find(f => f.b === G.retrieve[0].b); let w = down ? { X: down.X, Z: down.Z } : null, near = 90;
    if (!w) for (const fl of G.flocks) for (const b of fl.birds) if (b.alive && b.pos[2] > 0) { const d = Math.hypot(...b.pos); if (d < near) { near = d; w = { X: b.pos[0], Z: b.pos[2] }; } }
    if (w && near < 50) mac.excite(0.4);
    macEnv.watch = w; mac.update(dt, macEnv);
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
  function startHunt(hunt, daily, seed, setup) {
    G.hunt = hunt; G.dog = UNLOCK.dog(); mac.reset(); G.daily = daily; G.seed = seed >>> 0; G.rng = mulberry(G.seed);
    skyName = hunt.sky; sceneOpts = hunt.scene || null; bgKey = ''; buildScene(G.seed ^ 0x9e37, setup); W3.setView(0, -0.04);
    Object.assign(G, { state: 'play', t: 0, time: 90, flocks: [], fallers: [], floaters: [], fx: [], score: 0, bag: [], shells: TUNE.shells, reloadT: 0, reloading: false, retrieve: [], hold: null, limitHit: false, shots: [], passes: 0, calls: [0, 0], ended: false, limitTimer: 0, bust: null, bustT: 0, bonuses: [], limitAt: 0 });
    bonusQ.length = 0; $('#bonus').className = '';
    // flock schedule (deterministic for the daily hunt)
    const r = G.rng; G.schedule = [];
    let t = 0.5; while (t < 72) { G.schedule.push(t); t += lerp(5.2, 8.5, r()); }
    G.spawnR = mulberry(G.seed ^ 0xabcdef);
    showOnly(null); $('#hud').style.display = 'block'; $('#shells').style.display = 'flex'; $('#reloadBtn').style.display = $('#callBtn').style.display = 'block'; closeCallIt(); updateReloadUI();
    updateShells(); updateHud();
    sfx.ambience(true); caller.notes = []; G.callT = 0; G.quietT = 0; $('#callBtn .txt').textContent = 'Call';
    if (!store.get('called', false)) setTimeout(() => { if (G.state === 'play') toast('Hold Call for each quack. Let go to end the note', 'info', 3600); }, 2500);
  }

  function update(dt) {
    G.t += dt;
    if (G.state === 'play') {
      G.time -= dt;
      while (G.schedule.length && G.schedule[0] <= 90 - G.time) { G.schedule.shift(); spawnFlock(G.spawnR, false); }
      if (G.bust) { G.bustT -= dt; if (G.bustT <= 0) endHunt(false); }
      updateReload(dt); updateCall(dt);
      if (G.hold && !G.bust) updateHold(dt);
      if (G.dog) updateMac(dt);
      // limited out: the hunt ends once every bird is in hand
      if (G.limitHit && !G.limitTimer && !G.retrieve.length && !mac.busy() && !G.fallers.length && !G.bust) G.limitTimer = 1.8 + limitBonuses() * 1.2;
      if (G.limitTimer > 0) { G.limitTimer -= dt; if (G.limitTimer <= 0) endHunt(true); }
      if (G.time <= 0 && !G.ended) {
        // time's up while Mac is still swimming in with the last of your limit: that's a limit
        G.time = 0; const made = G.limitHit && !G.retrieve.length && mac.busy() && !G.bust; if (made && !G.limitTimer) limitBonuses(); endHunt(made);
      }
      updateTimer();
    } else if (G.state === 'menu' || G.state === 'brief' || G.state === 'end') {
      G.attractT -= dt;
      if (G.attractT <= 0 && G.flocks.length < 2) { G.attractT = 4 + Math.random() * 4; spawnFlock(Math.random, true); }
    }
    if (G.state === 'paused') return;
    // flocks
    for (const fl of G.flocks) {
      const fg = fl.flight; fg.update(dt);
      let near = 1e9;
      for (const b of fl.birds) if (b.alive) { const d = Math.hypot(...b.pos); b.minRange = Math.min(b.minRange, d); near = Math.min(near, d); }
      if (fl.attract || G.state !== 'play') continue;
      if (fg.phase === 'leave' && near > 75 && !fl.judged) { fl.judged = true; flockLeft(fl); }
      for (const b of fl.birds) b.heads = fg.perk > 0; // heads up when they hear you
      talk(fl, near, dt);
    }
    G.flocks = G.flocks.filter(fl => !fl.flight.done);
    if (G.state === 'play') sfx.wings(G.flocks);
    // fallers
    for (const f of G.fallers) {
      f.t += dt; f.vel[1] -= 10.5 * dt;
      f.pos = f.pos.map((v, i) => v + f.vel[i] * dt); f.rot += f.spin * dt;
      if (f.pos[1] <= 0) { f.done = true; floatBird(f.b, f.pos[0], f.pos[2], f.yaw0 + f.rot * 30); }
    }
    G.fallers = G.fallers.filter(f => !f.done);
    for (const e of G.fx) e.t += dt;
    G.fx = G.fx.filter(e => e.t < (e.k === 'splash' ? 1.6 : e.k === 'txt' ? 1.1 : e.k === 'flash' ? 0.12 : 0.45));
    for (const fl of G.floaters) fl.t += dt;
  }

  // birds talk now and then, one flock at a time, and never over your calling
  function talk(fl, near, dt) {
    fl.talkT -= dt; if (fl.talkT > 0 || G.t < G.quietT) return;
    const live = fl.birds.filter(b => b.alive), ph = fl.flight.phase; fl.talkT = 6 + Math.random() * 9;
    if (near > 80) return;
    const says = live.filter(b => sfx.talks(b)); if (!says.length) return;
    sfx.voice(says[Math.floor(Math.random() * says.length)], ph === 'down' ? 'sit' : 'fly'); G.quietT = G.t + 3.5 + Math.random() * 3;
  }

  // ---------- the duck call: hold the button for each note ----------
  function callDown() {
    if (G.state !== 'play' || G.bust || caller.on) return;
    G.quietT = Math.max(G.quietT, G.t + 2); mac.excite(1); sfx.callOn(caller.press(G.t)); $('#callBtn').classList.add('on');
  }
  function callUp() {
    if (!caller.on) return;
    const c = caller.release(G.t); sfx.callOff(); $('#callBtn').classList.remove('on');
    if (G.state !== 'play') return;
    store.set('called', true);
    $('#callBtn .txt').textContent = { hail: 'Hail call', greet: 'Greeting', feed: 'Feeding', quack: 'Quack' }[c.what]; G.callT = 1.4;
    G.quietT = Math.max(G.quietT, G.t + 1.5);
    // the birds are the answer: they lean toward you, swing back, or flare. No message says so
    for (const fl of G.flocks) { const did = fl.flight.hear(c.what, c.dur); if (did === 'turned') fl.judged = false; }
  }
  function updateCall(dt) {
    if (caller.on && caller.held(G.t) >= window.Calling.LONGEST) callUp(); // out of breath
    if (G.callT > 0) { G.callT -= dt; if (G.callT <= 0) $('#callBtn .txt').textContent = 'Call'; }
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
  const hazeBase = () => skyName === 'first' ? 0.0035 : skyName === 'overcast' ? 0.0042 : skyName === 'dawn' ? 0.0045 : 0.0026;
  // how much of a bird the air hides at a range, 0 to 1. Fog hides nearly everything past 60 yards or so and thins as the hunt goes on
  const hazeOf = (r, prog) => skyName === 'fog' ? 1 - Math.exp(-Math.pow(r / lerp(37, 62, prog), 2)) : 1 - Math.exp(-r * hazeBase());
  function huntProgress() { return G.state === 'play' || G.state === 'paused' ? clamp(1 - G.time / 90, 0, 1) : G.state === 'end' ? 1 : 0.4; }
  function render(dt) {
    buildBackground();
    const t = G.t, prog = huntProgress();
    W3.progress(prog);
    W3.render(t);
    ctx = sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, uc.width, uc.height); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const d of decoys) drawDecoy(d, t);

    // splash rings on the water (droplets go on the foreground layer)
    for (const e of G.fx) if (e.k === 'splash') {
      const p = project(e.X, 0, e.Z), k = e.t / 1.6;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`; ctx.lineWidth = 1.5;
      const q = e.small ? 0.55 : 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy, (6 + k * 46) * q, (2 + k * 10) * q, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // wakes around birds left on the water
    for (const f of G.floaters) { const p = project(f.X, 0, f.Z), L = lenPx(f.b.sp, p.range) * WATER_K * 1.15; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(p.sx, p.sy + L * 0.03, L * 0.62, L * 0.08, 0, 0, Math.PI * 2); ctx.stroke(); }
    if (G.dog && mac.state !== 'sit') wake(t);
    draw3D(t, dt || 0, prog);
    W3.renderFg(); // the kayak and the reeds right around you, in front of the birds
    // effects layer: splash droplets, muzzle flash, shot rings, yardage
    ctx = fctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, fgc.width, fgc.height); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const e of G.fx) if (e.k === 'splash' && !e.small && e.t < 0.4) {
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

  // the V of ripples behind Mac when he is swimming
  function wake(t) {
    const a = mac.yaw * B3.DEG, s = Math.sin(a), c = Math.cos(a), near = clamp(Math.hypot(mac.X, mac.Z) / 14, 0.35, 1);
    ctx.lineWidth = 1.4;
    for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) {
      const pts = []; for (let k = 0; k <= 7; k++) { const back = (k * 0.62 - 0.9 + i * 0.35) * near, out = (0.25 + i * 0.22 + k * (0.2 + i * 0.05)) * near + 0.05 * Math.sin(t * 6 + k + i); pts.push(project(mac.X - s * back + c * out * sd, 0, mac.Z - c * back - s * out * sd)); }
      if (pts.some(p => !p.vis)) continue;
      ctx.strokeStyle = `rgba(255,255,255,${0.34 - i * 0.09})`; ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy)); ctx.stroke();
    }
  }
  // Mac, his stand, and the bird in his mouth
  const limp = (() => { const p = B3.swimPose(0, 0, { alert: 0 }); if (p.neck) Object.assign(p.neck, { up: 40, upFlipped: 40, look: 0, level: 0, turn: 0 }); return p; })(); // wings shut, head hanging
  function drawMac(t, prog) {
    const R = FL.R;
    for (const q of mac.parts(BIRD_K * WATER_K)) {
      const p = project(q.X, q.Y, q.Z); if (!p.vis || p.sx < -W * 0.5 || p.sx > W * 1.5) continue;
      const o = { cx: p.sx * DPR, cy: p.sy * DPR, k: W3.focal() / Math.max(1, p.range) / DOG.CM * q.k * DPR, ray: [q.X, q.Y - EYE, q.Z], haze: hazeOf(p.range, prog), hazeCol: W3.hazeAt(p.sx, p.sy), yaw: q.yaw, pitch: q.pitch || 0, roll: q.roll || 0, pose: B3.restPose };
      if (q.bird) { // held across his mouth, limp
        if (!FL.has(q.bird.key)) continue;
        const S = D3.SPECIES[q.bird.id]; o.k *= 0.8 * q.bird.sp.sizeIn * 2.54 / (S.modelLen || 61.4); o.roll = 165; o.pose = limp; R.drawDuck(q.bird.key, o); continue;
      }
      if (!FL.has(q.key)) continue;
      if (q.clip != null) o.clipY = q.clip * DOG.CM / q.k;
      if (q.refl) R.drawDuck(q.key, Object.assign({}, o, { refl: { a: 0.5, col: W3.waterAt(p.sx, p.sy + 8), wob: [0.9 * DPR, 6.283 / (5 * DPR), t * 2.6] } }));
      R.drawDuck(q.key, o);
    }
  }

  // 3D layer: decoys, birds on the water, flying and falling birds, drawn far to near
  const spOfKey = k => k.slice(0, k.lastIndexOf('_'));
  function draw3D(t, dt, prog) {
    if (!FL) return;
    const R = FL.R;
    R.begin(B3.lightFor(skyName, prog, (setupNow.map.spots[0].h - setupNow.pose.h) / B3.DEG)); // the sun stays put when the kayak turns
    const items = [];
    for (const d of decoys) if (!d.jerk) items.push({ kind: 'decoy', d, key: d.key, X: d.X, Y: 0, Z: d.Z });
    for (const f of G.floaters) items.push({ kind: 'float', f, b: f.b, key: f.b.key, X: f.X, Y: 0, Z: f.Z });
    for (const fl of G.flocks) for (const b of fl.birds) if (b.alive) items.push({ kind: onWater(b) ? 'swim' : 'fly', b, key: b.key, X: b.pos[0], Y: b.pos[1], Z: b.pos[2] });
    for (const f of G.fallers) items.push({ kind: 'fall', f, b: f.b, key: f.b.key, X: f.pos[0], Y: f.pos[1], Z: f.pos[2] });
    if (G.dog) { const s = mac.state === 'sit' ? DOG.STAND : mac; items.push({ kind: 'mac', X: s.X, Y: 0, Z: s.Z }); }
    for (const it of items) it.p = project(it.X, it.Y, it.Z);
    items.sort((a, b) => b.p.range - a.p.range);
    for (const it of items) {
      if (it.kind === 'mac') { drawMac(t, prog); continue; }
      if (!FL.has(it.key)) continue;
      const id = spOfKey(it.key), S = D3.SPECIES[id], sp = SP[id] || SP[id.replace('decoy_', '').replace('scaup', 'lesser_scaup')] || { sizeIn: S.sizeIn || 23 };
      const p = it.p; if (!p.vis || p.range < 2) continue;
      const L = it.kind === 'fly' || it.kind === 'swim' ? birdLen(it.b, p.range) : lenPx(sp, p.range) * (it.kind === 'decoy' ? DECOY_K * WATER_K : it.kind === 'float' ? WATER_K * 1.15 : 1);
      if (p.sx < -L * 1.5 || p.sx > W + L * 1.5 || p.sy < -L * 1.2 || p.sy > H + L * 0.3) continue;
      const k = L / 61 * (61.4 / (S.modelLen || 61.4)) * DPR;
      const o = { cx: p.sx * DPR, cy: p.sy * DPR, k, ray: [it.X, it.Y - EYE, it.Z], haze: 1 - (1 - hazeOf(p.range, prog)) * clamp((FLY.GONE - p.range) / 45, 0, 1), hazeCol: W3.hazeAt(p.sx, p.sy) };
      if (it.kind === 'fly') {
        const b = it.b, v = b.vel, hs = Math.hypot(v[0], v[2]), landing = b.act === 'land' && b.landK > 0, jumping = b.act === 'jump';
        let pose = B3.flyPose(b, b.mode === 'cup' ? 'cupped' : b.mode, dt, t, S);
        if (pose.feet > 0) pose.feet = b.feet ? pose.feet : 0;
        if (landing && B3.landPose) pose = B3.landPose(b.landK, t, b.ph); else if (jumping && B3.jumpPose) pose = B3.jumpPose(b.jumpK, t, b.ph);
        o.yaw = b.psi / B3.DEG; o.roll = -b.bank / B3.DEG; o.pose = pose;
        o.pitch = clamp(Math.atan2(v[1], Math.max(3, hs)) / B3.DEG * 0.7, -30, 40) * (landing || jumping ? 0.2 : 1);
      } else if (it.kind === 'swim') { // a live duck on the water
        const b = it.b;
        o.yaw = b.psi / B3.DEG; o.pitch = 1.5 * Math.sin(t * 1.5 + b.ph); o.roll = 2 * Math.sin(t * 1.2 + b.ph * 1.3); o.cy += Math.sin(t * 1.5 + b.ph) * 0.5 * DPR;
        if (B3.swimPose) o.pose = B3.swimPose(t, b.ph, { alert: b.react > 0 || b.heads ? 1 : 0.35 }); else { o.pose = B3.restPose; o.noWings = true; }
        o.clipY = B3.SWIM_CLIP == null ? -2.6 : B3.SWIM_CLIP;
        R.drawDuck(it.key, Object.assign({}, o, { refl: { a: 0.55, col: W3.waterAt(p.sx, p.sy + L * 0.08), wob: [0.9 * DPR, 6.283 / (5 * DPR), t * 2.6 + b.ph] } }));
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
  const mapEl = $('#ovSpread');
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (G.state !== 'paused') update(dt);
    if (!mapEl.classList.contains('show')) render(G.state === 'paused' ? 0 : dt); // the map screen covers the whole marsh, so let the phone rest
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
    for (const it of mac.jobs) G.score += it.verdict.pts; // and so are the ones Mac is still bringing in
    mac.jobs = []; G.retrieve = []; stopReload(); setTimeout(() => { $('#toasts').innerHTML = ''; }, 700);
    bonusQ.length = 0; setTimeout(() => { if (!bonusBusy) $('#bonus').className = ''; }, 700);
    if (limited) { G.score += 150; }
    if (G.bust) G.score = 0; // ticketed: the whole hunt scores zero
    callUp(); G.state = 'end'; sfx.wings([]); sfx.ambience(false);
    closeCallIt(); $('#hud').style.display = 'none'; $('#shells').style.display = 'none'; $('#reloadBtn').style.display = $('#callBtn').style.display = 'none';
    const legal = G.bag.filter(b => b.ok).length, viol = G.bag.filter(b => !b.ok).length;
    const best = store.get('best', {}); const prevBest = best[G.hunt.id] || 0;
    const opened = UNLOCK.add(G.score); // before the new best is saved, so it can tell what is new
    if (G.score > prevBest) { best[G.hunt.id] = G.score; store.set('best', best); }
    showUnlocks(opened);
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
  // on the results screen: what this score opened, and what comes next
  function showUnlocks(got) {
    const nx = UNLOCK.next(), el = $('#endUnlock');
    el.innerHTML = got.map(u => `<h3 class="head">Unlocked: ${u.name}</h3><p>${u.what}</p>`).join('') + (nx ? `<p class="${got.length ? 'small' : ''}">${got.length ? 'Next' : `<b>Next unlock</b>`}: ${nx.name}, at a best score of ${nx.at}. Yours is ${UNLOCK.top()}.</p>` : '');
    el.classList.toggle('got', got.length > 0); el.style.display = el.innerHTML ? 'block' : 'none';
    if (got.length) { const fresh = store.get('fresh', []); store.set('fresh', fresh.concat(got.map(u => u.id))); }
  }
  function emojiGrid() { return G.shots.map(s => ({ legal: '🟩', viol: '🟥', sky: '🟨', miss: '⬜' }[s] || '⬜')).join(''); }
  function dateKey() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

  function brief(hunt, daily) {
    const seed = (Math.random() * 2 ** 31) | 0;
    G.pending = { hunt, daily, seed, setup: makeSetup(hunt, seed) }; // today's wind, and a spread to suit it
    showWind();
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
  function showWind() { $('#briefWind').textContent = `${SPREAD.windText(G.pending.setup.wind)}. ${SPREAD.advice(SPREAD.read(G.pending.setup.decoys, G.pending.setup.wind, G.pending.setup.view)).head}`; }

  // paint every bird the hunt needs before it starts (they keep painting while you read the rules)
  let readyToken = 0;
  function readyBirds(hunt) {
    const bt = $('#bStart'), tok = ++readyToken;
    if (!FL) { bt.disabled = true; bt.textContent = 'This device can\u2019t show the 3D birds'; return; }
    const keys = huntKeys(hunt, G.pending && G.pending.hunt === hunt ? G.pending.setup : null); FL.pin('hunt', keys); FL.unpin('next');
    const left = keys.filter(k => !FL.has(k)).length;
    if (!left) { bt.disabled = false; bt.textContent = 'Start hunt'; return; }
    bt.disabled = true; bt.textContent = `Getting the birds ready\u2026`;
    FL.need(keys, (d, n) => { if (tok === readyToken) bt.textContent = `Getting the birds ready\u2026 ${Math.round(100 * d / n)}%`; })
      .then(() => { if (tok === readyToken) { bt.disabled = false; bt.textContent = 'Start hunt'; } });
  }
  function huntList() {
    const best = store.get('best', {}); const box = $('#huntList'); box.innerHTML = '';
    const top = UNLOCK.top(), fresh = store.get('fresh', []), dog = UNLOCK.dog();
    const m = document.createElement('div'); m.className = 'macrow';
    m.innerHTML = `<img src="images/mac.webp" alt=""><div><div class="t">${dog ? 'Mac is hunting with you' : 'Hunt with Mac'}</div><div class="d">${dog ? 'Tap the right bird and he fetches it. No more holding the button.' : `Score ${window.Unlocks.DOG} on any hunt and he'll fetch your birds.`}</div>${dog ? '' : `<div class="prog"><i style="width:${Math.round(100 * clamp(top / window.Unlocks.DOG, 0, 1))}%"></i></div>`}</div>`;
    box.appendChild(m);
    HILO.forEach(h => {
      const open = UNLOCK.hunt(h), isNew = open && fresh.includes(h.id);
      const bt = document.createElement('button'); bt.className = 'hunt' + (open ? '' : ' locked');
      bt.innerHTML = `<div><div class="t">${open ? '' : '🔒 '}${h.name}${isNew ? '<span class="tag">New</span>' : ''}</div><div class="d">${open ? h.sub : `Score ${h.unlock} on any hunt to unlock. Your best is ${top}.`}</div></div><div class="best">${best[h.id] != null ? 'Best ' + best[h.id] : ''}</div>`;
      bt.addEventListener('click', () => {
        if (!open) { toast(`Score ${h.unlock} on any hunt to unlock ${h.name}`, 'info', 2200); return; }
        if (isNew) store.set('fresh', fresh.filter(x => x !== h.id)); brief(h, false);
      });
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

  const sfx = window.Sounds.create(store, () => W3.yaw); // js/core/sounds.js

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
    if (e.key === ' ' || e.key === 'c') { e.preventDefault(); if (!e.repeat) callDown(); return; }
    const k = 0.06;
    if (e.key === 'ArrowLeft') W3.look(-k, 0); else if (e.key === 'ArrowRight') W3.look(k, 0);
    else if (e.key === 'ArrowUp') W3.look(0, k); else if (e.key === 'ArrowDown') W3.look(0, -k);
    else if (e.key === 'r' || e.key === 'R') startReload();
    else if (e.key === 'Escape' || e.key === 'p') pause();
    else return;
    e.preventDefault();
  });
  $('#reloadBtn').addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); startReload(); });
  window.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'c') callUp(); });
  const cb = $('#callBtn');
  cb.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); try { cb.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } callDown(); });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) cb.addEventListener(k, callUp);
  cb.addEventListener('contextmenu', e => e.preventDefault());
  function pause() { if (G.state !== 'play') return; callUp(); sfx.wings([]); G.state = 'paused'; navStack.length = 0; showOnly('ovPause'); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  $('#bResume').addEventListener('click', () => { G.state = 'play'; showOnly(null); last = performance.now(); });
  $('#bQuit').addEventListener('click', () => { G.state = 'menu'; G.flocks = []; G.fallers = []; G.floaters = []; G.retrieve = []; mac.reset(); stopReload(); $('#hud').style.display = 'none'; $('#shells').style.display = 'none'; $('#reloadBtn').style.display = $('#callBtn').style.display = 'none'; closeCallIt(); sfx.ambience(false); navStack.length = 0; go('ovTitle'); });
  $('#bHunts').addEventListener('click', () => { sfx.unlock(); huntList(); go('ovHunts'); });
  $('#bGuide').addEventListener('click', () => { guideList(); go('ovGuide'); });
  $('#bHow').addEventListener('click', () => go('ovHow'));
  $('#bStart').addEventListener('click', () => { sfx.unlock(); const { hunt, seed, setup } = G.pending; startHunt(hunt, false, seed, setup); });
  $('#bSpread').addEventListener('click', () => { go('ovSpread'); spreadMenu.open(G.pending.setup); });
  $('#bAgain').addEventListener('click', () => brief(G.hunt, false));
  $('#bHome').addEventListener('click', () => { G.state = 'menu'; G.floaters = []; navStack.length = 0; go('ovTitle'); });
  $('#bShare').addEventListener('click', share);
  $('#gdBack').addEventListener('click', () => { gd.active = false; back(); });
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));
  const mb = $('#bMute'); const setMuteLabel = () => mb.textContent = `Sound: ${sfx.muted ? 'off' : 'on'}`; setMuteLabel();
  mb.addEventListener('click', () => { sfx.setMuted(!sfx.muted); setMuteLabel(); renderOpts(); });

  // ---------- the decoy spread screen: js/core/spread-menu.js ----------
  const spreadMenu = window.SpreadMenu.create({
    kinds: () => Object.keys(D3.SPECIES).filter(k => /^decoy_/.test(k) && !/_sculpt$/.test(k)).map(id => ({ id, sp: decoySp(id + '_drake') })),
    thumb, shortName, setShape, setPose, decoyKey: i => decoyKey(decoySet(G.pending.hunt), i), store,
    done: () => { showWind(); readyBirds(G.pending.hunt); back(); },
  });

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
    W3.setQuality(OPT.quality); bgKey = ''; buildScene(7, setupNow); // rebuild the marsh at the new detail level
  });
  $('#oReset').addEventListener('click', () => { UNLOCK.keep(); store.set('best', {}); toast('Best scores cleared. Your unlocks stay', 'info'); });

  // ---------- boot ----------
  window.addEventListener('resize', resize);
  resize(); skyName = 'dawn'; buildScene(7); navStack.push('ovTitle');
  G.attractT = 0.3;
  if (FL) { FL.pin('menu', ['decoy_mallard_drake', 'decoy_mallard_hen', 'mallard_drake', 'mallard_hen']); FL.need(['decoy_mallard_drake', 'decoy_mallard_hen', 'mallard_drake', 'mallard_hen']).then(() => { const h = HUNTS[0]; if (!FL.pins.hunt) { FL.pin('next', huntKeys(h)); return FL.need(huntKeys(h)); } }); } // the first hunt paints ahead
  requestAnimationFrame(loop);

  // test hooks (harmless in production)
  window.KG = { mac, UNLOCK, W3, OPT, G, HUNTS, TUNE, startReload, FL: () => FL, setSky: n => { skyName = n; bgKey = ''; }, decoys: () => decoys.map(d => [d.key, Math.round(d.Z), Math.round(d.X)]), huntKeys, spread: () => spread, setup: () => setupNow, makeSetup, setShape, setPose, readyBirds, brief, startHunt, fire, project, lenPx, callDown, callUp, caller, sfx, update, render, legality, endHunt, bonus, spawnFlock, mulberry };
})();
