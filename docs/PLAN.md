# Shape Match: plan after the proposal feedback

Status 17.12.2026, final presentation (first written 25.11.2026, before progress check 2). Terms are defined in [GLOSSARY.md](../GLOSSARY.md), and the two key decisions are in [docs/adr](adr/).

## Agreed next steps

The sections below preserve the original project plan and may not reflect the current implementation.
The following changes are agreed and implemented.

- **Tutorial (implemented, revised in #59):** a guided Level 1 of 16 steps that alternates large,
  centred lessons with hands-on steps. Lessons cover S(u, v) as a weighted average, basis functions and
  the partition of unity (an interactive plot), weights, degree and knots, knot insertion and creases
  (an interactive curve demo) and how the shape is measured. Hands-on steps teach the camera, point
  selection and movement, the uv point in Explore, local support, the Match, Explain and Hand-in.
  A new player must finish it: there is no Skip, and the Board stays locked until a Hand-in of Level 1
  passes. Players who already have a Best with at least one Star may skip it, and anyone can replay it
  from the Board without losing progress. Completion is stored locally and synced in the Game profile.
- **Workbench (implemented):** keep the Task, Match, Hand in, editing and view controls prominent; group advanced
  math and Developer tools in collapsible sections. Keep the selected point's weight visible and
  editable where the Level permits it. Target desktop Chrome and Edge with WebGPU and mouse input.
- **Visualizations (implemented):** independently toggle the actual rendered triangle wireframe, a Best-fit overlay,
  and a corner Target preview synchronized with the main camera's rotation. The preview replaces the
  side-by-side Target in the 3D view and centres the camera on the Learner surface; turning it off brings
  the Target back beside it and centres the camera between both. In the overlay, the Target
  is translucent and its control net is hidden; editing remains usable and disabling the overlay
  restores the side-by-side view without changing control points. Show tessellation on both visible
  surfaces, including overlay and preview. Tessellation, overlay and preview default off; toggles
  reset on each visit and each new Level starts in Perspective.
- **Explanations (implemented, #58, replaces Hints):** a large Explain button, free and unlimited. It computes
  the single point move or weight change that lowers the Shape distance most (exact maths, ADR 0004), shows the
  point, direction, a rough size and the predicted Match, hatches the region it changes and explains why, without
  the Target's values and without applying it. It refreshes after each edit, says when the shape is close enough
  (three Stars), and is unavailable once the Layout differs from the Target's. Stored Best results are kept.
- **Interactive theory (implemented, #60):** Show → Influence shades the selected point's region (#28); the Shape
  tab gives its region and share R in S(u, v); Explore lists the control points that make up S(u, v) (click to
  select) and offers Star-free "Predict, then try" questions checked against the learner's own surface.
- **Surface points (implemented, #61–#63):** in Explore, a click on the surface places a Surface point and moves the
  pink dot there. Dragging its arrows changes the control points by the smallest change that moves it along
  (ΔP = Aᵀ(AAᵀ)⁻¹D with A the shares R at each Surface point), or only the weights (damped Gauss–Newton) in a Level
  without point moves. Unselected Surface points stay fixed, and Explore explains each drag: which points or
  weights changed and how far the fixed points drifted.
- **Select what reaches S(u, v) (implemented, #64):** in Explore's Parameter space, a button selects every control
  point with a share R > 0 at the pink dot (the cyan-ringed points), replacing the selection, so the learner can
  move the dot to a spot and drag all points that shape it together.
- **Control points in Parameter space (implemented, #65):** Parameter space draws every P(i, j) as a dot at its
  Greville abscissae (the grid of the control net); a click selects it (Shift adds it), points that influence S(u, v)
  have a cyan ring, and the Explanation's point a yellow ring with its region outlined. The Explanation says where to
  find its point there (column and row) and offers a button to select it.
- **Welded points (implemented):** selecting from Explore (Parameter space dots, "Select the points that reach
  S(u, v)", the S(u, v) list, the Explanation's Select) also selects the control points welded to them by
  construction: the seam twin (first and last column or row, while they meet) and a whole collapsed cap row, so
  closed shapes do not tear (`src/welds.ts`).
- **Random starts (implemented):** vary the shape-library Levels' starts independently in three dimensions,
  keeping the starting RMS within 20% of the original start's RMS,
  retaining Layout, weights, seams and intended difficulty. Keep teaching Levels' starts fixed. A new
  attempt from the Order screen gets a fresh start; Reset restores that attempt's start and returning
  from Hand-in keeps the current surface. Reject starts that already pass; if bounded retries fail,
  report the error and allow retry. Record the seed and Level in the debug report and provide a
  developer-only way to reproduce the start. Keep per-Level Best and progression even though Match
  is calibrated against each attempt's start.
- **Grading (implemented):** retain Best fit, the current distance methods and calibration. Remove the maximum-gap
  requirement for Stars and Passed: use RMS alone, retaining maximum gap as a developer diagnostic.
  Small defects may therefore pass if their contribution to RMS is small. This revises
  [ADR 0002](adr/0002-shape-distance-point-to-triangle.md).
- **Knot insertion (implemented, #19):** Boehm's algorithm in u or v (`src/knotInsertion.ts`) on every
  shape-library Level, from a Knots section on the Workbench. The value follows the pink dot in the parameter
  space and snaps to a nearby knot to raise its multiplicity, up to the degree (a crease). The shape stays the
  same, the Layout grows by a row or column; Undo and Reset bring the old Layout back. With different knots,
  the Learner surface and the Target are both sampled at the knots of both, so the Best fit and the Paired
  distance still pair the same (u, v). Level 1 and the teaching Levels keep their Layout.
- **Car start (implemented, #22):** the car starts as the same car with wheel depth 0: the wheel points lie on
  the sill line and its wheel corners have weight 1, so the learner pulls the wheels down and finds the √2/2
  weights. **Section selection is not built**: the start only differs in the 8 wheel columns, and the
  existing rectangle selection (Shift+click, drag on empty space) selects a whole wheel column at once.
- **Performance panel (implemented, #13):** `timestamp-query` is requested as an optional feature. The evaluate
  pass (render grid) and the live error pass are timed separately (`src/gpuTimer.ts`, mean of the last 30
  passes). A collapsible Performance section shows both, FPS, the render and error grid sample counts and the
  adapter name; without the feature it says "not available".
- **Experiments E1 and E2 (done, #15):** `node scripts/experiments.ts e1 e2`, write-up in [EXPERIMENTS.md](EXPERIMENTS.md).
  The Noise floor falls like h (point to point) and h² (point to triangle) as expected, and the distance grows
  linearly and monotonically with a moved control point.
- **Experiments E3 and E4 (done):** `node scripts/experiments.ts e3 e4`, write-up in [EXPERIMENTS.md](EXPERIMENTS.md).
  E3 as expected: the same shape in another form keeps a Shape distance of 10⁻⁸ or less, while the Parameter
  comparison differs or cannot compare. E4 only partly: the rankings agree within one kind of mistake, not across
  kinds, because a weight change moves the surface about 15 times less than a point move of the same size.
- **Timing study (done, §3.2):** the developer page `timing.html` and `node scripts/timing-report.ts`, results in
  [EXPERIMENTS.md](EXPERIMENTS.md) and [experiments/timing.md](experiments/timing.md). On an Intel Xe-LPG and an
  NVIDIA RTX 500 Ada (one laptop) the app's error pass takes 50–60 ms and 22–28 ms at 64², 100–270 times faster
  than the same grader in JavaScript. ICP is about 80 % of the GPU time. 256² was left out: the brute-force
  nearest-triangle search already takes 215–293 ms at 128².
- **Reference models (dropped, #7):** not built. Correctness rests on the lecture's worked example and the
  GPU-against-CPU tests of tessellation and the error pass.
- **Azure deployment (deployed, #46):** public HTTPS at
  https://webpz6kzguf76kso.z1.web.core.windows.net/, mandatory email-code login, cloud-saved Board progress
  and a casual leaderboard. Prefer Switzerland North; exclusive Swiss data residency is not required.
  See [deployment instructions](DEPLOYMENT.md), [ADR 0003](adr/0003-online-accounts-and-deployment.md)
  and [the deployment plan](../.azure/deployment-plan.md). New signups are logged with their email address
  (DEPLOYMENT.md, "Signup monitoring").
- **Deferred:** testing with real people remains to be decided.

## 1. Where we stand

| Part | Status (17.12) |
| --- | --- |
| Editor (Aim 1): GPU tessellation with exact normals, picking and dragging, weights, undo and redo, parameter-space / partition-of-unity / formula panels, views | done |
| Influence view | done (#60) |
| Error pass with Best fit, heatmap with legend, Solved state (Aim 2) | done |
| Levels and knot insertion (Aim 3) | done: 14 Levels (Level 1, Weights, 11 library shapes, Superposition), knot insertion up to the degree |
| Explanations (replacing Hints), "Predict, then try", tutorial with lessons | done (#58, #59, #60) |
| Evaluation: correctness (GPU against CPU), performance (timing study), reliability (E1–E4) | done; the Reference models were dropped |
| Game layer: Board, Stars, Hand-in, online accounts | done, deployed on Azure |

The plan's original priorities until 17.12 were (1) error pass + evaluation, (2) Levels with the Solved state,
(3) the game layer, with Hints and the influence view to be cut first. All of them were built. §§ 2–9 keep the
original plan; where the implementation differs, the bullets above and the linked ADRs are current.

## 2. Shape distance and Tolerance

- **Shape distance**: from every sample of one surface to the nearest **triangle** of the other, in both directions. Samples are weighted by their area. The result is the RMS, divided by the diagonal of the Target's bounding box. ([ADR 0002](adr/0002-shape-distance-point-to-triangle.md))
- **Why triangles, not samples**: with point-to-point Chamfer, the same surface sampled twice gives a Noise floor that grows with the sample spacing h. With point-to-triangle it falls to about curvature × h². Area weighting removes the bias where weights or knots bunch samples together.
- **Solved** needs at least one Star; the largest single distance (Hausdorff) is a diagnostic only, so a localized defect can pass if its RMS contribution is small.
- **Tolerance τ, per Level and automatic**: when a Level loads, the GPU measures the Target against itself on a grid shifted by half a cell. That is the Noise floor. Then τ = max(3 × Noise floor, 0.2 % of the diagonal).
- **Stars**: 3★ ≤ τ, 2★ ≤ 3τ, 1★ ≤ 10τ. The factors live in a config and get tuned after a playtest.
- **Live grading, then Hand-in**: the Match and the Stars update live while the learner edits, so they see at once whether a move helped. When they are happy, they hand the surface in. The Hand-in runs the Shape match check: the error pass computes the Shape distance of the handed-in surface once more and gives Match, Stars and a verdict, Passed (at least 1★) or Not passed. A passing Hand-in Solves the Level, which unlocks the next one.
- **When the error pass runs**: only when the net changes, on its own grid (64² by default, adjustable), separate from the 128² render grid. The heatmap is interpolated onto the surface.
- **Parameter comparison** (control points and weights) is a reference in the evaluation; the Explanation is also off as soon as the learner's Layout, including its knot vectors, differs from the Target's.

## 3. Evaluation

### 3.1 Correctness
- The worked example from the lecture: cubic, 7 points, U = [0,0,0,0, .25, .5, .75, 1,1,1,1], u = 0.42 → span 4, basis [0.0082, 0.3588, 0.5807, 0.0524]. `nurbs.ts` already matches it (checked 25.11).
- The course provides no test models. Reference models with exact geometry (#7) were planned but **dropped**: an **open patch** (bicubic Bézier, against the Bernstein form), a **sphere** (every point at distance r from the centre) and a **torus** (every point fulfils (√(x² + y²) − R)² + z² = r²). Every sample can be checked, not just a few (u, v).
- Built so far: GPU tessellation is compared with the CPU `evaluate()` on the lecture net, Ball, Vase and House (`src/surfaceGrid.gpu.test.ts`), and the GPU Shape distance with the CPU reference (`src/errorPass.gpu.test.ts`).
- Once the Reference models exist, each check runs twice: on the CPU (`nurbs.ts`, vitest) and on the GPU (`tessellate.wgsl` with a readback), with a fixed f32 tolerance. The sphere and the torus also test rational and closed surfaces.

### 3.2 Performance
- Request `timestamp-query` as an optional feature. Without it, the UI shows "not available".
- Time the evaluate pass and the error pass separately at 32², 64², 128² and 256² samples. Report the median of 100 runs.
  (Done at 32²–128²; 256² was dropped as impractical for the brute-force search. Results: EXPERIMENTS.md, "Timing".)
- CPU baseline: the same error pass in plain JavaScript at 32² and 64², to put a number on "slow in JavaScript".
- At least two GPUs: one integrated in a laptop and one dedicated card.

### 3.3 How reliable the Shape distance is
| | Experiment | Expected result |
| --- | --- | --- |
| E1 | Noise floor against sample count, point-to-point vs point-to-triangle | falls about like h for point-to-point and like h² for point-to-triangle |
| E2 | move one control point of the solution by a known δ | the distance grows steadily and smoothly with δ |
| E3 | the same shape in another form (knot insertion, all weights × c) | the distance stays at the Noise floor while the Parameter comparison differs |
| E4 | Levels with a fixed Layout: compare the rankings from the distance and from the Parameter comparison | the rankings agree |

## 4. Levels (Task sequence)

Each Level has its own Layout, shared by its Target and its starting Learner surface. ([ADR 0001](adr/0001-layout-per-level.md))

| Level | Concept | Layout | Learner can change | Order (story) |
| --- | --- | --- | --- | --- |
| 1 | Local support | 6×6 bicubic, clamped | control points | a dented sheet |
| 2 | Superposition | 6×6 bicubic, clamped | control points | a ridge and a valley |
| 3 | Weights | closed cylinder, degree 2×1, 9×2 points | **weights only**, starting at 1 | a pipe or barrel that is only round with the right weights |
| 4 | Knot multiplicity | bicubic | knot **insertion** (Parameter comparison off) | a folded crease |
| 5 | Combination | the vase from the shape library | everything | a vase |

### 4.1 Shape library

[src/shapes.ts](../src/shapes.ts) holds 11 Targets. Each is **one** NURBS surface with a known control net. `node scripts/shapes-preview.ts` checks them, writes `docs/shapes/obj/*.obj` (opens in Quick Look or Blender) and a numbered contact sheet, [docs/shapes/preview.png](shapes/preview.png).

| # | Shape | Construction | Points, degree | What it teaches |
| --- | --- | --- | --- | --- |
| 1 | leaf | open patch: edge, vein, edge | 3×5, 2×3 | local support |
| 2 | tent | extrusion of a triangle, closed ends | 4×4, 1×1 | degree 1 = straight edges, sharp corners |
| 3 | star | extrusion of a star polygon | 11×4, 1×1 | many points together |
| 4 | ball | revolution of a half circle | 9×5, 2×2 | weights: only √2/2 makes it round |
| 5 | vase | revolution, cubic profile | 9×5, 2×3 | reshape the profile, the circle stays exact |
| 6 | house | extrusion of a pentagon, degree 1 | 6×4, 1×1 | walls and a roof from five corners |
| 7 | tree | revolution, degree 1 profile | 9×7, 2×1 | sharp tiers on a round body |
| 8 | cup | revolution, profile turns back | 9×6, 2×2 | wall thickness |
| 9 | mushroom | revolution | 9×6, 2×2 | an overhang |
| 10 | boat | loft: closed hull with deck and cabin, stem and transom | 11×7, 2×2 | a body closed at both ends, a cabin on the deck |
| 11 | car (**final challenge**) | extrusion of the side outline: body with sloped front and back, two wheel arcs | 19×4, 2×1 | everything at once: straight panels, double knots for corners, wheels that are only round through weights |

**The car in detail**: like a car drawn from basic shapes, with one body (front face, a single hood-and-windscreen slope, a flat roof and a rear slope) and two round wheels. The outline seen from the side is pushed across the car's width, like the house. The outline is degree 2 with every interior knot twice, so it is 9 pieces with sharp corners between them. A straight piece has its middle control point halfway between its ends. A wheel is two quarter circles below the body whose corner points have weight √2/2. It has 76 control points, down from 92 (and 116 before that).

**Starting surfaces**: Tent and Star are flattened and stretched; House is also narrower in y. Boat has an undistorted, half-height baseline; Car starts with flat wheels (wheel depth 0, weight 1 at the wheel corners). Revolutions are flattened and lean backwards while keeping their rings round. Seeded attempts vary the deformation more broadly (initially 70–110% of its baseline per axis, with 85–120% scaling), narrowing toward the baseline after repeated rejections. They retain round rings and keep starting RMS within 20% of the baseline. Starts keep the Target's Layout (ADR 0001) and, except the car's wheel corners, its weights.

The script checks every Layout (knot count, clamped, degree ≤ 3, weights > 0). For the closed shapes it checks that the seam closes, that the caps of the extrusions close, and that every revolution is round to 1e-5. That last check also tests `nurbs.ts`.

Not possible as one surface: a house with a separate roof, a tree with a separate trunk, a car with four separate wheels. Those would need several patches, which are out of scope.

**Finding for the evaluation**: creases can fall between samples unless the grid includes the knot values.


## 5. Game

**Setting**: the Workshop, a craftsperson's workshop where Customers order objects. Every Level is an Order, and every Level Solved by a Hand-in puts the learner's own surface on the Shelf.

**Flow**: Title → Board → Order (the Customer explains the Task) → Workbench (play) → Hand-in → Result → Board.

**Hand-in and Result**: handing in is the reward moment. The Result screen shows the learner's score for this Hand-in (the Match in percent and the Stars) and their Best for the Level (the hi-score, nice to have), with a "New best!" marker when they beat it. When it Passed, the Level is Solved: the next Level unlocks, the object goes on the Shelf, and after a short countdown the game routes to the next Level automatically ("Next Level" skips the wait, "Stay and try for more Stars" cancels it). When it Not passed, they get an encouraging "Not passed yet" and go back to the Workbench with their surface unchanged.

**Rewards**: 1–3 Stars per Level, and 1★ unlocks the next space on the Board. The Board shows each Level's best Stars. Explanations do not cap Stars.

**Look**: a cozy illustrated frame in a warm palette (wood, brass, paper), rounded game UI, a title font with character, and Customer portraits with speech bubbles. The 3D view sits on a work table with a soft contact shadow, a background gradient and a rim light. Art: CC0 packs (for example Kenney.nl) plus our own SVG. No 3D workshop scene.

**Game feel**: on the Result screen the Match counts up and the Stars pop in one by one, confetti when a Hand-in Solves the Level, a "New best!" badge, Match shown as a filling meter that warms from cold to warm colours, smooth transitions between screens, CC0 sound effects that can be muted.

**How it's built**: the screens are 2D HTML/SVG in front of the WebGPU canvas. UI animations use CSS; Result confetti and the Hand-in triangle blast use WebGPU. A Hand-in with at least two Stars has a 10-second overlap-and-blast sequence, followed by the Result intro and its separate 10-second countdown. Reduced-motion mode skips the blast. The Shelf uses canvas screenshots taken at a Hand-in that Solves the Level (replaced by a later, better one). Progress (the Best per Level) is kept in `localStorage` (no server).

## 6. User interface (Workbench)

- **Task panel**: the Order text, the live Match meter, Stars, and a **Hand in** button. It is always enabled and looks "ready" once handing in would give at least 1★.
- **Heatmap** switch.
- **Explain** button: the most useful next change to a control point, and why it helps.
- **Performance** panel, collapsible: ms per pass (timestamp queries), FPS, sample counts of render and error pass, adapter name.
- **Weight slider** on an exponential scale (taken from Shene's tool).

## 7. Related work: positioning

**DesignMentor** (Ching-Kuang Shene, John Lowther and students, Michigan Technological University, NSF-funded;
Version 2 "DM2"). The closest work. A pedagogical tool for a course on computing with geometry, in two parts:
- **Curve system** (Zhao, Lowther and Shene, *A Tool for Teaching Curve Design*): Bézier, rational Bézier,
  B-spline and NURBS curves. Moving points, weights on an exponential slider, editing and repeating knots, closed
  curves, knot insertion, degree elevation, subdivision. It shows the partition of unity window, a marker that
  traces u, the convex hull and the de Casteljau and de Boor nets.
- **Surface system** (user guide by Shene; implemented by Yan Zhou and Yuan Zhao, 1997–1999): the same four types
  as **tensor-product surfaces**, clamped, open and closed. Moving control points, modifying weights, moving knots,
  knot insertion, degree elevation, surface subdivision, tracing the surface with de Casteljau's and de Boor's
  algorithms, and cross-sectional design (ruled, revolution, swung, swept and skinned surfaces).
- **Teaching use**: course materials for B-splines and NURBS (Fisher, Lowther and Shene, *If You Know B-Splines
  Well, You Also Know NURBS!*, SIGCSE 2004) and for interpolation and approximation (same authors, 2004), reported
  from several years of teaching; a poster at ITiCSE 2000.
- **What it doesn't do**: it is a free design environment on the desktop (C, OpenGL, GLUT; Windows). Its
  documentation describes no Targets, no tasks with a goal, no automatic grading of a learner's shape and no game
  frame.
- **What we take from it**: the partition of unity window, the marker that follows u, the exponential weight slider.

**Our niche** is therefore not surfaces as such, and not editing them: DesignMentor already covers NURBS surfaces
with weights, knots and knot insertion. It is the combination of **goals with a Target**, **automatic geometric
feedback computed on the GPU** (the Shape distance after a Best fit, the heatmap, the Explanation of the next
useful change), a **game frame** with progression and rewards, in the **browser** without installation, and an
**evaluation** of correctness, performance and the measure itself. (This corrects both the proposal's claim that
other tools "stop at the viewing or changing level" and this plan's earlier claim that Shene's tool has no surfaces.)

Sources: Zhao, Lowther, Shene, *A Tool for Teaching Curve Design*, Michigan Tech, pages.mtu.edu/~shene/PUBLICATIONS/1998/cse97-curve.pdf;
Shene, *A User Guide to the Surface Subsystem of DesignMentor*, pages.mtu.edu/~shene/COURSES/cs3621/LAB/surface/surface.html;
DesignMentor Public Version 2, pages.mtu.edu/~shene/NSF-2/DM2-BETA/;
Fisher, Lowther, Shene, *If You Know B-Splines Well, You Also Know NURBS!*, SIGCSE Bulletin 2004, pages.mtu.edu/~shene/PUBLICATIONS/2004/NURBS.pdf;
Lowther, Shene, *DesignMentor: A Pedagogical Tool for Computer Graphics and Computer-Aided Design*, poster, ITiCSE 2000.

## 8. Checkpoints

| Date | What we show |
| --- | --- |
| 26.11 (progress 2) | This plan: evaluation plan, measure design, Layout per Level, game concept (screen mock-ups if ready) |
| 10.12 (progress 3) | Error pass with τ calibration, heatmap, Solved + Stars, L1–L3, **skeleton of the game layer** (Board, Stars, Result), correctness tests, timing, E1–E2 |
| 17.12 (final) | L4–L5 with knot insertion, full art and game feel, E3–E4, related work |

## 9. Work split

| Owner | Part |
| --- | --- |
| Member 1 | Evaluate pass, correctness tests, timing and Performance panel, switching to a different Layout per Level |
| Member 2 | Error pass, τ calibration, heatmap, experiments E1–E4 |
| Member 3 | Levels and tools per Level, Hints (later Explanations), game layer and art |

## 10. Still open

- **Linked seam points** on closed surfaces: the first and last column coincide, and dragging one of them opens a
  gap. They should move together.
- **E4 write-up**: the result section in EXPERIMENTS.md was replaced by a placeholder; the data in
  experiments/results-e4.md is unchanged.
- **Testing with real people**: deferred, see above.
- **Faster nearest-triangle search** (spatial grid or BVH): only needed for error grids finer than 64².
- Ideas, not planned: feedback on how much of the surface fits and how much of the Target is still missing (an
  F1-style pair of shares at τ), lighting and display settings, more languages.
- The course test models don't exist, and the Reference models of §3.1 were dropped.
