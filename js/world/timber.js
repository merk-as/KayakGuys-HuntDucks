/* Flooded timber (scene.timber): a hole in standing hardwoods with the water up around the trunks.
 *
 * The trees come from the hunt's map (MarshMap: M.tree), so they stand in the same places on the map screen.
 * Close trunks are real round ones; the crowns, and whole trees farther back, are painted cards that face the
 * kayak (it never moves during a hunt, so they never show their edges).
 * Yards, in the game's frame (X right, Z ahead, water at Y = 0); three.js gets (X, Y, -Z).
 */
import * as THREE from 'three';
import { paintTree, canvasTex } from './river.js?v=2026122301';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// furrowed gray bark, with the dark band high water leaves around the bottom
function barkTex(R) {
  return canvasTex(256, 1024, (g, w, h) => {
    g.fillStyle = 'rgb(104,96,86)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { // plates and furrows, longer than they are wide
      const x = R() * w, y = R() * h, l = 14 + R() * 46, k = R();
      g.strokeStyle = k < 0.5 ? `rgba(48,42,36,${0.25 + R() * 0.4})` : `rgba(${146 + R() * 26},${138 + R() * 22},${124 + R() * 20},${0.16 + R() * 0.3})`;
      g.lineWidth = 1 + R() * 3; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (R() - 0.5) * 9, y + l / 2, x + (R() - 0.5) * 7, y + l); g.stroke();
    }
    for (let i = 0; i < 240; i++) { g.fillStyle = `rgba(${112 + R() * 30},${124 + R() * 24},${92 + R() * 20},${0.1 + R() * 0.2})`; g.beginPath(); g.ellipse(R() * w, h * (0.35 + R() * 0.6), 4 + R() * 12, 6 + R() * 16, 0, 0, 7); g.fill(); } // lichen and moss
    const wet = g.createLinearGradient(0, h * 0.86, 0, h); wet.addColorStop(0, 'rgba(30,26,22,0)'); wet.addColorStop(0.35, 'rgba(30,26,22,0.55)'); wet.addColorStop(1, 'rgba(24,22,18,0.8)');
    g.fillStyle = wet; g.fillRect(0, h * 0.84, w, h * 0.16);
  });
}

