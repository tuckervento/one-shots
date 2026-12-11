# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A GitHub Pages site of **one-shots**: quick MVP builds of ideas, shown as a public showcase. The index (`https://tuckervento.github.io/one-shots/`) is a card grid, and each shot lives at `/one-shots/<slug>/`. The audience is people the link gets shared with, so cards need to sell the idea at a glance. Design rationale: `docs/superpowers/specs/2026-12-09-index-design.md`.

## Commands

```sh
npm test                                                   # all build-script tests (node:test, zero deps)
node --test --test-name-pattern="slug" test/build.test.mjs # run a single test by name
npm run build                                              # shots/ -> _site/
npm run serve                                              # serve _site/ at http://localhost:8000
```

To preview the index with real cards before any shots exist, build the test fixtures somewhere other than `_site/`:

```sh
node -e "import('./scripts/build.mjs').then(m => m.build({ shotsDir: 'test/fixtures/shots', outDir: process.argv[1] }))" /tmp/one-shots-preview
```

There is no linter or formatter configured.

## How the site is built

`scripts/build.mjs` is the entire pipeline (Node built-ins only; keep it that way):

1. **`loadShots`** reads every `shots/<slug>/shot.json` and validates it. It **fails the whole build** on a bad slug, a reserved slug (`assets`, `shared`), a missing field, a date that isn't a real `YYYY-MM-DD`, or a thumbnail that's missing or outside the shot folder. Shots are sorted newest first. Failing loudly is deliberate: a broken card must never deploy.
2. **`build`** validates everything first, *then* wipes `outDir`. It refuses to run if `outDir` would contain the shots dir, the repo root or `assets/`. Each shot is then emitted to `<outDir>/<slug>/`:
   - **Static shot** (no `package.json`): the folder is copied as-is, minus `shot.json` and `node_modules`.
   - **Built shot** (has `package.json`): runs `npm ci && npm run build` in the shot folder and publishes only `dist/`. The thumbnail is copied in from the source folder if `dist/` doesn't contain it. A build with no `dist/` fails.
3. **`renderCards`** HTML-escapes the metadata and replaces the single `<!-- SHOTS -->` placeholder in `index.template.html`.

`.github/workflows/pages.yml` runs test → build → deploy **only on push to `main`**. PRs get no CI, so run `npm test` and `npm run build` locally before opening one.

Every shot is isolated: its own folder, its own dependencies and lockfile. One shot's build or dependency change must never break another shot or the index.

## Adding a one-shot

The `shot.json` schema and the static/built options are documented in `README.md`. Points that aren't obvious from it:

- The folder name is the slug, and the slug is the URL. Pick it carefully, because renaming it later breaks shared links.
- **The thumbnail is required.** Use a real screenshot of the working shot at 16:10 (e.g. 1280×800, captured with Chrome DevTools MCP once it runs). Don't use a placeholder.
- **Built shots** need a committed `package-lock.json`, since CI runs `npm ci`. For Vite, set `base: './'`, because the shot is served under `/one-shots/<slug>/`, not at `/`.
- Links back to the index from a shot's top-level page are `../`.
- Locally, an old `dist/` left over from a previous build can hide a build that now produces nothing. Delete the shot's `dist/` if a build looks suspiciously successful. CI always starts clean.
- Before calling a shot done, run `npm run build && npm run serve`, then click through from the index to the shot and back.

## Shared code (`shared/`)

`shared/` is reserved for code that several one-shots reuse: UI components, boilerplate, physics, game logic and so on. It **doesn't exist yet on purpose**. Code is extracted when it's needed, never ahead of time.

**When to extract (the rule of three):**
1. First use: write it inside the shot.
2. Second use: **copy** it into the new shot and add a row to the reuse-candidates log below.
3. Third use: extract it into `shared/<module>/`, now that three real examples show what the API should look like. Say so to the user before extracting.

**How shots consume it:** shared code is live. Every deploy picks up the current `shared/`.
- Static shots import it by URL, relative to the page: `../shared/<module>/<file>.js`.
- Built shots use a relative source import that the bundler inlines.
- **Never make a breaking change in place.** Add a new file or a `shared/<module>/v2/` and leave existing shots on the old one. Deleting or changing something an existing shot uses breaks a live page.
- Shots that already hold their own copy keep it. Only migrate them to `shared/` if asked.

**The first extraction also needs pipeline work** (not done yet):
- `build.mjs` must copy `shared/` to `<outDir>/shared/`, add `shared/` to the paths `build` refuses to wipe, and get a test.
- Logic modules in `shared/` get `node:test` tests, picked up by extending the `npm test` glob.
- Built shots importing from outside their own folder may need bundler config (e.g. Vite's `server.fs.allow` for the dev server). This is unverified: check it when it first comes up.

### Reuse candidates

Code that has been copied between shots once. On the next copy, extract it.

| What | Shots using a copy | Notes |
|------|--------------------|-------|
| `mulberry32` seeded RNG | city-smash (`src/city.js`), ground-game (`src/sim/rng.js`) | ~10 lines, no dependencies; identical in both |
