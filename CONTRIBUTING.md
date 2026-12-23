# Contributing

Thanks for helping. The game is split into areas so you can work on one without touching the others.
**Please keep each pull request to one area.** GitHub lists the areas a pull request changes, and a pull
request that stays in one area is much easier to review and merge.

| Area | Folder | Good first change? |
| --- | --- | --- |
| Hunts | `js/hunts/` | Yes. A new hunt is one new file plus one line in `index.html` |
| 3D scene | `js/world/world3d.js` (the corn field is in `js/world/corn.js`; the river's banks, timber and sandy bottom are in `js/world/river.js`) | Yes, if you know three.js |
| Species data | `js/data/` | Corrections to field marks and colors |
| Menus and styles | `index.html`, `style.css` | Small fixes |
| Core game | `js/core/` | Talk to us first in an issue |

Before you open a pull request, run `node tools/check.mjs` and play a hunt in a phone-sized browser window.

## Add a hunt

1. Copy `js/hunts/opening-morning.js` to a new file, for example `js/hunts/flooded-timber.js`.
2. Change the fields (below).
3. Add one line to `index.html`, with the other hunts and before `js/core/game.js`:
   `<script defer src="js/hunts/flooded-timber.js"></script>`
4. Run `node tools/check.mjs`.

| Field | What it is |
| --- | --- |
| `id` | Short unique name, letters only. Best scores are saved under it, so don't change it later. |
| `name`, `sub` | Title and one-line description on the hunt list. |
| `unlock` | Optional. The best score, on any hunt, that opens this one (1 to 1300). Leave it out and the hunt is open from the start. |
| `sky` | `dawn`, `clear`, `overcast`, `first` (before sunrise, getting lighter as the hunt goes on) or `fog` (thick, slowly thinning). Sets the light and the marsh colors. |
| `scene` | Optional. The hunt's own marsh: `water` (`pond`, `marsh` or `big`: marsh plants and open water; `river`: a shallow, sandy river with steep cut banks, sandbars and cottonwood timber; `field`: a flooded corn field, where you sit in the edge of standing corn; the corn is built in `js/world/corn.js`), `season` (0 green to 1 brown), `hide` (0.3 to 2: how thick the cover around the kayak is), `plants` (weights 0 to 1 for `smartweed`, `sedge`, `millet`, `bulrush`, `cattail`, `stubble`, `willow`), `timber` (`true`: hardwoods standing in the water all round the hole instead of marsh, from `js/world/timber.js`), and for winter hunts `ice` (shelf ice around an open hole, 0 to 1), `snow` (0 to 1) and `snowfall` (falling snow, 0 to 1). |
| `map` | The hunt from straight above. Every hunt should have its own: see **Draw a map** below. |
| `flight` | Optional. Where the birds come from: `from` is `sides` (the default: they swing in across the marsh from left or right) or `ahead` (up or down a river channel in front of you, for hunts with banks and timber), `climb` (8 to 40 yards) is how high they climb before leaving over the trees, `over` (5 to 30 yards) is how high the treetops round the hole are, for flooded timber, and for `ahead`, `channel` (0 to 1: the share of birds that follow the water round the bend instead of coming over the trees). |
| `eclipse` | `true` for early season: drakes look like hens. |
| `mix` | Which species fly and how often. Numbers are relative weights. Species ids are in `js/data/species.js`. |
| `rules.bag` | Total bag limit. |
| `rules.only` | Optional. A list of the only species that are open. Everything else is closed. |
| `rules.limits` | Optional. Per-species limits, for example `mallard: { max: 4, hen: 2 }`. `max: 0` means closed, and `hen: 0` means drakes only. |
| `text` | The rules as shown on the briefing screen. |
| `tip` | One ID tip for this hunt. |
| `decoys` | Decoy models for the starting spread (players can swap and move them; the layout comes from the wind, see `js/core/spread.js`), for example `{ drake: ['decoy_mallard_drake'], hen: ['decoy_mallard_hen'] }`. The lists are dealt out in turn, so repeat a name to get more of it. There are `mallard`, `gadwall`, `green_winged_teal`, `blue_winged_teal`, `northern_pintail`, `american_wigeon`, `northern_shoveler`, `scaup`, `canvasback` and `redhead`, each with `_drake` and `_hen`. |

Optional: to give a new hunt its own Facebook/link preview when players share their score, add it to `HUNTS` in `functions/share.js` and put a 1200x630 picture in `images/share/`. Without that it shares with the general picture. `node tools/check.mjs` reminds you.

Game limits are for the game only. Real regulations vary by state and season, so keep hunts realistic but
don't present them as legal advice.

## Draw a map

The `map` in a hunt file is a handful of simple shapes. The game roughens the edges, scatters cover, builds the 3D scene and draws the picture on the map screen from it.

- `across`: how wide the map is, in yards (about 200 to 450).
- `water`: pools `{ at: [x, y], r: [half width, half height], turn: degrees }` and channels `{ path: [[x, y], ...], wide: yards }` (`wide` can be a list, one width per point).
- `land`: islands and points, the same shapes, cut back out of the water.
- `potholes` and `rafts` (0 to 1): little ponds back in the cover, and clumps of cover out in the water. `rough` (0 to 1) is how ragged the edges are.
- `open`: only for hunts with `ice`. The water that isn't frozen.
- `rows`: only for corn. The compass direction the rows run.
- `spots`: two or three good places to put the kayak, `{ name, at: [x, y], face: compass degrees }`. The first is where a hunt starts, and it sets where the sun is. They slide to the nearest edge of cover.
- For a river, the first `water` shape is the channel. Cut banks go on the outside of each bend and sandbars on the inside by themselves.

`js/core/marsh-map.js` turns this into the lie of the land, and `js/core/marsh-paint.js` draws it from above.

## Work on the 3D scene

Everything you see except the ducks is in `js/world/world3d.js`, with the Flooded Field corn (3D stalks, leaves,
ears, stubble, floating litter and the baked cards used far off) in `js/world/corn.js`. The ducks are drawn on a separate canvas
by the duck engine. The game talks to the scene through a few functions (`build`, `render`, `renderFg`,
`project`, `look`, `resize`, `hazeAt`, `waterAt`), and those need to keep working the same way.
Units are yards; the game's Z (straight ahead) is three.js `-z`.

How the birds behave is in `js/core/flight.js`: the routes flocks fly, how they circle, land and flare, how they take to calling, and each species' habits (`HABITS`). `node tools/flight-sim.mjs` flies flocks without a browser and prints how close they come and how often they land. The duck call button is read in `js/core/calling.js`.

Mac the retriever is in `js/core/dog.js` (where he goes and what he does) and `models/dog/`. What a best score unlocks is in
`js/core/unlocks.js`. To test, add `?unlock=all` to the address: it opens everything, on any copy except the live site.

Every sound is made in code in `js/core/sounds.js`; there are no recordings in the game. Each duck's voice is a function in `VOICES`, tuned to the pitch, length and rhythm of real birds. If you would rather add a recording, it needs a license that allows sharing it in an open source project, including commercial use.

The ducks' poses (flying, landing, sitting, jumping) are in `js/core/birds3d.js` and `D3.pose` in `js/core/d3renderer.js`.
If a phone can't keep up, the scene lowers its own resolution (`watchSpeed` in `world3d.js`).

Keep it running smoothly on a mid-range phone. Use the Options screen's **Graphics: Low** setting to test the
lighter version too.

## Rules for every pull request

- No new outside services, trackers or ads. The only one is the Google Analytics tag in `index.html`.
- No other code loaded from other websites. Put libraries in `js/vendor/` with their license.
- No minified or obfuscated code except files in `js/vendor/`.
- Don't add a build step or npm packages without asking first.
- If you change anything in `js/` or `style.css`, change the `?v=` number in `index.html` (same value on every line) so phones load the new code. `node tools/check.mjs` checks they match.
- By contributing, you agree your code is released under the MIT license.
