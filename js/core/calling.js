/* Calling: reads what the player blows on the duck call. One button, held for each note, so the only
 * things to go on are how long each note is and how close together they come:
 *   hail   3+ notes that start long and get shorter        birds a long way off
 *   greet  3+ medium notes in a steady row                 birds in close enough to work
 *   feed   a run of very quick taps                        birds on top of you
 *   quack  a short note or two on its own                  birds on top of you, or circling
 * No drawing and no sound in here. */
(function (root) {
  'use strict';
  const GAP = 0.9;        // a longer pause than this starts a new sequence
  const LONGEST = 1.7;    // out of breath
  function Caller() { this.notes = []; this.on = false; this.start = 0; this.end = -9; }
  // begin a note; returns its place in the sequence (0 = first), which sets its pitch
  Caller.prototype.press = function (t) {
    if (t - this.end > GAP) this.notes = [];
    this.on = true; this.start = t; return this.notes.length;
  };
  Caller.prototype.held = function (t) { return this.on ? t - this.start : 0; };
  // end the note; returns { what, dur, n }
  Caller.prototype.release = function (t) {
    if (!this.on) return null;
    this.on = false; const dur = Math.min(LONGEST, Math.max(0.05, t - this.start));
    this.notes.push({ dur, gap: this.notes.length ? this.start - this.end : 9 }); this.end = t;
    return { what: this.read(), dur, n: this.notes.length };
  };
  Caller.prototype.read = function () {
    const N = this.notes, n = N.length, last = N.slice(-5);
    if (n >= 4 && last.slice(-4).every((q, i) => q.dur < 0.16 && (i === 0 || q.gap < 0.24))) return 'feed';
    if (n >= 3 && N[0].dur >= 0.42) { // tapering down: nobody's thumb is perfect, so allow a little slop
      let ok = true; for (let i = 1; i < n; i++) if (N[i].dur > N[i - 1].dur + 0.14) ok = false;
      if (ok && N[n - 1].dur < N[0].dur) return 'hail';
    }
    if (n >= 3 && last.slice(-3).every((q) => q.dur >= 0.1)) return 'greet';
    return 'quack';
  };
  root.Calling = { Caller, GAP, LONGEST };
})(typeof window !== 'undefined' ? window : globalThis);
