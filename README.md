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
js/core/            the game itself (rules, scoring, shooting, retrieving) and the duck engine
js/vendor/          three.js
tools/check.mjs     checks everything; run it before every pull request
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

## License

The code is MIT licensed. The Kayak Guys name, logo and icons are not. See [LICENSE](LICENSE).
