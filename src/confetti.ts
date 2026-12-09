import confettiCode from './shaders/confetti.wgsl?raw';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  width: number;
  height: number;
  rx: number;
  ry: number;
  rz: number;
  vxr: number;
  vyr: number;
  vzr: number;
  color: [number, number, number];
}

const COLORS: [number, number, number][] = [
  [1, 0.824, 0.247],
  [1, 0.31, 0.604],
  [0.184, 0.561, 1],
  [0.18, 0.8, 0.443],
  [1, 0.541, 0.122],
  [0.651, 0.42, 1],
];

export function start3DConfetti(root: HTMLElement, device: GPUDevice, format: GPUTextureFormat): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};

  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  root.append(canvas);

  const context = canvas.getContext('webgpu');
  if (!context) {
    canvas.remove();
    return () => {};
  }
  context.configure({ device, format, alphaMode: 'premultiplied' });

  const module = device.createShaderModule({ label: '3D confetti', code: confettiCode });
  const pipeline = device.createRenderPipeline({
    label: '3D confetti',
    layout: 'auto',
    vertex: { module, entryPoint: 'vs_main' },
    fragment: {
      module,
      entryPoint: 'fs_main',
      targets: [{ format, blend: {
        color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      } }],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  });

  const particles: Particle[] = [];
  const data = new Float32Array(120 * 12);
  const count = 120;
  for (let k = 0; k < count; k++) {
    particles.push({
      x: (Math.random() - 0.5) * 1.8,
      y: 0.7 + Math.random() * 1.2,
      z: (Math.random() - 0.5) * 0.8,
      vx: (Math.random() - 0.5) * 0.32,
      vy: -(0.18 + Math.random() * 0.28),
      vz: (Math.random() - 0.5) * 0.12,
      width: (0.035 + Math.random() * 0.04) * 1.5,
      height: (0.018 + Math.random() * 0.024) * 1.5,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      rz: Math.random() * Math.PI * 2,
      vxr: (Math.random() - 0.5) * 5,
      vyr: (Math.random() - 0.5) * 7,
      vzr: (Math.random() - 0.5) * 6,
      color: COLORS[k % COLORS.length],
    });
  }

  const buffer = device.createBuffer({
    label: '3D confetti particles',
    size: data.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });

  let frame = 0;
  let stopped = false;
  let previous = performance.now();
  const elapsedStart = previous;

  const tick = (now: number) => {
    if (stopped) return;
    const dt = Math.min(0.032, (now - previous) / 1000);
    previous = now;
    const elapsed = (now - elapsedStart) / 1000;

    for (let k = 0; k < count; k++) {
      const p = particles[k];
      p.x += (p.vx + Math.sin(elapsed * 2 + k) * 0.025) * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 0.16 * dt;
      p.rx += p.vxr * dt;
      p.ry += p.vyr * dt;
      p.rz += p.vzr * dt;
      if (p.y < -1.15) {
        p.y = 1.05 + Math.random() * 0.45;
        p.x = (Math.random() - 0.5) * 1.8;
        p.z = (Math.random() - 0.5) * 0.8;
        p.vy = -(0.18 + Math.random() * 0.28);
      }

      const offset = k * 12;
      data[offset] = p.x;
      data[offset + 1] = p.y;
      data[offset + 2] = p.z;
      data[offset + 3] = p.width;
      data[offset + 4] = p.rx;
      data[offset + 5] = p.ry;
      data[offset + 6] = p.rz;
      data[offset + 7] = p.height;
      data[offset + 8] = p.color[0];
      data[offset + 9] = p.color[1];
      data[offset + 10] = p.color[2];
      data[offset + 11] = 1;
    }
    device.queue.writeBuffer(buffer, 0, data);

    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const encoder = device.createCommandEncoder({ label: '3D confetti frame' });
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(6, count);
    pass.end();
    device.queue.submit([encoder.finish()]);

    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    canvas.remove();
    buffer.destroy();
  };
}
