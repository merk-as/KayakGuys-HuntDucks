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
  dawn: { zen: [58, 70, 98], mid: [138, 132, 144], hz: [226, 196, 164], glow: [252, 220, 180], sun: { az: 0.36, el: 0.03 },
    cloudLit: [236, 196, 168], cloudDark: [92, 94, 112], cover: 0.55,
    mist: [196, 176, 164], marsh: [112, 98, 72], deep: [26, 30, 38], glitter: [255, 226, 180],
    hillFar: [120, 112, 122], gA: [92, 96, 52], gB: [168, 138, 88], gC: [34, 34, 22], mixG: 0.45,
    sunCol: [255, 206, 160], amb: 0.8, sunI: 1.2 },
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

// marsh grass and cattails seen from across the water: a strip of thin blades and seed heads
function grassTex(seed, p) {
  const R = rng(seed);
  const t = canvasTex(1024, 128, (g, w, h) => {
    for (let i = 0; i < 3400; i++) {
      const x = R() * w, bh = h * (0.3 + R() * 0.68), lean = (R() - 0.5) * 14;
      blade(g, x, h, x + lean, h - bh, lean * 0.3, 1.4 + R() * 2.4, rgb(p.gC), bladeCol(R, p));
    }
    for (let i = 0; i < 110; i++) { // cattail heads
      const x = R() * w, y = h * (0.04 + R() * 0.3);
      g.strokeStyle = rgb(mixc(p.gB, p.gA, 0.5), 0.8); g.lineWidth = 1; g.beginPath(); g.moveTo(x, h); g.lineTo(x, y); g.stroke();
      g.fillStyle = rgb([70, 50, 34]); g.fillRect(x - 1.5, y + 3, 3, 9);
    }
  }, true);
  t.wrapT = THREE.ClampToEdgeWrapping; // or the solid base bleeds onto the tips as a line along the top
  t.mipmaps = coverageMips(t.image); t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}


