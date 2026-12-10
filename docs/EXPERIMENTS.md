# How reliable the Shape distance is: experiments E1 to E4

Plan §3.3 asks four questions about the Shape distance (ADR 0002). E1: does the sampling noise fall as fast as
expected, and is point to triangle really better than point to point? E2: does the distance grow steadily when
the surface moves away from the solution? E3: does it see the shape rather than its description? E4: where a
Parameter comparison is possible, do the two agree? All run on the CPU reference (`src/shapeDistance.ts`), which the GPU
error pass matches to f32 rounding (`src/errorPass.gpu.test.ts`).

Run E1 and E2 with `node scripts/experiments.ts` (about 3 minutes), E3 and E4 with
`node scripts/experiments-e3e4.ts` (about 25 minutes; `E4_COUNT=3` for a quick trial). They write the raw numbers,
the tables and the plots to [docs/experiments/](experiments/results.md) ([E3 and E4](experiments/results-e3-e4.md)). All distances are RMS divided by the Target's
bounding-box diagonal, as in the app.

## E1: Noise floor against the sample spacing

**Setup.** Five Targets (Level 1, Ball, Vase, Cup, Car), each measured against itself on a grid shifted by half
a cell. That is the Noise floor the app calibrates its Tolerance from. Grids of n = 8 … 128 uniform samples per
direction (the knots are added), spacing h = 1 / (n − 1), with nearest sample (point to point) and nearest
triangle (point to triangle). The order p comes from a least-squares fit of log(noise) against log(h).

**Expected.** Noise ∝ h for point to point and ∝ h² for point to triangle.

![E1](experiments/e1.svg)

| Target | order p, point to point | order p, point to triangle | Noise floor at n = 64, point to point | point to triangle |
| --- | ---: | ---: | ---: | ---: |
| Level 1 | 0.95 | 1.94 | 0.88 % | 0.0074 % |
| Ball | 0.96 | 1.97 | 1.35 % | 0.034 % |
| Vase | 0.96 | 1.97 | 1.23 % | 0.029 % |
| Cup | 0.94 | 1.96 | 1.66 % | 0.046 % |
| Car | 0.87 | 1.87 | 1.73 % | 0.039 % |

(orders over the fine grids, n ≥ 24; over all grids they are 0.72–0.91 and 1.47–1.92, see the results tables)

**Result: as expected.** Point to point falls with order 0.87–0.96 (≈ h), point to triangle with order
1.87–1.97 (≈ h²). On the app's error grid (n = 64) point to triangle is 30–120 times lower.

- **It decides what the Tolerance is.** τ = max(3 × Noise floor, 0.2 %). With point to triangle, 3 × the Noise
  floor is at most 0.14 % on all five Targets, so τ is the 0.2 % minimum everywhere. Sampling noise never sets
  the bar. With point to point, τ would be 2.6–5.2 % of the diagonal: 13–26 times looser, and different for every
  shape.
- **The Car on coarse grids.** Its curvature sits in two small wheel arcs and its creases. Below n ≈ 16 the grid
  steps over the wheels, so the noise doesn't fall yet (it even rises from n = 8 to 12). From n = 24 on it
  follows h² like the others.

## E2: one control point moved by δ

**Setup.** Level 1, Ball and Vase. The middle control point of the solution moves by δ = 0 … 5 % of the diagonal,
away from the centre of the net, in 21 steps. The Shape distance is measured on the app's error grid (64), once
as is and once lined up first (the app's default grader: Best fit, then nearest triangle).

**Expected.** The distance grows steadily and smoothly with δ.

![E2](experiments/e2.svg)

| Target | lined up | distance per δ | R² of a line through 0 | monotone | largest step / mean step | δ where 3★ is lost | where 2★ is lost |
| --- | --- | ---: | ---: | --- | ---: | ---: | ---: |
| Level 1 | no | 0.057 | 1.0000 | yes | 1.00 | 3.75 % | > 5 % |
| Level 1 | yes | 0.044 | 1.0000 | yes | 1.01 | 4.75 % | > 5 % |
| Ball | no | 0.171 | 0.9999 | yes | 1.02 | 1.25 % | 3.75 % |
| Ball | yes | 0.138 | 1.0000 | yes | 1.02 | 1.50 % | 4.50 % |
| Vase | no | 0.092 | 1.0000 | yes | 1.01 | 2.25 % | > 5 % |
| Vase | yes | 0.070 | 1.0000 | yes | 1.01 | 3.00 % | > 5 % |

**Result: as expected, and linear.** On every Target the distance grows monotonically and is a straight line
through 0 (R² ≥ 0.9999). Its steps are even: the largest is at most 2 % above the mean. So a small edit gives a
small, predictable change of the Match, and there are no jumps or plateaus a learner could get stuck on.

- **Sensitivity.** A single control point only moves the surface within its local support, so the RMS over the
  whole surface is 0.04–0.17 × δ. The Ball reacts most: its middle point pulls a large part of the sphere.
- **Lining up.** The lined-up distance is 20–25 % lower: the Best fit shifts the whole shape a little towards the
  moved point and absorbs part of the error. The curves stay straight lines.
- **What it means for grading.** With τ = 0.2 %, one control point has to move 1.25–4.75 % of the diagonal before
  the third Star is lost. A local mistake therefore costs Stars only gradually, which matches the RMS-only rule
  of ADR 0002 (localized defects can pass when their RMS contribution is small).

## E3: the same shape in another form

**Setup.** Four Targets (Level 1, Ball, Vase, Car). The Learner surface is the Target itself, rewritten in two ways
that keep the surface exactly the same: (a) knot insertion (Boehm, `insertKnot`): 1, 2 and 3 new knots, and one
knot inserted up to the degree; (b) every weight multiplied by c = 0.5, 2 and 4 (inside the game's weight range
0.1–5; c cancels in the rational formula). Measured with the app's grader (Best fit, then nearest triangle, error
grid 64) and with the Parameter comparison the Hints use (`compareParameterNets`).

