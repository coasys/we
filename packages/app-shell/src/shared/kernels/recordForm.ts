/**
 * A record form as data: the rows a form for one kind of record draws, worked out from the kind's
 * declaration, and the operation's arguments worked out from what was typed into them.
 *
 * A space's vocabulary is open-ended. Communities define their own models in their settings, WE ships
 * a handful of its own, and any surface offering to make a record cannot know when it is written what
 * it will be asked to make. So the form is derived from the declaration — the fields a person authors
 * and their order (`authoring`), each field's type, whether it is required, its default, its closed
 * vocabulary (`options`) and, where the type does not say, which control to offer (`control`) — and
 * every surface making a record derives the same one: the host's `we-record-form`, a template holding
 * a custom form in its own local state, and another host implementing either.
 *
 * Pure, and a function of its arguments only: the declarations are passed in (`recordTypes.declared`),
 * so a template calling these through the `records` catalog reads nothing behind its own back. The
 * rules are pinned by the catalog's vectors (`function-catalogs.json`, the `records` cases).
 *
 * **Rows are told apart by `id`.** A form's values live beside its rows, never inside them, so typing
 * changes no row: a renderer keeps each drawn row by its `id`, and the control being typed into keeps
 * its place and its focus while a neighbour's value changes.
 */
import type { EntitySchema, PropertySchema } from '@we/backend-shared';

/** Which control a field is edited with. Resolved once, here, so no consumer re-derives it. */
export type RecordControl =
  | 'text'
  | 'textarea'
  | 'url'
  | 'number'
  | 'switch'
  | 'select'
  | 'date'
  | 'datetime'
  | 'color'
  | 'icon'
  | 'file'
  | 'relation';

/** How a piece of content is made: filling in a form, or writing in the composer. */
export type CreationPath = 'form' | 'composer';

/** A field as a kind declares it: the part of a property's declaration a form reads. */
export interface DeclaredField {
  type: PropertySchema['type'];
  required?: boolean;
  default?: string | number | boolean | null;
  options?: (string | number)[];
  format?: 'file';
  control?: PropertySchema['control'];
}

/** A relation as a kind declares it: what it points at, and whether it holds several. */
export interface DeclaredRelation {
  /** The kind it points at; empty for a relation that may point at anything. */
  target: string;
  many: boolean;
}

/**
 * What a form reads of a kind's declaration — the members of a `recordTypes.declared` row it needs.
 *
 * `authorable` marks a model the community defined: every property of it is the author's, so all of
 * them are offered. A built-in kind instead names the fields a person fills in (`authoring`); the
 * rest are bookkeeping or kept by the machine.
 */
export interface FormDeclaration {
  name: string;
  source: 'core' | 'module' | 'space' | 'foreign';
  label: string;
  icon: string;
  authorable: boolean;
  blockable: boolean;
  composed: boolean;
  authoring: string[] | null;
  nameProperty?: string;
  fields: Record<string, DeclaredField>;
  relations: Record<string, DeclaredRelation>;
}

/** What a relation's target allows a form to do. */
export interface RelationTargetAbilities {
  /** The target has a form of its own. */
  canCreate: boolean;
  /**
   * Existing records are worth choosing from: anything that is not a block. A block is content owned
   * by what it sits in, so an image is added to a sighting rather than borrowed from another.
   */
  canPick: boolean;
  /** The target's display name — "Image", not `ImageBlock`. */
  label: string;
  /**
   * A control that makes the target in place instead of in a form of its own: a map for a place, an
   * image editor for a picture. Empty for the generic form.
   */
  inline?: '' | 'location' | 'image';
  /**
   * For an `image` one, the target's field the picture is written into: the same one that made it an
   * image (`imagePropertyOf`), so the editor drawn and the field filled cannot be two different rules.
   */
  imageField?: string;
}

/** A validation rule, in the `$localState` vocabulary the form readers judge by. */
export type FormRule = { rule: 'required'; message: string } | { rule: 'pattern'; value: string; message: string };

/** A value a form holds for a field: typed text, a number, a switch, or a held file's token. */
export type FormValue = string | number | boolean | Record<string, unknown>;

