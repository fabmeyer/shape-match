import { describe, expect, it } from 'vitest';
import { flatControlNet, getWeight, WEIGHT_MAX, WEIGHT_MIN } from './controlNet.ts';
import { pickSurface, solvePositions, solveWeights, surfacePoint, type UV } from './surfacePoints.ts';

const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('pickSurface', () => {
  it('finds (u, v) where a ray hits the surface', () => {
    const net = flatControlNet(); // the plane z = 0, x and y from -1 to 1
    const uv = pickSurface(net, [0.5, -0.2, 5], [0, 0, -1])!;
    expect(distance(surfacePoint(net, uv), [0.5, -0.2, 0])).toBeLessThan(1e-3);
  });

  it('returns null when the ray misses', () => {
    expect(pickSurface(flatControlNet(), [3, 3, 5], [0, 0, -1])).toBeNull();
  });
});

describe('solvePositions', () => {
  it('moves a dragged Surface point exactly, control points in proportion to their share', () => {
    const net = flatControlNet();
    const start = net.points.slice();
    const uv: UV = { u: 0.4, v: 0.6 };
    const before = surfacePoint(net, uv);
    const result = solvePositions(net, start, [{ uv, delta: [0, 0, 0.5] }]);
    expect(distance(surfacePoint(net, uv), [before[0], before[1], before[2] + 0.5])).toBeLessThan(1e-4);
    expect(result.reached).toBeCloseTo(1, 3);
    expect(result.moved.size).toBe(16); // bicubic: 4 × 4 points reach S(u, v)
  });

  it('keeps fixed Surface points in place', () => {
    const net = flatControlNet(8, 8);
    const start = net.points.slice();
    const dragged: UV = { u: 0.3, v: 0.5 };
    const fixed: UV = { u: 0.6, v: 0.5 }; // shares control points with the dragged one
    const fixedBefore = surfacePoint(net, fixed);
    const result = solvePositions(net, start, [{ uv: dragged, delta: [0, 0, 0.5] }, { uv: fixed, delta: [0, 0, 0] }]);
    expect(distance(surfacePoint(net, fixed), fixedBefore)).toBeLessThan(1e-4);
    expect(result.drift).toBeLessThan(1e-4);
    expect(result.reached).toBeGreaterThan(0.99);
  });

  it('reports a conflict when a fixed point sits on the dragged one', () => {
    const net = flatControlNet();
    const uv: UV = { u: 0.5, v: 0.5 };
    const result = solvePositions(net, net.points.slice(), [{ uv, delta: [0, 0, 1] }, { uv, delta: [0, 0, 0] }]);
    expect(result.reached).toBeCloseTo(0.5, 2); // both wishes can't be met: half way
  });

  it('starts from the snapshot, so a drag does not add up', () => {
    const net = flatControlNet();
    const start = net.points.slice();
    const uv: UV = { u: 0.5, v: 0.5 };
    solvePositions(net, start, [{ uv, delta: [0, 0, 1] }]);
    solvePositions(net, start, [{ uv, delta: [0, 0, 0.2] }]);
    expect(surfacePoint(net, uv)[2]).toBeCloseTo(0.2, 4);
  });
});

describe('solveWeights', () => {
  it('pulls S(u, v) closer by weights only, inside the limits', () => {
    const net = flatControlNet();
    const start = net.points.slice();
    const uv: UV = { u: 0.45, v: 0.5 };
    const before = surfacePoint(net, uv);
    const target = [before[0] + 0.1, before[1], before[2]];
    const result = solveWeights(net, start, [{ uv, delta: [0.1, 0, 0] }]);
    expect(distance(surfacePoint(net, uv), target)).toBeLessThan(distance(before, target) * 0.2);
    for (let k = 0; k < 36; k++) {
      expect(getWeight(net, k)).toBeGreaterThanOrEqual(WEIGHT_MIN - 1e-6);
      expect(getWeight(net, k)).toBeLessThanOrEqual(WEIGHT_MAX + 1e-6);
    }
    expect(result.moved.size).toBeGreaterThan(0);
    // positions stay where they are
    for (let k = 0; k < 36; k++) {
      const w = net.points[k * 4 + 3];
      expect(net.points[k * 4] / w).toBeCloseTo(start[k * 4] / start[k * 4 + 3], 5);
    }
  });

  it('cannot move a flat surface out of its plane', () => {
    const net = flatControlNet();
    const result = solveWeights(net, net.points.slice(), [{ uv: { u: 0.5, v: 0.5 }, delta: [0, 0, 1] }]);
    expect(result.reached).toBeLessThan(0.01);
  });
});
