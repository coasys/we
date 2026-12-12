/**
 * The person's library, to an assistant: keeping a part of the template being edited, finding what
 * they have kept (and what the marketplace and WE's examples have), and putting a part into a template.
 *
 * The examples are whole designs — a space template with its views, themes, parts and kinds of record,
 * each with a note on what it is for — offered to learn from and to take pieces of. `find_examples`
 * looks for one by what it is for and how it feels; `read_example` says what is in it; its pieces are
 * then used as any found block is, with `use_part` and `use_kept` and the source `examples`.
 *
 * One toolset for both assistants. The space's assistant edits the space's own template; the visual
 * editor's edits whatever template is open. Each tool reads the template as the model reads it — the
 * aliased tree (`n12`) — through the host, so "keep this card" and "use my post card here" mean the
 * same in either.
 *
 * Nothing here changes a template. `use_part` answers the part as a node to insert, and the model
 * inserts it with its own patch tool, so the insert is checked, saved and undone as every edit is.
 * Keeping writes only to the person's own library, and asks first: a part keeps example rows of what
 * it showed, which go wherever the part is shared.
 */
import type { ExampleEntry, ExampleSummary, SchemaNode, TemplateSchema } from '@we/schema-shared';

import type { SessionAnswer, SessionToolset } from '../core/conversation';
import { insertablePart, liftPart, partTemplate, sampleRows } from '../records/template/parts';

export const KEEP_PART = 'keep_part';
export const USE_PART = 'use_part';
export const FIND_BUILDING_BLOCKS = 'find_building_blocks';
export const KEEP_IN_LIBRARY = 'keep_in_library';
export const USE_KEPT = 'use_kept';
export const FIND_EXAMPLES = 'find_examples';
export const READ_EXAMPLE = 'read_example';

/** What the library, the marketplace and the examples hold, by kind. */
export const BLOCK_KINDS = ['part', 'view', 'template', 'theme', 'kind', 'flow', 'rules'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];
/** Where a block is from: the person's own library, the marketplace, or WE's examples. */
export const BLOCK_SOURCES = ['mine', 'marketplace', 'examples'] as const;
export type BlockSource = (typeof BLOCK_SOURCES)[number];

const SOURCE_NAME: Record<BlockSource, string> = {
  mine: 'their library',
  marketplace: 'the marketplace',
  examples: 'the examples',
};
const sourceOf = (value: unknown): BlockSource =>
  BLOCK_SOURCES.includes(value as BlockSource) ? (value as BlockSource) : 'mine';

/** One thing found, as the model is shown it. */
export interface BuildingBlock {
  id: string;
  name: string;
  description: string;
  kind: BlockKind;
  source: BlockSource;
}

/** What a space keeps of its own that can go into the library. */
export type Keepable = 'kind' | 'flow' | 'rules' | 'theme';

export interface LibraryHost {
  /** The template being edited, as the model reads it (aliased ids). Undefined where none is open. */
  tree(): Promise<SchemaNode | undefined>;
  /** The kinds of record where the template is, by name. */
  kinds(): string[];
  /** Up to `limit` rows a template query answers here. Absent: parts are kept without examples. */
  sample?: (query: unknown, limit: number) => Promise<Record<string, unknown>[]>;
  /** Put a part into the person's library; answers the record's id. */
  keepPart(part: TemplateSchema): Promise<string>;
  /** What the library and the marketplace hold, Mine first. */
  find(from: BlockSource[]): Promise<BuildingBlock[]>;
  /** A part by its id, from where it was found. */
  readPart(id: string, source: BlockSource): Promise<TemplateSchema | undefined>;
  /**
   * Put a kind of record the library keeps into the space, by name; answers whether one was found.
   * Absent: a missing kind is left for the model to define.
   */
  installKind?: (name: string) => Promise<boolean>;
  /** Keep a kind, flow, the rules or the look of the space in the library; answers what was kept. Absent: not offered. */
  keep?: (what: Keepable, name: string | undefined) => Promise<string>;
  /** A kept kind of record, flow or set of rules, by its listing's id: what it brings. Absent: `use_kept` is not offered. */
  readKept?: (id: string, source: BlockSource) => Promise<KeptThing | undefined>;
  /** Put kinds of record into the space, as an app's install does; answers what went wrong. */
  addKinds?: (from: string, types: KeptThing['recordTypes']) => Promise<string[]>;
  /** WE's examples, as their cards show them. Absent: `find_examples` and `read_example` are not offered. */
  examples?: () => Promise<ExampleSummary[]>;
  /** One example whole, by its id. */
  readExample?: (id: string) => Promise<ExampleEntry | undefined>;
}

