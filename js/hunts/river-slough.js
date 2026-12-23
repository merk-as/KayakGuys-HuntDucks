/* Hunt: River Slough
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'slough',
  name: 'River Slough',
  sub: 'Tucked under a cut bank on a shallow, sandy river bend. Wood ducks at first light.',
  sky: 'dawn', // dawn, clear or overcast
  scene: { water: 'river', season: 0.6, hide: 1.1, plants: { willow: 1, sedge: 0.8, smartweed: 0.6, millet: 0.3 } }, // shallow sandy river: cut bank on your right, sandbar across, timber all round
  // a sandy prairie river: each bend has a steep cut bank on the outside and a sandbar on the inside
  map: {
    across: 300,
    water: [{ path: [[-260, -120], [-190, -60], [-128, -44], [-74, -76], [-26, -62], [2, -8], [34, 44], [92, 50], [138, 6], [196, 0], [270, 60]], wide: [38, 40, 44, 38, 42, 46, 42, 40, 44, 40, 40] }],
    spots: [{ name: 'Lower sandbar', at: [-14, -30], face: 40 }, { name: 'Upper bend', at: [72, 34], face: 65 }, { name: 'Cut bank', at: [-104, -72], face: 85 }],
  },
  flight: { from: 'ahead', climb: 26, channel: 0.6 }, // most birds follow the water round the bends, the rest drop in over the timber; all climb over the trees to leave
  mix: { wood_duck: 30, mallard: 24, green_winged_teal: 18, gadwall: 14, american_wigeon: 8, northern_shoveler: 6 },
  rules: { bag: 6, limits: { wood_duck: { max: 3 }, mallard: { max: 4, hen: 2 } } },
  text: ['Bag limit: 6 ducks total', 'Wood ducks: 3', 'Mallards: 4, no more than 2 hens', 'Everything else counts toward your 6'],
  tip: 'Wood ducks come in fast and low with their heads up. Look for the long square tail and, on hens, the white teardrop around the eye. A fourth woodie ends your hunt.',
  decoys: { drake: ['decoy_green_winged_teal_drake', 'decoy_mallard_drake'], hen: ['decoy_mallard_hen', 'decoy_green_winged_teal_hen'] },
});
