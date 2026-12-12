/* World3D: the marsh around the kayak blind, in real 3D (three.js).
 *
 * Replaces the painted 2D backdrop. The game still owns everything else (flocks, rules, ID, HUD),
 * and the ducks are still drawn by the D3 engine on their own canvas. Layers, back to front:
 *   #scene  - this module: sky, clouds, far hills, treeline, marsh, water, distant reeds
 *   #under  - the game's 2D water effects (decoy shadows, splash rings, wakes)
 *   #birds  - D3 ducks and decoys
 *   #fg3    - this module: the kayak and the cover right around you (so it hides birds behind it)
 *   #fg     - the game's 2D effects (muzzle flash, yardage, retrieve ring)
 *
 * World units are yards, the same as the game. The game's coordinates are X right, Y up (water = 0),
 * Z straight ahead from the blind. three.js looks down -z, so game Z maps to three -z.
 */
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const c3 = (a) => new THREE.Color(a[0] / 255, a[1] / 255, a[2] / 255);
const v3 = (a) => new THREE.Vector3(a[0] / 255, a[1] / 255, a[2] / 255);

// ---------------------------------------------------------------------
//  Palettes: the same three skies as the painted scene
// ---------------------------------------------------------------------
const PAL = {
  dawn: { zen: [40, 60, 104], mid: [150, 128, 150], hz: [246, 198, 140], glow: [255, 220, 168], sun: { az: 0.36, el: 0.02 },
    cloudLit: [255, 190, 150], cloudDark: [96, 94, 124], cover: 0.40,
    treeFar: [92, 96, 118], treeNear: [38, 42, 50], mist: [214, 176, 160], marsh: [152, 118, 84], deep: [24, 32, 46], glitter: [255, 226, 170],
    hillFar: [150, 128, 146], grass: [188, 140, 90], grassLit: [236, 180, 122], grassDark: [104, 72, 52], expo: 0.95, sunCol: [255, 196, 140], amb: 0.85 },
  clear: { zen: [48, 104, 168], mid: [118, 166, 210], hz: [214, 230, 238], glow: [255, 252, 238], sun: { az: -1.25, el: 0.65 },
    cloudLit: [255, 255, 255], cloudDark: [176, 190, 206], cover: 0.4,
    treeFar: [104, 126, 124], treeNear: [42, 60, 46], mist: [200, 216, 220], marsh: [178, 158, 104], deep: [28, 50, 64], glitter: [255, 252, 238],
    hillFar: [128, 146, 156], grass: [200, 162, 92], grassLit: [232, 200, 128], grassDark: [122, 94, 56], expo: 1.0, sunCol: [255, 246, 228], amb: 1.0 },
  overcast: { zen: [96, 104, 110], mid: [138, 146, 150], hz: [188, 193, 192], glow: null, sun: { az: 0.2, el: 0.5 },
    cloudLit: [186, 191, 192], cloudDark: [104, 112, 118], cover: 0.97,
    treeFar: [114, 124, 122], treeNear: [56, 66, 62], mist: [176, 182, 180], marsh: [140, 130, 102], deep: [42, 52, 56], glitter: null,
    hillFar: [140, 136, 146], grass: [192, 146, 82], grassLit: [218, 174, 104], grassDark: [122, 88, 52], expo: 1.0, sunCol: [170, 174, 178], amb: 1.25 },
};

// Same sky formula as the painted scene (elevation/azimuth in radians, game frame), shared by the
// sky dome, the water reflections and the haze the game puts on distant birds.
const SKY_GLSL = `
uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHz; uniform vec3 uGlow; uniform float uHasGlow; uniform vec2 uSun;
float s01(float t){ t = clamp(t, 0.0, 1.0); return t*t*(3.0-2.0*t); }
vec3 skyCol(vec3 d){
  // d is a three.js direction: game azimuth = atan(x, -z)
  float el = asin(clamp(d.y, -1.0, 1.0));
  float az = atan(d.x, -d.z);
  float t = clamp(el / 0.6, 0.0, 1.0);
  vec3 c = t < 0.3 ? mix(uHz, uMid, s01(t / 0.3)) : mix(uMid, uZen, s01((t - 0.3) / 0.7));
  if (uHasGlow > 0.5) {
    float dist = length(vec2((az - uSun.x) * 0.85, el - uSun.y));
    float g = 0.6 * exp(-dist / 0.2) + 0.4 * exp(-dist / 0.05) + 0.12 * exp(-dist / 0.7);
    c = mix(c, uGlow, clamp(g, 0.0, 1.0));
  }
  return c;
}`;
function skyColJS(p, dir) { // dir: THREE.Vector3 (normalised); returns [r,g,b] 0..1 (display)
  const el = Math.asin(clamp(dir.y, -1, 1)), az = Math.atan2(dir.x, -dir.z);
  const s01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const t = clamp(el / 0.6, 0, 1);
  let c = t < 0.3 ? mix(p.hz, p.mid, s01(t / 0.3)) : mix(p.mid, p.zen, s01((t - 0.3) / 0.7));
  if (p.glow) {
    const dist = Math.hypot((az - p.sun.az) * 0.85, el - p.sun.el);
    const g = 0.6 * Math.exp(-dist / 0.2) + 0.4 * Math.exp(-dist / 0.05) + 0.12 * Math.exp(-dist / 0.7);
    c = mix(c, p.glow, clamp(g, 0, 1));
  }
  return c.map((v) => v / 255);
}

