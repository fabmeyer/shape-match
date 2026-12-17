// "Predict, then try" (Explore): small questions about the theory, answered on the learner's own surface.
// They give no Stars and are not part of a Hand-in. Each one is either a prediction (choose an answer) or
// an action (select a point, or move the pink dot S(u, v)), and is checked against the real surface.
import { getPoint, getWeight, setWeight, type ControlNet } from './controlNet.ts';
import { contributions, pointName, shareAt, supportRegion } from './influence.ts';
import { evaluate } from './nurbs.ts';
import { cloneNet } from './target.ts';

export type QuestionKind = 'strongest' | 'peak' | 'outside' | 'sum' | 'weight';
export const QUESTION_ORDER: QuestionKind[] = ['strongest', 'sum', 'peak', 'outside', 'weight'];

export interface Question {
  kind: QuestionKind;
  prompt: string;
  point?: number;     // the control point the question is about
  choices?: string[]; // a prediction; without choices the learner acts and then checks
  answer?: number;
}

export interface QuestionState { net: ControlNet; u: number; v: number; selected: number[] }
export interface QuestionResult { correct: boolean; feedback: string }

const pct = (x: number) => `${Math.round(100 * x)} %`;
const PEAK_SHARE = 0.9; // close enough to the peak: 90 % of the largest share

const isWhole = (net: ControlNet, k: number) => {
  const r = supportRegion(net, k);
  return r.u0 <= 0 && r.u1 >= 1 && r.v0 <= 0 && r.v1 >= 1;
};

// the kinds that make sense on this surface (no 'outside' if every point reaches everywhere, no 'weight' without weights)
export function availableKinds(net: ControlNet, weights: boolean): QuestionKind[] {
  const count = net.countU * net.countV;
  return QUESTION_ORDER.filter((kind) => {
    if (kind === 'outside') return Array.from({ length: count }, (_, k) => k).some((k) => !isWhole(net, k));
    if (kind === 'weight') return weights;
    return true;
  });
}

export function makeQuestion(kind: QuestionKind, state: QuestionState, random: () => number = Math.random): Question {
  const { net } = state;
  const count = net.countU * net.countV;
  const pick = (ks: number[]) => ks[Math.min(ks.length - 1, Math.floor(random() * ks.length))];
  switch (kind) {
    case 'strongest':
      return { kind, prompt: 'Which control point pulls hardest on the pink dot S(u, v)? Select it in the 3D view, then check.' };
    case 'sum':
      return {
        kind, prompt: 'Predict: the shares R of all control points in S(u, v) add up to …',
        choices: ['exactly 1, everywhere', 'the number of control points', 'it depends on the weights'], answer: 0,
      };
    case 'peak': {
      const k = pick(Array.from({ length: count }, (_, i) => i));
      return { kind, point: k, prompt: `Drag the pink dot (Parameter space) to where ${pointName(net, k)} pulls hardest on the surface, then check.` };
    }
    case 'outside': {
      const k = pick(Array.from({ length: count }, (_, i) => i).filter((i) => !isWhole(net, i)));
      return { kind, point: k, prompt: `Drag the pink dot to a place that ${pointName(net, k)} does not influence at all, then check.` };
    }
    case 'weight': {
      const k = contributions(net, state.u, state.v)[0].index;
      return {
        kind, point: k,
        prompt: `Predict: if the weight of ${pointName(net, k)} grows, the pink dot S(u, v) moves …`,
        choices: [`towards ${pointName(net, k)}`, `away from ${pointName(net, k)}`, 'not at all'], answer: 0,
      };
    }
  }
}

export function checkQuestion(c: Question, state: QuestionState, choice?: number): QuestionResult {
  const { net, u, v, selected } = state;
  const at = `(u ${u.toFixed(2)}, v ${v.toFixed(2)})`;
  switch (c.kind) {
    case 'strongest': {
      const all = contributions(net, u, v);
      const best = all[0];
      if (selected.length !== 1) return { correct: false, feedback: 'Select exactly one control point first.' };
      const mine = all.find((x) => x.index === selected[0]);
      const correct = mine !== undefined && mine.share >= best.share - 1e-9;
      return {
        correct,
        feedback: correct
          ? `Yes: ${pointName(net, best.index)} has the largest share, R = ${pct(best.share)} at ${at}. Its basis functions N(u) N(v), times its weight, are largest here.`
          : `Not quite: ${pointName(net, selected[0])} has R = ${pct(mine?.share ?? 0)}${mine ? '' : ' (it does not reach this point)'}, but ${pointName(net, best.index)} has R = ${pct(best.share)}. Only the cyan-ringed points count; the nearest one in parameter space, or a heavy one, usually wins.`,
      };
    }
    case 'sum': {
      const sum = contributions(net, u, v).reduce((s, x) => s + x.share, 0);
      return {
        correct: choice === c.answer,
        feedback: `${choice === c.answer ? 'Yes' : 'No'}: partition of unity. At ${at} the shares add up to ${sum.toFixed(3)}, whatever the weights, because R divides by the sum of all N N w. So S(u, v) is a weighted average and stays inside the convex hull of its control points.`,
      };
    }
    case 'peak': {
      const k = c.point!;
      const r = supportRegion(net, k);
      const here = shareAt(net, k, u, v), top = shareAt(net, k, r.peakU, r.peakV);
      const correct = here >= PEAK_SHARE * top;
      return {
        correct,
        feedback: `${correct ? 'Yes' : 'Not yet'}: here R = ${pct(here)}; its largest share is ${pct(top)}, near (u ${r.peakU.toFixed(2)}, v ${r.peakV.toFixed(2)}). `
          + 'Select the point to see its region in cyan: the colour is strongest where it pulls hardest.',
      };
    }
    case 'outside': {
      const k = c.point!;
      const r = supportRegion(net, k);
      const correct = shareAt(net, k, u, v) === 0;
      return {
        correct,
        feedback: `${correct ? 'Yes' : 'Not yet'}: ${pointName(net, k)} only reaches u ${r.u0.toFixed(2)}–${r.u1.toFixed(2)}, v ${r.v0.toFixed(2)}–${r.v1.toFixed(2)}, where its basis functions are not 0 (local support). Moving it never changes the surface outside.`,
      };
    }
    case 'weight': {
      const k = c.point!;
      const heavier = cloneNet(net);
      setWeight(heavier, k, 2 * getWeight(net, k)); // only a comparison, never applied: a typed weight may be above 5
      const P = getPoint(net, k);
      const dist = (n: ControlNet) => Math.hypot(...evaluate(n, u, v).point.map((x, a) => x - P[a]));
      const before = dist(net), after = dist(heavier);
      // where S(u, v) already is the point (its share is 1, as at a corner), nothing moves
      const answer = after < before - 1e-9 ? 0 : 2;
      const why = answer === 0
        ? `doubling it brings the distance from S(u, v) to ${pointName(net, k)} down from ${before.toFixed(3)} to ${after.toFixed(3)}. A larger weight gives the point a larger share R, so the weighted average moves towards it.`
        : `here ${pointName(net, k)} has the whole share (R = 100 %), so S(u, v) already lies on it and no weight can move it.`;
      return {
        correct: choice === answer,
        feedback: `${choice === answer ? 'Yes' : 'No'}: ${why} Try it: select the point and change its weight in the Shape tab.`,
      };
    }
  }
}