/** What a kept kind, flow or set of rules brings: the parts of an app it is. */
export interface KeptThing {
  id: string;
  name: string;
  recordTypes: { name: string }[];
  workflows: unknown[];
  policy?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export function createLibraryToolset(host: LibraryHost): SessionToolset {
  const tools: SessionToolset['tools'] = [
    {
      name: KEEP_PART,
      description:
        'Keep a part of the template being edited in the person’s own library, to use again in another space or ' +
        'template: a node (`n12`) and what it reads from the template’s root. Up to six of the rows it shows go ' +
        'with it as examples, holding only the fields it reads, so it can be seen in the library; pass ' +
        '`samples: false` to keep it without them. A node inside a list (reading the list’s row) cannot be kept ' +
        'alone; keep the list. The person is asked first.',
      parameters: {
        type: 'object',
        properties: {
          node: { type: 'string', description: 'The node to keep, by the id template_read gave it.' },
          name: { type: 'string', description: 'What to call it in the library: "Post card".' },
          description: { type: 'string', description: 'One line on what it is.' },
          samples: { type: 'boolean', description: 'Keep example rows with it (the default).' },
        },
        required: ['node', 'name'],
      },
      writes: true,
      confirm: (args) =>
        `Keep "${text(args.name) ?? 'this part'}" in your library${
          args.samples === false
            ? ''
            : ', with up to six of the rows it shows here as examples? They go wherever you share it later'
        }?`,
    },
    {
      name: USE_PART,
      description:
        'A part from the person’s library or the marketplace (an id `find_building_blocks` gave), as a node to ' +
        'insert into the template with your patch tool. Says which kinds of record it needs that are missing here, ' +
        'and puts in any the library keeps.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          source: { type: 'string', enum: [...BLOCK_SOURCES] },
        },
        required: ['id', 'source'],
      },
      writes: !!host.installKind,
    },
    {
      name: FIND_BUILDING_BLOCKS,
      description:
        'Look through what the person has kept in their library ("mine"), what the marketplace offers and the ' +
        'pieces of WE’s examples, before making something new: parts of layouts, views, templates, themes, kinds ' +
        'of record, flows, rules. Answers id, name, kind and where each is from, theirs first.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...BLOCK_KINDS] },
          about: { type: 'string', description: 'Words to look for in the name or description.' },
          from: {
            type: 'string',
            enum: [...BLOCK_SOURCES, 'all'],
            description: 'Where to look; everywhere by default.',
          },
        },
      },
      writes: false,
    },
  ];
  if (host.keep)
    tools.push({
      name: KEEP_IN_LIBRARY,
      description:
        'Keep something of this space in the person’s own library, to put into another space later: a kind of ' +
        'record or a flow by its name, the space’s rules, or its look. The person is asked first.',
      parameters: {
        type: 'object',
        properties: {
          what: { type: 'string', enum: ['kind', 'flow', 'rules', 'theme'] },
          name: { type: 'string', description: 'The kind of record or flow, by name.' },
        },
        required: ['what'],
      },
      writes: true,
      confirm: (args) => {
        const what = args.what;
        const name = text(args.name);
        const thing =
          what === 'rules'
            ? 'this space’s rules'
            : what === 'theme'
              ? 'this space’s look'
              : `the ${what === 'flow' ? 'flow' : 'kind of record'}${name ? ` "${name}"` : ''}`;
        return `Keep ${thing} in your library, to use in other spaces?`;
      },
    });

  if (host.readKept && host.addKinds)
    tools.push({
      name: USE_KEPT,
      description:
        'Use a kind of record, flow or set of rules from the person’s library or the marketplace (an id ' +
        '`find_building_blocks` gave) in this space. Kinds of record it brings are put in; a flow or rules come ' +
        'back as JSON for you to save with flow_save or policy_update, which check them and ask the person.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' }, source: { type: 'string', enum: [...BLOCK_SOURCES] } },
        required: ['id', 'source'],
      },
      writes: true,
      confirm: (args) => {
        const from = sourceOf(args.source);
        return `Use this from ${from === 'mine' ? 'your library' : SOURCE_NAME[from]} in this space? Any kinds of record it brings are added.`;
      },
    });

  if (host.examples && host.readExample)
    tools.push(
      {
        name: FIND_EXAMPLES,
        description:
          'Look through WE’s examples: whole designs — a space template with its views, themes, parts and kinds of ' +
          'record — made to show what a space can look like. Find one by what it is (archetype: journal, ' +
          'declaration, social, …), who it is for (community), how it feels (mood) or how much it fits on a screen ' +
          '(density), before designing something like it from nothing. Answers each with its labels and contents.',
        parameters: {
          type: 'object',
          properties: {
            about: { type: 'string', description: 'Words to look for in its name, description or labels.' },
            archetype: { type: 'string' },
            community: { type: 'string' },
            mood: { type: 'string' },
            density: { type: 'string', enum: ['airy', 'balanced', 'dense'] },
          },
        },
        writes: false,
      },
      {
        name: READ_EXAMPLE,
        description:
          'One of WE’s examples, by the id find_examples gave: its note (what it is for and the choices that make ' +
          'it), its labels, its themes as JSON, and the ids of its views, parts and kinds of record — each one to ' +
          'use with use_part or use_kept and `source: "examples"`, or to learn from.',
        parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        writes: false,
      },
    );

  return {
    tools,
    async call(name, args): Promise<SessionAnswer> {
      switch (name) {
        case KEEP_PART:
          return keepPart(host, args);
        case USE_PART:
          return usePart(host, args);
        case FIND_BUILDING_BLOCKS:
          return findBlocks(host, args);
        case USE_KEPT:
          return useKept(host, args);
        case FIND_EXAMPLES:
          return findExamples(host, args);
        case READ_EXAMPLE:
          return readExample(host, args);
        case KEEP_IN_LIBRARY: {
          const what = args.what;
          if (what !== 'kind' && what !== 'flow' && what !== 'rules' && what !== 'theme')
            return { text: 'Error: `what` is one of kind, flow, rules, theme.' };
          if ((what === 'kind' || what === 'flow') && !text(args.name))
            return { text: `Error: Name the ${what === 'kind' ? 'kind of record' : 'flow'} to keep.` };
          try {
            return { text: await host.keep!(what, text(args.name)) };
          } catch (err) {
            return { text: `Error: ${err instanceof Error ? err.message : String(err)}` };
          }
        }
        default:
          return { text: `Error: Unknown tool ${name}.` };
      }
    },
  };
}