**Expected.** The Shape distance stays at the Noise floor or below, while the Parameter comparison differs or
cannot compare at all.

| Target | knot insertion: largest RMS | weights × c: largest RMS | Noise floor | τ | Parameter comparison |
| --- | ---: | ---: | ---: | ---: | --- |
| Level 1 | 6 × 10⁻¹⁰ | 2 × 10⁻¹⁸ | 0.0074 % | 0.20 % | knots: not comparable; weights: 0.23 – 1.41 |
| Ball | 3 × 10⁻⁹ | 4 × 10⁻¹⁸ | 0.034 % | 0.20 % | knots: not comparable; weights: 0.19 – 1.12 |
| Vase | 5 × 10⁻⁹ | 5 × 10⁻¹⁸ | 0.030 % | 0.20 % | knots: not comparable; weights: 0.21 – 1.25 |
| Car | 5 × 10⁻¹⁰ | 5 × 10⁻¹⁸ | 0.039 % | 0.20 % | knots: not comparable; weights: 0.23 – 1.37 |

(all variants: [results-e3-e4.md](experiments/results-e3-e4.md); distances divided by the diagonal)

**Result: as expected.** The Shape distance of every rewritten surface is 10⁻⁹ or less, five orders of magnitude
below the Noise floor and six below τ: the grader sees the same shape and gives three Stars. What is left is
rounding: knot insertion stores the new control points in 32-bit floats (about 10⁻⁹), scaling all weights is exact
up to 64-bit rounding (10⁻¹⁸). The Parameter comparison, on the other hand, cannot compare any knot-inserted
surface (another number of control points) and reports a clear difference for the scaled weights, growing with c,
although nothing changed.

- **What it means for grading.** A Parameter comparison as the grade would fail a learner who inserted a knot and
  then rebuilt the shape, and would fail the Weights Level for anyone who found the right shape with all weights
  doubled. The geometric grade has neither problem. This is the reason for ADR 0002.
- **What it means for the Hints.** They use the Parameter comparison, so they stop after a knot insertion
  ("unavailable") and would point at weights that are, as a whole, correct. Both are limits of the Hints, not of
  the grade.

## E4: do the two rankings agree?

**Setup.** Five Targets whose Layout stays fixed (Level 1, Weights, Leaf, Tent, Vase), 40 wrong surfaces each,
seeded and reproducible, a third of each kind: **local** (1–3 random control points moved by up to 5 % of the
diagonal), **weights** (1–4 weights multiplied by ½ … 2) and **whole** (the game's kind of start, `randomStart`: the
designed start's deviation scaled per axis, plus a scaling of 0.9–1.1 per axis). For each: the Shape distance, not
lined up and lined up (the app's grader), and a **normalised parameter distance**: the RMS over all control points
of (move / diagonal) and |ln(w / w_Target)|, so that points and weights count on comparable scales and a factor 2 up
or down counts the same. `compareParameterNets` mixes coordinates, weights and knots unscaled, so it is not used
here. Agreement: Spearman's ρ and Kendall's τ per Target, and per kind of mistake.

**Expected.** The rankings agree (ρ close to 1), with explainable exceptions: the Best fit ignores where a shape
stands and how it is turned, the parameters don't; and the Shape distance weights every place by its area, while
the parameter distance counts every control point the same.

![E4](experiments/e4.svg)

**Result.** *To be filled in from `docs/experiments/results-e3-e4.md` after the full run.*

## Limits

- CPU reference only. The GPU error pass computes the same numbers (checked by the GPU tests), but it is not
  timed here (performance is §3.2, issue #14).
- E4's parameter distance is one reasonable normalisation, not the only one; another weighting of points against
  weights would give other ρ values. Its wrong surfaces are random, not the mistakes real learners make.
- E2 moves one point, the middle one, outwards. Other points or directions give other slopes. The behaviour (a
  straight line, monotone) is what the experiment checks, not one particular slope.
