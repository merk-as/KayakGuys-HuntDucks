/* Birds3D: puts the WebGL ducks (D3 engine) into the 2D game.
 * - Paint pool: feather textures are painted in Web Workers (OffscreenCanvas) when the browser allows it,
 *   otherwise one bird at a time on the main thread between frames.
 * - Flock: a renderer plus the models it has on the GPU, loaded on demand, least-recently-used dropped.
 * - Poses for flying (flap / glide / cupped with smooth blends), tumbling after a hit, floating on the water,
 *   and decoys.
 */
(function (G) {
  'use strict';
  const D3 = G.D3;
  const TEXK = 0.5;           // game-size textures: about a quarter of the Duck Lab's pixels
  D3.TEXK = TEXK;
  const GAME_HZ = 1.0;        // the lab's wingbeats (already x1.16 the field-guide rate) are used as-is

  // ---------------------------------------------------------------------
  //  Paint pool
  // ---------------------------------------------------------------------
  const Pool = (() => {
    const cache = new Map();   // key -> tx (kept for a few birds so a second renderer can reuse them)
    const jobs = new Map();    // key -> { sp, sex, resolve, reject, promise, started }
    const queue = [];
    let workers = [], idle = [], useWorkers = false, mainBusy = false;

    function canWork() {
      try { return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(4, 4).getContext('2d'); }
      catch (e) { return false; }
    }
    function startWorkers() {
      if (!canWork()) return;
      // workers load the same engine file the page uses (js/core/d3engine.js)
      const engineUrl = new URL('js/core/d3engine.js', document.baseURI).href;
      const glue = 'self.window = self;\nimportScripts(' + JSON.stringify(engineUrl) + ');\n' + `
;self.onmessage = function (e) {
  var m = e.data;
  try {
    D3.TEXK = m.k;
    var tx = D3.SPECIES[m.sp].paint(m.sex), tr = [];
    for (var k in tx) { var v = tx[k]; if (v && v.alb && v.alb.buffer) tr.push(v.alb.buffer); if (v && v.mat && v.mat.buffer) tr.push(v.mat.buffer); }
    self.postMessage({ key: m.key, tx: tx }, tr);
  } catch (err) { self.postMessage({ key: m.key, err: String((err && err.stack) || err) }); }
};`;
      let url;
      try { url = URL.createObjectURL(new Blob([glue], { type: 'text/javascript' })); } catch (e) { return; }
      const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
      for (let i = 0; i < n; i++) {
        let w;
        try { w = new Worker(url); } catch (e) { break; }
        w.onmessage = e => finished(w, e.data);
        w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); giveUpWorkers(); };
        workers.push(w); idle.push(w);
      }
      useWorkers = workers.length > 0;
    }
    function giveUpWorkers() {
      // a blocked or broken worker: finish everything on the main thread instead
      if (!useWorkers) return;
      useWorkers = false;
      for (const w of workers) { if (w.job) { const j = jobs.get(w.job); if (j) { j.started = false; queue.unshift(w.job); } } try { w.terminate(); } catch (e) { /* gone */ } }
      workers = []; idle = [];
      pump();
    }
    function finished(w, msg) {
      w.job = null; idle.push(w);
      const j = jobs.get(msg.key);
      if (j) {
        jobs.delete(msg.key);
        if (msg.err) { // retry once on the main thread
          console.warn('paint worker:', msg.err);
          if (!j.retried) { j.retried = true; j.started = false; jobs.set(msg.key, j); j.mainOnly = true; queue.unshift(msg.key); }
          else j.reject(new Error(msg.err));
        } else { remember(msg.key, msg.tx); j.resolve(msg.tx); }
      }
      pump();
    }
    function remember(key, tx) {
      cache.delete(key); cache.set(key, tx);
      while (cache.size > 6) cache.delete(cache.keys().next().value);
    }
    function pump() {
      while (queue.length) {
        const key = queue[0], j = jobs.get(key);
        if (!j) { queue.shift(); continue; }
        if (useWorkers && !j.mainOnly && idle.length) {
          queue.shift(); const w = idle.pop(); w.job = key; j.started = true;
          w.postMessage({ key, sp: j.sp, sex: j.sex, k: TEXK });
          continue;
        }
        if ((!useWorkers || j.mainOnly) && !mainBusy) {
          queue.shift(); mainBusy = true; j.started = true;
          setTimeout(() => {
            try { D3.TEXK = TEXK; const tx = D3.SPECIES[j.sp].paint(j.sex); remember(key, tx); jobs.delete(key); j.resolve(tx); }
            catch (e) { jobs.delete(key); j.reject(e); }
            mainBusy = false; pump();
          }, 16);
        }
        break;
      }
    }
    function get(sp, sex, urgent) {
      const key = sp + '_' + sex;
      if (cache.has(key)) { const tx = cache.get(key); cache.delete(key); cache.set(key, tx); return Promise.resolve(tx); }
      let j = jobs.get(key);
      if (!j) {
        j = { sp, sex }; j.promise = new Promise((res, rej) => { j.resolve = res; j.reject = rej; });
        jobs.set(key, j); urgent ? queue.unshift(key) : queue.push(key);
        pump();
      } else if (urgent && !j.started) { const i = queue.indexOf(key); if (i > 0) { queue.splice(i, 1); queue.unshift(key); } }
      return j.promise;
    }
    startWorkers();
    return { get, get workers() { return workers.length; } };
  })();

  // ---------------------------------------------------------------------
  //  Flock: a renderer and its models
  // ---------------------------------------------------------------------
  function Flock(canvas, max) {
    this.canvas = canvas;
    this.R = new D3.Renderer(canvas);
    this.ready = new Set(); this.loading = new Map(); this.used = new Map(); this.pins = {};
    this.max = max || 18;
  }
  Flock.prototype.has = function (key) { return this.ready.has(key); };
  Flock.prototype.load = function (key, urgent) {
    if (this.ready.has(key)) { this.used.set(key, performance.now()); return Promise.resolve(); }
    if (this.loading.has(key)) return this.loading.get(key);
    const i = key.lastIndexOf('_'), sp = key.slice(0, i), sex = key.slice(i + 1);
    const S = D3.SPECIES[sp];
    // decoys from .glb models are read from their files (no paint); if a file can't load, the sculpted decoy stands in
    const src = S && S.glb ? S.load(sex).then(m => Object.assign(S.paint(sex), { model: m }), e => {
      if (S.noStandIn) throw e; // a decoy can't stand in for the dog
      console.warn('decoy model:', e); const fb = D3.SPECIES[sp + '_sculpt'] ? sp + '_sculpt' : 'decoy_mallard_sculpt'; if (!D3.SPECIES[fb]) throw e;
      return Pool.get(fb, sex, urgent).then(tx => ({ fallback: fb, tx }));
    }) : Pool.get(sp, sex, urgent);
    const p = src.then(tx => {
      if (tx && tx.fallback) { this.R.addModel(key, tx.fallback, sex, tx.tx); this.ready.add(key); this.used.set(key, performance.now()); this.loading.delete(key); this.evict(); return; }
      this.R.addModel(key, sp, sex, tx);
      this.ready.add(key); this.used.set(key, performance.now()); this.loading.delete(key);
      this.evict();
    }, e => { this.loading.delete(key); console.error('could not paint', key, e); });
    this.loading.set(key, p);
    return p;
  };
  // load a set of models; onProgress(done, total)
  Flock.prototype.need = function (keys, onProgress) {
    keys = [...new Set(keys)];
    let done = 0; const total = keys.length;
    const tick = () => { done++; if (onProgress) onProgress(done, total); };
    keys.forEach(k => { if (this.ready.has(k)) this.used.set(k, performance.now()); });
    return Promise.all(keys.map(k => this.load(k).then(tick)));
  };
  // named pin sets (e.g. 'hunt', 'daily'): a model in any of them is never dropped to make room
  Flock.prototype.pin = function (name, keys) { this.pins[name] = new Set(keys); };
  Flock.prototype.unpin = function (name) { delete this.pins[name]; };
  Flock.prototype.isPinned = function (k) { for (const n in this.pins) if (this.pins[n].has(k)) return true; return false; };
  Flock.prototype.evict = function () {
    if (this.ready.size <= this.max) return;
    const order = [...this.ready].filter(k => !this.isPinned(k)).sort((a, b) => this.used.get(a) - this.used.get(b));
    while (this.ready.size > this.max && order.length) { const k = order.shift(); this.R.removeModel(k); this.ready.delete(k); this.used.delete(k); }
  };

  // ---------------------------------------------------------------------
  //  Poses
  // ---------------------------------------------------------------------
  // flying: flap / glide / cupped with smooth blends (state lives on the game's bird object)
  function flyPose(b, mode, dt, t, S) {
    if (!b.w3) { b.w3 = { glide: 0, cupped: mode === 'cupped' ? 1 : 0 }; b.phase3 = b.ph || 0; }
    const tg = { glide: mode === 'glide' ? 1 : 0, cupped: mode === 'cupped' ? 1 : 0 };
    for (const k in tg) b.w3[k] += (tg[k] - b.w3[k]) * Math.min(1, dt * 3.2);
    const flapping = 1 - Math.max(b.w3.glide, b.w3.cupped);
    b.phase3 += dt * (S.hz || 5.8) * GAME_HZ * (flapping > 0.05 ? 1 : 0);
    const stroke = S.stroke ? { top: S.stroke[0], bot: S.stroke[1] } : {};
    let p = D3.pose('flap', b.phase3, Object.assign({ t }, stroke));
    if (b.w3.glide > 0.01) p = D3.blendPose(p, D3.pose('glide', 0, { t }), b.w3.glide);
    if (b.w3.cupped > 0.01) p = D3.blendPose(p, D3.pose('cupped', 0, { t }), b.w3.cupped);
    return p;
  }
  // a hit bird: wings limp and flopping, tail loose, feet out
  function tumblePose(t, ph) {
    const s = Math.sin(t * 9 + ph), c = Math.cos(t * 6.3 + ph * 1.7);
    return { neck: { up: -22 + 14 * s, look: -55 + 25 * c, level: 0.35, turn: 25 * c, len: 1.05 }, wing: { elev: 18 + 30 * s, sweep: -6 + 10 * c, twist: 10 * c, fold: 0.35 + 0.15 * s, hElev: -28 + 14 * c, hTwist: 6 * s, camber: 0.7, cup: 0.25 },
      body: { bob: 0, pitch: 0, roll: 0 }, tail: { spread: 0.6, pitch: 8 * s }, feet: 1, legAng: 40 + 25 * c, footAng: -30 };
  }
  // dead on the water: wings spread flat on the surface (the bird itself is tipped on its side or belly-up)
  function floatPose(t, ph) {
    return { neck: { up: 0, upFlipped: -34, look: 0, level: 0, turn: 22 * Math.sin(ph * 5), len: 1.05 }, wing: { elev: -1, sweep: -6, twist: 0, fold: 0.22, hElev: 3, hTwist: 0, camber: 0.4, cup: 0 },
      body: { bob: 0.2 * Math.sin(t * 1.3 + ph), pitch: 0, roll: 0 }, tail: { spread: 0.5, pitch: 4 }, feet: 0, legAng: 30, footAng: -75 };
  }
  // sitting on the water: wings folded, neck up, looking around. o.alert 0 (relaxed, neck tucked down) .. 1 (nervous, neck stretched)
  const SWIM_CLIP = -4.1; // where the water cuts the bird (o.clipY)
  function swimPose(t, ph, o) {
    const al = o && o.alert != null ? o.alert : 0.3, look = Math.sin(t * 0.37 + ph) + 0.6 * Math.sin(t * 0.83 + ph * 2.1);
    return { folded: true, neck: { up: 58 + 20 * al, look: -5 + 5 * al, level: 1, turn: 26 * look * (0.4 + 0.6 * al), len: 0.8 + 0.6 * al },
      wing: restPose.wing, body: { bob: 0.18 * Math.sin(t * 1.5 + ph), pitch: 2.5, roll: 0 }, tail: { spread: 0.14, pitch: -7 }, feet: 0, legAng: 30, footAng: -75 };
  }
  // coming in to the water. k: 0 cupped and gliding .. 0.6 reared up and back-pedalling .. 1 feet skiing in
  function landPose(k, t, ph) {
    const cup = D3.pose('cupped', 0, { t: t + (ph || 0) }), flare = D3.pose('land', t * 7.5 + (ph || 0), { t });
    const s = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    const p = D3.blendPose(cup, flare, s(k / 0.5)), e = s((k - 0.7) / 0.3); // e: settling, body coming back down
    p.body.pitch += (20 - p.body.pitch) * e; p.legAng += (-30 - p.legAng) * e; p.feet = 1;
    p.neck.up += 22 * e; return p;
  }
  // springing off the water: near vertical at first, hard wingbeats. k: 0 leaving the water .. 1 flying
  function jumpPose(k, t, ph) {
    const f = 1 - Math.max(0, Math.min(1, k)), p = D3.pose('flap', t * 8 + (ph || 0), { t, top: 62, bot: -48 });
    p.body.pitch += 48 * f; p.wing.twist += 16 * f; p.wing.sweep += 8 * f; p.tail.spread += 0.6 * f; p.neck = { up: 6 * f + 3, look: 14 * f - 3, level: 1, turn: 0, len: 1 + 0.12 * f };
    p.feet = f > 0.3 ? 1 : 0; p.legAng = 45; return p;
  }
  const restPose = { wing: { elev: 0, sweep: 0, twist: 0, fold: 0, hElev: 0, hTwist: 0, camber: 1, cup: 0 }, body: { bob: 0, pitch: 0, roll: 0 }, tail: { spread: 0.12, pitch: 6 }, feet: 0, legAng: 30, footAng: -75 };

  // ---------------------------------------------------------------------
  //  Lighting for the game's three skies
  // ---------------------------------------------------------------------
  // dawn: the sun is just up off to the right (the glow in the backdrop) and climbs through the hunt,
  // so the birds start dim and warm and brighten as the morning goes on
  function lightFor(sky, progress, turn = 0) { // turn: degrees the sun has moved round you, clockwise
    if (sky === 'first') return D3.lightAt(-3.6 + 8.6 * Math.pow(progress || 0, 1.15), false, 60 + turn); // before sunrise: shapes first, then color
    if (sky === 'fog') return D3.lightAt(12, true, 150 + turn);
    if (sky === 'overcast') return D3.lightAt(14, true, 150 + turn);
    if (sky === 'clear') return D3.lightAt(30, false, 145 + turn);
    return D3.lightAt(4 + 12 * (progress || 0), false, 105 + turn);
  }

  const lin = c => c.map(v => Math.pow(v / 255, 2.2));
  const DEG = Math.PI / 180;

  G.Birds3D = { Pool, Flock, flyPose, tumblePose, floatPose, swimPose, landPose, jumpPose, SWIM_CLIP, restPose, lightFor, lin, DEG, TEXK };
})(window);
