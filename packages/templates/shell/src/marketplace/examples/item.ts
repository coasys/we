/**
 * One page for each thing on the library's shelves that has no page of its own: a view, a module, a
 * record type, a flow, a space's rules and a community pack. (A template and a part have their own,
 * drawn larger.)
 *
 * Every kind is laid out the same way: a header (its tile, its name, what it is, where it is from, and
 * what can be done with it), a large picture where it has one, what is inside it, which differs by kind,
 * a short "About" beside that, and at the foot the templates it is included in, as the same cards.
 *
 * Named in the address by its shelf and its id there (`?kind=recordTypes&id=everyday/Chore`), so a
 * link opens on the same thing.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { tileIcon } from '../../spaces/panelParts';
import { type ShelfKey, shelfOf } from '../shelves';
import { addPack, EMPTY_PART, openItem, openPart, templateCard } from './cards';
import { askToAdapt, caret, crumb, pageBar } from './detail';
import { DETAILS, withLibrary } from './library';
import { textureBox } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const when = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise && { else: otherwise }) },
});

/** The shelves whose things open this page. */
export const ITEM_KINDS = ['views', 'modules', 'recordTypes', 'flows', 'rules', 'packs'] as const satisfies ShelfKey[];

/** What one of each is called, as the header says it. */
const KIND_NAME: Record<(typeof ITEM_KINDS)[number], string> = {
  views: 'View',
  modules: 'Module',
  recordTypes: 'Record type',
  flows: 'Flow',
  rules: 'Rules',
  packs: 'Community pack',
};

const KIND = 'navigation.params.kind';
const kindIs = (kind: (typeof ITEM_KINDS)[number]) => `${KIND} == '${kind}'`;
const kindName = `${JSON.stringify(KIND_NAME).replace(/"/g, "'")}[${KIND}] ?? ''`;

/** Each kind's icon where its rows carry none. */
const ICON = `item.icon ?? (${kindIs('flows')} ? 'flow-arrow' : ${kindIs('rules')} ? 'shield-check' : 'squares-four')`;
const TONE = `['accent', 'purple', 'teal', 'green', 'orange'][hash(item.name, 5)]`;
const NAME = `(${kindIs('rules')} ? item.name + ' rules' : item.name)`;

/** Where it is from, in a few words. */
const FROM = `(item.exampleId ? 'Built in, from ' + item.example : item.module ? 'Built in, with the ' + item.module.name + ' module' : ${kindIs('packs')} ? 'Built in, a community pack' : 'Built into WE')`;

/** The module a view or a module's page is about, by id. */
const MODULE_ID = `(item.moduleId ?? (item.module ? item.module.id : ''))`;

/**
 * The templates it is in: the example it came from, or for a module's things, every template that
 * asks for the module.
 */
const INCLUDED_IN = `(item.exampleId ? ${DETAILS}.filter(e, e.id == item.exampleId) : ${MODULE_ID} ? ${DETAILS}.filter(e, concat(e.bundle.templates).exists(t, ${MODULE_ID} in (t.meta.requires.modules ?? []))) : [])`;

const shelfCrumb = (kind: (typeof ITEM_KINDS)[number]) =>
  when(
    kindIs(kind),
    crumb(shelfOf(kind).label, { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: kind } }] }),
  );

const TO_LIBRARY = { $invoke: 'navigation.navigate', args: ['~/examples'] };

const topBar = pageBar({ label: 'Back to the library', onClick: TO_LIBRARY }, [
  ...ITEM_KINDS.map(shelfCrumb),
  caret,
  crumb({ $: NAME }),
]);

/* ------------------------------------------------------------------------------------------------
   Header
   ------------------------------------------------------------------------------------------------ */

const dot = text(['·'], { color: 'text-faint' });

