import { mat4, type Mat4 } from 'wgpu-matrix';
import type { BestFit } from './alignment.ts';
import { showModels } from './matchShow.ts';

// Draw the Target in the Learner's coordinates, leaving picking and editing unchanged.
export function overlayTargetModel(fit: BestFit | undefined, targetOffset: number): Mat4 {
  const fittedLearner = showModels(0, 1, fit, 0).learner;
  return mat4.multiply(mat4.inverse(fittedLearner), mat4.translation([-targetOffset, 0, 0]));
}
