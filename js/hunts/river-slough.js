/* Hunt: River Slough
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'slough',
  name: 'River Slough',
  sub: 'Tucked into the bank of a backwater bend. Wood ducks at first light.',
  sky: 'dawn', // dawn, clear or overcast
  scene: { water: 'river', season: 0.55, hide: 1.1, plants: { smartweed: 1, sedge: 0.9, millet: 0.4, cattail: 0.35, bulrush: 0.2 } }, // narrow channel, banks close on both sides
  mix: { wood_duck: 30, mallard: 24, green_winged_teal: 18, gadwall: 14, american_wigeon: 8, northern_shoveler: 6 },
  rules: { bag: 6, limits: { wood_duck: { max: 3 }, mallard: { max: 4, hen: 2 } } },
  text: ['Bag limit: 6 ducks total', 'Wood ducks: 3', 'Mallards: 4, no more than 2 hens', 'Everything else counts toward your 6'],
  tip: 'Wood ducks come in fast and low with their heads up. Look for the long square tail and, on hens, the white teardrop around the eye. A fourth woodie ends your hunt.',
  decoys: { drake: ['decoy_mallard_drake'], hen: ['decoy_mallard_hen'] },
});
