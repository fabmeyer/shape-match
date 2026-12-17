import { describe, expect, it } from 'vitest';
import {
  cpuConfigs, csvFileName, DEFAULT_SETTINGS, fromCsv, gpuConfigs, quantile, schedule, stats, summarize, toCsv,
  type Config, type Row,
} from './timingStudy.ts';

describe('timing study', () => {
  it('times both passes of every Level and size on the GPU, and the error pass on the CPU only at the small sizes', () => {
    const gpu = gpuConfigs(DEFAULT_SETTINGS);
    expect(gpu).toHaveLength(2 * 3 * 2);
    expect(new Set(gpu.map((c) => c.res))).toEqual(new Set([32, 64, 128]));
    const cpu = cpuConfigs(DEFAULT_SETTINGS);
    expect(cpu.map((c) => c.res).sort()).toEqual([32, 32, 64, 64]);
    expect(cpu.every((c) => c.kind === 'cpu error')).toBe(true);
  });

  it('warms every configuration up first, then runs them in rounds that each start one later', () => {
    const configs: Config[] = ['a', 'b', 'c'].map((level) => ({ kind: 'gpu error', level, res: 32 }));
    const steps = schedule(configs, 3, 2);
    expect(steps.slice(0, 6).every((s) => s.warmup)).toBe(true);
    const timed = steps.filter((s) => !s.warmup);
    expect(timed).toHaveLength(9);
    expect(timed.slice(0, 3).map((s) => s.config.level)).toEqual(['a', 'b', 'c']);
    expect(timed.slice(3, 6).map((s) => s.config.level)).toEqual(['b', 'c', 'a']);
    expect(timed.slice(6, 9).map((s) => s.config.level)).toEqual(['c', 'a', 'b']);
  });

  it('gives each configuration its own number of runs', () => {
    const configs: Config[] = [32, 64].map((res) => ({ kind: 'cpu error', level: 'car', res }));
    const steps = schedule(configs, (c) => (c.res === 32 ? 4 : 1), 0);
    expect(steps.filter((s) => s.config.res === 32)).toHaveLength(4);
    expect(steps.filter((s) => s.config.res === 64)).toHaveLength(1);
  });

  it('computes medians and quartiles between the sorted values', () => {
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(stats([5, 1, 3])).toEqual({ n: 3, median: 3, q1: 2, q3: 4, min: 1, max: 5 });
    expect(stats([])).toBeUndefined();
  });

  it('writes and reads the same rows, with a comma in the adapter name', () => {
    const rows: Row[] = [
      { gpu: 'NVIDIA, RTX "500"', browser: 'Chrome 140', kind: 'gpu error', level: 'car', res: 64, resU: 80, resV: 66, run: 0,
        wallMs: 12.5, gpuMs: 10, phases: { tessellate: 0.1, 'best fit': 0.4, ICP: 6, distance: 3.4, reduce: 0.1 }, rms: 0.012 },
      { gpu: '', browser: 'Chrome 140', kind: 'cpu error', level: 'level1', res: 32, resU: 32, resV: 32, run: 3, wallMs: 400, rms: 0.0101 },
    ];
    expect(fromCsv(toCsv(rows))).toEqual(rows);
  });

  it('sums up every configuration with the median of its runs', () => {
    const row = (wallMs: number, gpuMs?: number): Row => ({
      gpu: 'GPU A', browser: 'b', kind: 'gpu error', level: 'car', res: 64, resU: 80, resV: 66, run: 0, wallMs, gpuMs,
      phases: gpuMs === undefined ? undefined : { distance: gpuMs },
    });
    const [s] = summarize([row(10, 8), row(30, 9), row(20, 7)]);
    expect(s.wall.median).toBe(20);
    expect(s.gpuTime?.median).toBe(8);
    expect(s.phases.distance).toBe(8);
    expect(summarize([row(10), row(30)])[0].gpuTime).toBeUndefined();
  });

  it('makes a file name of the adapter', () => {
    expect(csvFileName('nvidia ada NVIDIA RTX 500 Ada Generation Laptop GPU')).toBe('timing-nvidia-ada-nvidia-rtx-500-ada-generation-laptop-gpu.csv');
    expect(csvFileName('')).toBe('timing-gpu.csv');
  });
});
