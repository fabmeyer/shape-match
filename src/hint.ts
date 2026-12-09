import { getPoint, getWeight, WEIGHT_MAX, WEIGHT_MIN, type ControlNet } from './controlNet.ts';
import { POINT_LIMIT } from './pointDrag.ts';
import { sameLayout, type Tools } from './target.ts';
import { targetBounds } from './targetPreview.ts';
import { compareParameterNets } from './parameterComparison.ts';

export type Hint =
  | { kind: 'point'; index: number; axis: 0 | 1 | 2; direction: 'increase' | 'decrease' }
  | { kind: 'weight'; index: number; direction: 'increase' | 'decrease' };

export type HintResult = { kind: 'unavailable' } | { kind: 'none' } | Hint;

export function findHint(learner: ControlNet, target: ControlNet, tools: Tools): HintResult {
  if (!sameLayout(learner, target) || compareParameterNets(learner, target).kind === 'not comparable') {
    return { kind: 'unavailable' };
  }
  const scale = 2 * targetBounds(target).radius;
  let best: HintResult = { kind: 'none' };
  let largest = 1e-5;
  for (let k = 0; k < learner.countU * learner.countV; k++) {
    if (tools.movePoints) {
      const current = getPoint(learner, k), desired = getPoint(target, k);
      for (const axis of [0, 1, 2] as const) {
        const difference = desired[axis] - current[axis];
        const score = Math.abs(difference) / scale;
        const canMove = difference > 0 ? current[axis] < POINT_LIMIT - 1e-5 : current[axis] > -POINT_LIMIT + 1e-5;
        if (canMove && score > largest) {
          largest = score;
          best = { kind: 'point', index: k, axis, direction: difference > 0 ? 'increase' : 'decrease' };
        }
      }
    }
    if (tools.weights) {
      const current = getWeight(learner, k), desired = getWeight(target, k);
      const difference = Math.log(desired / current);
      const canMove = difference > 0 ? current < WEIGHT_MAX - 1e-5 : current > WEIGHT_MIN + 1e-5;
      if (canMove && Math.abs(difference) > largest) {
        largest = Math.abs(difference);
        best = { kind: 'weight', index: k, direction: difference > 0 ? 'increase' : 'decrease' };
      }
    }
  }
  return best;
}
