/**
 * Slot Registry — persistent shell chrome, from the host and from feature modules.
 *
 * Generalises the former fixed `shellRegistry` (three named keys, typed `typeof shellRegistry`) into
 * an open collection, because a module has to be able to **add** chrome rather than override one of
 * three. A call bar, a notifications tray, a mini-player and an offline banner all want the same
 * thing.
 *
 * ## Anchors order and group; they do not position
 *
 * Deliberate, and it is what makes this a faithful generalisation rather than a rewrite. WE's existing
 * shell nodes **position themselves** — `bootScreen` is a full-bleed `$if`, `sidebar` is a rail
 * (`railShell`) carrying its own `position` prop. Wrapping each anchor in a positioned
 * container would change how all three render.
 *
 * So an anchor is semantic metadata: it groups contributions and fixes their order in the flat output.
 * The node still positions itself, exactly as before. A future anchor could emit a container, but that
 * would be a behaviour change and needs to be made deliberately, not smuggled in here.
 *
 * ## Templates cannot reach this
 *
 * Shell chrome is app-lifetime and cross-space; a template is per-space. "This template hides the call
 * bar" is incoherent the moment you navigate — you are in a call hosted in space B while viewing space
 * A. `TemplateProvider` renders the shell outside the keyed Router precisely so it survives template
 * switches. Configuration belongs to the seed (deployment), an agent preference (per-user), and the
 * module's own state — chrome that is only present when relevant needs no hiding mechanism at all.
 */
import type { CoreSlotAnchor, SlotAnchor, SlotContribution } from '@we/module-shared';
import type { SchemaNode } from '@we/schema-shared';
import {
  assistantHeader,
  bootScreen,
  bundlePrompt,
  chromeRail,
  consentPrompt,
  consentSecret,
  creditsGate,
  destructivePrompt,
  installPrompt,
  joinPrompt,
  joinSpaceModalMount,
  leavePrompt,
  modelEditorMount,
  namePrompt,
  removeAccountModal,
  safeModeBanner,
  screenSourcePrompt,
  sidebar,
  spaceGate,
  templateEditor,
  templateNameDialog,
  themeNameDialog,
} from '@we/template-shell';

import { byOrderThenId, createRegistry } from './createRegistry';
import { registerEditorDocks } from './editorDocks';
import { registerShellDocks } from './shellDocks';

export interface SlotEntry extends SlotContribution {
  /** Unique. `core:*` for host chrome, otherwise the contributing module's id. */
  id: string;
}

/**
 * Anchor precedence in the flat output.
 *
 * `overlay` first is not a design statement — it is what preserves today's
 * `[bootScreen, sidebar, templateEditor]` ordering exactly. Changing it is a visual change.
 */
const ANCHOR_ORDER: CoreSlotAnchor[] = ['overlay', 'dock-left', 'dock-right', 'dock-bottom', 'banner'];

const isCoreAnchor = (anchor: SlotAnchor): anchor is CoreSlotAnchor => (ANCHOR_ORDER as string[]).includes(anchor);

/**
 * Where the host draws what stands in place of a space's routes — not chrome around the app, so not
 * in {@link ANCHOR_ORDER}: the template's own area draws it, by id (`core:spaceGate`), and only while
 * the space at the address cannot be drawn. See `spaceGateFor` in `@we/schema-shared`.
 */
export const SPACE_ROUTE_ANCHOR: CoreSlotAnchor = 'space-route';

/**
 * Where the host draws over a space's template and under the app's own pages (settings, profile, the
 * marketplace): the space's area, not the window. Not in {@link ANCHOR_ORDER} either, for the same
 * reason as {@link SPACE_ROUTE_ANCHOR}: the template's area draws it, so anything that opens over the
 * space covers it too, and an app on screen in the space's place hides it with the template.
 */
export const SPACE_COVER_ANCHOR: CoreSlotAnchor = 'space-cover';