export interface RecordFormRow {
  /** The field's name: what a renderer keeps the row by. */
  id: string;
  name: string;
  /** Humanised name — what the label reads. */
  label: string;
  control: RecordControl;
  required: boolean;
  /** What the row is judged by, in the `$localState` vocabulary (`error(field, key, rules)`). */
  rules: FormRule[];
  /** Closed vocabulary as `we-select` options. Empty unless `control` is `select`. */
  options: { label: string; value: string }[];
  placeholder: string;
  /** A `file` control's accepted types (`image/*`), or empty for any file. */
  accept: string;
  /** What the field starts as; `''` for a relation. */
  initial: string | number | boolean;
  relation: null | {
    target: string;
    targetLabel: string;
    many: boolean;
    canCreate: boolean;
    canPick: boolean;
    inline: '' | 'location' | 'image';
    /** Where an inline image goes: the target's picture field, or `''` when `inline` is not `image`. */
    imageField: string;
  };
}

export interface RecordFormModel {
  entity: string;
  label: string;
  icon: string;
  /** The property that names a record of it, where one does. */
  nameProperty: string;
  path: CreationPath;
  /** Latitude and longitude are both rows: a map stands in for the two number boxes. */
  place: boolean;
  rows: RecordFormRow[];
  /** Each property row's starting value, by name. */
  initial: Record<string, string | number | boolean>;
  /** What each relation row starts pointing at, by name, where the form was opened with something there. */
  entries: Record<string, FormEntry[]>;
  /** Values the form was opened with for fields it does not draw, written as they are. */
  kept: Record<string, unknown>;
  /** The record being changed, or `''` for one being made. */
  record: string;
}

/**
 * One record a relation will point at once the form is saved: one somebody picked (`id` is the
 * record's), or one still to be made (`fields`, with `id` a key of the form's own, `new-<n>`).
 */
export interface FormEntry {
  id: string;
  label: string;
  entity: string;
  fields?: Record<string, unknown>;
  /** A picture's address, where the record is one. */
  preview?: string;
}

/** Names that read wrongly through plain title-casing. */
const ACRONYMS: Record<string, string> = { url: 'URL', uri: 'URI', id: 'ID' };

/**
 * `dueDate` → `Due date`.
 *
 * Sentence case rather than title case: these are labels above a control, and "Due Date" reads as a
 * heading where "Due date" reads as a question. Acronyms are restored afterwards, because a lowercased
 * `url` is the one case where the general rule produces something nobody would write.
 */
export function humanise(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word) => ACRONYMS[word.toLowerCase()] ?? word.toLowerCase());
  if (!words.length) return name;
  const [first, ...rest] = words;
  return [ACRONYMS[first.toLowerCase()] ?? first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ');
}

/**
 * Which control a property gets.
 *
 * A closed vocabulary wins over everything: a property with `options` is a choice however it is
 * stored, and offering a text box beside a list of allowed values is how an unrecognised value gets
 * written. After that the declared `control`, then the scalar type.
 */
export function controlFor(property: DeclaredField): RecordControl {
  if (property.options?.length) return 'select';
  // A file is chosen, never typed: a text box on an image's `src` asked for an address nobody has.
  if (property.format === 'file') return 'file';
  if (property.control === 'textarea') return 'textarea';
  if (property.control === 'url') return 'url';
  if (property.control === 'date') return 'date';
  if (property.control === 'datetime') return 'datetime';
  if (property.control === 'color') return 'color';
  if (property.control === 'icon') return 'icon';
  if (property.type === 'boolean') return 'switch';
  if (property.type === 'number') return 'number';
  if (property.type === 'datetime') return 'datetime';
  return 'text';
}

/**
 * Whether a built-in kind is content a person can create, and how — or `null` when it is not.
 *
 * Content is a **block**, and only one there is a way to make: a form from its `authoring` fields, or
 * the composer for one that is `composed`. Everything else — a space, a template, a vocabulary entry —
 * is made somewhere of its own and never appears in "create something", without having to say so. A
 * block with nothing to fill in and no composer (a divider) is left out, since there is nothing to
 * make. Shapes a community defined are content by construction, made with a form, and never ask this.
 */
export function creationPath(schema: Pick<EntitySchema, 'blockable' | 'composed' | 'authoring'>): CreationPath | null {
  if (!schema.blockable) return null;
  if (schema.composed) return 'composer';
  return schema.authoring?.fields.length ? 'form' : null;
}

/**
 * What a field starts as: its declared default, or empty.
 *
 * A number with no default starts empty rather than at `0`. `0` is a value — a latitude of 0 is a
 * place in the Gulf of Guinea, and a location form seeded with it opened its map on the ocean — and an
 * empty number is simply not written when the form saves. A declared `default: 0` is still `0`.
 */