const header: SchemaNode = {
  type: 'Row',
  props: { gap: 'region', ay: 'center', wrap: true },
  children: [
    {
      type: 'Row',
      // Wide enough for the name to read; narrower than that, the actions go under it.
      props: { gap: 'surface', ay: 'center', flex: '1', minWidth: '240px' },
      children: [
        { type: 'Row', props: { flexShrink: 0 }, children: [tileIcon({ $: ICON }, { $: TONE }, 'lg')] },
        {
          type: 'Column',
          props: { gap: 'tight', minWidth: '0' },
          children: [
            text([{ $: NAME }], { tag: 'h1', variant: 'heading-lg', truncate: true }),
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', wrap: true, color: 'text-muted' },
              children: [
                text([{ $: kindName }], { variant: 'footnote' }),
                dot,
                { type: 'we-icon', props: { name: 'sparkle', size: 'xs' } },
                text([{ $: FROM }], { variant: 'footnote' }),
                when(`count(${INCLUDED_IN}) > 0`, {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center' },
                  children: [
                    dot,
                    text(
                      [
                        {
                          $: `'In ' + count(${INCLUDED_IN}) + ' ' + plural(count(${INCLUDED_IN}), 'template', 'templates')`,
                        },
                      ],
                      { variant: 'footnote' },
                    ),
                  ],
                }),
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', flexShrink: 0 },
      children: [
        when(
          kindIs('packs'),
          when(
            'item.cannot',
            text([{ $: 'item.cannot' }], { variant: 'footnote', color: 'text-muted', maxWidth: '280px' }),
            {
              type: 'we-button',
              props: { variant: 'solid', onClick: addPack('item.id') },
              children: [{ type: 'we-icon', props: { name: 'plus', slot: 'start' } }, 'Add to a space'],
            },
          ),
          askToAdapt({}, 'Ask the assistant to use it'),
        ),
      ],
    },
  ],
};

/* ------------------------------------------------------------------------------------------------
   The large picture: a view drawn in its example's theme, or in the one on screen
   ------------------------------------------------------------------------------------------------ */

const viewPicture: SchemaNode = when(`${kindIs('views')} && item.schema`, {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '800', overflow: 'hidden', minWidth: '0' },
  children: [
    textureBox(
      {
        type: 'Column',
        theme: { $: 'item.theme' },
        props: {
          bg: 'page',
          color: 'text',
          width: '100%',
          minHeight: '320px',
          ax: 'center',
          ay: 'center',
          /* pinned: no family: preview stage */ p: '500',
        },
        children: [
          {
            type: 'TemplateRecordPreview',
            props: {
              schema: { $: 'item.schema' },
              people: { $: 'item.people' },
              space: { $: 'item.from' },
              layoutWidth: 0,
              maxHeight: 640,
              fitContent: true,
              interactive: true,
              samplesOnly: true,
              empty: EMPTY_PART,
            },
          },
        ],
      },
      { width: '100%' },
    ),
  ],
});

/* ------------------------------------------------------------------------------------------------
   What's inside, by kind
   ------------------------------------------------------------------------------------------------ */

const heading = (label: SchemaProp): SchemaNode =>
  text([label as never], { variant: 'overline', color: 'text-muted', mb: '300' });

/** A bordered list, a line between rows. */
const list = (items: string, as: string, row: SchemaNode[], rowProps: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '700', overflow: 'hidden' },
  children: [
    {
      type: '$each',
      props: { items: { $: items }, as },
      children: [
        {
          type: 'Row',
          props: {
            gap: 'surface',
            ay: 'center',
            px: 'bar',
            py: 'bar',
            minWidth: '0',
            borderTop: { $: "index > 0 ? '1px solid border' : 'none'" },
            ...rowProps,
          },
          children: row,
        },
      ],
    },
  ],
});

/** A field's type as a person says it. */
const TYPE_WORDS =
  "{ string: 'Text', number: 'Number', integer: 'Whole number', boolean: 'Yes or no', array: 'List', object: 'Group of fields' }";

const fields: SchemaNode = {
  type: 'Column',
  children: [
    heading({ $: "'What’s inside · ' + count(item.fields) + ' ' + plural(count(item.fields), 'field', 'fields')" }),
    list('item.fields', 'field', [
      text([{ $: 'field.name' }], {
        fontFamily: 'mono',
        fontSize: '200',
        width: '180px',
        flexShrink: 0,
        truncate: true,
      }),
      text([{ $: `${TYPE_WORDS}[field.type] ?? field.type` }], {
        variant: 'footnote',
        color: 'text-muted',
        width: '120px',
        flexShrink: 0,
      }),
      text([{ $: 'field.about' }], { variant: 'footnote', color: 'text-muted', flex: '1', truncate: true }),
    ]),
  ],
};

/** A flow's steps in order, each with the move into it named over the arrow. */
const flowSteps: SchemaNode = {
  type: 'Column',
  children: [
    heading({ $: "'What’s inside · ' + count(item.states) + ' ' + plural(count(item.states), 'step', 'steps')" }),
    {
      type: 'Column',
      props: { bg: 'surface', border: '1px solid border', r: '700', p: 'surface', gap: 'surface' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'end', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: 'item.states' }, as: 'step' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'end' },
                  children: [
                    when('index > 0', {
                      type: 'Column',
                      props: { ax: 'center', gap: '0', minWidth: '64px', pb: 'item' },
                      children: [
                        text(
                          [
                            {
                              $: "find(item.moves, { to: step.name }).name ?? ''",
                            },
                          ],
                          { variant: 'footnote', color: 'text-faint', whiteSpace: 'nowrap' },
                        ),
                        { type: 'we-icon', props: { name: 'arrow-right', size: 'sm', color: 'text-faint' } },
                      ],
                    }),
                    {
                      type: 'Row',
                      props: {
                        px: 'bar',
                        py: 'item',
                        r: '500',
                        border: { $: "index == 0 ? '1px solid accent' : '1px solid border'" },
                        bg: { $: "index == 0 ? 'accent-soft' : 'chrome'" },
                      },
                      children: [text([{ $: 'step.name' }], { fontSize: '200' })],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            {
              type: '$each',
              props: { items: { $: "item.states.filter(st, st.hint != '')" }, as: 'step' },
              children: [text([{ $: "step.name + ': ' + step.hint" }], { variant: 'footnote', color: 'text-muted' })],
            },
          ],
        },
      ],
    },
  ],
};

