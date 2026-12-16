/* Duck3D renderer (WebGL2).
 * Each bird is drawn with a local orthographic projection aligned to the ray from the eye,
 * centred on its screen position and scaled to its on-screen size. That matches what a hunter
 * sees of a bird 15-60 yd away, lets the game keep its own 2D projection, and works for flocks.
 * Lighting: sun (direction + colour), sky/ground hemisphere, translucent flight feathers,
 * structural colour (head gloss, speculum), sheen, atmospheric haze.
 */
(function (G) {
  'use strict';
  const D3 = G.D3;
  const DEG = Math.PI / 180;

  const VS = `#version 300 es
  in vec3 aPos; in vec3 aNor; in vec2 aUV; in vec3 aCol;
  uniform mat3 uR; uniform mat4 uPart; uniform vec3 uOff;
  uniform mat3 uView; uniform vec2 uCenter; uniform float uK; uniform vec2 uVP;
  uniform float uMir; uniform float uMirY; uniform vec3 uWob;
  out vec3 vN; out vec2 vUV; out vec3 vW; out vec3 vLP; out vec3 vCol;
  void main(){
    vec3 lp = (uPart * vec4(aPos,1.0)).xyz + uOff;
    vec3 w = uR * lp;
    vec3 wm = w; if (uMir > 0.5) wm.y = 2.0 * uMirY - w.y; // reflection: mirror about the waterline
    vec3 v = uView * wm;
    vec2 px = uCenter + vec2(v.x, -v.y) * uK;
    px.x += uWob.x * sin(px.y * uWob.y + uWob.z); // ripple wobble (reflections only)
    gl_Position = vec4(px.x / uVP.x * 2.0 - 1.0, 1.0 - px.y / uVP.y * 2.0, clamp(v.z / 140.0, -1.0, 1.0), 1.0);
    vN = uR * (mat3(uPart) * aNor); vUV = aUV; vW = w; vLP = lp; vCol = aCol;
  }`;
  const FS = `#version 300 es
  precision highp float;
  in vec3 vN; in vec2 vUV; in vec3 vW; in vec3 vLP; in vec3 vCol;
  uniform sampler2D uAlb; uniform sampler2D uMat;
  uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGnd; uniform vec3 uHaze;
  uniform vec3 uV; uniform float uHazeK; uniform float uExpo;
  uniform vec3 uIriA; uniform vec3 uIriB;
  uniform float uTrans; uniform float uTwo; uniform float uBump; uniform float uCut; uniform float uDim; uniform float uAO; uniform vec3 uShoulder; uniform vec2 uWingR;
  uniform float uClipY; uniform float uRefl; uniform vec3 uReflCol; uniform float uVC;
  out vec4 o;
  vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
  void main(){
    vec4 a = texture(uAlb, vUV);
    // alpha-to-coverage with sharpened alpha: crisp, anti-aliased feather tips at any distance
    float cov = (a.a - uCut) / max(fwidth(a.a), 1e-4) + 0.5;
    cov = clamp(cov, 0.0, 1.0);
    if (cov < 0.01) discard;
    if (vW.y < uClipY) discard; // waterline for floating birds and decoys
    vec4 m = texture(uMat, vUV);
    vec3 N = normalize(vN);
    vec3 V = normalize(uV);
    if (uTwo > 0.5 && dot(N, V) < 0.0) N = -N;
    // bump from the painted feather height map (screen-space derivatives, no tangents needed)
    if (uBump > 0.0) {
      vec3 dpx = dFdx(vW), dpy = dFdy(vW);
      float hx = dFdx(m.a), hy = dFdy(m.a);
      vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
      float det = dot(dpx, r1);
      vec3 grad = sign(det) * (hx * r1 + hy * r2);
      N = normalize(abs(det) * N - grad * uBump);
    }
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float NL = dot(N, L), NV = max(dot(N, V), 0.0), NH = max(dot(N, H), 0.0);
    vec3 alb = (uVC > 0.5 ? vCol : lin(a.rgb)) * uDim; // vertex paint (linear) for decoys from .glb models
    float ao = 1.0;
    if (uAO > 0.5 && uAO < 1.5) { // body: occluded under and beside the wing roots
      vec3 lp = vLP;
      float dx = max(0.0, max(lp.x - (uShoulder.x + 6.0), (uShoulder.x - 13.0) - lp.x));
      float dz = abs(abs(lp.z) - uShoulder.z), dy = lp.y - uShoulder.y + 0.5;
      float d = length(vec3(dx, dy, dz));
      ao = 1.0 - 0.42 * exp(-d * d / 6.0);
    } else if (uAO > 1.5) { // wing: darker right at the body
      float r = vUV.x * uWingR.y + uWingR.x;
      ao = 1.0 - 0.32 * exp(-max(r, 0.0) / 1.8);
    }
    float irid = m.r, gloss = m.g, trans = m.b * uTrans;
    // soft feather diffuse (wrapped), sky/ground hemisphere fill
    float wrap = 0.25;
    float diff = max((NL + wrap) / (1.0 + wrap), 0.0);
    vec3 hemi = mix(uGnd, uSky, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
    vec3 Lh = normalize(vec3(L.x, 0.0, L.z) + vec3(0.0, 1e-4, 0.0));
    hemi *= 0.62 + 0.38 * clamp(dot(N, Lh) * 0.5 + 0.5, 0.0, 1.0) * 1.3;
    vec3 col = alb * (uSunCol * diff * (0.55 + 0.45 * ao) + hemi * ao);
    // light through thin flight feathers when the sun is on the far side
    float back = max(-NL, 0.0);
    float fwd = pow(max(dot(-L, V), 0.0), 3.0);
    col += alb * uSunCol * trans * back * (0.45 + 1.2 * fwd);
    col += alb * hemi * trans * 0.25;
    // backlit rim: loose feather edges glow when the sun is behind the bird
    float rim = pow(1.0 - NV, 3.0) * fwd * (0.25 + 0.75 * step(0.0, NL + 0.2));
    col += uSunCol * rim * 0.35 * (0.4 + alb);
    // structural colour: dark pigment + view-dependent hue, bright only near the mirror direction
    vec3 iri = mix(uIriB, uIriA, smoothstep(0.1, 0.9, NV));
    float lobe = pow(NH, 9.0);
    col = mix(col, col * 0.4, irid);
    col += irid * iri * (uSunCol * (0.04 + 1.1 * lobe) * max(NL, 0.0) + hemi * 0.2 * (0.35 + 0.65 * NV));
    // sheen
    float fres = pow(1.0 - NV, 4.0);
    float spec = pow(NH, 18.0 + 260.0 * gloss * gloss) * (0.03 + 0.45 * gloss);
    col += uSunCol * spec * step(0.0, NL) + hemi * fres * 0.05 * (0.3 + gloss);
    // haze toward the sky colour with distance
    col = mix(col, uHaze, uHazeK);
    col *= uExpo;
    // filmic shoulder, then display gamma
    col = col / (1.0 + 0.18 * col);
    col = pow(max(col, 0.0), vec3(1.0 / 2.2));
    if (uRefl > 0.0) { // reflection on the water: darker, tinted to the water, fading away from the waterline
      col = mix(col * 0.78, uReflCol, 0.32);
      float a = cov * uRefl * (1.0 - 0.75 * smoothstep(0.0, 14.0, vW.y - uClipY));
      o = vec4(col * a, a); return;
    }
    o = vec4(col * cov, cov);
  }`;

  function compile(gl, type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 not available');
    this.gl = gl; this.canvas = canvas;
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNor'); gl.bindAttribLocation(p, 2, 'aUV'); gl.bindAttribLocation(p, 3, 'aCol');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.prog = p;
    this.u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); this.u[info.name] = gl.getUniformLocation(p, info.name); }
    this.models = {};
    this.light = D3.lightPreset('morning', 180);
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  }

  // ---------- GPU helpers ----------
  Renderer.prototype.tex = function (data, wrapT) {
    const gl = this.gl, mk = arr => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, data.w, data.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, arr);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return t;
    };
    return { alb: mk(data.alb), mat: mk(data.mat) };
  };
  Renderer.prototype.mesh = function (m, dynamic) {
    const gl = this.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = (arr, loc, size, dyn) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return b;
    };
    const out = { vao, n: m.idx.length };
    out.pos = buf(m.pos, 0, 3, dynamic); out.nor = buf(m.nor, 1, 3, dynamic); out.uvb = buf(m.uv, 2, 2, false);
    if (m.col) out.col = buf(m.col, 3, 3, false);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null); out.ib = ib;
    return out;
  };
  // free a model's GPU memory (lab keeps only a few species resident)
  Renderer.prototype.removeModel = function (key) {
    const gl = this.gl, md = this.models[key]; if (!md) return;
    for (const k in md) { const v = md[k]; if (v && v.vao) { gl.deleteVertexArray(v.vao); for (const b of [v.pos, v.nor, v.uvb, v.col, v.ib]) if (b) gl.deleteBuffer(b); } }
    for (const k in md.T) { const t = md.T[k]; for (const kk in t) if (t[kk] instanceof WebGLTexture) gl.deleteTexture(t[kk]); }
    delete this.models[key];
  };
  Renderer.prototype.update = function (mesh, pos, nor) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nor); gl.bufferData(gl.ARRAY_BUFFER, nor, gl.DYNAMIC_DRAW);
  };

  // ---------- model build ----------
  Renderer.prototype.addModel = function (key, speciesId, sex, txIn) {
    const S = D3.SPECIES[speciesId], tx = txIn || S.paint(sex);
    if (S.glb) { // decoys from .glb models: one mesh with the paint in its vertex colours (tx.model, read by D3.parseGLB)
      const md = { key, S, sex, model: true };
      md.body = this.mesh(tx.model);
      const g = Math.round(S.gloss * 255);
      md.T = { body: this.tex({ w: 1, h: 1, alb: new Uint8Array([255, 255, 255, 255]), mat: new Uint8Array([0, g, 0, 128]) }, false) };
      md.tx = { iriBody: tx.iriBody, iriWing: tx.iriWing };
      this.models[key] = md;
      return md;
    }
    if (S.sculpt) { // sculpted decoys: one moulded mesh (two levels of detail, shared by drake and hen) and one baked texture
      if (!S.meshes) S.meshes = { hi: D3.sculptMesh(S, 0.34), lo: D3.sculptMesh(S, 0.85) };
      const md = { key, S, sex, tx, sculpt: true };
      md.body = this.mesh(S.meshes.hi); md.bodyLo = this.mesh(S.meshes.lo);
      md.T = { body: this.tex(tx.body, true) };
      md.tx = { iriBody: tx.iriBody, iriWing: tx.iriWing };
      this.models[key] = md;
      return md;
    }
    const PL0 = S.plumage && S.plumage[sex];
    const P = D3.profile((PL0 && PL0.bodyShape) || S.body), B = D3.profile(S.bill);
    const md = { key, S, sex, tx };
    const PL = S.plumage && S.plumage[sex];
    md.tailLen = (PL && PL.tailLen) || S.tailLen; md.tailBaseW = (PL && PL.tailBaseW) || S.tailBaseW || 0;
    const BT = S.bend ? D3.bendTable(P, S.bend) : null, loft = (Q, nu, nv) => { const m = D3.loftMesh(Q, nu, nv, true); return BT ? D3.bendMesh(m, BT, nu, nv) : m; };
    md.body = this.mesh(loft(P, 150, 80));
    md.bodyLo = this.mesh(loft(P, 56, 30)); // for birds under ~130 px long
    md.bill = this.mesh(loft(B, 40, 36));
    md.T = {};
    for (const k of ['body', 'wingUp', 'wingDn', 'tail', 'bill', 'feet', 'black']) md.T[k] = this.tex(tx[k], k === 'body' || k === 'bill');
    md.tx = { iriBody: tx.iriBody, iriWing: tx.iriWing }; // pixel arrays are on the GPU now
    // wing
    const env = D3.wingEnvelope(S.wingOutlines(), S.wingTex.r1 + 1);
    // the leading edge is smooth skin + marginal coverts: use the analytic line where it exists
    if (S.LE) { const lim = 26.3 * ((S.wg && S.wg.ws / 1.035) || 1); env.LE = env.LE.map((v, i) => env.rs[i] <= lim ? S.LE(env.rs[i]) + 0.02 : v); }
    const rWr = S.wristR || 13, csz = (S.wg && S.wg.cs) || 1;
    const thick = r => (r < rWr ? 4.4 + (2.0 - 4.4) * r / rWr : Math.max(0.3, 2.0 - 1.7 * Math.pow((r - rWr) / (env.rTip - rWr), 0.8))) * csz;
    const camber = r => { const s = r / env.rTip; return 0.25 + 0.9 * Math.pow(1 - s, 0.8); };
    const wm = D3.wingMesh(env, { tex: S.wingTex, thick, camber, nr: 46, nc: 16 });
    md.wingGrid = wm; md.env = env;
    const uv2 = new Float32Array(wm.N * 4); uv2.set(wm.uv); uv2.set(wm.uv, wm.N * 2);
    md.wingPos = new Float32Array(wm.N * 6); md.wingNor = new Float32Array(wm.N * 6);
    md.wing = this.mesh({ pos: md.wingPos, nor: md.wingNor, uv: uv2, idx: wm.idx }, true);
    md.wingHalf = wm.idx.length / 2;
    // tail
    const tm = D3.tailMesh(36, 10); md.tailGrid = tm;
    md.tailPos = new Float32Array(tm.N * 6); md.tailNor = new Float32Array(tm.N * 6);
    md.tail = this.mesh({ pos: md.tailPos, nor: md.tailNor, uv: tm.uv, idx: tm.idx }, true);
    // feet: tarsus tube + webbed foot
    md.leg = this.mesh(D3.tubeMesh([[0, 0, 0], [0, -2.0, 0], [0, -4.0, 0]], [0.36, 0.3, 0.26], 8));
    md.foot = this.mesh(D3.footMesh(5.0 * (S.footSize || 1), 0.95));
    // drake curl (curled central uppertail coverts)
    if (sex === 'drake' && S.curl) {
      const pts = [], rad = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14, a = -0.2 + t * 3.5, rr = 0.66 * (1 - 0.35 * t);
        pts.push([-20.4 - Math.sin(a) * rr, 1.75 + (1 - Math.cos(a)) * rr, 0]); rad.push(0.3 * (1 - 0.5 * t));
      }
      md.curl = this.mesh(D3.tubeMesh(pts, rad, 8, 0.55));
    }
    this.models[key] = md;
    return md;
  };

  // ---------- pose ----------
  // phase in [0,1): 0 = top of stroke. Angles in degrees.
  D3.pose = function (mode, phase, o) {
    o = o || {};
    const TAU = Math.PI * 2, D = 0.56;
    const g = p => { p = ((p % 1) + 1) % 1; return p < D ? 0.5 * p / D : 0.5 + 0.5 * (p - D) / (1 - D); };
    const top = o.top == null ? 52 : o.top, bot = o.bot == null ? -38 : o.bot, mid = (top + bot) / 2, amp = (top - bot) / 2;
    const elevAt = p => mid + amp * Math.cos(TAU * g(p));
    const p = ((phase % 1) + 1) % 1;
    const sdn = p < D ? Math.sin(Math.PI * p / D) : 0, sup = p >= D ? Math.sin(Math.PI * (p - D) / (1 - D)) : 0;
    const flap = {
      elev: elevAt(p), sweep: 4 * sdn - 15 * sup, twist: -7 * sdn + 14 * sup,
      fold: 0.52 * Math.pow(sup, 0.9), hElev: (elevAt(p - 0.075) - elevAt(p)) * 0.6 - 4 * sup, hTwist: -6 * sdn + 8 * sup,
      camber: 1 + 0.35 * sdn, cup: 0,
    };
    const glide = { elev: -2, sweep: 3, twist: 2, fold: 0.04, hElev: -6, hTwist: 0, camber: 1.2, cup: 0.15 };
    const cupped = { elev: 9, sweep: 8, twist: 7, fold: 0.1, hElev: -33, hTwist: 9, camber: 2.1, cup: 0.85 };
    let w, body = { bob: 0, pitch: 0, roll: 0 }, tail = { spread: 0.2, pitch: -2 }, feet = 0, legAng = 30;
    const t = o.t || 0;
    if (mode === 'glide') { w = glide; body.bob = 0; tail = { spread: 0.35, pitch: 0 }; }
    else if (mode === 'cupped') {
      w = Object.assign({}, cupped);
      w.elev += 3 * Math.sin(t * 2.3); w.hElev += 4 * Math.sin(t * 1.7 + 1);
      body = { bob: 0, pitch: 17, roll: 5 * Math.sin(t * 1.9) };
      tail = { spread: 0.85, pitch: -12 }; feet = 1; legAng = -12;
    } else if (mode === 'land') {
      w = Object.assign({}, flap); w.sweep += 26; w.elev = 12 + (w.elev - 7) * 1.25; w.camber += 0.4;
      body = { bob: 0, pitch: 38 + 4 * Math.sin(TAU * p), roll: 0 };
      tail = { spread: 1, pitch: -28 }; feet = 1; legAng = -35;
    } else {
      w = flap;
      body = { bob: 0.55 * Math.sin(TAU * (p - 0.12)), pitch: 1.3 * Math.sin(TAU * (p - 0.3)), roll: 0 };
      tail = { spread: 0.22 + 0.1 * sdn, pitch: -1.5 - 1.5 * sdn };
    }
    // blend toward a target mode (o.blend in 0..1 mixes flap -> w)
    if (o.mix && o.mix.w > 0) {
      const b = o.mix.w, f = flap;
      w = Object.assign({}, w); for (const k in f) w[k] = f[k] * (1 - b) + w[k] * b;
    }
    return { wing: w, body, tail, feet, legAng, footAng: mode === 'land' ? -40 : -75 };
  };

  // blend two poses (t = 0 -> a, 1 -> b)
  D3.blendPose = function (a, b, t) {
    if (t <= 0) return a; if (t >= 1) return b;
    const L = (x, y) => x + (y - x) * t, o = {};
    o.wing = {}; for (const k in a.wing) o.wing[k] = L(a.wing[k], b.wing[k] == null ? a.wing[k] : b.wing[k]);
    o.body = { bob: L(a.body.bob, b.body.bob), pitch: L(a.body.pitch, b.body.pitch), roll: L(a.body.roll, b.body.roll) };
    o.tail = { spread: L(a.tail.spread, b.tail.spread), pitch: L(a.tail.pitch, b.tail.pitch) };
    o.feet = L(a.feet, b.feet); o.legAng = L(a.legAng, b.legAng); o.footAng = L(a.footAng, b.footAng);
    return o;
  };

  // ---------- CPU deformation ----------
  function rot(a, b, ang) { const c = Math.cos(ang), s = Math.sin(ang); return [a * c - b * s, a * s + b * c]; }
  Renderer.prototype.deformWing = function (md, w, side) {
    const S = md.S, g = md.wingGrid, N = g.N, P = md.wingPos, Nn = md.wingNor;
    const sh = S.shoulder, rW = S.wristR || 13.0 * 1.035, xW = 2.6 * ((S.wg && S.wg.cs) || 1);
    const el = w.elev * DEG, sw = w.sweep * DEG, tw = w.twist * DEG;
    const fold = w.fold, hEl = w.hElev * DEG, hTw = w.hTwist * DEG;
    const alpha = fold * 62 * DEG;            // hand swept back at the wrist
    const armK = 1 - 0.24 * fold;              // elbow flexion pulls the wrist in
    const camK = w.camber, cup = w.cup || 0, rT = g.rTip;
    for (let s = 0; s < 2; s++) {           // 0 = upper, 1 = lower
      for (let k = 0; k < N; k++) {
        const r0 = g.plan[k * 2], x0 = g.plan[k * 2 + 1];
        const yo = g.cam[k] * camK + (s ? -0.5 : 0.5) * g.thk[k];
        // local frame: cx forward, cy up, cr outward
        let cx = x0, cy = yo, cr = r0;
        // spanwise droop for cupped wings
        const sn = r0 / rT; cy -= cup * 2.6 * sn * sn;
        // hand joint
        const wh = r0 <= rW - 1.5 ? 0 : r0 >= rW + 2.5 ? 1 : (() => { const t = (r0 - rW + 1.5) / 4; return t * t * (3 - 2 * t); })();
        if (wh > 0) {
          let qx = cx - xW, qy = cy, qr = cr - rW;
          // twist about spanwise axis
          let t2 = rot(qx, qy, hTw * wh); qx = t2[0]; qy = t2[1];
          // fold: rotate in (r, x) plane, tip goes back
          t2 = rot(qr, qx, -alpha * wh); qr = t2[0]; qx = t2[1];
          // hand elevation
          t2 = rot(qr, qy, hEl * wh); qr = t2[0]; qy = t2[1];
          cx = xW + qx; cy = qy; cr = rW + qr;
        }
        // elbow flexion
        cr = cr <= rW ? cr * armK : cr - rW * (1 - armK);
        cx += -fold * 1.8 * Math.min(1, r0 / rW);
        // shoulder (attenuated close to the body so the root blends into the flank)
        const a = Math.min(1, r0 / 5.5), at = 0.35 + 0.65 * a * a * (3 - 2 * a);
        let t3 = rot(cx, cy, tw * at); cx = t3[0]; cy = t3[1];
        t3 = rot(cr, cx, sw * at); cr = t3[0]; cx = t3[1];
        t3 = rot(cr, cy, el * at); cr = t3[0]; cy = t3[1];
        const o = (s * N + k) * 3;
        P[o] = sh[0] + cx; P[o + 1] = sh[1] + cy; P[o + 2] = side * (sh[2] + cr);
      }
    }
    const nr = g.NR, nc = g.NC;
    const up = P.subarray(0, N * 3), dn = P.subarray(N * 3), nu = Nn.subarray(0, N * 3), nd = Nn.subarray(N * 3);
    D3.gridNormals(up, nr, nc, nu, -side);
    D3.gridNormals(dn, nr, nc, nd, side);
  };

  Renderer.prototype.deformTail = function (md, t) {
    const S = md.S, g = md.tailGrid, P = md.tailPos, Nn = md.tailNor;
    const half = (7 + 34 * t.spread) * DEG * (S.tailSpreadK || 1), pitch = t.pitch * DEG, L = md.tailLen, b = S.tailBase, bw = md.tailBaseW;
    const LT = Math.min(L, 10.2); // thickness falls off over the covert-length, so long tails stay thin past it
    for (let s = 0; s < 2; s++) for (let i = 0; i <= g.nA; i++) for (let j = 0; j <= g.nR; j++) {
      const k = i * (g.nR + 1) + j, u = i / g.nA, v = j / g.nR;
      const a = (u - 0.5) * 2 * half, rho = v * L;
      let x = -rho * Math.cos(a), z = (u - 0.5) * bw + rho * Math.sin(a);
      const edge = Math.cos((u - 0.5) * Math.PI);
      // lens-shaped section: thick along the central pair, thin at the outer feathers and the tips
      // sized so the tail is flush with the tail coverts where it emerges (no step), then tapers
      const vt = Math.min(1, rho / LT);
      const th = 2.05 * Math.pow(1 - vt, 0.9) * (0.15 + 0.85 * Math.pow(edge, 1.2)) + 0.26 * edge * (1 - 0.5 * Math.max(0, (rho - LT) / Math.max(0.01, L - LT)));
      // gentle centre ridge (stacked central rectrices), strongest out past the coverts
      const ridge = 0.32 * Math.pow(edge, 2) * Math.sin(Math.PI * Math.min(1, vt * 1.1));
      let y = 0.7 * (edge - 1) * Math.min(1, v * 2.0) - 0.015 * v * v * L + (s ? -0.5 * th : 0.5 * th + ridge);
      const r = rot(x, y, pitch); x = r[0]; y = r[1];
      const o = (s * g.N + k) * 3;
      P[o] = b[0] + x; P[o + 1] = b[1] + y; P[o + 2] = z;
    }
    D3.gridNormals(P.subarray(0, g.N * 3), g.nA, g.nR, Nn.subarray(0, g.N * 3), 1);
    D3.gridNormals(P.subarray(g.N * 3), g.nA, g.nR, Nn.subarray(g.N * 3), -1);
  };

  // ---------- frame ----------
  Renderer.prototype.begin = function (light) {
    const gl = this.gl, c = this.canvas;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.useProgram(this.prog);
    if (light) this.light = light;
    const L = this.light, u = this.u;
    gl.uniform3fv(u.uSunDir, L.sunDir); gl.uniform3fv(u.uSunCol, L.sunCol); gl.uniform3fv(u.uSky, L.sky);
    gl.uniform3fv(u.uGnd, L.gnd); gl.uniform3fv(u.uHaze, L.haze); gl.uniform1f(u.uExpo, L.expo);
    gl.uniform2f(u.uVP, c.width, c.height);
    gl.uniform1i(u.uAlb, 0); gl.uniform1i(u.uMat, 1);
  };

  const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // bird local -> world rotation. yaw: 0 = flying away (+Z), 90 = flying right (+X).
  D3.birdMatrix = function (yaw, pitch, roll) {
    const y = yaw * DEG, p = pitch * DEG, r = roll * DEG;
    let f = [Math.sin(y), 0, Math.cos(y)], up = [0, 1, 0], rt = [Math.cos(y), 0, -Math.sin(y)];
    const f2 = f.map((v, i) => v * Math.cos(p) + up[i] * Math.sin(p)), u2 = f.map((v, i) => -v * Math.sin(p) + up[i] * Math.cos(p));
    const r3 = rt.map((v, i) => v * Math.cos(r) - u2[i] * Math.sin(r)), u3 = rt.map((v, i) => v * Math.sin(r) + u2[i] * Math.cos(r));
    // column-major mat3: columns = images of local x (forward), y (up), z (right)
    return new Float32Array([f2[0], f2[1], f2[2], u3[0], u3[1], u3[2], r3[0], r3[1], r3[2]]);
  };
  // view basis for a ray direction f (world). rows R, U, F packed column-major for GLSL.
  D3.viewMatrix = function (f) {
    const l = Math.hypot(f[0], f[1], f[2]); f = [f[0] / l, f[1] / l, f[2] / l];
    let up = [0, 1, 0]; if (Math.abs(f[1]) > 0.995) up = [0, 0, -1];
    let R = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
    const rl = Math.hypot(R[0], R[1], R[2]); R = R.map(v => v / rl);
    const Uu = [f[1] * R[2] - f[2] * R[1], f[2] * R[0] - f[0] * R[2], f[0] * R[1] - f[1] * R[0]];
    return { m: new Float32Array([R[0], Uu[0], f[0], R[1], Uu[1], f[1], R[2], Uu[2], f[2]]), f };
  };
  function matMul4(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
  function rotZ4(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function rotY4(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); }
  function trans4(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); }

  /* draw one bird.
   * o: {cx, cy: device px; k: device px per cm; ray: [x,y,z] eye->bird (world);
   *     yaw, pitch, roll: degrees; mode, phase, t; haze: 0..1; dim (light falloff) }
   */
  Renderer.prototype.drawDuck = function (key, o) {
    const gl = this.gl, u = this.u, md = this.models[key]; if (!md) return;
    const S = md.S;
    const pose = o.pose || D3.pose(o.mode || 'flap', o.phase || 0, { t: o.t || 0, mix: o.mix });
    const Rb = D3.birdMatrix(o.yaw || 0, (o.pitch || 0) + pose.body.pitch, (o.roll || 0) + pose.body.roll);
    const vw = D3.viewMatrix(o.ray || [0, 0, 1]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(u.uR, false, Rb); gl.uniformMatrix3fv(u.uView, false, vw.m);
    gl.uniform2f(u.uCenter, o.cx, o.cy); gl.uniform1f(u.uK, o.k);
    gl.uniform3f(u.uV, -vw.f[0], -vw.f[1], -vw.f[2]);
    gl.uniform1f(u.uHazeK, o.haze || 0); gl.uniform1f(u.uDim, o.dim == null ? 1 : o.dim);
    gl.uniform3fv(u.uHaze, o.hazeCol || this.light.haze);
    gl.uniform3f(u.uOff, 0, pose.body.bob, 0);
    gl.uniform1f(u.uClipY, o.clipY == null ? -1e4 : o.clipY);
    // o.refl = {a, col:[r,g,b] 0..1, wob:[amp px, freq per px, phase]}: draw the bird's reflection instead
    const rf = o.refl;
    gl.uniform1f(u.uMir, rf ? 1 : 0); gl.uniform1f(u.uMirY, o.clipY == null ? 0 : o.clipY);
    gl.uniform3fv(u.uWob, rf && rf.wob ? rf.wob : [0, 0, 0]);
    gl.uniform1f(u.uRefl, rf ? rf.a : 0); gl.uniform3fv(u.uReflCol, rf && rf.col ? rf.col : [0, 0, 0]);
    const bump = 0.035;
    const draw = (mesh, T, opt) => {
      gl.uniformMatrix4fv(u.uPart, false, opt.part || I4);
      gl.uniform1f(u.uTrans, opt.trans || 0); gl.uniform1f(u.uTwo, opt.two ? 1 : 0);
      gl.uniform1f(u.uVC, opt.vc ? 1 : 0);
      gl.uniform1f(u.uBump, opt.bump == null ? bump : opt.bump); gl.uniform1f(u.uCut, opt.cut || 0.5); gl.uniform1f(u.uAO, opt.ao || 0);
      const ia = opt.iri || md.tx.iriBody; gl.uniform3fv(u.uIriA, ia[0]); gl.uniform3fv(u.uIriB, ia[1]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.alb);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.mat);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, opt.count || mesh.n, gl.UNSIGNED_SHORT, (opt.first || 0) * 2);
    };
    gl.uniform3fv(u.uShoulder, md.S.shoulder); gl.uniform2f(u.uWingR, md.S.wingTex.r0, md.S.wingTex.r1 - md.S.wingTex.r0);
    if (md.model) { // .glb decoy: same passes as a sculpted decoy, vertex paint, no relief
      if (rf) { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.colorMask(false, false, false, false); draw(md.body, md.T.body, { bump: 0, vc: true }); gl.colorMask(true, true, true, true); }
      draw(md.body, md.T.body, { bump: 0, vc: true });
      if (rf) { gl.disable(gl.BLEND); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); }
      gl.bindVertexArray(null); return;
    }
    if (md.sculpt) {
      const mesh = rf || o.k * 60 < (o.lodPx || 130) ? md.bodyLo : md.body;
      if (rf) { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.colorMask(false, false, false, false); draw(mesh, md.T.body, { bump: 0 }); gl.colorMask(true, true, true, true); }
      draw(mesh, md.T.body, { bump: rf ? 0 : S.bump });
      if (rf) { gl.disable(gl.BLEND); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); }
      gl.bindVertexArray(null); return;
    }
    if (rf) {
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const lo = md.bodyLo || md.body;
      gl.colorMask(false, false, false, false); draw(lo, md.T.body, { ao: 1 }); draw(md.bill, md.T.bill, { bump: 0 });
      gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL);
      draw(lo, md.T.body, { ao: 1, bump: 0 }); draw(md.bill, md.T.bill, { bump: 0 });
      gl.disable(gl.BLEND); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(null); return;
    }
    draw(o.k * 60 < (o.lodPx || 130) ? md.bodyLo : md.body, md.T.body, { ao: 1 });
    draw(md.bill, md.T.bill, { bump: 0 });
    if (md.curl) draw(md.curl, md.T.black, { bump: 0, two: true });
    if (!o.noTail && !S.noTail) { this.deformTail(md, pose.tail); this.update(md.tail, md.tailPos, md.tailNor); draw(md.tail, md.T.tail, { trans: 1, two: true }); }
    if (pose.feet > 0.05) {
      for (const side of [-1, 1]) {
        const hp = md.S.hip || [-5.0, -3.0, 2.6], hip = trans4(hp[0], hp[1], side * hp[2]);
        const legM = matMul4(hip, rotZ4(-(pose.legAng) * DEG));
        draw(md.leg, md.T.feet, { part: legM, two: true, bump: 0 });
        const footM = matMul4(legM, matMul4(trans4(0, -3.9, 0), matMul4(rotZ4((pose.footAng == null ? -100 : pose.footAng) * DEG), rotY4(side * 0.08))));
        draw(md.foot, md.T.feet, { part: footM, two: true, bump: 0 });
      }
    }
    if (!o.noWings) for (const side of [1, -1]) {
      this.deformWing(md, pose.wing, side); this.update(md.wing, md.wingPos, md.wingNor);
      draw(md.wing, md.T.wingUp, { trans: 1, iri: md.tx.iriWing, count: md.wingHalf, first: 0, ao: 2 });
      draw(md.wing, md.T.wingDn, { trans: 1, iri: md.tx.iriWing, count: md.wingHalf, first: md.wingHalf, ao: 2 });
    }
    gl.bindVertexArray(null);
  };

  // ---------- lighting presets ----------
  // sunAz: degrees, 0 = sun straight ahead of the shooter (birds backlit), 180 = sun at your back
  D3.lightPreset = function (name, sunAz) {
    const az = (sunAz == null ? 150 : sunAz) * DEG;
    const P = {
      shooting: { el: -4, sun: [0, 0, 0], sky: [0.034, 0.04, 0.068], gnd: [0.012, 0.013, 0.02], haze: [0.10, 0.10, 0.15], expo: 1.0 },
      sunrise: { el: 2.5, sun: [1.6, 0.78, 0.38], sky: [0.16, 0.17, 0.27], gnd: [0.07, 0.06, 0.07], haze: [0.55, 0.42, 0.36], expo: 1.0 },
      morning: { el: 16, sun: [2.5, 2.05, 1.55], sky: [0.34, 0.42, 0.62], gnd: [0.16, 0.165, 0.19], haze: [0.62, 0.66, 0.74], expo: 1.0 },
      midday: { el: 38, sun: [2.9, 2.8, 2.6], sky: [0.42, 0.52, 0.74], gnd: [0.16, 0.165, 0.19], haze: [0.62, 0.7, 0.84], expo: 0.95 },
      overcast: { el: 50, sun: [0.42, 0.43, 0.46], sky: [0.62, 0.64, 0.68], gnd: [0.26, 0.265, 0.27], haze: [0.62, 0.63, 0.66], expo: 1.05 },
    }[name] || null;
    const p = P || {};
    const el = p.el * DEG;
    return {
      name, sunAz: sunAz, el: p.el,
      sunDir: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
      sunCol: p.sun, sky: p.sky, gnd: p.gnd, haze: p.haze, expo: p.expo,
    };
  };

  // continuous daylight: sun elevation in degrees (-6 .. 40), clear or overcast, sun azimuth.
  // Interpolates between the presets so a hunt can brighten minute by minute.
  const KEYS = [['shooting', -4], ['sunrise', 2.5], ['morning', 16], ['midday', 38]];
  D3.lightAt = function (el, overcast, sunAz) {
    const P = n => D3.lightPreset(n, sunAz);
    let a = KEYS[0], b = KEYS[0];
    for (let i = 0; i < KEYS.length - 1; i++) if (el >= KEYS[i][1]) { a = KEYS[i]; b = KEYS[i + 1]; }
    if (el >= KEYS[KEYS.length - 1][1]) { a = b = KEYS[KEYS.length - 1]; }
    const t = a === b ? 0 : Math.max(0, Math.min(1, (el - a[1]) / (b[1] - a[1])));
    const A = P(a[0]), B = P(b[0]), L = (x, y) => x.map((v, i) => v + (y[i] - v) * t);
    const out = { name: 'custom', el, sunAz, sunCol: L(A.sunCol, B.sunCol), sky: L(A.sky, B.sky), gnd: L(A.gnd, B.gnd), haze: L(A.haze, B.haze), expo: A.expo + (B.expo - A.expo) * t };
    if (el < -4) { const k = Math.max(0.25, 1 - (-4 - el) * 0.2); out.sky = out.sky.map(v => v * k); out.gnd = out.gnd.map(v => v * k); }
    if (overcast) {
      const O = P('overcast'), k = Math.max(0.12, Math.min(1, (el + 5) / 25));
      out.sunCol = O.sunCol.map(v => v * k); out.sky = O.sky.map(v => v * k); out.gnd = O.gnd.map(v => v * k); out.haze = O.haze.map(v => v * Math.max(0.2, k)); out.expo = O.expo;
    }
    const e = Math.max(el, overcast ? 50 : el) * DEG, az = (sunAz == null ? 150 : sunAz) * DEG;
    const ee = (overcast ? 60 : el) * DEG;
    out.sunDir = [Math.sin(az) * Math.cos(ee), Math.sin(ee), Math.cos(az) * Math.cos(ee)];
    return out;
  };

  D3.Renderer = Renderer;
})(window);
