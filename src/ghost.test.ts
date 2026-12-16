import { describe, expect, it } from 'vitest';
import { GHOST_FULL, GHOST_FADE_MS, GHOST_HOLD_MS, ghostFade, leavesGhost } from './ghost.ts';

describe('the ghost of the surface before a change', () => {
  it('shows fully while the change goes on and for a moment after, then fades out to nothing', () => {
    expect(ghostFade(1000, undefined)).toBe(GHOST_FULL);
    expect(ghostFade(1000 + GHOST_HOLD_MS, 1000)).toBe(GHOST_FULL);
    const half = ghostFade(1000 + GHOST_HOLD_MS + GHOST_FADE_MS / 2, 1000);
    expect(half).toBeCloseTo(GHOST_FULL / 2, 10);
    expect(ghostFade(1000 + GHOST_HOLD_MS + GHOST_FADE_MS, 1000)).toBe(0);
  });

  it('fades without jumps', () => {
    let last = GHOST_FULL;
    for (let t = 0; t <= GHOST_HOLD_MS + GHOST_FADE_MS + 100; t += 10) {
      const a = ghostFade(t, 0);
      expect(a).toBeLessThanOrEqual(last + 1e-12);
      expect(last - a).toBeLessThan(0.02);
      last = a;
    }
  });

  it('comes from moving points and changing weights only', () => {
    expect(leavesGhost('drag')).toBe(true);
    expect(leavesGhost('weight')).toBe(true);
    expect(leavesGhost('surface-drag')).toBe(true);
    for (const kind of ['knot', 'reset', 'snap to solution']) expect(leavesGhost(kind)).toBe(false);
  });
});
