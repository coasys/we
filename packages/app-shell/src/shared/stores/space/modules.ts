/**
 * What a space runs and shows: the modules on in it, for the community and for this agent, their
 * settings at every level, the rail of their launchers, and the space's sections — which exist, which
 * the community has, and which this agent sees. Also this agent's own choices about each space
 * (what they muted, what they hid, which template and theme they override it with), which live in
 * one record per space in the root dataset. Part of `SpaceStore` — see `../SpaceStore.ts`.
 */
import { FOLLOW_SPACE, SpacePreference } from '@we/entities';
import type { ResolvedView, SlotView, TemplateSchema } from '@we/schema-shared';
import {
  collectViewSlots,
  drawsOf,
  hasViewsMarker,
  slotCandidates,
  slotOfViewId,
  slotOwnViews,
} from '@we/schema-shared';

import { followLive } from '../../followLive';
import type { HostSteps } from '../../invokeOperation';
import {
  clearSetting,
  deploymentSettings,
  type LevelValues,
  resolveGroup,
  settingRows,
  settingsOf,
  type SettingValue,
  writeSetting,
} from '../../moduleSettings';
import { withDerivedIds } from '../../registries/derivedIds';
import { isCommunityDecided, moduleRegistry, moduleStores, moduleSurface } from '../../registries/moduleRegistry';
import { defaultViewOrder, viewRegistry } from '../../registries/viewRegistry';
import { getSeed } from '../../seedRegistry';
import { overrideTemplateId } from '../../spaceAppearance';
import { stableList } from '../../stableList';
import {
  idListOf,
  preserveUnknownViews,
  resolveEnabledViews,
  resolveRoutableViews,
  resolveSpaceViews,
  type ViewSetting,
  viewSettings,
} from '../../viewResolution';
import type { LayoutStore } from '../LayoutStore';
import type { SpaceStore } from '../SpaceStore';
import type { TemplateStore } from '../TemplateStore';
import type { SpaceContext } from './context';
import { moduleSettingsFrom, registeredModules, resolveEnabledModules } from './enabledModules';
import type { SpaceOnScreen } from './onScreen';
import type { SpaceList } from './spaces';
import type { LauncherRow, ViewSlotOption, ViewSlotRow } from './types';
import type { SpaceWrites } from './writes';

const sameLauncher = (a: LauncherRow, b: LauncherRow) =>
  a.id === b.id &&
  a.icon === b.icon &&
  a.label === b.label &&
  a.active === b.active &&
  a.busy === b.busy &&
  a.concealed === b.concealed &&
  a.starts === b.starts;

export interface SpaceModulesDeps extends SpaceContext {
  templateStore: Pick<
    TemplateStore,
    'allTemplates' | 'draftOf' | 'defaultTemplateId' | 'currentTemplate' | 'appTemplate'
  >;
  layoutStore: Pick<LayoutStore, 'dockGeometry' | 'revealDock' | 'toggleModulePanel'>;
  spaces: Pick<SpaceList, 'heldSpace' | 'spaceRecord' | 'spaceForUuid'>;
  onScreen: Pick<SpaceOnScreen, 'currentSpace'>;
  writes: Pick<SpaceWrites, 'reportSpaceSave'>;
}

