import { describe, expect, it } from 'vitest';
import { flatControlNet, getPoint, setPoint, type ControlNet } from './controlNet.ts';
import { evaluate } from './nurbs.ts';
import { allShapes } from './shapes.ts';
import { insertKnot, knotInsertionProblem, MAX_POINTS_PER_DIRECTION, multiplicityAfter } from './knotInsertion.ts';
import { level1 } from './target.ts';

const shape = (id: string) => allShapes().find((s) => s.id === id)!.net;

// the largest distance between the two surfaces at the same (u, v) on a 41 x 41 grid
function largestGap(a: ControlNet, b: ControlNet): number {
  let worst = 0;
  for (let j = 0; j <= 40; j++) {
    for (let i = 0; i <= 40; i++) {
      const pa = evaluate(a, i / 40, j / 40).point, pb = evaluate(b, i / 40, j / 40).point;
      worst = Math.max(worst, Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]));
    }
  }
  return worst;
}

describe('insertKnot', () => {
  const nets: [string, ControlNet][] = [
    ['Level 1 (bicubic, one raised point)', level1().target],
    ['vase (rational revolution)', shape('vase')],
    ['ball (weights √2/2)', shape('ball')],
    ['car (double knots)', shape('car')],
  ];

  it.each(nets)('%s: the shape stays the same, one more column in u', (_, net) => {
    const next = insertKnot(net, 'u', 0.37);
    expect(next.countU).toBe(net.countU + 1);
    expect(next.countV).toBe(net.countV);
    expect(next.knotsU).toHaveLength(net.knotsU.length + 1);
    expect(next.points).toHaveLength(next.countU * next.countV * 4);
    expect(largestGap(net, next)).toBeLessThan(1e-5);
  });

  it.each(nets)('%s: the shape stays the same, one more row in v', (_, net) => {
    const next = insertKnot(net, 'v', 0.61);
    expect(next.countV).toBe(net.countV + 1);
    expect(next.countU).toBe(net.countU);
    expect(next.knotsV).toHaveLength(net.knotsV.length + 1);
    expect(largestGap(net, next)).toBeLessThan(1e-5);
  });

  it('keeps the knot vector sorted and leaves the input unchanged', () => {
    const net = flatControlNet();
    const before = net.points.slice();
    const next = insertKnot(net, 'u', 0.3);
    expect(next.knotsU).toEqual([...next.knotsU].sort((a, b) => a - b));
    expect(next.knotsU.filter((k) => k === 0.3)).toHaveLength(1);
    expect(net.points).toEqual(before);
    expect(net.countU).toBe(6);
  });

  it('inserted up to the degree, a knot gives a crease: the surface passes through a control point', () => {
    let net = flatControlNet();
    setPoint(net, 3 * net.countU + 2, [getPoint(net, 3 * net.countU + 2)[0], 0, 1]);
    const original = net;
    for (let r = 0; r < 3; r++) net = insertKnot(net, 'u', 0.5);
    expect(net.countU).toBe(9);
    expect(largestGap(original, net)).toBeLessThan(1e-5);
    // multiplicity p: S(0.5, v) is the curve of one column of control points (interpolated there)
    const column = net.knotsU.indexOf(0.5) - 1;
    const s = evaluate(net, 0.5, 0).point;
    const p = getPoint(net, column);
    expect(Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2])).toBeLessThan(1e-5);
  });

  it('inserts at an existing knot as well', () => {
    const net = flatControlNet(); // interior knots 1/3 and 2/3
    const knot = net.knotsU[4];
    const next = insertKnot(net, 'u', knot);
    expect(next.knotsU.filter((k) => k === knot)).toHaveLength(2);
    expect(largestGap(net, next)).toBeLessThan(1e-5);
  });
});

describe('knotInsertionProblem', () => {
  it('accepts a value inside the domain', () => {
    expect(knotInsertionProblem(flatControlNet(), 'u', 0.5)).toBeUndefined();
    expect(multiplicityAfter(flatControlNet(), 'u', 0.5)).toBe(1);
  });

  it('rejects the ends and values outside the domain', () => {
    for (const t of [0, 1, -0.1, 1.2, Number.NaN]) {
      expect(knotInsertionProblem(flatControlNet(), 'v', t)).toMatch(/strictly between/);
      expect(() => insertKnot(flatControlNet(), 'v', t)).toThrow();
    }
  });

  it('rejects a knot whose multiplicity already equals the degree', () => {
    let net = flatControlNet();
    for (let r = 0; r < 3; r++) net = insertKnot(net, 'u', 0.5);
    expect(knotInsertionProblem(net, 'u', 0.5)).toMatch(/crease/);
  });

  it('stops at the maximum number of control points per direction', () => {
    let net = flatControlNet();
    while (net.countU < MAX_POINTS_PER_DIRECTION) net = insertKnot(net, 'u', (net.countU + 0.5) / 100);
    expect(knotInsertionProblem(net, 'u', 0.9)).toMatch(/At most/);
    expect(knotInsertionProblem(net, 'v', 0.9)).toBeUndefined();
  });
});
