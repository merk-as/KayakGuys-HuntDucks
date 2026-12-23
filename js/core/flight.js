/* Flight: how the ducks fly, work the decoys, land, swim and get up again. No drawing and no sound in here,
 * so it can be tested on its own (tools/flight-sim.mjs).
 *
 * Each flock has a leader that is really flown: it steers along a route, has to bank to turn, and can only
 * speed up, brake and climb as fast as a duck can. The other birds follow the leader's own track a moment
 * later, each in its own place in the flock, so a turn ripples back through the bunch. A bird leaves the
 * flock and flies itself when it lands, jumps off the water, or flares from a shot.
 *
 * Frame: X right, Y up, Z ahead of the kayak, in yards. Headings are atan2(vx, vz): 0 = away from you.
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const DEG = Math.PI / 180, GRAV = 10.7; // gravity in yd/s^2

  const GONE = 230;      // yards out where a leaving bird is lost in the haze
  const SEE = 19;        // yards at which a duck can pick you out in the hide
  const ACCEL = 3.5, BRAKE = 4.5, CLIMB = 4.5, SINK = 5;

  // how much each bird cares about a mallard call, and how it likes to come in
  const HABITS = {
    //                  call: pull of a mallard call; laps: extra looks before committing; land: chance to sit down
    mallard:            { call: 1.0, laps: 1.5, land: 0.32 },
    northern_pintail:   { call: 0.75, laps: 2.0, land: 0.2 },
    gadwall:            { call: 0.85, laps: 0.9, land: 0.32 },
    american_wigeon:    { call: 0.75, laps: 1.2, land: 0.28 },
    northern_shoveler:  { call: 0.7, laps: 0.8, land: 0.35 },
    green_winged_teal:  { call: 0.6, laps: 0.5, land: 0.4 },
    blue_winged_teal:   { call: 0.6, laps: 0.4, land: 0.4 },
    wood_duck:          { call: 0.35, laps: 0.2, land: 0.35 },
    canvasback:         { call: 0.35, laps: 0.4, land: 0.35 },
    redhead:            { call: 0.45, laps: 0.4, land: 0.4 },
    lesser_scaup:       { call: 0.4, laps: 0.3, land: 0.45 },
  };
  const habitOf = (sp) => HABITS[sp.id] || { call: 0.6, laps: 0.8, land: 0.3 };

  // ---------------------------------------------------------------------
  //  The place: wind, landing hole, and how high birds have to stay
  // ---------------------------------------------------------------------
  /* env: { wind: [x, z] the way the wind blows, hole: { X, Z }, decoys: [{X, Z}], from: 'sides' | 'ahead',
   *        climb, bend, channel, eye, water: (X, Z) => true on open water, course: the river's line from the map,
   *        over: how high the treetops round the hole are (flooded timber),
   *        draw: how much they like the spread, 0..1 (js/core/spread.js; a good one is about 0.85),
   *        match: true when there are decoys of their own kind out, shy: how jumpy they are close to the blind } */
  function makePlace(env) {
    const L = Math.hypot(env.wind[0], env.wind[1]) || 1;
    const P = Object.assign({ from: 'sides', climb: 24, bend: -1, channel: 0.5, eye: 1.3, decoys: [] }, env);
    P.W = [env.wind[0] / L, env.wind[1] / L]; // downwind; ducks land the other way, into the wind
    P.river = P.from === 'ahead';
    P.finalLen = P.river ? 88 : 54;           // how far downwind they line up
    // the river's course, for birds that follow the water: from far out ahead, past the kayak and on behind (from the map: MarshMap.view)
    const b = P.bend;
    P.course = env.course || [[b * 98, 140], [b * 42, 108], [b * 12, 78], [-b * 3, 52], [0, 20], [0, -40]];
    return P;
  }
  function segDist(x, z, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
  }
  // lowest a flying bird should be at a spot: over the marsh grass or corn, and over the timber on a river
  function floorAt(P, x, z) {
    if (P.river) {
      let d = 1e9; for (let i = 0; i < P.course.length - 1; i++) d = Math.min(d, segDist(x, z, P.course[i], P.course[i + 1]));
      return lerp(2.2, P.climb - 2, smooth(13, 30, d));
    }
    return lerp(2, P.over || 5, smooth(P.over ? 24 : 28, 45, Math.hypot(x - P.hole.X, z - P.hole.Z)));
  }

  // ---------------------------------------------------------------------
  //  Routes: a line of points { x, y, z, v, tag } the leader steers along
  // ---------------------------------------------------------------------
  function route(pts) {
    const S = [0];
    for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.max(0.01, Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)));
    return { pts, S, len: S[S.length - 1], s: 0 };
  }
  function at(R, s) {
    const n = R.pts.length; let i = 0; while (i < n - 2 && R.S[i + 1] < s) i++;
    const a = R.pts[i], b = R.pts[i + 1], t = (s - R.S[i]) / (R.S[i + 1] - R.S[i]), u = clamp(t, 0, 1); // x and z run on past the end
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, u), v: lerp(a.v, b.v, u), tag: a.tag };
  }
  // move the progress along the route to the nearest point just ahead
  function advance(R, x, z) {
    let best = R.s, bd = 1e9;
    for (let s = R.s; s <= R.s + 14; s += 0.5) { const q = at(R, s), d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = s; } }
    R.s = best;
  }

  // the last leg: into the wind, down to the open hole in the decoys
  function finalPts(P, v, from) {
    const out = [], slope = P.river ? 0.25 : P.over ? 0.32 : 0.19; // steeper when they have to drop in through the trees
    for (const along of [from, from * 0.72, from * 0.45, 26, 16, 8, 0]) {
      if (along > from) continue;
      out.push({ x: P.hole.X + P.W[0] * along, z: P.hole.Z + P.W[1] * along, y: 2 + P.eye + along * slope, v: along > 40 ? 10 * v : lerp(5.4, 10 * v, along / 40), tag: 'final' });
    }
    return out;
  }
  /* Work the spread: come round in a big oval that takes them out in front, over the top and behind the
   * blind, then turn onto the final leg from downwind. laps: whole extra trips round before that. */
  function swingRoute(P, L, laps, v) {
    const near = P.river ? 34 : 36, a = (P.finalLen + near) / 2, b = P.river ? 30 : 33;
    const mid = (P.finalLen - near) / 2, C = [P.hole.X * 0.5 + P.W[0] * mid, P.hole.Z * 0.55 + P.W[1] * mid];
    const N = [P.W[1], -P.W[0]]; // across the wind
    const u = (L.x - C[0]) * P.W[0] + (L.z - C[1]) * P.W[1], w = (L.x - C[0]) * N[0] + (L.z - C[1]) * N[1];
    let th = Math.atan2(w / b, u / a); // where on the oval we are; 0 is the downwind end
    // go round whichever way they are already headed
    const hx = Math.sin(L.psi), hz = Math.cos(L.psi), hu = hx * P.W[0] + hz * P.W[1], hw = hx * N[0] + hz * N[1];
    const dir = (Math.cos(th) * hw / b - Math.sin(th) * hu / a) >= 0 ? 1 : -1;
    const pts = [{ x: L.x, y: L.y, z: L.z, v: L.v, tag: 'swing' }];
    // stop a little short of the downwind end, where they turn onto the final leg
    let togo = (dir > 0 ? -th : th) - 0.45; while (togo < (laps ? 0.6 : 0.25)) togo += 2 * Math.PI;
    togo += Math.max(0, laps - 1) * 2 * Math.PI;
    const out = Math.hypot(u / a, w / b), step = 0.3, n = Math.max(1, Math.ceil(togo / step));
    const yEnd = P.river ? P.climb + 2 : 13 + P.eye, y0 = clamp(L.y, P.river ? P.climb + 2 : 12, 32);
    for (let i = 1; i <= n; i++) {
      const k = i / n, ang = th + dir * togo * k, r = lerp(Math.max(1, Math.min(out, 2.2)), 1, smooth(0, 1.6, togo * k));
      const uu = Math.cos(ang) * a * r, ww = Math.sin(ang) * b * r;
      pts.push({ x: C[0] + P.W[0] * uu + N[0] * ww, z: C[1] + P.W[1] * uu + N[1] * ww, y: lerp(y0, yEnd, k), v: 11.5 * v, tag: 'swing' });
    }
    return route(pts.concat(finalPts(P, v, P.finalLen - 8)));
  }
  // leave: keep going the way they are headed, bend away from the blind and climb out
  function leaveRoute(P, L, r, v, up) {
    const out = Math.atan2(L.x, L.z), h = L.psi + clamp(wrap(out + (r() - 0.5) * 1.2 - L.psi), -1.3, 1.3);
    const pts = [{ x: L.x, y: L.y, z: L.z, v: L.v, tag: 'leave' }];
    let x = L.x, z = L.z;
    for (const [d, k, y] of [[14, 0.25, 0.3], [22, 0.65, 0.65], [34, 1, 1], [260, 1, 1.35]]) {
      const a = L.psi + wrap(h - L.psi) * k; x += Math.sin(a) * d; z += Math.cos(a) * d;
      pts.push({ x, z, y: Math.max(L.y + 3 * k, lerp(L.y, up, y)), v: 13.5 * v, tag: 'leave' });
    }
    return route(pts);
  }
  function lineRoute(list, tag) { return route(list.map(([x, y, z, v, t]) => ({ x, y, z, v, tag: t || tag }))); }

  // ---------------------------------------------------------------------
  //  A flock
  // ---------------------------------------------------------------------
  /* o: { place, sp, birds, kind: 'work' | 'buzz' | 'pass' | 'high', side, r (random 0..1), on(event, data) }
   * The birds get: pos, vel, bank (radians), act ('fly' | 'land' | 'sit' | 'jump' | 'flare'), mode
   * ('flap' | 'glide' | 'cup'), landK, jumpK, feet. */
  function Flight(o) {
    const P = this.P = o.place; this.sp = o.sp; this.birds = o.birds; this.r = o.r; this.on = o.on || (() => {});
    this.hab = habitOf(o.sp); this.kind = o.kind; this.t = 0; this.done = false;
    const teal = o.sp.group === 'teal', fast = teal || o.sp.flight.style === 'fast_direct';
    this.v = (o.sp.flight.speed || 1) * (fast ? 1.1 : 1);
    this.twist = o.sp.flight.style === 'erratic' ? 1 : o.sp.flight.style === 'graceful' ? 0.45 : 0.25; // how much they jink about
    this.maxBank = (teal ? 60 : o.sp.group === 'wood' ? 55 : 48) * DEG;
    this.interest = { work: 0.5, buzz: 0.35, pass: 0.15, high: 0.05 }[o.kind] + o.r() * 0.1;
    if (P.draw != null) this.interest += (P.draw - 0.85) * 0.45 + (P.match ? 0.06 : 0); // what they think of the decoys
    this.landK = this.hab.land * (P.draw == null ? 1 : lerp(0.25, 1.13, P.draw)); this.spooked = false; this.called = 0; this.heard = 0; this.keen = lerp(0.35, 1, o.r()); this.perk = 0; // some ducks have heard it all before
    this.phase = 'in';
    this.sitT = 0; this.upT = 0;
    this.R = this.firstRoute(o.side);
    const p = this.R.pts[0], q = this.R.pts[1];
    this.L = { x: p.x, y: p.y, z: p.z, psi: Math.atan2(q.x - p.x, q.z - p.z), bank: 0, v: p.v, vy: 0, mode: 'flap' };
    this.trail = []; this.pre = 2.6; // seconds of track behind the leader before anyone needs it
    for (let t = -this.pre; t < 0; t += 0.05) this.trail.push([t, p.x + Math.sin(this.L.psi) * p.v * t, p.y, p.z + Math.cos(this.L.psi) * p.v * t, this.L.psi, 0, 'flap']);
    this.birds.forEach((b, i) => {
      const k = teal ? 0.62 : 1, row = Math.ceil(i / 2), sd = i % 2 ? 1 : -1; // a loose bunch strung out behind the lead bird
      b.lag = i ? (row * 0.17 + o.r() * 0.16) * (teal ? 0.7 : 1) : 0;
      b.lat = i ? (sd * row * 1.9 + (o.r() - 0.5) * 2.2) * k : 0;
      b.up = i ? ((o.r() - 0.5) * 2.6) * k : 0;
      b.act = 'fly'; b.mode = 'flap'; b.bank = 0; b.landK = 0; b.jumpK = 1; b.react = 0; b.feet = false; b.rest = o.r() * 5;
      this.follow(b, 0); b.vel = [Math.sin(this.L.psi) * p.v, 0, Math.cos(this.L.psi) * p.v];
    });
  }
  Flight.prototype.firstRoute = function (side) {
    const P = this.P, r = this.r, v = this.v, k = this.kind, up = P.climb;
    const far = (x, z, y) => { const L = Math.hypot(x, z); return [x / L * 205, y, z / L * 205]; };
    const start = (list) => { // stretch the first leg back to the haze
      const a = list[0], b = list[1], d = Math.hypot(a[0] - b[0], a[2] - b[2]), x = (a[0] - b[0]) / d, z = (a[2] - b[2]) / d;
      let m = 0; while (m < 260 && Math.hypot(a[0] + x * m, a[2] + z * m) < 205) m += 5;
      return [[a[0] + x * m, a[1] + 6, a[2] + z * m, a[3], a[4]]].concat(list);
    };
    if (P.river) {
      const water = r() < P.channel, c = 13 * v;
      const [c0, c1, c2] = P.course, inWater = [[c0[0], 17, c0[1], c], [c1[0], 12, c1[1], 12 * v], [c2[0], 9, c2[1], 10 * v]], inTimber = [[side * 6, up + 8, 150, c], [side * 3, up + 2, 104, 12 * v], [P.hole.X + P.W[0] * 62, 15, P.hole.Z + P.W[1] * 62, 10 * v]];
      if (k === 'work') return lineRoute(start(water ? inWater : inTimber).concat(finalPts(P, v, 46).map((q) => [q.x, q.y, q.z, q.v, 'final'])), 'in');
      if (k === 'buzz') { const y = lerp(3.5, 6, r()); return lineRoute(start(water ? inWater.map((q) => [q[0], q[1] - 2, q[2], 14.5 * v]) : inTimber.map((q) => [q[0], q[1], q[2], 14.5 * v])).concat([[0, y, lerp(18, 28, r()), 14.5 * v], [-side * 2, y + 7, -4, 14 * v], [-side * 6, up, -40, 14 * v], [-side * 30, up + 8, -220, 14 * v]]), 'pass'); }
      const y = k === 'high' ? up + 3 + r() * 8 : lerp(10, 17, r()), z = lerp(20, 45, r());
      const mid = water ? [[c0[0], y + 5, c0[1], 12 * v], [c1[0], y + 3, c1[1], 12 * v], [c2[0], y + 1, c2[1], 12 * v]] : [[side * 8, up + 8, 150, 12 * v], [side * 4, Math.max(y, up), 90, 12 * v]];
      const down = mid.concat([[side * 3, y, z, 12 * v], [-side * 4, Math.max(y + 5, up), -34, 12 * v]]);
      const line = start(r() < 0.5 ? down : down.reverse()), e = line[line.length - 1], f = line[line.length - 2], d = Math.hypot(e[0] - f[0], e[2] - f[2]);
      return lineRoute(line.concat([[e[0] + (e[0] - f[0]) / d * 240, Math.max(e[1], up) + 5, e[2] + (e[2] - f[2]) / d * 240, 12 * v]]), 'pass');
    }
    if (k === 'work') {
      // first look: in from anywhere out front, over or beside the spread, high enough to see it all
      const az = side * lerp(0.15, 1.35, r()), y = lerp(15, 22, r()), s = far(Math.sin(az), Math.cos(az), y + 12);
      const laps = this.pickLaps();
      const aim = [P.hole.X + (r() - 0.5) * 24, y, P.hole.Z + lerp(4, 26, r())];
      const h = Math.atan2(aim[0] - s[0], aim[2] - s[2]);
      // straight in when they are already downwind and sold on it
      const downwind = Math.sin(az) * P.W[0] + Math.cos(az) * P.W[1];
      if (!laps && downwind > 0.55) return lineRoute([[s[0], s[1], s[2], 13 * v, 'in']].concat(finalPts(P, v, P.finalLen + 12).map((q) => [q.x, q.y, q.z, q.v, 'final'])), 'in');
      const d = Math.hypot(aim[0] - s[0], aim[2] - s[2]) - 38, p = { x: s[0] + Math.sin(h) * d, z: s[2] + Math.cos(h) * d, y, psi: h, v: 12.5 * v };
      const sw = swingRoute(P, p, laps, v);
      return route([{ x: s[0], y: s[1], z: s[2], v: 13 * v, tag: 'in' }].concat(sw.pts));
    }
    // birds going by: a long, slightly bent line across the front
    const z = k === 'buzz' ? lerp(16, 27, r()) : k === 'high' ? lerp(55, 80, r()) : lerp(32, 60, r());
    const y = P.eye + (k === 'buzz' ? lerp(1.8, 5, r()) : k === 'high' ? lerp(20, 28, r()) : lerp(7, 17, r()));
    const sp = (k === 'buzz' ? 14.5 : 12) * v, b1 = (r() - 0.5) * 40, b2 = (r() - 0.5) * 40, x = z * 0.8 + 8;
    return lineRoute([[-side * 200, y + 13, z + 40 + b1, sp], [-side * (x + 40), y + 4, z + 12 + b1 * 0.4, sp], [-side * x * 0.5, y + 0.5, z + 2, sp], [side * x * 0.5, y + 0.5, z - 1, sp], [side * (x + 40), y + 6, z + 8 + b2 * 0.4, sp], [side * 260, y + 18, z + 50 + b2, sp * 1.1]], 'pass');
  };
  Flight.prototype.pickLaps = function () { return clamp(Math.round(this.hab.laps * (0.35 + this.r() * 1.1) - (this.interest - 0.5) * 2.4), 0, 3); };

  Flight.prototype.turnIn = function (laps) { // break off and work the decoys
    this.R = swingRoute(this.P, this.L, laps == null ? this.pickLaps() : laps, this.v); this.phase = 'swing';
  };
  Flight.prototype.leave = function () {
    this.phase = 'leave'; this.R = leaveRoute(this.P, this.L, this.r, this.v, this.P.river ? this.P.climb + 6 : 24 + this.r() * 6);
  };

  // where a following bird is: the leader's track, a moment ago, out to its own side
  Flight.prototype.follow = function (b, dt) {
    const T = this.trail, want = this.t - b.lag; let i = T.length - 1; while (i > 0 && T[i][0] > want) i--;
    const a = T[i], c = T[Math.min(i + 1, T.length - 1)], f = c === a ? 0 : clamp((want - a[0]) / (c[0] - a[0]), 0, 1);
    const psi = a[4] + wrap(c[4] - a[4]) * f, w = this.sp.flight.style === 'erratic' ? 0.6 : 0.28, ph = b.ph || 0;
    const lat = b.lat + Math.sin(this.t * 0.83 + ph) * w * 1.3, up = b.up + Math.sin(this.t * 1.27 + ph * 1.7) * w;
    const pos = [lerp(a[1], c[1], f) + Math.cos(psi) * lat, lerp(a[2], c[2], f) + up, lerp(a[3], c[3], f) - Math.sin(psi) * lat];
    pos[1] = Math.max(1.2, pos[1]);
    if (b.pos && dt > 0) { const k = Math.min(1, dt * 12); for (let j = 0; j < 3; j++) b.vel[j] += ((pos[j] - b.pos[j]) / dt - b.vel[j]) * k; }
    b.pos = pos; b.psi = psi; b.bank = lerp(a[5], c[5], f) + Math.sin(this.t * 1.9 + ph) * 0.05 * (1 + this.twist);
    const m = a[6];
    // on set wings they still flap a few beats now and then, each on its own time
    b.mode = m === 'cup' ? (Math.sin(this.t * 1.1 + ph * 2) > -0.72 ? 'cup' : 'flap') : m === 'glide' ? (Math.sin(this.t * 1.3 + ph * 2) > -0.1 ? 'glide' : 'flap') : 'flap';
  };

  // fly the leader one step
  Flight.prototype.lead = function (dt) {
    const L = this.L, R = this.R, P = this.P;
    advance(R, L.x, L.z);
    const here = at(R, R.s), tgt = at(R, R.s + Math.max(7, L.v * 0.95));
    if (here.tag === 'final' && this.phase !== 'final') this.phase = 'final';
    if (here.tag === 'swing' && this.phase === 'in') this.phase = 'swing';
    const loose = this.phase === 'final' ? 0.15 : 1; // they stop jinking once they are locked on
    const jink = this.twist * loose * (0.2 * Math.sin(this.t * 1.7 + this.birds[0].ph) + 0.13 * Math.sin(this.t * 2.9 + this.birds[0].ph * 2));
    let err = wrap(Math.atan2(tgt.x - L.x, tgt.z - L.z) + jink - L.psi);
    const perked = this.perk > 0 && this.perk < 1.5; // they heard the call: after a beat they set their wings and lean toward it
    if (this.perk > 0) this.perk -= dt;
    if (perked && (this.phase === 'pass' || this.phase === 'leave')) err = clamp(wrap(Math.atan2(-L.x, -L.z) - L.psi), -0.6, 0.6);
    const want = clamp(Math.atan(err * 1.7 * L.v / GRAV), -this.maxBank, this.maxBank);
    L.bank += clamp((want - L.bank) * 4.5, -2.6, 2.6) * dt;
    L.psi = wrap(L.psi + GRAV * Math.tan(L.bank) / Math.max(4, L.v) * dt);
    L.v += clamp(here.v - L.v, -BRAKE * dt, ACCEL * dt);
    let y = tgt.y + (this.phase === 'final' ? 0 : Math.sin(this.t * 1.1 + this.birds[0].ph) * this.twist * 0.8);
    if (this.phase !== 'final' || R.len - R.s > 40) y = Math.max(y, floorAt(P, L.x + Math.sin(L.psi) * 8, L.z + Math.cos(L.psi) * 8), floorAt(P, L.x, L.z));
    L.vy += (clamp((y - L.y) * 1.1, -SINK, CLIMB) - L.vy) * Math.min(1, dt * 2.6);
    L.x += Math.sin(L.psi) * L.v * dt; L.z += Math.cos(L.psi) * L.v * dt; L.y = Math.max(1.5, L.y + L.vy * dt);
    L.mode = this.phase === 'final' && R.len - R.s < 48 ? 'cup' : perked || (this.phase === 'swing' && (L.vy < -0.7 || Math.abs(L.bank) > 0.5)) ? 'glide' : 'flap';
    this.trail.push([this.t, L.x, L.y, L.z, L.psi, L.bank, L.mode]); if (this.trail.length > 400) this.trail.splice(0, 200);
    // decision time
    const left = R.len - R.s;
    if (this.phase === 'final' && left < 21 && !this.decided) {
      this.decided = true; this.committed = this.birds.filter((b) => b.alive && b.act === 'fly').length > 0 && this.r() < clamp(this.landK + (this.interest - 0.5) * 0.35, 0.05, 0.92);
      if (this.committed) this.setDown();
    }
    if (this.phase === 'final' && left < 2.5) { // not today: pick up and go
      const again = !this.shy && this.hab.laps > 0.8 && this.r() < 0.18 + this.interest * 0.25; this.shy = true; this.decided = false;
      if (again) this.turnIn(1); else this.leave();
    }
    if (this.phase === 'in' && here.tag === 'pass') this.phase = 'pass';
    // some birds going by take a look on their own
    if (this.phase === 'pass' && !this.looked && Math.hypot(L.x, L.z) < 75) { this.looked = true; if (this.r() < (this.kind === 'buzz' ? 0.4 : 0.1)) { this.interest += 0.3; this.turnIn(this.kind === 'buzz' ? 0 : undefined); } }
  };

  // ---------- landing, swimming, getting up: every bird for itself ----------
  Flight.prototype.setDown = function () {
    const P = this.P, r = this.r, spots = [], U = [-P.W[0], -P.W[1]];
    this.phase = 'landing';
    const flying = this.birds.filter((b) => b.alive && b.act === 'fly').sort((a, b) => a.lag - b.lag);
    for (const b of flying) {
      let best = [P.hole.X, P.hole.Z], bs = -1;
      for (let k = 0; k < 40; k++) { // a clear patch of water near the hole, away from decoys and each other
        const a = r() * 6.28, q = Math.sqrt(r()) * (3 + spots.length * 0.7), x = P.hole.X + Math.cos(a) * q * 1.5, z = P.hole.Z + Math.sin(a) * q; if (P.water && !P.water(x, z)) continue; // not up in the cover
        let d = 9; for (const s of spots.concat(P.decoys.map((e) => [e.X, e.Z]))) d = Math.min(d, Math.hypot(s[0] - x, (s[1] - z) * 1.3));
        if (d > bs) { bs = d; best = [x, z]; } if (d > 2.6) break;
      }
      spots.push(best); b.spot = best; b.act = 'land'; b.landK = 0; b.psi = Math.atan2(b.vel[0], b.vel[2]); b.v = Math.hypot(b.vel[0], b.vel[2]);
    }
    this.intoWind = Math.atan2(U[0], U[1]);
  };
  Flight.prototype.solo = function (b, dt) {
    const P = this.P;
    const steer = (psi, k, maxB) => { // bank toward a heading
      const want = clamp(Math.atan(wrap(psi - b.psi) * k * Math.max(4, b.v) / GRAV), -maxB, maxB);
      b.bank += clamp((want - b.bank) * 6, -4, 4) * dt; b.psi = wrap(b.psi + GRAV * Math.tan(b.bank) / Math.max(4, b.v) * dt);
    };
    const step = () => { b.vel[0] = Math.sin(b.psi) * b.v; b.vel[2] = Math.cos(b.psi) * b.v; for (let j = 0; j < 3; j++) b.pos[j] += b.vel[j] * dt; };
    if (b.act === 'land') {
      const dx = b.spot[0] - b.pos[0], dz = b.spot[1] - b.pos[2], d = Math.hypot(dx, dz), past = dx * Math.sin(b.psi) + dz * Math.cos(b.psi) < 0;
      if (d > 1.2 && !past) steer(Math.atan2(dx, dz), 2.2, 0.5); else b.bank *= 1 - Math.min(1, dt * 5);
      const vt = past ? 1.8 : clamp(1.9 + d * 0.5, 1.9, 9.5);
      b.v += clamp(vt - b.v, -7 * dt, ACCEL * dt);
      const yt = past ? 0 : Math.max(0, (d - 0.8) * 0.2); // steepens at the end as they stall in
      b.vel[1] += (clamp((yt - b.pos[1]) * 2, -3.2, 1) - b.vel[1]) * Math.min(1, dt * 5);
      step(); b.landK = Math.max(b.landK, 1 - clamp((b.pos[1] - 0.1) / 2.4, 0, 1)); b.feet = b.landK > 0.15; b.mode = 'cup';
      if (b.pos[1] <= 0.08) { b.pos[1] = 0; b.vel[1] = 0; b.act = 'sit'; b.sat = 0; b.bank = 0; b.feet = false; b.slide = b.v; b.turnT = 0; b.swimPsi = b.psi; this.on('touch', { b, v: b.v }); }
    } else if (b.act === 'sit') {
      b.sat += dt; b.slide *= Math.exp(-dt * 2.4); b.turnT -= dt;
      if (b.turnT <= 0) { // paddle about, mostly facing the wind, back toward the hole if they drift off
        b.turnT = 1.5 + this.r() * 3; const off = Math.hypot(b.pos[0] - P.hole.X, b.pos[2] - P.hole.Z);
        b.swimPsi = off > 5 ? Math.atan2(P.hole.X - b.pos[0], P.hole.Z - b.pos[2]) : this.intoWind + (this.r() - 0.5) * 2.4; b.paddle = this.r() < 0.35 ? 0 : 0.25 + this.r() * 0.4;
      }
      b.psi = wrap(b.psi + clamp(wrap(b.swimPsi - b.psi), -0.9 * dt, 0.9 * dt)); b.v = b.slide + (b.sat > 1 ? b.paddle : 0);
      b.vel[1] = 0; step(); b.pos[1] = 0;
      for (const e of this.birds.concat(P.decoys)) { // don't swim through anybody
        if (e === b || (e.birdId && (!e.alive || e.act !== 'sit'))) continue; const ex = e.pos ? e.pos[0] : e.X, ez = e.pos ? e.pos[2] : e.Z; if (ex == null || (e.pos && e.act !== 'sit') || e.alive === false) continue;
        const dx = b.pos[0] - ex, dz = b.pos[2] - ez, d = Math.hypot(dx, dz); if (d < 1.7 && d > 0.01) { b.pos[0] += dx / d * (1.7 - d) * dt * 2; b.pos[2] += dz / d * (1.7 - d) * dt * 2; }
      }
      if (b.react > 0) { b.react -= dt; if (b.react <= 0) this.jump(b); }
    } else if (b.act === 'jump') { // puddle ducks spring straight up; divers have to run for it
      const run = this.sp.group === 'diver', T = run ? 1.5 : 0.75;
      b.jumpT += dt; b.jumpK = clamp(b.jumpT / T, 0, 1); b.mode = 'flap';
      b.v += clamp((run ? 9 : 5) - b.v, 0, (run ? 6 : 5) * dt); steer(b.away, 1, 0.3);
      b.vel[1] += ((run ? (b.jumpT < 0.9 ? 0.3 : 3) : 5.6) - b.vel[1]) * Math.min(1, dt * 7);
      step(); if (b.jumpK >= 1) { b.act = 'flare'; b.flareT = 0.6; }
    } else if (b.act === 'flare') { // climbing out hard and spreading apart, then settling into the way out
      b.flareT += dt; b.mode = 'flap'; b.feet = false; b.jumpK = 1;
      steer(b.away + Math.sin(b.flareT * 3 + (b.ph || 0)) * 0.25 * Math.exp(-b.flareT * 0.6), 1.9, b.flareT < 2 ? 1.05 : 0.7);
      b.v += clamp(14.5 * this.v - b.v, -BRAKE * dt, 5.5 * dt);
      const top = P.river ? P.climb + 8 : 26, up = b.pos[1] < 11 ? 5.8 : clamp((top - b.pos[1]) * 0.4, -1, 5);
      b.vel[1] += (up - b.vel[1]) * Math.min(1, dt * 4.5); step();
    }
  };
  Flight.prototype.jump = function (b) {
    b.act = 'jump'; b.jumpT = 0; b.jumpK = 0; b.react = 0; b.v = Math.max(1.5, b.v);
    b.away = this.wayOut(b); this.on('jump', { b });
  };
  Flight.prototype.wayOut = function (b) { // away from the blind; everybody in the flock picks about the same line
    if (this.outPsi == null) { const c = Math.atan2(b.pos[0], b.pos[2]); this.outPsi = c + (this.r() < 0.5 ? -1 : 1) * (0.25 + this.r() * 0.7); }
    return this.outPsi + (this.r() - 0.5) * 0.5;
  };

  Flight.prototype.update = function (dt) {
    // small fixed steps keep the flying the same at any frame rate
    let n = Math.max(1, Math.ceil(dt / 0.034)); const h = dt / n;
    for (; n > 0; n--) this.step(h);
  };
  Flight.prototype.step = function (dt) {
    const P = this.P; this.t += dt;
    const live = this.birds.filter((b) => b.alive);
    if (live.some((b) => b.act === 'fly')) this.lead(dt); else if (this.perk > 0) this.perk -= dt;
    for (const b of live) {
      if (b.act === 'fly') {
        this.follow(b, dt);
        if (b.react > 0) { b.react -= dt; if (b.react <= 0) { b.act = 'flare'; b.flareT = 0; b.psi = Math.atan2(b.vel[0], b.vel[2]); b.v = Math.hypot(b.vel[0], b.vel[2]); b.away = this.wayOut(b); } }
      } else this.solo(b, dt);
    }
    if (P.shy && !this.spooked) this.watch(live, dt);
    if (this.phase === 'landing' && live.length && live.every((b) => b.act === 'sit')) { this.phase = 'down'; this.sitT = 7 + this.r() * 8; }
    if (this.phase === 'down') { this.sitT -= dt; if (this.sitT <= 0) this.getUp(0.9); }
    if (!live.length || live.every((b) => Math.hypot(b.pos[0], b.pos[2]) > GONE - 10 && b.pos[0] * b.vel[0] + b.pos[2] * b.vel[2] > 0) || this.t > 150) this.done = true;
  };
  Flight.prototype.getUp = function (spread) { this.phase = 'leave'; for (const b of this.birds) if (b.alive && b.act === 'sit' && !(b.react > 0)) b.react = 0.05 + this.r() * spread; };

  // ---------- what the hunter does ----------
  // birds close to the blind may pick you out: the closer they are and the longer they stay, the likelier
  Flight.prototype.watch = function (live, dt) {
    let near = 0;
    for (const b of live) if (!(b.react > 0) && (b.act === 'fly' || b.act === 'land' || b.act === 'sit')) {
      const d = Math.hypot(b.pos[0], b.pos[1] - this.P.eye, b.pos[2]); if (d < SEE) near = Math.max(near, Math.pow(1 - d / SEE, 1.5) * (b.act === 'sit' ? 0.4 : 1));
    }
    if (near && this.r() < near * this.P.shy * dt) { this.spook(); this.on('spook', {}); }
  };
  // everybody out: whoever is closest reacts first and the rest go with them
  Flight.prototype.spook = function () {
    this.spooked = true; this.interest = 0; this.phase = 'leave';
    for (const b of this.birds) if (b.alive && !(b.react > 0)) {
      if (b.act === 'land') { b.act = 'flare'; b.flareT = 0; b.away = this.wayOut(b); b.landK = 0; } else if (b.act === 'fly' || b.act === 'sit') b.react = 0.1 + this.r() * 0.4;
    }
  };
  // a shot: birds close by flare every which way, birds farther off lose interest
  Flight.prototype.shot = function (scared) {
    const d = this.range(); this.spooked = true; this.interest = 0;
    if (scared || d < 75) {
      for (const b of this.birds) if (b.alive && !(b.react > 0) && (b.act === 'fly' || b.act === 'sit' || b.act === 'land')) {
        if (b.act === 'land') { b.act = 'flare'; b.flareT = 0; b.away = this.wayOut(b); b.landK = 0; } else b.react = 0.16 + this.r() * 0.34;
      }
      this.phase = 'leave';
    } else if (d < 150 && (this.phase === 'swing' || this.phase === 'in' || this.phase === 'final')) this.leave();
  };
  Flight.prototype.range = function () { let m = 1e9; for (const b of this.birds) if (b.alive) m = Math.min(m, Math.hypot(...b.pos)); return m; };
  /* a call: what: 'hail' | 'greet' | 'quack' | 'feed', dur: length of the note in seconds. Returns what the
   * birds did with it: 'turned', 'flared', 'liked' or null. */
  Flight.prototype.hear = function (what, dur) {
    if (this.spooked || this.done) return null;
    const d = this.range(), k = this.hab.call, L = this.L, ph = this.phase;
    if (d > 190) return null;
    const close = ph === 'final' || ph === 'landing' || ph === 'down' || d < 45;
    if (close) {
      const loud = what === 'hail' || dur > 0.6 ? 1 : what === 'greet' ? 0.3 : 0;
      if (loud && this.r() < 0.4 * loud) { // blowing in their faces
        this.interest -= 0.4; this.landK *= 0.4;
        if (ph === 'down' || ph === 'landing') { for (const b of this.birds) if (b.alive && b.act === 'land') { b.act = 'flare'; b.flareT = 0; b.away = this.wayOut(b); b.landK = 0; } this.getUp(0.5); this.spooked = true; return 'flared'; }
        if (ph === 'final' || ph === 'swing') { this.leave(); this.spooked = true; return 'flared'; }
        return null;
      }
      if (what === 'quack' || what === 'feed') { this.interest = Math.min(1, this.interest + 0.05 * k); this.landK = Math.min(0.75, this.landK + 0.06 * k * this.keen); if (ph === 'down') { this.sitT = Math.min(18, this.sitT + 0.8 * k); this.perk = 1.6; } }
    } else {
      const far = d > 95, gain = far ? { hail: 0.22, greet: 0.09, quack: dur > 0.35 ? 0.05 : 0, feed: 0 }[what] : { hail: 0.14, greet: 0.18, quack: 0.05, feed: 0.03 }[what];
      const away = L.x * Math.sin(L.psi) + L.z * Math.cos(L.psi) > 0 ? 1.2 : 1; // best when you are looking at their tails
      this.interest = Math.min(1, this.interest + gain * k * away * this.keen * Math.pow(0.9, this.heard)); if (gain) { this.heard++; if (this.perk <= 0 && this.r() < k * (0.4 + this.keen)) this.perk = 1.5 + this.r() * 0.35; }
    }
    if ((ph === 'pass' || ph === 'leave' || (ph === 'in' && this.kind !== 'work')) && this.interest > 0.55 && this.called < 2 && this.birds.some((b) => b.alive && b.act === 'fly') && this.birds.every((b) => !b.alive || b.act === 'fly')) {
      this.called++; this.looked = true; this.decided = false; this.perk = 1.49; this.turnIn(); return 'turned';
    }
    // sold: skip the extra trip round
    if (ph === 'swing' && this.interest > 0.8 && !this.short) { this.short = true; this.turnIn(0); }
    return what === 'quack' || what === 'feed' ? null : 'liked';
  };

  root.Flight = { Flight, makePlace, floorAt, HABITS, GONE };
})(typeof window !== 'undefined' ? window : globalThis);