/**
 * Registration is observable, because chrome no longer all arrives before the first render.
 *
 * Modules register at boot, so `nodes()` read once was enough for years. A template declaring panels
 * does not: its frames are registered reactively when a template says it has them, which is after
 * the shell has been built. Without a channel to say so they were registered into a list nobody read
 * again — the dock resolved geometry for a panel that never mounted, which looks exactly like the
 * panel being broken rather than absent.
 *
 * The channel is `createRegistry`'s, shared with every other registry; it was a second hand-rolled
 * copy of `dockRegistry`'s before that existed.
 */
const registry = createRegistry<SlotEntry>();

/**
 * Splice module-declared anchors into a node tree.
 *
 * A `{ type: '$slot', props: { anchor } }` marker is replaced by whatever is contributed there, in
 * order. Resolved here rather than in the renderer because the host is already the thing that
 * composes chrome into a schema — `TemplateProvider` builds the shell from `nodes()` — so this is one
 * more step of the same composition rather than a new capability every renderer would have to learn.
 *
 * Recursive, because the marker sits wherever the providing module put it: the call module's is deep
 * inside its control bar's `Row`, not at the top of its contribution.
 *
 * Children, slots and anything a prop holds, and not routes, panels or `$defs`: what it walks is
 * module chrome, which has none of those — only a template does.
 *
 * An anchor with nothing in it resolves to nothing. That is the ordinary case — the transcribe module
 * is not installed, so the call bar simply has one fewer button — and it is why the marker must
 * disappear rather than render an empty container that would leave a gap in the row.
 */
function resolveAnchors(node: SchemaNode): SchemaNode | SchemaNode[] {
  if (node.type === '$slot') {
    const anchor = (node.props as { anchor?: string } | undefined)?.anchor;
    if (!anchor) return [];
    return slotRegistry.nodesFor(anchor);
  }

  const nextChildren = resolveList(node.children);
  const nextProps = resolveValue(node.props);
  const nextSlots = resolveValue(node.slots);

  if (nextChildren === node.children && nextProps === node.props && nextSlots === node.slots) return node;
  return { ...node, children: nextChildren, props: nextProps, slots: nextSlots } as SchemaNode;
}

/** Anything node-shaped. Token objects (`{ $: … }`) have no `type`, so they fall through here. */
const isNode = (value: unknown): value is SchemaNode =>
  !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string';

/**
 * Walk a children array, flattening the arrays a resolved marker expands into.
 *
 * Returns the original reference when nothing changed, so an untouched subtree keeps its identity and
 * the renderer has no reason to remount it.
 */
function resolveList(children: unknown): unknown {
  if (!Array.isArray(children)) return children;

  let changed = false;
  const out: unknown[] = [];
  for (const child of children) {
    if (!isNode(child)) {
      out.push(child);
      continue;
    }
    const next = resolveAnchors(child);
    if (Array.isArray(next)) {
      changed = true;
      out.push(...next);
    } else {
      if (next !== child) changed = true;
      out.push(next);
    }
  }
  return changed ? out : children;
}

/**
 * Walk anywhere a node can hide, not just `children`.
 *
 * Necessary rather than thorough: the registry wraps every module contribution in a per-space `$if`,
 * whose real content is `props.then` — so a walk that only followed `children` never reached the
 * chrome it was meant to be resolving, and markers came out untouched. Module chrome nests the same
 * way of its own accord (the call bar is an `$if` before it is a `Row`), and named `slots` hold nodes
 * too.
 */
function resolveValue(value: unknown): unknown {
  if (Array.isArray(value)) return resolveList(value);
  if (isNode(value)) {
    const next = resolveAnchors(value);
    // A marker in a node-valued *prop* has nowhere to expand to — `props.then` is one node, not a
    // list — so several contributions there would have to be dropped. Nothing does this today; the
    // warning is here so that if something ever does, it says so rather than silently losing chrome.
    if (Array.isArray(next)) {
      if (next.length > 1) {
        console.warn('slotRegistry: $slot in a node-valued prop resolved to several nodes; keeping the first');
      }
      return next[0];
    }
    return next;
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      const next = resolveValue(inner);
      if (next !== inner) changed = true;
      out[key] = next;
    }
    return changed ? out : value;
  }
  return value;
}

