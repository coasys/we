/**
 * Reading a calendar document: what is wrong with it, said in sentences, and the calendar when
 * nothing is.
 *
 * Strict where leniency would mislead. A calendar half of whose units parse would put every moment
 * in the wrong place, so one problem anywhere and it reads as none: a template given an unreadable
 * calendar draws nothing rather than the wrong date. An editor shows the problems.
 */
import { type Calendar, CALENDAR_FORMAT, type CalendarUnit } from './types';

export const DAY_MS = 86_400_000;
const ID = /^[a-z][a-z0-9-]*$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LENGTH_KINDS = new Set(['years', 'days', 'ms']);

/** A YYYY-MM-DD date as [year, month 0-11, day], or null when it is not a real day. */
export function dateParts(value: unknown): [number, number, number] | null {
  if (typeof value !== 'string') return null;
  const match = DATE.exec(value);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(Date.UTC(y, m, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m || date.getUTCDate() !== d) return null;
  return [y, m, d];
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const whole = (value: unknown): value is number => positive(value) && Number.isInteger(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

/**
 * How long one of `units[index]` is, in milliseconds, or null when it is counted in years (or the
 * calendar does not say, which the problems report).
 */
export function fixedLength(units: readonly CalendarUnit[], index: number): number | null {
  const unit = units[index];
  if (!unit) return null;
  if (unit.length?.years !== undefined) return null;
  if (unit.length?.ms !== undefined) return unit.length.ms;
  if (unit.length?.days !== undefined) return unit.length.days * DAY_MS;
  if (unit.count !== undefined) {
    const child = fixedLength(units, index + 1);
    return child === null ? null : unit.count * child;
  }
  return null;
}

/** Everything wrong with a calendar document, as sentences. Empty when it reads. */
export function calendarProblems(document: unknown): string[] {
  const problems: string[] = [];
  if (!document || typeof document !== 'object' || Array.isArray(document)) return ['A calendar is an object.'];
  const c = document as Partial<Calendar>;
  if (c.format !== CALENDAR_FORMAT) {
    problems.push(
      typeof c.format === 'number' && c.format > CALENDAR_FORMAT
        ? `This calendar is written in a newer format (${c.format}) than this host reads.`
        : `A calendar says \`format: ${CALENDAR_FORMAT}\`.`,
    );
  }
  if (!text(c.id) || !ID.test(c.id)) problems.push('A calendar has an `id` of letters, digits and dashes.');
  if (!text(c.name)) problems.push('A calendar has a `name`.');
  const epoch = dateParts(c.epoch);
  if (!epoch) problems.push('`epoch` is a real day, written YYYY-MM-DD.');
  if (c.zone !== undefined && (!Number.isInteger(c.zone) || Math.abs(c.zone) > 14 * 60)) {
    problems.push('`zone` is whole minutes east of UTC, between -840 and 840.');
  }
  const units = Array.isArray(c.units) ? c.units : [];
  if (!units.length) problems.push('A calendar has at least one unit in `units`.');
  const seen = new Set<string>();
  units.forEach((unit, index) => {
    const at = `Unit ${index + 1}${unit && text(unit.id) ? ` (${unit.id})` : ''}`;
    if (!unit || typeof unit !== 'object') {
      problems.push(`${at} is not an object.`);
      return;
    }
    if (!text(unit.id) || !ID.test(unit.id)) problems.push(`${at} has an \`id\` of letters, digits and dashes.`);
    else if (seen.has(unit.id)) problems.push(`${at}: another unit or group is called that.`);
    else seen.add(unit.id);
    if (!text(unit.one) || !text(unit.many))
      problems.push(`${at} says what one and many are called (\`one\`, \`many\`).`);
    const length = unit.length ?? {};
    const kinds = (['years', 'days', 'ms'] as const).filter((key) => length[key] !== undefined);
    // A kind of length this reader does not know (one counted by the sky, say) would be misread as none.
    for (const key of Object.keys(length)) {
      if (!LENGTH_KINDS.has(key)) problems.push(`${at}: this host does not read a length in \`${key}\`.`);
    }
    if (kinds.length > 1) problems.push(`${at} gives its length one way: years, days or ms.`);
    if (kinds.includes('years')) {
      if (index !== 0) problems.push(`${at}: only the first unit is counted in years.`);
      if (!whole(length.years)) problems.push(`${at}: \`years\` is a whole number.`);
      if (epoch && epoch[1] === 1 && epoch[2] === 29) {
        problems.push('A calendar counted in years cannot start on 29 February: most years have none.');
      }
    }
    if (kinds.includes('days') && !positive(length.days)) problems.push(`${at}: \`days\` is a positive number.`);
    if (kinds.includes('ms') && !positive(length.ms)) problems.push(`${at}: \`ms\` is a positive number.`);
    if (unit.count !== undefined) {
      if (!whole(unit.count)) problems.push(`${at}: \`count\` is a whole number.`);
      if (index === units.length - 1) problems.push(`${at} counts the next unit, and there is none after it.`);
    }
    if (!kinds.length && unit.count === undefined)
      problems.push(`${at} says how long it is: a length, or a count of the next unit.`);
    if (index === units.length - 1 && !kinds.some((k) => k === 'days' || k === 'ms')) {
      problems.push(`${at} is the smallest unit, so it has a fixed length in days or ms.`);
    }
    if (index > 0 && kinds.length === 0 && unit.count !== undefined && fixedLength(units, index) === null) {
      problems.push(`${at}: every unit after the first has a fixed length, given or counted.`);
    }
    // Children that do not fill the unit leave a remainder, which has to be named and counted.
    const own = kinds.includes('years') ? null : kinds.length ? fixedLength(units, index) : null;
    const children = unit.count !== undefined ? fixedLength(units, index + 1) : null;
    const remainder = kinds.includes('years') || (own !== null && children !== null && unit.count! * children < own);
    if (own !== null && children !== null && unit.count! * children > own) {
      problems.push(`${at} is shorter than the ${unit.count} it holds.`);
    }
    if (kinds.length && unit.count === undefined && index < units.length - 1) {
      problems.push(`${at} has a length but does not say how many of the next unit it holds (\`count\`).`);
    }
    if (unit.rest !== undefined) {
      const rest = unit.rest;
      if (!rest || !text(rest.id) || !ID.test(rest.id)) problems.push(`${at}: its rest has an \`id\`.`);
      else if (seen.has(rest.id)) problems.push(`${at}: its rest's id is taken.`);
      else seen.add(rest.id);
      if (!text(rest?.one) || !text(rest?.many)) problems.push(`${at}: its rest says what one and many are called.`);
      const counted = units.findIndex((u) => u?.id === rest?.in);
      if (counted <= index) problems.push(`${at}: its rest is counted in (\`in\`) a unit listed after it.`);
      else if (fixedLength(units, counted) === null)
        problems.push(`${at}: its rest is counted in a unit of fixed length.`);
    } else if (remainder && unit.count !== undefined) {
      problems.push(`${at} holds ${unit.count} of the next unit, which leaves a remainder: name it in \`rest\`.`);
    }
    if (unit.numberedWithin !== undefined) {
      const above = units.findIndex((u) => u?.id === unit.numberedWithin);
      if (above < 0 || above >= index - 1) {
        problems.push(`${at}: \`numberedWithin\` names a unit more than one above it.`);
      }
    }
  });
  (Array.isArray(c.groups) ? c.groups : []).forEach((group, index) => {
    const at = `Group ${index + 1}${group && text(group.id) ? ` (${group.id})` : ''}`;
    if (!group || !text(group.id) || !ID.test(group.id)) problems.push(`${at} has an \`id\`.`);
    else if (seen.has(group.id)) problems.push(`${at}: a unit or another group is called that.`);
    else seen.add(group.id);
    if (!text(group?.one) || !text(group?.many)) problems.push(`${at} says what one and many are called.`);
    if (!units.some((u) => u?.id === group?.of)) problems.push(`${at} gathers (\`of\`) one of the calendar's units.`);
    if (!whole(group?.size)) problems.push(`${at}: \`size\` is a whole number.`);
    if (group?.count !== undefined && !whole(group.count)) problems.push(`${at}: \`count\` is a whole number.`);
  });
  (Array.isArray(c.spans) ? c.spans : []).forEach((span, index) => {
    const at = `Span ${index + 1}`;
    if (!span || !text(span.name)) problems.push(`${at} has a \`name\`.`);
    const from = dateParts(span?.from);
    const to = dateParts(span?.to);
    if (!from || !to) problems.push(`${at}: \`from\` and \`to\` are real days, written YYYY-MM-DD.`);
    else if (Date.UTC(...to) < Date.UTC(...from)) problems.push(`${at} ends before it starts.`);
  });
  if (c.label !== undefined) {
    if (!Array.isArray(c.label)) problems.push('`label` is a list of unit and group ids.');
    else
      for (const id of c.label)
        if (!seen.has(id)) problems.push(`\`label\` names "${String(id)}", which the calendar does not have.`);
  }
  return problems;
}

/** Each document read once: a template asks for a place on every row it draws. */
const read = new WeakMap<object, Calendar | null>();

/** The calendar a document is, or null when anything is wrong with it — see {@link calendarProblems}. */
export function readCalendar(document: unknown): Calendar | null {
  if (!document || typeof document !== 'object') return null;
  const known = read.get(document);
  if (known !== undefined) return known;
  const calendar = calendarProblems(document).length ? null : (document as Calendar);
  read.set(document, calendar);
  return calendar;
}
