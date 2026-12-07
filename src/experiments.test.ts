import { describe, expect, it } from 'vitest';
import { getPoint } from './controlNet.ts';
import { logLogSlope, middlePoint, movedPoint, moveSeries, noiseFloor, smoothness, starBoundaries } from './experiments.ts';
import { allShapes } from './shapes.ts';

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
