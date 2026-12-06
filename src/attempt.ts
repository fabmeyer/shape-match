import { cloneNet, type Task } from './target.ts';
import { calibrate, grade, gradingConfig, type Distance } from './grading.ts';
import { targetBounds } from './targetPreview.ts';

const MAX_ATTEMPTS = 8;
type Axes = [number, number, number];

export function randomStart(task: Task, amounts: Axes, scales: Axes): Task['start'] {
  const start = cloneNet(task.target);
  const centre = targetBounds(task.target).centre;
  for (let i = 0; i < start.points.length; i += 4) {
    const weight = start.points[i + 3];
    for (let axis = 0; axis < 3; axis++) {
      const target = task.target.points[i + axis];
      start.points[i + axis] = target + amounts[axis] * (task.start.points[i + axis] - target)
        + (scales[axis] - 1) * (target - centre[axis] * weight);
    }
  }
  return start;
}

function validMeasurement(measured: { noise: Distance; start: Distance }): void {
  if ([measured.noise.rms, measured.noise.hausdorff, measured.start.rms, measured.start.hausdorff]
    .some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error('The starting surface could not be measured.');
  }
}

export async function prepareAttempt(
  task: Task,
  seed: number,
  measure: (start: Task['start']) => Promise<{ noise: Distance; start: Distance }>,
): Promise<Task> {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Seed must be an integer from 0 to 4294967295.');
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const baseline = await measure(task.start);
  validMeasurement(baseline);
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const amounts: Axes = [0.85 + 0.3 * random(), 0.85 + 0.3 * random(), 0.85 + 0.3 * random()];
    const scales: Axes = [0.9 + 0.2 * random(), 0.9 + 0.2 * random(), 0.9 + 0.2 * random()];
    if (task.roundStart) scales[1] = scales[0];
    const start = randomStart(task, amounts, scales);
    const measured = await measure(start);
    validMeasurement(measured);
    const config = gradingConfig(task.grading);
    const calibration = calibrate(measured.noise, measured.start, config);
    const comparable = measured.start.rms >= baseline.start.rms * 0.8 && measured.start.rms <= baseline.start.rms * 1.2;
    if (comparable && !grade(measured.start, calibration, config).passed) return { ...task, start, startSeed: seed };
  }
  throw new Error(`Could not generate an unsolved start of comparable difficulty after ${MAX_ATTEMPTS} tries. Please retry.`);
}
