import { backButton, discardGuard, iconDisc } from '@we/schema-kit';
import type { LocalStateField, SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * A form for making a record of any kind, held in the template's own local state.
 *
 * The rows come from the `records` function catalog — `recordForm({ entity, declared })` worked out
 * from the kind's declaration in `recordTypes.declared` — and what is typed into them lives in one
 * object local, `recordValues`, keyed by field name. A data-driven form has no fixed names to
 * declare a field each with, so the values are one object, written with `put()`, and judged a key
 * at a time with `error()` and `valid()` given the row's own rules.
 *
 * Saving is `ops.core.createRecord` with `recordFormArgs(…)`, or `ops.core.connectRecords` for a
 * connection between two records, through whatever grants the template holds. Nothing is in a store:
 * a second form on the page is a second set of locals, and a template laying a form out its own way
 * uses the same functions and locals this one does.
 *
 * ## The pieces
 *
 * - {@link recordFormLocals} — declare on the node that holds both the opener and the form.
 * - {@link openRecordForm} — the handlers a button runs to open it: on a kind, a canvas, a point, or
 *   a connection between two records.
 * - {@link heldRecordForm} — the form itself, drawn while `local.recordForm` is set.
 *
 * Most templates want the host's `we-record-form` component instead, which is this form as one node.
 *
 * ## Why rows keep their place
 *
 * A row is drawn per `row` of the model, kept by its `id` (the field's name). Typing writes
 * `recordValues`, never the rows, so the control being typed into is not redrawn and keeps its focus.
 */

/** The locals the form reads and writes, by name — declared by {@link recordFormLocals}. */
const LOCALS = {
  /** What is being made — `{ entity, canvas?, at?, link?, home?, kind? }` — and whether the form is open. */
  target: 'recordForm',
  values: 'recordValues',
  entries: 'recordEntries',
  nested: 'recordNested',
  nestedValues: 'recordNestedValues',
  seq: 'recordSeq',
  saving: 'recordSaving',
  error: 'recordError',
} as const;

/**
 * The form's locals. Declare them on the node that holds the button opening it and the form, so the
 * two share them: a view's root, or the section a form belongs to.
 */
export function recordFormLocals(): Record<string, LocalStateField> {
  return {
    [LOCALS.target]: { type: 'object', initial: null },
    [LOCALS.values]: { type: 'object', initial: { $: '{}' } },
    [LOCALS.entries]: { type: 'object', initial: { $: '{}' } },
    [LOCALS.nested]: { type: 'object', initial: null },
    [LOCALS.nestedValues]: { type: 'object', initial: { $: '{}' } },
    [LOCALS.seq]: { type: 'number', initial: 0 },
    [LOCALS.saving]: { type: 'boolean', initial: false },
    [LOCALS.error]: { type: 'string', initial: '' },
  };
}

/** Every local back to its initial: how the form opens fresh, closes, and is left after a save. */
export function cancelRecordForm(): SchemaProp[] {
  return Object.values(LOCALS).map((name) => ({ $resetLocal: name }));
}

export interface RecordFormTarget {
  /** The kind to make. Empty or absent: the first kind made with a form, with a picker to change it. */
  entity?: SchemaProp;
  /** The canvas it is made on, and the point it is placed at there. */
  canvas?: SchemaProp;
  at?: SchemaProp;
  /**
   * A connection between two records, made instead of a record:
   * `{ source, sourceType, target, targetType, sourceTitle, targetTitle }`.
   */
  link?: SchemaProp;
  /** The collection it is made in. Absent: the space's own, or the canvas's home. */
  home?: SchemaProp;
  /** The fields to draw, in order. Absent: all the kind's. */
  fields?: SchemaProp;
  /** What it opens holding, by field: a value, or the record a relation points at. Written though not drawn. */
  values?: SchemaProp;
  /** Change this record, by id, rather than make one. `values` is how it stands. */
  record?: SchemaProp;
}

/**
 * The handlers that open the form: everything reset, then `recordForm` set to what is being made.
 * Each part of the target is evaluated when the button is pressed.
 */
export function openRecordForm(target: RecordFormTarget = {}): SchemaProp[] {
  const merge: Record<string, SchemaProp> = {
    entity: target.entity ?? '',
    ...(target.canvas !== undefined && { canvas: target.canvas }),
    ...(target.at !== undefined && { at: target.at }),
    ...(target.link !== undefined && { link: target.link }),
    ...(target.home !== undefined && { home: target.home }),
    ...(target.fields !== undefined && { fields: target.fields }),
    ...(target.values !== undefined && { values: target.values }),
    ...(target.record !== undefined && { record: target.record }),
  };
  return [
    ...cancelRecordForm(),
    { $setLocal: LOCALS.target, merge },
    /*
      A form opened on no kind starts on the first made with a form, and the picker changes it. A
      connection is a `Relationship`, which is what `connectRecords` makes.
    */
    {
      $if: {
        condition: { $: '!local.recordForm.entity' },
        then: {
          $setLocal: LOCALS.target,
          merge: {
            entity: {
              $: "local.recordForm.link ? 'Relationship' : first(recordTypes.creatable.filter(k, k.via == 'form')).value ?? ''",
            },
          },
        },
      },
    },
  ];
}

/** How each control reads its value and reports a new one. */
interface ControlSpec {
  tag: string;
  event: string;
  /** The prop the value is bound to; `null` for a control that holds its own (a file picker). */
  valueProp?: string | null;
  props?: Record<string, SchemaProp>;
  size?: Record<string, SchemaProp>;
}

/** A short value's control, at the start of its row rather than across it. */
const COMPACT = { width: '12rem', maxWidth: '100%', alignSelf: 'start' };
const PLACEHOLDER = { placeholder: { $: 'row.placeholder' } };

const CONTROLS: Record<string, ControlSpec> = {
  text: { tag: 'we-input', event: 'onInput', props: PLACEHOLDER },
  url: { tag: 'we-input', event: 'onInput', props: { type: 'url', ...PLACEHOLDER } },
  textarea: { tag: 'we-textarea', event: 'onInput', props: { rows: 3, ...PLACEHOLDER } },
  number: { tag: 'we-number-input', event: 'onChange', props: PLACEHOLDER, size: COMPACT },
  switch: { tag: 'we-switch', event: 'onChange', valueProp: 'checked' },
  select: { tag: 'we-select', event: 'onChange', props: { options: { $: 'row.options' } }, size: COMPACT },
  date: { tag: 'we-date-picker', event: 'onChange', props: PLACEHOLDER },
  datetime: { tag: 'we-date-picker', event: 'onChange', props: { showTime: true, ...PLACEHOLDER } },
  color: { tag: 'we-color-picker', event: 'onChange' },
  icon: { tag: 'we-icon-picker', event: 'onChange' },
  // The host holds a chosen file and reports its token, which the save's operation reads.
  file: { tag: 'we-file-upload', event: 'onChange', valueProp: null, props: { accept: { $: 'row.accept' } } },
  // A picture a described step asks for (sign-in's own control): a file, of images.
  image: { tag: 'we-file-upload', event: 'onChange', valueProp: null, props: { accept: { $: 'row.accept' } } },
};

/**
 * One field row over the values local `values`: the label, the row's error once that local is
 * touched, and whichever control the row's `control` names. A value nobody has written yet reads as
 * the row's `initial`.
 */
export function fieldRow(values: string): SchemaNode {
  return {
    type: 'we-form-field',
    props: {
      label: { $: 'row.label' },
      required: { $: 'row.required' },
      error: { $: `error('${values}', row.name, row.rules)` },
      width: '100%',
    },
    children: Object.entries(CONTROLS).map(([control, spec]) => ({
      type: '$if',
      props: {
        condition: { $: `row.control == '${control}'` },
        then: {
          type: spec.tag,
          props: {
            ...(spec.valueProp === null
              ? {}
              : { [spec.valueProp ?? 'value']: { $: `local.${values}[row.name] ?? row.initial` } }),
            ...(spec.size ?? { width: '100%' }),
            [spec.event]: { $setLocal: values, value: { $: `put(local.${values}, row.name, event.detail)` } },
            ...spec.props,
          },
        },
      },
    })),
  };
}

/** The records a relation row holds. */
const ENTRIES = '(local.recordEntries[row.name] ?? local.recordModel.entries[row.name] ?? [])';

/** Put `entry` (an expression) on the row's relation: added to a to-many, in place of a to-one's. */
const withEntry = (entry: string) =>
  `put(local.recordEntries, row.name, row.relation.many ? concat(${ENTRIES}.filter(e, e.id != (${entry}).id), [${entry}]) : [${entry}])`;

const removeEntry: SchemaProp = {
  $setLocal: LOCALS.entries,
  value: { $: `put(local.recordEntries, row.name, ${ENTRIES}.filter(e, e.id != entry.id))` },
};

/** The next key for a record still to be made: `new-<n>`. */
const NEXT_KEY = '`new-${local.recordSeq + 1}`';
const bumpSeq: SchemaProp = { $setLocal: LOCALS.seq, value: { $: 'local.recordSeq + 1' } };

/** A record picked or made for a relation, as a chip with a way to take it off. */
const entryChip: SchemaNode = {
  type: 'Row',
  props: {
    gap: '100',
    ay: 'center',
    bg: 'surface-sunken',
    r: 'control',
    pl: '300',
    pr: '100',
    py: '100',
    maxWidth: '100%',
  },
  children: [
    {
      type: 'we-icon',
      props: { name: { $: "recordTypes.displays[entry.entity].icon ?? 'cube'" }, size: 'xs', color: 'text-muted' },
    },
    { type: 'we-text', props: { variant: 'label', truncate: true, minWidth: '0' }, children: [{ $: 'entry.label' }] },
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'xs',
        square: true,
        label: { $: '`Remove ${entry.label}`' },
        onClick: removeEntry,
      },
      children: [{ type: 'we-icon', props: { name: 'x' } }],
    },
  ],
};

