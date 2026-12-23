import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { RECORD_TYPE_WORD, RECORD_WORD, RECORDS_WORD } from './brand.ts';
import { pressCard } from './pressCard.ts';

/**
 * How wide a default-value control is.
 *
 * Fixed rather than filling the panel: a default is a short value — a date, one of a handful of
 * words — and a full-width control reads as though a paragraph were expected. The number input opts
 * out and keeps its natural size, since it carries its own steppers and a few digits need no more.
 */
const DEFAULT_CONTROL_WIDTH = '220px';

/*
  Properties are scalars; content is a relation to a block.

  Which is why there is no Image or File here, and no Location: an image belongs to an ImageBlock,
  which carries alt text and dimensions and can be signalled on, commented on and drawn in the
  graph — none of which a URL in a string can do. The relationship picker already offers every
  block type, so those models are expressible today, by the route that makes them first-class.

  Link and Paragraph are here because they are not content of their own: both are text, differing
  only in how they are typed and drawn — a web address a card makes clickable, a passage it gives
  room to.
*/
const PROPERTY_TYPE_OPTIONS = [
  { label: 'Text', value: 'text' },
  { label: 'Paragraph', value: 'paragraph' },
  { label: 'Web link', value: 'link' },
  { label: 'Number', value: 'number' },
  { label: 'Yes / no', value: 'boolean' },
  { label: 'Date', value: 'date' },
  { label: 'Choice', value: 'select' },
];

/**
 * The grab area of a member row.
 *
 * A native element, twice over: the renderer assigns a web component's props as DOM *properties*,
 * so the `data-we-handle` attribute `we-sortable` looks for would never exist on a `we-button`;
 * and a native element is the one node type the validator has no prop list for, so the data
 * attribute is not reported as unknown. `tabindex` keeps the keyboard path open — Space on a
 * focused handle picks the row up, which is the whole reason the handle is focusable at all.
 */
const dragHandle: SchemaNode = {
  /*
    The tooltip wraps the handle rather than the handle carrying a `title`.

    `data-we-handle` stays on the div: `we-sortable` looks for that attribute among an item's
    descendants, so putting a wrapper above it changes nothing about which press starts a drag. The
    tooltip listens on hover and focus and never claims the pointer, so the grab is untouched.
  */
  type: 'we-tooltip',
  props: { content: 'Drag to reorder', placement: 'right' },
  children: [
    {
      type: 'div',
      props: {
        'data-we-handle': '',
        tabindex: '0',
        // Given the height of one control rather than centred on the card: it grips the whole row,
        // and a property card grows and shrinks as its conditional inputs appear, so a centred
        // handle would drift up and down as you change a field's type. This keeps it level with the
        // first line.
        style: {
          display: 'flex',
          alignItems: 'center',
          height: 'var(--we-component-height-sm)',
          cursor: 'grab',
        },
      },
      children: [{ type: 'we-icon', props: { size: 'sm', name: 'dots-six-vertical', color: 'text-faint' } }],
    },
  ],
};

/** Remove this member. Pinned top-right of the row rather than trailing its last input, which moves. */
const removeMemberButton: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'sm',
    // Square, like every icon-only button: the default's horizontal padding is sized for a word
    // beside the icon, which leaves a lozenge around a single glyph.
    square: true,
    onClick: { $invoke: 'weApp.recordTypes.removeMember', args: [{ $: 'member.rowId' }] },
  },
  children: [{ type: 'we-icon', props: { name: 'trash' } }],
};

/**
 * The shared name input — the one control both kinds of member row open with.
 *
 * The placeholder names the row's kind rather than teaching the camelCase spelling ("fieldName"):
 * these inputs carry no label, so the placeholder is doing label duty, and the identifier
 * validation already teaches the spelling at the moment it matters.
 */
const memberNameInput: SchemaNode = {
  type: 'we-input',
  props: {
    placeholder: 'Field name…',
    flex: '1',
    minWidth: '7rem',
    size: 'sm',
    value: { $: 'member.name' },
    onInput: {
      $invoke: 'weApp.recordTypes.setMemberField',
      args: [{ $: 'member.rowId' }, 'name', { $: 'arg.detail' }],
    },
    // Typed member fields mutate in place (the focus concession), so reactive readers — the
    // generate button's guard among them — only learn a row was touched when the edit is published.
    onBlur: { $invoke: 'weApp.recordTypes.commitDraft' },
  },
};

/**
 * The default-value control, chosen by the property's type.
 *
 * Each branch exists to delete a validation rule rather than to decorate: a number input cannot
 * produce "not a valid number", a date picker emits the `YYYY-MM-DD` the rest of the system reads,
 * and picking from a select's own declared options cannot produce a default that is not one of
 * them. What the manifest stores is unchanged — the draft holds text either way, coerced once at
 * lowering by the declared type.
 */
