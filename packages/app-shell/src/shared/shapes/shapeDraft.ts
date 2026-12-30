/**
 * The wizard's editable form of a content model, and its conversion to and from the stored
 * `EntityManifest` — pure data logic, shared by the structured editor and the LLM flow (both
 * produce a draft; everything downstream of the draft is one code path).
 *
 * A draft holds one **member** per row the wizard shows, of one of two kinds mirroring the IR's own
 * split: a `property` (a scalar field — `PropertySchema`) or a `relationship` (an edge to another
 * model — `RelationSchema`). They were one row type with a `reference` pseudo-type once; that
 * flattened two genuinely different records into one form whose fields half-applied, which is the
 * shape of a tagged union pretending not to be one.
 *
 * The lowering does the two things a stored definition must have that a form needn't: resolved
 * predicates (minted under the shape's own `we://shape/<uuid>/` subtree, and preserved verbatim
 * when editing so a rename can never re-mint the storage key existing data lives under) and the
 * type flag.
 */
import type { ModelDefinition } from '@we/agent-tools';
import type { Adoption, Cardinality, EntityManifest, EntitySchema, PropertySchema } from '@we/backend-shared';

/**
 * UI-level scalar types — what the property row's type dropdown offers.
 *
 * `link` and `paragraph` are text, stored as text: they differ from `text` only in the control that
 * edits them and the way a card draws them (`control: 'url'` and `'textarea'` on the property). So
 * switching between the three is not a change of meaning, and the edit guard allows it.
 *
 * What is deliberately absent is anything that is itself content — an image, a file, a location.
 * Those are relationships to a block, which carries its own alt text or coordinates and can be
 * reacted to and commented on in its own right.
 */
export type ShapeDraftPropertyType = 'text' | 'link' | 'paragraph' | 'number' | 'boolean' | 'date' | 'select';

export interface ShapeDraftMember {
  /**
   * Stable within one editing session, and never stored.
   *
   * Two things need to name a row without using its name or its position: the identity picker
   * (which must survive both a rename and a reorder) and drag-to-reorder (`we-sortable` reports the
   * new order as `data-we-id` values).
   */
  rowId: string;
  /** Which of the IR's two member kinds this row becomes. */
  kind: 'property' | 'relationship';
  /** Field name, camelCase identifier. */
  name: string;

  // ── property only ──
  type: ShapeDraftPropertyType;
  required: boolean;
  /** LLM guidance when this shape is an extraction target. Empty = none. */
  hint: string;
  /**
   * `select` only: the closed value set, comma-separated as typed. A raw string rather than an
   * array because it is bound directly to one input — the schema layer has no join operator, and
   * two representations of one field is how a form drifts from what it saves.
   */
  options: string;
  /** Initial value, as typed — coerced by `type` at lowering. Empty = none. */
  defaultValue: string;
  /**
   * `options` parsed into picker entries, with a leading "no default" — derived, never authored.
   *
   * Kept on the row rather than computed in a memo over the whole list because the list is keyed by
   * row identity: a memo would hand back new objects on every recompute and remount every row,
   * which is the focus bug that made typed edits mutate in place to begin with. Maintained by
   * whoever edits `options` or `type`; ignored entirely by {@link draftToManifest}.
   */
  defaultOptions: { label: string; value: string }[];

  // ── relationship only ──
  /** The target entity name (a block type, another shape, or a foreign model). */
  target: string;
  /** To-many when true. */
  many: boolean;

  /**
   * The storage key, present when this row came from a stored definition. Never edited and never
   * re-minted: data written under it stays findable whatever the member is displayed as.
   */
  predicate?: string;
}