// ---------------------------------------------------------------------
//  Reeds and cattails: instanced blades that sway in the wind
// ---------------------------------------------------------------------
const sway = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uStr: { value: 0.6 } };
function swayMat(opts, shadeBase) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ side: THREE.DoubleSide }, opts));
  m.onBeforeCompile = (sh) => {
    // plant cards: darker low down, where the clump shades itself
    if (shadeBase) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.02, 0.75, vMapUv.y));');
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
// cattail and bulrush stand for the bank: tall blades, round stems and brown heads
function reedCard(seed, p) {
  const R = rng(seed);
  return alphaTex(512, (g, S) => {
    for (let i = 0; i < 70; i++) {
      const x0 = S * (0.5 + (R() - 0.5) * 0.6), h = S * (0.55 + R() * 0.43), lean = (R() - 0.5) * S * 0.22;
      blade(g, x0, S, x0 + lean, S - h, lean * 0.4, 4 + R() * 6, rgb(p.gC), bladeCol(R, p, 0.95));
    }
    for (let i = 0; i < 9; i++) { // cattail stalks with their heads
      const x = S * (0.5 + (R() - 0.5) * 0.6), top = S * (0.04 + R() * 0.2), lean = (R() - 0.5) * 10;
      g.strokeStyle = rgb(mixc(p.gB, p.gA, 0.4), 0.8); g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, S); g.lineTo(x + lean, top); g.stroke();
      g.fillStyle = rgb([78, 54, 36], 0.8 + R() * 0.3); g.beginPath(); g.ellipse(x + lean * 0.95, top + 30, 6.5, 26, lean * 0.004, 0, 7); g.fill();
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
// hardstem bulrush: straight grey-green round stems with small brown spikelets near the top
function bulrushCard(seed, p) {
  const R = rng(seed);
  return alphaTex(256, (g, S) => {
    for (let i = 0; i < 46; i++) {
      const x = S * (0.5 + (R() - 0.5) * 0.4), top = S * (0.02 + R() * 0.3), lean = (R() - 0.5) * 18;
      blade(g, x, S, x + lean, top, 0, 2.5 + R() * 1.5, rgb(p.gC), rgb(mixc([70, 82, 56], p.gB, R() * 0.3), 0.8 + R() * 0.3));
      if (R() < 0.6) { g.fillStyle = rgb([104, 74, 46], 0.8 + R() * 0.3); g.beginPath(); g.ellipse(x + lean * 0.85 + 3, top + S * 0.08, 3, 6, 0.3, 0, 7); g.fill(); }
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
      for (let k = 0; k < 14; k++) { // the head droops over from the top of the stalk
        const t = k / 13, hx = tx + dir * t * 26, hy = top + 10 + t * t * 70;
        g.fillStyle = rgb([[96, 66, 58], [118, 88, 62], [80, 58, 50]][(R() * 3) | 0], 0.85 + R() * 0.3);
        g.beginPath(); g.ellipse(hx + (R() - 0.5) * 8, hy, 5 + R() * 3, 8 + R() * 4, dir * 0.4, 0, 7); g.fill();
      }
    }
  });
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
// spots: [x, z, height] in three coordinates
function cardField(tex, spots, R, opts = {}) {
  const geo = clumpGeo(opts.planes || 3, opts.flare == null ? 0.25 : opts.flare);
  const mat = swayMat({ map: tex, alphaTest: 0.45, alphaToCoverage: true, color: new THREE.Color(1, 1, 1).multiplyScalar(opts.light || 1) }, true);
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  const wk = opts.width || 1.0, tint = opts.tint == null ? 0.22 : opts.tint;
  spots.forEach(([x, z, h], i) => {
    v.set(x, opts.y == null ? -0.03 : opts.y, z); q.setFromEuler(new THREE.Euler(0, R() * 6.28, 0));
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
let reflRT = null, mirrorCam = null, waterMesh = null;
const texM = new THREE.Matrix4();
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
  waterMesh.visible = false;
  bgR.setRenderTarget(reflRT); bgR.clear(); bgR.render(scene, mirrorCam);
  bgR.autoClear = false; bgR.render(fgScene, mirrorCam); bgR.autoClear = true;
  bgR.setRenderTarget(null);
  waterMesh.visible = true;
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
// scene (optional, from the hunt file): { water: 'pond' | 'marsh' | 'big', season: 0..1, plants: { smartweed, sedge, millet, bulrush, cattail }, hide: 1 }
W3.build = function (name, seed = 7, sceneCfg = null) {
  skyName = PAL[name] ? name : 'dawn'; P = PAL[skyName];
  const SC = Object.assign({ water: 'marsh' }, sceneCfg || {});
  SC.k = { pond: 0.6, marsh: 1, big: 1.8 }[SC.water] || 1; // how far away the bank is
  for (const k in groups) { disposeGroup(groups[k]); }
  groups = { bg: new THREE.Group(), fg: new THREE.Group() };
  scene.clear(); fgScene.clear();
  scene.add(groups.bg); fgScene.add(groups.fg);
  const R = rng(seed);
  const low = W3.quality === 'low';

  // sun direction (three frame) from the palette's azimuth / elevation
  const sunDir = new THREE.Vector3(Math.sin(P.sun.az) * Math.cos(P.sun.el), Math.sin(Math.max(P.sun.el, 0.05)), -Math.cos(P.sun.az) * Math.cos(P.sun.el)).normalize();
  const skyU = { uZen: { value: v3(P.zen) }, uMid: { value: v3(P.mid) }, uHz: { value: v3(P.hz) }, uGlow: { value: v3(P.glow || [0, 0, 0]) }, uHasGlow: { value: P.glow ? 1 : 0 }, uSun: { value: new THREE.Vector2(P.sun.az, P.sun.el) } };

  // haze: the far marsh fades into the horizon colour
  const mist = c3(P.mist);
  scene.fog = new THREE.Fog(mist, skyName === 'overcast' ? 40 : 70, skyName === 'overcast' ? 650 : 950);
  fgScene.fog = scene.fog;

  // light: mostly soft skylight, a little sun
  const hemi = new THREE.HemisphereLight(c3(P.mid).lerp(new THREE.Color(1, 1, 1), 0.35), c3(P.marsh).multiplyScalar(0.6), 1.9 * P.amb);
  const sun = new THREE.DirectionalLight(c3(P.sunCol), P.sunI);
  sun.position.copy(sunDir).multiplyScalar(100);
  groups.bg.add(hemi, sun);
  groups.fg.add(hemi.clone(), sun.clone());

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
  {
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

  // shoreline: open water ahead, the far bank at 150-260 yd, marsh close in behind and beside the blind
  const shore = (az) => { // distance to the bank in yards for a game azimuth (0 = ahead)
    const a = Math.abs(az);
    const ahead = 150 + 40 * Math.sin(az * 3 + 0.7) + 20 * Math.sin(az * 7);
    const side = 60 + 20 * Math.sin(az * 5 + 2);
    return (a < 1.2 ? lerp(ahead, side, Math.pow(a / 1.2, 2)) : lerp(side, 14, clamp((a - 1.2) / 1.2, 0, 1))) * (a < 1.9 ? SC.k : lerp(SC.k, 1, clamp((a - 1.9) / 0.5, 0, 1)));
  };
  W3.shore = shore;

  // marsh flats beyond the bank
  {
    const cols = [], cA = c3(P.marsh), cB = c3(P.gA), cC = c3(P.gC);
    const segA = 180, segR = 18, pos = [], idx = [];
    for (let j = 0; j <= segR; j++) for (let i = 0; i <= segA; i++) {
      const az = (i / segA - 0.5) * Math.PI * 2, t = j / segR;
      const r0 = shore(az) - 4, r = lerp(r0, 1200, Math.pow(t, 1.6));
      const y = 0.15 + t * t * 5 + Math.sin(az * 9 + j) * 0.4 * t;
      pos.push(Math.sin(az) * r, y, -Math.cos(az) * r);
      const c = cA.clone().lerp(R() > 0.5 ? cB : cC, R() * 0.5); cols.push(c.r, c.g, c.b);
      if (j < segR && i < segA) { const k = j * (segA + 1) + i; idx.push(k, k + 1, k + segA + 1, k + 1, k + segA + 2, k + segA + 1); }
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); gg.setIndex(idx); gg.computeVertexNormals();
    groups.bg.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  // the far marsh: bands of grass fading into the haze
  for (const [r, h, sd, rep] of [[900, 8, 41, 60], [560, 6, 42, 44]]) {
    const tex = grassTex(sd, P); tex.repeat.set(rep, 1);
    const g = new THREE.CylinderGeometry(r, r, h, 160, 1, true); g.translate(0, h / 2 - 0.5, 0);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, side: THREE.BackSide, alphaTest: 0.5 })));
  }
  // the marsh edge: bands of grass along the bank, so the shore reads as a wall of marsh
  for (const [off, h, sd] of [[16, 4.6, 31], [5, 3.4, 32]]) {
    const segs = 360, pos = [], uv = [], idx = [];
    let len = 0, prev = null;
    for (let i = 0; i <= segs; i++) {
      const az = (i / segs - 0.5) * Math.PI * 2, r = shore(az) + off;
      const x = Math.sin(az) * r, z = -Math.cos(az) * r;
      if (prev) len += Math.hypot(x - prev[0], z - prev[1]); prev = [x, z];
      const u = len / (h * 8);
      pos.push(x, -0.3, z, x, h, z); uv.push(u, 0, u, 1);
      if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: grassTex(sd, P), side: THREE.DoubleSide, alphaTest: 0.5 })));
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
      uDeep: { value: v3(P.deep) }, uShoreCol: { value: v3(P.gC).lerp(v3(P.marsh), 0.4) }, uGlit: { value: v3(P.glitter || [0, 0, 0]) }, uHasGlit: { value: P.glitter ? 1 : 0 },
      uFog: { value: v3(P.mist) }, uFogNear: { value: scene.fog.near }, uFogFar: { value: scene.fog.far },
      uWind: { value: sway.uWind.value }, uStr: sway.uStr,
      tRefl: { value: reflRT ? reflRT.texture : null }, uTexM: { value: texM }, uHasRefl: { value: useRefl ? 1 : 0 },
    }),
    vertexShader: `uniform mat4 uTexM; varying vec3 vW; varying vec4 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vP = uTexM * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW; varying vec4 vP;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uDeep; uniform vec3 uShoreCol; uniform vec3 uGlit; uniform float uHasGlit;
      uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform vec2 uWind; uniform float uStr;
      uniform sampler2D tRefl; uniform float uHasRefl;
      ${SKY_GLSL}
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      vec2 ripple(vec2 p){
        vec2 w = normalize(uWind + vec2(1e-4)); vec2 g = vec2(0.0);
        for (int i = 0; i < 5; i++) { float fi = float(i); float a = (fi - 2.0) * 0.45;
          vec2 d = vec2(w.x*cos(a) - w.y*sin(a), w.x*sin(a) + w.y*cos(a)); float k = 2.2 + fi * 1.9;
          g += d * cos(dot(d, p) * k - uTime * (1.6 + fi * 0.5) + fi * 1.7) * (0.05 / (1.0 + fi * 0.6)); }
        vec2 q = p * 2.4 + w * uTime * 0.6; float e = 0.12; float a0 = nz(q);
        g += vec2(nz(q + vec2(e, 0.0)) - a0, nz(q + vec2(0.0, e)) - a0) / e * 0.06;
        vec2 q2 = p * 0.35 + w * uTime * 0.08; float b0 = nz(q2);   // wind patches: some water rougher than the rest
        float patchy = 0.45 + 0.9 * smoothstep(0.3, 0.8, b0);
        return g * patchy * (0.5 + uStr * 0.6);
      }
      void main(){
        vec3 V = vW - uCam; float dist = length(V); V /= dist;
        vec2 g = ripple(vW.xz) * clamp(1.0 - dist / 420.0, 0.15, 1.0);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 Rf = reflect(V, N); Rf.y = max(Rf.y, 0.002);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
        vec3 refl;
        if (uHasRefl > 0.5) {
          vec4 pr = vP; pr.xy += g * 0.35 * pr.w;
          refl = pow(max(texture2DProj(tRefl, pr).rgb, vec3(0.0)), vec3(1.0 / 2.2));
        } else {
          refl = skyCol(Rf);
          float bank = smoothstep(0.075, 0.012, Rf.y) * smoothstep(25.0, 140.0, dist);
          refl = mix(refl, uShoreCol, bank * 0.8);
        }
        vec3 c = mix(uDeep, refl * 0.92, clamp(fres + 0.22, 0.0, 1.0));
        if (uHasGlit > 0.5) { float s = pow(max(dot(Rf, uSunDir), 0.0), 220.0); c += uGlit * s * 0.9; }
        c = mix(c, uFog, smoothstep(uFogNear, uFogFar, dist) * 0.8);
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
  waterMesh = new THREE.Mesh(new THREE.CircleGeometry(1300, 120), waterMat);
  waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.y = 0;
  groups.bg.add(waterMesh);

  // ---- the marsh plants ----
  // Each hunt can set its own mix (scene.plants) and season (scene.season: 0 green .. 1 brown).
  const p = Object.assign({}, P, SC.season == null ? {} : { mixG: SC.season });
  const pDry = Object.assign({}, P, { mixG: 0.85 }); // the cut grass on the kayak is cured and tan
  const T = {
    sedge: [grassCard(61, p), grassCard(62, p)], cattail: [reedCard(63, p)], smartweed: [smartweedCard(64, p), smartweedCard(66, p)],
    bulrush: [bulrushCard(65, p)], millet: [milletCard(67, p)],
  };
  const KIND = { // card width and how tall the plant stands relative to the spot height
    smartweed: { w: 1.2, h: 1.0 }, sedge: { w: 1.0, h: 1.15 }, millet: { w: 1.1, h: 1.05 }, bulrush: { w: 0.6, h: 1.6, planes: 2 }, cattail: { w: 0.9, h: 1.7 },
  };
  const W = Object.assign({ smartweed: 1, sedge: 0.6, millet: 0.2, bulrush: 0.3, cattail: 0.5 }, SC.plants || {});
  const pick = (names) => { // weighted choice among the plant kinds this hunt uses
    let tot = 0; for (const n of names) tot += W[n] || 0;
    if (tot <= 0) return names[0];
    let x = R() * tot; for (const n of names) { x -= W[n] || 0; if (x <= 0) return n; } return names[names.length - 1];
  };
  const beds = { fg: {}, bg: {} };
  const put = (layer, kind, x, z, h) => { (beds[layer][kind] = beds[layer][kind] || []).push([x, z, h * KIND[kind].h]); };

  const nBank = low ? 2200 : 5000;
  for (let i = 0; i < nBank; i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = shore(az) + (R() - 0.45) * 16;
    const tall = 0.75 + 0.35 * Math.sin(az * 11 + 1.3) * Math.sin(az * 4.7) + 0.15 * Math.sin(az * 37); // stands of taller cover along the bank
    if (r < 22) continue; // the near marsh is the hide's job (it is drawn in front of the birds)
    if (R() < 0.55) put('bg', 'cattail', Math.sin(az) * r, -Math.cos(az) * r, lerp(1.3, 2.2, R()) * tall);
    else { const r2 = r - 2 - R() * 6; put('bg', pick(['sedge', 'millet', 'smartweed']), Math.sin(az) * r2, -Math.cos(az) * r2, lerp(1.2, 2.0, R()) * tall); }
  }
  // points of marsh well off to the sides (kept out of the shooting lane so they never hide birds)
  for (const [gx0, gz0, gr] of [[-70, 120, 12], [85, 140, 15], [-115, 40, 10], [120, 60, 11]]) {
    const gx = gx0 * SC.k, gz = gz0 * SC.k;
    for (let i = 0; i < (low ? 120 : 260); i++) {
      const a = R() * 6.28, rr = Math.sqrt(R()) * gr, x = gx + Math.cos(a) * rr, z = -(gz + Math.sin(a) * rr * 0.6);
      if (rr < gr * 0.65) put('bg', pick(['cattail', 'bulrush']), x, z, lerp(1.1, 1.6, R()));
      else put('bg', pick(['sedge', 'smartweed', 'millet']), x, z, lerp(0.9, 1.4, R()));
    }
  }
  // the hide: cattails behind you, a thick mixed bed all round the kayak with a lane open in front
  const lane = (gx, gz, w) => gz > 1.0 && Math.abs(gx) < w + gz * 0.42; // the shooting lane out over the decoys
  for (let i = 0; i < (low ? 260 : 520); i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(3, 18, Math.pow(R(), 0.7));
    const gx = Math.sin(az) * r, gz = Math.cos(az) * r;
    if (gz > 0) continue;
    put(r < 9 ? 'fg' : 'bg', 'cattail', gx, -gz, lerp(0.9, 1.5, R()));
  }
  const nHide = Math.round((low ? 1000 : 2100) * (SC.hide || 1));
  for (let i = 0; i < nHide; i++) {
    const az = (R() - 0.5) * Math.PI * 2, r = lerp(0.55, 15, Math.pow(R(), 1.35));
    const gx = Math.sin(az) * r * 1.15, gz = Math.cos(az) * r;
    const u = (gz - 1.35) / 2.2; if (Math.abs(u) < 1 && Math.abs(gx) < 0.42 * Math.sqrt(1 - u * u) + 0.45) continue; // keep clear of the kayak
    if (r < 1.4 && gz > -0.3) continue; // nothing right in your face
    let h = lerp(0.7, 1.3, R()) * (r < 3 ? 0.65 : 1), kind; // shorter right beside you so it frames the view
    if (lane(gx, gz, 0.7)) { // shorter cover off the bow: it still stays below the decoys
      if (gz > 6.5 || gz < 1.4) continue;
      if (gz < 4.2 && Math.abs(gx) < 0.75) continue; // keep the bow of the kayak in sight
      h = lerp(0.32, 0.6, R()) * (0.75 + gz * 0.05); kind = pick(['sedge', 'smartweed', 'millet']);
    } else kind = pick(['smartweed', 'sedge', 'millet', 'bulrush']);
    put(r < 8 ? 'fg' : 'bg', kind, gx, -gz, h);
  }
  // beds of cover out on the water, off to the sides of the spread
  for (const [bx0, bz0, br] of [[-38, 28, 9], [44, 36, 11], [-60, 70, 14], [58, 95, 12], [-24, 120, 10], [92, 40, 10], [-95, 45, 12]]) {
    const bx = bx0 * Math.min(SC.k, 1.4), bz = bz0 * Math.min(SC.k, 1.4);
    for (let i = 0; i < (low ? 70 : 150); i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * br; put('bg', pick(['smartweed', 'sedge', 'millet']), bx + Math.cos(a) * rr * 1.3, -(bz + Math.sin(a) * rr * 0.6), lerp(0.7, 1.3, R())); }
    for (let i = 0; i < (low ? 14 : 30); i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * br * 0.6; put('bg', pick(['bulrush', 'cattail']), bx + Math.cos(a) * rr, -(bz + Math.sin(a) * rr * 0.5), lerp(1.1, 1.5, R())); }
  }
  for (const layer of ['bg', 'fg']) for (const kind in beds[layer]) {
    const spots = beds[layer][kind], texs = T[kind], k = KIND[kind];
    const near = layer === 'fg', light = near ? 0.82 : 0.8;
    texs.forEach((tex, ti) => { // split the spots between the painted variants
      const part = spots.filter((_, j) => j % texs.length === ti);
      if (part.length) groups[layer].add(cardField(tex, part, R, { width: k.w, planes: k.planes || (near ? 4 : 3), flare: near ? 0.35 : 0.25, light }));
    });
  }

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
    // blind brush: clumps of cut marsh grass tucked along both gunwales and over the bow
    {
      const R2 = rng(99), n = low ? 90 : 170, kTex = [grassCard(71, pDry), grassCard(72, pDry), milletCard(73, pDry)];
      const spots = kTex.map(() => []);
      for (let i = 0; i < n; i++) {
        const onDeck = i % 7 === 0, side = i % 2 ? 1 : -1, u = onDeck ? -0.95 + R2() * 0.45 : R2() * 1.9 - 1; // along the hull, bow = -1
        const half = 0.42 * Math.sqrt(Math.max(0, 1 - u * u));
        const nearEye = u > 0.35; // beside the cockpit: keep it low so it frames the view instead of blocking it
        const x = onDeck ? (R2() - 0.5) * 0.25 : side * (half + 0.04), y = onDeck ? 0.07 : 0.04;
        const tilt = onDeck ? (R2() - 0.5) * 1.4 : -side * (0.6 + R2() * 0.6);
        const h = (onDeck ? 0.2 + R2() * 0.15 : 0.28 + R2() * 0.24) * (nearEye ? 0.7 : 1);
        spots[(R2() * kTex.length) | 0].push([x, y, u * 2.0, h, tilt, R2() * 6.28]);
      }
      kTex.forEach((tex, ti) => {
        const list = spots[ti]; if (!list.length) return;
        const mesh = new THREE.InstancedMesh(clumpGeo(3, 0.3), swayMat({ map: tex, alphaTest: 0.45, alphaToCoverage: true, color: new THREE.Color(0.85, 0.85, 0.85) }, true), list.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
        list.forEach(([x, y, z, h, tilt, rot], i) => {
          v.set(x, y, z); q.setFromEuler(new THREE.Euler((R2() - 0.5) * 0.3, rot, tilt, 'ZYX'));
          s.set(h * 1.1, h, h * 1.1); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
          const k = 0.85 + R2() * 0.3; mesh.setColorAt(i, c.setRGB(k, k, k));
        });
        mesh.frustumCulled = false; kayak.add(mesh);
      });
    }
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
  if (reflRT) reflRT.setSize(Math.round(Wpx * pr * 0.5), Math.round(Hpx * pr * 0.5));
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
  if (reflRT && waterMesh) renderReflection();
  bgR.render(scene, camera);
};
W3.renderFg = function () { if (fgScene) fgR.render(fgScene, camera); };
W3.clearFg = function () { if (fgR) fgR.clear(); };

W3.applyCam = applyCam;
window.World3D = W3;