/** Chips, a picker over the records the space holds, and "Add" for a target with a form of its own. */
const genericRelation: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `count(${ENTRIES})` },
        then: {
          type: 'Row',
          props: { gap: '200', wrap: true, width: '100%' },
          children: [{ type: '$each', props: { items: { $: ENTRIES }, as: 'entry' }, children: [entryChip] }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `row.relation.many || !count(${ENTRIES})` },
        then: {
          type: 'Row',
          props: { gap: '200', ay: 'center', width: '100%', wrap: true },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'row.relation.canPick' },
                then: {
                  type: 'Row',
                  props: { flex: '1 1 12rem', minWidth: '0' },
                  // One subscription per picker, mounted only where there is a picker.
                  $queries: { candidates: { entity: { $: 'row.relation.target' }, limit: 200 } },
                  children: [
                    {
                      type: 'we-select',
                      props: {
                        width: '100%',
                        searchable: true,
                        placeholder: { $: '`Choose ${lower(row.relation.targetLabel)}…`' },
                        options: {
                          $: 'local.candidates.map(c, { label: c[recordTypes.displays[row.relation.target].title] ?? c.id, value: c.id })',
                        },
                        value: '',
                        onChange: {
                          $setLocal: LOCALS.entries,
                          value: {
                            $: withEntry(
                              '{ id: event.detail, label: find(local.candidates, { id: event.detail })[recordTypes.displays[row.relation.target].title] ?? event.detail, entity: row.relation.target }',
                            ),
                          },
                        },
                      },
                    },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: 'row.relation.canCreate && local.recordMakesInline' },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    onClick: [
                      { $resetLocal: LOCALS.nestedValues },
                      { $setLocal: LOCALS.nested, value: { $: '{ field: row.name, entity: row.relation.target }' } },
                    ],
                  },
                  children: [
                    { type: 'we-icon', props: { name: 'plus' } },
                    { $: '`Add ${lower(row.relation.targetLabel)}`' },
                  ],
                },
              },
            },
          ],
        },
      },
    },
  ],
};

