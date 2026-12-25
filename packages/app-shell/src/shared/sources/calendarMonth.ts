/**
 * A month, as rows a template can draw.
 *
 * The first host source, and the case that motivated the mechanism: a month grid needs to know which
 * weekday the 1st falls on, how many days the month has, and how many leading and trailing cells
 * make up whole weeks. None of that is expressible in the operator set — there is no arithmetic, no
 * date maths, and no way to generate a sequence — so before this, drawing a month meant a component
 * owning every pixel of it.
 *
 * With the days as data, the grid is an ordinary `$each` and a community can render a cell however
 * it likes: a dot, an event chip, a heat-map square. That is the difference between shipping a
 * calendar and letting people build calendars.
 *
 * Pure and synchronous, which is the contract every source keeps. The one impurity worth naming is
 * `isToday`, read from the clock at evaluation — a calendar that did not know today's date would be
 * a strange thing to insist on for purity's sake.
 */

export interface CalendarDay {
  /** `YYYY-MM-DD` — the key a template matches events against. */
  date: string;
  /** Day of the month, 1–31, for the label. */
  day: number;
  /** False for the leading and trailing cells that belong to the neighbouring months. */
  inMonth: boolean;
  isToday: boolean;
  /** 0 = Sunday … 6 = Saturday, for templates that style weekends. */
  weekday: number;
}

export interface CalendarMonthOptions {
  /** Any `YYYY-MM-DD` (or full ISO) inside the month to draw. Defaults to today. */
  month?: string;
  /**
   * Months to step from `month` (or from today) — negative for back.
   *
   * An offset rather than the template computing a new date, because `$setLocal` cannot store a
   * computed value: `from` takes a path and `value` is stored raw. What it *can* do is add to a
   * number, which is the schema layer's one arithmetic operator — so paging a calendar is
   * `{ $setLocal: 'monthOffset', by: 1 }` and every source reads the same offset.
   */
  offset?: number;
  /**
   * Which weekday a row starts on — 0 = Sunday, 1 = Monday. Defaults to Sunday.
   *
   * A prop rather than a locale lookup: the convention is a *community's*, not a browser's, and a
   * template is where a community's conventions belong.
   */
  weekStartsOn?: number;
  /**
   * Always emit six rows, so the grid does not change height between months.
   *
   * Defaults on. A calendar that reflows as you page through it is the sort of small wrongness
   * nobody reports and everybody feels.
   */
  fixedWeeks?: boolean;
}

const pad = (value: number) => String(value).padStart(2, '0');
const iso = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

/** Days in a month, leap years included — `day 0` of the next month is the last of this one. */
const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/**
 * A `month` option as a moment of the viewer's own calendar.
 *
 * A date on its own names a day, not a moment, so it is read by its parts. `new Date('2026-12-01')`
 * is midnight in UTC, which west of it is still the evening of 30 November: the grid drew November.
 */
function parseDay(month: string): Date {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(month);
  const parsed = new Date(month);
  if (!parts || Number.isNaN(parsed.getTime())) return parsed;
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
}

/**
 * The month a set of options points at, as a date anchored to the 1st.
 *
 * Anchored deliberately: stepping a month from the 31st lands on the 3rd of March coming out of
 * January, because `setMonth` overflows rather than clamping. That is the classic date bug, and one
 * a template could not work around.
 */
function anchorOf(options: CalendarMonthOptions): Date {
  const parsed = options.month ? parseDay(options.month) : new Date();
  // An unparseable `month` would otherwise produce `NaN-NaN-NaN` cells rather than an obvious
  // failure, so fall back to the current month and let the grid still draw.
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return new Date(base.getFullYear(), base.getMonth() + Number(options.offset ?? 0), 1);
}

export function calendarMonth(options: CalendarMonthOptions = {}): CalendarDay[] {
  const base = anchorOf(options);

  const year = base.getFullYear();
  const month = base.getMonth();
  const weekStart = (((options.weekStartsOn ?? 0) % 7) + 7) % 7;

  const today = new Date();
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());

  // How many cells of the previous month lead the grid, so the 1st lands under its own weekday.
  const firstWeekday = new Date(year, month, 1).getDay();
  const lead = (firstWeekday - weekStart + 7) % 7;

  const total = daysInMonth(year, month);
  const cells: CalendarDay[] = [];

  const push = (cellYear: number, cellMonth: number, cellDay: number, inMonth: boolean) => {
    const date = iso(cellYear, cellMonth, cellDay);
    cells.push({
      date,
      day: cellDay,
      inMonth,
      isToday: date === todayIso,
      weekday: new Date(cellYear, cellMonth, cellDay).getDay(),
    });
  };

  // Leading cells — the tail of the previous month. `new Date(year, month - 1)` handles January
  // rolling back to December of the prior year without a special case.
  const prev = new Date(year, month - 1, 1);
  const prevTotal = daysInMonth(prev.getFullYear(), prev.getMonth());
  for (let index = lead; index > 0; index -= 1) {
    push(prev.getFullYear(), prev.getMonth(), prevTotal - index + 1, false);
  }

  for (let day = 1; day <= total; day += 1) push(year, month, day, true);

  // Trailing cells — enough to complete the last week, and to reach six rows when asked.
  const target = options.fixedWeeks === false ? Math.ceil(cells.length / 7) * 7 : 42;
  const next = new Date(year, month + 1, 1);
  for (let day = 1; cells.length < target; day += 1) {
    push(next.getFullYear(), next.getMonth(), day, false);
  }

  return cells;
}

