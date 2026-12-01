/**
 * The record store's draft of one record being made: the form's rows (`kernels/recordForm.ts`, where
 * the derivation from a declaration lives) with each one's value held in the row, and the records a
 * relation will point at.
 *
 * Pure and framework-free, so the in-place writes the store relies on are testable without mounting
 * anything.
 */
import type { EntityManifest, EntitySchema } from '@we/backend-shared';
import type { FileToken } from '@we/design-utils';

import { type DeclaredField, formRows, type RecordControl, type RelationTargetAbilities } from '../kernels/recordForm';

/**
 * A chosen file is held in the draft as its token (`fileTable.ts`) — the file stays with the host
 * until the save's invocation reads it — rather than uploaded when picked, so a form somebody
 * abandons leaves nothing behind in storage.
 */
export type RecordFieldValue = string | number | boolean | FileToken;

/**
 * One record a relation field will point at when the form is saved.
 *
 * Either an existing record somebody picked (`id`), or one to be made (`fields`) — made at save
 * rather than when it was filled in, for the reason a file is uploaded at save: a form closed
 * without saving must not leave an orphan image in the space.
 */
export interface RelationEntry {
  /** Stable within the draft — the id for a picked record, a local key for one still to be made. */
  key: string;
  /** What the chip reads: the record's name, or the file's. */
  label: string;
  /** The target model. */
  entity: string;
  id?: string;
  fields?: Record<string, unknown>;
  /** A picture of it to draw on its chip — the chosen image, as a data URI. */
  preview?: string;
}

export interface RecordField {
  name: string;
  /** Humanised property name — what the label reads. */
  label: string;
  control: RecordControl;
  required: boolean;
  /** Closed vocabulary as `we-select` options. Empty unless `control` is `select`. */
  options: { label: string; value: string }[];
  /** Placeholder text, where the type suggests one worth having. */
  placeholder: string;
  value: RecordFieldValue;
  /**
   * What this field started as, so "has anything been typed" can be answered by comparison.
   *
   * The discard guard used to ask whether a field held *anything* — any number, any non-empty
   * string — and every field is seeded: a number to `0`, a select to its declared default. So an
   * untouched `TaskBlock` form (`status: 'todo'`) reported itself dirty, and closing a form nobody
   * had touched raised "discard your changes?". A dialog people learn to click through is worse
   * than no dialog.
   */
  initial: RecordFieldValue;
  /** A `file` control's accepted types (`image/*`), or empty for any file. */
  accept: string;
  /** For a `relation` field: the model it points at, and whether it holds several. Empty otherwise. */
  target: string;
  targetLabel: string;
  many: boolean;
  canCreate: boolean;
  canPick: boolean;
  /** For a `relation` field: the in-place control its target is made with, or empty. See `RelationTargetAbilities`. */
  inline: '' | 'location' | 'image';
  /** For a `relation` field: what it will point at once saved. Empty for every other control. */
  entries: RelationEntry[];
}

export interface RecordDraft {
  /** Entity name — what `record.create` is given, and what `$query` resolves. */
  entity: string;
  /** The model's display name. Same as `entity` for core; a shape carries its own. */
  label: string;
  icon: string;
  fields: RecordField[];
}

/** Which files a file property takes, read from its name — the manifest carries no media type. */
/**
 * The fields a person fills in for this entity, in order, as draft rows — the kernel's rows
 * (`kernels/recordForm.ts`) each holding its value and, for a relation, its entries.
 */