/** The one place a to-one location row holds, as an expression. */
const PLACE = `first(${ENTRIES})`;

/** A place's name or address, typed over what the map found. */
function placeInput(property: string, label: string): SchemaNode {
  return {
    type: 'we-form-field',
    props: { label, flex: '1 1 12rem', minWidth: '0' },
    children: [
      {
        type: 'we-input',
        props: {
          size: 'sm',
          value: { $: `${PLACE}.fields.${property} ?? ''` },
          onInput: {
            $setLocal: LOCALS.entries,
            value: {
              $: `put(local.recordEntries, row.name, [merge(${PLACE}, { fields: put(${PLACE}.fields, '${property}', event.detail)${
                property === 'name' ? `, label: trim(event.detail) != '' ? trim(event.detail) : ${PLACE}.label` : ''
              } })])`,
            },
          },
        },
      },
    ],
  };
}

/** A place, pinned on the map where the relation is; a to-one keeps its name and address editable. */
const locationRelation: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    {
      type: 'we-location-picker',
      props: {
        width: '100%',
        latitude: { $: `row.relation.many ? null : ${PLACE}.fields.latitude` },
        longitude: { $: `row.relation.many ? null : ${PLACE}.fields.longitude` },
        placeholder: { $: '`Pin ${lower(row.label)} on the map…`' },
        onChange: {
          $if: {
            condition: {
              $: `placeEntry({ declaration: find(recordTypes.declared, { name: row.relation.target }), detail: event.detail })`,
            },
            then: [
              {
                $setLocal: LOCALS.entries,
                value: {
                  $: withEntry(
                    `merge(placeEntry({ declaration: find(recordTypes.declared, { name: row.relation.target }), existing: row.relation.many ? null : ${PLACE}.fields, detail: event.detail }), { id: !row.relation.many && count(${ENTRIES}) ? ${PLACE}.id : ${NEXT_KEY}, entity: row.relation.target })`,
                  ),
                },
              },
              bumpSeq,
            ],
          },
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `!row.relation.many && count(${ENTRIES})` },
        then: {
          type: 'Row',
          props: { gap: '300', wrap: true, width: '100%' },
          children: [placeInput('name', 'Name'), placeInput('address', 'Address')],
        },
      },
    },
  ],
};

