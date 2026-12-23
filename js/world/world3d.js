/* World3D: the marsh around the kayak blind, in real 3D (three.js).
 *
 * Replaces the painted 2D backdrop. The game still owns everything else (flocks, rules, ID, HUD),
 * and the ducks are still drawn by the D3 engine on their own canvas. Layers, back to front:
 *   #scene  - this module: sky, clouds, far marsh, water (with real reflections), marsh plants
 *   #under  - the game's 2D water effects (decoy shadows, splash rings, wakes)
 *   #birds  - D3 ducks and decoys
 *   #fg3    - this module: the kayak and the cover right around you (so it hides birds behind it)
 *   #fg     - the game's 2D effects (muzzle flash, yardage, retrieve ring)
 *
 * World units are yards, the same as the game. The game's coordinates are X right, Y up (water = 0),
 * Z straight ahead from the blind. three.js looks down -z, so game Z maps to three -z.
 */
import * as THREE from 'three';
import { buildCornField } from './corn.js?v=2026122301';
import { buildRiver, willowCard } from './river.js?v=2026122301';
import { buildTimber } from './timber.js?v=2026122301';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const c3 = (a) => new THREE.Color(a[0] / 255, a[1] / 255, a[2] / 255);
const v3 = (a) => new THREE.Vector3(a[0] / 255, a[1] / 255, a[2] / 255);

