import { describe, expect, it } from 'vitest';
import { TutorialFlow } from './tutorial.ts';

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
    expect(flow.step.title).toBe('Read the Match');
  });

  it('ends with Hand-in rather than completing on an unrelated action', () => {
    const flow = new TutorialFlow();
    flow.next();
    flow.action('rotate');
    flow.action('select');
    flow.action('move');
    flow.action('select-several');
    while (flow.step.action !== 'hand-in') flow.next();
    expect(flow.action('move')).toBe(false);
    expect(flow.action('hand-in')).toBe(true);
  });
});
