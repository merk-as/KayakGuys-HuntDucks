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
    for (const [k, lv] of [[1, 1], [2, o.over == null ? 0.05 : o.over]]) { const s = a.createOscillator(); shape(s.frequency, t, pts.map(([d, v]) => [d, v * k])); s.connect(gain(a, lv)).connect(g); s.start(t); s.stop(t + end + 0.05);
      if (o.trill) { const m = a.createOscillator(), mg = gain(a, o.trillHz * k); m.frequency.value = o.trill; m.connect(mg).connect(s.frequency); m.start(t); m.stop(t + end + 0.05); } }
    if (o.trill) { const m = a.createOscillator(), mg = gain(a, 0.45), am = gain(a, 0.55); m.frequency.value = o.trill; m.connect(mg).connect(am.gain); m.start(t); m.stop(t + end + 0.05); g.connect(am).connect(out); } else g.connect(out);
    return end;
  }
  // one quack: a quick bite at the front, a slight arch in pitch, and a crisp cut-off
  function quackNote(a, out, t, o) {
    const d = o.dur, r = reed(a, t, o), f = o.f0;
    r.setPitch([[0, f * 0.86], [d * 0.22, f * 1.04], [d * 0.6, f], [d, f * 0.82]]);
    shape(r.amp, t, [[0, 0], [0.018, o.level * 0.9], [d * 0.35, o.level], [d * 0.78, o.level * 0.7], [d, 0]]);
    r.out.connect(out); r.stop(t + d + 0.05); return d;
  }
  const HEN = [[1100, 3.2, 1], [2150, 4, 0.75], [3300, 5, 0.35]];

  // ---------------------------------------------------------------------
  //  Voices: (audio context, output, start time, mood) -> length in seconds. mood: 'fly', 'sit' or 'alarm'
  // ---------------------------------------------------------------------
  const quacks = (base) => (a, out, t, mood) => {
    let n, d, gap, lv = 0.5;
    if (mood === 'alarm') { n = 3 + (Math.random() * 3 | 0); d = 0.13; gap = 0.07; lv = 0.7; } else if (Math.random() < 0.3) { n = 4 + (Math.random() * 3 | 0); d = 0.32; gap = 0.09; } else { n = 1 + (Math.random() * 3 | 0); d = 0.2; gap = 0.26; }
    const f = base.f0 * rnd(0.94, 1.06); let x = 0;
    for (let i = 0; i < n; i++) { const k = 1 - 0.035 * i, dd = Math.max(0.09, d * (1 - 0.11 * i) * rnd(0.92, 1.08)); quackNote(a, out, t + x, Object.assign({}, base, { f0: f * k, dur: dd, level: lv * (1 - 0.09 * i) })); x += dd + gap * rnd(0.85, 1.2); }
    return x;
  };
  const VOICES = {
    mallard_hen: quacks({ f0: 245, form: HEN, rasp: 0.16, breath: 0.12 }),
    mallard_drake(a, out, t) { let x = 0; for (let i = 0; i < 1 + (Math.random() * 2 | 0); i++) x += quackNote(a, out, t + x, { f0: 118, dur: rnd(0.2, 0.32), level: 0.3, rasp: 0.4, breath: 0.6, form: [[1300, 3, 0.8], [2300, 4, 0.7]], low: 700, high: 4500 }) + 0.25; return x; },
    gadwall_hen: quacks({ f0: 290, form: [[1350, 3.4, 1], [2600, 4, 0.7], [3700, 5, 0.3]], rasp: 0.14, breath: 0.1 }),
    gadwall_drake(a, out, t) { let x = 0; for (let i = 0; i < 1 + (Math.random() * 3 | 0); i++) x += quackNote(a, out, t + x, { f0: 135, dur: 0.1, level: 0.5, rasp: 0.2, breath: 0.15, form: [[1150, 5, 1], [1900, 5, 0.5]], low: 400, high: 3500 }) + rnd(0.2, 0.4); return x; },
    american_wigeon_drake(a, out, t) { whistle(a, out, t, [[0, 2700], [0.12, 2950]], [[0, 0], [0.03, 0.12], [0.12, 0.02]]); whistle(a, out, t + 0.15, [[0, 3300], [0.12, 3900], [0.24, 3400]], [[0, 0], [0.04, 0.35], [0.16, 0.3], [0.24, 0]]); return 0.42 + whistle(a, out, t + 0.42, [[0, 2900], [0.14, 2500]], [[0, 0], [0.03, 0.13], [0.14, 0]]); },
    american_wigeon_hen(a, out, t) { return quackNote(a, out, t, { f0: 170, dur: 0.28, level: 0.35, rasp: 0.4, breath: 0.3, form: [[1200, 3, 1], [2100, 4, 0.6]] }); },
    northern_pintail_drake(a, out, t) { return whistle(a, out, t, [[0, 1950], [0.12, 2150], [0.32, 2000]], [[0, 0], [0.05, 0.3], [0.24, 0.25], [0.32, 0]], { trill: 30, trillHz: 90 }); },
    northern_pintail_hen: quacks({ f0: 200, form: [[1000, 3, 1], [1900, 4, 0.6]], rasp: 0.3, breath: 0.2 }),
    green_winged_teal_drake(a, out, t) { let x = 0; for (let i = 0; i < 1 + (Math.random() * 3 | 0); i++) x += whistle(a, out, t + x, [[0, 2900], [0.05, 3150], [0.11, 3000]], [[0, 0], [0.015, 0.32], [0.07, 0.26], [0.11, 0]]) + rnd(0.12, 0.35); return x; },
    green_winged_teal_hen: quacks({ f0: 420, form: [[1700, 3.5, 1], [3100, 4, 0.7]], rasp: 0.16, breath: 0.12, low: 500 }),
    blue_winged_teal_drake(a, out, t) { let x = 0; for (let i = 0; i < 2 + (Math.random() * 2 | 0); i++) x += whistle(a, out, t + x, [[0, 3500], [0.06, 3900], [0.16, 3500]], [[0, 0], [0.03, 0.22], [0.16, 0]], { over: 0.02 }) + rnd(0.1, 0.25); return x; },
    blue_winged_teal_hen: quacks({ f0: 390, form: [[1600, 3.5, 1], [3000, 4, 0.7]], rasp: 0.18, breath: 0.12, low: 500 }),
    northern_shoveler_drake(a, out, t) { let x = 0; for (let i = 0; i < 2; i++) x += quackNote(a, out, t + x, { f0: 100, dur: 0.08, level: 0.35, rasp: 0.3, breath: 0.3, form: [[800, 4, 1], [1500, 5, 0.4]], low: 300, high: 2600 }) + 0.1; return x; },
    northern_shoveler_hen: quacks({ f0: 225, form: [[1000, 3, 1], [1900, 4, 0.6]], rasp: 0.25, breath: 0.2 }),
    wood_duck_hen(a, out, t, mood) { // "oo-eek", over and over when she is on her way out
      let x = 0; const n = mood === 'alarm' ? 3 : 1 + (Math.random() * 2 | 0);
      for (let i = 0; i < n; i++) x += squeal(a, out, t + x, [[0, 900], [0.12, 1050], [0.22, 1750], [0.42, 1950], [0.5, 1650]], 0.4) + 0.12; return x;
    },
    wood_duck_drake(a, out, t) { return whistle(a, out, t, [[0, 1500], [0.2, 2300], [0.32, 2500]], [[0, 0], [0.08, 0.12], [0.25, 0.16], [0.32, 0]], { over: 0.15 }); },
    canvasback_hen: growl(110), redhead_hen: growl(150), lesser_scaup_hen: growl(135),
  };
  function growl(f0) { return (a, out, t) => quackNote(a, out, t, { f0, dur: rnd(0.3, 0.45), level: 0.35, rasp: 0.5, breath: 0.4, form: [[900, 3, 1], [1700, 4, 0.6]], low: 300, high: 3500 }); }
  function squeal(a, out, t, pts, level) { // a whistle with teeth: strong overtones
    const d = pts[pts.length - 1][0], g = gain(a, 0); shape(g.gain, t, [[0, 0], [0.04, level * 0.35], [d * 0.45, level], [d * 0.85, level * 0.8], [d, 0]]);
    [[1, 1], [2, 0.45], [3, 0.2]].forEach(([k, lv]) => { const s = a.createOscillator(); shape(s.frequency, t, pts.map(([x, v]) => [x, v * k])); s.connect(gain(a, lv)).connect(g); s.start(t); s.stop(t + d + 0.05); });
    g.connect(out); return d;
  }

  // ---------------------------------------------------------------------
  //  The hunter's call: a note for as long as the button is held
  // ---------------------------------------------------------------------
  function callNote(a, out, t, n) { // n: which note of the sequence; each one a touch lower and softer than the last
    const f = 262 * Math.max(0.8, 1 - 0.03 * n), lv = 0.75 * Math.max(0.6, 1 - 0.06 * n);
    const r = reed(a, t, { form: [[1000, 2.8, 1], [2000, 3.5, 0.9], [3100, 4.5, 0.5]], rasp: 0.1, breath: 0.08, sub: 0.1, dry: 0.12, low: 350, high: 7000 });
    r.setPitch([[0, f * 0.84], [0.05, f * 1.05], [0.3, f], [1.7, f * 0.93]]);
    shape(r.amp, t, [[0, 0], [0.016, lv], [0.25, lv * 0.92], [1.7, lv * 0.6]]);
    r.out.connect(out);
    return { end(x) { // let off: pitch sags and it cuts off clean ("quaCK")
      x = Math.max(x, t + 0.07); for (const [p, k] of r.pitch) { p.cancelScheduledValues(x); p.setTargetAtTime(f * 0.72 * k, x, 0.03); }
      r.amp.cancelScheduledValues(x); r.amp.setTargetAtTime(0, x, 0.016); r.stop(x + 0.15); } };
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
    burst(a, out, t + 0.05, 'lowpass', 520, 0.3, [[0, 0], [0.12, 0.2], [0.7, 0.09], [2.1, 0]]);
    burst(a, out, t + 0.5, 'bandpass', 380, 0.6, [[0, 0], [0.09, 0.16], [0.9, 0.04], [1.7, 0]]);
  }
  function splashAt(a, out, t, k) {
    burst(a, out, t, 'lowpass', 420, 0.6, [[0, 0], [0.01, 0.9 * k], [0.14, 0]]);                // the slap
    const b = burst(a, out, t, 'bandpass', 1500, 0.5, [[0, 0], [0.02, 0.6 * k], [0.18, 0.28 * k], [0.7, 0]]); b.frequency.setValueAtTime(2200, t); b.frequency.exponentialRampToValueAtTime(800, t + 0.6);
    for (let i = 0; i < 7; i++) drip(a, out, t + rnd(0.18, 0.95), 0.07 * k);                     // drops falling back
  }
  function drip(a, out, t, k) { const o = a.createOscillator(), g = gain(a, 0), f = rnd(700, 1700); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * rnd(1.3, 1.8), t + 0.05); shape(g.gain, t, [[0, 0], [0.006, k], [0.06, 0]]); o.connect(g).connect(out); o.start(t); o.stop(t + 0.08); }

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
      flush(X, Z) { const a = ok(); if (!a) return; const t = a.currentTime, o = spot(a, X, Z, 1.3); splashAt(a, o, t, 0.4); for (let i = 0; i < 9; i++) burst(a, o, t + 0.05 + i * 0.085, 'bandpass', 620, 0.7, [[0, 0], [0.02, 0.5 * (1 - i * 0.08)], [0.07, 0]]); }, // wings beating off the water
      dry() { const a = ok(); if (!a) return; const t = a.currentTime; burst(a, master, t, 'bandpass', 3200, 2, [[0, 0.5], [0.02, 0]]); burst(a, master, t + 0.012, 'bandpass', 1300, 3, [[0, 0.35], [0.04, 0]]); },
      load() { const a = ok(); if (!a) return; const t = a.currentTime; for (const [d, f, k] of [[0, 1500, 0.3], [0.07, 2600, 0.22], [0.16, 900, 0.5], [0.175, 3400, 0.25]]) burst(a, master, t + d, 'bandpass', f, 2.5, [[0, k], [0.045, 0]]); },
      blip(good) { const a = ok(); if (!a) return; const t = a.currentTime, o = a.createOscillator(), g = gain(a, 0); o.type = 'triangle'; o.frequency.setValueAtTime(good ? 660 : 220, t); o.frequency.exponentialRampToValueAtTime(good ? 990 : 160, t + 0.12); shape(g.gain, t, [[0, 0.13], [0.16, 0]]); o.connect(g).connect(master); o.start(t); o.stop(t + 0.18); },
      // a duck says something. mood: 'fly', 'sit' or 'alarm'
      voice(b, mood) {
        const v = VOICES[`${b.id}_${b.sex}`]; if (!v) return; // canvasback, redhead and scaup drakes keep quiet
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
  root.Sounds = { create, VOICES, callNote, gunshot, splashAt };
})(window);
