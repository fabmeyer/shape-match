// the ghost: the Learner surface as it was before a point move or a weight change, drawn as an outline with a
// faint fill (fs_before in surface.wgsl) so the learner sees what the change did. It shows while the change goes
// on and fades out after it ends; the next change takes a new ghost from the surface as it is then

export const GHOST_FULL = 1; // fully shown (the shader sets how strong its lines and fill are)
export const GHOST_HOLD_MS = 500; // stays fully visible this long after the change ends
export const GHOST_FADE_MS = 1200; // then fades out over this time

// how strongly the ghost shows, 0 … 1; endedAt: when the change ended, undefined while it goes on
export function ghostFade(now: number, endedAt: number | undefined): number {
  if (endedAt === undefined) return GHOST_FULL;
  const t = (now - endedAt - GHOST_HOLD_MS) / GHOST_FADE_MS;
  if (t <= 0) return GHOST_FULL;
  if (t >= 1) return 0;
  return GHOST_FULL * (1 - t * t * (3 - 2 * t)); // smooth fade
}

// which changes leave a ghost: moving points (directly or through a Surface point) and changing weights. Knot insertion, Reset, undo and redo
// don't; they replace the surface or its Layout, and a ghost of the old one would only confuse
export const leavesGhost = (kind: string) => kind === 'drag' || kind === 'surface-drag' || kind === 'weight';
