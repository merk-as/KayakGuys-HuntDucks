/* Hunt: Socked In (unlocks with a best score)
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'fog',
  name: 'Socked In',
  sub: 'Thick fog on a bulrush marsh. You hear them before you see them.',
  unlock: 900, // best score on any hunt that opens this one
  sky: 'fog', // dawn, clear, overcast, first or fog
  scene: { water: 'marsh', season: 0.7, hide: 0.9, plants: { bulrush: 1, sedge: 0.8, cattail: 0.4, smartweed: 0.5, millet: 0.2 } }, // bulrush marsh in the fog
  // a wide shallow marsh broken up by bulrush islands
  map: {
    across: 280, potholes: 0.5, rafts: 1,
    water: [
      { at: [0, 0], r: [66, 50], turn: -8 }, { at: [58, 30], r: [40, 30], turn: 25 }, { at: [-60, -26], r: [36, 30] },
      { path: [[70, 36], [104, 66], [120, 110], [170, 140]], wide: [30, 20, 26, 18] }, { path: [[-70, -30], [-104, -52], [-120, -98], [-170, -120]], wide: [28, 18, 24, 16] },
    ],
    land: [{ at: [22, 20], r: [10, 5], turn: 35 }, { at: [-30, 14], r: [9, 5], turn: -20 }, { at: [40, -16], r: [7, 5] }],
    spots: [{ name: 'Bulrush point', at: [-4, -44], face: 5 }, { name: 'East pocket', at: [84, 24], face: 280 }, { name: 'West pocket', at: [-88, -20], face: 110 }],
  },
  mix: { gadwall: 26, mallard: 24, american_wigeon: 14, green_winged_teal: 12, northern_shoveler: 8, northern_pintail: 8, redhead: 8 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 1 }, northern_pintail: { max: 1 }, redhead: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, only 1 hen', 'Pintail: 1', 'Redhead: 1', 'Everything else counts toward your 6'],
  tip: 'Fog washes out color, so go by shape and pattern. A gadwall shows a white square on the back of the wing. A wigeon shows a big white patch on the front of the wing and a white belly.',
  decoys: { drake: ['decoy_gadwall_drake', 'decoy_mallard_drake', 'decoy_american_wigeon_drake'], hen: ['decoy_gadwall_hen', 'decoy_mallard_hen'] },
});
