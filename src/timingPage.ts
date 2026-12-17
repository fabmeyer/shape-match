// The timing study's page (timing.html, plan §3.2): a developer tool, not part of the game.
// Run it once per GPU with `npm run dev` and http://localhost:5173/timing.html; it downloads one CSV per GPU,
// which goes into docs/experiments/timing/ for scripts/timing-report.ts.
import { allTasks, type Task } from './target.ts';
import { ErrorPass } from './errorPass.ts';
import { PhaseTimer, PHASES } from './phaseTimer.ts';
import { GpuTimer } from './gpuTimer.ts';
import { createTessellatePipeline, SurfaceGrid } from './surfaceGrid.ts';
import { shapeDistance } from './shapeDistance.ts';
import {
  configKey, cpuConfigs, csvFileName, DEFAULT_SETTINGS, gpuConfigs, schedule, summarize, toCsv,
  type Config, type Row, type StudySettings, type Summary,
} from './timingStudy.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const adapterText = $<HTMLParagraphElement>('adapter');
const startButton = $<HTMLButtonElement>('start');
const stopButton = $<HTMLButtonElement>('stop');
const downloadButton = $<HTMLButtonElement>('download');
const powerSelect = $<HTMLSelectElement>('power');
const table = $<HTMLTableSectionElement>('summary');

const tasks = new Map<string, Task>(allTasks().map((t) => [t.id, t]));
const browser = (() => {
  const m = navigator.userAgent.match(/(Edg|Chrome|Firefox|Safari)\/(\d+)/);
  return m ? `${m[1] === 'Edg' ? 'Edge' : m[1]} ${m[2]}` : 'unknown browser';
})();

let rows: Row[] = [];
let stopRequested = false;
let gpuName = '';

function readSettings(): StudySettings {
  const params = new URLSearchParams(location.search);
  const n = (name: string, fallback: number) => {
    const input = document.getElementById(name) as HTMLInputElement | null;
    const v = Number(input?.value ?? params.get(name) ?? fallback);
    return Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
  };
  return {
    ...DEFAULT_SETTINGS,
    gpuRuns: n('gpuRuns', DEFAULT_SETTINGS.gpuRuns),
    cpuRuns: { 32: n('cpu32', DEFAULT_SETTINGS.cpuRuns[32]), 64: n('cpu64', DEFAULT_SETTINGS.cpuRuns[64]) },
    warmup: n('warmup', DEFAULT_SETTINGS.warmup),
  };
}

async function requestDevice(): Promise<{ device: GPUDevice; name: string; timestamps: boolean }> {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const power = powerSelect.value as GPUPowerPreference | '';
  const adapter = await navigator.gpu.requestAdapter(power ? { powerPreference: power } : undefined);
  if (!adapter) throw new Error('No WebGPU adapter found.');
  const timestamps = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: timestamps ? ['timestamp-query'] : [] });
  const info = adapter.info;
  const name = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'unknown adapter';
  return { device, name, timestamps };
}

const ms = (x: number | undefined, digits = 2) => (x === undefined || Number.isNaN(x) ? '–' : x.toFixed(digits));

