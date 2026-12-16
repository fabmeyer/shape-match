import { evaluate } from './nurbs.ts';
import { getPoint, setPoint, setWeight, WEIGHT_MAX, WEIGHT_MIN, type ControlNet, type Point3 } from './controlNet.ts';
import { pointName } from './influence.ts';

// Surface points (GLOSSARY.md): points S(u, v) picked on the Learner surface in Explore. Dragging a selected one
// changes the control points (or, without "move points", their weights) so S(u, v) follows the mouse, while the
// unselected Surface points stay where they are

export interface UV { u: number; v: number }

export interface Handle {
  uv: UV;
  delta: Point3; // wanted move of S(u, v); [0, 0, 0] for a fixed Surface point
}

export interface SolveResult {
  moved: Map<number, number>;   // control point -> how far it moved (positions) or the new weight (weights)
  reached: number;              // how much of the wanted move the dragged Surface points made, 0 ... 1
  drift: number;                // largest distance a fixed Surface point moved away
}

const GRID = 40;      // the surface is picked against GRID × GRID quads
const DAMPING = 1e-6; // keeps the solve stable when Surface points share their control points
const LIMIT = 3;      // same as POINT_LIMIT in pointDrag.ts

export function surfacePoint(net: ControlNet, uv: UV): Point3 {
  return evaluate(net, uv.u, uv.v).point as Point3;
}

// the shares R_k(u, v) of the control points that reach S(u, v)
export function shares(net: ControlNet, uv: UV): Map<number, number> {
  const e = evaluate(net, uv.u, uv.v);
  const out = new Map<number, number>();
  for (let l = 0; l <= net.q; l++) {
    for (let m = 0; m <= net.p; m++) {
      if (e.R[l][m] > 0) out.set((e.spanV - net.q + l) * net.countU + e.spanU - net.p + m, e.R[l][m]);
    }
  }
  return out;
}

// (u, v) of the first point where the ray origin + t * dir hits the surface, or null
export function pickSurface(net: ControlNet, origin: Point3, dir: Point3, grid = GRID): UV | null {
  const pos: Point3[] = [];
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) pos.push(surfacePoint(net, { u: i / grid, v: j / grid }));
  }
  let best: UV | null = null;
  let bestT = Infinity;
  const at = (i: number, j: number) => pos[j * (grid + 1) + i];
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      // two triangles per quad; (a, b) are the barycentric coordinates along the triangle's edges
      const tris: [Point3, Point3, Point3, UV, UV, UV][] = [
        [at(i, j), at(i + 1, j), at(i, j + 1), { u: i, v: j }, { u: i + 1, v: j }, { u: i, v: j + 1 }],
        [at(i + 1, j + 1), at(i, j + 1), at(i + 1, j), { u: i + 1, v: j + 1 }, { u: i, v: j + 1 }, { u: i + 1, v: j }],
      ];
      for (const [p0, p1, p2, q0, q1, q2] of tris) {
        const hit = intersect(origin, dir, p0, p1, p2);
        if (!hit || hit.t >= bestT) continue;
        bestT = hit.t;
        best = {
          u: (q0.u + hit.a * (q1.u - q0.u) + hit.b * (q2.u - q0.u)) / grid,
          v: (q0.v + hit.a * (q1.v - q0.v) + hit.b * (q2.v - q0.v)) / grid,
        };
      }
    }
  }
  return best;
}

// Möller–Trumbore, both sides of the triangle count
function intersect(o: Point3, d: Point3, p0: Point3, p1: Point3, p2: Point3): { t: number; a: number; b: number } | null {
  const e1 = sub(p1, p0), e2 = sub(p2, p0);
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return null;
  const s = sub(o, p0);
  const a = dot(s, h) / det;
  if (a < 0 || a > 1) return null;
  const qv = cross(s, e1);
  const b = dot(d, qv) / det;
  if (b < 0 || a + b > 1) return null;
  const t = dot(e2, qv) / det;
  return t > 0 ? { t, a, b } : null;
}

