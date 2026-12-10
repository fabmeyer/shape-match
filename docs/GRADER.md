# How Shape Match grades your surface

This page explains the grader: how the game decides how close your surface is to the Target, and how that becomes Stars. Terms are as in [GLOSSARY.md](../GLOSSARY.md).

For a plain-language, illustrated summary, see the [landscape A4 grading overview](grading-overview.html).

Stars and Passed depend on RMS alone; maximum gap remains a developer diagnostic. Localized
defects can pass if their contribution to RMS is small. See [ADR 0002](adr/0002-shape-distance-point-to-triangle.md).

## In one paragraph

We turn and move your surface towards the Target using the **Best fit**, then measure nearest-triangle distances in both directions relative to the Target's size. A small Shape distance gives Stars. This reduces sensitivity to how control points are distributed, but is an approximation.

## Step by step

### 1. Both surfaces as grids of points

A NURBS surface is a function S(u, v): every pair of parameters (u, v) between 0 and 1 gives one point in 3D. We evaluate both surfaces at the same (u, v) values, 128 per direction for the Paired distance and 64 for Nearest point. The knots are added to the grid too, so sharp edges always get points.

In every Level the starting Learner surface and the Target have the same **Layout** ([ADR 0001](adr/0001-layout-per-level.md)). After knot insertion, both sampling grids include the knots of both surfaces, so we can still match grid points with the same parameters.

### 2. The Best fit: where it stands and how it is turned don't count

Before measuring, your surface is turned and moved onto the Target. A correct shape that stands in the wrong place, or is turned, still counts as correct. Its size still counts, because the Best fit does not scale.

**First guess: the same grid point.** Both surfaces use a shared parameter grid, including after knot insertion, so point (i, j) of your surface is initially paired with point (i, j) of the Target. For such pairs the best turn and move have an exact formula, no search and no machine learning:

1. **Centres.** The centre of each surface: the average of its grid points, weighted by area.
2. **Turn.** Horn's method (1987) puts the pairs into a 4 × 4 matrix. Its largest eigenvector is the best rotation, written as a quaternion.
3. **Move.** The centre of your surface goes onto the centre of the Target.

**Refinement: the nearest point (ICP).** For nearest-point grading we repeat 8 times: pair every point of your surface with its nearest point on the Target, and compute the best fit of these pairs with the same formula. This is the Iterative Closest Point method (Besl and McKay, 1992). It reduces sensitivity to parameterization, but may not find the globally best fit.

The Hand-in animation shows this step.

### 3. The Shape distance

After the Best fit, every point of your surface gets its distance to the nearest point of the Target, and every point of the Target its distance to your surface. Both directions are needed: one direction alone would not notice a part of the Target you left out. We combine them into two numbers:

- **RMS:** the average gap, as a root mean square, each point weighted by its area.
- **Max:** the single largest sampled gap (an approximate Hausdorff distance). It can reveal a wrong corner hidden in the average, but is diagnostic only: it does not affect Stars or Passed.

Both are divided by the diagonal of the Target's bounding box. So 1 % means "1 % of the Target's size", for small and large shapes alike.

### 4. From distance to Stars

| | Rule (τ = 0.2 % of the diagonal) |
|---|---|
| ★★★ | RMS ≤ τ |
| ★★ | RMS ≤ 3 τ = 0.6 % |
| ★ | RMS ≤ 10 τ = 2 % |
| Passed | at least ★ |

The **Tolerance τ** is at least 0.2 % of the Target's size, or three times the shifted-grid Noise floor if larger. Seven complex shapes use the fixed 0.2% tolerance. Nearest-triangle measurements have sampling error. The Weights Level has stricter Stars (★★ ≤ 1.5 τ, ★ ≤ 3 τ).

The **Match** on the meter shows the same Shape distance as a percentage: 0 % is where you started, 100 % is within τ. In between it uses a log scale, so each Star is a visible step.

### 5. The Hand-in

Live grading runs the same steps every time you change the surface, so the meter and the Stars are always up to date. **Hand in** measures once more and shows it as an animation:

1. **Moving the shapes together:** your surface and the Target slide together and meet in the middle. The Target turns see-through.
2. **Finding the best fit:** your surface turns and moves into its Best fit.
3. **Match:** a short hold on the overlapping surfaces. At least two Stars trigger a large,
   colourful WebGPU blast made only from the actual render-grid triangles spinning outwards,
   with no extra particles, rings or flash. Moving, fitting, the hold and the blast take 10 seconds in
   total (plus any extra time needed to measure). Lower-Star Hand-ins show the Result
   after the hold instead.
