import { describe, expect, it } from 'vitest';
import { setWeight } from './controlNet.ts';
import { level1 } from './target.ts';
import { availableKinds, checkQuestion, makeQuestion, type QuestionState } from './practice.ts';
import { contributions, shareAt, supportRegion } from './influence.ts';

const state = (over: Partial<QuestionState> = {}): QuestionState => ({ net: level1().start, u: 0.4, v: 0.6, selected: [], ...over });

describe('influence', () => {
  it('lists the shares in S(u, v), largest first, adding up to 1 whatever the weights', () => {
    const net = level1().start;
    setWeight(net, 14, 4);
    const c = contributions(net, 0.4, 0.6);
    expect(c.length).toBe((net.p + 1) * (net.q + 1));
    expect(c.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 12);
    for (let i = 1; i < c.length; i++) expect(c[i].share).toBeLessThanOrEqual(c[i - 1].share);
    expect(shareAt(net, c[0].index, 0.4, 0.6)).toBeCloseTo(c[0].share, 12);
  });

  it('gives a point no share outside its region (local support)', () => {
    const net = level1().start;
    const r = supportRegion(net, 0);
    expect(r.u1).toBeLessThan(1);
    expect(shareAt(net, 0, (r.u1 + 1) / 2, 0.1)).toBe(0);
  });
});

describe('predict, then try', () => {
  it('checks the strongest point against the real shares', () => {
    const s = state();
    const c = makeQuestion('strongest', s);
    const best = contributions(s.net, s.u, s.v)[0].index;
    expect(checkQuestion(c, { ...s, selected: [best] }).correct).toBe(true);
    const other = contributions(s.net, s.u, s.v).at(-1)!.index;
    const wrong = checkQuestion(c, { ...s, selected: [other] });
    expect(wrong.correct).toBe(false);
    expect(wrong.feedback).toContain('Not quite');
    expect(checkQuestion(c, s).correct).toBe(false);
  });

  it('accepts the pink dot near the peak or outside the region, and nowhere else', () => {
    const s = state();
    const peak = makeQuestion('peak', s, () => 0.5);
    const r = supportRegion(s.net, peak.point!);
    expect(checkQuestion(peak, { ...s, u: r.peakU, v: r.peakV }).correct).toBe(true);
    expect(checkQuestion(peak, { ...s, u: r.u0, v: r.v0 }).correct).toBe(false);

    const outside = makeQuestion('outside', s, () => 0);
    const o = supportRegion(s.net, outside.point!);
    expect(checkQuestion(outside, { ...s, u: (o.u0 + o.u1) / 2, v: (o.v0 + o.v1) / 2 }).correct).toBe(false);
    const u = o.u1 < 1 ? (o.u1 + 1) / 2 : o.u0 / 2;
    expect(checkQuestion(outside, { ...s, u, v: 0.5 }).correct).toBe(true);
  });

  it('checks predictions, including where a weight cannot move the dot', () => {
    const s = state();
    const sum = makeQuestion('sum', s);
    expect(checkQuestion(sum, s, 0).correct).toBe(true);
    expect(checkQuestion(sum, s, 2).correct).toBe(false);
    const weight = makeQuestion('weight', s);
    expect(checkQuestion(weight, s, 0).correct).toBe(true);
    const corner = { ...s, u: 0, v: 0 };
    expect(checkQuestion(makeQuestion('weight', corner), corner, 2).correct).toBe(true);
  });

  it('only offers questions that fit the surface and the Level', () => {
    expect(availableKinds(level1().start, false)).not.toContain('weight');
    expect(availableKinds(level1().start, true)).toContain('outside');
  });
});
