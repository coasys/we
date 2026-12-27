/**
 * dataToolset — a space's records, as tools for a conversation WE runs itself.
 *
 * A backend that runs agents brings its own tools for this: it holds the data and the policy, and
 * describes its own graph. These are for when WE runs the conversation instead (see
 * `docs/architecture/agents.md`), and they go through WE's own write path, so everything a write
 * passes for a person — the space's policy among it — it passes for an agent writing as them.
 *
 * Two kinds of tool, and the line between them is the one the decision record draws:
 *
 * - **Records in general** — describe, find, read, create, update, delete — over the entity proxies,
 *   for any entity the space knows, its own models included.
 * - **WE's conventions** — what only WE can say is right. `write_post` writes a composed document,
 *   and a reply as a response threaded under its subject, never as a child of anything; `in` puts a
 *   record into a collection in the order it keeps. A backend's generic tools can make each link
 *   these make, but not know which links a reply needs.
 *
 * - **Declared operations** — `list_operations` and `run_operation`: the writes WE (or a module, or
 *   an installed app) has declared as one transaction, with what each may write worked out from its
 *   definition. What a vote or a board takes is WE's convention, and the definition is where it is
 *   written down, so an agent runs it rather than reassembling it from single records.
 *
 * App configuration is left out on purpose: the person's settings, templates and themes (which have
 * tools of their own), and who may do what in the space.
 */
import {
  type EntityManifestEntry,
  type EntityManifestProperty,
  manifestEntries,
  RECORD_BASE_FIELDS,
} from '@we/backend-shared';
import { markdownToBlocks, writePost as writePostAs } from '@we/block-shared';
import {
  completeResponse,
  describeEffects,
  describeOperation,
  getEntityForDataset,
  getOperation,
  isOperationError,
  operationCatalog,
  type OperationCatalogEntry,
  withInterpretationDefaults,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

import type { SessionAnswer, SessionTool, SessionToolset } from '../core/conversation';

/** Core entities that are the app's configuration rather than what a space is about. */
const CONFIGURATION = new Set([
  'AgentSettings',
  'Amendment',
  'Conversation',
  'DirectMessage',
  'EdgeRoute',
  'ModelRun',
  'MutedAgent',
  'Placement',
  'Policy',
  'ReadMarker',
  'Role',
  'RoleGrant',
  'RoleRevocation',
  'Shape',
  'Space',
  'SpaceLandmark',
  'SpacePreference',
  'SpaceTemplatePreference',
  'Template',
  'Theme',
  'TypeStyle',
  'Wiring',
]);

/**
 * Collections that hold a conversation with a model about the space rather than the space's own
 * content: the assistant's (`assistant`) and the template editor's (`chat`). Members can see them,
 * but an agent reading its own conversation back as something the space says would loop on itself.
 */
export const CONVERSATION_KINDS: ReadonlySet<string> = new Set(['assistant', 'chat']);
const isConversation = (name: string, row: Record<string, unknown> | null | undefined) =>
  name === 'CollectionBlock' && typeof row?.kind === 'string' && CONVERSATION_KINDS.has(row.kind);

/** How many records a find answers at most, and how much of one long field it shows. */
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const MAX_FIELD = 400;
/** How many of a space's people are named. */
const PEOPLE_SHOWN = 40;

/** What a registered entity class offers, as far as these tools use it. */
interface RecordModel {
  findOne(dataset: unknown, query: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  findAll(dataset: unknown, query: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  create(dataset: unknown, fields: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ id: string }>;
  delete(dataset: unknown, id: string): Promise<unknown>;
}

/** The kinds of field a `define_model` property may be. `string` is `text`, as it was first called. */
export const MODEL_FIELD_TYPES = [
  'text',
  'paragraph',
  'link',
  'number',
  'boolean',
  'date',
  'select',
  'string',
] as const;
export type ModelFieldType = (typeof MODEL_FIELD_TYPES)[number];

/** The arguments of `define_model` and `extend_model` that say what a kind holds. */
const MODEL_MEMBERS = {
  properties: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: `Not ${RECORD_BASE_FIELDS.join(', ')}: every record has those already (say "writer" or "creator" rather than "author").`,
        },
        type: {
          type: 'string',
          enum: MODEL_FIELD_TYPES.slice(0, -1),
          description: 'paragraph is long text; link is a web address; select is one of `options`.',
        },
        required: { type: 'boolean' },
        options: { type: 'array', items: { type: 'string' }, description: 'For a select.' },
      },
      required: ['name', 'type'],
    },
  },
  links: {
    type: 'array',
    description:
      'Links to other kinds: { name: "location", to: "LocationBlock" } for where a record is, ' +
      '{ name: "photo", to: "ImageBlock" } for a picture, or a kind of this space. many for a list.',
    items: {
      type: 'object',
      properties: { name: { type: 'string' }, to: { type: 'string' }, many: { type: 'boolean' } },
      required: ['name', 'to'],
    },
  },
};

export interface ModelDefinition {
  name: string;
  description?: string;
  properties: { name: string; type: ModelFieldType; required?: boolean; options?: string[] }[];
  /**
   * Its links to other kinds: a place (`LocationBlock`), a picture (`ImageBlock`), or a record of the
   * space's own kinds. `many` for a list of them.
   */
  links?: { name: string; to: string; many?: boolean }[];
}

