/* Hunt: September Teal
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'teal',
  name: 'September Teal',
  sub: 'Early teal season. Drakes are still in drab eclipse feathers.',
  sky: 'clear', // dawn, clear or overcast
  scene: { water: 'pond', season: 0.15, plants: { smartweed: 1, millet: 0.8, sedge: 0.7, cattail: 0.4, bulrush: 0.1 } }, // small early-season marsh pond
  // prairie potholes: a small shallow pond with a mud-and-millet bar through it, and a creek joining the next one
  map: {
    across: 220, potholes: 1, rafts: 0.5,
    water: [
      { at: [0, 2], r: [44, 30], turn: 18 }, { at: [30, 24], r: [22, 18] }, { at: [-34, -20], r: [20, 15], turn: -20 },
      { path: [[38, 30], [60, 50], [74, 78], [110, 92]], wide: [12, 7, 11, 8] }, { at: [76, 76], r: [24, 16], turn: 30 },
      { path: [[-44, -26], [-64, -52], [-60, -84], [-96, -120]], wide: [10, 6, 9, 6] }, { at: [-62, -74], r: [17, 21] }, { at: [-74, 48], r: [22, 13], turn: 40 },
    ],
    land: [{ at: [-14, 12], r: [8, 3.6], turn: -30 }, { at: [16, -10], r: [5, 3] }],
    spots: [{ name: 'North shore', at: [6, 34], face: 205 }, { name: 'Creek mouth', at: [40, 8], face: 270 }, { name: 'Next pond', at: [92, 66], face: 300 }],
  },
  eclipse: true, // drakes still in drab eclipse plumage (they use the hen look)
  mix: { blue_winged_teal: 38, green_winged_teal: 22, wood_duck: 13, northern_shoveler: 15, mallard: 8, american_wigeon: 4 },
  rules: { bag: 6, only: ['blue_winged_teal', 'green_winged_teal'] },
  text: ['Teal only: blue-winged and green-winged', 'Bag limit: 6 teal', 'Wood ducks, shovelers, mallards and everything else: closed'],
  tip: 'Shovelers flash the same powder-blue forewing as blue-winged teal. Look for the huge spoon bill and the bigger, slower bird. Wood ducks have long square tails and big heads.',
  decoys: { drake: ['decoy_blue_winged_teal_drake', 'decoy_green_winged_teal_drake'], hen: ['decoy_blue_winged_teal_hen', 'decoy_green_winged_teal_hen'] },
});
