/**
 * The five kinds of card on the Examples shelves, and the stage a composition is shown on.
 *
 * A composition is shown by its pictures where it has them and drawn in its first theme where it
 * does not; a theme is drawn in itself; a part is drawn live from its template and the example rows
 * kept with it; a community pack is what it holds; a kind of record is its fields.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { firstThemeOf, themesOf } from './library';
import { browserFrame, phoneFrame, shot, swatchDisc, tag, tags, themedPage } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** Ask which spaces a community pack goes into. */
export const addPack = (id: string) => ({ $invoke: 'weApp.bundles.openSetUp', args: [{ $: id }] });

/** Open a composition's page, on a theme of it where one is named. */
export const openExample = (id: string, theme?: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/composition', { $: `{ query: { id: ${id}${theme ? `, theme: ${theme}` : ''} } }` }],
});

/** Open a part's own page. The parts are named by their id on the shelf, a module's and an example's alike. */
export const openPart = (id: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/part', { $: `{ query: { id: ${id} } }` }],
});

/** What a drawing with nothing to draw says: it reads records, and the library is in no space. */
export const EMPTY_PART = 'Drawn from the records of the space it is placed in.';

/** The card every shelf shares: a surface that lifts under the pointer and opens what it shows. */
function card(onClick: SchemaProp, children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Column',
    props: {
      role: 'link',
      tabindex: 0,
      bg: 'surface',
      border: '1px solid border',
      r: '700',
      overflow: 'hidden',
      cursor: 'pointer',
      minWidth: '0',
      transition: 'transform 200, box-shadow 200, border-color 200, background-color 200',
      hoverProps: { y: -3, borderColor: 'border-hover', shadow: 'lg', bg: 'surface-hover' },
      focusProps: { borderColor: 'focus' },
      onClick,
      ...props,
    },
    children,
  };
}

const body = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { p: '400', gap: '200', flex: '1', minWidth: '0' },
  children,
});

/** An example's first theme drawn as a row of three discs: its swatches. */
const swatches = (e: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '0', flexShrink: 0 },
  children: [
    {
      type: '$each',
      props: { items: { $: `slice(${themesOf(e)}, 0, 3)` }, as: 'swatchTheme' },
      children: [{ type: 'Column', props: { ml: '-4px' }, children: [swatchDisc('swatchTheme.overrides', '14px')] }],
    },
  ],
});

/**
 * A composition on its stage: a browser window with a phone over its corner, on a ground washed in
 * the composition's own accent. Pictures where it has them (`screens`), else its first theme drawn.
 * `ground: false` leaves the ground to whatever it sits on (the featured hero has its own).
 */
export function compositionStage(
  e: string,
  opts: { aspect?: string; ground?: boolean; device?: 'both' | 'desktop' } = {},
): SchemaNode {
  const { aspect = '16 / 11', ground = true } = opts;
  const desktop = `find(${e}.screens, { device: 'desktop' }).src`;
  const mobile = `find(${e}.screens, { device: 'mobile' }).src`;
  const theme = `${firstThemeOf(e)}.overrides`;
  return {
    type: 'Column',
    props: {
      position: 'relative',
      aspectRatio: aspect,
      width: '100%',
      overflow: 'hidden',
      ...(ground ? { bg: 'surface-sunken', borderBottom: '1px solid border' } : {}),
    },
    children: [
      // The wash: the composition's accent, from the top, in its own theme.
      ...(ground
        ? [
            {
              type: 'Column',
              theme: { $: theme },
              props: {
                position: 'absolute',
                top: '0',
                left: '0',
                width: '100%',
                height: '100%',
                bgImage:
                  'radial-gradient(120% 90% at 50% 0%, color-mix(in oklch, accent 22%, transparent), transparent 70%)',
              },
            } as SchemaNode,
          ]
        : []),
      {
        type: 'Column',
        props: ground
          ? { position: 'absolute', top: '9%', left: '7%', width: '80%' }
          : { position: 'absolute', top: '4%', left: '0', width: '86%' },
        children: [
          browserFrame({
            type: '$if',
            props: {
              condition: { $: desktop },
              then: shot(desktop, '16 / 10'),
              else: themedPage(theme, `${e}.name`, '16 / 10', true),
            },
          }),
        ],
      },
      {
        type: 'Column',
        props: ground
          ? { position: 'absolute', right: '5%', bottom: '5%', width: '21%' }
          : { position: 'absolute', right: '2%', bottom: '0', width: '22%' },
        children: [
          phoneFrame({
            type: '$if',
            props: {
              condition: { $: mobile },
              then: shot(mobile, '390 / 844'),
              else: themedPage(theme, `${e}.name`, '390 / 844', true),
            },
          }),
        ],
      },
    ],
  };
}

