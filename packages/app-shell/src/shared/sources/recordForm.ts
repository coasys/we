/**
 * The `records` catalog: a record form as data, answered by the record form kernel
 * (`kernels/recordForm.ts`). Each takes one options object, as an expression calls it.
 */
import {
  placedValues as placed,
  placeEntry as entry,
  recordForm as form,
  recordFormArgs as args,
  recordFormChanged as changed,
} from '../kernels/recordForm';

type Options = Record<string, unknown> | undefined;

export const recordForm = (options: Options) =>
  form(options?.entity, options?.declared, {
    nested: options?.nested,
    only: options?.only,
    values: options?.values,
    record: options?.record,
  });
export const recordFormArgs = (options: Options) => args(options?.form, options?.values, options?.entries);
export const recordFormChanged = (options: Options) => changed(options?.form, options?.values, options?.entries);
export const placedValues = (options: Options) => placed(options?.form, options?.values, options?.detail);
export const placeEntry = (options: Options) => entry(options?.declaration, options?.existing, options?.detail);