export interface ShapeDraft {
  /** Entity name, PascalCase identifier (e.g. "Sighting"). */
  name: string;
  /** What a person reads for it ("Book review"), where that is not the name. Empty = the name. */
  label: string;
  description: string;
  icon: string;
  /** Class-level LLM guidance. Empty = none. */
  classHint: string;
  /**
   * `rowId` of the member that is the interpretation dedup key, or '' for none.
   *
   * At the draft level rather than a flag per row because "at most one" is the whole rule: N
   * independent switches can express a violation the save then has to refuse, where one picker
   * cannot. Keyed by `rowId` so renaming or reordering the chosen field keeps the choice.
   */
  identityMember: string;
  /**
   * `rowId` of the member that *names* an instance, or '' to let it be worked out.
   *
   * **Not the same question as {@link identityMember}**, and the wizard should not let them read as
   * one: an identity is a dedup key a machine maintains and may be a composite nobody would
   * recognise, where this is the one short string every surface needs to call a record something —
   * a card heading, a graph caption, a drag chip, a breadcrumb.
   *
   * Optional because it is usually obvious: `namePropertyOf` reads a property called `name` or
   * `title` first, and falls back to the model's shape. This is the override for a model whose
   * subject is called something else — a `Sighting` named by `species`, a reading named by
   * `passage` — where the guess would pick whichever string happens to be required or first.
   *
   * Kept by `rowId` for the reason identity is: renaming or reordering the chosen field keeps the
   * choice.
   */
  nameMember: string;
  /**
   * An AI interpretation pass may mint instances of this model from what people said.
   *
   * Off by default, and that default is the point: a model somebody curates by hand should not have
   * an interpreter writing rows into it, and every model named in a pass puts its whole shape into
   * the prompt at the community's expense. See `EntitySchema.extractable`.
   *
   * Independent of {@link identityMember}, and the wizard should say so where it offers both: a
   * model with no identity field still extracts, it just has no way to recognise what it already
   * wrote, so every pass mints fresh copies of everything it finds.
   */
  extractable: boolean;
  /**
   * What an interpretation pass does with a find of this subject class — see `EntitySchema.adoption`. Not on the
   * wizard's form: it is set from the DNA panel, and carried here so editing a shape in the wizard
   * keeps the rule instead of dropping it.
   */
  adoption?: Adoption;
  members: ShapeDraftMember[];
}

/**
 * Draft-local row ids. A counter rather than a uuid: these never persist, never cross a process,
 * and a deterministic sequence keeps tests readable.
 */
let rowSeq = 0;
const nextRowId = () => `m${++rowSeq}`;

/** The "leave it unset" entry every default picker opens with. Sentinel, never a stored value. */
export const NO_DEFAULT = '__none__';

/**
 * Rebuild a row's derived picker entries from what it currently declares. Call after any edit to
 * `options` or `type`; safe to call at any time.
 */
export function syncDerived(row: ShapeDraftMember): ShapeDraftMember {
  const none = { label: 'None', value: NO_DEFAULT };
  // A boolean's picker is three-valued on purpose: a switch could only say true or false, and
  // "unset" is a third thing the manifest genuinely distinguishes (no `default` key at all).
  row.defaultOptions =
    row.type === 'boolean'
      ? [none, { label: 'True', value: 'true' }, { label: 'False', value: 'false' }]
      : [none, ...parseOptions(row.options).map((o) => ({ label: o, value: o }))];
  return row;
}

/**
 * A member row from what its author declares, with every derived field computed. The one supported
 * way to build one.
 *
 * Spreading a blank row and assigning over it — what each construction site used to do — leaves
 * `defaultOptions` describing the blank rather than the row: a generated `select` arrived carrying
 * its allowed values and a default picker offering only "None", and only an edit to those values
 * (which routes through {@link syncDerived}) ever put the two in step. Deriving here makes that
 * unrepresentable instead of something every new caller has to remember.
 */
export function draftMember(declared: Partial<ShapeDraftMember> = {}): ShapeDraftMember {
  return syncDerived({
    rowId: nextRowId(),
    // Placeholder — syncDerived computes the real list from `type` and `options` below.
    defaultOptions: [],
    kind: 'property',
    name: '',
    type: 'text',
    required: false,
    hint: '',
    options: '',
    defaultValue: '',
    target: '',
    many: false,
    ...declared,
  });
}

export const emptyDraftProperty = (): ShapeDraftMember => draftMember();

export const emptyDraftRelationship = (): ShapeDraftMember => draftMember({ kind: 'relationship' });

/**
 * What a person picks when they add a field: one of the property types; `record`, a link to another
 * kind of record; or a piece of content — a place, an image, a file — which is a link to the block
 * that holds it (see {@link ShapeDraftPropertyType} for why content is never a property). One list,
 * because the person adding a field is asking what it holds, and whether that is stored as a property
 * or a relationship is the draft's business, not theirs.
 */
