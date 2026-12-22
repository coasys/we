/**
 * Writing a fixture into a dataset, through the model layer the app itself writes through.
 *
 * Not raw rows. `@we/entities` classes are compiled from one manifest into row-backed classes on the
 * in-memory backend and triple-backed ones on AD4M, so going through them is what makes a fixture
 * portable — and, more immediately, what stops a fixture from producing rows that no code path in
 * the app could have produced. A fixture that writes a shape the composer cannot create is a
 * fixture that photographs something users will never see.
 *
 * Everything it writes is **deterministic**: the dataset id, the space uuid and every node id are
 * derived from the fixture rather than minted. The backend is in memory, so ids are remade on every
 * load; without that property a screenshot script could not navigate to a route without first
 * loading the page to discover it, and the second load would produce different ids anyway.
 */
import { editorState, textBlockId, textContent } from './editorState';
import type { Fixture, FixtureNode, FixtureShape } from './types';

/** The pieces of the host a fixture needs. Passed in rather than imported, so this stays neutral. */
export interface ApplyDeps {
  /**
   * Resolves a model class by name — `getEntity` from `@we/entities`.
   *
   * Typed `unknown` rather than {@link EntityClass} because the registry's own type is a
   * constructor plus an index signature (what a class satisfies is asserted where each backend
   * builds it, not in the registry), and an index signature does not satisfy a *declared* member:
   * a dep typed as `EntityClass` rejects the real `getEntity` outright. Narrowed once inside
   * {@link applyFixture} instead, so no host has to cast.
   */
  getEntity(name: string, dataset?: unknown): unknown;
  /** The dataset to write into, as the backend's own handle. */
  dataset: unknown;
  /** That dataset's id. Use {@link datasetIdFor} to know it before the dataset exists. */
  datasetId: string;
  /**
   * The dataset's *shared* id, when it has one.
   *
   * Not decoration. `TemplateStore.resolveSpaceFor` matches a shared dataset to its
   * Space by `Space.url === dataset.sharedId`, and only falls back to `uuid === dataset.id` for a
   * personal one. A shared fixture space that sets `uuid` alone is therefore invisible to the
   * template resolver — the space appears in the sidebar, the content is all there, and the app
   * quietly renders the *default* template over it. Cost an hour; hence this comment.
   */
  sharedId?: string;
  /**
   * Declare a shape's entity in the dataset, so its records can be written before the app adopts it.
   * The backend's `schemas.declareInDataset`. Required only by a fixture that carries `shapes`.
   */
  declareShape?(manifest: FixtureShape['manifest'], moduleId: string): unknown;
  /**
   * The backend's workflow port, bound to the dataset. Required only by a fixture that carries
   * `workflows`.
   */
  workflows?: {
    install(definition: NonNullable<Fixture['workflows']>[number]): Promise<unknown>;
    start(workflow: string, record: string, opts: { at: string }): Promise<unknown>;
    /** Casts one member's vote on a move. Required only by a run that carries `votes`. */
    vote?(
      did: string,
      workflow: string,
      record: string,
      to: string,
      value: 'accept' | 'reject' | 'abstain',
    ): Promise<unknown>;
  };
}

/** Only what this file touches — what the loose registry type above is narrowed to on the way in. */
interface RecordInstance {
  id: string;
  addChildren?(related: unknown): Promise<void>;
  addSignals?(related: unknown): Promise<void>;
}

interface EntityClass {
  create(handle: unknown, data: Record<string, unknown>, options?: { id?: string }): Promise<RecordInstance>;
}

export interface AppliedFixture {
  datasetId: string;
  /** Every node written, in creation order. */
  nodes: Array<{ id: string; kind: string; title?: string }>;
  /** The path this fixture's route lands on, e.g. `/channel?id=discord-general`. */
  path: string;
}

/** The dataset a fixture lives in. Knowable before anything is applied, and stable across loads. */
export function datasetIdFor(fixture: Pick<Fixture, 'id'>): string {
  return `preview-${fixture.id}`;
}

/**
 * The path the fixture's route lands on.
 *
 * The route as written, with no space prefix: `buildRoutes` mounts a template's routes at the
 * router *root*, so `/channel?id=discord-general` is exactly that. The `/space/<id>/<view>` shape
 * `navigateToSpace` builds is a different convention that only the default template's own
 * `/space/:spaceId` route satisfies — see `PreviewBootstrap` in the preview host.
 */
