/* Hunt: Opening Morning
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'opener',
  name: 'Opening Morning',
  sub: 'Puddle ducks working a Kansas marsh at sunrise.',
  sky: 'dawn', // dawn, clear or overcast
  scene: { water: 'marsh', season: 0.45, plants: { smartweed: 1, sedge: 0.8, cattail: 0.7, bulrush: 0.35, millet: 0.3 } }, // cattail marsh
  // a cattail marsh: one broad pool with a neck of open water winding off to the northeast, islands and back sloughs
  map: {
    across: 300, potholes: 0.7, rafts: 0.75,
    water: [
      { at: [18, 6], r: [72, 44], turn: -12 }, { at: [-46, -34], r: [38, 30] }, { at: [-8, 62], r: [34, 22], turn: 30 },
      { path: [[-8, 60], [-52, 74], [-96, 62], [-140, 84], [-220, 78]], wide: [22, 14, 20, 12, 18] },
      { path: [[70, 10], [106, 34], [128, 78], [170, 104], [230, 150]], wide: [34, 20, 30, 18, 26] }, { at: [126, 74], r: [30, 22], turn: 40 },
      { path: [[-56, -40], [-84, -78], [-70, -124], [-110, -170]], wide: [20, 11, 16, 12] }, { path: [[40, -20], [72, -62], [64, -104], [110, -150]], wide: [18, 12, 24, 12] },
    ],
    land: [{ at: [34, 26], r: [15, 7], turn: -25 }, { at: [-20, 8], r: [9, 6], turn: 30 }, { at: [62, -14], r: [8, 5] }, { at: [-42, -52], r: [8, 5] }],
    spots: [{ name: 'West point', at: [-52, -4], face: 92 }, { name: 'North slough', at: [-22, 74], face: 160 }, { name: 'Northeast neck', at: [112, 92], face: 190 }],
  },
  mix: { mallard: 30, gadwall: 15, american_wigeon: 11, green_winged_teal: 13, northern_pintail: 11, northern_shoveler: 10, wood_duck: 5, blue_winged_teal: 5 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 }, wood_duck: { max: 2 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Wood ducks: 2', 'Everything else counts toward your 6'],
  tip: 'Hen mallards and gadwall look alike. Watch the wing: blue speculum with white borders is a mallard, a white square on the trailing edge is a gadwall.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_gadwall_drake', 'decoy_mallard_drake', 'decoy_american_wigeon_drake'], hen: ['decoy_mallard_hen', 'decoy_gadwall_hen'] },
});
