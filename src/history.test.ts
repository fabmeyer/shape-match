import { describe, expect, it } from 'vitest';
import type { ControlNet } from './controlNet.ts';
import { History } from './history.ts';

// a 1 × 1 net whose single point has x = value
const net = (value: number): ControlNet => ({
  countU: 1, countV: 1, p: 0, q: 0, knotsU: [0, 1], knotsV: [0, 1], points: new Float32Array([value, 0, 0, 1]),
}) as ControlNet;
const x = (n: ControlNet | undefined) => n?.points[0];

describe('undo and redo', () => {
  it('redoes what was undone, in order', () => {
    const h = new History();
    h.push(net(0)); // 0 -> 1
    h.push(net(1)); // 1 -> 2
    expect(x(h.undo(net(2)))).toBe(1);
    expect(x(h.undo(net(1)))).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(x(h.redo(net(0)))).toBe(1);
    expect(x(h.redo(net(1)))).toBe(2);
    expect(h.canRedo).toBe(false);
    expect(x(h.undo(net(2)))).toBe(1);
  });

  it('forgets the redo steps after a new change', () => {
    const h = new History();
    h.push(net(0));
    h.undo(net(1));
    expect(h.canRedo).toBe(true);
    h.push(net(0));
    expect(h.canRedo).toBe(false);
    expect(h.redo(net(5))).toBeUndefined();
  });

  it('keeps copies, not the live net', () => {
    const h = new History();
    const live = net(3);
    h.push(live);
    live.points[0] = 9;
    expect(x(h.undo(live))).toBe(3);
    live.points[0] = 4;
    expect(x(h.redo(live))).toBe(9);
  });
});
