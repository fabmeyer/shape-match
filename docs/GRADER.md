# How Shape Match grades your surface

This page explains the grader: how the game decides how close your surface is to the Target, and how that becomes Stars. Terms are as in [GLOSSARY.md](../GLOSSARY.md).

**Planned change, not yet implemented:** Stars and Passed will depend on RMS alone; maximum gap
will remain a developer diagnostic. Best fit, distance methods and calibration are to stay as they
are. Until that change is implemented, the current maximum-gap rules below still apply. See
[agreed next steps](PLAN.md#agreed-next-steps).

## In one paragraph

We first turn and move your surface towards the Target using the **Best fit**. Then we measure the gaps relative to the Target's size. Simple Levels use corresponding grid points; Star, House, Tree, Cup, Mushroom, Boat and Car use the nearest point on the other surface, in both directions. A small Shape distance gives Stars.

## Step by step

### 1. The same grid on both surfaces

A NURBS surface is a function S(u, v): every pair of parameters (u, v) between 0 and 1 gives one point in 3D. We evaluate both surfaces at the same (u, v) values, 128 per direction for the Paired distance and 64 for Nearest point. The knots are added to the grid too, so sharp edges always get points.

In every Level your surface and the Target have the same **Layout** ([ADR 0001](adr/0001-layout-per-level.md)), so we can match grid points with the same parameters.

```
d_ij = | S_Target(u_i, v_j) − S_Learner(u_i, v_j) |
```

This is the **Paired distance**, the idea our teacher suggested. It needs no search for the nearest point, so it is simple and fast. On the seven more complex shapes, **Nearest point** instead measures every sampled point to the closest triangle of the other surface, in both directions. This makes the score less sensitive to how points are distributed over the surface.

### 2. The Best fit: only the shape counts

Before measuring, your surface is turned and moved to fit the Target. Its size still counts, because the Best fit does not scale.

You might expect this to need a search or machine learning. It doesn't. Because we know which point belongs to which, the best turn and move have an exact formula:

1. **Centres.** Find the centre of each surface: the average of its grid points (each point weighted by the area it covers).
2. **Turn.** Find the best rotation around those centres. Horn's method (1987) puts the pairs into a 4 × 4 matrix. Its largest eigenvector is the best rotation, written as a quaternion.
3. **Move.** Put the centre of your surface onto the centre of the Target.

The Hand-in animation shows exactly this step.
For Nearest point this is still the best fit of the *paired grid points*, not necessarily the best fit for nearest-point distances. Different parameterizations can therefore still affect the alignment.

### 3. The Shape distance

After the Best fit we measure the gaps and combine them into two numbers:

- **RMS:** the average gap, as a root mean square. Each sample is weighted by the surface area it covers, so a dense region of the grid doesn't count more than it should. For paired points the Target's area is used; for nearest points both surfaces contribute.
- **Max:** the single largest gap. It catches one wrong corner that could hide in the average.

Both are divided by the diagonal of the Target's bounding box. So 1 % means "1 % of the Target's size", for small and large shapes alike.

### 4. From distance to Stars

| | Rule (τ = 0.2 % of the diagonal) |
|---|---|
| ★★★ | RMS ≤ τ |
| ★★ | RMS ≤ 3 τ = 0.6 % |
| ★ | RMS ≤ 10 τ = 2 % |
| Passed, simple Levels | at least ★, and Max ≤ 10 τ = 2 % |
| Passed, seven complex shapes | at least ★, and Max ≤ 15 τ = 3 % |

For the default grids, **Tolerance τ** is 0.2 % of the Target's size. The seven complex shapes use this fixed tolerance even when the shifted-grid noise estimate is larger, so the maximum remains 3%. Nearest-point measurements approximate surfaces with triangles and can have sampling error. The Weights Level has stricter Stars (★★ ≤ 1.5 τ, ★ ≤ 3 τ), because there even the start is close to round.

The **Match** on the meter shows the same Shape distance as a percentage: 0 % is where you started, 100 % is within τ. In between it uses a log scale, so each Star is a visible step.

### 5. The Hand-in

Live grading runs the same steps every time you change the surface, so the meter and the Stars are always up to date. **Hand in** measures once more and shows it as an animation (about 3 seconds):

1. **Moving the shapes together:** your surface and the Target slide together and meet in the middle. The Target turns see-through.
2. **Finding the best fit:** your surface turns and moves into its Best fit.
3. **Match:** the result, then the Result screen with Passed or Not passed.

Only the drawing moves. Your control points stay as they are, and "Back to the Workbench" puts both surfaces back in their places.

## What runs on the GPU

Everything except the last few numbers. One submission to the GPU per measurement:

| Pass | Shader | What it does |
|---|---|---|
| 1 | `tessellate.wgsl` | Evaluates both surfaces on the error grid (the Target only once per Level) |
| 2 | `paired.wgsl` | The area each grid point covers |
| 3 | `align.wgsl` | Centres, cross-covariance and Horn's rotation, in one workgroup of 256 threads |
| 4 | `paired.wgsl` or `distance.wgsl` | Measures paired gaps or nearest triangles after the Best fit |
| 5 | `reduce.wgsl` | Adds up the gaps: weighted squares, weights, largest gap |

Only 6 sums, the rotation and the two centres go back to the CPU. The learner's per-point gaps colour the heatmap. Nearest point is substantially more expensive than paired distance. The animation also runs on the GPU, as one model matrix per surface in `surface.wgsl`.

## What the grader cannot see

The Paired distance compares *where the grid points are*, not only *what the surface looks like*. Two surfaces can look the same while their grid points are spread differently along them. Then the grader says "off" although the shape is right:

- **Hidden points.** The Tent closes its ends with a centre point that can sit anywhere inside the end face without changing the shape. If you leave it where the start had it, the Tent counts as about 2 % off instead of 0.
- **Unusual weights.** Some weight changes give the same circle with the points spread differently (a Möbius reparametrization). A correct pipe can then count as off.

Nearest point reduces these penalties ([ADR 0002](adr/0002-shape-distance-point-to-triangle.md)), but it approximates the surfaces and still uses paired points for alignment. Both methods have finite tolerances, so small shape differences can pass. Neither detects every defect between samples.

## Try it yourself

- **Developer → Grader** switches live between paired and nearest distances, with or without alignment. Loading a Level restores its default.
- `DEFAULT_METRIC` and `DEFAULT_ALIGN` in `src/grader.ts` set the default; `src/target.ts` selects the complex-shape overrides.
- **Developer → Copy debug report** includes the grader and the last measurement.

## Code

| File | |
|---|---|
| `src/shapeDistance.ts` | Paired and nearest-point CPU references for the GPU |
| `src/alignment.ts` | The Best fit on the CPU (Horn's method, Jacobi eigenvalues) |
| `src/errorPass.ts` | Runs the GPU passes and reads back the result |
| `src/grading.ts` | From distance to Stars, Passed and Match |
| `src/grader.ts` | Live grading and the Shape match check of a Hand-in |
| `src/matchShow.ts` | The Hand-in animation |

## Sources

- B. K. P. Horn, "Closed-form solution of absolute orientation using unit quaternions", *Journal of the Optical Society of America A* 4(4), 1987.
- W. Kabsch, "A solution for the best rotation to relate two sets of vectors", *Acta Crystallographica A* 32, 1976.
- L. Piegl, W. Tiller, *The NURBS Book*, 2nd ed., Springer 1997: §4.2 (rational surfaces), §5.2 (knot insertion keeps the parametrization), §6.4 (reparametrization through weights).
- Research notes behind this design: [docs/research/shape-distance-parameter-wise.md](research/shape-distance-parameter-wise.md) and [docs/research/shape-distance-alignment.md](research/shape-distance-alignment.md).