4. **Result:** Stars and Match, then a separate 10-second countdown to the next Level.
   The countdown starts after the Result intro; Stay cancels it. Reduced-motion mode skips
   the overlap animation and blast.

Only the drawing moves. Your control points stay as they are, and "Back to the Workbench" puts both surfaces back in their places.

## What runs on the GPU

Everything except the last few numbers. One submission to the GPU per measurement:

| Pass | Shader | What it does |
|---|---|---|
| 1 | `tessellate.wgsl` | Evaluates both surfaces on the grid (the Target only once per Level) |
| 2 | `paired.wgsl` | The area each grid point stands for |
| 3 | `align.wgsl` | First guess: centres, cross-covariance and Horn's rotation from the same grid points, in one workgroup of 256 threads |
| 4 | `transform.wgsl` | Moves your surface's grid points by the Best fit |
| 5 – 28 | `distance.wgsl`, `align.wgsl`, `transform.wgsl` | 8 refinements: nearest Target point of every moved point, the Best fit to those points, move again |
| 29 | `distance.wgsl` | Both directions of the Shape distance, nearest point on the triangles of the other surface |
| 30 | `reduce.wgsl` | Adds up the gaps: weighted squares, weights, largest gap |

Only 6 sums, the rotation and the two centres go back to the CPU. The same per-point gaps colour the heatmap. Nearest-point grading is substantially more expensive than paired grading.

## The simpler grader: the same grid point

Our teacher suggested a simpler idea, the **Paired distance**: compare point (i, j) of your surface directly with point (i, j) of the Target, on a 128 × 128 grid, with no search for the nearest point. It is easy to explain and very fast (about 1.5 ms). It is still used for the first guess of the Best fit, and it can be switched on as the grader in the Developer section.

It compares *where the grid points are*, not only *what the surface looks like*. Two surfaces can look the same while their points are spread differently along them:

- **A ring slid along the profile.** A Vase ring moved along the bulge can change the grid-point pairs even when the surface looks nearly the same.
- **Hidden points.** The Star, the House and the Car close their ends with a centre point that can sit anywhere inside the end face without changing the shape.
- **Unusual weights.** Some weight changes give the same circle with the points spread differently (a Möbius reparametrization).

Nearest-point grading reduces these penalties. Both methods have finite tolerances and neither detects every defect between samples.

## Try it yourself

- **Developer → Grader** switches live between "Nearest point, lined up" (the default), "Nearest point", "Same grid point, lined up" and "Same grid point".
- `DEFAULT_METRIC` and `DEFAULT_ALIGN` in `src/grader.ts` set the grader for the whole app.
- Aligned nearest-point grading requires a shared parameter sample grid; after knot insertion, both grids include the knots of both surfaces.
- **Developer → Copy debug report** includes the grader and the last measurement.

## Code

| File | |
|---|---|
| `src/shapeDistance.ts` | `shapeDistance` (with `align`: Best fit, refinements, nearest point) and `pairedDistance`: the graders on the CPU, the reference for the GPU |
| `src/alignment.ts` | The Best fit of a set of pairs on the CPU (Horn's method, Jacobi eigenvalues) |
| `src/errorPass.ts` | Runs the GPU passes and reads back the result |
| `src/grading.ts` | From distance to Stars, Passed and Match |
| `src/grader.ts` | Live grading and the Shape match check of a Hand-in |
| `src/matchShow.ts` | The Hand-in animation |

## Sources

- B. K. P. Horn, "Closed-form solution of absolute orientation using unit quaternions", *Journal of the Optical Society of America A* 4(4), 1987.
- P. J. Besl, N. D. McKay, "A method for registration of 3-D shapes", *IEEE Transactions on Pattern Analysis and Machine Intelligence* 14(2), 1992 (ICP).
- W. Kabsch, "A solution for the best rotation to relate two sets of vectors", *Acta Crystallographica A* 32, 1976.
- C. Ericson, *Real-Time Collision Detection*, Morgan Kaufmann 2005, §5.1.5 (nearest point on a triangle).
- L. Piegl, W. Tiller, *The NURBS Book*, 2nd ed., Springer 1997: §4.2 (rational surfaces), §5.2 (knot insertion keeps the parametrization), §6.4 (reparametrization through weights).
- Research notes behind this design: [docs/research/shape-distance-parameter-wise.md](research/shape-distance-parameter-wise.md) and [docs/research/shape-distance-alignment.md](research/shape-distance-alignment.md). [ADR 0002](adr/0002-shape-distance-point-to-triangle.md) explains the nearest-point distance.
