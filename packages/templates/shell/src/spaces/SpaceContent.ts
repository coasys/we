/**
 * A space's Content area: everything in it, as a tree.
 *
 * ## What the tree is made of
 *
 * The space's records of every kind a person can make there, read once. A record's place in the tree
 * is the link ontology's: what it is part of (`children` / `partOf`) and what it answers (`responses`
 * / `respondsTo`). A record that is neither — a proposal, a chore, a post — is a root; its children and
 * its responses are the rows under it, two levels down, read with it rather than when opened, so a
 * fold opens at once. Nothing here draws a tree a template has not: a record linked some other way (a
 * turn at a chore, by its `chore`) is a root of its own.
 *
 * The places a space is arranged into — its channels, calls and canvases — are not content, so they
 * are left out, as the space tree does.
 *
 * ## The chosen record
 *
 * Choosing a row sets the panel's `local.chosen` (`{ id, entity }`), which the Graph area grows from,
 * so going from one area to the other keeps the record. Widened, the record is shown beside the tree:
 * who wrote it, what it says, and what it is connected to.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  contentAll,
  contentKindLabel,
  contentKindOf,
  contentLevels,
  contentQueries,
  contentRoots,
  contentRow,
  contentTitle,
  type ContentTreeOptions,
  contentUnder,
  kindDisc,
  kindGlyph,
  segmented,
  toggleChip,
  TREE_LEAD,
} from '@we/template-kit';

/** Whether the panel is wide enough for the record to sit beside the tree. The hub's own measure. */
const WIDE = 'surface.width >= 760';

/** The space the panel is showing, as the shared content tree reads it. */
const CONTENT: ContentTreeOptions = { space: 'spaceSettings.currentSpace' };

const QUERIES = contentQueries(CONTENT);

/** Every record the space holds that the tree draws, as an expression — `r` each. */
const ALL = contentAll(CONTENT);

/** The roots: what is neither part of nor an answer to anything but the space itself. */
const ROOTS = contentRoots(CONTENT);

const kindOf = contentKindOf;
const title = contentTitle;
const kindLabel = contentKindLabel;
const under = contentUnder;

/** The first of `values` that holds something: a field left empty is passed over, as a missing one is. */
function firstOf(...values: string[]): string {
  return `first([${values.join(', ')}].filter(v, v))`;
}

/** The search, in lower case. */
const NEEDLE = "lower(local.contentQuery ?? '')";

/** The roots the chips and the search leave. */
const SHOWN = `${ROOTS}.filter(r, (local.contentKind == '' || r.__subjectClass == local.contentKind) && (${NEEDLE} == '' || contains(lower(${title('r')}), ${NEEDLE})))`;

/** How many roots show before "Show more". */
const PAGE = 10;

const row = (r: string, kids?: SchemaNode, nested = true): SchemaNode => contentRow(CONTENT, r, kids, nested);
const levels = (r: string): SchemaNode => contentLevels(CONTENT, r);

/** Choosing a row: the record, and its kind, for the Graph area to grow from. */
const choose: SchemaProp = {
  $setLocal: 'chosen',
  value: {
    $: `{ id: event.detail.value, entity: find(local.contentRecords, { id: event.detail.value }).__subjectClass }`,
  },
};

/** The search and the switch between the tree and a plain list. */
const toolbar: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', width: '100%' },
  children: [
    {
      type: 'we-input',
      props: {
        flex: '1',
        minWidth: '0',
        placeholder: { $: "'Find in ' + (spaceSettings.currentSpace.name ?? 'this space')" },
        value: { $: 'local.contentQuery' },
        onInput: { $setLocal: 'contentQuery', value: { $: 'event.detail' } },
        label: 'Find',
      },
      children: [
        {
          type: 'we-icon',
          slot: 'start',
          props: { name: 'magnifying-glass', color: 'text-faint', mr: '200' },
        },
      ],
    },
    segmented({
      size: 'sm',
      value: { $: 'local.contentView' },
      onChoose: (value) => ({ $setLocal: 'contentView', value }),
      options: [
        { value: 'tree', icon: 'tree-structure', hint: 'As a tree' },
        { value: 'list', icon: 'list-bullets', hint: 'As a list' },
      ],
    }),
  ],
};

