/**
 * The person's library, as the assistants reach it: what they have kept and what the marketplace
 * offers, a kept part read back, and a record type, flow, the rules or the look of the space on
 * screen kept — or a kept kind put into it.
 *
 * Not a store of its own. The library is the person's root dataset, as it always was: templates and
 * themes as `Template` and `Theme` records (a part is a `Template` with `meta.role: 'part'`), and the
 * rest as `BundleListing` records holding a bundle that brings that one thing, the record the
 * marketplace's apps already are. Keeping and putting back go through the paths an app's install
 * takes — `addRecordTypes`, the workflow store's save, the rules' own save — so nothing kept can do
 * more in a space than an installed app could.
 *
 * The examples are the third place to look: WE's own designs, built into the app as files rather
 * than records. Their pieces are listed under `<example>/<piece>` — a part or view by its id, a theme
 * as `theme:<id>`, a record type as `recordType:<name>` — and read back from the example they are in. The
 * features' parts are the fourth: named, not stored, and placed rather than copied.
 */
import {
  type BlockKind,
  type BlockSource,
  type BuildingBlock,
  examplePieceId,
  type FeaturePart,
  type Keepable,
  type KeptThing,
  themeLook,
} from '@we/agent-tools';
import type { Policy, WorkflowDefinition } from '@we/backend-shared';
import {
  asFileField,
  BundleListing,
  decodeJsonFile,
  decodeTemplateFile,
  encodeJsonFileData,
  encodeTemplateFile,
  getEntity,
  Template,
  Theme,
} from '@we/entities';
import {
  type Bundle,
  BUNDLE_FORMAT,
  bundleFormatVersionFor,
  type BundleRecordType,
  type ExampleEntry,
  type ExampleSummary,
  readBundle,
  type SpaceStarter,
  type SpaceStarterRecord,
  type TemplateSchema,
} from '@we/schema-shared';

import { inlineAssets } from '../bundles/assets';
import type { PackView } from '../packs/spacePacks';
import type { CatalogPart } from '../registries/partCatalog';
import { libraryPagePath, libraryWords } from './libraryPages';

/** What a listing brings, as its `kind` field says it and as a shelf asks for it. */
export const LISTING_KINDS: Record<Exclude<Keepable, 'theme'>, string> = {
  recordType: 'recordType',
  flow: 'workflow',
  rules: 'policy',
};

const BLOCK_OF_LISTING: Record<string, BlockKind> = { recordType: 'recordType', workflow: 'flow', policy: 'rules' };

/** Each kept thing's icon, as its shelf shows it. */
const ICON_OF_LISTING: Record<string, string> = {
  recordType: 'database',
  workflow: 'flow-arrow',
  policy: 'shield-check',
};

export interface LibraryDeps {
  /** The person's library: their root dataset. */
  library: () => unknown;
  /** The marketplace's dataset, where one is joined. */
  marketplace: () => unknown;
  /** The space on screen's dataset: where a part's example rows are read. */
  here: () => unknown;
  /** The space on screen's record types, flows and rules, as an exported app carries them. */
  space: () => {
    name: string;
    recordTypes: BundleRecordType[];
    workflows: WorkflowDefinition[];
    policy: Policy | undefined;
  } | null;
  /** Put record types into the space on screen, as an app's install does. Answers what went wrong. */
  addRecordTypes: (bundleId: string, types: readonly BundleRecordType[]) => Promise<string[]>;
  /** Keep the space's look among the person's own themes; answers its id. */
  keepTheme: () => Promise<string>;
  /** Read the library again once something is kept in it, so its lists show it. */
  changed?: () => void;
  now: () => number;
  /** Open the library at one of its pages, over whatever is on screen. Absent: `open_in_library` is not offered. */
  openPage?: (path: string) => void;
  /** The community packs, and adding one to the space on screen, answering what went wrong. Absent: none are offered. */
  packs?: { list: () => readonly PackView[]; add: (id: string) => Promise<string[]> };
  /** Add a starter's records to the space on screen, those it lacks; answers the ones added. */
  addMissing?: (starter: SpaceStarter) => Promise<SpaceStarterRecord[]>;
  /** The parts the features here publish, and turning a feature on in the space on screen. Absent: none are offered. */
  features?: {
    parts: () => CatalogPart[];
    /** Turn a feature on here; answers why it could not be, or nothing. */
    turnOn: (moduleId: string) => Promise<string | undefined>;
  };
  /** WE's examples, as their cards need them, and each whole, read on demand. Absent: none are offered. */
  examples?: { summaries: () => ExampleSummary[]; load: () => Promise<ExampleEntry[]> };
}

