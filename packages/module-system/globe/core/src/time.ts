/**
 * Rows over time: which of a layer's rows show at the moment its clock is at, and how strongly.
 *
 * ## What a template says
 *
 * `time` names the field holding each row's moment (`"createdAt"`, `"startDate"`), and nothing
 * else is needed: rows from before the moment show, rows from after it do not, so playing a month
 * shows things appearing as they happened. `window` keeps only the recent ones (`"7d"`), which reads
 * as "where is it busy now" rather than "how did it grow", and those leaving it fade out over the
 * last quarter of the window rather than vanishing, unless `fade` is false.
 *
 * A layer with no `time`, or a globe following no clock, or a clock nobody has set, draws every row,
 * exactly as it would have before any of this existed.
 *
 * ## Following the range in view
 *
 * A clock can also hold a range in view — what a timeline beside the globe is scrolled to. A layer
 * that says `inView` draws only rows whose moment lies within it, so scrolling the timeline scrolls
 * the map. That is a cut of its own, made with the moment's and not instead of it: with a moment set
 * the layer still draws only rows up to it (and, with `window`, only the recent ones), and of those
 * only the ones in view. The two answer different questions. `window` is relative and moves with the
 * moment — "the last week, wherever playback is" — while the view is absolute and moves when somebody
 * scrolls — "September, whatever is playing". With no view set an `inView` layer behaves as any other,
 * and a layer without `inView` ignores the view entirely.
 *
 * A row whose field holds no readable moment is drawn throughout: it can be placed, and nothing says
 * when it stops being true.
 *
 * ## What a style reads
 *
 * Each row shown carries `data.age`, in days since its moment, so a rule can make the newest stand
 * out: `{ "when": { "data.age": { "lt": 1 } }, "style": { "size": 18 } }`.
 *
 * ## Drawing only when it changes
 *
 * A clock moves every frame and redrawing every frame would be wasted on almost all of them, since
 * what is shown changes only when a row's moment is crossed or a fading row steps down. Rows are
 * sorted once by moment, so what shows is a range of that list, and {@link TimeIndex.signature}
 * names that range — plus the step of any fade under way — in a string. A layer redraws when the
 * string changes, and {@link followTime} is the loop that asks.
 */
import { parseDuration, toTime } from '@we/clock';
import type { LayerClock } from '@we/globe-protocol';

import type { Row } from './rows';
import { readPath } from './rows';

export interface TimeOptions {
  /** The field holding each row's moment: a date, a date-time, or milliseconds. Absent: no time. */
  time?: string;
  /** Only rows this recent show: `"7d"`, `"12h"`, or milliseconds. Absent: everything up to the moment. */
  window?: string | number;
  /** Whether rows leaving the window fade out over its last quarter. Default true. */
  fade?: boolean;
  /** Draw only rows whose moment is within the clock's range in view, when one is set. Default false. */
  inView?: boolean;
}

/** A range in view, `[from, to]`, or null for none. */
export type TimeView = readonly [number, number] | null;

/** What a layer draws at one moment. */
export interface TimeSlice {
  rows: Row[];
  /** Days since the row's moment, or undefined for a row with none. Read by a style as `data.age`. */
  age(row: Row): number | undefined;
  /** How strongly the row shows, 0 to 1: 1, except for one fading out of the window. */
  fade(row: Row): number;
}

const DAY = 86_400_000;
/** The share of the window, at its old end, over which rows fade out. */
const FADE_SHARE = 0.25;
/** Fades step in eighths, so a layer redraws a few times as a row fades rather than every frame. */
const FADE_STEPS = 8;

interface Timed {
  row: Row;
  time: number;
}