/**
 * The host's safety prompts — the slots nothing may replace, remove or re-register.
 *
 * Each of these asks a person a question whose answer protects them: whether to let an app in,
 * whether to install a stranger's template, whether to delete something, whether to join a space a
 * template asked to join, which screen to share, whether to remove an account. A prompt drawn by anything other than the host is worth nothing,
 * because the thing being asked about could word it, restyle it or leave it out. So they are fixed:
 * a seed white-labels everything else through {@link slotRegistry.replace}, and is refused these.
 *
 * They also render apart from the rest of the chrome, in a layer of their own that holds the top
 * layer while one is open and makes everything else inert — see `TemplateProvider`. A new safety
 * prompt is one more id here, and gets all of that by being listed — and one more beside it in the
 * host's prompts (`stores/prompts.ts`), which hold what each is waiting on.
 */
export const PROTECTED_SLOTS: ReadonlySet<string> = new Set([
  'core:consentPrompt',
  'core:consentSecret',
  'core:removeAccount',
  'core:screenSource',
  'core:installPrompt',
  'core:bundlePrompt',
  'core:destructivePrompt',
  'core:joinPrompt',
  'core:leavePrompt',
  'core:creditsGate',
]);

export const isProtectedSlot = (id: string): boolean => PROTECTED_SLOTS.has(id);

/** Say once that something tried, rather than failing silently or loudly per render. */
function refuseProtected(id: string, what: string): void {
  console.warn(`slotRegistry: ${id} is one of the host's safety prompts and cannot be ${what}.`);
}

/** Subscribe to contribution changes. Returns an unsubscribe. */
export const onSlotRegistryChanged = registry.subscribe;

export const slotRegistry = {
  /**
   * Add a contribution. Replaces any entry with the same id, so re-registration is idempotent —
   * except over a safety prompt, where only the very same node is accepted back (which is what
   * `registerCoreSlots` running twice does).
   */
  register(entry: SlotEntry): void {
    const existing = registry.get(entry.id);
    if (existing && isProtectedSlot(entry.id) && existing.node !== entry.node) {
      refuseProtected(entry.id, 'registered over');
      return;
    }
    registry.register(entry);
  },

  /**
   * Swap the node of an existing entry, keeping its anchor and order. How a seed white-labels host
   * chrome — the mechanism `initializeIntegrations` already used for `bootScreen`. Refused for a
   * safety prompt: see {@link PROTECTED_SLOTS}.
   */
  replace(id: string, node: SchemaNode): void {
    const existing = registry.get(id);
    if (!existing) return;
    if (isProtectedSlot(id)) {
      refuseProtected(id, 'replaced');
      return;
    }
    registry.register({ ...existing, node });
  },

  /** Remove a contribution — a module being disabled. Refused for a safety prompt. */
  remove(id: string): void {
    if (isProtectedSlot(id)) {
      refuseProtected(id, 'removed');
      return;
    }
    registry.remove(id);
  },

  get: registry.get,

  /**
   * Empty the registry, safety prompts included — what a test does between cases before calling
   * `registerCoreSlots` again. Nothing in the app calls it: the registry lives as long as the page.
   */
  clear: registry.clear,

  /**
   * Every contribution, in render order: by anchor, then by declared `order`, then by id — the
   * registry's own ordering, with the anchor's rank in front of it.
   */
  ordered(): SlotEntry[] {
    return registry
      .ordered()
      .filter((entry) => isCoreAnchor(entry.anchor))
      .sort(
        (a, b) =>
          ANCHOR_ORDER.indexOf(a.anchor as CoreSlotAnchor) - ANCHOR_ORDER.indexOf(b.anchor as CoreSlotAnchor) ||
          byOrderThenId(a, b),
      );
  },

  /**
   * Contributions to a module-declared anchor, in order — what a `$slot` marker resolves to.
   *
   * Kept out of {@link ordered}, which is the shell's own top level. Without that filter a
   * contribution to an unknown anchor would sort to index -1 and render at the top of the app,
   * loose, instead of inside the bar it was meant for.
   */
  nodesFor(anchor: string): SchemaNode[] {
    return registry
      .ordered()
      .filter((entry) => entry.anchor === anchor)
      .map((entry) => entry.node);
  },

  /**
   * Every entry, whatever its anchor.
   *
   * Distinct from {@link ordered}, which is the shell's top level and therefore core anchors only.
   * Anything that needs to see *all* contributions — clearing the registry, auditing it — wants this.
   */
  all: registry.all,

  /** Every anchor something has been contributed to, for reporting one nobody provides. */
  contributedAnchors(): string[] {
    return [...new Set(registry.all().map((entry) => entry.anchor))].filter(
      (a) => !isCoreAnchor(a) && a !== SPACE_ROUTE_ANCHOR && a !== SPACE_COVER_ANCHOR,
    );
  },

  /**
   * Just the nodes, ready to compose into the shell schema, with `$slot` markers filled in.
   *
   * Everything but the safety prompts, which render in a layer of their own — {@link promptNodes}.
   */
  nodes(options: { except?: ReadonlySet<string> } = {}): SchemaNode[] {
    return (
      slotRegistry
        .ordered()
        // `except`: chrome the app template places itself, as host parts, rather than the flat list.
        .filter((entry) => !isProtectedSlot(entry.id) && !options.except?.has(entry.id))
        .flatMap((entry) => {
          const resolved = resolveAnchors(entry.node);
          return Array.isArray(resolved) ? resolved : [resolved];
        })
    );
  },

  /**
   * A node with its `$slot` markers filled in — what any module's chrome needs before it is drawn,
   * wherever it is drawn: a panel at home in a lane is composed exactly as its frame on an edge is.
   */
  resolve(node: SchemaNode): SchemaNode | SchemaNode[] {
    return resolveAnchors(node);
  },

  /**
   * One piece of chrome, with its `$slot` markers filled in — what a host part draws where an app
   * template places it. Never a safety prompt: those are the host's own layer and nothing places them.
   */
  nodeOf(id: string): SchemaNode | undefined {
    const entry = registry.get(id);
    if (!entry || isProtectedSlot(id)) return undefined;
    const resolved = resolveAnchors(entry.node);
    return Array.isArray(resolved)
      ? { type: 'Column', props: { styles: { display: 'contents' } }, children: resolved }
      : resolved;
  },

  /** The safety prompts, in order — the host's own layer above everything {@link nodes} draws. */
  promptNodes(): SchemaNode[] {
    return slotRegistry
      .ordered()
      .filter((entry) => isProtectedSlot(entry.id))
      .map((entry) => entry.node);
  },
};

