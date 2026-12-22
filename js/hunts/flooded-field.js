/* Hunt: Flooded Field
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'field',
  name: 'Flooded Field',
  sub: 'Sheet water over cut corn. Pintails and mallards dropping in to feed.',
  sky: 'clear', // dawn, clear or overcast
  scene: { water: 'field', season: 0.8 }, // tucked into standing corn over a flooded, knocked-down hole (the corn is built in js/world/corn.js)
  mix: { mallard: 34, northern_pintail: 22, green_winged_teal: 16, american_wigeon: 10, northern_shoveler: 10, gadwall: 8 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Everything else counts toward your 6'],
  tip: 'Pintails pour into fields in big flocks, so it is easy to shoot a second one. Look for the long thin neck, slim wings and needle tail. Hen pintails are plain gray-brown with a gray bill.',
  decoys: { drake: ['decoy_northern_pintail_drake', 'decoy_mallard_drake'], hen: ['decoy_mallard_hen', 'decoy_northern_pintail_hen'] },
});
