// The Explain button (GLOSSARY: Explanation, ADR 0004): the one change to a single control point's position
// or weight that lowers the Shape distance most, with the facts that say why it helps.
// The objective is the Paired distance after the Best fit, on a coarse grid. The fit is held fixed while
// candidates are compared, so moving a point is exact and closed-form: the surface is linear in each
// control point, S(u, v) = sum of R_k(u, v) P_k, and the error is a parabola in the move t:
//   E(t) = E0 + 2 t B + t^2 A,  A = sum of W R_k^2,  B = sum of W R_k (d . r),  best t = -B / A
// (W: the area of a sample, d: its gap to the Target after the fit, r: the axis turned by the fit).
// Weights are not linear, so each weight gets a short search on log w. The chosen change is then measured
// once more with a fresh fit, so the predicted RMS is that of the real change.
import { getPoint, getWeight, setPoint, setWeight, WEIGHT_MAX, WEIGHT_MIN, type ControlNet, type Point3 } from './controlNet.ts';
import { applyFit, bestFit, rotate } from './alignment.ts';
import { basisFuns, findSpan } from './nurbs.ts';
import { supportRegion, type Region } from './influence.ts';
import { POINT_LIMIT } from './pointDrag.ts';
import { samplePositions } from './samples.ts';
import { boundingDiagonal, sampleSurface } from './shapeDistance.ts';
import { cloneNet, sameLayout, type Tools } from './target.ts';
import { pointName } from './influence.ts';

export const EXPLAIN_RES = 24;
const MIN_GAIN = 0.01; // a change has to remove at least 1 % of the squared error to be worth explaining
const EDGE = 1e-5;     // keep a little room to the editing limits
const SAME_SHAPE = 1e-6; // below this RMS (a fraction of the diagonal) there is nothing left to explain

export type Amount = 'slightly' | 'moderately' | 'a lot';


interface ChangeBase {
  index: number;
  region: Region;
  amount: Amount;
  rmsBefore: number;  // Paired distance after the Best fit, as a fraction of the Target's diagonal
  rmsAfter: number;   // the same after this change, with a fresh fit
  errorShare: number; // the region's share of the remaining squared error, 0 ... 1
}

export type Explanation =
  | { kind: 'unavailable' }
  | { kind: 'none' }
  | (ChangeBase & { kind: 'point'; axis: 0 | 1 | 2; direction: 'increase' | 'decrease'; distance: number; sizeShare: number })
  | (ChangeBase & { kind: 'weight'; direction: 'increase' | 'decrease'; factor: number });

export type Change = Extract<Explanation, { index: number }>;

// the samples that one control point reaches, with its share N_i(u) N_j(v) of each (before the weights)
interface Reach { samples: number[]; basis: number[] }