// ---------------------------------------------------------------------
//  Textures painted once in canvases
// ---------------------------------------------------------------------
function canvasTex(w, h, paint, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
// woodland camo for the kayak deck, with the bungee X's and pad eyes, laid out bow (top) to cockpit (bottom)
function kayakTex() {
  const R = rng(4242);
  return canvasTex(256, 1024, (g, w, h) => {
    const camo = ['#585c3c', '#42462c', '#706446', '#2a2c1e'];
    g.fillStyle = camo[0]; g.fillRect(0, 0, w, h);
    for (let k = 1; k < 4; k++) for (let i = 0; i < 70; i++) {
      g.fillStyle = camo[k]; g.beginPath();
      const x = R() * w, y = R() * h, rx = 10 + R() * 34, ry = 14 + R() * 60;
      g.ellipse(x, y, rx, ry, R() * 3, 0, 7); g.fill();
    }
    // bungees: two criss-cross panels
    const panel = (y0, y1) => {
      const a = [w * 0.26, y0], b = [w * 0.74, y0], c = [w * 0.26, y1], d = [w * 0.74, y1];
      g.lineCap = 'round';
      const cord = (dx, dy) => { g.beginPath(); g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(d[0] + dx, d[1] + dy); g.moveTo(b[0] + dx, b[1] + dy); g.lineTo(c[0] + dx, c[1] + dy); g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(b[0] + dx, b[1] + dy); g.moveTo(c[0] + dx, c[1] + dy); g.lineTo(d[0] + dx, d[1] + dy); g.stroke(); };
      g.strokeStyle = 'rgba(10,12,6,0.35)'; g.lineWidth = 7; cord(3, 5);
      g.strokeStyle = '#161614'; g.lineWidth = 5; cord(0, 0);
      g.strokeStyle = 'rgba(255,250,235,0.18)'; g.lineWidth = 1.5; cord(-1, -1);
      for (const q of [a, b, c, d]) { g.fillStyle = '#222220'; g.beginPath(); g.ellipse(q[0], q[1], 10, 7, 0, 0, 7); g.fill(); }
    };
    panel(h * 0.3, h * 0.52); panel(h * 0.62, h * 0.9);
    // carry toggle at the bow
    g.strokeStyle = '#121210'; g.lineWidth = 5; g.beginPath(); g.ellipse(w / 2, 26, 14, 9, 0, 0, 7); g.stroke();
  });
}

// marsh grass and cattails seen from across the water: many thin blades and seed heads
function grassTex(seed, p) {
  const R = rng(seed);
  const cols = [p.grass, p.grassLit, p.grassDark, p.marsh].map((c) => `rgb(${c[0]},${c[1]},${c[2]})`);
  return canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = cols[2]; g.fillRect(0, h - 22, w, 22); // dense base
    for (let i = 0; i < 2600; i++) {
      const x = R() * w, bh = h * (0.25 + R() * 0.7), lean = (R() - 0.5) * 14;
      g.strokeStyle = cols[(R() * cols.length) | 0]; g.globalAlpha = 0.7 + R() * 0.3; g.lineWidth = 0.8 + R() * 1.4;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + lean * 0.3, h - bh * 0.6, x + lean, h - bh); g.stroke();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 160; i++) { // cattail heads
      const x = R() * w, y = h * (0.05 + R() * 0.3);
      g.strokeStyle = cols[0]; g.lineWidth = 1; g.beginPath(); g.moveTo(x, h); g.lineTo(x, y); g.stroke();
      g.fillStyle = '#4a3020'; g.fillRect(x - 1.6, y + 3, 3.2, 9);
    }
  }, true);
}