// ---------------------------------------------------------------------
//  Palettes: the same three skies as the painted scene
// ---------------------------------------------------------------------
// gA/gB/gC: living grass, cured (tan) grass and the shaded base; mixG = share of tan, by season
const PAL = {
  dawn: { zen: [50, 64, 98], mid: [142, 126, 146], hz: [242, 180, 126], glow: [255, 212, 140], sun: { az: 0.36, el: 0.03 },
    cloudLit: [250, 178, 134], cloudDark: [84, 82, 106], cover: 0.57,
    mist: [206, 168, 144], marsh: [112, 98, 72], deep: [26, 30, 38], glitter: [255, 226, 180],
    hillFar: [120, 112, 122], gA: [92, 96, 52], gB: [168, 138, 88], gC: [34, 34, 22], mixG: 0.45,
    sunCol: [255, 198, 142], amb: 0.86, sunI: 1.3 },
  clear: { zen: [66, 106, 152], mid: [132, 164, 192], hz: [204, 214, 216], glow: [255, 250, 236], sun: { az: -1.25, el: 0.65 },
    cloudLit: [250, 250, 248], cloudDark: [150, 160, 172], cover: 0.52,
    mist: [196, 206, 208], marsh: [118, 114, 70], deep: [26, 40, 46], glitter: [255, 252, 238],
    hillFar: [120, 134, 140], gA: [86, 100, 48], gB: [160, 142, 86], gC: [30, 36, 20], mixG: 0.25,
    sunCol: [255, 246, 228], amb: 0.95, sunI: 1.6 },
  overcast: { zen: [128, 132, 138], mid: [172, 175, 178], hz: [212, 212, 208], glow: null, sun: { az: 0.3, el: 0.55 },
    cloudLit: [238, 238, 234], cloudDark: [112, 115, 120], cover: 0.78,
    mist: [180, 182, 178], marsh: [84, 84, 58], deep: [30, 34, 34], glitter: null,
    hillFar: [130, 132, 132], gA: [72, 80, 42], gB: [140, 122, 80], gC: [22, 26, 16], mixG: 0.4,
    sunCol: [200, 202, 204], amb: 1.15, sunI: 0.35 },
  // half an hour before sunrise: deep blue overhead, a band of color where the sun will be. W3.progress brightens it
  first: { zen: [20, 28, 54], mid: [56, 62, 98], hz: [206, 122, 92], glow: [250, 168, 108], sun: { az: 0.2, el: -0.03 },
    cloudLit: [104, 70, 88], cloudDark: [30, 35, 58], cover: 0.46,
    mist: [104, 88, 104], marsh: [96, 86, 68], deep: [12, 16, 26], glitter: null,
    hillFar: [56, 54, 72], gA: [84, 88, 52], gB: [150, 124, 84], gC: [30, 30, 22], mixG: 0.6,
    sunCol: [255, 176, 130], amb: 0.62, sunI: 0.2 },
  // thick fog: the same soft gray in every direction
  fog: { zen: [186, 191, 194], mid: [194, 198, 199], hz: [198, 201, 201], glow: null, sun: { az: 0.3, el: 0.55 },
    cloudLit: [204, 206, 206], cloudDark: [186, 189, 191], cover: 0.12,
    mist: [198, 201, 201], marsh: [92, 92, 70], deep: [58, 64, 64], glitter: null,
    hillFar: [198, 201, 201], gA: [80, 88, 54], gB: [140, 124, 88], gC: [34, 38, 28], mixG: 0.5,
    sunCol: [200, 202, 204], amb: 1.1, sunI: 0.15 },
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
  float da = mod(az - uSun.x + 3.14159265, 6.2831853) - 3.14159265; // the sun can be behind you
  float t = clamp(el / 0.6, 0.0, 1.0);
  vec3 c = t < 0.3 ? mix(uHz, uMid, s01(t / 0.3)) : mix(uMid, uZen, s01((t - 0.3) / 0.7));
  if (uHasGlow > 0.5) {
    float dist = length(vec2(da * 0.85, el - uSun.y));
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
    const dist = Math.hypot(Math.atan2(Math.sin(az - p.sun.az), Math.cos(az - p.sun.az)) * 0.85, el - p.sun.el);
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
// woodland camo for the kayak deck, with the bungee X's and pad eyes, laid out bow (top) to cockpit (bottom).
let kayakCv = null; // painted once, reused by every scene
function kayakTex() {
  if (kayakCv) { const t = new THREE.CanvasTexture(kayakCv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
  const R = rng(4242);
  const tex = canvasTex(512, 2048, (g, w, h) => {
    g.scale(2, 2); w /= 2; h /= 2;
    const camo = ['#5c6040', '#42472d', '#74684a', '#2b2d1f'];
    g.fillStyle = camo[0]; g.fillRect(0, 0, w, h);
    for (let k = 1; k < 4; k++) for (let i = 0; i < 95; i++) { // ragged-edged patches, longer than they are wide
      const x = R() * w, y = R() * h, rx = 9 + R() * 24, ry = 12 + R() * 38, a0 = R() * 6.28, n = 22;
      g.fillStyle = camo[k]; g.beginPath();
      for (let j = 0; j <= n; j++) { const a = j / n * 6.2832, q = 0.72 + 0.24 * Math.sin(a * 3 + a0) + 0.16 * Math.sin(a * 5 + a0 * 2.3) + 0.08 * Math.sin(a * 11 + a0); const px = x + Math.cos(a) * rx * q, py = y + Math.sin(a) * ry * q; j ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.fill();
    }
    for (let i = 0; i < 5000; i++) { const v = R() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},0.04)`; g.fillRect(R() * w, R() * h, 1 + R(), 1 + R()); }
    for (let i = 0; i < 34; i++) { // scuffs from boat ramps and stubble
      const x = R() * w, y = R() * h, l = 8 + R() * 34; g.strokeStyle = `rgba(196,190,160,${0.05 + R() * 0.12})`; g.lineWidth = 0.5 + R() * 0.7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 10, y + l); g.stroke();
    }
    // bungees: two criss-cross panels
    const panel = (y0, y1) => {
      const a = [w * 0.26, y0], b = [w * 0.74, y0], c = [w * 0.26, y1], d = [w * 0.74, y1];
      g.lineCap = 'round';
      const cord = (dx, dy) => { g.beginPath(); g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(d[0] + dx, d[1] + dy); g.moveTo(b[0] + dx, b[1] + dy); g.lineTo(c[0] + dx, c[1] + dy); g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(b[0] + dx, b[1] + dy); g.moveTo(c[0] + dx, c[1] + dy); g.lineTo(d[0] + dx, d[1] + dy); g.stroke(); };
      g.strokeStyle = 'rgba(8,10,5,0.4)'; g.lineWidth = 6; cord(2.5, 4);
      g.strokeStyle = '#191917'; g.lineWidth = 4; cord(0, 0);
      g.setLineDash([2, 5]); g.strokeStyle = 'rgba(214,206,176,0.4)'; g.lineWidth = 1.3; cord(0, 0); g.setLineDash([]); // the fleck woven into the cord
      for (const q of [a, b, c, d]) {
        g.fillStyle = '#1d1d1b'; g.beginPath(); g.ellipse(q[0], q[1], 9, 6.5, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(190,190,180,0.55)'; for (const o of [-5.5, 5.5]) { g.beginPath(); g.arc(q[0] + o, q[1], 1.3, 0, 7); g.fill(); }
      }
    };
    panel(h * 0.3, h * 0.52); panel(h * 0.62, h * 0.9);
  });
  kayakCv = tex.image; return tex;
}
// the kayak, lofted from cross-sections: a pointed bow with some rise to it, a crowned deck with a soft centre
// ridge, a rolled gunwale and a hull that tucks in to the water. Bow at -z, 4.2 yd long, waterline at y = -0.2
function kayakGeo(part) {
  const NZ = 72, NX = part === 'deck' ? 28 : 12, pos = [], uv = [], idx = [];
  const half = (s) => 0.43 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 2.3)), 0.72); // s: -1 bow .. 1 stern
  const sheer = (s) => 0.13 * Math.pow(Math.max(0, -s), 3.2) + 0.05 * Math.pow(Math.max(0, s), 3);
  for (let i = 0; i <= NZ; i++) {
    const s = -Math.cos(i / NZ * Math.PI), z = s * 2.1, w = half(s), y0 = sheer(s), crown = 0.085 * Math.pow(w / 0.43, 0.6);
    for (let j = 0; j <= NX; j++) {
      const v = j / NX * 2 - 1, a = Math.abs(v);
      if (part === 'deck') { const ridge = 0.022 * Math.exp(-a * a * 26) * Math.min(1, w / 0.2); pos.push(v * w, y0 + crown * (1 - Math.pow(a, 2.4)) + ridge, z); uv.push(v * w / 0.84 + 0.5, 1 - (s + 1) / 2); }
      else { const b = Math.pow(Math.cos(v * Math.PI / 2), 0.55); pos.push(Math.sign(v) * w * (a > 0.5 ? 1 - 0.18 * (1 - a) * 2 : a * 2 * 0.82), y0 - 0.3 * b * Math.min(1, w / 0.14), z); uv.push(j / NX, (s + 1) / 2); }
      if (i < NZ && j < NX) { const k = i * (NX + 1) + j; if (part === 'deck') idx.push(k, k + NX + 1, k + 1, k + 1, k + NX + 1, k + NX + 2); else idx.push(k, k + 1, k + NX + 1, k + 1, k + NX + 2, k + NX + 1); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  g.userData = { half, sheer }; return g;
}

// marsh seen from across the water: stands of cattail and lower grass with gaps between, so the skyline rolls instead of running dead level (soft, or it reads as trees)
function grassTex(seed, p) {
  const R = rng(seed), W = 2048, H = 256;
  // stand height along the strip (repeats at the ends): broad stands with ragged tops
  const f = [1, 2, 3, 5, 8].map((k, i) => [k, R() * 6.28, [0.06, 0.06, 0.05, 0.04, 0.02][i]]);
  const stand = (x) => clamp(0.8 + f.reduce((a, [k, ph, m]) => a + m * Math.sin(x / W * 6.2832 * k + ph), 0), 0.6, 0.97);
  const tan = (x) => clamp(p.mixG + 0.35 * Math.sin(x / W * 6.2832 * 3 + f[0][1]) + 0.25 * Math.sin(x / W * 6.2832 * 7 + f[1][1]), 0.05, 1); // patches of cured and green
  const t = canvasTex(W, H, (g, w, h) => {
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 1300; i++) { // back rows first: taller and paler; the front row is darker and lower
      const x = R() * w, sh = stand(x) * [1, 0.86, 0.6][layer], bh = h * sh * (0.86 + R() * 0.14), lean = (R() - 0.5) * 20, k = [1.08, 0.95, 0.74][layer];
      const pp = { gA: p.gA, gB: p.gB, mixG: tan(x) };
      if (R() < 0.25) archLeaf(g, x, h, bh * 0.95, (R() < 0.5 ? -1 : 1) * (8 + R() * 22), 0.35 + R() * 0.4, 2.8 + R() * 2.6, rgb(p.gC), bladeCol(R, pp, k));
      else blade(g, x, h, x + lean, h - bh, lean * 0.3, 2.8 + R() * 3.4, rgb(p.gC), bladeCol(R, pp, k));
    }
    for (let i = 0; i < 190; i++) { // cattail heads over the tallest stands
      const x = R() * w, st = stand(x); if (st < 0.8) continue; const y = h * (1 - st * (0.88 + R() * 0.12));
      g.strokeStyle = rgb(mixc(p.gB, p.gA, 0.5), 0.8); g.lineWidth = 2; g.beginPath(); g.moveTo(x, h); g.lineTo(x, y); g.stroke();
      g.fillStyle = rgb([76, 54, 36]); g.fillRect(x - 2.2, y + 5, 4.4, 15);
    }
  }, true);
  t.wrapT = THREE.ClampToEdgeWrapping; // or the solid base bleeds onto the tips as a line along the top
  t.mipmaps = coverageMips(t.image); t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}


// ---------------------------------------------------------------------
//  Reeds and cattails: instanced blades that sway in the wind
// ---------------------------------------------------------------------
// light on the plants: uSunD / uSunC are the sun, uBack how much of it glows through the leaves when you look toward it
const plantSun = { uSunD: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Vector3(1, 1, 1) }, uBack: { value: 1 }, uTop: { value: 0.3 } };
const sway = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uStr: { value: 0.6 } };
function swayMat(opts, shadeBase) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ side: THREE.DoubleSide }, opts));
  m.onBeforeCompile = (sh) => {
    // plant cards: darker low down, where the clump shades itself
    if (shadeBase) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.02, 0.75, vMapUv.y));')
      .replace('#include <opaque_fragment>', `{ // the tops catch the sun, and thin leaves light up from behind
        vec3 sv = normalize((viewMatrix * vec4(uSunD, 0.0)).xyz);
        float into = pow(max(dot(normalize(-vViewPosition), sv), 0.0), 7.0), top = smoothstep(0.25, 1.0, vMapUv.y);
        outgoingLight += diffuseColor.rgb * uSunC * (uTop * top + uBack * into * (0.25 + 0.75 * top));
      }
      #include <opaque_fragment>`);
    if (shadeBase) sh.fragmentShader = 'uniform vec3 uSunD; uniform vec3 uSunC; uniform float uBack; uniform float uTop;\n' + sh.fragmentShader;
    Object.assign(sh.uniforms, sway, plantSun);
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
// ---------------------------------------------------------------------
//  Marsh plants as "cards": thin plants painted with alpha on a canvas, then put on a few
//  crossed planes and instanced by the thousand. Painted per palette so the season shows.
// ---------------------------------------------------------------------
const rgb = (c, k = 1) => `rgb(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))})`;
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function alphaTex(size, paint) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  paint(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.mipmaps = coverageMips(cv); t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
// Smaller copies for distance that keep the same share of solid pixels. Plain averaging would thin
// the blades out until far grass looks like a few lone sticks.
function coverageMips(cv) {
  const cut = 0.45 * 255, levels = [cv];
  const cover = (d, k) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * k >= cut) n++; return n / (d.length / 4); };
  const c0 = cover(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, 1);
  let prev = cv;
  while (prev.width > 1 || prev.height > 1) {
    const nw = Math.max(1, prev.width >> 1), nh = Math.max(1, prev.height >> 1), c = document.createElement('canvas'); c.width = nw; c.height = nh;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(prev, 0, 0, nw, nh);
    const im = g.getImageData(0, 0, nw, nh), d = im.data;
    let lo = 1, hi = 8; for (let it = 0; it < 10; it++) { const m = (lo + hi) / 2; if (cover(d, m) < c0) lo = m; else hi = m; }
    for (let i = 3; i < d.length; i += 4) d[i] = Math.min(255, d[i] * hi);
    g.putImageData(im, 0, 0); levels.push(c); prev = c;
  }
  return levels;
}
// one tapered, curving blade from (x0, y0) to its tip; colour fades from the shaded base to the tip
function blade(g, x0, y0, x1, y1, bend, w, cBase, cTip) {
  const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, cBase); gr.addColorStop(0.45, cTip); gr.addColorStop(1, cTip);
  const mx = (x0 + x1) / 2 + bend, my = (y0 + y1) / 2;
  g.fillStyle = gr; g.beginPath(); g.moveTo(x0 - w / 2, y0);
  g.quadraticCurveTo(mx - w * 0.25, my, x1, y1); g.quadraticCurveTo(mx + w * 0.25, my, x0 + w / 2, y0); g.closePath(); g.fill();
}
// a long leaf that arches over and hangs (dead cattail and sedge): rises h, reaches out sideways, the tip droops back down
function archLeaf(g, x0, y0, h, reach, droop, w, cBase, cTip) {
  const L = [], n = 14;
  for (let i = 0; i <= n; i++) { const t = i / n; L.push([x0 + reach * Math.pow(t, 1.9), y0 - h * (1.55 * t - 0.55 * t * t) + droop * h * Math.pow(Math.max(0, t - 0.45) / 0.55, 2)]); }
  const gr = g.createLinearGradient(0, y0, 0, y0 - h); gr.addColorStop(0, cBase); gr.addColorStop(0.4, cTip); gr.addColorStop(1, cTip);
  g.fillStyle = gr; g.beginPath();
  const side = (i, k) => { const a = L[Math.max(0, i - 1)], b = L[Math.min(n, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ww = w * 0.5 * k * (1 - Math.pow(i / n, 2.2)) + 0.35 * k; return [L[i][0] - (b[1] - a[1]) / d * ww, L[i][1] + (b[0] - a[0]) / d * ww]; };
  for (let i = 0; i <= n; i++) { const q = side(i, 1); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }
  for (let i = n; i >= 0; i--) { const q = side(i, -1); g.lineTo(q[0], q[1]); }
  g.closePath(); g.fill();
}
function bladeCol(R, p, lightK = 1) {
  const c = mixc(p.gA, p.gB, R() < p.mixG ? 0.55 + R() * 0.45 : R() * 0.3);
  return rgb(c, (0.75 + R() * 0.45) * lightK);
}
// sedge and marsh grass: lots of thin blades, some bent over
function grassCard(seed, p) {
  const R = rng(seed);
  return alphaTex(512, (g, S) => {
    for (let i = 0; i < 110; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.55), h = S * (0.45 + R() * 0.53);
      const lean = (R() - 0.5) * S * 0.35, flop = R() < 0.18;
      const x1 = x0 + lean * (flop ? 2.2 : 1), y1 = S - h * (flop ? 0.55 : 1);
      blade(g, x0, S, x1, y1, (R() - 0.5) * S * 0.12 + lean * 0.3, 3 + R() * 6, rgb(p.gC), bladeCol(R, p));
    }
  });
}
// cattails late in the year: stiff upright leaves, others arched over or snapped, and brown heads, some gone to seed
function reedCard(seed, p) {
  const R = rng(seed);
  return alphaTex(512, (g, S) => {
    for (let i = 0; i < 64; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.5), h = S * (0.5 + R() * 0.46), lean = (R() - 0.5) * S * 0.2, w = 4 + R() * 5, k = R();
      if (k < 0.55) blade(g, x0, S, x0 + lean, S - h, lean * 0.4, w, rgb(p.gC), bladeCol(R, p, 0.98));
      else archLeaf(g, x0, S, h * 0.92, (R() < 0.5 ? -1 : 1) * S * (0.1 + R() * 0.24), 0.3 + R() * 0.6, w, rgb(p.gC), bladeCol(R, Object.assign({}, p, { mixG: Math.min(1, p.mixG + 0.3) }), 1.05));
    }
    for (let i = 0; i < 5; i++) { // stalks with their heads (stalks drawn a little stout, or they vanish at a distance and the heads float)
      const x = S * (0.5 + (R() - 0.5) * 0.5), top = S * (0.05 + R() * 0.22), lean = (R() - 0.5) * 16, seedy = R() < 0.35, hw = seedy ? 9 : 7, hh = 24 + R() * 9;
      g.strokeStyle = rgb(mixc(p.gB, p.gA, 0.35), 0.9); g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, S); g.quadraticCurveTo(x, S * 0.5, x + lean, top); g.stroke();
      g.fillStyle = rgb(seedy ? [150, 124, 92] : [84, 56, 36], 0.85 + R() * 0.3); g.beginPath(); g.ellipse(x + lean * 0.93, top + 14 + hh, hw, hh, lean * 0.006, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,230,190,0.16)'; g.fillRect(x + lean * 0.93 - hw * 0.6, top + 18, hw * 0.45, hh * 1.7);
    }
  });
}
// smartweed: jointed red stems, drooping lance leaves going olive to rust, nodding pink seed spikes
function smartweedCard(seed, p) {
  const R = rng(seed);
  const leafCols = [mixc(p.gA, [72, 78, 40], 0.5), [86, 84, 44], [98, 82, 48], [74, 64, 38], mixc(p.gB, [110, 96, 58], 0.5), [60, 68, 34], [94, 70, 44]];
  return alphaTex(512, (g, S) => {
    const tips = [];
    for (let s = 0; s < 26; s++) {
      let x = S * (0.5 + (R() - 0.5) * 0.6), y = S; const h = S * (0.45 + R() * 0.5), segs = 7;
      const dx = (R() - 0.5) * S * 0.5 / segs;
      g.strokeStyle = rgb([112, 58, 42], 0.7 + R() * 0.4); g.lineWidth = 2 + R() * 1.5; g.lineCap = 'round';
      for (let k = 0; k < segs; k++) {
        const nx = x + dx + (R() - 0.5) * 12, ny = y - h / segs;
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        if (k > 0) for (const side of [-1, 1]) { // a pair of leaves at each joint, drooping out
          if (R() < 0.1) continue;
          const L = 28 + R() * 30, a = side * (0.5 + R() * 0.7) + (R() - 0.5) * 0.3;
          const ex = nx + Math.sin(a) * L, ey = ny + Math.cos(a) * L * -0.35 + L * 0.25 * R();
          const c = leafCols[(R() * leafCols.length) | 0];
          g.fillStyle = rgb(c, 0.8 + R() * 0.35); g.beginPath(); g.moveTo(nx, ny);
          const mx = (nx + ex) / 2, my = (ny + ey) / 2, w = 7 + R() * 6, nxp = -(ey - ny) / L, nyp = (ex - nx) / L;
          g.quadraticCurveTo(mx + nxp * w, my + nyp * w, ex, ey); g.quadraticCurveTo(mx - nxp * w, my - nyp * w, nx, ny); g.fill();
        }
        x = nx; y = ny;
      }
      tips.push([x, y]);
    }
    for (const [x, y] of tips) for (let k = 0; k < 1 + (R() * 2 | 0); k++) { // seed spikes
      const a = (R() - 0.5) * 1.6, len = 12 + R() * 12, c = [[140, 84, 78], [116, 66, 58], [158, 108, 94], [96, 60, 46]][(R() * 4) | 0];
      g.strokeStyle = rgb(c, 0.85 + R() * 0.3); g.lineWidth = 3.5 + R() * 1.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.sin(a) * len * 0.6, y - len * 0.5, x + Math.sin(a) * len, y - Math.cos(a) * len * 0.7 + len * 0.3); g.stroke();
    }
  });
}
// hardstem bulrush: straight grey-green round stems, each with a loose little cluster of brown spikelets hanging at the top
function bulrushCard(seed, p) {
  const R = rng(seed);
  return alphaTex(512, (g, S) => {
    for (let i = 0; i < 40; i++) {
      const x = S * (0.5 + (R() - 0.5) * 0.4), top = S * (0.04 + R() * 0.32), lean = (R() - 0.5) * 36, w = 4.5 + R() * 2, c = mixc([70, 82, 56], p.gB, R() * 0.4), k = 0.8 + R() * 0.3;
      const gr = g.createLinearGradient(0, S, 0, top); gr.addColorStop(0, rgb(p.gC)); gr.addColorStop(0.45, rgb(c, k)); gr.addColorStop(1, rgb(c, k));
      g.strokeStyle = gr; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, S); g.lineTo(x + lean, top); g.stroke(); // round stems keep their width to the top
      if (R() < 0.6) for (let j = 0; j < 6; j++) {
        const a = (R() - 0.5) * 2.4, L = 8 + R() * 16, hx = x + lean * 0.96 + Math.sin(a) * L, hy = top + 12 + Math.cos(a) * L * 0.7;
        g.strokeStyle = rgb([120, 92, 58], k); g.lineWidth = 2; g.beginPath(); g.moveTo(x + lean * 0.97, top + 8); g.lineTo(hx, hy); g.stroke();
        g.fillStyle = rgb([112, 78, 48], 0.75 + R() * 0.4); g.beginPath(); g.ellipse(hx, hy + 3, 3, 6, -a * 0.4, 0, 7); g.fill();
      }
    }
  });
}
// wild millet: arching blades and heavy, drooping purple-brown seed heads
function milletCard(seed, p) {
  const R = rng(seed);
  return alphaTex(512, (g, S) => {
    for (let i = 0; i < 60; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.5), h = S * (0.35 + R() * 0.45), lean = (R() - 0.5) * S * 0.5;
      blade(g, x0, S, x0 + lean, S - h, lean * 0.5 - (R() - 0.5) * 30, 5 + R() * 6, rgb(p.gC), bladeCol(R, p));
    }
    for (let i = 0; i < 9; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.4), top = S * (0.08 + R() * 0.25), dir = R() < 0.5 ? -1 : 1, tx = x0 + dir * (20 + R() * 40);
      g.strokeStyle = rgb(mixc(p.gB, p.gA, 0.4), 0.85); g.lineWidth = 3; g.beginPath(); g.moveTo(x0, S); g.quadraticCurveTo(x0, top, tx, top + 10); g.stroke();
      for (let k = 0; k < 15; k++) { // the head droops over from the top of the stalk: short side spikes packed with tiny seeds
        const t = k / 14, hx = tx + dir * t * 26, hy = top + 10 + t * t * 74, L = (9 + R() * 9) * (1.1 - t * 0.6), sd = k % 2 ? 1 : -1;
        const c = [[104, 74, 60], [132, 100, 70], [88, 64, 52]][(R() * 3) | 0];
        for (let j = 0; j < 9; j++) { const q = j / 8; g.fillStyle = rgb(c, 0.75 + R() * 0.5); g.beginPath(); g.ellipse(hx + sd * L * q + (R() - 0.5) * 4, hy + L * 0.75 * q + (R() - 0.5) * 4, 1.7, 2.5, R() * 3, 0, 7); g.fill(); }
      }
    }
  });
}
// harvested corn: cut stalks with knobby joints, some snapped over, a few dry curled leaves
function stubbleCard(seed, p) {
  const R = rng(seed), straw = [[176, 156, 112], [150, 130, 92], [126, 110, 80], [190, 172, 130]];
  return alphaTex(256, (g, S) => {
    for (let i = 0; i < 9; i++) {
      const x = S * (0.5 + (R() - 0.5) * 0.7), top = S * (0.15 + R() * 0.55), w = 5 + R() * 5, c = straw[(R() * 4) | 0], k = 0.8 + R() * 0.35;
      const lean = (R() - 0.5) * 14;
      g.fillStyle = rgb(c, k); g.beginPath(); g.moveTo(x - w / 2, S); g.lineTo(x - w / 2 + lean, top + 3); g.lineTo(x + w / 2 + lean, top); g.lineTo(x + w / 2, S); g.fill();
      g.fillStyle = rgb(c, k * 0.7); g.fillRect(x + w * 0.1, top + 4, w * 0.35, S - top); // shaded side
      for (let y = S - 18 - R() * 10; y > top + 8; y -= 22 + R() * 10) { g.fillStyle = rgb(c, k * 0.62); g.fillRect(x - w / 2 - 1 + lean * (1 - (y - top) / (S - top)), y, w + 2, 3); } // joints
      if (R() < 0.35) { // snapped over: the top half hangs down at an angle
        const a = (R() < 0.5 ? -1 : 1) * (0.7 + R() * 0.8), L = 25 + R() * 35;
        g.strokeStyle = rgb(c, k * 0.9); g.lineWidth = w * 0.8; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + lean, top + 2); g.lineTo(x + lean + Math.sin(a) * L, top + 2 + Math.cos(a) * L * 0.6); g.stroke();
      }
    }
    for (let i = 0; i < 10; i++) { // dry leaves, curled
      const x = S * (0.5 + (R() - 0.5) * 0.8), y = S * (0.45 + R() * 0.5), L = 20 + R() * 40, dir = R() < 0.5 ? -1 : 1;
      g.strokeStyle = rgb(mixc(straw[(R() * 4) | 0], p.gB, 0.3), 0.75 + R() * 0.3); g.lineWidth = 2.5 + R() * 2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dir * L * 0.6, y - L * 0.5, x + dir * L, y + L * 0.1); g.stroke();
    }
  });
}
// ice: a grey-white sheet with hairline cracks and frosty patches (repeats across the shelf ice)
function iceTex() {
  const R = rng(777);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#e6e8ea'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '150,160,170'},${0.05 + R() * 0.12})`; g.beginPath(); g.ellipse(R() * w, R() * h, 10 + R() * 60, 6 + R() * 30, R() * 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(90,100,110,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 26; i++) { let x = R() * w, y = R() * h, a = R() * 6.28; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 8; k++) { a += (R() - 0.5) * 1.2; x += Math.cos(a) * 18; y += Math.sin(a) * 18; g.lineTo(x, y); } g.stroke(); }
  }, true);
}
// a clump: n crossed planes, some tipped off vertical so it still reads when you look down on it
function clumpGeo(n = 3, flare = 0.25) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(1, 1, 1, 2); g.translate(0, 0.5, 0);
    g.rotateX((i % 2 ? 1 : -1) * flare); g.rotateY(i / n * Math.PI); parts.push(g);
  }
  let count = 0; parts.forEach((g) => { count += g.attributes.position.count; });
  const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), nor = new Float32Array(count * 3), idx = [];
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    for (let i = 0; i < g.attributes.position.count; i++) nor[(o + i) * 3 + 1] = 1; // up-facing normals: evenly lit like real grass
    for (const k of g.index.array) idx.push(k + o);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setIndex(idx);
  return out;
}
// spots: [x, z, height, y?] in three coordinates (y: the ground under it, if not the water)
function cardField(tex, spots, R, opts = {}) {
  const geo = clumpGeo(opts.planes || 3, opts.flare == null ? 0.25 : opts.flare);
  const mat = swayMat({ map: tex, alphaTest: 0.45, alphaToCoverage: true, color: new THREE.Color(1, 1, 1).multiplyScalar(opts.light || 1) }, true);
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  const wk = opts.width || 1.0, tint = opts.tint == null ? 0.22 : opts.tint;
  spots.forEach(([x, z, h, y], i) => {
    v.set(x, y != null ? y : opts.y == null ? -0.03 : opts.y, z); q.setFromEuler(new THREE.Euler(0, R() * 6.28, 0));
    const w = h * wk * (0.8 + R() * 0.5); s.set(w, h, w); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
    const k = 1 - tint / 2 + R() * tint; mesh.setColorAt(i, c.setRGB(k, k, k * (0.96 + R() * 0.06)));
  });
  mesh.count = spots.length; mesh.frustumCulled = false;
  return mesh;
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
// the mirror for the water: a camera under the surface looking up, drawn into reflRT each frame
let reflRT = null, mirrorCam = null, waterMesh = null, flakes = null, mistMesh = null;
const texM = new THREE.Matrix4();
const clipAbove = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05)];
const _rm = new THREE.Matrix4(), _lp = new THREE.Vector3(), _up = new THREE.Vector3(), _n = new THREE.Vector3(0, 1, 0);
function renderReflection() {
  const cp = camera.position;
  _rm.extractRotation(camera.matrixWorld);
  _lp.set(0, 0, -1).applyMatrix4(_rm).add(cp);
  mirrorCam.position.set(cp.x, -cp.y, cp.z);
  mirrorCam.up.set(0, 1, 0).applyMatrix4(_rm).reflect(_n);
  mirrorCam.lookAt(_lp.x, -_lp.y, _lp.z);
  mirrorCam.updateMatrixWorld();
  mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
  mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  waterMesh.updateMatrixWorld();
  texM.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse).multiply(waterMesh.matrixWorld);
  waterMesh.visible = false; if (mistMesh) mistMesh.visible = false; if (flakes) flakes.visible = false; // falling snow isn't mirrored (it would hang under the water)
  bgR.clippingPlanes = clipAbove; // only what's above the water shows in it (not the river bottom)
  bgR.setRenderTarget(reflRT); bgR.clear(); bgR.render(scene, mirrorCam);
  bgR.autoClear = false; bgR.render(fgScene, mirrorCam); bgR.autoClear = true;
  bgR.clippingPlanes = [];
  bgR.setRenderTarget(null);
  waterMesh.visible = true; if (mistMesh) mistMesh.visible = true; if (flakes) flakes.visible = true;
}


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
// scene (optional, from the hunt file): { water: 'pond' | 'marsh' | 'big' | 'river' | 'field', season: 0..1,
//   plants: { smartweed, sedge, millet, bulrush, cattail, stubble }, hide: 1, ice: 0..1, snow: 0..1, snowfall: 0..1 }
// V: the hunt's map seen from the kayak (MarshMap.view). keep: spots { X, Z } the hunter needs to see (the decoys and
// where the ducks land), so tall cover close to the kayak is cut down in front of them.
// dog: { X, Z } where Mac's stand is, or null. Cover is kept off it.
W3.build = function (name, seed = 7, sceneCfg = null, V = null, keep = [], dog = null) {
  if (!V) { const M = window.MarshMap.make({ id: 'plain', scene: sceneCfg || {} }); V = window.MarshMap.view(M, M.spots[0]); }
  skyName = PAL[name] ? name : 'dawn';
  // the sun stays put over the map: the palette gives it as seen from the first spot, so turning the kayak turns it
  P = Object.assign({}, PAL[skyName], { sun: { az: PAL[skyName].sun.az + V.map.spots[0].h - V.pose.h, el: PAL[skyName].sun.el } });
  const SC = Object.assign({ water: 'marsh' }, sceneCfg || {});
  const snow = clamp(SC.snow || 0, 0, 1), ice = clamp(SC.ice || 0, 0, 1);
  const timber = !!SC.timber; // hardwoods standing in the water round the hole (timber.js)
  const river = SC.water === 'river'; // a shallow sandy river with banks and timber (river.js) instead of the marsh
  for (const k in groups) { disposeGroup(groups[k]); }
  groups = { bg: new THREE.Group(), fg: new THREE.Group() };
  scene.clear(); fgScene.clear();
  scene.add(groups.bg); fgScene.add(groups.fg);
  const R = rng(seed);
  const low = W3.quality === 'low';
  // the plants' palette: the hunt's season, and snow lying at the base of the stems
  const p = Object.assign({}, P, SC.season == null ? {} : { mixG: SC.season });
  if (snow) { p.gC = mixc(P.gC, [196, 200, 208], snow * 0.75); p.gB = mixc(P.gB, [182, 172, 150], snow * 0.35); p.gA = mixc(P.gA, P.gB, snow * 0.8); } // winter: everything cured and frosty

  // sun direction (three frame) from the palette's azimuth / elevation
  const sunDir = new THREE.Vector3(Math.sin(P.sun.az) * Math.cos(P.sun.el), Math.sin(Math.max(P.sun.el, 0.05)), -Math.cos(P.sun.az) * Math.cos(P.sun.el)).normalize();
  const skyU = { uZen: { value: v3(P.zen) }, uMid: { value: v3(P.mid) }, uHz: { value: v3(P.hz) }, uGlow: { value: v3(P.glow || [0, 0, 0]) }, uHasGlow: { value: P.glow ? 1 : 0 }, uSun: { value: new THREE.Vector2(P.sun.az, P.sun.el) } };

  // haze: the far marsh fades into the horizon colour
  const fogged = skyName === 'fog', mist = c3(P.mist); if (fogged) mist.convertSRGBToLinear(); // thick fog has to match the sky exactly
  scene.fog = fogged ? new THREE.Fog(mist, FOG[0], FOG[1]) : timber ? new THREE.Fog(mist, 30, 420) : new THREE.Fog(mist, skyName === 'overcast' ? 40 : 70, skyName === 'overcast' ? 650 : 950);
  fgScene.fog = scene.fog;

  // light: mostly soft skylight, a little sun
  const hemi = new THREE.HemisphereLight(c3(P.mid).lerp(new THREE.Color(1, 1, 1), 0.35), c3(P.marsh).multiplyScalar(0.6), 1.9 * P.amb);
  const sun = new THREE.DirectionalLight(c3(P.sunCol), P.sunI);
  sun.position.copy(sunDir).multiplyScalar(100);
  plantSun.uSunD.value.copy(sunDir); { const c = c3(P.sunCol); plantSun.uSunC.value.set(c.r, c.g, c.b); }
  plantSun.uBack.value = P.glow ? (skyName === 'dawn' ? 1.8 : 0.8) : 0.15; plantSun.uTop.value = 0.42 * P.sunI;
  const hemiF = hemi.clone(), sunF = sun.clone();
  groups.bg.add(hemi, sun);
  groups.fg.add(hemiF, sunF);
  W3.lights = { skyU, hemi: [hemi, hemiF], sun: [sun, sunF], hemiI: hemi.intensity, sunI: sun.intensity };

  // sky dome with a cloud deck: domain-warped noise on a flat layer overhead, lit from the sun side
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
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ s += a * nz(p); p = p * 2.07 + vec2(1.7, 9.2); a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        vec3 c = skyCol(vec3(d.x, max(d.y, 0.0), d.z));
        if (d.y > 0.0) {
          vec2 uv = d.xz / (d.y + 0.1) * 0.55 + vec2(uSeed, uTime * 0.003);
          vec2 warp = vec2(fbm(uv * 0.5 + 3.1), fbm(uv * 0.5 + 7.4)) - 0.5;
          vec2 q = uv * vec2(0.8, 1.3) + warp * 0.9;
          float n = fbm(q) * 0.75 + fbm(q * 0.45 + 5.0) * 0.4 - 0.08; // big rounded masses with billows on them
          float thr = 1.0 - uCover;
          float dens = smoothstep(thr - 0.04, thr + 0.2, n);
          float thick = smoothstep(thr + 0.02, thr + 0.42, n);
          vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * 0.1;
          float lit = clamp(0.5 + (n - fbm(q + toSun)) * 5.0, 0.0, 1.0); // edges toward the sun catch light
          float fine = fbm(q * 3.3 + 11.0) - 0.5;                          // small billows
          vec3 cc = mix(uLit, uDark, clamp(thick * 1.0 - lit * 0.55 + fine * 0.45 + 0.05, 0.0, 1.0));
          cc += uLit * pow(max(dot(d, uSunDir), 0.0), 10.0) * 0.3 * (1.0 - thick);
          cc = mix(cc, c, smoothstep(0.3, 0.0, d.y) * 0.7); // far clouds melt into the haze
          c = mix(c, cc, dens * smoothstep(0.015, 0.11, d.y) * 0.97); // and fade out before the noise gets too fine to draw
        }
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
      #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  groups.bg.add(sky);

  // far rise: a faint low line all the way round, no trees
  if (!fogged && !timber) {
    const segs = 160, g = new THREE.BufferGeometry(), pos = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2, r = 1500;
      const h = 7 + 5 * Math.sin(a * 3 + 1) * Math.sin(a * 7 + 2) + 3 * Math.sin(a * 13);
      pos.push(Math.sin(a) * r, -2, -Math.cos(a) * r, Math.sin(a) * r, Math.max(2, h), -Math.cos(a) * r);
      if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c3(P.hillFar), side: THREE.DoubleSide, fog: false, transparent: true, opacity: 0.3 })));
  }

  // F: yards to the edge of the cover at a spot (plus on the water, minus in the cover), straight from the map
  const field = SC.water === 'field', F = V.water;
  const swell = (x, z) => Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.09 + 0.4) * 0.6 + Math.sin(x * 0.037 + z * 0.05) * 0.4; // stands of cover rise and fall, -1..1

  // the marsh itself: flooded under the first few yards of cover, damp ground behind (corn and rivers have their own)
  if (!field && !river && !timber) {
    const snowC = new THREE.Color(0.8, 0.82, 0.85), cA = c3(P.marsh).lerp(snowC, snow * 0.8), cB = c3(P.gA).lerp(snowC, snow * 0.6), cC = c3(P.gC).lerp(snowC, snow * 0.5), cols = [];
    const segA = low ? 200 : 320, segR = low ? 60 : 90, pos = [], idx = [], wet = [], c = new THREE.Color();
    for (let j = 0; j <= segR; j++) for (let i = 0; i < segA; i++) {
      const az = i / segA * Math.PI * 2, r = 6 + 1194 * (Math.exp(4.6 * j / segR) - 1) / (Math.exp(4.6) - 1), X = Math.sin(az) * r, Z = Math.cos(az) * r, w = F(X, Z);
      pos.push(X, w > 0 ? -0.5 : lerp(-0.3, 0.2, clamp((-w - 3) / 8, 0, 1)) + Math.max(0, r - 250) * 0.005 * clamp(-w / 20, 0, 1), -Z); wet.push(w > 3);
      c.copy(cA).lerp(R() > 0.5 ? cB : cC, R() * 0.5); cols.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < segR; j++) for (let i = 0; i < segA; i++) { const a = j * segA + i, b = j * segA + (i + 1) % segA, d = a + segA, e = b + segA; if (!(wet[a] && wet[b] && wet[d] && wet[e])) idx.push(a, b, d, b, e, d); }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); gg.setIndex(idx); gg.computeVertexNormals();
    groups.bg.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  // two painted strips of marsh, shared by every band of it (painting them is the slow part of building a scene)
  const strips = field || river || timber ? null : [grassTex(41, p), grassTex(42, p)];
  const strip = (i) => { const t = strips[i].clone(); t.mipmaps = strips[i].mipmaps; t.needsUpdate = true; return t; };
  // the far marsh: bands of grass fading into the haze
  if (!field && !river && !timber && !fogged) for (const [r, h, sd, rep] of [[900, 8, 41, 60], [560, 6, 42, 44]]) {
    const tex = strip(sd - 41); tex.repeat.set(rep, 1);
    const g = new THREE.CylinderGeometry(r, r, h, 160, 1, true); g.translate(0, h / 2 - 0.5, 0);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, side: THREE.BackSide, alphaTest: 0.5 })));
  }
  // the marsh edge: rows of cover that follow the map's banks, each one farther back in than the last and
  // hazier with distance, with stands that rise and fall and patches that catch the light
  if (!field && !river && !timber) for (const [level, h, sd] of [[-3.5, 2.8, 32], [-12, 3.8, 31], [-32, 4.1, 34], [-70, 4.5, 33]]) {
    const pos = [], uv = [], idx = [], col = [], hz = [], mistC = c3(P.mist), c = new THREE.Color();
    for (const L of V.contour(level)) {
      let len = R() * 40, open = false, px = 0, pz = 0;
      L.forEach(([X, Z], i) => {
        if (i % 2 && i < L.length - 1) return; // every other point is plenty
        const d = Math.hypot(X, Z); if (d < 24 || d > 620) { open = false; return; } // close in, real plants do the job
        if (open) len += Math.hypot(X - px, Z - pz); px = X; pz = Z;
        const u = len / (h * 8), hh = h * lerp(0.6, 1, clamp((d - 35) / 90, 0, 1)) * (0.92 + 0.2 * swell(X, Z)), far = fogged ? 0 : clamp((d - 50) / 420, 0, 0.46);
        const k = 1.0 + 0.16 * Math.sin(X * 0.13 + sd) * Math.sin(Z * 0.11 + sd * 3) + 0.1 * Math.sin(X * 0.4 + Z * 0.3);
        c.setRGB(k, k, k * 0.96).lerp(new THREE.Color(1.5, 1.5, 1.5), far * 0.5);
        const q = pos.length / 3; pos.push(X, -0.3, -Z, X, hh, -Z); uv.push(u, 0, u, 1); hz.push(far, far); col.push(c.r * 0.55, c.g * 0.55, c.b * 0.55, c.r, c.g, c.b);
        if (open) idx.push(q - 2, q, q - 1, q - 1, q, q + 1); open = true;
      });
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('haze', new THREE.Float32BufferAttribute(hz, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const m = new THREE.MeshLambertMaterial({ map: strip(sd % 2), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true });
    m.onBeforeCompile = (sh) => { // haze between the rows, thickest low over the water
      sh.uniforms.uMistC = { value: new THREE.Vector3(mistC.r, mistC.g, mistC.b) };
      sh.vertexShader = 'attribute float haze; varying float vHaze;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHaze = haze;');
      sh.fragmentShader = 'uniform vec3 uMistC; varying float vHaze;\n' + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(uMistC, 1.0)).rgb, vHaze * (1.15 - 0.5 * vMapUv.y));`);
    };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; groups.bg.add(mesh);
  }

  // first light: thin mist lying on the water out past the decoys
  mistMesh = null;
  if (skyName === 'dawn' && !low) {
    mistMesh = new THREE.Group();
    for (const [r, h, k] of [[55, 1.8, 0.3], [105, 3.4, 0.45]]) {
      const g = new THREE.CylinderGeometry(r, r, h, 64, 1, true); g.translate(0, h / 2 - 0.05, 0);
      const mk = new THREE.ShaderMaterial({
        uniforms: { uTime: sway.uTime, uC: { value: v3(mixc(P.mist, P.hz, 0.45)) }, uK: { value: k }, uS: { value: r } },
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vU; uniform float uTime; uniform vec3 uC; uniform float uK; uniform float uS;
          float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
          void main(){
            vec2 q = vec2(vU.x * uS * 1.1 + uTime * 0.05, vU.y * 1.5 + uS); float n = nz(q) * 0.6 + nz(q * 2.7 + uTime * 0.04) * 0.4;
            float top = 0.35 + 0.65 * n, a = uK * smoothstep(top, top * 0.15, vU.y) * smoothstep(0.0, 0.1, vU.y) * (0.45 + 0.75 * n) * smoothstep(0.0, 0.02, vU.x) * smoothstep(1.0, 0.98, vU.x);
            gl_FragColor = vec4(uC, a);
          }`,
        transparent: true, depthWrite: false, side: THREE.BackSide, toneMapped: false, fog: false });
      const m = new THREE.Mesh(g, mk); m.renderOrder = 3; mistMesh.add(m);
    }
    groups.bg.add(mistMesh);
  }

  // water: a real mirror (the scene drawn upside down into a texture), broken up by wind ripples
  const useRefl = !low;
  if (reflRT) reflRT.dispose();
  if (useRefl) {
    reflRT = new THREE.WebGLRenderTarget(16, 16);
    mirrorCam = new THREE.PerspectiveCamera();
  } else { reflRT = null; }
  waterMat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, skyU, {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSunDir: { value: sunDir },
      uDeep: { value: v3(field ? mixc(P.deep, [74, 62, 42], 0.8) : P.deep) }, uShoreCol: { value: v3(P.gC).lerp(v3(P.marsh), 0.4) }, uGlit: { value: v3(P.glitter || [0, 0, 0]) }, uHasGlit: { value: P.glitter ? 1 : 0 },
      uFog: { value: v3(P.mist) }, uFogNear: { value: scene.fog.near }, uFogFar: { value: scene.fog.far }, uFogK: { value: fogged ? 1 : 0.8 },
      uWind: { value: sway.uWind.value }, uStr: sway.uStr,
      tRefl: { value: reflRT ? reflRT.texture : null }, uTexM: { value: texM }, uHasRefl: { value: useRefl ? 1 : 0 },
      uBed: { value: river ? 1 : 0 },
    }),
    vertexShader: `uniform mat4 uTexM; varying vec3 vW; varying vec4 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vP = uTexM * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW; varying vec4 vP;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uDeep; uniform vec3 uShoreCol; uniform vec3 uGlit; uniform float uHasGlit;
      uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform float uFogK; uniform vec2 uWind; uniform float uStr;
      uniform sampler2D tRefl; uniform float uHasRefl; uniform float uBed;
      ${SKY_GLSL}
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      // wind ripples: a spread of small wavelets (a few inches to a couple of feet long) riding on a slow swell,
      // with gusts that roughen some patches and leave others glassy. Returns the surface slope.
      vec2 ripple(vec2 p, float dist){
        vec2 w = normalize(uWind + vec2(1e-4)); vec2 g = vec2(0.0);
        float fade = 1.0;
        for (int i = 0; i < 9; i++) { float fi = float(i); float a = (fi - 4.0) * 0.36 + sin(fi * 2.7) * 0.5;
          vec2 d = vec2(w.x*cos(a) - w.y*sin(a), w.x*sin(a) + w.y*cos(a));
          float k = 2.2 * pow(1.45, fi);                        // wavenumber: wavelength 3 yd down to 0.15 yd
          fade = clamp(1.6 - dist * k / 260.0, 0.0, 1.0);      // drop wavelets too small to draw at this distance
          g += d * cos(dot(d, p) * k - uTime * sqrt(9.8 * k) * 0.55 + fi * 1.7) * (0.06 / pow(k, 0.3)) * fade * (0.55 + 0.45 * sin(dot(p, vec2(d.y, -d.x)) * k * 0.13 + fi)); }
        float e = 0.1;
        vec2 q = p * 1.3 + w * uTime * 0.35; float a0 = nz(q);
        g += vec2(nz(q + vec2(e, 0.0)) - a0, nz(q + vec2(0.0, e)) - a0) / e * 0.05 * clamp(1.6 - dist / 120.0, 0.0, 1.0);
        q = p * 3.1 + w * uTime * 0.7; a0 = nz(q);
        g += vec2(nz(q + vec2(e, 0.0)) - a0, nz(q + vec2(0.0, e)) - a0) / e * 0.03 * clamp(1.4 - dist / 50.0, 0.0, 1.0);
        vec2 q2 = p * 0.045 + w * uTime * 0.015; float b0 = nz(q2) * 0.65 + nz(q2 * 2.3 + 4.0) * 0.35; // gust patches
        float patchy = 0.25 + 1.1 * smoothstep(0.3, 0.75, b0);
        return g * patchy * (0.45 + uStr * 0.6);
      }
      void main(){
        vec3 V = vW - uCam; float dist = length(V); V /= dist;
        vec2 g = ripple(vW.xz, dist);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 Rf = reflect(V, N); Rf.y = max(Rf.y, 0.002);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
        vec3 refl;
        if (uHasRefl > 0.5) {
          // the mirror image is shifted by the slope: less up close, where big shifts read as wobbly smears
          vec4 pr = vP; vec2 off = g * (0.1 + 0.16 * smoothstep(2.0, 30.0, dist)) * pr.w;
          pr.xy += off;
          // real reflections smear up and down: a few taps along the screen's vertical
          float sm = (0.004 + length(g) * 0.03) * pr.w;
          vec3 r0 = texture2DProj(tRefl, pr).rgb;
          vec3 r1 = texture2DProj(tRefl, pr + vec4(0.0, sm, 0.0, 0.0)).rgb;
          vec3 r2 = texture2DProj(tRefl, pr - vec4(0.0, sm, 0.0, 0.0)).rgb;
          refl = pow(max(r0 * 0.5 + (r1 + r2) * 0.25, vec3(0.0)), vec3(1.0 / 2.2));
          // wavelets tipped toward the sky catch a little extra skylight
          refl = mix(refl, skyCol(Rf), clamp(length(g) * 1.2, 0.0, 0.22));
        } else {
          refl = skyCol(Rf);
          float bank = smoothstep(0.075, 0.012, Rf.y) * smoothstep(25.0, 140.0, dist);
          refl = mix(refl, uShoreCol, bank * 0.8);
        }
        // looking down close in you see into the water: dark, tea-stained shallows instead of a mirror
        vec3 deep = mix(uDeep, uDeep * vec3(1.35, 1.2, 0.95), smoothstep(12.0, 2.0, dist));
        float lit = uHasRefl > 0.5 ? smoothstep(0.22, 0.5, dot(refl, vec3(0.3, 0.6, 0.1))) : 1.0; // no sun glitter where timber or a bank stands in its way
        vec3 c = mix(deep, refl * 0.93, clamp(fres + 0.2, 0.0, 1.0));
        if (uHasGlit > 0.5) { float s = pow(max(dot(Rf, uSunDir), 0.0), 220.0) * lit; c += uGlit * s * 0.9; }
        c = mix(c, uFog, smoothstep(uFogNear, uFogFar, dist) * uFogK);
        float alpha = 1.0;
        if (uBed > 0.5) { // shallow river: the bottom is real geometry under here, so only the reflection is drawn on top
          alpha = clamp(fres * 1.1 + 0.03 + smoothstep(60.0, 400.0, dist) * 0.5, 0.0, 1.0);
          c = mix(refl * 0.95, uFog, smoothstep(uFogNear, uFogFar, dist) * 0.8);
          if (uHasGlit > 0.5) { float s = pow(max(dot(Rf, uSunDir), 0.0), 220.0) * lit; c += uGlit * s * 0.9; alpha = max(alpha, clamp(s, 0.0, 1.0)); }
        }
        gl_FragColor = vec4(pow(c, vec3(2.2)), alpha);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }`,
    toneMapped: false, transparent: river, premultipliedAlpha: true, depthWrite: !river,
  });
  // rings that get wider with distance: one giant fan of triangles from under the kayak to the horizon
  // loses precision in some GPUs' interpolation, so far-off fog bled onto the water right beside you
  const waterGeo = (() => {
    const NR = 48, NA = 120, pos = [0, 0, 0], idx = [];
    for (let i = 1; i <= NR; i++) { const r = 1300 * (Math.exp(5 * i / NR) - 1) / (Math.exp(5) - 1); for (let j = 0; j < NA; j++) { const a = j / NA * Math.PI * 2; pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); } }
    for (let j = 0; j < NA; j++) idx.push(0, 1 + j, 1 + (j + 1) % NA);
    for (let i = 1; i < NR; i++) for (let j = 0; j < NA; j++) { const a = 1 + (i - 1) * NA + j, b = 1 + (i - 1) * NA + (j + 1) % NA, c = a + NA, d = b + NA; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
  })();
  waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.y = 0;
  if (river) waterMesh.renderOrder = 2; // after the river bottom
  groups.bg.add(waterMesh);

  // ---- the marsh plants ----
  // Each hunt can set its own mix (scene.plants) and season (scene.season: 0 green .. 1 brown).
  const T = {
    sedge: [grassCard(61, p), grassCard(62, p)], cattail: [reedCard(63, p)], smartweed: [smartweedCard(64, p), smartweedCard(66, p)],
    bulrush: [bulrushCard(65, p)], millet: [milletCard(67, p)], stubble: [stubbleCard(68, p), stubbleCard(69, p)],
    willow: river || (SC.plants && SC.plants.willow) ? [willowCard(70, p, alphaTex, rng), willowCard(71, p, alphaTex, rng)] : [],
    bankgrass: river ? [grassCard(72, Object.assign({}, p, { mixG: 0.85, gC: mixc(p.gC, p.gB, 0.45) })), grassCard(73, Object.assign({}, p, { mixG: 0.9, gC: mixc(p.gC, p.gB, 0.45) }))] : [], // cured bluestem on the banks
  };
  const KIND = { // card width and how tall the plant stands relative to the spot height
    smartweed: { w: 1.2, h: 1.0 }, sedge: { w: 1.0, h: 1.15 }, millet: { w: 1.1, h: 1.05 }, bulrush: { w: 0.6, h: 1.6, planes: 2 }, cattail: { w: 0.9, h: 1.7 }, stubble: { w: 1.1, h: 1, planes: 2, light: 1.15 }, willow: { w: 0.8, h: 1.25 }, bankgrass: { w: 1.2, h: 1, light: 1.12 },
  };
  const W = Object.assign({ smartweed: 1, sedge: 0.6, millet: 0.2, bulrush: 0.3, cattail: 0.5, stubble: 0, willow: 0 }, SC.plants || {});
  const pick = (names) => { // weighted choice among the plant kinds this hunt uses
    let tot = 0; for (const n of names) tot += W[n] || 0;
    if (tot <= 0) return names.includes('sedge') || !names.includes('cattail') ? names[0] : 'sedge'; // a hunt with none of these: plain grass
    let x = R() * tot; for (const n of names) { x -= W[n] || 0; if (x <= 0) return n; } return names[names.length - 1];
  };
  const beds = { fg: {}, bg: {} };
  // Mac's stand: nothing on it, only low stems between you and him, and what grows behind him is drawn behind him
  const dogR = dog ? Math.hypot(dog.X, dog.Z) : 0, dogA = dog ? Math.atan2(dog.X, dog.Z) : 0;
  const byDog = (gx, gz) => { // 0: not near him, 1: behind him, 2: in front of him, 3: on top of him
    if (!dog || gz < 0) return 0; const r = Math.hypot(gx, gz); if (Math.abs(Math.atan2(gx, gz) - dogA) > 0.13 + 0.3 / Math.max(1, r)) return 0;
    return r > dogR + 0.55 ? 1 : r < dogR - 0.55 ? 2 : 3;
  };
  const put = (layer, kind, x, z, h, y) => { const q = byDog(x, -z); if (q === 3 || (q === 2 && (h > 0.6 || R() < 0.6))) return; if (q === 2) h = Math.min(h, 0.34); if (q === 1) layer = 'bg'; (beds[layer][kind] = beds[layer][kind] || []).push([x, z, h * KIND[kind].h, y]); };
  const lane = (gx, gz, w) => gz > 1.0 && Math.abs(gx) < w + gz * 0.42; // the shooting lane out over the decoys
  // is this spot between you and something you need to see? (a decoy, or where the ducks land)
  const sights = keep.map((q) => { const d = Math.hypot(q.X, q.Z); return [Math.atan2(q.X, q.Z), d, Math.atan(1.5 / d) + 0.02]; });
  const inSight = (gx, gz) => { const a = Math.atan2(gx, gz), r = Math.hypot(gx, gz); return sights.some(([b, d, w]) => r < d && Math.abs(a - b) < w + 0.25 / r); };
  if (timber) buildTimber({ groups, P, R, low, rng, coverageMips, view: V });
  if (river) buildRiver({ groups, P, p, R, low, rng, coverageMips, put, pick, lane, inSight, view: V, hide: SC.hide, timeU: sway.uTime });

  if (!river) {

  // the banks: plants along every edge of cover on the map, thickest where it's close enough to see them one by one
  if (!field && !timber) {
    const segs = []; let tot = 0;
    for (const L of V.contour(-0.3)) for (let i = 1; i < L.length; i++) {
      const [x0, z0] = L[i - 1], [x1, z1] = L[i], d = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2); if (d < 11 || d > 300) continue;
      tot += Math.hypot(x1 - x0, z1 - z0) / (1 + Math.pow(d / 42, 1.7)); segs.push([tot, x0, z0, x1, z1]);
    }
    const nBank = segs.length ? Math.min(low ? 2200 : 5200, Math.round(tot * (low ? 7 : 15))) : 0;
    for (let i = 0; i < nBank; i++) {
      const q = R() * tot; let a = 0, b = segs.length - 1; while (a < b) { const m = (a + b) >> 1; if (segs[m][0] < q) a = m + 1; else b = m; }
      const [, x0, z0, x1, z1] = segs[a], t = R(), X = lerp(x0, x1, t) + (R() - 0.5) * 9, Z = lerp(z0, z1, t) + (R() - 0.5) * 9, w = F(X, Z), r = Math.hypot(X, Z);
      if (r < 15 || w > 2.2 || (w > 0.2 && R() < 0.72)) continue; // a few stems stand out in the shallows
      const tall = 0.9 + 0.28 * swell(X, Z);
      if (w < -1.6 && R() < 0.75) put('bg', W.cattail > 0 && R() < 0.8 ? 'cattail' : pick(['bulrush', 'cattail', 'sedge']), X, -Z, lerp(1.1, 1.75, R()) * tall);
      else put('bg', pick(['sedge', 'millet', 'smartweed']), X, -Z, lerp(0.75, 1.5, R()) * tall * (w > 0 ? 0.7 : 1));
    }
  }
  // the hide: cattails behind you, a thick mixed bed all round the kayak with a lane open in front
  if (!field && !timber) for (let i = 0; i < (low ? 260 : 520); i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(3, 18, Math.pow(R(), 0.7));
    const gx = Math.sin(az) * r, gz = Math.cos(az) * r;
    if (gz > 0 || (r > 6 && F(gx, gz) > 0.5)) continue;
    put(r < 9 ? 'fg' : 'bg', W.cattail > 0 ? 'cattail' : pick(['smartweed', 'millet', 'sedge']), gx, -gz, lerp(0.9, 1.5, R()));
  }
  const nHide = field ? 0 : Math.round((low ? 1000 : 2100) * (SC.hide || 1));
  for (let i = 0; i < nHide; i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(0.55, 15, Math.pow(R(), 1.35));
    const gx = Math.sin(az) * r * 1.15, gz = Math.cos(az) * r, w = F(gx, gz);
    const u = (gz - 1.35) / 2.2; if (Math.abs(u) < 1 && Math.abs(gx) < 0.42 * Math.sqrt(1 - u * u) + 0.45) continue; // keep clear of the kayak
    if (r < 1.4 && gz > -0.3) continue; // nothing right in your face
    if (r > 5.5 && w > 0.4 && (w > 3.5 || R() < 0.8)) continue; // the marsh ends where the map says it does
    let h = lerp(0.7, 1.3, R()) * (r < 3 ? 0.65 : 1), kind; // shorter right beside you so it frames the view
    if (lane(gx, gz, 0.7) && r < 9) { // shorter cover off the bow: it still stays below the decoys
      if (gz > 6.5 || gz < 1.4) continue;
      if (gz < 4.2 && Math.abs(gx) < 0.75) continue; // keep the bow of the kayak in sight
      h = lerp(0.32, 0.6, R()) * (0.75 + gz * 0.05); kind = pick(['sedge', 'smartweed', 'millet']);
    } else if (gz > 0 && inSight(gx, gz)) { if (R() < 0.5) continue; h = lerp(0.3, 0.55, R()); kind = pick(['sedge', 'smartweed', 'millet']); } // cut down where it would hide a decoy
    else kind = pick(['smartweed', 'sedge', 'millet', 'bulrush']);
    put(r < 8 ? 'fg' : 'bg', kind, gx, -gz, h);
  }
  } // end of the marsh layout
  for (const layer of ['bg', 'fg']) for (const kind in beds[layer]) {
    const spots = beds[layer][kind], texs = T[kind], k = KIND[kind];
    const near = layer === 'fg', light = (near ? 0.82 : 0.8) * (k.light || 1);
    texs.forEach((tex, ti) => { // split the spots between the painted variants
      const part = spots.filter((_, j) => j % texs.length === ti);
      if (part.length) groups[layer].add(cardField(tex, part, R, { width: k.w, planes: k.planes || (near ? 4 : 3), flare: near ? 0.35 : 0.25, light }));
    });
  }

  if (field) {
    buildCornField({ R, low, bg: groups.bg, fg: groups.fg, sway, mips: coverageMips, renderer: bgR, view: V, inSight, byDog,
      light: { hemiSky: c3(P.mid).lerp(new THREE.Color(1, 1, 1), 0.35), hemiGround: c3(P.marsh).multiplyScalar(0.6), hemiI: 1.9 * P.amb, sunCol: c3(P.sunCol), sunI: P.sunI, sunDir } });
  }

  // shelf ice: a skim of ice out from the bank, and a few broken pans floating where you paddled in
  if (ice > 0) {
    // one flat sheet on rings around you, cut away where the map has open water or cover
    const NA = low ? 260 : 420, NR = low ? 90 : 150, pos = [], hold = [], idx = [], sk = c3(P.mid);
    const cEdge = new THREE.Color(0.36, 0.4, 0.44), cIn = new THREE.Color(0.8, 0.83, 0.86).lerp(new THREE.Color(1.02, 1.03, 1.05), snow).lerp(sk, 0.12);
    const [mx, my] = [V.pose.x, V.pose.y];
    for (let j = 0; j <= NR; j++) for (let i = 0; i < NA; i++) {
      const az = i / NA * Math.PI * 2, r = 2 + 398 * (Math.exp(4.4 * j / NR) - 1) / (Math.exp(4.4) - 1), X = Math.sin(az) * r, Z = Math.cos(az) * r;
      const jag = 0.5 * Math.sin(X * 1.7 + mx) * Math.sin(Z * 1.9 + my) + 0.35 * Math.sin(X * 4.1 + Z * 2.3);
      pos.push(X, 0.03, -Z); hold.push(Math.min(-V.open(X, Z), r - 4.6 - (Z > 0 && Math.abs(X) < 2.6 + Z * 0.2 && Z < 14 ? 11 : 0)) + jag); // you broke a pocket for the kayak, and a way out of it
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) {
      const a = j * NA + i, b = j * NA + (i + 1) % NA, c = a + NA, d = b + NA; if (Math.max(hold[a], hold[b], hold[c], hold[d]) < 0) continue;
      const X = pos[a * 3], Z = -pos[a * 3 + 2]; if (F(X, Z) < -9) continue; idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('hold', new THREE.Float32BufferAttribute(hold, 1)); g.setIndex(idx);
    // drawn after the water and nudged toward the camera, so it never flickers through the water far off
    const iceMat = new THREE.MeshBasicMaterial({ map: iceTex(), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 });
    g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 * 2 }, (_, i) => pos[(i >> 1) * 3 + (i % 2 ? 2 : 0)] / 9), 2));
    iceMat.onBeforeCompile = (sh) => { // hold: yards in from the edge of the ice. A dark wet rim, then snow-dusted ice
      sh.uniforms.uEdge = { value: cEdge }; sh.uniforms.uIn = { value: cIn };
      sh.vertexShader = 'attribute float hold; varying float vHold;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHold = hold;');
      sh.fragmentShader = 'uniform vec3 uEdge; uniform vec3 uIn; varying float vHold;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n if (vHold < 0.0) discard;\n diffuseColor.rgb *= mix(mix(uEdge, uIn, 0.35 * smoothstep(0.0, 0.9, vHold)), uIn, smoothstep(0.7, 2.2, vHold));');
    };
    const iceMesh = new THREE.Mesh(g, iceMat);
    iceMesh.frustumCulled = false; iceMesh.renderOrder = 1; groups.bg.add(iceMesh);
    // broken pans: flat, jagged slabs a foot or two across, out of the shooting lane
    const pans = [], panTex = iceTex();
    for (let i = 0; i < (low ? 30 : 70) * ice; i++) {
      const az = (R() - 0.5) * Math.PI * 2, r = lerp(1.8, 16, Math.pow(R(), 0.8)), gx = Math.sin(az) * r, gz = Math.cos(az) * r;
      if ((lane(gx, gz, 0.7) && gz > 4.2) || F(gx, gz) < -2) continue; const u = (gz - 1.35) / 2.2; if (Math.abs(u) < 1 && Math.abs(gx) < 0.5) continue;
      const n = 5 + (R() * 3 | 0), rad = lerp(0.15, 0.5, R()), shape = new THREE.Shape();
      for (let k = 0; k < n; k++) { const a = k / n * 6.28 + R() * 0.5, rr = rad * (0.6 + R() * 0.5); k ? shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      const pg = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }); pg.rotateX(-Math.PI / 2); pg.translate(gx, -0.005, -gz);
      pans.push(pg);
    }
    if (pans.length) {
      let n = 0; pans.forEach((q) => { n += q.attributes.position.count; });
      const merged = new THREE.BufferGeometry(), P3 = new Float32Array(n * 3), N3 = new Float32Array(n * 3), U2 = new Float32Array(n * 2); let o = 0;
      for (const q of pans) { const ng = q.index ? q.toNonIndexed() : q; P3.set(ng.attributes.position.array, o * 3); N3.set(ng.attributes.normal.array, o * 3); U2.set(ng.attributes.uv.array.map((v) => v * 0.8), o * 2); o += ng.attributes.position.count; }
      merged.setAttribute('position', new THREE.BufferAttribute(P3, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(N3, 3)); merged.setAttribute('uv', new THREE.BufferAttribute(U2, 2));
      { const pm = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: new THREE.Color(0.74, 0.77, 0.8), map: panTex })); pm.renderOrder = 1; groups.bg.add(pm); }
    }
  }

  // falling snow: flakes drifting down around you on the wind (drawn in front of the birds)
  flakes = null;
  if (SC.snowfall > 0) {
    const n = Math.round((low ? 1000 : 2600) * clamp(SC.snowfall, 0, 1)), pos = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = R() * 6.28, r = 3 + Math.sqrt(R()) * 30; pos.set([Math.sin(a) * r, R() * 22, -Math.cos(a) * r], i * 3); ph[i] = R() * 100; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: sway.uTime, uWind: sway.uWind, uStr: sway.uStr, uScale: { value: 300 } },
      vertexShader: `attribute float phase; uniform float uTime; uniform vec2 uWind; uniform float uStr; uniform float uScale; varying float vA;
        void main(){
          vec3 p = position; float t = uTime + phase;
          p.y = mod(p.y - t * 1.1, 22.0) - 1.0;                                   // about a yard a second, looping
          p.xz += uWind * mod(t * (0.6 + uStr), 40.0) - uWind * 20.0;             // carried along on the wind
          p.x += sin(t * 1.3 + phase) * 0.35; p.z += cos(t * 1.1 + phase * 1.7) * 0.35; // and tumbling
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * 0.11 / -mv.z, 1.5, 9.0);
          vA = smoothstep(0.0, 1.5, p.y + 0.5) * smoothstep(40.0, 15.0, -mv.z);  // melt at the water, fade far off
        }`,
      fragmentShader: `varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.15, length(d)) * vA * 0.9; gl_FragColor = vec4(vec3(0.96, 0.97, 1.0) * a, a); }`,
      transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false,
    });
    flakes = new THREE.Points(g, m); flakes.frustumCulled = false; flakes.renderOrder = 5;
    W3.flakeMat = m; groups.fg.add(flakes);
  } else W3.flakeMat = null;

  // the kayak: you sit in the cockpit, the bow points out at the decoys
  {
    const deckGeo = kayakGeo('deck'), { half, sheer } = deckGeo.userData, tex = kayakTex();
    const spec = new THREE.Color(0.16, 0.17, 0.18), dark = new THREE.MeshPhongMaterial({ color: c3([26, 27, 22]), specular: new THREE.Color(0.05, 0.05, 0.05), shininess: 12 });
    const hull = new THREE.Mesh(kayakGeo('hull'), new THREE.MeshPhongMaterial({ color: c3([62, 66, 42]), specular: spec, shininess: 24, side: THREE.DoubleSide }));
    const deck = new THREE.Mesh(deckGeo, new THREE.MeshPhongMaterial({ map: tex, color: new THREE.Color(0.78, 0.78, 0.76), specular: spec, shininess: 22 }));
    // the rolled edge where deck and hull meet, and the bow's carry handle
    const rim = (sd) => { const pts = []; for (let i = 0; i <= 40; i++) { const q = -Math.cos(i / 40 * Math.PI) * 0.997; pts.push(new THREE.Vector3(sd * half(q), sheer(q) + 0.002, q * 2.1)); } return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.013, 6); };
    const kayak = new THREE.Group(); kayak.add(hull, deck, new THREE.Mesh(rim(1), dark), new THREE.Mesh(rim(-1), dark));
    const y = (z, up) => sheer(z / 2.1) + 0.085 * Math.pow(half(z / 2.1) / 0.43, 0.6) + up;
    const handle = new THREE.CatmullRomCurve3([[-0.055, -1.78, 0], [-0.05, -1.8, 0.035], [0, -1.81, 0.05], [0.05, -1.8, 0.035], [0.055, -1.78, 0]].map(([x, z, u]) => new THREE.Vector3(x, y(z, u), z)));
    kayak.add(new THREE.Mesh(new THREE.TubeGeometry(handle, 16, 0.011, 6), dark));
    // you sit near the stern; most of the boat is out in front of you
    kayak.position.set(0, 0.2, -1.35);
    groups.fg.add(kayak);
    W3.kayak = kayak;
  }

  W3.sunDir = sunDir;
  lit = -1; W3.progress(0);
  resizeRenderers();
};