export interface DataToolsetOptions {
  /** The space the conversation is in, as the backend's dataset handle. */
  dataset: unknown;
  /**
   * The space's own models, beside WE's. A function is asked again at each call, so a kind
   * `define_model` adds is there for the next call of the same conversation.
   */
  models?: EntityManifestEntry[] | (() => EntityManifestEntry[]);
  /** The kinds the features on in the space bring (a Poll), read and written like WE's own. */
  featureModels?: () => EntityManifestEntry[];
  /** Define a new kind of record in the space, answering its name. Absent: the tool is not offered. */
  defineModel?: (definition: ModelDefinition) => Promise<string>;
  /** Add fields and links to a kind the space defined, answering its name. Absent: not offered. */
  extendModel?: (definition: ModelDefinition) => Promise<string>;
  /**
   * The `ModelRun` this conversation is, where the host keeps one. What the tools create then
   * carries it as `generatedBy`, and what they change on a record that already existed is kept as an
   * `Amendment` naming it, so a record a model wrote or changed says so. Absent: nothing is marked.
   */
  run?: string;
  /**
   * The agent the conversation acts as — the person, by their id. Declared operations run as them,
   * so the space's write check judges every write as it would theirs.
   */
  invoker: string;
  /**
   * How the host runs a declared operation — its own invocation, the one a template's press reaches:
   * queued behind the person's own presses on the same `serial` key, drawn before it lands, its args
   * prepared as every caller's are, and an entity chosen at call time judged as the host judges one.
   * `run_operation`, `update_record` and a `create_record` whose creation has rules go through it.
   */
  invoke: DataToolsetInvoke;
  /**
   * Ask for a record to move through one of the space's workflows — the host's own ask, the one a
   * person's drag or Agree press makes, answering what it came to (moved, waiting …). For a task it is
   * how its state changes where a state asks for agreement: the task's status is written once the move
   * has happened, and a write of it straight into such a state is refused. The ask counts as the
   * person's vote, so the tool asks them first. Absent: the tool is not offered.
   */
  moveRecord?: (workflow: string, record: string, move: { to: string }) => Promise<string>;
  /** The people in the space, by id and name: whom a field holding a person may name. Absent: not told. */
  people?: () => { id: string; name: string }[];
}

/** The host's way to run a declared operation, as far as these tools call it. */
export type DataToolsetInvoke = (
  name: string,
  args: Record<string, unknown>,
  options: { dataset: unknown; invoker: string },
) => Promise<unknown>;

/**
 * Entities whose creation has rules a bare create would skip, and the declared operation that holds
 * them — so `create_record` for one of these runs the operation, and an agent's record meets the rules
 * a person's press does (one reaction per person per type; a kind of involvement the space has, and
 * an answer only its own agent gives). Each row says how the tool's `fields` and `on` become the
 * operation's params, or what is missing.
 *
 * Add a row when an entity's creation gains an operation; an entity with none is created directly.
 */
const CREATED_THROUGH: Record<
  string,
  {
    operation: string;
    args: (fields: Record<string, unknown>, on: string | undefined) => Record<string, unknown> | string;
  }
> = {
  Signal: {
    operation: 'core.upsertSignal',
    args: (fields, on) =>
      on && str(fields.signalTypeId) && typeof fields.value === 'number'
        ? { node: on, signalType: fields.signalTypeId, value: fields.value }
        : 'Error: A Signal needs `on` (the record reacted to) and `fields` { signalTypeId, value }.',
  },
  Involvement: {
    operation: 'core.setInvolvement',
    args: (fields, on) =>
      Object.keys(fields).some((key) => key !== 'agent' && key !== 'kind')
        ? 'Error: An Involvement is made from `fields` { agent, kind } alone. Set anything else on it, such as a note, with update_record once it is made.'
        : on && str(fields.agent) && str(fields.kind)
          ? { node: on, agent: fields.agent, kind: fields.kind, on: true }
          : 'Error: An Involvement needs `on` (the record they are on) and `fields` { agent, kind }.',
  },
  // The space's vocabularies: a slug derived from the name, and refused when the space holds it.
  SignalType: named('core.createSignalType', 'A SignalType'),
  TaskState: named('core.createTaskState', 'A TaskState'),
  RelationshipType: named('core.createRelationshipType', 'A RelationshipType'),
  InvolvementType: named('core.createInvolvementType', 'An InvolvementType'),
};

/**
 * A record a community names, made by the operation that derives its slug: the fields it takes are
 * the operation's params, and the rest are the operation's to set (a slug it derives, a range its
 * mode fixes) or nobody's at creation (`retired`).
 */
function named(operation: string, what: string): (typeof CREATED_THROUGH)[string] {
  return {
    operation,
    args: (fields) => {
      if (!str(fields.name)) return `Error: ${what} needs \`fields.name\`.`;
      const params = getOperation(operation)?.params ?? {};
      const extra = Object.keys(fields).filter((key) => !(key in params));
      if (extra.length)
        return `Error: ${what} is made from ${Object.keys(params).join(', ')} — not ${extra.join(', ')}.`;
      return fields;
    },
  };
}

