// Experiments E1 and E2 (plan §3.3): how reliable the Shape distance is, on the CPU reference (shapeDistance.ts)
//   E1: the Noise floor (the Target against itself on a grid shifted by half a cell) against the sample
//       spacing h = 1 / (n - 1), nearest sample (point to point) vs nearest triangle (point to triangle).
//       Expected: falls about like h for point to point and like h² for point to triangle.
//   E2: one control point of the solution moved by a known δ. Expected: the distance grows steadily and
//       smoothly with δ, so a small change of the surface gives a small change of the grade.
// pure functions; scripts/experiments.ts runs them and writes the tables and plots
import { getPoint, setPoint, type ControlNet, type Point3 } from './controlNet.ts';
import { shapeDistance } from './shapeDistance.ts';
import { cloneNet } from './target.ts';
import { targetBounds } from './targetPreview.ts';

export type Mode = 'point' | 'triangle';

export interface NoiseRow {
  n: number;      // uniform samples per direction (knots are added on top)
  h: number;      // 1 / (n - 1), the spacing in parameter units
  mode: Mode;
  rms: number;    // Noise floor, / diagonal
  hausdorff: number;
}

export function noiseFloor(target: ControlNet, n: number, mode: Mode): NoiseRow {
  const d = shapeDistance(target, target, { res: n, mode, learnerShift: 0.5 });
  return { n, h: 1 / (n - 1), mode, rms: d.rms, hausdorff: d.hausdorff };
}

// least-squares slope of log y against log x: the order p in y ≈ C·x^p; undefined if fewer than 2
// usable points (values at or below `floor` are rounding noise, not a trend)
export function logLogSlope(xs: number[], ys: number[], floor = 1e-12): number | undefined {
  const pts = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => x > 0 && y > floor).map(([x, y]) => [Math.log(x), Math.log(y)]);
  if (pts.length < 2) return undefined;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  const sxy = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
  return sxy / sxx;
}

// ---------------------------------------------------------
// E2
// ---------------------------------------------------------

// the control point that matters most: the one nearest the middle of the net
export function middlePoint(net: ControlNet): number {
  return Math.floor(net.countV / 2) * net.countU + Math.floor(net.countU / 2);
}

// the solution with control point k moved by delta · diagonal (the diagonal the Shape distance divides by)
// away from the centre of the control net's bounding box (outwards on a round shape, up on a sheet)
export function movedPoint(net: ControlNet, k: number, delta: number, diagonal: number): ControlNet {
  const { centre } = targetBounds(net);
  const p = getPoint(net, k);
  let dir = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
  let len = Math.hypot(dir[0], dir[1], dir[2]);
  if (len < 1e-9) { dir = [0, 0, 1]; len = 1; }
  const step = delta * diagonal / len;
  const out = cloneNet(net);
  setPoint(out, k, [p[0] + step * dir[0], p[1] + step * dir[1], p[2] + step * dir[2]] as Point3);
  return out;
}

export interface MoveRow {
  delta: number;     // the move, / diagonal
  rms: number;       // Shape distance, / diagonal
  hausdorff: number;
}

export function moveSeries(target: ControlNet, deltas: number[], res: number, align: boolean): MoveRow[] {
  const k = middlePoint(target);
  const diagonal = shapeDistance(target, target, { res }).diagonal;
  return deltas.map((delta) => {
    const d = shapeDistance(target, movedPoint(target, k, delta, diagonal), { res, align });
    return { delta, rms: d.rms, hausdorff: d.hausdorff };
  });
}

export interface Smoothness {
  monotone: boolean;   // the distance never falls while δ grows (beyond rounding)
  ratio: number;       // mean of rms / δ: the distance per unit of move
  linearR2: number;    // how well rms = ratio · δ fits (1 = a straight line through 0)
  largestJump: number; // the largest step between neighbours, relative to the mean step (1 = even steps)
}

export function smoothness(rows: MoveRow[]): Smoothness {
  const moved = rows.filter((r) => r.delta > 0);
  let monotone = true;
  const steps: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const step = rows[i].rms - rows[i - 1].rms;
    if (step < -1e-9) monotone = false;
    steps.push(step);
  }
  // least squares through the origin: rms ≈ a · δ
  const a = moved.reduce((s, r) => s + r.delta * r.rms, 0) / moved.reduce((s, r) => s + r.delta * r.delta, 0);
  const mean = moved.reduce((s, r) => s + r.rms, 0) / moved.length;
  const ssRes = moved.reduce((s, r) => s + (r.rms - a * r.delta) ** 2, 0);
  const ssTot = moved.reduce((s, r) => s + (r.rms - mean) ** 2, 0);
  const meanStep = steps.reduce((s, x) => s + x, 0) / steps.length;
  return {
    monotone,
    ratio: a,
    linearR2: ssTot > 0 ? 1 - ssRes / ssTot : 1,
    largestJump: meanStep > 0 ? Math.max(...steps) / meanStep : 0,
  };
}

// the smallest δ of the series whose grade drops below 3★, 2★, 1★ for a Tolerance τ (factors 1, 3, 10)
export function starBoundaries(rows: MoveRow[], tolerance: number, factors = [1, 3, 10]): (number | undefined)[] {
  return factors.map((f) => rows.find((r) => r.rms > f * tolerance)?.delta);
}
