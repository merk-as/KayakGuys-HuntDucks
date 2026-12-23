/* Sounds: everything you hear, made on the fly with Web Audio (no recordings, nothing to download).
 * The duck voices are built the way the real ones are: a buzzing reed (the bird's syrinx, or the reed in a
 * call) run through a few resonances (the throat and bill, or the call's barrel), or a plain whistle for the
 * drakes that whistle. Each voice is a function in VOICES, so one can be retuned without touching the rest.
 * Sounds out on the marsh are placed left or right of where you are looking and fade with distance. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const noiseOf = new WeakMap();
  function noise(a) { // two seconds of white noise, shared
    let b = noiseOf.get(a);
    if (!b) { b = a.createBuffer(1, a.sampleRate * 2, a.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noiseOf.set(a, b); }
    const s = a.createBufferSource(); s.buffer = b; s.loop = true; return s;
  }
  const gain = (a, v) => { const g = a.createGain(); g.gain.value = v; return g; };
  const filt = (a, type, f, q) => { const n = a.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q != null) n.Q.value = q; return n; };
  // follow a list of [seconds, value] points
  function shape(p, t, pts) { p.setValueAtTime(Math.max(1e-4, pts[0][1]), t + pts[0][0]); for (const [d, v] of pts.slice(1)) p.linearRampToValueAtTime(Math.max(1e-4, v), t + d); }

  /* A reed: f0 is the buzz, form its resonances [Hz, Q, level], rasp how broken up it is.
   * Returns { out, pitch, amp }, already running from t; stop(t) ends it. */
  function reed(a, t, o) {
    const src = gain(a, 1), pitch = [], osc = [];
    for (const [k, lv] of [[1, 0.6], [1.004, 0.4], [0.5, o.sub == null ? 0.15 : o.sub]]) {
      const s = a.createOscillator(); s.type = 'sawtooth'; const g = gain(a, lv); s.connect(g).connect(src); s.start(t); osc.push(s); pitch.push([s.frequency, k]);
    }
    const n = noise(a), nl = filt(a, 'lowpass', 90, 0.7), ng = gain(a, 6 * (o.rasp || 0)), am = gain(a, 1); // rough, uneven buzz
    n.connect(nl).connect(ng).connect(am.gain); n.start(t, rnd(0, 1.5)); osc.push(n);
    const jit = gain(a, 40 * (o.rasp || 0)); nl.connect(jit); for (const [p] of pitch) jit.connect(p);
    const n2 = noise(a), bg = gain(a, o.breath || 0); n2.connect(bg).connect(am); n2.start(t, rnd(0, 1.5)); osc.push(n2);
    src.connect(am);
    const amp = gain(a, 0), hp = filt(a, 'highpass', o.low || 300, 0.7), lp = filt(a, 'lowpass', o.high || 6500, 0.5);
    for (const [f, q, lv] of o.form) { const b = filt(a, 'bandpass', f, q); am.connect(b).connect(gain(a, lv)).connect(hp); }
    am.connect(gain(a, o.dry == null ? 0.08 : o.dry)).connect(hp); hp.connect(lp).connect(amp);
    return { out: amp, amp: amp.gain, setPitch(pts) { for (const [p, k] of pitch) shape(p, t, pts.map(([d, v]) => [d, v * k])); }, pitch, stop(x) { for (const s of osc) s.stop(x); } };
  }
  function whistle(a, out, t, pts, env, o = {}) { // a pure note, with a faint overtone and a little breath
    const end = pts[pts.length - 1][0], g = gain(a, 0); shape(g.gain, t, env);
    for (const [k, lv] of [[1, 1], [2, o.over == null ? 0.05 : o.over], [0.5, o.under || 0]]) { const s = a.createOscillator(); shape(s.frequency, t, pts.map(([d, v]) => [d, v * k])); if (lv) { s.connect(gain(a, lv)).connect(g); s.start(t); s.stop(t + end + 0.05); }
    }
    g.connect(out);
    return end;
  }
  // One reed note from a REEDS entry. Real quacks swell through the note and then stop dead ("quaCK"),
  // so env is the loudness at 5, 15, 30, 50, 70, 85 and 95% of the way through.
  const AT = [0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95];
  function reedNote(a, out, t, o, dur, level, k = 1) { // k: pitch, 1 = as measured
    const d = dur, r = reed(a, t, o), f = o.f0 * k; // the pitch climbs with the swell, then drops as it's cut off
    r.setPitch([[0, f * 0.86], [d * 0.12, f * 0.93], [d * 0.5, f * 1.01], [d * 0.8, f * 1.05], [d, f * 0.92]]);
    shape(r.amp, t, [[0, 0]].concat(o.env.map((v, i) => [d * AT[i], v * level * (o.k || 1)]), [[d, 0]]));
    r.out.connect(out); r.stop(t + d + 0.05); return d;
  }
  /* What each bird's reed sounds like. These numbers were fitted to field recordings: f0 is the buzz in Hz,
   * form the resonances [Hz, sharpness, level], sub and rasp how broken the buzz is, breath the hiss in it. */
  const REEDS = {
    mallard_hen: { f0: 340, form: [[617, 7, 0.143], [2380, 7, 1.82], [2040, 7, 2.31], [4360, 7, 0.00589]], sub: 0.453, rasp: 0.106, breath: 0.279, dry: 0.00168, low: 120, high: 5580, k: 1.95, env: [0.14, 0.28, 0.43, 0.58, 0.75, 0.59, 0.16] },
    mallard_drake: { f0: 379, form: [[690, 7, 0.0285], [2000, 7, 0.732], [2010, 7, 1.9], [2000, 7, 0.167]], sub: 0.01, rasp: 0.5, breath: 0.472, dry: 0.00421, low: 120, high: 3430, k: 1.87, env: [0.09, 0.22, 0.56, 0.6, 0.79, 0.52, 0.14] },
    gwt_hen: { f0: 605, form: [[847, 7, 0.597], [2640, 4.06, 0.0588], [2470, 7, 1.49], [3150, 6.54, 1.47]], sub: 0.67, rasp: 0.287, breath: 0.0786, dry: 0.00269, low: 1500, high: 7510, k: 1.8, env: [0.18, 0.51, 0.71, 0.88, 0.69, 0.46, 0.19] },
    bwt_hen: { f0: 565, form: [[1230, 6.75, 0.0893], [1790, 7, 0.862], [2400, 7, 2.47], [7000, 7, 0.25]], sub: 0.0543, rasp: 0.0337, breath: 0.375, dry: 0.0254, low: 583, high: 7320, k: 1.87, env: [0.12, 0.33, 0.8, 0.85, 0.76, 0.4, 0.13] },
    gad_drake: { f0: 110, form: [[652, 2.5, 0.113], [1960, 7, 0.29], [2480, 7, 1.31], [1970, 7, 0.207]], sub: 0.0731, rasp: 0.354, breath: 0.178, dry: 0.00317, low: 2110, high: 3450, k: 6.43, env: [0.24, 0.52, 0.75, 0.75, 0.82, 0.33, 0.17] },
    gad_pulse: { f0: 237, form: [[319, 3.94, 0.706], [1360, 4.89, 1.61], [1860, 4.8, 2.42], [5150, 6.17, 0.185]], sub: 0.359, rasp: 0.222, breath: 0.013, dry: 0.00227, low: 1500, high: 3080, k: 1.69, env: [0.39, 0.5, 0.75, 0.64, 0.32, 0.26, 0.19] },
    shov_hen: { f0: 385, form: [[646, 0.924, 0.199], [1060, 5.89, 1.06], [2070, 3.64, 2.27], [5230, 6.02, 0.245]], sub: 0.0505, rasp: 0.5, breath: 0.418, dry: 0.0291, low: 237, high: 9000, k: 1.46, env: [0.15, 0.56, 0.76, 0.72, 0.73, 0.75, 0.42] },
    wig_hen: { f0: 415, form: [[741, 7, 0.203], [1330, 7, 0.317], [1990, 3.02, 1.39], [6260, 5.09, 0.59]], sub: 0.461, rasp: 0.5, breath: 0.481, dry: 0.0118, low: 121, high: 3200, k: 2.83, env: [0.01, 0.05, 0.31, 0.73, 0.69, 0.44, 0.26] },
    pint_hen: { f0: 160, form: [[456, 6.94, 0.004], [1860, 7, 0.329], [1960, 2.15, 1.13], [3050, 1.46, 0.402]], sub: 0.01, rasp: 0.251, breath: 0.379, dry: 0.00194, low: 946, high: 4440, k: 2.45, env: [0.25, 0.45, 0.63, 0.6, 0.71, 0.68, 0.36] },
    red_hen: { f0: 247, form: [[753, 5.31, 0.404], [2350, 7, 0.627], [1620, 7, 0.166], [2260, 6.4, 0.554]], sub: 0.509, rasp: 0.029, breath: 0.12, dry: 0.0188, low: 860, high: 2010, k: 7.55, env: [0.28, 0.66, 0.53, 0.58, 0.64, 0.57, 0.24] },
    scaup_hen: { f0: 500, form: [[760, 4.15, 0.29], [2010, 2.11, 1.19], [1680, 6.72, 2.5], [3380, 5.18, 0.155]], sub: 0.31, rasp: 0.0259, breath: 0.289, dry: 0.012, low: 550, high: 7140, k: 1.8, env: [0.24, 0.42, 0.24, 0.66, 0.49, 0.3, 0.28] },
  };

  // ---------------------------------------------------------------------
  //  Voices: (audio context, output, start time, mood) -> length in seconds. mood: 'fly', 'sit' or 'alarm'
  // ---------------------------------------------------------------------
  const pick = (a, b) => Math.floor(rnd(a, b + 1));
  /* A hen: loose single quacks on the wing, a quick hard string when she's alarmed, and now and then the
   * decrescendo call hail calls are copied from: a long loud note, then shorter and softer ones. */
  const hen = (name, o = {}) => (a, out, t, mood) => {
    const R = o.shift ? Object.assign({}, REEDS[name], { form: REEDS[name].form.map(([f, q, lv]) => [f * o.shift, q, lv]) }) : REEDS[name];
    const len = o.len || 0.19, base = (o.k || 1) * rnd(0.95, 1.05), run = mood !== 'alarm' && Math.random() < (mood === 'sit' ? 0.4 : 0.25);
    const n = mood === 'alarm' ? pick(4, 7) : run ? pick(4, 7) : pick(1, 4); let x = 0;
    for (let i = 0; i < n; i++) {
      const d = run ? (i ? Math.max(0.55, 1 - i * 0.09) * len : len * 1.5) : len * rnd(0.8, 1.15), lv = run ? Math.pow(0.82, i) : rnd(0.75, 1);
      const pitch = base * (run ? 1.05 - 0.025 * i : rnd(0.97, 1.03));
      reedNote(a, out, t + x, R, d, lv * (mood === 'sit' ? 0.7 : 1), pitch);
      x += d + (run ? rnd(0.08, 0.13) : mood === 'alarm' ? rnd(0.14, 0.26) : rnd(0.32, 0.6));
    }
    return x;
  };
  const again = (lo, hi, gapLo, gapHi, one) => (a, out, t) => { let x = 0; for (let i = pick(lo, hi); i > 0; i--) x += one(a, out, t + x) + rnd(gapLo, gapHi); return x; };
  // the ones you hear in the game. The rest are in VOICES but stay quiet: every species talking at once was too much
  const TALKERS = ['mallard_hen', 'mallard_drake', 'green_winged_teal_hen', 'green_winged_teal_drake', 'blue_winged_teal_hen', 'blue_winged_teal_drake',
    'american_wigeon_drake', 'northern_pintail_drake', 'wood_duck_hen', 'wood_duck_drake'];
  const VOICES = {
    mallard_hen: hen('mallard_hen', { len: 0.2 }),
    mallard_drake: again(1, 3, 0.34, 0.5, (a, out, t) => reedNote(a, out, t, REEDS.mallard_drake, rnd(0.16, 0.2), 0.4, rnd(0.96, 1.04))), // the soft, reedy "raeb"
    gadwall_hen: hen('mallard_hen', { k: 1.14, shift: 1.1, len: 0.16 }),
    gadwall_drake(a, out, t) { // a few quick clucks with a thin whistle through them, then the "meep"
      let x = 0; const n = pick(0, 4), k = rnd(0.95, 1.05);
      for (let i = 0; i < n; i++) { reedNote(a, out, t + x, REEDS.gad_pulse, 0.055, 0.5, k); x += 0.08; }
      if (n > 1) whistle(a, out, t + x - 0.1, [[0, 3300], [0.05, 3450], [0.13, 3400]], [[0, 0], [0.03, 0.07], [0.1, 0.06], [0.13, 0]]);
      return x + 0.02 + reedNote(a, out, t + x + 0.02, REEDS.gad_drake, rnd(0.11, 0.13), 0.7, k);
    },
    american_wigeon_drake(a, out, t) { // whi-WHEE-whew
      const k = rnd(0.96, 1.04), n = (at, d, lo, top, end, lv) => whistle(a, out, t + at, [[0, lo * k], [d * 0.35, top * k], [d * 0.55, top * k], [d, end * k]], [[0, 0], [d * 0.25, lv], [d * 0.6, lv], [d, 0]], { under: 0.5, over: 0.06 });
      n(0, 0.11, 1950, 2900, 2000, 0.13); n(0.115, 0.16, 1900, 3600, 2100, 0.3); return 0.29 + n(0.29, 0.17, 2050, 2450, 1800, 0.12);
    },
    american_wigeon_hen: hen('wig_hen', { len: 0.14 }),
    northern_pintail_drake: again(1, 3, 0.45, 0.9, (a, out, t) => { const k = rnd(0.97, 1.03); return whistle(a, out, t, [[0, 1500 * k], [0.025, 1660 * k], [0.045, 1690 * k], [0.062, 1590 * k], [0.09, 1700 * k], [0.115, 1660 * k], [0.14, 1520 * k]], [[0, 0], [0.025, 0.2], [0.045, 0.18], [0.06, 0.08], [0.085, 0.27], [0.115, 0.2], [0.14, 0]], { over: 0.1 }); }), // a rolled two-part whistle
    northern_pintail_hen: hen('pint_hen', { len: 0.26 }),
    green_winged_teal_drake: again(1, 4, 0.35, 0.8, (a, out, t) => { const k = rnd(0.97, 1.03); return whistle(a, out, t, [[0, 2550 * k], [0.02, 2400 * k], [0.06, 2430 * k], [0.1, 2330 * k]], [[0, 0], [0.006, 0.3], [0.03, 0.24], [0.075, 0.26], [0.1, 0]], { over: 0.04 }); }), // the short, clear peep
    green_winged_teal_hen: hen('gwt_hen', { len: 0.19 }),
    blue_winged_teal_drake: again(2, 5, 0.18, 0.36, (a, out, t) => { const top = rnd(4700, 5400); return whistle(a, out, t, [[0, 2500], [0.032, top], [0.045, top], [0.08, 2450]], [[0, 0], [0.02, 0.13], [0.055, 0.15], [0.08, 0]], { over: 0.02 }); }), // thin, quick "tsip"
    blue_winged_teal_hen: hen('bwt_hen', { len: 0.14 }),
    northern_shoveler_drake: again(1, 2, 0.1, 0.16, (a, out, t) => { reedNote(a, out, t, REEDS.gad_pulse, 0.06, 0.3, 0.62); return 0.12 + reedNote(a, out, t + 0.12, REEDS.gad_pulse, 0.07, 0.35, 0.58); }), // took-took
    northern_shoveler_hen: hen('shov_hen', { len: 0.24 }),
    wood_duck_hen(a, out, t, mood) { let x = 0; for (let i = mood === 'alarm' ? pick(4, 6) : pick(1, 3); i > 0; i--) x += ooeek(a, out, t + x, mood === 'alarm' ? 0.55 : 0.4) + rnd(0.24, 0.36); return x; },
    wood_duck_drake(a, out, t) { // a thin, rising "jeeeb"
      whistle(a, out, t, [[0, 3900], [0.5, 6300]], [[0, 0], [0.1, 0.03], [0.4, 0.04], [0.5, 0]], { over: 0 });
      return whistle(a, out, t, [[0, 2900], [0.15, 3350], [0.4, 4300], [0.5, 4900]], [[0, 0], [0.12, 0.05], [0.42, 0.1], [0.5, 0]], { over: 0.05 });
    },
    canvasback_hen: hen('red_hen', { k: 0.85, len: 0.28 }), redhead_hen: hen('red_hen', { len: 0.27 }), lesser_scaup_hen: hen('scaup_hen', { len: 0.22 }),
  };
  // hen wood duck: a clear rising "oo" that breaks into a harsh "eek"
  function ooeek(a, out, t, level) {
    const d = rnd(0.26, 0.32), k = rnd(0.96, 1.04), bend = [[0, 660 * k], [d * 0.45, 720 * k], [d * 0.7, 800 * k], [d * 0.92, 770 * k], [d, 700 * k]], b = d * 0.55; // b: where it breaks
    for (const [h, oo, eek] of [[1, 0, 0.14], [2, 0.3, 0.5], [3, 0, 0.32], [4, 0.03, 0.4], [5, 0, 0.24], [6, 0.01, 0.2], [7, 0, 0.1], [8, 0, 0.08]]) {
      const s = a.createOscillator(), g = gain(a, 0); shape(s.frequency, t, bend.map(([x, v]) => [x, v * h]));
      shape(g.gain, t, [[0, 0], [0.03, oo * 0.5 * level], [b, oo * level], [b + 0.03, eek * level], [d * 0.93, eek * level * 0.9], [d, 0]]); s.connect(g).connect(out); s.start(t); s.stop(t + d + 0.05);
    }
    burst(a, out, t + b, 'bandpass', 2600, 0.6, [[0, 0], [0.03, 0.12 * level], [d * 0.35, 0.1 * level], [d - b, 0]]);
    return d;
  }

  // ---------------------------------------------------------------------
  //  The hunter's call: a note for as long as the button is held
  // ---------------------------------------------------------------------
  // a call is built to sound like a hen mallard, so it uses her reed, a bit brighter (it's right in front of you)
  function callNote(a, out, t, n) { // n: which note of the sequence; each one a touch lower and softer than the last
    const H = REEDS.mallard_hen, f = H.f0 * 1.06 * Math.max(0.82, 1 - 0.028 * n), lv = (H.k || 1) * 0.62 * Math.max(0.6, 1 - 0.06 * n);
    const r = reed(a, t, Object.assign({}, H, { form: H.form.map(([x, q, v]) => [x, q, x > 2600 ? v * 1.7 : v]) }));
    r.setPitch([[0, f * 0.88], [0.06, f * 1.02], [0.35, f], [1.7, f * 0.94]]);
    shape(r.amp, t, [[0, 0], [0.02, lv * 0.45], [0.09, lv * 0.95], [0.3, lv], [1.7, lv * 0.62]]);
    r.out.connect(out);
    return { end(x) { // let off: the pitch drops and it cuts off clean ("quaCK")
      x = Math.max(x, t + 0.09); for (const [p, k] of r.pitch) { p.cancelScheduledValues(x); p.setTargetAtTime(f * 0.8 * k, x, 0.02); }
      r.amp.cancelScheduledValues(x); r.amp.setTargetAtTime(0, x, 0.011); r.stop(x + 0.12); } };
  }

  // ---------------------------------------------------------------------
  //  Gun, water, wings
  // ---------------------------------------------------------------------
  function burst(a, out, t, type, f, q, env) { const n = noise(a), b = filt(a, type, f, q), g = gain(a, 0); shape(g.gain, t, env); n.connect(b).connect(g).connect(out); n.start(t, rnd(0, 1.2)); n.stop(t + env[env.length - 1][0] + 0.05); return b; }
  function gunshot(a, out, t) {
    burst(a, out, t, 'highpass', 1800, 0.5, [[0, 0.9], [0.012, 0.6], [0.06, 0]]);              // the crack
    const b = burst(a, out, t, 'lowpass', 3800, 0.4, [[0, 1.1], [0.05, 0.75], [0.3, 0.14], [0.6, 0]]); b.frequency.setValueAtTime(3800, t); b.frequency.exponentialRampToValueAtTime(260, t + 0.45);
    const o = a.createOscillator(), g = gain(a, 0); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.22); shape(g.gain, t, [[0, 1], [0.08, 0.7], [0.34, 0]]); o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
    // the report rolling away over the marsh and back off the far bank
    burst(a, out, t + 0.05, 'lowpass', 520, 0.3, [[0, 0], [0.12, 0.34], [0.5, 0.2], [1.1, 0.08], [2.4, 0]]);
    burst(a, out, t + 0.38, 'bandpass', 420, 0.5, [[0, 0], [0.2, 0.15], [0.9, 0.04], [1.7, 0]]);
  }
  function splashAt(a, out, t, k) {
    burst(a, out, t, 'lowpass', 300, 0.7, [[0, 0], [0.008, 1.1 * k], [0.05, 0.7 * k], [0.2, 0]]); // the thump of a heavy bird
    const b = burst(a, out, t, 'bandpass', 1900, 0.4, [[0, 0], [0.015, 0.65 * k], [0.09, 0.3 * k], [0.3, 0.1 * k], [0.55, 0]]); b.frequency.setValueAtTime(1900, t); b.frequency.exponentialRampToValueAtTime(750, t + 0.5);
    burst(a, out, t + 0.12, 'bandpass', 2600, 0.5, [[0, 0], [0.16, 0.16 * k], [0.5, 0.06 * k], [1, 0]]); // the crown of water coming back down
    for (let i = 0; i < 26; i++) { const d = 0.12 + 1.1 * Math.pow(Math.random(), 1.5); drip(a, out, t + d, rnd(0.02, 0.09) * k * (1.3 - d)); }
  }
  function drip(a, out, t, k) { const o = a.createOscillator(), g = gain(a, 0), f = 600 * Math.pow(4, Math.random()); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * rnd(1.1, 1.5), t + 0.03); shape(g.gain, t, [[0, 0], [0.003, k], [0.035, 0]]); o.connect(g).connect(out); o.start(t); o.stop(t + 0.08); }

  // a duck jumping off the water: wingtips slapping it for the first strokes, then the whistle of hard wingbeats
  function flushAt(a, out, t) {
    splashAt(a, out, t, 0.35);
    for (let i = 0; i < 14; i++) {
      const at = t + 0.03 + i * 0.105, wet = clamp(1 - i / 7, 0, 1), dry = 1 - i / 15;
      if (wet) burst(a, out, at, 'bandpass', rnd(1000, 1600), 0.4, [[0, 0], [0.008, 0.42 * wet], [0.05, 0]]);
      burst(a, out, at + 0.015, 'bandpass', 880, 3.5, [[0, 0], [0.03, 0.75 * dry], [0.075, 0]]);
    }
  }

  // ---------------------------------------------------------------------
  function create(store, yawNow) {
    let ac = null, muted = store.get('muted', false), amb = null, master = null, wing = null, note = null;
    const ok = () => {
      if (muted) return null;
      try {
        if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); const c = ac.createDynamicsCompressor(); c.threshold.value = -10; c.ratio.value = 6; c.attack.value = 0.002; c.release.value = 0.18; master = gain(ac, 0.9); master.connect(c).connect(ac.destination); }
        if (ac.state === 'suspended') ac.resume();
      } catch (e) { return null; }
      return ac;
    };
    // where a sound is: left or right of where you are looking, softer and duller with distance or behind you
    const place = (X, Z) => { const az = Math.atan2(X, Z) - yawNow(), d = Math.hypot(X, Z); return { pan: clamp(Math.sin(az) * 0.85, -1, 1), g: 1 / (1 + Math.pow(d / 26, 1.35)), cut: clamp((Math.cos(az) < -0.2 ? 3800 : 9000) - d * 38, 1500, 9000) }; };
    function spot(a, X, Z, k = 1) {
      const p = place(X, Z), f = filt(a, 'lowpass', p.cut, 0.4), g = gain(a, p.g * k); f.connect(g);
      if (a.createStereoPanner) { const s = a.createStereoPanner(); s.pan.value = p.pan; g.connect(s).connect(master); } else g.connect(master);
      return f;
    }
    const stop = (list) => { for (const n of list) try { n.stop(); } catch (e) { /* already stopped */ } };
    return {
      unlock() { ok(); },
      get muted() { return muted; },
      setMuted(m) { muted = m; store.set('muted', m); if (m) { this.ambience(false); this.callOff(); if (wing) { stop(wing.src); wing = null; } } },
      shot() { const a = ok(); if (a) gunshot(a, master, a.currentTime); },
      splash(X = 0, Z = 20) { const a = ok(); if (a) splashAt(a, spot(a, X, Z, 1.6), a.currentTime + 0.01, 0.8); },
      land(X, Z) { const a = ok(); if (!a) return; const t = a.currentTime, o = spot(a, X, Z, 1.1); burst(a, o, t, 'bandpass', 1700, 0.5, [[0, 0], [0.05, 0.4], [0.35, 0.22], [0.7, 0]]); splashAt(a, o, t + 0.1, 0.25); }, // feet skiing in
      flush(X, Z) { const a = ok(); if (a) flushAt(a, spot(a, X, Z, 1.4), a.currentTime); },
      dry() { const a = ok(); if (!a) return; const t = a.currentTime; burst(a, master, t, 'bandpass', 3200, 2, [[0, 0.5], [0.02, 0]]); burst(a, master, t + 0.012, 'bandpass', 1300, 3, [[0, 0.35], [0.04, 0]]); },
      load() { const a = ok(); if (!a) return; const t = a.currentTime; for (const [d, f, k] of [[0, 1500, 0.3], [0.07, 2600, 0.22], [0.16, 900, 0.5], [0.175, 3400, 0.25]]) burst(a, master, t + d, 'bandpass', f, 2.5, [[0, k], [0.045, 0]]); },
      blip(good) { const a = ok(); if (!a) return; const t = a.currentTime, o = a.createOscillator(), g = gain(a, 0); o.type = 'triangle'; o.frequency.setValueAtTime(good ? 660 : 220, t); o.frequency.exponentialRampToValueAtTime(good ? 990 : 160, t + 0.12); shape(g.gain, t, [[0, 0.13], [0.16, 0]]); o.connect(g).connect(master); o.start(t); o.stop(t + 0.18); },
      // a duck says something. mood: 'fly', 'sit' or 'alarm'
      talks(b) { return TALKERS.includes(`${b.id}_${b.sex}`); },
      voice(b, mood) {
        const v = VOICES[`${b.id}_${b.sex}`]; if (!v || !this.talks(b)) return;
        const a = ok(); if (a) v(a, spot(a, b.pos[0], b.pos[2], 1.5), a.currentTime + 0.02, mood);
      },
      callOn(n) { const a = ok(); if (!a) return; if (note) note.end(a.currentTime); note = callNote(a, master, a.currentTime, n); },
      callOff() { if (note && ac) note.end(ac.currentTime); note = null; },
      // air over the wings of the closest bird: a beat with each stroke, or a tearing hiss on set wings
      wings(flocks) {
        let near = null, d = 38;
        for (const fl of flocks) for (const b of fl.birds) if (b.alive && b.act !== 'sit') { const r = Math.hypot(...b.pos); if (r < d) { d = r; near = b; } }
        if (!near && !wing) return;
        const a = ok(); if (!a) return;
        if (!wing) { const n = noise(a), f = filt(a, 'bandpass', 900, 0.9), g = gain(a, 0), m = gain(a, 1), lfo = a.createOscillator(), lg = gain(a, 0.5), p = a.createStereoPanner ? a.createStereoPanner() : gain(a, 1); n.connect(f).connect(m).connect(g).connect(p).connect(master); lfo.connect(lg).connect(m.gain); n.start(); lfo.start(); wing = { src: [n, lfo], f, g, lg, lfo, p }; }
        const t = a.currentTime; if (!near) { wing.g.gain.setTargetAtTime(0, t, 0.15); return; }
        const set = near.mode !== 'flap', hz = (near.sp.flight.wingbeatHz || 6) * 1.15, w = place(near.pos[0], near.pos[2]);
        wing.g.gain.setTargetAtTime(0.32 * Math.pow(clamp(1 - d / 38, 0, 1), 1.6), t, 0.08);
        wing.f.frequency.setTargetAtTime((set ? 1500 : 950) + 22 * (30 - near.sp.sizeIn), t, 0.1); wing.lg.gain.setTargetAtTime(set ? 0.12 : 0.85, t, 0.08); wing.lfo.frequency.setTargetAtTime(hz, t, 0.1);
        if (wing.p.pan) wing.p.pan.setTargetAtTime(w.pan, t, 0.05);
      },
      // the marsh: a breeze that comes and goes in the grass, and water lapping at the hull
      ambience(on) {
        if (!on) { if (amb) { stop(amb.src); clearInterval(amb.timer); amb = null; } return; }
        const a = ok(); if (!a || amb) return;
        const n = noise(a), lo = filt(a, 'lowpass', 380, 0.3), g = gain(a, 0.07), n2 = noise(a), hi = filt(a, 'bandpass', 2600, 0.4), g2 = gain(a, 0.008);
        n.connect(lo).connect(g).connect(master); n2.connect(hi).connect(g2).connect(master); n.start(0, 0.3); n2.start(0, 1.1);
        const src = [n, n2];
        for (const [hz, p, k] of [[0.11, g.gain, 0.03], [0.17, g2.gain, 0.006], [0.07, g2.gain, 0.004]]) { const l = a.createOscillator(); l.frequency.value = hz; l.connect(gain(a, k)).connect(p); l.start(); src.push(l); }
        amb = { src, timer: setInterval(() => { if (muted || document.hidden) return; const t = a.currentTime; if (Math.random() < 0.75) burst(a, master, t, 'lowpass', rnd(350, 700), 1.2, [[0, 0], [0.12, rnd(0.02, 0.05)], [0.4, 0]]); if (Math.random() < 0.3) drip(a, master, t + rnd(0.1, 0.5), 0.012); }, 900) };
      },
    };
  }
  root.Sounds = { create, VOICES, TALKERS, REEDS, reedNote, callNote, gunshot, splashAt, flushAt };
})(window);