/** An image entry made from a held file: its token in the target's picture field, its preview on the chip. */
const IMAGE_ENTRY = `{ id: ${NEXT_KEY}, label: event.name, entity: row.relation.target, preview: event.preview, fields: put({}, local.imageField, event) }`;

/**
 * A picture chosen and cropped where the relation is. `imageField` is bound per row: the target's
 * picture property, read from its declaration.
 */
const imageRelation: SchemaNode = {
  type: 'Column',
  props: { width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'row.relation.many' },
        then: {
          type: 'Row',
          props: { gap: '200', wrap: true, width: '100%' },
          children: [
            {
              type: '$each',
              props: { items: { $: ENTRIES }, as: 'entry' },
              children: [
                {
                  type: 'Column',
                  props: { position: 'relative', width: '96px', height: '96px', r: 'surface', overflow: 'hidden' },
                  children: [
                    {
                      type: 'we-image',
                      props: {
                        src: { $: 'entry.preview' },
                        alt: { $: 'entry.label' },
                        fit: 'cover',
                        width: '96px',
                        height: '96px',
                      },
                    },
                    {
                      type: 'Row',
                      props: { position: 'absolute', top: '100', right: '100' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'soft',
                            size: 'xs',
                            square: true,
                            label: { $: '`Remove ${entry.label}`' },
                            onClick: removeEntry,
                          },
                          children: [{ type: 'we-icon', props: { name: 'x' } }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              type: 'EditableImage',
              props: {
                fit: 'cover',
                width: '96px',
                height: '96px',
                r: 'surface',
                placeholderIcon: 'image',
                uploadLabel: { $: '`Add ${lower(row.relation.targetLabel)}`' },
                onImageHeld: [{ $setLocal: LOCALS.entries, value: { $: withEntry(IMAGE_ENTRY) } }, bumpSeq],
              },
            },
          ],
        },
        else: {
          type: 'EditableImage',
          props: {
            src: { $: `${PLACE}.preview` },
            alt: { $: 'row.label' },
            fit: 'cover',
            width: '100%',
            height: '200px',
            r: 'surface',
            placeholderIcon: 'image',
            uploadLabel: { $: '`Add ${lower(row.relation.targetLabel)}`' },
            editLabel: { $: '`Change ${lower(row.relation.targetLabel)}`' },
            onImageHeld: [{ $setLocal: LOCALS.entries, value: { $: withEntry(IMAGE_ENTRY) } }, bumpSeq],
            onImageRemove: { $setLocal: LOCALS.entries, value: { $: 'put(local.recordEntries, row.name, [])' } },
          },
        },
      },
    },
  ],
};

/** A relation row: what it points at, and the ways to give it something, by what its target is. */
const relationRow: SchemaNode = {
  type: 'we-form-field',
  props: { label: { $: 'row.label' }, width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "row.relation.inline == 'location' && local.recordMakesInline" },
        then: locationRelation,
        else: {
          type: '$if',
          props: {
            condition: { $: "row.relation.inline == 'image' && local.recordMakesInline" },
            then: {
              type: 'Column',
              props: { width: '100%' },
              // The picture property of the target, which a held file goes into: the one the kernel
              // drew the image editor for, so the two can never name different fields.
              $localState: {
                imageField: { type: 'string', initial: { $: "row.relation.imageField || 'src'" } },
              },
              children: [imageRelation],
            },
            else: genericRelation,
          },
        },
      },
    },
  ],
};

