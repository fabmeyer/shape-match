// Experiments E1–E4 (plan §3.3): how reliable the Shape distance is, on the CPU reference (shapeDistance.ts)
//   E1: the Noise floor (the Target against itself on a grid shifted by half a cell) against the sample
//       spacing h = 1 / (n - 1), nearest sample (point to point) vs nearest triangle (point to triangle).
//       Expected: falls about like h for point to point and like h² for point to triangle.
//   E2: one control point of the solution moved by a known δ. Expected: the distance grows steadily and
//       smoothly with δ, so a small change of the surface gives a small change of the grade.
//   E3: the same shape in another form (knot insertion, all weights × c). Expected: the Shape distance stays
//       at 0 while the Parameter comparison differs or cannot compare.
//   E4: wrong surfaces with the Target's Layout. Expected: the Shape distance and a normalised parameter
//       distance rank them alike (Spearman's ρ, Kendall's τ).
// pure functions; scripts/experiments.ts runs them and writes the tables and plots
import { getPoint, getWeight, setPoint, setWeight, type ControlNet, type Point3 } from './controlNet.ts';
import { insertKnot, type Direction } from './knotInsertion.ts';
import { compareParameterNets } from './parameterComparison.ts';
import { randomStart } from './attempt.ts';
import { shapeDistance } from './shapeDistance.ts';
import { cloneNet, type Task } from './target.ts';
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

// ---------------------------------------------------------
// E3: the same shape in another form
// ---------------------------------------------------------
// Knot insertion adds control points without changing the surface; multiplying every weight by the same c
// changes every weight without changing the surface (c cancels in the rational formula). The Shape distance
// should stay at 0 (far below τ); the Parameter comparison cannot compare the first (another Layout) and
// reports a difference for the second.

export interface E3Variant {
  label: string;
  net: ControlNet;
}

// a parameter value inside the knot span with the most room, so repeated inserts land on new values
function freeKnotValue(knots: number[]): number {
  const distinct = [...new Set(knots)];
  let best = 0.5, width = -1;
  for (let i = 0; i + 1 < distinct.length; i++) {
    const w = distinct[i + 1] - distinct[i];
    if (w > width) { width = w; best = distinct[i] + w * 0.37; } // off-centre: not a "nice" value
  }
  return best;
}

// 1, 2 and 3 new knots (u, v, u), and one knot inserted up to the degree (full multiplicity)
export function knotVariants(net: ControlNet): E3Variant[] {
  const out: E3Variant[] = [];
  let current = net;
  const order: Direction[] = ['u', 'v', 'u'];
  order.forEach((direction, i) => {
    const knots = direction === 'u' ? current.knotsU : current.knotsV;
    current = insertKnot(current, direction, freeKnotValue(knots));
    out.push({ label: `${i + 1} knot${i ? 's' : ''} inserted`, net: current });
  });
  // full multiplicity in the direction of higher degree (a degree-1 direction would only get one knot)
  const direction: Direction = net.p >= net.q ? 'u' : 'v';
  const degree = direction === 'u' ? net.p : net.q;
  const t = freeKnotValue(direction === 'u' ? net.knotsU : net.knotsV);
  let full = net;
  for (let k = 0; k < degree; k++) full = insertKnot(full, direction, t);
  out.push({ label: `knot ${t.toFixed(3)} in ${direction}, ${degree} times`, net: full });
  return out;
}

// every weight multiplied by c: the same surface
export function scaledWeights(net: ControlNet, c: number): ControlNet {
  const out = cloneNet(net);
  for (let i = 0; i < out.points.length; i++) out.points[i] *= c; // (w·x, w·y, w·z, w) all times c
  return out;
}

export interface E3Row {
  variant: string;
  rms: number;            // Shape distance (Best fit + nearest triangle), / diagonal
  hausdorff: number;
  parameter: string;      // what the Parameter comparison says: "not comparable" or its distance
}

export function e3Rows(target: ControlNet, variants: E3Variant[], res: number): E3Row[] {
  return variants.map(({ label, net }) => {
    const d = shapeDistance(target, net, { res, align: true });
    const p = compareParameterNets(target, net);
    return {
      variant: label, rms: d.rms, hausdorff: d.hausdorff,
      parameter: p.kind === 'comparable' ? p.distance.toPrecision(3) : 'not comparable',
    };
  });
}

// ---------------------------------------------------------
// E4: do the Shape distance and the Parameter comparison rank wrong surfaces the same way?
// ---------------------------------------------------------
// Only where both are defined: the same Layout. The parameter distance is normalised so that points and
// weights count on comparable scales: each control point's move divided by the Target's diagonal, each
// weight as |ln(w / w_target)| (a factor 2 counts the same up or down); the RMS over all control points.

