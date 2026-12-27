/**
 * The Built in source (still `examples` in its routes): WE's own designs, browsed by what they are, who they suit and how they feel.
 *
 * One page, the library's shelves (`../shelves.ts`) and All. Chips narrow every shelf at
 * once, because everything in an example carries the example's labels; within a facet any chip
 * matches, across facets all of them must. The shelf, the chips and the search are in the address,
 * so a filtered view can be linked to and Back undoes a chip.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { spaceChecklist } from '../../BundlePrompt.schema.ts';
import { shelfOf } from '../shelves';
import {
  flowCard,
  moduleCard,
  openExample,
  packCard,
  partCard,
  recordTypeCard,
  rulesCard,
  templateCard,
  templateStage,
  themeCard,
  viewCard,
} from './cards';
import {
  CONTROLS,
  FACET_LABEL,
  FACETS,
  facetValues,
  FILTERED,
  IN_VIEW,
  type Shelf,
  SHELVES,
  shown,
  SHOWN_COUNT,
  themesOf,
  withLibrary,
} from './library';
import { libraryHeader, MEASURE, sectionHead, shelfTab, STRIP, tags } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const SHELF_TABS: Array<[string, string, string]> = [
  ['all', 'All', ''],
  ...SHELVES.map((key): [string, string, string] => [key, shelfOf(key).label, `count(lib.${key})`]),
];

const header = libraryHeader({
  subtitle: 'What this app is built with: designs to learn from, borrow, or start a space with.',
  placeholder: 'Search built in, labels, record types…',
  onExamples: true,
  tabs: SHELF_TABS.map(([key, label, count]) =>
    shelfTab({ label, count, selected: `local.show == '${key}'`, onClick: { $setLocal: 'show', value: key } }),
  ),
});

/* ------------------------------------------------------------------------------------------------
   Filters
   ------------------------------------------------------------------------------------------------ */

/**
 * A filter's button: quiet until it is open or has something chosen, so a row of five reads as one
 * line of choices rather than five boxes. A caret pointing on turns down while its chips are open.
 */
function facetButton(facet: (typeof FACETS)[number]): SchemaNode {
  const open = `local.facet == '${facet}'`;
  return {
    type: 'we-button',
    props: {
      variant: { $: `${open} || count(local.${facet}) > 0 ? 'soft' : 'ghost'` },
      size: 'sm',
      r: 'pill',
      flexShrink: 0,
      'aria-expanded': { $: open },
      onClick: { $setLocal: 'facet', value: { $: `${open} ? '' : '${facet}'` } },
    },
    children: [
      FACET_LABEL[facet],
      {
        type: '$if',
        props: {
          condition: { $: `count(local.${facet}) > 0` },
          then: {
            type: 'we-badge',
            props: { variant: 'solid', tone: 'accent', size: 'sm', r: 'full' },
            children: [{ $: `count(local.${facet})` }],
          },
        },
      },
      { type: 'we-icon', props: { name: { $: `${open} ? 'caret-down' : 'caret-right'` }, slot: 'end' } },
    ],
  };
}

