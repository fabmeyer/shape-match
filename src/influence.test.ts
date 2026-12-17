import { describe, expect, it } from 'vitest';
import { getPoint, setPoint, setWeight } from './controlNet.ts';
import { contributions, heightSum } from './influence.ts';
import { evaluate } from './nurbs.ts';
import { cloneNet, level1 } from './target.ts';

describe('the height of S(u, v) as a sum', () => {
  it('adds up to the height of the surface point, also with weights', () => {
    const net = cloneNet(level1().target);
    for (let k = 0; k < net.countU * net.countV; k++) {
      const p = getPoint(net, k);
      p[2] = 0.3 * Math.sin(1.7 * k);
      setPoint(net, k, p);
      setWeight(net, k, 0.5 + (k % 4) * 0.4);
    }
    for (const [u, v] of [[0.45, 0.55], [0.1, 0.9], [0.7, 0.3]]) {
      const s = heightSum(net, contributions(net, u, v));
      expect(s.total).toBeCloseTo(evaluate(net, u, v).point[2], 12);
      const listed = s.terms.reduce((t, c) => t + c.share * c.z, 0);
      expect(listed + s.restSum).toBeCloseTo(s.total, 12);
    }
  });

  it('lists one term when one point is raised, and counts the others at height 0', () => {
    const net = cloneNet(level1().start);
    const k = net.countU * 3 + 2; // P(2, 3)
    const p = getPoint(net, k);
    p[2] = 0.5;
    setPoint(net, k, p);
    const all = contributions(net, 0.45, 0.55);
    const s = heightSum(net, all);
    expect(s.terms.map((t) => t.index)).toEqual([k]);
    expect(s.zeroCount).toBe(all.length - 1);
    expect(s.restCount).toBe(0);
    expect(s.total).toBeCloseTo(s.terms[0].share * 0.5, 12);
  });

  it('lists the largest terms first and sums up the rest', () => {
    const net = cloneNet(level1().start);
    for (let k = 0; k < net.countU * net.countV; k++) {
      const p = getPoint(net, k);
      p[2] = 0.1 + 0.01 * k;
      setPoint(net, k, p);
    }
    const s = heightSum(net, contributions(net, 0.5, 0.5), 5);
    expect(s.terms).toHaveLength(5);
    expect(s.restCount).toBe(16 - 5);
    for (let i = 1; i < s.terms.length; i++) {
      expect(Math.abs(s.terms[i - 1].share * s.terms[i - 1].z)).toBeGreaterThanOrEqual(Math.abs(s.terms[i].share * s.terms[i].z));
    }
  });
});
