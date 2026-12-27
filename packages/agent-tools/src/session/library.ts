/**
 * The person's library, to an assistant: keeping a part of the template being edited, finding what
 * they have kept (and what the Commons and the app's Built in designs have), and putting a part into a template.
 *
 * The Built in designs (WE's examples, `examples` in the tools) are whole designs — a space template with its views, themes, parts and record types,
 * each with a note on what it is for — offered to learn from and to take pieces of. `find_examples`
 * looks for one by what it is for and how it feels; `read_example` says what is in it; its pieces are
 * then used as any found block is, with `use_part` and `use_kept` and the source `examples`.
 *
 * One toolset for both assistants. The space's assistant edits the space's own template; the visual
 * editor's edits whatever template is open. Each tool reads the template as the model reads it — the
 * aliased tree (`n12`) — through the host, so "keep this card" and "use my post card here" mean the
 * same in either.
 *
 * The features' own parts (a poll, a chart, the call's controls) are the fourth place: placed by name
 * rather than copied, so they stay the feature's own, and the feature is turned on in the space first.
 *
 * Nothing here changes a template. `use_part` answers the part as a node to insert, and the model
 * inserts it with its own patch tool, so the insert is checked, saved and undone as every edit is.
 * Keeping writes only to the person's own library, and asks first: a part keeps example rows of what
 * it showed, which go wherever the part is shared.
 */
import type { ExampleEntry, ExampleSummary, SchemaNode, TemplateSchema } from '@we/schema-shared';

import type { SessionAnswer, SessionToolset } from '../core/conversation';
import { withoutFiles } from '../core/withoutFiles';
import { insertablePart, liftPart, partTemplate, sampleRows } from '../records/template/parts';
import { themeLook } from './themeLook';

export const KEEP_PART = 'keep_part';
export const USE_PART = 'use_part';
export const FIND_BUILDING_BLOCKS = 'find_building_blocks';
export const KEEP_IN_LIBRARY = 'keep_in_library';
export const USE_KEPT = 'use_kept';
export const FIND_EXAMPLES = 'find_examples';
export const READ_EXAMPLE = 'read_example';
export const OPEN_IN_LIBRARY = 'open_in_library';

/** What the library's three sources (Built in, Mine and the Commons) hold, by kind. */
export const BLOCK_KINDS = ['part', 'view', 'template', 'theme', 'recordType', 'flow', 'rules', 'pack'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];
/**
 * Where a block is from: the person's own library (Mine), the Commons, the features here, or what the
 * app is built with. The Commons and Built in keep their first names here, `marketplace` and
 * `examples`, as the stores and the library's addresses do.
 */
export const BLOCK_SOURCES = ['mine', 'marketplace', 'features', 'examples'] as const;
export type BlockSource = (typeof BLOCK_SOURCES)[number];

const SOURCE_NAME: Record<BlockSource, string> = {
  mine: 'their library',
  marketplace: 'the Commons',
  features: 'the features here',
  examples: 'Built in',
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
  /** The record types a part reads, which use_part puts into a space that lacks them. */
  recordTypes?: string[];
}

/** A feature's part, as `use_part` hands it over. */
export interface FeaturePart {
  id: string;
  name: string;
  /** The feature it belongs to, by the name people see. */
  feature: string;
  /** What a placement binds. */
  inputs: { name: string; description: string }[];
  /** The part opened. A part that takes no inputs shows its own sample rows, so a copy is what gets changed. */
  schema: SchemaNode | null;
  /** Why it would not draw in this space, when turning the feature on was not possible. */
  off?: string;
}

/** What a space keeps of its own that can go into the library. */
export type Keepable = 'recordType' | 'flow' | 'rules' | 'theme';

