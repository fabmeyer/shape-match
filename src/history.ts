// undo and redo: every step is a copy of the Learner surface (the net is tiny); a whole net, not only its
// points, so that undoing a knot insertion brings the old Layout back
import type { ControlNet } from './controlNet.ts';

const MAX_STEPS = 100;

const copy = (net: ControlNet): ControlNet =>
  ({ ...net, knotsU: [...net.knotsU], knotsV: [...net.knotsV], points: net.points.slice() });

export class History {
  private steps: ControlNet[] = [];  // nets before the changes, the last one first to undo
  private undone: ControlNet[] = []; // nets that undo replaced, the last one first to redo

  get size(): number {
    return this.steps.length;
  }

  get canUndo(): boolean {
    return this.steps.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  // call before changing the net; a new change ends what could be redone
  push(net: ControlNet): void {
    this.steps.push(copy(net));
    if (this.steps.length > MAX_STEPS) this.steps.shift();
    this.undone = [];
  }

  // a new Level: the old steps don't belong to it
  clear(): void {
    this.steps = [];
    this.undone = [];
  }

  // the net before the last change, or undefined if there is nothing to undo
  pop(): ControlNet | undefined {
    return this.steps.pop();
  }

  // undo: the net before the last change; current (the net now) can be redone
  undo(current: ControlNet): ControlNet | undefined {
    const previous = this.steps.pop();
    if (previous) this.undone.push(copy(current));
    return previous;
  }

  // redo: the net that the last undo replaced; current goes back on the undo steps
  redo(current: ControlNet): ControlNet | undefined {
    const next = this.undone.pop();
    if (next) this.steps.push(copy(current));
    return next;
  }
}
