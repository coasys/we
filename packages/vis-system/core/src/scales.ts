/**
 * Scales: a domain of data values mapped to a range of pixels (or of colours), and the ticks an axis
 * marks them with.
 *
 * Written here rather than taken from a library: what a chart needs is a linear scale with nice ticks,
 * a band scale, a time scale and an ordinal one, which is a page of arithmetic, and keeping it here
 * keeps the engine free of dependencies. Ticks follow the familiar rule (steps of 1, 2 or 5 times a
 * power of ten) so an axis reads the way axes everywhere read.
 */
import { boundaries, label, readCalendar } from '@we/calendar';

const E10 = Math.sqrt(50);
const E5 = Math.sqrt(10);
const E2 = Math.sqrt(2);

/** The step between ticks that gives about `count` of them over `[start, stop]`: 1, 2 or 5 × 10ⁿ. */
export function tickStep(start: number, stop: number, count: number): number {
  const span = Math.abs(stop - start);
  if (!(span > 0) || !(count > 0)) return 0;
  const raw = span / count;
  const power = Math.floor(Math.log10(raw));
  const error = raw / 10 ** power;
  const factor = error >= E10 ? 10 : error >= E5 ? 5 : error >= E2 ? 2 : 1;
  return factor * 10 ** power;
}

/** Round numbers between `start` and `stop`, about `count` of them. */
export function niceTicks(start: number, stop: number, count = 5): number[] {
  if (start === stop) return [start];
  const reverse = stop < start;
  const [lo, hi] = reverse ? [stop, start] : [start, stop];
  const step = tickStep(lo, hi, count);
  if (!step || !Number.isFinite(step)) return [];
  const first = Math.ceil(lo / step);
  const last = Math.floor(hi / step);
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) ticks.push(Number((i * step).toPrecision(12)));
  return reverse ? ticks.reverse() : ticks;
}

/** The domain widened to the nearest ticks outside it, so the axis starts and ends on one. */
export function niceDomain(lo: number, hi: number, count = 5): [number, number] {
  if (lo === hi) return lo === 0 ? [0, 1] : [Math.min(0, lo), Math.max(0, hi)];
  const step = tickStep(lo, hi, count);
  if (!step) return [lo, hi];
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
}

export interface LinearScale {
  type: 'linear' | 'time';
  domain: [number, number];
  range: [number, number];
  clamp: boolean;
  (value: number): number;
  invert(pixel: number): number;
}

export function linearScale(
  domain: [number, number],
  range: [number, number],
  clamp = false,
  type: 'linear' | 'time' = 'linear',
): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  const scale = ((value: number) => {
    let t = (value - d0) / span;
    if (clamp) t = Math.min(1, Math.max(0, t));
    return r0 + t * (r1 - r0);
  }) as LinearScale;
  scale.type = type;
  scale.domain = domain;
  scale.range = range;
  scale.clamp = clamp;
  scale.invert = (pixel: number) => d0 + ((pixel - r0) / (r1 - r0 || 1)) * span;
  return scale;
}

/**
 * A continuous scale through a transform: `log` (base 10) for values spanning orders of magnitude,
 * `sqrt` for sizes that should read by area. Values a log cannot take (zero and below) are NaN.
 */
export function transformedScale(
  kind: 'log' | 'sqrt',
  domain: [number, number],
  range: [number, number],
  clamp = false,
): LinearScale {
  const f =
    kind === 'log'
      ? (v: number) => (v > 0 ? Math.log10(v) : Number.NaN)
      : (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v));
  const g = kind === 'log' ? (v: number) => 10 ** v : (v: number) => Math.sign(v) * v * v;
  const inner = linearScale([f(domain[0]), f(domain[1])], range, clamp);
  const scale = ((value: number) => inner(f(value))) as LinearScale;
  scale.type = 'linear';
  scale.domain = domain;
  scale.range = range;
  scale.clamp = clamp;
  scale.invert = (pixel: number) => g(inner.invert(pixel));
  return scale;
}

