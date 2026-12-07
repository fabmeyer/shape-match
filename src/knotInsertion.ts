// Knot insertion (Boehm's algorithm, The NURBS Book A5.1 with r = 1): one more knot in u or v.
// The shape and its parametrization stay exactly the same, but the Layout changes: the control net gets
// one more column (u) or row (v), so the learner gains control points where they need them.
// Inserting the same value up to `degree` times makes the surface only C0 there: a crease.
import type { ControlNet } from './controlNet.ts';
import { findSpan } from './nurbs.ts';
import { knotMultiplicities } from './samples.ts';

export type Direction = 'u' | 'v';

// a net may not grow beyond this many control points per direction (keeps the GPU grids small)
export const MAX_POINTS_PER_DIRECTION = 40;

// why a knot can't be inserted, or undefined if it can
export function knotInsertionProblem(net: ControlNet, direction: Direction, t: number): string | undefined {
  const knots = direction === 'u' ? net.knotsU : net.knotsV;
  const degree = direction === 'u' ? net.p : net.q;
  const count = direction === 'u' ? net.countU : net.countV;
  const first = knots[0], last = knots[knots.length - 1];
  if (!Number.isFinite(t) || t <= first || t >= last) return `The knot must lie strictly between ${first} and ${last}.`;
  if (count >= MAX_POINTS_PER_DIRECTION) return `At most ${MAX_POINTS_PER_DIRECTION} control points per direction.`;
  const multiplicity = knotMultiplicities(knots).get(t) ?? 0;
  if (multiplicity >= degree) return `This knot already has multiplicity ${multiplicity} = degree ${degree}: the surface has a crease there.`;
  return undefined;
}

// the multiplicity the knot t would have after inserting it
export function multiplicityAfter(net: ControlNet, direction: Direction, t: number): number {
  return (knotMultiplicities(direction === 'u' ? net.knotsU : net.knotsV).get(t) ?? 0) + 1;
}

// a new net with the knot t inserted once in u or v; throws if knotInsertionProblem() says no
export function insertKnot(net: ControlNet, direction: Direction, t: number): ControlNet {
  const problem = knotInsertionProblem(net, direction, t);
  if (problem) throw new Error(problem);
  const alongU = direction === 'u';
  const U = alongU ? net.knotsU : net.knotsV;
  const p = alongU ? net.p : net.q;
  const n = (alongU ? net.countU : net.countV) - 1;
  const k = findSpan(n, p, t, U);
  // alpha_i for the p affected points i = k-p+1 ... k (A5.1); U[i+p] > t >= U[i], so never 0 / 0
  const alpha = (i: number) => (t - U[i]) / (U[i + p] - U[i]);

  const countU = net.countU + (alongU ? 1 : 0);
  const countV = net.countV + (alongU ? 0 : 1);
  const points = new Float32Array(countU * countV * 4);
  // every row (u) or column (v) is a curve in homogeneous coordinates (w*x, w*y, w*z, w): insert into each
  const lines = alongU ? net.countV : net.countU;
  const oldIndex = (line: number, i: number) => (alongU ? line * net.countU + i : i * net.countU + line) * 4;
  const newIndex = (line: number, i: number) => (alongU ? line * countU + i : i * countU + line) * 4;
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i <= n + 1; i++) {
      const to = newIndex(line, i);
      if (i <= k - p) points.set(net.points.subarray(oldIndex(line, i), oldIndex(line, i) + 4), to);
      else if (i >= k + 1) points.set(net.points.subarray(oldIndex(line, i - 1), oldIndex(line, i - 1) + 4), to);
      else {
        const a = alpha(i), now = oldIndex(line, i), before = oldIndex(line, i - 1);
        for (let c = 0; c < 4; c++) points[to + c] = a * net.points[now + c] + (1 - a) * net.points[before + c];
      }
    }
  }
  const knots = [...U.slice(0, k + 1), t, ...U.slice(k + 1)];
  return {
    ...net,
    countU, countV,
    knotsU: alongU ? knots : [...net.knotsU],
    knotsV: alongU ? [...net.knotsV] : knots,
    points,
  };
}
