/* Hunt: Big Water
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'late',
  name: 'Big Water',
  sub: 'Gray skies, divers on the move, a few mallards hanging on.',
  sky: 'overcast', // dawn, clear or overcast
  scene: { water: 'big', season: 0.85, hide: 0.8, plants: { bulrush: 1, cattail: 0.7, sedge: 0.7, smartweed: 0.45, millet: 0 } }, // late season on open water
  mix: { canvasback: 15, redhead: 22, lesser_scaup: 22, mallard: 23, gadwall: 10, american_wigeon: 8 },
  rules: { bag: 6, limits: { canvasback: { max: 1 }, redhead: { max: 2 }, lesser_scaup: { max: 1 }, mallard: { max: 4, hen: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Canvasback: 1', 'Redheads: 2', 'Scaup: 1', 'Mallards: 4, only 1 hen'],
  tip: 'Canvasback: long sloping forehead and a bright white back. Redhead: round head, gray back. Both have black chests. Scaup show a white stripe along the trailing edge of the wing.',
  decoys: { drake: ['decoy_scaup_drake', 'decoy_canvasback_drake', 'decoy_redhead_drake', 'decoy_scaup_drake'], hen: ['decoy_scaup_hen', 'decoy_redhead_hen'] },
});
