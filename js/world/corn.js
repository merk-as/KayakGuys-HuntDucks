/* Corn: real 3D corn plants for the Flooded Field hunt.
 *
 * Modelled on photos of flooded standing and knocked-down corn in December: pale straw stalks with knobby
 * joints, long dry leaves that arch out and then hang, twist and curl at the tips, ears hanging down in
 * papery husks (some peeled back to show the kernels), broken tassels, combine-cut stubble, stalks lying
 * flat in the water, and leaf litter floating on it.
 *
 * Everything shares one painted texture atlas (leaves, stalk, husk, kernels), so a whole field of
 * plants is a handful of instanced draws. Far away the same plants are baked into flat cards (rendered
 * once from the 3D models) so the far edge of the field matches the corn right beside you.
 * Units are yards, like the rest of the world.
 */
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const css = (c, k = 1, a = 1) => `rgba(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))},${a})`;
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------------------------------------------------------------------
//  The atlas: 1024 x 1024, in columns (u ranges). v runs along each part, 0 = base.
// ---------------------------------------------------------------------
const AS = 1024, COL = 128, GUT = 3 / AS;
const colU = (i) => [i * COL / AS + GUT, (i + 1) * COL / AS - GUT];
export const ATLAS = {
  leaf: [colU(0), colU(1), colU(2), colU(3)], // four dry leaves: buff, tan, weathered grey, blotched brown
  stalk: colU(4), husk: colU(5), kernel: colU(6), sheath: colU(7),
};

// dry corn colours, picked off the reference photos (sunlit straw, buff, grey-brown, rot spots)
const WARM = new THREE.Color(1.08, 1.02, 0.92); // sunlit straw reads warmer than the painted greys
const STRAW = [214, 192, 146], BUFF = [196, 170, 122], TAN = [168, 138, 94], GREYB = [150, 136, 114], ROT = [98, 76, 50], PALE = [232, 220, 186];

