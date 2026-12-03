export type SignalMode = 'toggle' | 'vote' | 'rating' | 'slider';

/** How the community wants many people's signals read as one number. */
export type SignalAggregate = 'count' | 'mean' | 'sum' | 'median';

/** Structural subset of SignalType — any object with these fields is accepted */
export interface SignalTypeData {
  icon: string;
  iconSecondary?: string;
  rangeMin: number;
  rangeMax: number;
  step?: number;
  mode: SignalMode;
  /**
   * How the numbers are read as one — the community's own choice, where it made one.
   *
   * Absent, the mode decides: a toggle counts, a vote nets out, a rating and a slider average. The
   * control used to do only that, so a `SignalType` saying `median` was drawn as a mean and the
   * vocabulary card beside it said "Aggregate: median" — one record, two answers.
   *
   * An aggregate the mode cannot express is ignored rather than obeyed: see `aggregateFor`.
   */
  aggregate?: SignalAggregate;
}

/** Minimal shape expected from a Signal record */
export interface SignalData {
  signalTypeId: string;
  value: number;
  author: string;
  /** Which of one person's reactions is their newest — see `compareWritten`. */
  id?: string;
  createdAt?: string | number;
}

export interface SignalControlProps {
  signalType: SignalTypeData;
  /**
   * How big the control is drawn, on `we-button`'s own scale. Defaults to `md`.
   *
   * A reaction is drawn at the weight of the thing it is about. On a record it is a control in its
   * own right; in a thread it sits under a reply beside "Reply", where a control the size of the
   * reply's own byline reads as the loudest thing in the conversation. The button carries the glyph
   * (`we-button` sizes a nested icon from its own size) and the count follows it down.
   */
  size?: 'xs' | 'sm' | 'md';
  /**
   * All signals attached to the parent entity for this signalType.
   * SignalControl computes myValue and aggregate internally from this array.
   */
  signals?: SignalData[];
  /**
   * Every DID that is the current user — `identity.ownDids`: this device first, then their other devices,
   * then their person. A reaction given from their other computer is theirs, so the control shows it
   * as their value; where two of their devices both reacted, the newest wins (`compareWritten`), the
   * same one every reader and the next press's cleanup pick.
   */
  myDids?: readonly string[];
  /**
   * The reaction given, or `null` to withdraw one.
   *
   * `null` rather than a zero, and the distinction is load-bearing: a zero is an ordinary value on
   * any type whose range includes it, and spelling a withdrawal as one made a 0–100 slider dragged
   * to the bottom indistinguishable from an unanswered one. See `spaceStore.upsertSignal`.
   */
  onSignal?: (value: number | null) => void;
  disabled?: boolean;
  /**
   * When true the component manages its own internal value state so it can be
   * used as a standalone interactive preview without wiring up myValue/onSignal.
   */
  preview?: boolean;
  class?: string;
  styles?: Record<string, string | number>;
}
