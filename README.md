# Shape Match

## Sign up for Shape Match here:
https://webpz6kzguf76kso.z1.web.core.windows.net/

## About Shape Match
Learning NURBS surfaces by reshaping target shapes in WebGPU.
Applied Computer Graphics, Fall 2026, course project.

The learner reshapes a NURBS surface (violet) until it matches a Target (orange). The editor
evaluates the surfaces on the GPU, and the Shape distance between them is measured on the GPU
too. The plan is in [docs/PLAN.md](docs/PLAN.md), the terms in [GLOSSARY.md](GLOSSARY.md),
the decisions in [docs/adr](docs/adr/). The game starts at the Title and the Board; for
development, `?task=house` opens a Level directly on the Workbench, past the locks and tutorial.
`?reset` (development server only) starts as on a first visit: it deletes the progress, tutorial state and
cached account data this browser keeps for the game (the login stays), then removes itself from the address.

On the first visit, **Play** starts a guided Level 1 with lessons on the theory. New players must
finish it (a Hand-in of Level 1 with at least one Star) before the Board unlocks; players with a Best
can skip it. It can be replayed from the Board (Tutorial button); completion is remembered in the
browser and in the Game profile.
On the Workbench, **Show → Tessellation** shows the triangles used to draw both
surfaces. **Overlay** places the translucent Target over the editable surface using the grader's
Best fit; **Target preview** moves the Target out of the 3D view into a small window in the lower right
corner that follows the camera, and centres the view on your surface (off: both side by side, the view centred
between them). The **Explain** button
finds the one change to a control point (a move or a weight) that lowers the Shape distance most, shows its
direction, a rough size, the Match it should gain and the hatched region of the surface it changes, and explains
why; it never shows the Target's values and does not reduce Stars. **Show → Influence** shades the region that the
selected control point changes (cyan, strongest where it pulls hardest).
The side panel has three tabs: **Task** (Match, Hand in, Explain), **Shape** (selected points with their region
and share in S(u, v), weights, knots, Reset points) and **Explore** (the parameter, partition and formula views,
the control points that make up S(u, v), Surface points, and Star-free "Predict, then try" questions checked on your surface).
While Explore is open, click the surface to place a **Surface point** (Shift+click: add it to the selection, Delete: remove
the selected ones) and drag its arrows to shape the surface right there: the control points make the smallest change that
moves it along (in a weights-only Level the weights change instead), the other Surface points stay fixed, and Explore
explains what changed. In Parameter space, **Select the points that reach S(u, v)** selects every control point that
influences the pink dot, so you can drag them together. The control points are dots there too (click to select); the Explanation's
point has a yellow ring and a **Select** button. While control points are selected, a
context bar next to them shows their name and weight; drag its dotted grip to move it out of the way. There are no editing modes: drag on empty space to rotate,
right-drag or Ctrl+drag to move the view, scroll to zoom, click a point to select it, Shift+click or Shift+drag to select
several, drag an arrow to move the selection. Undo: Ctrl+Z, Redo: Ctrl+Y.
On the shape-library Levels, **Knots** inserts a knot in u or v at the pink dot's value (Boehm's
algorithm): the shape stays the same and the net gets one more row or column of control points;
inserting a knot up to the degree makes a crease. Undo and Reset bring the old Layout back. The car
starts with flat wheels: pull them down and find the √2/2 weights.
Shape-library Levels start with a reproducibly randomized three-dimensional deformation on each new
attempt; its starting RMS stays within 20% of the original Level's start. Reset returns to that
attempt's start. Stars and passing use RMS alone, so small localized defects can pass.

## Run

```bash
npm install
npm --prefix api install # account API dependencies, also needed by its unit tests
npm run dev        # open http://localhost:5173 in Chrome or Edge
npm run typecheck
npm test           # vitest in Node: NURBS, sample positions, shapes, Tasks, Shape distance
npm run test:gpu   # vitest in headless Chromium with WebGPU: GPU passes against the CPU reference
node scripts/experiments.ts        # experiments E1–E4 -> docs/experiments/ (about 30 minutes), write-up in docs/EXPERIMENTS.md
node scripts/experiments.ts e1 e2  # only these; E4_COUNT=3 for a quick trial of E4, EXPERIMENTS_OUT=<folder> to write elsewhere
node scripts/timing-report.ts      # tables and plot from the timing study's CSV files (see below)
```