function initialValue(property: DeclaredField, control: RecordControl): string | number | boolean {
  if (property.default !== undefined && property.default !== null) return property.default;
  if (control === 'switch') return false;
  return '';
}

/** Which files a file property takes, read from its name — the declaration carries no media type. */
function acceptFor(name: string): string {
  if (/image|avatar|photo|picture|thumbnail|cover|poster|art|src/i.test(name)) return 'image/*';
  if (/audio/i.test(name)) return 'audio/*';
  if (/video/i.test(name)) return 'video/*';
  return '';
}

/** Controls whose value is typed text, where whitespace alone is nothing typed. */
const TYPED = new Set<RecordControl>(['text', 'textarea', 'url']);

function propertyRow(name: string, property: DeclaredField): RecordFormRow {
  const control = controlFor(property);
  const label = humanise(name);
  const required = property.required === true;
  const message = `${label} is required.`;
  return {
    id: name,
    name,
    label,
    control,
    required,
    /*
      `required` alone passes text that is only spaces, which the form never accepted: a typed control
      also asks for something that is not whitespace. Not for a file, a number or a switch, whose
      values a pattern would read as their printed text.
    */
    rules: required
      ? [
          { rule: 'required', message },
          ...(TYPED.has(control) ? [{ rule: 'pattern' as const, value: '\\S', message }] : []),
        ]
      : [],
    options: (property.options ?? []).map((value) => ({ label: humanise(String(value)), value: String(value) })),
    placeholder: property.control === 'url' ? 'https://…' : '',
    accept: control === 'file' ? acceptFor(name) : '',
    initial: initialValue(property, control),
    relation: null,
  };
}

function relationRow(name: string, target: string, many: boolean, abilities: RelationTargetAbilities): RecordFormRow {
  return {
    id: name,
    name,
    label: humanise(name),
    control: 'relation',
    required: false,
    rules: [],
    options: [],
    placeholder: '',
    accept: '',
    initial: '',
    relation: {
      target,
      targetLabel: abilities.label,
      many,
      canCreate: abilities.canCreate,
      canPick: abilities.canPick,
      inline: abilities.inline ?? '',
      imageField: abilities.inline === 'image' ? (abilities.imageField ?? '') : '',
    },
  };
}

/** The names a person fills in for a kind, in order: its `authoring`, or all of a community's model. */
function authoredNames(declaration: FormDeclaration): string[] {
  return (
    declaration.authoring ??
    (declaration.authorable ? [...Object.keys(declaration.fields), ...Object.keys(declaration.relations)] : [])
  );
}

/** The property that holds a kind's picture — a file whose name reads as one. */
export function imagePropertyOf(fields: Record<string, DeclaredField>): string {
  return (
    Object.keys(fields).find(
      (name) => fields[name].format === 'file' && /image|avatar|photo|picture|thumbnail|cover|poster|src/i.test(name),
    ) ?? ''
  );
}

/**
 * Whether a relation's target is better made where the relation is than in a form of its own.
 *
 * A place is picked on a map, and a picture is chosen and cropped — neither is a list of fields. So
 * those two targets get the controls WE already has for them, inline: the location picker (with its
 * name and address beneath) and the image editor with its preview.
 */
export function inlineEditorFor(target: string, fields: Record<string, DeclaredField>): '' | 'location' | 'image' {
  if (target === 'LocationBlock') return 'location';
  const picture = imagePropertyOf(fields);
  return picture && fields[picture]?.required ? 'image' : '';
}

/**
 * The rows a form draws for a kind, in order.
 *
 * A relation is offered only with a declared target and only where its target can be made or picked:
 * a control that can neither make nor pick anything is a control that does nothing. A name the kind
 * does not have is an authoring error in the declaration, not something to draw an empty control for.
 */
export function formRows(
  declaration: Pick<FormDeclaration, 'authoring' | 'authorable' | 'fields' | 'relations'>,
  relationTarget?: (target: string) => RelationTargetAbilities | undefined,
): RecordFormRow[] {
  return authoredNames(declaration as FormDeclaration).flatMap((name) => {
    const property = declaration.fields[name];
    if (property) return [propertyRow(name, property)];
    const relation = declaration.relations[name];
    const abilities = relation?.target ? relationTarget?.(relation.target) : undefined;
    if (relation?.target && abilities && (abilities.canCreate || abilities.canPick)) {
      return [relationRow(name, relation.target, relation.many, abilities)];
    }
    return [];
  });
}

