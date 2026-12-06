import { describe, expect, it } from 'vitest';
import { getPoint, setPoint, setWeight } from './controlNet.ts';
import { cloneNet, level1, weightsLevel } from './target.ts';
import { findHint } from './hint.ts';

describe('Hints', () => {
  it('identifies an editable point and direction', () => {
    const task = level1();
    expect(findHint(task.start, task.target, task.tools)).toEqual({
      kind: 'point', index: 20, axis: 2, direction: 'increase',
    });
  });

  it('recommends weights when movement is disabled and never suggests forbidden edits', () => {
    const task = weightsLevel();
    const hint = findHint(task.start, task.target, task.tools);
    expect(hint.kind).toBe('weight');
    if (hint.kind === 'weight') expect(hint.direction).toBe('decrease');
    expect(findHint(task.start, task.target, { ...task.tools, weights: false })).toEqual({ kind: 'none' });
  });

  it('does not suggest a point or weight that is already at its editing limit', () => {
    const task = level1();
    const learner = cloneNet(task.target), target = cloneNet(task.target);
    const p = getPoint(learner, 0);
    setPoint(learner, 0, [3, p[1], p[2]]);
    setPoint(target, 0, [4, p[1], p[2]]);
    setWeight(learner, 1, 5);
    setWeight(target, 1, 6);
    expect(findHint(learner, target, task.tools)).toEqual({ kind: 'none' });
  });

  it('reports an incompatible Layout instead of guessing', () => {
    const task = level1();
    const different = cloneNet(task.start);
    different.knotsU[4] += 0.01;
    expect(findHint(different, task.target, task.tools)).toEqual({ kind: 'unavailable' });
    expect(findHint(task.target, task.target, task.tools)).toEqual({ kind: 'none' });
  });
});