export function parameterDistance(target: ControlNet, net: ControlNet, diagonal: number): number {
  const count = target.countU * target.countV;
  let sum = 0;
  for (let k = 0; k < count; k++) {
    const a = getPoint(target, k), b = getPoint(net, k);
    sum += ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / diagonal ** 2;
    sum += Math.log(getWeight(net, k) / getWeight(target, k)) ** 2;
  }
  return Math.sqrt(sum / count);
}

// a seeded random number generator (mulberry32): the same surfaces on every run
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = state;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

export type MistakeKind = 'local' | 'weights' | 'whole';

export interface WrongSurface {
  kind: MistakeKind;
  net: ControlNet;
}

// count wrong surfaces of the Target, in three kinds (about a third each):
//   local:   1–3 random control points moved in a random direction by up to 5 % of the diagonal
//   weights: 1–4 random weights multiplied by a factor between 1/2 and 2
//   whole:   the game's kind of start (attempt.ts randomStart): the designed start's deviation scaled
//            per axis by 0.1–1.2, plus a scaling about the centre by 0.9–1.1 per axis
export function wrongSurfaces(task: Task, count: number, seed: number, diagonal: number): WrongSurface[] {
  const random = seededRandom(seed);
  const between = (a: number, b: number) => a + (b - a) * random();
  const pick = (n: number) => Math.floor(random() * n);
  const points = task.target.countU * task.target.countV;
  const out: WrongSurface[] = [];
  for (let i = 0; i < count; i++) {
    const kind: MistakeKind = (['local', 'weights', 'whole'] as const)[i % 3];
    let net: ControlNet;
    if (kind === 'local') {
      net = cloneNet(task.target);
      for (let m = 1 + pick(3); m > 0; m--) {
        const k = pick(points);
        const dir = [between(-1, 1), between(-1, 1), between(-1, 1)];
        const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        const step = between(0.002, 0.05) * diagonal / len;
        const p = getPoint(net, k);
        setPoint(net, k, [p[0] + step * dir[0], p[1] + step * dir[1], p[2] + step * dir[2]] as Point3);
      }
    } else if (kind === 'weights') {
      net = cloneNet(task.target);
      for (let m = 1 + pick(4); m > 0; m--) {
        const k = pick(points);
        setWeight(net, k, getWeight(net, k) * Math.exp(between(-Math.LN2, Math.LN2)));
      }
    } else {
      const axes = () => [between(0.1, 1.2), between(0.1, 1.2), between(0.1, 1.2)] as [number, number, number];
      const scales = () => [between(0.9, 1.1), between(0.9, 1.1), between(0.9, 1.1)] as [number, number, number];
      net = randomStart(task, axes(), scales());
    }
    out.push({ kind, net });
  }
  return out;
}

export interface E4Row {
  kind: MistakeKind;
  parameter: number; // normalised parameter distance
  rms: number;       // Shape distance, not lined up, / diagonal
  rmsAligned: number; // Shape distance, lined up (the app's grader), / diagonal
}

export function e4Rows(task: Task, count: number, seed: number, res: number): E4Row[] {
  const diagonal = shapeDistance(task.target, task.target, { res }).diagonal;
  return wrongSurfaces(task, count, seed, diagonal).map(({ kind, net }) => ({
    kind,
    parameter: parameterDistance(task.target, net, diagonal),
    rms: shapeDistance(task.target, net, { res }).rms,
    rmsAligned: shapeDistance(task.target, net, { res, align: true }).rms,
  }));
}

// ranks 1 … n, ties get the mean of their ranks
export function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

// Spearman's rank correlation: the Pearson correlation of the ranks (1 = the same order)
export function spearman(xs: number[], ys: number[]): number {
  const rx = ranks(xs), ry = ranks(ys);
  const n = xs.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

// Kendall's τ-b: (concordant − discordant pairs), corrected for ties (1 = every pair in the same order)
export function kendall(xs: number[], ys: number[]): number {
  let concordant = 0, discordant = 0, tiesX = 0, tiesY = 0;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = Math.sign(xs[i] - xs[j]), dy = Math.sign(ys[i] - ys[j]);
      if (dx === 0 && dy === 0) continue;
      if (dx === 0) tiesX++;
      else if (dy === 0) tiesY++;
      else if (dx === dy) concordant++;
      else discordant++;
    }
  }
  const denom = Math.sqrt((concordant + discordant + tiesX) * (concordant + discordant + tiesY));
  return denom > 0 ? (concordant - discordant) / denom : 0;
}
