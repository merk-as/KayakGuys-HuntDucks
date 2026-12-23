/* Hunt: Shooting Light (unlocks with a best score)
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'first',
  name: 'Shooting Light',
  sub: 'Half an hour before sunrise. The first birds are only shapes.',
  unlock: 1100, // best score on any hunt that opens this one
  sky: 'first', // dawn, clear, overcast, first or fog. first: it gets lighter as the hunt goes on
  scene: { water: 'marsh', season: 0.8, hide: 0.95, plants: { millet: 1, smartweed: 0.8, sedge: 0.6, cattail: 0.35, bulrush: 0.2 } }, // a millet flat before sunrise
  // a refuge millet flat: long shallow pools between low dikes
  map: {
    across: 320, potholes: 0.3, rafts: 0.35, rough: 0.7,
    water: [
      { at: [0, 0], r: [86, 34], turn: 6 }, { at: [20, 62], r: [90, 20], turn: 8 }, { at: [-24, -62], r: [80, 20], turn: 4 },
      { path: [[-40, 0], [-54, 34], [-40, 62]], wide: [16, 11, 16] }, { path: [[44, -4], [58, -34], [40, -60]], wide: [16, 11, 16] }, { path: [[80, 6], [120, 22], [170, 14], [230, 40]], wide: [30, 20, 26, 20] },
    ],
    land: [{ at: [-10, 8], r: [12, 4], turn: 10 }, { at: [44, 8], r: [9, 4], turn: -15 }],
    spots: [{ name: 'Middle dike', at: [6, -32], face: 350 }, { name: 'North pool', at: [10, 44], face: 20 }, { name: 'South pool', at: [-30, -82], face: 10 }],
  },
  mix: { mallard: 26, northern_pintail: 16, green_winged_teal: 16, gadwall: 14, american_wigeon: 10, wood_duck: 10, northern_shoveler: 8 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 1 }, northern_pintail: { max: 1 }, wood_duck: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, only 1 hen', 'Pintail: 1', 'Wood duck: 1', 'Everything else counts toward your 6'],
  tip: 'In low light, go by shape first. Pintails are long and thin with a pointed tail, teal are tiny and fast, and wood ducks have a big head and a long square tail. If you can\u2019t tell, wait for more light.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_northern_pintail_drake', 'decoy_green_winged_teal_drake'], hen: ['decoy_mallard_hen'] },
});
