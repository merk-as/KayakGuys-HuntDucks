/* Hunt: Ice Edge
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'ice',
  name: 'Ice Edge',
  sub: 'Snow spitting over the last open water. Big northern mallards.',
  sky: 'overcast', // dawn, clear or overcast
  scene: { water: 'marsh', season: 1, hide: 0.9, ice: 1, snow: 0.8, snowfall: 0.7, plants: { cattail: 1, bulrush: 0.6, sedge: 0.7, smartweed: 0.4, millet: 0.2 } }, // shelf ice, snow, flurries
  mix: { mallard: 46, gadwall: 14, green_winged_teal: 12, northern_pintail: 10, redhead: 8, canvasback: 5, american_wigeon: 5 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 }, redhead: { max: 2 }, canvasback: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Redheads: 2', 'Canvasback: 1'],
  tip: 'Late-season hen mallards and gadwall both look brown against the snow. Check the wing: blue speculum is a mallard, a white square is a gadwall. Count your hens.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_mallard_drake', 'decoy_gadwall_drake'], hen: ['decoy_mallard_hen', 'decoy_gadwall_hen'] },
});
