/**
 * A schema reading real records, with declared operations invoked the way the host invokes them.
 *
 * Every other scenario reads a table a scenario seeds and stubs the writes. This one runs the whole
 * path a press takes: the template's `ops.*` handler, the host's `invokeOperation` (a speculative
 * run, then the real one), the entities of the in-memory backend, and the renderer's data bindings
 * with the predicted writes laid over them. The real run waits until the case says it may land, so
 * a case can look at the screen while the write is still on its way — which is the only moment
 * drawing it before it lands is visible at all.
 */
import type { InvokeOptions } from '@shared/invokeOperation';
import { withPredictedReads } from '@shared/predictedBindings';
import {
  buildTemplateBag,
  CHROME_TIER,
  type OperationRunOptions,
  SPACE_TIER,
} from '@shared/registries/templateSurface';
import { hostSourceBag } from '@shared/sources';
import { createSpaceList } from '@shared/stores/space/spaces';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { createInMemoryBackendPorts, runInMemoryTransaction } from '@we/backend-inmemory';
import { getEntity, registerTransactionRunner, Space } from '@we/entities';
import { solidReactivity } from '@we/reactivity-solid';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { giveSignal } from '@we/template-kit';
import { spaceSettingsPanel } from '@we/template-shell';
import { eventsTemplate } from '@we/template-showcase';
import { render } from 'solid-js/web';

import { testOperations, testPredictions } from '../support/operations';
import { spaceHarness } from '../support/spaceParts';

const ME = 'did:me';

type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(dataset: unknown, fields: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
  };

/** Real runs waiting to land, released by `land`. */
let waiting: (() => void)[] = [];
let held = true;
let dispose: (() => void) | undefined;
let invoke:
  ((name: string, params: Record<string, unknown>, options?: Partial<InvokeOptions>) => Promise<unknown>) | undefined;

/** The records a case addresses, by name. */
export type ProbeIds = Record<string, string>;

async function seed(
  kind: 'reaction' | 'board' | 'preview' | 'events',
  dataset: unknown,
): Promise<{ node: SchemaNode; ids: ProbeIds }> {
  if (kind === 'events') {
    /*
      The Events template over one event, in a space whose answers are going and maybe: a press on
      one is `core.respond`, drawn before it lands, and read back from the involvements.
    */
    for (const kind of ANSWERS)
      await model('InvolvementType').create(dataset, {
        name: kind.name,
        slug: kind.slug,
        semantic: kind.semantic,
        reflexive: true,
      });
    const event = await model('CollectionBlock').create(dataset, { kind: 'event', title: 'Harvest supper' });
    return { node: eventsTemplate, ids: { event: event.id } };
  }
  if (kind === 'preview') {
    /*
      One card placed twice on a canvas, as a peer's concurrent drop leaves it: a colour previewed on
      both placements, then committed through `core.placeCard`, which finds the drawn one, writes it
      and takes the duplicate away.
    */
    await model('CollectionBlock').create(dataset, { kind: 'canvas' }, { id: 'canvas' });
    const onCanvas = { parent: { id: 'canvas', relation: 'children', entity: 'CollectionBlock' } };
    const place = (x: number) =>
      model('Placement').create(dataset, { node: 'card', nodeType: 'TaskBlock', x, y: 0, color: 'blue' }, onCanvas);
    const [first, second] = [await place(10), await place(20)];
    const key = (id: string) => `'colour ${id}'`;
    const preview = (id: string) => ({
      $invoke: 'ops.core.editRecord',
      args: [{ entity: 'Placement', id, fields: { color: 'red' } }, { preview: { $: key(id) } }],
    });
    const node: SchemaNode = {
      type: 'Column',
      $queries: { placements: { entity: 'Placement', where: { node: 'card' }, order: { x: 'asc' } } },
      children: [
        {
          type: 'we-text',
          props: { id: 'colours' },
          children: [{ $: "'colours ' + join(local.placements.map(p, p.color), ',')" }],
        },
        {
          type: 'we-button',
          props: { id: 'preview', onClick: [preview(first.id), preview(second.id)] },
          children: ['Preview'],
        },
        {
          type: 'we-button',
          props: {
            id: 'commit',
            onClick: {
              $invoke: 'ops.core.placeCard',
              args: [
                {
                  canvas: 'canvas',
                  node: 'card',
                  fields: { color: 'red' },
                  create: false,
                },
                { replacesPreview: [`colour ${first.id}`, `colour ${second.id}`] },
              ],
            },
          },
          children: ['Commit'],
        },
      ],
    };
    return { node, ids: { first: first.id, second: second.id } };
  }

  if (kind === 'reaction') {
    const post = await model('CollectionBlock').create(dataset, { kind: 'post', title: 'A post' });
    const like = await model('SignalType').create(dataset, { name: 'Like', slug: 'like', mode: 'toggle' });
    const mine = `count(filter(row.signals, { signalTypeId: '${like.id}', author: me.did }))`;
    const node: SchemaNode = {
      type: 'Column',
      $queries: {
        posts: { entity: 'CollectionBlock', where: { kind: 'post' }, include: { signals: true } },
      },
      children: [
        {
          type: '$each',
          props: { items: { $: 'local.posts' }, as: 'row' },
          children: [
            {
              type: 'we-button',
              // A toggle's press, as the kit's reaction mark writes it: give it, or take it back.
              props: { onClick: giveSignal('row.id', `'${like.id}'`, `(${mine} ? null : 1)`) },
              children: [{ $: `'likes ' + count(row.signals) + ' mine ' + ${mine}` }],
            },
          ],
        },
      ],
    };
    return { node, ids: { post: post.id, like: like.id } };
  }

  const one = await model('TaskBlock').create(dataset, { title: 'Task one' });
  const todo = await model('CollectionBlock').create(dataset, { kind: 'column', title: 'A todo', arranges: [one.id] });
  const doing = await model('CollectionBlock').create(dataset, { kind: 'column', title: 'B doing' });
  const board = await model('CollectionBlock').create(dataset, {
    kind: 'board',
    title: 'Board',
    children: [todo.id, doing.id],
  });
  const node: SchemaNode = {
    type: 'Column',
    $queries: {
      columns: {
        entity: 'CollectionBlock',
        where: { kind: 'column' },
        include: { arranges: true },
        order: { title: 'asc' },
      },
      board: { entity: 'CollectionBlock', where: { kind: 'board' }, include: { children: true } },
    },
    children: [
      { type: 'we-text', children: [{ $: "'order ' + join(first(local.board).children.map(c, c.title), ',')" }] },
      {
        type: '$each',
        props: { items: { $: 'local.columns' }, as: 'col' },
        children: [
          { type: 'we-text', children: [{ $: "col.title + ': ' + join(col.arranges.map(c, c.title), ',')" }] },
        ],
      },
    ],
  };
  return { node, ids: { card: one.id, todo: todo.id, doing: doing.id, board: board.id } };
}

