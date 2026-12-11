# City Smash polish

## Context

Q likes City Smash, but four things hold it back:

| Problem | Cause found | Q's pick |
|---|---|---|
| Aiming is hard and can't reach its full range | Aim follows the point under the cursor, so tilt stops at about 25° (estimated), the top of the screen. Only the canvas tracks the mouse, so buttons freeze the aim. | **The cursor sets the angle** across the whole window |
| Collapse "peels like an onion" | One floor under 40% drops everything above it, and each chunk is pushed outward from the building's center | **Local collapse**: only unsupported blocks fall, so jagged parts stay up |
| Cities are sparse | Buildings cover 22% of the ground, and the 13,500-block cap drops about 3 buildings per city | **Dense**: about 50% covered, 20,000–25,000 blocks |
| Performance has room to spare | True for normal shots. Big shots already run in slow motion (38 fps average, 25 worst, at today's size). | **Cheaper physics** for standing blocks pays for the density |

Non-goals: new game modes, scoring changes, mobile support, and a fix for the slow motion on big shots.

## Steps

Work on a new branch, `shot/city-smash-polish`. All paths are under `shots/city-smash/`. Write and run one test at a time.

### 0. Save the design and take a baseline
- Save this design to `docs/superpowers/specs/2026-12-11-city-smash-polish-design.md`.
- With the machine on AC power and quiet (load was over 100 during planning), record in Chrome with `?seed=42&debug`: idle, 20 default shots, and 20 big shots (size 2, power 60, weight 16).

### 1. Cheaper standing blocks: `src/physics.js`
- Make each standing block a collider with **no rigid body**. Today each one has its own fixed body. In the prototype this was 2.5–4.7× cheaper per step (noisy machine, so ratios only).
- On release, remove the collider and create a dynamic body at the block's home, as `shatter()` already does.
- Released blocks no longer need the cleanup queue. Balls and shattered chunks still use it.
- **Check first, with a test:** debris asleep on a standing block must wake and fall when that block is released. Today `setBodyType(..., true)` does that. I haven't verified that `removeCollider(c, true)` does.
- Update the `physics-chunks.test.js` tests that count disabled bodies.

### 2. Local collapse: `src/structure.js`, `src/collapse.js`, `src/main.js`
Replace both current rules with:
1. **Reach.** From the ground, support travels up for free and sideways at a cost of 1 per block. A block falls if its cost exceeds its limit. Walls get 2–3, varied per block with a fixed hash so edges are jagged. Interior floors get a little more than they need when intact, so an undamaged building never falls.
2. **Overload.** If a floor carries more than 3× its original load per block, it fails from there up, along a ragged line. This is what still brings down narrow towers.

Debris:
- Blocks that lost reach drop straight down, with no outward push.
- An overloaded section tips **as one piece**, away from the side still standing. Today's outward push keeps stacked chunks from just standing there, so tipping has to replace that.
- `MAX_CHUNK` goes from 3 to 5 for bigger slabs. Also check that resting piles don't shatter on their own.

`structure.release()` will return the dropped and tipping groups separately. Update its callers: `main.js` (twice) and `scripts/bench-autofire.mjs`.

Scenario tests, from the prototype (13×13×20 building, 5×5×24 tower):

| Scenario | Must happen |
|---|---|
| Small high hole, or one-ball tunnel | At most 30 blocks fall |
| 9-wide gap through a 13-wide building | Middle clears, **both sides stand** |
| Half the base gone | That half falls, the other stands |
| Tower with most of its base gone | All but a stump falls |
| Undamaged city | Nothing falls |

The prototype met all of these, but not with one setting: base+2..3 kept small holes small, and max(base, 2..3) cleared wide gaps best. Tune between them.

The `structure.test.js` tests for the 40% rule get replaced, because that behavior is changing on purpose.

### 3. Denser cities: `src/city.js`
- Streets 4 → 3 wide, lots 14 → 13, footprints 9–13, and no skipped lots.
- Split about 30% of lots into two small buildings with a 2-wide alley, so narrow towers stay in the mix.
- `MAX_BLOCKS` 13,500 → 25,000. Update the limit in `city.test.js`, and add a test for at least 45% coverage.
- Existing `?seed=` links will show different cities.

**Gate:** repeat step 0's measurements. Default shots must hold 55 fps or more, and big shots must be no worse than the baseline. If not, stop and bring Q the numbers.

### 4. Aiming and menu: `src/launcher.js`, new `src/aim.js`, `src/render.js`, `src/hud.js`, `index.html`, `src/style.css`
- `src/aim.js` (pure, tested): window position → angle. Left–right ±55°, tilt −5° to 60°, with finer control at low tilt. Full range is reached slightly before the window's edge.
- Track the mouse on `window`, so panels don't block aim. Ignore it while a slider is being dragged. Only clicks on the canvas fire.
- The camera turns partway with the cannon, smoothly, so the arc stays in view.
- The dotted arc stops at the first thing it hits, with a marker there (`world.castRay` along the arc, ignoring balls).
- New city moves to the bottom-left panel, plus an **N** key. The score stays at the top but ignores the mouse.
- Keep `aimAt(point)`, which autofire uses. Remove `view.pick` and `pickMs` if nothing else uses them.

### 5. Finish
- Retake `thumb.png` at 1280×800, mid-collapse.
- Commit file by file. Open the PR only when Q says so, because merging deploys.

## Verification

1. `npm test` in `shots/city-smash`, then `npm test` and `npm run build` at the repo root.
2. `npm run serve`, then in Chrome:
   - **Aim:** reach all four extremes, sweep across every panel without the aim freezing, and fire a high lob. Dragging a slider must neither move the aim nor fire.
   - **Collapse:** hit a wide building several times and confirm jagged parts stand. Bring down a narrow tower and confirm it tips rather than bursts.
   - **City:** load 5 random cities and confirm they look dense. N and the button both make a new one.
   - No console errors, and the link back to the index works.
3. Q plays it. Feel is the real test for aiming and collapse.

## Outcome (2026-12-11)

Built as designed, with these differences:

- **Falling debris is weaker than a ball** (`DEBRIS_STRENGTH` 75, against 25 for a ball). Debris was doing about 90% of the tearing in dense cities, which made big shots 75–80% more expensive than before.
- **The performance gate was missed by a little, and Q accepted it.** In Chrome on battery, old game against new: default shots 60 fps against 60; big shots 48 average and 35 in the worst second against 45 and 31.
- **A city over its block budget gets lower all over**, rather than losing the buildings that come last.
- **Floors can still span a gap** between two standing walls, so gutted buildings show torn floors.
- The baseline was measured at the gate instead of at the start, because the machine was too busy.

## Addition: free camera (approved by Q, 2026-12-11)

To see the destruction from other angles.

- **C**, or a button in the panel, switches it on and off. Off glides back to the cannon.
- Drag orbits, scroll zooms, right-drag slides along the ground. It can't go below the ground.
- **Space** fires at the last aim, so a shot can be watched from the side. Clicking doesn't fire, because every drag would set it off.
- Physics keeps running. New city returns to the cannon.
- Approaches: orbit (three.js's own `OrbitControls`) or WASD flying. Orbit, because it suits watching a collapse and flying is fiddlier.