function paintLeaf(g, x0, R, base, blot) {
  const H = AS, cx = x0 + COL / 2, hwMax = COL / 2 - 5;
  // outline: full width for most of the blade, tapering to a frayed tip; ragged, torn edges
  const hw = (t) => hwMax * (t < 0.06 ? lerp(0.62, 1, t / 0.06) : t < 0.62 ? 1 : Math.pow(Math.max(0, 1 - (t - 0.62) / 0.38), 0.75));
  const L = [], Rr = [];
  for (let y = 0; y <= H; y += 6) {
    const t = 1 - y / H; // canvas top = tip
    let a = hw(t), b = hw(t);
    a -= R() * 3 + (R() < 0.06 ? 8 + R() * 22 : 0) * (0.3 + t); b -= R() * 3 + (R() < 0.06 ? 8 + R() * 22 : 0) * (0.3 + t);
    L.push([cx - Math.max(1, a), y]); Rr.push([cx + Math.max(1, b), y]);
  }
  g.save();
  g.beginPath(); g.moveTo(L[0][0], L[0][1]); for (const p of L) g.lineTo(p[0], p[1]); for (let i = Rr.length - 1; i >= 0; i--) g.lineTo(Rr[i][0], Rr[i][1]); g.closePath();
  g.fillStyle = css(base); g.fill(); g.clip();
  // tone along the leaf: paler and greyer toward the weathered tip, warmer at the base
  const gr = g.createLinearGradient(0, H, 0, 0);
  gr.addColorStop(0, css(mixc(base, TAN, 0.35), 1, 0.7)); gr.addColorStop(0.35, css(base, 1, 0)); gr.addColorStop(0.75, css(mixc(base, GREYB, 0.4), 1, 0.4)); gr.addColorStop(1, css(GREYB, 0.95, 0.75));
  g.fillStyle = gr; g.fillRect(x0, 0, COL, H);
  // broad soft patches: sun-bleached and darker weathered streaks running along the leaf
  for (let i = 0; i < 26; i++) {
    const t = R(), y = H * (1 - t), off = (R() - 0.5) * 1.6 * hw(t);
    g.fillStyle = R() < 0.5 ? css(PALE, 1, 0.12 + R() * 0.14) : css(GREYB, 0.85, 0.1 + R() * 0.16);
    g.beginPath(); g.ellipse(cx + off, y, 4 + R() * 14, 30 + R() * 140, 0, 0, 7); g.fill();
  }
  // parallel veins converging on the tip
  for (let k = -18; k <= 18; k++) {
    if (k === 0) continue;
    g.strokeStyle = (k + 40) % 3 ? css(TAN, 0.8, 0.16 + R() * 0.1) : css(PALE, 1, 0.12 + R() * 0.1); g.lineWidth = 0.8 + R() * 0.7;
    g.beginPath();
    for (let y = H; y >= 0; y -= 32) { const t = 1 - y / H; const x = cx + (k / 19) * hw(t) + Math.sin(y * 0.01 + k) * 0.6; y === H ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  // the midrib: a pale rib with a fine shadow line beside it
  g.lineCap = 'round';
  for (const [col, w, dx] of [[mixc(ROT, TAN, 0.5), 2, 3.2], [PALE, 4.5 + R() * 1.5, 0]]) {
    g.strokeStyle = css(col, 1, col === PALE ? 0.85 : 0.35); g.lineWidth = w; g.beginPath();
    for (let y = H; y >= 0; y -= 16) { const t = 1 - y / H, x = cx + dx + Math.sin(y * 0.004) * 1.5, ww = 1 - t * 0.85; g.lineWidth = w * ww; y === H ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  // rot and mildew spots (rust and grey-black), stretched along the veins
  for (let i = 0; i < blot; i++) {
    const t = Math.pow(R(), 0.8), y = H * (1 - t), off = (R() - 0.5) * 1.7 * hw(t);
    g.fillStyle = R() < 0.7 ? css(ROT, 0.8 + R() * 0.4, 0.2 + R() * 0.35) : css([70, 66, 60], 1, 0.15 + R() * 0.25);
    g.beginPath(); g.ellipse(cx + off, y, 1.5 + R() * 5, 3 + R() * 16, (R() - 0.5) * 0.2, 0, 7); g.fill();
  }
  // shredded edges and a split tip
  g.globalCompositeOperation = 'destination-out'; g.strokeStyle = '#000';
  for (let i = 0; i < 3 + (R() * 4 | 0); i++) {
    const t0 = 0.55 + R() * 0.4, off = (R() - 0.5) * 1.4; g.lineWidth = 1.2 + R() * 1.6; g.beginPath();
    for (let t = t0; t <= 1.001; t += 0.02) { const x = cx + off * hw(t), y = H * (1 - t); t === t0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  g.restore();
}
function paintStalk(g, x0, R) {
  g.fillStyle = css(BUFF); g.fillRect(x0, 0, COL, AS);
  const gr = g.createLinearGradient(0, AS, 0, 0); // darker, greyer low down where it was wet
  gr.addColorStop(0, css([92, 82, 62], 1, 0.95)); gr.addColorStop(0.12, css([128, 112, 82], 1, 0.6)); gr.addColorStop(0.35, css(BUFF, 1, 0)); gr.addColorStop(1, css(STRAW, 1, 0.5));
  g.fillStyle = gr; g.fillRect(x0, 0, COL, AS);
  for (let i = 0; i < 70; i++) { // fibres along the stalk
    const x = x0 + R() * COL; g.strokeStyle = R() < 0.5 ? css(PALE, 1, 0.12 + R() * 0.18) : css(TAN, 0.75, 0.12 + R() * 0.2); g.lineWidth = 0.7 + R() * 2;
    const y0 = R() * AS; g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (R() - 0.5) * 3, y0 + 80 + R() * 500); g.stroke();
  }
  for (let i = 0; i < 26; i++) { g.fillStyle = css([82, 74, 64], 1, 0.08 + R() * 0.22); g.beginPath(); g.ellipse(x0 + R() * COL, R() * AS, 2 + R() * 8, 10 + R() * 60, 0, 0, 7); g.fill(); }
}
function paintHusk(g, x0, R) {
  const H = AS, cx = x0 + COL / 2;
  g.save();
  g.beginPath(); g.moveTo(x0 + 2, H);
  for (let y = H; y >= 0; y -= 8) { const t = 1 - y / H, w = (COL / 2 - 3) * (t < 0.7 ? 1 : Math.pow(1 - (t - 0.7) / 0.3, 0.6)); g.lineTo(cx - w - R() * 2, y); }
  for (let y = 0; y <= H; y += 8) { const t = 1 - y / H, w = (COL / 2 - 3) * (t < 0.7 ? 1 : Math.pow(1 - (t - 0.7) / 0.3, 0.6)); g.lineTo(cx + w + R() * 2, y); }
  g.closePath(); g.fillStyle = css(mixc(PALE, BUFF, 0.25), 0.95); g.fill(); g.clip();
  for (let k = 0; k < 40; k++) { const x = x0 + (k + 0.5) * COL / 40; g.strokeStyle = k % 2 ? css(BUFF, 0.9, 0.35) : css([250, 244, 220], 1, 0.3); g.lineWidth = 1 + R(); g.beginPath(); g.moveTo(x, H); g.lineTo(cx + (x - cx) * 0.4, 0); g.stroke(); }
  for (let i = 0; i < 18; i++) { g.fillStyle = css(R() < 0.6 ? TAN : ROT, 1, 0.1 + R() * 0.25); g.beginPath(); g.ellipse(x0 + R() * COL, R() * H, 3 + R() * 10, 10 + R() * 50, 0, 0, 7); g.fill(); }
  g.restore();
}
function paintKernels(g, x0, R) {
  g.fillStyle = css([118, 74, 26]); g.fillRect(x0, 0, COL, AS);
  const cols = 18, rows = 26, cw = COL / cols, rh = AS / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const t = (r + 0.5) / rows, shrink = t > 0.85 ? lerp(1, 0.55, (t - 0.85) / 0.15) : 1; // smaller kernels at the tip
    const x = x0 + (c + 0.5 + (r % 2) * 0.15) * cw, y = AS - (r + 0.5) * rh, w = cw * 0.86 * shrink, h = rh * 0.84 * shrink;
    if (t > 0.93 && R() < 0.5) continue; // a few missing at the tip
    const k = 0.82 + R() * 0.22, base = R() < 0.05 ? [170, 118, 50] : [214, 160, 58];
    g.fillStyle = css(base, k); g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, 7); g.fill();
    g.fillStyle = css([255, 226, 140], 1, 0.45); g.beginPath(); g.ellipse(x - w * 0.12, y - h * 0.15, w * 0.22, h * 0.25, 0, 0, 7); g.fill(); // glossy cap
  }
}
// a leaf sheath: the papery wrap round the stalk at each joint, split and frayed at the top
function paintSheath(g, x0, R) {
  g.fillStyle = css(STRAW, 0.95); g.fillRect(x0, 0, COL, AS);
  for (let k = 0; k < 50; k++) { const x = x0 + R() * COL; g.strokeStyle = R() < 0.5 ? css(TAN, 0.85, 0.25) : css(PALE, 1, 0.25); g.lineWidth = 1 + R() * 1.5; g.beginPath(); g.moveTo(x, AS); g.lineTo(x, 0); g.stroke(); }
  for (let i = 0; i < 20; i++) { g.fillStyle = css(R() < 0.5 ? GREYB : ROT, 0.9, 0.1 + R() * 0.25); g.beginPath(); g.ellipse(x0 + R() * COL, R() * AS, 3 + R() * 12, 10 + R() * 90, 0, 0, 7); g.fill(); }
}

export function makeCornAtlas(mips) {
  const cv = document.createElement('canvas'); cv.width = cv.height = AS;
  const g = cv.getContext('2d'), R = rng(5150);
  paintLeaf(g, 0, R, STRAW, 10);
  paintLeaf(g, COL, R, BUFF, 18);
  paintLeaf(g, COL * 2, R, mixc(GREYB, BUFF, 0.4), 22);
  paintLeaf(g, COL * 3, R, mixc(TAN, BUFF, 0.4), 38);
  paintStalk(g, COL * 4, R); paintHusk(g, COL * 5, R); paintKernels(g, COL * 6, R); paintSheath(g, COL * 7, R);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (mips) { t.mipmaps = mips(cv); t.generateMipmaps = false; }
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ---------------------------------------------------------------------
//  Geometry: tubes (stalks, ears) and ribbons (leaves, husks) merged into one mesh per plant
// ---------------------------------------------------------------------
class Mesher {
  constructor(lite = false) { this.p = []; this.uv = []; this.c = []; this.i = []; this.n = 0; this.lite = lite; }
  vert(v, u, w, k) { this.p.push(v.x, v.y, v.z); this.uv.push(u, w); this.c.push(k[0], k[1], k[2]); return this.n++; }
  // pts: [{ p: Vector3, r, v, k: [r,g,b] }]; radial segments; u range
  tube(pts, seg, ur, close = false) {
    if (this.lite) seg = Math.min(seg, 4);
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), tmp = new THREE.Vector3();
    const start = this.n;
    for (let j = 0; j < pts.length; j++) {
      const a = pts[Math.max(0, j - 1)].p, b = pts[Math.min(pts.length - 1, j + 1)].p; T.subVectors(b, a).normalize();
      if (j === 0) { N.set(T.y, -T.x, 0); if (N.lengthSq() < 1e-4) N.set(1, 0, 0); N.cross(T).normalize(); }
      else { N.sub(tmp.copy(T).multiplyScalar(N.dot(T))).normalize(); } // parallel transport
      B.crossVectors(T, N);
      for (let s = 0; s <= seg; s++) {
        const a2 = s / seg * Math.PI * 2, r = pts[j].r;
        const v = pts[j].p.clone().addScaledVector(N, Math.cos(a2) * r).addScaledVector(B, Math.sin(a2) * r);
        this.vert(v, lerp(ur[0], ur[1], s / seg), pts[j].v, pts[j].k);
      }
    }
    for (let j = 0; j < pts.length - 1; j++) for (let s = 0; s < seg; s++) {
      const a = start + j * (seg + 1) + s, b = a + seg + 1;
      this.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
    if (close) { // a point at the end (ear tips)
      const tip = this.vert(pts[pts.length - 1].p, (ur[0] + ur[1]) / 2, pts[pts.length - 1].v, pts[pts.length - 1].k), base = start + (pts.length - 1) * (seg + 1);
      for (let s = 0; s < seg; s++) this.i.push(base + s, tip, base + s + 1);
    }
  }
  // pts: [{ p, side: Vector3 (unit, across), up: Vector3 (unit, face normal), w (half width), fold, curl, v, k }]
  ribbon(pts, ur) {
    const start = this.n, across = this.lite ? [-1, 0, 1] : [-1, -0.5, 0, 0.5, 1], na = across.length;
    for (const q of pts) for (const a of across) {
      // the edges roll up along an arc (dry curl) on top of a shallow V fold along the midrib
      const m = Math.abs(a), sgn = Math.sign(a), ang = q.curl * m;
      const v = q.p.clone().addScaledVector(q.side, sgn * q.w * m * Math.cos(ang / 2))
        .addScaledVector(q.up, q.w * m * (Math.sin(ang / 2) + q.fold));
      this.vert(v, lerp(ur[0], ur[1], (a + 1) / 2), q.v, q.k);
    }
    for (let j = 0; j < pts.length - 1; j++) for (let s = 0; s < na - 1; s++) {
      const a = start + j * na + s, b = a + na; this.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeVertexNormals();
    // dry corn is thin and lets light through, so both faces read pale: lean every normal toward the sky
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) { let x = n.getX(i), y = n.getY(i), z = n.getZ(i); if (y < 0) { x = -x; y = -y; z = -z; } x *= 0.8; z *= 0.8; y = y * 0.8 + 0.5; const l = Math.hypot(x, y, z); n.setXYZ(i, x / l, y / l, z / l); }
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const shadeAt = (y, H) => { const k = lerp(0.42, 1.0, Math.pow(clamp(y / (H * 0.85), 0, 1), 0.8)); return [k, k, k * 0.98]; }; // the canopy shades its own base

// one leaf from a joint. pose: 'arch' (upper leaves), 'hang' (dead lower leaves), 'broke' (snapped half way)
function leaf(M, R, base, out, H, opts) {
  const L = opts.L, steps = M.lite ? 6 : 9, ds = L / steps, col = ATLAS.leaf[(R() * 4) | 0];
  // the sheath: hugs the stalk for a few inches above the joint before the blade leaves it
  const sh = 0.07 + R() * 0.05;
  let p = base.clone().addScaledVector(out, opts.r * 1.1);
  let dir = UP.clone().multiplyScalar(Math.cos(opts.a0)).addScaledVector(out, Math.sin(opts.a0)).normalize();
  let side = new THREE.Vector3().crossVectors(UP, out).normalize(); if (R() < 0.5) side.negate();
  const pts = [];
  { // sheath section, narrow, wrapped flat against the stalk
    const sp = base.clone().addScaledVector(out, opts.r * 1.05);
    for (let k = 0; k <= 2; k++) { const q = sp.clone().addScaledVector(UP, k / 2 * sh); pts.push({ p: q, side: side.clone(), up: out.clone(), w: opts.r * 1.6, fold: 0, curl: 0, v: k / 2 * 0.06, k: shadeAt(q.y, H) }); }
    p = pts[pts.length - 1].p.clone();
  }
  const droop = opts.pose === 'hang' ? 5.5 + R() * 3 : 1.5 + R() * 1.8, breakAt = opts.pose === 'broke' ? 0.3 + R() * 0.3 : 2;
  const twist = (R() - 0.5) * (opts.pose === 'hang' ? 9 : 4), curlMax = opts.curl;
  let broke = false;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    // bend toward the ground: gentle near the base, more toward the tip; a broken leaf folds right over
    let bend = droop * ds * (0.35 + t);
    if (!broke && t > breakAt) { bend = 1.6 + R() * 0.6; broke = true; }
    const axis = new THREE.Vector3().crossVectors(dir, DOWN); const al = axis.length();
    if (al > 1e-3) { axis.divideScalar(al); const ang = Math.min(bend, Math.acos(clamp(dir.dot(DOWN), -1, 1)) - 0.05); if (ang > 0) { dir.applyAxisAngle(axis, ang); side.applyAxisAngle(axis, ang); } }
    side.applyAxisAngle(dir, twist * ds); // dry leaves twist
    side.sub(dir.clone().multiplyScalar(side.dot(dir))).normalize();
    p = p.clone().addScaledVector(dir, ds);
    if (p.y < 0.02) p.y = 0.02 + (R() * 0.01); // lies on the water rather than through it
    const upv = new THREE.Vector3().crossVectors(dir, side).normalize();
    pts.push({ p, side: side.clone(), up: upv, w: opts.w, fold: 0.22 * (1 - t), curl: curlMax * Math.pow(t, 1.4) * (0.6 + R() * 0.4), v: lerp(0.06, 1, t), k: shadeAt(p.y, H) });
  }
  M.ribbon(pts, col);
}

// an ear on a short shank, hanging down in its husk (sometimes peeled back to show the kernels)
function ear(M, R, base, out, H, r) {
  const shank = base.clone().addScaledVector(out, r);
  const sdir = UP.clone().multiplyScalar(0.7).addScaledVector(out, 0.7).normalize();
  const s1 = shank.clone().addScaledVector(sdir, 0.05 + R() * 0.03);
  M.tube([{ p: shank, r: 0.008, v: 0.3, k: [0.8, 0.8, 0.8] }, { p: s1, r: 0.007, v: 0.35, k: [0.85, 0.85, 0.85] }], 5, ATLAS.stalk);
  // the ear hangs: pointing down and out
  const hang = 2.3 + R() * 0.6; // radians from straight up
  const edir = UP.clone().applyAxisAngle(new THREE.Vector3().crossVectors(UP, out).normalize(), hang).normalize();
  const len = 0.2 + R() * 0.06, rad = 0.025 + R() * 0.004, open = R() < 0.22;
  const pts = []; const kk = [1, 1, 1];
  for (let j = 0; j <= 6; j++) { const t = j / 6; pts.push({ p: s1.clone().addScaledVector(edir, t * len), r: rad * (t < 0.75 ? 1 - t * 0.12 : lerp(0.91, 0.3, (t - 0.75) / 0.25)), v: t, k: kk }); }
  M.tube(pts, 9, ATLAS.kernel, true);
  // husk: a papery wrap over the ear, closed past the tip or split and peeled back
  const cover = open ? 0.35 + R() * 0.2 : 1.12;
  const hp = [];
  for (let j = 0; j <= 6; j++) { const t = j / 6 * cover; hp.push({ p: s1.clone().addScaledVector(edir, t * len - 0.01), r: (rad * 1.15 + 0.002) * (t < 0.8 ? 1 : Math.max(0.15, 1 - (t - 0.8) * 3)), v: t / 1.12 * 0.7, k: [1.05, 1.05, 1.02] }); }
  M.tube(hp, 9, ATLAS.husk, !open);
  if (open) { // three or four husk leaves peeled back from the split
    const n = 3 + (R() * 2 | 0), at = s1.clone().addScaledVector(edir, cover * len - 0.01);
    const ax = new THREE.Vector3().crossVectors(edir, UP).normalize(); if (ax.lengthSq() < 0.5) ax.set(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const rot = i / n * Math.PI * 2 + R(), radial = ax.clone().applyAxisAngle(edir, rot);
      let d = edir.clone().negate().addScaledVector(radial, 0.9).normalize(), q = at.clone().addScaledVector(radial, rad);
      const side = new THREE.Vector3().crossVectors(d, radial).normalize(), hl = 0.1 + R() * 0.07, P = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5; if (k) { d.addScaledVector(DOWN, 0.25).normalize(); q = q.clone().addScaledVector(d, hl / 5); }
        P.push({ p: q, side: side.clone(), up: new THREE.Vector3().crossVectors(d, side).normalize(), w: 0.022, fold: 0, curl: 0.8 * t, v: t, k: [1.02, 1.02, 1] });
      }
      M.ribbon(P, ATLAS.husk);
    }
  }
}

// a broken-off tassel: the stalk tip and a few drooping branches
function tassel(M, R, top, H) {
  const n = 3 + (R() * 5 | 0), k = [0.82, 0.76, 0.66];
  M.tube([{ p: top, r: 0.004, v: 0.95, k }, { p: top.clone().add(new THREE.Vector3((R() - 0.5) * 0.04, 0.18 + R() * 0.1, (R() - 0.5) * 0.04)), r: 0.002, v: 1, k }], 3, ATLAS.stalk);
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, o = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), b0 = top.clone().addScaledVector(UP, R() * 0.1);
    const P = [{ p: b0, r: 0.0025, v: 0.9, k }]; let q = b0.clone(), d = UP.clone().addScaledVector(o, 1.2).normalize();
    for (let s = 1; s <= 4; s++) { d.addScaledVector(DOWN, 0.35).normalize(); q = q.clone().addScaledVector(d, 0.045 + R() * 0.02); P.push({ p: q, r: 0.002, v: 0.9 + s * 0.02, k }); }
    M.tube(P, 3, ATLAS.stalk);
  }
}

// kind: 'standing' (full height, ears, tassel), 'broken' (snapped over), 'stub' (combine-cut stubble),
// 'lodged' (blown flat, lying in the water). Built with its base at y = 0; the water line covers it.
export function cornPlantGeo(seed, kind = 'standing', lite = false) {
  const R = rng(seed), M = new Mesher(lite);
  const H = kind === 'standing' ? 2.35 + R() * 0.45 : kind === 'stub' ? 0.06 + R() * 0.22 : kind === 'broken' ? 2.0 + R() * 0.5 : 2.2 + R() * 0.3;
  const leanDir = new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize();
  const lean = kind === 'lodged' ? 1.2 + R() * 0.25 : kind === 'broken' ? 0.08 + R() * 0.4 : R() * 0.07;
  // the stalk's centre line: knobby joints, closer together low down
  const nodes = [-0.25, 0.0]; { let y = 0.06; let gap = 0.1; while (y < H) { nodes.push(Math.min(y, H)); y += gap; gap = Math.min(0.26, gap * 1.17 + 0.012); } nodes.push(H); }
  const breakY = kind === 'broken' ? lerp(0.35, 1.05, R()) : Infinity; // snapped over: the top half hangs to the water and lies on it
  const ptAt = (y) => { // bend over gradually (lean) and, for broken stalks, fold over at the break
    const t = y / H; const bendA = lean * (kind === 'lodged' ? Math.min(1, t * 3.5) : t);
    return bendA;
  };
  const stalkPts = []; let p = new THREE.Vector3(0, -0.25, 0), dir = UP.clone();
  const ax = new THREE.Vector3().crossVectors(UP, leanDir).normalize();
  let foldDir = null, broke = false;
  const sample = []; for (let i = 0; i < nodes.length - 1; i++) { sample.push(nodes[i]); sample.push((nodes[i] + nodes[i + 1]) / 2); } sample.push(H);
  let prevY = -0.25; const nodeSet = new Set(nodes);
  for (const y of sample) {
    const dy = y - prevY; prevY = y;
    dir = UP.clone().applyAxisAngle(ax, ptAt(y));
    if (y > breakY) {
      if (!broke) { broke = true; foldDir = UP.clone().applyAxisAngle(new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize(), 1.7 + R() * 0.9); }
      dir = foldDir;
    }
    const np = p.clone().addScaledVector(dir, dy);
    if (np.y < 0.015 && y > 0.1) { const hd = new THREE.Vector3(dir.x, 0, dir.z); if (hd.lengthSq() < 1e-4) hd.set(1, 0, 0); np.copy(p).addScaledVector(hd.normalize(), dy); np.y = 0.015; } // lies along the water
    p = np;
    const t = clamp(y / H, 0, 1), r = (kind === 'stub' ? 0.016 : lerp(0.017, 0.007, Math.pow(t, 1.3))) * (broke ? 0.8 : 1);
    const isNode = nodeSet.has(y) && y > 0, nk = isNode ? 0.86 : 1, sh = shadeAt(p.y, kind === 'standing' ? H : 1.6);
    stalkPts.push({ p, r: r * (isNode ? 1.08 : 1), v: clamp((y + 0.25) / 2.9, 0, 1), k: [sh[0] * nk, sh[1] * nk, sh[2] * nk], y });
  }
  if (kind === 'stub') { // a ragged cut top: the last ring pinched and jittered
    const last = stalkPts[stalkPts.length - 1]; last.p = last.p.clone().add(new THREE.Vector3((R() - 0.5) * 0.02, -0.02 + R() * 0.03, (R() - 0.5) * 0.02));
  }
  M.tube(stalkPts, kind === 'stub' ? 5 : 6, ATLAS.stalk);
  if (kind === 'stub') {
    // a shred of leaf or sheath still hanging off most stubs
    if (R() < 0.7) { const q = stalkPts[Math.max(2, stalkPts.length - 3)]; const a = R() * 6.28; leaf(M, R, q.p, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 1.6, { L: 0.15 + R() * 0.2, w: 0.03, r: 0.016, a0: 1.0, pose: 'hang', curl: 1.2 }); }
    return M.geometry();
  }
  // leaf sheaths: the papery wrap from each joint most of the way up to the next, loose at the top
  for (let i = 2; i < stalkPts.length - 2; i++) {
    if (lite) break;
    const q = stalkPts[i]; if (!nodeSet.has(q.y) || q.y < 0.05 || q.y > breakY || q.y > H - 0.15) continue;
    const a = q.p, b = stalkPts[i + 2].p, v0 = R() * 0.6, sk = [q.k[0] * 1.15, q.k[1] * 1.15, q.k[2] * 1.12];
    const reach = 0.92 + R() * 0.1, open = 1.2 + R() * 0.1;
    M.tube([{ p: a, r: q.r * 1.14, v: v0, k: sk }, { p: a.clone().lerp(b, reach * 0.6), r: q.r * 1.15, v: v0 + 0.15, k: sk }, { p: a.clone().lerp(b, reach), r: q.r * open, v: v0 + 0.3, k: [sk[0] * 1.08, sk[1] * 1.08, sk[2] * 1.05] }], 6, ATLAS.sheath);
  }
  // leaves from the joints, on alternate sides (corn leaves all sit roughly in one plane)
  const phi0 = R() * 6.28; let side = 0;
  const leafNodes = stalkPts.filter((q, i) => i > 2 && nodeSet.has(q.y) && q.y > 0.12 && q.y < H - 0.08);
  for (const q of leafNodes) {
    side ^= 1; if (q.y > breakY + 0.1 && R() < 0.25) continue;
    const t = q.y / H;
    if (t < 0.2 && R() < 0.6) continue; // the lowest leaves have mostly dropped off
    const phi = phi0 + side * Math.PI + (R() - 0.5) * 0.7, out = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
    const pose = t < 0.45 ? (R() < 0.75 ? 'hang' : 'broke') : t > 0.8 ? (R() < 0.6 ? 'arch' : 'broke') : (R() < 0.35 ? 'arch' : R() < 0.6 ? 'broke' : 'hang');
    const L = (kind === 'standing' || kind === 'lodged' ? 0.6 + 0.35 * Math.sin(Math.PI * clamp(t * 1.1, 0, 1)) : 0.45 + R() * 0.3) * (0.85 + R() * 0.25);
    leaf(M, R, q.p, out, H, { L, w: 0.05 + R() * 0.012, r: q.r, a0: 0.35 + R() * 0.55, pose, curl: pose === 'hang' ? 1.0 + R() * 0.6 : 0.3 + R() * 0.7 });
  }
  if (kind === 'standing' || (kind === 'broken' && R() < 0.5) || (kind === 'lodged' && R() < 0.6)) {
    const q = leafNodes.find((n) => n.y > H * 0.38) || leafNodes[0];
    if (q && q.y < breakY) { const phi = phi0 + Math.PI * 0.5 + (R() - 0.5), out = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi)); ear(M, R, q.p, out, H, q.r); }
  }
  if (kind === 'standing' && !lite && R() < 0.75) tassel(M, R, stalkPts[stalkPts.length - 1].p, H);
  return M.geometry();
}

