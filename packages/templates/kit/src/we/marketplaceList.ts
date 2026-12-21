import { gatePrompt } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr } from '@we/schema-shared';

export interface MarketplaceListOptions {
  /** What to list out of the marketplace dataset — `Template` or `Theme`. */
  entity: string;
  /** Context key for one row. Also names the hoisted results (`<as>Items`). */
  as: string;
  /** Plural noun, for the search placeholder and the empty state. */
  label: string;
  /** The empty state's icon — the type's own. */
  emptyIcon: string;
  /** A second line under the empty state's title. The compact form omits it. */
  emptyBody?: string;
  /** The empty state's title, where "No <label> available yet" is not what an empty shelf means. */
  emptyTitle?: string;
  /** Props for each row's `TemplateCard` beyond `template`, which is supplied. */
  card: Record<string, SchemaProp>;
  /**
   * Three across, for the marketplace's own pages, or a single column for a panel inside settings.
   * The difference is the surface, not the content — the same rows either way.
   */
  layout?: 'grid' | 'list';
  /** Offer a newest/oldest control, and drive the query's order from it. */
  sortable?: boolean;
  /** Relations to hydrate — screenshots, on the pages that show them. */
  include?: Record<string, unknown>;
  /**
   * Narrow which records of `entity` this shelf holds.
   *
   * One entity can back more than one shelf: a section and a whole interface are both `Template`
   * records, distinguished by `role`, because everything about installing, versioning and publishing
   * them is identical and a second entity type would have bought a second copy of all of it. They
   * still belong on separate shelves, since "what should this space look like" and "what should it
   * have in it" are not alternatives.
   */
  where?: Record<string, unknown>;
  /**
   * Whose shelf: the marketplace's, or the person's own library (their root dataset), where what they
   * kept from their spaces sits. The same rows and cards either way; only where they are read from.
   */
  from?: 'marketplace' | 'mine';
  /** A drawing of each row, given to its card in place of screenshots (`TemplateRecordPreview`). */
  preview?: SchemaNode;
}

/**
 * Browse what the marketplace holds, with a search box and a card per item.
 *
 * There were four of these and they were two pairs of near-identical files: templates and themes
 * on the marketplace's own pages, and the same two again as compact panels inside space settings.
 * Copies rather than choices, and they had already drifted — the themes page wires up install,
 * delete and a per-row spinner, and the templates page beside it wires up none of the three.
 *
 * The four axes that genuinely differ are options here; everything else is the same list. Reading
 * `datasetStore.marketplaceDataset` puts this in the WE tier: a deployment without a marketplace
 * gets a query against nothing.
 */
export function marketplaceList(opts: MarketplaceListOptions): SchemaNode {
  const key = `${opts.as}Items`;
  const grid = opts.layout !== 'list';

  /**
   * What the grid actually shows — the filter the count below must agree with. With nothing typed
   * there is nothing to match, so the where is empty rather than a test an unnamed item would fail.
   */
  const matching = { $: `filter(local.${key}, local.search ? { name: { contains: local.search } } : {})` };

  const rows: SchemaNode = {
    type: '$each',
    props: { items: matching, as: opts.as },
    children: [
      {
        type: 'TemplateCard',
        props: { template: { $: opts.as }, ...opts.card },
        ...(opts.preview ? { children: [opts.preview] } : {}),
      },
    ],
  };

  return {
    type: 'Column',
    props: grid
      ? { flex: '1', /* pinned: page body of the grid */ p: '500', gap: 'group', ax: 'center', minHeight: '100%' }
      : { gap: 'peers' },
    $localState: {
      search: { type: 'string', initial: '' },
      ...(opts.sortable && { sort: { type: 'string', initial: 'desc' } }),
    },
    $queries: {
      [key]: {
        entity: opts.entity,
        dataset: opts.from === 'mine' ? 'weApp.spaces.rootDataset' : 'weApp.spaces.marketplaceDataset',
        subscribe: true,
        ...(opts.where && { where: opts.where }),
        ...(opts.sortable && { order: { createdAt: { $: 'local.sort' } } }),
        ...(opts.include && { include: opts.include }),
      },
    },
    children: [
      {
        type: 'Row',
        props: grid ? { gap: 'peers', ay: 'center', maxWidth: '1200px', width: '100%' } : { width: '100%' },
        children: [
          {
            type: 'Search',
            props: {
              // Only the width. The fill and outline used to be stated here too — the outline as
              // `border-strong`, which read brighter than the controls beside it — and are now the
              // input's own defaults.
              ...(grid && { maxWidth: '300px' }),
              placeholder: `Search ${opts.label}…`,
              value: { $: 'local.search' },
              // `$arg` rather than `$event.detail`: `Search` is a layer-4 component and calls its
              // handler with the value itself, not with a DOM event.
              onSearch: { $setLocal: 'search', value: { $: 'arg' } },
              width: '100%',
            },
          },
          ...(opts.sortable
            ? [
                {
                  type: 'we-select',
                  props: {
                    value: { $: 'local.sort' },
                    options: [
                      { value: 'desc', label: 'Newest first' },
                      { value: 'asc', label: 'Oldest first' },
                    ],
                    onChange: { $setLocal: 'sort', value: { $: 'event.detail' } },
                  },
                } as SchemaNode,
              ]
            : []),
        ],
      },
      {
        /*
          Three states, not two: still loading, loaded and empty, and loaded with nothing *matching*.

          It gated on the unfiltered count with no `answered()` check — though the `$queries` entry
          right above exposes one — so every marketplace page flashed "No … available yet" on load,
          across four routes. And because the count ignored the search box while the grid honoured
          it, a search with no matches rendered a blank area with no message at all: the count said
          "there are items", the grid drew none, and nothing explained the difference.
        */
        type: '$if',
        props: {
          condition: { $: `answered(local.${key}Status)` },
          then: {
            type: '$if',
            props: {
              condition: expr`count(${matching})`,
              then: grid
                ? {
                    type: 'Column',
                    props: { flex: '1', gap: '0', maxWidth: '1200px', width: '100%' },
                    children: [{ type: 'Grid', props: { columns: 3, gap: 'group', width: '100%' }, children: [rows] }],
                  }
                : { type: 'Column', props: { gap: 'related' }, children: [rows] },
              // Two different absences, two different sentences. Saying "none available yet" to
              // somebody who has just typed a search is telling them the shelf is empty when what
              // is empty is their query.
              else: {
                type: '$if',
                props: {
                  condition: { $: 'local.search' },
                  then: gatePrompt({
                    icon: 'magnifying-glass',
                    iconColor: 'text-faint',
                    title: `No ${opts.label} match your search`,
                    body: 'Try a different word, or clear the search to see everything.',
                    fill: false,
                    gap: 'peers',
                    bodyWidth: '360px',
                  }),
                  else: gatePrompt({
                    icon: opts.emptyIcon,
                    iconColor: 'text-faint',
                    title: opts.emptyTitle ?? `No ${opts.label} available yet`,
                    body: opts.emptyBody,
                    fill: false,
                    gap: 'peers',
                    bodyWidth: '360px',
                  }),
                },
              },
            },
          },
          // Still loading: nothing, rather than an assertion that there is nothing.
        },
      },
    ],
  };
}
