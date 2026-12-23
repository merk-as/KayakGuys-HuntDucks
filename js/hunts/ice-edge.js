/* Hunt: Ice Edge
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'ice',
  name: 'Ice Edge',
  sub: 'Snow spitting over the last open water. Big northern mallards.',
  sky: 'overcast', // dawn, clear or overcast
  scene: { water: 'marsh', season: 1, hide: 0.9, ice: 1, snow: 0.8, snowfall: 0.7, plants: { cattail: 1, bulrush: 0.6, sedge: 0.7, smartweed: 0.4, millet: 0.2 } }, // shelf ice, snow, flurries
  // mid-winter: the marsh is locked up except where the current keeps a channel and a few holes open
  map: {
    across: 300, potholes: 0.5,
    water: [
      { at: [6, 0], r: [82, 50], turn: 10 }, { at: [-60, 46], r: [40, 26], turn: -25 }, { at: [70, -46], r: [36, 26] },
      { path: [[-70, 50], [-112, 82], [-150, 80], [-220, 120]], wide: [26, 16, 22, 16] }, { path: [[78, -50], [112, -86], [160, -92], [220, -130]], wide: [24, 16, 22, 14] },
    ],
    land: [{ at: [-8, 26], r: [13, 6], turn: -15 }, { at: [36, -22], r: [10, 5], turn: 30 }, { at: [-44, -8], r: [8, 5] }],
    open: [
      { path: [[-150, 82], [-108, 78], [-68, 48], [-28, 6], [16, -6], [56, -34], [84, -56], [114, -86], [160, -94]], wide: [6, 7, 11, 17, 13, 11, 19, 8, 7] },
      { at: [-24, -24], r: [18, 20], turn: 20 }, { at: [30, 30], r: [16, 18] }, { at: [-74, 58], r: [24, 23], turn: -20 }, { at: [78, -58], r: [23, 22] }, { at: [6, 40], r: [15, 12] },
    ],
    spots: [{ name: 'South bank', at: [-24, -42], face: 0 }, { name: 'North hole', at: [30, 48], face: 190 }, { name: 'Spring head', at: [-78, 74], face: 160 }],
  },
  mix: { mallard: 46, gadwall: 14, green_winged_teal: 12, northern_pintail: 10, redhead: 8, canvasback: 5, american_wigeon: 5 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 }, redhead: { max: 2 }, canvasback: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Redheads: 2', 'Canvasback: 1'],
  tip: 'Late-season hen mallards and gadwall both look brown against the snow. Check the wing: blue speculum is a mallard, a white square is a gadwall. Count your hens.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_mallard_drake', 'decoy_gadwall_drake'], hen: ['decoy_mallard_hen', 'decoy_gadwall_hen'] },
});