### Online accounts and Azure

The approved design for [#46](https://github.com/fabmeyer/shape-match/issues/46) adds
public self-registration with email-code login, cloud-saved Board progress and a
signed-in leaderboard.
Signed-in players can open the **User menu** for account controls and **Send
feedback**, which opens a Microsoft Form in a new tab.
See [deployment instructions](docs/DEPLOYMENT.md) and
[ADR 0003](docs/adr/0003-online-accounts-and-deployment.md). **Not deployed yet.**
Production requires the online settings in [`.env.example`](.env.example);
unconfigured production builds fail closed. Local `npm run dev` without those
settings retains the anonymous local game.

### Performance panel

With `?debug` in the address, the **Performance** section in the Explore tab shows the GPU time of the evaluate pass (the surfaces on the
render grid, only when a net changes) and of the error pass (the Shape distance), the FPS, the sample counts of
both grids and the adapter name. The times come from timestamp queries (the optional `timestamp-query`
feature); without it the panel says "not available". Chrome rounds timestamps to 0.1 ms unless started with
`--enable-dawn-features=allow_unsafe_apis`.

### Timing study

`timing.html` is a developer page (plan §3.2), served by `npm run dev` at http://localhost:5173/timing.html and
not part of the production build. It times the app's grader (nearest point, lined up) and the evaluate pass on
Level 1 and the car at 32², 64² and 128² (100 runs each after 5 warm-up runs, in rounds so that heating affects all
settings alike), and the same grader on the CPU at 32² (100 runs) and 64² (20 runs). With `timestamp-query` it
splits the error pass into one compute pass per phase (tessellate, best fit, ICP, distance, reduce) and reads
their GPU times; the result stays the same (`src/phaseTimer.gpu.test.ts`). The wall time covers the upload of the
control points to the numbers on the CPU, the readback included.

1. Plug the laptop in, set the Windows power mode to best performance, close other heavy tabs.
2. Choose the GPU for the browser (Windows: Settings → System → Display → Graphics → the browser → High
   performance or Power saving; restart the browser). Check the adapter line on the page; the GPU preference
   menu there may be ignored.
3. Press **Start** and keep the tab in front (about 10–20 minutes). Then **Download CSV**.
4. Repeat for the other GPU. Put both CSV files into `docs/experiments/timing/` and run
   `node scripts/timing-report.ts`, which writes `docs/experiments/timing.md` and `timing.svg`.

The CPU part blocks the page while a run is on its way. If the GPU driver resets during a run, the page stops
and keeps the runs recorded so far.

### Debug report

Something looks wrong, or you shaped a surface someone else should use? Add `?debug` to the
address, open the **Developer** section at the bottom of the Explore tab and click **Copy debug report**. It copies one JSON block
to paste into an issue or a chat:
- the app version (git commit), the browser and the GPU
- the Level and your surface as exact data (the same form a Target is written in)
- camera, switches, calibration, last grade and progress
- the random start seed, if the Level uses one
- the last 200 events: Level loads, edits, measurements, Hand-ins, screens and every error

Debug reports are not sent automatically: the report only leaves the browser when you paste it.
Online mode separately sends account progress to the API, not the debug report or full surface edits.
Add `?debug` to the
URL to also see every event in the browser console.
For a shape-library Level, **Developer → Start seed** and **Start again with seed** reproduce its
starting surface in the same app version (this starts a new attempt).

### GPU tests

`npm run test:gpu` runs every `*.gpu.test.ts` in headless Chromium through Playwright
(vitest browser mode), with `--enable-unsafe-webgpu`. GPU pass tests read results back and compare
them with the CPU reference at a fixed f32 tolerance; browser interaction tests also run here. It needs:

- the Playwright browser, once: `npx playwright install chromium`
- a machine with a GPU that Chromium can use headless (macOS with Metal works). If the
  tests fail with "No WebGPU adapter", the browser has no GPU access, for example on a CI
  runner without a GPU.

This is the same Vite + TypeScript setup as the torus-knot examples. Shaders
are imported with `?raw`.

## Files

| File | Content |
| --- | --- |
| `src/main.ts` | Pipelines, editing, loading a Task, the frame loop |
| `src/target.ts` | Tasks: Target, starting Learner surface, allowed tools (one Layout per Level, ADR 0001) |
| `src/shapes.ts` | The library of 11 Targets, from leaf to car |
| `src/controlNet.ts`, `src/nurbs.ts` | The control net and the NURBS evaluation on the CPU |
| `src/samples.ts` | Where surfaces are sampled: a uniform grid plus the knots |
| `src/surfaceGrid.ts` | One surface evaluated on the GPU on a grid (`shaders/tessellate.wgsl`) |
| `src/surfaceGpu.ts` | A drawn surface: render grid, control points, polygon, stems |
| `src/shapeDistance.ts` | Shape distance on the CPU, the reference (ADR 0002); also the Paired distance, the simpler grader (`pairedDistance`) |
| `src/errorPass.ts` | Shape distance on the GPU, including ICP refinement for aligned nearest-triangle grading; per-sample distances feed the heatmap |
| `src/alignment.ts` | The best fit of paired points (Horn 1987, closed form); CPU reference of `shaders/align.wgsl` |
| `src/matchShow.ts` | The Hand-in animation: both surfaces slide together, the learner turns into its best fit (model matrices in `shaders/surface.wgsl`) |
| `src/grader.ts` | Live grading and the Shape match check. `DEFAULT_METRIC` and `DEFAULT_ALIGN` pick the grader for the whole app: `'nearest'` (point to triangle) or `'paired'` (same grid point), lined up or not (default: nearest point, lined up); Developer → Grader switches it live |
| `src/grading.ts` | Grading rules: Tolerance, Stars, Passed, Match (pure, one config) |
| `src/taskPanel.ts` | Task panel: Match meter, live Stars, Hand in button |
| `src/progress.ts` | Best per Level and unlocking; local or account-scoped storage |
| `src/bootstrap.ts`, `src/cloudProgress.ts` | Email login, account UI, pending cloud saves and retries |
| `api/`, `shared/account.ts` | Authenticated account API, Table Storage, shared validation and merges |
| `api/scripts/wipe-database.ts` | Deletes all player data and logins: state zero ([deployment docs](docs/DEPLOYMENT.md#wiping-all-player-data)) |
| `api/scripts/wipe-local-database.ts` | Same for the local development tables in `api/local.settings.json` ([deployment docs](docs/DEPLOYMENT.md#wiping-the-local-development-data)) |
| `src/game.ts`, `src/resultScreen.ts`, `src/game.css` | Game screens: Title, Board, Order, Result after a Hand-in |
| `src/tutorial.ts` | Guided Level 1 with lessons, tutorial state and the weight, basis and crease illustrations |
| `src/gridMesh.ts` | Render-grid triangles and their wireframe edges |
| `src/overlay.ts`, `src/targetPreview.ts` | Best-fit Target overlay and camera-synchronized preview |
| `src/knotInsertion.ts` | Knot insertion in u or v (Boehm), with the rules for where a knot may go |
| `src/gpuTimer.ts` | GPU time of a pass with timestamp queries, for the Performance panel |
| `src/phaseTimer.ts` | GPU time of every phase of the error pass, for the timing study |
| `src/timingStudy.ts`, `src/timingPage.ts`, `timing.html` | The timing study: schedule, statistics and CSV; the developer page that runs it |
| `src/experiments.ts` | Experiments E1–E4 (Noise floor, moved control point, same shape in another form, ranking); run by `scripts/experiments.ts` |
| `src/explain.ts` | The Explanation: the move or weight change that lowers the Shape distance most, and why |
| `src/influence.ts` | A control point's region and share R in S(u, v) (Influence view, contributions) |
| `src/practice.ts` | "Predict, then try" questions, checked against the learner's surface |
| `src/attempt.ts` | Seeded starting surfaces and rejection of starts that already pass |
| `src/debugLog.ts` | Event log and debug report |
| `src/shapeChecks.ts` | Checks for the shape library (also run by `npm test`) |
| `src/pointDrag.ts`, `src/arcball.ts` | Picking and dragging control points, the camera |
| `src/surfacePoints.ts`, `src/surfacePointDrag.ts` | Surface points in Explore: picking on the surface, the position and weight solves, dragging |
| `src/paramSpace.ts`, `src/partition.ts`, `src/mathPanel.ts`, `src/walkers.ts` | The side panel views |
| `*.test.ts`, `*.gpu.test.ts` | Tests in Node and in headless Chromium with WebGPU |

The control points sit in a storage buffer as `array<vec4f>` (w·x, w·y, w·z, w)
with index `j * countU + i`.
