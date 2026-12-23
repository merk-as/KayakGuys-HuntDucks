# Hunt Ducks: Duck Hunting ID

A free duck identification game from [Kayak Guys](https://kayakguys.com). You sit in a kayak blind on a
marsh, ducks work the decoys, and you shoot only the legal birds. Shoot a closed species or a hen over the
limit and the warden ends your hunt.

Play it at **https://huntducks.kayakguys.com**

## How it's built

Plain HTML, CSS and JavaScript. There is no build step and nothing to install: the files in this folder are
the website. The 3D marsh uses [three.js](https://threejs.org) (included in `js/vendor/`). The ducks are
drawn by our own duck engine, so each species shows its real field marks.

```
index.html          menus and HUD, and the list of scripts the game loads
style.css           all the styles
js/hunts/           one file per hunt: species mix, bag limits, rules text, sky, decoys
js/world/           the 3D marsh: sky, mirror water, marsh plants, the kayak
js/data/            species (colors, field marks, flight), look-alike pairs, field guide pictures,
                    and the Kayak Guys articles shown after each hunt (articles.js)
js/core/            the game itself (rules, scoring, shooting, retrieving), the duck engine, how ducks read
                    the decoys and the wind (spread.js) and the screen for moving decoys (spread-menu.js)
                    each hunt's map from above (marsh-map.js) and how it is drawn (marsh-paint.js)
js/vendor/          three.js
tools/spread-sim.mjs  flies seeded hunts over different spreads, to tune how ducks react
models/             the decoys, and Mac the retriever
tools/check.mjs     checks everything; run it before every pull request
tools/flight-sim.mjs  flies flocks without a browser, for tuning how the ducks behave
images/ icons/ fonts/
```

## Run it on your computer

Any static web server works. From this folder:

```
npx serve .            (Node.js)
python -m http.server  (Python)
```

Then open the address it prints. Opening `index.html` straight from disk won't work, because browsers block
the duck painting workers on `file://` pages.

## Check your changes

```
node tools/check.mjs
```

It checks that every file parses, every hunt is filled in correctly and every script is loaded. GitHub runs
the same check on every pull request and lists which parts of the game the pull request changes.

## Contributing

New hunts, scene improvements and species fixes are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Hosting

Cloudflare Pages, deployed from the `main` branch with no build command and `/` as the output folder.
Every pull request gets its own preview link, so changes can be played before they are merged.

## Privacy

The game has no accounts and no ads. Best scores, unlocks and settings stay in your browser (local storage). Like
kayakguys.com, the page uses Google Analytics to count visits, and links to Kayak Guys articles carry UTM tags
so we can see which ones players read.

## License

The code is [MIT licensed](LICENSE). Some files in this repo are not covered by the MIT license:

- **Kayak Guys branding.** The Kayak Guys name, logo and icons (`images/logo.webp`, `icons/`, `favicon.ico`)
  belong to Kayak Guys. If you publish your own copy of the game, replace them with your own.
- **Fonts.** The files in `fonts/` are subsets of Anton, Inter and Fira Sans, under the SIL Open Font License
  (see [fonts/OFL.txt](fonts/OFL.txt)).
- **three.js** in `js/vendor/` is MIT licensed by the three.js authors (see
  [js/vendor/three.LICENSE](js/vendor/three.LICENSE)).
