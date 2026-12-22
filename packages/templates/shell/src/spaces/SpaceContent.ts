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
import { KIND_STYLES_QUERY, kindDisc, kindGlyph, segmented, toggleChip, TREE_LEAD, treeRow } from '@we/template-kit';

/** Whether the panel is wide enough for the record to sit beside the tree. The hub's own measure. */
const WIDE = 'surface.width >= 760';

/** The kinds the tree lists, by entity name: what a person can make here, and the space's own posts. */
const KINDS = "distinct(concat(recordTypes.creatable.map(k, k.value), ['CollectionBlock']))";

/** One level of what hangs under a record, with how many replies each has. */
const UNDER = { $replies: { from: 'responses', count: true }, $parts: { from: 'children', count: true } };

const QUERIES = {
  typeStyles: KIND_STYLES_QUERY,
  contentRecords: {
    entity: { $: KINDS },
    include: {
      ...UNDER,
      children: { include: { ...UNDER, children: { include: UNDER }, responses: { include: UNDER } } },
      responses: { include: { ...UNDER, children: { include: UNDER }, responses: { include: UNDER } } },
    },
    order: { createdAt: 'desc' },
    limit: 300,
    subscribe: true,
    when: { $: 'spaceSettings.currentSpace.id' },
  },
};

/** A space's places, which arrange its content rather than being some. */
const PLACE_KINDS = "['call', 'channel', 'board', 'canvas']";

/** Every record the space holds that the tree draws, as an expression — `r` each. */
const ALL = `local.contentRecords.filter(r, r.id != spaceSettings.currentSpace.root && !(r.kind in ${PLACE_KINDS}))`;

/** The roots: what is neither part of nor an answer to anything but the space itself. */
const ROOTS = `${ALL}.filter(r, !r.respondsTo && (!r.partOf || r.partOf == spaceSettings.currentSpace.root))`;

/** The search, in lower case. */
const NEEDLE = "lower(local.contentQuery ?? '')";

/** The roots the chips and the search leave. */
const SHOWN = `${ROOTS}.filter(r, (local.contentKind == '' || r.__subjectClass == local.contentKind) && (${NEEDLE} == '' || contains(lower(${title('r')}), ${NEEDLE})))`;

/** How many roots show before "Show more". */
const PAGE = 10;

/** What a record is, in a word: a response is a reply whatever it is made of; else its kind's name. */
function kindLabel(r: string): string {
  return `(${r}.respondsTo ? 'Reply' : (${kindOf(r)}.label ?? ${r}.__subjectClass))`;
}

/** The first of `values` that holds something: a field left empty is passed over, as a missing one is. */
function firstOf(...values: string[]): string {
  return `first([${values.join(', ')}].filter(v, v))`;
}

/** A record's kind, by its entity name: its label and glyph as the space draws it. */
function kindOf(r: string): string {
  return `find(recordTypes.kinds, { value: ${r}.__subjectClass })`;
}

/**
 * What a record is called: the field its kind names as its title, else the words it holds. A response
 * is said with who said it — "Ade: Harlow can start in May" — since that is how it is told apart from
 * the others under the same record.
 */
function title(r: string): string {
  const own = `(${firstOf(`${r}[recordTypes.displays[${r}.__subjectClass].title]`, `${r}.title`, `${r}.name`, `${r}.textContent`, `${kindOf(r)}.label`)} ?? 'Untitled')`;
  return `(${r}.respondsTo ? ((find(identity.profiles, { did: ${r}.author }).firstName ?? 'Someone') + ': ' + ${own}) : ${own})`;
}

/** The faint words at a row's end: its kind and where it stands, or how much has been said. */
function meta(r: string): string {
  const replies = `(${r}.$replies ?? 0)`;
  const parts = `(${r}.$parts ?? 0)`;
  return `(${r}.respondsTo ? (${replies} > 0 ? ${replies} + (${replies} == 1 ? ' reply' : ' replies') : '') : (${kindLabel(r)} + (${r}.status ? ' · ' + ${r}.status : (${replies} > 0 ? ' · ' + ${replies} + (${replies} == 1 ? ' reply' : ' replies') : (${parts} > 0 ? ' · ' + ${parts} : '')))))`;
}

/** What hangs under a record, as rows: its parts, then what answers it. */
const under = (r: string) => `concat(${r}.children ?? [], ${r}.responses ?? [])`;

/** One row, for the record `r` names; `kids` draws the rows under it, if it may have any. */
function row(r: string, kids?: SchemaNode, nested = true): SchemaNode {
  return treeRow({
    nested,
    value: { $: `${r}.id` },
    label: { $: title(r) },
    icon: { $: `${kindOf(r)}.icon ?? 'file'` },
    iconColor: { $: kindGlyph(`${r}.__subjectClass`) },
    iconDisc: { $: kindDisc(`${r}.__subjectClass`) },
    badge: {
      type: 'we-text',
      props: { fontSize: '100', color: 'text-faint', flexShrink: '0', truncate: true },
      children: [{ $: meta(r) }],
    },
    ...(kids
      ? {
          open: { $: `${r}.id in local.contentOpen` },
          expandable: { $: `count(${under(r)}) > 0` },
          onOpenChange: { $toggleLocalIn: 'contentOpen', value: { $: `${r}.id` } },
          children: [kids],
        }
      : {}),
  });
}

/** The rows under `r`, each drawn by `draw` as `as`. */
const each = (r: string, as: string, draw: SchemaNode): SchemaNode => ({
  type: '$each',
  props: { items: { $: under(r) }, as },
  children: [draw],
});

/** Three levels: a root, what hangs under it, and what hangs under that. */
const levels = (r: string): SchemaNode => row(r, each(r, 'one', row('one', each('one', 'two', row('two')))), false);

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
