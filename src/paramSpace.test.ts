import { describe, expect, it } from 'vitest';
import { flatControlNet } from './controlNet.ts';
import { controlDots, greville, pickDot } from './paramSpace.ts';

describe('Control points in the parameter space', () => {
  it('sits at the Greville abscissae: the average of the inner knots of each basis function', () => {
    const knots = [0, 0, 0, 0, 0.5, 1, 1, 1, 1]; // cubic, 5 control points
    expect([0, 1, 2, 3, 4].map((i) => greville(knots, 3, i))).toEqual([0, 0.5 / 3, 0.5, 2.5 / 3, 1]);
    expect(greville([0, 0.5, 1], 0, 1)).toBe(0.75);
  });

  it('forms the same grid as the control net, index j * countU + i, increasing in u and v', () => {
    const net = flatControlNet(6, 4);
    const dots = controlDots(net);
    expect(dots).toHaveLength(24);
    expect(dots[0]).toEqual({ index: 0, u: 0, v: 0 });
    expect(dots[23]).toMatchObject({ index: 23, u: 1, v: 1 });
    const p = dots[2 * 6 + 3]; // P(3, 2)
    expect(p.index).toBe(15);
    expect(p.u).toBeGreaterThan(dots[2 * 6 + 2].u);
    expect(p.v).toBeGreaterThan(dots[1 * 6 + 3].v);
  });

  it('picks the nearest dot within the radius, and nothing further away', () => {
    const dots = controlDots(flatControlNet(6, 6));
    const target = dots[2 * 6 + 3];
    expect(pickDot(dots, target.u + 0.01, target.v - 0.01, 0.03)).toBe(target.index);
    expect(pickDot(dots, target.u + 0.05, target.v, 0.03)).toBeUndefined();
  });
});