function lowerBound(timed: readonly Timed[], time: number, inclusive: boolean): number {
  // The first index whose time is greater than (or, inclusive, at least) `time`.
  let low = 0;
  let high = timed.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (inclusive ? timed[middle].time < time : timed[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A layer's rows sorted by moment, ready to be sliced at any moment cheaply. */
export class TimeIndex {
  private readonly timed: Timed[];
  private readonly untimed: Row[];
  private readonly window: number | undefined;
  private readonly fadeSpan: number;
  private readonly times = new Map<Row, number>();

  constructor(
    readonly rows: readonly Row[],
    readonly options: TimeOptions,
  ) {
    const field = options.time;
    this.timed = [];
    this.untimed = [];
    if (field) {
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const time = toTime(readPath(row, field));
        if (time === undefined) this.untimed.push(row);
        else {
          this.timed.push({ row, time });
          this.times.set(row, time);
        }
      }
      this.timed.sort((a, b) => a.time - b.time);
    }
    this.window = parseDuration(options.window);
    this.fadeSpan = this.window !== undefined && options.fade !== false ? this.window * FADE_SHARE : 0;
  }

  /** Whether this layer follows time at all: it names a field. */
  get timedLayer(): boolean {
    return !!this.options.time;
  }

  /** The span the rows' moments cover, or null when none has one. */
  extent(): [number, number] | null {
    if (!this.timed.length) return null;
    return [this.timed[0].time, this.timed[this.timed.length - 1].time];
  }

  /** The view this layer cuts by: the one given when it follows the view, else none. */
  private viewOf(view: TimeView | undefined): TimeView {
    return this.options.inView && view ? view : null;
  }

  /**
   * The range of sorted rows showing at `at` within `view`: those from `start` up to (not including)
   * `end`. Null for either leaves its cut unmade.
   */
  private range(at: number | null, view: TimeView): [number, number] {
    let start = 0;
    let end = this.timed.length;
    if (at !== null) {
      end = lowerBound(this.timed, at, false);
      if (this.window !== undefined) start = lowerBound(this.timed, at - this.window, false);
    }
    if (view) {
      start = Math.max(start, lowerBound(this.timed, view[0], true));
      end = Math.min(end, lowerBound(this.timed, view[1], false));
    }
    return [start, Math.max(start, end)];
  }

  /**
   * A string that changes exactly when what is drawn at `at` (within `view`, for a layer that follows
   * it) changes. Unset moments with no view, and layers without time, always give the same one.
   */
  signature(at: number | null, view?: TimeView): string {
    const cut = this.viewOf(view);
    if (!this.timedLayer || (at === null && cut === null)) return 'all';
    const [start, end] = this.range(at, cut);
    let step = '';
    if (at !== null && this.fadeSpan > 0 && this.window !== undefined && start < end) {
      // Rows fade once older than this; the step only moves while one of them is showing.
      const fadingFrom = at - this.window + this.fadeSpan;
      if (this.timed[start].time <= fadingFrom) step = `:${Math.floor(at / (this.fadeSpan / FADE_STEPS))}`;
    }
    return `${start}-${end}${step}`;
  }

  /**
   * What shows at `at` within `view`, or null when every row does: no time on this layer, or no moment
   * set and no view it follows.
   */
  slice(at: number | null, view?: TimeView): TimeSlice | null {
    const cut = this.viewOf(view);
    if (!this.timedLayer || (at === null && cut === null)) return null;
    const [start, end] = this.range(at, cut);
    // Age is counted back from the moment, or with none from the end of the view.
    const now = at ?? cut![1];
    const rows = [...this.untimed, ...this.timed.slice(start, end).map((entry) => entry.row)];
    const window = this.window;
    const fadeSpan = this.fadeSpan;
    return {
      rows,
      age: (row) => {
        const time = this.times.get(row);
        return time === undefined ? undefined : Math.max(0, now - time) / DAY;
      },
      fade: (row) => {
        const time = this.times.get(row);
        if (at === null || time === undefined || window === undefined || fadeSpan <= 0) return 1;
        const left = window - (at - time);
        if (left >= fadeSpan) return 1;
        // Stepped as the signature is, so what is drawn matches what was asked to be redrawn.
        return Math.max(0, Math.ceil((left / fadeSpan) * FADE_STEPS) / FADE_STEPS);
      },
    };
  }
}

/**
 * A layer's loop over time: it keeps the index for the layer's current rows, contributes their span
 * to the clock, and calls `redraw` when what shows changes — at most once a frame, and no more often
 * than `minInterval` milliseconds for a layer whose redraw is expensive (one that regroups rows, or
 * rebuilds a batch of shapes).
 *
 * With no clock, or no moment set and no view the layer follows, it never calls `redraw`: the layer
 * draws its rows as they are.
 */
export function followTime(
  context: { clock: LayerClock; onCleanup(cleanup: () => void): void },
  redraw: () => void,
  options: { minInterval?: number } = {},
) {
  const minInterval = options.minInterval ?? 0;
  let index: TimeIndex | null = null;
  let drawn = 'all';
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;

  const run = () => {
    frame = null;
    timer = null;
    if (!index) return;
    const next = index.signature(context.clock.at(), context.clock.view());
    if (next === drawn) return;
    drawn = next;
    last = performance.now();
    redraw();
  };

  const schedule = () => {
    if (frame !== null || timer !== null) return;
    const wait = minInterval - (performance.now() - last);
    if (wait > 0) timer = setTimeout(() => (frame = requestAnimationFrame(run)), wait);
    else frame = requestAnimationFrame(run);
  };

  const unsubscribe = context.clock.subscribe(() => {
    if (!index || index.signature(context.clock.at(), context.clock.view()) === drawn) return;
    schedule();
  });

  context.onCleanup(() => {
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
    if (frame !== null) cancelAnimationFrame(frame);
    context.clock.extent(null);
  });

  return {
    /**
     * The slice to draw for these rows now. Call it from every redraw, with the layer's current
     * options: the rows are indexed again only when the array or the time options change.
     */
    slice(rows: readonly Row[] | undefined, time: TimeOptions): TimeSlice | null {
      const list = Array.isArray(rows) ? rows : [];
      if (
        !index ||
        index.rows !== list ||
        index.options.time !== time.time ||
        index.options.window !== time.window ||
        index.options.fade !== time.fade ||
        index.options.inView !== time.inView
      ) {
        index = new TimeIndex(list, { time: time.time, window: time.window, fade: time.fade, inView: time.inView });
        context.clock.extent(index.extent());
      }
      const at = context.clock.at();
      const view = context.clock.view();
      drawn = index.signature(at, view);
      return index.slice(at, view);
    },
  };
}
