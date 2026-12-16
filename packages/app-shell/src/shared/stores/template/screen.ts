/**
 * The template on screen: the one door a schema goes through to become it, safe mode's say over
 * what that door lets through, switching by hand, the boot's restore, and the working copies of
 * templates edited where another draws them. Part of `TemplateStore` — see `../TemplateStore.ts`.
 *
 * After the library, which it finds every template in; before the app, which draws a working copy
 * of itself when one is open, and before the space's choice, which puts what it chose up here.
 */
import { canonicalSpaceId } from '@shared/stores/DatasetStore';
import { deepClone } from '@shared/utils';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { ensureNodeIds, hasViewsMarker, type RouteSchema, VIEWS_MARKER } from '@we/schema-shared';

import type { LiveTemplates } from '../../liveTemplate';
import { beginRender, leaveSafeMode, type SafeModeState } from '../../safeMode';
import { createTemplateDrafts } from '../../templateDrafts';
import type { RouteStore } from '../RouteStore';
import type { TemplateStore } from '../TemplateStore';
import type { TemplateContext } from './context';
import { emptyTemplate, SPACE_PREFIX, type TemplateLibrary } from './library';
import { createSpaceTemplateChoosing } from './spaceTemplateChoosing';

export interface TemplateScreenDeps extends TemplateContext {
  /**
   * How a template being drawn is held: the renderer adapter's live documents. The template on
   * screen is one, and so is each working copy of a section.
   */
  liveTemplates: LiveTemplates;
  routeStore: Pick<RouteStore, 'navigate' | 'segments'>;
  /**
   * Whether this page is in safe mode: decided once for the composition, before the first store that
   * draws anything is built, and handed to every one that asks — see `safeMode.ts`.
   */
  safe: SafeModeState;
  library: Pick<
    TemplateLibrary,
    'builtInTemplates' | 'shellTemplates' | 'allTemplates' | 'loading' | 'isBuiltInTemplateId'
  >;
}