/** A declared kind a form can be drawn for: one of the space's own declarations, never a held class. */
function formable(declared: unknown, entity: string): FormDeclaration | undefined {
  if (!Array.isArray(declared) || !entity) return undefined;
  return (declared as FormDeclaration[]).find(
    (row) => row && typeof row === 'object' && row.name === entity && row.source !== 'foreign' && row.fields,
  );
}

/** What a relation pointing at `target` may do, read from the same declarations. */
function abilitiesIn(declared: unknown): (target: string) => RelationTargetAbilities | undefined {
  return (target) => {
    const found = formable(declared, target);
    if (!found) return undefined;
    return {
      canCreate: formRows(found).length > 0,
      canPick: !found.blockable,
      label: found.label,
      inline: inlineEditorFor(target, found.fields),
      imageField: imagePropertyOf(found.fields),
    };
  };
}

/**
 * The form for one kind: its rows, what each starts as, and how the kind is made — or `null` for a
 * kind the declarations do not have, or one made only in the composer.
 *
 * `only` draws those fields, in that order, and `values` is what the form opens holding: a field's
 * value, or the record a relation points at (its id, or the record). One given for a field that is not
 * drawn is written all the same, which is how a page says which record a new one is about. `record`
 * makes it a form for changing that record.
 *
 * With `nested`, relation rows are left out: a form opened inside another form for one of its
 * relations offers no relations of its own. One level is a form inside a form; two is a maze.
 */
export function recordForm(
  entity: unknown,
  declared: unknown,
  options?: { nested?: unknown; only?: unknown; values?: unknown; record?: unknown },
): RecordFormModel | null {
  const found = formable(declared, typeof entity === 'string' ? entity : '');
  if (!found) return null;
  const path = creationPath({
    blockable: found.blockable,
    composed: found.composed,
    authoring: found.authoring ? { fields: found.authoring } : undefined,
  });
  // A composed kind has no form: a note is written in the composer. A community's model always has one.
  if (!found.authorable && path === 'composer') return null;
  const given = asRecord(options?.values);
  const all = formRows(found, options?.nested === true ? undefined : abilitiesIn(declared));
  const only = Array.isArray(options?.only) ? options.only : null;
  const drawn = only ? only.flatMap((name) => all.filter((row) => row.name === name)) : all;
  const entries: Record<string, FormEntry[]> = {};
  const rows = drawn.map((row) => {
    if (!(row.name in given)) return row;
    if (row.relation) {
      const held = entriesFrom(given[row.name], row.relation, declared);
      if (held.length) entries[row.name] = held;
      return row;
    }
    const value = given[row.name];
    const fits = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
    return fits ? { ...row, initial: value } : row;
  });
  const shown = new Set(rows.map((row) => row.name));
  // For a record being changed, `values` is how it stands, and a field not drawn is left as it is.
  const kept: Record<string, unknown> = {};
  for (const [name, value] of options?.record ? [] : Object.entries(given)) {
    const relation = found.relations[name];
    if (shown.has(name) || isBlank(value) || !(relation || found.fields[name])) continue;
    kept[name] = relation ? linkValue(idsFrom(value), relation.many) : value;
  }
  // A built-in kind with nothing to fill in (a divider) has no form either; nothing would be asked.
  if (!found.authorable && rows.length === 0) return null;
  const initial: Record<string, string | number | boolean> = {};
  for (const row of rows) if (row.control !== 'relation') initial[row.name] = row.initial;
  const names = new Set(rows.map((row) => row.name));
  return {
    entity: found.name,
    label: found.label || found.name,
    icon: found.icon || 'cube',
    nameProperty: found.nameProperty ?? '',
    path: path ?? 'form',
    place: names.has('latitude') && names.has('longitude'),
    rows,
    initial,
    entries,
    kept,
    record: typeof options?.record === 'string' ? options.record : '',
  };
}

/** The records a relation was given: ids, records, or a list of either. */
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
const idOf = (value: unknown): string => {
  const id = typeof value === 'string' ? value : asRecord(value).id;
  return typeof id === 'string' ? id : '';
};
const idsFrom = (value: unknown): string[] => listOf(value).map(idOf).filter(Boolean);
/** What a link is written as: a to-many's list, or a to-one's one id, null for none. */
const linkValue = (ids: string[], many: boolean): string[] | string | null => (many ? ids : (ids[0] ?? null));

