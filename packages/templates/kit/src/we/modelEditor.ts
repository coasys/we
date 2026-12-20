import { confirmModal, discardGuard } from '@we/schema-kit';
import type { SchemaNode } from '@we/schema-shared';

/**
 * Editing a space's models: the wizard that creates and edits one, the editor of its interpretation
 * hints, and the two questions the wizard asks before throwing work away. The host mounts
 * `modelEditorModals` once, as chrome; the settings' Models section and a template's own page open
 * them through `shell.openRecordTypeEditor` and `shell.openRecordTypeHints`.
 *
 * All form state lives in `shapeStore` rather than `$localState`: the wizard's rows are
 * structured, interdependent and validated as a whole (the `modelAdminStore.aiForm` precedent), and
 * the LLM flow fills the same draft — both frontends share one review path.
 */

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
  { label: 'Link', value: 'link' },
  { label: 'Number', value: 'number' },
  { label: 'Boolean', value: 'boolean' },
  { label: 'Date', value: 'date' },
  { label: 'Select', value: 'select' },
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

/**
 * A row's own buttons, held in its top-right corner — the drag handle's counterpart.
 *
 * A sibling of the content column rather than the last item inside it, for the reason the handle is
 * one: the controls wrap, and anything sharing a line with them wraps too. These buttons act on the
 * row as a whole, so a narrow modal that folded them underneath the fields made them read as
 * belonging to whichever field they had landed beside.
 *
 * Given the height of one control, like the handle, so both corners sit level with the first line
 * rather than drifting as the card grows.
 */
const rowActions = (buttons: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: 'tight', ay: 'center', height: 'var(--we-component-height-sm)' },
  children: buttons,
});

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
    placeholder: { $: "member.kind == 'relationship' ? 'Relationship name…' : 'Property name…'" },
    width: '160px',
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

/** Opens and closes a property's detail panel. Caret direction is the only state it shows. */
const expandToggle: SchemaNode = {
  type: 'we-tooltip',
  props: { content: 'Show hint, default and options' },
  children: [
    {
      type: 'we-button',
      props: {
        label: 'Show hint, default and options',
        variant: 'ghost',
        size: 'sm',
        square: true,
        onClick: { $invoke: 'weApp.recordTypes.toggleMemberExpanded', args: [{ $: 'member.rowId' }] },
      },
      children: [
        {
          type: 'we-icon',
          props: {
            name: { $: "member.rowId in weApp.recordTypes.expandedMembers ? 'caret-up' : 'caret-down'" },
          },
        },
      ],
    },
  ],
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

/**
 * What a property carries beyond its structure, behind a caret.
 *
 * Split out because the six inputs were never equally important: a name, a type and whether it is
 * required are structural and always relevant, while a hint, a default and a value list are
 * secondary and usually empty. Left on one line they competed for the same space, which is what
 * made a six-field model unreadable. Labelled here, where there is room for labels.
 */
const propertyDetail: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'member.rowId in weApp.recordTypes.expandedMembers' },
    enterTransition: [
      { type: 'reveal', duration: 200 },
      { type: 'fade', duration: 150 },
    ],
    then: {
      type: 'Column',
      props: { gap: 'peers', /* pinned: space below the heading above */ pt: '200' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: "member.type == 'select'" },
            then: {
              type: 'we-form-field',
              props: { label: 'Allowed values', description: 'Comma-separated. The only values this field accepts.' },
              children: [
                {
                  type: 'we-input',
                  props: {
                    size: 'sm',
                    placeholder: 'fiction, non-fiction, poetry',
                    value: { $: 'member.options' },
                    onInput: {
                      $invoke: 'weApp.recordTypes.setMemberField',
                      args: [{ $: 'member.rowId' }, 'options', { $: 'arg.detail' }],
                    },
                    // The default picker below is built from these, so the edit is published when
                    // it is finished rather than on every keystroke.
                    onBlur: { $invoke: 'weApp.recordTypes.commitDraft' },
                  },
                },
              ],
            },
          },
        },
        // Default before hint: the panel then reads as allowed values → the value picked from them
        // → the prose about the field, shortest to longest, structure before guidance.
        {
          type: 'we-form-field',
          props: { label: 'Default value', description: 'What a new entry starts with.' },
          children: [defaultValueControl],
        },
        {
          type: 'we-form-field',
          props: {
            label: 'AI hint',
            description: 'What goes in this field: allowed values, formats, what to leave out.',
          },
          children: [
            {
              type: 'we-textarea',
              props: {
                rows: 2,
                size: 'sm',
                placeholder: 'The title as spoken, without a subtitle.',
                value: { $: 'member.hint' },
                onInput: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'hint', { $: 'arg.detail' }],
                },
                onBlur: { $invoke: 'weApp.recordTypes.commitDraft' },
              },
            },
          ],
        },
      ],
    },
  },
};