async function keepPart(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const node = text(args.node);
  const name = text(args.name);
  if (!node || !name) return { text: 'Error: Give the `node` to keep and a `name` for it.' };
  const tree = await host.tree();
  if (!tree) return { text: 'Error: There is no template open to keep a part of.' };
  const lifted = liftPart(tree, node);
  if ('error' in lifted) return { text: `Error: ${lifted.error}` };

  const sample: Record<string, Record<string, unknown>[]> = {};
  if (args.samples !== false && host.sample)
    for (const [query, fields] of Object.entries(lifted.fields)) {
      const rows = await host.sample(lifted.queries[query], 6).catch(() => []);
      if (rows.length) sample[query] = sampleRows(rows, fields.length ? fields : []);
    }
  const part = partTemplate(
    lifted,
    { name, ...(text(args.description) ? { description: text(args.description) } : {}) },
    sample,
  );
  // Its own ids go: the template it is put into gives it fresh ones.
  const id = await host.keepPart(part);
  const examples = Object.values(sample).reduce((n, rows) => n + rows.length, 0);
  return {
    text:
      `Kept "${name}" in their library as ${id}${examples ? `, with ${examples} example row${examples === 1 ? '' : 's'}` : ''}. ` +
      `It reads ${lifted.kinds.length ? lifted.kinds.join(', ') : 'no kinds of record'}.`,
    wrote: [{ entity: 'Template', id, change: 'created', place: 'library' }],
  };
}

