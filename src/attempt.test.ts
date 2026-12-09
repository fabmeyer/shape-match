import { describe, expect, it, vi } from 'vitest';
import { prepareAttempt, randomStart } from './attempt.ts';
import { allTasks, sameLayout } from './target.ts';
import { getPoint, getWeight } from './controlNet.ts';
import { POINT_LIMIT } from './pointDrag.ts';

const shapes = allTasks().filter((task) => task.randomStart);
const unsolved = { noise: { rms: 0, hausdorff: 0 }, start: { rms: 0.1, hausdorff: 0.1 } };
const solved = { noise: { rms: 0, hausdorff: 0 }, start: { rms: 0, hausdorff: 0 } };

describe('random starting surfaces', () => {
  it('reproduces a seed, varies across seeds, and keeps teaching Levels fixed', async () => {
    const task = shapes[0];
    const measure = async () => unsolved;
    const a = await prepareAttempt(task, 123, measure);
    const b = await prepareAttempt(task, 123, measure);
    const c = await prepareAttempt(task, 456, measure);
    expect(a.start.points).toEqual(b.start.points);
    expect(a.start.points).not.toEqual(c.start.points);
    expect(a.startSeed).toBe(123);
    expect(allTasks().filter((t) => !t.randomStart).map((t) => t.id)).toEqual(['level1', 'weights', 'superposition']);
  });

  it('varies the Tent independently in all three dimensions between attempts', async () => {
    const tent = shapes.find((task) => task.id === 'tent')!;
    const a = await prepareAttempt(tent, 123, async () => unsolved);
    const b = await prepareAttempt(tent, 456, async () => unsolved);
    for (let axis = 0; axis < 3; axis++) {
      const differences = Array.from({ length: tent.target.countU * tent.target.countV }, (_, k) =>
        Math.abs(getPoint(a.start, k)[axis] - getPoint(b.start, k)[axis]));
      expect(Math.max(...differences)).toBeGreaterThan(0.01);
    }
  });

  it('produces visibly different Tent widths and heights across seeds', async () => {
    const tent = shapes.find((task) => task.id === 'tent')!;
    const dimensions: number[][] = [];
    for (let seed = 0; seed < 20; seed++) {
      const { start } = await prepareAttempt(tent, seed, async () => unsolved);
      const points = Array.from({ length: start.countU * start.countV }, (_, k) => getPoint(start, k));
      dimensions.push([0, 1, 2].map((axis) => Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]))));
    }
    for (const axis of [0, 2]) {
      const sizes = dimensions.map((size) => size[axis]);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeGreaterThan(0.35);
    }
  });

  it.each(shapes.filter((task) => task.roundStart))('$id keeps its rings round across seeded starts', async (task) => {
    const attempt = await prepareAttempt(task, 123, async () => unsolved);
    const { countU, countV } = attempt.start;
    for (let j = 0; j < countV; j++) {
      const ring = Array.from({ length: countU }, (_, i) => getPoint(attempt.start, j * countU + i));
      const centreX = (Math.max(...ring.map((p) => p[0])) + Math.min(...ring.map((p) => p[0]))) / 2;
      const centreY = (Math.max(...ring.map((p) => p[1])) + Math.min(...ring.map((p) => p[1]))) / 2;
      const radius = (p: number[]) => Math.max(Math.abs(p[0] - centreX), Math.abs(p[1] - centreY));
      for (const point of ring) expect(radius(point)).toBeCloseTo(radius(ring[0]), 5);
    }
  });

  it.each(shapes)('$id retains Layout, weights, coincident seams and the original deformation', (task) => {
    const amount = 0.95;
    const start = randomStart(task, [amount, amount, amount], [1, 1, 1]);
    expect(sameLayout(start, task.target)).toBe(true);
    const count = start.countU * start.countV;
    for (let k = 0; k < count; k++) {
      expect(getWeight(start, k)).toBeCloseTo(getWeight(task.start, k), 6); // the designed start's weights
      const target = getPoint(task.target, k);
      const original = getPoint(task.start, k);
      const point = getPoint(start, k);
      for (let axis = 0; axis < 3; axis++) {
        expect(point[axis]).toBeCloseTo(target[axis] + amount * (original[axis] - target[axis]), 5);
      }
      for (let j = 0; j < k; j++) {
        const otherTarget = getPoint(task.target, j);
        const otherStart = getPoint(task.start, j);
        if (target.every((v, axis) => Math.abs(v - otherTarget[axis]) < 1e-6)
          && original.every((v, axis) => Math.abs(v - otherStart[axis]) < 1e-6)) {
          expect(point.every((v, axis) => Math.abs(v - getPoint(start, j)[axis]) < 1e-6)).toBe(true);
        }
      }
    }
    for (const bound of [0.7, 1.1]) {
      for (const scale of [0.85, 1.2]) {
        const extreme = randomStart(task, [bound, bound, bound], [scale, scale, scale]);
        for (let k = 0; k < count; k++) {
          expect(Math.max(...getPoint(extreme, k).map(Math.abs))).toBeLessThan(POINT_LIMIT);
        }
      }
    }
  });

  it('retries passing candidates deterministically and errors after bounded attempts', async () => {
    const measure = vi.fn().mockResolvedValueOnce(unsolved).mockResolvedValueOnce(solved).mockResolvedValue(unsolved);
    const result = await prepareAttempt(shapes[0], 42, measure);
    expect(measure).toHaveBeenCalledTimes(3);
    const again = await prepareAttempt(shapes[0], 42,
      vi.fn().mockResolvedValueOnce(unsolved).mockResolvedValueOnce(solved).mockResolvedValue(unsolved));
    expect(result.start.points).toEqual(again.start.points);
    const alwaysSolved = vi.fn().mockResolvedValueOnce(unsolved).mockResolvedValue(solved);
    await expect(prepareAttempt(shapes[0], 42, alwaysSolved)).rejects.toThrow('after 8 tries');
    expect(alwaysSolved).toHaveBeenCalledTimes(9);
    await expect(prepareAttempt(shapes[0], -1, measure)).rejects.toThrow('Seed must');
    await expect(prepareAttempt(shapes[0], 42, async () => ({
      ...unsolved, start: { rms: NaN, hausdorff: 0 },
    }))).rejects.toThrow('could not be measured');
  });

  it('narrows the randomization toward the designed start after repeated rejections', async () => {
    const tent = shapes.find((task) => task.id === 'tent')!;
    const candidates: typeof tent.start[] = [];
    await prepareAttempt(tent, 123, async (candidate) => {
      candidates.push(candidate);
      return candidates.length <= 5 ? (candidates.length === 1 ? unsolved : solved) : unsolved;
    });
    const broad = candidates[1];
    const retry = candidates[5];
    const distanceFromBaseline = (net: typeof tent.start) => Math.max(...Array.from(
      { length: net.countU * net.countV }, (_, k) => Math.hypot(...getPoint(net, k).map(
        (value, axis) => value - getPoint(tent.start, k)[axis],
      )),
    ));
    expect(distanceFromBaseline(retry)).toBeLessThan(distanceFromBaseline(broad));
  });

  it('rejects candidates that differ too much from the baseline difficulty', async () => {
    const tooHard = { ...unsolved, start: { rms: 0.13, hausdorff: 0.13 } };
    const measure = vi.fn().mockResolvedValueOnce(unsolved).mockResolvedValueOnce(tooHard).mockResolvedValue(unsolved);
    await prepareAttempt(shapes[0], 42, measure);
    expect(measure).toHaveBeenCalledTimes(3);
  });
});
