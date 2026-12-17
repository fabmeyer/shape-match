import { quat } from 'wgpu-matrix';
import { initWebGPU } from './webgpu-init.ts';
import { ArcballCamera, isMoveGesture, VIEW_LABELS, type ViewName } from './arcball.ts';
import { getPoint, getWeight, onSlider, setWeight, TYPED_WEIGHT_MAX, TYPED_WEIGHT_MIN, WEIGHT_MAX, WEIGHT_MIN, type ControlNet } from './controlNet.ts';
import { PointDragger } from './pointDrag.ts';
import { History } from './history.ts';
import { insertKnot, knotInsertionProblem, multiplicityAfter, type Direction } from './knotInsertion.ts';
import { knotMultiplicities } from './samples.ts';
import { evaluate } from './nurbs.ts';
import { ParamSpaceView } from './paramSpace.ts';
import { PartitionView } from './partition.ts';
import { updateMathPanel } from './mathPanel.ts';
import { allTasks, cloneNet, sameLayout, shiftedPoints, TARGET_OFFSET, toolsText, type Task } from './target.ts';
import { SurfaceGpu, type SurfacePipelines } from './surfaceGpu.ts';
import { createTessellatePipeline } from './surfaceGrid.ts';
import { DEFAULT_ALIGN, DEFAULT_METRIC, Grader, METRIC_RES, type Measurement } from './grader.ts';
import { measureLevel } from './errorPass.ts';
import { prepareAttempt } from './attempt.ts';
import type { Metric } from './shapeDistance.ts';
import type { BestFit } from './alignment.ts';
import { ALIGN_MS, BURST_MS, ease, HOLD_MS, showModels, SLIDE_MS } from './matchShow.ts';
import { TaskPanel } from './taskPanel.ts';
import { Game } from './game.ts';
import { Tutorial } from './tutorial.ts';
import { browserStorage, loadProgress } from './progress.ts';
import { accountSession } from './accountSession.ts';
import { buildReport, debugLog, errorMessage, netToData } from './debugLog.ts';
import { buildWalkers, MAX_SEGMENTS, SEGMENT_FLOATS } from './walkers.ts';
import { overlayTargetModel } from './overlay.ts';
import { ghostFade, leavesGhost } from './ghost.ts';
import { previewCamera, targetBounds } from './targetPreview.ts';
import { HeatLegend, LEARNER_COLOUR } from './heatLegend.ts';
import { PanelTabs } from './panelTabs.ts';
import { explanationText, findExplanation } from './explain.ts';
import { contributions, heightSum, pointName, shareAt, supportRegion, type Region } from './influence.ts';
import { availableKinds, checkQuestion, makeQuestion, type Question, type QuestionKind } from './practice.ts';
import { matchPercent } from './grading.ts';
import { GpuTimer, RollingMean } from './gpuTimer.ts';
import surfaceCode from './shaders/surface.wgsl?raw';
import pointsCode from './shaders/points.wgsl?raw';
import stemsCode from './shaders/stems.wgsl?raw';
import polygonCode from './shaders/polygon.wgsl?raw';
import gizmoCode from './shaders/gizmo.wgsl?raw';
import curvesCode from './shaders/curves.wgsl?raw';
import { start3DConfetti } from './confetti.ts';
import { TriangleBurst } from './triangleBurst.ts';
import { dismissMenusOutside } from './menuDismiss.ts';
import { MAX_SURFACE_POINTS, SurfacePointDragger } from './surfacePointDrag.ts';
import { explainDrag } from './surfacePoints.ts';
import { withWelded } from './welds.ts';

const canvas = document.getElementById('gpuCanvas') as HTMLCanvasElement;
const { device, context, format, adapterName, timestamps } = await initWebGPU(canvas);
const previewCanvas = document.getElementById('targetPreview') as HTMLCanvasElement;
const previewContext = (() => {
  const context = previewCanvas.getContext('webgpu');
  if (!context) throw new Error('Failed to get the Target preview WebGPU context.');
  return context;
})();
previewContext.configure({ device, format, alphaMode: 'opaque' });
let previewDepth: GPUTexture | undefined;

// debugging (debugLog.ts): every error ends up in the log; ?debug also echoes the log to the console
debugLog.echo = new URLSearchParams(location.search).has('debug');
debugLog.log('start', { version: __APP_VERSION__, adapter: adapterName });
window.addEventListener('error', (e) => debugLog.log('error', { message: e.message, at: `${e.filename}:${e.lineno}` }));
window.addEventListener('unhandledrejection', (e) => debugLog.log('error', { message: errorMessage(e.reason) }));
device.addEventListener('uncapturederror', (e) => {
  const message = (e as GPUUncapturedErrorEvent).error.message;
  debugLog.log('error', { gpu: true, message });
  console.error(`WebGPU error: ${message}`);
});

// ---------------------------------------------------------
// Depth buffer and camera
// ---------------------------------------------------------

let depthTexture: GPUTexture | undefined;