// env: { groups, P, R, low, rng, coverageMips, view }
export function buildTimber({ groups, P, R, low, rng, coverageMips, view: V }) {
  const sharp = (tex) => { tex.mipmaps = coverageMips(tex.image); tex.generateMipmaps = false; tex.minFilter = THREE.LinearMipmapLinearFilter; }; // keep thin limbs from vanishing far off
  // the woods closing in behind the last trees: rows of the same oaks, paler the farther back they are
  for (const [r, h, sd, rep, pale] of [[205, 27, 11, 5, 0.62], [128, 25, 12, 4, 0.4]]) {
    const Rr = rng(sd), W = low ? 1024 : 2048, Hh = W / 4, m = P.mist;
    const tex = canvasTex(W, Hh, (g) => {
      for (let i = 0; i < 34; i++) { const w = Hh * 0.62, x = ((i + Rr() * 0.8) / 34) * W, hh = Hh * lerp(0.72, 1, Rr()); for (const wrap of [0, x + w / 2 > W ? -W : W]) { g.save(); g.translate(x - w / 2 + wrap, Hh - hh); paintTree(g, w, hh, rng(sd * 100 + i), 'oak', 0); g.restore(); } }
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(${m[0] * 0.8},${m[1] * 0.78},${m[2] * 0.76},${pale})`; g.fillRect(0, 0, W, Hh);
    });
    tex.repeat.set(rep, 1); tex.wrapT = THREE.ClampToEdgeWrapping; sharp(tex);
    const g = new THREE.CylinderGeometry(r, r, h, 140, 1, true); g.translate(0, h / 2 - 0.3, 0);
    groups.bg.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, side: THREE.BackSide, alphaTest: 0.4 })));
  }
  // every tree near enough to draw, from the map
  const far = low ? 78 : 120, C = V.map.TREE, near = [], cards = [];
  const i0 = Math.floor((V.pose.x - far) / C), i1 = Math.ceil((V.pose.x + far) / C), j0 = Math.floor((V.pose.y - far) / C), j1 = Math.ceil((V.pose.y + far) / C);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const t = V.map.tree(i, j); if (!t) continue;
    const [X, Z] = V.toKayak(t.x, t.y), r = Math.hypot(X, Z);
    if (r > far || r < 3.4 || (Z > 0 && r < 9 && Math.abs(X) < 2.2 + Z * 0.55)) continue; // room for the kayak, and to shoot
    const q = { X, Z, r, h: t.h, w: t.h * 0.0115 * (0.8 + t.k * 0.5), k: t.k };
    cards.push(q); if (r < (low ? 34 : 55)) near.push(q);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), eul = new THREE.Euler(), col = new THREE.Color();

  // the trunks: flared at the water, a little lean
  const prof = [[1.75, -0.02], [1.32, 0.022], [1.1, 0.07], [1, 0.16], [0.9, 0.4], [0.7, 0.7], [0.5, 1]].map(([x, y]) => new THREE.Vector2(x, y)); // the card takes over above, where the trunk thins
  const trunk = new THREE.LatheGeometry(prof, low ? 9 : 14);
  { const u = trunk.attributes.uv, y = trunk.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, y.getY(i)); }
  const bark = barkTex(rng(77)); bark.wrapT = THREE.ClampToEdgeWrapping;
  if (near.length) {
    const mesh = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ map: bark, color: new THREE.Color(1.7, 1.66, 1.6) }), near.length);
    near.forEach((t, i) => {
      eul.set((t.k - 0.5) * 0.05, t.k * 40, (((t.k * 7) % 1) - 0.5) * 0.05); q.setFromEuler(eul);
      v.set(t.X, -0.1, -t.Z); s.set(t.w, t.h * 0.25, t.w); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
      const k = 0.82 + t.k * 0.3; mesh.setColorAt(i, col.setRGB(k, k * 0.99, k * 0.96));
    });
    mesh.frustumCulled = false; groups.bg.add(mesh);
  }

  // crowns and far trees
  const nVar = low ? 4 : 6, S = low ? 512 : 1024, plane = new THREE.PlaneGeometry(1, 1); plane.translate(0, 0.5, 0);
  { const nn = plane.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); }
  for (let k = 0; k < nVar; k++) {
    const list = cards.filter((_, i) => i % nVar === k); if (!list.length) continue;
    const Rt = rng(640 + k), tex = canvasTex(S / 2, S, (g) => paintTree(g, S / 2, S, Rt, 'oak', low ? 0 : k % 2 ? 0.05 : 0.01), false); sharp(tex);
    const solid = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: new THREE.Color(0.9, 0.9, 0.9) });
    const soft = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.03, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(0.9, 0.9, 0.9) });
    const place = (mesh, L) => {
      L.forEach((t, i) => {
        eul.set(0, Math.atan2(t.X, -t.Z) + Math.PI, 0); q.setFromEuler(eul);
        v.set(t.X, -0.1, -t.Z); s.set(t.h * 0.5 * (t.k < 0.5 ? -1 : 1), t.h, 1); m4.compose(v, q, s); mesh.setMatrixAt(i, m4);
        const c = 0.8 + t.k * 0.3; mesh.setColorAt(i, col.setRGB(c, c * 0.985, c * 0.96));
      });
      mesh.frustumCulled = false; groups.bg.add(mesh);
    };
    place(new THREE.InstancedMesh(plane, solid, list.length), list);
    // the fine twigs, see-through, only where they are close enough to make out (they are the slow part to draw)
    const L = list.filter((t) => t.r < (low ? 0 : 62)); if (L.length) { const m = new THREE.InstancedMesh(plane, soft, L.length); m.renderOrder = 1; place(m, L); }
  }

  // drift: limbs and logs down in the water round the edge of the hole
  const logs = [];
  for (let k = 0; k < 400 && logs.length < 16; k++) {
    const a = (R() - 0.5) * 2.6, r = lerp(13, 46, R()), X = Math.sin(a) * r, Z = Math.cos(a) * r, w = V.water(X, Z);
    if (w < 1.5 && w > -5) logs.push([X, Z, R()]);
  }
  if (logs.length) {
    const g = new THREE.CylinderGeometry(0.75, 1, 1, 8, 1); g.rotateZ(Math.PI / 2);
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ map: bark, color: new THREE.Color(0.62, 0.6, 0.56) }), logs.length);
    logs.forEach(([X, Z, k], i) => { eul.set(k * 6, k * 9, (k - 0.3) * 0.16); q.setFromEuler(eul); v.set(X, 0.02, -Z); s.set(lerp(1.8, 5, k), lerp(0.1, 0.22, k), lerp(0.1, 0.22, k)); m4.compose(v, q, s); mesh.setMatrixAt(i, m4); });
    mesh.frustumCulled = false; groups.bg.add(mesh);
  }
}
