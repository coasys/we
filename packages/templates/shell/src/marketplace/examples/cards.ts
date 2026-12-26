/**
 * The cards on the Built in shelves, and the stage a template is shown on.
 *
 * A template is shown by its pictures where it has them and drawn in its first theme where it
 * does not; a theme is drawn in itself; a part is drawn live from its template and the example rows
 * kept with it; a community pack is what it holds; a record type is its fields. A view, a module, a
 * flow and a set of rules have no picture to show outside a space, so each says what it is.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { tileIcon } from '../../spaces/panelParts';
import { firstThemeOf, includesOf, themesOf } from './library';
import { browserFrame, phoneFrame, shot, swatchDisc, tag, tags, themedPage } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** Ask which spaces a community pack goes into. */
export const addPack = (id: string) => ({ $invoke: 'weApp.bundles.openSetUp', args: [{ $: id }] });

/** Open a template's page, on a theme of it where one is named. */
export const openExample = (id: string, theme?: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/template', { $: `{ query: { id: ${id}${theme ? `, theme: ${theme}` : ''} } }` }],
});

/** Open a part's own page. The parts are named by their id on the shelf, a module's and an example's alike. */
export const openPart = (id: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/part', { $: `{ query: { id: ${id} } }` }],
});

/** Open a theme's own page, by its id on the Themes shelf. */
export const openTheme = (id: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/theme', { $: `{ query: { id: ${id} } }` }],
});

/** Open a view's, a module's, a record type's, a flow's, a set of rules' or a pack's own page. */
export const openItem = (kind: string, id: string) => ({
  $invoke: 'navigation.navigate',
  args: ['~/examples/item', { $: `{ query: { kind: ${kind}, id: ${id} } }` }],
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
  props: { p: '400', gap: 'related', flex: '1', minWidth: '0' },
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
      children: [{ type: 'Column', props: { ml: '-100' }, children: [swatchDisc('swatchTheme.overrides', '14px')] }],
    },
  ],
});

/**
 * A template on its stage: a browser window with a phone over its corner, on a ground washed in
 * the template's own accent. Pictures where it has them (`screens`), else its first theme drawn.
 * `ground: false` leaves the ground to whatever it sits on (the featured hero has its own).
 */
export function templateStage(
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
      // The wash: the template's accent, from the top, in its own theme.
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
export function templateCard(e = 'template'): SchemaNode {
  return card(openExample(`${e}.id`), [
    templateStage(e),
    body([
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: 'peers' },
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
      text([{ $: includesOf(e) }], { variant: 'footnote', color: 'text-faint', mt: '100', lines: 2 }),
    ]),
  ]);
}

/** A theme drawn in itself: its page, its display face, its ink, its palette and its texture. */
export function themeCard(t = 'theme'): SchemaNode {
  return card(openTheme(`${t}.id`), [
    {
      // The texture a theme carries is drawn over its root's nearest placed box: this one.
      type: 'Column',
      props: { position: 'relative', overflow: 'hidden', aspectRatio: '4 / 3', borderBottom: '1px solid border' },
      children: [
        {
          type: 'Column',
          theme: { $: `${t}.overrides` },
          props: { bg: 'page', color: 'text', height: '100%', px: 'surface', pt: '400', pb: 'surface', gap: 'tight' },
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
        props: { ax: 'between', ay: 'center', gap: 'peers' },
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
    /* pinned: no family: preview stage */ p: '500',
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
        p: '300',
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
        props: { gap: 'related', ay: 'center', mt: '100', minWidth: '0' },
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
        props: { ax: 'between', ay: 'center', gap: 'peers', mt: '100' },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center', minWidth: '0' },
            children: [
              { type: 'Column', props: { width: '8px', height: '8px', r: '100', bg: 'accent', flexShrink: 0 } },
              text([{ $: `${p}.example` }], { variant: 'footnote', color: 'text-muted', truncate: true }),
            ],
          },
          {
            type: 'Row',
            props: { gap: 'tight', flexShrink: 0 },
            children: [
              {
                type: '$each',
                props: { items: { $: `slice(${p}.recordTypes, 0, 2)` }, as: 'kindName' },
                children: [tag({ $: 'kindName' }, { bg: 'accent-soft' })],
              },
            ],
          },
        ],
      },
    ]),
  ]);
}

