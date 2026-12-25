/**
 * Picture and structure comparison for a view suite: is this shot the baseline's, and what changed.
 *
 * ## Which pixel comparator
 *
 * `pixelmatch` over PNGs decoded by `pngjs`, both devDependencies of `@we/e2e`. Two pictures of different
 * sizes are padded to the larger one (transparent), and the padding counts as different. The ratio is the
 * count of differing pixels over all pixels of the padded picture.
 *
 * ## Verdicts
 *
 * - `same`: no pixel differs (after the masks, which are painted into both pictures) and the snapshot
 *   text is equal.
 * - `changed`: up to {@link CHANGED_A_LOT} of the pixels differ, or the snapshot text changed.
 * - `changed a lot`: more than that, or the picture's height moved by more than {@link HEIGHT_DELTA} pixels.
 * - `new`: there is no baseline. `missing`: there is a baseline and no shot.
 *
 * A pixel counts as different when its colour is further than {@link PIXEL_THRESHOLD} from the
 * baseline's (pixelmatch's YIQ distance, 0 to 1).
 */
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

import { pngSize } from './shots.mjs';

/** pixelmatch's per-pixel colour threshold. */
export const PIXEL_THRESHOLD = 0.1;

/** More than this share of the pixels differing is "changed a lot". */
export const CHANGED_A_LOT = 0.005;

/** A picture whose height moved by more than this many pixels is "changed a lot". */
export const HEIGHT_DELTA = 16;

/** A decoded picture copied onto a transparent canvas of `width` x `height`. */
function padded(png, width, height) {
  if (png.width === width && png.height === height) return png.data;
  const canvas = new PNG({ width, height });
  PNG.bitblt(png, canvas, 0, 0, png.width, png.height, 0, 0);
  return canvas.data;
}

/**
 * Compares two PNGs. Resolves with `{ diffPixels, ratio, sameSize, diff }`: how many pixels differ, that
 * over the pixels of the larger of the two, whether the pictures are the same size, and the diff picture
 * (a PNG buffer, or null when nothing differs). A size mismatch pads both to the larger and counts the
 * padding as different.
 */
export function comparePixels(actual, baseline, { threshold = PIXEL_THRESHOLD } = {}) {
  const a = PNG.sync.read(actual);
  const b = PNG.sync.read(baseline);
  const sameSize = a.width === b.width && a.height === b.height;
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const out = new PNG({ width, height });
  const diffPixels = pixelmatch(padded(a, width, height), padded(b, width, height), out.data, width, height, {
    threshold,
  });
  if (diffPixels === 0) return { diffPixels: 0, ratio: 0, sameSize, diff: null };
  return { diffPixels, ratio: diffPixels / (width * height), sameSize, diff: PNG.sync.write(out) };
}

/**
 * The lines that differ between two snapshot texts, as a unified-style list: ` ` for a line both have,
 * `-` for one only the baseline has, `+` for one only this run has. Only the changed lines and up to
 * `context` lines around them are kept. Empty when the texts are equal.
 */
export function diffText(baseline, actual, { context = 2 } = {}) {
  if (baseline === actual) return [];
  const a = baseline.split('\n');
  const b = actual.split('\n');
  // The longest common subsequence by lines: snapshots are a few hundred lines.
  const n = a.length;
  const m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const all = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      all.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) all.push(`- ${a[i++]}`);
    else all.push(`+ ${b[j++]}`);
  }
  while (i < n) all.push(`- ${a[i++]}`);
  while (j < m) all.push(`+ ${b[j++]}`);
  const keep = new Set();
  all.forEach((line, k) => {
    if (line[0] === ' ') return;
    for (let c = Math.max(0, k - context); c <= Math.min(all.length - 1, k + context); c++) keep.add(c);
  });
  return all.filter((_, k) => keep.has(k));
}

/**
 * The verdict on one state at one size. `baseline` is `{ png, aria }` or null; `shot` is `{ png, aria }` or
 * null (a state that was meant to be shot and was not). Resolves with `{ status, diffPixels, ratio,
 * heightDelta, ariaChanged, ariaDiff, diff }`.
 */
export function judge({
  shot,
  baseline,
  threshold = PIXEL_THRESHOLD,
  changedALot = CHANGED_A_LOT,
  heightDelta = HEIGHT_DELTA,
}) {
  const none = { diffPixels: null, ratio: null, heightDelta: null, ariaChanged: false, ariaDiff: [], diff: null };
  if (!shot && !baseline) throw new Error('judge: neither a shot nor a baseline');
  if (!shot) return { ...none, status: 'missing' };
  if (!baseline) return { ...none, status: 'new' };
  const pixels = comparePixels(shot.png, baseline.png, { threshold });
  const moved = Math.abs(pngSize(shot.png).height - pngSize(baseline.png).height);
  const ariaDiff = diffText(baseline.aria ?? '', shot.aria ?? '');
  const ariaChanged = ariaDiff.length > 0;
  let status = 'same';
  if (pixels.diffPixels > 0 || ariaChanged || moved > 0) status = 'changed';
  if (pixels.ratio > changedALot || moved > heightDelta) status = 'changed a lot';
  return {
    status,
    diffPixels: pixels.diffPixels,
    ratio: pixels.ratio,
    heightDelta: moved,
    ariaChanged,
    ariaDiff,
    diff: pixels.diff,
  };
}
