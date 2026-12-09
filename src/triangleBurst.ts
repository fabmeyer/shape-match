import type { Point3 } from './controlNet.ts';
import type { SurfaceGrid } from './surfaceGrid.ts';
import type { Mat4 } from 'wgpu-matrix';
import { BURST_MS } from './matchShow.ts';
import burstCode from './shaders/triangleBurst.wgsl?raw';

interface BurstSurface {
  grid: SurfaceGrid;
  model: Mat4;
  color: Point3;
}

export class TriangleBurst {
  private pipeline: GPURenderPipeline;
  private surfaces: { params: GPUBuffer; data: Float32Array; group: GPUBindGroup; count: number }[];
  private stopped = false;
  private elapsed = 0;

  constructor(
    private device: GPUDevice,
    format: GPUTextureFormat,
    cameraBuffer: GPUBuffer,
    surfaces: BurstSurface[],
    center: Point3,
    radius: number,
  ) {
    const module = device.createShaderModule({ label: 'triangle burst', code: burstCode });
    this.pipeline = device.createRenderPipeline({
      label: 'triangle burst',
      layout: 'auto',
      vertex: { module, entryPoint: 'triangleVs' },
      fragment: {
        module, entryPoint: 'triangleFs',
        targets: [{ format, blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
        } }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
    });
    this.surfaces = surfaces.map(({ grid, model, color }, index) => {
      const data = new Float32Array(28);
      data.set(model);
      data.set([...center, 0], 16);
      data.set([grid.resU, grid.resV, radius, index], 20);
      data.set([...color, 1], 24);
      const count = (grid.resU - 1) * (grid.resV - 1) * 2;
      const params = device.createBuffer({
        label: 'triangle burst parameters', size: data.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(params, 0, data);
      const group = device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: cameraBuffer } },
          { binding: 1, resource: { buffer: grid.positions } },
          { binding: 2, resource: { buffer: params } },
        ],
      });
      return { params, data, group, count };
    });
  }

  update(elapsedMs: number): void {
    if (this.stopped) return;
    this.elapsed = Math.max(0, elapsedMs);
    for (const surface of this.surfaces) {
      surface.data[19] = this.elapsed / BURST_MS;
      this.device.queue.writeBuffer(surface.params, 0, surface.data);
    }
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.stopped || this.elapsed >= BURST_MS) return;
    pass.setPipeline(this.pipeline);
    for (const surface of this.surfaces) {
      pass.setBindGroup(0, surface.group);
      pass.draw(3, surface.count);
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const surface of this.surfaces) surface.params.destroy();
  }
}
