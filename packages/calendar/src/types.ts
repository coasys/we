/**
 * A calendar, as the document a community writes: the units it keeps time by, nested, counted from an
 * epoch in a fixed zone.
 *
 * ## What it can say
 *
 * Units are listed largest first. Each is either a fixed length (`days`, `ms`) or a `count` of the
 * unit after it; the largest may instead run from one anniversary of the epoch to the next (`years`),
 * which is how a calendar stays with the sun without knowing anything about it. Where a unit holds
 * fewer children than its own length — thirteen 28-day months in a year of 365 days — the remainder is
 * its `rest`, named and counted in a unit below (the days out of time).
 *
 * `groups` gather runs of a unit within its parent (three months to a wheel), and `spans` are named
 * stretches by date (a term, a season of the year someone chose) that sit outside the counting.
 *
 * ## What it cannot say yet
 *
 * Lengths that follow the sky — a month from new moon to new moon, a season from equinox to solstice
 * — need astronomical anchors, which this format leaves room for (a unit's `length` is an object, and
 * a new kind of length is a new key) but does not have. Nor does it reimplement the civil calendar:
 * months and weekdays are the platform's (`Intl`), and a calendar here is a community's own.
 */

/** The format this code reads. A calendar written in a newer one is not guessed at. */
export const CALENDAR_FORMAT = 1;

/** What something is called: one of it, many of it, and in plain words. */
export interface CalendarName {
  /** "Spin". */
  one: string;
  /** "Spins". */
  many: string;
  /** What one is, in plain words, for a gloss: "a month of 28 days". */
  plain?: string;
  /** The ordinary noun it stands for, for "the third ___ of this year": "month". */
  noun?: string;
}

/** One unit of time, in the order the calendar lists them: largest first. */
export interface CalendarUnit extends CalendarName {
  /** Unique in the calendar; what a template names it by. */
  id: string;
  /**
   * How long one is, when it is not simply `count` of the next unit. `years` only on the first unit:
   * one runs from an anniversary of the epoch to the next. `days` are exactly 24 hours: the zone is
   * fixed, so no day is longer than another.
   */
  length?: { years?: number; days?: number; ms?: number };
  /** How many of the next unit one holds. With no `length`, that is also how long it is. */
  count?: number;
  /**
   * What is left of one after its `count` children — the days of a year after thirteen months of 28
   * days — and which unit below counts it (`in`). Needed whenever the children do not fill the unit.
   */
  rest?: CalendarName & { id: string; in: string };
  /**
   * The unit above whose start the index counts from, when it is not the one directly above: a
   * day's sixteen moves are numbered through the day, not within each quarter of it.
   */
  numberedWithin?: string;
  /** Names of particular positions, by their 1-based index: `{ "13": "Festival Spin" }`. */
  names?: Record<string, string>;
}

/** Runs of one unit, gathered within its parent: three Spins to a Wheel. */
export interface CalendarGroup extends CalendarName {
  id: string;
  /** The unit it gathers. */
  of: string;
  /** How many of it to one group. */
  size: number;
  /** How many groups there are; the positions after them belong to none. Absent: no end. */
  count?: number;
  names?: Record<string, string>;
}

/** A named stretch by date, outside the counting: a term, a residency, a season someone chose. */
export interface CalendarSpan {
  id?: string;
  name: string;
  /** The first day, YYYY-MM-DD, in the calendar's zone. */
  from: string;
  /** The last day, YYYY-MM-DD, included. */
  to: string;
  /** What kind of stretch it is, for a template to style by: "term", "break". */
  kind?: string;
}

export interface Calendar {
  format: number;
  /** What a space's settings key it by and a template names it by. */
  id: string;
  name: string;
  description?: string;
  /** The first day, YYYY-MM-DD. Not 29 February when the first unit is counted in years. */
  epoch: string;
  /** Minutes east of UTC, fixed all year: 60 is UTC+1. Default 0. */
  zone?: number;
  /** What the whole is called in a gloss of the first unit: "the tale". */
  whole?: string;
  /** What a label says for a moment before the epoch. */
  before?: string;
  units: CalendarUnit[];
  groups?: CalendarGroup[];
  spans?: CalendarSpan[];
  /** The unit and group ids a label names, in order. Default every unit, largest first. */
  label?: string[];
}

/** One position a moment is in. `start` and `end` are instants, milliseconds since 1970. */
export interface PlacePart {
  /** The unit, group or rest it is a position of. */
  id: string;
  /** 1-based. */
  index: number;
  /** Its own name when the calendar gives one, else "Spin 4". */
  name: string;
  start: number;
  /** The first instant after it. */
  end: number;
}

/** Where a moment falls. */
export interface Place {
  /** Whether it is before the epoch: then no unit, group or rest is set (dated spans still are). */
  before: boolean;
  /** By unit id. A unit the moment is not in — the months, during the days out of time — is absent. */
  units: Record<string, PlacePart>;
  /** By group id, for the groups the moment is in. */
  groups: Record<string, PlacePart>;
  /** The rest it is in, if any: a day out of time. */
  rest: PlacePart | null;
  /** The dated spans it is in. */
  spans: (PlacePart & { kind?: string })[];
}

/** One stretch between boundaries, as `boundaries` lists them. */
export interface CalendarStretch extends PlacePart {
  /** Whether it is a rest (days out of time) rather than a position of the unit asked for. */
  rest: boolean;
}
