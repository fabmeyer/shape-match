# How reliable the Shape distance is: experiments E1 and E2

Plan §3.3 asks two questions about the Shape distance (ADR 0002). E1: does the sampling noise fall as fast as
expected, and is point to triangle really better than point to point? E2: does the distance grow steadily when
the surface moves away from the solution? Both run on the CPU reference (`src/shapeDistance.ts`), which the GPU
error pass matches to f32 rounding (`src/errorPass.gpu.test.ts`).

Run them with `node scripts/experiments.ts` (about 3 minutes). It writes the raw numbers, the tables and the
plots to [docs/experiments/](experiments/results.md). All distances are RMS divided by the Target's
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

## Limits

- CPU reference only. The GPU error pass computes the same numbers (checked by the GPU tests), but it is not
  timed here (performance is §3.2, issue #14).
- E2 moves one point, the middle one, outwards. Other points or directions give other slopes. The behaviour (a
  straight line, monotone) is what the experiment checks, not one particular slope.
