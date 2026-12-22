/**
 * Mine and the Commons: the Library's other two sources, laid out as Built in is.
 *
 * One page for both, and for every shelf: the same header, search, tabs, sections and cards. What
 * differs is where the rows are read from (the person's own dataset, or the Commons') and what
 * a card offers (install and delete in the Commons; on their own things, only a look, since
 * using one of them is the assistant's to do, in a space).
 *
 * The shelf shown is the address's first segment (`/parts`), not a query field, because the
 * assistant opens a shelf by its path: `/` is all of them, each with its first few.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { libraryHeader, MEASURE, sectionHead, shelfTab } from './examples/pieces';
import { marketplaceGate } from './MarketplaceGate';
import { type Shelf, type ShelfKey, shelfOf } from './shelves';

/**
 * Which source the page shows: the Commons, or the person's own library. In the address as
 * `?shelf=mine`; the Commons keeps its first name, `marketplace`, in the address and the stores.
 */
export const SHELF_STATE = { shelf: { type: 'string', initial: 'marketplace', syncParam: 'shelf' } } as const;

type Source = 'mine' | 'marketplace';

/** One query a shelf reads, and the card each of its rows gets. */
interface ShelfQuery {
  /** The name its rows are hoisted under: `local.<name>`. */
  name: string;
  entity: string;
  /** The context key for one row, as its card's expressions name it. */
  as: string;
  where?: Record<string, unknown>;
  include?: Record<string, unknown>;
  /** A drawing of each row, given to its card in place of screenshots. */
  preview?: SchemaNode;
  /** The card's props in the Commons, beyond the row itself. */
  card: Record<string, SchemaProp>;
}

interface ShelfSpec extends Shelf {
  /** What it reads: most shelves one query; Templates two, since a whole app is a template too. */
  queries: ShelfQuery[];
  marketEmpty: string;
  mineEmpty: string;
  /** Said instead of "nothing here" where the shelf's things don't come from this source at all. */
  elsewhere?: string;
}

/** Templates, views and parts are all `Template` records: install, delete and versions are theirs alike. */
const templateCard: Record<string, SchemaProp> = {
  mode: 'marketplace',
  // Slug *and* author: the Commons is a shared space, so two agents can publish under the same
  // slug and only one of them is the one installed.
  installed: { $: 'find(weApp.templates.myTemplates, { id: template.slug, author: template.author }).templateVersion' },
  onInstall: { $invoke: 'weApp.templates.installFromMarketplace', args: [{ $: 'template.id' }] },
  onDelete: { $invoke: 'weApp.templates.deleteMarketplaceTemplate', args: [{ $: 'template.id' }] },
  isLoading: { $: 'weApp.templates.operationLoading == `marketplace-install:${template.id}`' },
};

const recordPreview: SchemaNode = { type: 'TemplateRecordPreview', props: { schema: { $: 'template.schema' } } };

/** A listing that brings one thing a space has: a record type, a flow, its rules, a pack. */
function listing(name: string, kind: string, installable = true): ShelfQuery {
  return {
    name,
    entity: 'BundleListing',
    as: 'app',
    where: { kind },
    card: installable
      ? {
          mode: 'marketplace',
          installed: { $: 'find(weApp.bundles.installed, { id: app.bundleId }) ? 1 : 0' },
          onInstall: { $invoke: 'weApp.bundles.installFromMarketplace', args: [{ $: 'app.id' }] },
          isLoading: { $: 'weApp.bundles.marketplaceLoading == `marketplace-install:${app.id}`' },
        }
      : { mode: 'preview' },
  };
}

const spec = (key: ShelfKey, rest: Omit<ShelfSpec, keyof Shelf>): ShelfSpec => ({ ...shelfOf(key), ...rest });

