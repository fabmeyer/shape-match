export function gridMesh(resU: number, resV: number): { triangles: Uint32Array; edges: Uint32Array } {
  const triangles = new Uint32Array((resU - 1) * (resV - 1) * 6);
  const edges = new Uint32Array(((resU - 1) * resV + resU * (resV - 1) + (resU - 1) * (resV - 1)) * 2);
  for (let j = 0, k = 0; j < resV - 1; j++) {
    for (let i = 0; i < resU - 1; i++, k += 6) {
      const a = j * resU + i;
      const b = a + 1;
      const c = a + resU;
      const d = c + 1;
      triangles.set([a, b, d, a, d, c], k);
    }
  }
  for (let j = 0, k = 0; j < resV; j++) {
    for (let i = 0; i < resU; i++) {
      const a = j * resU + i;
      if (i + 1 < resU) { edges.set([a, a + 1], k); k += 2; }
      if (j + 1 < resV) { edges.set([a, a + resU], k); k += 2; }
      if (i + 1 < resU && j + 1 < resV) { edges.set([a, a + resU + 1], k); k += 2; }
    }
  }
  return { triangles, edges };
}
