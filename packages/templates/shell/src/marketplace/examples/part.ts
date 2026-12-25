/**
 * One part's page: the part drawn at the size it is placed, in any theme the library holds and at a
 * page's or a phone's width, with what it is, what it needs and takes, and the templates it is in.
 *
 * Every part has one, a module's and an example's alike, named in the address by its id on the shelf
 * (`?id=vis.treemap`, `?id=hollyhock/post-card`); the width and the theme are in the address too, so a
 * link opens on the same picture.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { EMPTY_PART, templateCard } from './cards';
import { askToAdapt, caret, crumb, groupHead, pageBar } from './detail';
import { DETAILS, withLibrary } from './library';
import { segment, segmented, swatchDisc, tag, textureBox } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/**
 * The themes to draw it in: the example's own first, for a part that has an example, then every other
 * one in the library. `''` is the theme on screen, where a module's part starts.
 */
const THEMES =
  'concat(lib.themes.filter(t, t.exampleId == part.exampleId), lib.themes.filter(t, t.exampleId != part.exampleId))';
const FIRST = `(part.module ? '' : first(${THEMES}).id)`;
/** `here` in the address is the theme on screen, so an example's part can be put in it and a link say so. */
const CHOSEN = `(local.theme == 'here' ? '' : local.theme ? local.theme : ${FIRST})`;

/** The templates it is in: the example it came from, or every one whose templates use its module. */
const USED_IN = `(part.module ? ${DETAILS}.filter(e, concat(e.bundle.templates).exists(t, part.module.id in (t.meta.requires.modules ?? []))) : ${DETAILS}.filter(e, e.id == part.exampleId))`;

const TO_PARTS = { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: 'parts' } }] };

const topBar = pageBar({ label: 'Back to the parts', onClick: TO_PARTS }, [
  crumb('Parts', TO_PARTS),
  caret,
  crumb({ $: 'part.name' }),
]);

const swatch = (id: string, name: SchemaProp, disc: SchemaNode, value: SchemaProp): SchemaNode => ({
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    'aria-pressed': { $: `${id} == ${CHOSEN}` },
    gap: 'related',
    ay: 'center',
    pl: '100',
    /* pinned: no family: chip inset */ pr: '300',
    py: '100',
    r: 'pill',
    flexShrink: 0,
    cursor: 'pointer',
    bg: { $: `${id} == ${CHOSEN} ? 'selected' : 'transparent'` },
    color: { $: `${id} == ${CHOSEN} ? 'on-selected' : 'text-muted'` },
    border: { $: `${id} == ${CHOSEN} ? '1px solid accent' : '1px solid border'` },
    hoverProps: { color: 'text' },
    onClick: { $setLocal: 'theme', value },
  },
  children: [disc, text([name as never], { fontSize: '200', whiteSpace: 'nowrap' })],
});

const stageBar: SchemaNode = {
  type: 'Row',
  props: { bg: 'surface', borderBottom: '1px solid border', p: '300', gap: 'peers', ay: 'center', wrap: true },
  children: [
    segmented([
      segment({
        pressed: "local.device == 'desktop'",
        onClick: { $setLocal: 'device', value: 'desktop' },
        icon: 'desktop',
        label: 'Page',
      }),
      segment({
        pressed: "local.device == 'mobile'",
        onClick: { $setLocal: 'device', value: 'mobile' },
        icon: 'device-mobile',
        label: 'Phone',
      }),
    ]),
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', minWidth: '0', flex: '1', overflowX: 'auto', scrollbarWidth: 'none' },
      children: [
        text(['Theme'], { variant: 'overline', color: 'text-faint', mr: '100', flexShrink: 0 }),
        swatch("''", 'On screen', { type: 'we-icon', props: { name: 'monitor', size: 'sm', ml: '100' } }, 'here'),
        {
          type: '$each',
          props: { items: { $: THEMES }, as: 'look' },
          children: [swatch('look.id', { $: 'look.name' }, swatchDisc('look.overrides', '20px'), { $: 'look.id' })],
        },
      ],
    },
  ],
};

const drawn: SchemaNode = {
  type: 'TemplateRecordPreview',
  props: {
    schema: { $: 'part.schema' },
    people: { $: 'part.people' },
    space: { $: 'part.from' },
    layoutWidth: 0,
    maxHeight: 4000,
    fitContent: true,
    interactive: true,
    samplesOnly: true,
    empty: EMPTY_PART,
  },
};

/**
 * The part in the chosen theme, on that theme's ground. A phone is a narrower page: what can reflow
 * does, and the rest shrinks. Each width is a drawing of its own, since a graph finds its zoom once,
 * when it is first drawn.
 */
const stageView: SchemaNode = textureBox(
  {
    type: 'Column',
    theme: { $: `find(lib.themes, { id: ${CHOSEN} }).overrides` },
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
        type: '$if',
        props: {
          condition: { $: "local.device == 'mobile'" },
          then: {
            type: 'Column',
            props: { width: '100%', maxWidth: '390px', outline: '1px dashed border' },
            children: [drawn],
          },
          else: { type: 'Column', props: { width: '100%' }, children: [drawn] },
        },
      },
    ],
  },
  { width: '100%' },
);