/** A whole design: its stage, its name and colours, what it is and who for, and how it feels. */
export function compositionCard(e = 'composition'): SchemaNode {
  return card(openExample(`${e}.id`), [
    compositionStage(e),
    body([
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: '300' },
        children: [text([{ $: `${e}.name` }], { fontWeight: 'medium', truncate: true }), swatches(e)],
      },
      text([{ $: `join(concat(${e}.labels.archetype, ${e}.labels.community), ' · ')` }], {
        variant: 'footnote',
        color: 'text-muted',
        textTransform: 'capitalize',
        truncate: true,
      }),
      text([{ $: `${e}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
      tags(`${e}.labels.mood`, { mt: '100' }),
    ]),
  ]);
}

/** A theme drawn in itself: its page, its display face, its ink, its palette and its texture. */
export function themeCard(t = 'theme'): SchemaNode {
  return card(openExample(`${t}.exampleId`, `${t}.themeId`), [
    {
      // The texture a theme carries is drawn over its root's nearest placed box: this one.
      type: 'Column',
      props: { position: 'relative', overflow: 'hidden', aspectRatio: '4 / 3', borderBottom: '1px solid border' },
      children: [
        {
          type: 'Column',
          theme: { $: `${t}.overrides` },
          props: { bg: 'page', color: 'text', height: '100%', px: '500', pt: '400', pb: '500', gap: '100' },
          children: [
            text(['Aa'], { variant: 'heading-xl', fontSize: '900', lineHeight: 'none', tag: 'span' }),
            { type: 'Column', props: { flex: '1' } },
            text([{ $: `${t}.name` }], { variant: 'heading-sm', tag: 'span', truncate: true }),
            text([{ $: `'The quick brown fox, set in ' + ${t}.body + '.'` }], {
              variant: 'footnote',
              color: 'text-muted',
              truncate: true,
            }),
            {
              type: 'Row',
              props: {
                gap: '0',
                mt: '300',
                height: '6px',
                r: 'pill',
                overflow: 'hidden',
                width: '62%',
                alignSelf: 'end',
              },
              children: ['surface-sunken', 'text', 'text-muted', 'border-strong', 'accent'].map((role) => ({
                type: 'Column',
                props: { flex: role === 'accent' || role === 'text' ? '2' : '1', bg: role },
              })),
            },
          ],
        },
      ],
    },
    body([
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: '300' },
        children: [
          text([{ $: `${t}.name` }], { fontWeight: 'medium', truncate: true }),
          tag({ $: `${t}.mode` }, { border: '1px solid border', bg: 'transparent' }),
        ],
      },
      text([{ $: `${t}.display + ' · ' + ${t}.body` }], { variant: 'footnote', color: 'text-muted', truncate: true }),
      text([{ $: `${t}.example` }], { variant: 'footnote', color: 'text-faint', truncate: true, mt: '100' }),
    ]),
  ]);
}

/** A part drawn live on its card: laid out at a page's width, cut to what it draws, and scaled down. */
const partPicture = (p: string): SchemaNode => ({
  type: 'Column',
  props: {
    aspectRatio: '4 / 3',
    bg: 'surface-sunken',
    borderBottom: '1px solid border',
    overflow: 'hidden',
    ax: 'center',
    ay: 'center',
    p: '500',
    position: 'relative',
  },
  children: [
    {
      type: 'Column',
      theme: { $: `${p}.theme` },
      props: {
        width: '100%',
        maxHeight: '100%',
        bg: 'page',
        r: '300',
        overflow: 'hidden',
        shadow: 'lg',
        pointerEvents: 'none',
        // A part draws to its own edge; the page it goes on has a margin, so the picture does too.
        p: '12px',
        transition: 'transform 300',
      },
      children: [
        {
          type: 'TemplateRecordPreview',
          props: {
            schema: { $: `${p}.schema` },
            people: { $: `${p}.people` },
            space: { $: `${p}.from` },
            maxHeight: 130,
            fitContent: true,
            samplesOnly: true,
            empty: EMPTY_PART,
          },
        },
      ],
    },
  ],
});

/**
 * A part on its shelf, opening its own page. An example's part says which example it is from; a
 * module's says which module it uses, since a space needs that module on to draw it.
 */
export function partCard(p = 'part'): SchemaNode {
  return {
    type: '$if',
    props: { condition: { $: `${p}.module` }, then: modulePartCard(p), else: examplePartCard(p) },
  };
}

function modulePartCard(p: string): SchemaNode {
  return card(openPart(`${p}.id`), [
    partPicture(p),
    body([
      text([{ $: `${p}.name` }], { fontWeight: 'medium', truncate: true }),
      text([{ $: `${p}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
      {
        type: 'Row',
        props: { gap: '200', ay: 'center', mt: '100', minWidth: '0' },
        children: [
          { type: 'we-icon', props: { name: { $: `${p}.module.icon` }, size: 'sm', color: 'text-faint' } },
          text([{ $: `'Uses ' + ${p}.module.name` }], { variant: 'footnote', color: 'text-muted', truncate: true }),
        ],
      },
    ]),
  ]);
}

function examplePartCard(p: string): SchemaNode {
  return card(openPart(`${p}.id`), [
    partPicture(p),
    body([
      text([{ $: `${p}.name` }], { fontWeight: 'medium', truncate: true }),
      text([{ $: `${p}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: '300', mt: '100' },
        children: [
          {
            type: 'Row',
            props: { gap: '200', ay: 'center', minWidth: '0' },
            children: [
              { type: 'Column', props: { width: '8px', height: '8px', r: '100', bg: 'accent', flexShrink: 0 } },
              text([{ $: `${p}.example` }], { variant: 'footnote', color: 'text-muted', truncate: true }),
            ],
          },
          {
            type: 'Row',
            props: { gap: '100', flexShrink: 0 },
            children: [
              {
                type: '$each',
                props: { items: { $: `slice(${p}.kinds, 0, 2)` }, as: 'kindName' },
                children: [tag({ $: 'kindName' }, { bg: 'accent-soft' })],
              },
            ],
          },
        ],
      },
    ]),
  ]);
}

/** A kind of record: no picture, its fields. */
export function kindCard(k = 'kind'): SchemaNode {
  return card(openExample(`${k}.exampleId`), [
    body([
      {
        type: 'Row',
        props: { gap: '300', ay: 'center' },
        children: [
          {
            type: 'Column',
            props: {
              tone: { $: `['accent', 'purple', 'teal', 'green', 'orange'][hash(${k}.name, 5)]` },
              bg: 'accent-soft',
              color: 'accent-text',
              width: '32px',
              height: '32px',
              r: '400',
              ax: 'center',
              ay: 'center',
              flexShrink: 0,
            },
            children: [{ type: 'we-icon', props: { name: { $: `${k}.icon` } } }],
          },
          text([{ $: `${k}.name` }], { fontWeight: 'medium', truncate: true }),
        ],
      },
      text([{ $: `${k}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
      {
        type: 'Column',
        props: { border: '1px solid border', r: '400', mt: '200', overflow: 'hidden' },
        children: [
          {
            type: '$each',
            props: { items: { $: `slice(${k}.fields, 0, 4)` }, as: 'field' },
            children: [
              {
                type: 'Row',
                props: {
                  ax: 'between',
                  ay: 'center',
                  gap: '300',
                  px: '300',
                  py: '100',
                  borderTop: { $: "index > 0 ? '1px solid border' : 'none'" },
                },
                children: [
                  text([{ $: 'field.name' }], { fontFamily: 'mono', fontSize: '100', truncate: true }),
                  text([{ $: 'field.type' }], { fontSize: '100', color: 'text-faint' }),
                ],
              },
            ],
          },
          {
            type: '$if',
            props: {
              condition: { $: `count(${k}.fields) > 4` },
              then: {
                type: 'Row',
                props: { ax: 'center', py: '100', borderTop: '1px solid border' },
                children: [
                  text(
                    [
                      {
                        $: `'+ ' + (count(${k}.fields) - 4) + ' more ' + plural(count(${k}.fields) - 4, 'field', 'fields')`,
                      },
                    ],
                    {
                      fontSize: '100',
                      color: 'text-faint',
                    },
                  ),
                ],
              },
            },
          },
        ],
      },
      text([{ $: `'Used by ' + ${k}.example` }], {
        variant: 'footnote',
        color: 'text-muted',
        mt: '200',
        truncate: true,
      }),
    ]),
  ]);
}

/**
 * A community pack: its reactions, parts and roles by name, its way to decide as numbered steps with
 * what each takes, and the button that asks which spaces it goes into.
 */
export function packCard(k = 'pack'): SchemaNode {
  const line = (mark: SchemaNode, entry: string, detail: string): SchemaNode => ({
    type: 'Row',
    props: { gap: '300', ay: 'start' },
    children: [
      {
        type: 'Column',
        props: { width: '20px', height: '20px', ax: 'center', ay: 'center', flexShrink: 0 },
        children: [mark],
      },
      {
        type: 'Column',
        props: { gap: '0', minWidth: '0' },
        children: [
          text([{ $: `${entry}.name` }], { fontSize: '200' }),
          {
            type: '$if',
            props: {
              condition: { $: detail },
              then: text([{ $: detail }], { fontSize: '100', color: 'text-muted' }),
            },
          },
        ],
      },
    ],
  });
  return {
    type: 'Column',
    props: { bg: 'surface', border: '1px solid border', r: '600', p: '500', gap: '400', height: '100%' },
    children: [
      {
        type: 'Row',
        props: { gap: '300', ay: 'center' },
        children: [
          {
            type: 'Column',
            props: {
              bg: 'accent-soft',
              color: 'accent-text',
              width: '36px',
              height: '36px',
              r: '400',
              ax: 'center',
              ay: 'center',
              flexShrink: 0,
            },
            children: [{ type: 'we-icon', props: { name: { $: `${k}.icon` } } }],
          },
          text([{ $: `${k}.name` }], { tag: 'h3', fontWeight: 'medium' }),
        ],
      },
      text([{ $: `${k}.description` }], { fontSize: '200', color: 'text-muted' }),
      {
        type: 'Column',
        props: { gap: '300', flex: '1' },
        children: [
          {
            type: '$each',
            props: { items: { $: `${k}.lines` }, as: 'line' },
            children: [
              line({ type: 'we-icon', props: { name: { $: 'line.icon' }, size: 'sm' } }, 'line', 'line.detail'),
            ],
          },
          {
            type: '$each',
            props: { items: { $: `${k}.steps` }, as: 'step' },
            children: [
              line(
                text([{ $: 'index + 1' }], {
                  fontSize: '100',
                  color: 'text-muted',
                  fontVariantNumeric: 'tabular-nums',
                }),
                'step',
                'step.detail',
              ),
            ],
          },
          {
            type: '$if',
            props: {
              condition: { $: `${k}.otherwise` },
              then: text([{ $: `'Or: ' + ${k}.otherwise` }], { fontSize: '100', color: 'text-muted', pl: '32px' }),
            },
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: `${k}.cannot` },
          then: text([{ $: `${k}.cannot` }], { fontSize: '100', color: 'text-muted' }),
          else: {
            type: 'we-button',
            props: { variant: 'soft', size: 'sm', onClick: addPack(`${k}.id`) },
            children: [{ type: 'we-icon', props: { name: 'plus', slot: 'start' } }, 'Add to a space'],
          },
        },
      },
    ],
  };
}
