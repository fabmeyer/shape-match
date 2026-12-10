import { describe, expect, it } from 'vitest';
import { getPoint, getWeight, setWeight } from './controlNet.ts';
import {
  e3Rows, kendall, knotVariants, logLogSlope, middlePoint, movedPoint, moveSeries, noiseFloor, parameterDistance,
  ranks, scaledWeights, smoothness, spearman, starBoundaries, wrongSurfaces,
} from './experiments.ts';
import { allShapes } from './shapes.ts';
import { allTasks, cloneNet } from './target.ts';

const ball = allShapes().find((s) => s.id === 'ball')!.net;

describe('logLogSlope', () => {
  it('finds the order of a power law', () => {
    const xs = [0.1, 0.05, 0.025, 0.0125];
    expect(logLogSlope(xs, xs.map((x) => 3 * x * x))).toBeCloseTo(2, 10);
    expect(logLogSlope(xs, xs.map((x) => 0.5 * x))).toBeCloseTo(1, 10);
  });

  it('ignores values at the rounding floor and needs two points', () => {
    expect(logLogSlope([0.1, 0.05, 0.01], [0.01, 0.0025, 0])).toBeCloseTo(2, 10);
    expect(logLogSlope([0.1], [0.01])).toBeUndefined();
  });
});

describe('E1 on a small grid', () => {
  it('the Noise floor of point to triangle lies below point to point and falls faster', () => {
    const coarse = [noiseFloor(ball, 8, 'point'), noiseFloor(ball, 8, 'triangle')];
    const fine = [noiseFloor(ball, 16, 'point'), noiseFloor(ball, 16, 'triangle')];
    expect(coarse[1].rms).toBeLessThan(coarse[0].rms);
    expect(fine[1].rms).toBeLessThan(fine[0].rms);
    expect(coarse[1].rms / fine[1].rms).toBeGreaterThan(coarse[0].rms / fine[0].rms);
  });
});

describe('E2 helpers', () => {
  it('moves only the middle control point, by δ · diagonal', () => {
    const k = middlePoint(ball);
    const moved = movedPoint(ball, k, 0.1, 2);
    const a = getPoint(ball, k), b = getPoint(moved, k);
    expect(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])).toBeCloseTo(0.2, 6);
    expect(getPoint(moved, k + 1)).toEqual(getPoint(ball, k + 1));
  });

  it('a series starts at 0 and grows: monotone, about linear', () => {
    const rows = moveSeries(ball, [0, 0.01, 0.02, 0.03], 12, false);
    expect(rows[0].rms).toBeLessThan(1e-9);
    const s = smoothness(rows);
    expect(s.monotone).toBe(true);
    expect(s.linearR2).toBeGreaterThan(0.95);
  });

  it('finds where a series crosses the Star boundaries', () => {
    const rows = [0, 1, 2, 3, 4, 5].map((d) => ({ delta: d, rms: d, hausdorff: d }));
    expect(starBoundaries(rows, 0.4)).toEqual([1, 2, 5]);
    expect(starBoundaries(rows, 1)).toEqual([2, 4, undefined]);
  });
});

describe('E3: the same shape in another form', () => {
  it('weights × c: the Shape distance stays at 0, the Parameter comparison differs', () => {
    const [row] = e3Rows(ball, [{ label: 'w × 2', net: scaledWeights(ball, 2) }], 16);
    expect(row.rms).toBeLessThan(1e-6);
    expect(row.parameter).not.toBe('not comparable');
    expect(Number(row.parameter)).toBeGreaterThan(0);
  });

  it('knot insertion: more control points, the same surface, and no Parameter comparison', () => {
    const variants = knotVariants(ball);
    expect(variants).toHaveLength(4);
    for (const v of variants) expect(v.net.countU * v.net.countV).toBeGreaterThan(ball.countU * ball.countV);
    for (const row of e3Rows(ball, variants, 16)) {
      expect(row.rms).toBeLessThan(1e-5);
      expect(row.parameter).toBe('not comparable');
    }
  });
});

describe('E4: ranking', () => {
  it('ranks ties by their mean rank', () => {
    expect(ranks([3, 1, 3, 2])).toEqual([3.5, 1, 3.5, 2]);
  });

  it('Spearman and Kendall: 1 for the same order, -1 for the reverse', () => {
    const xs = [0.1, 0.4, 0.2, 0.9, 0.5];
    expect(spearman(xs, xs.map((x) => x ** 3))).toBeCloseTo(1, 12);
    expect(kendall(xs, xs.map((x) => Math.exp(x)))).toBeCloseTo(1, 12);
    expect(spearman(xs, xs.map((x) => -x))).toBeCloseTo(-1, 12);
    expect(kendall(xs, xs.map((x) => -x))).toBeCloseTo(-1, 12);
  });

  it('the parameter distance: 0 for the Target, ln 2 for all weights doubled', () => {
    expect(parameterDistance(ball, ball, 1)).toBe(0);
    const doubled = cloneNet(ball);
    for (let k = 0; k < ball.countU * ball.countV; k++) setWeight(doubled, k, 2 * getWeight(ball, k));
    expect(parameterDistance(ball, doubled, 1)).toBeCloseTo(Math.LN2, 6);
  });

  it('the wrong surfaces are reproducible, keep the Layout and differ from the Target', () => {
    const task = allTasks().find((t) => t.id === 'leaf')!;
    const a = wrongSurfaces(task, 6, 42, 2), b = wrongSurfaces(task, 6, 42, 2);
    expect(a.map((s) => s.kind)).toEqual(['local', 'weights', 'whole', 'local', 'weights', 'whole']);
    a.forEach((s, i) => {
      expect([...s.net.points]).toEqual([...b[i].net.points]);
      expect(s.net.countU).toBe(task.target.countU);
      expect(parameterDistance(task.target, s.net, 2)).toBeGreaterThan(0);
    });
  });
});