export function pathFor(fixture: Fixture): string {
  return fixture.route ?? '/';
}

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export async function applyFixture(deps: ApplyDeps, fixture: Fixture): Promise<AppliedFixture> {
  const { dataset, datasetId } = deps;
  // Through the dataset: a model the fixture's own shapes declare is registered for its space alone.
  const getEntity = (name: string) => deps.getEntity(name, dataset) as EntityClass;
  const created: AppliedFixture['nodes'] = [];
  /** Per-kind counter, so a node with no title still gets a stable id from its position. */
  const counters = new Map<string, number>();

  const space = await getEntity('Space').create(
    dataset,
    {
      uuid: datasetId,
      ...(deps.sharedId ? { url: deps.sharedId } : {}),
      name: fixture.space.name,
      description: fixture.space.description,
      ...(fixture.space.avatar ? { avatar: fixture.space.avatar } : {}),
      ...(fixture.space.coverImage ? { coverImage: fixture.space.coverImage } : {}),
      discovery: 'hidden',
      // What the space opens as. Without these the preview shows whichever template the *agent*
      // defaults to, which is `default` — so every fixture would photograph the same layout.
      defaultTemplateId: fixture.templateId,
      ...(fixture.themeId || fixture.theme ? { defaultThemeId: fixture.themeId ?? fixture.theme!.id } : {}),
      ...(fixture.space.enabledViews ? { enabledViews: fixture.space.enabledViews } : {}),
      ...(fixture.space.bundles ? { bundles: fixture.space.bundles } : {}),
      ...(fixture.space.placedViews ? { placedViews: fixture.space.placedViews } : {}),
      ...(fixture.space.enabledModules ? { enabledModules: fixture.space.enabledModules } : {}),
      ...(fixture.space.calendars ? { calendars: fixture.space.calendars } : {}),
    },
    { id: `${fixture.id}-space` },
  );

  await writeCarried(deps, fixture, getEntity);

  /*
    The space collection, after the records are in so the id resolves: `Space.root` is a relation,
    and the host's own writer — `writeSpaceStructure` — runs inside `createSpace`, which a fixture
    never calls. Without it `spaceSettings.currentSpace.root` is empty, and a template that scopes
    content to the space collection (a canvas's members, a feed's) photographs an empty space no
    matter what the fixture carried.
  */
  if (fixture.space.root) {
    const setter = space as { setRoot?: (target: { id: string }) => Promise<unknown> };
    if (!setter.setRoot) throw new Error(`fixture '${fixture.id}': the backend has no Space.root relation`);
    await setter.setRoot({ id: fixture.space.root });
  }

  // The colours the community chose for its kinds, each a `TypeStyle` the space holds.
  for (const [nodeType, color] of Object.entries(fixture.space.typeStyles ?? {})) {
    const style = await getEntity('TypeStyle').create(
      dataset,
      { nodeType, color },
      { id: `${fixture.id}-style-${slug(nodeType)}` },
    );
    const adder = space as { addTypeStyles?: (target: string) => Promise<unknown> };
    if (!adder.addTypeStyles) throw new Error(`fixture '${fixture.id}': the backend has no Space.typeStyles relation`);
    await adder.addTypeStyles(style.id);
  }

  // Signal types first, and by slug: a fixture says a message was hearted, and the id that means
  // "heart" in this space does not exist until the type does. Templates resolve them the same way,
  // by slug through a hoisted query, precisely because the id is per-community.
  const signalTypeIds = new Map<string, string>();
  for (const type of fixture.signalTypes ?? []) {
    const instance = await getEntity('SignalType').create(
      dataset,
      {
        name: type.name,
        slug: type.slug,
        icon: type.icon,
        ...(type.description ? { description: type.description } : {}),
        mode: type.mode ?? 'toggle',
        ...(type.semantic ? { semantic: type.semantic } : {}),
        rangeMin: 0,
        rangeMax: 1,
        step: 1,
        aggregate: 'count',
        allowChange: true,
        valueType: 'numeric',
      },
      { id: `${fixture.id}-signal-${type.slug}` },
    );
    signalTypeIds.set(type.slug, instance.id);
  }

  function idFor(node: FixtureNode): string {
    if (node.id) return node.id;
    if (node.title) return `${fixture.id}-${slug(node.title)}`;
    const n = (counters.get(node.kind) ?? 0) + 1;
    counters.set(node.kind, n);
    return `${fixture.id}-${node.kind}-${n}`;
  }

  async function write(node: FixtureNode, parent?: RecordInstance): Promise<RecordInstance> {
    const hasBody = Boolean(node.body?.length);
    const id = idFor(node);
    const instance = await getEntity('CollectionBlock').create(
      dataset,
      {
        kind: node.kind,
        mode: node.mode ?? (hasBody ? 'document' : 'feed'),
        ...(node.title ? { title: node.title } : {}),
        ...(node.slug ? { slug: node.slug } : {}),
        ...(node.description ? { description: node.description } : {}),
        ...(hasBody ? { editorState: editorState(node.body!, id), textContent: textContent(node.body!) } : {}),
        // Both are overrides of values the entity layer would otherwise stamp with `selfId()` and
        // `now`. Authorship is the entire reason a fixture looks like a community rather than a
        // diary, and a feed where every row was written this instant sorts arbitrarily and reads
        // "just now" all the way down.
        ...(node.author ? { author: node.author } : {}),
        ...(node.createdAt ? { createdAt: node.createdAt, timestamp: node.createdAt } : {}),
      },
      { id },
    );

    created.push({ id, kind: node.kind, ...(node.title ? { title: node.title } : {}) });

    // Containment is a link, not a field: `we://child` is what a `scope` drill-down and the
    // `$latestChild` projection both traverse.
    if (parent?.addChildren) await parent.addChildren(instance);

    // The models are the composition; the blob above is their projection. One `TextBlock` per
    // paragraph, keyed to match the blob, so a reader that walks `children` (the graph, a
    // transcript, a regeneration of the blob) finds the same content the blob carries.
    for (const [index, paragraph] of (node.body ?? []).entries()) {
      const block = await getEntity('TextBlock').create(
        dataset,
        {
          style: 'normal',
          text: paragraph,
          ...(node.author ? { author: node.author } : {}),
          ...(node.createdAt ? { createdAt: node.createdAt, timestamp: node.createdAt } : {}),
        },
        { id: textBlockId(id, index) },
      );
      await instance.addChildren?.(block);
    }

    for (const [index, image] of (node.images ?? []).entries()) {
      const block = await getEntity('ImageBlock').create(
        dataset,
        {
          src: image.src,
          ...(image.alt ? { altText: image.alt } : {}),
          ...(image.width ? { width: image.width } : {}),
          ...(image.height ? { height: image.height } : {}),
          ...(node.author ? { author: node.author } : {}),
          ...(node.createdAt ? { createdAt: node.createdAt, timestamp: node.createdAt } : {}),
        },
        { id: `${id}-image-${index + 1}` },
      );
      await instance.addChildren?.(block);
    }

    for (const signal of node.signals ?? []) {
      const signalTypeId = signalTypeIds.get(signal.slug);
      if (!signalTypeId) {
        throw new Error(`fixture '${fixture.id}': signal slug '${signal.slug}' has no matching signalTypes entry`);
      }
      for (const did of signal.by) {
        const value = await getEntity('Signal').create(
          dataset,
          {
            signalTypeId,
            value: 1,
            author: did,
          },
          { id: `${id}-${signal.slug}-${slug(did)}` },
        );
        await instance.addSignals?.(value);
      }
    }

    for (const child of node.children ?? []) await write(child, instance);
    if (node.arranges?.length) arrangements.push({ instance, ids: node.arranges });
    return instance;
  }

  // Deferred until every node exists: an arrangement names records by id, and a fixture reads
  // better with the columns first and the cards after them.
  const arrangements: { instance: RecordInstance; ids: string[] }[] = [];
  for (const node of fixture.content) await write(node);
  for (const { instance, ids } of arrangements) {
    const arranger = instance as { setArranges?: (ids: string[]) => Promise<unknown> };
    if (!arranger.setArranges) throw new Error(`fixture '${fixture.id}': the backend has no arranges relation`);
    await arranger.setArranges(ids);
  }

  // After every record, as a bundle's set-up installs its workflows after its record types: a run
  // names a record, and a workflow's rules may name the entities its records are.
  if (fixture.workflows?.length) {
    if (!deps.workflows)
      throw new Error(`fixture '${fixture.id}' carries workflows, so applyFixture needs a workflows dependency`);
    for (const definition of fixture.workflows) await deps.workflows.install(definition);
    for (const run of fixture.runs ?? []) {
      await deps.workflows.start(run.workflow, run.record, { at: run.at });
      if (!run.votes) continue;
      if (!deps.workflows.vote)
        throw new Error(`fixture '${fixture.id}' carries votes, so applyFixture needs workflows.vote`);
      const { to, for: accept = [], against = [], aside = [] } = run.votes;
      // The first to agree is who asked for the move, and the rest vote on it. The votes against come
      // next, so one that holds the move back is there before the last of those for it.
      const cast: Array<[string, 'accept' | 'reject' | 'abstain']> = [
        ...accept.slice(0, 1).map((did) => [did, 'accept'] as [string, 'accept']),
        ...against.map((did) => [did, 'reject'] as [string, 'reject']),
        ...aside.map((did) => [did, 'abstain'] as [string, 'abstain']),
        ...accept.slice(1).map((did) => [did, 'accept'] as [string, 'accept']),
      ];
      for (const [did, value] of cast) await deps.workflows.vote(did, run.workflow, run.record, to, value);
    }
  }

  return { datasetId, nodes: created, path: pathFor(fixture) };
}

