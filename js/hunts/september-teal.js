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
  eclipse: true, // drakes still in drab eclipse plumage (they use the hen look)
  mix: { blue_winged_teal: 38, green_winged_teal: 22, wood_duck: 13, northern_shoveler: 15, mallard: 8, american_wigeon: 4 },
  rules: { bag: 6, only: ['blue_winged_teal', 'green_winged_teal'] },
  text: ['Teal only: blue-winged and green-winged', 'Bag limit: 6 teal', 'Wood ducks, shovelers, mallards and everything else: closed'],
  tip: 'Shovelers flash the same powder-blue forewing as blue-winged teal. Look for the huge spoon bill and the bigger, slower bird. Wood ducks have long square tails and big heads.',
  decoys: { drake: ['decoy_blue_winged_teal_drake', 'decoy_green_winged_teal_drake'], hen: ['decoy_blue_winged_teal_hen', 'decoy_green_winged_teal_hen'] },
});