/** The rows of a model held in `model`, writing into `values`; a relation row only where `relations`. */
function rows(model: string, values: string, relations: boolean, placeFilter: boolean): SchemaNode {
  const items = placeFilter
    ? `local.${model}.place ? local.${model}.rows.filter(r, !(r.name in ['latitude', 'longitude'])) : local.${model}.rows`
    : `local.${model}.rows`;
  return {
    type: '$each',
    props: { items: { $: items }, as: 'row' },
    children: [
      relations
        ? {
            type: '$if',
            props: { condition: { $: "row.control == 'relation'" }, then: relationRow, else: fieldRow(values) },
          }
        : fieldRow(values),
    ],
  };
}

/** Every field row of `model` passes its rules, over `values`. */
const allValid = (model: string, values: string) => `local.${model}.rows.all(r, valid('${values}', r.name, r.rules))`;

/**
 * The small form a relation's record is made in — the same rows, without relations of its own — and
 * nothing written until the outer form saves: the record goes on the relation as an entry.
 */
const nestedForm: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.recordNested' },
    then: {
      type: 'we-modal',
      props: { size: 'sm', close: [{ $resetLocal: LOCALS.nested }, { $resetLocal: LOCALS.nestedValues }] },
      $localState: {
        nestedModel: {
          type: 'object',
          initial: {
            $: 'recordForm({ entity: local.recordNested.entity, declared: recordTypes.declared, nested: true })',
          },
        },
      },
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center', width: '100%' },
          slot: 'header',
          children: [
            { type: 'we-icon', props: { name: { $: 'local.nestedModel.icon' } } },
            {
              type: 'we-text',
              props: { variant: 'heading-md' },
              children: [{ $: '`New ${lower(local.nestedModel.label)}`' }],
            },
          ],
        },
        rows('nestedModel', LOCALS.nestedValues, false, false),
        {
          type: 'Row',
          props: { gap: '300', ax: 'end', width: '100%' },
          slot: 'footer',
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                onClick: [{ $resetLocal: LOCALS.nested }, { $resetLocal: LOCALS.nestedValues }],
              },
              children: ['Cancel'],
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                onClick: [
                  {
                    $setLocal: LOCALS.nestedValues,
                    value: { $: 'merge(local.nestedModel.initial, local.recordNestedValues)' },
                  },
                  { $touch: LOCALS.nestedValues },
                  {
                    $if: {
                      condition: { $: allValid('nestedModel', LOCALS.nestedValues) },
                      then: [
                        {
                          $setLocal: LOCALS.entries,
                          value: {
                            $: `put(local.recordEntries, local.recordNested.field, find(local.recordModel.rows, { name: local.recordNested.field }).relation.many ? concat(local.recordEntries[local.recordNested.field] ?? local.recordModel.entries[local.recordNested.field] ?? [], [{ id: ${NEXT_KEY}, label: recordFormArgs({ form: local.nestedModel, values: local.recordNestedValues }).label, entity: local.nestedModel.entity, fields: recordFormArgs({ form: local.nestedModel, values: local.recordNestedValues }).fields }]) : [{ id: ${NEXT_KEY}, label: recordFormArgs({ form: local.nestedModel, values: local.recordNestedValues }).label, entity: local.nestedModel.entity, fields: recordFormArgs({ form: local.nestedModel, values: local.recordNestedValues }).fields }])`,
                          },
                        },
                        bumpSeq,
                        { $resetLocal: LOCALS.nested },
                        { $resetLocal: LOCALS.nestedValues },
                      ],
                    },
                  },
                ],
              },
              children: ['Add'],
            },
          ],
        },
      ],
    },
  },
};

