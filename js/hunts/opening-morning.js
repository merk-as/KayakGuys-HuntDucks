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
  mix: { mallard: 30, gadwall: 15, american_wigeon: 11, green_winged_teal: 13, northern_pintail: 11, northern_shoveler: 10, wood_duck: 5, blue_winged_teal: 5 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 }, wood_duck: { max: 2 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Wood ducks: 2', 'Everything else counts toward your 6'],
  tip: 'Hen mallards and gadwall look alike. Watch the wing: blue speculum with white borders is a mallard, a white square on the trailing edge is a gadwall.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_gadwall_drake', 'decoy_mallard_drake', 'decoy_american_wigeon_drake'], hen: ['decoy_mallard_hen', 'decoy_gadwall_hen'] },
});