/** The same as the chips a relation row draws, each named by what its kind names a record by. */
function entriesFrom(value: unknown, relation: NonNullable<RecordFormRow['relation']>, declared: unknown): FormEntry[] {
  const named = formable(declared, relation.target)?.nameProperty ?? '';
  return listOf(value).flatMap((one): FormEntry[] => {
    const id = idOf(one);
    if (!id) return [];
    const record = asRecord(one);
    const name = named ? record[named] : record.label;
    const preview = relation.imageField ? record[relation.imageField] : undefined;
    return [
      {
        id,
        label: typeof name === 'string' && name.trim() ? name.trim() : relation.targetLabel,
        entity: relation.target,
        ...(typeof preview === 'string' && preview ? { preview } : {}),
      },
    ];
  });
}

function isBlank(value: unknown): boolean {
  return typeof value === 'string' ? value.trim() === '' : value === null || value === undefined;
}

/** A held file's token, as a file control reports one (`{ fileToken, name, … }`). */
function isFileToken(value: unknown): value is { fileToken: string; name: string } {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as { fileToken?: unknown }).fileToken === 'string' &&
    typeof (value as { name?: unknown }).name === 'string'
  );
}

function asModel(form: unknown): RecordFormModel | null {
  return form && typeof form === 'object' && Array.isArray((form as RecordFormModel).rows)
    ? (form as RecordFormModel)
    : null;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * What the form's operation is called with: `{ entity, fields, relations?, label }`.
 *
 * - Blank optional fields are dropped rather than written as empty strings: absent and empty read the
 *   same on screen, and absent is the honest one. A number control's value is written as a number.
 * - A file-backed kind that also asks for a name is named after its file when nobody typed one.
 * - A relation holding only records that exist goes in with the fields: a to-many as a list of ids, a to-one as its one id. One with a
 *   record still to be made goes as `relations` — `{ name, many, entries }`, each entry `{ id }` or
 *   `{ key, entity, fields }` — so the operation makes the inline ones and links each where it stands.
 *   A to-one keeps its first entry.
 * - Fields the form was opened with and does not draw (`kept`) go in as they were given.
 * - For a record being changed, only what differs from how the form opened: a field emptied goes as
 *   `null`, and a relation emptied as an empty list.
 * - `label` is what a chip for the record reads: its name, else its file's, else the kind's label.
 */
export function recordFormArgs(
  form: unknown,
  values: unknown,
  entries: unknown,
): {
  entity: string;
  fields: Record<string, unknown>;
  relations?: { name: string; many: boolean; entries: unknown[] }[];
  label: string;
} | null {
  const model = asModel(form);
  if (!model) return null;
  const held = asRecord(values);
  // A relation nobody has touched is as the form opened it.
  const linked = { ...model.entries, ...asRecord(entries) };
  const editing = !!model.record;
  const fields: Record<string, unknown> = { ...model.kept };
  const relations: { name: string; many: boolean; entries: unknown[] }[] = [];
  let file = '';
  for (const row of model.rows) {
    if (row.relation) {
      const listed = (Array.isArray(linked[row.name]) ? (linked[row.name] as FormEntry[]) : []).filter(
        (entry) => entry && typeof entry === 'object' && typeof entry.id === 'string',
      );
      const chosen = row.relation.many ? listed : listed.slice(0, 1);
      if (editing && sameIds(chosen, model.entries?.[row.name] ?? [])) continue;
      if (!chosen.length && !editing) continue;
      if (chosen.every((entry) => !entry.fields)) {
        fields[row.name] = linkValue(
          chosen.map((entry) => entry.id),
          row.relation.many,
        );
        continue;
      }
      // A record being changed keeps exactly the ones still chosen, and gains the new ones after them.
      const kept = chosen.filter((entry) => !entry.fields);
      if (editing && row.relation.many) fields[row.name] = kept.map((entry) => entry.id);
      relations.push({
        name: row.name,
        many: row.relation.many,
        entries: (editing ? chosen.filter((entry) => entry.fields) : chosen).map((entry) =>
          entry.fields ? { key: entry.id, entity: entry.entity, fields: entry.fields } : { id: entry.id },
        ),
      });
      continue;
    }
    const value = held[row.name];
    if (editing) {
      const same = row.name in held ? value === row.initial : true;
      if (!same) fields[row.name] = isBlank(value) ? null : row.control === 'number' ? Number(value) : value;
      continue;
    }
    if (isFileToken(value) && !file) file = value.name;
    if (!row.required && isBlank(value)) continue;
    fields[row.name] = row.control === 'number' ? Number(value) : value;
  }
  const nameRow = model.rows.find((row) => row.name === 'name' && row.control === 'text');
  if (nameRow && file && isBlank(fields.name)) fields.name = file;
  const named = model.nameProperty ? fields[model.nameProperty] : undefined;
  const label = typeof named === 'string' && named.trim() ? named.trim() : file || model.label;
  return { entity: model.entity, fields, ...(relations.length ? { relations } : {}), label };
}

const sameIds = (a: readonly FormEntry[], b: readonly FormEntry[]): boolean =>
  a.length === b.length && a.every((entry, i) => entry.id === b[i].id && !entry.fields);

/**
 * Whether anything differs from how the form opened — a value changed, a file chosen, a relation given
 * something to point at. Text is compared trimmed, so typing a space and deleting it is not work.
 */
export function recordFormChanged(form: unknown, values: unknown, entries: unknown): boolean {
  const model = asModel(form);
  if (!model) return false;
  const held = asRecord(values);
  const linked = asRecord(entries);
  return model.rows.some((row) => {
    if (row.relation)
      return (
        Array.isArray(linked[row.name]) && !sameIds(linked[row.name] as FormEntry[], model.entries?.[row.name] ?? [])
      );
    const value = row.name in held ? held[row.name] : row.initial;
    if (typeof value === 'string' && typeof row.initial === 'string') return value.trim() !== row.initial.trim();
    return value !== row.initial;
  });
}

/** The fields a place fills, where the form or the target asks for them. */
const PLACE_FIELDS = ['latitude', 'longitude', 'address', 'city', 'country', 'countryCode'];

/** A place a location picker reports, or `null`. */
function asPlace(detail: unknown): Record<string, unknown> | null {
  const picked = asRecord(detail);
  return typeof picked.latitude === 'number' && typeof picked.longitude === 'number' ? picked : null;
}

/**
 * The form's values with a picked place written in: whichever of latitude, longitude, address, city,
 * country and country code the form asks for, and its name where nobody typed one. The values as they
 * were when the detail is not a place.
 */
export function placedValues(form: unknown, values: unknown, detail: unknown): Record<string, unknown> {
  const held = asRecord(values);
  const model = asModel(form);
  const picked = asPlace(detail);
  if (!model || !picked) return held;
  const names = new Set(model.rows.map((row) => row.name));
  const out: Record<string, unknown> = { ...held };
  for (const key of PLACE_FIELDS) if (names.has(key) && picked[key] !== undefined) out[key] = picked[key];
  if (names.has('name') && isBlank(held.name)) {
    const named = picked.city ?? picked.address;
    if (typeof named === 'string' && named) out.name = named;
  }
  return out;
}

/**
 * A place a location picker reports, as the fields of a record still to be made for a relation — and
 * its chip's label — or `null` when the detail is not a place.
 *
 * Only what the target declares: a picker reporting a field the kind lacks is not a write. The entry's
 * `existing` fields are kept beneath, so a name the author typed survives moving the pin; otherwise
 * the place names itself after its city or address. With no name at all, the label is the coordinate.
 */
export function placeEntry(
  declaration: unknown,
  existing: unknown,
  detail: unknown,
): { fields: Record<string, unknown>; label: string } | null {
  const picked = asPlace(detail);
  const declared = asRecord(asRecord(declaration).fields);
  if (!picked) return null;
  const fields: Record<string, unknown> = { ...asRecord(existing) };
  for (const key of PLACE_FIELDS) if (declared[key] && picked[key] !== undefined) fields[key] = picked[key];
  if (declared.name && !(typeof fields.name === 'string' && fields.name.trim())) {
    const named = picked.city ?? picked.address;
    if (typeof named === 'string' && named) fields.name = named;
  }
  const label =
    (typeof fields.name === 'string' && fields.name) ||
    `${(picked.latitude as number).toFixed(4)}, ${(picked.longitude as number).toFixed(4)}`;
  return { fields, label };
}