const defaultValueControl: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "member.type == 'number'" },
    then: {
      type: 'we-number-input',
      props: {
        size: 'sm',
        // Content width, measured in a browser rather than guessed at: the host is block-level, so
        // in a form field's column it fills the row unless told not to, and only an inline style —
        // which a DS prop becomes — beats the design system's own sheet. The field inside sizes
        // itself from the number, so this grows for a long one instead of clipping it.
        width: 'fit-content',
        placeholder: 'None',
        value: { $: 'member.defaultValue' },
        onChange: {
          $invoke: 'weApp.recordTypes.setMemberField',
          args: [{ $: 'member.rowId' }, 'defaultValue', { $: 'arg.detail' }],
        },
      },
    },
    else: {
      type: '$if',
      props: {
        condition: { $: "member.type == 'date'" },
        then: {
          type: 'we-date-picker',
          props: {
            size: 'sm',
            width: DEFAULT_CONTROL_WIDTH,
            // One timestamp type rather than two. The time is optional — a day with none given
            // stays a bare date — so the same field serves a birthday and a shift start, and the
            // value records which was meant. Splitting them would buy nothing: nothing enforces a
            // scalar type, since the compiler never reads one.
            showTime: true,
            value: { $: 'member.defaultValue' },
            onChange: {
              $invoke: 'weApp.recordTypes.setMemberField',
              args: [{ $: 'member.rowId' }, 'defaultValue', { $: 'arg.detail' }],
            },
          },
        },
        else: {
          type: '$if',
          props: {
            // Both the closed vocabularies: a select's declared options, and a boolean's true/false.
            // Each list carries its own "None" entry, since unset is a third answer the
            // manifest distinguishes from false.
            condition: { $: "member.type == 'select' || member.type == 'boolean'" },
            then: {
              type: 'we-select',
              props: {
                size: 'sm',
                // Fitted, not fixed: these options are a handful of short words — true/false, or
                // the values this very field declares — so a control sized for user text would be
                // mostly empty. `fit` measures the widest option rather than the current one, so
                // picking one never resizes the row.
                fit: true,
                placeholder: 'None',
                // Through the store rather than off `$member`: the row is mutated in place while
                // its values are typed, so anything read from the row itself cannot update.
                options: { $: 'find(weApp.recordTypes.memberOptions, { rowId: member.rowId }).options' },
                value: { $: 'member.defaultValue' },
                onChange: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'defaultValue', { $: 'arg.detail' }],
                },
              },
            },
            else: {
              type: '$if',
              props: {
                // A passage gets room to be one — the one default here that is not a short value.
                condition: { $: "member.type == 'paragraph'" },
                then: {
                  type: 'we-textarea',
                  props: {
                    size: 'sm',
                    width: '100%',
                    rows: 3,
                    autoGrow: true,
                    placeholder: 'None',
                    value: { $: 'member.defaultValue' },
                    onInput: {
                      $invoke: 'weApp.recordTypes.setMemberField',
                      args: [{ $: 'member.rowId' }, 'defaultValue', { $: 'arg.detail' }],
                    },
                  },
                },
                else: {
                  type: 'we-input',
                  props: {
                    size: 'sm',
                    width: DEFAULT_CONTROL_WIDTH,
                    // A link is typed as one: the browser's URL keyboard, and a placeholder that says so.
                    type: { $: "member.type == 'link' ? 'url' : 'text'" },
                    placeholder: { $: "member.type == 'link' ? 'https://…' : 'None'" },
                    value: { $: 'member.defaultValue' },
                    onInput: {
                      $invoke: 'weApp.recordTypes.setMemberField',
                      args: [{ $: 'member.rowId' }, 'defaultValue', { $: 'arg.detail' }],
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

// ── The wizard ──────────────────────────────────────────────────────────────────────────────

const RT = 'weApp.recordTypes';
const DRAFT = `${RT}.draft`;

/**
 * The kinds a field may be, in the order they are offered: `[kind, icon, label, hue]`. The hue is a
 * palette name, so a theme decides how each looks: words in teal, numbers and places in orange,
 * dates and choices in purple. A file or image has none, and a link to a record takes the accent.
 */
const KINDS: [string, string, string, string][] = [
  ['text', 'text-aa', 'Text', 'teal'],
  ['paragraph', 'text-align-left', 'Paragraph', 'teal'],
  ['number', 'hash', 'Number', 'orange'],
  ['date', 'calendar-blank', 'Date', 'purple'],
  ['boolean', 'toggle-left', 'Yes / no', 'green'],
  ['select', 'list-bullets', 'Choice', 'purple'],
  ['link', 'link-simple', 'Web link', 'teal'],
  ['place', 'map-pin', 'Place', 'orange'],
  ['image', 'image', 'Image', ''],
  ['file', 'paperclip', 'File', ''],
  ['record', 'arrow-bend-down-right', 'Another record', 'accent'],
];

/**
 * A row's kind as one word: its type for a property; for a link, the content it holds (a place, an
 * image, a file — the block it links to says which) or else `record`.
 */
const kindOf = (m: string) =>
  `(${m}.kind != 'relationship' ? ${m}.type : ${m}.target == 'LocationBlock' ? 'place' : ${m}.target == 'ImageBlock' ? 'image' : ${m}.target == 'FileBlock' ? 'file' : 'record')`;

/**
 * A kind's label, as an expression: the table's words, except a link to another record, which says
 * what the app calls a record ("Another shape" in Coasys).
 */
const kindLabel = (k: readonly string[]): string =>
  k[0] === 'record' ? `'Another ' + lower(${RECORD_WORD})` : `'${k[2]}'`;

/** An expression choosing a kind's icon (`1`) or label (`2`). */
const ofKind = (kind: string, column: 1 | 2): string =>
  '(' +
  KINDS.reduceRight(
    (rest, k) => `${kind} == '${k[0]}' ? ${column === 1 ? `'${k[1]}'` : kindLabel(k)} : ${rest}`,
    column === 1 ? "'cube'" : "'Text'",
  ) +
  ')';

/** A field's hue, looked up in a table of the kinds (a chain of conditions, as the icon and label use, would not evaluate here). */
const HUE_OF_MEMBER = `(find([${KINDS.map((k) => `{ k: '${k[0]}', h: '${k[3]}' }`).join(', ')}], { k: ${kindOf('member')} }).h ?? '')`;

/** A row of text. */
const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/**
 * A kind's mark: its icon on a tinted tile. `iconSize` is the glyph's: a small tile takes the kind
 * badges' (`375`), so the glyph sits inside it with room round it, rather than filling it.
 */
const kindMark = (icon: SchemaProp, size = '1.75rem', iconSize = 'sm'): SchemaNode => ({
  type: 'Column',
  props: {
    width: size,
    height: size,
    r: 'tile',
    ax: 'center',
    ay: 'center',
    bg: 'accent-soft',
    color: 'accent-text',
    flexShrink: '0',
  },
  children: [{ type: 'we-icon', props: { name: icon, size: iconSize } }],
});

/** A kind's badge: its icon in its hue, on a tint of it. */
const kindBadge = (icon: SchemaProp, hue: string | { $: string }, size: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: size,
    height: size,
    /* pinned: no family: the mock's type badge */ r: '400',
    ax: 'center',
    ay: 'center',
    flexShrink: '0',
    bg:
      typeof hue === 'string'
        ? hue
          ? `${hue}-soft`
          : 'surface-raised'
        : { $: `${hue.$} ? ${hue.$} + '-soft' : 'surface-raised'` },
    color:
      typeof hue === 'string'
        ? hue
          ? `${hue}-text`
          : 'text-muted'
        : { $: `${hue.$} ? ${hue.$} + '-text' : 'text-muted'` },
  },
  children: [{ type: 'we-icon', props: { name: icon, size: '375' } }],
});

/** One kind, as a tile that picks it: its badge and its name. `height` is the tile's, as a size var. */
const kindButton = (
  [kind, icon, label, hue]: [string, string, string, string],
  action: string,
  height: string,
): SchemaNode => ({
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    cursor: 'pointer',
    /* pinned: no family: the mock's type chip */ gap: '150',
    ay: 'center',
    height,
    pl: '100',
    /* pinned: no family: the mock's type chip */ pr: '300',
    r: '450',
    border: '1px solid border',
    bg: 'surface',
    minWidth: '0',
    hoverProps: { borderColor: 'accent-border' },
    onClick: { $invoke: `${RT}.${action}`, args: [kind] },
  },
  children: [
    kindBadge(icon, hue, 'var(--we-size-650)'),
    text([{ $: kindLabel([kind, icon, label]) }], { fontSize: '100', fontWeight: 'medium', truncate: true }),
  ],
});

/** The kind tiles: a grid of four on the start, where they are the choice. */
const kindGrid = (action: string): SchemaNode => ({
  type: 'Grid',
  props: { columns: 4, /* pinned: no family: the mock's type grid */ gap: '200' },
  children: KINDS.map((k) => kindButton(k, action, 'var(--we-size-1000)')),
});
/** The kind tiles, smaller, for the line under the fields that adds one. */
const kindChips = (action: string): SchemaNode[] => KINDS.map((k) => kindButton(k, action, 'var(--we-size-850)'));

/** What the reader calls one of these: its plain-words name, else its stored one. */
const NAME_WORDS = `(${DRAFT}.label ? ${DRAFT}.label : (${DRAFT}.name ? ${DRAFT}.name : lower(${RECORD_WORD})))`;
/** The field a record is called by — chosen, or worked out. */
const NAME_FIELD = `find(${DRAFT}.members, { rowId: ${RT}.draftNameMember })`;
/** Every other field with a name, in order. */
const OTHER_FIELDS = `${DRAFT}.members.filter(m, m.name && m.rowId != ${RT}.draftNameMember)`;
/** The first Choice field, whose first option a new record starts at. */
const FIRST_CHOICE = `find(${DRAFT}.members, { kind: 'property', type: 'select' })`;
const EDITING = `${RT}.editingId`;

/*
  The name, in plain words, with the name it is stored under said beneath it.

  The stored name follows the words until somebody sets it by hand (the pencil), and on a kind that
  exists it is fixed, since its records are found by it.
*/
const nameHead: SchemaNode = {
  type: 'Row',
  props: { /* pinned: no family: the mock's name line */ gap: '350', ay: 'center' },
  children: [
    {
      type: 'we-icon-picker',
      props: {
        compact: true,
        size: 'lg',
        label: 'Its icon',
        value: { $: `${DRAFT}.icon` },
        onChange: { $invoke: `${RT}.setDraftField`, args: ['icon', { $: 'arg.detail' }] },
      },
    },
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1', minWidth: '0' },
      children: [
        {
          /*
            The name as a heading being written: no box, a line under it that lights once there is a
            name. The line is the wrapper's, so the field keeps its own corners (the theme's for a
            field): squared off to sit on the line, its focus ring was a sharp box round a rounded sheet.
          */
          type: 'Column',
          props: {
            borderBottom: { $: `${DRAFT}.label || ${DRAFT}.name ? '1.5px solid accent' : '1px solid border'` },
          },
          children: [
            {
              type: 'we-input',
              props: {
                size: 'lg',
                placeholder: { $: `${RECORD_WORD} + ' name'` },
                bg: 'transparent',
                border: 'none',
                px: '0',
                variant: 'heading',
                fontSize: '600',
                value: { $: `${DRAFT}.label ? ${DRAFT}.label : ${DRAFT}.name` },
                onInput: { $invoke: `${RT}.setDraftLabel`, args: [{ $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `${RT}.draftStage == 'start'` },
            then: text(['A name in plain words — “Venue”, “Book recommendation”'], {
              variant: 'footnote',
              color: 'text-faint',
            }),
            else: {
              type: 'Row',
              props: { gap: 'tight', ay: 'center', wrap: true },
              children: [
                text(
                  [
                    {
                      $: `${EDITING} ? 'Stored as ' + ${DRAFT}.name + ', which stays: its ' + lower(${RECORDS_WORD}) + ' are found by it' : (${DRAFT}.name ? 'Stored as ' + ${DRAFT}.name : 'Stored under a name made from this')`,
                    },
                  ],
                  { variant: 'footnote', color: 'text-faint' },
                ),
                {
                  type: '$if',
                  props: {
                    condition: { $: `!${EDITING}` },
                    then: {
                      type: 'we-button',
                      props: {
                        variant: 'ghost',
                        size: 'xs',
                        square: true,
                        label: 'Change the stored name',
                        onClick: { $setLocal: 'rtNameEdit', value: { $: '!local.rtNameEdit' } },
                      },
                      children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }],
                    },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: `local.rtNameEdit && !${EDITING}` },
                    then: {
                      type: 'we-input',
                      props: {
                        size: 'sm',
                        width: '220px',
                        value: { $: `${DRAFT}.name` },
                        onInput: { $invoke: `${RT}.setDraftField`, args: ['name', { $: 'arg.detail' }] },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    },
  ],
};

const SUGGEST_DISABLED = `!${RT}.aiAvailable || ${RT}.generating || ${RT}.generateIntent == 'none'`;

/** Describe it, and have the fields suggested. */
const describeCard: SchemaNode = {
  type: 'Column',
  // A card like the ways in under it: the sparkle and Suggest fields say it is the assistant's, with no
  // wash, border or glow of the accent round it to shout over the rest of the sheet.
  props: {
    /* pinned: no family: the mock's describe card */ gap: '250',
    py: '350',
    /* pinned: no family: the mock's describe card */ px: '400',
    r: 'surface',
    border: '1px solid border',
    bg: 'surface',
  },
  children: [
    {
      type: 'Row',
      props: { /* pinned: no family: the mock's describe card */ gap: '200', ay: 'center', wrap: true },
      children: [
        { type: 'we-icon', props: { name: 'sparkle', color: 'accent-text' } },
        text(['Describe it'], { variant: 'title' }),
        text(['and the fields are suggested — you can change all of them'], {
          fontSize: '100',
          color: 'text-faint',
        }),
      ],
    },
    {
      type: 'we-textarea',
      props: {
        rows: 3,
        autoGrow: true,
        placeholder:
          'Places we could hold the day: how many people fit, whether it is step-free, what it costs, who we spoke to there.',
        value: { $: `${DRAFT}.description` },
        onInput: { $invoke: `${RT}.setDraftField`, args: ['description', { $: 'arg.detail' }] },
      },
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        text(
          [
            {
              $: `${RT}.aiAvailable ? 'Uses this space’s AI · nothing is saved until you press Create' : 'Set up a language model in Settings → AI to have fields suggested.'`,
            },
          ],
          { fontSize: '100', color: 'text-faint', flex: '1' },
        ),
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            loading: { $: `${RT}.generating` },
            disabled: { $: SUGGEST_DISABLED },
            onClick: { $invoke: `${RT}.startDraft`, args: ['describe'] },
          },
          children: [{ type: 'we-icon', props: { name: 'sparkle' } }, text(['Suggest fields'])],
        },
      ],
    },
  ],
};

/** A section's small heading. */
const overline = (words: string): SchemaNode => text([words], { variant: 'overline', color: 'text-muted' });

/*
  Start from a kind this space already has: its fields, copied as fresh ones.

  Only the space's own for now. A library of kinds from other spaces and templates is the mock's
  "Fits this space / All" — there is no catalogue of record types to list from yet.
*/
const fromHere: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${RT}.spaceDefined)` },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        overline('Or start from one already here'),
        {
          type: 'Grid',
          props: { columns: 2, /* pinned: no family: the mock's library grid */ gap: '200' },
          children: [
            {
              type: '$each',
              props: { items: { $: `${RT}.spaceDefined` }, as: 'shape' },
              children: [
                pressCard('false', { $invoke: `${RT}.startDraftFrom`, args: [{ $: 'shape.id' }] }, [
                  {
                    type: 'Row',
                    props: {
                      /* pinned: no family: the mock's library card */ gap: '250',
                      ay: 'center',
                      py: '250',
                      /* pinned: no family: the mock's library card */ px: '300',
                    },
                    children: [
                      kindMark({ $: "shape.icon ? shape.icon : 'cube'" }, 'var(--we-size-700)', '375'),
                      {
                        type: 'Column',
                        props: { gap: '0', minWidth: '0', flex: '1' },
                        children: [
                          text([{ $: 'shape.name' }], { variant: 'title', fontSize: '150', truncate: true }),
                          text([{ $: 'shape.description' }], {
                            fontSize: '100',
                            color: 'text-faint',
                            truncate: true,
                          }),
                        ],
                      },
                    ],
                  },
                ]),
              ],
            },
          ],
        },
      ],
    },
  },
};

/** The start: name it, then one of three ways in. */
const startBody: SchemaNode = {
  type: 'Column',
  props: { /* pinned: no family: the mock's sheet measure */ gap: '350' },
  children: [
    nameHead,
    describeCard,
    fromHere,
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [overline('Or build it field by field'), kindGrid('startDraft')],
    },
  ],
};

// ── A field ──

const IS_OPEN = `member.rowId in ${RT}.expandedMembers`;
const IS_NAME = `member.rowId == ${RT}.draftNameMember`;
const IS_KEY = `member.rowId == ${DRAFT}.identityMember`;

/** A small mark on a closed row. */
const tag = (condition: string, icon: string | null, words: string, tone: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: condition },
    then: {
      type: 'we-badge',
      props: { size: 'xs', tone },
      children: icon ? [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, words] : [words],
    },
  },
});

/** Opens and closes a field. */
const caret: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'sm',
    square: true,
    label: { $: `${IS_OPEN} ? 'Close this field' : 'Open this field'` },
    onClick: { $invoke: `${RT}.toggleMemberExpanded`, args: [{ $: 'member.rowId' }] },
  },
  children: [{ type: 'we-icon', props: { name: { $: `${IS_OPEN} ? 'caret-down' : 'caret-right'` } } }],
};

/** What a closed row says: its name and its kind, and for a link what it links to. */
const fieldSummary: SchemaNode = {
  type: 'Row',
  props: { gap: 'tight', ay: 'center', flex: '1', minWidth: '0' },
  children: [
    text([{ $: "member.name ? member.name : 'A field with no name'" }], {
      variant: 'title',
      fontSize: '150',
      color: { $: "member.name ? 'text' : 'text-faint'" },
      truncate: true,
    }),
    text(
      [
        {
          $: `'· ' + ${ofKind(kindOf('member'), 2)} + (${kindOf('member')} == 'record' && member.target ? ', ' + member.target + (member.many ? ', several' : '') : '')`,
        },
      ],
      { fontSize: '150', color: 'text-faint', truncate: true },
    ),
  ],
};

/** An open row's name and what it holds. */
const fieldControls: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
  children: [
    memberNameInput,
    {
      type: '$if',
      props: {
        condition: { $: "member.kind == 'relationship'" },
        // A place, an image or a file says what it links to by being one; only a link to another
        // record asks which.
        then: {
          type: '$if',
          props: {
            condition: { $: `${kindOf('member')} == 'record'` },
            then: {
              type: 'we-select',
              props: {
                size: 'sm',
                width: '11rem',
                searchable: true,
                placeholder: 'Links to…',
                options: { $: `${RT}.relationshipTargets` },
                value: { $: 'member.target' },
                onChange: {
                  $invoke: `${RT}.setMemberField`,
                  args: [{ $: 'member.rowId' }, 'target', { $: 'arg.detail' }],
                },
              },
            },
          },
        },
        else: {
          type: 'we-select',
          props: {
            size: 'sm',
            width: '140px',
            options: PROPERTY_TYPE_OPTIONS,
            value: { $: 'member.type' },
            onChange: { $invoke: `${RT}.setMemberField`, args: [{ $: 'member.rowId' }, 'type', { $: 'arg.detail' }] },
          },
        },
      },
    },
  ],
};

/** A Choice's options, as written: read through the store, which publishes them as they change. */
const OPTIONS = `find(${RT}.memberOptions, { rowId: member.rowId }).options.filter(o, o.value != '__none__')`;
const OPTION_VALUES = `${OPTIONS}.map(o, o.value)`;

/** Writes the options and publishes them, so the chips and the default picker follow. */
const setOptions = (to: string) => [
  { $invoke: `${RT}.setMemberField`, args: [{ $: 'member.rowId' }, 'options', { $: to }] },
  { $invoke: `${RT}.commitDraft` },
];

/** A Choice's options as chips, with a field that adds one. */
const choiceOptions: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "member.kind == 'property' && member.type == 'select'" },
    then: {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        text(['Options · a new one starts at the first'], { variant: 'label' }),
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: OPTIONS }, as: 'opt' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    r: 'pill',
                    label: { $: "'Remove ' + opt.label" },
                    onClick: setOptions(`join(${OPTION_VALUES}.filter(v, v != opt.value), ', ')`),
                  },
                  children: [text([{ $: 'opt.label' }]), { type: 'we-icon', props: { name: 'x', size: 'xs' } }],
                },
              ],
            },
            {
              type: 'we-input',
              props: {
                size: 'sm',
                width: '160px',
                placeholder: 'Add an option',
                value: { $: 'local.rtOption' },
                onInput: { $setLocal: 'rtOption', value: { $: 'event.detail' } },
                onKeyDown: {
                  $if: {
                    condition: { $: "arg.detail.key == 'Enter' && trim(local.rtOption)" },
                    then: [
                      ...setOptions(
                        `join(${OPTION_VALUES}, ', ') + (count(${OPTIONS}) ? ', ' : '') + trim(local.rtOption)`,
                      ),
                      { $setLocal: 'rtOption', value: '' },
                    ],
                  },
                },
              },
            },
          ],
        },
      ],
    },
  },
};

/** A switch with its words beside it. */
const toggle = (words: string, checked: string, field: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'tight', ay: 'center' },
  children: [
    {
      type: 'we-switch',
      props: {
        size: 'sm',
        label: words,
        checked: { $: checked },
        onChange: { $invoke: `${RT}.setMemberField`, args: [{ $: 'member.rowId' }, field, { $: 'arg.detail' }] },
      },
    },
    text([words], { variant: 'label' }),
  ],
});

/** One of a field's roles, pressed on and off: what it is called by, and what tells two apart. */
const roleButton = (on: string, icon: string, words: string, action: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: { $: `(${on}) ? 'soft' : 'ghost'` },
    onClick: { $invoke: `${RT}.${action}`, args: [{ $: `(${on}) ? 'none' : member.rowId` }] },
  },
  children: [{ type: 'we-icon', props: { name: icon } }, text([words])],
});

/** An open field's settings. */
const fieldDetail: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', pt: 'item', pl: 'surface' },
  children: [
    choiceOptions,
    {
      type: 'Row',
      props: { gap: 'group', ay: 'center', wrap: true },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: "member.kind == 'relationship'" },
            then: toggle('More than one', 'member.many', 'many'),
            else: {
              type: 'Row',
              props: { gap: 'related', ay: 'center', wrap: true },
              children: [
                toggle('Required', 'member.required', 'required'),
                roleButton(IS_NAME, 'star', 'Its name', 'setNameMember'),
                roleButton(IS_KEY, 'key', 'Tells two apart', 'setIdentityMember'),
              ],
            },
          },
        },
        { type: 'div', props: { style: { flex: '1' } } },
        removeMemberButton,
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "member.kind == 'property'" },
        then: {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'center', wrap: true },
              children: [text(['A new one starts with'], { variant: 'label' }), defaultValueControl],
            },
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'center' },
              children: [
                { type: 'we-icon', props: { name: 'sparkle', color: 'accent-text' } },
                text(['For the AI'], { variant: 'label', whiteSpace: 'nowrap' }),
                {
                  type: 'we-input',
                  props: {
                    size: 'sm',
                    flex: '1',
                    placeholder: 'What goes here: allowed values, formats, what to leave out',
                    value: { $: 'member.hint' },
                    onInput: {
                      $invoke: `${RT}.setMemberField`,
                      args: [{ $: 'member.rowId' }, 'hint', { $: 'arg.detail' }],
                    },
                    onBlur: { $invoke: `${RT}.commitDraft` },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

/*
  One field: a line that says what it is, and its settings beneath when open.

  `data-we-id` goes on a native div, for `we-sortable` — a web component would never carry the
  attribute, and the validator has no prop list for a native element.
*/
const fieldRow: SchemaNode = {
  type: 'div',
  props: { 'data-we-id': { $: 'member.rowId' }, style: { width: '100%' } },
  children: [
    {
      // A line of the fields' list: ruled from the one above, raised while open.
      type: 'Column',
      props: {
        py: '150',
        px: '250',
        bg: { $: `${IS_OPEN} ? 'surface-raised' : 'transparent'` },
        borderTop: { $: `member.rowId == first(${DRAFT}.members).rowId ? 'none' : '1px solid border'` },
      },
      children: [
        {
          type: 'Row',
          props: { /* pinned: no family: the mock's field line */ gap: '250', ay: 'center' },
          children: [
            dragHandle,
            kindBadge({ $: ofKind(kindOf('member'), 1) }, { $: HUE_OF_MEMBER }, 'var(--we-size-700)'),
            { type: '$if', props: { condition: { $: IS_OPEN }, then: fieldControls, else: fieldSummary } },
            {
              type: '$if',
              props: {
                condition: { $: `!(${IS_OPEN})` },
                then: {
                  type: 'Row',
                  props: { gap: 'tight', ay: 'center', flexShrink: '0' },
                  children: [
                    tag(IS_NAME, 'star', 'Its name', 'accent'),
                    tag(IS_KEY, 'key', 'Tells two apart', 'neutral'),
                    tag('member.required', null, 'Required', 'neutral'),
                  ],
                },
              },
            },
            caret,
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: IS_OPEN },
            enterTransition: [
              { type: 'reveal', duration: 200 },
              { type: 'fade', duration: 150 },
            ],
            then: fieldDetail,
          },
        },
      ],
    },
  ],
};

/** The fields' heading, with a second go at suggesting them. */
const fieldsHeading: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center' },
  children: [
    text(['Fields'], { variant: 'overline', color: 'text-muted', flex: '1' }),
    {
      type: '$if',
      props: {
        condition: { $: `!${EDITING} && ${RT}.aiAvailable` },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            loading: { $: `${RT}.generating` },
            disabled: { $: SUGGEST_DISABLED },
            onClick: { $invoke: `${RT}.requestGenerateFields` },
          },
          children: [
            { type: 'we-icon', props: { name: 'sparkle' } },
            text([{ $: `${RT}.generateIntent in ['regenerate', 'replace'] ? 'Suggest again' : 'Suggest fields'` }]),
          ],
        },
      },
    },
  ],
};

const fieldList: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    fieldsHeading,
    {
      type: '$if',
      props: {
        condition: { $: `!count(${DRAFT}.members)` },
        then: {
          type: 'Column',
          props: { ax: 'center', py: '400', px: 'gutter', r: 'surface', border: '1px dashed border-strong' },
          children: [
            text([{ $: `${RT}.generating ? 'Suggesting fields…' : 'No fields yet. Add one below.'` }], {
              color: 'text-faint',
            }),
          ],
        },
      },
    },
    {
      // One list, its fields ruled apart, rather than a card each: the fields are one record's parts.
      type: '$if',
      props: {
        condition: { $: `count(${DRAFT}.members)` },
        then: {
          type: 'Column',
          props: { r: '550', border: '1px solid border', bg: 'surface', overflow: 'hidden' },
          children: [
            {
              type: 'we-sortable',
              props: {
                direction: 'vertical',
                gap: '0',
                width: '100%',
                // Order is data: the declaration order stored, and the order of the record's form.
                onReorder: { $invoke: `${RT}.reorderMembers`, args: [{ $: 'arg.detail' }] },
              },
              children: [
                { type: '$each', props: { items: { $: `${DRAFT}.members` }, as: 'member' }, children: [fieldRow] },
              ],
            },
          ],
        },
      },
    },
    {
      type: 'Row',
      props: { gap: '150', ay: 'center', wrap: true },
      children: [
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', color: 'text-muted' },
          children: [{ type: 'we-icon', props: { name: 'plus', size: '350' } }, text(['Add'], { fontSize: '100' })],
        },
        ...kindChips('addField'),
      ],
    },
  ],
};

// ── How it looks ──

/** One preview tab. */
const tab = (key: string, words: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: { $: `local.rtPreview == '${key}' ? 'soft' : 'ghost'` },
    onClick: { $setLocal: 'rtPreview', value: key },
  },
  children: [words],
});

const previewMark = (size: string) => kindMark({ $: `${DRAFT}.icon ? ${DRAFT}.icon : 'cube'` }, size);
const previewTitle = (variant: string) =>
  text([{ $: `${NAME_FIELD} ? ${NAME_FIELD}.name : 'Its name'` }], { variant, truncate: true });
const previewNote = (words: string) => text([words], { variant: 'footnote', color: 'text-faint' });
const previewCard = (children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight', p: '300', r: 'surface', border: '1px solid border', bg: 'surface', ...props },
  children,
});

/** On boards and the canvas. */
const cardPreview: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    previewCard([
      {
        type: 'Row',
        props: { gap: 'tight', ay: 'center' },
        children: [
          previewMark('1.25rem'),
          text([{ $: NAME_WORDS }], { variant: 'overline', color: 'text-muted', flex: '1', truncate: true }),
          {
            type: '$if',
            props: {
              condition: { $: `${FIRST_CHOICE} && ${FIRST_CHOICE}.options` },
              then: {
                type: 'we-badge',
                props: { size: 'xs', tone: 'accent' },
                children: [{ $: `trim(first(split(${FIRST_CHOICE}.options, ',')))` }],
              },
            },
          },
        ],
      },
      previewTitle('heading-sm'),
      {
        type: 'Row',
        props: { gap: 'related', wrap: true },
        children: [
          {
            type: '$each',
            props: { items: { $: `${OTHER_FIELDS}.filter(m, m.type != 'select')` }, as: 'm' },
            children: [
              {
                type: 'Row',
                props: { gap: 'tight', ay: 'center' },
                children: [
                  { type: 'we-icon', props: { name: { $: ofKind(kindOf('m'), 1) }, size: 'xs', color: 'text-faint' } },
                  text([{ $: 'm.name' }], { variant: 'footnote', color: 'text-muted' }),
                ],
              },
            ],
          },
        ],
      },
    ]),
    previewNote('On boards and the canvas.'),
  ],
};

/** In lists, search and links. */
const rowPreview: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    previewCard(
      [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            previewMark('1.25rem'),
            previewTitle('body'),
            text([{ $: `join(${OTHER_FIELDS}.map(m, m.name), ' · ')` }], {
              variant: 'footnote',
              color: 'text-faint',
              flex: '1',
              truncate: true,
            }),
          ],
        },
      ],
      { p: '200' },
    ),
    previewNote('In lists, search and links: its name, then a few of its fields.'),
  ],
};

/** Its own page, and the inspector. */
const pagePreview: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    previewCard([
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center' },
        children: [
          previewMark('2rem'),
          {
            type: 'Column',
            props: { gap: '0', minWidth: '0' },
            children: [
              text([{ $: NAME_WORDS }], { variant: 'overline', color: 'text-muted' }),
              previewTitle('heading-sm'),
            ],
          },
        ],
      },
      {
        type: 'Grid',
        props: { template: '7rem 1fr', gap: 'tight', pt: 'item' },
        children: [
          {
            type: '$each',
            props: { items: { $: OTHER_FIELDS }, as: 'm' },
            children: [
              text([{ $: 'm.name' }], { variant: 'footnote', color: 'text-muted', truncate: true }),
              text([{ $: ofKind(kindOf('m'), 2) }], { variant: 'footnote', color: 'text-faint' }),
            ],
          },
        ],
      },
    ]),
    previewNote('Its own page and the inspector: every field in order.'),
  ],
};

/** Whether the AI picks these out of what people say, and how it tells two apart. */
const conversationsCard: SchemaNode = previewCard([
  {
    type: 'Row',
    props: { gap: 'tight', ay: 'center' },
    children: [
      { type: 'we-icon', props: { name: 'sparkle', color: 'accent-text' } },
      text(['In conversations'], { fontWeight: 'medium', flex: '1' }),
      {
        type: 'we-switch',
        props: {
          size: 'sm',
          checked: { $: `${DRAFT}.extractable` },
          // Bare `event.detail`: an operator around it would resolve before the event exists.
          onChange: { $invoke: `${RT}.setInterpretable`, args: [{ $: 'event.detail' }] },
        },
      },
    ],
  },
  text(
    [
      {
        $: `${DRAFT}.extractable ? 'The AI picks one out when someone talks about a ' + ${NAME_WORDS} + ', and saving adds it to what calls here look for.' : 'Off: people add these by hand.'`,
      },
    ],
    { variant: 'footnote', color: 'text-muted' },
  ),
  {
    type: '$if',
    props: {
      condition: { $: `${DRAFT}.extractable` },
      then: {
        type: 'Column',
        props: { gap: 'tight' },
        children: [
          text(
            [
              {
                $: `${DRAFT}.identityMember ? 'Two mentions are the same one when their ' + find(${DRAFT}.members, { rowId: ${DRAFT}.identityMember }).name + ' matches.' : 'No field tells two apart, so every pass adds fresh copies. Open a field and press Tells two apart.'`,
              },
            ],
            { variant: 'footnote', color: { $: `${DRAFT}.identityMember ? 'text-muted' : 'warning-text'` } },
          ),
          {
            type: 'we-textarea',
            props: {
              rows: 2,
              size: 'sm',
              autoGrow: true,
              placeholder: 'For the AI: only when someone is recommending one, not merely mentioning it.',
              value: { $: `${DRAFT}.classHint` },
              onInput: { $invoke: `${RT}.setDraftField`, args: ['classHint', { $: 'arg.detail' }] },
            },
          },
        ],
      },
    },
  },
]);

const preview: SchemaNode = {
  type: 'Column',
  // A well the record is drawn in, apart from the form: sunken, as the canvas it will sit on is.
  props: {
    /* pinned: no family: the mock's preview well */ gap: '300',
    flex: '0 1 20.625rem',
    minWidth: '15rem',
    /* pinned: no family: the mock's preview well */ p: '350',
    r: 'surface',
    bg: 'surface-sunken',
    border: '1px solid border',
  },
  children: [
    {
      type: 'Row',
      props: { gap: 'tight', ay: 'center' },
      children: [
        text(['How it looks'], { variant: 'overline', color: 'text-muted', flex: '1' }),
        tab('card', 'Card'),
        tab('row', 'Row'),
        tab('page', 'Page'),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "local.rtPreview == 'row'" },
        then: rowPreview,
        else: {
          type: '$if',
          props: { condition: { $: "local.rtPreview == 'page'" }, then: pagePreview, else: cardPreview },
        },
      },
    },
    conversationsCard,
  ],
};

const errors: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${RT}.draftErrors)` },
    then: {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: '$each',
          props: { items: { $: `${RT}.draftErrors` }, as: 'error' },
          children: [{ type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'error' }] }],
        },
      ],
    },
  },
};

/** The fields, with the record drawn beside them. */
const fillBody: SchemaNode = {
  type: 'Row',
  props: { /* pinned: no family: the mock's sheet measure */ gap: '450', ay: 'stretch', wrap: true },
  children: [
    {
      type: 'Column',
      props: { /* pinned: no family: the mock's sheet measure */ gap: '300', flex: '1 1 26rem', minWidth: '0' },
      children: [
        nameHead,
        {
          type: 'we-input',
          props: {
            placeholder: 'What one of these is, in a line',
            value: { $: `${DRAFT}.description` },
            onInput: { $invoke: `${RT}.setDraftField`, args: ['description', { $: 'arg.detail' }] },
          },
        },
        fieldList,
        errors,
      ],
    },
    preview,
  ],
};

const START = `${RT}.draftStage == 'start'`;

const footer: SchemaNode = {
  type: 'Row',
  slot: 'footer',
  // Ruled off from the form, as a sheet's footer that says something is.
  props: { gap: 'related', ay: 'center', width: '100%', pt: '350', borderTop: '1px solid border' },
  children: [
    text([{ $: `${START} ? '' : 'Fields can be added later.'` }], {
      variant: 'footnote',
      color: 'text-faint',
      flex: '1',
    }),
    {
      type: 'we-button',
      props: { variant: 'ghost', onClick: { $invoke: `${RT}.requestCloseWizard` } },
      children: ['Cancel'],
    },
    {
      type: '$if',
      props: {
        condition: { $: START },
        then: {
          type: 'we-button',
          props: { variant: 'outline', onClick: { $invoke: `${RT}.startDraft`, args: ['blank'] } },
          children: ['Start blank'],
        },
        else: {
          type: 'we-button',
          props: {
            variant: 'solid',
            loading: { $: `${RT}.savingDraft` },
            disabled: { $: `${RT}.savingDraft` },
            onClick: { $invoke: `${RT}.saveShapeDraft` },
          },
          children: [{ $: `${EDITING} ? 'Save changes' : 'Create ' + ${NAME_WORDS}` }],
        },
      },
    },
  ],
};

/**
 * The wizard: make a kind of record, or change one. Mounted while `shapeStore.draft` is non-null.
 *
 * A new kind opens on its start — name it in plain words, then describe it, start from one already
 * here, or pick its first field — and moves on to the field list, with the record drawn beside it as
 * a card, a row and a page. A stored kind opens on the field list.
 *
 * Form state lives in `shapeStore` rather than locals: the rows are structured, interdependent and
 * validated as a whole, and the AI's suggestions fill the same draft, so both share one review path.
 * The locals here are only what the reader is looking at.
 */
export const recordTypeWizard: SchemaNode = {
  type: 'we-modal',
  // Backdrop and close button both go through the guard: that click was how half-written kinds were lost.
  props: {
    size: 'lg',
    // Narrow while it asks how to start; wide once the record is drawn beside its fields.
    maxWidth: { $: `${START} ? 'min(760px, calc(100dvw - 2rem))' : 'min(1120px, calc(100dvw - 2rem))'` },
    close: { $invoke: `${RT}.requestCloseWizard` },
  },
  $localState: {
    rtPreview: { type: 'string', initial: 'card' },
    rtNameEdit: { type: 'boolean', initial: false },
    rtOption: { type: 'string', initial: '' },
  },
  children: [
    {
      // As tall as the close button at its end, with the words at its foot, as a form's sheet has it.
      type: 'Row',
      slot: 'header',
      props: { ay: 'end', minWidth: '0', minHeight: 'var(--we-size-850)' },
      children: [
        {
          type: 'Row',
          props: {
            /* pinned: no family: the title and where it acts, a word apart */ gap: '250',
            ay: 'baseline',
            wrap: true,
          },
          children: [
            text([{ $: `(${EDITING} ? 'Edit ' : 'New ') + ${RECORD_TYPE_WORD}` }], {
              variant: 'heading',
              fontSize: '500',
            }),
            text([{ $: "'in ' + spaceSettings.currentSpace.name + ' · This space'" }], {
              fontSize: '150',
              color: 'text-muted',
            }),
          ],
        },
      ],
    },
    { type: '$if', props: { condition: { $: START }, then: startBody, else: fillBody } },
    footer,
  ],
};