/**
 * moves the control points so every handle's S(u, v) moves by its delta, starting from the points in start.
 * With the weights fixed S is linear in the control points, S(u, v) = Σ R_k P_k, so this is the smallest change
 * (least squares over all control points) that makes the moves: ΔP = Aᵀ (A Aᵀ)⁻¹ D with A[h][k] = R_k(u_h, v_h).
 * For one dragged Surface point this is ΔP_k = R_k Δs / Σ R², so a point moves in proportion to its share
 */
export function solvePositions(net: ControlNet, start: Float32Array, handles: Handle[]): SolveResult {
  net.points.set(start);
  const rows = handles.map((h) => shares(net, h.uv));
  const columns = [...new Set(rows.flatMap((r) => [...r.keys()]))].sort((a, b) => a - b);
  const A = rows.map((r) => columns.map((k) => r.get(k) ?? 0));
  const AAt = A.map((ri) => A.map((rj) => dotN(ri, rj)));
  const moved = new Map<number, number>();
  const before = columns.map((k) => getPoint(net, k));
  const after = before.map((p) => [...p] as Point3);
  for (let c = 0; c < 3; c++) {
    const lambda = solveDamped(AAt, handles.map((h) => h.delta[c]), DAMPING);
    columns.forEach((_, n) => {
      const change = A.reduce((t, row, h) => t + row[n] * lambda[h], 0);
      after[n][c] = Math.min(LIMIT, Math.max(-LIMIT, before[n][c] + change));
    });
  }
  columns.forEach((k, n) => {
    setPoint(net, k, after[n]);
    const d = Math.hypot(...sub(after[n], before[n]));
    if (d > 1e-9) moved.set(k, d);
  });
  return { moved, ...measure(net, start, handles) };
}

/**
 * changes only the weights of the control points that reach the dragged Surface points, so their S(u, v) gets
 * as close as it can to where they are dragged (damped Gauss–Newton on log w, so weights stay positive).
 * dS/d(log w_k) = R_k (P_k − S): a heavier weight pulls S towards its control point, so S can only move inside
 * the hull of those points and the drag is met only partly
 */
export function solveWeights(net: ControlNet, start: Float32Array, handles: Handle[], iterations = 30): SolveResult {
  net.points.set(start);
  const targets = handles.map((h) => add(surfacePoint(net, h.uv), h.delta));
  const free = [...new Set(handles.filter((h) => !isZero(h.delta)).flatMap((h) => [...shares(net, h.uv).keys()]))];
  const lower = Math.log(WEIGHT_MIN), upper = Math.log(WEIGHT_MAX);
  const x = free.map((k) => Math.log(net.points[k * 4 + 3]));
  for (let it = 0; it < iterations && free.length > 0; it++) {
    // J (3 per handle × free) and the residual r = target − S
    const J: number[][] = [];
    const r: number[] = [];
    handles.forEach((h, n) => {
      const e = evaluate(net, h.uv.u, h.uv.v);
      const S = e.point as Point3;
      const R = shares(net, h.uv);
      for (let c = 0; c < 3; c++) {
        J.push(free.map((k) => (R.get(k) ?? 0) * (getPoint(net, k)[c] - S[c])));
        r.push(targets[n][c] - S[c]);
      }
    });
    if (Math.hypot(...r) < 1e-6) break;
    const JJt = J.map((ri) => J.map((rj) => dotN(ri, rj)));
    const trace = JJt.reduce((t, row, i) => t + row[i], 0);
    const lambda = solveDamped(JJt, r, 1e-3 * trace / JJt.length + 1e-9);
    free.forEach((k, n) => {
      x[n] = Math.min(upper, Math.max(lower, x[n] + J.reduce((t, row, m) => t + row[n] * lambda[m], 0)));
      setWeight(net, k, Math.exp(x[n]));
    });
  }
  const moved = new Map<number, number>();
  for (const k of free) if (Math.abs(net.points[k * 4 + 3] - start[k * 4 + 3]) > 1e-6) moved.set(k, net.points[k * 4 + 3]);
  return { moved, ...measure(net, start, handles) };
}