/** Who may do what, a line each. */
const ACTOR = "(a.role ? 'holders of ' + a.role : a == 'anyone' ? 'anyone' : a == 'author' ? 'its author' : 'members')";
const rulesList: SchemaNode = {
  type: 'Column',
  children: [
    heading({
      $: "'What’s inside · ' + count(item.permissions) + ' ' + plural(count(item.permissions), 'rule', 'rules')",
    }),
    list('item.permissions', 'rule', [
      text([{ $: 'rule.action' }], {
        fontFamily: 'mono',
        fontSize: '200',
        width: '220px',
        flexShrink: 0,
        truncate: true,
      }),
      text([{ $: `count(rule.by) == 0 ? 'Nobody' : join(rule.by.map(a, ${ACTOR}), ', ')` }], {
        variant: 'footnote',
        color: 'text-muted',
        flex: '1',
      }),
    ]),
  ],
};

/** A pack's lines, then its way to decide as numbered steps. */
const numeral = (value: string): SchemaNode => ({
  type: 'Column',
  props: { width: '24px', height: '24px', r: 'full', bg: 'chrome', ax: 'center', ay: 'center', flexShrink: 0 },
  children: [text([{ $: value }], { variant: 'footnote', color: 'text-muted', fontVariantNumeric: 'tabular-nums' })],
});
const lineBody = (entry: string): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', minWidth: '0' },
  children: [
    text([{ $: `${entry}.name` }], { fontSize: '300' }),
    when(`${entry}.detail`, text([{ $: `${entry}.detail` }], { variant: 'footnote', color: 'text-muted' })),
  ],
});
const packLines: SchemaNode = {
  type: 'Column',
  props: { gap: 'surface' },
  children: [
    when('count(item.lines) > 0', {
      type: 'Column',
      children: [
        heading('What’s inside'),
        list('item.lines', 'line', [
          {
            type: 'Row',
            props: { flexShrink: 0 },
            children: [tileIcon({ $: 'line.icon' }, '', 'sm')],
          },
          lineBody('line'),
        ]),
      ],
    }),
    when('count(item.steps) > 0', {
      type: 'Column',
      children: [
        heading('How it decides'),
        list('item.steps', 'step', [numeral('index + 1'), lineBody('step')], { ay: 'start' }),
        when(
          'item.otherwise',
          text([{ $: "'Or: ' + item.otherwise" }], { variant: 'footnote', color: 'text-muted', mt: '200' }),
        ),
      ],
    }),
  ],
};