/** Ticks for a log axis: 1, 2 and 5 in each decade the domain covers, thinned to about `count`. */
export function logTicks(lo: number, hi: number, count = 6): number[] {
  if (!(lo > 0) || !(hi > lo)) return [];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++)
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e;
      if (v >= lo - 1e-9 && v <= hi + 1e-9) out.push(Number(v.toPrecision(12)));
    }
  if (out.length <= count * 1.5) return out;
  return out.filter((v) => Math.abs(Math.log10(v) % 1) < 1e-9);
}

export interface BandScale {
  type: 'band' | 'point';
  domain: string[];
  range: [number, number];
  bandwidth: number;
  step: number;
  (value: unknown): number;
  /** The domain value under a pixel, or undefined between bands. */
  invert(pixel: number): string | undefined;
}

export function bandScale(
  domain: string[],
  range: [number, number],
  padding = 0.1,
  type: 'band' | 'point' = 'band',
  paddingOuter?: number,
): BandScale {
  const [r0, r1] = range;
  const n = domain.length;
  const inner = type === 'band' ? padding : 1;
  const outer = paddingOuter ?? (type === 'band' ? padding / 2 : 0.5);
  const step = n ? (r1 - r0) / Math.max(1, n - inner + outer * 2) : 0;
  const bandwidth = type === 'band' ? step * (1 - inner) : 0;
  const start = r0 + step * outer;
  const index = new Map(domain.map((value, i) => [value, i]));
  const scale = ((value: unknown) => {
    const i = index.get(String(value));
    return i === undefined ? Number.NaN : start + i * step;
  }) as BandScale;
  scale.type = type;
  scale.domain = domain;
  scale.range = range;
  scale.bandwidth = bandwidth;
  scale.step = step;
  scale.invert = (pixel: number) => {
    const i = Math.floor((pixel - start + (type === 'point' ? step / 2 : 0)) / (step || 1));
    return i >= 0 && i < n ? domain[i] : undefined;
  };
  return scale;
}

/**
 * A band scale with its categories in groups, each group under a header `header` pixels tall and
 * followed by `gap` pixels: the workstreams of a roadmap. The rest of the range is shared out in
 * equal rows, each band centred in its row, `padding` of the row left empty.
 */
export function groupedBandScale(
  groups: { name: string; members: string[] }[],
  range: [number, number],
  padding: number,
  header: number,
  gap: number,
): BandScale & { headers: { name: string; at: number; size: number }[] } {
  const [r0, r1] = range;
  const dir = r1 >= r0 ? 1 : -1;
  const rows = groups.reduce((n, g) => n + g.members.length, 0);
  const fixed = groups.length * header + Math.max(0, groups.length - 1) * gap;
  const step = rows ? Math.max(0, Math.abs(r1 - r0) - fixed) / rows : 0;
  const bandwidth = step * (1 - padding);
  const starts = new Map<string, number>();
  const order: string[] = [];
  const headers: { name: string; at: number; size: number }[] = [];
  let cursor = 0;
  for (const [gi, g] of groups.entries()) {
    headers.push({ name: g.name, at: r0 + dir * cursor, size: header });
    cursor += header;
    for (const m of g.members) {
      starts.set(m, cursor);
      order.push(m);
      cursor += step;
    }
    if (gi < groups.length - 1) cursor += gap;
  }
  const scale = ((value: unknown) => {
    const c = starts.get(String(value));
    return c === undefined ? Number.NaN : r0 + dir * (c + (step - bandwidth) / 2) - (dir < 0 ? bandwidth : 0);
  }) as BandScale & { headers: typeof headers };
  scale.type = 'band';
  scale.domain = order;
  scale.range = range;
  scale.bandwidth = bandwidth;
  scale.step = step;
  scale.headers = headers;
  scale.invert = (pixel: number) => {
    const off = (pixel - r0) * dir;
    return order.find((m) => {
      const c = starts.get(m) as number;
      return off >= c && off < c + step;
    });
  };
  return scale;
}