export function fieldsFor(
  schema: EntitySchema,
  authorable: boolean,
  relationTarget?: (target: string) => RelationTargetAbilities | undefined,
): RecordField[] {
  const declaration = {
    authoring: schema.authoring?.fields ?? null,
    authorable,
    fields: schema.properties as Record<string, DeclaredField>,
    relations: Object.fromEntries(
      Object.entries(schema.relations ?? {}).map(([name, relation]) => [
        name,
        { target: relation.target ?? '', many: relation.cardinality === 'many' },
      ]),
    ),
  };
  return formRows(declaration, relationTarget).map((row) => ({
    name: row.name,
    label: row.label,
    control: row.control,
    required: row.required,
    options: row.options,
    placeholder: row.placeholder,
    value: row.initial,
    initial: row.initial,
    accept: row.accept,
    target: row.relation?.target ?? '',
    targetLabel: row.relation?.targetLabel ?? '',
    many: row.relation?.many ?? false,
    canCreate: row.relation?.canCreate ?? false,
    canPick: row.relation?.canPick ?? false,
    inline: row.relation?.inline ?? '',
    entries: [],
  }));
}

/**
 * A model name, or nothing — from a caller that may have been handed something else entirely.
 *
 * `$invoke` with no `args` forwards the handler's own arguments, so a store method reached from a
 * button and declaring an optional leading parameter receives a `PointerEvent`. It surfaced as a
 * toast reading `No model named "[object PointerEvent]" in this space`, which is the failure being
 * loud enough to find and still a failure.
 *
 * Here rather than inline in the store so the rule is testable without mounting anything, and so
 * the next store method with an optional leading string has somewhere to reach for.
 */
export function asEntityName(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export interface DraftSource {
  entity: string;
  label?: string;
  icon?: string;
  schema: EntitySchema;
  /** True for a model this space defined: every property is the author's. */
  authorable: boolean;
  /** What each relation's target allows. Absent, a draft offers no relation fields. */
  relationTarget?: (target: string) => RelationTargetAbilities | undefined;
}

export function emptyRecordDraft(source: DraftSource): RecordDraft {
  return {
    entity: source.entity,
    label: source.label || source.entity,
    icon: source.icon || 'cube',
    fields: fieldsFor(source.schema, source.authorable, source.relationTarget),
  };
}

/** Find an entity in a shape's own manifest — a shape manifest holds exactly one entity of interest. */
export function schemaFromManifest(manifest: EntityManifest, entity: string): EntitySchema | undefined {
  return manifest.entities[entity];
}

/**
 * Write one field's value, in place.
 *
 * Mutation rather than replacement, and the reason is the renderer: `$each` draws rows with Solid's
 * `<For>`, which keys on **object identity**. A draft rebuilt on every keystroke gives every row a
 * new object, so every control is torn down and remade — and the input being typed into loses focus
 * after a single character.
 *
 * Here rather than inline in the store so the invariant is testable without mounting anything. What
 * the tests pin is not the value — that part is obvious — but that the array and the field objects
 * come back *the same objects*, which is the whole of the fix and the part a later tidy-up would
 * otherwise quietly undo.
 */
export function writeFieldValue(draft: RecordDraft | null, name: string, value: RecordFieldValue): void {
  const field = draft?.fields.find((row) => row.name === name);
  if (field) field.value = value;
}

/**
 * A draft with a place pinned — what a `we-location-picker` reports, written into whichever of
 * `latitude`, `longitude`, `address`, `city`, `country` and `countryCode` the draft asks for, and into
 * `name` where nobody typed one.
 *
 * A new draft, and new field objects only for the fields that changed. Replacement rather than the
 * in-place write `writeFieldValue` makes, because these values arrive from a pick rather than from
 * the control showing them: the name and address boxes have to redraw with what geocoding found, and
 * `<For>` redraws a row when its object changes. The rows not touched keep their identity, so nothing
 * being typed into loses focus. `null` when the detail is not a place.
 */
export function withPlace(draft: RecordDraft, detail: unknown): RecordDraft | null {
  if (!detail || typeof detail !== 'object') return null;
  const picked = detail as Record<string, unknown>;
  if (typeof picked.latitude !== 'number' || typeof picked.longitude !== 'number') return null;

  const values: Record<string, RecordFieldValue> = {};
  for (const key of ['latitude', 'longitude', 'address', 'city', 'country', 'countryCode']) {
    if (picked[key] !== undefined) values[key] = picked[key] as RecordFieldValue;
  }
  const name = draft.fields.find((field) => field.name === 'name');
  if (name && isBlank(name.value)) {
    const named = picked.city ?? picked.address;
    if (typeof named === 'string' && named) values.name = named;
  }
  return {
    ...draft,
    fields: draft.fields.map((field) => (field.name in values ? { ...field, value: values[field.name] } : field)),
  };
}

/**
 * What is stopping this draft being saved.
 *
 * Only the checks the declaration actually supports. A `required` property with nothing in it is
 * one; anything richer — a URL that parses, a date in range — is not declared anywhere, and
 * inventing rules here would refuse values the backend accepts.
 */
export function recordDraftErrors(draft: RecordDraft): string[] {
  return draft.fields
    .filter((field) => field.required && isBlank(field.value))
    .map((field) => `${field.label} is required.`);
}

function isBlank(value: RecordFieldValue): boolean {
  return typeof value === 'string' ? value.trim() === '' : value === null || value === undefined;
}

/**
 * The draft as the object `record.create` takes.
 *
 * Blank optional fields are dropped rather than written as empty strings. `''` means "clear
 * this property" in the SDK, so writing one on a *create* writes nothing — noise, and still worth
 * not emitting. Absent and empty read the same on screen; absent is the honest one.
 */
export function recordDraftFields(draft: RecordDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of draft.fields) {
    // A relation goes in beside these, as ids, with whatever was filled in inline for it.
    if (field.control === 'relation') continue;
    if (!field.required && isBlank(field.value)) continue;
    out[field.name] = field.control === 'number' ? Number(field.value) : field.value;
  }
  return out;
}