export interface LibraryHost {
  /** The template being edited, as the model reads it (aliased ids). Undefined where none is open. */
  tree(): Promise<SchemaNode | undefined>;
  /** The record types where the template is, by name. */
  recordTypes(): string[];
  /** Up to `limit` rows a template query answers here. Absent: parts are kept without examples. */
  sample?: (query: unknown, limit: number) => Promise<Record<string, unknown>[]>;
  /** Put a part into the person's library; answers the record's id. */
  keepPart(part: TemplateSchema): Promise<string>;
  /** What the library and the Commons hold, Mine first. */
  find(from: BlockSource[]): Promise<BuildingBlock[]>;
  /** A feature's part by its id, its feature turned on in the space first. Absent: features' parts are not offered. */
  featurePart?: (id: string) => Promise<FeaturePart | undefined>;
  /** A part by its id, from where it was found. */
  readPart(id: string, source: BlockSource): Promise<TemplateSchema | undefined>;
  /**
   * Put a record type a part needs into the space, by name: from the example the part is in
   * (`part`, its id), else one the library keeps; answers whether one was found. Absent: a missing
   * kind is left for the model to define.
   */
  installRecordType?: (name: string, part?: string) => Promise<boolean>;
  /**
   * Add the kinds of involvement and the reactions an example's part is written against, where the
   * space has none by that name; answers what was added. Absent: the part is handed over as it is.
   */
  bringWords?: (part: string) => Promise<string[]>;
  /** Add a community pack to the space, by its id; answers what went wrong. Absent: packs are not offered. */
  addPack?: (id: string) => Promise<string[]>;
  /**
   * Hold a part's node for this conversation, to be placed by name (`{ "use": id }`) rather than
   * copied out by the model. Absent: the node is handed over as JSON.
   */
  hold?: (id: string, node: SchemaNode) => void;
  /** Keep a kind, flow, the rules or the look of the space in the library; answers what was kept. Absent: not offered. */
  keep?: (what: Keepable, name: string | undefined) => Promise<string>;
  /** A kept record type, flow or set of rules, by its listing's id: what it brings. Absent: `use_kept` is not offered. */
  readKept?: (id: string, source: BlockSource) => Promise<KeptThing | undefined>;
  /** Put record types into the space, as an app's install does; answers what went wrong. */
  addRecordTypes?: (from: string, types: KeptThing['recordTypes']) => Promise<string[]>;
  /** WE's examples, as their cards show them. Absent: `find_examples` and `read_example` are not offered. */
  examples?: () => Promise<ExampleSummary[]>;
  /** One example whole, by its id. */
  readExample?: (id: string) => Promise<ExampleEntry | undefined>;
  /**
   * Open the library at what was found, for the person to see: its own page where it has one, the
   * shelf it is on otherwise. Answers what is now on their screen. Absent: `open_in_library` is not offered.
   */
  open?: (block: { id: string; kind: BlockKind | 'example'; source: BlockSource }) => string;
}

/** What a kept kind, flow or set of rules brings: the parts of an app it is. */
export interface KeptThing {
  id: string;
  name: string;
  recordTypes: { name: string }[];
  workflows: unknown[];
  policy?: unknown;
}

