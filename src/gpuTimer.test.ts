import { describe, expect, it } from 'vitest';
import { elapsedMs, RollingMean } from './gpuTimer.ts';

describe('elapsedMs', () => {
  it('turns nanosecond timestamps into milliseconds', () => {
    expect(elapsedMs(1_000_000n, 3_500_000n)).toBe(2.5);
    expect(elapsedMs(10n ** 15n, 10n ** 15n + 250_000n)).toBe(0.25); // large u64 values stay exact
  });

  it('gives 0 for an end before the beginning (a reset counter) instead of a negative time', () => {
    expect(elapsedMs(5n, 3n)).toBe(0);
  });
});

describe('RollingMean', () => {
  it('has no mean before the first value', () => {
    expect(new RollingMean().mean).toBeUndefined();
  });

  it('averages only the last values', () => {
    const stat = new RollingMean(3);
    for (const v of [100, 1, 2, 3]) stat.add(v);
    expect(stat.count).toBe(3);
    expect(stat.mean).toBe(2);
    stat.clear();
    expect(stat.mean).toBeUndefined();
  });
});
