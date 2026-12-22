/**
 * `$viewSlot` — a place in a space template where one view is drawn, and which other views can take.
 *
 * `$views` gives a space a list of views, each at its own address. That is right for a header of
 * tabs and wrong for everything else a space template draws: the page for a channel, a person, a
 * flow, the canvas beside the tree. Those are one place each, showing whatever the reader chose, and
 * a community wanting a different flow builder or a different person page had to fork the whole
 * space template to get one. A slot makes that place swappable without the fork:
 *
 * ```ts
 * { type: '$viewSlot', props: {
 *     id: 'flow', label: 'Flow',
 *     accepts: { subject: 'record', entity: 'Workflow' },
 *     subject: { $: "{ type: 'record', entity: 'Workflow', id: navigation.params.flow }" },
 *     default: { …the template's own flow page… } } }
 * ```
 *
 * ## Which view a slot shows
 *
 * Most specific first:
 *
 * 1. **The reader's choice**, in the address (`?view-flow=<view id>`), so a shared link opens the
 *    same view and nobody else's default changes.
 * 2. **The community's choice**, `Space.slotViews[<slot id>]`, set in the space's settings.
 * 3. **The view of the subject's shape**, for a slot that says `byShape`: a view that draws the
 *    record's entity and says it suits a panel (`meta.contexts` has `'panel'`) — a work item's own
 *    page, in the inspector.
 * 4. **The template's default**, `props.default`.
 *
 * A default that is a node is itself a view: the slot's own page, with the id `slot:<slot id>`, the
 * slot's label for a name and what the slot accepts for what it draws. It is drawn where it is
 * written, so its state and queries resolve as they always did, and it is marked as a view so the
 * editor can offer to copy it. It is built in: changing it means a copy, which then takes its place.
 *
 * A choice only counts when the view fits the slot: it says it draws what the slot hands over
 * (`meta.draws`). One that does not fit falls through to the next rung — the host also tells the
 * reader why (see `spaceStore`'s slot check), since a link that silently showed something else
 * would read as the link being broken.
 *
 * ## The subject
 *
 * A slot hands its view a **subject**: what the reader chose, as `subject` in the view's
 * expressions — the space, a record, or a person. It is a starting point and not a limit: a globe
 * view handed the space still queries whatever it likes. Reading the subject rather than the
 * address is what lets a view written for one space template work in another, whose addresses are
 * its own.
 *
 * Bound by a one-row `$each` over `[subject]`, which keeps its row while the subject's `id` stays
 * the same: the view follows changes to its subject and is drawn afresh only for a different one.
 * So a subject carries an `id` — the record's, the person's DID, the space's.
 *
 * ## Why an expansion
 *
 * For the reason `$views` and `$part` are expanded: the renderer then sees ordinary `$if` and
 * `$each` nodes, so nothing below — keep-alive, the editor's boundaries, the validator's walk of
 * the result — has to know slots exist. The views a slot can take are fixed at expansion; which of
 * them shows is an expression, so a choice changes what is drawn without rebuilding anything.
 */
import type { SchemaNode, SchemaProp, SubjectType, TemplateSchema, ViewDraws } from './types';
import { VIEW_BOUNDARY_ATTR, VIEW_BOUNDARY_NAME_ATTR } from './viewRoutes';

/** The node type a space template writes to mark a slot. */
export const VIEW_SLOT = '$viewSlot';

/** What a `$viewSlot` node's props hold. */
export interface ViewSlotProps {
  /** Stable within the template: the community's choice and the reader's address are keyed by it. */
  id: string;
  /** What the slot is called in settings and in the switcher. */
  label?: string;
  /**
   * What the slot hands over, as a type: which views fit is decided from this. `entity` and `kind`
   * narrow a record slot; a record slot without an entity takes any record, and a view drawing one
   * entity is then offered only while the subject is one.
   */
  accepts: ViewDraws;
  /** The subject itself — an expression answering `{ type, id, … }`. See the file's header. */
  subject: SchemaProp;
  /** What the slot shows when nothing is chosen: a node of the template's, or a view's id. */
  default?: SchemaNode | string;
  /**
   * For a slot that takes any record: show the view of the record's shape (a view that draws its
   * entity and says it suits a panel, `meta.contexts`) when nothing is chosen, before `default`. The
   * inspector says it, so a work item on a canvas is looked into with the work item's own page.
   * A view that does not say `'panel'` never takes the slot over.
   */
  byShape?: boolean;
}

