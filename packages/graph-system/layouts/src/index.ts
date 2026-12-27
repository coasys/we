/**
 * `@we/graph-layouts` — positioning strategies, each a self-contained implementation of `Layout`.
 *
 * Split between one iterative layout (force, over d3-force) and deterministic ones. A module may
 * contribute more without touching this package; these are simply the set WE ships.
 */
export { bandsLayout } from './bands';
export type { BandsLayoutOptions } from './bands';
export { forceLayout } from './force';
export type { ForceLayoutOptions } from './force';
export { forestLayout } from './forest';
export type { ForestLayoutOptions, UnattachedPlacement } from './forest';
export { gridLayout, manualLayout, radialLayout, treeLayout } from './deterministic';
export { convexHull, seededRandom } from './force';
export { matrixLayout } from './matrix';
export type { MatrixLayoutOptions } from './matrix';
export { oriented } from './orient';
export { outlineOf } from './outline';
export type { OutlineOptions, OutlineRow } from './outline';
export { stacked } from './stack';
export type { Direction, OrientOptions } from './orient';
export type { GridLayoutOptions, ManualLayoutOptions, RadialLayoutOptions, TreeLayoutOptions } from './deterministic';

import { bandsLayout } from './bands';
import { gridLayout, manualLayout, radialLayout, treeLayout } from './deterministic';
import { forceLayout } from './force';
import { forestLayout } from './forest';
import { matrixLayout } from './matrix';
import { oriented } from './orient';
import { stacked } from './stack';

/** The default set, keyed by the id a template names in `layout.type`. */
export function defaultLayouts() {
  return {
    force: forceLayout,
    tree: treeLayout,
    forest: oriented(stacked(forestLayout, 'forest'), 'forest'),
    matrix: matrixLayout,
    radial: radialLayout,
    grid: gridLayout,
    manual: manualLayout,
    bands: bandsLayout,
  };
}
