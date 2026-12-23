/* Hunt: Big Water
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'late',
  name: 'Big Water',
  sub: 'Gray skies, divers on the move, a few mallards hanging on.',
  sky: 'overcast', // dawn, clear or overcast
  scene: { water: 'big', season: 0.85, hide: 0.8, plants: { bulrush: 1, cattail: 0.7, sedge: 0.7, smartweed: 0.45, millet: 0 } }, // late season on open water
  // a bay off a big reservoir: open lake to the north, bulrush points and rafts of cover along a broken south shore
  map: {
    across: 440, potholes: 0.35, rafts: 0.3,
    water: [
      { at: [0, 190], r: [420, 168] }, { at: [-70, 10], r: [78, 62], turn: 15 }, { at: [96, 18], r: [58, 66], turn: -20 }, { at: [180, 60], r: [70, 60] }, { at: [-190, 50], r: [70, 54] },
      { path: [[-90, -30], [-118, -78], [-100, -130], [-150, -190]], wide: [36, 18, 26, 14] }, { path: [[104, -30], [132, -76], [120, -130]], wide: [30, 16, 20] },
    ],
    land: [{ at: [-18, 58], r: [22, 8], turn: 20 }, { at: [44, 92], r: [16, 6], turn: -15 }, { at: [-104, 74], r: [18, 7], turn: -30 }, { at: [150, 74], r: [20, 9], turn: 25 }, { at: [-76, -2], r: [10, 6] }],
    spots: [{ name: 'Middle point', at: [12, 26], face: 350 }, { name: 'Bulrush island', at: [44, 98], face: 20 }, { name: 'West bay', at: [-70, -46], face: 10 }],
  },
  mix: { canvasback: 15, redhead: 22, lesser_scaup: 22, mallard: 23, gadwall: 10, american_wigeon: 8 },
  rules: { bag: 6, limits: { canvasback: { max: 1 }, redhead: { max: 2 }, lesser_scaup: { max: 1 }, mallard: { max: 4, hen: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Canvasback: 1', 'Redheads: 2', 'Scaup: 1', 'Mallards: 4, only 1 hen'],
  tip: 'Canvasback: long sloping forehead and a bright white back. Redhead: round head, gray back. Both have black chests. Scaup show a white stripe along the trailing edge of the wing.',
  decoys: { drake: ['decoy_scaup_drake', 'decoy_canvasback_drake', 'decoy_redhead_drake', 'decoy_scaup_drake'], hen: ['decoy_scaup_hen', 'decoy_redhead_hen'] },
});
