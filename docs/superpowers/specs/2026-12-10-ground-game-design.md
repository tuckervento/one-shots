# Ground Game: a run-play lab — design (2026-12-10)

## Context

Q wants the next real one-shot: a gridiron run-play simulator. The player positions and directs the offense, the defense adjusts realistically to what it's shown, and the play then runs in front of them. Size and strength controls on both teams influence the result. The deliverable is a PR to `main` with the complete shot.

**Decided by Q**
- **Play lab**, not a game: design, snap, see the yards, tweak, rerun. Includes slow-mo replay and "run it 100 times".
- **2D design, 3D playback**, with the camera behind the ball carrier.
- **The defense reads but doesn't know.** Before the snap it sees only the formation. After it, defenders react to what they can see, with a delay. Misdirection can work.
- **Players adapt.** Draw arrows for the players you care about and a preset covers the rest. Blockers pick up threats; the runner cuts to open space.

**My calls**
- Title **Ground Game**, slug `ground-game` (permanent URL), pitch: "Draw up a run play and snap it against a defense that reads and reacts."
- Opens on a ready-to-run preset, so a visitor can hit Snap immediately.
- One size and one strength slider per team; click any player on either side to override theirs. **Strength always helps. Size is a trade-off:** it helps inside runs and hurts outside ones.
- The ball starts at midfield, so the longest run is 50 yards. This stops one fluke run from skewing a 100-run average.
- An illegal formation gets a warning badge but still runs (it's a lab).
- Desktop first; dragging uses pointer events, so touch works too.
- Made-up teams and colors. No NFL branding.

**Out of scope:** passing, fumbles, penalties, drives/score, saved or shared plays, user-controlled defense, sound.

## What the visitor sees

1. **Board (SVG, top-down).** Offense at the bottom, discs sized by weight. The **Move** tool drags players; the **Draw** tool drags an arrow out of one. The defense re-aligns live as the offense moves, so its adjustments are visible before the snap.
2. **Side panel.** Preset picker, four team sliders, selected-player panel (size, strength, "carries the ball", clear arrow), a badge for handoff/pitch/keep, Snap, Run it 100×.
3. **Snap → 3D.** Blocky players, stadium field, camera behind the carrier. Replay, ¼×/½×/1× speed, scrub bar, camera switch (behind / sideline / overhead), result banner ("+7 yards"). Then: Back to board, or Run again (new luck).
4. **100 runs.** Average ± error, stuffed %, 10+ yard %, longest, histogram, and the change in average since the previous batch. Every batch uses the same 100 seeds, so the change comes from the tweak rather than luck.

**Presets:** Dive, Power, Sweep, Toss, Counter, Fake Keeper from the I-form, plus one spread and one heavy formation, so switching presets visibly changes the defense.

## Approach

The whole play is simulated at the snap and returned as a recording; the 3D view only plays it back. Replay, slow-mo, scrubbing and the 100-run batch share one engine.

Considered and rejected: stepping the sim live inside the 3D loop (replay and batch would need a second path), and a physics engine (football blocking would have to fight it, and it's a large download).

```
shots/ground-game/
  shot.json, thumb.png, index.html, package.json, package-lock.json, vite.config.js
  src/sim/        DOM-free, deterministic: contract, rng, bodies, align, exchange, presets, simulate, batch
  src/board/      SVG editor + side panel
  src/playback/   three.js view (dynamic import on first snap)
  src/main.js, src/style.css
  scripts/calibrate.mjs
  test/           node:test for src/sim
```

- Same stack as City Smash: Vite `^8.4.2`, three `^0.187.0`, `base: './'`.
- Reuse: copy `mulberry32` from `shots/city-smash/src/city.js:171` and log it in `CLAUDE.md`'s reuse table (second use).
- The site pipeline needs no changes. CI doesn't run shot tests today, so I run them by hand and leave CI alone.

## Work breakdown

Task 0 lands first; 1A–1C then run in parallel against the contracts in Appendix A.

| # | Task | Who | Needs |
|---|---|---|---|
| 0 | **Scaffold:** package, lockfile, Vite, HTML shell; `contract`, `rng`, `bodies`, `align`, `exchange`, first presets (with tests); a fake recording so 3D needn't wait | me | – |
| 1A | **Sim:** movement and blocks → exchange, runner, defensive reads → batch → calibration. Carries the risk, so it starts first | subagent, own worktree | 0 |
| 1B | **Board:** SVG drag/draw, live defense, panel, sliders, histogram | subagent, own worktree | 0 |
| 1C | **Playback:** field, players, cameras, replay controls, from the fake recording | subagent, own worktree | 0 |
| 2 | **Integrate:** merge, wire `main.js`, drive it in a real browser, retune by eye | me | 1A–C |
| 3 | **Review:** fresh reviewer on the full diff; fix real problems | subagent + me | 2 |
| 4 | **Ship:** thumbnail, `shot.json`, root build, PR | me | 3 |

Each subagent owns only its folder and works from the contracts below.

## Risks

| Risk | Plan |
|---|---|
| **Counter** is boom-or-bust in the prototype (41% stuffed, 9.1 avg) | Redesign its path. If two passes don't get it into band, drop it and say so in the PR |
| **Too many 10+ yard runs become touchdowns** | Raise shed rate once the carrier is past the block; slow the carrier slightly after 15 yd. Same two-pass limit, then report the number |
| Prototype numbers are one agent's, from code that wasn't saved | Track A's first milestone is reproducing the table below |
| Constants are touchy (tackle reach 1.25→1.0 doubled dive yards) | Keep them fixed and covered by band tests; never tie them to a slider |

## Verification

1. `node --test` in the shot: every sim test passes.
2. `scripts/calibrate.mjs`: every shipped preset against the bands below.
3. `npm test && npm run build` at the repo root, then `npm run serve`.
4. Real browser (Chrome DevTools): index card → shot → drag, draw, sliders, overrides, snap, replay, 100 runs → back to index. No console errors; desktop and phone widths.
5. Thumbnail is a real 1280×800 screenshot of the working shot.

---

# Appendix A: data contracts

`src/sim/contract.js` and friends, committed in task 0 before the worktrees fork.

```js
OFFENSE_IDS = ['C','LG','RG','LT','RT','TE','X','Z','QB','FB','HB']               // index 0-10
DEFENSE_IDS = ['DE1','DT1','DT2','DE2','SAM','MIKE','WILL','SS','FS','CB1','CB2'] // index 11-21
HALF_WIDTH = 26.67; GOAL_Y = 50; HZ = 30     // 3D maps (x, y) -> (x, 0, -y), 1 unit = 1 yd

Play    = { players: [{ id, x, y, path: [{x,y}] }], carrier }
          // OFFENSE_IDS order; |x| <= 25.5, y <= -0.5; carrier is never 'C'
          // path: absolute yards, excludes start, max 12 points, [] = auto
          // dragging a player translates their path (board's job)
Ratings = { offense: {size,strength}, defense: {size,strength},
            overrides: { [id]: {size?,strength?} } }   // 0-100, default 50; overrides replace

validatePlay(play)                  // throws, naming the player
bodyFor(id, ratings)                -> { id, role, mass, speed, accel, power }  // before per-play noise
alignDefense([{id,x,y}])            -> [{id,x,y}] in DEFENSE_IDS order
exchangeMode(play)                  -> 'handoff' | 'pitch' | 'keep'
simulate({ play, ratings, seed, record = true }) -> Recording
runBatch({ play, ratings, n = 100 })   // seeds 1..n, record: false
  -> { yards: number[], avg, se, stuffedPct /* <=0 */, explosivePct /* >=10 */ }

Recording = { seed, ticks,
  pos:    Float32Array(ticks*22*2),  // x,y at (tick*22 + i)*2
  state:  Uint8Array(ticks*22),      // 0 free, 1 blocking/blocked, 2 down
  foe:    Int8Array(ticks*22),       // engaged opponent index, else -1
  holder: Int8Array(ticks),          // player index, -1 = ball in flight
  ball:   Float32Array(ticks*3),     // x, y, height
  bodies: [{ id, role, mass }],      // 22; discs and 3D models scale by mass
  events: [{ tick, type, who, other? }],  // snap exchange fake engage shed broken tackle end
  result: { yards, end: 'tackle'|'oob'|'td'|'stopped'|'time', tick, x, y, tacklerId } }

// UI modules. `state` = { play, ratings, selectedId, presetName, lastResult, batch, previousBatch }
createBoard(el, { onPlayChange(play), onSelect(id) })                      -> { render(state), destroy() }
createPanel(el, { onPreset, onRatings, onCarrier, onClearPath, onSnap, onBatch }) -> { render(state), destroy() }
createPlayback(el, { onBack, onRunAgain })                                 -> { show(recording), destroy() }

// Starting presets
I_FORM = { C:[0,-.6], LG:[-1.4,-.9], RG:[1.4,-.9], LT:[-2.8,-1], RT:[2.8,-1], TE:[4.2,-.9],
           X:[-16,-.9], Z:[13,-1.5], QB:[0,-1.7], FB:[0,-4.5], HB:[0,-7] }
POWER  = { HB:[[.8,-5],[3.2,-1],[3.6,3],[4,8]], FB:[[4,-1.8],[5.4,.5]],
           LG:[[-.6,-2.2],[3,-2],[4,.5],[4,4]] }   // carrier HB
```

# Appendix B: simulation model

Yards, seconds, pounds. x is right, y is downfield, line of scrimmage at y=0, 30 Hz. Every player has their own seeded random stream. † = untested in the prototype.

**Tick order:** ball → history snapshot → block assignment (every 6 ticks) → intents → integrate → engage/push/shed → separate → tackle → end/record.

**Base lb / top speed / accel:** OL 310/6.4/5.5 · DL 295/6.8/6 · TE 250/7.8/6.5 · FB 240/7.8/6.5 · QB 218/7.6/6.5 · HB 212/8.8/8 · WR 198/9/8 · LB 240/8.2/7.5 · S 205/8.9/8 · CB 192/9.1/8

**Ratings:** `s=(size-50)/50`, `k=(strength-50)/50`, `g` = per-play noise (three uniforms minus 1.5). mass = lb·(1+.20s); speed ×(1−.04s); accel ×(1−.06s); power = mass/250·(1+.20k)·(1+.14g).

**Blocks**
- Engage within 1.0 yd, only from the carrier's side of the defender (cos > −.2).
- Latch chance clamp(.92 − .15·max(0, speed gap), .4, .97); a miss locks that pairing for 1 s.
- Edge `e = (1.06·Pb − Pd)/(1.06·Pb + Pd) ± .30` noise. Double team: best power + .65× the second.
- Push 1.5·tanh(2.5e) yd/s, plus closing momentum decaying over .35 s.
- Shed: accumulate hazard .45·exp(−5e) per second (×.6 doubled, ×1.5 with the carrier within 3 yd); release past an Exp(1) draw. † Triple once the carrier is past.

**Tackle**
- Reach 1.25 yd; a blocked defender gets .9 yd and p×.25. Cooldown .5 s.
- p = clamp(.80 + (Pd−Pc)/(Pd+Pc) + .12·helpers − .10 if from behind, .2, .97).
- Made: fall forward clamp(.45 + .16·vy·mc/md − .18·helpers, 0, 2.2). Missed: defender down .8 s, carrier speed ×.55.

**Exchange** (mode fixed at the snap, from geometry)
- QB has the ball at .2 s (.5 s in shotgun).
- Keep if the QB is the carrier. Handoff if the carrier's path passes within 3.5 yd of the QB, who walks to the mesh and transfers inside 1.3 yd. Otherwise pitch at snap+.5 s, 14 yd/s. Fallbacks: pitch at 1.6 s, QB keeps at 2.6 s.
- Fake: any other back's path passing within 1.6 yd of the QB while the QB holds the ball. 60% of defenders chase it an extra .3–.9 s, until the carrier crosses y=.5 or is within 3 yd.

**Runner:** every .15 s, score headings in 12° steps: sinθ − 1.2·danger − .35·|turn| + w·cos(θ−path), w = 1.5 behind the line, .6 past it. Danger = Σ weight·exp(−(d/R)²) over .2–.65 s projections, weight/R: free defender 1/1.7, blocked .6/1.15, teammate .35/.75.

**Blocker targets:** every .2 s, cheapest pairs first, one blocker per defender, then doubles on nearby DL. Active path: defenders within 2.4 yd and about 78° of heading. No path or path done: cost = distance + .5·(distance from the carrier's lane) − 3 for a DL within 2.6 yd.

**Defense after the snap:** decisions read a snapshot delayed DL .20, LB .35, S .45, CB .60 s (±.10).
1. Flow: f = summed lateral speed of backs and pullers, clamped ±1. LBs slide 2f yd, safeties 3f; DL fire to y=−.8.
2. First threat: any back running downhill pulls LBs to the projected crossing (max 2 yd from home) at y=1, and safeties to y=6, before any handoff.
3. Recognized: once the snapshot shows the carrier with the ball, pursue on a .1 s lag, **extrapolated to now**, at the intercept point. Playside DE/CB/SS aim 1 yd outside. Safeties keep a 3.5 yd cushion until within 4.5 yd.

**End:** tackle, sideline, goal line, under .5 yd/s for 1 s†, or 12 s.

**Defense before the snap** (input is offensive `{id,x,y}` only)
1. Chain outward from C through players with y>−1.4 and gaps ≤2.4 yd (minimum ±2). `mid` = 25% C.x + 75% chain center; `half` = half-width, max 6.
2. Strong side = sign of Σclamp((x−C.x)/6, ±1); ties go right.
3. Box = clamp(players within half+2 of mid and y>−9, minus 2, 6, 9).
4. DEs .7 outside the edges; DTs at mid+strong·min(1.9, .45·half) and mid−strong·.9; y=.9.
5. LBs at strong·(.8·half+.3), strong·.3, −strong·.75·half from mid; y≈4.4.
6. SS at mid+5·strong, y=9 (box ≥8: half+1.5, y=5). FS at mid−3·strong, y=11 (box 9: mid, y=7).
7. CBs on the two widest players at y=6, else 3 yd off the edge.
8. Push apart to 1.2 yd; clamp |x|≤25.5.

**Known traps:** chasing the delayed position instead of extrapolating (dive 4.6→18 yd); LBs waiting for the handoff (dive 4→15); ±8% speed from size (too much; use ±4%); a timer-based pitch (counter 99% stuffed); runner jamming behind their own line (25% teammate separation); jittery 3D facing († smooth over .15 s).

**If time runs short, cut in this order:** momentum, double teams, the 9-man box.

# Appendix C: calibration

Prototype results at default ratings, average / stuffed % / 10+ %: Dive 3.7/3/2 · Power 4.5/6/5 · Sweep 6.9/1/8 · Toss 3.8/10/3 · Counter 9.1/41/17 · Fake keeper 5.4/25/17 · No paths 5.3/19/9. About 1.3 ms per play, so 100 runs need no worker.

**Tests** (seeds 1–100)
- Determinism: same seed, same output.
- Bands: preset mean 3.5–6 yd; each preset 2–8; stuffed <25%; 10+ 3–20%; touchdowns under half of 10+ runs.
- Strength: offense at 0/50/100 gains ≥.5 yd a step on dive and power, never >5; defense mirrors.
- Size: 0→100 raises dive, lowers sweep.
- Misdirection: mean LB x at 1.2 s differs ≥1.5 yd between Power and Counter; fake keeper beats the same keeper without fakes by ≥2 yd.
- No cheating: alignment ignores drawn paths; `defenderIntent(defender, snapshot)` receives no paths or carrier id.
