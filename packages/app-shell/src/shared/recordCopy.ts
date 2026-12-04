/**
 * A held record with some fields written over it, as a new object of the record's own class — so a
 * signal holding it notifies, and a reader keyed on identity sees the change.
 *
 * The copy is made with property definitions, never assignment. A backend's record class may answer
 * a field from its prototype: AD4M's model holds `id` as a getter with no setter, over a field of its
 * own. `Object.assign` onto an object of that class sets `id`, and setting a getter-only property
 * throws (`Cannot set property id … which has only a getter`), so the write landed and the held copy
 * stayed stale. Defining the copy's own properties never calls an inherited accessor: a field
 * written over the record shadows the prototype's answer with the value written, and every other
 * field reads as the record did.
 *
 * The copy's fields are its own to change, whatever the record's were: a row a live read handed out
 * is shared by every reader of it and frozen, in a development build, and a frozen field's
 * descriptor copied as it is would make the copy's field one no write could replace.
 */
export function withOwnFields<T extends object>(record: T, fields: Partial<T>): T {
  const copy = Object.create(Object.getPrototypeOf(record) as object | null) as T;
  const own = Object.getOwnPropertyDescriptors(record);
  for (const descriptor of Object.values(own)) {
    descriptor.configurable = true;
    if ('value' in descriptor) descriptor.writable = true;
  }
  Object.defineProperties(copy, own);
  for (const [key, value] of Object.entries(fields))
    Object.defineProperty(copy, key, { value, writable: true, enumerable: true, configurable: true });
  return copy;
}