export const SOURCE_SHELVES: ShelfSpec[] = [
  spec('templates', {
    queries: [
      {
        name: 'templatesItems',
        entity: 'Template',
        as: 'template',
        // Not views or parts, rather than `'shell'`: every template published before views existed has no
        // role stored, and asking for the positive value would empty the shelf of everything already on it.
        where: { role: { not: ['view', 'part', 'dashboard'] } },
        include: { screenshots: true },
        card: templateCard,
      },
      {
        // A whole app shared from a space's settings: its layout, look, record types and flows. A
        // template people can install like any other, so it is on the same shelf.
        name: 'templatesApps',
        entity: 'BundleListing',
        as: 'app',
        where: { kind: { not: ['recordType', 'workflow', 'policy', 'pack'] } },
        include: { screenshots: true },
        card: {
          mode: 'marketplace',
          // A number, as the card counts versions: this listing's when the installed bundle came from this
          // publish of it, else 1: installed, with an update.
          installed: {
            $: 'find(weApp.bundles.installed, { id: app.bundleId, version: `${app.version}` }) ? app.version : find(weApp.bundles.installed, { id: app.bundleId }) ? 1 : 0',
          },
          onInstall: { $invoke: 'weApp.bundles.installFromMarketplace', args: [{ $: 'app.id' }] },
          isLoading: { $: 'weApp.bundles.marketplaceLoading == `marketplace-install:${app.id}`' },
        },
      },
    ],
    marketEmpty: 'Share a space as a template from its settings, and it appears here.',
    mineEmpty: 'Templates you make, save or install are kept here.',
  }),
  spec('views', {
    // A view is an ordinary `Template`, one `where` from the templates shelf. It earns a shelf of its
    // own because "what should this space look like" and "what should it have in it" are not
    // alternatives.
    queries: [
      {
        name: 'viewsItems',
        entity: 'Template',
        as: 'template',
        where: { role: 'view' },
        include: { screenshots: true },
        preview: recordPreview,
        card: templateCard,
      },
    ],
    marketEmpty: 'Be the first to share a view in the Commons.',
    mineEmpty: 'Views you make or install are kept here. The views built into WE are under Built in.',
  }),
  spec('parts', {
    queries: [
      {
        name: 'partsItems',
        entity: 'Template',
        as: 'template',
        where: { role: 'part' },
        preview: recordPreview,
        card: templateCard,
      },
    ],
    marketEmpty: 'Be the first to share a part in the Commons.',
    mineEmpty: 'Ask the assistant to keep a part of a space’s layout, and it is kept here, to use in another.',
  }),
  spec('modules', {
    queries: [],
    marketEmpty: '',
    mineEmpty: '',
    // A bundle can name a module but can't carry its code: the modules there are are the app's own.
    elsewhere:
      'Modules come with the app rather than from people: a template can ask for one, but can’t bring it. See the ones this app has under Built in.',
  }),
  spec('themes', {
    queries: [
      {
        name: 'themesItems',
        entity: 'Theme',
        as: 'theme',
        include: { screenshots: true },
        card: {
          mode: 'marketplace',
          installed: { $: 'find(appearance.installedThemes, { name: theme.name }).version' },
          onInstall: { $invoke: 'weApp.themes.installFromMarketplace', args: [{ $: 'theme.id' }] },
          onDelete: { $invoke: 'weApp.themes.deleteMarketplaceTheme', args: [{ $: 'theme.id' }] },
          isLoading: { $: 'weApp.themes.operationLoading == `marketplace-install:${theme.id}`' },
        },
      },
    ],
    marketEmpty: 'Be the first to share a look in the Commons.',
    mineEmpty: 'Looks you keep from a space, or make in settings, are kept here.',
  }),
  spec('recordTypes', {
    queries: [listing('recordTypesItems', 'recordType')],
    marketEmpty: 'Nobody has shared a record type in the Commons yet.',
    mineEmpty: 'Ask the assistant to keep a record type from a space (books, events) and it is kept here.',
  }),
  spec('flows', {
    queries: [listing('flowsItems', 'workflow')],
    marketEmpty: 'Nobody has shared a flow in the Commons yet.',
    mineEmpty: 'Ask the assistant to keep a flow from a space, and it is kept here with the record types it moves.',
  }),
  spec('rules', {
    // Rules are a space's to set, against the roles it has: the assistant puts them in, reading the
    // space's own first, rather than an install replacing them unseen.
    queries: [listing('rulesItems', 'policy', false)],
    marketEmpty: 'Nobody has shared rules in the Commons yet.',
    mineEmpty:
      'Ask the assistant to keep a space’s rules (who may post, who may change things) and they are kept here.',
  }),
  spec('packs', {
    queries: [listing('packsItems', 'pack')],
    marketEmpty: 'Nobody has shared a pack in the Commons yet. WE’s own community packs are under Built in.',
    mineEmpty: 'Packs you keep are kept here. WE’s own community packs are under Built in.',
  }),
];

/** Every query the page reads, across its shelves. */
const QUERIES = SOURCE_SHELVES.flatMap((s) => s.queries);

/** The shelf in the address, or all of them. */
const SHOWN = "(navigation.segments[0] ? navigation.segments[0] : 'all')";

/** How many of a shelf's cards "All" shows: one row on a wide page. */
const PREVIEW = 3;

const COLUMNS = "surface.tier == 'lg' ? 3 : surface.tier == 'base' ? 1 : 2";

