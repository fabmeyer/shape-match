// GPU time of the phases of one error pass, for the timing study (timing.html, plan §3.2)
// With a PhaseTimer set, ErrorPass.measure() ends its compute pass and begins a new one at every phase, and each
// pass writes a timestamp when it begins and when it ends. Splitting the work into several passes does not
// change the result. Needs the optional WebGPU feature 'timestamp-query'; browsers may round the timestamps
// (Chrome: to 100 µs unless 'WebGPU Developer Features' is on in chrome://flags).

// the phases of the app's grader (nearest point, lined up), in the order they run
export const PHASES = ['tessellate', 'best fit', 'ICP', 'distance', 'reduce'] as const;
export type Phase = (typeof PHASES)[number];

export class PhaseTimer {
  private querySet: GPUQuerySet;
  private resolveBuffer: GPUBuffer;
  private staging: GPUBuffer;
  private used: Phase[] = []; // the phases written in the current encoder, in order

  // undefined when the device was created without 'timestamp-query'
  static create(device: GPUDevice): PhaseTimer | undefined {
    return device.features.has('timestamp-query') ? new PhaseTimer(device) : undefined;
  }

  private constructor(device: GPUDevice) {
    const count = 2 * PHASES.length;
    this.querySet = device.createQuerySet({ label: 'error pass phases', type: 'timestamp', count });
    this.resolveBuffer = device.createBuffer({ label: 'phase timestamps', size: count * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.staging = device.createBuffer({ label: 'phase readback', size: count * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  // timestampWrites for the pass of this phase
  writes(phase: Phase): GPUComputePassTimestampWrites {
    const slot = this.used.length;
    this.used.push(phase);
    return { querySet: this.querySet, beginningOfPassWriteIndex: 2 * slot, endOfPassWriteIndex: 2 * slot + 1 };
  }

  // after the last pass has ended, before encoder.finish()
  resolve(encoder: GPUCommandEncoder): void {
    const count = 2 * this.used.length;
    if (count === 0) return;
    encoder.resolveQuerySet(this.querySet, 0, count, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.staging, 0, count * 8);
  }

  // after queue.submit(): milliseconds per phase (a phase that did not run is missing)
  async collect(): Promise<Partial<Record<Phase, number>>> {
    const used = this.used;
    this.used = [];
    if (used.length === 0) return {};
    await this.staging.mapAsync(GPUMapMode.READ);
    const stamps = new BigUint64Array(this.staging.getMappedRange().slice(0));
    this.staging.unmap();
    const times: Partial<Record<Phase, number>> = {};
    // nanoseconds as u64; like elapsedMs() in gpuTimer.ts, which isn't imported here so Node scripts can load this file
    const elapsed = (begin: bigint, end: bigint) => (end > begin ? Number(end - begin) / 1e6 : 0);
    used.forEach((phase, slot) => { times[phase] = (times[phase] ?? 0) + elapsed(stamps[2 * slot], stamps[2 * slot + 1]); });
    return times;
  }

  destroy(): void {
    this.querySet.destroy();
    this.resolveBuffer.destroy();
    this.staging.destroy();
  }
}
