/**
 * A space's content as a tree: everything in it, nested as the link ontology nests it.
 *
 * The space's records of every kind a person can make there, read once. A record's place in the tree
 * is what it is part of (`children` / `partOf`) and what it answers (`responses` / `respondsTo`). A
 * record that is neither — a proposal, a chore, a post — is a root; its children and its responses are
 * the rows under it, two levels down, read with it rather than when opened, so a fold opens at once.
 * The places a space is arranged into — its channels, calls, boards and canvases — are not content,
 * so they are left out.
 *
 * Shared by the space panel's Content area, which adds a search, kind chips and the chosen record
 * beside it, and by a sidebar that keeps the same tree always in reach. Each names the space it reads
 * (`space`, an expression for its `Space` row) and the locals it holds the records and the open rows
 * in, so the two can sit on one page.
 */
import { treeRow } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { KIND_STYLES_QUERY, kindDisc, kindGlyph } from './kindColour.ts';

export interface ContentTreeOptions {
  /** The space whose content this is, as an expression for its `Space` row (`id`, `root`). */
  space: string;
  /** The local the query fills. Default `contentRecords`. */
  records?: string;
  /** The local holding the ids of the rows folded open. Default `contentOpen`. */
  open?: string;
  /**
   * What a row stands for, as the tree reports it when chosen, from the record `r` names — by default
   * its id. A sidebar whose rows open pages names the record in the form its pages read.
   */
  value?: (r: string) => string;
  /** Whether a row ends with its kind and how much has been said. Default true; a narrow lane leaves it to the glyph. */
  meta?: boolean;
}

const defaults = (opts: ContentTreeOptions) => ({
  records: opts.records ?? 'contentRecords',
  open: opts.open ?? 'contentOpen',
  value: opts.value ?? ((r: string) => `${r}.id`),
});

/** The kinds the tree lists, by entity name: what a person can make here, and the space's own posts. */
const KINDS = "distinct(concat(recordTypes.creatable.map(k, k.value), ['CollectionBlock']))";

/** One level of what hangs under a record, with how many replies each has. */
const UNDER = { $replies: { from: 'responses', count: true }, $parts: { from: 'children', count: true } };

/** The queries the tree reads, keyed as the page's `$queries` holds them. */
export function contentQueries(opts: ContentTreeOptions): NonNullable<SchemaNode['$queries']> {
  const { records } = defaults(opts);
  return {
    typeStyles: KIND_STYLES_QUERY,
    [records]: {
      entity: { $: KINDS },
      include: {
        ...UNDER,
        children: { include: { ...UNDER, children: { include: UNDER }, responses: { include: UNDER } } },
        responses: { include: { ...UNDER, children: { include: UNDER }, responses: { include: UNDER } } },
      },
      order: { createdAt: 'desc' },
      limit: 300,
      subscribe: true,
      when: { $: `${opts.space}.id` },
    },
  };
}

/** A space's places, which arrange its content rather than being some. */
const PLACE_KINDS = "['call', 'channel', 'board', 'canvas']";

/** Every record the space holds that the tree draws, as an expression — `r` each. */
export function contentAll(opts: ContentTreeOptions): string {
  const { records } = defaults(opts);
  return `(local.${records} ?? []).filter(r, r.id != ${opts.space}.root && !(r.kind in ${PLACE_KINDS}))`;
}

/** The roots: what is neither part of nor an answer to anything but the space itself. */
export function contentRoots(opts: ContentTreeOptions): string {
  return `${contentAll(opts)}.filter(r, !r.respondsTo && (!r.partOf || r.partOf == ${opts.space}.root))`;
}

/** A record's kind, by its entity name: its label and glyph as the space draws it. */
export function contentKindOf(r: string): string {
  return `find(recordTypes.kinds, { value: ${r}.__subjectClass })`;
}

/** What a record is, in a word: a response is a reply whatever it is made of; else its kind's name. */
export function contentKindLabel(r: string): string {
  return `(${r}.respondsTo ? 'Reply' : (${contentKindOf(r)}.label ?? ${r}.__subjectClass))`;
}

/** The first of `values` that holds something: a field left empty is passed over, as a missing one is. */
function firstOf(...values: string[]): string {
  return `first([${values.join(', ')}].filter(v, v))`;
}

/**
 * What a record is called: the field its kind names as its title, else the words it holds. A response
 * is said with who said it — "Ade: Harlow can start in May" — since that is how it is told apart from
 * the others under the same record.
 */
export function contentTitle(r: string): string {
  const own = `(${firstOf(`${r}[recordTypes.displays[${r}.__subjectClass].title]`, `${r}.title`, `${r}.name`, `${r}.textContent`, `${contentKindOf(r)}.label`)} ?? 'Untitled')`;
  return `(${r}.respondsTo ? ((find(identity.profiles, { did: ${r}.author }).firstName ?? 'Someone') + ': ' + ${own}) : ${own})`;
}

/** The faint words at a row's end: its kind and where it stands, or how much has been said. */
export function contentMeta(r: string): string {
  const replies = `(${r}.$replies ?? 0)`;
  const parts = `(${r}.$parts ?? 0)`;
  return `(${r}.respondsTo ? (${replies} > 0 ? ${replies} + (${replies} == 1 ? ' reply' : ' replies') : '') : (${contentKindLabel(r)} + (${r}.status ? ' · ' + ${r}.status : (${replies} > 0 ? ' · ' + ${replies} + (${replies} == 1 ? ' reply' : ' replies') : (${parts} > 0 ? ' · ' + ${parts} : '')))))`;
}

/** What hangs under a record, as rows: its parts, then what answers it. */
export const contentUnder = (r: string): string => `concat(${r}.children ?? [], ${r}.responses ?? [])`;

/** One row, for the record `r` names; `kids` draws the rows under it, if it may have any. */
export function contentRow(opts: ContentTreeOptions, r: string, kids?: SchemaNode, nested = true): SchemaNode {
  const { open, value } = defaults(opts);
  return treeRow({
    nested,
    value: { $: value(r) },
    label: { $: contentTitle(r) },
    icon: { $: `${contentKindOf(r)}.icon ?? 'file'` },
    iconColor: { $: kindGlyph(`${r}.__subjectClass`) },
    iconDisc: { $: kindDisc(`${r}.__subjectClass`) },
    ...(opts.meta === false
      ? {}
      : {
          badge: {
            type: 'we-text',
            props: { fontSize: '100', color: 'text-faint', flexShrink: '0', truncate: true },
            children: [{ $: contentMeta(r) }],
          },
        }),
    ...(kids
      ? {
          open: { $: `${r}.id in local.${open}` },
          expandable: { $: `count(${contentUnder(r)}) > 0` },
          onOpenChange: { $toggleLocalIn: open, value: { $: `${r}.id` } } as SchemaProp,
          children: [kids],
        }
      : {}),
  });
}

/** The rows under `r`, each drawn by `draw` as `as`. */
const each = (r: string, as: string, draw: SchemaNode): SchemaNode => ({
  type: '$each',
  props: { items: { $: contentUnder(r) }, as },
  children: [draw],
});

/**
 * Three levels: a root, what hangs under it, and what hangs under that. `nested` when the root itself
 * sits under another row — a sidebar's Content row.
 */
export function contentLevels(opts: ContentTreeOptions, r: string, nested = false): SchemaNode {
  return contentRow(
    opts,
    r,
    each(r, 'one', contentRow(opts, 'one', each('one', 'two', contentRow(opts, 'two')))),
    nested,
  );
}