function chipTray(facet: (typeof FACETS)[number]): SchemaNode {
  const pressed = `chip.value in local.${facet}`;
  return {
    type: '$if',
    props: {
      condition: { $: `local.facet == '${facet}'` },
      then: {
        type: 'Row',
        props: { gap: 'related', ay: 'center', ...STRIP },
        children: [
          text([FACET_LABEL[facet]], { variant: 'overline', color: 'text-faint', mr: '100', flexShrink: 0 }),
          {
            type: '$each',
            // A value nothing would show is left out, unless it is pressed: it can still be let go of.
            props: {
              items: { $: `${facetValues(facet)}.filter(chip, chip.n > 0 || chip.value in local.${facet})` },
              as: 'chip',
            },
            children: [
              {
                type: 'Row',
                props: {
                  role: 'button',
                  tabindex: 0,
                  'aria-pressed': { $: pressed },
                  gap: 'tight',
                  ay: 'center',
                  height: '28px',
                  /* pinned: no family: pill chip inset */ px: '300',
                  r: 'pill',
                  flexShrink: 0,
                  cursor: 'pointer',
                  bg: { $: `${pressed} ? 'selected' : 'item-hover'` },
                  color: { $: `${pressed} ? 'on-selected' : 'text'` },
                  border: { $: `${pressed} ? '1px solid accent' : '1px solid transparent'` },
                  hoverProps: { borderColor: 'border-hover' },
                  onClick: { $toggleLocalIn: facet, value: { $: 'chip.value' } },
                },
                children: [
                  {
                    type: '$if',
                    props: {
                      condition: { $: pressed },
                      then: { type: 'we-icon', props: { name: 'check', size: 'xs' } },
                    },
                  },
                  text([{ $: 'chip.value' }], { fontSize: '200', textTransform: 'capitalize', whiteSpace: 'nowrap' }),
                  text([{ $: 'chip.n' }], {
                    fontSize: '100',
                    color: { $: `${pressed} ? 'on-selected' : 'text-faint'` },
                  }),
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/** The chips pressed, each one a way to let go of it, and a way to let go of them all. */
const activeFilters: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: FILTERED },
    then: {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true },
      children: [
        ...FACETS.map((facet): SchemaNode => ({
          type: '$each',
          props: { items: { $: `local.${facet}` }, as: 'chosen' },
          children: [
            {
              type: 'Row',
              props: {
                role: 'button',
                tabindex: 0,
                gap: 'tight',
                ay: 'center',
                height: '28px',
                /* pinned: no family: pill chip inset */ pl: '300',
                pr: '200',
                r: 'pill',
                cursor: 'pointer',
                bg: 'accent-soft',
                color: 'accent-text',
                border: '1px solid accent',
                hoverProps: { bg: 'selected' },
                'aria-label': { $: `'Remove ${FACET_LABEL[facet]}: ' + chosen` },
                onClick: { $toggleLocalIn: facet, value: { $: 'chosen' } },
              },
              children: [
                text([`${FACET_LABEL[facet]}: `], { fontSize: '200', whiteSpace: 'nowrap' }),
                text([{ $: 'chosen' }], { fontSize: '200', whiteSpace: 'nowrap', textTransform: 'capitalize' }),
                { type: 'we-icon', props: { name: 'x', size: 'xs' } },
              ],
            },
          ],
        })),
        {
          type: '$if',
          props: {
            condition: { $: "local.q != ''" },
            then: {
              type: 'Row',
              props: {
                gap: 'tight',
                ay: 'center',
                height: '28px',
                /* pinned: no family: pill chip inset */ pl: '300',
                pr: '200',
                r: 'pill',
                cursor: 'pointer',
                bg: 'accent-soft',
                color: 'accent-text',
                border: '1px solid accent',
                onClick: { $setLocal: 'q', value: '' },
              },
              children: [
                text([{ $: "'“' + local.q + '”'" }], { fontSize: '200', whiteSpace: 'nowrap' }),
                { type: 'we-icon', props: { name: 'x', size: 'xs' } },
              ],
            },
          },
        },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            tone: 'accent',
            onClick: [...FACETS.map((f) => ({ $setLocal: f, value: [] })), { $setLocal: 'q', value: '' }],
          },
          children: ['Clear all'],
        },
      ],
    },
  },
};

const filterBar: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', flex: '1', minWidth: '0', ...STRIP },
          children: [
            text(['Filter'], { variant: 'overline', color: 'text-faint', mr: '100', flexShrink: 0 }),
            ...FACETS.map(facetButton),
          ],
        },
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', flexShrink: 0, display: 'none', smUpProps: { display: 'flex' } },
          children: [
            text(
              [
                {
                  $: `${FILTERED} ? ${SHOWN_COUNT} + ' of ' + count(${IN_VIEW}) : count(${IN_VIEW}) + ' ' + plural(count(${IN_VIEW}), 'thing', 'things')`,
                },
              ],
              {
                fontSize: '200',
                color: 'text-faint',
              },
            ),
          ],
        },
      ],
    },
    ...FACETS.map(chipTray),
    activeFilters,
  ],
};