/** A pin on the map for a kind with a latitude and a longitude, in place of two number boxes. */
const placePicker: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.recordModel.place' },
    then: {
      type: 'we-form-field',
      props: { label: 'Location', width: '100%' },
      children: [
        {
          type: 'we-location-picker',
          props: {
            width: '100%',
            // Nothing until a pin is placed: an empty field is not a coordinate.
            latitude: { $: "(local.recordValues.latitude ?? '') == '' ? null : local.recordValues.latitude" },
            longitude: { $: "(local.recordValues.longitude ?? '') == '' ? null : local.recordValues.longitude" },
            placeholder: 'Pin it on the map…',
            onChange: {
              $setLocal: LOCALS.values,
              value: {
                $: 'placedValues({ form: local.recordModel, values: local.recordValues, detail: event.detail })',
              },
            },
          },
        },
      ],
    },
  },
};

/** The two ends of a connection, read as a sentence above its fields. */
const connectionEnds: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.recordForm.link' },
    then: {
      type: 'Row',
      props: {
        gap: '200',
        ay: 'center',
        wrap: true,
        width: '100%',
        bg: 'surface-sunken',
        r: '300',
        px: '300',
        py: '200',
      },
      children: [
        {
          type: 'we-text',
          props: { variant: 'label', truncate: true },
          children: [{ $: 'local.recordForm.link.sourceTitle' }],
        },
        { type: 'we-icon', props: { name: 'arrow-right', size: 'xs', color: 'text-faint' } },
        {
          type: 'we-text',
          props: { variant: 'label', truncate: true },
          children: [{ $: 'local.recordForm.link.targetTitle' }],
        },
      ],
    },
  },
};

/** Which kind of connection this is, once the community has named any. */
const connectionKind: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.recordForm.link && count(local.relationshipKinds)' },
    then: {
      type: 'we-form-field',
      props: { label: 'Kind', width: '100%' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', width: '100%' },
          children: [
            {
              type: 'we-select',
              props: {
                flex: '1',
                minWidth: '0',
                placeholder: 'Unnamed kind',
                options: {
                  $: 'local.relationshipKinds.map(item, { label: item.name, value: item.id, icon: item.icon })',
                },
                value: { $: "local.recordForm.kind ?? ''" },
                onChange: { $setLocal: LOCALS.target, merge: { kind: { $: 'event.detail' } } },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: 'local.recordForm.kind' },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    square: true,
                    label: 'Leave the kind unnamed',
                    flexShrink: '0',
                    onClick: { $setLocal: LOCALS.target, merge: { kind: '' } },
                  },
                  children: [{ type: 'we-icon', props: { name: 'x' } }],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

/** A picker of the kinds made with a form, where there is more than one and no connection is being drawn. */
const kindPicker: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "!local.recordForm.link && count(recordTypes.creatable.filter(k, k.via == 'form')) > 1" },
    then: {
      type: 'we-form-field',
      props: { label: 'Entity', width: '100%' },
      children: [
        {
          type: 'we-select',
          props: {
            width: '100%',
            options: { $: "recordTypes.creatable.filter(k, k.via == 'form')" },
            value: { $: 'local.recordForm.entity' },
            onChange: [
              { $resetLocal: LOCALS.values },
              { $resetLocal: LOCALS.entries },
              { $setLocal: LOCALS.target, merge: { entity: { $: 'event.detail' } } },
            ],
          },
        },
      ],
    },
  },
};