/** What a module adds to a space: its views and parts, each opening its own page. */
const MODULE_VIEWS = `lib.views.filter(v, v.module && v.module.id == ${MODULE_ID})`;
const MODULE_PARTS = `lib.parts.filter(p, p.module && p.module.id == ${MODULE_ID})`;
const contribution = (
  items: string,
  as: string,
  icon: string,
  kind: string,
  onClick: SchemaProp,
  ruled: string,
): SchemaNode => ({
  type: '$each',
  props: { items: { $: items }, as },
  children: [
    {
      type: 'Row',
      props: {
        role: 'link',
        tabindex: 0,
        gap: 'surface',
        ay: 'center',
        px: 'bar',
        py: 'bar',
        cursor: 'pointer',
        borderTop: { $: `${ruled} ? '1px solid border' : 'none'` },
        hoverProps: { bg: 'surface-hover' },
        onClick,
      },
      children: [
        { type: 'Row', props: { flexShrink: 0 }, children: [tileIcon({ $: icon }, '', 'md')] },
        text([{ $: `${as}.name` }], { flex: '1', truncate: true }),
        text([kind], { variant: 'footnote', color: 'text-faint' }),
      ],
    },
  ],
});
const moduleContents: SchemaNode = {
  type: 'Column',
  children: [
    heading({ $: `'What it adds · ' + (count(${MODULE_VIEWS}) + count(${MODULE_PARTS}))` }),
    {
      type: 'Column',
      props: { bg: 'surface', border: '1px solid border', r: '700', overflow: 'hidden', gap: '0' },
      children: [
        contribution(MODULE_VIEWS, 'shows', 'shows.icon', 'View', openItem("'views'", 'shows.id'), 'index > 0'),
        contribution(
          MODULE_PARTS,
          'piece',
          "'puzzle-piece'",
          'Part',
          openPart('piece.id'),
          `index > 0 || count(${MODULE_VIEWS}) > 0`,
        ),
      ],
    },
    when(
      `count(${MODULE_VIEWS}) + count(${MODULE_PARTS}) == 0`,
      text(['It adds no views or parts of its own: it works behind the ones that ask for it.'], {
        variant: 'footnote',
        color: 'text-muted',
      }),
    ),
  ],
};

const inside: SchemaNode = {
  type: 'Column',
  props: { gap: 'region', minWidth: '0' },
  children: [
    when('item.description', text([{ $: 'item.description' }], { color: 'text-muted', lineHeight: 'relaxed' })),
    viewPicture,
    when(kindIs('recordTypes'), fields),
    when(kindIs('flows'), flowSteps),
    when(kindIs('rules'), rulesList),
    when(kindIs('packs'), packLines),
    when(kindIs('modules'), moduleContents),
  ],
};

/* ------------------------------------------------------------------------------------------------
   About
   ------------------------------------------------------------------------------------------------ */

const fact = (label: string, value: string, condition = 'true', first = false): SchemaNode =>
  when(condition, {
    type: 'Row',
    props: {
      ax: 'between',
      gap: 'surface',
      py: 'item',
      minWidth: '0',
      ...(!first && { borderTop: '1px solid border' }),
    },
    children: [
      text([label], { variant: 'footnote', color: 'text-muted', flexShrink: 0 }),
      text([{ $: value }], { variant: 'footnote', textAlign: 'end', truncate: true }),
    ],
  });

