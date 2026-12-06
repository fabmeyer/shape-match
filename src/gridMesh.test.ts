import { describe, expect, it } from 'vitest';
import { gridMesh } from './gridMesh.ts';

describe('rendered tessellation', () => {
  it('draws every edge of the actual triangles, including the cell diagonal', () => {
    const { triangles, edges } = gridMesh(3, 2);
    const edgeSet = new Set<string>();
    for (let i = 0; i < edges.length; i += 2) {
      edgeSet.add([edges[i], edges[i + 1]].sort((a, b) => a - b).join(','));
    }
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = triangles.slice(i, i + 3);
      for (const pair of [[a, b], [b, c], [c, a]]) {
        expect(edgeSet.has(pair.sort((x, y) => x - y).join(','))).toBe(true);
      }
    }
    expect(edgeSet).toEqual(new Set(['0,1', '1,4', '0,4', '3,4', '0,3', '1,2', '2,5', '1,5', '4,5']));
  });
});
