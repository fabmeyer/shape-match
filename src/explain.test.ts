import { describe, expect, it } from 'vitest';
import { getPoint, getWeight, setPoint, setWeight } from './controlNet.ts';
import { cloneNet, allTasks, level1, weightsLevel } from './target.ts';
import { explanationText, findExplanation, pairedAlignedRms } from './explain.ts';
import { supportRegion } from './influence.ts';

describe('Explanations', () => {
  it('picks the single point move that lowers the distance most, and the move really helps', () => {
    const task = level1();
    const e = findExplanation(task.start, task.target, task.tools);
    if (e.kind !== 'point') throw new Error(`expected a point, got ${e.kind}`);
    expect(e.rmsAfter).toBeLessThan(e.rmsBefore);
    expect(e.rmsBefore).toBeCloseTo(pairedAlignedRms(task.target, task.start), 10);

    const moved = cloneNet(task.start);
    const p = getPoint(moved, e.index);
    p[e.axis] += (e.direction === 'increase' ? 1 : -1) * e.distance;
    setPoint(moved, e.index, p);
    expect(pairedAlignedRms(task.target, moved)).toBeCloseTo(e.rmsAfter, 10);
  });

  it('recommends weights when only weights can change, and nothing when no tool is allowed', () => {
    const task = weightsLevel();
    const e = findExplanation(task.start, task.target, task.tools);
    expect(e.kind).toBe('weight');
    if (e.kind === 'weight') {
      expect(e.rmsAfter).toBeLessThan(e.rmsBefore);
      expect(e.direction).toBe(e.factor > 1 ? 'increase' : 'decrease');
    }
    expect(findExplanation(task.start, task.target, { movePoints: false, weights: false, knotInsertion: false })).toEqual({ kind: 'none' });
  });

  it('stays inside the editing limits', () => {
    const task = level1();
    const learner = cloneNet(task.target);
    for (let k = 0; k < learner.countU * learner.countV; k++) setWeight(learner, k, 5);
    const e = findExplanation(learner, task.target, { movePoints: false, weights: true, knotInsertion: false });
    if (e.kind === 'weight') expect(getWeight(learner, e.index) * e.factor).toBeLessThanOrEqual(5);
  });

  it('suggests a weight inside the sliders when a typed weight is beyond them', () => {
    const task = weightsLevel();
    const learner = cloneNet(task.start);
    for (let k = 0; k < learner.countU * learner.countV; k++) setWeight(learner, k, k % 2 ? 12 : 1);
    const e = findExplanation(learner, task.target, task.tools);
    expect(e.kind).toBe('weight');
    if (e.kind === 'weight') {
      const w = getWeight(learner, e.index) * e.factor;
      expect(w).toBeGreaterThanOrEqual(0.1);
      expect(w).toBeLessThanOrEqual(5);
      expect(e.rmsAfter).toBeLessThan(e.rmsBefore);
    }
  });

  it('finds where a control point pulls hardest inside its region', () => {
    const net = level1().start;
    const corner = supportRegion(net, 0);
    expect([corner.u0, corner.v0, corner.peakU, corner.peakV]).toEqual([0, 0, 0, 0]);
    const k = 2 * net.countU + 2;
    const r = supportRegion(net, k);
    expect(r.peakU).toBeGreaterThan(r.u0);
    expect(r.peakU).toBeLessThan(r.u1);
    const before = r.peakU;
    setWeight(net, k + 1, 5); // a heavy neighbour on the right pushes the peak to the left
    expect(supportRegion(net, k).peakU).toBeLessThanOrEqual(before);
  });

  it('reports a matching surface and a different Layout instead of guessing', () => {
    const task = level1();
    expect(findExplanation(task.target, task.target, task.tools)).toEqual({ kind: 'none' });
    const different = cloneNet(task.start);
    different.knotsU[4] += 0.01;
    expect(findExplanation(different, task.target, task.tools)).toEqual({ kind: 'unavailable' });
  });

  it('explains in words without giving away Target values', () => {
    const task = level1();
    const e = findExplanation(task.start, task.target, task.tools);
    if (e.kind !== 'point') throw new Error('expected a point');
    const text = explanationText(task.start, e, { now: 20, after: 47 });
    expect(text.action).toMatch(/^Move P\(\d+, \d+\) along [+−][xyz] \(the (red|green|blue) arrow\), (slightly|moderately|a lot)\.$/);
    expect(text.why).toMatch(/hatched/);
    expect(text.why).toMatch(/is the yellow-ringed dot in Explore → Parameter space \(column \d+ in u, row \d+ in v\)/);
    expect(text.why).toMatch(/most strongly near \(u \d\.\d\d, v \d\.\d\d\)/);
    expect(text.why).toContain('from 20 % to about 47 %');
    const target = getPoint(task.target, e.index)[e.axis];
    expect(text.action + text.why).not.toContain(target.toFixed(2));
  });

  it('is fast enough to refresh after every edit, even on the largest Level', () => {
    for (const task of allTasks()) {
      const begin = performance.now();
      findExplanation(task.start, task.target, task.tools);
      // alone it takes well under 50 ms; the bound is loose because the suite runs files in parallel
      expect(performance.now() - begin, task.id).toBeLessThan(1000);
    }
  });
});
