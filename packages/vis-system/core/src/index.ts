/**
 * `@we/vis-core`: WE's visualisation grammar — a subset of Vega-Lite's vocabulary, plus slots for
 * template nodes and a time axis bound to a clock — and the layout that turns a spec and its data
 * into a scene of positioned marks. No DOM and no framework: renderers draw the scene.
 */
export type * from './types';
export {
  layout,
  flatten,
  channelValue,
  markDef,
  timeExtent,
  sequenceRows,
  isPolarSpec,
  SEQUENCE_LIMIT,
  type LayoutOptions,
  type Leaf,
} from './layout';
export { describe, emphasisRuns, type TextRun, type VisDescription, type VisTable } from './describe';
export {
  validateSpec,
  MARKS,
  CHANNELS,
  TRANSFORMS,
  AGGREGATES,
  FIELD_TYPES,
  SCALE_TYPES,
  type VisProblem,
} from './validate';
export { applyTransforms, evalOver, readField, toNumber, toTime } from './transform';
export {
  bandScale,
  calendarTicks,
  CATEGORY_COLOURS,
  formatNumber,
  formatTime,
  gregorianTicks,
  groupedBandScale,
  linearScale,
  niceDomain,
  niceTicks,
  SEQUENTIAL_COLOURS,
  tickStep,
  type TimeTick,
} from './scales';
export { arcPath, areaPath, linePath, polarPoint } from './paths';