/** What the operation is called with: the record's arguments, where it goes, and for a connection its ends. */
const RECORD_ARGS = `pick(recordFormArgs({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries }), ['entity', 'fields', 'relations'])`;
const HOME = `local.recordForm.home ?? spaceSettings.currentSpace.root`;
const CREATE_ARGS = `merge(${RECORD_ARGS}, local.recordForm.canvas ? { canvas: local.recordForm.canvas, at: local.recordForm.at } : {}, (${HOME}) ? { home: ${HOME} } : {})`;
const CONNECT_ARGS = `merge({ source: local.recordForm.link.source, sourceType: local.recordForm.link.sourceType, target: local.recordForm.link.target, targetType: local.recordForm.link.targetType, sourceTitle: local.recordForm.link.sourceTitle, targetTitle: local.recordForm.link.targetTitle, fields: recordFormArgs({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries }).fields }, local.recordForm.kind ? { kind: local.recordForm.kind } : {}, recordFormArgs({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries }).relations ? { relations: recordFormArgs({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries }).relations } : {}, (${HOME}) ? { home: ${HOME} } : {})`;

/** The form for what is being made, or changed. */
const MODEL =
  'recordForm({ entity: local.recordForm.entity, declared: recordTypes.declared, only: local.recordForm.fields, values: local.recordForm.values, record: local.recordForm.record })';

/** What a change is sent with: the fields that differ, and any record made for a relation. */
const EDIT_ARGS = `merge({ id: local.recordForm.record }, pick(recordFormArgs({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries }), ['entity', 'fields', 'relations']))`;

export interface HeldRecordFormOptions {
  /** Run after the record is made, with `result` its id: a graph's revision bumped, a row selected. */
  onCreated?: SchemaProp[];
  /** Run after a record is changed, while `local.recordForm.record` is still its id. */
  onEdited?: SchemaProp[];
  /** Run when the form is closed without saving (after the discard question, if anything was typed). */
  onCancel?: SchemaProp[];
  /** Heading, as text or an expression. Defaults to naming the kind being made. */
  title?: string | { $: string };
  /** Where "Back" goes, as actions run after the form closes. Omit for no Back button. */
  back?: SchemaProp[];
  /** Offer a picker of kinds above the fields. On by default. */
  entityPicker?: boolean;
  /** The colour of the kind's icon, as an expression over an expression naming the entity. */
  iconColor?: (entity: string) => string;
  /** A modal (the default), or the form drawn where it is placed. */
  modal?: boolean;
  /**
   * Whether a relation offers making its record here, in a small form, as well as picking one the
   * space holds. On by default; off, a relation is picked or nothing.
   */
  nested?: boolean;
}

/**
 * The form, drawn while `local.recordForm` is set, over {@link recordFormLocals}. It asks before
 * throwing away what was typed — on close, and before the route it is on is left (`leaveGuard`).
 */