/**
 * One property row — a scalar field of the model being defined.
 *
 * Three columns, and the outer one never wraps: the handle, everything the row declares, and the
 * buttons that act on the row as a whole. The buttons sat inside the content column once, held
 * right by `ax: 'between'` — which pins them only while the fields beside them fit, and folded them
 * underneath at any width where they did not.
 */
const propertyRow: SchemaNode = {
  type: 'Row',
  // neutral-0, not neutral-50: neutral-50 is what `we-input` fills itself with, so a card painted
  // in it made every field disappear into its own container. Surfaces take the surface step and
  // controls keep their recessed one — see the note on `relationshipRow` for the tinted case.
  props: { gap: 'related', p: '300', bg: 'surface-sunken', r: '300', border: '1px solid border', ay: 'start' },
  children: [
    dragHandle,
    {
      type: 'Column',
      /*
        No `gap` — the two children below the header animate their own height, and a flex gap cannot.

        Gap is a step function of how many children are mounted: expanding mounts the detail panel,
        adding 8px in the frame before either reveal has moved, and unmounting the hint preview takes
        8px back in a single frame 200ms later. A smooth animation bracketed by two instant 8px steps
        is the jolt. Each child carries that spacing as its own top padding instead, which sits
        inside the revealed box and so animates with it.
      */
      props: { flex: '1', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', wrap: true },
          children: [
            memberNameInput,
            {
              type: 'we-select',
              props: {
                size: 'sm',
                width: '130px',
                options: PROPERTY_TYPE_OPTIONS,
                value: { $: 'member.type' },
                onChange: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'type', { $: 'arg.detail' }],
                },
              },
            },
            /*
                  A checkbox, not a switch.

                  A switch says "this takes effect now", which is a setting; required-ness is a
                  property of a record being filled in, which is a form control. It is also narrower
                  and — unlike a switch labelled Optional on one side and Required on the other — a
                  fixed width, so toggling it cannot shift where this wrapping row breaks. The
                  unchecked state needs no word of its own: an unticked "Required" says it.
                */
            {
              type: 'we-checkbox',
              props: {
                size: 'sm',
                checked: { $: 'member.required' },
                onChange: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'required', { $: 'arg.detail' }],
                },
              },
              children: [{ type: 'we-text', props: { variant: 'label' }, children: ['Required'] }],
            },
            /*
              Which field heads a card, said on the field itself. The naming picker can leave it to be
              worked out, and the rule that works it out (a field called name or title, else the
              first text field) is invisible from the list, so a field was treated specially with
              nothing on screen saying which.
            */
            {
              type: '$if',
              props: {
                condition: { $: 'member.rowId == weApp.recordTypes.draftNameMember' },
                then: {
                  type: 'we-badge',
                  props: { size: 'xs', tone: 'accent' },
                  children: ['Names the record'],
                },
              },
            },
          ],
        },
        /*
          The hint, readable without opening the row.

          A generated model's hints are the part most worth checking before it is adopted, which is
          why generation used to expand every row it produced — eight tall cards between the author
          and the Save button, to show one line each. Shown here, the same reading is available in
          the list itself, and expanding goes back to meaning "I want to edit this".

          Hidden while the row is open, because the editor below is then showing the same text.

          **The expansion check comes first, and must.** `$and` short-circuits, and only the
          expansion is reactive — `$member.hint` is a plain read off a row that mutates in place.
          Written the other way round, a row that mounts *without* a hint (every hand-added one)
          fails on the first operand, never reaches the store read, and so ends up a condition with
          no reactive dependency at all: it never re-evaluates, and the line can never appear however
          much is typed. Leading with the store read makes every toggle re-run this, which re-reads
          the hint as it now stands.

          Both transitions match `propertyDetail`'s: the two heights change in opposite directions on
          the same click, so without them the line vanishes in one frame while the panel eases open
          — the row jerks down, then grows. Moving together, it just grows.
        */
        {
          type: '$if',
          props: {
            condition: { $: '!(member.rowId in weApp.recordTypes.expandedMembers) && member.hint' },
            enterTransition: [
              { type: 'reveal', duration: 200 },
              { type: 'fade', duration: 150 },
            ],
            exitTransition: [
              { type: 'reveal', duration: 200 },
              { type: 'fade', duration: 150 },
            ],
            then: {
              type: 'we-text',
              props: {
                variant: 'footnote',
                color: 'text-faint',
                // Its own spacing, since the Column has no gap to give it — see the note there.
                /* pinned: its own spacing, see comment above */ pt: '200',
                truncate: true,
                /*
                  `truncate` says the intent; this pins it.

                  Something in the running app relaxes the truncation on hover — a long hint reflowed
                  to two lines under the pointer, so a cursor travelling down the list grew and shrank
                  each row it crossed. It survived a search of every `:hover` rule in the design
                  system, the interop stylesheet (which needs `hoverProps` to apply at all, and none
                  are set here), `we-sortable` and the themes, so the rule was never found by reading.

                  `styles` lands inline on [part='base'], which no stylesheet :hover rule can outrank
                  without `!important`. That makes the fix independent of a cause I could not name —
                  the honest trade for chasing it further through a surface this large.
                */
                styles: { 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' },
              },
              children: [{ $: 'member.hint' }],
            },
          },
        },
        propertyDetail,
      ],
    },
    rowActions([expandToggle, removeMemberButton]),
  ],
};