export type ShapeDraftFieldKind = ShapeDraftPropertyType | 'record' | keyof typeof CONTENT_KINDS;

/** The content kinds, and the block each links to. */
export const CONTENT_KINDS = { place: 'LocationBlock', image: 'ImageBlock', file: 'FileBlock' } as const;

const PROPERTY_TYPES: readonly string[] = ['text', 'link', 'paragraph', 'number', 'boolean', 'date', 'select'];

/** Whether a value is a field kind — a schema `$invoke` may hand an event where a kind was meant. */
export const isFieldKind = (kind: unknown): kind is ShapeDraftFieldKind =>
  typeof kind === 'string' && (kind === 'record' || kind in CONTENT_KINDS || PROPERTY_TYPES.includes(kind));

/** An empty row of a kind. */
export function draftMemberOfKind(kind: ShapeDraftFieldKind): ShapeDraftMember {
  if (kind === 'record') return emptyDraftRelationship();
  if (kind in CONTENT_KINDS)
    return draftMember({ kind: 'relationship', target: CONTENT_KINDS[kind as keyof typeof CONTENT_KINDS] });
  return draftMember({ type: kind as ShapeDraftPropertyType });
}

/**
 * The stored name for a name in plain words: "Book recommendation" is stored as
 * `BookRecommendation`. Empty when nothing usable comes out.
 */
export const storedNameOf = (words: string): string => toIdentifier(words, 'Pascal');

/**
 * A new draft that starts from another kind's fields: its description, icon, hint and members, as
 * fresh rows. The name stays the new draft's own, since two kinds cannot share one. No predicate is
 * carried over: the copy is a new kind, whose data must not be found under the old one's storage keys.
 */
export function draftCopiedFrom(current: ShapeDraft, source: ShapeDraft): ShapeDraft {
  const rows = new Map<string, string>();
  const members = source.members.map((m) => {
    const { predicate: _predicate, rowId, ...declared } = m;
    const row = draftMember(declared);
    rows.set(rowId, row.rowId);
    return row;
  });
  return {
    ...current,
    description: current.description || source.description,
    icon: current.icon || source.icon,
    classHint: current.classHint || source.classHint,
    extractable: source.extractable,
    identityMember: rows.get(source.identityMember) ?? '',
    nameMember: rows.get(source.nameMember) ?? '',
    members,
  };
}

/**
 * A new draft opens with no members. A pre-added blank row asserted the shape of the model before
 * its author said anything — and it put a property first when the right first move may be a
 * relationship, or generating the fields from the description. The wizard shows an empty state in
 * its place, and saving with nothing still fails with "a model needs at least one property".
 */
export const emptyShapeDraft = (): ShapeDraft => ({
  name: '',
  label: '',
  description: '',
  icon: '',
  classHint: '',
  identityMember: '',
  nameMember: '',
  extractable: false,
  members: [],
});

/** `BookReview` as a person reads it, "Book review". Empty for one word, which reads as it is. */
function spokenName(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean);
  // An initialism inside the name keeps its capitals.
  const rest = words.slice(1).map((word) => (/^[A-Z0-9]{2,}$/.test(word) ? word : word.toLowerCase()));
  return words.length > 1 ? [words[0], ...rest].join(' ') : '';
}

/**
 * A draft from a plain definition — a name, a description, its fields and its links to other kinds —
 * which is what an agent's `define_model` gives. A draft rather than a manifest so it goes through
 * the wizard's own save: the same names refused, the same predicates minted, the same checks.
 */
export function draftFromDefinition(definition: ModelDefinition): ShapeDraft {
  const typeOf = (type: ModelDefinition['properties'][number]['type']): ShapeDraftPropertyType =>
    type === 'string' ? 'text' : type;
  return {
    ...emptyShapeDraft(),
    name: toIdentifier(definition.name, 'Pascal') || definition.name,
    label: spokenName(definition.name),
    description: definition.description ?? '',
    members: [
      ...definition.properties.map((p) =>
        draftMember({
          name: toIdentifier(p.name, 'camel') || p.name,
          type: typeOf(p.type),
          required: !!p.required,
          options: p.type === 'select' ? (p.options ?? []).join(', ') : '',
        }),
      ),
      ...(definition.links ?? []).map((link) =>
        draftMember({
          kind: 'relationship',
          name: toIdentifier(link.name, 'camel') || link.name,
          target: link.to,
          many: !!link.many,
        }),
      ),
    ],
  };
}