/** The create-space dialog, while somebody is making a space. A component, as it switches bags. */
const createSpaceMount: SchemaNode = {
  type: '$if',
  props: { condition: { $: 'weApp.chrome.createSpaceOpen' }, then: { type: 'CreateSpaceDialog' } },
};

/**
 * Host chrome, registered as ordinary entries so there is exactly one mechanism rather than a special
 * case beside a general one. The order values preserve the previous hardcoded sequence.
 *
 * **Called by `initializeIntegrations`, not by importing this file.** It used to run at module scope,
 * one line below the body, which is a side effect inside an import cycle: this file imports
 * `registerEditorDocks` and `editorDocks.ts` imports this one, so whichever is entered second is only
 * half-initialised when the call fires. Reached from here it worked every time, for as long as
 * nothing imported `editorDocks` first — and the moment something did, it threw `Cannot access
 * 'PANELS' before initialization` from a file neither of them mentions. See `editorDocks.test.ts`.
 *
 * Explicit is also honest about what was already true: `initializeIntegrations` replaces
 * `core:bootScreen` from the seed, which only works once these are registered, so the ordering was a
 * real requirement met by accident of import order rather than by anybody arranging it.
 *
 * Idempotent — both registries key on id — so a second call re-registers rather than duplicating,
 * which is what the tests rely on after clearing.
 */