/**
 * One relationship row — an edge to another model.
 *
 * Deliberately shorter than a property row rather than a property row with half its inputs hidden:
 * a relation carries a target and a cardinality and nothing else, so there is no type, no default,
 * and no hint to show. That asymmetry is why the two are separate rows at all.
 */
const relationshipRow: SchemaNode = {
  type: 'Row',
  // A tint is fine where a fill is not: accent-50 is a different step from the neutral-50 that
  // `we-input` paints itself, so the fields still read as recessed against it.
  props: { gap: 'related', p: '300', bg: 'accent-soft', r: '300', border: '1px solid accent-soft', ay: 'start' },
  children: [
    dragHandle,
    {
      type: 'Column',
      props: { gap: 'related', flex: '1', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', wrap: true },
          children: [
            memberNameInput,
            { type: 'we-icon', props: { name: 'arrow-right', color: 'text-faint' } },
            {
              type: 'we-select',
              props: {
                size: 'sm',
                width: '260px',
                searchable: true,
                // "Links to", because that is literally what it is here — a dataset is made
                // of links. No persistent label: the arrow icon beside the picker carries the
                // direction once a target is chosen.
                placeholder: 'Links to…',
                options: { $: 'weApp.recordTypes.relationshipTargets' },
                value: { $: 'member.target' },
                onChange: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'target', { $: 'arg.detail' }],
                },
              },
            },
            {
              type: 'we-switch',
              props: {
                size: 'sm',
                labelOff: 'One',
                labelOn: 'Many',
                checked: { $: 'member.many' },
                onChange: {
                  $invoke: 'weApp.recordTypes.setMemberField',
                  args: [{ $: 'member.rowId' }, 'many', { $: 'arg.detail' }],
                },
              },
            },
          ],
        },
      ],
    },
    rowActions([removeMemberButton]),
  ],
};