const coreEntries = (() => {
  let entries: EntityManifestEntry[] | undefined;
  return () =>
    (entries ??= manifestEntries(CORE_MANIFEST).filter(
      (entry) => !CORE_MANIFEST.entities[entry.name]?.abstract && !CONFIGURATION.has(entry.name),
    ));
})();

/**
 * Links every record may have that are made another way: by `in`, `respondsTo`, a reaction or an
 * involvement. Naming one among the fields would pass by what each of those does as well.
 */
const MADE_ELSEWHERE = new Set([...Object.keys(CORE_MANIFEST.entities.WeNode?.relations ?? {}), 'children']);
/** A link `fields` may set: the record's own, from its own end. */
const isSettable = (property: EntityManifestProperty) => !property.reverse && !MADE_ELSEWHERE.has(property.name);

const isRelation = (property: EntityManifestProperty) => property.isCollection || property.type === 'uri';
const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** A field's value as the model reads it: ids for related records, long text cut short. */
function shown(value: unknown, relation: boolean): unknown {
  if (relation) {
    const ids = (Array.isArray(value) ? value : value ? [value] : []).map((v) =>
      typeof v === 'string' ? v : (v as { id?: string })?.id,
    );
    return ids.length > 10 ? [...ids.slice(0, 10), `…${ids.length - 10} more`] : ids;
  }
  if (typeof value === 'string' && value.length > MAX_FIELD) return `${value.slice(0, MAX_FIELD)}…`;
  return value;
}

/** What a field held, as a write takes it back: a link as its id or ids, whatever was read with it. */
function held(entry: EntityManifestEntry, field: string, value: unknown): unknown {
  const property = entry.properties.find((p) => p.name === field);
  if (!property || !isRelation(property)) return value ?? null;
  const idOf = (v: unknown) => (typeof v === 'string' ? v : ((v as { id?: string } | null)?.id ?? null));
  return property.isCollection ? (Array.isArray(value) ? value.map(idOf).filter(Boolean) : []) : idOf(value);
}