/** A view a slot can take: its id, what it is called, and the template. */
export interface SlotView {
  id: string;
  schema: TemplateSchema;
}

/** A slot as settings and the switcher list it: what it is, and the views that fit. */
export interface ViewSlotInfo {
  id: string;
  label: string;
  accepts: ViewDraws;
  /** Whether new views are offered for it: the template's `meta.viewSlots` names it, or names none. */
  offered: boolean;
}

/** The address parameter holding a reader's choice for a slot. */
export const slotParam = (slot: string): string => `view-${slot}`;

/** The key a community's choice is stored under, for a slot whose type is fixed. */
export const slotKey = (slot: string): string => slot;

const SUBJECT_TYPES: readonly SubjectType[] = ['space', 'record', 'agent'];

/** A view's `meta.draws` as a list, keeping only entries that say what they draw. */
export function drawsOf(view: Pick<TemplateSchema, 'meta'> | undefined): ViewDraws[] {
  const draws = view?.meta?.draws;
  const list = Array.isArray(draws) ? draws : draws ? [draws] : [];
  return list.filter(
    (entry): entry is ViewDraws => !!entry && typeof entry === 'object' && SUBJECT_TYPES.includes(entry.subject),
  );
}

/**
 * Whether a view that draws `draws` fits a slot that accepts `accepts`.
 *
 * `null` when it never does. Otherwise the condition it fits under, over the subject — `''` when it
 * always does, and a test of the subject's entity or kind where the slot takes any record and the
 * view draws one entity.
 */
export function fitOf(draws: ViewDraws, accepts: ViewDraws, subject: string, slot?: string): string | null {
  if (draws.subject !== accepts.subject) return null;
  // A view made for one slot is offered by that slot alone; asked with no slot, only the type is compared.
  if (draws.slot && slot !== undefined && draws.slot !== slot) return null;
  if (draws.subject !== 'record') return '';
  const tests: string[] = [];
  if (draws.entity) {
    if (accepts.entity && accepts.entity !== draws.entity) return null;
    if (!accepts.entity) tests.push(`${subject}.entity == '${draws.entity}'`);
  }
  if (draws.kind) {
    if (accepts.kind && accepts.kind !== draws.kind) return null;
    if (!accepts.kind) tests.push(`${subject}.kind == '${draws.kind}'`);
  }
  return tests.join(' && ');
}

/** The views that can take a slot, each with the condition it fits under (see {@link fitOf}). */
export function slotCandidates(
  accepts: ViewDraws,
  views: readonly SlotView[],
  subject = 'subject',
  slot?: string,
): { view: SlotView; when: string }[] {
  const out: { view: SlotView; when: string }[] = [];
  for (const view of views) {
    const fits = drawsOf(view.schema)
      .map((draws) => fitOf(draws, accepts, subject, slot))
      .filter((when): when is string => when !== null);
    if (!fits.length) continue;
    // Any entry that fits outright makes the view fit outright.
    out.push({
      view,
      when: fits.includes('') ? '' : fits.length === 1 ? fits[0] : fits.map((when) => `(${when})`).join(' || '),
    });
  }
  return out;
}

const TEMPLATE_ONLY = [
  'id',
  'meta',
  'author',
  'templateVersion',
  'schemaVersion',
  '_fromSpace',
  '_fromStranger',
  // Where a bundle's view came from: provenance for the template, and a key no node has.
  'source',
] as const;

/** A view template as a node to draw: its own root, without the template's bookkeeping. */
export function viewBody(view: TemplateSchema): SchemaNode {
  const body = { ...view } as Record<string, unknown>;
  for (const key of TEMPLATE_ONLY) delete body[key];
  return body;
}