/**
 * A JSON document as the file field the app reads it from.
 *
 * `Template.schema`, `Theme.overrides` and `Shape.definition` are `format: 'file'`, and the app decodes
 * them with `decodeFileAsJson` / `decodeFileAsString`, which take a `data:` URI — the form AD4M's file
 * storage hands back. The in-memory backend stores whatever it is given, so the fixture writes that
 * form itself. UTF-8 first, because `btoa` only takes Latin-1 and a template is full of em dashes.
 */
function asFile(value: unknown, mime = 'application/json'): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(binary)}`;
}

const toSnake = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/**
 * What a space carries beyond its posts: its templates, its theme, its own kinds of record, and
 * records of those and of core models — written as the records the real app would hold after an
 * install, so the app reads them through its ordinary paths rather than a preview-only one.
 */
async function writeCarried(
  deps: ApplyDeps,
  fixture: Fixture,
  getEntity: (name: string) => EntityClass,
): Promise<void> {
  const { dataset } = deps;

  for (const template of fixture.templates ?? []) {
    const meta = template.meta as { name?: string; description?: string; icon?: string; role?: string };
    await getEntity('Template').create(
      dataset,
      {
        name: meta.name ?? template.id,
        description: meta.description ?? '',
        icon: meta.icon ?? 'layout',
        origin: 'custom',
        version: 1,
        slug: template.id,
        ...(meta.role ? { role: meta.role } : {}),
        schema: asFile(template),
      },
      { id: `${fixture.id}-template-${template.id}` },
    );
  }

  if (fixture.theme) {
    const { id, name, icon, overrides } = fixture.theme;
    await getEntity('Theme').create(
      dataset,
      {
        name,
        icon: icon ?? 'palette',
        origin: 'custom',
        version: 1,
        slug: id,
        overrides: asFile(JSON.stringify(overrides)),
      },
      { id },
    );
  }

  /*
    Shapes before records: a record of a shape cannot be written until its entity exists. The
    `Shape` record is what the app adopts on entry (ShapeStore reads every one in the dataset); the
    declaration here is only so this function can write the records first.
  */
  for (const shape of fixture.shapes ?? []) {
    if (!deps.declareShape) {
      throw new Error(`fixture '${fixture.id}' carries shapes, so applyFixture needs a declareShape dependency`);
    }
    const shapeId = `we://shapes/${fixture.id}-${toSnake(shape.name)}`;
    await getEntity('Shape').create(
      dataset,
      {
        name: shape.name,
        ...(shape.description ? { description: shape.description } : {}),
        ...(shape.icon ? { icon: shape.icon } : {}),
        shapeId,
        version: 1,
        definition: asFile(shape.manifest),
      },
      { id: `${fixture.id}-shape-${toSnake(shape.name)}` },
    );
    await deps.declareShape(shape.manifest, `shape/${shapeId}`);
  }

  /*
    Records in two passes. A relation names its target by id, and the in-memory backend keeps a
    to-many link as a foreign key on the target row, so the target must exist before the link does —
    the same reason `arranges` is deferred.
  */
  /*
    A relation whose targets are all written already goes in with the create, as part of the record:
    an append-only record (a holding, a revocation) refuses any relation added after it is written.
    The rest wait for the second pass.
  */
  const instances = new Map<string, RecordInstance & Record<string, unknown>>();
  const later = new Map<string, Record<string, string | string[]>>();
  for (const record of fixture.records ?? []) {
    const now: Record<string, string | string[]> = {};
    const rest: Record<string, string | string[]> = {};
    for (const [relation, targets] of Object.entries(record.relations ?? {})) {
      const ready = (Array.isArray(targets) ? targets : [targets]).every((target) => instances.has(target));
      (ready ? now : rest)[relation] = targets;
    }
    const instance = await getEntity(record.entity).create(
      dataset,
      {
        ...(record.fields ?? {}),
        ...now,
        ...(record.author ? { author: record.author } : {}),
        ...(record.createdAt ? { createdAt: record.createdAt, timestamp: record.createdAt } : {}),
      },
      { id: record.id },
    );
    instances.set(record.id, instance as RecordInstance & Record<string, unknown>);
    if (Object.keys(rest).length) later.set(record.id, rest);
  }
  for (const record of fixture.records ?? []) {
    const instance = instances.get(record.id)!;
    for (const [relation, targets] of Object.entries(later.get(record.id) ?? {})) {
      const add = instance[`add${relation.charAt(0).toUpperCase()}${relation.slice(1)}`];
      if (typeof add !== 'function') {
        throw new Error(
          `fixture '${fixture.id}': ${record.entity} has no relation "${relation}" (record ${record.id})`,
        );
      }
      for (const target of Array.isArray(targets) ? targets : [targets]) {
        await (add as (id: string) => Promise<void>).call(instance, target);
      }
    }
  }
}