/** All, then a chip for each kind the space holds, by how many there are. */
const chips: SchemaNode = {
  type: 'Row',
  props: { gap: '150', wrap: true, width: '100%' },
  children: [
    toggleChip({
      label: { $: `'All · ' + count(${ROOTS})` },
      on: { $: "local.contentKind == ''" },
      onClick: { $setLocal: 'contentKind', value: '' },
    }),
    {
      type: '$each',
      props: { items: { $: `distinct(${ROOTS}.map(r, r.__subjectClass))` }, as: 'k' },
      children: [
        toggleChip({
          label: { $: `find(recordTypes.kinds, { value: k }).label ?? k` },
          on: { $: 'local.contentKind == k' },
          onClick: { $setLocal: 'contentKind', value: { $: "local.contentKind == k ? '' : k" } },
        }),
      ],
    },
  ],
};

/** The tree, or the same roots as a flat list, and the press that shows more. */
const listing: SchemaNode = {
  type: 'Column',
  props: {
    gap: '0',
    p: '150',
    r: '550',
    bg: 'surface',
    border: '1px solid border',
    width: '100%',
    minWidth: '0',
  },
  children: [
    {
      type: 'we-tree',
      props: {
        label: 'Content',
        lead: TREE_LEAD,
        fontSize: '0.78125rem',
        selected: { $: "local.chosen.id ?? ''" },
        onSelect: choose,
      },
      children: [
        {
          type: '$each',
          props: { items: { $: `${SHOWN}.slice(0, local.contentShown)` }, as: 'r' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: "local.contentView == 'list'" },
                then: row('r', undefined, false),
                else: levels('r'),
              },
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN}) > local.contentShown` },
        then: {
          type: 'we-button',
          props: {
            variant: 'bare',
            color: 'accent-text',
            fontSize: '100',
            px: '200',
            height: '2rem',
            ax: 'start',
            onClick: { $setLocal: 'contentShown', value: { $: `local.contentShown + ${PAGE * 5}` } },
          },
          children: [{ $: `'Show ' + (count(${SHOWN}) - local.contentShown) + ' more'` }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN}) == 0` },
        then: {
          type: 'we-text',
          props: { fontSize: '200', color: 'text-muted', p: '300' },
          children: [{ $: `${NEEDLE} != '' ? 'Nothing here is called that.' : 'Nothing in this space yet.'` }],
        },
      },
    },
  ],
};

/** The chosen record, wherever in the tree it is. */
const CHOSEN = 'find(local.contentRecords, { id: local.chosen.id })';

/** Who wrote it, as the space knows them. */
const AUTHOR = `find(identity.profiles, { did: ${CHOSEN}.author })`;

/** What to call them. */
const AUTHOR_NAME = `(${AUTHOR}.displayName ?? trim((${AUTHOR}.firstName ?? '') + ' ' + (${AUTHOR}.lastName ?? '')))`;

/** What it answers or is part of. */
const ABOVE = `find(local.contentRecords, { id: ${CHOSEN}.respondsTo ?? ${CHOSEN}.partOf })`;

/** A connected record, as a row: its kind's tile, its name, and how it is connected. */
const connected = (r: string, how: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    width: '100%',
    gap: 'related',
    ay: 'center',
    py: '150',
    px: '100',
    borderTop: '1px solid border',
    onClick: { $setLocal: 'chosen', value: { $: `{ id: ${r}.id, entity: ${r}.__subjectClass }` } },
  },
  children: [
    {
      type: 'Column',
      props: {
        width: TREE_LEAD,
        height: TREE_LEAD,
        r: '30%',
        ax: 'center',
        ay: 'center',
        flexShrink: '0',
        bg: { $: kindDisc(`${r}.__subjectClass`) },
      },
      children: [
        {
          type: 'we-icon',
          props: {
            name: { $: `${kindOf(r)}.icon ?? 'file'` },
            size: 'xs',
            color: { $: kindGlyph(`${r}.__subjectClass`) },
          },
        },
      ],
    },
    {
      type: 'we-text',
      props: { flex: '1', minWidth: '0', truncate: true, fontSize: '200', ax: 'start' },
      children: [{ $: title(r) }],
    },
    { type: 'we-text', props: { fontSize: '100', color: 'text-faint', flexShrink: '0' }, children: [how] },
  ],
});