/**
 * A view's body, marked as the view it is, for the editor (see `VIEW_BOUNDARY_ATTR`). `body` is what
 * to draw when it is not the view's own root: a slot's default node is drawn as it is written.
 */
function markedBody(view: SlotView, body: SchemaNode = viewBody(view.schema)): SchemaNode {
  const marks = {
    [VIEW_BOUNDARY_ATTR]: view.id,
    [VIEW_BOUNDARY_NAME_ATTR]: view.schema.meta?.name ?? view.id,
  };
  return { type: 'Column', props: { styles: { display: 'contents' }, ...marks }, children: [body] };
}

const expressionOf = (prop: SchemaProp): string | null =>
  prop && typeof prop === 'object' && typeof (prop as { $?: unknown }).$ === 'string'
    ? (prop as { $: string }).$
    : null;

/** Whether a value holds a slot anywhere, so a tree without one is returned as it is. */
function holdsSlot(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(holdsSlot);
  if (!value || typeof value !== 'object') return false;
  if ((value as { type?: unknown }).type === VIEW_SLOT) return true;
  return Object.values(value).some(holdsSlot);
}

/** Each slot in a tree once, in the order written: the first of any id is the one that counts. */
function eachViewSlot(tree: unknown, each: (props: ViewSlotProps) => void): void {
  const seen = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const node = value as { type?: unknown; props?: Partial<ViewSlotProps> };
    if (
      node.type === VIEW_SLOT &&
      typeof node.props?.id === 'string' &&
      node.props.accepts &&
      !seen.has(node.props.id)
    ) {
      seen.add(node.props.id);
      each(node.props as ViewSlotProps);
    }
    Object.values(value).forEach(visit);
  };
  visit(tree);
}

/**
 * Every slot in a tree, for settings and the switcher: in the order written, unless the template's
 * `meta.viewSlots` says which it offers, which then come first, in its order and under its names, and
 * the rest after them, not offered.
 */
export function collectViewSlots(tree: unknown): ViewSlotInfo[] {
  const found: ViewSlotInfo[] = [];
  eachViewSlot(tree, (props) =>
    found.push({ id: props.id, label: props.label || props.id, accepts: props.accepts, offered: true }),
  );
  const offered = (tree as { meta?: { viewSlots?: unknown } } | null)?.meta?.viewSlots;
  if (!Array.isArray(offered)) return found;
  const entries = offered.filter(
    (entry): entry is { id: string; label?: string } =>
      !!entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string',
  );
  const named = entries.flatMap((entry) => {
    const slot = found.find((s) => s.id === entry.id);
    return slot ? [{ ...slot, label: entry.label || slot.label }] : [];
  });
  const rest = found
    .filter((slot) => !entries.some((entry) => entry.id === slot.id))
    .map((slot) => ({ ...slot, offered: false }));
  return [...named, ...rest];
}

/** The id of the view that is a slot's own page, for a slot whose default is a node. */
export const slotViewId = (slot: string): string => `slot:${slot}`;

/** The slot whose own page this view id names, or `null` for any other view. */
export function slotOfViewId(viewId: string): string | null {
  return viewId.startsWith('slot:') ? viewId.slice('slot:'.length) : null;
}

/**
 * A slot's own page as a view: what the slot shows when nothing is chosen, when that is a node of the
 * template. It draws what the slot hands over, is named as the slot is, and is built in — editing it
 * means a copy. `null` for a slot whose default is a view's id, which is a view already.
 *
 * The id belongs to the slot, not the template: only the template on screen has slots to offer, and
 * a template that is swapped for another takes its slots' pages with it.
 */
function slotOwnView(props: ViewSlotProps): SlotView | null {
  if (!props.default || typeof props.default !== 'object') return null;
  const { id: _nodeId, ...root } = props.default;
  return {
    id: slotViewId(props.id),
    schema: {
      schemaVersion: 2,
      meta: {
        name: props.label || props.id,
        description: '',
        icon: 'squares-four',
        role: 'view',
        draws: [{ ...props.accepts }],
      },
      ...root,
    },
  };
}

