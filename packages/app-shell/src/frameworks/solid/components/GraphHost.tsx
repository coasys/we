/**
 * The graph's data binding — the one place that knows both the graph and the backend.
 *
 * `@we/graph-core` and its expanders reach the data layer through a three-function port
 * (`query` / `defaultDataset` / `models`), so nothing in the graph system imports a backend. This
 * file supplies that port from the host's stores, which is why it lives in `app-shell` rather than in
 * a graph package: the graph should be portable, and the knowledge of how *this* deployment reads data
 * is exactly what must not travel with it.
 */
/*
  The graph's own stylesheet, imported here because this is the only place the app mounts a graph.

  `@we/graph-solid` ships it as a separate entry rather than injecting it, which is right for a
  package that must not assume a bundler — but it means a host that forgets the import gets a graph
  that *renders and is invisible*. Every element is in the DOM with the right classes and the right
  CSS custom properties on it, and none of them mean anything: no `position: absolute`, so nodes
  stack in flow instead of at their coordinates; no size or background on the dot, so marks vanish
  and only their labels survive; no stroke on the edges. It reads as a broken layout engine rather
  than a missing file. The graph-explorer playground had the import and the app never did.
*/
import '@we/graph-solid/styles';

import type { ReadSources, RendererStores } from '@we/backend-shared';
import { manifestEntries, trace } from '@we/backend-shared';
import { BlockRenderer } from '@we/block-solid';
import { Column, Row } from '@we/components/solid';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { GraphNode } from '@we/graph-protocol';
import { parseAddress } from '@we/graph-protocol';
import { GraphView, type GraphViewProps } from '@we/graph-solid';
import type { RenderProps } from '@we/schema-solid';
import { RenderSchema } from '@we/schema-solid';
import { fillForSemantic } from '@we/template-kit';
import { createComputed, createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';

import { createGraphDataHost } from '../../../shared/graphDataHost';
import { toEntityShape } from '../../../shared/graphEntityShape';
import { withPredictedReads } from '../../../shared/predictedBindings';
import { pretendPeopleAvailable } from '../../../shared/pretendPeople';
import { moduleRegistry } from '../../../shared/registries/moduleRegistry';
import { chromeBag } from '../../../shared/registries/templateBag';
import { withRunStateReads } from '../../../shared/runStates';
import {
  CANVAS_GROUP_CARD,
  CANVAS_RECORD_BODY,
  CANVAS_RECORD_CARD,
  CANVAS_RECORD_HEAD,
  type CanvasCard,
  canvasCard,
  type CanvasGroup,
  canvasGroup,
} from '../../../shared/shapes/canvasCard';
import { TASK_WORKFLOW } from '../../../shared/taskWorkflow';
import { chromeComponentRegistry } from '../registries/componentRegistry';
import { actAs, actingAs, pretendPeople, pretendSettings, setPretendCount } from '../stores/hostState';
import { useStore } from '../stores/useStore';
import { DefinitionCard } from './DefinitionCard';
import { nodeControls } from './graphControls';
import { liveSurfaceMarks, liveSurfaceRegion, registerLiveCanvas } from './LiveView';
import { ReactionBadge } from './ReactionBadge';

/**
 * A card that draws its own contents, rather than its first sixty characters.
 *
 * The `content: 'block'` a board's style rules name. It lives here, not in the graph package, which
 * is the point of the `nodeContent` seam: `BlockRenderer` drags in the block system and the design
 * system, and a graph engine that imported any of that would stop being portable.
 *
 * `editorState` is already on the node — it is a declared string property, so the row the seed
 * fetched carried it into `data` — and handed over exactly as it arrived. A file-backed property
 * resolves to a `data:…;base64,…` blob rather than to JSON, and `BlockRenderer` already knows to
 * decode a string; parsing it here first threw on every card and rendered nothing, which is why they
 * all looked empty.
 *
 * ## Why it draws the label when there is no document
 *
 * A style rule names `content` for every card it matches, and a board holds more than one kind of
 * record: the workshop board is `TaskBlock`s and `EventBlock`s beside composed cards, and only a
 * `CollectionBlock` has an `editorState` at all. The renderer's own fallback does not cover this —
 * it draws the label when the *component* is missing, which is not the same as a component that
 * renders nothing — so a freshly extracted task arrived as a card with nothing in it, and a board of
 * them read as an empty canvas. That is the worst possible rendering of "extraction worked".
 *
 * The same class the renderer's fallback uses, so a card that falls back here is indistinguishable
 * from one whose rule never asked for content.
 */
function BlockCard(props: { node: GraphNode }) {
  return (
    <>
      <WorkflowBadges node={props.node} />
      <DocumentCard node={props.node} fallback={<span class="we-graph__card-text">{props.node.label}</span>} />
    </>
  );
}

/**
 * The workflows a card's record is going through, one badge each — the same badges a board's cards carry,
 * so a record reads the same wherever it is drawn. Above the card's contents rather than below them,
 * because a card is clipped: the end of a long note is exactly what does not show.
 */
function WorkflowBadges(props: { node: GraphNode; states?: boolean; plain?: boolean }) {
  const workflowStore = useStore('workflowStore');
  const workflows = createMemo(() => {
    const id = parseAddress(props.node.id)?.id;
    // The task-state workflow's place is the card's state, which the card says already.
    return ((id && workflowStore.byRecord()[id]) || []).filter((chip) => chip.workflow !== TASK_WORKFLOW);
  });
  return (
    <Show when={workflows().length}>
      <Show
        when={!(props.states && props.plain)}
        fallback={
          // A plain, quiet line: the place's name alone, in the muted ink, with no pill round it.
          <we-text
            color="text-muted"
            inline
            style={{
              'font-size': 'var(--we-theme-graph-card-state-font-size, 0.8em)',
              'margin-top': 'var(--we-theme-graph-card-gap, 0.2em)',
            }}
          >
            {workflows()
              .map((inWorkflow) => inWorkflow.stateLabel || inWorkflow.label)
              .join(' · ')}
          </we-text>
        }
      >
        <Row
          gap="100"
          wrap
          {...(props.states ? { pt: 'var(--we-theme-graph-card-gap, var(--we-space-100))' } : { pb: '100' })}
        >
          <For each={workflows()}>
            {(inWorkflow) => (
              <we-badge size="xs" tone={inWorkflow.waiting || inWorkflow.stalled ? 'warning' : undefined}>
                <Row gap="100" ay="center">
                  <Show when={!props.states}>
                    <we-icon name="flow-arrow" size="xs" />
                  </Show>
                  {inWorkflow.stateLabel
                    ? props.states
                      ? inWorkflow.stateLabel
                      : `${inWorkflow.label} · ${inWorkflow.stateLabel}`
                    : inWorkflow.label}
                </Row>
              </we-badge>
            )}
          </For>
        </Row>
      </Show>
    </Show>
  );
}

/**
 * A property, as its name and its value — the `content: 'property'` a style rule names.
 *
 * The node's label says both in one string ("status: todo", "title · string"), and drawn as one they
 * read with equal weight, when what a reader scans for is the value. So the name is drawn quietly and
 * the value plainly and bold, split at the separator the expander wrote.
 */
function PropertyCard(props: { node: GraphNode }) {
  const parts = createMemo(() => {
    const label = props.node.label ?? '';
    for (const separator of [': ', ' · ', ' → ']) {
      const at = label.indexOf(separator);
      if (at > 0) return { name: label.slice(0, at), value: label.slice(at + separator.length), separator };
    }
    return { name: '', value: label, separator: '' };
  });
  return (
    <span class="we-graph__card-text">
      <Show when={parts().name}>
        <we-text color="text-muted" inline>
          {parts().name}
          {parts().separator === ' → ' ? ' → ' : ' '}
        </we-text>
      </Show>
      <we-text fontWeight="semibold" inline>
        {parts().value}
      </we-text>
    </span>
  );
}

/** A composed document drawn in full, or `fallback` for a record that has none. */
function DocumentCard(props: { node: GraphNode; fallback: JSX.Element }) {
  const datasetStore = useStore('datasetStore');

  const editorState = createMemo(() => {
    const raw = props.node.data?.editorState;
    return typeof raw === 'string' && raw ? raw : undefined;
  });

  return (
    <Show when={editorState()} fallback={props.fallback}>
      {(state) => <BlockRenderer editorState={state()} dataset={datasetStore.currentDataset()?.handle} />}
    </Show>
  );
}

/*
  The card fragment names no store and no registered component — native elements and two
  primitives, which resolve by tag — so it is rendered with neither. Nothing it could name would be
  reachable, which is the right answer for host chrome drawn inside a template's canvas.
*/
const NO_STORES: RendererStores = {};
const NO_COMPONENTS: RenderProps['registry'] = {};

/** A record's card, kept current as its node changes — see `RecordCard`. */
function useRecordCard(node: () => GraphNode): CanvasCard {
  const recordStore = useStore('recordStore');
  const spaceStore = useStore('spaceStore');

  // A state's colour is the community's where it chose one, else the fill its semantic implies — the
  // board's column headings and the workshop's key read the same table.
  const states = createMemo(() =>
    spaceStore.taskStates().map((state) => ({
      slug: state.slug,
      name: state.name,
      fill: state.color || fillForSemantic(state.semantic),
    })),
  );

  const [card, setCard] = createStore<CanvasCard>({
    icon: 'cube',
    kind: '',
    title: '',
    lines: [],
    prose: [],
    pending: false,
    generated: false,
    signals: 0,
    responses: 0,
  });
  createComputed(() =>
    setCard(
      reconcile(
        canvasCard({
          type: node().type,
          label: node().label ?? '',
          data: node().data,
          display: recordStore.displays()[node().type],
          states: states(),
        }),
        { key: 'name' },
      ),
    ),
  );

  return card;
}

/**
 * The `content: 'record'` a canvas names: a note drawn as its document, and any other record drawn
 * as what it is — its kind, its name and every value it holds. See `shared/shapes/canvasCard`.
 *
 * `block` stays as it was, for a canvas that wants a record to be one line.
 *
 * ## Why a store, reconciled
 *
 * `RenderSchema` takes its context once, as plain values, so a card handed a fresh object when a
 * task's state changed would go on drawing the old one. A store the fragment reads through tracks
 * every path it reads, and `reconcile` keyed by field name changes only the line that moved — so a
 * state dragged on a board repaints one span on the card rather than remounting it.
 */
function RecordCard(props: { node: GraphNode }) {
  const card = useRecordCard(() => props.node);
  return (
    <>
      <WorkflowBadges node={props.node} />
      <DocumentCard
        node={props.node}
        fallback={RenderSchema({
          node: CANVAS_RECORD_CARD,
          stores: NO_STORES,
          registry: NO_COMPONENTS,
          context: { card },
        })}
      />
    </>
  );
}

/**
 * The `content: 'record-states'` a canvas names: the record card with where it stands in each of its
 * flows under its name, by the place's name alone, rather than above the card with the flow's — for a
 * canvas whose cards are read as "what is it, what is it called, where has it got to".
 */
function RecordStatesCard(props: { node: GraphNode; plain?: boolean }) {
  const card = useRecordCard(() => props.node);
  return (
    <DocumentCard
      node={props.node}
      fallback={
        <>
          {RenderSchema({ node: CANVAS_RECORD_HEAD, stores: NO_STORES, registry: NO_COMPONENTS, context: { card } })}
          <WorkflowBadges node={props.node} states plain={props.plain} />
          {RenderSchema({ node: CANVAS_RECORD_BODY, stores: NO_STORES, registry: NO_COMPONENTS, context: { card } })}
        </>
      }
    />
  );
}

/** The `content: 'group'` a canvas names for a record drawn closed — see the canvas seed's `group`. */
function GroupCard(props: { node: GraphNode }) {
  const [card, setCard] = createStore<CanvasGroup>(canvasGroup('', undefined));
  createComputed(() => setCard(reconcile(canvasGroup(props.node.label ?? '', props.node.data))));
  return RenderSchema({
    node: CANVAS_GROUP_CARD,
    stores: NO_STORES,
    registry: NO_COMPONENTS,
    context: { card },
  });
}

export function GraphHost(props: Omit<GraphViewProps, 'host'>) {
  const datasetStore = useStore('datasetStore');
  const layoutStore = useStore('layoutStore');
  const operations = useStore('operations');
  const sessionStore = useStore('sessionStore');
  const profileStore = useStore('profileStore');
  const recordStore = useStore('recordStore');
  const spaceStore = useStore('spaceStore');

  /**
   * The neutral read surface, built the same way the template renderer builds its own.
   *
   * A second call rather than a shared instance because `dataBindings` is a pure adaptation — it maps
   * the backend's model statics onto `query`/`findAll` and pairs them with a capability profile, and
   * holds no cache of its own. The one genuinely shared thing it is handed, the ephemeral port, comes
   * from the session store either way.
   *
   * The composition's predictions over every read, and over those the canvas's own previews — a look
   * under the pointer in a picker (`recordStore.previewCardStyle`) — which no other surface draws.
   */
  const bindings = createMemo(() =>
    withPredictedReads(
      withPredictedReads(
        withRunStateReads(
          sessionStore.backendPorts()?.dataBindings({
            currentDataset: () => datasetStore.currentDataset()?.handle ?? null,
            /*
          What the query adapter resolves a graph read's scope against: `graphEntries`, the graph's
          own list, rather than the dataset's foreign schemas alone. Core first, as the graph has
          always read it; the template renderer orders its own list foreign first, for reasons of its
          own (see TemplateProvider), and the two stay apart until one order is chosen for both.
        */
            currentDatasetEntities: () => graphEntries(),
            profiles: profileStore.profiles,
            // Per-DID, so a `$agent` row depends on its own agent rather than on the whole cache.
            profileFor: profileStore.profileFor,
            fetchProfile: profileStore.fetchProfile,
            ephemeral: sessionStore.ephemeralPort,
          }),
          spaceStore.runStates,
        ),
        operations.predictions,
      ),
      recordStore.canvasPreviews,
    ),
  );

  /**
   * Every entity the graph may draw or traverse — WE's own vocabulary *and* whatever else the
   * dataset holds.
   *
   * `currentDatasetEntities` is **foreign schemas only**: everything WE knows natively is deliberately
   * absent from it, because a native model is already registered globally and re-fetching its shape
   * would be wasted work. Reading it as "the dataset's models" is a mistake this codebase has now
   * made three times, and here it broke two things at once. The schema map showed only the classes
   * some *other* app had written into the space — in a space with a call in it, exactly
   * `InterpretationOverlay` and `InterpretationRun` — and a drill-down could not resolve
   * `CollectionBlock.children`, so no container would open into anything.
   *
   * Core first, so a foreign schema that happens to share a name cannot shadow WE's own.
   */
  const shapeStore = useStore('shapeStore');
  const manifest = createMemo(() => {
    const core = manifestEntries(CORE_MANIFEST);
    const known = new Set(core.map((entry) => entry.name));
    /*
      The space's own models, from the shape records rather than only from the dataset's schemas.

      `currentDatasetEntities` is read when a space is entered, so a model somebody defines while
      the space is open is not in it until a reload — and a canvas asks only for types it can find
      here. A record of a model made a minute ago was created, placed on the canvas and parented
      into it, and never drawn: its type was skipped as undeclared. The shape list is live.
    */
    const shapes = shapeStore
      .spaceDefined()
      .filter((shape) => shape.manifest && !shape.problems.length && !known.has(shape.name))
      .flatMap((shape) => manifestEntries(shape.manifest!, { parents: CORE_MANIFEST }))
      .filter((entry) => !known.has(entry.name));
    for (const entry of shapes) known.add(entry.name);
    return [...core, ...shapes, ...datasetStore.currentDatasetEntities().filter((entry) => !known.has(entry.name))];
  });

  /**
   * Everything a graph read can name: the manifest above, and the entities feature modules declare —
   * a module that declares a relation and a graph that drills into it, which a read could not resolve
   * when the list came from the manifest alone. Behind core and the space's shapes: a module may not
   * shadow the host's vocabulary.
   */
  const moduleEntries = createMemo(() => {
    const schemas = sessionStore.backendPorts()?.schemas;
    return schemas ? moduleRegistry.entityEntries(schemas) : [];
  });
  const graphEntries = createMemo(() => {
    const known = new Set(manifest().map((entry) => entry.name));
    return [...manifest(), ...moduleEntries().filter((entry) => !known.has(entry.name))];
  });

  /**
   * What a graph read is resolved against: the backend's query adapter and its model handles.
   *
   * The dataset a read names chooses the model classes — a foreign shape only exists as a class
   * synthesised for the dataset it came from, so a name-only lookup would miss exactly the models a
   * knowledge map is most likely to be built on. The read itself always runs on the current dataset
   * (`handle` below): the name comes from a template's seed options, and reading the dataset it names
   * would let a template read another space, or the host's own datasets, through a graph.
   */
  function sourcesFor(dataset: string | undefined): ReadSources | undefined {
    if (!bindings()) return undefined;
    const handle =
      dataset && dataset !== datasetStore.currentDataset()?.id
        ? datasetStore.datasets().find((d) => d.id === dataset || d.sharedId === dataset)?.handle
        : datasetStore.currentDataset()?.handle;
    return {
      adapter: bindings()?.$queryAdapter,
      model: (name) => bindings()?.$getEntityForDataset?.(name, handle) ?? bindings()?.$getEntity?.(name),
      // One read over several entities, where the backend answers that; `resolveRead` decides when.
      union: (names) => bindings()?.$getEntitiesForDataset?.([...names], handle),
      relations: (name) => {
        const entry = graphEntries().find((m) => m.name === name);
        return new Set(entry ? toEntityShape(entry).relations.map((r) => r.name) : []);
      },
    };
  }

  const dataHost = createGraphDataHost({
    sources: sourcesFor,
    handle: () => datasetStore.currentDataset()?.handle ?? null,
    /*
      Both of a read's silences — no model, and a read the backend refused — are traced here, where
      the reason is known: the seed only learns that its read was empty or failed. Turned on with
      `localStorage.setItem('we:trace', 'graph')` and a reload. See `installConsoleTrace`.
    */
    trace: (event, detail) => trace('graph', event, detail),
  });

  /**
   * The canvas this graph is showing, if it is showing one — the surface a peer's mark is addressed to.
   *
   * Read out of the `canvas` seed's own options rather than taken as a prop, because that is already
   * where a template says which canvas it is drawing: a second way of saying it would be a second
   * thing to keep in step, and the one that fell behind would silently address marks to a canvas
   * nobody is looking at. A graph with no canvas seed — a schema map, a static diagram — has no
   * shared coordinate space, so it registers nothing and draws no marks.
   */
  const canvasId = createMemo(() => {
    const seeds = Array.isArray(props.seeds) ? props.seeds : props.seeds ? [props.seeds] : [];
    for (const seed of seeds) {
      if (!('source' in seed) || seed.source !== 'canvas') continue;
      const id = seed.options?.canvas;
      if (typeof id === 'string' && id) return id;
    }
    return null;
  });

  /**
   * Register with the live-view host for as long as this graph is showing one canvas.
   *
   * Re-registered when the canvas changes, which is what keeps the surface key honest: a graph whose
   * template switches canvas is a different shared coordinate space, and marks addressed to the old one
   * must stop being drawn rather than being placed in the new one's units.
   *
   * ## An effect, emphatically not a memo
   *
   * This was a memo, and a memo is computed *lazily* — on first read, inside whatever computation
   * happened to read it. That read was the graph's own decorations memo, which also depends on the
   * registry's version signal. So registering bumped a signal from inside a computation that depends on
   * it, which invalidated that computation from within itself, which registered again: `markDownstream`
   * recursion until the stack went, and a frozen tab with no clue but a stack of one repeated frame. It
   * bit hardest on a space change, where the canvas id changes and the whole cycle starts again.
   *
   * An effect runs in the effects queue, outside anybody's tracking scope, so the write is an ordinary
   * update. The result goes in a signal because a value is still wanted downstream.
   */
  const [live, setLive] = createSignal<ReturnType<typeof registerLiveCanvas> | null>(null);
  createEffect(() => {
    const id = canvasId();
    if (!id) {
      setLive(null);
      return;
    }
    const surface = registerLiveCanvas(id);
    setLive(surface);
    onCleanup(() => {
      surface.dispose();
      setLive(null);
    });
  });

  /**
   * The seeds with any pretend people mixed into a weighed canvas — a development tool; see
   * `pretendPeople`. Everything else passes through untouched, and a production build never gets here.
   */
  const seedList = () => (Array.isArray(props.seeds) ? props.seeds : props.seeds ? [props.seeds] : []);
  const weighs = createMemo(() =>
    seedList().some((seed) => 'source' in seed && seed.source === 'canvas' && Boolean(seed.options?.weigh)),
  );
  const pretending = () => pretendPeopleAvailable && sessionStore.testPeople() && weighs();
  const seeds = createMemo(() => {
    const simulate = pretending() ? pretendSettings() : undefined;
    if (!simulate) return props.seeds;
    return seedList().map((seed) =>
      'source' in seed && seed.source === 'canvas' && seed.options?.weigh
        ? { ...seed, options: { ...seed.options, simulate } }
        : seed,
    );
  });

  const host: GraphViewProps['host'] = {
    nodeContent: {
      block: BlockCard,
      record: RecordCard,
      'record-states': RecordStatesCard,
      'record-state-line': (cardProps: { node: GraphNode }) => <RecordStatesCard node={cardProps.node} plain />,
      property: PropertyCard,
      group: GroupCard,
      definition: DefinitionCard,
    },
    // A card's score for the reaction a tree is ordered by, and the reader's own answer — see `ReactionBadge`.
    nodeBadges: { reaction: ReactionBadge },
    // The header controls a template may name — colour, shape, scale. See `graphControls`.
    nodeControls,
    // Only while a canvas is weighed, in a development build with the test people turned on.
    ...(pretendPeopleAvailable ? { overlay: () => <Show when={pretending()}>{PretendControl()}</Show> } : {}),

    /**
     * Peers' marks, and anything else a capability has put on this canvas.
     *
     * Turned from what a module declares — a `SchemaNode` and a point — into what the graph draws.
     * The node is rendered against the **chrome** bag, not a template's: a mark comes from a
     * capability the person installed, so it is repo-authored chrome wherever it happens to land, and
     * grants follow authorship rather than render site.
     */
    decorations: () => {
      const surface = live();
      const bag = chromeBag();
      if (!surface || !bag) return [];
      // A trail-only mark (this agent's own pointer) has no shape, and the graph draws no trails yet.
      return liveSurfaceMarks(surface.key)
        .filter((mark) => !mark.trailOnly)
        .map((mark) => ({
          id: mark.id,
          x: mark.at.x,
          y: mark.at.y,
          ease: mark.ease,
          // Passed through rather than defaulted here: only the producer knows the gap it is covering,
          // and the graph's own stylesheet owns what a mark that does not say gets.
          easeMs: mark.easeMs,
          render: () => RenderSchema({ node: mark.node, stores: bag, registry: chromeComponentRegistry }),
        }));
    },

    /**
     * The parts of the graph's box the shell's floating panels are sitting over.
     *
     * A floating panel takes no room, so the graph is handed the whole content region and every
     * pixel of it counts as on screen — including the ones behind a transcript panel. The board's
     * `manual` layout parks an unplaced card in the top-left of what it believes is in view, which
     * is exactly where a left-snapped panel is, so every freshly extracted record appeared
     * underneath one: drawn, draggable, and invisible until somebody moved the panel.
     *
     * Supplied here rather than by the template because it is the *shell's* arrangement, which a
     * template cannot see and should not have to restate. Every graph in the app is mounted through
     * this component, so they all get it.
     */
    obscured: () => layoutStore.coveredInset(),

    ...dataHost,

    /*
      The same `graph` scope the reads above report into, so one `we:trace` switch covers the whole
      path: what a seed asked the backend, and what it made of the answer. Rows arriving and nodes
      appearing are two different claims, and until both are on one timeline the gap between them
      is invisible.
    */
    trace: (event, detail) => trace('graph', event, detail),

    defaultDataset: () => {
      const current = datasetStore.currentDataset();
      // Prefer the shared id: it is identical on every agent, which is what makes a node address
      // minted here mean the same thing to a peer. Local uuid only when there is no shared id.
      return current ? (current.sharedId ?? current.id) : null;
    },

    models: () => manifest().map(toEntityShape),
  };

  /*
    The three seams the live-view host needs from a canvas, bound only while there is one.

    `props` wins where a template bound the same callback: a template asking for the pointer is asking
    for its own reason, and this has to forward rather than replace it. Nothing in the app binds either
    today, so the spread is about not surprising whoever does.
  */
  return (
    <GraphView
      {...props}
      seeds={seeds()}
      host={host}
      onPointerAt={(at) => {
        live()?.reportPointer(at);
        props.onPointerAt?.(at);
      }}
      onViewport={(region) => {
        live()?.reportRegion(region);
        props.onViewport?.(region);
      }}
      region={props.region ?? (live() ? liveSurfaceRegion(live()!.key) : null)}
    />
  );
}

export default GraphHost;

/**
 * How many pretend people are answering, and which of them the reader answers as — on the canvas
 * itself, so it cannot be left on unnoticed. Development builds only; see `pretendPeople`.
 */
function PretendControl() {
  const options = () => [
    { label: 'Myself', value: '' },
    ...pretendPeople().map((person) => ({ label: person.name, value: person.id })),
  ];
  return (
    <Column
      class="we-graph-pretend"
      bg="surface-raised"
      border="1px solid border"
      shadow="sm"
      r="200"
      p="200"
      gap="200"
      maxWidth="240px"
    >
      <Row ay="center" gap="200">
        <we-icon name="robot" color="text-muted" />
        <we-text variant="footnote" color="text-muted">
          Pretend people
        </we-text>
        <Row ay="center" gap="100" ml="auto">
          <we-button
            variant="ghost"
            size="xs"
            square
            label="One fewer"
            disabled={!pretendPeople().length}
            onClick={() => setPretendCount(pretendPeople().length - 1)}
          >
            <we-icon name="minus" />
          </we-button>
          <we-text variant="footnote">{pretendPeople().length}</we-text>
          <we-button
            variant="ghost"
            size="xs"
            square
            label="One more"
            onClick={() => setPretendCount(pretendPeople().length + 1)}
          >
            <we-icon name="plus" />
          </we-button>
        </Row>
      </Row>
      <Show when={pretendPeople().length}>
        <Row ay="center" gap="200">
          <we-text variant="footnote" color="text-muted">
            Answer as
          </we-text>
          <we-select
            size="xs"
            value={actingAs()}
            options={options()}
            onChange={(event: CustomEvent) => actAs(String(event.detail ?? ''))}
          />
        </Row>
      </Show>
    </Column>
  );
}