export function createTemplateScreen(deps: TemplateScreenDeps) {
  const { reactivity, toasts, platform, routeStore, library } = deps;
  const { effect, untrack } = reactivity;
  const datasetStore = deps.datasetStore;
  const { builtInTemplates, shellTemplates, allTemplates } = library;

  /*
    Ensured here, not just on the paths that later replace it.

    `node.id` is what the renderer stamps as `data-we-node-id`, and it is the only handle the visual
    editor has — selection, the inspector, the role readout and every ancestry walk go through
    `findNodeById`. A tree that never passed through `ensureNodeIds` renders identically and cannot
    be clicked on at all, which does not read as a missing id, it reads as the visual editor being
    broken.

    Every other route into `currentTemplate` ensures. This one is a raw clone, so the boot template
    was the one tree in the app that could not be edited visually.
  */
  // Decided before anything is committed, and before the theme store's library read it too.
  const { safe } = deps;

  const initialTemplate = deepClone(
    builtInTemplates.find((t) => t.id === 'launcher') || builtInTemplates[0] || emptyTemplate,
  );
  ensureNodeIds(initialTemplate);

  /** The template on screen: a live document the renderer lends, edited in place. */
  const live = deps.liveTemplates(initialTemplate);
  const onScreen = (): TemplateSchema => live.read();
  /**
   * Settles the template on screen's render record. Replaced on every commit — declared before any
   * effect that may commit, since an effect may first run as soon as it is made.
   */
  let settleRendering: () => void = () => {};

  /** Working copies of templates edited where another draws them — see `templateDrafts.ts`. */
  const drafts = createTemplateDrafts({
    reactivity,
    liveTemplates: deps.liveTemplates,
    onInvalid: (message) => toasts.error(`Schema validation failed: ${message}`),
  });

  // A space arrived in with nothing put up for it yet — see `spaceTemplateChoosing.ts`.
  const choosing = createSpaceTemplateChoosing({
    reactivity,
    timers: platform.timers,
    currentId: () => datasetStore.currentDataset()?.id ?? null,
  });

  /**
   * The active template's id *as the switcher spells it* — `SPACE_PREFIX` and all.
   *
   * A switcher row is keyed by a prefixed id, because a space's copy of a template and your own can
   * share an id and are still two different rows. Deciding which row is the current one therefore
   * means re-applying that prefix, and a schema cannot: it has no string concatenation on a
   * conditional, so a picker doing this by hand would have to compare against the unprefixed id and
   * light up both rows. Derived here, next to the function that builds the ids.
   */
  const currentSwitcherId = (): string =>
    onScreen()._fromSpace ? SPACE_PREFIX + (onScreen().id || '') : onScreen().id || '';

  // Restore persisted template choice on boot (runs once, then stops)
  let initialRestoreDone = false;
  effect(() => {
    const prefs = datasetStore.agentSettings();
    if (library.loading() || initialRestoreDone) return;
    // Use defaultTemplateId for boot, fall back to currentTemplateId for backward compat
    const bootId = prefs?.defaultTemplateId || prefs?.currentTemplateId;
    // Always boot on the landing page overlay — skip restore for 'default' and 'landing-page'.
    // 'landing-page' is now an overlay (activeView), not a template to restore.
    // Only restore explicitly non-default templates (e.g. a custom template the user was editing).
    if (bootId && bootId !== 'default' && bootId !== 'landing-page' && bootId !== untrack(onScreen).id) {
      const persisted = allTemplates().find((t) => t.id === bootId) || shellTemplates.find((t) => t.id === bootId);
      if (persisted) {
        commitTemplate(persisted);
        initialRestoreDone = true;
      }
    }
    initialRestoreDone = true;
  });

  /**
   * The only way a schema becomes the live template.
   *
   * `node.id` is what the renderer stamps as `data-we-node-id`, and it is the whole handle the
   * visual editor has: selection, the inspector, the role readout and every ancestry walk go through
   * `findNodeById`. A tree that skipped `ensureNodeIds` renders identically and cannot be clicked at
   * all — which does not read as a missing id, it reads as the visual editor being broken.
   *
   * There were six setters and three of them forgot. `saveTemplateAs` was the one that mattered:
   * it is how both "Start fresh" and "Fork" arrive, and `starterTemplate` is hand-written with no
   * ids, so a brand-new template was inert to the first click anybody gave it.
   *
   * So there is one committer and `setCurrentTemplate` is not called anywhere else. Ensuring at the
   * point of commit rather than at each call site is what makes "did this path remember?" a question
   * with one answer instead of six.
   *
   * The same argument puts safe mode here: being the one door, this is the only place that has to
   * know a chosen template is not to be drawn. In safe mode a template that is not WE's own is
   * committed as the bundled one in its place, however it arrived — a boot restore, a space's
   * default, a link's `?template=`, a switch.
   */
  function commitTemplate(schema: TemplateSchema | SchemaNode) {
    const chosen = safe.on ? bundledInPlaceOf(schema as TemplateSchema) : (schema as TemplateSchema);
    // Recorded before it renders, so a render that hangs the page leaves the record behind; the one
    // it replaces is settled, since replacing it took a live page. See `beginRender`.
    settleRendering();
    settleRendering = isBundled(chosen) || safe.on ? () => {} : beginRender(platform, chosen.id || '');
    const clone = deepClone(chosen) as SchemaNode;
    ensureNodeIds(clone);
    live.replace(clone as TemplateSchema);
  }

  /**
   * One of WE's own templates — bundled with the app, so not something safe mode protects anybody
   * from. By identity with the bundled copy's id and not from a space: a space can carry a template
   * under a built-in's id, and that copy is the space's.
   */
  function isBundled(schema: TemplateSchema): boolean {
    if (schema._fromSpace) return false;
    return builtInTemplates.some((t) => t.id === schema.id) || shellTemplates.some((t) => t.id === schema.id);
  }

  /**
   * What safe mode draws in place of a template: the bundled copy under the same id when there is
   * one — so the switcher and the settings pages keep working — and otherwise WE's default.
   */
  function bundledInPlaceOf(schema: TemplateSchema): TemplateSchema {
    if (!schema._fromSpace) {
      const same = builtInTemplates.find((t) => t.id === schema.id) ?? shellTemplates.find((t) => t.id === schema.id);
      if (same) return same;
    }
    return builtInTemplates.find((t) => t.id === 'default') ?? builtInTemplates[0] ?? emptyTemplate;
  }

  // Actions
  function updateTemplate(newTemplate: TemplateSchema) {
    const clone = deepClone(newTemplate) as SchemaNode;
    // Against the template it replaces, so a node pasted with an id already in use is the one renewed.
    ensureNodeIds(clone, undefined, onScreen());
    const result = live.update(clone as TemplateSchema);
    if (!result.applied && result.errors?.length) {
      toasts.error(`Schema validation failed: ${result.errors[0].message}`);
    }
  }

  /** Replace the current template wholesale using reconcile (bypasses findMutations).
   *  Preferred for AI updates where large structural changes (new routes, etc.) need
   *  reliable reactivity. Caller is responsible for pre-validating the schema. */
  function replaceTemplate(newTemplate: TemplateSchema) {
    // A template put up is the answer to "which, for this space" — see `choosingSpaceTemplate`.
    choosing.done();
    commitTemplate(newTemplate);
  }

  /*
    Whether a template's own routes name this address segment as a page. A template can host the
    space's sections and have pages of its own beside them; the sections are expanded from the marker
    (`$views`) when the template is drawn, so a segment its written routes begin with is one of its
    own pages, never a section. Only where a route begins counts: `canvas/events` is a page of
    `canvas`, and says nothing about an `events` section. A route with no path of its own (a layout)
    passes its children's paths through.
  */
  function namesOwnPage(routes: RouteSchema[] | undefined, segment: string): boolean {
    return (routes ?? []).some((route) => {
      const path = (route.path ?? '').replace(/^\/+/, '');
      if (path === VIEWS_MARKER) return false;
      if (!path) return namesOwnPage(route.routes, segment);
      return path.split('/')[0] === segment;
    });
  }

  // Per-template last-view memory — remembers which view segment (e.g. 'globe', 'chat')
  // was active for each template. Intentionally stores only the view, not the space ID,
  // so that template switching and space selection remain independent.
  const lastViewByTemplate = new Map<string, string>();

  function switchTemplate(newTemplateId: string) {
    const isSpace = newTemplateId.startsWith(SPACE_PREFIX);
    const realId = isSpace ? newTemplateId.slice(SPACE_PREFIX.length) : newTemplateId;
    // No-op if already on this template from the same source
    if (onScreen().id === realId && !!onScreen()._fromSpace === isSpace) return;
    // If user manually switches before the boot restore fires, skip the restore
    initialRestoreDone = true;
    // Save current view segment before leaving (not the full path — space stays independent)
    const leaving = onScreen().id;
    /*
      Whether the address is on one of the space's sections, which every template hosting sections
      has. Only a template hosting them puts one there; a self-routing template's screens are its
      own (Workshop's `canvas`), and carried into another template they land on its "isn't part of
      this space" page. A link into such a page keeps it (see the section guard in
      `TemplateProvider`); a switch somebody made themselves does not.
    */
    const page = routeStore.segments()[2];
    const onSection = hasViewsMarker(onScreen().routes ?? []) && !(page && namesOwnPage(onScreen().routes, page));
    if (leaving) {
      const segs = routeStore.segments();
      const view = segs[0] === 'space' && segs[2] ? segs[2] : null;
      if (view) lastViewByTemplate.set(leaving, view);
    }
    const newTemplate = isSpace
      ? allTemplates().find((t) => t.id === realId && t._fromSpace)
      : allTemplates().find((t) => t.id === realId && !t._fromSpace) || shellTemplates.find((t) => t.id === realId);
    if (newTemplate) {
      commitTemplate(newTemplate);
      /*
        Every template lives under the space prefix now, so there is one shape here rather than two.

        What still differs is what comes *after* it. A template hosting the space's sections lands
        on one, and carrying the current section across is what `lastViewByTemplate` is for. A
        self-routing template's screens are its own, so it lands on the space itself and its own
        index decides — Workshop's is a `redirect`, precisely so nothing out here has to know its
        first screen is the board.
      */
      const p = datasetStore.currentDataset();
      if (!p) {
        routeStore.navigate('/');
        void datasetStore.updateAgentSettings({ currentTemplateId: realId });
        return;
      }
      const base = `/space/${canonicalSpaceId(p)}`;
      if (!hasViewsMarker(newTemplate.routes)) {
        routeStore.navigate(base);
      } else {
        const segs = routeStore.segments();
        const currentView = segs[0] === 'space' && segs[2] ? segs[2] : 'globe';
        const carried = lastViewByTemplate.get(realId) ?? (onSection || !segs[2] ? currentView : null);
        // With nothing to carry, the space itself: the section guard puts it on its first section.
        routeStore.navigate(carried ? `${base}/${carried}` : base);
      }
      void datasetStore.updateAgentSettings({ currentTemplateId: realId });
    } else {
      console.error(`TemplateStore: switchTemplate - Invalid templateId "${newTemplateId}"`);
    }
  }

  const members = {
    currentSwitcherId,
    updateTemplate,
    replaceTemplate,
    switchTemplate,
    openDraft: drafts.openDraft,
    updateDraft: drafts.updateDraft,
    closeDraft: drafts.closeDraft,
    draftOf: drafts.draftOf,
    choosingSpaceTemplate: () => choosing.choosing(),
    safeMode: () => safe,
    leaveSafeMode: () => leaveSafeMode(platform),
  } satisfies Partial<TemplateStore>;

  return {
    members,
    safe,
    onScreen,
    draftOf: drafts.draftOf,
    choosing,
    commitTemplate,
    updateTemplate,
    replaceTemplate,
  };
}

export type TemplateScreen = ReturnType<typeof createTemplateScreen>;