async function usePart(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const id = text(args.id);
  const source = sourceOf(args.source);
  if (!id) return { text: 'Error: Give the part’s `id`, as find_building_blocks answered it.' };
  const part = await host.readPart(id, source);
  if (!part) return { text: `Error: There is no part ${id} in ${SOURCE_NAME[source]}.` };
  if (part.meta?.role !== 'part') return { text: `Error: ${id} is not a part; only parts are put into a layout.` };

  const here = new Set(host.kinds());
  const missing = (part.meta.kinds ?? []).filter((k) => !here.has(k));
  const installed: string[] = [];
  const lacking: string[] = [];
  for (const kind of missing) {
    if (host.installKind && (await host.installKind(kind).catch(() => false))) installed.push(kind);
    else lacking.push(kind);
  }
  const node = insertablePart(part);
  return {
    text: [
      `"${part.meta.name}", as a node to insert (with a patch: { targetId: <the parent>, insert: { children: { node } } }):`,
      JSON.stringify(node),
      installed.length
        ? `Put the kinds of record ${installed.join(', ')} into the space from their library first.`
        : '',
      lacking.length
        ? `It reads ${lacking.join(', ')}, which this space does not have and their library does not keep: define ${lacking.length === 1 ? 'it' : 'them'} with the fields it reads before inserting, or it draws empty.`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

async function useKept(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const id = text(args.id);
  const source = sourceOf(args.source);
  if (!id) return { text: 'Error: Give the `id` find_building_blocks answered.' };
  const kept = await host.readKept!(id, source);
  if (!kept) return { text: `Error: There is no kind of record, flow or rules ${id} in ${SOURCE_NAME[source]}.` };
  const here = new Set(host.kinds());
  const adding = kept.recordTypes.filter((t) => !here.has(t.name));
  if (adding.length) {
    const problems = await host.addKinds!(kept.id, adding);
    if (problems.length) return { text: `Error: The kinds of record could not be put in: ${problems.join('; ')}` };
  }
  const lines = [
    adding.length
      ? `Put the kinds of record ${adding.map((t) => t.name).join(', ')} into the space.`
      : kept.recordTypes.length
        ? `The space has its kinds of record (${kept.recordTypes.map((t) => t.name).join(', ')}) already.`
        : '',
    ...kept.workflows.map((flow) => `A flow to save with flow_save (as new): ${JSON.stringify(flow)}`),
    kept.policy
      ? `Rules to set with policy_update, after reading the space's with policy_read (a role they name that the space lacks is one to make first, or to leave out): ${JSON.stringify(kept.policy)}`
      : '',
  ].filter(Boolean);
  // Not reported as written: a kind of record is not something Undo takes away, as define_model's is not.
  return { text: lines.join('\n') };
}

async function findBlocks(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const kind = args.kind;
  if (kind !== undefined && !BLOCK_KINDS.includes(kind as BlockKind))
    return { text: `Error: \`kind\` is one of ${BLOCK_KINDS.join(', ')}.` };
  const from: BlockSource[] = BLOCK_SOURCES.includes(args.from as BlockSource)
    ? [args.from as BlockSource]
    : [...BLOCK_SOURCES];
  const words = (text(args.about) ?? '')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const found = (await host.find(from))
    .filter((b) => !kind || b.kind === kind)
    .map((b) => {
      const hay = `${b.name} ${b.description}`.toLowerCase();
      return { b, score: words.filter((w) => hay.includes(w)).length };
    })
    .filter(({ score }) => !words.length || score > 0)
    .sort((x, y) =>
      x.b.source === y.b.source
        ? y.score - x.score
        : BLOCK_SOURCES.indexOf(x.b.source) - BLOCK_SOURCES.indexOf(y.b.source),
    )
    .slice(0, 20)
    .map(({ b }) => b);
  if (!found.length)
    return {
      text: `Nothing ${typeof kind === 'string' ? `of kind ${kind} ` : ''}${words.length ? 'matching that ' : ''}in ${from.map((s) => SOURCE_NAME[s]).join(' or ')}.`,
    };
  return {
    text: found
      .map(
        (b) =>
          `- ${b.id} (${b.kind}, ${b.source === 'mine' ? 'theirs' : b.source}): ${b.name}${b.description ? ` — ${b.description}` : ''}`,
      )
      .join('\n'),
  };
}

const wordsOf = (value: unknown) =>
  (text(value) ?? '')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);

async function findExamples(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const about = wordsOf(args.about);
  const label = (name: 'archetype' | 'community' | 'mood') => text(args[name])?.toLowerCase();
  const wanted = { archetype: label('archetype'), community: label('community'), mood: label('mood') };
  const density = text(args.density);
  const found = (await host.examples!())
    .filter((e) =>
      (['archetype', 'community', 'mood'] as const).every(
        (facet) => !wanted[facet] || e.labels[facet].some((l) => l.toLowerCase().includes(wanted[facet]!)),
      ),
    )
    .filter((e) => !density || e.labels.density === density)
    .map((e) => {
      const hay = [e.name, e.description, ...e.labels.archetype, ...e.labels.community, ...e.labels.mood]
        .join(' ')
        .toLowerCase();
      return { e, score: about.filter((w) => hay.includes(w)).length };
    })
    .filter(({ score }) => !about.length || score > 0)
    .sort((x, y) => y.score - x.score)
    .map(({ e }) => e);
  if (!found.length) return { text: 'No example matches that.' };
  return {
    text: found
      .map((e) => {
        const l = e.labels;
        const c = e.contents;
        return [
          `- ${e.id}: ${e.name} — ${e.description}`,
          `  ${[...l.archetype, ...l.community, ...l.mood].join(', ')}; ${l.density}`,
          `  views: ${c.views.join(', ') || 'none'}; themes: ${c.themes.join(', ') || 'none'}; parts: ${c.parts.join(', ') || 'none'}; kinds: ${c.kinds.join(', ') || 'none'}`,
        ].join('\n');
      })
      .join('\n'),
  };
}

/** A piece of an example, by the id the examples source lists it under. */
export const examplePieceId = (example: string, piece: string) => `${example}/${piece}`;

async function readExample(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const id = text(args.id);
  if (!id) return { text: 'Error: Give the example’s `id`, as find_examples answered it.' };
  const example = await host.readExample!(id);
  if (!example) return { text: `Error: There is no example ${id}.` };
  const { bundle } = example;
  const themes = [...(bundle.theme ? [bundle.theme] : []), ...(bundle.themes ?? [])];
  const views = (bundle.templates ?? []).filter((t) => t.meta?.role === 'view');
  const piece = (thing: string) => examplePieceId(example.id, thing);
  return {
    text: [
      `${example.name} — ${example.description}`,
      example.note,
      example.credit ? `Credit: ${example.credit}` : '',
      `Labels: ${JSON.stringify(example.labels)}`,
      views.length ? `Views: ${views.map((v) => `${v.meta?.name ?? v.id} (${piece(v.id)})`).join(', ')}` : '',
      example.parts.length
        ? `Parts, for use_part with source "examples": ${example.parts.map((p) => `${p.meta?.name ?? p.id} (${piece(p.id)})`).join(', ')}`
        : '',
      bundle.recordTypes?.length
        ? `Kinds of record, for use_kept with source "examples": ${bundle.recordTypes.map((t) => `${t.name} (${piece(`kind:${t.name}`)})`).join(', ')}`
        : '',
      ...themes.map((t) => `Theme ${t.name} (${piece(`theme:${t.id}`)}): ${JSON.stringify(t.overrides)}`),
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
