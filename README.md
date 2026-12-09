# one-shots

pure vibes

Ideas, built fast. Each one-shot is a small, working MVP with its own page, listed on a card-grid index:

- Index: `https://tuckervento.github.io/one-shots/`
- A one-shot: `https://tuckervento.github.io/one-shots/<slug>/`

Every push to `main` runs the tests, builds the site and deploys it to GitHub Pages (`.github/workflows/pages.yml`).

## Adding a one-shot

1. Make a folder `shots/<slug>/`. The slug is the URL: lowercase letters, digits and hyphens only (`assets` and `shared` are reserved).
2. Add `shots/<slug>/shot.json`:

   ```json
   {
     "title": "Weather Haiku",
     "pitch": "Today's forecast, as a haiku.",
     "date": "2026-12-09",
     "thumbnail": "thumb.png"
   }
   ```

   | Field | Rules |
   |-------|-------|
   | `title` | Card heading. Required. |
   | `pitch` | One line that sells the idea. Required. |
   | `date` | `YYYY-MM-DD`, must be a real date. The index sorts newest first. |
   | `thumbnail` | Path to an image **inside the shot folder** (not in `dist/`). Shown at 16:10, so a 1280×800 screenshot works well. Required. |

3. Add the one-shot itself, in one of two ways:
   - **Static:** put `index.html` (and anything it needs) in the folder. Everything except `shot.json` is published as-is.
   - **Built:** add a `package.json` with a `build` script that writes to `dist/`, and commit the `package-lock.json`. The build runs `npm ci && npm run build` in that folder and publishes only `dist/` (plus the thumbnail). For Vite, set `base: './'` so asset URLs work under `/one-shots/<slug>/`.

A bad `shot.json` (missing field, bad date, missing thumbnail, bad slug) fails the build with a message naming the shot. Nothing broken gets deployed.

## Local preview

```sh
npm test         # build-script tests (node:test, no dependencies)
npm run build    # builds shots/ into _site/
npm run serve    # serves _site/ at http://localhost:8000
```

Requires Node 22+ and Python 3 (for `serve` only).

## Layout

```
shots/<slug>/          one folder per one-shot (shot.json + content)
index.template.html    index shell; cards are rendered into <!-- SHOTS -->
assets/index.css       index styles
scripts/build.mjs      validate → build/copy shots → render index (Node built-ins only)
test/                  tests + fixture shots (alpha: static, beta: built)
docs/superpowers/specs design docs
```