export function createSpaceModules(deps: SpaceModulesDeps) {
  const {
    reactivity,
    toasts,
    datasetStore,
    templateStore,
    layoutStore,
    spaces,
    onScreen,
    writes,
    runCore,
    targetDataset,
    heldDataset,
  } = deps;
  const { memo, effect, untrack } = reactivity;
  const { heldSpace, spaceForUuid } = spaces;
  const { currentSpace } = onScreen;
  const { reportSpaceSave } = writes;

  /**
   * The middle layer: which modules this agent wants available to them at all, anywhere.
   *
   * Read from the root dataset, so it is personal — turning one off here changes nothing another
   * member sees. Unset means "not decided" and falls back to everything registered, so an agent who
   * never opens the setting keeps what they had.
   *
   * Everything registered, and **not** the seed's default the community layer falls back to. It was
   * the seed's, which made `enabled: false` mean "off for every agent too" — so a module shipped for
   * communities to opt into could not be switched on by one until each of its members had separately
   * installed it. `enabled: false` is a statement about spaces; this layer is about people.
   */
  const installedModules = memo<string[]>(() =>
    resolveEnabledModules(datasetStore.agentSettings()?.installedModules, registeredModules),
  );

  /** This agent's personal choices per space, from the root dataset. See `SpacePreference`. */
  const [spacePreferences, setSpacePreferences] = reactivity.signal<SpacePreference[]>([]);

  const preferenceFor = (spaceUuid: string | undefined): SpacePreference | undefined =>
    spaceUuid ? spacePreferences().find((p) => p.spaceUuid === spaceUuid) : undefined;

  const mutedModulesFor = (spaceUuid: string | undefined): string[] => idListOf(preferenceFor(spaceUuid)?.mutedModules);

  /**
   * Sections this agent has hidden in one space — the private half of the section list.
   *
   * Exclusions, like `mutedModulesFor`: a section the community adds later shows up, because silence
   * about a view is "no opinion" rather than "no".
   */
  const hiddenViewsFor = (spaceUuid: string | undefined): string[] => idListOf(preferenceFor(spaceUuid)?.hiddenViews);

  /**
   * This agent's template/theme override for a space, normalised to one of the three values a
   * picker offers.
   *
   * Anything falsy becomes {@link FOLLOW_SPACE} here rather than at each call site: a record written
   * before these fields existed has no value, and the picker still needs a matching option to select
   * — bound to `''`, it would show blank and could never be set back.
   */
  const templateOverrideFor = (spaceUuid: string | undefined): string =>
    preferenceFor(spaceUuid)?.templateId || FOLLOW_SPACE;
  const themeOverrideFor = (spaceUuid: string | undefined): string => preferenceFor(spaceUuid)?.themeId || FOLLOW_SPACE;

  /**
   * Every view this agent could put in a space: the ones compiled in, plus the ones installed.
   *
   * A view installed at runtime is an ordinary `Template` record whose `meta.role` is `'view'` —
   * the same record a shell is stored as, which is what lets one marketplace, one install flow and
   * one publish path serve both. The registry is consulted first so a built-in id keeps meaning the
   * built-in view even if somebody installs a template sharing its id.
   */
  const availableViews = memo<Map<string, TemplateSchema>>(() => {
    const out = new Map<string, TemplateSchema>(Object.entries(viewRegistry));
    /*
      Views a module contributes, beside the built-ins and ahead of anything installed.

      An experience pack — a board view with its task block, an events view with its RSVP — ships as a
      module, and its view is what the space enables exactly as it enables a built-in. The built-in
      wins a collision on id for the reason it wins one below: a module must not be able to replace
      "About" by naming a view `about`.
    */
    for (const [id, view] of Object.entries(moduleRegistry.views())) {
      if (out.has(id)) {
        console.warn(`module view "${id}" shares its id with a built-in section and will not be used`);
        continue;
      }
      out.set(id, withDerivedIds(view, id));
    }
    for (const template of templateStore.allTemplates()) {
      if (template.meta?.role !== 'view' || !template.id) continue;
      /*
        A stored view sharing a built-in's id is refused *audibly*.

        The registry wins, and that is right — a stranger's template must not be able to replace
        "About" by naming itself `about`. What was wrong is that it won in silence: the view was
        installed, appeared in nobody's list, rendered nowhere, and the only symptom was a section
        that did not exist. Every shell in the world says something when a name is taken.

        Warned rather than surfaced as a toast, because this is not an act anybody is watching: the
        collision is discovered while resolving a space's views, which happens on entry and on every
        template load, so a toast would fire repeatedly and at no useful moment. The install flow is
        where a person could act on it.
      */
      if (out.has(template.id)) {
        if (Object.prototype.hasOwnProperty.call(viewRegistry, template.id)) {
          console.warn(
            `view "${template.id}" shares its id with a built-in section and will not be used. Rename it to install it.`,
          );
        }
        continue;
      }
      // A section being edited where it is drawn is drawn from its working copy, so the edit is seen
      // in its shell as it is made. See `openDraft`.
      out.set(template.id, templateStore.draftOf(template) ?? template);
    }
    return out;
  });

  /**
   * Every available view with both layers' answers, for one space — what a settings list renders.
   *
   * Both answers travel together for the reason `moduleSettingsFrom` explains: "the community
   * turned this off" and "you hid this for yourself" are different situations with different
   * remedies, and one boolean cannot tell them apart.
   */
  const viewSettingsFor = (
    spaceUuid: string | undefined,
    enabled: unknown,
    modulesOn: readonly string[],
  ): ViewSetting[] => {
    const off = viewsOffFor(modulesOn);
    return viewSettings({
      enabled,
      hidden: hiddenViewsFor(spaceUuid),
      available: new Map([...availableViews()].filter(([id]) => !off.has(id))),
      fallbackOrder: defaultViewOrder(),
      isBuiltIn: (id) => id in viewRegistry,
    });
  };

  /**
   * The sections a space cannot have, because the module that contributes them is off there.
   *
   * The community layer only — `enabledModules`, not `activeModules` — for the reason the sections
   * themselves are not intersected with an install: a section is part of what the space *is*, and one
   * member not having a module installed must not give them a different set of sections from
   * everybody else. A community turning a module off is a decision about the space, and takes its
   * sections with it.
   */
  const viewsOffFor = (modulesOn: readonly string[]): Set<string> => {
    const on = new Set(modulesOn);
    return new Set(
      Object.entries(moduleRegistry.viewOwners())
        .filter(([, owner]) => !on.has(owner))
        .map(([viewId]) => viewId),
    );
  };

  /**
   * Turn a stored override into the id that actually applies.
   *
   * `''` defers to the community's choice; {@link AGENT_DEFAULT} defers to this agent's global one,
   * read live so it tracks a later change rather than freezing today's answer.
   */
  const resolveTemplateFor = (uuid: string): string =>
    overrideTemplateId(
      templateOverrideFor(uuid),
      spaceForUuid(uuid)?.defaultTemplateId,
      templateStore.defaultTemplateId(),
    );

  /**
   * Does the interface this agent would see in that space have sections at all?
   *
   * Not every shell does. The showcase templates have route tables of their own and no `$views`
   * marker anywhere in them — a Discord-shaped space has channels, not sections, and that is a
   * legitimate design rather than an omission.
   *
   * Carried on the row so the settings page can say so instead of showing a Sections card whose
   * switches would write a setting nothing reads. A control that does nothing is worse than an
   * absent one: it teaches the reader something false about the space.
   */
  const usesViewsFor = (uuid: string): boolean => {
    const schema = templateStore.allTemplates().find((t) => t.id === resolveTemplateFor(uuid));
    return hasViewsMarker(schema?.routes);
  };

  /** `installedModules` as a set — the shape both the list and the intersection want. */
  const installedSet = memo(() => new Set(installedModules()));

  /**
   * Which modules this space has on.
   *
   * An unset field means "not decided", never "none" — see `Space.enabledModules`. Falling back to
   * the registered set is what stops this shipping as a silent regression that strips every existing
   * space of its chrome.
   */
  const enabledModules = memo<string[]>(() => resolveEnabledModules(currentSpace()?.enabledModules));

  /*
    ── Module settings ──────────────────────────────────────────────────────────────────────────

    The four levels a capability's settings resolve through, read from the four places they live.
    `moduleSettings.ts` owns the resolution and the reasoning; this owns only the reading.

    A capability could be switched on and off four ways here and could not carry a single *value*,
    which is why `autoInterpret` and `extractionTargets` are columns on the core `Space` entity.
    Those two stay where they are — they are interpretation's configuration, and where that lands is a
    question about wires rather than about settings — but nothing new joins them.
  */
  const settingLevels = memo<LevelValues>(() => {
    const uuid = datasetStore.currentDataset()?.id;
    return {
      // The seed's, with the app in use laid over it: see `deploymentSettings`.
      deployment: deploymentSettings(getSeed().settings, templateStore.appTemplate().meta?.settings),
      agent: settingsOf(datasetStore.agentSettings()?.moduleSettings, 'AgentSettings.moduleSettings'),
      space: settingsOf(currentSpace()?.moduleSettings, 'Space.moduleSettings'),
      'agent-in-space': settingsOf(preferenceFor(uuid)?.moduleSettings, 'SpacePreference.moduleSettings'),
    };
  });

  /** Every module that declares settings, as the screens and the resolver both want them. */
  const settingGroups = memo(() => moduleRegistry.settingGroups());

  /*
    Hand each module its own answers.

    Read at call time inside the module's store, so a module built once at boot follows the space it
    is in — which is the whole point of a per-space level. Lent from here because this is the store
    that can see all four levels; `moduleRegistry` sits below it and knows about none of them. The
    composition registers it there (`wireHost`).
  */
  const moduleSettings = (group: string): Record<string, SettingValue> =>
    resolveGroup(
      settingGroups().find((entry) => entry.id === group) ?? { id: group, label: group, settings: [] },
      settingLevels(),
    );

  /*
    The groups that apply here: a community-decided module this space has off asks nothing of it.
    A poll setting on the settings page of a space with no polls is a control for nothing.
  */
  const groupsHere = memo(() => {
    const on = new Set(enabledModules());
    return settingGroups().filter((group) => {
      const definition = moduleRegistry.get(group.id)?.definition;
      return !definition || !isCommunityDecided(definition) || on.has(group.id);
    });
  });
  /*
    Plain lists, rebuilt on every write. A settings screen keeps its rows through the renderer, which
    keeps them by each row's `id` (`group.key`), so pressing one switch redraws nothing else.
  */
  const spaceModuleSettings = memo(() => settingRows(groupsHere(), 'space', settingLevels()));
  const myModuleSettings = memo(() => settingRows(groupsHere(), 'agent-in-space', settingLevels()));
  const agentModuleSettings = memo(() => settingRows(settingGroups(), 'agent', settingLevels()));

  /** The same, for this agent in this one space. Private — written to the root dataset. */
  async function setMyModuleSetting(
    group: string,
    key: string,
    value?: SettingValue,
    spaceUuid?: string,
  ): Promise<void> {
    const uuid = spaceUuid ?? datasetStore.currentDataset()?.id;
    if (!uuid || !group || !key) return;
    await writeSpacePreference('setMyModuleSetting', uuid, { group, key, value });
  }

  /** The same, for this agent everywhere. Also private, and also the root dataset. */
  async function setAgentModuleSetting(group: string, key: string, value?: SettingValue): Promise<void> {
    const stored = datasetStore.agentSettings()?.moduleSettings;
    const next = value === undefined ? clearSetting(stored, group, key) : writeSetting(stored, group, key, value);
    await datasetStore.updateAgentSettings({ moduleSettings: next });
  }

  /**
   * What actually renders here, for this agent: the three layers intersected, minus personal mutes.
   *
   * Registered ∩ installed ∩ enabled, less muted. The layers answer different questions and none
   * substitutes for another — the deployment says what exists, I say what I want anywhere, the
   * community says what it runs, and I say what I want *here*. A module has to survive all four.
   *
   * This is what the chrome gate and the launcher rail read. `enabledModules` stays the community's
   * decision alone, because that is what the space settings edit and what other members share.
   *
   * A module declaring `scope: 'agent'` skips the community layer entirely — see below.
   */
  const activeModules = memo<string[]>(() => {
    const installed = installedSet();
    const muted = new Set(mutedModulesFor(datasetStore.currentDataset()?.id));
    const bySpace = enabledModules().filter((id) => installed.has(id) && !muted.has(id));
    /*
      Agent-scoped modules are active wherever this agent is, including outside a space entirely.
      There is no community whose decision could apply to a panel that gathers things from *across*
      spaces, and intersecting it with `enabledModules` would make it — and whatever it is holding —
      disappear the moment somebody walked out of a space that happened to have it on.

      Still gated on `installed`: Settings → Modules is the person's own switch, and this widens who
      decides rather than removing the decision.
    */
    const byAgent = moduleRegistry
      .all()
      .filter(({ definition }) => definition.manifest.scope === 'agent' && installed.has(definition.manifest.id))
      .map(({ definition }) => definition.manifest.id);
    return [...new Set([...bySpace, ...byAgent])];
  });

  /**
   * The space's sections, resolved: which view renders, at which segment, in which order.
   *
   * Community layer minus personal layer — `Space.enabledViews` says what the space *has*, and this
   * agent's `hiddenViews` says which of those they bother to see. Deliberately **not** intersected
   * with an "installed by me" layer the way `activeModules` is: a module is a capability an agent
   * chooses to run, while a section is part of what the space *is*, and letting a missing personal
   * install silently remove a tab would mean two members reading the same URL and one of them
   * getting a 404.
   *
   * The segment comes from the view's own `meta.segment`, falling back to its id. It is resolved
   * here rather than read at the render site so the routes and the nav strip cannot disagree about
   * where a section lives — which is the drift this whole mechanism exists to end.
   */
  /**
   * Every view that could render here, each at the segment it will always be at.
   *
   * What the route table is built from — see `resolveRoutableViews` for why that is deliberately *not*
   * the enabled list. It changes when a view is installed or uninstalled and at no other time, so
   * flicking a section on or off no longer rebuilds the Router and everything mounted under it.
   */
  /*
    The space's own sections claim their segments first, so every member has a section at the same
    address. That makes the table depend on what is switched on; held stable, row by row, so a switch
    that moves no segment hands back the table already in use and the Router stays where it was.
  */
  const routableViews = stableList<ResolvedView>(
    reactivity,
    () => resolveRoutableViews(availableViews(), defaultViewOrder(), idListOf(currentSpace()?.enabledViews)),
    (view) => view.id,
    (a, b) => a.segment === b.segment && a.schema === b.schema,
  );

  /**
   * The routable views this space may show — less any whose module the community has off.
   *
   * Filtered here rather than in `routableViews`, which the Router is built from and must stay put
   * when a switch flips. What changes is which sections the nav lists and which route bodies render.
   */
  const routableHere = memo<ResolvedView[]>(() => {
    const off = viewsOffFor(enabledModules());
    return routableViews().filter((view) => !off.has(view.id));
  });

  const spaceViews = memo<ResolvedView[]>(() =>
    resolveSpaceViews({
      routable: routableHere(),
      enabled: currentSpace()?.enabledViews,
      hidden: hiddenViewsFor(datasetStore.currentDataset()?.id),
      fallbackOrder: defaultViewOrder(),
    }),
  );

  /**
   * The ids of the sections **the community** has in this space — what a route body is gated on.
   *
   * Deliberately *not* the nav list. The two differ by this agent's hidden set, and those mean
   * different things: the community removing a section takes it out of the space, while hiding one
   * for yourself takes it out of your nav. Gating on the nav list would turn a personal tidy-up into
   * a block — follow a link to something you had merely hidden and be told it is "not in this
   * space", which is both a refusal you did not ask for and a lie about why.
   *
   * A bare id list rather than resolved views, because `$in` is what reads it and a schema cannot
   * pluck a field out of each entry to compare against.
   */
  const enabledViewIds = memo<string[]>(() =>
    resolveSpaceViews({
      routable: routableHere(),
      enabled: currentSpace()?.enabledViews,
      hidden: [],
      fallbackOrder: defaultViewOrder(),
    }).map((view) => view.id),
  );

  /**
   * The same list, as the nav strip reads it.
   *
   * A projection rather than a second source, which is the point: anything rendering a section list
   * reads this, so there is one answer to what a space contains.
   *
   * `path` is relative (`./cards`) because a section is always addressed from inside its space.
   */
  const viewNav = memo(() =>
    spaceViews().map((view) => ({
      id: view.id,
      segment: view.segment,
      label: view.schema.meta?.name ?? view.id,
      icon: view.schema.meta?.icon || 'square',
      path: `./${view.segment}`,
    })),
  );

  /**
   * Every view a view slot could show here, as the expansion takes them — see `viewSlots.ts`.
   *
   * The available views, less those whose module the community has off: a slot offering a view whose
   * module is not running would draw nothing. Only views that say what they draw can fit a slot, so
   * the rest are left out here rather than filtered on every expansion. And each slot's own page,
   * when the template writes it as a node (`slotOwnViews`): a view built into the template, so that
   * it can be named, drawn and copied like any other.
   */
  const slotViewPool = memo<SlotView[]>(() => {
    const off = viewsOffFor(enabledModules());
    const pool = [...availableViews()]
      .filter(([id, schema]) => !off.has(id) && drawsOf(schema).length > 0)
      .map(([id, schema]) => ({ id, schema }));
    return [...pool, ...slotOwnViews(templateStore.currentTemplate)];
  });

  /**
   * The view slots of the space template on screen, each with the views that fit it and the
   * community's choice — what a switcher and the space's settings list.
   *
   * A slot that takes any record (the record page, an inspector) lists only views for any record: a
   * view for one kind answers there through the address or the community's per-type choice, when
   * that kind is shown, but is not listed as the slot's.
   */
  const viewSlots = memo<ViewSlotRow[]>(() => {
    const chosen = (currentSpace()?.slotViews ?? {}) as Record<string, unknown>;
    return collectViewSlots(templateStore.currentTemplate).map((slot) => {
      const optionOf = (view: SlotView): ViewSlotOption => {
        const stored = templateStore.allTemplates().find((t) => t.id === view.id);
        const draws = drawsOf(view.schema).find((entry) => entry.subject === slot.accepts.subject);
        return {
          id: view.id,
          name: view.schema.meta?.name ?? view.id,
          icon: view.schema.meta?.icon || 'square',
          ...(draws?.entity ? { entity: draws.entity } : {}),
          ...(draws?.kind ? { kind: draws.kind } : {}),
          /*
            Whether it can be edited where it is drawn: a stored copy, not a built-in, a module's or
            one an installed app brought. One of the space's own also needs whoever runs the space,
            which a template asks of the space's settings beside this.
          */
          editable: !!stored && !(view.id in viewRegistry) && !(view.id in moduleRegistry.views()) && !stored.source,
          fromSpace: !!stored?._fromSpace,
        };
      };
      // Not the slot's own page: that is what is shown with no choice, so it is no choice to list.
      const candidates = slotCandidates(slot.accepts, slotViewPool(), 'subject', slot.id).filter(
        ({ view }) => !slotOfViewId(view.id),
      );
      return {
        ...slot,
        /*
          Only views that fit whatever the slot shows. One that fits only some of it — a view for a
          channel, in a slot for any record — answers there when a channel is shown, but listed it read
          as a view for the slot itself, and every view for any record was listed under the inspector.
        */
        options: candidates.filter(({ when }) => when === '').map(({ view }) => optionOf(view)),
        /*
          Those views, in a slot for any record, are the record pages: one for each type of record
          (a goal's, a work item's). They are not choices for the slot, but the sidebar lists each
          under its shape, so it reads them here.
        */
        ...(slot.accepts.subject === 'record' && !slot.accepts.entity
          ? { recordOptions: candidates.filter(({ when }) => when !== '').map(({ view }) => optionOf(view)) }
          : {}),
        chosen: typeof chosen[slot.id] === 'string' ? (chosen[slot.id] as string) : '',
      };
    });
  });

  /**
   * The agent layer as a settings list — every registered module and whether this agent wants it.
   *
   * Space-independent by design: this is the page you reach without being in a space, and the
   * decision it edits applies everywhere. Its per-space counterpart travels on each spaces-list row.
   */
  const moduleInstallSettings = memo(() => {
    const installed = installedSet();
    return moduleRegistry.all().map(({ definition }) => {
      const surface = moduleSurface(definition);
      const { manifest } = definition;
      return {
        id: manifest.id,
        name: manifest.name,
        description: manifest.description ?? '',
        icon: manifest.icon ?? 'puzzle-piece',
        installed: installed.has(manifest.id),
        surface,
        /**
         * What a person is agreeing to — derived from the manifest and what the module contributes,
         * never authored, so it cannot go stale.
         */
        capabilities: moduleRegistry.capabilitiesOf(manifest.id),
        /**
         * A capability module is listed but not switchable.
         *
         * Uninstalling one would take a component out from under whatever template uses it — the
         * globe route would simply stop rendering, with nothing to explain why. What would make it
         * safe is templates declaring which modules they need, so the choice could be refused or
         * warned about. Until that exists, showing the module without a switch is the honest
         * position: it is part of what you have, and not yet something to decide about.
         */
        switchable: surface !== 'capability',
      };
    });
  });

  /** Read a boolean off a module's own store, unwrapping the accessor a module store exposes. */
  const read = (moduleId: string, key: string | undefined, fallback: boolean): boolean => {
    if (!key) return fallback;
    const value = (moduleStores[moduleId] as Record<string, unknown> | undefined)?.[key];
    return typeof value === 'function' ? Boolean((value as () => unknown)()) : Boolean(value);
  };

  /*
    Personal per-space choices live in the root dataset, so they are followed with it rather than with
    any space — and stay readable for every space at once, which the settings list needs. One live read
    of them all, the same question any other reader of them asks, so it is one subscription however
    many ask. This agent's own choice is drawn from the moment it is made, by the prediction of the
    operation that makes it (`writeSpacePreference`); one made on another device arrives with the read.
  */
  effect(() => {
    const root = datasetStore.rootDataset();
    setSpacePreferences([]);
    if (!root) return;
    followLive(reactivity, SpacePreference.query(root.handle, {}), {
      store: 'SpaceStore',
      what: 'this agent’s space preferences',
      apply: (rows: SpacePreference[]) => setSpacePreferences(rows),
      stored: { read: () => SpacePreference.findAll(root.handle) },
    });
  });

  /**
   * Modules the template currently on screen needs in order to render.
   *
   * Derived from the components the schema actually mounts, so it is right without any template
   * author declaring anything — see `moduleRegistry.requiredBy`.
   */
  /**
   * Modules the interface on screen mounts components from — the shell *and* its sections.
   *
   * The sections have to be walked separately now that they are not part of the shell's own schema.
   * Missing them, the guard in `setModuleInstalled` would stop refusing. Uninstalling the globe
   * module while a space has the globe section enabled would then succeed, and that section would
   * render nothing with nothing to say why, which is exactly the failure the guard exists for.
   */
  const requiredModules = memo<string[]>(() => {
    const required = new Set(moduleRegistry.requiredBy(templateStore.currentTemplate));
    for (const view of spaceViews()) {
      for (const id of moduleRegistry.requiredBy(view.schema)) required.add(id);
    }
    return [...required];
  });

  /** Turn a module on or off for this agent everywhere. See `AgentSettings.installedModules`. */
  async function setModuleInstalled(moduleId: string, installed: boolean): Promise<void> {
    // Refused rather than warned: uninstalling a module the visible template mounts takes the
    // component out from under it, and the route stops rendering with nothing to explain why. This
    // guard is what makes a capability module safe to offer a switch for at all.
    if (!installed && requiredModules().includes(moduleId)) {
      const name = moduleRegistry.get(moduleId)?.definition.manifest.name ?? moduleId;
      const template = templateStore.currentTemplate.meta?.name ?? 'current';
      toasts.error(`${name} can't be turned off — the ${template} template uses it`);
      return;
    }
    const next = new Set(installedModules());
    if (installed) next.add(moduleId);
    else next.delete(moduleId);
    // Writes the resolved list, so the first toggle pins whatever was on by fallback — the same
    // reason `core.setModuleEnabled` does, and the same consequence: a module added to the seed later
    // will not silently appear for an agent who has already decided.
    await datasetStore.updateAgentSettings({ installedModules: [...next] });
  }

  /**
   * Write one agent-private choice about one space — the operation finds this agent's preference for
   * it or makes the first. Nothing is held by hand: the operation's prediction draws the choice in the
   * live read of the preferences from the moment it is invoked, until the write lands there.
   *
   * Always the root dataset, never the space — these are mine, and putting them in the shared
   * dataset would tell every other member which modules I muted and which theme I use.
   */
  async function writeSpacePreference(
    operation: string,
    uuid: string,
    args: Record<string, unknown>,
  ): Promise<boolean> {
    const root = datasetStore.rootDataset();
    if (!root) return false;
    try {
      await runCore(operation, { space: uuid, ...args }, root.handle);
      return true;
    } catch (error) {
      console.error('SpaceStore: could not persist space preference', error);
      return false;
    }
  }

  /**
   * Show or hide a module for this agent in one space.
   *
   * Phrased as *visible* rather than *muted* so it takes what a switch emits directly —
   * `{ $: 'event.detail' }` bare — and a template never has to invert a boolean to say what it
   * means. Storage stays a list of exclusions; the inversion happens here, where it can be seen.
   */
  async function setModuleVisible(moduleId: string, visible: boolean, spaceUuid?: string): Promise<void> {
    const uuid = spaceUuid ?? datasetStore.currentDataset()?.id;
    if (!uuid || !moduleId) return;
    await writeSpacePreference('setModuleVisible', uuid, { module: moduleId, visible });
  }

  /*
    Which modules' chrome is live here, for the shell.

    The same predicate `gateOnSpace` wraps every module slot in — enabled here, *or* the module says
    it is holding on regardless (`holds`, which is how a call keeps its bar in a space that
    never enabled calls). Only this store can answer it, and `LayoutStore` is composed before this
    one, so it is lent, and handed to the shell by the composition, rather than read.

    Without it, a dock's frame unmounted on a space switch and its *request* did not, so
    `contentInset` went on reserving room for a panel that was no longer there — with the close
    button inside the frame that had gone. See `LayoutStore.moduleGate`.
  */
  const activeHere = memo(() => new Set(activeModules()));
  const moduleGate = (moduleId: string): boolean => {
    if (activeHere().has(moduleId)) return true;
    // `holds` is a bare key on the module's own store. See `ModuleContributions.holds`.
    return read(moduleId, moduleRegistry.get(moduleId)?.definition.contributes?.holds, false);
  };

  /**
   * What the module rail renders: one entry per enabled module that declares a launcher.
   *
   * Reads `moduleStores` so `active` tracks the module's own state — the notes tab highlights while
   * its panel is open, the call tab while you are in a call. A module with no `activeWhen` is simply
   * never highlighted.
   *
   * A button that has not changed keeps its row object. The rail draws these through `$each`, which
   * keys rows by reference, and the rows read the shell's dock geometry to answer `concealed` —
   * geometry that changes on every frame of a drag and on every tab flash. Fresh objects each time
   * rebuilt every rail button under the pointer, so a hovered button lost its hover fill and got it
   * back: a flicker for as long as anything on screen moved.
   */
  const moduleLaunchers = stableList(reactivity, launcherRows, (row) => row.id, sameLauncher);

  function launcherRows(): LauncherRow[] {
    const on = new Set(activeModules());
    const rows: LauncherRow[] = moduleRegistry
      .all()
      .filter(({ definition }) => on.has(definition.manifest.id))
      .flatMap(({ definition }) => {
        const id = definition.manifest.id;
        /*
          A rail entry per panel that asks for one, then the module's own launchers.

          A panel's button is derived from the panel — its icon, its title, whether it is open — so a
          module with a panel declares nothing about the rail. A launcher that is not a panel's (the
          call's "start a call" / "go to the call") is declared separately, and reads its state off
          the store as it always did.
        */
        const panels = moduleRegistry
          .panelsOf(id)
          .filter(({ panel }) => panel.icon && read(id, panel.availableWhen, true))
          .map(({ dockId, panel, isOpen }) => {
            const active = isOpen();
            return {
              id: dockId,
              icon: panel.icon!,
              // The active label where there is one, so a tooltip cannot describe an act the button
              // has stopped performing.
              label: (active && panel.activeLabel) || panel.label || panel.title,
              active,
              // Background work the module reports — a running pass. Read separately from `active`,
              // since a panel can be shut while its module is busy.
              busy: read(id, panel.busyWhen, false),
              concealed: dockConcealed(dockId),
            };
          });
        const launchers = moduleRegistry
          .launchersOf(definition)
          .filter(({ launcher }) => read(id, launcher.availableWhen, true))
          .map(({ key, launcher }) => {
            const active = read(id, launcher.activeWhen, false);
            return {
              id: key,
              icon: launcher.icon,
              label: (active && launcher.activeLabel) || launcher.label,
              active,
              busy: read(id, launcher.busyWhen, false),
              concealed: false,
              // Once active, a press goes to what is running rather than beginning it.
              ...(!active && launcher.starts ? { starts: launcher.starts } : {}),
            };
          });
        return [...panels, ...launchers];
      });
    return rows;
  }

  /**
   * Whether a panel is open and nobody can see it — behind another tab of its stack, folded to its
   * bar, or in a lane collapsed to its edge.
   *
   * Asked of the shell's resolved geometry rather than re-derived, because the shell is what decides
   * all three. Not eclipsed-by-full-screen: the rail hides while a panel is maximised, so no rail
   * button is ever pressed in that state to be wrong about it.
   */
  function dockConcealed(dockId: string | null): boolean {
    if (!dockId) return false;
    const geometry = layoutStore.dockGeometry()[dockId];
    if (!geometry?.edge || geometry.home) return false;
    return Boolean(geometry.hidden || geometry.collapsed || geometry.stowed);
  }

  /**
   * Invoke a module's launcher.
   *
   * Here rather than in the schema because `$invoke` resolves a *literal* path, so a rail iterating
   * over modules cannot build `modules.<id>.<method>` per entry. The rail passes the id instead and
   * this dereferences it.
   */
  function launchModule(entryId: string) {
    /*
      The rail's key: a panel's dock id (`<module>:<name>`) or a launcher's key (`<module>:<key>`, or
      the bare module id). The whole of the addressing is in the key, so a rail iterating over entries
      needs nothing else, which is the constraint that put this here rather than in a schema.
    */
    const panel = moduleRegistry.panel(entryId);
    if (panel) {
      /*
        The panel is open and out of sight: bring it into sight, and do not toggle it.

        A toggle reads "open" and closes, so a button lit for a panel stacked behind another tab put
        that panel away when pressed — the one thing the person pressing it could not have wanted.
        Only the shell knows where the panel is, so the shell answers.
      */
      if (dockConcealed(panel.dockId)) {
        layoutStore.revealDock(panel.dockId);
        return;
      }
      layoutStore.toggleModulePanel(panel.dockId);
      // A panel the press just opened comes to the front of wherever it opened. `revealDock` leaves a
      // panel that is still closed alone.
      layoutStore.revealDock(panel.dockId);
      return;
    }

    const [id] = entryId.split(':');
    const definition = moduleRegistry.get(id)?.definition;
    if (!definition) return;
    const launcher = moduleRegistry.launchersOf(definition).find((entry) => entry.key === entryId)?.launcher;
    if (!launcher?.action) return;
    const store = moduleStores[id] as Record<string, unknown> | undefined;
    const fn = store?.[launcher.action];
    if (typeof fn !== 'function') {
      console.warn(`module "${id}" declares launcher action "${launcher.action}" but its store has no such method`);
      return;
    }
    (fn as () => void)();
  }

  /** The sections a space has before its community decides: the bundled set this build has, in seed order. */
  const defaultViews = (): string[] => {
    const available = availableViews();
    return resolveEnabledViews(undefined, (id) => available.has(id), defaultViewOrder());
  };

  /**
   * Add or remove a section from a space by its dataset id — `core.setViewEnabled`, with the host's
   * work around it (below). For host code that names a space the way the spaces list does: a new
   * space's sections, an installed app's, the owners' port. A template invokes the operation.
   */
  async function setViewEnabled(viewId: string, enabled: boolean, spaceUuid?: string) {
    const ds = targetDataset(spaceUuid);
    if (!ds || !viewId) return;
    // Read rather than taken from the list: a space just made drops out of the list while its record
    // types are read again, which is exactly when its setup switches its sections on.
    const space = await spaces.spaceRecord(ds);
    // Said, not skipped: a space with no record at all has nowhere to keep the switch, and a caller that
    // goes on as though it was written leaves a space without its sections.
    if (!space) throw new Error('the space has no record yet, so its sections cannot be switched');
    try {
      await runCore('setViewEnabled', { space: space.id, view: viewId, on: enabled }, ds.handle);
    } catch (error) {
      reportSpaceSave('enabledViews', error);
      throw error;
    }
  }

  /** Set the whole section list at once, by dataset id — `core.reorderViews`, for host code as above. */
  async function reorderViews(viewIds: string[], spaceUuid?: string) {
    const ds = targetDataset(spaceUuid);
    const space = ds ? await spaces.spaceRecord(ds) : undefined;
    if (!ds || !space || !Array.isArray(viewIds)) return;
    try {
      await runCore('reorderViews', { space: space.id, order: viewIds }, ds.handle);
    } catch (error) {
      reportSpaceSave('enabledViews', error);
      throw error;
    }
  }

  /**
   * Turn on for a whole space the modules something put into it needs, by dataset id — an app's, as
   * the space is set up for it. One already on is left alone, so nothing is written for it.
   */
  async function enableModules(moduleIds: readonly string[], spaceUuid: string) {
    const ds = targetDataset(spaceUuid);
    const space = ds ? await spaces.spaceRecord(ds) : undefined;
    if (!ds || !space) return;
    const on = new Set(resolveEnabledModules(space.enabledModules));
    for (const id of moduleIds) {
      const definition = moduleRegistry.get(id)?.definition;
      if (!definition || on.has(id) || !isCommunityDecided(definition)) continue;
      await runCore('setModuleEnabled', { space: space.id, module: id, on: true }, ds.handle);
    }
  }

  /**
   * Record that a space was set up for an app or kit, by dataset id: what its Social DNA lists as its
   * own (`Space.bundles`). Once each; host code only, at set-up.
   *
   * Its views that fill a part of the space (`draws: [{ subject: 'space', slot }]`) go in the space's
   * list too (`placedViews`), so a kit's boards and pages are in reach once it is set up. One already
   * listed stays where it is.
   */
  async function noteBundle(bundleId: string, spaceUuid: string, viewIds: readonly string[] = []) {
    const ds = targetDataset(spaceUuid);
    const space = ds ? await spaces.spaceRecord(ds) : undefined;
    if (!ds || !space) return;
    await runCore('noteSpaceBundle', { space: space.id, bundle: bundleId }, ds.handle);
    const placed = new Set(Array.isArray(space.placedViews) ? (space.placedViews as string[]) : []);
    const views = untrack(availableViews);
    for (const viewId of viewIds) {
      const draws = views.get(viewId)?.meta?.draws ?? [];
      const slot = draws.find((d) => d.subject === 'space' && d.slot)?.slot;
      const row = slot ? `${slot}|${viewId}` : '';
      if (!row || placed.has(row)) continue;
      await runCore('placeView', { space: space.id, view: row }, ds.handle);
      placed.add(row);
    }
  }

  /**
   * What everybody opens a space to, by dataset id: the template and theme it opens in, and the
   * sections it shows, in order — each left as it is when not given. Any other section is switched
   * off rather than removed, so whoever runs the space can switch it back on in its settings.
   */
  async function setSpaceLook(look: { template?: string; theme?: string; views?: string[] }, spaceUuid: string) {
    const ds = targetDataset(spaceUuid);
    const space = ds ? await spaces.spaceRecord(ds) : undefined;
    if (!ds || !space) throw new Error('That space is not open here');
    // The sections first: a template drawn before its sections are on opens on somebody else's.
    if (look.views?.length) {
      for (const view of look.views) await runCore('setViewEnabled', { space: space.id, view, on: true }, ds.handle);
      await runCore('reorderViews', { space: space.id, order: look.views }, ds.handle);
    }
    if (look.theme) await runCore('setSpaceDefaultTheme', { space: space.id, theme: look.theme }, ds.handle);
    if (look.template)
      await runCore('setSpaceDefaultTemplate', { space: space.id, template: look.template }, ds.handle);
  }

  /*
    The host's work around the operations that change what a space runs and shows, for every caller —
    Settings, a template, an agent, the host itself.

    **Before:** what the space has while its community has not decided. A space that never touched a
    switch holds no list, and the operation writes the first one whole from this fallback, so the
    first toggle pins everything that was on by default, and a module or a section added to a later
    build does not silently appear in a space that had already decided. Only this build knows its
    bundled set. A reorder also gets back the sections this build does not know, where they were
    (`preserveUnknownViews`): `we-sortable` hands back only what it drew, and one member on an older
    build reordering must not remove, for the whole community, every section their build lacks.

    What the operation writes is drawn on the space's record wherever it is read — the space on
    screen, and the spaces list's row Settings configures spaces from — from the moment it is invoked.
  */
  const heldSpaceIn = (dataset: unknown) => {
    const ds = heldDataset(dataset);
    return ds ? heldSpace(ds) : undefined;
  };
  const withFallback =
    (fallback: () => string[]): NonNullable<HostSteps['prepare']> =>
    (args) =>
      args && args.fallback === undefined ? { ...args, fallback: fallback() } : args;
  const hostSteps: Record<string, HostSteps> = {
    'core.setModuleEnabled': { prepare: withFallback(() => resolveEnabledModules(undefined)) },
    'core.setViewEnabled': { prepare: withFallback(defaultViews) },
    'core.reorderViews': {
      prepare: (args, { dataset }) => {
        if (!args || !Array.isArray(args.order)) return args;
        const available = availableViews();
        const stored = idListOf(heldSpaceIn(dataset)?.enabledViews);
        return {
          ...args,
          order: preserveUnknownViews(args.order as string[], stored, (id) => available.has(id)),
          ...(args.fallback === undefined ? { fallback: defaultViews() } : {}),
        };
      },
    },
  };

  /**
   * Show or hide a section for **this agent only**, in one space.
   *
   * Private — written to the root dataset, never to the space, so hiding a tab for yourself cannot
   * remove it for anybody else. Phrased positively so a `we-switch` can pass `$event.detail` bare;
   * wrapping it in another token would evaluate at render time and send a constant.
   */
  async function setViewVisible(viewId: string, visible: boolean, spaceUuid?: string): Promise<void> {
    const uuid = spaceUuid ?? datasetStore.currentDataset()?.id;
    if (!uuid || !viewId) return;
    await writeSpacePreference('setViewVisible', uuid, { view: viewId, visible });
  }

  /** This agent's own template and theme override for a space — see `SpaceAppearance.overrideFor`. */
  const overrideFor = (uuid: string) => ({ template: templateOverrideFor(uuid), theme: themeOverrideFor(uuid) });

  /**
   * The modules and sections columns of a spaces-list row: each layer's answer for that space, so
   * the settings page can say which one turned a thing off.
   */
  function listColumns(dsId: string, space: { enabledModules?: unknown; enabledViews?: unknown } | undefined) {
    return {
      modules: space ? moduleSettingsFrom(space.enabledModules, installedSet(), new Set(mutedModulesFor(dsId))) : [],
      // Per row rather than a "current space" memo, for the reason the page exists: it configures
      // whichever space you clicked, which is usually not the one you are standing in.
      views: space ? viewSettingsFor(dsId, space.enabledViews, resolveEnabledModules(space.enabledModules)) : [],
      usesViews: usesViewsFor(dsId),
      templateOverride: templateOverrideFor(dsId),
      themeOverride: themeOverrideFor(dsId),
    };
  }

  const members: Pick<
    SpaceStore,
    | 'enabledModules'
    | 'installedModules'
    | 'requiredModules'
    | 'activeModules'
    | 'moduleInstallSettings'
    | 'moduleLaunchers'
    | 'spaceViews'
    | 'routableViews'
    | 'enabledViewIds'
    | 'viewNav'
    | 'viewSlots'
    | 'slotViewPool'
    | 'spaceModuleSettings'
    | 'myModuleSettings'
    | 'agentModuleSettings'
    | 'setMyModuleSetting'
    | 'setAgentModuleSetting'
    | 'setModuleInstalled'
    | 'setModuleVisible'
    | 'setViewEnabled'
    | 'enableModules'
    | 'noteBundle'
    | 'setSpaceLook'
    | 'setViewVisible'
    | 'reorderViews'
    | 'launchModule'
  > = {
    enabledModules,
    installedModules,
    requiredModules,
    activeModules,
    moduleInstallSettings,
    moduleLaunchers,
    spaceViews,
    routableViews,
    enabledViewIds,
    viewNav,
    viewSlots,
    slotViewPool,
    spaceModuleSettings,
    myModuleSettings,
    agentModuleSettings,
    setMyModuleSetting,
    setAgentModuleSetting,
    setModuleInstalled,
    setModuleVisible,
    setViewEnabled,
    enableModules,
    noteBundle,
    setSpaceLook,
    setViewVisible,
    reorderViews,
    launchModule,
  };

  /*
    AppStore is composed before this one, so the installed set is lent to it by `composeStores`
    rather than reached for. The *installed* set, not the active one: an app switcher renders in the
    shell, so it is gated at the agent layer. See `moduleSurface`.
  */
  return {
    members,
    usesViewsFor,
    overrideFor,
    writeSpacePreference,
    listColumns,
    installedModules,
    moduleSettings,
    moduleGate,
    hostSteps,
  };
}

export type SpaceModules = ReturnType<typeof createSpaceModules>;