function getDepthTexture(): GPUTexture {
  if (depthTexture && depthTexture.width === canvas.width && depthTexture.height === canvas.height) {
    return depthTexture;
  }
  depthTexture?.destroy();
  depthTexture = device.createTexture({
    size: [canvas.width, canvas.height],
    format: 'depth24plus',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  return depthTexture;
}

// far enough back that both surfaces (together about 5 wide) fit across the view;
// a narrow window needs a larger distance (fovY = 45 degrees, as in the camera)
function startDistance(): number {
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  return Math.max(5, 3.4 / (Math.tan(Math.PI / 8) * Math.min(aspect, 1.6)));
}

const camera = new ArcballCamera(canvas, {
  target: [TARGET_OFFSET / 2, 0, 0], // between the two surfaces
  distance: startDistance(),
  orientation: quat.fromAxisAngle([1, 0, 0], (50 * Math.PI) / 180),
});

const cameraData = new Float32Array(24);
const cameraBuffer = device.createBuffer({
  label: 'camera',
  size: cameraData.byteLength,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
const previewCameraBuffer = device.createBuffer({
  label: 'Target preview camera',
  size: cameraData.byteLength,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});

// ---------------------------------------------------------
// Pipelines (shared by both surfaces, independent of the Layout)
// ---------------------------------------------------------

const tessellatePipeline = createTessellatePipeline(device);

const surfaceModule = device.createShaderModule({ label: 'surface', code: surfaceCode });
// two pipelines from the same shader: the plain surface, and the Learner surface with the heatmap
// plus a see-through one for the Target lying over the Learner surface in the Hand-in animation
function surfacePipelineWith(fragment: 'fs_main' | 'fs_heat' | 'fs_ghost' | 'fs_wire' | 'fs_zebra'): GPURenderPipeline {
  const ghost = fragment === 'fs_ghost';
  const wire = fragment === 'fs_wire';
  return device.createRenderPipeline({
    label: { fs_main: 'surface', fs_heat: 'surface with heatmap', fs_ghost: 'see-through surface', fs_wire: 'tessellation edges', fs_zebra: 'zebra stripes' }[fragment],
    layout: 'auto',
    vertex: {
      module: surfaceModule,
      entryPoint: wire ? 'vs_wire' : 'vs_main',
      buffers: [
        { arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }, // positions (and u)
        { arrayStride: 16, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x4' }] }, // normals (and v)
      ],
    },
    fragment: {
      module: surfaceModule,
      entryPoint: fragment,
      targets: [ghost || wire
        ? { format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }
        : { format }],
    },
    primitive: { topology: wire ? 'line-list' : 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: !ghost && !wire,
      depthCompare: wire || ghost ? 'less-equal' : 'less', depthBias: ghost ? -1 : 0 },
  });
}
const surfacePipeline = surfacePipelineWith('fs_main');
const surfaceHeatPipeline = surfacePipelineWith('fs_heat');
const surfaceGhostPipeline = surfacePipelineWith('fs_ghost');
const surfaceWirePipeline = surfacePipelineWith('fs_wire');
const surfaceZebraPipeline = surfacePipelineWith('fs_zebra');

// the ghost of the Learner surface before a change (ghost.ts): see-through, a third vertex buffer brings the
// current surface's positions; one pipeline in front of the current surface, a fainter one behind it
function beforePipeline(behind: boolean): GPURenderPipeline {
  const positions = (shaderLocation: number) => ({ arrayStride: 16, attributes: [{ shaderLocation, offset: 0, format: 'float32x4' as const }] });
  return device.createRenderPipeline({
    label: behind ? 'ghost behind' : 'ghost',
    layout: 'auto',
    vertex: { module: surfaceModule, entryPoint: 'vs_before', buffers: [positions(0), positions(1), positions(2)] },
    fragment: {
      module: surfaceModule, entryPoint: 'fs_before', constants: { BEHIND: behind ? 1 : 0 },
      targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: behind ? 'greater' : 'less-equal' },
  });
}

const pointsModule = device.createShaderModule({ label: 'points', code: pointsCode });
const pointsPipeline = device.createRenderPipeline({
  label: 'control points',
  layout: 'auto',
  vertex: { module: pointsModule, entryPoint: 'vs_main' },
  fragment: { module: pointsModule, entryPoint: 'fs_main', targets: [{ format }] },
  primitive: { topology: 'triangle-list' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
});

// red line from each point down to z = 0 (the starting height)
const stemsModule = device.createShaderModule({ label: 'stems', code: stemsCode });
const stemsPipeline = device.createRenderPipeline({
  label: 'stems',
  layout: 'auto',
  vertex: { module: stemsModule, entryPoint: 'vs_main' },
  fragment: { module: stemsModule, entryPoint: 'fs_main', targets: [{ format }] },
  primitive: { topology: 'line-list' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
});

// dashed lines between neighbouring control points, drawn on top like the points
// (at the start they lie exactly in the surface, a depth test would flicker)
const polygonModule = device.createShaderModule({ label: 'polygon', code: polygonCode });
const polygonPipeline = device.createRenderPipeline({
  label: 'control polygon',
  layout: 'auto',
  vertex: { module: polygonModule, entryPoint: 'vs_main' },
  fragment: { module: polygonModule, entryPoint: 'fs_main', targets: [{ format }] },
  primitive: { topology: 'line-list' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
});

const gizmoModule = device.createShaderModule({ label: 'gizmo', code: gizmoCode });
const gizmoPipeline = device.createRenderPipeline({
  label: 'gizmo',
  layout: 'auto',
  vertex: { module: gizmoModule, entryPoint: 'vs_main' },
  fragment: { module: gizmoModule, entryPoint: 'fs_main', targets: [{ format }] },
  primitive: { topology: 'triangle-list' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
});

// walkers: two pipelines from the same shader, for the parts in front of and behind the surface
const curvesModule = device.createShaderModule({ label: 'curves', code: curvesCode });
function curvesPipeline(hidden: boolean): GPURenderPipeline {
  return device.createRenderPipeline({
    label: hidden ? 'curves behind' : 'curves',
    layout: 'auto',
    vertex: { module: curvesModule, entryPoint: 'vs_main' },
    fragment: { module: curvesModule, entryPoint: 'fs_main', targets: [{ format }], constants: { HIDDEN: hidden ? 1 : 0 } },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: hidden ? 'greater' : 'less-equal' },
  });
}
const curvesFrontPipeline = curvesPipeline(false);
const curvesBehindPipeline = curvesPipeline(true);

const pipelines: SurfacePipelines = {
  tessellate: tessellatePipeline,
  surface: surfacePipeline,
  surfaceHeat: surfaceHeatPipeline,
  surfaceGhost: surfaceGhostPipeline,
  surfaceZebra: surfaceZebraPipeline,
  surfaceWire: surfaceWirePipeline,
  before: beforePipeline(false),
  beforeBehind: beforePipeline(true),
  points: pointsPipeline,
  polygon: polygonPipeline,
  stems: stemsPipeline,
};

// per surface: its colour and its model matrix (Surface in surface.wgsl); the matrix only moves in the Hand-in animation
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
// highlighted regions of the parameter square (Surface.explain and Surface.influence in surface.wgsl)
const NO_REGION = [1, 0, 1, 0, 0, 0, 0, 0];
const EXPLAIN_OFFSET = 80, INFLUENCE_OFFSET = 112;
function writeRegion(buffer: GPUBuffer, offset: number, r: Region | undefined) {
  device.queue.writeBuffer(buffer, offset, new Float32Array(r ? [r.u0, r.u1, r.v0, r.v1, r.peakU, r.peakV, 0, 0] : NO_REGION));
}
function colorBuffer(label: string, rgb: [number, number, number]): GPUBuffer {
  const buffer = device.createBuffer({ label, size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, new Float32Array([...rgb, 1, ...IDENTITY, ...NO_REGION, ...NO_REGION]));
  return buffer;
}
const learnerColorBuffer = colorBuffer('learner colour', LEARNER_COLOUR);
const targetColorBuffer = colorBuffer('target colour', [0.85, 0.58, 0.38]);
const previewColorBuffer = colorBuffer('Target preview colour', [0.85, 0.58, 0.38]);
const ghostColorBuffer = colorBuffer('ghost colour', [0.82, 0.84, 0.88]); // neutral grey; alpha = how strongly it shows

// ---------------------------------------------------------
// Buffers that don't depend on the Layout
// ---------------------------------------------------------

// flags for points.wgsl: 1 = selected, 2 = active at the current (u, v)
const FLAG_SELECTED = 1;
const FLAG_ACTIVE = 2;
const FLAG_MARKER = 4;
const FLAG_EXPLAIN = 32;
const FLAG_SURFACE = 64;

// the surface point S(u, v) of the parameter space view, drawn like a control point
const markerData = new Float32Array(4);
const markerBuffer = device.createBuffer({
  label: 'marker',
  size: markerData.byteLength,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
const markerFlagBuffer = device.createBuffer({
  label: 'marker flag',
  size: 4,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(markerFlagBuffer, 0, new Uint32Array([FLAG_MARKER]));
const markerBindGroup = device.createBindGroup({
  layout: pointsPipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: { buffer: cameraBuffer } },
    { binding: 1, resource: { buffer: markerBuffer } },
    { binding: 2, resource: { buffer: markerFlagBuffer } },
  ],
});

// the Surface points of Explore (surfacePointDrag.ts), drawn like control points too
const surfaceMarkerData = new Float32Array(MAX_SURFACE_POINTS * 4);
const surfaceMarkerFlags = new Uint32Array(MAX_SURFACE_POINTS);
const surfaceMarkerBuffer = device.createBuffer({
  label: 'surface points',
  size: surfaceMarkerData.byteLength,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
const surfaceFlagBuffer = device.createBuffer({
  label: 'surface point flags',
  size: surfaceMarkerFlags.byteLength,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
const surfaceMarkerBindGroup = device.createBindGroup({
  layout: pointsPipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: { buffer: cameraBuffer } },
    { binding: 1, resource: { buffer: surfaceMarkerBuffer } },
    { binding: 2, resource: { buffer: surfaceFlagBuffer } },
  ],
});

// walkers (slide 26): line segments of the curves (fixed size), and one dot per row of control points (per Layout)
const walkerSegmentBuffer = device.createBuffer({
  label: 'walker segments',
  size: MAX_SEGMENTS * SEGMENT_FLOATS * 4,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
let walkerSegmentCount = 0;
// 'auto' layouts belong to one pipeline, so each curves pipeline gets its own bind group
const curvesBindGroups = [curvesFrontPipeline, curvesBehindPipeline].map((pipeline) => device.createBindGroup({
  layout: pipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: { buffer: cameraBuffer } },
    { binding: 1, resource: { buffer: walkerSegmentBuffer } },
  ],
}));

// the three arrows at the selection (struct Gizmo in gizmo.wgsl: origin, size, axis)
const gizmoData = new ArrayBuffer(32);
const gizmoFloats = new Float32Array(gizmoData);
const gizmoInts = new Int32Array(gizmoData);
const gizmoBuffer = device.createBuffer({
  label: 'gizmo',
  size: gizmoData.byteLength,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
const gizmoBindGroup = device.createBindGroup({
  layout: gizmoPipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: { buffer: cameraBuffer } },
    { binding: 1, resource: { buffer: gizmoBuffer } },
  ],
});

// the arrows at the selected Surface points: a second Gizmo, since both selections can have arrows
const surfaceGizmoBuffer = device.createBuffer({
  label: 'surface gizmo',
  size: gizmoData.byteLength,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
const surfaceGizmoBindGroup = device.createBindGroup({
  layout: gizmoPipeline.getBindGroupLayout(0),
  entries: [
    { binding: 0, resource: { buffer: cameraBuffer } },
    { binding: 1, resource: { buffer: surfaceGizmoBuffer } },
  ],
});

// ---------------------------------------------------------
// Grading: the Shape distance on its own error grid, measured only after the net changed (grader.ts)
// ---------------------------------------------------------

const grader = new Grader(device, tessellatePipeline);
const distanceInfo = document.getElementById('distanceInfo') as HTMLParagraphElement;
const errorResSelect = document.getElementById('errorRes') as HTMLSelectElement;
errorResSelect.addEventListener('change', () => {
  grader.resolution = Number(errorResSelect.value);
  lastMeasurement = undefined;
  gradeCurrent = false;
  updateExplain();
  updateOverlayNotice();
});
// the grader: switching it also picks its error grid (64 for nearest point, 128 for the same grid point)
// 'nearest-aligned' refines the best fit using nearest points
const metricSelect = document.getElementById('metric') as HTMLSelectElement;
const syncGraderControls = () => {
  metricSelect.value = grader.align ? (grader.metric === 'paired' ? 'aligned' : 'nearest-aligned') : grader.metric;
  errorResSelect.value = String(grader.resolution);
};
syncGraderControls();
metricSelect.addEventListener('change', () => {
  const choice = metricSelect.value;
  grader.align = choice === 'aligned' || choice === 'nearest-aligned';
  grader.metric = (choice === 'aligned' ? 'paired' : choice === 'nearest-aligned' ? 'nearest' : choice) as Metric;
  lastMeasurement = undefined;
  gradeCurrent = false;
  updateExplain();
  updateOverlayNotice();
  errorResSelect.value = String(grader.resolution);
  debugLog.log('grader', { metric: grader.metric, align: grader.align, res: grader.resolution });
});
grader.onError = (e) => {
  distanceInfo.textContent = `Error pass failed: ${errorMessage(e)}`;
  debugLog.log('error', { in: 'error pass', message: errorMessage(e) });
};
let lastMeasurement: Measurement | undefined;
grader.onMeasured = (m) => {
  if (m.grade && m.starMarks) taskPanel.show(m.grade, m.starMarks);
  setHeatScale(m.heat);
  heatLegend.setScale(m.heat, m.distance.diagonal);
  showMeasurement(m);
  // a drag measures many times: the log gets an entry when the Stars change, the report the last one
  if (m.grade && m.grade.stars !== lastMeasurement?.grade?.stars) {
    debugLog.log('measure', { stars: m.grade.stars, match: round(m.grade.match), rms: m.distance.rms, hausdorff: m.distance.hausdorff });
  }
  lastMeasurement = m;
  gradeCurrent = true;
  updateExplain();
  updateOverlayNotice();
};
const round = (x: number, digits = 3) => Number(x.toFixed(digits));

// ---------------------------------------------------------
// Heatmap: the Learner surface coloured by its distance to the Target (surface.wgsl, fs_heat)
// reads the per-sample distances of the error pass straight from the GPU; its scale comes with every grade
// ---------------------------------------------------------

let showHeatmap = true;
let showZebra = false; // zebra stripes on both surfaces instead of colour and heatmap: how smooth they are
let showHeatLegend = true;
// the legend next to the 3D view explains the colours; it can be hidden (× or Display options)
const heatLegend = new HeatLegend(document.getElementById('heatLegend') as HTMLElement);
// the toolbar's bottom edge, for what sits below it (the tutorial box in game.css, the legend's explanation)
const toolbarElement = document.getElementById('toolbar') as HTMLElement;
new ResizeObserver(() => {
  document.body.style.setProperty('--toolbar-bottom', `${Math.ceil(toolbarElement.getBoundingClientRect().bottom)}px`);
}).observe(toolbarElement);
const heatParams = new ArrayBuffer(16); // struct Heat: resU, resV (u32), cold, hot (f32, world units)
const heatInts = new Uint32Array(heatParams);
const heatFloats = new Float32Array(heatParams);
const heatBuffer = device.createBuffer({ label: 'heat params', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
let heatScaleKnown = false; // only after the Level is calibrated
let heatGroup: GPUBindGroup | undefined;
let heatGroupRevision = -1;

function setHeatScale(scale: Measurement['heat']) {
  heatScaleKnown = scale !== undefined;
  if (!scale) return;
  heatFloats[2] = scale.cold;
  heatFloats[3] = scale.hot;
  device.queue.writeBuffer(heatBuffer, 0, heatParams);
}

// the bind group follows the error pass's buffers, which a new Level, Layout or grid replaces
function currentHeatGroup(): GPUBindGroup | undefined {
  if (!showHeatmap || !heatScaleKnown) return undefined;
  if (grader.heatRevision !== heatGroupRevision) {
    const source = grader.heatSource;
    if (!source) return undefined;
    heatInts[0] = source.resU;
    heatInts[1] = source.resV;
    device.queue.writeBuffer(heatBuffer, 0, heatParams);
    heatGroup = device.createBindGroup({
      layout: surfaceHeatPipeline.getBindGroupLayout(1),
      entries: [heatBuffer, source.samples, source.distances].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    heatGroupRevision = grader.heatRevision;
  }
  return heatGroup;
}

const taskPanel = new TaskPanel();
taskPanel.onHandIn = handIn;

// Hand-in: the Shape match check on the surface as it is now, shown as an animation (matchShow.ts):
// the two surfaces slide together, the learner turns into its best fit, then the Result screen.
// The GPU measures meanwhile; the animation waits for it before the best fit
interface MatchShow {
  slideStart: number;
  alignStart?: number;
  fit?: BestFit;
  explosion?: TriangleBurst;
  explosionStart?: number;
}
let matchShow: MatchShow | null = null;
const matchStatus = document.getElementById('matchStatus') as HTMLElement;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function setMatchStatus(text: string) {
  matchStatus.textContent = text;
  matchStatus.hidden = text === '';
}

// back to the Workbench: both surfaces where they belong
function endMatchShow() {
  matchShow?.explosion?.stop();
  matchShow = null;
  device.queue.writeBuffer(learnerColorBuffer, 16, IDENTITY);
  device.queue.writeBuffer(targetColorBuffer, 16, IDENTITY);
}

async function handIn() {
  if (matchShow) return;
  const motion = !reducedMotion();
  taskPanel.setChecking(true);
  document.body.classList.add('matching'); // no editing while the shapes move
  matchShow = { slideStart: performance.now() - (motion ? 0 : SLIDE_MS) };
  try {
    const checking = grader.check();
    setMatchStatus('Moving the shapes together…');
    await wait(motion ? SLIDE_MS : 0);
    setMatchStatus('Finding the best fit…');
    const { grade, distance } = await checking;
    matchShow.fit = distance.fit;
    matchShow.alignStart = performance.now() - (motion ? 0 : ALIGN_MS);
    await wait(motion ? ALIGN_MS : 0);
    setMatchStatus(`Match ${grade.match.toFixed(1)} %`);
    await wait(motion ? HOLD_MS : 0);
    if (motion && grade.stars >= 2) {
      const models = showModels(1, 1, distance.fit, TARGET_OFFSET);
      const bounds = targetBounds(task.target);
      matchShow.explosion = new TriangleBurst(device, format, cameraBuffer, [
        { grid: learner!.grid, model: models.learner, color: LEARNER_COLOUR },
        { grid: target!.grid, model: models.target, color: [0.85, 0.58, 0.38] },
      ], [bounds.centre[0] + TARGET_OFFSET / 2, bounds.centre[1], bounds.centre[2]], bounds.radius);
      matchShow.explosionStart = performance.now();
      await wait(BURST_MS);
    }
    matchShow.explosion?.stop();
    tutorial.action('hand-in');
    game.handIn(task, grade);
  } catch (e) {
    endMatchShow();
    distanceInfo.textContent = `The shape check failed: ${errorMessage(e)}`;
    debugLog.log('error', { in: 'hand-in', message: errorMessage(e) });
  } finally {
    setMatchStatus('');
    document.body.classList.remove('matching');
    taskPanel.setChecking(false);
  }
}

// developer readout: the raw numbers behind the Match meter
function showMeasurement({ distance: d, grade, calibration, ms }: Measurement) {
  const percent = (x: number, digits: number) => `${(100 * x).toFixed(digits)} %`;
  const graded = grade && calibration
    ? `${grade.stars}★, Match ${grade.match.toFixed(1)} %, τ ${percent(calibration.tolerance, 3)}. `
    : 'Calibrating… ';
  distanceInfo.textContent = `${graded}RMS ${percent(d.rms, 3)}, Hausdorff ${percent(d.hausdorff, 2)} of the diagonal `
    + `(${grader.metric === 'paired' ? 'same grid point' : 'nearest point'}${grader.align ? ', lined up' : ''}, error grid ${d.res}, ${ms.toFixed(1)} ms round trip)`;
}

// ---------------------------------------------------------
// The Task and the two surfaces (rebuilt by loadTask and setLearner)
// ---------------------------------------------------------

const tasks = allTasks();
// developer shortcut: ?task=<id> opens that Task on the Workbench, past the Title and the locks
const requested = tasks.find((t) => t.id === new URLSearchParams(location.search).get('task'));
let task: Task = requested ?? tasks[0];

let net: ControlNet = cloneNet(task.start); // the Learner surface
let learner: SurfaceGpu | undefined;
let target: SurfaceGpu | undefined;
let previewTarget: SurfaceGpu | undefined;
let before: SurfaceGpu | undefined; // the ghost: the Learner surface before the current change (ghost.ts)
let previewBounds = targetBounds(task.target);
let flagData = new Uint32Array(0);
let walkerPointBuffer: GPUBuffer | undefined;
let walkerFlagBuffer: GPUBuffer | undefined;
let walkerPointsBindGroup: GPUBindGroup | undefined;

// ---------------------------------------------------------
// Editing: selection, moving, weights, undo
// ---------------------------------------------------------

let showPoints = true;    // the learner's control points and their stems
let showPolygon = true;
let showMath = false;  // formula section expanded
let showSolution = false; // control points of the target
let showWalkers = false;  // row curves, walkers and iso-curve at the current (u, v)
let showMarker = true;    // the pink dot S(u, v) on the surface
let showInfluence = true; // the selected control point's region, shaded cyan on the surface
let showGhost = true; // the surface before a point move or weight change, faint, fading out afterwards
let ghostTaken = false; // a ghost was taken and has not faded out yet
let ghostEndedAt: number | undefined; // when its change ended; undefined while it goes on
let influencePaused = false; // while the ghost shows, the Influence shading is paused: both mark the same region
let showTessellation = false;
let showOverlay = false;
let showPreview = false;  // true: the Target only in the corner window; false: side by side in the 3D view
let gradeCurrent = false;
let explainVisible = false;
let explainIndex: number | undefined;
const explainBox = document.getElementById('explainBox') as HTMLElement;
const explainAction = document.getElementById('explainAction') as HTMLElement;
const explainWhy = document.getElementById('explainWhy') as HTMLElement;
const explainSelect = document.getElementById('explainSelect') as HTMLButtonElement;
const overlayNotice = document.getElementById('overlayNotice') as HTMLElement;
const panelTabs = new PanelTabs(document.getElementById('panelTabs') as HTMLElement);

const undoSteps = new History();

const undoButton = document.getElementById('undo') as HTMLButtonElement;
const redoButton = document.getElementById('redo') as HTMLButtonElement;
function updateHistoryButtons() {
  undoButton.disabled = !undoSteps.canUndo;
  redoButton.disabled = !undoSteps.canRedo;
}
const selectionInfo = document.getElementById('selectionInfo') as HTMLParagraphElement;
const weightSlider = document.getElementById('weight') as HTMLInputElement;
const weightNumber = document.getElementById('weightNumber') as HTMLInputElement;

// ---------------------------------------------------------
// Context bar: next to the selected control points (index.html #contextBar), placed every frame
// ---------------------------------------------------------

const contextBar = document.getElementById('contextBar') as HTMLElement;
const ctxName = document.getElementById('ctxName') as HTMLElement;
const ctxWeight = document.getElementById('ctxWeight') as HTMLInputElement;
const ctxWeightSlider = document.getElementById('ctxWeightSlider') as HTMLInputElement;
const ctxWeightSliderRow = document.getElementById('ctxWeightSliderRow') as HTMLElement;
const ctxWeightNote = document.getElementById('ctxWeightNote') as HTMLElement;
const ctxWeightLabel = document.getElementById('ctxWeightLabel') as HTMLElement;
document.getElementById('ctxClear')!.addEventListener('click', () => dragger.clear());
document.getElementById('ctxShape')!.addEventListener('click', () => panelTabs.show('shape'));

// what the bar says and offers; called whenever the selection or the Level changes (updateWeightPanel)
function updateContextBar(selected: number[]) {
  if (selected.length === 0) return;
  if (selected.length === 1) {
    const k = selected[0];
    ctxName.textContent = `P(${k % net.countU}, ${Math.floor(k / net.countU)})`;
  } else {
    ctxName.textContent = `${selected.length} points`;
  }
  ctxWeightLabel.hidden = ctxWeightSliderRow.hidden = !task.tools.weights;
}

// where the bar goes: above and to the right of the selection's centre, kept inside the 3D view;
// the grip (index.html .ctx-grip) moves it, and it keeps that place next to the selection while the view moves
const CONTEXT_OFFSET = { x: 24, y: -90 }; // the bar's bottom stays about 18 px above the selection, clear of the arrows
const contextOffset = { ...CONTEXT_OFFSET };
let contextAnchor: [number, number] | null = null;
let gripDrag: { pointerId: number; x: number; y: number; left: number; top: number } | null = null;
function placeContextBar() {
  const anchor = visibleSelection().size > 0 ? dragger.screenCentre() : null;
  const show = anchor !== null && !matchShow;
  if (contextBar.hidden === show) contextBar.hidden = !show;
  contextAnchor = show ? anchor : null;
  if (!anchor || !show) return;
  const view = canvas.getBoundingClientRect();
  const w = contextBar.offsetWidth, h = contextBar.offsetHeight;
  const x = Math.min(Math.max(anchor[0] + contextOffset.x, view.left + 8), view.right - w - 8);
  const y = Math.min(Math.max(anchor[1] + contextOffset.y, view.top + 64), view.bottom - h - 8);
  contextBar.style.left = `${Math.round(x)}px`;
  contextBar.style.top = `${Math.round(y)}px`;
}
const ctxGrip = document.getElementById('ctxGrip') as HTMLElement;
ctxGrip.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !contextAnchor) return;
  e.preventDefault(); // no text selection while dragging
  ctxGrip.setPointerCapture(e.pointerId);
  const r = contextBar.getBoundingClientRect();
  gripDrag = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top };
  contextBar.classList.add('dragging');
});
ctxGrip.addEventListener('pointermove', (e) => {
  if (!gripDrag || e.pointerId !== gripDrag.pointerId || !contextAnchor) return;
  contextOffset.x = gripDrag.left + e.clientX - gripDrag.x - contextAnchor[0];
  contextOffset.y = gripDrag.top + e.clientY - gripDrag.y - contextAnchor[1];
  placeContextBar();
});
const endGripDrag = (e: PointerEvent) => {
  if (!gripDrag || e.pointerId !== gripDrag.pointerId) return;
  gripDrag = null;
  contextBar.classList.remove('dragging');
  // keep where it actually is: a drag past the edge of the view leaves no invisible extra offset
  if (contextAnchor) {
    const r = contextBar.getBoundingClientRect();
    contextOffset.x = r.left - contextAnchor[0];
    contextOffset.y = r.top - contextAnchor[1];
  }
};
ctxGrip.addEventListener('pointerup', endGripDrag);
ctxGrip.addEventListener('pointercancel', endGripDrag);
const paramPanel = document.getElementById('paramPanel') as HTMLDetailsElement;
const mathPanel = document.getElementById('mathPanel') as HTMLDetailsElement;
const mathValues = document.getElementById('mathValues') as HTMLElement;

const dragger = new PointDragger(canvas, camera, net, {
  onSelect: () => {
    selectionChanged();
    if (dragger.selected.size > 0) tutorial.action('select');
    if (dragger.selected.size > 1) tutorial.action('select-several');
  },
  onBeginEdit: () => beginEdit('drag', { points: [...dragger.selected] }),
  onEdit: () => { pointsChanged(); tutorial.action('move'); },
});
const paramView = new ParamSpaceView(document.getElementById('uvCanvas') as HTMLCanvasElement, net, uvChanged);

// Explore: Surface points, clicked on the surface and dragged with arrows; the pink dot follows the selected one
const surfaceInfo = document.getElementById('surfaceInfo') as HTMLElement;
const surfaceExplain = document.getElementById('surfaceExplain') as HTMLElement;
const surfaceRemove = document.getElementById('surfaceRemove') as HTMLButtonElement;
const surfaceDragger = new SurfacePointDragger(canvas, camera, net, dragger, {
  onChange: () => {
    const uv = surfaceDragger.current();
    if (uv) {
      paramView.u = uv.u;
      paramView.v = uv.v;
      uvChanged();
    }
    surfaceExplain.textContent = '';
    updateSurfacePoints();
  },
  onBeginEdit: () => beginEdit('surface-drag', { surfacePoints: surfaceDragger.points.length, weights: surfaceDragger.weights }),
  onEdit: (result, start, fixed) => {
    pointsChanged();
    surfaceExplain.textContent = explainDrag(net, result, surfaceDragger.weights ? 'weights' : 'positions', start, fixed);
  },
});
dragger.other = surfaceDragger;
surfaceRemove.addEventListener('click', () => surfaceDragger.removeAll());

// the markers, their dots in the parameter space and the panel text; after every change of the surface too
function updateSurfacePoints() {
  const positions = surfaceDragger.positions();
  positions.forEach((p, i) => {
    surfaceMarkerData.set([...p, 1], i * 4);
    surfaceMarkerFlags[i] = FLAG_SURFACE | (surfaceDragger.selected.has(i) ? FLAG_SELECTED : 0);
  });
  if (positions.length > 0) {
    device.queue.writeBuffer(surfaceMarkerBuffer, 0, surfaceMarkerData, 0, positions.length * 4);
    device.queue.writeBuffer(surfaceFlagBuffer, 0, surfaceMarkerFlags, 0, positions.length);
  }
  paramView.marks = surfaceDragger.points;
  paramView.draw();
  const n = positions.length, selected = surfaceDragger.selected.size;
  surfaceRemove.disabled = n === 0;
  const changes = surfaceDragger.weights ? 'the weights of its control points change' : 'its control points move';
  surfaceInfo.textContent = n === 0
    ? 'Click the surface to place a Surface point.'
    : `${n} Surface point${n === 1 ? '' : 's'}, ${selected} selected. Drag an arrow: ${changes} so it follows; `
      + `the other Surface points stay fixed.`;
}

// Explore: the control points that make up S(u, v), with their shares; a row selects its point
const contribPanel = document.getElementById('contribPanel') as HTMLDetailsElement;
const contribList = document.getElementById('contribList') as HTMLOListElement;
const contribSum = document.getElementById('contribSum') as HTMLElement;
const heightSumBox = document.getElementById('heightSum') as HTMLElement;
const influenceInfo = document.getElementById('influenceInfo') as HTMLElement;
function updateContributions() {
  const all = contributions(net, paramView.u, paramView.v);
  const sum = all.reduce((t, c) => t + c.share, 0);
  contribSum.textContent = `${all.length} control points reach S(${paramView.u.toFixed(2)}, ${paramView.v.toFixed(2)}); their shares add up to ${sum.toFixed(3)}.`;
  const selected = visibleSelection();
  contribList.replaceChildren(...all.map((c) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.index = String(c.index);
    button.setAttribute('aria-pressed', String(selected.has(c.index)));
    button.title = `Select ${pointName(net, c.index)}`;
    const name = document.createElement('span');
    name.textContent = pointName(net, c.index);
    const bar = document.createElement('span');
    bar.className = 'contrib-bar';
    bar.style.width = `${(100 * c.share / all[0].share).toFixed(1)}%`;
    const share = document.createElement('span');
    share.textContent = `${(100 * c.share).toFixed(1)} %`;
    const weight = document.createElement('span');
    weight.className = 'muted';
    weight.textContent = `w ${c.weight.toFixed(2)}`;
    button.append(name, bar, share, weight);
    row.append(button);
    return row;
  }));
  updateHeightSum(all, selected);
}

// the height of S(u, v) written out: z = R · z_k + … ; with one control point selected, what moving it does here
const HEIGHT_MOVE = 0.1;
function updateHeightSum(all: ReturnType<typeof contributions>, selected: Set<number>) {
  const s = heightSum(net, all);
  const el = (tag: string, className: string, text = '') => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const one = selected.size === 1 ? [...selected][0] : undefined;
  const line = el('div', 'sum-line');
  line.append('z = ');
  s.terms.forEach((t, i) => {
    if (i > 0) line.append(' + ');
    const term = el('span', t.index === one ? 'term selected' : 'term');
    term.title = pointName(net, t.index);
    term.append(el('span', 'share', t.share.toFixed(3)), ` · ${t.z.toFixed(2)}`);
    line.append(term);
  });
  const extra: string[] = [];
  if (s.restCount > 0) extra.push(`${s.restCount} more (${s.restSum.toFixed(3)})`);
  if (s.zeroCount > 0) extra.push(`${s.zeroCount} ${s.zeroCount === 1 ? 'point' : 'points'} at height 0`);
  if (s.terms.length === 0) line.append(`0 · … (all ${s.zeroCount} points at height 0)`);
  else if (extra.length > 0) line.append(' ', el('span', 'muted', `+ ${extra.join(' + ')}`));
  line.append(' = ', el('b', '', s.total.toFixed(3)));

  const children: HTMLElement[] = [el('h4', '', 'Height of S(u, v)'),
    el('p', 'muted', 'Each control point\'s height times its share R, added up:'), line];
  if (one !== undefined) {
    const share = all.find((c) => c.index === one)?.share ?? 0;
    const move = el('p', 'move');
    if (share > 0) {
      move.append('Moving ', el('b', '', pointName(net, one)), ` up by ${HEIGHT_MOVE.toFixed(2)} raises this point by R · ${HEIGHT_MOVE.toFixed(2)} = `,
        el('b', '', (share * HEIGHT_MOVE).toFixed(3)), '.');
    } else {
      move.append(el('b', '', pointName(net, one)), ' has share R = 0 here: moving it does not change this point at all (local support).');
    }
    children.push(move);
  }
  heightSumBox.replaceChildren(...children);
}
// selects these control points (instead of the current selection) and shows them, so their arrows can be dragged;
// points welded to them (the seam twin, the rest of a collapsed cap) come along, so the surface does not tear
function selectControlPoints(indices: number[]) {
  indices = withWelded(net, indices);
  if (!showPoints) {
    pointsSwitch.checked = true;
    pointsSwitch.dispatchEvent(new Event('change'));
  }
  surfaceDragger.clearSelection(); // the arrows of selected Surface points would come first
  dragger.selected.clear();
  for (const index of indices) dragger.selected.add(index);
  selectionChanged();
  if (dragger.selected.size > 0) tutorial.action('select');
  if (dragger.selected.size > 1) tutorial.action('select-several');
  updateContributions();
}
contribList.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button');
  if (!button?.dataset.index) return;
  selectControlPoints([Number(button.dataset.index)]);
});
// Parameter space: a click on a control point's dot selects it (Shift: add it or take it out again)
paramView.onPick = (index, shift) => {
  const next = new Set(shift ? visibleSelection() : []);
  const group = withWelded(net, [index]);
  if (shift && next.has(index)) for (const k of group) next.delete(k);
  else for (const k of group) next.add(k);
  selectControlPoints([...next]);
};
explainSelect.addEventListener('click', () => {
  if (explainIndex !== undefined) selectControlPoints([explainIndex]);
});
// Parameter space: all control points that reach S(u, v) at once (share R > 0), to drag them together
document.getElementById('selectReach')!.addEventListener('click', () => {
  selectControlPoints(contributions(net, paramView.u, paramView.v).map((c) => c.index));
});
contribPanel.addEventListener('toggle', () => updateMath());

// Explore: "predict, then try", small questions answered on the learner's own surface (practice.ts)
const tryPrompt = document.getElementById('tryPrompt') as HTMLElement;
const tryChoices = document.getElementById('tryChoices') as HTMLElement;
const tryFeedback = document.getElementById('tryFeedback') as HTMLElement;
let question: Question | undefined;
let questionKind: QuestionKind | undefined;
function questionState() {
  return { net, u: paramView.u, v: paramView.v, selected: [...visibleSelection()] };
}
function nextQuestion() {
  const kinds = availableKinds(net, task.tools.weights);
  questionKind = kinds[(questionKind === undefined ? 0 : kinds.indexOf(questionKind) + 1) % kinds.length];
  question = makeQuestion(questionKind, questionState());
  tryPrompt.textContent = question.prompt;
  tryFeedback.textContent = '';
  tryChoices.replaceChildren(...(question.choices ?? []).map((text, i) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'tryChoice';
    radio.value = String(i);
    label.append(radio, text);
    return label;
  }));
}
document.getElementById('tryNext')!.addEventListener('click', nextQuestion);
// a new Level (or Layout) starts the questions again: the old points may not exist any more
function restartQuestions() {
  questionKind = undefined;
  question = undefined;
  nextQuestion();
}
document.getElementById('tryCheck')!.addEventListener('click', () => {
  if (!question) return;
  const picked = tryChoices.querySelector<HTMLInputElement>('input:checked');
  if (question.choices && !picked) {
    tryFeedback.textContent = 'Choose an answer first.';
    return;
  }
  const result = checkQuestion(question, questionState(), picked ? Number(picked.value) : undefined);
  tryFeedback.textContent = `${result.correct ? '✅' : '❌'} ${result.feedback}`;
  debugLog.log('question', { kind: question.kind, correct: result.correct });
});

// partition of unity: one plot per parameter direction; dragging in it moves u or v
const partitionPanel = document.getElementById('partitionPanel') as HTMLDetailsElement;
const partitionU = new PartitionView(document.getElementById('partitionU') as HTMLCanvasElement, 'u',
  net.countU, net.p, net.knotsU, (u) => { paramView.u = u; paramView.draw(); uvChanged(); });
const partitionV = new PartitionView(document.getElementById('partitionV') as HTMLCanvasElement, 'v',
  net.countV, net.q, net.knotsV, (v) => { paramView.v = v; paramView.draw(); uvChanged(); });

// back to the centre of the parameter square
document.getElementById('resetUV')!.addEventListener('click', () => {
  paramView.u = 0.5;
  paramView.v = 0.5;
  paramView.draw();
  uvChanged(); // marker, active points, partition plots, formulas and the knot value follow (u, v)
});

// the selection stays while the points are hidden, but it is only shown (and editable) while they are visible
const NO_SELECTION = new Set<number>();
function visibleSelection(): Set<number> {
  return showPoints ? dragger.selected : NO_SELECTION;
}

// call before every change of the control points, so it can be undone
function beginEdit(kind: string, data?: Record<string, unknown>) {
  debugLog.log('edit', { kind, ...data });
  // the ghost: a copy of the surface as it is now, before the change (the same moment as the undo snapshot)
  if (leavesGhost(kind)) {
    before!.uploadPoints(net.points);
    ghostTaken = true;
    ghostEndedAt = undefined;
  } else {
    ghostTaken = false;
  }
  undoSteps.push(net);
  updateHistoryButtons(); // a new change: nothing left to redo
}

// call after every change of the control points
function pointsChanged() {
  learner!.uploadPoints(net.points);
  grader.learnerPointsChanged(net.points);
  gradeCurrent = false;
  updateMath();
  updateWeightPanel();
  updateExplain();
}

function selectionChanged() {
  uploadFlags();
  updateWeightPanel();
  if (contribPanel.open && exploreVisible()) updateContributions(); // the selected row and its term in the height sum
}

// S(u, v) on the CPU: for the marker, the active control points and the formula panel
let surfaceEval = evaluate(net, paramView.u, paramView.v);
function updateMath() {
  surfaceEval = evaluate(net, paramView.u, paramView.v);
  if (partitionPanel.open && exploreVisible()) {
    partitionU.t = paramView.u;
    partitionV.t = paramView.v;
    partitionU.draw();
    partitionV.draw();
  }
  markerData.set([...surfaceEval.point, 1]);
  device.queue.writeBuffer(markerBuffer, 0, markerData);
  uploadFlags();
  if (showMath && exploreVisible()) updateMathPanel(mathValues, net, surfaceEval);
  if (contribPanel.open && exploreVisible()) updateContributions();
  updateInfluenceInfo();
  if (showWalkers) uploadWalkers();
  updateSurfacePoints();
}

// the walkers depend on the control points and on (u, v), so they are rebuilt with the math
function uploadWalkers() {
  const walkers = buildWalkers(net, paramView.u, paramView.v);
  walkerSegmentCount = walkers.segmentCount;
  device.queue.writeBuffer(walkerSegmentBuffer, 0, walkers.segments, 0, walkerSegmentCount * SEGMENT_FLOATS);
  device.queue.writeBuffer(walkerPointBuffer!, 0, walkers.points);
  device.queue.writeBuffer(walkerFlagBuffer!, 0, walkers.flags);
}

function uploadFlags() {
  flagData.fill(0);
  for (const k of visibleSelection()) flagData[k] |= FLAG_SELECTED;
  if (explainIndex !== undefined) flagData[explainIndex] |= FLAG_EXPLAIN;
  // the awake control points belong to the surface point: marked only while it is shown
  if (showMarker) {
    for (let l = 0; l <= net.q; l++) {
      for (let k = 0; k <= net.p; k++) {
        flagData[(surfaceEval.spanV - net.q + l) * net.countU + surfaceEval.spanU - net.p + k] |= FLAG_ACTIVE;
      }
    }
  }
  learner!.uploadFlags(flagData);
  // the same marks in the parameter space
  paramView.selected = visibleSelection();
  paramView.highlight = explainIndex;
  paramView.draw();
}

// the Explanation (explain.ts): refreshed after every edit while it is shown
function updateExplain() {
  if (!explainVisible) return;
  explainIndex = undefined;
  let region: Region | undefined;
  const say = (action: string, why = '') => { explainAction.textContent = action; explainWhy.textContent = why; };
  if (gradeCurrent && lastMeasurement?.grade?.stars === 3) {
    say('Your shape is close enough for three Stars.', 'Hand it in, or keep refining for a higher Match.');
  } else {
    const e = findExplanation(net, task.target, task.tools);
    if (e.kind === 'unavailable') {
      say('Explain is unavailable here.', 'The layouts of your surface and the target differ (for example after knot insertion). Undo or Reset brings the original layout back.');
    } else if (e.kind === 'none') {
      say('No single change with the tools of this Level helps noticeably.', 'Try moving several points together, or hand in.');
    } else {
      explainIndex = e.index;
      region = e.region;
      const m = lastMeasurement;
      const match = m?.grade && m.calibration
        ? { now: m.grade.match, after: matchPercent(m.grade.rms * e.rmsAfter / e.rmsBefore, m.calibration) }
        : undefined;
      const text = explanationText(net, e, match);
      say(text.action, text.why);
    }
  }
  writeRegion(learnerColorBuffer, EXPLAIN_OFFSET, region);
  paramView.region = region;
  explainSelect.hidden = explainIndex === undefined;
  if (explainIndex !== undefined) explainSelect.textContent = `Select ${pointName(net, explainIndex)}`;
  uploadFlags();
}

function hideExplain() {
  explainVisible = false;
  explainIndex = undefined;
  explainBox.hidden = true;
  writeRegion(learnerColorBuffer, EXPLAIN_OFFSET, undefined);
  paramView.region = undefined;
  paramView.highlight = undefined;
  paramView.draw();
}

function updateOverlayNotice() {
  const waiting = showOverlay && grader.align && !lastMeasurement?.distance.fit;
  overlayNotice.hidden = !waiting;
  overlayNotice.textContent = waiting ? 'Waiting for the best fit…' : '';
}

// undo and redo both replace the net by a stored one (history.ts)
function restore(stored: ControlNet) {
  ghostTaken = false; // undo and redo: a ghost of the replaced surface would only confuse
  if (sameLayout(stored, net)) {
    net.points.set(stored.points);
    updateHistoryButtons();
    pointsChanged();
  } else {
    setLearner(stored, true); // across a knot insertion: the other Layout comes back
  }
}

function undo() {
  const previous = undoSteps.undo(net);
  if (!previous) return;
  debugLog.log('edit', { kind: 'undo' });
  restore(previous);
}

function redo() {
  const next = undoSteps.redo(net);
  if (!next) return;
  debugLog.log('edit', { kind: 'redo' });
  restore(next);
}

// back to the starting Learner surface of the Task
function resetPoints() {
  if (!sameLayout(net, task.start)) { // the Layout changed (knot insertion): back to the start's Layout
    beginEdit('reset');
    setLearner(cloneNet(task.start), true);
    return;
  }
  beginEdit('reset');
  net.points.set(task.start.points);
  dragger.selected.clear();
  selectionChanged();
  pointsChanged();
}

// developer: everything someone else needs to see what happens here, as JSON on the clipboard
// (paste it into an issue or a chat); where the clipboard is blocked, it appears in a text field to copy by hand
const CLIPBOARD_TIMEOUT_MS = 1500;
async function copyDebugReport() {
  const report = buildReport({
    app: { version: __APP_VERSION__, createdAt: new Date().toISOString(), url: location.href },
    environment: { userAgent: navigator.userAgent, adapter: adapterName, screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}` },
    task: { id: task.id, title: task.title, startSeed: task.startSeed },
    learner: netToData(net),
    state: {
      camera: { view: camera.view, flipped: camera.flipped, target: [...camera.target], distance: camera.distance, orientation: [...camera.orientation] },
      switches: { showPoints, showPolygon, showSolution, showWalkers, showMarker, showHeatmap, showHeatLegend, showTessellation, showOverlay, showPreview, showGhost, showZebra },
      grader: grader.metric,
      lineUp: grader.align,
      errorGrid: grader.resolution,
      calibration: lastMeasurement?.calibration,
      lastMeasurement: lastMeasurement && { distance: lastMeasurement.distance, grade: lastMeasurement.grade },
      undoSteps: undoSteps.size,
      performance: { timestamps, evaluateMs: evaluateTimer?.stat.mean, errorMs: grader.errorTimer?.stat.mean, frameMs: frameMs.mean },
      progress: loadProgress(accountSession ?? browserStorage()),
    },
  });
  const json = JSON.stringify(report, null, 2);
  const status = document.getElementById('reportStatus')!;
  const fallback = document.getElementById('reportText') as HTMLTextAreaElement;
  // writeText can wait forever on a permission prompt: after a while the text field takes over
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('clipboard timeout')), CLIPBOARD_TIMEOUT_MS));
  try {
    await Promise.race([navigator.clipboard.writeText(json), timeout]);
    fallback.hidden = true;
    status.textContent = `Copied (${Math.round(json.length / 1024)} KB). Paste it where you need it.`;
  } catch {
    fallback.hidden = false;
    fallback.value = json;
    fallback.select();
    status.textContent = 'The browser blocked the clipboard: copy the text below by hand.';
  }
}
document.getElementById('copyReport')!.addEventListener('click', copyDebugReport);

// developer: the learner's surface becomes the Target, to try Hand in and the Result screen
document.getElementById('snapSolution')!.addEventListener('click', () => {
  if (!sameLayout(net, task.target)) return;
  beginEdit('snap to solution');
  net.points.set(task.target.points);
  pointsChanged();
});

undoButton.addEventListener('click', undo);
redoButton.addEventListener('click', redo);
document.getElementById('reset')!.addEventListener('click', resetPoints);
// the Show menu closes on a press outside it and on Escape (#14)
dismissMenusOutside([...document.querySelectorAll<HTMLDetailsElement>('details.toolbar-menu')]);

window.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement && e.target.type === 'number'; // Ctrl+Z undoes typing there
  if (matchShow) return; // the Hand-in animation is running
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    undo();
  }
  // Ctrl+Y, or Ctrl+Shift+Z as on a Mac
  const redoKey = e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z');
  if ((e.ctrlKey || e.metaKey) && redoKey && !typing) {
    e.preventDefault();
    redo();
  }
  if (e.key === 'Escape') {
    dragger.clear();
    surfaceDragger.clearSelection();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !(e.target instanceof HTMLInputElement)) surfaceDragger.removeSelected();
});

// ---------------------------------------------------------
// Weights
// ---------------------------------------------------------

// the slider is exponential (as in Shene's curve tool): it moves log(w), so the range 0.1 ... 1 gets as
// much room as 1 ... 5 and small weights like √2/2 can be set precisely; the number field stays linear
for (const slider of [weightSlider, ctxWeightSlider]) {
  slider.min = String(Math.log(WEIGHT_MIN));
  slider.max = String(Math.log(WEIGHT_MAX));
  slider.step = '0.001';
}
// a typed weight may go beyond the sliders (controlNet.ts)
for (const field of [weightNumber, ctxWeight]) {
  field.min = String(TYPED_WEIGHT_MIN);
  field.max = String(TYPED_WEIGHT_MAX);
}
// the tick "1" under the context bar's slider, where log(1) = 0 lies between log(0.1) and log(5)
(document.getElementById('ctxTickOne') as HTMLElement).style.left =
  `${(100 * -Math.log(WEIGHT_MIN) / (Math.log(WEIGHT_MAX) - Math.log(WEIGHT_MIN))).toFixed(1)}%`;
const sliderValue = (w: number) => String(Math.log(w));

// the Influence view: where the one selected control point changes the surface (local support)
function updateInfluence() {
  const selected = [...visibleSelection()];
  const k = selected.length === 1 ? selected[0] : undefined;
  writeRegion(learnerColorBuffer, INFLUENCE_OFFSET, showInfluence && !influencePaused && k !== undefined ? supportRegion(net, k) : undefined);
  updateInfluenceInfo();
}

// the selected point's region and its share in S(u, v) (Shape tab); the share changes with (u, v)
function updateInfluenceInfo() {
  const selected = [...visibleSelection()];
  influenceInfo.hidden = selected.length !== 1;
  if (selected.length !== 1) return;
  const k = selected[0];
  const r = supportRegion(net, k);
  const share = shareAt(net, k, paramView.u, paramView.v);
  const whole = r.u0 <= 0 && r.u1 >= 1 && r.v0 <= 0 && r.v1 >= 1;
  const cyan = showInfluence ? ' (cyan on your surface, strongest where it pulls hardest)' : '';
  influenceInfo.textContent = (whole
    ? `It changes the whole surface${cyan}: its basis functions N(u) N(v) are not 0 anywhere on the parameter square.`
    : `It changes the surface only for u ${r.u0.toFixed(2)}–${r.u1.toFixed(2)} and v ${r.v0.toFixed(2)}–${r.v1.toFixed(2)}${cyan}.`)
    + ` Its share in the pink dot S(${paramView.u.toFixed(2)}, ${paramView.v.toFixed(2)}): `
    + `R = ${(100 * share).toFixed(1)} %${share === 0 ? ', so it does not move that point' : ''}.`;
}

function updateWeightPanel() {
  updateInfluence();
  const selected = [...visibleSelection()];
  weightSlider.disabled = weightNumber.disabled = selected.length === 0 || !task.tools.weights;
  if (selected.length === 0) {
    selectionInfo.textContent = showPoints
      ? 'Click a control point. Shift+click adds one, Shift+drag selects with a rectangle.'
      : 'Switch Points on to pick control points.';
    weightSlider.value = sliderValue(1);
    weightNumber.value = '';
    markBeyondSlider(1);
    return;
  }
  updateContextBar(selected);
  const weights = selected.map((k) => getWeight(net, k));
  if (selected.length === 1) {
    const k = selected[0];
    const [x, y, z] = getPoint(net, k).map((c) => c.toFixed(2));
    selectionInfo.textContent = `P(${k % net.countU}, ${Math.floor(k / net.countU)}) at (${x}, ${y}, ${z})`;
  } else {
    const same = weights.every((w) => Math.abs(w - weights[0]) < 1e-6);
    selectionInfo.textContent = `${selected.length} points selected` + (same ? '' : ', with different weights');
  }
  weightSlider.value = ctxWeightSlider.value = sliderValue(weights[0]);
  if (document.activeElement !== weightNumber) weightNumber.value = weights[0].toFixed(3); // don't overwrite while typing
  if (document.activeElement !== ctxWeight) ctxWeight.value = weights[0].toFixed(3);
  markBeyondSlider(weights[0]);
}

// a typed weight outside 0.1 … 5: the sliders stay at their end, the fields get a yellow frame and the bar a note
function markBeyondSlider(w: number) {
  const beyond = !onSlider(w);
  for (const field of [weightNumber, ctxWeight]) field.classList.toggle('beyond-slider', beyond);
  ctxWeightNote.hidden = !beyond;
  ctxWeightNote.textContent = !beyond ? ''
    : `${+w.toFixed(3)} is ${w > WEIGHT_MAX ? `above the slider (up to ${WEIGHT_MAX})` : `below the slider (from ${WEIGHT_MIN})`}`;
}

// one drag of the slider (or one edit of the number) is one undo step
let weightEditing = false;
// typed: from a number field, which may go beyond the sliders' 0.1 … 5
function setWeights(value: number, typed = false) {
  if (!Number.isFinite(value) || value <= 0 || !task.tools.weights) return;
  if (!weightEditing) {
    beginEdit('weight', { points: [...visibleSelection()], w: value });
    weightEditing = true;
  }
  const w = typed
    ? Math.min(TYPED_WEIGHT_MAX, Math.max(TYPED_WEIGHT_MIN, value))
    : Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, value));
  for (const k of visibleSelection()) setWeight(net, k, w);
  pointsChanged();
}

for (const slider of [weightSlider, ctxWeightSlider]) {
  slider.addEventListener('input', () => setWeights(Math.exp(Number(slider.value))));
}
weightNumber.addEventListener('input', () => setWeights(Number(weightNumber.value), true));
ctxWeight.addEventListener('input', () => setWeights(Number(ctxWeight.value), true));
for (const input of [weightSlider, weightNumber, ctxWeightSlider, ctxWeight]) {
  input.addEventListener('change', () => {
    weightEditing = false;
    updateWeightPanel();
  });
}

// ---------------------------------------------------------
// Knot insertion: one more knot in u or v, the shape stays, the Layout changes (knotInsertion.ts)
// ---------------------------------------------------------

const knotPanel = document.getElementById('knotPanel') as HTMLElement;
const knotDirection = document.getElementById('knotDirection') as HTMLSelectElement;
const knotValue = document.getElementById('knotValue') as HTMLInputElement;
const knotInfo = document.getElementById('knotInfo') as HTMLElement;
const knotStatus = document.getElementById('knotStatus') as HTMLElement;
// a value this close to an existing knot inserts that knot again (raises its multiplicity)
const KNOT_SNAP = 0.01;

const direction = () => knotDirection.value as Direction;

// the knot value follows the pink dot (u or v) until the learner types one
function syncKnotValue() {
  if (document.activeElement === knotValue) return;
  knotValue.value = (direction() === 'u' ? paramView.u : paramView.v).toFixed(3);
}

// (u, v) moved in the parameter space or partition view
function uvChanged() {
  updateMath();
  tutorial.action('uv');
  syncKnotValue();
}

function interiorKnots(knots: number[]): string {
  const inside = [...knotMultiplicities(knots)].filter(([t]) => t > knots[0] && t < knots[knots.length - 1]);
  return inside.length ? inside.map(([t, m]) => (m > 1 ? `${+t.toFixed(3)} (×${m})` : `${+t.toFixed(3)}`)).join(', ') : 'none';
}

function updateKnotPanel() {
  knotInfo.textContent = `Degree ${net.p} × ${net.q}, ${net.countU} × ${net.countV} control points. `
    + `Interior knots in u: ${interiorKnots(net.knotsU)}; in v: ${interiorKnots(net.knotsV)}.`;
  syncKnotValue();
}

function snappedKnot(t: number): number {
  const knots = direction() === 'u' ? net.knotsU : net.knotsV;
  const near = knots.filter((k) => k > knots[0] && k < knots[knots.length - 1] && Math.abs(k - t) <= KNOT_SNAP);
  return near.length ? near.reduce((a, b) => (Math.abs(a - t) <= Math.abs(b - t) ? a : b)) : Number(t.toFixed(3));
}

function insertKnotHere() {
  if (!task.tools.knotInsertion) return;
  const dir = direction();
  const t = snappedKnot(Number(knotValue.value));
  const problem = knotInsertionProblem(net, dir, t);
  if (problem) {
    knotStatus.textContent = problem;
    return;
  }
  const degree = dir === 'u' ? net.p : net.q;
  const multiplicity = multiplicityAfter(net, dir, t);
  beginEdit('knot', { direction: dir, t });
  setLearner(insertKnot(net, dir, t), true);
  knotStatus.textContent = `Inserted ${dir} = ${t} (multiplicity ${multiplicity} of degree ${degree}`
    + `${multiplicity === degree ? ': a crease is now possible there' : ''}). The shape is unchanged.`;
}

document.getElementById('insertKnot')!.addEventListener('click', insertKnotHere);
knotDirection.addEventListener('change', () => { knotValue.blur(); syncKnotValue(); });
knotValue.addEventListener('keydown', (e) => { if (e.key === 'Enter') insertKnotHere(); });

// ---------------------------------------------------------
// Loading a Task, changing the Layout
// ---------------------------------------------------------

// a new Learner surface, possibly with another Layout: everything that depends on the Layout is rebuilt
// (also needed inside a Level when knot insertion changes the Layout)
// keepHistory: the change is an undoable step inside the Level (knot insertion, its undo, Reset)
function setLearner(next: ControlNet, keepHistory = false) {
  const newLayout = !keepHistory || !sameLayout(net, next); // the questions name points of the old Layout
  net = next;
  knotStatus.textContent = ''; // about the previous Layout
  gradeCurrent = false;
  learner?.destroy();
  learner = new SurfaceGpu(device, pipelines, cameraBuffer, learnerColorBuffer, net);
  before?.destroy();
  before = new SurfaceGpu(device, pipelines, cameraBuffer, ghostColorBuffer, net); // the ghost needs the same Layout
  ghostTaken = false;
  flagData = new Uint32Array(learner.pointCount);
  grader.setLearner(net);

  walkerPointBuffer?.destroy();
  walkerFlagBuffer?.destroy();
  walkerPointBuffer = device.createBuffer({
    label: 'walker points',
    size: net.countV * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  walkerFlagBuffer = device.createBuffer({
    label: 'walker flags',
    size: net.countV * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  walkerPointsBindGroup = device.createBindGroup({
    layout: pointsPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: walkerPointBuffer } },
      { binding: 2, resource: { buffer: walkerFlagBuffer } },
    ],
  });

  // a new Level: the old undo steps belong to another Level; the selection always belongs to the old Layout
  if (!keepHistory) undoSteps.clear();
  updateHistoryButtons();
  dragger.net = net;
  dragger.selected.clear();
  surfaceDragger.net = net;
  // the Surface points belong to the Level; inside it they keep their (u, v) when the Layout changes
  if (!keepHistory) surfaceDragger.removeAll();
  paramView.net = net;
  paramView.draw();
  partitionU.setBasis(net.countU, net.p, net.knotsU);
  partitionV.setBasis(net.countV, net.q, net.knotsV);
  updateMath();
  updateWeightPanel();
  updateExplain();
  updateKnotPanel();
  if (newLayout) restartQuestions();
}

function loadTask(next: Task) {
  task = next;
  lastMeasurement = undefined;
  gradeCurrent = false;
  hideExplain();
  heatScaleKnown = false; // the new Level's scale comes with its calibration
  debugLog.log('level', { id: task.id, title: task.title, startSeed: task.startSeed });
  const seedInput = document.getElementById('startSeed') as HTMLInputElement;
  seedInput.value = task.startSeed === undefined ? '' : String(task.startSeed);
  seedInput.disabled = !task.randomStart;
  (document.getElementById('replaySeed') as HTMLButtonElement).disabled = !task.randomStart;
  document.getElementById('seedStatus')!.hidden = true;
  taskPanel.setTask(task.title, task.text, toolsText(task.tools));
  dragger.allowMove = task.tools.movePoints;
  surfaceDragger.weights = !task.tools.movePoints;
  knotPanel.hidden = !task.tools.knotInsertion;
  knotStatus.textContent = '';

  target?.destroy();
  target = new SurfaceGpu(device, pipelines, cameraBuffer, targetColorBuffer, task.target,
    shiftedPoints(task.target, TARGET_OFFSET));
  previewTarget?.destroy();
  previewTarget = new SurfaceGpu(device, pipelines, previewCameraBuffer, previewColorBuffer, task.target);
  previewBounds = targetBounds(task.target);
  grader.setLevel(task.target, task.start, task.grading, task.metric); // unshifted Target
  syncGraderControls();
  // the target's control points (solution switch) are never selected: all flags stay 0
  setLearner(cloneNet(task.start));
  const view = viewFraming();
  camera.reset(view.distance, view.target);
  updateOverlayNotice();
}

// where the camera looks: with the Target preview at the Learner surface alone, otherwise midway between
// the Learner surface and the Target beside it
const SINGLE_HALF_WIDTH = 1.15; // margin around one surface's bounding sphere
function viewFraming(): { target: number[]; distance: number } {
  const learnerBox = targetBounds(net);
  if (showPreview) {
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const distance = learnerBox.radius * SINGLE_HALF_WIDTH / (Math.tan(camera.fovY / 2) * Math.min(aspect, 1));
    return { target: learnerBox.centre, distance: Math.max(2, distance) };
  }
  const targetBox = targetBounds(task.target);
  const between = learnerBox.centre.map((c, axis) => (c + targetBox.centre[axis] + (axis === 0 ? TARGET_OFFSET : 0)) / 2);
  return { target: between, distance: startDistance() };
}

// the game screens in front of the Workbench: Title, Board, Order, Result (game.ts)
// the GPU needs a Task from the first frame on, also behind the Title
const storage = accountSession ?? browserStorage();
const tutorial = new Tutorial(storage, () => {
  const notice = document.getElementById('tutorialNotice')!;
  notice.textContent = 'Tutorial progress could not be saved in this browser.';
  notice.hidden = false;
  debugLog.log('error', { in: 'tutorial', message: 'Tutorial progress storage is unavailable' });
}, (step) => { if (step.tab) panelTabs.show(step.tab); }); // each step opens the tab it talks about
camera.onRotate = () => tutorial.action('rotate');
const game = new Game(tasks, {
  loadTask,
  prepareAttempt: async (next, suppliedSeed) => {
    const seed = suppliedSeed ?? crypto.getRandomValues(new Uint32Array(1))[0];
    const metric = next.metric ?? DEFAULT_METRIC;
    return prepareAttempt(next, seed, (start) =>
      measureLevel(device, tessellatePipeline, next.target, start, METRIC_RES[metric], metric, DEFAULT_ALIGN));
  },
  showBest: (best) => taskPanel.setBest(best),
  onWorkbench: endMatchShow,
  tutorial: {
    get finished() { return tutorial.finished; },
    start: (required) => {
      if (!showPoints) {
        pointsSwitch.checked = true;
        pointsSwitch.dispatchEvent(new Event('change'));
      }
      panelTabs.show('task');
      tutorial.start(required);
    },
    pause: () => tutorial.pause(),
    resume: () => tutorial.resume(),
    stop: () => tutorial.stop(),
    handedIn: (passed) => tutorial.handedIn(passed),
    boardLocked: () => tutorial.boardLocked(),
  },
  start3DConfetti: (root) => start3DConfetti(root, device, format),
}, storage);
accountSession?.subscribe(() => {
  game.reloadProgress();
  tutorial.reloadProgress();
  taskPanel.setBest(loadProgress(storage).best[task.id]);
});
document.getElementById('replaySeed')!.addEventListener('click', () => {
  const value = (document.getElementById('startSeed') as HTMLInputElement).value;
  const seed = Number(value);
  const status = document.getElementById('seedStatus')!;
  if (!value || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    status.textContent = 'Enter a whole-number seed from 0 to 4294967295.';
    status.hidden = false;
    return;
  }
  const original = tasks.find((candidate) => candidate.id === task.id);
  if (!original) throw new Error(`Unknown Level: ${task.id}`);
  game.play(original, seed);
});
if (requested) {
  if (requested.randomStart) loadTask(task); // keep the canvas initialized while the attempt is prepared
  game.play(requested);
} else {
  loadTask(task);
  game.showTitle();
}

// ---------------------------------------------------------
// Mouse and toggles
// ---------------------------------------------------------

// No modes: the left button does what is under the mouse (pointDrag.ts). An arrow, a control point or Shift
// belongs to the point dragger; any other left drag rotates; Ctrl-drag and right or middle drag move the view
camera.gesture = (e) => {
  if (isMoveGesture(e)) return 'move';
  return dragger.claims(e) || surfaceDragger.claims(e) ? null : 'rotate';
};
dragger.enabled = showPoints;

// views: perspective, or straight along an axis (top = xy-plane, front = xz-plane, side = yz-plane)
// Flip looks at a straight-on view from the opposite side (Bottom, Back, Other side): when one surface
// hides the other, flipping shows the one behind
const viewButtons = document.querySelectorAll<HTMLButtonElement>('#view button');
const flipButton = document.getElementById('flipView') as HTMLButtonElement;
function showView(view: ViewName) {
  viewButtons.forEach((b) => {
    const name = b.dataset.view as ViewName;
    b.setAttribute('aria-pressed', String(name === view));
    if (name === 'perspective') return;
    const flipped = name === view && camera.flipped;
    b.querySelector('.view-label')!.textContent = VIEW_LABELS[name][flipped ? 1 : 0]; // the icon stays
    b.classList.toggle('flipped', flipped); // turned half round: seen from the other side
  });
  flipButton.disabled = view === 'perspective';
  flipButton.setAttribute('aria-pressed', String(camera.flipped));
}
viewButtons.forEach((b) => b.addEventListener('click', () => {
  camera.setView(b.dataset.view as ViewName);
  showView(camera.view);
}));
flipButton.addEventListener('click', () => {
  camera.flip();
  showView(camera.view);
});
camera.onViewChange = showView; // rotating a straight-on view makes it a perspective view again
document.getElementById('resetView')!.addEventListener('click', () => {
  const view = viewFraming();
  camera.reset(view.distance, view.target);
});

// points you can't see can't be picked: hiding them leaves only the camera on the mouse
const pointsSwitch = document.getElementById('togglePoints') as HTMLInputElement;
pointsSwitch.addEventListener('change', () => {
  showPoints = pointsSwitch.checked;
  dragger.enabled = showPoints;
  selectionChanged(); // the selection is shown again, or hidden with the points
  updateWeightPanel();
});

// the control polygon has an on/off switch (a checkbox) instead of a button
const polygonSwitch = document.getElementById('togglePolygon') as HTMLInputElement;
polygonSwitch.addEventListener('change', () => { showPolygon = polygonSwitch.checked; });
const solutionSwitch = document.getElementById('toggleSolution') as HTMLInputElement;
solutionSwitch.addEventListener('change', () => { showSolution = solutionSwitch.checked; });
const heatmapSwitch = document.getElementById('toggleHeatmap') as HTMLInputElement;
heatmapSwitch.addEventListener('change', () => {
  showHeatmap = heatmapSwitch.checked;
  heatLegend.heatmap = showHeatmap && !showZebra; // no colours, no legend
});
const zebraSwitch = document.getElementById('toggleZebra') as HTMLInputElement;
zebraSwitch.checked = showZebra;
zebraSwitch.addEventListener('change', () => {
  showZebra = zebraSwitch.checked;
  heatLegend.heatmap = showHeatmap && !showZebra; // the stripes replace the heatmap's colours
});
const heatLegendSwitch = document.getElementById('toggleHeatLegend') as HTMLInputElement;
heatLegendSwitch.checked = true;
heatLegendSwitch.addEventListener('change', () => {
  showHeatLegend = heatLegendSwitch.checked;
  heatLegend.enabled = showHeatLegend;
});
heatLegend.onClose = () => {
  heatLegendSwitch.checked = false;
  heatLegendSwitch.dispatchEvent(new Event('change'));
};
const markerSwitch = document.getElementById('toggleMarker') as HTMLInputElement;
markerSwitch.addEventListener('change', () => {
  showMarker = markerSwitch.checked;
  uploadFlags(); // the cyan rings follow the switch
});
const influenceSwitch = document.getElementById('toggleInfluence') as HTMLInputElement;
influenceSwitch.addEventListener('change', () => {
  showInfluence = influenceSwitch.checked;
  updateInfluence();
});
const ghostSwitch = document.getElementById('toggleGhost') as HTMLInputElement;
ghostSwitch.checked = showGhost;
ghostSwitch.addEventListener('change', () => { showGhost = ghostSwitch.checked; });
const walkersSwitch = document.getElementById('toggleWalkers') as HTMLInputElement;
walkersSwitch.addEventListener('change', () => {
  showWalkers = walkersSwitch.checked;
  updateMath();
});
const tessellationSwitch = document.getElementById('toggleTessellation') as HTMLInputElement;
tessellationSwitch.checked = false;
tessellationSwitch.addEventListener('change', () => { showTessellation = tessellationSwitch.checked; });
const overlaySwitch = document.getElementById('toggleOverlay') as HTMLInputElement;
overlaySwitch.checked = false;
overlaySwitch.addEventListener('change', () => {
  showOverlay = overlaySwitch.checked;
  updateOverlayNotice();
});
const previewSwitch = document.getElementById('toggleTargetPreview') as HTMLInputElement;
const previewBox = document.getElementById('targetPreviewBox') as HTMLElement;
const VIEW_GLIDE_MS = 450;
previewSwitch.checked = showPreview;
previewBox.hidden = !showPreview;
// the Target moves between the 3D view and the corner window; the camera follows what is left to see
previewSwitch.addEventListener('change', () => {
  showPreview = previewSwitch.checked;
  previewBox.hidden = !showPreview;
  const view = viewFraming();
  camera.frame(view.target, view.distance, reducedMotion() ? 0 : VIEW_GLIDE_MS);
});
document.getElementById('explain')!.addEventListener('click', () => {
  explainVisible = true;
  explainBox.hidden = false;
  debugLog.log('explain', {});
  tutorial.action('explain');
  if (!showPoints) {
    pointsSwitch.checked = true;
    pointsSwitch.dispatchEvent(new Event('change'));
  }
  updateExplain();
});
// the side panel's tabs (panelTabs.ts); the Explore views redraw when they become visible
function exploreVisible(): boolean {
  return panelTabs.active === 'explore';
}
panelTabs.onShow = (tab) => {
  surfaceDragger.enabled = tab === 'explore'; // Surface points only while Explore is open
  if (tab !== 'explore') {
    surfaceDragger.clearSelection();
    return;
  }
  paramView.draw(); // the canvases had no size while the tab was hidden
  updateMath();
};
// Performance and Developer are for the team: only with ?debug in the address
const debugMode = new URLSearchParams(location.search).has('debug');
document.getElementById('perfSection')!.hidden = !debugMode;
document.getElementById('devSection')!.hidden = !debugMode;
document.getElementById('learningTools')!.addEventListener('toggle', () => {
  paramView.draw();
  updateMath();
});
// the two side panel sections can be collapsed; while a section is collapsed,
// its work (drawing, numbers, marker and active highlight) is skipped
paramPanel.addEventListener('toggle', () => {
  paramView.draw(); // the canvas had no size while collapsed
  updateMath();
});
partitionPanel.addEventListener('toggle', () => updateMath()); // the plots had no size while collapsed
mathPanel.addEventListener('toggle', () => {
  showMath = mathPanel.open;
  updateMath();
});
showMath = mathPanel.open;
updateMath();

// ---------------------------------------------------------
// Performance panel: GPU time per pass (timestamp queries), FPS, sample counts, adapter (plan §3.2, §6)
// ---------------------------------------------------------

const evaluateTimer = GpuTimer.create(device, 'evaluate pass');
const frameMs = new RollingMean(60);
let lastFrameAt: number | undefined;
let perfShownAt = 0;
const PERF_REFRESH_MS = 250;
const perfPanel = document.getElementById('perfPanel') as HTMLDetailsElement;
const perfCell = (id: string) => document.getElementById(id) as HTMLElement;
debugLog.log('performance', { timestamps });

function gpuTime(timer: GpuTimer | undefined): string {
  if (!timer) return 'not available (no timestamp-query)';
  const ms = timer.stat.mean;
  return ms === undefined ? 'waiting for a pass…' : `${ms.toFixed(3)} ms`;
}

const grid = (resU: number, resV: number) => `${resU} × ${resV} = ${(resU * resV).toLocaleString('en')} samples`;

function updatePerfPanel(now: number) {
  if (!perfPanel.open || now - perfShownAt < PERF_REFRESH_MS) return;
  perfShownAt = now;
  perfCell('perfEvaluate').textContent = gpuTime(evaluateTimer);
  perfCell('perfError').textContent = gpuTime(grader.errorTimer);
  const ms = frameMs.mean;
  perfCell('perfFps').textContent = ms ? `${(1000 / ms).toFixed(0)} (${ms.toFixed(1)} ms per frame)` : '…';
  const { resU, resV } = learner!.grid;
  perfCell('perfRenderGrid').textContent = `${grid(resU, resV)} per surface`;
  const errorGrid = grader.errorGrid;
  perfCell('perfErrorGrid').textContent = errorGrid ? grid(errorGrid.resU, errorGrid.resV) : '…';
  perfCell('perfAdapter').textContent = adapterName;
}
perfPanel.addEventListener('toggle', () => { perfShownAt = 0; });

// ---------------------------------------------------------
// Frame loop
// ---------------------------------------------------------

function frame() {
  placeContextBar();
  const now = performance.now();
  if (lastFrameAt !== undefined) frameMs.add(now - lastFrameAt);
  lastFrameAt = now;
  const learnerGpu = learner!;
  const targetGpu = target!;
  const previewGpu = previewTarget!;
  camera.update(now);
  cameraData.set(camera.viewProjection(canvas.width / canvas.height), 0);
  cameraData.set(camera.eyeHomogeneous, 16); // w = 0 in the straight-on views: orthographic
  cameraData.set([canvas.width, canvas.height, 0, 0], 20);
  device.queue.writeBuffer(cameraBuffer, 0, cameraData);

  // the arrows follow the selection and keep their size on screen, so they are updated every frame
  const gizmo = dragger.gizmo();
  if (gizmo) {
    gizmoFloats.set([...gizmo.origin, gizmo.length]);
    gizmoInts[4] = gizmo.axis;
    device.queue.writeBuffer(gizmoBuffer, 0, gizmoData);
  }
  const surfaceGizmo = surfaceDragger.gizmo();
  if (surfaceGizmo) {
    gizmoFloats.set([...surfaceGizmo.origin, surfaceGizmo.length]);
    gizmoInts[4] = surfaceGizmo.axis;
    device.queue.writeBuffer(surfaceGizmoBuffer, 0, gizmoData);
  }

  // the Hand-in animation: only the model matrices move; points, arrows and helpers are hidden meanwhile
  let ghostTarget = false;
  let explode = false;
  if (matchShow) {
    const now = performance.now();
    const slide = ease((now - matchShow.slideStart) / SLIDE_MS);
    const align = matchShow.alignStart === undefined ? 0 : ease((now - matchShow.alignStart) / ALIGN_MS);
    const models = showModels(slide, align, matchShow.fit, TARGET_OFFSET);
    device.queue.writeBuffer(learnerColorBuffer, 16, models.learner as Float32Array<ArrayBuffer>);
    device.queue.writeBuffer(targetColorBuffer, 16, models.target as Float32Array<ArrayBuffer>);
    ghostTarget = slide > 0;
    explode = !!matchShow.explosion;
    if (matchShow.explosion && matchShow.explosionStart !== undefined) {
      matchShow.explosion.update(now - matchShow.explosionStart);
    }
  } else {
    const model = showOverlay ? overlayTargetModel(lastMeasurement?.distance.fit, TARGET_OFFSET) : IDENTITY;
    device.queue.writeBuffer(targetColorBuffer, 16, model as Float32Array<ArrayBuffer>);
    ghostTarget = showOverlay;
  }
  // with the Target preview, the Target stays out of the 3D view unless the overlay or Hand-in brings it over
  const targetShown = !showPreview || showOverlay || !!matchShow;
  const targetReady = targetShown && (!showOverlay || !grader.align || !!lastMeasurement?.distance.fit || !!matchShow);
  const helpers = !matchShow;

  // the ghost: fully visible while the change goes on (dragging, or a weight being set), then it fades out
  const beforeGpu = before!;
  if (ghostTaken) {
    if (dragger.dragging || surfaceDragger.dragging || weightEditing) ghostEndedAt = undefined;
    else ghostEndedAt ??= now;
    const fade = ghostFade(now, ghostEndedAt);
    if (fade === 0) ghostTaken = false;
    else device.queue.writeBuffer(ghostColorBuffer, 12, new Float32Array([fade]));
  }
  const ghostShown = showGhost && ghostTaken && helpers && !explode;
  // Influence shows beforehand where a point acts, the ghost afterwards what changed: one at a time
  if (influencePaused !== ghostShown) {
    influencePaused = ghostShown;
    updateInfluence();
  }

  const encoder = device.createCommandEncoder();

  // evaluate a surface again, but only if its control points changed
  if (learnerGpu.dirty || targetGpu.dirty || (showPreview && previewGpu.dirty) || (ghostShown && beforeGpu.dirty)) {
    const compute = encoder.beginComputePass({ label: 'evaluate pass', timestampWrites: evaluateTimer?.begin() });
    learnerGpu.tessellate(compute);
    targetGpu.tessellate(compute);
    if (showPreview) previewGpu.tessellate(compute);
    if (ghostShown) beforeGpu.tessellate(compute);
    compute.end();
    evaluateTimer?.resolve(encoder);
  }

  const pass = encoder.beginRenderPass({
    colorAttachments: [{
      view: context.getCurrentTexture().createView(),
      clearValue: { r: 0.07, g: 0.07, b: 0.09, a: 1 },
      loadOp: 'clear',
      storeOp: 'store',
    }],
    depthStencilAttachment: {
      view: getDepthTexture().createView(),
      depthClearValue: 1.0,
      depthLoadOp: 'clear',
      depthStoreOp: 'store',
    },
  });

  if (!explode) learnerGpu.drawSurface(pass, showZebra ? undefined : currentHeatGroup(), false, showZebra);
  if (!explode && targetReady) targetGpu.drawSurface(pass, undefined, ghostTarget, showZebra && !ghostTarget); // see-through: drawn after the opaque learner
  if (!explode && showTessellation) {
    learnerGpu.drawTessellation(pass);
    if (targetReady) targetGpu.drawTessellation(pass);
  }
  if (ghostShown) beforeGpu.drawAsGhostOf(pass, learnerGpu); // see-through: after the opaque surfaces

  if (helpers && showWalkers) {
    pass.setPipeline(curvesBehindPipeline);
    pass.setBindGroup(0, curvesBindGroups[1]);
    pass.draw(6, walkerSegmentCount);
    pass.setPipeline(curvesFrontPipeline);
    pass.setBindGroup(0, curvesBindGroups[0]);
    pass.draw(6, walkerSegmentCount);
  }

  if (helpers && showPoints) learnerGpu.drawStems(pass);
  if (helpers && showPolygon) learnerGpu.drawPolygon(pass);

  if (helpers && showSolution && !showOverlay && !showPreview) {
    if (showPolygon) targetGpu.drawPolygon(pass);
    targetGpu.drawPoints(pass);
  }

  if (helpers && showPoints) learnerGpu.drawPoints(pass);

  // the walkers and the marker are drawn like control points
  pass.setPipeline(pointsPipeline);
  if (helpers && showWalkers) {
    pass.setBindGroup(0, walkerPointsBindGroup!);
    pass.draw(6, net.countV);
  }

  if (helpers && showMarker) {
    pass.setBindGroup(0, markerBindGroup);
    pass.draw(6, 1);
  }

  if (helpers && surfaceDragger.enabled && surfaceDragger.points.length > 0) {
    pass.setBindGroup(0, surfaceMarkerBindGroup);
    pass.draw(6, surfaceDragger.points.length);
  }

  if (helpers && gizmo) {
    pass.setPipeline(gizmoPipeline);
    pass.setBindGroup(0, gizmoBindGroup);
    pass.draw(9, 6); // gizmo.wgsl: three dark outlines, then the three arrows
  }
  if (helpers && surfaceGizmo) {
    pass.setPipeline(gizmoPipeline);
    pass.setBindGroup(0, surfaceGizmoBindGroup);
    pass.draw(9, 6);
  }

  if (explode) matchShow?.explosion?.draw(pass);

  pass.end();

  if (showPreview) {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(previewCanvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(previewCanvas.clientHeight * dpr));
    if (!previewDepth || previewCanvas.width !== width || previewCanvas.height !== height) {
      previewCanvas.width = width;
      previewCanvas.height = height;
      previewDepth?.destroy();
      previewDepth = device.createTexture({ size: [width, height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    device.queue.writeBuffer(previewCameraBuffer, 0, previewCamera(previewBounds, camera.orientation, camera.view, camera.fovY, width, height));
    const previewPass = encoder.beginRenderPass({
      colorAttachments: [{ view: previewContext.getCurrentTexture().createView(),
        clearValue: { r: 0.07, g: 0.07, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: previewDepth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    previewGpu.drawSurface(previewPass);
    if (showTessellation) previewGpu.drawTessellation(previewPass);
    previewPass.end();
  }
  device.queue.submit([encoder.finish()]);
  void evaluateTimer?.collect();

  grader.update();
  updatePerfPanel(now);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
