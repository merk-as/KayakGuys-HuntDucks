/* Hunt: Flooded Timber (unlocks with a best score)
 * One file per hunt. To add a hunt, copy this file, change it, and add a <script> line for it in index.html.
 * Fields are explained in CONTRIBUTING.md. Run `node tools/check.mjs` before you open a pull request.
 */
(window.KG_HUNTS = window.KG_HUNTS || []).push({
  id: 'timber',
  name: 'Flooded Timber',
  sub: 'Greenheads dropping through the treetops into a hole in the woods.',
  unlock: 700, // best score on any hunt that opens this one
  sky: 'clear', // dawn, clear, overcast, first or fog
  scene: { water: 'marsh', season: 0.95, hide: 0.55, timber: true, plants: { smartweed: 1, sedge: 0.5, millet: 0, cattail: 0, bulrush: 0 } }, // hardwoods standing in water
  // an open hole in the woods with a couple of old sloughs running off through the trees
  map: {
    across: 240, rough: 0.5,
    water: [
      { at: [0, 0], r: [29, 20], turn: 15 }, { at: [18, 10], r: [16, 13], turn: -30 },
      { path: [[28, 20], [58, 44], [78, 84], [120, 120]], wide: [13, 9, 14, 9] }, { at: [74, 68], r: [24, 21], turn: 20 },
      { path: [[-26, -6], [-56, -26], [-78, -62], [-120, -80]], wide: [12, 9, 14, 9] }, { at: [-72, -50], r: [22, 24] },
    ],
    spots: [{ name: 'South oaks', at: [-4, -21], face: 10 }, { name: 'Beaver slough', at: [60, 58], face: 60 }, { name: 'West hole', at: [-88, -66], face: 60 }],
  },
  flight: { over: 17 }, // birds stay above the treetops (yards) until they drop into the hole
  mix: { mallard: 52, wood_duck: 16, gadwall: 12, green_winged_teal: 10, american_wigeon: 6, northern_pintail: 4 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 0 }, wood_duck: { max: 2 }, northern_pintail: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, greenheads only. No hens', 'Wood ducks: 2', 'Pintail: 1', 'Everything else counts toward your 6'],
  tip: 'Greenheads only. In the shade of the timber a green head can look black, so check the body: a drake mallard has a pale gray belly and a dark chest. A hen is mottled brown all over.',
  decoys: { drake: ['decoy_mallard_drake', 'decoy_mallard_drake', 'decoy_mallard_drake', 'decoy_gadwall_drake'], hen: ['decoy_mallard_hen'] },
});
