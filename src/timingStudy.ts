// The timing study (plan §3.2): what is measured, in which order, and how the runs are summed up.
// The page that runs it on a real GPU is timing.html (timingPage.ts); scripts/timing-report.ts turns its
// CSV files into the tables and the plot. Everything here runs without a GPU, so it is unit tested.
import { PHASES, type Phase } from './phaseTimer.ts';

// gpu error:    the app's grader on the GPU (nearest point, lined up), from upload to the numbers on the CPU
// gpu evaluate: the evaluate pass, the Learner surface tessellated for drawing
// cpu error:    the same grader on the CPU (shapeDistance.ts), the baseline
export type RunKind = 'gpu error' | 'gpu evaluate' | 'cpu error';

export interface Config { kind: RunKind; level: string; res: number }

export interface Row extends Config {
  gpu: string;      // the adapter (empty for CPU runs on a page without one)
  browser: string;
  resU: number;     // samples per direction, the knots included
  resV: number;
  run: number;      // 0, 1, ...; the warm-up runs are not recorded
  wallMs: number;   // performance.now() around the run: what the learner waits for
  gpuMs?: number;   // the GPU's own time from timestamps (missing without 'timestamp-query' and for the CPU)
  phases?: Partial<Record<Phase, number>>;
  rms?: number;     // the Shape distance, to check that GPU and CPU compute the same thing
}

export interface StudySettings {
  levels: string[];   // task ids
  gpuSizes: number[]; // error and evaluate grid, samples per direction before the knots
  cpuSizes: number[];
  gpuRuns: number;
  cpuRuns: Record<number, number>; // per CPU size: brute force on the CPU is slow
  warmup: number;     // runs per configuration that are not recorded (shader compilation, caches)
}

export const DEFAULT_SETTINGS: StudySettings = {
  levels: ['level1', 'car'],
  gpuSizes: [32, 64, 128],
  cpuSizes: [32, 64],
  gpuRuns: 100,
  cpuRuns: { 32: 100, 64: 20 },
  warmup: 5,
};

export function gpuConfigs(s: StudySettings): Config[] {
  return s.levels.flatMap((level) => s.gpuSizes.flatMap((res) =>
    (['gpu error', 'gpu evaluate'] as RunKind[]).map((kind) => ({ kind, level, res }))));
}

export function cpuConfigs(s: StudySettings): Config[] {
  return s.levels.flatMap((level) => s.cpuSizes.map((res) => ({ kind: 'cpu error' as RunKind, level, res })));
}

// The order of the runs: first the warm-up of every configuration, then round after round one run of each.
// Every round starts one configuration later, so a laptop that slowly heats up slows all configurations
// alike instead of the ones that happen to come last.
export interface Step { config: Config; run: number; warmup: boolean }

export function schedule(configs: Config[], runs: number | ((c: Config) => number), warmup: number): Step[] {
  const count = typeof runs === 'number' ? () => runs : runs;
  const steps: Step[] = [];
  for (const config of configs) for (let w = 0; w < warmup; w++) steps.push({ config, run: w, warmup: true });
  const rounds = Math.max(0, ...configs.map(count));
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < configs.length; i++) {
      const config = configs[(i + r) % configs.length];
      if (r < count(config)) steps.push({ config, run: r, warmup: false });
    }
  }
  return steps;
}

// ---------------------------------------------------------
// statistics
// ---------------------------------------------------------

// the q-quantile with linear interpolation between the sorted values (q = 0.5: the median)
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface Stats { n: number; median: number; q1: number; q3: number; min: number; max: number }

export function stats(values: number[]): Stats | undefined {
  if (values.length === 0) return undefined;
  return {
    n: values.length,
    median: quantile(values, 0.5),
    q1: quantile(values, 0.25),
    q3: quantile(values, 0.75),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

export const configKey = (r: { gpu?: string; kind: RunKind; level: string; res: number }) =>
  `${r.kind === 'cpu error' ? 'CPU' : r.gpu}|${r.kind}|${r.level}|${r.res}`;

export interface Summary extends Config {
  gpu: string;
  resU: number;
  resV: number;
  wall: Stats;
  gpuTime?: Stats;
  phases: Partial<Record<Phase, number>>; // median per phase
  rms?: number;                            // median
}

export function summarize(rows: Row[]): Summary[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = configKey(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((group) => {
    const first = group[0];
    const phases: Partial<Record<Phase, number>> = {};
    for (const phase of PHASES) {
      const values = group.map((r) => r.phases?.[phase]).filter((v): v is number => v !== undefined);
      if (values.length) phases[phase] = quantile(values, 0.5);
    }
    const defined = (pick: (r: Row) => number | undefined) => group.map(pick).filter((v): v is number => v !== undefined);
    const rms = defined((r) => r.rms);
    return {
      kind: first.kind, level: first.level, res: first.res,
      gpu: first.kind === 'cpu error' ? 'CPU' : first.gpu,
      resU: first.resU, resV: first.resV,
      wall: stats(group.map((r) => r.wallMs))!,
      gpuTime: stats(defined((r) => r.gpuMs)),
      phases,
      rms: rms.length ? quantile(rms, 0.5) : undefined,
    };
  });
}

// ---------------------------------------------------------
// CSV: one row per run, the same columns for every kind
// ---------------------------------------------------------

const PHASE_COLUMNS = PHASES.map((p) => `${p.replace(' ', '_').toLowerCase()}_ms`);
export const CSV_HEADER = ['gpu', 'browser', 'kind', 'level', 'res', 'res_u', 'res_v', 'run', 'wall_ms', 'gpu_ms', ...PHASE_COLUMNS, 'rms'];

const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (x: number | undefined) => (x === undefined ? '' : String(x));

export function toCsv(rows: Row[]): string {
  const lines = rows.map((r) => [
    quote(r.gpu), quote(r.browser), r.kind, r.level, r.res, r.resU, r.resV, r.run, num(r.wallMs), num(r.gpuMs),
    ...PHASES.map((p) => num(r.phases?.[p])), num(r.rms),
  ].join(','));
  return [CSV_HEADER.join(','), ...lines].join('\n') + '\n';
}

// splits one CSV line, with quoted fields
function fields(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function fromCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  const header = fields(lines[0]);
  const col = (name: string) => header.indexOf(name);
  const opt = (v: string) => (v === '' ? undefined : Number(v));
  return lines.slice(1).map((line) => {
    const f = fields(line);
    const phases: Partial<Record<Phase, number>> = {};
    PHASES.forEach((p, i) => { const v = opt(f[col(PHASE_COLUMNS[i])] ?? ''); if (v !== undefined) phases[p] = v; });
    return {
      gpu: f[col('gpu')], browser: f[col('browser')], kind: f[col('kind')] as RunKind, level: f[col('level')],
      res: Number(f[col('res')]), resU: Number(f[col('res_u')]), resV: Number(f[col('res_v')]), run: Number(f[col('run')]),
      wallMs: Number(f[col('wall_ms')]), gpuMs: opt(f[col('gpu_ms')]),
      phases: Object.keys(phases).length ? phases : undefined, rms: opt(f[col('rms')]),
    };
  });
}

// a file name for the CSV of one GPU: letters, digits and dashes only
export function csvFileName(gpu: string): string {
  const slug = gpu.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'gpu';
  return `timing-${slug}.csv`;
}