export function findExplanation(learner: ControlNet, target: ControlNet, tools: Tools, res = EXPLAIN_RES): Explanation {
  if (!sameLayout(learner, target)) return { kind: 'unavailable' };
  if (!tools.movePoints && !tools.weights) return { kind: 'none' };

  const t = sampleSurface(target, res);
  const W = t.weights;
  const diagonal = boundingDiagonal(t);
  const us = samplePositions(learner.knotsU, learner.p, res);
  const vs = samplePositions(learner.knotsV, learner.q, res);
  const n = us.length * vs.length;
  const count = learner.countU * learner.countV;

  // per sample: the numerator (w x, w y, w z) and the denominator (sum of w) of the rational surface,
  // and which control points reach it
  const num = new Float64Array(n * 3), den = new Float64Array(n);
  const reach: Reach[] = Array.from({ length: count }, () => ({ samples: [], basis: [] }));
  const P = learner.points;
  for (let jv = 0; jv < vs.length; jv++) {
    const spanV = findSpan(learner.countV - 1, learner.q, vs[jv], learner.knotsV);
    const Nv = basisFuns(spanV, vs[jv], learner.q, learner.knotsV);
    for (let iu = 0; iu < us.length; iu++) {
      const spanU = findSpan(learner.countU - 1, learner.p, us[iu], learner.knotsU);
      const Nu = basisFuns(spanU, us[iu], learner.p, learner.knotsU);
      const s = jv * us.length + iu;
      for (let l = 0; l <= learner.q; l++) {
        for (let m = 0; m <= learner.p; m++) {
          const b = Nu[m] * Nv[l];
          if (b === 0) continue;
          const k = (spanV - learner.q + l) * learner.countU + spanU - learner.p + m;
          reach[k].samples.push(s);
          reach[k].basis.push(b);
          for (let c = 0; c < 3; c++) num[s * 3 + c] += b * P[k * 4 + c];
          den[s] += b * P[k * 4 + 3];
        }
      }
    }
  }

  const learnerPoints = new Float64Array(n * 3);
  for (let s = 0; s < n; s++) for (let c = 0; c < 3; c++) learnerPoints[s * 3 + c] = num[s * 3 + c] / den[s];
  const fit = bestFit(learnerPoints, t.points, W);

  // the gap of every sample to the Target, in the Target's frame
  const gap = new Float64Array(n * 3);
  let total = 0, area = 0;
  for (let s = 0; s < n; s++) {
    const p = applyFit(fit, [learnerPoints[s * 3], learnerPoints[s * 3 + 1], learnerPoints[s * 3 + 2]]);
    for (let c = 0; c < 3; c++) gap[s * 3 + c] = p[c] - t.points[s * 3 + c];
    total += W[s] * (gap[s * 3] ** 2 + gap[s * 3 + 1] ** 2 + gap[s * 3 + 2] ** 2);
    area += W[s];
  }
  const rmsBefore = Math.sqrt(total / area) / diagonal;
  if (!(rmsBefore > SAME_SHAPE)) return { kind: 'none' };

  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point3[]).map((a) => rotate(fit.rotation, a));
  type Candidate = { index: number; gain: number } & ({ kind: 'point'; axis: 0 | 1 | 2; move: number } | { kind: 'weight'; factor: number });
  let best: Candidate | undefined;
  const consider = (c: Candidate) => { if (c.gain > (best?.gain ?? 0)) best = c; };

  for (let k = 0; k < count; k++) {
    const { samples, basis } = reach[k];
    if (samples.length === 0) continue;
    const w = P[k * 4 + 3];

    if (tools.movePoints) {
      const current = getPoint(learner, k);
      for (const axis of [0, 1, 2] as const) {
        const r = axes[axis];
        let A = 0, B = 0;
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i], R = basis[i] * w / den[s];
          A += W[s] * R * R;
          B += W[s] * R * (gap[s * 3] * r[0] + gap[s * 3 + 1] * r[1] + gap[s * 3 + 2] * r[2]);
        }
        if (!(A > 0)) continue;
        const move = Math.min(POINT_LIMIT - EDGE - current[axis], Math.max(-POINT_LIMIT + EDGE - current[axis], -B / A));
        consider({ kind: 'point', index: k, axis, move, gain: -(2 * move * B + move * move * A) });
      }
    }

    if (tools.weights) {
      // the error of the reached samples if this weight is multiplied by f; the others stay as they are
      const Pk = getPoint(learner, k);
      let before = 0;
      for (const s of samples) before += W[s] * (gap[s * 3] ** 2 + gap[s * 3 + 1] ** 2 + gap[s * 3 + 2] ** 2);
      const errorWith = (f: number) => {
        let e = 0;
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i], extra = basis[i] * w * (f - 1), d = den[s] + extra;
          const p = applyFit(fit, [
            (num[s * 3] + extra * Pk[0]) / d, (num[s * 3 + 1] + extra * Pk[1]) / d, (num[s * 3 + 2] + extra * Pk[2]) / d,
          ]);
          e += W[s] * ((p[0] - t.points[s * 3]) ** 2 + (p[1] - t.points[s * 3 + 1]) ** 2 + (p[2] - t.points[s * 3 + 2]) ** 2);
        }
        return e;
      };
      const lo = Math.log((WEIGHT_MIN + EDGE) / w), hi = Math.log((WEIGHT_MAX - EDGE) / w);
      if (hi <= lo) continue;
      // a coarse scan, then golden-section search around the best step
      const steps = 16;
      let bestX = 0, bestE = before;
      for (let i = 0; i <= steps; i++) {
        const x = lo + (hi - lo) * i / steps, e = errorWith(Math.exp(x));
        if (e < bestE) { bestE = e; bestX = x; }
      }
      let a = Math.max(lo, bestX - (hi - lo) / steps), b = Math.min(hi, bestX + (hi - lo) / steps);
      const g = (Math.sqrt(5) - 1) / 2;
      for (let i = 0; i < 20; i++) {
        const x1 = b - g * (b - a), x2 = a + g * (b - a);
        if (errorWith(Math.exp(x1)) < errorWith(Math.exp(x2))) b = x2; else a = x1;
      }
      const x = Math.min(hi, Math.max(lo, (a + b) / 2)), e = errorWith(Math.exp(x)); // stays in 0.1 … 5 even from a typed weight outside it
      if (e < bestE) { bestE = e; bestX = x; }
      consider({ kind: 'weight', index: k, factor: Math.exp(bestX), gain: before - bestE });
    }
  }

  const chosen = best as Candidate | undefined;
  if (!chosen || chosen.gain < MIN_GAIN * total) return { kind: 'none' };

  // the region and its share of the error, and the real effect of the change with a fresh fit
  let inside = 0;
  for (const s of reach[chosen.index].samples) inside += W[s] * (gap[s * 3] ** 2 + gap[s * 3 + 1] ** 2 + gap[s * 3 + 2] ** 2);
  const changed = applyChange(learner, chosen);
  const base = {
    index: chosen.index,
    region: supportRegion(learner, chosen.index),
    rmsBefore,
    rmsAfter: Math.min(rmsBefore, pairedAlignedRms(target, changed, res)),
    errorShare: inside / total,
  };
  if (chosen.kind === 'point') {
    const sizeShare = Math.abs(chosen.move) / diagonal;
    return {
      ...base, kind: 'point', axis: chosen.axis, direction: chosen.move > 0 ? 'increase' : 'decrease',
      distance: Math.abs(chosen.move), sizeShare,
      amount: sizeShare < 0.03 ? 'slightly' : sizeShare < 0.1 ? 'moderately' : 'a lot',
    };
  }
  const log = Math.abs(Math.log(chosen.factor));
  return {
    ...base, kind: 'weight', direction: chosen.factor > 1 ? 'increase' : 'decrease', factor: chosen.factor,
    amount: log < 0.2 ? 'slightly' : log < 0.7 ? 'moderately' : 'a lot',
  };
}