/**
 * One row of the members list, wrapped for drag-to-reorder.
 *
 * `data-we-id` goes on a native div for the same two reasons the handle does — a web component
 * would never carry the attribute, and the validator has no prop list for a native element.
 */
const memberRow: SchemaNode = {
  type: 'div',
  props: { 'data-we-id': { $: 'member.rowId' }, style: { width: '100%' } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "member.kind == 'relationship'" },
        then: relationshipRow,
        else: propertyRow,
      },
    },
  ],
};

/**
 * Fill in what has not been written yet — the model's fields, and any of its description, hint and
 * icon left blank.
 *
 * Offered on new models only: generation replaces the member list wholesale, which on a stored model
 * would orphan the predicates its data lives under (the additive guard refuses it at save anyway).
 *
 * The label names what the press would do, and the store has already worked that out — 'none' and
 * 'generate' both read "Generate", since a disabled button and an enabled one should describe the
 * same act; the two re-run states read "Regenerate", because there is something there to replace.
 */
const generateButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!weApp.recordTypes.editingId && weApp.recordTypes.aiAvailable' },
    then: {
      type: 'we-tooltip',
      props: { content: 'Fill in the fields from the name and description — and anything above still left blank' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            loading: { $: 'weApp.recordTypes.generating' },
            // 'none' is the only state with nothing to work from. A generation that would discard
            // written rows stays clickable and asks instead — refusing the click outright is what made
            // the first attempt the only attempt.
            disabled: { $: "weApp.recordTypes.generating || weApp.recordTypes.generateIntent == 'none'" },
            onClick: { $invoke: 'weApp.recordTypes.requestGenerateFields' },
          },
          children: [
            { type: 'we-icon', props: { name: 'sparkle' } },
            {
              type: 'we-text',
              children: [
                { $: "weApp.recordTypes.generateIntent in ['regenerate', 'replace'] ? 'Regenerate' : 'Generate'" },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** The wizard: create or edit one model. Mounted while `shapeStore.draft` is non-null. */
const shapeWizardModal: SchemaNode = {
  type: 'we-modal',
  // Backdrop and close button both route through the guard — that click was the way a half-written
  // model got thrown away.
  // `lg` because a member row is a form in itself and the rows wrapped at anything narrower. The
  // hand-written `min(850px, 92vw)` this replaced was the modal reinventing its own gutter, which
  // `size` now carries for every modal — and the 850 included the padding, which is why it looked
  // like a number nobody could have guessed.
  props: { size: 'lg', close: { $invoke: 'weApp.recordTypes.requestCloseWizard' } },
  children: [
    {
      type: 'we-text',
      slot: 'header',
      props: { variant: 'heading-md', textAlign: 'center' },
      children: [{ $: "weApp.recordTypes.editingId ? 'Edit shape' : 'New shape'" }],
    },
    {
      type: 'Column',
      props: { gap: 'group' },
      children: [
        /*
          Identity, and the one-click route out of filling the rest in by hand.

          The generate button lives here rather than over the field list it produces, because what it
          produces is not only fields: it answers the description, the AI hint and the icon too, for
          anything left blank. Beside the name it is reachable the moment there is a name to work
          from — type "BookRecommendation", press it, review what comes back — which is the flow this
          form is actually for. It could not sit here while generation was one-shot, since spending
          the only attempt on a bare name was a trap; it re-runs freely now, so an early press costs
          nothing.

          Icon first, name second: they are one identity pair (the models list below draws a shape
          the same way), and generation fills the icon — so it appears right beside the name that
          produced it, where the press happened.

          `ay: 'end'` because a `we-form-field` stacks its label above its control: centred, a bare
          button aligns to the middle of label-plus-input and floats above the line it belongs to.
        */
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'end', wrap: true },
          children: [
            {
              type: 'we-form-field',
              props: { label: 'Icon' },
              children: [
                {
                  type: 'we-icon-picker',
                  props: {
                    value: { $: 'weApp.recordTypes.draft.icon' },
                    onChange: { $invoke: 'weApp.recordTypes.setDraftField', args: ['icon', { $: 'arg.detail' }] },
                  },
                },
              ],
            },
            {
              type: 'we-form-field',
              props: { label: 'Name', flex: '1' },
              children: [
                {
                  type: 'we-input',
                  props: {
                    // Runs the words together on purpose: it is the spelling the field accepts, and
                    // the placeholder is the first place anyone learns that multi-word names are fine.
                    placeholder: 'BookRecommendation',
                    value: { $: 'weApp.recordTypes.draft.name' },
                    // Renaming changes what queries resolve, so an existing model's name is fixed.
                    disabled: { $: 'weApp.recordTypes.editingId' },
                    onInput: { $invoke: 'weApp.recordTypes.setDraftField', args: ['name', { $: 'arg.detail' }] },
                  },
                },
              ],
            },
            generateButton,
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'Description' },
          children: [
            {
              type: 'we-textarea',
              props: {
                rows: 1,
                placeholder: 'A book someone in the group recommended',
                value: { $: 'weApp.recordTypes.draft.description' },
                onInput: { $invoke: 'weApp.recordTypes.setDraftField', args: ['description', { $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: {
            label: 'AI hint',
            description: 'Helps AI recognise these entries in conversations and create them automatically.',
          },
          children: [
            {
              type: 'we-textarea',
              props: {
                rows: 2,
                // Shows the include-then-exclude shape a workable hint needs, which is easier to
                // copy than to explain (see TaskBlock's rationale in @we/entities).
                placeholder:
                  'Only counts when someone is actually recommending it, not books merely mentioned. Use the title as spoken, and the author if said.',
                value: { $: 'weApp.recordTypes.draft.classHint' },
                onInput: { $invoke: 'weApp.recordTypes.setDraftField', args: ['classHint', { $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Fields'] },
            {
              type: '$if',
              props: {
                condition: { $: '!count(weApp.recordTypes.draft.members)' },
                then: {
                  type: 'Column',
                  props: {
                    ax: 'center',
                    py: '400',
                    /* pinned: empty-state box's inset */ px: '400',
                    r: '300',
                    border: '1px dashed border-strong',
                    gap: 'tight',
                  },
                  children: [
                    {
                      type: 'we-text',
                      props: { color: 'text-faint' },
                      children: ['No properties or relationships yet.'],
                    },
                    /*
                      The one place the greyed-out Generate button can be explained.

                      A disabled control does not reliably raise its own tooltip — browsers drop
                      pointer events on it — so "why can I not press that?" has nowhere else to be
                      answered. Said here, where an empty field list is already being remarked on.
                    */
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'weApp.recordTypes.aiAvailable' },
                        then: {
                          type: 'we-text',
                          props: { variant: 'footnote', color: 'text-faint', textAlign: 'center' },
                          children: ['Add one below, or name the shape above and press Generate.'],
                        },
                        else: {
                          type: 'we-text',
                          props: { variant: 'footnote', color: 'text-faint', textAlign: 'center' },
                          children: [
                            'Configure a language model in Settings \u2192 AI to generate fields from a description.',
                          ],
                        },
                      },
                    },
                  ],
                },
              },
            },
            {
              type: 'we-sortable',
              props: {
                direction: 'vertical',
                gap: 'var(--we-space-200)',
                width: '100%',
                // Order is the declaration order the manifest stores, and will be the field order
                // of the derived creation form — so reordering is data, not decoration.
                onReorder: { $invoke: 'weApp.recordTypes.reorderMembers', args: [{ $: 'arg.detail' }] },
              },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'weApp.recordTypes.draft.members' }, as: 'member' },
                  children: [memberRow],
                },
              ],
            },
            {
              type: 'Row',
              props: { gap: 'related', wrap: true },
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'outline', size: 'sm', onClick: { $invoke: 'weApp.recordTypes.addProperty' } },
                  children: [
                    { type: 'we-icon', props: { name: 'plus' } },
                    { type: 'we-text', children: ['Add property'] },
                  ],
                },
                {
                  type: 'we-button',
                  props: { variant: 'outline', size: 'sm', onClick: { $invoke: 'weApp.recordTypes.addRelationship' } },
                  children: [
                    { type: 'we-icon', props: { name: 'arrow-right' } },
                    { type: 'we-text', children: ['Add relationship'] },
                  ],
                },
              ],
            },
          ],
        },
        /*
          Whether an interpreter may write into this model — the switch that makes the hint above
          mean something.

          Here rather than beside the hint, and immediately before the identifying field, because
          the three read as one decision in the order they are made: what this is, whether AI may
          create them, and how it recognises one it has already created. Off by default: a model
          somebody curates by hand should not have an interpreter minting rows into it, and every
          model an interpretation pass names puts its whole shape into the prompt at the community's
          expense.

          Ticking it does two things, deliberately. It marks the *model* extractable, which travels
          with the definition — so a fork of it lands in another space as something that space may
          switch on. And it adds this model to *this* space's default targets on save, because
          whoever ticked the box is the community saying yes, now; asking the same question again in
          Settings would be two affordances for one intent. A model that arrives already marked —
          copied, forked, synced from a peer — is only ever a candidate, and never starts writing
          into a space unasked.
        */
        {
          type: 'Column',
          props: { gap: 'related', p: '400', bg: 'surface-sunken', r: '300', border: '1px solid border' },
          children: [
            {
              type: 'Row',
              props: { width: '100%', gap: 'group', ay: 'center' },
              children: [
                {
                  type: 'Column',
                  props: { gap: 'tight', flex: '1' },
                  children: [
                    { type: 'we-text', props: { variant: 'label' }, children: ['Let AI create these'] },
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-faint' },
                      children: [
                        'Interpretation passes over this space’s calls may create entries of this shape from what was said, and saving adds it to what calls here look for by default. Leave off for a shape your community fills in by hand.',
                      ],
                    },
                  ],
                },
                {
                  type: 'we-switch',
                  props: {
                    size: 'sm',
                    checked: { $: 'weApp.recordTypes.draft.extractable' },
                    // Bare `event.detail` — an operator around it would resolve at render time,
                    // before the event exists.
                    onChange: { $invoke: 'weApp.recordTypes.setInterpretable', args: [{ $: 'event.detail' }] },
                  },
                },
              ],
            },
            /*
              The warning, and why it is a warning rather than a refusal.

              A model with no identifying field still extracts perfectly well — it simply has no way
              to recognise what it wrote last time, so every pass mints fresh copies of everything it
              finds. That is a real cost and a recoverable one, and the fix is one field below this,
              so saying so beats refusing the save. Gated on the store rather than composed from two
              reads here, because "what makes extraction converge" is knowledge about the model layer
              and not about this form.
            */
            {
              type: '$if',
              props: {
                condition: { $: 'weApp.recordTypes.interpretationNeedsIdentity' },
                then: {
                  type: 'we-alert',
                  props: { tone: 'warning' },
                  children: [
                    'Without an identifying field below, every interpretation pass will create fresh entries rather than recognising ones it already made.',
                  ],
                },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          /*
            Not "Unique field", tempting as it is: nothing enforces uniqueness here, and that name
            promises a save will be refused for a repeat. "Identifying field" names the role the
            field plays without claiming a constraint — and stays a short noun phrase, like every
            other label in this form.
          */
          props: {
            label: 'Identifying field',
            description:
              'When AI interpretation finds one of these, it compares this field to decide whether it has seen it before. Leave as None if nothing about these names one uniquely.',
          },
          children: [
            {
              type: 'we-select',
              props: {
                size: 'sm',
                width: '240px',
                options: { $: 'weApp.recordTypes.identityOptions' },
                value: {
                  $: "weApp.recordTypes.draft.identityMember ? weApp.recordTypes.draft.identityMember : 'none'",
                },
                onChange: { $invoke: 'weApp.recordTypes.setIdentityMember', args: [{ $: 'arg.detail' }] },
              },
            },
          ],
        },
        /*
          Which field names one of these — beside the identifying field, and deliberately not
          merged with it.

          The two look like one question and are not. An identity is a dedup key a machine
          maintains, and may be a composite nobody would recognise; this is the one short string
          every surface shows when it has room for one line — a card's heading, a node's caption on
          a canvas, a drag chip, a breadcrumb. WE's own models declare it, and until this picker
          existed a community's could not: the guess ("a property called `name` or `title`, else
          whichever string is required or first") is right most of the time and silent when it is
          not, which is how a code block came to be titled by its entire body.

          "Work it out" rather than "None", because there is no such thing as a record with no name
          — only one whose name is derived. See `shapeStore.nameOptions`.
        */
        {
          type: 'we-form-field',
          props: {
            label: 'Naming field',
            description:
              'The field that says what one of these is called — shown as the heading on a card, and as the label on a canvas. Work it out uses a field called name or title, or else the first text field; the field it picks is marked in the list above.',
          },
          children: [
            {
              type: 'we-select',
              props: {
                size: 'sm',
                width: '240px',
                options: { $: 'weApp.recordTypes.nameOptions' },
                value: { $: "weApp.recordTypes.draft.nameMember ? weApp.recordTypes.draft.nameMember : 'none'" },
                onChange: { $invoke: 'weApp.recordTypes.setNameMember', args: [{ $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'count(weApp.recordTypes.draftErrors)' },
            then: {
              type: 'Column',
              props: { gap: 'tight' },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'weApp.recordTypes.draftErrors' }, as: 'error' },
                  children: [{ type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'error' }] }],
                },
              ],
            },
          },
        },
      ],
    },
    {
      type: 'Row',
      slot: 'footer',
      props: { ax: 'end', gap: 'related' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'ghost', onClick: { $invoke: 'weApp.recordTypes.requestCloseWizard' } },
          children: ['Cancel'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            loading: { $: 'weApp.recordTypes.savingDraft' },
            disabled: { $: 'weApp.recordTypes.savingDraft' },
            onClick: { $invoke: 'weApp.recordTypes.saveShapeDraft' },
          },
          children: [{ $: "weApp.recordTypes.editingId ? 'Save changes' : 'Create shape'" }],
        },
      ],
    },
  ],
};

/*
  Closing the hint editor asks first, when there is something to lose.

  It was the one draft surface in the app with no guard: a backdrop click or Escape threw away every
  hint somebody had written, silently, while the wizard beside it asked. `hintEditorDirty` compares
  against the state the editor opened in rather than testing for content — every row opens pre-filled
  with the declared hint, so "holds something" is true of an editor nobody has touched.
*/
const hintGuard = discardGuard({
  dirty: { $: 'weApp.recordTypes.hintEditorDirty' },
  close: { $invoke: 'weApp.recordTypes.closeHintEditor' },
  title: 'Discard these hints?',
  body: 'The hints you have written will be lost. They have not been saved to this space.',
  keepLabel: 'Keep editing',
});

/** Per-space hint tuning for one entity. Mounted while `shapeStore.hintEditor` is non-null. */
const hintEditorModal: SchemaNode = {
  type: 'we-modal',
  // Title and actions slotted: a model with many properties scrolls its hint rows, never the
  // heading that says whose hints these are or the buttons that save them. `lg` for the same
  // reason as the wizard — a hint row is a label over a full-width field.
  props: { size: 'lg', close: hintGuard.close },
  $localState: hintGuard.localState,
  children: [
    {
      type: 'Row',
      slot: 'header',
      props: { gap: 'related', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-sm' },
          children: [{ $: '`AI hints — ${weApp.recordTypes.hintEditor.entity}`' }],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.recordTypes.hintEditor.customized' },
            then: { type: 'we-badge', props: { tone: 'accent' }, children: ['Customized for this space'] },
            else: { type: 'we-badge', props: {}, children: ['Using defaults'] },
          },
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'group' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            'These hints steer AI interpretation in this space. Once customized, they stay as this community set them — updates to the defaults no longer apply until you reset.',
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'What counts as one of these' },
          children: [
            {
              type: 'we-textarea',
              props: {
                rows: 3,
                value: { $: 'weApp.recordTypes.hintEditor.classHint' },
                onInput: { $invoke: 'weApp.recordTypes.setHintDraft', args: ['class', { $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: 'weApp.recordTypes.hintEditor.rows' }, as: 'row' },
          children: [
            {
              type: 'we-form-field',
              props: { label: { $: 'row.name' } },
              children: [
                {
                  type: 'we-textarea',
                  props: {
                    rows: 2,
                    placeholder: 'No hint — the AI sees only the field name and type',
                    value: { $: 'row.hint' },
                    onInput: {
                      $invoke: 'weApp.recordTypes.setHintDraft',
                      args: [{ $: 'row.name' }, { $: 'arg.detail' }],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'Row',
      slot: 'footer',
      props: { ax: 'between', gap: 'related', ay: 'center' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.recordTypes.hintEditor.customized' },
            then: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                loading: { $: 'weApp.recordTypes.hintBusy' },
                onClick: { $invoke: 'weApp.recordTypes.resetHintEditor' },
              },
              children: [
                { type: 'we-icon', props: { name: 'arrows-clockwise' } },
                { type: 'we-text', children: ['Reset to defaults'] },
              ],
            },
            else: { type: 'div' },
          },
        },
        {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              // Through the guard as well, so there is one way out of this modal rather than two
              // that disagree about whether the work matters.
              props: { variant: 'ghost', onClick: hintGuard.close },
              children: ['Cancel'],
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                loading: { $: 'weApp.recordTypes.hintBusy' },
                disabled: { $: 'weApp.recordTypes.hintBusy' },
                onClick: { $invoke: 'weApp.recordTypes.saveHintEditor' },
              },
              children: ['Save for this space'],
            },
          ],
        },
      ],
    },
    // Inside the modal, because the flag it reads is declared here — and because a question about
    // this modal belongs in front of it.
    hintGuard.node,
  ],
};

/**
 * "Discard this?" — the guard on closing the wizard.
 *
 * Mounted beside the wizard rather than inside it, so it survives the modal it is asking about and
 * is not itself dismissed by the backdrop click that raised the question.
 */
const discardConfirmModal: SchemaNode = confirmModal({
  open: { $: 'weApp.recordTypes.confirmDiscard' },
  close: { $invoke: 'weApp.recordTypes.cancelDiscard' },
  title: 'Discard this shape?',
  body: 'What you have filled in will be lost. Nothing has been saved to the space yet.',
  cancelLabel: 'Keep editing',
  confirmLabel: 'Discard',
  confirm: { $invoke: 'weApp.recordTypes.cancelWizard' },
});

/**
 * "Replace these?" — the guard on regenerating over fields somebody wrote.
 *
 * Only raised for that case: a generation the author has not touched re-runs on the click, since a
 * dialog asking to discard a proposal nobody wrote is a dialog that teaches people to dismiss
 * dialogs. Beside the wizard rather than inside it, like the discard confirmation.
 */
const replaceFieldsConfirmModal: SchemaNode = confirmModal({
  open: { $: 'weApp.recordTypes.confirmReplaceFields' },
  close: { $invoke: 'weApp.recordTypes.cancelReplaceFields' },
  title: 'Replace the fields below?',
  body: 'Generating starts the field list again from the name, description and AI hint. The fields you have written will be replaced.',
  cancelLabel: 'Keep them',
  confirmLabel: 'Replace',
  confirm: { $invoke: 'weApp.recordTypes.generateFields' },
});

/** The modals `shapeStore` opens. The host mounts them once. */
export const modelEditorModals: SchemaNode[] = [
  { type: '$if', props: { condition: { $: 'weApp.recordTypes.draft' }, then: shapeWizardModal } },
  { type: '$if', props: { condition: { $: 'weApp.recordTypes.hintEditor' }, then: hintEditorModal } },
  discardConfirmModal,
  replaceFieldsConfirmModal,
];