const stage: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '800', overflow: 'hidden', minWidth: '0' },
  children: [stageBar, stageView],
};

const when = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});

/** What it takes when it is placed: the names a placement binds. */
const inputs: SchemaNode = when('count(part.inputs) > 0', {
  type: 'Column',
  children: [
    groupHead('sliders', 'What it takes', 'count(part.inputs)'),
    {
      type: 'Column',
      props: { bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'part.inputs' }, as: 'takes' },
          children: [
            {
              type: 'Column',
              props: { gap: 'tight', p: '300', borderTop: { $: "index > 0 ? '1px solid border' : 'none'" } },
              children: [
                text([{ $: 'takes.name' }], { fontFamily: 'mono', fontSize: '200' }),
                when(
                  'takes.description',
                  text([{ $: 'takes.description' }], { variant: 'footnote', color: 'text-muted' }),
                ),
              ],
            },
          ],
        },
      ],
    },
  ],
});

const recordTypes: SchemaNode = when('count(part.recordTypes) > 0', {
  type: 'Column',
  children: [
    groupHead('database', 'Reads', 'count(part.recordTypes)'),
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        {
          type: '$each',
          props: { items: { $: 'part.recordTypes' }, as: 'reads' },
          children: [tag({ $: 'reads' })],
        },
      ],
    },
  ],
});

const side: SchemaNode = {
  type: 'Column',
  props: { gap: 'group', minWidth: '0' },
  children: [
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', color: 'accent-text' },
          children: [
            { type: 'we-icon', props: { name: { $: 'part.fromIcon' }, size: 'sm' } },
            text([{ $: "'Part · ' + part.from" }], { variant: 'overline' }),
          ],
        },
        text([{ $: 'part.name' }], {
          tag: 'h1',
          fontSize: '700',
          fontWeight: 'medium',
          letterSpacing: 'tight',
          lineHeight: 'tight',
        }),
        text([{ $: 'part.description' }], { fontSize: '300', color: 'text-muted', lineHeight: 'relaxed' }),
      ],
    },
    when('part.module', {
      type: 'Row',
      props: { gap: 'peers', ay: 'start', p: '400', bg: 'surface', border: '1px solid border', r: '600' },
      children: [
        { type: 'we-icon', props: { name: { $: 'part.module.icon' }, color: 'text-muted', flexShrink: 0 } },
        text([{ $: "'Drawn by the ' + part.module.name + ' module, which a space needs on to use it.'" }], {
          fontSize: '200',
          color: 'text-muted',
        }),
      ],
    }),
    askToAdapt({ width: '100%' }, 'Ask the assistant to use it'),
    recordTypes,
    inputs,
  ],
};

const usedIn: SchemaNode = when(`count(${USED_IN}) > 0`, {
  type: 'Column',
  props: { gap: 'group', mt: '800' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: 'layout', color: 'text-faint' } },
        text([{ $: "part.module ? 'Templates that use ' + part.module.name : 'From this template'" }], {
          tag: 'h2',
          fontSize: '400',
          fontWeight: 'medium',
        }),
      ],
    },
    {
      type: 'Grid',
      props: { columns: { $: "surface.tier == 'lg' ? 3 : surface.tier == 'base' ? 1 : 2" }, gap: 'region' },
      children: [
        {
          type: '$each',
          props: { items: { $: USED_IN }, as: 'user' },
          children: [templateCard('user')],
        },
      ],
    },
  ],
});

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
          props: { width: '100%', maxWidth: '1200px', mx: 'auto', gap: '0' },
          children: [
            {
              type: 'Grid',
              props: {
                template: { $: "surface.tier == 'lg' ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)'" },
                gap: '600',
                ay: 'start',
              },
              children: [stage, side],
            },
            usedIn,
          ],
        },
      ],
    },
  ],
};

const notFound = gatePrompt({
  icon: 'magnifying-glass',
  iconColor: 'text-faint',
  title: 'That part is not here',
  body: 'Its module or its example may not be in this version of the app.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
  children: [
    {
      type: 'we-button',
      props: { variant: 'soft', onClick: TO_PARTS },
      children: ['See the parts'],
    },
  ],
});

export const partDetailRoute: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: {
    device: { type: 'string', initial: 'desktop', syncParam: 'device' },
    theme: { type: 'string', initial: '', syncParam: 'theme' },
  },
  children: [
    withLibrary([
      {
        type: '$single',
        props: { item: { $: 'find(lib.parts, { id: navigation.params.id })' }, as: 'part' },
        children: [page],
      },
      {
        // The examples' parts arrive a moment after the modules', so nothing is missing until both are read.
        type: '$if',
        props: {
          condition: { $: `count(${DETAILS}) > 0 && !find(lib.parts, { id: navigation.params.id })` },
          then: { type: 'Column', props: { p: '700' }, children: [notFound] },
        },
      },
    ]),
  ],
};