/** The own page of every slot in a tree whose default is a node, for the pool of views a slot can take. */
export function slotOwnViews(tree: unknown): SlotView[] {
  const views: SlotView[] = [];
  eachViewSlot(tree, (props) => {
    const view = slotOwnView(props);
    if (view) views.push(view);
  });
  return views;
}

export interface ExpandViewSlotsOptions {
  /** Expression for the community's choices, a map from slot key to view id. */
  communityChoices?: string;
  /** Expression for the reader's address parameters. */
  params?: string;
}

const DEFAULTS: Required<ExpandViewSlotsOptions> = {
  communityChoices: 'spaceSettings.currentSpace.slotViews',
  params: 'navigation.params',
};

/** One slot, expanded: the choices in order, each a view drawn with its subject. */
function expandSlot(
  props: ViewSlotProps,
  views: readonly SlotView[],
  options: Required<ExpandViewSlotsOptions>,
): SchemaNode {
  const subject = expressionOf(props.subject) ?? `{ type: '${props.accepts.subject}', id: '' }`;
  // The slot's own page is drawn from the node as written, with the identity of its nodes kept.
  const drawn = (view: SlotView): SchemaNode =>
    view.id === slotViewId(props.id) && props.default && typeof props.default === 'object'
      ? markedBody(view, props.default)
      : markedBody(view);
  const withSubject = (body: SchemaNode): SchemaNode => ({
    type: '$each',
    props: { items: { $: `[${subject}]` }, as: 'subject' },
    children: [body],
  });

  // Inside the `$each`, so every condition below reads the bound name rather than the expression again.
  const own = slotOwnView(props);
  const candidates = [
    ...slotCandidates(props.accepts, views, 'subject', props.id).filter(({ view }) => view.id !== own?.id),
    ...(own ? [{ view: own, when: '' }] : []),
  ];
  const byId = new Map(candidates.map((candidate) => [candidate.view.id, candidate]));

  const fallbackIf = (when: string, node: SchemaNode): SchemaNode => ({
    type: '$if',
    props: { condition: { $: when }, then: node },
  });

  // The template's default: its own node, or a view it names that fits.
  let fallback: SchemaNode = { type: 'Column', props: { styles: { display: 'contents' } } };
  if (typeof props.default === 'string') {
    const named = byId.get(props.default);
    if (named) fallback = named.when ? fallbackIf(named.when, markedBody(named.view)) : markedBody(named.view);
  } else if (own) {
    fallback = drawn(own);
  }

  const reader = `${options.params}['${slotParam(props.id)}']`;
  // A slot that takes any record keeps the community's choice per type of record.
  const key =
    props.accepts.subject === 'record' && !props.accepts.entity
      ? `'${props.id}:' + subject.entity + (subject.kind ? ':' + subject.kind : '')`
      : `'${slotKey(props.id)}'`;
  const community = `${options.communityChoices}[${key}]`;

  const choose = (chosen: string, otherwise: SchemaNode): SchemaNode =>
    candidates.reduceRight<SchemaNode>(
      (rest, candidate) => ({
        type: '$if',
        props: {
          condition: {
            $: `${chosen} == '${candidate.view.id}'${candidate.when ? ` && (${candidate.when})` : ''}`,
          },
          then: drawn(candidate.view),
          else: rest,
        },
      }),
      otherwise,
    );

  // The view of the subject's shape, for a slot that asks for it. Only one that names an entity and
  // says it suits a panel: a view for any record has no shape to be found by.
  const byShape = props.byShape
    ? candidates
        .filter(({ view, when }) => when && (view.schema.meta?.contexts ?? []).includes('panel'))
        .reduceRight<SchemaNode>(
          (rest, { view, when }) => ({
            type: '$if',
            props: { condition: { $: when }, then: drawn(view), else: rest },
          }),
          fallback,
        )
    : fallback;

  return withSubject(choose(reader, choose(community, byShape)));
}

/**
 * Replace every `$viewSlot` in a tree with the views it can take, chosen at render time.
 *
 * Walks everything — children, a `$if`'s branches, routes, a panel's node — since a slot may be
 * written anywhere a node may. A tree with no slot comes back as it is, by identity.
 */
