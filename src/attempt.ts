import { getPoint, setPoint, type Point3 } from './controlNet.ts';
import { cloneNet, type Task } from './target.ts';
import { calibrate, grade, gradingConfig, type Distance } from './grading.ts';
import { targetBounds } from './targetPreview.ts';

const MAX_ATTEMPTS = 8;
type Axes = [number, number, number];

// between the Target and the designed start, per axis, then scaled about the Target's centre; the start's
// weights stay (the car starts with weight 1 on its flat wheels, the Target has √2/2)
export function randomStart(task: Task, amounts: Axes, scales: Axes): Task['start'] {
  const start = cloneNet(task.start);
  const centre = targetBounds(task.target).centre;
  for (let k = 0; k < start.countU * start.countV; k++) {
    const target = getPoint(task.target, k), designed = getPoint(task.start, k);
    setPoint(start, k, [0, 1, 2].map((axis) => target[axis] + amounts[axis] * (designed[axis] - target[axis])
      + (scales[axis] - 1) * (target[axis] - centre[axis])) as Point3);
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
    const spread = i < 4 ? 1 : i < 6 ? 0.5 : 0.25;
    const amount = () => 1 + spread * (-0.3 + 0.4 * random());
    const scale = () => 1 + spread * (-0.15 + 0.35 * random());
    const amounts: Axes = [amount(), amount(), amount()];
    const scales: Axes = [scale(), scale(), scale()];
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