type Row = Record<string, unknown> & { id: string };
type Listable = { findAll: (dataset: unknown) => Promise<Row[]> };

const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** A template's kind, by the role its record mirrors. */
function templateKind(role: string): BlockKind | undefined {
  if (role === 'part') return 'part';
  if (role === 'view') return 'view';
  if (role === '' || role === 'space') return 'template';
  return undefined;
}

/** The example and the piece of it an examples source id names: `field-notes/theme:paper`. */
function splitPieceId(id: string): { example: string; piece: string } | undefined {
  const at = id.indexOf('/');
  return at > 0 ? { example: id.slice(0, at), piece: id.slice(at + 1) } : undefined;
}

/** Every piece of an example, as a building block. */
export function examplePieces(example: ExampleEntry): BuildingBlock[] {
  const source = 'examples' as const;
  const block = (piece: string, name: string, description: string, kind: BlockKind): BuildingBlock => ({
    id: examplePieceId(example.id, piece),
    name,
    description,
    kind,
    source,
  });
  const { bundle } = example;
  return [
    ...(bundle.templates ?? []).map((t) =>
      block(
        t.id,
        t.meta?.name ?? t.id,
        t.meta?.description ?? `From ${example.name}`,
        t.meta?.role === 'view' ? 'view' : 'template',
      ),
    ),
    ...example.parts.map((p) => ({
      ...block(p.id, p.meta?.name ?? p.id, p.meta?.description ?? `From ${example.name}`, 'part'),
      ...(p.meta?.recordTypes?.length ? { recordTypes: p.meta.recordTypes } : {}),
    })),
    ...[...(bundle.theme ? [bundle.theme] : []), ...(bundle.themes ?? [])].map((t) =>
      block(`theme:${t.id}`, t.name, `${themeLook(t.overrides)}. A look from ${example.name}`, 'theme'),
    ),
    ...(bundle.recordTypes ?? []).map((t) =>
      block(`recordType:${t.name}`, t.name, t.description ?? `A record type from ${example.name}`, 'recordType'),
    ),
  ];
}

