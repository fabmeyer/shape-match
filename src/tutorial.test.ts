import { describe, expect, it } from 'vitest';
import { CREASE_START, curvePoint, insertCurveKnot, STEPS, strongestPoint, TutorialFlow } from './tutorial.ts';

describe('guided Level 1', () => {
  it('requires the requested actions, advances on them, and permits revisiting completed steps', () => {
    const flow = new TutorialFlow();
    flow.next();
    expect(flow.step.action).toBe('rotate');
    flow.next();
    expect(flow.step.action).toBe('rotate');
    expect(flow.action('select')).toBe(false);
    expect(flow.action('rotate')).toBe(true);
    expect(flow.step.action).toBe('select');
    flow.back();
    expect(flow.canNext).toBe(true);
    flow.next();
    expect(flow.action('select')).toBe(true);
    expect(flow.action('move')).toBe(true);
    expect(flow.step.title).toBe('Select several points');
    expect(flow.action('select')).toBe(false); // one point is not several
    expect(flow.action('select-several')).toBe(true);
    expect(flow.step.lesson).toBe(true);
  });

  it('walks through all lessons and hands-on steps and ends with a Hand-in', () => {
    const flow = new TutorialFlow();
    const seen: string[] = [];
    while (flow.step.action !== 'hand-in') {
      seen.push(flow.step.title);
      if (flow.step.action) expect(flow.action(flow.step.action)).toBe(true);
      else flow.next();
    }
    expect(flow.action('move')).toBe(false);
    expect(flow.action('hand-in')).toBe(true);
    expect(flow.step.action).toBe('hand-in'); // stays: only a Hand-in that Passed ends the tutorial
    expect(flow.count).toBeGreaterThanOrEqual(15);
    expect(flow.count).toBeLessThanOrEqual(18);
    expect(seen).toEqual(expect.arrayContaining([
      'Basis functions and partition of unity', 'A surface from a square', 'Knot insertion and creases', 'How your shape is measured',
    ]));
    expect(STEPS.filter((s) => s.lesson).length).toBeGreaterThanOrEqual(6);
  });
});

describe('the knot insertion lesson', () => {
  it('keeps the curve the same with every insertion, up to the degree', () => {
    let curve = CREASE_START;
    for (let k = 0; k < 2; k++) {
      const next = insertCurveKnot(curve, 0.5);
      expect(next.points).toHaveLength(curve.points.length + 1);
      for (let i = 0; i <= 20; i++) {
        const [x0, y0] = curvePoint(curve, i / 20), [x1, y1] = curvePoint(next, i / 20);
        expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(1e-9);
      }
      curve = next;
    }
    // the knot as often as the degree: the curve passes through the point that pulls hardest there
    const k = strongestPoint(curve, 0.5);
    const [x, y] = curvePoint(curve, 0.5);
    expect(Math.hypot(x - curve.points[k][0], y - curve.points[k][1])).toBeLessThan(1e-9);
  });
});