export function heldRecordForm(opts: HeldRecordFormOptions = {}): SchemaNode {
  const close: SchemaProp[] = [...cancelRecordForm(), ...(opts.onCancel ?? [])];
  const dirty: SchemaProp = {
    $: 'recordFormChanged({ form: local.recordModel, values: local.recordValues, entries: local.recordEntries })',
  };
  const guard = discardGuard({
    dirty,
    close,
    ...(opts.back && { back: [...close, ...opts.back] }),
    title: 'Discard what you wrote?',
    body: 'What you have filled in will be lost. Nothing has been saved to the space yet.',
  });

  const saved = (operation: string, args: string, onSuccess: SchemaProp[]): SchemaProp => ({
    $invoke: operation,
    args: [{ $: args }],
    onSuccess,
    onRefused: [{ $setLocal: LOCALS.error, value: { $: 'result.message' } }],
    onFinally: [{ $setLocal: LOCALS.saving, value: false }],
  });
  const made = [...cancelRecordForm(), ...(opts.onCreated ?? [])];
  const edited = [...(opts.onEdited ?? []), ...cancelRecordForm()];

  const save: SchemaProp[] = [
    { $setLocal: LOCALS.values, value: { $: 'merge(local.recordModel.initial, local.recordValues)' } },
    { $touch: LOCALS.values },
    {
      $if: {
        condition: { $: allValid('recordModel', LOCALS.values) },
        then: [
          { $setLocal: LOCALS.saving, value: true },
          { $setLocal: LOCALS.error, value: '' },
          {
            $if: {
              condition: { $: 'local.recordForm.link' },
              then: saved('ops.core.connectRecords', CONNECT_ARGS, made),
              else: {
                $if: {
                  condition: { $: 'local.recordForm.record' },
                  then: {
                    $if: {
                      condition: { $: `(${EDIT_ARGS}).relations` },
                      then: saved('ops.core.reviseRecord', EDIT_ARGS, edited),
                      else: saved('ops.core.editRecord', EDIT_ARGS, edited),
                    },
                  },
                  else: saved('ops.core.createRecord', CREATE_ARGS, made),
                },
              },
            },
          },
        ],
      },
    },
  ];

  const body: SchemaNode[] = [
    connectionEnds,
    connectionKind,
    ...(opts.entityPicker === false ? [] : [kindPicker]),
    placePicker,
    rows('recordModel', LOCALS.values, true, true),
    {
      type: '$if',
      props: {
        condition: { $: 'local.recordError' },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'danger-text' },
          children: [{ $: 'local.recordError' }],
        },
      },
    },
  ];

  const header: SchemaNode = {
    type: 'Row',
    props: { gap: '300', ay: 'center', width: '100%' },
    ...(opts.modal === false ? {} : { slot: 'header' }),
    children: [
      iconDisc({
        icon: { $: 'local.recordModel.icon' },
        size: '56px',
        ...(opts.iconColor && { color: { $: opts.iconColor('local.recordModel.entity') } }),
      }),
      {
        type: 'we-text',
        props: { variant: 'heading-md' },
        children: [
          opts.title ?? {
            $: "local.recordForm.title ?? (local.recordForm.record ? 'Edit ' : 'New ') + lower(local.recordModel.label)",
          },
        ],
      },
    ],
  };

  const footer: SchemaNode = {
    type: 'Row',
    props: { gap: '300', ax: 'end', width: '100%' },
    ...(opts.modal === false ? {} : { slot: 'footer' }),
    children: [
      { type: 'we-button', props: { variant: 'soft', onClick: guard.close }, children: ['Cancel'] },
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          // Disabled only while the write is in flight, never while invalid: pressing it is what shows
          // which field is missing.
          loading: { $: 'local.recordSaving' },
          disabled: { $: 'local.recordSaving' },
          onClick: save,
        },
        children: [{ $: "local.recordForm.saveLabel ?? (local.recordForm.record ? 'Save' : 'Create')" }],
      },
    ],
  };

  const locals: Record<string, LocalStateField> = {
    // The form worked out from what is being made: follows the kind chosen and the space's declarations.
    recordModel: {
      type: 'object',
      initial: { $: MODEL },
    },
    // Whether a relation may make its record here: fixed for the form's life.
    recordMakesInline: { type: 'boolean', initial: opts.nested !== false },
    ...guard.localState,
  };

  const children: SchemaNode[] = [
    ...(opts.back
      ? [
          {
            type: '$if',
            props: {
              condition: { $: '!local.recordForm.link' },
              then: { ...backButton(guard.back), slot: 'start-button' },
            },
          } as SchemaNode,
        ]
      : []),
    header,
    ...body,
    footer,
    nestedForm,
    guard.node,
  ];

  const form: SchemaNode =
    opts.modal === false
      ? {
          type: 'Column',
          props: { gap: '300', width: '100%' },
          $localState: locals,
          $queries: { relationshipKinds: { entity: 'RelationshipType', order: { name: 'asc' } } },
          leaveGuard: { when: dirty },
          children,
        }
      : {
          type: 'we-modal',
          props: { size: 'md', close: guard.close },
          $localState: locals,
          $queries: { relationshipKinds: { entity: 'RelationshipType', order: { name: 'asc' } } },
          leaveGuard: { when: dirty },
          children,
        };

  return {
    // Mounted only while something is being made, which is what makes `recordForm` the one answer to
    // "is the form open". Until the declarations have answered there is no model, and no form.
    type: '$if',
    props: {
      condition: { $: 'local.recordForm' },
      then: {
        type: '$if',
        props: {
          condition: { $: MODEL },
          then: form,
        },
      },
    },
  };
}
