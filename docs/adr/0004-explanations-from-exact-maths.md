# Explanations come from exact maths, not a learned model

The Explain button suggests the change that lowers the RMS most and says why. Every Task has a known Target on the same Layout, so the best change, its predicted Match gain and the surface region it influences (via the basis functions) can be computed exactly with the existing grading code. We did not train a model to run in the browser's WebGPU: it would need training data and shipped weights, and its "explanation" would only approximate what the maths already states exactly.

## Considered options

- A small neural network on WebGPU producing suggestions plus attributions (XAI): rejected because the answer is already computable and a model would be less faithful, harder to test and heavier to ship.
- Keep the Hint's largest control-point gap: rejected because it ignores how much each change helps the RMS.