/**
 * Whether anything in the draft differs from how it opened — a value changed, a file chosen, a
 * relation given something to point at.
 */
export function recordDraftChanged(draft: RecordDraft): boolean {
  return draft.fields.some((f) => {
    if (f.control === 'relation') return f.entries.length > 0;
    if (typeof f.value === 'string' && typeof f.initial === 'string') return f.value.trim() !== f.initial.trim();
    return f.value !== f.initial;
  });
}

/**
 * A relation field with one more entry — or, for a to-one, with this entry instead of the last.
 *
 * Returns a new draft whose other field objects are the *same* objects, so `<For>` keeps every other
 * row mounted and a half-typed input elsewhere keeps its focus. Only the changed row is new, and it
 * has to be: its chips are drawn from `entries`, and an in-place push would draw nothing.
 */
export function withRelationEntry(draft: RecordDraft, name: string, entry: RelationEntry): RecordDraft {
  return {
    ...draft,
    fields: draft.fields.map((field) => {
      if (field.name !== name || field.control !== 'relation') return field;
      if (field.entries.some((existing) => existing.key === entry.key)) return field;
      return { ...field, entries: field.many ? [...field.entries, entry] : [entry] };
    }),
  };
}

export function withoutRelationEntry(draft: RecordDraft, name: string, key: string): RecordDraft {
  return {
    ...draft,
    fields: draft.fields.map((field) =>
      field.name === name && field.control === 'relation'
        ? { ...field, entries: field.entries.filter((entry) => entry.key !== key) }
        : field,
    ),
  };
}

/**
 * What a record made inline is called on its chip: its name if it has one yet, else the file that
 * was chosen for it, else the kind of thing it is.
 */
export function entryLabel(draft: RecordDraft, nameProperty: string, fallback: string): string {
  const named = draft.fields.find((f) => f.name === nameProperty)?.value;
  if (typeof named === 'string' && named.trim()) return named.trim();
  const file = draft.fields.find((f) => f.control === 'file' && typeof f.value === 'object')?.value as
    FileToken | undefined;
  return file?.name || fallback;
}
