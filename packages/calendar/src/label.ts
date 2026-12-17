/** Words for places: a label ("Game 2, Wheel 1, Spin 1, Play 1") and a gloss ("Play 11 is the eleventh day of this Spin."). */
import { placeOf } from './place';
import { readCalendar } from './read';
import type { Place } from './types';

const SMALL = [
  'zeroth',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TENTHS = [
  '',
  '',
  'twentieth',
  'thirtieth',
  'fortieth',
  'fiftieth',
  'sixtieth',
  'seventieth',
  'eightieth',
  'ninetieth',
];

/** An English ordinal in words up to the ninety-ninth ("twenty-eighth"), in figures after ("364th"). */
export function ordinal(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 20) return SMALL[n];
  if (n < 100) return n % 10 === 0 ? TENTHS[n / 10] : `${TENS[Math.floor(n / 10)]}-${SMALL[n % 10]}`;
  const last2 = n % 100;
  const suffix = last2 >= 11 && last2 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/**
 * A place in words: the names of the units and groups `ids` lists (default the calendar's `label`,
 * else every unit), joined with commas. A group the place is outside of is left out; while in a rest
 * its name stands once for the units it replaces, and the unit it is counted in is left out ("Game 2,
 * Day out of time 1"). `place` may be a moment instead. Empty for a calendar that does not read.
 */
export function label(document: unknown, place: Place | number | string | Date, ids?: readonly string[]): string {
  const calendar = readCalendar(document);
  if (!calendar) return '';
  const at = typeof place === 'object' && !(place instanceof Date) ? place : placeOf(calendar, place);
  if (at.before) return calendar.before ?? 'Before the epoch';
  const order = ids ?? calendar.label ?? calendar.units.map((u) => u.id);
  const restIn = at.rest ? calendar.units.find((u) => u.rest?.id === at.rest!.id)?.rest?.in : undefined;
  const parts: string[] = [];
  let restNamed = false;
  for (const id of order) {
    if (id === restIn) continue;
    const found = at.units[id] ?? at.groups[id];
    if (found) parts.push(found.name);
    else if (at.rest && !restNamed && calendar.units.some((u) => u.id === id)) {
      parts.push(at.rest.name);
      restNamed = true;
    }
  }
  return parts.join(', ');
}

/**
 * What a position means, in a sentence: "Spin 4 is the fourth month of this Game." With no index, what
 * one of the unit is: "A spin is a month of 28 days." (its `plain`, else just its name). Empty for a
 * unit or group the calendar does not have.
 */
export function gloss(document: unknown, unitId: string, index?: number): string {
  const calendar = readCalendar(document);
  if (!calendar) return '';
  const units = calendar.units;
  const at = units.findIndex((u) => u.id === unitId);
  const rest = units.find((u) => u.rest?.id === unitId)?.rest;
  const group = (calendar.groups ?? []).find((g) => g.id === unitId);
  const named = at >= 0 ? units[at] : (rest ?? group);
  if (!named) return '';
  if (index === undefined || !Number.isInteger(index) || index < 1) {
    const one = named.one.toLowerCase();
    const article = /^[aeiou]/.test(one) ? 'An' : 'A';
    return `${article} ${one} is ${named.plain ?? `a ${one}`}.`;
  }
  const name = (named as { names?: Record<string, string> }).names?.[String(index)] ?? `${named.one} ${index}`;
  const noun = named.noun ?? named.one.toLowerCase();
  // What it is counted within: its parent unit (or the one it is numbered within), the unit holding the rest, the unit a group gathers.
  let within: string | undefined;
  if (at > 0) within = units.find((u) => u.id === units[at].numberedWithin)?.one ?? units[at - 1].one;
  else if (rest) within = units.find((u) => u.rest?.id === unitId)?.one;
  else if (group) {
    const of = units.findIndex((u) => u.id === group.of);
    within = of > 0 ? units[of - 1].one : undefined;
  }
  const of = within ? `this ${within}` : (calendar.whole ?? `the ${calendar.name}`);
  return `${name} is the ${ordinal(index)} ${noun} of ${of}.`;
}
