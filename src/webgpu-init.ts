/**
 * Adapter / device setup, canvas configuration and resize handling
 */
export interface WebGPUContext {
  device: GPUDevice;
  context: GPUCanvasContext;
  canvas: HTMLCanvasElement;
  format: GPUTextureFormat;
  adapterName: string; // for the debug report and the Performance panel
  timestamps: boolean;  // 'timestamp-query' is available: the Performance panel can time the passes
}

export async function initWebGPU(canvas: HTMLCanvasElement): Promise<WebGPUContext> {
  if (!navigator.gpu) {
    throw new Error('WebGPU is not supported in this browser.');
  }

  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    throw new Error('No suitable GPU adapter found.');
  }

  // optional: without it the Performance panel says 'not available' instead of a time
  const timestamps = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: timestamps ? ['timestamp-query'] : [] });
  device.lost.then((info) => {
    console.error(`WebGPU device was lost: ${info.message}`);
  });
  const info = adapter.info;
  const adapterName = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'unknown adapter';

  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new Error('Failed to get a WebGPU canvas context.');
  }

  const format = navigator.gpu.getPreferredCanvasFormat();

  const configure = () => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    context.configure({ device, format, alphaMode: 'opaque' });
  };

  configure();
  new ResizeObserver(configure).observe(canvas);

  return { device, context, canvas, format, adapterName, timestamps };
}
