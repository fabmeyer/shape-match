// GPU time of one compute pass, with the optional WebGPU feature 'timestamp-query' (plan §3.2, §6)
// The pass writes a timestamp when it begins and when it ends; they are resolved into a buffer, copied to
// a staging buffer and read back. While one readback is still on its way, the next pass is not timed
// (begin() gives undefined), so timing never makes the app wait. Browsers may round the timestamps
// (Chrome: to 100 µs unless started with --enable-dawn-features=allow_unsafe_apis).

// the timestamps are nanoseconds as u64: their difference in milliseconds
export function elapsedMs(begin: bigint, end: bigint): number {
  return end > begin ? Number(end - begin) / 1e6 : 0;
}

// the mean of the last `size` values, for a number that doesn't flicker
export class RollingMean {
  private values: number[] = [];
  constructor(private size = 30) {}

  add(value: number): void {
    this.values.push(value);
    if (this.values.length > this.size) this.values.shift();
  }

  get count(): number {
    return this.values.length;
  }

  // undefined until there is a value
  get mean(): number | undefined {
    return this.values.length ? this.values.reduce((a, b) => a + b, 0) / this.values.length : undefined;
  }

  clear(): void {
    this.values = [];
  }
}

export class GpuTimer {
  readonly stat = new RollingMean();
  private querySet: GPUQuerySet;
  private resolveBuffer: GPUBuffer;
  private staging: GPUBuffer;
  private busy = false;   // a readback is on its way
  private written = false; // begin() was used for the current encoder

  // undefined when the device was created without 'timestamp-query'
  static create(device: GPUDevice, label: string): GpuTimer | undefined {
    return device.features.has('timestamp-query') ? new GpuTimer(device, label) : undefined;
  }

  private constructor(device: GPUDevice, label: string) {
    this.querySet = device.createQuerySet({ label, type: 'timestamp', count: 2 });
    this.resolveBuffer = device.createBuffer({ label: `${label} timestamps`, size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.staging = device.createBuffer({ label: `${label} readback`, size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  // timestampWrites for the pass to time, or undefined while the last readback is still on its way
  begin(): GPUComputePassTimestampWrites | undefined {
    if (this.busy) return undefined;
    this.written = true;
    return { querySet: this.querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 };
  }

  // after the timed pass has ended, before encoder.finish()
  resolve(encoder: GPUCommandEncoder): void {
    if (!this.written) return;
    encoder.resolveQuerySet(this.querySet, 0, 2, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.staging, 0, 16);
  }

  // after queue.submit(): reads the two timestamps back and adds the time to stat
  async collect(): Promise<number | undefined> {
    if (!this.written) return undefined;
    this.written = false;
    this.busy = true;
    try {
      await this.staging.mapAsync(GPUMapMode.READ);
      const [begin, end] = new BigUint64Array(this.staging.getMappedRange().slice(0));
      this.staging.unmap();
      const ms = elapsedMs(begin, end);
      this.stat.add(ms);
      return ms;
    } catch {
      return undefined; // device lost or destroyed meanwhile: no number rather than a wrong one
    } finally {
      this.busy = false;
    }
  }

  destroy(): void {
    this.querySet.destroy();
    this.resolveBuffer.destroy();
    this.staging.destroy();
  }
}
