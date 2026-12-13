/**
 * Where a moment falls in a calendar, the span of any position in it, and the stretches between its
 * boundaries.
 *
 * Everything is worked in the calendar's own wall time — the instant shifted by its fixed zone — so a
 * day starts at its midnight and an anniversary falls on its date, then shifted back: every `start`
 * and `end` a caller sees is an instant.
 */
import { dateParts, DAY_MS, fixedLength, readCalendar } from './read';
import type { Calendar, CalendarStretch, CalendarUnit, Place, PlacePart } from './types';

const zoneMs = (calendar: Calendar) => (calendar.zone ?? 0) * 60_000;

/** The epoch's midnight, in wall time. */
function epochWall(calendar: Calendar): number {
  const [y, m, d] = dateParts(calendar.epoch)!;
  return Date.UTC(y, m, d);
}

/** The wall time `years` after the epoch: its anniversary. */
function anniversary(calendar: Calendar, years: number): number {
  const [y, m, d] = dateParts(calendar.epoch)!;
  return Date.UTC(y + years, m, d);
}

/** The name of a position: its own when the calendar gives one, else "Spin 4". */
function nameOf(item: { one: string; names?: Record<string, string> }, index: number): string {
  return item.names?.[String(index)] ?? `${item.one} ${index}`;
}

/** The start and end (wall time) of the first unit's position `index`, 1-based. */
function topSpan(calendar: Calendar, index: number): [number, number] {
  const unit = calendar.units[0];
  const years = unit.length?.years;
  if (years !== undefined) return [anniversary(calendar, (index - 1) * years), anniversary(calendar, index * years)];
  const length = fixedLength(calendar.units, 0)!;
  const start = epochWall(calendar) + (index - 1) * length;
  return [start, start + length];
}

/** Which position of the first unit a wall time is in, 1-based. */
function topIndex(calendar: Calendar, wall: number): number {
  const unit = calendar.units[0];
  const years = unit.length?.years;
  if (years !== undefined) {
    const [y] = dateParts(calendar.epoch)!;
    let k = Math.floor((new Date(wall).getUTCFullYear() - y) / years);
    while (anniversary(calendar, k * years) > wall) k -= 1;
    while (anniversary(calendar, (k + 1) * years) <= wall) k += 1;
    return k + 1;
  }
  return Math.floor((wall - epochWall(calendar)) / fixedLength(calendar.units, 0)!) + 1;
}

const part = (id: string, index: number, name: string, start: number, end: number, shift: number): PlacePart => ({
  id,
  index,
  name,
  start: start - shift,
  end: end - shift,
});

const NOWHERE: Place = Object.freeze({ before: true, units: {}, groups: {}, rest: null, spans: [] }) as Place;

/**
 * Where `at` (an instant, or anything `Date` reads) falls in `calendar`. A calendar that does not read
 * (see `calendarProblems`), or a moment that is not one, is before everything: nothing is set.
 */
export function placeOf(document: unknown, at: number | string | Date): Place {
  const calendar = readCalendar(document);
  const instant = at instanceof Date ? at.getTime() : typeof at === 'string' ? Date.parse(at) : at;
  if (!calendar || typeof instant !== 'number' || !Number.isFinite(instant)) return NOWHERE;
  const shift = zoneMs(calendar);
  const wall = instant + shift;
  const units = calendar.units;
  const place: Place = { before: false, units: {}, groups: {}, rest: null, spans: spansAt(calendar, wall, shift) };
  if (wall < epochWall(calendar)) return { ...NOWHERE, spans: place.spans };

  const wallStarts = new Map<string, number>();
  const top = topIndex(calendar, wall);
  let [start, end] = topSpan(calendar, top);
  place.units[units[0].id] = part(units[0].id, top, nameOf(units[0], top), start, end, shift);
  wallStarts.set(units[0].id, start);

  for (let i = 0; i < units.length - 1; i += 1) {
    const unit = units[i];
    if (unit.count === undefined) break;
    const childLength = fixedLength(units, i + 1)!;
    const offset = wall - start;
    const j = Math.floor(offset / childLength);
    if (j < unit.count) {
      const child = units[i + 1];
      const childStart = start + j * childLength;
      const from = child.numberedWithin ? wallStarts.get(child.numberedWithin) : undefined;
      const index = from === undefined ? j + 1 : Math.floor((wall - from) / childLength) + 1;
      start = childStart;
      end = childStart + childLength;
      place.units[child.id] = part(child.id, index, nameOf(child, index), start, end, shift);
      wallStarts.set(child.id, start);
      continue;
    }
    // Past its children: in the unit's rest, counted in a unit further down.
    const rest = unit.rest!;
    const counted = units.findIndex((u) => u.id === rest.in);
    const restLength = fixedLength(units, counted)!;
    const restStart = start + unit.count * childLength;
    const r = Math.floor((wall - restStart) / restLength);
    place.rest = part(rest.id, r + 1, nameOf(rest, r + 1), restStart, end, shift);
    start = restStart + r * restLength;
    end = start + restLength;
    const inRest = units[counted];
    place.units[inRest.id] = part(inRest.id, r + 1, nameOf(inRest, r + 1), start, end, shift);
    wallStarts.set(inRest.id, start);
    i = counted - 1;
  }

  for (const group of calendar.groups ?? []) {
    const of = place.units[group.of];
    if (!of) continue;
    const g = Math.floor((of.index - 1) / group.size);
    if (group.count !== undefined && g >= group.count) continue;
    const span = indexRun(calendar, group.of, of, g * group.size + 1, (g + 1) * group.size);
    place.groups[group.id] = { id: group.id, index: g + 1, name: nameOf(group, g + 1), start: span[0], end: span[1] };
  }
  return place;
}