/* ------------------------------------------------------------------------------------------------
   The featured template
   ------------------------------------------------------------------------------------------------ */

const insideCount = (icon: string, count: string, one: string, many: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'tight', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: icon, size: 'sm', color: 'text-muted' } },
    text([{ $: count }], { fontSize: '200', fontWeight: 'semibold' }),
    text([{ $: `plural(${count}, '${one}', '${many}')` }], { fontSize: '200', color: 'text-muted' }),
  ],
});

const HERO_COUNT = 'count(lib.templates)';

/**
 * A step through the featured templates: a round button across the hero's edge, on a side that
 * has another to show.
 */
const heroArrow = (side: 'left' | 'right'): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: side === 'left' ? 'local.hero > 0' : `local.hero < ${HERO_COUNT} - 1` },
    then: {
      type: 'Column',
      props: {
        role: 'button',
        tabindex: 0,
        'aria-label': side === 'left' ? 'Previous template' : 'Next template',
        position: 'absolute',
        top: 'calc(50% - 22px)',
        [side]: '-22px',
        width: '44px',
        height: '44px',
        r: 'pill',
        ax: 'center',
        ay: 'center',
        bg: 'surface',
        border: '1px solid border',
        shadow: 'md',
        cursor: 'pointer',
        color: 'text',
        hoverProps: { bg: 'surface-raised' },
        transition: 'background-color 150',
        onClick: { $setLocal: 'hero', value: { $: side === 'left' ? 'local.hero - 1' : 'local.hero + 1' } },
      },
      children: [{ type: 'we-icon', props: { name: side === 'left' ? 'caret-left' : 'caret-right', size: 'sm' } }],
    },
  },
});

/**
 * Where the hero is among the featured templates, centred under it: a dot for each to jump to,
 * and the count to read. Past ten the dots stop telling them apart, so only the count is left.
 */