// how far the dragged Surface points got, and how far the fixed ones drifted
function measure(net: ControlNet, start: Float32Array, handles: Handle[]): { reached: number; drift: number } {
  const current = net.points.slice();
  net.points.set(start);
  const before = handles.map((h) => surfacePoint(net, h.uv));
  net.points.set(current);
  let wanted = 0, made = 0, drift = 0;
  handles.forEach((h, n) => {
    const change = sub(surfacePoint(net, h.uv), before[n]);
    if (isZero(h.delta)) {
      drift = Math.max(drift, Math.hypot(...change));
    } else {
      const length = Math.hypot(...h.delta);
      wanted += length;
      made += dot(change, h.delta) / length; // the part of the move along the drag
    }
  });
  return { reached: wanted > 0 ? Math.max(0, made / wanted) : 1, drift };
}

// what the last drag did, for the Explore panel
export function explainDrag(net: ControlNet, result: SolveResult, mode: 'positions' | 'weights', start: Float32Array, fixed: number): string {
  const change = ([k, x]: [number, number]) => (mode === 'positions' ? x : Math.abs(Math.log(x / start[k * 4 + 3])));
  const top = [...result.moved].sort((a, b) => change(b) - change(a)).slice(0, 3);
  const n = result.moved.size;
  let text: string;
  if (n === 0) {
    text = 'Nothing changed yet.';
  } else if (mode === 'positions') {
    text = `${n} control point${n === 1 ? '' : 's'} moved: `
      + top.map(([k, d]) => `${pointName(net, k)} by ${d.toFixed(2)}`).join(', ')
      + `${n > 3 ? ' and more' : ''}. `
      + (fixed === 0
        ? 'Each one moves in proportion to its share R at (u, v): the smallest change of the control net that moves S(u, v) along.'
        : 'This is the smallest change of the control net that moves S(u, v) along and keeps the fixed Surface points in place.');
  } else {
    text = `${n} weight${n === 1 ? '' : 's'} changed: `
      + top.map(([k, w]) => `${pointName(net, k)} ${start[k * 4 + 3].toFixed(2)} → ${w.toFixed(2)}`).join(', ')
      + `${n > 3 ? ' and more' : ''}. A heavier weight pulls S(u, v) towards its control point`
      + (result.reached >= 0.95
        ? '.'
        : `; weights can't move it outside those points, so it got ${Math.round(100 * result.reached)} % of the way.`);
  }
  if (fixed > 0) {
    text += ` ${fixed} fixed Surface point${fixed === 1 ? '' : 's'} moved by at most ${result.drift.toFixed(3)}.`;
    if (mode === 'positions' && result.reached < 0.95) {
      text += ` They share control points with the dragged one, so it only got ${Math.round(100 * result.reached)} % of the way.`;
    }
  }
  return text;
}

// (M + εI) x = b by Gaussian elimination with partial pivoting (M is small: one row per Surface point)
function solveDamped(M: number[][], b: number[], epsilon: number): number[] {
  const n = b.length;
  const a = M.map((row, i) => [...row.map((x, j) => x + (i === j ? epsilon : 0)), b[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
    [a[c], a[pivot]] = [a[pivot], a[c]];
    if (Math.abs(a[c][c]) < 1e-15) continue;
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    if (Math.abs(a[r][r]) < 1e-15) continue;
    let s = a[r][n];
    for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k];
    x[r] = s / a[r][r];
  }
  return x;
}

const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Point3, b: Point3): Point3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotN = (a: number[], b: number[]) => a.reduce((t, x, i) => t + x * b[i], 0);
const isZero = (p: Point3) => p[0] === 0 && p[1] === 0 && p[2] === 0;
