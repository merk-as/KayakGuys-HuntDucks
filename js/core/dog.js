/* Mac, the retriever. He sits on his stand beside the kayak, watches the birds, and swims out for the ones he
 * is sent after. This works out where he is and what he is doing; game.js draws him with the ducks' renderer.
 *
 * The models (models/dog/) are glTF files like the decoys: cm, nose toward +X, y = 0 at the waterline for the
 * swimming one and at the top of the stand for the sitting one. The tail is its own model so it can wag.
 * Frame: X right, Z ahead of the kayak, in yards. Yaw in degrees, 0 = facing away from you. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const turn = (a, b, k) => a + ((((b - a) % 360) + 540) % 360 - 180) * k; // from a toward b, the short way round
  const DEG = Math.PI / 180, CM = 91.44; // cm in a yard

  const STAND = { X: -1.28, Z: 4.7, Y: 0.27 }; // his stand: off the left side of the bow
  const HOME = { X: -0.75, Z: 5.2 };          // where he gets in and out of the water
  const SWIM = 9, LONG = 3;                   // yards a second, and the most seconds one leg can take

  if (root.D3 && root.D3.defineModel) {
    const V = '?v=2026122301', def = (id, sink) => { const f = `models/dog/${id}.glb${V}`; root.D3.defineModel(id, { files: { drake: f, hen: f }, modelLen: 61.4, sink, gloss: 0.06 }).noStandIn = true; };
    def('mac_sit', -2.6); def('mac_swim', -2.6); def('mac_tail', -2.6); // -2.6: keep y = 0 where the model has it
  }
  const KEYS = ['mac_sit_drake', 'mac_swim_drake', 'mac_tail_drake'];

  // he and the bird he carries are drawn bigger than life far out, like the ducks are, and true to size at the kayak
  const grow = (range, k) => lerp(1, k, clamp((range - 5) / 10, 0, 1));

  function Dog() { this.reset(); }
  Dog.prototype.reset = function () {
    this.state = 'sit'; this.X = HOME.X; this.Z = HOME.Z; this.yaw = 35; this.jobs = []; this.bird = null; this.keyed = 0; this.wag = 0; this.t = 0; this.wait = 0; this.look = 35;
  };
  Dog.prototype.busy = function () { return this.jobs.length > 0; };
  Dog.prototype.send = function (job) { this.jobs.push(job); this.keyed = 1; };
  Dog.prototype.excite = function (k) { this.keyed = Math.max(this.keyed, k); }; // the call, a shot: his tail gets going

  // swim toward a spot; true when he gets there
  Dog.prototype.swim = function (tx, tz, speed, dt, decoys) {
    const dx = tx - this.X, dz = tz - this.Z, d = Math.hypot(dx, dz), go = Math.min(d, speed * dt);
    if (d > 0.01) { this.X += dx / d * go; this.Z += dz / d * go; this.yaw = turn(this.yaw, Math.atan2(dx, dz) / DEG, Math.min(1, dt * 7)); }
    if (d > 3) for (const e of decoys) { // round the decoys, not through them
      const ex = this.X - e.X, ez = this.Z - e.Z, q = Math.hypot(ex, ez); if (q > 1.5 || q < 0.01) continue;
      const side = Math.sign(ex * dz - ez * dx) || 1, k = (1.5 - q) * dt * 7; this.X += dz / d * side * k; this.Z -= dx / d * side * k;
    }
    return d - go < 0.15;
  };
  /* env: floating(bird) -> { X, Z } once it is down on the water; decoys; watch: { X, Z } the birds he is looking at, or null;
   *      on(what, data): 'in' | 'out' (splashes), 'got' (picked a bird up), 'back' (job delivered) */
  Dog.prototype.update = function (dt, env) {
    this.t += dt; this.keyed = Math.max(0, this.keyed - dt / 22); // it takes him a while to settle down
    this.wag += dt * lerp(2.2, 19, this.keyed);
    const job = this.jobs[0];
    if (this.state === 'sit') {
      const w = env.watch, to = w ? clamp(Math.atan2(w.X - STAND.X, w.Z - STAND.Z) / DEG, -20, 95) : 38;
      this.look = turn(this.look, to, Math.min(1, dt * 2.5));
      if (this.wait > 0) { this.wait -= dt; return; }
      if (job && env.floating(job.b)) { this.state = 'out'; this.X = HOME.X; this.Z = HOME.Z; this.yaw = 25; env.on('in', HOME); }
    } else if (this.state === 'out') {
      const f = job && env.floating(job.b); if (!f) { this.state = 'home'; return; }
      const far = Math.hypot(f.X - HOME.X, f.Z - HOME.Z);
      if (this.swim(f.X, f.Z, Math.max(SWIM, far / LONG), dt, env.decoys)) { this.state = 'home'; this.bird = job.b; this.far = far; env.on('got', job); }
    } else if (this.state === 'home') {
      if (!this.swim(HOME.X, HOME.Z, Math.max(SWIM * 0.9, (this.far || 0) / LONG), dt, env.decoys)) return;
      this.state = 'sit'; this.wait = 0.25; this.look = 60; env.on('out', HOME);
      if (this.bird) { this.bird = null; this.jobs.shift(); env.on('back', job); }
    }
  };

  /* What to draw, back to front: [{ key, X, Y, Z, k, yaw, pitch, roll, clip, refl }]. k: times life size; clip: yards
   * above or below Y where the water cuts him. The bird in his mouth comes as { bird }. big: how much bigger than life
   * the ducks are drawn. */
  Dog.prototype.parts = function (big) {
    const wag = Math.sin(this.wag), out = [];
    if (this.state === 'sit') {
      const a = this.look * DEG, s = Math.sin(a), c = Math.cos(a), back = 26 / CM;
      out.push({ key: KEYS[0], X: STAND.X, Y: STAND.Y, Z: STAND.Z, k: 1, yaw: this.look, clip: -STAND.Y, refl: true });
      out.push({ key: KEYS[2], X: STAND.X - s * back, Y: STAND.Y + 5 / CM, Z: STAND.Z - c * back, k: 1, yaw: this.look + wag * lerp(7, 48, this.keyed), pitch: -6 - 10 * this.keyed });
      return out.sort((p, q) => Math.hypot(q.X, q.Z) - Math.hypot(p.X, p.Z));
    }
    const k = grow(Math.hypot(this.X, this.Z), big), a = this.yaw * DEG, s = Math.sin(a), c = Math.cos(a), bob = Math.sin(this.t * 7);
    const at = (f, y) => ({ X: this.X + s * f / CM * k, Y: y / CM * k, Z: this.Z + c * f / CM * k });
    out.push(Object.assign(at(-54, 0.5), { key: KEYS[2], k, yaw: this.yaw + wag * 24, pitch: -3, clip: -0.5 / CM * k }));
    out.push(Object.assign(at(0, 0), { key: KEYS[1], k, yaw: this.yaw + 2 * Math.sin(this.t * 3.5), pitch: 1.2 * bob, roll: 2.5 * Math.sin(this.t * 3.5), clip: 0, refl: true }));
    if (this.bird) out.push(Object.assign(at(49, 4 + bob * 0.6), { bird: this.bird, k, yaw: this.yaw + 90 }));
    if (Math.cos(a) < 0) return out; // coming in: tail, dog, bird
    return out.reverse();            // going away
  };
  root.Dog = { Dog, KEYS, STAND, HOME, CM };
})(window);