// ─── Time ─────────────────────────────────────────────────────────────────────

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Gregorian steps, finest first, as the axis climbs them: unit, count, approximate length. */
const TIME_STEPS: [unit: 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year', count: number, ms: number][] = [
  ['second', 1, SECOND],
  ['second', 15, 15 * SECOND],
  ['minute', 1, MINUTE],
  ['minute', 15, 15 * MINUTE],
  ['hour', 1, HOUR],
  ['hour', 3, 3 * HOUR],
  ['hour', 6, 6 * HOUR],
  ['hour', 12, 12 * HOUR],
  ['day', 1, DAY],
  ['day', 7, 7 * DAY],
  ['day', 14, 14 * DAY],
  ['month', 1, 30 * DAY],
  ['month', 3, 91 * DAY],
  ['year', 1, 365 * DAY],
  ['year', 5, 5 * 365 * DAY],
  ['year', 10, 10 * 365 * DAY],
  ['year', 50, 50 * 365 * DAY],
  ['year', 100, 100 * 365 * DAY],
];

export interface TimeTick {
  at: number;
  label: string;
  /** For calendar ticks, the unit and the stretch it starts, so an axis can shade or name it. */
  unit?: string;
  end?: number;
  rest?: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * An instant as a pattern names it, in UTC: `%b` Sep, `%B` September, `%e` 28, `%d` 08, `%Y` 2026,
 * `%y` 26, `%a` Mon, `%H` 09, `%M` 05, `%%` a percent sign. Anything else is kept as written.
 */
export function formatTime(at: number, pattern: string): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return pattern.replace(/%([bBedYyaHM%])/g, (_, k: string) => {
    switch (k) {
      case 'b':
        return MONTHS[d.getUTCMonth()];
      case 'B':
        return MONTH_NAMES[d.getUTCMonth()];
      case 'e':
        return String(d.getUTCDate());
      case 'd':
        return pad(d.getUTCDate());
      case 'Y':
        return String(d.getUTCFullYear());
      case 'y':
        return pad(d.getUTCFullYear() % 100);
      case 'a':
        return WEEKDAYS[d.getUTCDay()];
      case 'H':
        return pad(d.getUTCHours());
      case 'M':
        return pad(d.getUTCMinutes());
      default:
        return '%';
    }
  });
}

/**
 * The label a tick gets when no format is given, chosen by the step: years by number; months by
 * name, with the year marked where it turns (`Jan '27`) unless the axis starts there; days as
 * `28 Sep`; finer steps as a clock time.
 */
function timeLabel(at: number, unit: string, first: boolean): string {
  switch (unit) {
    case 'year':
      return formatTime(at, '%Y');
    case 'month':
      return new Date(at).getUTCMonth() === 0 && !first ? formatTime(at, "%b '%y") : formatTime(at, '%b');
    case 'day':
      return formatTime(at, '%e %b');
    default:
      return formatTime(at, '%H:%M');
  }
}

/**
 * Gregorian ticks (in UTC) between two instants, about `count` of them: the calendar step whose
 * count comes nearest (by ratio) to the one asked for — months over a year, fortnights over a
 * quarter. `format` names them by pattern (see {@link formatTime}); absent, by the step.
 */
export function gregorianTicks(from: number, to: number, count = 6, format?: string): TimeTick[] {
  if (!(to > from)) return [];
  const target = (to - from) / count;
  let best = TIME_STEPS[TIME_STEPS.length - 1];
  for (const s of TIME_STEPS) {
    if (Math.abs(Math.log(s[2] / target)) < Math.abs(Math.log(best[2] / target))) best = s;
  }
  const [unit, step] = best.slice(0, 2) as [(typeof TIME_STEPS)[number][0], number];
  const named = (ticks: TimeTick[]): TimeTick[] =>
    ticks.map((t, i) => ({ ...t, label: format ? formatTime(t.at, format) : timeLabel(t.at, unit, i === 0) }));
  return named(stepTicks(from, to, unit, step));
}