/**
 * The instants from the start of position `first` to the end of position `last` of a unit, given
 * where one position of it (`known`) lies: siblings within one parent.
 */
function indexRun(calendar: Calendar, unitId: string, known: PlacePart, first: number, last: number): [number, number] {
  const index = calendar.units.findIndex((u) => u.id === unitId);
  if (index === 0) {
    const shift = zoneMs(calendar);
    return [topSpan(calendar, first)[0] - shift, topSpan(calendar, last)[1] - shift];
  }
  const length = fixedLength(calendar.units, index)!;
  const origin = known.start - (known.index - 1) * length;
  return [origin + (first - 1) * length, origin + last * length];
}

/** The dated spans a wall time is in. */
function spansAt(calendar: Calendar, wall: number, shift: number): Place['spans'] {
  const found: Place['spans'] = [];
  (calendar.spans ?? []).forEach((span, i) => {
    const start = Date.UTC(...dateParts(span.from)!);
    const end = Date.UTC(...dateParts(span.to)!) + DAY_MS;
    if (wall >= start && wall < end) {
      found.push({
        id: span.id ?? `span-${i + 1}`,
        index: i + 1,
        name: span.name,
        start: start - shift,
        end: end - shift,
        kind: span.kind,
      });
    }
  });
  return found;
}

/**
 * The instants a position spans, named by its indices from the first unit down: `{ game: 7, spin:
 * 10 }`. A rest is named by its id: `{ game: 2, 'out-of-time': 1 }`. Null for a position the calendar
 * does not have (Spin 14) or a calendar that does not read.
 */
export function unitSpan(document: unknown, position: Record<string, number>): { start: number; end: number } | null {
  const calendar = readCalendar(document);
  if (!calendar || !position || typeof position !== 'object') return null;
  const units = calendar.units;
  const index = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null);
  const top = index(position[units[0].id]);
  if (top === null) return null;
  const shift = zoneMs(calendar);
  let [start, end] = topSpan(calendar, top);
  const wallStarts = new Map<string, number>([[units[0].id, start]]);
  for (let i = 0; i < units.length - 1; i += 1) {
    const unit: CalendarUnit = units[i];
    const child = units[i + 1];
    const childLength = fixedLength(units, i + 1);
    if (unit.count === undefined || childLength === null) break;
    if (unit.rest && position[unit.rest.id] !== undefined) {
      const r = index(position[unit.rest.id]);
      const counted = units.findIndex((u) => u.id === unit.rest!.in);
      const restLength = fixedLength(units, counted)!;
      const restStart = start + unit.count * childLength;
      if (r === null || restStart + (r - 1) * restLength >= end) return null;
      return { start: restStart + (r - 1) * restLength - shift, end: restStart + r * restLength - shift };
    }
    const j = index(position[child.id]);
    if (j === null) break;
    const from = child.numberedWithin ? wallStarts.get(child.numberedWithin)! : start;
    const childStart = from + (j - 1) * childLength;
    if (childStart < start || childStart + childLength > start + unit.count * childLength) return null;
    start = childStart;
    end = childStart + childLength;
    wallStarts.set(child.id, start);
  }
  return { start: start - shift, end: end - shift };
}

/** At most this many stretches from one call: a decade of days is 3,653. */
export const MAX_STRETCHES = 5000;

/**
 * The positions of a unit (or group) from `from` to `to`, instants, one after another — and, between
 * them, the rests that interrupt them (the days out of time between one year's months and the next),
 * marked `rest: true`. Empty for a unit the calendar does not have. At most {@link MAX_STRETCHES}.
 */
export function boundaries(document: unknown, unitId: string, from: number, to: number): CalendarStretch[] {
  const calendar = readCalendar(document);
  if (!calendar || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const isGroup = (calendar.groups ?? []).some((g) => g.id === unitId);
  if (!isGroup && !calendar.units.some((u) => u.id === unitId)) return [];
  const shift = zoneMs(calendar);
  const out: CalendarStretch[] = [];
  let cursor = Math.max(from, epochWall(calendar) - shift);
  let guard = 0;
  while (cursor < to && out.length < MAX_STRETCHES && guard++ < MAX_STRETCHES * 4) {
    const place = placeOf(calendar, cursor);
    const found = isGroup ? place.groups[unitId] : place.units[unitId];
    const standsIn = place.rest && !isGroup ? restCovers(calendar, unitId, place.rest.id) : null;
    if (standsIn === 'counted' && found) {
      // A day out of time is a day: one stretch each, marked as rest.
      out.push({ ...found, rest: true });
      cursor = found.end;
    } else if (standsIn === 'between' || (!found && place.rest && !isGroup)) {
      out.push({ ...place.rest!, rest: true });
      cursor = place.rest!.end;
    } else if (found) {
      out.push({ ...found, rest: false });
      cursor = found.end;
    } else {
      // Outside any group (the Festival Spin is in no Wheel; so is a rest): step past what is here.
      const group = (calendar.groups ?? []).find((g) => g.id === unitId)!;
      const next = place.rest?.end ?? place.units[group.of]?.end;
      if (next === undefined || next <= cursor) break;
      cursor = next;
    }
  }
  return out;
}

/**
 * How a unit relates to a rest: `between` when the rest stands in its place (a Spin, during the days
 * out of time), `counted` when the rest is counted in it (each day out of time is a day), else null.
 */
function restCovers(calendar: Calendar, unitId: string, restId: string): 'between' | 'counted' | null {
  const units = calendar.units;
  const holder = units.findIndex((u) => u.rest?.id === restId);
  const counted = units.findIndex((u) => u.id === units[holder].rest!.in);
  const level = units.findIndex((u) => u.id === unitId);
  if (level === counted) return 'counted';
  return level > holder && level < counted ? 'between' : null;
}