/**
 * The month a grid is showing, as a heading — "August 2026".
 *
 * A source rather than an interpolation of parts, because month *names* are a lookup and the schema has
 * no table to look them up in. Locale-aware via `toLocaleString`, which is the one place a browser
 * convention is the right answer: a month's name is a fact about a language, not about a community.
 */
export function monthLabel(options: CalendarMonthOptions = {}): string {
  return anchorOf(options).toLocaleString(undefined, { month: 'long', year: 'numeric' });
}

/** The year a grid is showing, on its own — for a picker that steps years separately. */
export function yearLabel(options: CalendarMonthOptions = {}): string {
  return String(anchorOf(options).getFullYear());
}

/** One month in the jump picker. */
export interface CalendarMonthOption {
  /** Short name, e.g. "Aug". */
  label: string;
  /** 0–11. */
  month: number;
  year: number;
  /**
   * Months from today — what a template writes back to its offset field.
   *
   * The whole reason this source exists. `$setLocal` sets a **literal** value and can only otherwise
   * add a constant, so a picker cannot compute "how far is March 2027 from now". What it *can* do is
   * read a value out of the row it is rendering (`from: '$month.offset'`), so the arithmetic is done
   * here and arrives as data. No new token, and the same trick works for any jump-to control.
   */
  offset: number;
  /** The real current month — worth marking even when the grid is showing a different year. */
  isThisMonth: boolean;
  /** The month the grid is currently on. */
  isShown: boolean;
}

/**
 * The twelve months of whichever year an offset lands in, each carrying its own offset from today.
 *
 * Paired with `yearLabel` and a pair of `by: ±12` buttons, this is a whole jump-to-month picker with
 * no new schema machinery: the year steps by arithmetic the schema already has, and the month is
 * chosen by reading a number out of the row.
 */
export function calendarMonths(options: CalendarMonthOptions = {}): CalendarMonthOption[] {
  const anchor = anchorOf(options);
  const year = anchor.getFullYear();
  const today = new Date();
  const fromToday = (month: number) => (year - today.getFullYear()) * 12 + (month - today.getMonth());

  return Array.from({ length: 12 }, (_, month) => ({
    label: new Date(year, month, 1).toLocaleString(undefined, { month: 'short' }),
    month,
    year,
    offset: fromToday(month),
    isThisMonth: month === today.getMonth() && year === today.getFullYear(),
    isShown: month === anchor.getMonth(),
  }));
}

/**
 * Today's date where the viewer is, as `YYYY-MM-DD`, or the day `days` away from it.
 *
 * In the form a date field is kept in, so "overdue" is `row.dueDate < today()` and "this week" is the
 * same comparison with `today({ days: 7 })`. Read from the clock when it is evaluated, as `isToday` is.
 */
export function today(options: { days?: number } = {}): string {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.trunc(Number(options.days ?? 0) || 0));
  return iso(day.getFullYear(), day.getMonth(), day.getDate());
}

/**
 * The day a moment falls on where the viewer is, as `YYYY-MM-DD` — the form `today` answers in.
 *
 * A record's time is an instant in UTC; which day it was is the viewer's question, so the answer is
 * read in their zone, as `today` is. Empty for anything that is not a moment, so it never equals a day.
 */
export function dayOf(options: { at?: unknown } = {}): string {
  const at = options.at;
  const ms = typeof at === 'number' ? at : typeof at === 'string' && at.trim() ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms)) return '';
  const day = new Date(ms);
  return iso(day.getFullYear(), day.getMonth(), day.getDate());
}

/** One day of a week, as a column heading needs it. */
export interface CalendarWeekDay {
  /** `YYYY-MM-DD` — the key a template matches records against. */
  date: string;
  day: number;
  isToday: boolean;
  weekday: number;
  /** The weekday's short name in the viewer's language, e.g. "Tue". */
  label: string;
}

/** The seven days of a week, `offset` weeks from the one `day` (or today) falls in. */
export function calendarWeek(
  options: { day?: string; offset?: number; weekStartsOn?: number } = {},
): CalendarWeekDay[] {
  const parsed = options.day ? parseDay(options.day) : new Date();
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const weekStart = (((options.weekStartsOn ?? 1) % 7) + 7) % 7;
  const back = (base.getDay() - weekStart + 7) % 7;
  const first = base.getDate() - back + 7 * Math.trunc(Number(options.offset ?? 0) || 0);
  const now = today();
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(base.getFullYear(), base.getMonth(), first + index);
    const date = iso(day.getFullYear(), day.getMonth(), day.getDate());
    return {
      date,
      day: day.getDate(),
      isToday: date === now,
      weekday: day.getDay(),
      label: day.toLocaleString(undefined, { weekday: 'short' }),
    };
  });
}
