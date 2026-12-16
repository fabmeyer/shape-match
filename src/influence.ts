// Where a control point acts on the surface (the Influence view, the Explanation's region) and which
// control points make up one surface point S(u, v) (the contributions in Explore).
//   R_k(u, v) = N_i(u) N_j(v) w_k / sum of N N w: the share of control point k in S(u, v), all add up to 1
import type { ControlNet } from './controlNet.ts';
import { evaluate } from './nurbs.ts';

// the part of the parameter square where a control point's basis function is not 0, and where it is largest
export interface Region { u0: number; u1: number; v0: number; v1: number; peakU: number; peakV: number }

export interface Contribution { index: number; share: number; weight: number }

const PEAK_RES = 32;

export function pointName(net: ControlNet, k: number): string {
  return `P(${k % net.countU}, ${Math.floor(k / net.countU)})`;
}

// R_k(u, v): 0 outside the point's region
export function shareAt(net: ControlNet, k: number, u: number, v: number): number {
  const e = evaluate(net, u, v);
  const m = k % net.countU - (e.spanU - net.p), l = Math.floor(k / net.countU) - (e.spanV - net.q);
  return m >= 0 && m <= net.p && l >= 0 && l <= net.q ? e.R[l][m] : 0;
}

export function supportRegion(net: ControlNet, k: number): Region {
  const i = k % net.countU, j = Math.floor(k / net.countU);
  const u0 = net.knotsU[i], u1 = net.knotsU[i + net.p + 1], v0 = net.knotsV[j], v1 = net.knotsV[j + net.q + 1];
  // the peak of R_k(u, v) on a small grid over the region (the weights move it, so it is searched, not computed)
  let peakU = (u0 + u1) / 2, peakV = (v0 + v1) / 2, largest = -1;
  for (let b = 0; b <= PEAK_RES; b++) {
    for (let a = 0; a <= PEAK_RES; a++) {
      const u = u0 + (u1 - u0) * a / PEAK_RES, v = v0 + (v1 - v0) * b / PEAK_RES;
      const r = shareAt(net, k, u, v);
      if (r > largest) { largest = r; peakU = u; peakV = v; }
    }
  }
  return { u0, u1, v0, v1, peakU, peakV };
}

// the control points that make up S(u, v), largest share first; points with share 0 are left out
export function contributions(net: ControlNet, u: number, v: number): Contribution[] {
  const e = evaluate(net, u, v);
  const out: Contribution[] = [];
  for (let l = 0; l <= net.q; l++) {
    for (let m = 0; m <= net.p; m++) {
      const index = (e.spanV - net.q + l) * net.countU + e.spanU - net.p + m;
      if (e.R[l][m] > 0) out.push({ index, share: e.R[l][m], weight: net.points[index * 4 + 3] });
    }
  }
  return out.sort((a, b) => b.share - a.share || a.index - b.index);
}
