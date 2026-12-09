import { describe, expect, it } from 'vitest';
import { heatPosition, legendLabels, percentOfSize, type HeatScale } from './heatLegend.ts';

// the default grading on a Target with diagonal 4: τ = 0.2 %, 2★ at 3 τ, 1★ at 10 τ
const diagonal = 4;
const tau = 0.002 * diagonal;
const scale: HeatScale = { cold: tau, twoStar: 3 * tau, hot: 10 * tau };

describe('heatmap legend', () => {
  it('uses the log scale of fs_heat: τ at 0, the 1★ limit at 1, clamped outside', () => {
    expect(heatPosition(tau, scale)).toBe(0);
    expect(heatPosition(0, scale)).toBe(0);
    expect(heatPosition(10 * tau, scale)).toBeCloseTo(1, 12);
    expect(heatPosition(100 * tau, scale)).toBe(1);
    expect(heatPosition(Math.sqrt(10) * tau, scale)).toBeCloseTo(0.5, 12); // yellow
  });

  it('puts the 2★ mark where the heatmap reaches that distance', () => {
    expect(heatPosition(3 * tau, scale)).toBeCloseTo(Math.log(3) / Math.log(10), 12); // ≈ 0.477
    // the Weights Level grades more strictly: 2★ at 1.5 τ, 1★ at 3 τ
    const strict: HeatScale = { cold: tau, twoStar: 1.5 * tau, hot: 3 * tau };
    expect(heatPosition(strict.twoStar, strict)).toBeCloseTo(Math.log(1.5) / Math.log(3), 12); // ≈ 0.369
  });

  it('labels distances in percent of the Target size', () => {
    expect(percentOfSize(tau, diagonal)).toBe('0.20 %');
    expect(percentOfSize(10 * tau, diagonal)).toBe('2.0 %');
    const labels = legendLabels(scale, diagonal);
    expect(labels.fits).toBe('within 0.20 %');
    expect(labels.marks.map((m) => m.text)).toEqual(['★★', '★']);
    expect(labels.marks.map((m) => m.position)).toEqual([heatPosition(3 * tau, scale), 1]);
    expect(labels.limits).toBe('★★ up to 0.60 %, ★ up to 2.0 %');
  });

  it('is safe with a degenerate scale', () => {
    expect(heatPosition(1, { cold: 0, twoStar: 0, hot: 0 })).toBe(0);
    expect(heatPosition(1, { cold: 1, twoStar: 1, hot: 1 })).toBe(0);
  });
});
