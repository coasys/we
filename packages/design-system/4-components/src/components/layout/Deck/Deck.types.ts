import type { JSX } from 'solid-js';

/** How a deck lays its items out: all at once in a grid, or one at a time. */
export type DeckView = 'spread' | 'stack';

/** What a deck says when its position changes. */
export interface DeckMove {
  /** The item now in view, from 0. */
  index: number;
  /** How many items the deck holds. */
  count: number;
  /** Whether the item in view is the last. */
  atEnd: boolean;
}

export interface DeckProps {
  /**
   * The items: ordinary nodes, one per item — usually a `$each` over records. Each top-level child
   * is one item, so wrap an item made of several nodes in one box.
   */
  children?: JSX.Element;
  /**
   * `spread` lays every item out in a grid to scan; `stack` shows one at a time, to swipe or step
   * through. Leave it unset for the deck to keep its own view, starting as a spread; set it to drive
   * the view from local state.
   */
  view?: DeckView;
  /** Called with the new view when somebody switches it. */
  onViewChange?: (view: DeckView) => void;
  /** Show the control that switches between spread and stack. Default true. */
  showViewToggle?: boolean;
  /** What the switch calls the two views. Defaults: "Spread" and "One at a time". */
  spreadLabel?: string;
  stackLabel?: string;
  /**
   * The item in view in a stack, from 0. Leave it unset for the deck to keep its own place; set it
   * to drive the place from local state.
   */
  index?: number;
  /**
   * Called whenever the item in view changes, with where the deck now is. Anything still playing in
   * the item that was left is paused before this runs.
   */
  onMove?: (move: DeckMove) => void;
  /** Called once the last item comes into view. */
  onEnd?: (move: DeckMove) => void;
  /**
   * The sentence the deck ends with — "That's today's hand. Tomorrow brings another." A deck is
   * finite: in a stack it shows under the last item, where the next would be; in a spread, after the
   * grid.
   */
  endText?: string;
  /** What the deck is, for somebody who cannot see it: "Today's hand". */
  label?: string;
  /** In a spread, the narrowest an item may be before the grid drops a column. Default '160px'. */
  minItemWidth?: string;
  /** In a stack, the widest the item in view may be. Default '26rem'. */
  stackWidth?: string;
  /** Space between items, and between the deck's parts. A space token or CSS length. Default '400'. */
  gap?: string;
  class?: string;
  styles?: Record<string, string | number>;
}
