/**
 * A row's `__subjectClass`, named as WE names the class.
 *
 * The contract's `RECORD_TYPE_KEY` is an entity name: a template draws a row with
 * `recordStore.displays[row.__subjectClass]` and compares it with `'TaskBlock'`. The type index of
 * ADAM names a class by its target class IRI, because two apps can each have a class of one name
 * (`we://Topic` and `flux://Topic`). So the reader sets the class IRI on a row of a union and on a
 * polymorphic member. This turns each IRI back into the name that the class is registered under in
 * WE, in the row and in the members that it carries.
 *
 * A value that is not the target class of a registered class stays as it is: for example, a class
 * that nothing in WE registered.
 */
import { getEntityNameByTargetClass } from '@we/entities';

const SUBJECT_CLASS = '__subjectClass';
const SUBJECT_CLASSES = '__subjectClasses';

/** How deep a row's members are followed. A polymorphic include nests; a model never does this deep. */
const MAX_DEPTH = 8;

/** The entity name of the class that `key` names: a target class IRI, or already a name. */
export function entityNameOfClass(key: string, dataset?: unknown): string {
  return getEntityNameByTargetClass(key, dataset) ?? key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nameOne(row: Record<string, unknown>, dataset: unknown, depth: number, seen: WeakSet<object>): void {
  if (seen.has(row)) return;
  seen.add(row);
  const type = row[SUBJECT_CLASS];
  if (typeof type === 'string') row[SUBJECT_CLASS] = entityNameOfClass(type, dataset);
  const types = row[SUBJECT_CLASSES];
  if (Array.isArray(types)) {
    row[SUBJECT_CLASSES] = (types as unknown[]).map((t) => (typeof t === 'string' ? entityNameOfClass(t, dataset) : t));
  }
  if (depth >= MAX_DEPTH) return;
  // Into every member, whether or not this row says its own class: a plain read of a collection has
  // no `__subjectClass` of its own, and its polymorphic `children` each do. A key starting with `_` is
  // an instance's own state, not data (an Ad4mModel keeps its perspective under `_perspective`), so it
  // is not walked.
  for (const key of Object.keys(row)) {
    if (key.startsWith('_')) continue;
    const value = row[key];
    if (Array.isArray(value)) {
      for (const member of value) if (isRecord(member)) nameOne(member, dataset, depth + 1, seen);
    } else if (isRecord(value)) {
      nameOne(value, dataset, depth + 1, seen);
    }
  }
}

/**
 * Name the record types of `rows` in place, and answer the rows. A row with no `__subjectClass` keeps
 * none, though its members are named; a value that is not a row passes untouched.
 */
export function nameRecordTypes<T>(rows: T, dataset?: unknown): T {
  if (Array.isArray(rows)) {
    const seen = new WeakSet<object>();
    for (const row of rows) if (isRecord(row)) nameOne(row, dataset, 0, seen);
  }
  return rows;
}
