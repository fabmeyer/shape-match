// undo: every step is a copy of the Learner surface before a change (the net is tiny); a whole net, not
// only its points, so that undoing a knot insertion brings the old Layout back
import type { ControlNet } from './controlNet.ts';

const MAX_STEPS = 100;

export class History {
  private steps: ControlNet[] = [];

  get size(): number {
    return this.steps.length;
  }

  // call before changing the net
  push(net: ControlNet): void {
    this.steps.push({ ...net, knotsU: [...net.knotsU], knotsV: [...net.knotsV], points: net.points.slice() });
    if (this.steps.length > MAX_STEPS) this.steps.shift();
  }

  // a new Level: the old steps don't belong to it
  clear(): void {
    this.steps = [];
  }

  // the net before the last change, or undefined if there is nothing to undo
  pop(): ControlNet | undefined {
    return this.steps.pop();
  }
}