/** The chosen record beside the tree, widened. */
const inspector: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: CHOSEN },
    then: {
      type: 'Column',
      props: { gap: '250', p: '400', r: '550', bg: 'surface', border: '1px solid border', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: '250', ay: 'center' },
          children: [
            {
              type: 'we-avatar',
              props: {
                size: 'sm',
                hash: { $: `${CHOSEN}.author` },
                initials: { $: AUTHOR_NAME },
                image: { $: `${AUTHOR}.avatar ?? ''` },
              },
            },
            {
              type: 'Column',
              props: { gap: '0', flex: '1', minWidth: '0' },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: '200', fontWeight: 'semibold', truncate: true },
                  children: [{ $: `${AUTHOR_NAME} != '' ? ${AUTHOR_NAME} : 'Someone'` }],
                },
                {
                  type: 'Row',
                  props: { gap: 'tight', ay: 'center', minWidth: '0' },
                  children: [
                    {
                      type: 'we-text',
                      props: { fontSize: '100', color: 'text-muted', flexShrink: '0' },
                      children: [{ $: `${kindLabel(CHOSEN)} + ' ·'` }],
                    },
                    {
                      type: 'we-timestamp',
                      props: {
                        value: { $: `${CHOSEN}.createdAt` },
                        relative: true,
                        fontSize: '100',
                        color: 'text-muted',
                      },
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: ABOVE },
                        then: {
                          type: 'we-text',
                          props: { fontSize: '100', color: 'text-muted', truncate: true },
                          children: [{ $: `'· in “' + ${title(ABOVE)} + '”'` }],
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
          type: 'we-text',
          props: { fontSize: '200', lineHeight: '1.55' },
          children: [
            {
              $: firstOf(
                `${CHOSEN}[recordTypes.displays[${CHOSEN}.__subjectClass].summary]`,
                `${CHOSEN}.details`,
                `${CHOSEN}.textContent`,
                title(CHOSEN),
              ),
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `(${CHOSEN}.$replies ?? 0) > 0` },
            then: {
              type: 'Row',
              props: { gap: 'tight', ay: 'center', color: 'text-muted' },
              children: [
                { type: 'we-icon', props: { name: 'chat-teardrop-text', size: 'xs' } },
                {
                  type: 'we-text',
                  props: { fontSize: '100', color: 'text-muted' },
                  children: [{ $: `${CHOSEN}.$replies + (${CHOSEN}.$replies == 1 ? ' reply' : ' replies')` }],
                },
              ],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: `${ABOVE} || count(${under(CHOSEN)}) > 0` },
            then: {
              type: 'Column',
              props: {
                gap: '0',
                borderTop: '1px solid border',
                /* pinned: no family: space under a divider */ pt: '200',
              },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: '100', color: 'text-muted', pb: '100' },
                  children: ['Connected'],
                },
                {
                  type: '$if',
                  props: { condition: { $: ABOVE }, then: connected(ABOVE, 'came out of') },
                },
                {
                  type: '$each',
                  props: { items: { $: `${under(CHOSEN)}.slice(0, 5)` }, as: 'c' },
                  children: [connected('c', 'led to')],
                },
              ],
            },
          },
        },
      ],
    },
    else: {
      type: 'Column',
      props: { p: '400', r: '550', border: '1px dashed border', ax: 'center', ay: 'center', minHeight: '8rem' },
      children: [
        {
          type: 'we-text',
          props: { fontSize: '200', color: 'text-muted', textAlign: 'center' },
          children: ['Choose something to see it here.'],
        },
      ],
    },
  },
};

/** The Content area: the search, the kinds, and the tree — with the chosen record beside it, widened. */
export const spaceContentSection: SchemaNode = {
  type: 'Column',
  props: { gap: '250', width: '100%' },
  $localState: {
    contentQuery: { type: 'string', initial: '' },
    contentView: { type: 'string', initial: 'tree' },
    // contentKind is the panel's (`SpaceHub`), so another area can open Content on one record type.
    contentShown: { type: 'number', initial: PAGE },
    contentOpen: { type: 'array', initial: [] },
  },
  children: [
    toolbar,
    chips,
    {
      type: '$if',
      props: {
        condition: { $: WIDE },
        then: {
          type: 'Grid',
          props: { template: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 'peers', ay: 'start', width: '100%' },
          children: [listing, inspector],
        },
        else: listing,
      },
    },
  ],
};

/**
 * The reading the area draws from, declared by the panel rather than the area so the hub's Content
 * tile counts the same records the tree lists.
 */
export const CONTENT_QUERIES = QUERIES;

/** How many records the space holds, for the Content tile. */
export const CONTENT_COUNT = `count(${ALL})`;