/**
 * The space settings page's Appearance tab, as chrome draws it for a space: its rows from the space
 * store's own spaces part, over the in-memory backend, and its "Set as default" presses running the
 * space's operations through the host, real runs held. The space is not the one on screen — the page
 * configures whichever space was clicked — so what the row shows is the held record with the
 * pending write drawn over it, and nothing else would show it before the write lands.
 */
async function mountDefaults(): Promise<ProbeIds> {
  const h = await spaceHarness(solidReactivity, [{ id: 'ds-a', name: 'Allotment' }]);
  const ds = await h.datasets.get('ds-a');
  await Space.create(ds.handle as never, { uuid: 'ds-a', name: 'The Allotment' } as never);
  registerTransactionRunner((target, fn) =>
    held
      ? new Promise<void>((resolve) => waiting.push(resolve)).then(() => runInMemoryTransaction(target, fn))
      : runInMemoryTransaction(target, fn),
  );
  let spaceRows!: () => unknown[];
  let spaceInvites!: () => unknown;
  const disposeParts = solidReactivity.root(() => {
    const spaces = createSpaceList({
      openSecurity: () => {},
      ...h.ctx,
      routeStore: { segments: () => [], navigate: () => {} },
      templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
      shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
    });
    spaceRows = solidReactivity.memo(() =>
      spaces.spaceRows(() => ({
        canAdminister: true,
        modules: [],
        views: [],
        usesViews: true,
        templateOverride: '',
        themeOverride: '',
      })),
    );
    spaceInvites = spaces.members.spaceInvites;
    void spaces.members.loadSpaces();
  });
  const template = (id: string, name: string) => ({ id, type: 'Column', meta: { name, icon: 'layout' } });
  const stores = {
    $me: { did: ME },
    $currentDataset: () => ({ id: 'ds-a' }),
    ops: {
      run: (name: string, params?: Record<string, unknown>, options?: { space?: string }) =>
        h.datasets.get(options?.space ?? 'ds-a').then((target) =>
          testOperations.invoke(name, params ?? {}, {
            dataset: target.handle,
            invoker: h.ctx.sessionStore.me()?.did ?? '',
          }),
        ),
    },
    shellStore: { spaceSettingsTab: 'appearance' },
    // The page draws the dataset it is told of; the spaces part, which nothing told, has none on screen.
    datasetStore: { currentDataset: { id: 'ds-a' }, marketplaceConfigured: false },
    templateStore: {
      builtInTemplates: [template('default', 'Default'), template('garden', 'Garden')],
      spaceTemplates: [],
      templateOverrideOptions: [],
    },
    themeStore: {
      builtInThemes: [{ id: 'light', name: 'Light', icon: 'sun' }],
      automaticThemes: [],
      spaceThemes: [],
      spaceThemeHiddenBy: '',
      themeOverrideOptions: [],
    },
    spaceStore: {
      get spaces() {
        return spaceRows();
      },
      get spaceInvites() {
        return spaceInvites();
      },
      mutedDids: [],
      myModuleSettings: [],
      agentModuleSettings: [],
      spaceModuleSettings: [],
    },
  };
  const host = document.getElementById('mount') as HTMLElement;
  host.innerHTML = '';
  host.style.width = '720px';
  const bag = buildTemplateBag(stores, { grants: CHROME_TIER });
  const node = {
    type: 'Column',
    props: { width: '100%', height: '900px' },
    children: [spaceSettingsPanel],
  } as SchemaNode;
  const unmount = render(
    () => RenderSchema({ node, stores: bag, registry: componentRegistry } as never) as never,
    host,
  );
  dispose = () => {
    unmount();
    disposeParts();
  };
  return { space: 'ds-a' };
}