// ---------------------------------------------------------------------
//  Reeds and cattails: instanced blades that sway in the wind
// ---------------------------------------------------------------------
const sway = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uStr: { value: 0.6 } };
function swayMat(opts) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ side: THREE.DoubleSide }, opts));
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, sway);
    sh.vertexShader = 'uniform float uTime; uniform vec2 uWind; uniform float uStr;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      #else
      vec2 ip = vec2(0.0);
      #endif
      float k = transformed.y * transformed.y;
      float ph = uTime * 1.5 + ip.x * 0.31 + ip.y * 0.23;
      float s = (sin(ph) * 0.55 + sin(ph * 2.3 + 1.0) * 0.25 + 0.4) * uStr * 0.16 * k;
      transformed.x += uWind.x * s; transformed.z += uWind.y * s;`);
  };
  return m;
}
function bladeGeo() {
  const g = new THREE.PlaneGeometry(0.035, 1, 1, 5); g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - y * 0.85)); p.setZ(i, y * y * 0.14); }
  g.computeVertexNormals(); return g;
}
function cattailGeo() {
  const parts = [];
  const add = (geo, col) => {
    geo = geo.toNonIndexed(); const c = new THREE.Color(col), a = [];
    for (let i = 0; i < geo.attributes.position.count; i++) a.push(c.r, c.g, c.b);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(a, 3)); parts.push(geo);
  };
  const stalk = new THREE.CylinderGeometry(0.006, 0.009, 1, 4, 4); stalk.translate(0, 0.5, 0); add(stalk, '#b39a6a');
  const head = new THREE.CylinderGeometry(0.022, 0.024, 0.14, 7); head.translate(0, 0.84, 0); add(head, '#5a3a22');
  const tip = new THREE.CylinderGeometry(0.002, 0.004, 0.09, 3); tip.translate(0, 0.96, 0); add(tip, '#b39a6a');
  // merge by hand (keeps this file free of extra imports)
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0; for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
// ---------------------------------------------------------------------
//  Marsh plants: smartweed, bulrush and millet, built from simple parts with vertex colours.
//  Heights are normalised to 1 (the instance scale sets the real height) so they sway like the reeds.
// ---------------------------------------------------------------------
function colored(geo, col) {
  geo = geo.index ? geo.toNonIndexed() : geo; const c = new THREE.Color(col), a = [];
  for (let i = 0; i < geo.attributes.position.count; i++) a.push(c.r, c.g, c.b);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(a, 3));
  if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.deleteAttribute('uv'); return geo;
}
function mergeParts(parts) {
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0; for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
function leafGeo(len, wid) { // lance-shaped leaf lying along +x from the stem
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(len * 0.4, wid, len, 0); sh.quadraticCurveTo(len * 0.4, -wid, 0, 0);
  return new THREE.ShapeGeometry(sh, 3);
}
// smartweed: jointed reddish stems that branch, lance leaves (browning by duck season), dense seed spikes
function smartweedGeo(seed) {
  const R = rng(seed), parts = [];
  const stems = ['#6b3a28', '#5e3624', '#74432c'], leaves = ['#6a6633', '#776738', '#856a3a', '#5a5e30', '#8c7846', '#66572f'], spikes = ['#7a4440', '#5e2e2c', '#8a5048', '#4e2a22'];
  for (let s = 0; s < 8; s++) {
    const lean = (R() - 0.5) * 0.9, rot = R() * Math.PI * 2, h = 0.6 + R() * 0.4;
    const stem = new THREE.CylinderGeometry(0.008, 0.013, h, 4, 3); stem.translate(0, h / 2, 0);
    stem.rotateZ(lean); stem.rotateY(rot); parts.push(colored(stem, stems[(R() * 3) | 0]));
    const top = new THREE.Vector3(0, h, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), lean).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot);
    for (let k = 0; k < 6; k++) { // leaves along the stem, drooping out
      const t = 0.2 + k * 0.14, L = leafGeo(0.2 + R() * 0.12, 0.045);
      L.rotateZ(-0.3 - R() * 0.6); L.rotateY(R() * Math.PI * 2);
      L.translate(top.x * t, top.y * t, top.z * t); parts.push(colored(L, leaves[(R() * leaves.length) | 0]));
    }
    for (let k = 0; k < 3; k++) { // seed spikes nodding at the tip
      const sp = new THREE.CylinderGeometry(0.012, 0.018, 0.13, 5); sp.translate(0, 0.065, 0);
      sp.rotateZ((R() - 0.5) * 1.2); sp.rotateX((R() - 0.5) * 0.8);
      sp.translate(top.x + (R() - 0.5) * 0.04, top.y, top.z + (R() - 0.5) * 0.04); parts.push(colored(sp, spikes[(R() * spikes.length) | 0]));
    }
  }
  return mergeParts(parts);
}
// hardstem bulrush: straight dark round stems with a little brown tuft near the top
function bulrushGeo(seed) {
  const R = rng(seed), parts = [];
  for (let s = 0; s < 9; s++) {
    const h = 0.75 + R() * 0.25, a = R() * 6.28, r = R() * 0.08;
    const st = new THREE.CylinderGeometry(0.004, 0.007, h, 4, 3); st.translate(0, h / 2, 0); st.rotateZ((R() - 0.5) * 0.15); st.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
    parts.push(colored(st, R() < 0.5 ? '#4d5333' : '#5b5a36'));
    const tf = new THREE.SphereGeometry(0.02, 5, 4); tf.scale(1, 1.6, 1); tf.translate(Math.cos(a) * r, h * 0.88, Math.sin(a) * r);
    parts.push(colored(tf, '#6e4a2c'));
  }
  return mergeParts(parts);
}
// wild millet: arching tan blades with heavy drooping seed heads
function milletGeo(seed) {
  const R = rng(seed), parts = [];
  for (let s = 0; s < 7; s++) {
    const a = R() * 6.28, h = 0.7 + R() * 0.3, lean = 0.15 + R() * 0.3;
    const st = new THREE.CylinderGeometry(0.004, 0.007, h, 4, 3); st.translate(0, h / 2, 0); st.rotateZ(lean); st.rotateY(a);
    parts.push(colored(st, '#a88d55'));
    const top = new THREE.Vector3(0, h, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), lean).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    const hd = new THREE.CylinderGeometry(0.012, 0.025, 0.16, 5); hd.translate(0, -0.08, 0); hd.rotateZ(lean + 0.9); hd.rotateY(a); hd.translate(top.x, top.y, top.z);
    parts.push(colored(hd, R() < 0.5 ? '#7a5a2e' : '#8e6c38'));
    const L = leafGeo(0.3, 0.02); L.rotateZ(0.5 + R() * 0.5); L.rotateY(R() * 6.28); L.translate(top.x * 0.4, top.y * 0.4, top.z * 0.4);
    parts.push(colored(L, '#9a8450'));
  }
  return mergeParts(parts);
}
// place one kind of plant at spots [x, z, height] (three coordinates)
function plantField(geo, spots, R, tintRange = 0.25) {
  const mesh = new THREE.InstancedMesh(geo, swayMat({ vertexColors: true, emissive: new THREE.Color(0.06, 0.05, 0.035) }), Math.max(1, spots.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, z, h], i) => {
    v.set(x, -0.05, z); q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.15, R() * 6.28, (R() - 0.5) * 0.15));
    const w = h * (1.1 + R() * 0.7); s.set(w, h, w); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
    const k = 1 - tintRange / 2 + R() * tintRange; mesh.setColorAt(i, c.setRGB(k, k * (0.95 + R() * 0.08), k * 0.95));
  });
  mesh.count = spots.length; mesh.frustumCulled = false;
  return mesh;
}

function reedField(spots, p, R, near) {
  // spots: [x, z, height] in three coordinates
  const blades = new THREE.InstancedMesh(bladeGeo(), swayMat({ color: '#ffffff', emissive: c3(p.grassDark).multiplyScalar(0.35) }), spots.length * 3);
  const tails = new THREE.InstancedMesh(cattailGeo(), swayMat({ vertexColors: true, emissive: c3(p.grassDark).multiplyScalar(0.25) }), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const cols = [p.grass, p.grassLit, p.grassDark, p.marsh, p.grass].map(c3);
  let bi = 0, ti = 0;
  for (const [x, z, h] of spots) {
    for (let k = 0; k < 3; k++) {
      v.set(x + (R() - 0.5) * 0.5, 0, z + (R() - 0.5) * 0.5);
      e.set((R() - 0.5) * 0.25, R() * 6.28, (R() - 0.5) * 0.25); q.setFromEuler(e);
      s.set(near ? 0.45 + R() * 0.4 : 0.9 + R() * 0.9, h * (0.7 + R() * 0.45), 1);
      m4.compose(v, q, s); blades.setMatrixAt(bi, m4);
      blades.setColorAt(bi, cols[(R() * cols.length) | 0].clone().multiplyScalar(0.85 + R() * 0.3)); bi++;
    }
    if (R() < 0.45) {
      v.set(x, 0, z); e.set((R() - 0.5) * 0.1, 0, (R() - 0.5) * 0.1); q.setFromEuler(e);
      s.set(1, h * (0.95 + R() * 0.25), 1); m4.compose(v, q, s); tails.setMatrixAt(ti++, m4);
    }
  }
  blades.count = bi; tails.count = ti;
  blades.frustumCulled = tails.frustumCulled = false;
  return [blades, tails];
}

// ---------------------------------------------------------------------
//  The world
// ---------------------------------------------------------------------
const W3 = {
  ready: false,
  yaw: 0, pitch: -0.04, // radians; yaw 0 = straight out over the decoys
  limits: { yaw: 100 * DEG, pitchMin: -10 * DEG, pitchMax: 62 * DEG },
  eye: 1.3,
  fov: 55,
  quality: 'high',
};

let bgR, fgR, scene, fgScene, camera, sky, skyMat, waterMat, groups = {}, P = PAL.dawn, skyName = 'dawn';
let Wpx = 390, Hpx = 844, DPRv = 1;

W3.init = function (bgCanvas, fgCanvas, opts = {}) {
  W3.quality = opts.quality || 'high';
  bgR = new THREE.WebGLRenderer({ canvas: bgCanvas, antialias: true, powerPreference: 'high-performance' });
  fgR = new THREE.WebGLRenderer({ canvas: fgCanvas, antialias: true, alpha: true, premultipliedAlpha: true });
  for (const r of [bgR, fgR]) { r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.SRGBColorSpace; }
  fgR.setClearColor(0x000000, 0);
  scene = new THREE.Scene(); fgScene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(W3.fov, 1, 0.05, 4000);
  camera.rotation.order = 'YXZ';
  W3.camera = camera;
  W3.ready = true;
};

// build (or rebuild) everything for a sky. seed varies the shoreline, islands and cover.
W3.build = function (name, seed = 7) {
  skyName = PAL[name] ? name : 'dawn'; P = PAL[skyName];
  for (const k in groups) { disposeGroup(groups[k]); }
  groups = { bg: new THREE.Group(), fg: new THREE.Group() };
  scene.clear(); fgScene.clear();
  scene.add(groups.bg); fgScene.add(groups.fg);
  const R = rng(seed);
  const low = W3.quality === 'low';

  // sun direction (three frame) from the palette's azimuth / elevation
  const sunDir = new THREE.Vector3(Math.sin(P.sun.az) * Math.cos(P.sun.el), Math.sin(Math.max(P.sun.el, 0.05)), -Math.cos(P.sun.az) * Math.cos(P.sun.el)).normalize();
  const skyU = { uZen: { value: v3(P.zen) }, uMid: { value: v3(P.mid) }, uHz: { value: v3(P.hz) }, uGlow: { value: v3(P.glow || [0, 0, 0]) }, uHasGlow: { value: P.glow ? 1 : 0 }, uSun: { value: new THREE.Vector2(P.sun.az, P.sun.el) } };

  // fog: mist colour, thicker on overcast
  const mist = c3(P.mist);
  scene.fog = new THREE.Fog(mist, skyName === 'overcast' ? 120 : 180, skyName === 'overcast' ? 700 : 1100);

  // lights
  const hemi = new THREE.HemisphereLight(c3(P.mid).lerp(new THREE.Color(1, 1, 1), 0.3), c3(P.marsh), 1.6 * P.amb);
  const sun = new THREE.DirectionalLight(c3(P.sunCol), skyName === 'overcast' ? 0.6 : 2.0);
  sun.position.copy(sunDir).multiplyScalar(100);
  groups.bg.add(hemi, sun);
  groups.fg.add(hemi.clone(), sun.clone());
  
  // sky dome, with a cloud deck painted in the shader (fbm noise on a flat layer overhead)
  skyMat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, skyU, {
      uCover: { value: P.cover }, uLit: { value: v3(P.cloudLit) }, uDark: { value: v3(P.cloudDark) }, uSunDir: { value: sunDir },
      uTime: { value: 0 }, uSeed: { value: R() * 100 },
    }),
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vD; ${SKY_GLSL}
      uniform float uCover; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 uSunDir; uniform float uTime; uniform float uSeed;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ s += a * nz(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        vec3 c = skyCol(vec3(d.x, max(d.y, 0.0), d.z));
        if (d.y > 0.0) {
          // project onto a flat cloud layer; clouds bunch up and flatten toward the horizon like a real deck
          vec2 uv = d.xz / (d.y + 0.06) * 0.55 + vec2(uSeed, uTime * 0.004);
          vec2 warp = vec2(fbm(uv * 0.6 + 3.1), fbm(uv * 0.6 + 7.4)) - 0.5;
          float n = fbm(uv + warp * 1.2);
          float dens = smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.25, n) * smoothstep(0.0, 0.09, d.y);
          // self shading: sample toward the sun; thick parts go dark underneath, edges catch the light
          vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * 0.18;
          float n2 = fbm(uv + toSun + warp * 1.2);
          float shade = clamp(0.55 + (n - n2) * 3.0, 0.0, 1.0);
          float sunNear = pow(max(dot(d, uSunDir), 0.0), 6.0);
          vec3 cc = mix(uDark, uLit, clamp(shade * 0.8 + sunNear * 0.6 - dens * 0.25, 0.0, 1.0));
          cc = mix(cc, c, smoothstep(0.25, 0.0, d.y) * 0.45); // haze the far clouds into the sky
          c = mix(c, cc, clamp(dens * 1.05, 0.0, 0.97));
        }
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
      #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  groups.bg.add(sky);

  // far hills: a low ridge all the way round, softened by fog
  {
    const segs = 160, g = new THREE.BufferGeometry(), pos = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2, r = 1500;
      const h = 9 + 7 * Math.sin(a * 3 + 1) * Math.sin(a * 7 + 2) + 4 * Math.sin(a * 13); // a low prairie rise, no trees
      pos.push(Math.sin(a) * r, -2, -Math.cos(a) * r, Math.sin(a) * r, Math.max(3, h), -Math.cos(a) * r);
      if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c3(P.hillFar), side: THREE.DoubleSide, fog: false, transparent: true, opacity: 0.4 })));
  }

  // shoreline: open water ahead, the far bank at 150-260 yd, reeds close in behind and beside the blind
  const shore = (az) => { // distance to the bank in yards for a game azimuth (0 = ahead)
    const a = Math.abs(az);
    const ahead = 190 + 50 * Math.sin(az * 3 + 0.7) + 25 * Math.sin(az * 7);
    const side = 75 + 25 * Math.sin(az * 5 + 2);
    return a < 1.2 ? lerp(ahead, side, Math.pow(a / 1.2, 2)) : lerp(side, 14, clamp((a - 1.2) / 1.2, 0, 1));
  };
  W3.shore = shore;

  // marsh flats beyond the bank, rising slightly to the treeline
  {
    const cols = [], cA = c3(P.marsh), cB = c3(P.grass), cC = c3(P.grassDark);
    const segA = 180, segR = 18, pos = [], idx = [];
    for (let j = 0; j <= segR; j++) for (let i = 0; i <= segA; i++) {
      const az = (i / segA - 0.5) * Math.PI * 2, t = j / segR;
      const r0 = shore(az) - 4, r = lerp(r0, 1200, Math.pow(t, 1.6));
      const y = 0.15 + t * t * 6 + Math.sin(az * 9 + j) * 0.4 * t;
      pos.push(Math.sin(az) * r, y, -Math.cos(az) * r);
      const n = R(); const c = cA.clone().lerp(n > 0.5 ? cB : cC, R() * 0.55); cols.push(c.r, c.g, c.b);
      if (j < segR && i < segA) { const k = j * (segA + 1) + i; idx.push(k, k + 1, k + segA + 1, k + 1, k + segA + 2, k + segA + 1); }
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); gg.setIndex(idx); gg.computeVertexNormals();
    groups.bg.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  // the far marsh: no trees, just more marsh fading into the haze (distant cattail and bulrush bands)
  for (const [r, h, seed, haze, rep] of [[900, 9, 41, 0.55, 40], [560, 6, 42, 0.3, 30]]) {
    const tex = grassTex(seed, P); tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(rep, 1);
    const g = new THREE.CylinderGeometry(r, r, h, 160, 1, true); g.translate(0, h / 2 - 0.5, 0);
    const m = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.8, 0.8, 0.8).lerp(c3(P.mist), haze), side: THREE.BackSide, alphaTest: 0.5, fog: false });
    groups.bg.add(new THREE.Mesh(g, m));
  }

  // the marsh edge: thick bands of cattail and grass along the bank, so the shore reads as a wall of marsh
  for (const [off, h, seed, tone] of [[18, 4.2, 31, 0.8], [6, 3.0, 32, 1.0], [-2, 2.2, 33, 1.12]]) {
    const segs = 360, pos = [], uv = [], idx = [];
    let len = 0, prev = null;
    for (let i = 0; i <= segs; i++) {
      const az = (i / segs - 0.5) * Math.PI * 2, r = shore(az) + off;
      const x = Math.sin(az) * r, z = -Math.cos(az) * r;
      if (prev) len += Math.hypot(x - prev[0], z - prev[1]); prev = [x, z];
      const u = len / (h * 5);
      pos.push(x, -0.3, z, x, h, z); uv.push(u, 0, u, 1);
      if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const tex = grassTex(seed, P); tex.wrapS = THREE.RepeatWrapping;
    const m = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(tone, tone, tone), side: THREE.DoubleSide, transparent: true, alphaTest: 0.4 });
    groups.bg.add(new THREE.Mesh(g, m));
  }

  // a few dead snags standing in the water off to the sides
  {
    const mat = new THREE.MeshLambertMaterial({ color: c3(P.treeNear).multiplyScalar(1.2) });
    for (const [x, z, h] of [[-62, 95, 5], [-66, 99, 3.5], [74, 120, 6], [96, 70, 4], [-95, 150, 7]]) {
      const trunk = new THREE.CylinderGeometry(0.08, 0.22, h, 6); trunk.translate(0, h / 2, 0);
      const t = new THREE.Mesh(trunk, mat); t.position.set(x, 0, -z); t.rotation.z = (R() - 0.5) * 0.2; groups.bg.add(t);
      for (let k = 0; k < 3; k++) { const br = new THREE.CylinderGeometry(0.03, 0.07, h * 0.35, 4); br.translate(0, h * 0.17, 0); const b = new THREE.Mesh(br, mat); b.position.set(x, h * (0.55 + k * 0.12), -z); b.rotation.set((R() - 0.5) * 1.6, R() * 6, (R() - 0.5) * 1.6); groups.bg.add(b); }
    }
  }

  // water
  waterMat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, skyU, {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSunDir: { value: sunDir },
      uDeep: { value: v3(P.deep) }, uShoreCol: { value: v3(P.treeNear).lerp(v3(P.grassDark), 0.55) }, uGlit: { value: v3(P.glitter || [0, 0, 0]) }, uHasGlit: { value: P.glitter ? 1 : 0 },
      uFog: { value: v3(P.mist) }, uFogNear: { value: scene.fog.near }, uFogFar: { value: scene.fog.far },
      uWind: { value: sway.uWind.value }, uStr: { value: sway.uStr },
    }),
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uDeep; uniform vec3 uShoreCol; uniform vec3 uGlit; uniform float uHasGlit;
      uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform vec2 uWind;
      ${SKY_GLSL}
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      vec2 ripple(vec2 p){
        vec2 w = normalize(uWind + vec2(1e-4)); vec2 g = vec2(0.0);
        for (int i = 0; i < 4; i++) { float fi = float(i); float a = (fi - 1.5) * 0.5;
          vec2 d = vec2(w.x*cos(a) - w.y*sin(a), w.x*sin(a) + w.y*cos(a)); float k = 1.6 + fi * 1.3;
          g += d * cos(dot(d, p) * k - uTime * (1.3 + fi * 0.45)) * k * (0.011 / (1.0 + fi)); }
        vec2 q = p * 1.9 + w * uTime * 0.5; float e = 0.15; float a0 = nz(q);
        g += vec2(nz(q + vec2(e, 0.0)) - a0, nz(q + vec2(0.0, e)) - a0) / e * 0.045;
        return g;
      }
      void main(){
        vec3 V = vW - uCam; float dist = length(V); V /= dist;
        vec2 g = ripple(vW.xz) * clamp(1.0 - dist / 260.0, 0.12, 1.0);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 Rf = reflect(V, N); Rf.y = max(Rf.y, 0.002);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
        vec3 refl = skyCol(Rf);
        // the far bank and trees mirrored in the calm water near the horizon
        float bank = smoothstep(0.075, 0.012, Rf.y) * smoothstep(25.0, 140.0, dist);
        refl = mix(refl, uShoreCol, bank * 0.8);
        vec3 c = mix(uDeep, refl, clamp(fres * 1.1, 0.0, 1.0));
        if (uHasGlit > 0.5) { float s = pow(max(dot(Rf, uSunDir), 0.0), 180.0); c += uGlit * s * 1.1; }
        c = mix(c, uFog, smoothstep(uFogNear, uFogFar, dist));
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(1300, 120), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.y = 0;
  groups.bg.add(water);

  // reeds along the bank, a few points of cover out on the water, and the hunter's own hide
  const bank = [], nearCover = [];
  const nBank = low ? 2500 : 5500;
  for (let i = 0; i < nBank; i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = shore(az) + (R() - 0.35) * 18;
    bank.push([Math.sin(az) * r, -Math.cos(az) * r, lerp(1.4, 2.8, R())]);
  }
  // points of reeds well off to the sides (kept out of the shooting lane so they never hide birds)
  for (const [gx, gz, gr] of [[-70, 120, 12], [85, 140, 15], [-115, 40, 10], [120, 60, 11]]) {
    for (let i = 0; i < (low ? 150 : 320); i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * gr; bank.push([gx + Math.cos(a) * rr, -(gz + Math.sin(a) * rr * 0.6), lerp(1.2, 2.4, R())]); }
  }
  // the hide: a few cattails behind you, and thick smartweed all round the kayak with a lane open in front
  const lane = (gx, gz, w) => gz > 1.0 && Math.abs(gx) < w + gz * 0.42; // the shooting lane out over the decoys
  for (let i = 0; i < (low ? 260 : 480); i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(3, 18, Math.pow(R(), 0.7));
    const gx = Math.sin(az) * r, gz = Math.cos(az) * r;
    if (gz > 0 || lane(gx, gz, 2)) continue; // cattails only behind you
    (r < 9 ? nearCover : bank).push([gx, -gz, lerp(1.2, 2.3, R())]);
  }
  const weedNear = [], weedFar = [], rushes = [], millet = [];
  for (let i = 0; i < (low ? 900 : 1900); i++) { // smartweed bed you are tucked into
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(0.55, 14, Math.pow(R(), 1.35));
    const gx = Math.sin(az) * r * 1.15, gz = Math.cos(az) * r;
    const u = (gz - 1.35) / 2.2; if (Math.abs(u) < 1 && Math.abs(gx) < 0.42 * Math.sqrt(1 - u * u) + 0.45) continue; // keep clear of the kayak
    if (r < 1.4 && gz > -0.3) continue; // nothing right in your face
    let h = lerp(0.55, 1.15, R()) * (r < 2 ? 0.85 : 1);
    if (lane(gx, gz, 0.7)) { if (gz > 6 || gz < 1.4) continue; h = lerp(0.2, 0.42, R()); } // only low weed off the bow, below the decoys
    (r < 8 ? weedNear : weedFar).push([gx, -gz, h]);
  }
  // smartweed beds and bulrush clumps out on the water, off to the sides of the spread
  const beds = [[-38, 28, 9], [44, 36, 11], [-60, 70, 14], [58, 95, 12], [-24, 120, 10], [92, 40, 10], [-95, 45, 12]];
  for (const [bx, bz, br] of beds) {
    for (let i = 0; i < (low ? 60 : 130); i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * br; weedFar.push([bx + Math.cos(a) * rr * 1.3, -(bz + Math.sin(a) * rr * 0.6), lerp(0.6, 1.2, R())]); }
    for (let i = 0; i < (low ? 8 : 18); i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * br * 0.6; rushes.push([bx + Math.cos(a) * rr, -(bz + Math.sin(a) * rr * 0.5), lerp(1.4, 2.2, R())]); }
  }
  // millet and smartweed in front of the cattails along the bank
  for (let i = 0; i < (low ? 900 : 2000); i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = shore(az) - 2 - R() * 10;
    const spot = [Math.sin(az) * r, -Math.cos(az) * r, lerp(0.8, 1.4, R())];
    (R() < 0.55 ? millet : weedFar).push(spot);
  }
  groups.fg.add(plantField(smartweedGeo(51), weedNear, R));
  groups.bg.add(plantField(smartweedGeo(52), weedFar, R), plantField(bulrushGeo(53), rushes, R, 0.15), plantField(milletGeo(54), millet, R));
  groups.bg.add(...reedField(bank, P, R, false));
  groups.fg.add(...reedField(nearCover, P, R, true));

  // the kayak: you sit in the cockpit, the bow points out at the decoys
  {
    const hullGeo = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); // lower half
    hullGeo.scale(0.42, 0.28, 2.1);
    const deckGeo = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2); // upper half, very flat
    deckGeo.scale(0.42, 0.07, 2.1);
    // UVs for the deck: u across, v along (bow = 0)
    const p = deckGeo.attributes.position, uv = deckGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.84 + 0.5, (p.getZ(i) / 2.1 + 1) / 2);
    const tex = kayakTex();
    const hull = new THREE.Mesh(hullGeo, new THREE.MeshLambertMaterial({ color: c3([66, 70, 44]) }));
    const deck = new THREE.Mesh(deckGeo, new THREE.MeshLambertMaterial({ map: tex }));
    const kayak = new THREE.Group(); kayak.add(hull, deck);
    // you sit near the stern; most of the boat is out in front of you
    kayak.position.set(0, 0.2, -1.35);
    // grass blind: raffia bundles drooping over both gunwales
    const R2 = rng(99), spots = [];
    const grass = new THREE.InstancedMesh(bladeGeo(), swayMat({ color: '#ffffff', emissive: c3(P.grassDark).multiplyScalar(0.2) }), 260);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    const gcol = [[176, 156, 104], [150, 136, 88], [122, 116, 72], [196, 178, 128], [104, 100, 62]].map(c3);
    for (let i = 0; i < 260; i++) {
      const side = i % 2 ? 1 : -1, u = R2() * 2 - 1; // along the hull
      const half = 0.42 * Math.sqrt(Math.max(0, 1 - u * u));
      v.set(side * (half - 0.02), 0.06, u * 2.0);
      q.setFromEuler(new THREE.Euler((R2() - 0.5) * 0.6, R2() * 6.28, side * (0.6 + R2() * 0.9)));
      s.set(0.35 + R2() * 0.35, 0.12 + R2() * 0.22, 1);
      m4.compose(v, q, s); grass.setMatrixAt(i, m4); grass.setColorAt(i, gcol[(R2() * 5) | 0].clone().multiplyScalar(0.7));
      spots.push(0);
    }
    grass.frustumCulled = false;
    kayak.add(grass);
    groups.fg.add(kayak);
    W3.kayak = kayak;
  }

  W3.sunDir = sunDir;
  resizeRenderers();
};

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); }
  });
}

W3.setWind = function (dx, dz, strength) { // game frame direction the wind blows toward
  sway.uWind.value.set(dx, -dz).normalize(); sway.uStr.value = strength;
};

function resizeRenderers() {
  if (!bgR) return;
  const pr = W3.quality === 'low' ? Math.min(1, DPRv) : DPRv;
  for (const r of [bgR, fgR]) { r.setPixelRatio(pr); r.setSize(Wpx, Hpx, false); }
  camera.aspect = Wpx / Hpx;
  // keep about the same horizontal view in portrait and landscape: narrower vertical fov when wide
  const hfov = Wpx < Hpx ? 62 : 80;
  camera.fov = clamp(2 * Math.atan(Math.tan(hfov * DEG / 2) / camera.aspect) / DEG, 34, 70);
  camera.updateProjectionMatrix();
}
W3.resize = function (w, h, dpr) { Wpx = w; Hpx = h; DPRv = dpr; resizeRenderers(); };
W3.setQuality = function (q) { W3.quality = q; resizeRenderers(); };

// view
W3.look = function (dYaw, dPitch) {
  W3.yaw = clamp(W3.yaw + dYaw, -W3.limits.yaw, W3.limits.yaw);
  W3.pitch = clamp(W3.pitch + dPitch, W3.limits.pitchMin, W3.limits.pitchMax);
  applyCam();
};
W3.setView = function (yaw, pitch) { W3.yaw = yaw; W3.pitch = pitch; applyCam(); };
function applyCam() {
  camera.position.set(0, W3.eye, 0);
  camera.rotation.set(W3.pitch, -W3.yaw, 0);
  camera.updateMatrixWorld();
}

// focal length in CSS px (for sizing birds the way the game does)
W3.focal = () => (Hpx / 2) / Math.tan(camera.fov * DEG / 2);

// game (X, Y, Z) -> screen CSS px. vis = false when behind you.
const tmp = new THREE.Vector3();
W3.project = function (X, Y, Z) {
  tmp.set(X, Y, -Z).applyMatrix4(camera.matrixWorldInverse);
  const depth = -tmp.z;
  const range = Math.hypot(X, Y - W3.eye, Z);
  if (depth < 0.3) return { sx: -1e5, sy: -1e5, range, depth, vis: false };
  tmp.set(X, Y, -Z).project(camera);
  return { sx: (tmp.x * 0.5 + 0.5) * Wpx, sy: (-tmp.y * 0.5 + 0.5) * Hpx, range, depth, vis: true };
};

// sky colour behind a screen row (linear light, for haze on distant birds)
const ray = new THREE.Vector3();
function dirAt(sx, sy) { ray.set((sx / Wpx) * 2 - 1, -(sy / Hpx) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize(); return ray; }
W3.hazeAt = function (sx, sy) { const c = skyColJS(P, dirAt(sx, sy)); const m = c3(P.mist).toArray(); return c.map((v, i) => Math.pow(lerp(v, m[i], 0.35), 2.2)); };
// water colour at a screen point (display 0..1), to tint decoy reflections
W3.waterAt = function (sx, sy) {
  const d = dirAt(sx, sy).clone(); d.y = Math.abs(d.y);
  const s = skyColJS(P, d), deep = P.deep.map((v) => v / 255);
  const fres = 0.03 + 0.97 * Math.pow(1 - d.y, 5);
  return s.map((v, i) => lerp(deep[i], v, clamp(fres, 0, 1)));
};
W3.palette = () => P;

// draw
W3.render = function (t) {
  if (!scene) return;
  sway.uTime.value = t;
  if (skyMat && skyMat.uniforms.uTime) skyMat.uniforms.uTime.value = t;
  if (waterMat) { waterMat.uniforms.uTime.value = t; waterMat.uniforms.uCam.value.copy(camera.position); }
  if (W3.kayak) W3.kayak.rotation.z = Math.sin(t * 0.8) * 0.01;
  bgR.render(scene, camera);
};
W3.renderFg = function () { if (fgScene) fgR.render(fgScene, camera); };
W3.clearFg = function () { if (fgR) fgR.clear(); };

W3.applyCam = applyCam;
window.World3D = W3;