export function expandViewSlots<T>(tree: T, views: readonly SlotView[], options: ExpandViewSlotsOptions = {}): T {
  if (!holdsSlot(tree)) return tree;
  const resolved = { ...DEFAULTS, ...options };
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const node = value as { type?: unknown; props?: ViewSlotProps };
    if (node.type === VIEW_SLOT && node.props && typeof node.props.id === 'string' && node.props.accepts) {
      const props = { ...node.props, default: visit(node.props.default) as ViewSlotProps['default'] };
      return expandSlot(props, views, resolved);
    }
    if (!holdsSlot(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, visit(entry)]));
  };
  return visit(tree) as T;
}

/** What a subject type is, in a sentence: "the space", "a call", "a person". */
export function describeDraws(draws: ViewDraws): string {
  if (draws.subject === 'space') return 'the space';
  if (draws.subject === 'agent') return 'a person';
  if (draws.kind) return `a ${draws.kind}`;
  return draws.entity ? `a ${draws.entity}` : 'a record';
}

/**
 * Why a view chosen for a slot cannot show there, or `null` when it can.
 *
 * Asked of a reader's choice in the address, which the expansion falls past silently when the view
 * does not fit — and a link that quietly shows something else reads as a broken link. `subject` is
 * what the slot is showing now, for a slot that takes any record, where fit depends on it.
 */
export function refusedChoice(
  slot: Pick<ViewSlotInfo, 'label' | 'accepts'> & Partial<Pick<ViewSlotInfo, 'id'>>,
  views: readonly SlotView[],
  viewId: string,
  subject?: { entity?: string; kind?: string },
): string | null {
  const view = views.find((candidate) => candidate.id === viewId);
  if (!view) return `There is no view “${viewId}” here, so ${slot.label} shows its own.`;
  const name = view.schema.meta?.name ?? view.id;
  const draws = drawsOf(view.schema);
  const fits = draws.some((entry) => {
    const when = fitOf(entry, slot.accepts, 'subject', slot.id);
    if (when === null) return false;
    if (!when || !subject) return true;
    return (!entry.entity || entry.entity === subject.entity) && (!entry.kind || entry.kind === subject.kind);
  });
  if (fits) return null;
  // Made for another part: it draws what this one shows, and is not offered here.
  if (draws.some((entry) => entry.slot && entry.slot !== slot.id && fitOf(entry, slot.accepts, 'subject') !== null))
    return `“${name}” is made for another part of the space, so ${slot.label} shows its own view.`;
  const shown = subject?.entity
    ? describeDraws({ subject: 'record', entity: subject.entity, ...(subject.kind ? { kind: subject.kind } : {}) })
    : describeDraws(slot.accepts);
  const what = draws.length ? draws.map(describeDraws).join(' or ') : 'nothing it says';
  return `“${name}” draws ${what}, and ${slot.label} shows ${shown}, so it shows its own view.`;
}

/**
 * A new view for a slot, before anybody has changed it: it draws what the slot hands over, and says
 * so on screen — its name as a heading, and the subject it was given — so the author starts from a
 * view that already fits the slot and shows them what they have to work with.
 */
export function slotViewStarter(opts: { name: string; icon?: string; accepts: ViewDraws }): TemplateSchema {
  const { name, icon, accepts } = opts;
  return {
    schemaVersion: 2,
    meta: {
      name,
      description: '',
      icon: icon || 'squares-four',
      role: 'view',
      draws: [{ ...accepts }],
    },
    type: 'Column',
    props: { width: '100%', height: '100%', p: '500', gap: '300', overflowY: 'auto' },
    children: [
      { type: 'we-text', props: { variant: 'heading-md', tag: 'h1' }, children: [name] },
      {
        type: 'we-text',
        props: { color: 'text-muted' },
        children: [
          {
            $: `'Drawing ${describeDraws(accepts)}: ' + (subject.type == 'agent' ? subject.did : subject.id)`,
          },
        ],
      },
    ],
  };
}