/** A record type: no picture, its fields. */
export function recordTypeCard(k = 'recordType'): SchemaNode {
  return card(openItem("'recordTypes'", `${k}.id`), [
    body([
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center' },
        children: [
          tileIcon(
            { $: `${k}.icon` },
            { $: `['accent', 'purple', 'teal', 'green', 'orange'][hash(${k}.name, 5)]` },
            'md',
          ),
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
                  gap: 'peers',
                  px: 'item',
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
    props: { gap: 'peers', ay: 'start' },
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
  // The body opens the pack's page and the button below it asks where to add it: two targets side by
  // side, not one inside the other, since a press on the button would reach the card too.
  return {
    type: 'Column',
    props: {
      bg: 'surface',
      border: '1px solid border',
      r: '600',
      overflow: 'hidden',
      height: '100%',
      transition: 'border-color 200',
      hoverProps: { borderColor: 'border-hover' },
    },
    children: [
      {
        type: 'Column',
        props: {
          role: 'link',
          tabindex: 0,
          p: 'surface',
          gap: 'group',
          flex: '1',
          cursor: 'pointer',
          transition: 'background-color 200',
          hoverProps: { bg: 'surface-hover' },
          focusProps: { outline: '2px solid focus' },
          onClick: openItem("'packs'", `${k}.id`),
        },
        children: [
          {
            type: 'Row',
            props: { gap: 'peers', ay: 'center' },
            children: [
              tileIcon({ $: `${k}.icon` }, 'accent', 'md'),
              text([{ $: `${k}.name` }], { tag: 'h3', fontWeight: 'medium' }),
            ],
          },
          text([{ $: `${k}.description` }], { fontSize: '200', color: 'text-muted' }),
          {
            type: 'Column',
            props: { gap: 'peers', flex: '1' },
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
                  then: text([{ $: `'Or: ' + ${k}.otherwise` }], { fontSize: '100', color: 'text-muted', pl: '600' }),
                },
              },
            ],
          },
        ],
      },
      {
        type: 'Column',
        props: { px: 'surface', pb: 'surface' },
        children: [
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
      },
    ],
  };
}

/** The square an item without a picture leads with: its icon, in a tone its name picks. */
const badge = (icon: string, name: string): SchemaNode =>
  tileIcon({ $: icon }, { $: `['accent', 'purple', 'teal', 'green', 'orange'][hash(${name}, 5)]` }, 'md');

/** Where an item comes from, at the foot of its card: an icon and a line. */
const fromLine = (icon: string, line: string): SchemaNode => ({
  type: 'Row',
  props: {
    gap: 'related',
    ay: 'center',
    mt: 'auto',
    /* pinned: no family: space above a card footer line */ pt: '200',
    minWidth: '0',
  },
  children: [
    { type: 'we-icon', props: { name: { $: icon }, size: 'sm', color: 'text-faint' } },
    text([{ $: line }], { variant: 'footnote', color: 'text-muted', truncate: true }),
  ],
});

/**
 * A card led by its icon and name, what it is, and a foot. Opens `onClick` when given. `picture`, where
 * there is one, stands above it all, as a part's does.
 */
function plainCard(x: string, foot: SchemaNode[], onClick?: SchemaProp, picture?: SchemaNode): SchemaNode {
  const inner = body([
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center' },
      children: [badge(`${x}.icon`, `${x}.name`), text([{ $: `${x}.name` }], { fontWeight: 'medium', truncate: true })],
    },
    text([{ $: `${x}.description` }], { fontSize: '200', color: 'text-muted', lines: 3 }),
    ...foot,
  ]);
  const children = picture ? [picture, inner] : [inner];
  return onClick
    ? card(onClick, children, { height: '100%' })
    : {
        type: 'Column',
        props: {
          bg: 'surface',
          border: '1px solid border',
          r: '700',
          overflow: 'hidden',
          minWidth: '0',
          height: '100%',
        },
        children,
      };
}

/**
 * A view: a whole page or slot a space can show. WE's own say so; a module's name the module a
 * space needs on; an example's open the example it is from.
 */
export function viewCard(v = 'view'): SchemaNode {
  return plainCard(
    v,
    [
      fromLine(
        `${v}.exampleId ? ${v}.fromIcon : ${v}.module ? ${v}.module.icon : 'sparkle'`,
        `${v}.exampleId ? 'From ' + ${v}.example : ${v}.module ? 'Uses ' + ${v}.module.name : 'Built into WE'`,
      ),
    ],
    openItem("'views'", `${v}.id`),
    partPicture(v),
  );
}

/** A module: what it does, and what it brings, as the parts and views it publishes. */
export function moduleCard(m = 'module'): SchemaNode {
  return plainCard(
    m,
    [
      {
        type: 'Row',
        props: { gap: 'related', wrap: true, mt: '100' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: `${m}.parts > 0` },
              then: tag({ $: `${m}.parts + ' ' + plural(${m}.parts, 'part', 'parts')` }, { bg: 'accent-soft' }),
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: `${m}.views > 0` },
              then: tag({ $: `${m}.views + ' ' + plural(${m}.views, 'view', 'views')` }, { bg: 'accent-soft' }),
            },
          },
        ],
      },
      fromLine(
        "'check-circle'",
        `${m}.perSpace ? 'In this app: turn it on in a space’s settings' : 'In this app, wherever it is used'`,
      ),
    ],
    openItem("'modules'", `${m}.id`),
  );
}

/** A flow: its steps in order, the record types it moves, and the example it is from. */
export function flowCard(w = 'flow'): SchemaNode {
  return card(openItem("'flows'", `${w}.id`), [
    body([
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center' },
        children: [
          badge("'flow-arrow'", `${w}.name`),
          text([{ $: `${w}.name` }], { fontWeight: 'medium', truncate: true }),
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: `${w}.description` },
          then: text([{ $: `${w}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
        },
      },
      text([{ $: `join(${w}.steps, ' → ')` }], { fontSize: '200', lines: 2 }),
      {
        type: 'Row',
        props: { gap: 'tight', wrap: true },
        children: [
          {
            type: '$each',
            props: { items: { $: `slice(${w}.recordTypes, 0, 3)` }, as: 'moves' },
            children: [tag({ $: 'moves' }, { bg: 'accent-soft' })],
          },
        ],
      },
      fromLine(`${w}.fromIcon`, `'From ' + ${w}.example`),
    ]),
  ]);
}

/** A space's rules, as a set: how many, and the example they are from. Rules are shown, not enforced, yet. */
export function rulesCard(r = 'rules'): SchemaNode {
  return card(openItem("'rules'", `${r}.id`), [
    body([
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center' },
        children: [
          badge("'shield-check'", `${r}.name`),
          text([{ $: `${r}.name + ' rules'` }], { fontWeight: 'medium', truncate: true }),
        ],
      },
      text([{ $: `${r}.description` }], { fontSize: '200', color: 'text-muted', lines: 2 }),
      fromLine(`${r}.fromIcon`, `'From ' + ${r}.example`),
    ]),
  ]);
}