/** The declared option list a draft row's comma-separated `options` means. */
export const parseOptions = (raw: string): string[] =>
  raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;

/**
 * What the author probably meant, as a valid identifier: `"Book Recommendation"` →
 * `BookRecommendation`, `"due date"` → `dueDate`. Empty when nothing salvageable comes out.
 *
 * Worth doing rather than restating the rule, because the rule is what misleads: "must be a single
 * identifier" reads as "one word", when multi-word names are the normal case and only need their
 * spaces closed up. An error that names the fixed spelling teaches that in one line, and can be
 * copied.
 */
export function toIdentifier(raw: string, style: 'Pascal' | 'camel'): string {
  const parts = raw.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return '';
  const joined = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('');
  const suggestion = style === 'camel' ? joined[0].toLowerCase() + joined.slice(1) : joined;
  // A name starting with a digit cannot be rescued by joining words, so offer nothing rather than
  // something that would be refused again.
  return IDENTIFIER.test(suggestion) ? suggestion : '';
}

/** The message for a name that is not an identifier — naming the fix where there is one. */
function badNameMessage(subject: string, raw: string, style: 'Pascal' | 'camel', example: string): string {
  const name = raw.trim();
  if (!name) return `${subject} needs a name, e.g. "${example}".`;
  const suggestion = toIdentifier(name, style);
  const run = style === 'camel' ? 'run words together, starting lowercase' : 'run words together, each capitalised';
  return suggestion
    ? `${subject} names ${run} — try "${suggestion}" instead of "${name}".`
    : `${subject} names must start with a letter and use only letters and digits, e.g. "${example}".`;
}

const SCALAR_OF: Record<ShapeDraftPropertyType, PropertySchema['type']> = {
  text: 'string',
  link: 'string',
  paragraph: 'string',
  number: 'number',
  boolean: 'boolean',
  date: 'datetime',
  select: 'string',
};