export function registerCoreSlots(): void {
  slotRegistry.register({ id: 'core:bootScreen', anchor: 'overlay', node: bootScreen, order: 0 });
  // Above the boot screen in DOM order but below it in z-index, which is deliberate: a consent
  // request can arrive while the user is still unlocking, and it must not cover the password field
  // of the very session it needs in order to be answered.
  slotRegistry.register({ id: 'core:consentPrompt', anchor: 'overlay', node: consentPrompt, order: 1 });
  slotRegistry.register({ id: 'core:consentSecret', anchor: 'overlay', node: consentSecret, order: 2 });
  // Chrome rather than part of the settings page: it is a modal over whatever is behind it, and
  // the settings page is itself an overlay.
  slotRegistry.register({ id: 'core:removeAccount', anchor: 'overlay', node: removeAccountModal, order: 3 });
  // Chrome for the same reason, plus one of its own: it is opened from two places — the settings
  // page and the sidebar's spaces group — so it cannot belong to either. See `shellStore.createSpaceOpen`.
  // The app's own dialog where the app in use brings one, WE's otherwise — see `CreateSpaceDialog.tsx`.
  slotRegistry.register({ id: 'core:createSpace', anchor: 'overlay', node: createSpaceMount, order: 4 });
  // Its sibling, opened from the same two places and chrome for the same reason — see
  // `shellStore.joinSpaceOpen`. The two are mutually exclusive in practice (one menu, two items),
  // so the order between them decides nothing; it sits next to the one it belongs with.
  slotRegistry.register({ id: 'core:joinSpace', anchor: 'overlay', node: joinSpaceModalMount, order: 5 });
  // The model editor and AI hints, asked for by the settings and by templates alike (`shell.openRecordTypeEditor`).
  slotRegistry.register({ id: 'core:modelEditor', anchor: 'overlay', node: modelEditorMount, order: 5 });
  // Naming a fork or a new template. Opened from the template picker, which is in the app's rail, and
  // from the inspector while the app itself is edited — so it is drawn here, outside the app, where
  // editing the app cannot make it inert and an app without the rail cannot leave it out.
  slotRegistry.register({ id: 'core:templateNameDialog', anchor: 'overlay', node: templateNameDialog, order: 5 });
  // Its theme twin, for the same reasons — and so a space's own list of themes can offer a fork that
  // only this dialog, not the template asking, can turn into a theme.
  slotRegistry.register({ id: 'core:themeNameDialog', anchor: 'overlay', node: themeNameDialog, order: 5 });
  /*
    The theme studio: the theme editor full screen, which WE's own app opens in place of the side
    panel (`EditorSessionHost.themeStudio`). Its own component says whether it is up; the naming
    dialog and every safety prompt open in the top layer, in front of it.
  */
  slotRegistry.register({ id: 'core:themeStudio', anchor: 'overlay', node: { type: 'ThemeStudioMount' }, order: 5 });
  // Last of the overlays, and deliberately: it is the only one raised by the app rather than by
  // something the user just did, so anything they *did* ask for belongs in front of it. Its own gate
  // (`profileStore.needsName`) is false until the app is ready and the profile fetch has answered,
  // so it cannot appear over the boot screen either. See NamePrompt.schema.ts.
  /*
    The host asking which screen to share, on a machine whose OS will not ask for it.

    Above the two space dialogs and below the name prompt for the reason the ordering comment there
    gives: this is something the user just asked for and is waiting on — a `getDisplayMedia` is
    outstanding the whole time it is up — where the name prompt merely became answerable.
  */
  slotRegistry.register({ id: 'core:screenSource', anchor: 'overlay', node: screenSourcePrompt, order: 6 });
  slotRegistry.register({ id: 'core:namePrompt', anchor: 'overlay', node: namePrompt, order: 7 });
  /*
    What a template you are about to install will be able to do.

    Chrome, and it has to be: the marketplace page it is raised from is itself a template, and a
    dialog drawn by the thing it is vouching for is worth nothing. Ordered above the name prompt
    because the user pressed a button to get here and is waiting on an answer, where the name
    prompt merely became answerable. See InstallPrompt.schema.ts.
  */
  slotRegistry.register({ id: 'core:installPrompt', anchor: 'overlay', node: installPrompt, order: 8 });
  // Its counterpart one level up: an app installed from a file. A safety prompt, so protected, and
  // beside the template one because the two answer the same question for different things.
  slotRegistry.register({ id: 'core:bundlePrompt', anchor: 'overlay', node: bundlePrompt, order: 8 });
  /*
    The host's own confirmation in front of anything a space template deletes.

    Last, so it is in front of everything: it is the only overlay with an action *waiting* on it —
    a promise the tier boundary is holding open — and a dialog a person cannot see is a delete that
    never resolves. See DestructivePrompt.schema.ts.
  */
  slotRegistry.register({ id: 'core:destructivePrompt', anchor: 'overlay', node: destructivePrompt, order: 9 });
  /*
    The host's own question before a space a template asked to join: a safety prompt, so protected,
    and beside the destructive one because it too holds a template's call open until it is answered.
  */
  slotRegistry.register({ id: 'core:joinPrompt', anchor: 'overlay', node: joinPrompt, order: 9 });
  /*
    The host's own question before a navigation away from work a template's guard says would be
    lost: a safety prompt, so protected, and beside the other two because it too holds something —
    the router's navigation — until it is answered. See LeavePrompt.schema.ts.
  */
  slotRegistry.register({ id: 'core:leavePrompt', anchor: 'overlay', node: leavePrompt, order: 9 });
  // What safe mode is, and the way out of it. Not a safety prompt — it asks nothing — so a seed may
  // restyle it like any other chrome. See `safeMode.ts`.
  slotRegistry.register({ id: 'core:safeModeBanner', anchor: 'overlay', node: safeModeBanner, order: 10 });
  /*
    "Add credits to start": the one screen a person on a paid host sees with nothing to spend.

    Last of the overlays, so it is in front of every dialog, and a safety prompt, so the prompt layer
    holds the top layer for it. The name prompt does not open while its gate is up
    (`profileStore.needsName`). See CreditsGate.schema.ts.
  */
  slotRegistry.register({ id: 'core:creditsGate', anchor: 'overlay', node: creditsGate, order: 11 });
  /*
    The space's assistant over the whole of a new space: its name, its people, the call, and the
    question and the field to answer it in, over a moving field. Over the template's area rather than
    the window, so the app's own pages open over it as they do over any space. Drawn only while the
    space is new; afterwards the same body is a dock (see `shellDocks.ts`).
  */
  slotRegistry.register({
    id: 'core:assistantCentred',
    anchor: SPACE_COVER_ANCHOR,
    node: {
      type: 'AssistantCentred',
      children: [{ type: 'AssistantPanel', props: { centred: true }, children: [assistantHeader] }],
    },
    order: 0,
  });
  /*
    The assistant's spotlight on part of the screen. Over the space, its assistant and every panel, since what
    it lights up can be anywhere; below the top layer, where the safety prompts open.
  */
  slotRegistry.register({
    id: 'core:assistantSpotlight',
    anchor: 'overlay',
    node: { type: 'AssistantSpotlight' },
    order: 12,
  });
  slotRegistry.register({ id: 'core:sidebar', anchor: 'dock-left', node: sidebar, order: 0 });
  slotRegistry.register({ id: 'core:templateEditor', anchor: 'dock-right', node: templateEditor, order: 0 });
  // The editor's panels, as docks — see `editorDocks.ts` for why they are not part of the node above.
  registerEditorDocks();
  // The shell's own — a space's settings, which the chrome rail's gear opens. See `shellDocks.ts`.
  registerShellDocks();
  // The one place feature modules are opened from. Core rather than a module contribution, because
  // only the host can stop launchers colliding — see ChromeRail.schema.ts.
  slotRegistry.register({ id: 'core:chromeRail', anchor: 'dock-right', node: chromeRail, order: 10 });
  /*
    What stands at a space's address while the space cannot be drawn — one not joined, or a dataset
    that is not a WE space. In place of the space's routes rather than over them, so no space template
    mounts beneath it; not a safety prompt, so a seed or an app may redraw it, placing WE's parts for
    the steps. See `spaceGate` in `@we/template-shell`.
  */
  slotRegistry.register({ id: 'core:spaceGate', anchor: SPACE_ROUTE_ANCHOR, node: spaceGate, order: 0 });
}
