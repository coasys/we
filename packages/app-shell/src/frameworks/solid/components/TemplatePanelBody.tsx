/**
 * The contents of a panel an interface supplied, rendered with the interface's own grants.
 *
 * The frame around it is chrome — its grip, snap menu and reset name `chrome-only` members no
 * template may have — and its body is the template's. Two authors in one tree, so two bags: the
 * frame goes through the chrome bag with everything else in the slot registry, and this switches to
 * the template's for the node inside. See `shared/registries/templateBag.ts` for why that matters.
 *
 * It takes the panel's **id** rather than its node. A node passed as a prop would go through the
 * prop resolver on its way in, which is a walk over somebody else's tree looking for tokens to
 * resolve — and it would freeze the declaration at the moment the frame was registered, where a
 * template being edited re-declares on every keystroke. The id is stable; the declaration is looked
 * up when it renders.
 *
 * The node reads which panel it is, and the inputs it was opened with, as `panel` — `{ id, inputs }`,
 * the inputs empty for the declared panel itself and whatever `viewState.openPanel` was given for an
 * instance of it (`instance`). See `panelInstances.ts`.
 */
import { isAppPanel } from '@shared/panelScope';
import { resolveParts } from '@shared/registries/moduleParts';
import { templateBag, templateSurface } from '@shared/registries/templateBag';
import { onTemplatePanelsChanged, templatePanels } from '@shared/registries/templatePanels';
import { chromeComponentRegistry, componentRegistry } from '@solid/registries/componentRegistry';
import { templateScope } from '@solid/registries/templateScope';
import { EDIT_SURFACE_ATTR, expandViewSlots } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createMemo, createSignal, onCleanup, useContext } from 'solid-js';

import { StoreRegistryContext, useStore } from '../stores/useStore';

export function TemplatePanelBody(props: { panelId?: string; moduleId?: string; dock?: string; instance?: string }) {
  const layoutStore = useStore('layoutStore');
  // Only for view slots, which a panel drawn outside a space (a test's, the app's) has none of.
  const spaceStore = useContext(StoreRegistryContext)?.spaceStore;
  // The declaration is a plain array behind a change channel, so a signal is what makes reading it
  // reactive — the same shape `LayoutStore` uses to follow the same registry.
  const [version, setVersion] = createSignal(0);
  onCleanup(onTemplatePanelsChanged(() => setVersion((v) => v + 1)));

  /*
    By panel id for a panel the interface supplied outright, by module id for one where it supplied
    the *contents* of a module's panel. Two ways in because the two are addressed differently: the
    first has a frame of its own, the second is inside the module's.
  */
  const panel = createMemo(() => {
    version();
    /*
      By dock rather than by module, where the frame gave one.

      A module with two panels has two frames asking this, and matching on the module alone would
      hand both of them the first supplied entry — the transcript body inside the interpretation panel,
      silently. The frame knows which dock it is, so it says so, and the entry that names that dock
      is the only one that answers.
    */
    return templatePanels().find((entry) => {
      if (!props.moduleId) return entry.id === props.panelId;
      if (!entry.node || entry.module !== props.moduleId) return false;
      return props.dock ? entry.dock === props.dock : true;
    });
  });
  const node = createMemo(() => {
    const found = panel();
    if (!found?.node) return undefined;
    // `$part` is expanded here rather than by the renderer, the same way `$slot` is — see
    // `moduleParts.ts`. A panel is the first place an interface reaches for a module's pieces.
    // A panel may hold a view slot (an inspector), expanded before its parts — see `viewSlots.ts`.
    const expanded = resolveParts(expandViewSlots(found.node, spaceStore?.slotViewPool?.() ?? []));
    return Array.isArray(expanded) ? expanded[0] : expanded;
  });

  /*
    The registry this body's node is trusted with.

    The *app's* panels — the AI chats are the only ones today — are host vocabulary: `AgentChat` is
    not a component a template may name, so their bodies render against the chrome registry that
    holds it. Every other declaration renders against the template registry, where the name is
    absent rather than refused — a synced interface cannot mount a chat itself.

    Which is decided by identity (`isAppPanel`), not by id or scope — anything a template could
    say about its panel is something a template could also write.
  */
  const registryFor = () => (panel() && isAppPanel(panel()!) ? chromeComponentRegistry : componentRegistry);

  /*
    This body's own record, tracked alone: `panelInstances` is one signal over every open panel, so
    an indexing read inside `body` tracks the whole map — another panel opening, a space switch
    hiding a bound instance, or the global chat arriving republished every record and re-rendered
    every body, remounting each open chat onto its list mid-conversation. A memo per id fires only
    when *this* record is replaced; records are never edited in place, so identity is the check.
  */
  const instance = createMemo(() => (props.instance ? layoutStore.panelInstancesById()[props.instance] : undefined));

  /*
    A memo rather than a `Show` with a callback: `RenderSchema` is called as a function here — as it
    is everywhere else in this package — and what it returns is the renderer's own output rather
    than a JSX element, which `Show`'s children signature will not take.
  */
  const body = createMemo(() => {
    const declared = node();
    const bag = templateBag();
    if (!declared || !bag) return null;
    // Read here, so an instance opened again with new inputs draws them — the renderer takes its
    // context once. `surface` is lent the way the bag is: this body draws under `PanelHost`, out of
    // reach of the layout's `RouteSurface` — see `templateBag.ts`.
    const context = {
      panel: { id: props.instance ?? props.panelId ?? '', inputs: instance()?.inputs ?? {} },
      ...(templateSurface() ? { surface: templateSurface() } : {}),
    };
    /*
      The template root's scope: a panel the template declares is a child of its root, so it reads
      the root's local state and draws its shapes. The app's panels are the app's, not the
      template's, and take none.
    */
    const appPanel = isAppPanel(panel()!);
    const scope = appPanel ? undefined : templateScope();
    return RenderSchema({ node: declared, stores: bag, registry: registryFor(), context, scope });
  });

  /*
    Marked as the template's, so the visual editor can select what the template drew here as readily
    as what it drew in the content — the frame around it stays the app's. Box-less, so the panel lays
    out exactly as it did.
  */
  return (
    <div style={{ display: 'contents' }} data-we-boxless="" {...{ [EDIT_SURFACE_ATTR]: '' }}>
      {body()}
    </div>
  );
}

export default TemplatePanelBody;