const about: SchemaNode = {
  type: 'Column',
  props: { minWidth: '0' },
  children: [
    heading('About'),
    {
      type: 'Column',
      props: {
        bg: 'surface',
        border: '1px solid border',
        r: '700',
        px: 'bar',
        py: '100',
        gap: '0',
        overflow: 'hidden',
      },
      children: [
        fact('Kind', kindName, 'true', true),
        fact('From', "item.exampleId ? item.example : item.module ? item.module.name : 'WE'"),
        fact('Moves', "join(item.recordTypes, ', ')", `${kindIs('flows')} && count(item.recordTypes) > 0`),
        fact(
          'Turned on',
          "item.perSpace ? 'Per space, in its settings' : 'Wherever it is asked for'",
          kindIs('modules'),
        ),
        fact('Needs', "'The ' + item.module.name + ' module'", `${kindIs('views')} && item.module`),
        fact('Community', "join(item.labels.community, ', ')", 'count(item.labels.community) > 0'),
        fact('Mood', "join(item.labels.mood, ', ')", 'count(item.labels.mood) > 0'),
      ],
    },
    {
      type: 'Column',
      props: { mt: '400' },
      children: [
        when('item.exampleId', {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            alignSelf: 'start',
            onClick: {
              $invoke: 'navigation.navigate',
              args: ['~/examples/template', { $: '{ query: { id: item.exampleId } }' }],
            },
          },
          children: [
            { $: "'See it in ' + item.example" },
            { type: 'we-icon', props: { name: 'arrow-right', slot: 'end' } },
          ],
        }),
      ],
    },
  ],
};

/* ------------------------------------------------------------------------------------------------
   Included in
   ------------------------------------------------------------------------------------------------ */

const includedIn: SchemaNode = when(`count(${INCLUDED_IN}) > 0`, {
  type: 'Column',
  children: [
    heading('Included in'),
    {
      type: 'Grid',
      props: { columns: { $: "surface.tier == 'lg' ? 3 : surface.tier == 'base' ? 1 : 2" }, gap: 'region' },
      children: [
        {
          type: '$each',
          props: { items: { $: INCLUDED_IN }, as: 'user' },
          children: [templateCard('user')],
        },
      ],
    },
  ],
});

/* ------------------------------------------------------------------------------------------------
   The page
   ------------------------------------------------------------------------------------------------ */

const page: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  children: [
    topBar,
    {
      type: 'Column',
      props: {
        px: 'gutter',
        /* pinned: no family: page body top and bottom */ py: '500',
        smUpProps: { px: '600', py: '700' },
        flex: '1',
      },
      children: [
        {
          type: 'Column',
          props: { width: '100%', maxWidth: '1200px', mx: 'auto', gap: '700' },
          children: [
            header,
            {
              type: 'Grid',
              props: {
                template: { $: "surface.tier == 'lg' ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)'" },
                gap: '600',
                ay: 'start',
              },
              children: [inside, about],
            },
            includedIn,
          ],
        },
      ],
    },
  ],
};

const notFound = gatePrompt({
  icon: 'magnifying-glass',
  iconColor: 'text-faint',
  title: 'That is not here',
  body: 'It may have been taken out of this version of the app.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
  children: [
    {
      type: 'we-button',
      props: { variant: 'soft', onClick: TO_LIBRARY },
      children: ['See what is built in'],
    },
  ],
});

const ITEM = `(${ITEM_KINDS.map((k) => `${kindIs(k)} ? find(lib.${k}, { id: navigation.params.id }) : `).join('')}null)`;

export const itemDetailRoute: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  children: [
    withLibrary([
      {
        type: '$single',
        props: { item: { $: ITEM }, as: 'item' },
        children: [page],
      },
      {
        // The examples arrive a moment after WE's own things, so nothing is missing until they are read.
        type: '$if',
        props: {
          condition: { $: `count(${DETAILS}) > 0 && !${ITEM}` },
          then: { type: 'Column', props: { p: '700' }, children: [notFound] },
        },
      },
    ]),
  ],
};
