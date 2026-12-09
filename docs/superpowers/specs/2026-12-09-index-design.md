# one-shots: main index + site pipeline — design (2026-12-09)

## Context

`one-shots` (github.com/tuckervento/one-shots) is a new, empty repo (only a 2-line README). It will host quick MVP builds of ideas on GitHub Pages, each at its own sublink (`tuckervento.github.io/one-shots/<slug>/`). This first piece of work is the **main index** plus the pipeline that assembles and deploys the site, so that adding future one-shots is cheap.

## Design (agreed with Q)

**Intent:** A public showcase. Visitors (people Q shares the link with) should see within seconds what each idea is and click through to try it.

**Goals**
- Card-grid index: thumbnail, title, one-line pitch, date. Newest first.
- Adding a one-shot = add a folder + a `shot.json`. No hand-editing of the index.
- Mixed builds: a shot is either plain static files or has its own build (e.g. Vite).

**Non-goals:** lab-notebook features (status, notes, learnings), search/filter/tags, auto-generated screenshots (possible later).

**Anti-goals:** an index that needs upkeep to stay alive; one shot's build or dependencies breaking another shot or the index; silent failures (a bad `shot.json` must fail the build loudly, not render a broken card).

**Approaches considered**
- **A. Plain static index + dependency-free Node build script → GitHub Actions → Pages. ← chosen.** Least machinery that still supports mixed builds; shots stay isolated; cards are rendered at build time, so the page is static HTML (fast, link previews work).
- B. Astro for the index: nicer templating, but framework upkeep for one page.
- C. Vite multi-page monorepo: couples every shot to a shared toolchain, which works against "mixed" and risks the anti-goal.

**Decided by Q:** showcase audience; mixed build support; card grid layout; approach A.

**My calls (open to correction)**
- Shots live in `shots/<slug>/`. They're served at `/<slug>/` (no `/shots/` segment in the URL).
- `shot.json` schema: `{ "title", "pitch", "date": "YYYY-MM-DD", "thumbnail": "<file in the shot folder>" }`. All fields required. Slug must match `^[a-z0-9-]+$`, and `assets` is reserved for the index's own files.
- Thumbnails are **required**, since a showcase sells visually. A missing file fails the build with a message naming the shot and the path.
- Built shots: if `shots/<slug>/package.json` exists, run `npm ci && npm run build` in that folder and copy `dist/`. The README documents that Vite shots need `base: './'`. Otherwise, copy the folder as it is (minus `shot.json`/`node_modules`).
- Empty state: if there are zero shots, the page renders a "First one-shot coming soon" line. The build doesn't fail.
- Styling: system font stack, CSS-only, light/dark via `prefers-color-scheme`, responsive grid (1 col on phones → 3 or more on desktop). Open Graph tags on the index for nice link unfurls.
- All metadata is HTML-escaped when rendered.

**Left to the builder:** exact visual polish (spacing, card hover, header copy), Node version pin (current LTS), current major versions of the Pages actions.