function applyChange(net: ControlNet, c: { index: number } & ({ kind: 'point'; axis: 0 | 1 | 2; move: number } | { kind: 'weight'; factor: number })): ControlNet {
  const out = cloneNet(net);
  if (c.kind === 'point') {
    const p = getPoint(out, c.index);
    p[c.axis] += c.move;
    setPoint(out, c.index, p);
  } else {
    setWeight(out, c.index, getWeight(out, c.index) * c.factor);
  }
  return out;
}

// the objective itself: the Paired distance after the Best fit (shapeDistance.ts pairedDistance, without its extras)
export function pairedAlignedRms(target: ControlNet, learner: ControlNet, res = EXPLAIN_RES): number {
  const t = sampleSurface(target, res), l = sampleSurface(learner, res);
  const fit = bestFit(l.points, t.points, t.weights);
  let sum = 0, area = 0;
  for (let s = 0; s < t.weights.length; s++) {
    const p = applyFit(fit, [l.points[s * 3], l.points[s * 3 + 1], l.points[s * 3 + 2]]);
    sum += t.weights[s] * ((p[0] - t.points[s * 3]) ** 2 + (p[1] - t.points[s * 3 + 1]) ** 2 + (p[2] - t.points[s * 3 + 2]) ** 2);
    area += t.weights[s];
  }
  return Math.sqrt(sum / area) / boundingDiagonal(t);
}

const AXIS = [['x', 'red'], ['y', 'green'], ['z', 'blue']] as const;
const percent = (x: number) => `${Math.round(x)} %`;
const range = (a: number, b: number) => `${a.toFixed(2)}–${b.toFixed(2)}`;


// the explanation in words; the size is only a word, so it never gives away the Target's value.
// match: the live Match and the predicted one on the same meter (undefined while the Level is calibrating)
export function explanationText(net: ControlNet, e: Change, match?: { now: number; after: number }): { action: string; why: string } {
  const name = pointName(net, e.index);
  const r = e.region;
  const peak = `most strongly near (u ${r.peakU.toFixed(2)}, v ${r.peakV.toFixed(2)})`;
  const whole = r.u0 <= 0 && r.u1 >= 1 && r.v0 <= 0 && r.v1 >= 1;
  const where = whole
    ? `Its basis function is not 0 anywhere on this surface, so it shapes all of it, ${peak} (hatched).`
    : `It only shapes the hatched region (u ${range(r.u0, r.u1)}, v ${range(r.v0, r.v1)}), where its basis function is not 0, ${peak}.`;
  const find = `${name} is the yellow-ringed dot in Explore → Parameter space (column ${e.index % net.countU + 1} in u, `
    + `row ${Math.floor(e.index / net.countU) + 1} in v), and has a yellow ring on the surface too.`;
  const share = `That region holds ${percent(100 * e.errorShare)} of the remaining error.`;
  const gain = match
    ? `This change alone should raise the Match from ${percent(match.now)} to about ${percent(match.after)}.`
    : `This change alone should lower the distance by about ${percent(100 * (1 - e.rmsAfter / e.rmsBefore))}.`;
  if (e.kind === 'point') {
    const [axis, colour] = AXIS[e.axis];
    const sign = e.direction === 'increase' ? '+' : '−';
    return {
      action: `Move ${name} along ${sign}${axis} (the ${colour} arrow), ${e.amount}.`,
      why: `${find} ${where} ${share} Among all single moves, this one removes the most of it. ${gain}`,
    };
  }
  const pull = e.direction === 'increase'
    ? `A larger weight pulls the region towards ${name}.`
    : `A smaller weight lets the region relax away from ${name}, towards its neighbours.`;
  return {
    action: `${e.direction === 'increase' ? 'Increase' : 'Decrease'} the weight of ${name} ${e.amount}.`,
    why: `${find} ${where} ${pull} ${share} ${gain}`,
  };
}
