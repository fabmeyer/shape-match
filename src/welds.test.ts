import { describe, expect, it } from 'vitest';
import { flatControlNet } from './controlNet.ts';
import { allTasks } from './target.ts';
import { weldRoots, withWelded } from './welds.ts';

const star = () => allTasks().find((t) => t.title.includes('Star'))!.start;

describe('Welded control points', () => {
  it('welds nothing on an open patch', () => {
    const net = flatControlNet(6, 6);
    expect(weldRoots(net)).toEqual([...Array(36).keys()]);
    expect(withWelded(net, [7])).toEqual([7]);
  });

  it('welds the seam twin and the whole collapsed cap of an extrusion (the Star)', () => {
    const net = star(); // 11 x 4: back cap, back outline, front outline, front cap; column 10 repeats column 0
    const at = (i: number, j: number) => j * net.countU + i;
    // a point of the front outline: only its seam twin
    expect(withWelded(net, [at(0, 2)])).toEqual([at(0, 2), at(10, 2)]);
    expect(withWelded(net, [at(4, 2)])).toEqual([at(4, 2)]);
    // a point of the front cap: the whole cap row
    expect(withWelded(net, [at(3, 3)])).toEqual(Array.from({ length: 11 }, (_, i) => at(i, 3)));
    // the back stays apart from the front
    expect(withWelded(net, [at(4, 1)])).not.toContain(at(4, 2));
  });

  it('keeps a seam apart once it has been torn', () => {
    const net = star();
    net.points[(2 * net.countU) * 4] += 0.5; // move P(0, 2) away from P(10, 2)
    const at = (i: number, j: number) => j * net.countU + i;
    expect(withWelded(net, [at(0, 2)])).toEqual([at(0, 2)]);
    expect(withWelded(net, [at(0, 1)])).toEqual([at(0, 1), at(10, 1)]); // the rest of the seam still holds
  });
});