const heroPager: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${HERO_COUNT} > 1` },
    then: {
      type: 'Row',
      // Positioned, as the grid above it is, so the grid's padding is not drawn over it.
      props: {
        position: 'relative',
        ax: 'center',
        /* pinned: no family: space under the pager */ pb: '500',
        mt: '-200',
      },
      children: [
        {
          type: 'Row',
          props: {
            gap: 'peers',
            ay: 'center',
            /* pinned: no family: floating pill inset */ px: '400',
            /* pinned: no family: floating pill inset */ py: '200',
            r: 'pill',
            bg: 'surface',
            border: '1px solid border',
            shadow: 'sm',
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `${HERO_COUNT} <= 10` },
                then: {
                  type: 'Row',
                  props: { gap: '0', ay: 'center' },
                  children: [
                    {
                      type: '$each',
                      props: { items: { $: 'lib.templates' }, as: 'pager' },
                      children: [
                        {
                          // The dot drawn inside a larger target, so a press needs no aim.
                          type: 'Column',
                          props: {
                            role: 'button',
                            tabindex: 0,
                            'aria-label': { $: "'Show ' + pager.name" },
                            'aria-current': { $: "pager.id == featured.id ? 'true' : 'false'" },
                            p: '100',
                            cursor: 'pointer',
                            onClick: { $setLocal: 'hero', value: { $: 'index' } },
                          },
                          children: [
                            {
                              type: 'Column',
                              props: {
                                height: '8px',
                                width: { $: "pager.id == featured.id ? '24px' : '8px'" },
                                r: 'pill',
                                bg: { $: "pager.id == featured.id ? 'accent' : 'border-strong'" },
                                transition: 'width 200, background-color 200',
                              },
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: `${HERO_COUNT} <= 10` },
                then: { type: 'Column', props: { width: '1px', height: '16px', bg: 'border' } },
              },
            },
            {
              type: 'Row',
              props: { gap: 'tight', ay: 'baseline', 'aria-live': 'polite' },
              children: [
                text([{ $: 'local.hero + 1' }], {
                  fontSize: '200',
                  fontWeight: 'semibold',
                  fontVariantNumeric: 'tabular-nums',
                }),
                text([{ $: `'/ ' + ${HERO_COUNT}` }], {
                  fontSize: '200',
                  color: 'text-muted',
                  fontVariantNumeric: 'tabular-nums',
                }),
              ],
            },
          ],
        },
      ],
    },
  },
};

/** The template the source opens on, larger, with what is inside it counted. */
const hero: SchemaNode = {
  type: '$single',
  props: { item: { $: 'lib.templates[local.hero] ?? first(lib.templates)' }, as: 'featured' },
  children: [
    {
      // The card clips its own ground; the arrows sit across its edge, so they live outside it.
      type: 'Column',
      props: { position: 'relative', mb: '700' },
      children: [
        {
          type: 'Column',
          props: {
            position: 'relative',
            bg: 'surface',
            border: '1px solid border',
            r: '800',
            overflow: 'hidden',
          },
          children: [
            {
              type: 'Column',
              theme: {
                $: `${'first(concat(featured.bundle.themes, featured.bundle.theme ? [featured.bundle.theme] : []))'}.overrides`,
              },
              props: {
                position: 'absolute',
                top: '0',
                left: '0',
                width: '100%',
                height: '100%',
                bgImage:
                  'radial-gradient(90% 120% at 0% 0%, color-mix(in oklch, accent 14%, transparent), transparent 65%), radial-gradient(80% 100% at 100% 100%, color-mix(in oklch, accent 8%, transparent), transparent 60%)',
              },
            },
            {
              type: 'Grid',
              props: {
                position: 'relative',
                template: { $: "surface.tier == 'lg' ? '1.35fr 1fr' : '1fr'" },
                gap: '600',
                p: '400',
                smUpProps: { p: '700', gap: '700' },
                ay: 'center',
              },
              children: [
                {
                  type: 'Column',
                  props: { gap: 'region' },
                  children: [templateStage('featured', { aspect: '16 / 10.5', ground: false })],
                },
                {
                  type: 'Column',
                  props: { gap: 'group', minWidth: '0' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center', color: 'accent-text' },
                      children: [
                        { type: 'we-icon', props: { name: 'sparkle', size: 'sm' } },
                        text(['Featured template'], { variant: 'overline' }),
                      ],
                    },
                    text([{ $: 'featured.name' }], {
                      tag: 'h2',
                      fontSize: '700',
                      smUpProps: { fontSize: '800' },
                      fontWeight: 'medium',
                      letterSpacing: 'tight',
                      lineHeight: 'tight',
                    }),
                    text([{ $: 'featured.description' }], {
                      fontSize: '300',
                      smUpProps: { fontSize: '400' },
                      lineHeight: 'snug',
                    }),
                    {
                      type: 'Column',
                      props: { display: 'none', smUpProps: { display: 'flex' } },
                      children: [
                        text([{ $: "first(split(featured.note, '\\n\\n'))" }], {
                          fontSize: '200',
                          color: 'text-muted',
                          lines: 3,
                        }),
                      ],
                    },
                    tags('concat(featured.labels.archetype, featured.labels.mood, [featured.labels.density])'),
                    {
                      type: 'Row',
                      props: { gap: 'region', wrap: true },
                      children: [
                        insideCount('palette', `count(${themesOf('featured')})`, 'theme', 'themes'),
                        insideCount('puzzle-piece', 'count(featured.parts)', 'part', 'parts'),
                        insideCount(
                          'database',
                          'count(concat(featured.bundle.recordTypes))',
                          'record type',
                          'record types',
                        ),
                        insideCount(
                          'browsers',
                          "count(distinct(featured.screens.filter(s, s.device == 'desktop').map(s, s.route)))",
                          'page',
                          'pages',
                        ),
                      ],
                    },
                    {
                      type: 'Row',
                      props: { gap: 'peers', mt: '200', wrap: true },
                      children: [
                        {
                          type: 'we-button',
                          props: { variant: 'solid', onClick: openExample('featured.id') },
                          children: [{ type: 'we-icon', props: { name: 'eye', slot: 'start' } }, 'Look inside'],
                        },
                        {
                          type: 'we-button',
                          props: {
                            variant: 'outline',
                            loading: { $: "weApp.bundles.marketplaceLoading == 'example-install:' + featured.id" },
                            onClick: { $invoke: 'weApp.bundles.installExample', args: [{ $: 'featured.id' }] },
                          },
                          children: [{ type: 'we-icon', props: { name: 'download-simple', slot: 'start' } }, 'Install'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            heroPager,
          ],
        },
        heroArrow('left'),
        heroArrow('right'),
      ],
    },
  ],
};

/* ------------------------------------------------------------------------------------------------
   Shelves
   ------------------------------------------------------------------------------------------------ */

const FOUR = "surface.tier == 'lg' ? 4 : surface.tier == 'md' ? 3 : 2";
const THREE = "surface.tier == 'lg' ? 3 : surface.tier == 'base' ? 1 : 2";

/** How each shelf is drawn here: its card and grid. Its name, icon and subtitle are the library's. */
const DRAWN: Record<Shelf, { card: SchemaNode; as: string; columns: string; preview: number; subtitle?: string }> = {
  templates: { card: templateCard('template'), as: 'template', columns: THREE, preview: 3 },
  views: { card: viewCard('view'), as: 'view', columns: FOUR, preview: 4 },
  parts: { card: partCard('part'), as: 'part', columns: FOUR, preview: 4 },
  modules: { card: moduleCard('module'), as: 'module', columns: FOUR, preview: 4 },
  themes: {
    card: themeCard('theme'),
    as: 'theme',
    columns: FOUR,
    preview: 4,
    subtitle: 'Fonts, colours and textures, drawn in themselves.',
  },
  recordTypes: {
    card: recordTypeCard('recordType'),
    as: 'recordType',
    columns: "surface.tier == 'lg' ? 4 : surface.tier == 'md' ? 3 : surface.tier == 'sm' ? 2 : 1",
    preview: 4,
  },
  flows: { card: flowCard('flow'), as: 'flow', columns: THREE, preview: 3 },
  rules: { card: rulesCard('rules'), as: 'rules', columns: FOUR, preview: 4 },
  packs: { card: packCard('pack'), as: 'pack', columns: THREE, preview: 3 },
};

const SECTIONS = Object.fromEntries(
  SHELVES.map((key) => {
    const { icon, label, subtitle } = shelfOf(key);
    return [key, { icon, title: label, ...DRAWN[key], subtitle: DRAWN[key].subtitle ?? subtitle }];
  }),
) as Record<Shelf, (typeof DRAWN)[Shelf] & { icon: string; title: string; subtitle: string }>;

/** A shelf's cards in its grid. */
function grid(s: (typeof SECTIONS)[Shelf], items: string): SchemaNode {
  return {
    type: 'Grid',
    props: { columns: { $: s.columns }, gap: 'group', smUpProps: { gap: 'region' }, width: '100%' },
    children: [{ type: '$each', props: { items: { $: items }, as: s.as }, children: [s.card] }],
  };
}

/**
 * The Parts shelf: its first few under "All", and on its own tab grouped by where each part is from:
 * each example, whose parts are pieces of its design to copy, then the modules that publish parts,
 * whose parts a space with that module on can place, and last the controls, which are for a layout
 * of somebody's own and show little in a picture.
 */
function partsBody(items: string): SchemaNode {
  const s = SECTIONS.parts;
  const groups =
    `concat(distinct(${items}.filter(x, x.group != '${CONTROLS}').map(x, x.group)), ` +
    `distinct(${items}.filter(x, x.group == '${CONTROLS}').map(x, x.group)))`;
  const inGroup = `${items}.filter(x, x.group == group)`;
  return {
    type: '$if',
    props: {
      condition: { $: "local.show == 'all'" },
      then: grid(s, `slice(${items}, 0, ${s.preview})`),
      else: {
        type: 'Column',
        props: { gap: '700', width: '100%' },
        children: [
          {
            type: '$each',
            props: { items: { $: groups }, as: 'group' },
            children: [
              {
                type: 'Column',
                props: { gap: 'group', width: '100%' },
                children: [
                  {
                    type: 'Row',
                    props: { gap: 'related', ay: 'center' },
                    children: [
                      {
                        type: 'we-icon',
                        props: {
                          name: { $: `group == '${CONTROLS}' ? 'faders' : first(${inGroup}).fromIcon` },
                          color: 'text-faint',
                        },
                      },
                      text([{ $: 'group' }], { tag: 'h3', fontSize: '300', fontWeight: 'medium', color: 'text' }),
                      text(
                        [
                          {
                            $: `group == '${CONTROLS}' ? 'Buttons, meters and statuses for a layout of your own' : first(${inGroup}).module ? 'Module' : 'Example'`,
                          },
                        ],
                        {
                          variant: 'footnote',
                          color: 'text-faint',
                        },
                      ),
                      text([{ $: `count(${inGroup})` }], { variant: 'footnote', color: 'text-faint', ml: 'auto' }),
                    ],
                  },
                  grid(s, inGroup),
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/** The packs on their own tab, under what each pack is about. */
function packsBody(items: string): SchemaNode {
  const s = SECTIONS.packs;
  return {
    type: '$if',
    props: {
      condition: { $: "local.show == 'all'" },
      then: grid(s, `slice(${items}, 0, ${s.preview})`),
      else: {
        type: 'Column',
        props: { gap: '700', width: '100%' },
        children: [
          // Said here because a way to decide reads like a rule, and a role like a permission.
          text(
            [
              'A pack adds words and steps, and changes nothing a space has. Roles start with nobody in them and allow nothing yet: a space’s rules about who may do what are shown, but not enforced.',
            ],
            { fontSize: '200', color: 'text-muted', maxWidth: '68ch' },
          ),
          {
            type: '$each',
            props: { items: { $: `distinct(${items}.map(x, x.group))` }, as: 'group' },
            children: [
              {
                type: 'Column',
                props: { gap: 'group', width: '100%' },
                children: [
                  text([{ $: 'group' }], { tag: 'h3', fontSize: '300', fontWeight: 'medium', color: 'text' }),
                  grid(s, `${items}.filter(x, x.group == group)`),
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/** Which spaces the pack pressed goes into. An app's own set-up picker is drawn in Settings. */
const packPicker: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.bundles.setUpPicker.pack' },
    then: {
      type: 'we-modal',
      props: { size: 'sm', close: { $invoke: 'weApp.bundles.closeSetUp' } },
      children: [
        {
          type: 'we-text',
          slot: 'header',
          props: { variant: 'heading-sm', tag: 'h2' },
          children: [{ $: '`Add “${weApp.bundles.setUpPicker.name}”`' }],
        },
        spaceChecklist(
          ['Each space you tick gets what it does not have yet, for everyone in it. Nothing there changes.'],
          { pack: true },
        ),
        {
          type: 'Row',
          slot: 'footer',
          props: { ax: 'end', gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: { variant: 'ghost', onClick: { $invoke: 'weApp.bundles.closeSetUp' } },
              children: ['Cancel'],
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                disabled: { $: '!weApp.bundles.spaceChoices.exists(c, c.chosen)' },
                loading: { $: 'weApp.bundles.busy' },
                onClick: { $invoke: 'weApp.bundles.confirmSetUp' },
              },
              children: ['Add'],
            },
          ],
        },
      ],
    },
  },
};

/** One shelf as a section: all of it on its own tab, its first few under "All". */
function section(shelf: Shelf): SchemaNode {
  const s = SECTIONS[shelf];
  const items = shown(shelf);
  return {
    type: '$if',
    props: {
      condition: { $: `(local.show == 'all' || local.show == '${shelf}') && count(${items}) > 0` },
      then: {
        type: 'Column',
        props: { mb: '700' },
        children: [
          sectionHead({
            icon: s.icon,
            title: s.title,
            subtitle: s.subtitle,
            seeAll: { shelf, count: `count(${items})`, when: `local.show == 'all' && count(${items}) > ${s.preview}` },
          }),
          shelf === 'parts'
            ? partsBody(items)
            : shelf === 'packs'
              ? packsBody(items)
              : grid(s, `local.show == 'all' ? slice(${items}, 0, ${s.preview}) : ${items}`),
        ],
      },
    },
  };
}

/** What an open shelf says when this app's examples have nothing on it, before any chip is pressed. */
const EMPTY_SHELF: Partial<Record<Shelf, string>> = {
  modules: 'This app runs no modules a space can turn on.',
  rules: 'None of the examples comes with rules yet. A space’s rules are set in its settings, under People.',
  flows: 'None of the examples comes with a flow yet.',
};

function emptyShelf(shelf: Shelf): SchemaNode {
  const { icon, title: label } = SECTIONS[shelf];
  return {
    type: '$if',
    props: {
      condition: { $: `local.show == '${shelf}' && count(lib.${shelf}) == 0 && !(${FILTERED})` },
      then: gatePrompt({
        icon,
        iconColor: 'text-faint',
        title: `No ${label.toLowerCase()} here yet`,
        body: EMPTY_SHELF[shelf] ?? `None of the examples has ${label.toLowerCase()} yet.`,
        fill: false,
        gap: 'peers',
        bodyWidth: '360px',
      }),
    },
  };
}

const nothingMatches = gatePrompt({
  icon: 'magnifying-glass',
  iconColor: 'text-faint',
  title: 'Nothing here matches',
  body: 'Let go of a chip or two, or clear the search, to see more.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        onClick: [...FACETS.map((f) => ({ $setLocal: f, value: [] })), { $setLocal: 'q', value: '' }],
      },
      children: ['Clear all'],
    },
  ],
});

const noExamples = gatePrompt({
  icon: 'sparkle',
  iconColor: 'text-faint',
  title: 'Nothing built in here yet',
  body: 'This version of the app ships without built-in designs.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
});

const content: SchemaNode = {
  type: 'Column',
  props: {
    px: 'gutter',
    /* pinned: no family: page body vertical inset */ py: '500',
    smUpProps: { px: '600', py: '600' },
  },
  children: [
    {
      type: 'Column',
      props: { ...MEASURE, gap: '0' },
      children: [
        // Packs carry no labels: every chip would leave none of them.
        {
          type: '$if',
          props: {
            condition: { $: "local.show != 'packs'" },
            then: { type: 'Column', props: { mb: '600' }, children: [filterBar] },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: "local.show == 'all' && !(" + FILTERED + ') && count(lib.templates) > 0' },
            then: hero,
          },
        },
        ...SHELVES.map(section),
        {
          type: '$if',
          props: {
            condition: { $: `count(lib.templates) > 0 && ${SHOWN_COUNT} == 0 && (${FILTERED})` },
            then: nothingMatches,
          },
        },
        ...SHELVES.map(emptyShelf),
        {
          type: '$if',
          props: {
            condition: {
              $: `local.show == 'all' && count(lib.templates) > 0 && ${SHOWN_COUNT} == 0 && !(${FILTERED})`,
            },
            then: nothingMatches,
          },
        },
      ],
    },
  ],
};

export const examplesBrowseRoute: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: {
    show: { type: 'string', initial: 'all', syncParam: 'show' },
    q: { type: 'string', initial: '', syncParam: 'q' },
    // Every filter closed until it is asked for: the chips are a choice, not the page's opening view.
    facet: { type: 'string', initial: '' },
    hero: { type: 'number', initial: 0 },
    ...Object.fromEntries(FACETS.map((f) => [f, { type: 'array', initial: [], syncParam: f }])),
  },
  children: [
    withLibrary([
      header,
      {
        type: '$if',
        props: {
          condition: { $: 'count(weApp.bundles.examples) == 0' },
          then: { type: 'Column', props: { p: '700' }, children: [noExamples] },
          else: content,
        },
      },
      packPicker,
    ]),
  ],
};
