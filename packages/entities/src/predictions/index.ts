/**
 * Writes drawn before they land, from a speculative run of the operation that will make them — see
 * `registry.ts` for the lifecycle, `overlay.ts` for how one meets a result, `live.ts` for the reads,
 * `held.ts` for what a speculative run reads first, `previews.ts` for what one surface previews.
 */
export { applyPredictions, predictionFingerprint, readShapeOf, type ReadShape } from './overlay';
export { withPredictedPages, withPredictedRows, withPredictions } from './live';
export { type HeldRead, type HeldRow } from './held';
export { createPreviewLayer, type PreviewLayer } from './previews';
export {
  bindPredictions,
  boundPredictions,
  createPredictions,
  datasetKey,
  type PredictedWrite,
  type Prediction,
  type Predictions,
  type PredictionSource,
} from './registry';