// how far along the hunt is, 0 to 1: before sunrise it gets lighter, and fog slowly thins out
const FOG = [6, 62], FOG_END = [14, 110];
let lit = -1;
W3.progress = function (k) {
  if (!scene || (skyName !== 'first' && skyName !== 'fog') || Math.abs(k - lit) < 0.004) return; lit = k;
  if (skyName === 'fog') {
    scene.fog.near = lerp(FOG[0], FOG_END[0], k); scene.fog.far = lerp(FOG[1], FOG_END[1], k);
    waterMat.uniforms.uFogNear.value = scene.fog.near; waterMat.uniforms.uFogFar.value = scene.fog.far; return;
  }
  const A = PAL.first, B = PAL.dawn, e = Math.pow(k, 1.1), L = W3.lights, m = (key) => mixc(A[key], B[key], e);
  Object.assign(P, { zen: m('zen'), mid: m('mid'), hz: m('hz'), glow: m('glow'), mist: m('mist'), deep: m('deep') });
  P.sun.el = lerp(A.sun.el, B.sun.el, e);
  const U = L.skyU; U.uZen.value.copy(v3(P.zen)); U.uMid.value.copy(v3(P.mid)); U.uHz.value.copy(v3(P.hz)); U.uGlow.value.copy(v3(P.glow)); U.uSun.value.y = P.sun.el;
  skyMat.uniforms.uLit.value.copy(v3(m('cloudLit'))); skyMat.uniforms.uDark.value.copy(v3(m('cloudDark')));
  waterMat.uniforms.uDeep.value.copy(v3(P.deep)); waterMat.uniforms.uFog.value.copy(v3(P.mist)); scene.fog.color.copy(c3(P.mist));
  for (const h of L.hemi) h.intensity = L.hemiI * lerp(0.5, 1.45, e); for (const s of L.sun) s.intensity = L.sunI * lerp(0.5, 4, e);
  plantSun.uTop.value = 0.42 * P.sunI * lerp(0.5, 4, e); plantSun.uBack.value = lerp(0.25, 1.4, e);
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
  const pr = (W3.quality === 'low' ? Math.min(1, DPRv) : DPRv) * resK;
  for (const r of [bgR, fgR]) { r.setPixelRatio(pr); r.setSize(Wpx, Hpx, false); }
  if (reflRT) reflRT.setSize(Math.round(Wpx * pr * 0.5), Math.round(Hpx * pr * 0.5));
  camera.aspect = Wpx / Hpx;
  // keep about the same horizontal view in portrait and landscape: narrower vertical fov when wide
  const hfov = Wpx < Hpx ? 62 : 80;
  camera.fov = clamp(2 * Math.atan(Math.tan(hfov * DEG / 2) / camera.aspect) / DEG, 34, 70);
  camera.updateProjectionMatrix();
  if (W3.flakeMat) W3.flakeMat.uniforms.uScale.value = (Hpx / 2) / Math.tan(camera.fov * DEG / 2) * pr;
}
// Phones that can't keep up: if frames keep coming slower than about 40 a second, draw the scene a little
// smaller (down to 60%) instead of letting the game stutter. If drawing smaller doesn't help, the phone is holding
// the frame rate down on purpose (battery saver does this), so go back to full size and leave it alone.
let resK = 1, slowMs = 0, watching = true, fpsN = 0, fpsSum = 0, fpsLast = 0;
function watchSpeed() {
  if (!watching) return;
  const now = performance.now(), d = now - fpsLast; fpsLast = now;
  if (d <= 0 || d > 250) return; // tab was hidden, or a hunt was being built
  fpsN++; fpsSum += d;
  if (fpsN < 90) return;
  const ms = fpsSum / fpsN; fpsN = 0; fpsSum = 0;
  if (slowMs && ms > slowMs * 0.94) { watching = false; if (resK > 0.79) resK = 1; resizeRenderers(); return; } // the last step down didn't help
  slowMs = 0;
  if (ms > 25 && resK > 0.61) { slowMs = ms; resK = Math.max(0.6, resK * 0.8); resizeRenderers(); }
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
  sway.uTime.value = t; watchSpeed();
  if (skyMat && skyMat.uniforms.uTime) skyMat.uniforms.uTime.value = t;
  if (waterMat) { waterMat.uniforms.uTime.value = t; waterMat.uniforms.uCam.value.copy(camera.position); }
  if (W3.kayak) W3.kayak.rotation.z = Math.sin(t * 0.8) * 0.01;
  if (reflRT && waterMesh) renderReflection();
  bgR.render(scene, camera);
};
W3.renderFg = function () { if (fgScene) fgR.render(fgScene, camera); };
W3.clearFg = function () { if (fgR) fgR.clear(); };

W3.applyCam = applyCam;
window.World3D = W3;