/** One query's rows as shown: what the search leaves of them. */
const shown = (q: ShelfQuery) => `filter(local.${q.name}, local.q ? { name: { contains: local.q } } : {})`;

/** How many of a shelf's rows are shown, across its queries. */
const shownCount = (spec: ShelfSpec) =>
  spec.queries.length ? `(${spec.queries.map((q) => `count(${shown(q)})`).join(' + ')})` : '0';

/** How many a shelf holds, before the search. */
const heldCount = (spec: ShelfSpec) =>
  spec.queries.length ? `(${spec.queries.map((q) => `count(local.${q.name})`).join(' + ')})` : '';

/** Whether every query of a shelf has answered. */
const answeredAll = (spec: ShelfSpec) =>
  spec.queries.map((q) => `answered(local.${q.name}Status)`).join(' && ') || 'true';

/** The shelf open at the address. */
const isOpen = (spec: ShelfSpec) => `${SHOWN} == '${spec.path}'`;

/** Go to a shelf, or to all of them, staying on the same source. */
const toShelf = (path: string): SchemaProp => ({
  $invoke: 'navigation.navigate',
  args: [path, { query: { shelf: { $: 'local.shelf' } } }],
});

const SUBTITLE: Record<Source, string> = {
  mine: 'What you have kept from your spaces, to use in another.',
  marketplace: 'What other communities share, to borrow for your spaces.',
};

const PLACEHOLDER: Record<Source, string> = {
  mine: 'Search what you have kept…',
  marketplace: 'Search the Commons…',
};

/**
 * The header; without shelves where the source cannot be read yet, since every one of them would
 * show the same thing (what the Commons is, and how to reach it), rather than a row of noughts.
 */
function header(source: Source, readable = true): SchemaNode {
  return libraryHeader({
    subtitle: SUBTITLE[source],
    placeholder: PLACEHOLDER[source],
    onExamples: false,
    tabs: readable
      ? [
          shelfTab({ label: 'All', selected: `${SHOWN} == 'all'`, onClick: toShelf('/') }),
          ...SOURCE_SHELVES.map((spec) =>
            shelfTab({
              label: spec.label,
              ...(spec.queries.length && { count: heldCount(spec) }),
              selected: isOpen(spec),
              onClick: toShelf(`/${spec.path}`),
            }),
          ),
        ]
      : [],
  });
}

/** One query's rows as cards, its first few under "All". */
function cards(q: ShelfQuery, source: Source, limit: string): SchemaNode {
  return {
    type: '$each',
    props: { items: { $: `${SHOWN} == 'all' ? slice(${shown(q)}, 0, ${limit}) : ${shown(q)}` }, as: q.as },
    children: [
      {
        type: 'TemplateCard',
        // The same card in each source; only the action differs. What they kept is already theirs, so
        // on their own things it says so where the Commons offers to install.
        props: {
          template: { $: q.as },
          ...q.card,
          // Taking a listing down is the Commons'; a kept thing is not one.
          ...(source === 'mine' && { mode: 'marketplace', installed: 1, installedLabel: 'Kept', deletable: false }),
        },
        ...(q.preview ? { children: [q.preview] } : {}),
      },
    ],
  };
}

function section(spec: ShelfSpec, source: Source): SchemaNode {
  const count = shownCount(spec);
  // Under "All", the first query's rows come first and the next fill what is left of the row.
  const [first, ...rest] = spec.queries;
  return {
    type: '$if',
    props: {
      condition: { $: `(${SHOWN} == 'all' || ${isOpen(spec)}) && ${count} > 0` },
      then: {
        type: 'Column',
        props: { mb: '700' },
        children: [
          sectionHead({
            icon: spec.icon,
            title: spec.label,
            subtitle: spec.subtitle,
            seeAll: {
              shelf: spec.path,
              count,
              when: `${SHOWN} == 'all' && ${count} > ${PREVIEW}`,
              onClick: toShelf(`/${spec.path}`),
            },
          }),
          {
            type: 'Grid',
            props: { columns: { $: COLUMNS }, gap: 'group', smUpProps: { gap: 'region' }, width: '100%' },
            children: [
              cards(first, source, `${PREVIEW}`),
              ...rest.map((q) =>
                cards(q, source, `(count(${shown(first)}) < ${PREVIEW} ? ${PREVIEW} - count(${shown(first)}) : 0)`),
              ),
            ],
          },
        ],
      },
    },
  };
}

const prompt = (icon: string, title: string, body: string, children?: SchemaNode[]): SchemaNode =>
  gatePrompt({ icon, iconColor: 'text-faint', title, body, fill: false, gap: 'peers', bodyWidth: '360px', children });