/** Coerce the draft's string default onto the property's scalar type; null = not expressible. */
function coerceDefault(type: ShapeDraftPropertyType, raw: string): string | number | boolean | null {
  if (type === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  if (type === 'boolean') return raw === 'true' ? true : raw === 'false' ? false : null;
  return raw;
}

/** A row the author has actually started filling in — a pristine trailing row is not an error. */
export const isTouched = (m: ShapeDraftMember) =>
  Boolean(m.name.trim() || m.hint.trim() || m.options.trim() || m.target || hasDefault(m));

/** Whether a row declares an initial value — the sentinel and the empty string both mean "no". */
const hasDefault = (m: ShapeDraftMember) => m.defaultValue !== '' && m.defaultValue !== NO_DEFAULT;

// ── Telling the author's intent from the machine's output ─────────────────────────────────────

/** The top-level draft fields a generation can answer for itself. */
export type GeneratedField = 'name' | 'description' | 'icon' | 'classHint';

/**
 * What a generation last contributed to a draft.
 *
 * Each field holds the words generation put there, or '' where the author's own were kept — so a
 * field still equal to this one is the machine's, and anything else is the author's.
 */
export interface GeneratedOutput extends Record<GeneratedField, string> {
  /** {@link memberSignature} of the rows it produced. */
  members: string;
}

/**
 * Everything a member row declares, as one comparable string — how a generation's own rows are told
 * apart from rows somebody has since edited. Order is included because reordering is a deliberate
 * edit (declaration order is what the manifest stores), not decoration.
 *
 * Joined on control characters rather than anything typeable: every field here holds user text, and
 * a delimiter somebody can type is one two different field lists can collide on — which would read
 * as "nobody touched this" and replace their work without asking.
 *
 * Blank rows are left out, so adding a property and then thinking better of it does not turn a
 * one-click re-run into a dialog about discarding a row with nothing in it.
 */
export function memberSignature(members: ShapeDraftMember[]): string {
  return members
    .filter(isTouched)
    .map((m) =>
      [m.kind, m.name, m.type, m.required, m.hint, m.options, m.defaultValue, m.target, m.many].join('\u0000'),
    )
    .join('\u0001');
}

/**
 * The author's own words for each top-level field — '' where the field is blank, or where it still
 * holds exactly what the last generation put there.
 *
 * This is the line between a request and an answer, and a re-run needs it in both directions. A
 * description generation wrote is not evidence of what the author wants: prompting with it quotes
 * the previous answer as part of the next question, which is how renaming a model and regenerating
 * returned something half about the old subject. Keeping it would then leave that stale text on
 * screen beside the new fields. So it neither steers the next generation nor survives it — while
 * anything the author typed does both.
 */
export function authoredFields(draft: ShapeDraft, last: GeneratedOutput | null): Record<GeneratedField, string> {
  const authored = (field: GeneratedField): string => {
    const value = draft[field].trim();
    return value && value !== last?.[field].trim() ? value : '';
  };
  return {
    name: authored('name'),
    description: authored('description'),
    icon: authored('icon'),
    classHint: authored('classHint'),
  };
}

export type DraftLowering =
  | { ok: true; manifest: EntityManifest }
  /**
   * `rows` names the members an error was raised against, so a collapsed row carrying a mistake can
   * be opened rather than leaving its message pointing at something the reader cannot see.
   */
  | { ok: false; errors: string[]; rows: string[] };

/**
 * Lower a draft onto the stored form: a single-entity `EntityManifest` with every predicate and the
 * type flag resolved. Form-level validation (identifier rules, duplicates, per-kind requirements)
 * happens here with wizard-facing messages; the structural/referential gate (`validateManifest`)
 * still runs on the result — this cannot replace it, only precede it.
 */
export function draftToManifest(draft: ShapeDraft, shapeUuid: string): DraftLowering {
  const errors: string[] = [];
  const errorRows = new Set<string>();
  /** Record a message, and which row (if any) the reader has to open to act on it. */
  const fail = (message: string, rowId?: string) => {
    errors.push(message);
    if (rowId) errorRows.add(rowId);
  };

  const name = draft.name.trim();
  if (!IDENTIFIER.test(name)) fail(badNameMessage('Model', draft.name, 'Pascal', 'BookRecommendation'));
  const rows = draft.members.filter(isTouched);
  if (rows.length === 0) fail('A model needs at least one property.');

  const seen = new Set<string>();
  const prefix = `we://shape/${shapeUuid}/`;
  const properties: Record<string, PropertySchema> = {};
  const relations: EntitySchema['relations'] = {};

  for (const row of rows) {
    const memberName = row.name.trim();
    // "Field" for both kinds: the wizard offers one list of fields, and which of the two a row is
    // stored as is the draft's business, not the reader's.
    if (!IDENTIFIER.test(memberName)) {
      fail(badNameMessage('Field', row.name, 'camel', 'dueDate'), row.rowId);
      continue;
    }
    const lower = memberName.toLowerCase();
    if (seen.has(lower)) {
      fail(`Duplicate name "${memberName}" — properties and relationships share one namespace.`, row.rowId);
      continue;
    }
    seen.add(lower);
    // A new field's IRI by the Records spec's rule (the model's namespace and the field's name),
    // written out so a later rename keeps the IRI its data is stored under.
    const predicate = row.predicate ?? `${prefix}${memberName}`;

    if (row.kind === 'relationship') {
      if (!row.target) {
        fail(`Field "${memberName}" needs the kind of record it links to.`, row.rowId);
        continue;
      }
      relations[memberName] = { target: row.target, cardinality: row.many ? 'many' : 'one', predicate };
      continue;
    }

    const rowOptions = parseOptions(row.options);
    if (row.type === 'select' && rowOptions.length === 0) {
      fail(`Choice field "${memberName}" needs at least one option.`, row.rowId);
      continue;
    }
    const spec: PropertySchema = { type: SCALAR_OF[row.type], predicate };
    if (row.required) spec.required = true;
    if (draft.identityMember === row.rowId) spec.identity = true;
    if (row.hint.trim()) spec.interpretationHint = row.hint.trim();
    if (row.type === 'select') spec.options = rowOptions;
    if (row.type === 'link') spec.control = 'url';
    if (row.type === 'paragraph') spec.control = 'textarea';
    if (hasDefault(row)) {
      const value = coerceDefault(row.type, row.defaultValue);
      if (value === null) {
        fail(`Default for "${memberName}" is not a valid ${row.type}.`, row.rowId);
        continue;
      }
      spec.default = value;
    }
    properties[memberName] = spec;
  }

  // An identity pointing at a relationship (or at a row since deleted) would silently vanish at
  // lowering, leaving a model that looks identity-keyed in the form and is not in the space.
  if (draft.identityMember) {
    const chosen = rows.find((r) => r.rowId === draft.identityMember);
    if (!chosen) {
      fail('The field chosen to identify duplicates no longer exists — pick another, or None.');
    } else if (chosen.kind !== 'property') {
      fail(`"${chosen.name}" is a relationship, so it cannot be the field that identifies duplicates.`, chosen.rowId);
    }
  }

  /*
    Which property names an instance, where its author said rather than left it to be guessed.

    The same two failure modes identity has, refused the same way: a name pointing at a
    relationship, or at a row since deleted, would vanish at lowering and leave a model that looks
    named in the form and is not in the space.
  */
  let nameProperty = '';
  if (draft.nameMember) {
    const chosen = rows.find((r) => r.rowId === draft.nameMember);
    if (!chosen) {
      fail('The field chosen to name a record no longer exists — pick another, or let it be worked out.');
    } else if (chosen.kind !== 'property') {
      fail(`"${chosen.name}" is a relationship, so it cannot be the field that names a record.`, chosen.rowId);
    } else {
      nameProperty = chosen.name.trim();
    }
  }

  if (errors.length) return { ok: false, errors, rows: [...errorRows] };

  const entity: EntitySchema = {
    /*
      Every model a community defines is a node, as every built-in content type is.

      Without it a `Sighting` had no `comments`, `signals`, `participants` or `mentions`: it could
      not be reacted to, replied to or RSVP'd, so the argument that every level of WE is a complete
      social object stopped at the one level a community authors itself. Not a wizard choice — a
      model that opted out would be the only kind of record a template cannot put a like button on,
      and nobody defining one is deciding that. Written on every save, so a model defined before this
      becomes a node the next time it is edited; the relations are the parent's, under the parent's
      own predicates, so nothing already stored changes meaning.
    */
    extends: 'WeNode',
    properties,
    relations,
    ...(draft.classHint.trim() ? { interpretationHint: draft.classHint.trim() } : {}),
    // `display.title` is the declared half of `namePropertyOf`, and the only key of `display` the
    // wizard offers; a label is kept from where the definition came from. As to the title: what a card *lists* is a surface's business, and a shape says nothing about
    // it. Written only when chosen, so the guess stays in charge by default.
    ...(nameProperty || draft.label
      ? {
          display: { ...(draft.label ? { label: draft.label } : {}), ...(nameProperty ? { title: nameProperty } : {}) },
        }
      : {}),
    // Written only when true, so a manifest reads as the declarations somebody made rather than as
    // every field the IR has — the same rule `required` and `identity` follow above.
    ...(draft.extractable ? { extractable: true } : {}),
    ...(draft.adoption && draft.adoption !== 'ask' ? { adoption: draft.adoption } : {}),
  };
  return { ok: true, manifest: { version: '1', entities: { [name]: entity } } };
}

/** The inverse: a stored definition back into the wizard's editable form. */
export function manifestToDraft(
  entityName: string,
  manifest: EntityManifest,
  meta: { description?: string; icon?: string } = {},
): ShapeDraft {
  const entity = manifest.entities[entityName];
  const members: ShapeDraftMember[] = [];
  let identityMember = '';
  let nameMember = '';
  const declaredName = entity?.display?.title;

  for (const [name, spec] of Object.entries(entity?.properties ?? {})) {
    const row = draftMember({
      name,
      type: spec.options
        ? 'select'
        : spec.control === 'url'
          ? 'link'
          : spec.control === 'textarea'
            ? 'paragraph'
            : spec.type === 'number'
              ? 'number'
              : spec.type === 'boolean'
                ? 'boolean'
                : spec.type === 'datetime'
                  ? 'date'
                  : 'text',
      required: spec.required ?? false,
      hint: spec.interpretationHint ?? '',
      options: (spec.options ?? []).map(String).join(', '),
      defaultValue: spec.default === undefined || spec.default === null ? '' : String(spec.default),
      predicate: spec.predicate,
    });
    if (spec.identity) identityMember = row.rowId;
    // Read back so an edit does not silently drop it: the draft is lowered wholesale on save, so a
    // declared name the wizard could not represent would survive being read and be lost on the
    // next save — which is the trap `display` was in before this existed.
    if (declaredName && declaredName === name) nameMember = row.rowId;
    members.push(row);
  }

  for (const [name, spec] of Object.entries(entity?.relations ?? {})) {
    members.push(
      draftMember({
        kind: 'relationship',
        name,
        target: spec.target,
        many: spec.cardinality === 'many',
        predicate: spec.predicate,
      }),
    );
  }

  return {
    name: entityName,
    label: entity?.display?.label ?? '',
    description: meta.description ?? '',
    icon: meta.icon ?? '',
    classHint: entity?.interpretationHint ?? '',
    identityMember,
    nameMember,
    extractable: entity?.extractable ?? false,
    ...(entity?.adoption ? { adoption: entity.adoption } : {}),
    members: members.length ? members : [emptyDraftProperty()],
  };
}

/** What a predicate held in a stored definition, for comparing one version against the next. */
type MemberFacts =
  | { kind: 'property'; where: string; type: PropertySchema['type'] }
  | { kind: 'relationship'; where: string; target: string; cardinality: Cardinality };

function factsByPredicate(manifest: EntityManifest): Map<string, MemberFacts> {
  const facts = new Map<string, MemberFacts>();
  for (const [entityName, entity] of Object.entries(manifest.entities)) {
    for (const [name, spec] of Object.entries(entity.properties)) {
      if (spec.predicate)
        facts.set(spec.predicate, { kind: 'property', where: `${entityName}.${name}`, type: spec.type });
    }
    for (const [name, spec] of Object.entries(entity.relations)) {
      if (spec.predicate) {
        facts.set(spec.predicate, {
          kind: 'relationship',
          where: `${entityName}.${name}`,
          target: spec.target,
          cardinality: spec.cardinality,
        });
      }
    }
  }
  return facts;
}

/**
 * The v1 edit guard: an edit may add, and may not change the meaning of what is already stored.
 *
 * Predicates are how existing data is found, so a removal or rename orphans every value written
 * under one — silently, on every peer. Less obviously, a predicate that *survives* can still be
 * redefined out from under its data: `count: number` edited to `count: text` keeps the storage key
 * and changes how every stored value is read, which no amount of predicate-checking catches.
 *
 * So this compares what each surviving predicate *means*, and refuses anything a migration would
 * have to perform. The one widening allowed is `one` → `many`: an existing single link is already
 * a valid member of a to-many set.
 */
export function additiveViolations(previous: EntityManifest, next: EntityManifest): string[] {
  const before = factsByPredicate(previous);
  const after = factsByPredicate(next);
  const violations: string[] = [];

  for (const [predicate, was] of before) {
    const now = after.get(predicate);
    if (!now) {
      violations.push(
        `${was.where} (${predicate}) was removed or renamed — edits are additive for now; existing data would be orphaned`,
      );
      continue;
    }
    if (was.kind !== now.kind) {
      violations.push(`${was.where} changed from a ${was.kind} to a ${now.kind} — existing data is stored the old way`);
      continue;
    }
    if (was.kind === 'property' && now.kind === 'property' && was.type !== now.type) {
      violations.push(
        `${was.where} changed type from ${was.type} to ${now.type} — values already stored would be read as the new type`,
      );
      continue;
    }
    if (was.kind === 'relationship' && now.kind === 'relationship') {
      if (was.target !== now.target) {
        violations.push(
          `${was.where} now points at ${now.target || 'anything'} instead of ${was.target || 'anything'} — existing links point at the old kind`,
        );
      } else if (was.cardinality === 'many' && now.cardinality === 'one') {
        violations.push(
          `${was.where} changed from many to one — records already holding several would stop conforming`,
        );
      }
    }
  }
  return violations;
}
