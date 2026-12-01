/**
 * A row's `__subjectClass`, named as WE names the class.
 *
 * The contract's `RECORD_TYPE_KEY` is an entity name: a template draws a row with
 * `recordStore.displays[row.__subjectClass]` and compares it with `'TaskBlock'`. The executor
 * addresses a class by its target class IRI, because two apps can each have a class of one name
 * (`we://Topic` and `flux://Topic`). So a union read answers `__subjectClass: 'we://TaskBlock'`, and
 * a polymorphic member will too. This turns each IRI back into the name the class is registered
 * under in WE, in the row and in the members it carries.
 *
 * Both spellings are accepted. A value that is no registered class's target class stays as it is: a
 * name an older executor sent, or a class nothing in WE registered. So the read does not depend on
 * which executor answered it.
 */
import { type LivePage as Page, type LiveQuery, mapLiveQuery } from '@we/backend-shared';
import { getEntityNameByTargetClass } from '@we/entities';

const SUBJECT_CLASS = '__subjectClass';
const SUBJECT_CLASSES = '__subjectClasses';

/** How deep a row's members are followed. A polymorphic include nests; a model never does this deep. */
const MAX_DEPTH = 8;

/** The entity name of a class the executor named by `key`: a target class IRI, or already a name. */
export function entityNameOfClass(key: string, dataset?: unknown): string {
  return getEntityNameByTargetClass(key, dataset) ?? key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `row` with `changes`, as a new object of its class: the row itself is shared by every reader of its
 * question, and never changed.
 *
 * Copied with property definitions, never assignment: an `Ad4mModel` answers `id` from a getter with
 * no setter, and assigning a field of that name onto an object of the class throws. The copy's fields
 * are its own to change, whether or not the row's were frozen.
 */
export function copyRow<R extends object>(row: R, changes: Record<string, unknown>): R {
  const copy = Object.create(Object.getPrototypeOf(row) as object | null) as R;
  const own = Object.getOwnPropertyDescriptors(row);
  for (const descriptor of Object.values(own)) {
    descriptor.configurable = true;
    if ('value' in descriptor) descriptor.writable = true;
  }
  Object.defineProperties(copy, own);
  for (const [key, value] of Object.entries(changes))
    Object.defineProperty(copy, key, { value, writable: true, enumerable: true, configurable: true });
  return copy;
}

/**
 * `row` with its record types named: the row itself when nothing in it needed naming, a copy of it
 * otherwise. `seen` holds what each row walked so far became, so a row met twice is copied once and
 * a row that holds itself ends the walk.
 */
function nameOne(row: Record<string, unknown>, dataset: unknown, depth: number, seen: Map<object, object>): object {
  const done = seen.get(row);
  if (done) return done;
  seen.set(row, row);
  let changes: Record<string, unknown> | undefined;
  const type = row[SUBJECT_CLASS];
  if (typeof type === 'string') {
    const named = entityNameOfClass(type, dataset);
    if (named !== type) (changes ??= {})[SUBJECT_CLASS] = named;
  }
  const types = row[SUBJECT_CLASSES];
  if (Array.isArray(types)) {
    const named = (types as unknown[]).map((t) => (typeof t === 'string' ? entityNameOfClass(t, dataset) : t));
    if (named.some((t, i) => t !== types[i])) (changes ??= {})[SUBJECT_CLASSES] = named;
  }
  if (depth < MAX_DEPTH) {
    // Into every member, whether or not this row says its own class: a plain read of a collection has
    // no `__subjectClass` of its own, and its polymorphic `children` each do. A key starting with `_`
    // is an instance's own state, not data (an Ad4mModel keeps its perspective under `_perspective`),
    // so it is not walked.
    for (const key of Object.keys(row)) {
      if (key.startsWith('_')) continue;
      const value = row[key];
      if (Array.isArray(value)) {
        let members: unknown[] | undefined;
        value.forEach((member: unknown, i) => {
          if (!isRecord(member)) return;
          const named = nameOne(member, dataset, depth + 1, seen);
          if (named !== member) (members ??= [...(value as unknown[])])[i] = named;
        });
        if (members) (changes ??= {})[key] = members;
      } else if (isRecord(value)) {
        const named = nameOne(value, dataset, depth + 1, seen);
        if (named !== value) (changes ??= {})[key] = named;
      }
    }
  }
  const out = changes ? copyRow(row, changes) : row;
  seen.set(row, out);
  return out;
}

/**
 * `rows` with their record types named. A row with no `__subjectClass` keeps none, though its members
 * are named; a value that is not a row passes untouched.
 *
 * The rows are never changed: one live question's rows are shared by every reader of it, and another
 * reader sees them as the backend sent them. A row that needed naming is answered as a copy of its
 * class, the rest as they are, and a list with nothing to name is the same list.
 */
export function nameRecordTypes<T>(rows: T, dataset?: unknown): T {
  if (!Array.isArray(rows)) return rows;
  const seen = new Map<object, object>();
  let named: unknown[] | undefined;
  (rows as unknown[]).forEach((row, i) => {
    if (!isRecord(row)) return;
    const out = nameOne(row, dataset, 0, seen);
    if (out !== row) (named ??= [...(rows as unknown[])])[i] = out;
  });
  return (named ?? rows) as T;
}

/**
 * A live query whose rows come back with their record types named — see {@link nameRecordTypes}.
 * Each page is named before anyone sees it, the first one and every change after it.
 */
export function namingLive<T>(live: LiveQuery<Page<T>>, dataset: unknown): LiveQuery<Page<T>> {
  return mapLiveQuery(live, (page) => {
    const results = nameRecordTypes(page.results, dataset);
    return results === page.results ? page : { ...page, results };
  });
}