/** What a community pack's id begins with. */
const PACK = 'pack:';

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
        'A part `find_building_blocks` found, ready to insert into the template with your patch tool. Take one to ' +
        'put it in, not to look at it: the record types it needs go into the space as it is taken, and stay. ' +
        'Says what it reads, and turns on the feature a feature’s part belongs to.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          source: { type: 'string', enum: [...BLOCK_SOURCES] },
        },
        required: ['id', 'source'],
      },
      writes: !!host.installRecordType || !!host.featurePart,
    },
    {
      name: FIND_BUILDING_BLOCKS,
      description:
        'Look through what the person has kept in their library ("mine"), what other communities share in the ' +
        'Commons ("marketplace"), the parts the features here bring (polls, charts, graphs, calls) and the pieces ' +
        'of the designs the app is built with (the library’s Built in, "examples"), before making ' +
        'something new: parts of layouts, views, templates, themes, record types, flows, rules. Answers id, ' +
        'name, kind and where each is from, theirs first and then the closest match. A theme says how it looks; a pack ' +
        'is reactions, roles or a way to decide (consent, a vote), added with use_kept. With nothing given, or nothing ' +
        'matching, answers the names of everything there is.',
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
        'Keep something of this space in the person’s own library, to put into another space later: a record ' +
        'type or a flow by its name, the space’s rules, or its look. The person is asked first.',
      parameters: {
        type: 'object',
        properties: {
          what: { type: 'string', enum: ['recordType', 'flow', 'rules', 'theme'] },
          name: { type: 'string', description: 'The record type or flow, by name.' },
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
              : `the ${what === 'flow' ? 'flow' : 'record type'}${name ? ` "${name}"` : ''}`;
        return `Keep ${thing} in your library, to use in other spaces?`;
      },
    });

  if (host.readKept && host.addRecordTypes)
    tools.push({
      name: USE_KEPT,
      description:
        'Use a record type, flow, set of rules or pack (an id `find_building_blocks` gave) in this space. Kinds of ' +
        'record it brings are put in, and a pack is added whole; a flow or rules come back as JSON for you to save ' +
        'with flow_save or policy_update, which check them and ask the person.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' }, source: { type: 'string', enum: [...BLOCK_SOURCES] } },
        required: ['id', 'source'],
      },
      writes: true,
      confirm: (args) => {
        if (text(args.id)?.startsWith(PACK))
          return 'Add this pack’s reactions, roles and ways to decide to this space, for everyone in it?';
        const from = sourceOf(args.source);
        return `Use this from ${from === 'mine' ? 'your library' : SOURCE_NAME[from]} in this space? Any record types it brings are added.`;
      },
    });

  if (host.examples && host.readExample)
    tools.push(
      {
        name: FIND_EXAMPLES,
        description:
          'Look through what the app is built with (the library’s Built in, WE’s examples): whole designs — a space template with its views, themes, parts and kinds of ' +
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
          'it), its labels, its themes as JSON, and the ids of its views, parts and record types — each one to ' +
          'use with use_part or use_kept and `source: "examples"`, or to learn from.',
        parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        writes: false,
      },
    );

  if (host.open)
    tools.push({
      name: OPEN_IN_LIBRARY,
      description:
        'Open the library on the person’s screen at something found with find_building_blocks or find_examples, ' +
        'for them to see it whole: its own page (what it is, what it holds, where it is used) where it has one, ' +
        'the shelf it is on otherwise. Use it when they are choosing, or ask to see something; it changes nothing. ' +
        'An example (a whole design from find_examples) is `kind: "example"` with `source: "examples"`.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: [...BLOCK_KINDS, 'example'] },
          source: { type: 'string', enum: [...BLOCK_SOURCES] },
        },
        required: ['id', 'kind', 'source'],
      },
      writes: false,
    });

  return {
    tools,
    async call(name, args): Promise<SessionAnswer> {
      switch (name) {
        case OPEN_IN_LIBRARY: {
          const id = text(args.id);
          const kind = args.kind;
          if (!id) return { text: 'Error: Give the `id` find_building_blocks or find_examples answered.' };
          if (kind !== 'example' && !BLOCK_KINDS.includes(kind as BlockKind))
            return { text: `Error: \`kind\` is one of ${[...BLOCK_KINDS, 'example'].join(', ')}.` };
          return { text: host.open!({ id, kind: kind as BlockKind | 'example', source: sourceOf(args.source) }) };
        }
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
          if (what !== 'recordType' && what !== 'flow' && what !== 'rules' && what !== 'theme')
            return { text: 'Error: `what` is one of recordType, flow, rules, theme.' };
          if ((what === 'recordType' || what === 'flow') && !text(args.name))
            return { text: `Error: Name the ${what === 'recordType' ? 'record type' : 'flow'} to keep.` };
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
      `It reads ${lifted.recordTypes.length ? lifted.recordTypes.join(', ') : 'no record types'}.`,
    wrote: [{ entity: 'Template', id, change: 'created', place: 'library' }],
  };
}

async function usePart(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const id = text(args.id);
  const source = sourceOf(args.source);
  if (!id) return { text: 'Error: Give the part’s `id`, as find_building_blocks answered it.' };
  if (source === 'features') {
    const feature = await host.featurePart?.(id);
    return feature ? placeFeaturePart(feature) : { text: `Error: No feature here has a part ${id}.` };
  }
  const part = await host.readPart(id, source);
  if (!part) return { text: `Error: There is no part ${id} in ${SOURCE_NAME[source]}.` };
  if (part.meta?.role !== 'part') return { text: `Error: ${id} is not a part; only parts are put into a layout.` };

  const here = new Set(host.recordTypes());
  const missing = (part.meta.recordTypes ?? []).filter((k) => !here.has(k));
  const installed: string[] = [];
  const lacking: string[] = [];
  for (const kind of missing) {
    if (
      host.installRecordType &&
      (await host.installRecordType(kind, source === 'examples' ? id : undefined).catch(() => false))
    )
      installed.push(kind);
    else lacking.push(kind);
  }
  const node = insertablePart(part);
  host.hold?.(id, node);
  const words = source === 'examples' ? await host.bringWords?.(id).catch(() => []) : undefined;
  return {
    text: [
      host.hold
        ? `"${part.meta.name}" is ready. Put it in by name, without copying it out: where a patch or a new view takes a node, write ${JSON.stringify({ use: id })} (a patch: { targetId: <the parent>, insert: { children: { node: ${JSON.stringify({ use: id })} } } }). Once it is in, template_read shows its nodes to change, its words among them.`
        : `"${part.meta.name}", as a node to insert (with a patch: { targetId: <the parent>, insert: { children: { node } } }):\n${JSON.stringify(node)}`,
      part.meta.description ? `What it is: ${part.meta.description}` : '',
      installed.length
        ? `The space has the record types it needs now: ${installed.join(', ')} ${installed.length === 1 ? 'was' : 'were'} put in.`
        : '',
      words?.length ? `Added what it counts people by: ${words.join(', ')}.` : '',
      readsOf(part),
      examplesOf(part),
      lacking.length
        ? `It reads ${lacking.join(', ')}, which this space does not have and nothing here keeps: define ${lacking.length === 1 ? 'it' : 'them'} with the fields it reads before inserting, or it draws empty.`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** What a part draws, query by query: the records to make for it to show something. */
function readsOf(part: TemplateSchema): string {
  const queries = Object.entries((part as { $queries?: Record<string, unknown> }).$queries ?? {}).flatMap(
    ([name, query]) => {
      const { entity, where } = (query ?? {}) as { entity?: unknown; where?: unknown };
      if (typeof entity !== 'string') return [];
      return [`${name} = ${entity}${where ? ` where ${JSON.stringify(where)}` : ''}`];
    },
  );
  return queries.length
    ? `It draws the space’s own records, and is empty until there are some: ${queries.join('; ')}.`
    : '';
}

/** One example row of each thing a part draws, so the records made for it have the same shape. */
function examplesOf(part: TemplateSchema): string {
  const sample = (part.meta as { sample?: Record<string, unknown> } | undefined)?.sample;
  const rows = Object.entries(sample ?? {}).flatMap(([name, list]) => {
    const row = Array.isArray(list) ? (list[0] as Record<string, unknown> | undefined) : undefined;
    if (!row || typeof row !== 'object') return [];
    const { id: _id, author: _author, createdAt: _createdAt, ...fields } = row;
    const said = JSON.stringify(withoutFiles(fields));
    return said.length > 2 && said.length < 600 ? [`${name}: ${said}`] : [];
  });
  return rows.length
    ? `An example row of each (a date written "@…" is counted from today; write a real one): ${rows.join('; ')}.`
    : '';
}

async function usePack(host: LibraryHost, id: string): Promise<SessionAnswer> {
  if (!host.addPack) return { text: 'Error: Packs cannot be added here.' };
  const pack = (await host.find(['features'])).find((b) => b.id === id);
  if (!pack) return { text: `Error: There is no pack ${id}. find_building_blocks with kind "pack" lists them.` };
  const problems = await host.addPack(id);
  return {
    text: problems.length
      ? `Error: "${pack.name}" was not added: ${problems.join('; ')}`
      : `Added "${pack.name}" to the space: ${pack.description} What was there already was left as it was.`,
  };
}

async function useKept(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const id = text(args.id);
  const source = sourceOf(args.source);
  if (!id) return { text: 'Error: Give the `id` find_building_blocks answered.' };
  if (id.startsWith(PACK)) return usePack(host, id);
  const kept = await host.readKept!(id, source);
  if (!kept) return { text: `Error: There is no record type, flow or rules ${id} in ${SOURCE_NAME[source]}.` };
  const here = new Set(host.recordTypes());
  const adding = kept.recordTypes.filter((t) => !here.has(t.name));
  if (adding.length) {
    const problems = await host.addRecordTypes!(kept.id, adding);
    if (problems.length) return { text: `Error: The record types could not be put in: ${problems.join('; ')}` };
  }
  const lines = [
    adding.length
      ? `Put the record types ${adding.map((t) => t.name).join(', ')} into the space.`
      : kept.recordTypes.length
        ? `The space has its record types (${kept.recordTypes.map((t) => t.name).join(', ')}) already.`
        : '',
    ...kept.workflows.map((flow) => `A flow to save with flow_save (as new): ${JSON.stringify(flow)}`),
    kept.policy
      ? `Rules to set with policy_update, after reading the space's with policy_read (a role they name that the space lacks is one to make first, or to leave out): ${JSON.stringify(kept.policy)}`
      : '',
  ].filter(Boolean);
  // Not reported as written: a record type is not something Undo takes away, as define_model's is not.
  return { text: lines.join('\n') };
}

/** A word without its ending, so "votes" and "voting" find "vote". Short words are left alone. */
const stem = (word: string) => (word.length > 4 ? word.replace(/(ings?|ers?|ed|es|s|e)$/, '') : word);

const oneLine = (b: BuildingBlock, here: ReadonlySet<string>) => {
  const adds = (b.recordTypes ?? []).filter((kind) => !here.has(kind));
  return `- ${b.id} (${b.kind}, ${b.source === 'mine' ? 'theirs' : b.source}): ${b.name}${b.description ? ` — ${b.description}` : ''}${adds.length ? ` Adds to the space: ${adds.join(', ')}.` : ''}`;
};

/** Everything there is, by kind and source, as names: what to ask for when a search finds nothing. */
function namesOf(blocks: BuildingBlock[]): string {
  const groups = new Map<string, string[]>();
  for (const b of blocks) {
    const group = `${b.kind}, ${b.source === 'mine' ? 'theirs' : b.source}`;
    groups.set(group, [...(groups.get(group) ?? []), `${b.name} (${b.id})`]);
  }
  return [...groups].map(([group, names]) => `${group}: ${names.join('; ')}`).join('\n');
}

async function findBlocks(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const kind = args.kind;
  if (kind !== undefined && !BLOCK_KINDS.includes(kind as BlockKind))
    return { text: `Error: \`kind\` is one of ${BLOCK_KINDS.join(', ')}.` };
  const from: BlockSource[] = BLOCK_SOURCES.includes(args.from as BlockSource)
    ? [args.from as BlockSource]
    : [...BLOCK_SOURCES];
  const words = wordsOf(args.about).map(stem);
  const here = new Set(host.recordTypes());
  const all = (await host.find(from))
    .filter((b) => !kind || b.kind === kind)
    .sort((x, y) => BLOCK_SOURCES.indexOf(x.source) - BLOCK_SOURCES.indexOf(y.source));
  const where = from.map((s) => SOURCE_NAME[s]).join(' or ');
  if (!all.length) return { text: `Nothing ${typeof kind === 'string' ? `of kind ${kind} ` : ''}in ${where}.` };
  // Everything, when it is short enough to read with what each is; otherwise the names alone.
  if (!words.length)
    return { text: all.length <= SEARCH_LIMIT ? all.map((b) => oneLine(b, here)).join('\n') : namesOf(all) };
  const found = all
    .map((b) => {
      const name = b.name.toLowerCase();
      const about = b.description.toLowerCase();
      const score = words.reduce((n, w) => n + (name.includes(w) ? 2 : about.includes(w) ? 1 : 0), 0);
      return { b, score };
    })
    .filter(({ score }) => score > 0)
    // Theirs before anybody else's, then the closest match.
    .sort((x, y) => Number(y.b.source === 'mine') - Number(x.b.source === 'mine') || y.score - x.score)
    .slice(0, SEARCH_LIMIT)
    .map(({ b }) => oneLine(b, here));
  if (found.length) return { text: found.join('\n') };
  return { text: `Nothing matches that in ${where}. What there is:\n${namesOf(all)}` };
}

/** How many blocks a search answers with. */
const SEARCH_LIMIT = 20;

/** Lists of plain rows cut to the first two, so a chart's copy shows its shape and not a year of days. */
function fewRows<T>(value: T): T {
  if (Array.isArray(value)) {
    const rows = value as unknown[];
    const plain = rows.every((r) => r && typeof r === 'object' && !Array.isArray(r) && !('type' in r) && !('$' in r));
    return (rows.length > 4 && plain ? rows.slice(0, 2) : rows.map(fewRows)) as T;
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fewRows(entry)])) as T;
}

/** A feature's part, as a node: placed by name where it takes inputs, as a copy to bind where it shows samples. */
function placeFeaturePart(part: FeaturePart): SessionAnswer {
  const place = {
    type: '$part',
    props: {
      id: part.id,
      ...(part.inputs.length ? { inputs: Object.fromEntries(part.inputs.map((i) => [i.name, '…'])) } : {}),
    },
  };
  return {
    text: [
      `"${part.name}", from ${part.feature}. Insert it by name (a patch: { targetId: <the parent>, insert: { children: { node } } }):`,
      JSON.stringify(place),
      part.inputs.length
        ? `Give each input an expression or a value: ${part.inputs.map((i) => `${i.name}${i.description ? ` (${i.description})` : ''}`).join('; ')}.`
        : '',
      !part.inputs.length && part.schema && JSON.stringify(part.schema).includes('"values"')
        ? `Placed by name it draws its own sample rows. To draw the space's, insert this copy instead, with each \`values\` an expression over rows with the same fields, and its words your own (long lists of rows are cut to two here): ${JSON.stringify(fewRows(part.schema))}`
        : '',
      part.off ?? '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

const wordsOf = (value: unknown) =>
  (text(value) ?? '')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);

async function findExamples(host: LibraryHost, args: Record<string, unknown>): Promise<SessionAnswer> {
  const about = wordsOf(args.about).map(stem);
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
      // What is inside it counts too, for less: a festival is found by its programme.
      const inside = [...e.contents.views, ...e.contents.parts, ...e.contents.recordTypes].join(' ').toLowerCase();
      return { e, score: about.reduce((n, w) => n + (hay.includes(w) ? 2 : inside.includes(w) ? 1 : 0), 0) };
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
          `  views: ${c.views.join(', ') || 'none'}; themes: ${c.themes.join(', ') || 'none'}; parts: ${c.parts.join(', ') || 'none'}; record types: ${c.recordTypes.join(', ') || 'none'}`,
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
        ? `Record types, for use_kept with source "examples": ${bundle.recordTypes.map((t) => `${t.name} (${piece(`recordType:${t.name}`)})`).join(', ')}`
        : '',
      ...themes.map(
        (t) =>
          `Theme ${t.name} (${piece(`theme:${t.id}`)}; ${themeLook(t.overrides)}): ${JSON.stringify(withoutFiles(t.overrides))}`,
      ),
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
