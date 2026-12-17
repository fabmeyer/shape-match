import { getPoint, type ControlNet } from './controlNet.ts';

const SAME = 1e-7; // world units: control points this close are at the same position

/**
 * Control points that belong together by construction and must move together, or the surface tears:
 *   seam:  closed shapes repeat the first column (or row) as the last one; welded point by point while they meet
 *   cap:   a whole row (or column) collapsed into one point, which closes an end
 * Points that only happen to lie on each other are not welded. Returns, for every control point,
 * the smallest index of its group (itself when it has no partners).
 */
export function weldRoots(net: ControlNet): number[] {
  const { countU, countV } = net;
  const parent = Array.from({ length: countU * countV }, (_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const at = (i: number, j: number) => j * countU + i;
  const same = (a: number, b: number) => {
    const p = getPoint(net, a), q = getPoint(net, b);
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= SAME;
  };
  const line = (n: number, index: (t: number) => number) => Array.from({ length: n }, (_, t) => index(t));

  const columns = line(countU, (i) => i).map((i) => line(countV, (j) => at(i, j)));
  const rows = line(countV, (j) => j).map((j) => line(countU, (i) => at(i, j)));
  for (const [first, last] of [[columns[0], columns[countU - 1]], [rows[0], rows[countV - 1]]]) {
    first.forEach((k, t) => { if (same(k, last[t])) union(k, last[t]); });
  }
  for (const collapsed of [...rows, ...columns]) {
    if (collapsed.every((k) => same(k, collapsed[0]))) for (const k of collapsed) union(collapsed[0], k);
  }
  return parent.map((_, k) => find(k));
}

// the given control points together with every point welded to them
export function withWelded(net: ControlNet, indices: Iterable<number>): number[] {
  const roots = weldRoots(net);
  const wanted = new Set([...indices].map((k) => roots[k]));
  return roots.flatMap((root, k) => (wanted.has(root) ? [k] : []));
}
