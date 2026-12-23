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
  // a corn field with a wet swale through it: flooded and knocked down in the low ground, standing corn on the rises
  map: {
    across: 280, rough: 0.45, rows: 12,
    water: [
      { at: [-8, 0], r: [46, 34], turn: 14 }, { at: [40, 24], r: [38, 24], turn: -24 }, { path: [[60, 34], [92, 62], [104, 104], [150, 150]], wide: [36, 26, 34, 24] },
      { path: [[-34, -12], [-72, -36], [-86, -78], [-130, -112]], wide: [40, 26, 38, 24] }, { at: [-84, -66], r: [26, 22] }, { path: [[-14, 24], [-30, 58], [-22, 98]], wide: [26, 14, 20] },
    ],
    land: [{ at: [18, 6], r: [4, 13], turn: 12 }, { at: [-66, -30], r: [4, 11], turn: 12 }, { at: [74, 44], r: [4, 12], turn: 12 }],
    spots: [{ name: 'South rows', at: [-14, -34], face: 12 }, { name: 'East arm', at: [70, 12], face: 330 }, { name: 'West swale', at: [-104, -60], face: 100 }],
  },
  mix: { mallard: 34, northern_pintail: 22, green_winged_teal: 16, american_wigeon: 10, northern_shoveler: 10, gadwall: 8 },
  rules: { bag: 6, limits: { mallard: { max: 4, hen: 2 }, northern_pintail: { max: 1 } } },
  text: ['Bag limit: 6 ducks total', 'Mallards: 4, no more than 2 hens', 'Pintail: 1', 'Everything else counts toward your 6'],
  tip: 'Pintails pour into fields in big flocks, so it is easy to shoot a second one. Look for the long thin neck, slim wings and needle tail. Hen pintails are plain gray-brown with a gray bill.',
  decoys: { drake: ['decoy_northern_pintail_drake', 'decoy_mallard_drake'], hen: ['decoy_mallard_hen', 'decoy_northern_pintail_hen'] },
});
