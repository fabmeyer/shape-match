import { describe, expect, it } from 'vitest';
import { flatControlNet, getPoint, setPoint, setWeight } from './controlNet.ts';
import { cloneNet } from './target.ts';
import { compareParameterNets } from './parameterComparison.ts';

describe('Parameter comparison', () => {
  it('returns zero and no largest element for identical nets', () => {
    const net = flatControlNet();
    expect(compareParameterNets(net, cloneNet(net))).toEqual({
      kind: 'comparable',
      distance: 0,
      largest: null,
    });
  });

  it('reports a moved point as the largest difference', () => {
    const a = flatControlNet();
    const b = flatControlNet();
    setPoint(b, 20, [getPoint(b, 20)[0], getPoint(b, 20)[1], 1]);

    const result = compareParameterNets(a, b);
    expect(result.kind).toBe('comparable');
    if (result.kind !== 'comparable') return;
    expect(result.distance).toBeGreaterThan(0);
    expect(result.largest).toEqual({ kind: 'point', index: 20, axis: 2, difference: 1 });
  });

  it('reports a changed weight as the largest difference', () => {
    const a = flatControlNet();
    const b = flatControlNet();
    setWeight(b, 7, 2);

    const result = compareParameterNets(a, b);
    expect(result.kind).toBe('comparable');
    if (result.kind !== 'comparable') return;
    expect(result.largest).toEqual({ kind: 'weight', index: 7, difference: 1 });
  });

  it('reports a changed knot as the largest difference', () => {
    const a = flatControlNet();
    const b = flatControlNet();
    b.knotsU[4] += 0.25;

    const result = compareParameterNets(a, b);
    expect(result.kind).toBe('comparable');
    if (result.kind !== 'comparable') return;
    expect(result.largest).toMatchObject({ kind: 'knot', direction: 'u', index: 4 });
    if (result.largest?.kind === 'knot') expect(result.largest.difference).toBeCloseTo(0.25, 12);
  });

  it('returns not comparable when Layouts differ', () => {
    const a = flatControlNet();
    const b = flatControlNet(7, 6);
    expect(compareParameterNets(a, b)).toEqual({ kind: 'not comparable' });
  });
});