/** Going and maybe, as a space's reflexive involvement kinds read. */
const ANSWERS = [
  { id: 'k-going', name: 'Going', slug: 'going', semantic: 'committed', reflexive: true, appliesTo: [], icon: '' },
  { id: 'k-maybe', name: 'Maybe', slug: 'maybe', semantic: 'interested', reflexive: true, appliesTo: [], icon: '' },
];

/** Mount the probe's schema over a fresh in-memory dataset, real runs held. Resolves with the ids it seeded. */
export async function operationsProbe(
  kind: 'reaction' | 'board' | 'preview' | 'events' | 'defaults',
): Promise<ProbeIds> {
  dispose?.();
  testPredictions.clear();
  waiting = [];
  held = true;
  if (kind === 'defaults') return mountDefaults();
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-probe', name: 'Probe' }] },
  );
  const dataset = (await ports.lifecycle.get('ds-probe'))!.handle;
  const { node, ids } = await seed(kind, dataset);

  // Seeded first, then every later write group waits its turn to land.
  registerTransactionRunner((ds, fn) =>
    held
      ? new Promise<void>((resolve) => waiting.push(resolve)).then(() => runInMemoryTransaction(ds, fn))
      : runInMemoryTransaction(ds, fn),
  );

  const bindings = withPredictedReads(
    ports.dataBindings({
      currentDataset: () => dataset,
      currentDatasetEntities: () => [],
      profiles: () => [],
      profileFor: () => undefined,
      fetchProfile: async () => undefined,
      ephemeral: ports.ephemeral,
    } as never),
    testPredictions,
  );
  invoke = (name, params, options) => testOperations.invoke(name, params, { ...options, dataset, invoker: ME });
  const stores = {
    ...bindings,
    $me: { did: ME },
    $sources: hostSourceBag(),
    // The space's answers, as its vocabulary offers them — what the Events template reads.
    spaceStore: { involvementKinds: ANSWERS, offeredInvolvementKinds: ANSWERS, mutedDids: [], members: [] },
    profileStore: { profiles: [] },
    // Every DID that is the viewer, which the template's answers are read against.
    sessionStore: { ownDids: [ME] },
    ops: {
      // The bag's preview options pass through as the host's do; its dataset is the probe's.
      run: (name: string, params?: Record<string, unknown>, options?: OperationRunOptions) => {
        const { dataset: _named, space: _space, ...rest } = options ?? {};
        return invoke!(name, params ?? {}, rest);
      },
      previewLayer: () => testOperations.previewLayer(),
    },
  };

  const host = document.getElementById('mount') as HTMLElement;
  host.innerHTML = '';
  host.style.width = '420px';
  // The bag a space template is handed, which is what turns `ops.core.<name>` into a call of `ops.run`.
  const bag = buildTemplateBag(stores, { grants: SPACE_TIER, gesture: 'enforce' });
  dispose = render(() => RenderSchema({ node, stores: bag, registry: componentRegistry } as never) as never, host);
  return ids;
}

/** Invoke an operation as a template does, without waiting for it — it lands when `operationsLand` says. */
export function operationsInvoke(name: string, params: Record<string, unknown>): void {
  void invoke?.(name, params).catch(() => undefined);
}

/** Let every held real run land, and every later one land at once. */
export function operationsLand(): void {
  held = false;
  for (const go of waiting.splice(0)) go();
}

/** Hold the real runs again, for the next press. */
export function operationsHold(): void {
  held = true;
}