// ---------------------------------------------------------------------
//  Material: lit like the other plants, swaying from the top (bends more the taller it stands)
// ---------------------------------------------------------------------
export function cornMaterial(atlas, sway, opts = {}) {
  const m = new THREE.MeshLambertMaterial({ map: atlas, color: WARM, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, sway);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
    sh.vertexShader = 'uniform float uTime; uniform vec2 uWind; uniform float uStr;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      #else
      vec2 ip = vec2(0.0);
      #endif
      float hk = clamp(transformed.y / 2.6, 0.0, 1.2); float k = hk * hk;
      float ph = uTime * 1.3 + ip.x * 0.37 + ip.y * 0.21;
      float s = (sin(ph) * 0.5 + sin(ph * 2.1 + 1.0) * 0.2 + 0.35) * uStr * ${(opts.sway || 0.09).toFixed(3)} * k;
      float flutter = sin(uTime * 7.0 + position.x * 40.0 + position.z * 31.0) * uStr * 0.006 * k; // dry leaves rattle
      transformed.x += uWind.x * s + flutter; transformed.z += uWind.y * s;`);
  };
  return m;
}

// ---------------------------------------------------------------------
//  Cards for distance: the 3D plants drawn once, side on, into a texture with alpha
// ---------------------------------------------------------------------
// plants: [{ geo, x, z, s, ry }] laid out in a w x h (yards) frame; wrapX repeats them across the edges so the
// strip tiles. light: { hemiSky, hemiGround, hemiI, sunCol, sunI, sunDir }
export function bakeCard(renderer, atlas, plants, w, h, pw, ph, light, wrapX, mips) {
  const sc = new THREE.Scene();
  const mat = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 });
  mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); };
  sc.add(new THREE.HemisphereLight(light.hemiSky, light.hemiGround, light.hemiI));
  const sun = new THREE.DirectionalLight(light.sunCol, light.sunI); sun.position.copy(light.sunDir).multiplyScalar(10); sc.add(sun);
  const mats = {};
  for (const q of plants) for (const dx of wrapX ? [-w, 0, w] : [0]) {
    const k = q.shade == null ? 1 : q.shade, mk = mats[k] || (mats[k] = Object.assign(mat.clone(), { onBeforeCompile: mat.onBeforeCompile })); mk.color.copy(WARM).multiplyScalar(k);
    const m = new THREE.Mesh(q.geo, mk); m.position.set(q.x + dx, 0, q.z); m.rotation.y = q.ry || 0; m.scale.setScalar(q.s || 1); sc.add(m);
  }
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h - 0.1, -0.1, 0.01, 100); cam.position.set(0, 0, 20); cam.lookAt(0, 0, 0); cam.position.y = 0; cam.updateMatrixWorld();
  const rt = new THREE.WebGLRenderTarget(pw, ph, { samples: 4 });
  const prevT = renderer.getRenderTarget(), prevC = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
  const px = new Uint8Array(pw * ph * 4); renderer.readRenderTargetPixels(rt, 0, 0, pw, ph, px);
  renderer.setRenderTarget(prevT); renderer.setClearColor(prevC, prevA); rt.dispose(); mat.dispose(); for (const k in mats) mats[k].dispose();
  // linear -> sRGB, flip rows, solid alpha
  const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
  const g = cv.getContext('2d'), im = g.createImageData(pw, ph), d = im.data;
  const lut = new Uint8Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; lut[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const s = ((ph - 1 - y) * pw + x) * 4, o = (y * pw + x) * 4, a = px[s + 3];
    if (a > 0) { const ia = 255 / a; d[o] = lut[Math.min(255, Math.round(px[s] * ia))]; d[o + 1] = lut[Math.min(255, Math.round(px[s + 1] * ia))]; d[o + 2] = lut[Math.min(255, Math.round(px[s + 2] * ia))]; d[o + 3] = a > 100 ? 255 : a * 2; }
  }
  g.putImageData(im, 0, 0);
  // bleed colour into the empty pixels so the edges don't go dark when the card is filtered
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (mips) { t.mipmaps = mips(cv); t.generateMipmaps = false; }
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ---------------------------------------------------------------------
//  Leaf litter and husks floating on the water: flat, slightly curled ribbons
// ---------------------------------------------------------------------
export function litterGeo(R, spots) { // spots: [[x, z, size]] in three coordinates
  const M = new Mesher();
  for (const [x, z, s] of spots) {
    const a = R() * 6.28, dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x);
    const husk = R() < 0.08, L = s * (husk ? 0.6 : 1) * (0.7 + R() * 0.6), col = husk ? ATLAS.husk : ATLAS.leaf[(R() * 4) | 0], v0 = husk ? 0.35 : 0.3 + R() * 0.3, P = [];
    const curve = (R() - 0.5) * 1.2;
    let p = new THREE.Vector3(x, 0.006 + R() * 0.004, z);
    for (let k = 0; k <= 4; k++) {
      const t = k / 4; if (k) { dir.applyAxisAngle(UP, curve / 4); side.set(-dir.z, 0, dir.x); p = p.clone().addScaledVector(dir, L / 4); }
      const sh = 0.55 + R() * 0.25; // wet leaves go dark
      P.push({ p, side: side.clone(), up: UP.clone(), w: husk ? 0.025 : 0.04 + R() * 0.012, fold: 0, curl: 0.25 * R(), v: lerp(v0, 1, t), k: [sh, sh * 0.97, sh * 0.9] });
    }
    M.ribbon(P, col);
  }
  return M.geometry();
}

// ---------------------------------------------------------------------
//  The flooded field: you sit tucked into the edge of a block of standing corn, looking out over a
//  flooded hole the farmer knocked down: broken stalks, combine stubble, stalks lying in the water and
//  leaf litter, out to the standing corn on the far side.
// ---------------------------------------------------------------------
// The hole, in game coordinates (X right, Z ahead of the blind). Everything outside it is standing corn.
export function makeHole(k = 1) {
  const far = (X) => (60 + 6 * Math.sin(X * 0.07 + 1) + 2 * Math.sin(X * 0.31)) * k;
  const left = (Z) => -(33 + 4 * Math.sin(Z * 0.09)) * k, right = (Z) => (37 + 4 * Math.sin(Z * 0.07 + 2)) * k;
  // the pocket you backed into: corn up both sides of the kayak, a cut-out for the boat, the edge
  // running back to the sides from there
  const back = (X) => { const a = Math.abs(X); return a < 1.3 ? -1.0 : a < 20 ? lerp(6.4, 1.4, Math.pow((a - 1.3) / 18.7, 0.8)) + 0.35 * Math.sin(X * 2.1) : 1.4 + 0.5 * Math.sin(X * 0.5); };
  const inside = (X, Z) => Z > back(X) && Z < far(X) && X > left(Z) && X < right(Z);
  // distance from (X, Z) to the edge, roughly (positive inside the hole)
  const edge = (X, Z) => Math.min(Z - back(X), far(X) - Z, X - left(Z), right(Z) - X);
  return { far, left, right, back, inside, edge };
}

export function buildCornField(env) {
  const { R, low, bg, fg, sway, mips, renderer, light, hole } = env;
  const atlas = makeCornAtlas(mips);
  const mat = cornMaterial(atlas, sway);
  const v3 = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color();
  // the plant library: a few of each kind, every one different
  const lib = {
    standing: Array.from({ length: low ? 5 : 8 }, (_, i) => cornPlantGeo(1000 + i * 31, 'standing')),
    broken: Array.from({ length: low ? 4 : 6 }, (_, i) => cornPlantGeo(2000 + i * 17, 'broken')),
    stub: Array.from({ length: 5 }, (_, i) => cornPlantGeo(3000 + i * 13, 'stub')),
    lodged: Array.from({ length: low ? 2 : 4 }, (_, i) => cornPlantGeo(4000 + i * 7, 'lodged')),
  };
  // the same plants with fewer polygons, for anything more than a few yards off
  for (const k of ['broken', 'stub', 'lodged']) lib[k + 'Far'] = lib[k].map((_, i) => cornPlantGeo({ broken: 2000, stub: 3000, lodged: 4000 }[k] + i * { broken: 17, stub: 13, lodged: 7 }[k], k, true));
  const spots = { fg: {}, bg: {} }; // layer -> kind -> [[x, z, ry, s, shade]] (three coordinates)
  const put3 = (layer, kind, X, Z, ry, s, sh) => { ((spots[layer][kind] = spots[layer][kind] || [])).push([X, -Z, ry, s, sh]); };
  const cards = { fg: { standing: [], broken: [] }, bg: { standing: [], broken: [] } };
  const near3D = low ? 3.6 : 5.6;
  const cornRow = 0.84;

  // standing corn in rows running out ahead (so you can see down the row channels)
  for (let row = -60; row <= 60; row++) {
    const X0 = row * cornRow;
    for (let Z = -16; Z < 80; Z += 0.24 + R() * 0.08) {
      const X = X0 + (R() - 0.5) * 0.12;
      if (hole.inside(X, Z)) continue;
      if (R() < 0.07) continue; // gaps where a plant didn't come up
      const d = Math.hypot(X, Z), az = Math.atan2(X, Z);
      if (Math.abs(az) > 2.6 && d > 3) continue; // straight behind you: never seen
      const depth = -hole.edge(X, Z);
      if (d > 9 && depth > (low ? 4 : 7)) continue; // deeper in, the painted wall does the job
      if (d > 14 && Math.abs(X) > 1.5 && Z < 1.6 && depth > 3) continue;
      if (d > 80) continue;
      const ry = Math.PI / 2 + (R() - 0.5) * 1.2, sc = 0.92 + R() * 0.16, sh = (0.8 + R() * 0.26) * lerp(1, 0.55, clamp(depth / 3, 0, 1)); // darker deeper in, where the light doesn't reach
      if (d < near3D) put3('fg', 'standing', X, Z, ry, sc, sh);
      else cards[d < 9 ? 'fg' : 'bg'].standing.push([X, -Z, sc, sh]);
    }
  }
  // inside the hole: combine stubble in the same rows, broken and flattened stalks, and litter
  const litter = [];
  for (let row = -45; row <= 45; row++) {
    const X0 = row * cornRow;
    for (let Z = 0; Z < 26; Z += 0.3 + R() * 0.12) {
      const X = X0 + (R() - 0.5) * 0.1;
      if (!hole.inside(X, Z) || R() > 0.22) continue;
      if (Math.abs(X) < 0.6 && Z < 3.7) continue; // not through the kayak
      const d = Math.hypot(X, Z);
      if (d > 16) continue;
      put3(d < 4 ? 'fg' : 'bg', d < 6 ? 'stub' : 'stubFar', X, Z, R() * 6.28, 0.7 + R() * 0.5, 0.8 + R() * 0.25);
    }
  }
  const decoyGap = (X, Z) => Z > 9 && Z < 42 && Math.abs(X) < 0.42 * Z + 3; // keep the spread mostly open
  const nScatter = low ? 1400 : 2600;
  for (let i = 0; i < nScatter; i++) {
    // more near the edges of the hole and close to you, thinning out across the open water
    const X = (R() - 0.5) * 80, Z = Math.pow(R(), 1.3) * 66;
    if (!hole.inside(X, Z)) continue;
    if (Math.abs(X) < 0.62 && Z < 3.8) continue;
    const ed = hole.edge(X, Z), d = Math.hypot(X, Z);
    let p = 0.24 + 0.6 * Math.exp(-ed / 4) + 0.25 * Math.exp(-d / 9);
    if (decoyGap(X, Z)) p *= 0.22;
    if (R() > p) continue;
    if (Math.abs(X) < 1.1 && Z < 6.5 && R() < 0.8) continue; // keep the bow in sight
    if (d < 24) {
      const kind = R() < 0.2 ? 'lodged' : 'broken';
      put3(d < 6 ? 'fg' : 'bg', d < 7 ? kind : kind + 'Far', X, Z, R() * 6.28, (kind === 'broken' ? 0.85 + R() * 0.3 : 0.9 + R() * 0.2) * (Math.abs(X) < 2 && Z < 8 ? 0.7 : 1), 0.82 + R() * 0.25);
    } else cards.bg.broken.push([X, -Z, 0.8 + R() * 0.45, 0.85 + R() * 0.2]);
  }
  // floating leaves and husks: thick near you and along the edges, a few out in the open water
  for (let i = 0; i < (low ? 1000 : 2200); i++) {
    const X = (R() - 0.5) * 70, Z = -1 + Math.pow(R(), 1.8) * 45;
    if (!hole.inside(X, Z) && !(hole.edge(X, Z) > -1.5)) continue;
    if (Math.abs(X) < 0.5 && Z < 3.6 && Z > -0.8) continue;
    const ed = hole.edge(X, Z), d = Math.hypot(X, Z);
    if (R() > 0.2 + 0.8 * Math.exp(-ed / 3) + 0.6 * Math.exp(-d / 6)) continue;
    litter.push([X, -Z, 0.25 + R() * 0.35]);
  }

  // ---- draw it ----
  for (const layer of ['fg', 'bg']) for (const kind in spots[layer]) {
    const list = spots[layer][kind], geos = lib[kind];
    geos.forEach((geo, gi) => {
      const part = list.filter((_, j) => j % geos.length === gi); if (!part.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, part.length);
      part.forEach(([x, z, ry, s, sh], i) => {
        v3.set(x, 0, z); q.setFromEuler(e.set((R() - 0.5) * 0.06, ry, (R() - 0.5) * 0.06)); s3.set(s, s * (0.94 + R() * 0.12), s);
        m4.compose(v3, q, s3); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col.setRGB(sh, sh, sh * (0.97 + R() * 0.04)));
      });
      mesh.frustumCulled = false; (layer === 'fg' ? fg : bg).add(mesh);
    });
  }
  // cards, baked from the 3D plants under this sky's light
  const cardTex = {
    standing: [0, 1].map((k) => bakeCard(renderer, atlas, [{ geo: lib.standing[k * 3 % lib.standing.length], x: 0, z: 0, ry: 0 }, { geo: lib.standing[(k * 3 + 1) % lib.standing.length], x: 0.28, z: -0.4, ry: 0.3 }], 1.9, 3.3, 256, 448, light, false, mips)),
    broken: [0, 1].map((k) => bakeCard(renderer, atlas, [{ geo: lib.broken[k * 2], x: -0.15, z: 0, ry: 0.3 }, { geo: lib.broken[k * 2 + 1], x: 0.25, z: -0.3, ry: -0.5 }], 1.8, 1.7, 256, 256, light, false, mips)),
  };
  const cardGeo = (w, h) => { // two crossed planes, base at y = 0, normals up, plain white vertex colour
    const parts = [0, 1].map((i) => { const g = new THREE.PlaneGeometry(w, h); g.translate(0, h / 2 - 0.1, 0); g.rotateY(i * Math.PI / 2 + 0.3); return g; });
    const n = parts[0].attributes.position.count, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    parts.forEach((g, k) => { pos.set(g.attributes.position.array, k * n * 3); uv.set(g.attributes.uv.array, k * n * 2); for (const i of g.index.array) idx.push(i + k * n); });
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setIndex(idx);
    out.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 6).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    return out;
  };
  const cardMat = (tex) => { // already lit when it was baked, so unlit here; sways like the 3D plants
    const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, sway);
      sh.vertexShader = 'uniform float uTime; uniform vec2 uWind; uniform float uStr;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float hk = clamp(transformed.y / 2.6, 0.0, 1.2); float k = hk * hk;
        float ph = uTime * 1.3 + ip.x * 0.37 + ip.y * 0.21;
        float s = (sin(ph) * 0.5 + sin(ph * 2.1 + 1.0) * 0.2 + 0.35) * uStr * 0.09 * k;
        transformed.x += uWind.x * s; transformed.z += uWind.y * s;`);
    };
    return m;
  };
  for (const layer of ['fg', 'bg']) for (const kind of ['standing', 'broken']) {
    const list = cards[layer][kind]; if (!list.length) continue;
    const texs = cardTex[kind], geo = kind === 'standing' ? cardGeo(1.9, 3.3) : cardGeo(1.8, 1.7);
    texs.forEach((tex, ti) => {
      const part = list.filter((_, j) => j % texs.length === ti); if (!part.length) return;
      const mesh = new THREE.InstancedMesh(geo, cardMat(tex), part.length);
      part.forEach(([x, z, s, sh], i) => { v3.set(x, -0.02, z); q.setFromEuler(e.set(0, Math.PI / 2 + (R() - 0.5) * 0.8, 0)); s3.set(s, s * (0.94 + R() * 0.12), s); m4.compose(v3, q, s3); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col.setRGB(sh, sh, sh)); });
      mesh.frustumCulled = false; (layer === 'fg' ? fg : bg).add(mesh);
    });
  }
  // the painted wall: a strip of corn several rows deep, baked once and wrapped round the edges of the hole
  {
    const plants = [], W = 8, Rr = rng(77);
    for (let r = 0; r < 5; r++) for (let x = -W / 2; x < W / 2; x += 0.26 + Rr() * 0.06) plants.push({ geo: lib.standing[(Rr() * lib.standing.length) | 0], x: x + (r % 2) * 0.13, z: -r * cornRow, ry: Math.PI / 2 + (Rr() - 0.5) * 1.2, s: 0.92 + Rr() * 0.16, shade: [1, 0.78, 0.62, 0.5, 0.42][r] });
    // the rows further back sit in shade
    const wallTex = bakeCard(renderer, atlas, plants, W, 3.4, 1024, 448, light, true, mips);
    wallTex.wrapS = THREE.RepeatWrapping;
    const wallMat = new THREE.MeshBasicMaterial({ map: wallTex, color: new THREE.Color(0.62, 0.62, 0.62), side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true }); // it stands a few rows back, in the shade
    const strip = (pts) => { // pts: [[X, Z]] along the edge, game coordinates
      const pos = [], uv = [], idx = []; let len = 0;
      pts.forEach(([X, Z], i) => { if (i) len += Math.hypot(X - pts[i - 1][0], Z - pts[i - 1][1]); pos.push(X, -0.1, -Z, X, 3.3, -Z); uv.push(len / W, 0, len / W, 1); if (i < pts.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      bg.add(new THREE.Mesh(g, wallMat));
    };
    for (const off of [4.5, 9]) {
      const P = [];
      const L0 = hole.left(4) - off, R0 = hole.right(4) + off;
      for (let Z = -30; Z <= hole.far(L0) + off; Z += 1) P.push([hole.left(Z) - off, Z]);
      for (let X = L0; X <= R0; X += 1) P.push([X, hole.far(X) + off]);
      for (let Z = hole.far(R0) + off; Z >= -30; Z -= 1) P.push([hole.right(Z) + off, Z]);
      strip(P);
      // and behind you, past the 3D corn
      const B = []; for (let X = -40; X <= 40; X += 1) B.push([X, Math.min(hole.back(X), 1.4) - off - 6]);
      strip(B);
    }
    // other fields on the horizon: the same corn, far off and hazy
    for (const [r, h] of [[260, 4], [520, 7]]) {
      const g = new THREE.CylinderGeometry(r, r, h, 160, 1, true); g.translate(0, h / 2 - 0.4, 0);
      const t = wallTex.clone(); t.needsUpdate = true; t.repeat.set(Math.round(r * 6.28 / (W * h / 3.4)), 1);
      bg.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, alphaTest: 0.5 })));
    }
  }
  // leaf litter floating on the water, drawn just over it
  if (litter.length) {
    const lm = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    lm.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); };
    const mesh = new THREE.Mesh(litterGeo(R, litter), lm); mesh.renderOrder = 1; bg.add(mesh);
  }
  return { atlas, lib };
}
