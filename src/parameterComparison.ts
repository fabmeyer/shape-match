import { getPoint, getWeight, type ControlNet } from './controlNet.ts';

export type ParameterDifference =
  | { kind: 'point'; index: number; axis: 0 | 1 | 2; difference: number }
  | { kind: 'weight'; index: number; difference: number }
  | { kind: 'knot'; direction: 'u' | 'v'; index: number; difference: number };

export type ParameterComparison =
  | { kind: 'not comparable' }
  | { kind: 'comparable'; distance: number; largest: ParameterDifference | null };

export function sameParameterLayout(a: ControlNet, b: ControlNet): boolean {
  return a.countU === b.countU && a.countV === b.countV && a.p === b.p && a.q === b.q
    && a.knotsU.length === b.knotsU.length
    && a.knotsV.length === b.knotsV.length;
}

export function compareParameterNets(a: ControlNet, b: ControlNet): ParameterComparison {
  if (!sameParameterLayout(a, b)) return { kind: 'not comparable' };

  const squared: number[] = [];
  let largest: ParameterDifference | null = null;
  let largestMagnitude = 0;

  const consider = (difference: ParameterDifference, magnitude: number) => {
    squared.push(magnitude * magnitude);
    if (magnitude > largestMagnitude) {
      largestMagnitude = magnitude;
      largest = difference;
    }
  };

  for (let k = 0; k < a.countU * a.countV; k++) {
    const pa = getPoint(a, k);
    const pb = getPoint(b, k);
    for (let axis = 0; axis < 3; axis++) {
      const difference = pb[axis] - pa[axis];
      consider({ kind: 'point', index: k, axis: axis as 0 | 1 | 2, difference }, Math.abs(difference));
    }

    const difference = getWeight(b, k) - getWeight(a, k);
    consider({ kind: 'weight', index: k, difference }, Math.abs(difference));
  }

  for (let index = 0; index < a.knotsU.length; index++) {
    const difference = b.knotsU[index] - a.knotsU[index];
    consider({ kind: 'knot', direction: 'u', index, difference }, Math.abs(difference));
  }
  for (let index = 0; index < a.knotsV.length; index++) {
    const difference = b.knotsV[index] - a.knotsV[index];
    consider({ kind: 'knot', direction: 'v', index, difference }, Math.abs(difference));
  }

  const distance = squared.length === 0
    ? 0
    : Math.sqrt(squared.reduce((sum, value) => sum + value, 0) / squared.length);
  return { kind: 'comparable', distance, largest };
}