function showSummary(list: Summary[]) {
  const order = (s: Summary) => `${s.level}|${s.kind}|${String(s.res).padStart(4, '0')}`;
  table.replaceChildren(...[...list].sort((a, b) => order(a).localeCompare(order(b))).map((s) => {
    const tr = document.createElement('tr');
    const cells = [s.gpu === 'CPU' ? 'CPU' : 'GPU', s.kind.replace(/^(gpu|cpu) /, ''), s.level, `${s.res}² (${s.resU}×${s.resV})`,
      String(s.wall.n), ms(s.wall.median), `${ms(s.wall.q1)} – ${ms(s.wall.q3)}`, ms(s.gpuTime?.median),
      ...PHASES.map((p) => ms(s.phases[p])), s.rms === undefined ? '–' : (100 * s.rms).toFixed(4) + ' %'];
    for (const c of cells) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
    return tr;
  }));
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function run(): Promise<void> {
  const settings = readSettings();
  rows = [];
  stopRequested = false;
  startButton.disabled = true;
  stopButton.disabled = false;
  downloadButton.disabled = true;
  table.replaceChildren();

  let lost: string | undefined;
  const { device, name, timestamps } = await requestDevice();
  gpuName = name;
  device.lost.then((info) => { lost = info.message || 'device lost'; });
  adapterText.textContent = `Adapter: ${name} · ${browser} · timestamps ${timestamps ? 'on (GPU time per phase)' : 'not available (wall-clock time only)'}`;

  const tessellate = createTessellatePipeline(device);
  const phaseTimer = PhaseTimer.create(device);
  const evaluateTimer = GpuTimer.create(device, 'evaluate pass');

  // one error pass and one render grid per Level and size, built before timing starts
  const passes = new Map<string, ErrorPass>();
  const grids = new Map<string, SurfaceGrid>();
  for (const config of gpuConfigs(settings)) {
    const task = tasks.get(config.level)!;
    const key = configKey({ ...config, gpu: name });
    if (config.kind === 'gpu error') {
      const pass = new ErrorPass(device, tessellate);
      pass.resolution = config.res;
      pass.align = true;   // the app's grader: nearest point, lined up
      pass.metric = 'nearest';
      pass.setTarget(task.target);
      pass.setLearner(task.start);
      pass.phaseTimer = phaseTimer;
      passes.set(key, pass);
    } else {
      grids.set(key, new SurfaceGrid(device, tessellate, task.start, config.res));
    }
  }

  const record = (config: Config, run: number, row: Omit<Row, keyof Config | 'gpu' | 'browser' | 'run'>) => {
    rows.push({ ...config, gpu: config.kind === 'cpu error' ? '' : name, browser, run, ...row });
  };

  const gpuSteps = schedule(gpuConfigs(settings), settings.gpuRuns, settings.warmup);
  const cpuSteps = schedule(cpuConfigs(settings), (c) => settings.cpuRuns[c.res] ?? 0, Math.min(1, settings.warmup));
  const total = gpuSteps.length + cpuSteps.length;
  let done = 0;
  const started = performance.now();
  const progress = (what: string) => {
    done++;
    const elapsed = (performance.now() - started) / 1000;
    status.textContent = `${done} / ${total} runs · ${what} · ${elapsed.toFixed(0)} s`;
  };

  try {
    for (const step of gpuSteps) {
      if (stopRequested || lost) break;
      const { config } = step;
      const key = configKey({ ...config, gpu: name });
      const task = tasks.get(config.level)!;
      if (config.kind === 'gpu error') {
        const pass = passes.get(key)!;
        pass.uploadLearnerPoints(task.start.points); // the learner is tessellated again, as after an edit
        const t0 = performance.now();
        const result = await pass.measure();
        const wallMs = performance.now() - t0;
        const grid = pass.heatSource!;
        const gpuMs = result.phases && Object.values(result.phases).reduce((a, b) => a + b, 0);
        if (!step.warmup) record(config, step.run, { resU: grid.resU, resV: grid.resV, wallMs, gpuMs, phases: result.phases, rms: result.rms });
      } else {
        const grid = grids.get(key)!;
        grid.uploadPoints(task.start.points);
        const t0 = performance.now();
        const encoder = device.createCommandEncoder({ label: 'evaluate pass' });
        const compute = encoder.beginComputePass({ label: 'evaluate pass', timestampWrites: evaluateTimer?.begin() });
        grid.tessellate(compute);
        compute.end();
        evaluateTimer?.resolve(encoder);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        const wallMs = performance.now() - t0;
        const gpuMs = await evaluateTimer?.collect();
        if (!step.warmup) record(config, step.run, { resU: grid.resU, resV: grid.resV, wallMs, gpuMs });
      }
      progress(`GPU ${config.kind.slice(4)} · ${config.level} · ${config.res}²${step.warmup ? ' (warm-up)' : ''}`);
      if (done % 20 === 0) { showSummary(summarize(rows)); await pause(); }
    }

    // the CPU baseline: the same grader in JavaScript, one thread (it blocks the page while it runs)
    for (const step of cpuSteps) {
      if (stopRequested) break;
      const { config } = step;
      const task = tasks.get(config.level)!;
      await pause(); // lets the page draw the progress
      const t0 = performance.now();
      const result = shapeDistance(task.target, task.start, { res: config.res, align: true });
      const wallMs = performance.now() - t0;
      const gpuRow = rows.find((r) => r.kind === 'gpu error' && r.level === config.level && r.res === config.res);
      if (!step.warmup) record(config, step.run, { resU: gpuRow?.resU ?? 0, resV: gpuRow?.resV ?? 0, wallMs, rms: result.rms });
      progress(`CPU · ${config.level} · ${config.res}²${step.warmup ? ' (warm-up)' : ''}`);
      showSummary(summarize(rows));
    }
  } catch (e) {
    lost ??= e instanceof Error ? e.message : String(e);
  } finally {
    for (const p of passes.values()) p.destroy();
    for (const g of grids.values()) g.destroy();
    phaseTimer?.destroy();
    evaluateTimer?.destroy();
    device.destroy();
  }

  showSummary(summarize(rows));
  const end = lost ? `Stopped: ${lost}` : stopRequested ? 'Stopped.' : 'Done.';
  status.textContent = `${end} ${rows.length} runs recorded in ${((performance.now() - started) / 1000).toFixed(0)} s.`;
  startButton.disabled = false;
  stopButton.disabled = true;
  downloadButton.disabled = rows.length === 0;
}

startButton.addEventListener('click', () => {
  run().catch((e) => {
    status.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
    startButton.disabled = false;
    stopButton.disabled = true;
  });
});
stopButton.addEventListener('click', () => { stopRequested = true; });
downloadButton.addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = csvFileName(gpuName);
  a.click();
  URL.revokeObjectURL(url);
});

// show which adapter the browser picks before anything is timed
powerSelect.addEventListener('change', () => void showAdapter());
async function showAdapter() {
  try {
    const { device, name, timestamps } = await requestDevice();
    adapterText.textContent = `Adapter: ${name} · ${browser} · timestamps ${timestamps ? 'available' : 'not available'}`;
    device.destroy();
  } catch (e) {
    adapterText.textContent = e instanceof Error ? e.message : String(e);
  }
}
void showAdapter();