export function createDataToolset(options: DataToolsetOptions): SessionToolset {
  const { dataset } = options;
  const own = () => (typeof options.models === 'function' ? options.models() : (options.models ?? []));
  const features = () => {
    const held = new Set([...coreEntries(), ...own()].map((e) => e.name));
    return (options.featureModels?.() ?? []).filter((e) => !held.has(e.name));
  };
  const entries = () => [...coreEntries(), ...own(), ...features()];
  const entryOf = (name: string) => entries().find((e) => e.name === name);

  const unknownEntity = (name: string) =>
    `Error: There is no kind of record called "${name}" here. The kinds are: ${entries()
      .map((e) => e.name)
      .join(', ')}. describe_space explains each.`;

  const model = (name: string) => getEntityForDataset(name, dataset) as RecordModel | undefined;

  /**
   * What a change did to a record that already existed, one `Amendment` per property, naming the
   * run, so a record a model changed says from what and by which run. Best effort: the change is
   * what was asked for and has been made, so a log that could not be written does not undo it.
   */
  const recordAmendments = async (
    entity: string,
    id: string,
    before: Record<string, unknown>,
    fields: Record<string, unknown>,
  ) => {
    const Amendment = model('Amendment');
    if (!Amendment || !options.run) return;
    const printed = (value: unknown) =>
      value === undefined || value === null
        ? ''
        : typeof value === 'string'
          ? value
          : typeof value === 'number' || typeof value === 'boolean'
            ? String(value)
            : (JSON.stringify(value) ?? '');
    for (const [property, value] of Object.entries(fields)) {
      const previousValue = printed(before[property]);
      const newValue = printed(value);
      if (previousValue === newValue) continue;
      try {
        await Amendment.create(dataset, {
          property,
          previousValue,
          newValue,
          nodeType: entity,
          node: id,
          run: options.run,
        });
      } catch (error) {
        console.warn(`agent tools: changed "${property}" on ${entity} ${id} but could not record it`, error);
      }
    }
  };

  /** The space's own record, or null for a dataset with none. */
  async function spaceRecord(): Promise<Record<string, unknown> | null> {
    try {
      return (await model('Space')?.findOne(dataset, { include: { root: true } })) ?? null;
    } catch {
      return null;
    }
  }

  async function spaceRoot(): Promise<{ id: string; name: string }> {
    const space = await spaceRecord();
    return {
      id: (space?.root as { id?: string } | undefined)?.id ?? '',
      name: typeof space?.name === 'string' ? space.name : '',
    };
  }

  function row(entry: EntityManifestEntry, record: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { id: record.id };
    for (const property of entry.properties) {
      const value = record[property.name];
      if (value === undefined || value === null || value === '') continue;
      out[property.name] = shown(value, isRelation(property));
    }
    return out;
  }

  /** Where a write puts the record: in a collection, or as a response to something. */
  function placement(args: Record<string, unknown>): { parent?: Record<string, unknown>; error?: string } {
    const inId = str(args.in);
    const respondsTo = str(args.respondsTo);
    if (inId && respondsTo)
      return { error: 'Error: A record is either in a collection (`in`) or a response (`respondsTo`), never both.' };
    if (inId) return { parent: { id: inId, relation: 'children', entity: 'CollectionBlock' } };
    if (respondsTo) return { parent: { id: respondsTo, relation: 'responses' } };
    return {};
  }

  const describe = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity);
    if (name) {
      const entry = entryOf(name);
      if (!entry) return { text: unknownEntity(name) };
      const declared = CORE_MANIFEST.entities[name];
      const lines = [`${name}${declared?.description ? ` — ${declared.description}` : ''}`];
      if (entry.interpretationHint) lines.push(entry.interpretationHint);
      for (const p of entry.properties) {
        const options = declared?.properties[p.name]?.options ?? p.options?.map((option) => option.value);
        lines.push(
          isRelation(p)
            ? `- ${p.name}: ${p.isCollection ? 'many' : 'one'} ${p.relatedEntity || 'record'}${p.ordered ? ', in order' : ''}${
                p.reverse
                  ? ` (read from the other end${p.relatedEntity && p.reverseOf ? `: set \`${p.reverseOf}\` on the ${p.relatedEntity}` : ''})`
                  : isSettable(p)
                    ? p.isCollection
                      ? ' (a link: set the whole list of ids)'
                      : ' (a link: set its id)'
                    : ''
              }`
            : `- ${p.name}: ${p.json ? 'a list or an object' : p.type}${p.required ? ', required' : ''}${options?.length ? ` — one of ${options.join(', ')}` : ''}${p.interpretationHint ? ` — ${p.interpretationHint}` : ''}`,
        );
      }
      const through = CREATED_THROUGH[name] && getOperation(CREATED_THROUGH[name].operation)?.params;
      if (through && !('node' in through))
        lines.push(
          `To make one, give create_record: ${Object.entries(through)
            .map(([field, p]) => `${field} (${p.type}${p.required ? ', required' : ''})`)
            .join(', ')}. Anything else, its slug among them, is worked out.`,
        );
      return { text: lines.join('\n') };
    }
    const root = await spaceRoot();
    const people = options.people?.().slice(0, PEOPLE_SHOWN) ?? [];
    const kinds = entries().map((e) => {
      const description = CORE_MANIFEST.entities[e.name]?.description;
      const from = own().some((m) => m.name === e.name)
        ? ' (this space’s own)'
        : features().some((m) => m.name === e.name)
          ? ' (from a feature that is on)'
          : '';
      return `- ${e.name}${description ? ` — ${description}` : from}`;
    });
    return {
      text: [
        `The space${root.name ? ` "${root.name}"` : ''}. Its top-level collection is ${root.id || 'not known'}: what is posted to the space goes there.`,
        '',
        'How WE links records:',
        '- A collection (CollectionBlock) holds its children in order; `kind` says what it is: post, reply, feed, board, column…',
        '- A reply is a response to what it answers, never a child of anything. write_post with `respondsTo` makes one.',
        '- Something made in a collection is its child: `in` on create_record or write_post.',
        '- A link a kind has of its own (a Project’s tasks, a Booking’s room) is a field: give the linked record’s id, or the list of ids, among `fields`.',
        '',
        'The kinds of record here (describe_space with `entity` for one’s fields):',
        ...kinds,
        ...(people.length
          ? [
              '',
              'The people here, for a field that holds a person:',
              ...people.map((p) => `- ${JSON.stringify(p.name)}: ${p.id}`),
            ]
          : []),
      ].join('\n'),
    };
  };

  const find = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity) ?? '';
    const entry = entryOf(name);
    const Model = entry && model(name);
    if (!entry || !Model) return { text: unknownEntity(name) };
    const where = args.where === undefined ? undefined : args.where;
    if (where !== undefined && !isObject(where)) return { text: 'Error: `where` is an object, as a $query takes.' };
    const placed = placement(args);
    if (placed.error) return { text: placed.error };
    const limit = Math.min(Math.max(Number(args.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const rows = await Model.findAll(dataset, {
      ...(where ? { where } : {}),
      ...(isObject(args.order) ? { order: args.order } : {}),
      ...(placed.parent ? { parent: placed.parent } : {}),
      limit: limit + 1,
    });
    const more = rows.length > limit;
    const list = rows
      .slice(0, limit)
      .filter((r) => !isConversation(name, r))
      .map((r) => row(entry, r));
    return {
      text:
        list.length === 0
          ? `No ${name} records match.`
          : `${JSON.stringify(list)}${more ? `\nThere are more than ${limit}: narrow \`where\`, or raise \`limit\` (up to ${MAX_LIMIT}).` : ''}`,
    };
  };

  const read = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity) ?? '';
    const id = str(args.id);
    const entry = entryOf(name);
    const Model = entry && model(name);
    if (!entry || !Model) return { text: unknownEntity(name) };
    if (!id) return { text: 'Error: Give the `id` of the record to read.' };
    const record = await Model.findOne(dataset, { where: { id } });
    return {
      text:
        record && !isConversation(name, record)
          ? JSON.stringify(row(entry, record))
          : `Error: There is no ${name} with the id ${id}.`,
    };
  };

  const fieldsProblem = (entry: EntityManifestEntry, fields: Record<string, unknown>) => {
    for (const p of entry.properties) {
      if (!(p.name in fields) || !isRelation(p)) continue;
      if (p.reverse)
        return (
          `Error: \`${p.name}\` is read from the other end and is not set here: update the ` +
          `${p.relatedEntity || 'record'} and put this record’s id in its ${p.reverseOf ? `\`${p.reverseOf}\`` : 'own link'}.`
        );
      if (!isSettable(p)) continue;
      const value = fields[p.name];
      const isId = (v: unknown) => typeof v === 'string' && !!v.trim();
      if (p.isCollection ? !Array.isArray(value) || !value.every(isId) : value !== null && !isId(value))
        return `Error: \`${p.name}\` links to ${p.isCollection ? 'several records: give a list of their ids' : 'one record: give its id'}${p.relatedEntity ? ` (${p.relatedEntity})` : ''}.`;
    }
    const names = new Set(entry.properties.filter((p) => !isRelation(p) || isSettable(p)).map((p) => p.name));
    const unknown = Object.keys(fields).filter((key) => !names.has(key));
    return unknown.length
      ? `Error: ${entry.name} has no field ${unknown.map((k) => `\`${k}\``).join(', ')}. Its fields: ${[...names].join(', ')}.`
      : undefined;
  };

  const createRecord = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity) ?? '';
    const entry = entryOf(name);
    const Model = entry && model(name);
    if (!entry || !Model) return { text: unknownEntity(name) };
    const fields = isObject(args.fields) ? args.fields : {};
    const problem = fieldsProblem(entry, fields);
    if (problem) return { text: problem };
    const through = CREATED_THROUGH[name];
    if (through) return createThrough(name, through, fields, str(args.on));
    const placed = placement(args);
    if (placed.error) return { text: placed.error };
    // A new feed starts with its space's interpretation defaults, as the app's own `record.create` writes it.
    const stamped =
      name === 'CollectionBlock' && fields.mode === 'feed'
        ? withInterpretationDefaults(name, fields, await spaceRecord())
        : fields;
    // Marked in the same write, so the record is never seen without it.
    const marked = options.run ? { ...stamped, generatedBy: options.run } : stamped;
    const created = await Model.create(dataset, marked, placed.parent ? { parent: placed.parent } : undefined);
    if (placed.parent?.relation === 'responses') await completeResponse(dataset, created.id, String(placed.parent.id));
    return {
      text: `Made a ${name}: ${created.id}.`,
      wrote: [{ entity: name, id: created.id, change: 'created' }],
    };
  };

  /** What a new kind of involvement or reaction is named by in a template, which is worked out as it is made. */
  const slugOf = async (name: string, id: string): Promise<string> => {
    const [row] =
      (await model(name)
        ?.findAll(dataset, { where: { id } })
        .catch(() => [])) ?? [];
    const slug = (row as { slug?: unknown } | undefined)?.slug;
    return typeof slug === 'string' && slug ? ` Its slug is \`${slug}\`, which is the \`kind\` a template names.` : '';
  };

  /** A record whose creation has rules, made by the operation that holds them. */
  const createThrough = async (
    name: string,
    through: (typeof CREATED_THROUGH)[string],
    fields: Record<string, unknown>,
    on: string | undefined,
  ): Promise<SessionAnswer> => {
    const params = through.args(fields, on);
    if (typeof params === 'string') return { text: params };
    try {
      const made = await options.invoke(through.operation, params, { dataset, invoker: options.invoker });
      // An operation answers with the id of what it made, or with the record.
      const id = typeof made === 'string' ? made : (made as { id?: unknown } | undefined)?.id;
      return typeof id === 'string'
        ? { text: `Made a ${name}: ${id}.${await slugOf(name, id)}`, wrote: [{ entity: name, id, change: 'created' }] }
        : { text: `Made a ${name}.` };
    } catch (error) {
      if (isOperationError(error)) return { text: `Error: The ${name} was not made: ${error.message}` };
      throw error;
    }
  };

  const updateRecord = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity) ?? '';
    const id = str(args.id);
    const entry = entryOf(name);
    const Model = entry && model(name);
    if (!entry || !Model) return { text: unknownEntity(name) };
    if (!id) return { text: 'Error: Give the `id` of the record to change.' };
    const fields = isObject(args.fields) ? args.fields : {};
    if (!Object.keys(fields).length) return { text: 'Error: `fields` says nothing to change.' };
    const problem = fieldsProblem(entry, fields);
    if (problem) return { text: problem };
    // Read first: kept with the change so it can be undone, and logged against the run where there is one.
    const before = await Model.findOne(dataset, { where: { id } });
    try {
      // The app's own edit, so the write is queued, drawn and judged as a person's edit is.
      await options.invoke('core.editRecord', { entity: name, id, fields }, { dataset, invoker: options.invoker });
    } catch (error) {
      if (isOperationError(error)) return { text: `Error: The ${name} was not changed: ${error.message}` };
      throw error;
    }
    if (before)
      await recordAmendments(
        name,
        id,
        Object.fromEntries(Object.keys(fields).map((key) => [key, held(entry, key, before[key])])),
        fields,
      );
    return {
      text: `Changed ${name} ${id}: ${Object.keys(fields).join(', ')}.`,
      wrote: [
        {
          entity: name,
          id,
          change: 'updated',
          ...(before
            ? { before: Object.fromEntries(Object.keys(fields).map((key) => [key, held(entry, key, before[key])])) }
            : {}),
        },
      ],
    };
  };

  const deleteRecord = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.entity) ?? '';
    const id = str(args.id);
    const entry = entryOf(name);
    const Model = entry && model(name);
    if (!entry || !Model) return { text: unknownEntity(name) };
    if (!id) return { text: 'Error: Give the `id` of the record to delete.' };
    await Model.delete(dataset, id);
    return { text: `Deleted ${name} ${id}.`, wrote: [{ entity: name, id, change: 'deleted' }] };
  };

  const writePost = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const text = str(args.text);
    if (!text) return { text: 'Error: Give the `text` of the post.' };
    const kind = str(args.kind) ?? (args.respondsTo ? 'reply' : 'post');
    const placed = placement(args);
    if (placed.error) return { text: placed.error };
    // "poll" is a kind of record, not a kind of post: writing one here would say it was made and make something else.
    const record = entries().find((e) => e.name.toLowerCase() === kind.toLowerCase());
    if (record)
      return {
        text: `Error: A ${record.name} is a record of its own, not a post: make it with create_record and entity "${record.name}".`,
      };
    const respondsTo = str(args.respondsTo);
    // With nowhere named, a post goes in the space's top-level collection, as the app's own does.
    const container = respondsTo ? undefined : (str(args.in) ?? ((await spaceRoot()).id || undefined));
    try {
      // The composer's own write: `core.createPost`, a reply threaded in the same write.
      const id = await writePostAs(dataset, markdownToBlocks(text), {
        invoker: options.invoker,
        kind,
        ...(container ? { container } : {}),
        ...(respondsTo ? { respondsTo } : {}),
        ...(options.run ? { generatedBy: options.run } : {}),
      });
      return {
        text: `Wrote a ${kind}, a CollectionBlock: ${id}.`,
        wrote: [{ entity: 'CollectionBlock', id, change: 'created' }],
      };
    } catch (error) {
      if (isOperationError(error)) return { text: `Error: The post could not be written: ${error.message}` };
      throw error;
    }
  };

  /** The fields and links a definition names, or what is wrong with them. */
  const membersOf = (
    name: string,
    args: Record<string, unknown>,
  ): { definition: ModelDefinition; error?: undefined } | { error: string } => {
    const properties = Array.isArray(args.properties) ? args.properties : [];
    const fields = properties.flatMap((p) =>
      isObject(p) && str(p.name) && (MODEL_FIELD_TYPES as readonly string[]).includes(String(p.type))
        ? [
            {
              name: String(p.name),
              type: p.type as ModelFieldType,
              required: p.required === true,
              ...(Array.isArray(p.options) ? { options: p.options.map(String).filter(Boolean) } : {}),
            },
          ]
        : [],
    );
    if (fields.length !== properties.length)
      return {
        error:
          'Error: `properties` is a list of { name, type } with type one of ' +
          MODEL_FIELD_TYPES.slice(0, -1).join(', ') +
          '.',
      };
    const select = fields.find((f) => f.type === 'select' && !f.options?.length);
    if (select) return { error: 'Error: ' + select.name + ' is a select: give its `options`.' };
    const linkArgs = Array.isArray(args.links) ? args.links : [];
    const links = linkArgs.flatMap((l) =>
      isObject(l) && str(l.name) && str(l.to) ? [{ name: str(l.name)!, to: str(l.to)!, many: l.many === true }] : [],
    );
    if (links.length !== linkArgs.length) return { error: 'Error: `links` is a list of { name, to, many? }.' };
    const unknown = links.find((l) => l.to !== name && !entryOf(l.to));
    if (unknown) return { error: unknownEntity(unknown.to) };
    if (!fields.length && !links.length) return { error: 'Error: Give the kind at least one property or link.' };
    return {
      definition: {
        name,
        description: str(args.description),
        properties: fields,
        ...(links.length ? { links } : {}),
      },
    };
  };

  const defineModel = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.name);
    if (!name || !/^[A-Z][A-Za-z0-9]*$/.test(name))
      return { text: 'Error: `name` is the kind of record in PascalCase, e.g. "Sighting".' };
    if (entryOf(name))
      return {
        text:
          `Error: There is already a kind of record called ${name}.` +
          (options.extendModel && own().some((e) => e.name === name) ? ' Add to it with extend_model.' : ''),
      };
    const members = membersOf(name, args);
    if (members.error !== undefined) return { text: members.error };
    const defined = await options.defineModel!(members.definition);
    return {
      text: entryOf(defined)
        ? `Defined ${defined}. Records of it can be made now, and a template can query it.`
        : `Defined ${defined}. Records of it can be made once the space has taken it in.`,
    };
  };

  const extendModel = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.name) ?? '';
    if (!own().some((e) => e.name === name))
      return {
        text: entryOf(name)
          ? `Error: ${name} is not one this space defined, so it cannot be added to. Define a kind of the space’s own that links to it.`
          : unknownEntity(name),
      };
    const members = membersOf(name, args);
    if (members.error !== undefined) return { text: members.error };
    const { properties, links = [] } = members.definition;
    try {
      await options.extendModel!(members.definition);
    } catch (error) {
      return { text: `Error: ${name} was not changed: ${error instanceof Error ? error.message : String(error)}` };
    }
    return {
      text: `Added to ${name}: ${[...properties, ...links].map((m) => m.name).join(', ')}. Records made before have nothing in them yet.`,
    };
  };

  const moveRecord = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const workflow = str(args.workflow);
    const record = str(args.record);
    const to = str(args.to);
    if (!workflow || !record || !to) return { text: 'Error: `workflow`, `record` and `to` are all needed.' };
    try {
      const outcome = await options.moveRecord!(workflow, record, { to });
      return { text: `Asked for ${record} to move to ${to}: ${outcome}.` };
    } catch (error) {
      return { text: `Error: The move was not asked for: ${error instanceof Error ? error.message : String(error)}` };
    }
  };

  /** One operation as the model reads it: what it does, what it takes, what it may write. */
  const operationLines = (entry: OperationCatalogEntry): string[] => {
    const params = Object.entries(entry.params);
    return [
      `- ${entry.name} — ${entry.description}`,
      `  params: ${
        params.length
          ? params
              .map(
                ([name, p]) =>
                  `${name} (${p.type}${p.required ? ', required' : ''})${p.description ? ` ${p.description}` : ''}`,
              )
              .join('; ')
          : 'none'
      }`,
      `  writes: ${describeEffects(entry.effects)}${entry.returns ? '; answers with a value' : ''}`,
    ];
  };

  const listOperations = (): Promise<SessionAnswer> => {
    const catalog = operationCatalog();
    if (!catalog.length) return Promise.resolve({ text: 'No operations are declared here. Use the record tools.' });
    return Promise.resolve({
      text: [
        'Declared operations: each runs as one write — all of it lands or none of it does. Prefer one to several record calls that do the same.',
        ...catalog.flatMap(operationLines),
      ].join('\n'),
    });
  };

  const runDeclared = async (args: Record<string, unknown>): Promise<SessionAnswer> => {
    const name = str(args.name) ?? '';
    if (!describeOperation(name))
      return {
        text: `Error: There is no operation called "${name}". list_operations lists them, by their full name (namespace.name).`,
      };
    if (args.args !== undefined && !isObject(args.args))
      return { text: 'Error: `args` is an object of the operation’s params.' };
    try {
      const returned = await options.invoke(name, isObject(args.args) ? args.args : {}, {
        dataset,
        invoker: options.invoker,
      });
      return {
        text: returned === undefined ? `Ran ${name}.` : `Ran ${name}. It answered: ${JSON.stringify(returned)}`,
      };
    } catch (error) {
      if (isOperationError(error))
        return { text: `Error: ${name} did not run (${error.class} ${error.code}): ${error.message}` };
      throw error;
    }
  };

  const entityParam = { type: 'string', description: 'The kind of record, e.g. "TaskBlock".' };
  const placeParams = {
    in: { type: 'string', description: 'A collection to put it in, by id.' },
    respondsTo: { type: 'string', description: 'What it answers, by id — makes it a response.' },
  };

  const tools: (SessionTool & { run: (args: Record<string, unknown>) => Promise<SessionAnswer> })[] = [
    {
      name: 'describe_space',
      description:
        'What the space holds: its kinds of record, how WE links them, and who is in it. With `entity`, that kind’s fields. Call it first.',
      parameters: { type: 'object', properties: { entity: { type: 'string', description: 'One kind of record.' } } },
      writes: false,
      run: describe,
    },
    {
      name: 'find_records',
      description: `Find records of one kind. \`where\` is a $query where-object; \`in\` and \`respondsTo\` narrow to one collection’s children or one record’s responses. At most ${MAX_LIMIT}.`,
      parameters: {
        type: 'object',
        properties: {
          entity: entityParam,
          where: { type: 'object', description: 'e.g. { "status": "todo" } or { "title": { "contains": "rota" } }' },
          order: { type: 'object', description: 'e.g. { "createdAt": "desc" }' },
          limit: { type: 'number', description: `How many, up to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.` },
          ...placeParams,
        },
        required: ['entity'],
      },
      writes: false,
      untrusted: true,
      run: find,
    },
    {
      name: 'read_record',
      description: 'One record, by kind and id: its fields, and the ids of what it links to.',
      parameters: {
        type: 'object',
        properties: { entity: entityParam, id: { type: 'string' } },
        required: ['entity', 'id'],
      },
      writes: false,
      untrusted: true,
      run: read,
    },
    {
      name: 'create_record',
      description:
        'Make a record. `fields` are its own fields and links (describe_space lists them; a link is the linked record’s id, or a list of ids). Put it in a collection with `in`, or make it a response with `respondsTo`. A reaction (Signal) or an involvement names the record it is on with `on`, and keeps the space’s rules: one reaction per person per type, replaced rather than added. For a post or a reply, use write_post.',
      parameters: {
        type: 'object',
        properties: {
          entity: entityParam,
          fields: { type: 'object' },
          ...placeParams,
          on: { type: 'string', description: 'For a Signal or an Involvement: the record it is on, by id.' },
        },
        required: ['entity', 'fields'],
      },
      writes: true,
      run: createRecord,
    },
    {
      name: 'update_record',
      description:
        'Change some of a record’s fields or links. Fields left out stay as they are; a link to several is the whole list of ids, so add to what is there.',
      parameters: {
        type: 'object',
        properties: { entity: entityParam, id: { type: 'string' }, fields: { type: 'object' } },
        required: ['entity', 'id', 'fields'],
      },
      writes: true,
      run: updateRecord,
    },
    {
      name: 'delete_record',
      description: 'Delete a record. The person is asked first.',
      parameters: {
        type: 'object',
        properties: { entity: entityParam, id: { type: 'string' } },
        required: ['entity', 'id'],
      },
      writes: true,
      confirm: (args) =>
        `Delete this ${typeof args.entity === 'string' ? args.entity : 'record'}? It cannot be brought back.`,
      run: deleteRecord,
    },
    {
      name: 'write_post',
      description:
        'Write a post, a message or a reply, as the composer would. A reply names what it answers with `respondsTo`; a message names its channel with `in`; a post with neither goes in the space. `text` is markdown: headings, lists, emphasis, inline code, code blocks and links are written as the composer would write them.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          kind: { type: 'string', description: 'post (default), reply (default with respondsTo), or message.' },
          ...placeParams,
        },
        required: ['text'],
      },
      writes: true,
      run: writePost,
    },
    {
      name: 'list_operations',
      description:
        'The declared operations here — named writes of several records, run as one — with their params and what each may write.',
      parameters: { type: 'object', properties: {} },
      writes: false,
      run: listOperations,
    },
    {
      name: 'run_operation',
      description:
        'Run a declared operation by its full name, with its params in `args`. Everything it writes lands together, or nothing does. One that deletes asks the person first.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'namespace.name, as list_operations gives it.' },
          args: { type: 'object', description: 'Its params.' },
        },
        required: ['name'],
      },
      writes: true,
      // Worded from the definition's effects, never from the model's account of what it is doing.
      confirm: (args: Record<string, unknown>) => {
        const entry = describeOperation(typeof args.name === 'string' ? args.name : '');
        return entry?.effects.destructive
          ? `${entry.description.replace(/\.$/, '')}? It ${describeEffects(entry.effects)}.`
          : undefined;
      },
      run: runDeclared,
    },
    ...(options.moveRecord
      ? [
          {
            name: 'move_record',
            description:
              'Ask for a record to move to another state of a workflow — "TaskStates" for a task’s state. Where the state asks for several people to agree, this is the person’s vote and the record moves once enough have asked; it answers moved, waiting, not-allowed, unmet, stalled or slow. A task’s status written with update_record into such a state is refused, so move it with this. The person is asked first.',
            parameters: {
              type: 'object',
              properties: {
                workflow: { type: 'string', description: 'The workflow’s name; "TaskStates" for a task.' },
                record: { type: 'string', description: 'The record, by id.' },
                to: { type: 'string', description: 'The state to move it to, by its slug.' },
              },
              required: ['workflow', 'record', 'to'],
            },
            writes: true,
            // A vote counts toward people agreeing, so it is cast only once the person says yes.
            confirm: (args: Record<string, unknown>) =>
              `Ask for ${str(args.record) || 'this record'} to move to ${str(args.to) || 'that state'}? This counts as your vote.`,
            run: moveRecord,
          },
        ]
      : []),
    ...(options.defineModel
      ? [
          {
            name: 'define_model',
            description:
              'Define a new kind of record for the space, when nothing describe_space lists fits. Everyone in the space gets it. The person is asked first.',
            parameters: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'PascalCase, e.g. "Sighting".' },
                description: { type: 'string' },
                ...MODEL_MEMBERS,
              },
              required: ['name', 'properties'],
            },
            writes: true,
            confirm: (args: Record<string, unknown>) =>
              `Add a new kind of record, ${typeof args.name === 'string' ? args.name : ''}, to this space for everyone in it?`,
            run: defineModel,
          },
        ]
      : []),
    ...(options.extendModel
      ? [
          {
            name: 'extend_model',
            description:
              'Add fields or links to a kind of record this space defined, e.g. a photo, or a tick for staying ' +
              'anonymous. Adding only: what is there cannot be renamed or removed. The person is asked first.',
            parameters: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'The kind, as describe_space lists it.' },
                ...MODEL_MEMBERS,
              },
              required: ['name'],
            },
            writes: true,
            confirm: (args: Record<string, unknown>) =>
              `Add to what a ${typeof args.name === 'string' ? args.name : 'record'} holds, for everyone in this space?`,
            run: extendModel,
          },
        ]
      : []),
  ];

  return {
    tools: tools.map(({ run: _run, ...tool }) => tool),
    async call(name, args) {
      const tool = tools.find((t) => t.name === name);
      return tool ? tool.run(args) : { text: `Error: Unknown tool: ${name}` };
    },
  };
}