function stepTicks(from: number, to: number, unit: (typeof TIME_STEPS)[number][0], step: number): TimeTick[] {
  const ticks: TimeTick[] = [];
  const start = new Date(from);
  let cursor: Date;
  if (unit === 'year') {
    const y = Math.ceil(start.getUTCFullYear() / step) * step;
    cursor = new Date(Date.UTC(y, 0, 1));
    if (cursor.getTime() < from) cursor = new Date(Date.UTC(y + step, 0, 1));
    while (cursor.getTime() <= to && ticks.length < 500) {
      ticks.push({ at: cursor.getTime(), label: '', unit });
      cursor = new Date(Date.UTC(cursor.getUTCFullYear() + step, 0, 1));
    }
    return ticks;
  }
  if (unit === 'month') {
    let m = start.getUTCFullYear() * 12 + start.getUTCMonth();
    m = Math.ceil(m / step) * step;
    for (; ticks.length < 500; m += step) {
      const at = Date.UTC(Math.floor(m / 12), m % 12, 1);
      if (at < from) continue;
      if (at > to) break;
      ticks.push({ at, label: '', unit });
    }
    return ticks;
  }
  const stepMs =
    unit === 'day' ? step * DAY : unit === 'hour' ? step * HOUR : unit === 'minute' ? step * MINUTE : step * SECOND;
  // Days and coarser start at midnight UTC; a week starts on a Monday.
  let at = Math.ceil(from / stepMs) * stepMs;
  if (unit === 'day' && step % 7 === 0) {
    const monday = Math.ceil(from / DAY) * DAY;
    const dow = (new Date(monday).getUTCDay() + 6) % 7;
    at = monday + ((7 - dow) % 7) * DAY;
  }
  for (; at <= to && ticks.length < 500; at += stepMs) ticks.push({ at, label: '', unit });
  return ticks;
}

/**
 * Ticks named by a calendar's units: the finest of `units` (largest first) that gives no more than
 * `max` ticks over the range — so zooming in from a decade goes from Games to Spins to Plays.
 */
export function calendarTicks(
  calendar: unknown,
  units: readonly string[] | undefined,
  from: number,
  to: number,
  max = 40,
): TimeTick[] {
  const doc = readCalendar(calendar);
  if (!doc || !(to > from)) return [];
  const ids = units?.length ? units : doc.units.map((u) => u.id);
  let chosen: TimeTick[] = [];
  for (const id of ids) {
    const stretches = boundaries(doc, id, from, to);
    if (!stretches.length) continue;
    const starts = stretches.filter((s) => s.start >= from && s.start <= to);
    if (starts.length > max) break;
    chosen = stretches.map((s) => ({
      at: Math.max(from, s.start),
      end: s.end,
      unit: s.rest ? `${id}:rest` : id,
      rest: s.rest,
      label: s.rest ? s.name : label(doc, s.start, [id]) || s.name,
    }));
    if (starts.length * 2 > max) break;
  }
  return chosen;
}

// ─── Numbers ──────────────────────────────────────────────────────────────────

/** A number as an axis shows it: `d` (integer), `.Nf` (fixed), `%` (percent), or short (1.2k). */
export function formatNumber(value: number, format?: string): string {
  if (!Number.isFinite(value)) return '';
  if (format === 'd') return String(Math.round(value));
  if (format === '%') return `${Math.round(value * 100)}%`;
  const fixed = format?.match(/^\.(\d)f$/);
  if (fixed) return value.toFixed(Number(fixed[1]));
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${+(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${+(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${+(value / 1e3).toFixed(1)}k`;
  return String(Number(value.toPrecision(6)));
}

// ─── Colour ───────────────────────────────────────────────────────────────────

/**
 * The colours a nominal colour channel takes by default, in order: the theme's accent, then the
 * theme's colour roles, which a theme redefines for its own polarity (a scale position would flip
 * from a pale tint to a deep one between light and dark). A renderer resolves each name.
 */
export const CATEGORY_COLOURS = [
  'accent',
  'blue',
  'green',
  'orange',
  'purple',
  'red',
  'teal',
  'yellow',
  'pink',
  'neutral',
];

/** A sequential colour scale's two ends, by default: faint to full accent. */
export const SEQUENTIAL_COLOURS = ['accent-soft', 'accent'];

export function ordinalScale(domain: string[], range: readonly unknown[]): (value: unknown) => unknown {
  const index = new Map(domain.map((value, i) => [value, i]));
  return (value: unknown) => {
    const i = index.get(String(value));
    return i === undefined || !range.length ? range[0] : range[i % range.length];
  };
}