/** A shelf whose things come from the app, not this source: where to find them instead. */
function elsewhere(spec: ShelfSpec): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: isOpen(spec) },
      then: prompt(spec.icon, `${spec.label} come with the app`, spec.elsewhere ?? '', [
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            onClick: { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: spec.key } }] },
          },
          children: [`See ${spec.label.toLowerCase()} under Built in`],
        },
      ]),
    },
  };
}

/** One shelf open and empty: said differently for a search that found nothing and a shelf with nothing on it. */
function emptyShelf(spec: ShelfSpec, source: Source): SchemaNode {
  if (spec.elsewhere) return elsewhere(spec);
  return {
    type: '$if',
    props: {
      condition: { $: `${isOpen(spec)} && ${answeredAll(spec)} && ${shownCount(spec)} == 0` },
      then: {
        type: '$if',
        props: {
          condition: { $: 'local.q' },
          then: prompt(
            'magnifying-glass',
            `No ${spec.label.toLowerCase()} match your search`,
            'Try a different word, or clear the search to see everything.',
          ),
          else: prompt(
            spec.icon,
            source === 'mine'
              ? `No ${spec.label.toLowerCase()} kept yet`
              : `No ${spec.label.toLowerCase()} available yet`,
            source === 'mine' ? spec.mineEmpty : spec.marketEmpty,
          ),
        },
      },
    },
  };
}

const READ = SOURCE_SHELVES.filter((s) => s.queries.length);
const ALL_LOADED = READ.map(answeredAll).join(' && ');
const ALL_SHOWN = READ.map(shownCount).join(' + ');

/** "All" open with nothing on any shelf. */
function emptyAll(source: Source): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `${SHOWN} == 'all' && ${ALL_LOADED} && ${ALL_SHOWN} == 0` },
      then: {
        type: '$if',
        props: {
          condition: { $: 'local.q' },
          then: prompt('magnifying-glass', 'Nothing here matches', 'Try a different word, or clear the search.'),
          else:
            source === 'mine'
              ? prompt(
                  'archive',
                  'Nothing kept yet',
                  'Ask the assistant to keep a part, a look or a record type from one of your spaces, and it is kept here to use in another.',
                )
              : prompt('storefront', 'Nothing shared yet', 'Templates, themes and packs people share appear here.'),
        },
      },
    },
  };
}

const sortBar: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'end', mb: '500' },
  children: [
    {
      type: 'we-select',
      props: {
        size: 'sm',
        value: { $: 'local.sort' },
        options: [
          { value: 'desc', label: 'Newest first' },
          { value: 'asc', label: 'Oldest first' },
        ],
        onChange: { $setLocal: 'sort', value: { $: 'event.detail' } },
      },
    },
  ],
};

function page(source: Source): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%', minHeight: '100%', bg: 'chrome' },
    $localState: {
      q: { type: 'string', initial: '', syncParam: 'q' },
      sort: { type: 'string', initial: 'desc' },
    },
    $queries: Object.fromEntries(
      QUERIES.map((q) => [
        q.name,
        {
          entity: q.entity,
          dataset: source === 'mine' ? 'weApp.spaces.rootDataset' : 'weApp.spaces.marketplaceDataset',
          subscribe: true,
          order: { createdAt: { $: 'local.sort' } },
          ...(q.where && { where: q.where }),
          ...(q.include && { include: q.include }),
        },
      ]),
    ),
    children: [
      header(source),
      {
        type: 'Column',
        props: {
          px: 'gutter',
          /* pinned: no family: page body top and bottom */ py: '500',
          smUpProps: { px: '600', py: '600' },
        },
        children: [
          {
            type: 'Column',
            props: { ...MEASURE, gap: '0' },
            children: [
              { type: '$if', props: { condition: { $: `${ALL_SHOWN} > 0` }, then: sortBar } },
              ...READ.map((spec) => section(spec, source)),
              ...SOURCE_SHELVES.map((spec) => emptyShelf(spec, source)),
              emptyAll(source),
            ],
          },
        ],
      },
    ],
  };
}

/** Their own things are theirs with or without a Commons to share them in. */
export const sourceBrowseRoute: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "local.shelf == 'mine'" },
    then: page('mine'),
    else: {
      type: '$if',
      props: {
        condition: { $: 'weApp.spaces.marketplaceJoined' },
        then: page('marketplace'),
        else: {
          type: 'Column',
          props: { width: '100%', minHeight: '100%', bg: 'chrome' },
          $localState: { q: { type: 'string', initial: '' } },
          children: [
            header('marketplace', false),
            { type: 'Column', props: { flex: '1' }, children: [marketplaceGate] },
          ],
        },
      },
    },
  },
};
