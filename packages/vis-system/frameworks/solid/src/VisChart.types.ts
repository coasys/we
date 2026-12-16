import type { Datum, VisSpec } from '@we/vis-core';
import type { JSX } from 'solid-js';

/** What the chart needs of a clock: its range in view, and the moves that change it. */
export interface VisClock {
  get(): { viewFrom: number | null; viewTo: number | null; from: number | null; to: number | null; at: number | null };
  subscribe(listener: (state: unknown, cause: string) => void): () => void;
  setView(from: number | null, to: number | null): void;
  contribute(key: string, extent: readonly [number, number] | null): void;
}

/** The app's clocks by name, as the host lends them. */
export interface VisClocks {
  get(id: string): VisClock;
}

/** An interval selection: the span brushed along x, in data terms, and the data inside it. */
export interface VisBrush {
  from: unknown;
  to: unknown;
  data: Datum[];
}

export interface VisChartProps {
  /** The chart: marks, encodings, layers, slots and an optional time axis. See `@we/vis-core`. */
  spec?: VisSpec;
  /** The rows the spec draws, when the spec does not carry its own. */
  data?: Datum[];
  /** The clock whose range in view is the time axis; overrides `spec.time.clock`. */
  clock?: string;
  /** The app's clocks. Filled in by the host; a template names a clock and never passes this. */
  clocks?: VisClocks;
  /** What a press does: select one datum (`point`, the default), brush a span along x (`interval`), or nothing. */
  selection?: 'point' | 'interval' | 'none';
  /** Runs when a mark is pressed, with its datum as event; with null when the selection is cleared. */
  onSelect?: (datum: Datum | null) => void;
  /** Runs when the pointer moves onto a mark (its datum) or off every mark (null). */
  onHover?: (datum: Datum | null) => void;
  /** Runs when a span is brushed, with `{ from, to, data }` as event; with null when it is cleared. */
  onBrush?: (brush: VisBrush | null) => void;
  /** Draw on a canvas rather than in SVG past this many marks. Default 1500. */
  canvasAbove?: number;
  /** Show the generated data table under the chart, not only to screen readers. */
  showTable?: boolean;
  /** Template nodes placed by `spec.slots`, in order. */
  children?: JSX.Element;
}