export function createLibrary(deps: LibraryDeps) {
  const where = (source: BlockSource) =>
    source === 'mine' ? deps.library() : source === 'marketplace' ? deps.marketplace() : null;

  /** The examples whole, as the deps load them (once, there). */
  const allExamples = () => (deps.examples ? deps.examples.load() : Promise.resolve([]));
  const exampleOf = async (id: string) => (await allExamples()).find((e) => e.id === id);

  async function listIn(source: BlockSource): Promise<BuildingBlock[]> {
    if (source === 'examples') return (await allExamples().catch(() => [])).flatMap(examplePieces);
    if (source === 'features')
      return [
        ...(deps.features?.parts() ?? []).map((part): BuildingBlock => ({
          id: part.id,
          name: part.name,
          description: `${part.description}${part.description ? ' ' : ''}From ${part.module.name}.`,
          kind: 'part',
          source,
        })),
        ...(deps.packs?.list() ?? []).map((pack): BuildingBlock => ({
          id: pack.id,
          name: pack.name,
          description: [
            pack.description,
            pack.steps.length
              ? `Steps: ${pack.steps.map((s) => `${s.name}${s.detail ? ` (${s.detail})` : ''}`).join(', then ')}.`
              : `Adds ${pack.lines.map((line) => line.name).join(', ')}.`,
          ].join(' '),
          kind: 'pack',
          source,
        })),
      ];
    const dataset = where(source);
    if (!dataset) return [];
    const read = (entity: Listable) => entity.findAll(dataset).catch(() => [] as Row[]);
    const [templates, themes, listings] = await Promise.all([
      read(Template as unknown as Listable),
      read(Theme as unknown as Listable),
      read(BundleListing as unknown as Listable),
    ]);
    const blocks: BuildingBlock[] = [];
    for (const t of templates) {
      const kind = templateKind(str(t.role));
      if (kind) blocks.push({ id: t.id, name: str(t.name), description: str(t.description), kind, source });
    }
    for (const t of themes)
      blocks.push({ id: t.id, name: str(t.name), description: str(t.description), kind: 'theme', source });
    for (const l of listings) {
      const kind = BLOCK_OF_LISTING[str(l.kind)];
      if (kind) blocks.push({ id: l.id, name: str(l.name), description: str(l.description), kind, source });
    }
    return blocks;
  }

  function bundleOf(listing: Row | null | undefined): Bundle | null {
    const file = decodeJsonFile(listing?.bundle) as { bundle?: unknown } | undefined;
    return readBundle(file?.bundle).bundle;
  }

  /** Keep one thing as a bundle bringing only it, listed under `kind` in the library. */
  async function keepBundle(kind: string, name: string, body: Partial<Bundle>): Promise<string> {
    const library = deps.library();
    if (!library) throw new Error('Their library is not open.');
    const id = `${kind}-${name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const draft = {
      format: BUNDLE_FORMAT,
      id,
      version: '1',
      name,
      description: '',
      icon: ICON_OF_LISTING[kind] ?? 'archive',
      ...body,
    };
    const read = readBundle({ ...draft, formatVersion: bundleFormatVersionFor(draft) });
    if (!read.bundle)
      throw new Error(
        `It could not be kept: ${(read.problems[0]?.message ?? 'the file is not valid').replace(/\.$/, '')}.`,
      );
    const fields = {
      name,
      description: draft.description,
      icon: draft.icon,
      origin: 'custom',
      slug: id,
      kind,
      bundleId: id,
      bundle: asFileField(encodeJsonFileData({ bundle: read.bundle, keptAt: deps.now() }, `${id}.bundle.json`)),
    };
    // Kept again, the same thing replaces what was kept: one listing per thing, not a pile of copies.
    const entity = BundleListing as unknown as {
      findOne: (d: unknown, q: unknown) => Promise<Row | null>;
      create: (d: unknown, p: unknown) => Promise<Row>;
      update: (d: unknown, id: string, p: unknown) => Promise<unknown>;
    };
    const existing = await entity.findOne(library, { where: { slug: id } });
    const listingId = existing
      ? (await entity.update(library, existing.id, fields), existing.id)
      : (await entity.create(library, fields)).id;
    deps.changed?.();
    return listingId;
  }

  return {
    /** Keep a part in the library; answers its record's id. */
    async keepPart(part: TemplateSchema): Promise<string> {
      const library = deps.library();
      if (!library) throw new Error('Their library is not open.');
      const name = part.meta?.name ?? 'Part';
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const row = await (Template as unknown as { create: (d: unknown, p: unknown) => Promise<Row> }).create(library, {
        name,
        description: part.meta?.description ?? '',
        icon: 'puzzle-piece',
        origin: 'custom',
        role: 'part',
        // Two parts may share a name; their slugs may not.
        slug: `${slug}-${deps.now().toString(36)}`,
        version: 1,
        schema: encodeTemplateFile(part, { savedAt: deps.now() }),
      });
      deps.changed?.();
      return row.id;
    },

    /** Up to `limit` rows of what a part's query reads, from the space on screen: its examples. */
    async sample(query: unknown, limit: number): Promise<Record<string, unknown>[]> {
      const dataset = deps.here();
      const q = (query ?? {}) as { entity?: unknown; where?: unknown; $query?: { entity?: unknown; where?: unknown } };
      const name = typeof q.entity === 'string' ? q.entity : q.$query?.entity;
      if (!dataset || typeof name !== 'string') return [];
      const where = q.where ?? q.$query?.where;
      // Example rows, not the part's own reading: a filter bound to the page's state means nothing here.
      const literal = where && typeof where === 'object' && !JSON.stringify(where).includes('"$') ? { where } : {};
      const model = getEntity(name) as unknown as {
        findAll(d: unknown, q: unknown): Promise<Record<string, unknown>[]>;
      };
      return (await model.findAll(dataset, { ...literal, limit })).slice(0, limit);
    },

    /** What the library and the marketplace hold, the library first. */
    async find(from: BlockSource[]): Promise<BuildingBlock[]> {
      return (await Promise.all(from.map(listIn))).flat();
    },

    /** A feature's part, its feature turned on in the space first. */
    featurePart: deps.features
      ? async (id: string): Promise<FeaturePart | undefined> => {
          const part = deps.features!.parts().find((p) => p.id === id);
          if (!part) return undefined;
          const off = await deps.features!.turnOn(part.module.id);
          return {
            id,
            name: part.name,
            feature: part.module.name,
            inputs: part.inputs,
            schema: part.schema,
            ...(off ? { off } : {}),
          };
        }
      : undefined,

    /** A part, by its record's id. */
    async readPart(id: string, source: BlockSource): Promise<TemplateSchema | undefined> {
      if (source === 'examples') {
        const at = splitPieceId(id);
        const example = at && (await exampleOf(at.example));
        const part = example?.parts.find((p) => p.id === at!.piece);
        // Used, it is kept: its files go in as their bytes, never as this deployment's URLs.
        return part && (await inlineAssets(part, { ...example!.bundle.assets, ...example!.assets }));
      }
      const dataset = where(source);
      if (!dataset) return undefined;
      const row = await (Template as unknown as { findOne: (d: unknown, q: unknown) => Promise<Row | null> }).findOne(
        dataset,
        { where: { id } },
      );
      return (row && decodeTemplateFile<TemplateSchema>(row.schema)) || undefined;
    },

    /** An example's look, by the id the examples list it under. */
    async exampleTheme(id: string) {
      const at = splitPieceId(id);
      if (!at?.piece.startsWith('theme:')) return undefined;
      const bundle = (await exampleOf(at.example))?.bundle;
      const themes = [...(bundle?.theme ? [bundle.theme] : []), ...(bundle?.themes ?? [])];
      return themes.find((t) => t.id === at.piece.slice('theme:'.length));
    },

    /** A kept record type, flow or set of rules, by its listing's id. */
    async readKept(id: string, source: BlockSource): Promise<KeptThing | undefined> {
      if (source === 'examples') {
        const at = splitPieceId(id);
        const example = at && (await exampleOf(at.example));
        const type = at?.piece.startsWith('recordType:')
          ? example?.bundle.recordTypes?.find((t) => t.name === at.piece.slice('recordType:'.length))
          : undefined;
        return type && example
          ? { id: example.bundle.id, name: type.name, recordTypes: [type], workflows: [] }
          : undefined;
      }
      const dataset = where(source);
      if (!dataset) return undefined;
      const row = await (
        BundleListing as unknown as { findOne: (d: unknown, q: unknown) => Promise<Row | null> }
      ).findOne(dataset, { where: { id } });
      const bundle = row && BLOCK_OF_LISTING[str(row.kind)] ? bundleOf(row) : null;
      if (!bundle) return undefined;
      return {
        id: bundle.id,
        name: bundle.name,
        recordTypes: [...(bundle.recordTypes ?? [])],
        workflows: [...(bundle.workflows ?? [])],
        ...(bundle.policy ? { policy: bundle.policy } : {}),
      };
    },

    /** Open the library at what was found: its own page, or the shelf it is on. */
    open: deps.openPage
      ? (block: { id: string; kind: BlockKind | 'example'; source: BlockSource }) => {
          const path = libraryPagePath(block);
          deps.openPage!(path);
          return `Opened the library at ${libraryWords(path)}, on their screen.`;
        }
      : undefined,

    /** WE's examples, as their cards show them. */
    examples: deps.examples ? () => Promise.resolve(deps.examples!.summaries()) : undefined,

    /** One example whole. */
    readExample: deps.examples ? exampleOf : undefined,

    /** Put record types into the space on screen; answers what went wrong. */
    addRecordTypes: (from: string, types: KeptThing['recordTypes']) =>
      deps.addRecordTypes(from, types as unknown as BundleRecordType[]),

    /** Add a community pack to the space on screen; answers what went wrong. */
    addPack: deps.packs ? (id: string) => deps.packs!.add(id) : undefined,

    /**
     * Add the kinds of involvement and the reactions an example's part names, from what a space made
     * from the example starts with: a sign-up counts people down as `on-it`, and nobody can be without it.
     */
    bringWords: deps.addMissing
      ? async (part: string): Promise<string[]> => {
          const at = splitPieceId(part);
          const example = at && (await exampleOf(at.example));
          const named = JSON.stringify(example?.parts.find((p) => p.id === at!.piece) ?? '');
          const records = (example?.bundle.starters ?? [])
            .flatMap((starter) => starter.records ?? [])
            .filter(
              ({ entity, fields }) =>
                (entity === 'InvolvementType' || entity === 'SignalType') &&
                typeof fields?.slug === 'string' &&
                named.includes(`'${fields.slug}'`),
            );
          if (!records.length) return [];
          const added = await deps.addMissing!({ id: `${at!.example}-words`, records });
          return added.map((record) => str(record.fields?.name));
        }
      : undefined,

    /**
     * Put a record type into the space on screen: from the example `part` is in, where one is
     * named and has it, else one the library keeps. False where there is none by that name.
     */
    async installRecordType(name: string, part?: string): Promise<boolean> {
      const example = part ? await exampleOf(splitPieceId(part)?.example ?? '') : undefined;
      const declared = example?.bundle.recordTypes?.find((t) => t.name === name);
      if (example && declared) {
        const problems = await deps.addRecordTypes(example.bundle.id, [declared]);
        if (problems.length) throw new Error(problems.join('; '));
        return true;
      }
      const library = deps.library();
      if (!library) return false;
      const listings = await (BundleListing as unknown as Listable).findAll(library);
      for (const listing of listings.filter((l) => str(l.kind) === LISTING_KINDS.recordType)) {
        const bundle = bundleOf(listing);
        const type = bundle?.recordTypes?.find((t) => t.name === name);
        if (!type) continue;
        const problems = await deps.addRecordTypes(bundle!.id, [type]);
        if (problems.length) throw new Error(problems.join('; '));
        return true;
      }
      return false;
    },

    /** Keep something of the space on screen in the library. Answers what was kept, in a sentence. */
    async keep(what: Keepable, name: string | undefined): Promise<string> {
      if (what === 'theme') {
        await deps.keepTheme();
        deps.changed?.();
        return 'Kept the space’s look among their own themes.';
      }
      const space = deps.space();
      if (!space) throw new Error('There is no space open to keep anything of.');
      if (what === 'recordType') {
        const type = space.recordTypes.find((t) => t.name.toLowerCase() === (name ?? '').toLowerCase());
        if (!type)
          throw new Error(
            `This space has no record type "${name ?? ''}". Its record types: ${space.recordTypes.map((t) => t.name).join(', ') || 'none'}.`,
          );
        await keepBundle(LISTING_KINDS.recordType, type.name, {
          recordTypes: [type],
          description: type.description ?? '',
        });
        return `Kept the record type ${type.name} in their library.`;
      }
      if (what === 'flow') {
        const flow = space.workflows.find((w) => w.name.toLowerCase() === (name ?? '').toLowerCase());
        if (!flow)
          throw new Error(
            `This space has no flow "${name ?? ''}". Its flows: ${space.workflows.map((w) => w.name).join(', ') || 'none'}.`,
          );
        // The kinds it moves come with it: a flow about a kind the next space lacks has nothing to move.
        const types = space.recordTypes.filter((t) => flow.entities.includes(t.name));
        await keepBundle(LISTING_KINDS.flow, flow.name, {
          workflows: [flow],
          ...(types.length ? { recordTypes: types } : {}),
        });
        return `Kept the flow ${flow.name} in their library${types.length ? `, with the record types it moves (${types.map((t) => t.name).join(', ')})` : ''}.`;
      }
      if (!space.policy) throw new Error('This space has no rules of its own to keep.');
      await keepBundle(LISTING_KINDS.rules, `${space.name} rules`, { policy: space.policy });
      return `Kept the rules of ${space.name} in their library.`;
    },
  };
}

export type Library = ReturnType<typeof createLibrary>;
