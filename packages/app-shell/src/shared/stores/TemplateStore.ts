import type { NewRecord } from '@we/backend-shared';
import type { Template } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { BrandWords, NameSources, SchemaNode, TemplateSchema } from '@we/schema-shared';

import type { LiveTemplates } from '../liveTemplate';
import type { CapabilityGroup } from '../registries/templateSurface';
import type { SafeModeState } from '../safeMode';
import type { Toasts } from '../toasts';
import type { Appearance } from './appearance';
import type { AppDataset } from './DatasetStore';
import type { HostPrompts } from './prompts';
import type { RouteStore } from './RouteStore';
import type { SessionStore } from './SessionStore';
import { createTemplateApp } from './template/app';
import type { TemplateDatasets, TemplatePlatform } from './template/context';
import { createTemplateLibrary } from './template/library';
import { createTemplateScreen } from './template/screen';
import { createTemplateSpaceChoice } from './template/spaceChoice';
import { createTemplateSync } from './template/sync';
import { createTemplateWrites } from './template/writes';
import type { ThemeChoice } from './theme/choice';
import type { ThemeLibrary } from './theme/library';

export type TemplateManagementItem = {
  id: string;
  name: string;
  icon: string;
  description: string;
  isBuiltIn: boolean;
  isInstalled: boolean;
  isDefault: boolean;
};

/**
 * A template in your library that could not be loaded, because it no longer validates.
 *
 * Listed so it can be seen and deleted. It used to be skipped before it reached any list, which made
 * it invisible and also undeletable, since every library action finds a template by the id it was
 * listed under. A copy of a built-in made before a validator was tightened lived on that way, with
 * nothing but a console warning to say it existed.
 */
export type RefusedTemplate = {
  /** The record's own id: a refused template has no schema id anyone may trust. */
  id: string;
  name: string;
  icon: string;
  /** Why it was refused, as the validator put it, with where in the template it is. */
  reason: string;
};

export type TemplateSwitcherItem = {
  id: string;
  name: string;
  icon: string;
  /**
   * Whether editing *this* row would open a session that can be saved.
   *
   * Per row, and that is the whole point of it being here. `editorStore.isReadOnly` answers the same
   * question about whatever is currently on screen, so a picker gating its edit control on that can
   * only ever offer it for the active row — which is why editing a template you were not already
   * using took two extra clicks: switch, reopen the menu, then edit.
   *
   * Derived exactly as `isReadOnly` is, and from the same predicate the "Built-in" *group* is
   * filtered by. There used to be two, differing on a built-in somebody had saved over — it had
   * stored overrides, so it was editable while still being listed as built-in. Ids are reserved
   * now (see `reserveTemplateId`), so that state cannot arise and one predicate answers both.
   */
  editable: boolean;
  /**
   * The record types it declares it draws — the keys of its `meta.recordViews` and the `entity` of each entry in its
   * `meta.draws`. Empty for most. Its schema is not read, so a type it draws only through a `query` block there is
   * not listed.
   */
  renders: string[];
};
export type TemplateSwitcherGroup = { label: string; items: TemplateSwitcherItem[] };

/**
 * A marketplace template that has been fetched and judged, waiting on a person's decision.
 *
 * Everything the dialog needs is here rather than re-derived when it opens: `capabilities` is
 * already in the words a person reads, `blocked` already names the paths, and `schema` is the
 * accepted tree — so confirming writes exactly what the dialog described.
 */
export interface PendingInstall {
  marketplaceId: string;
  /** Your own library, or the space on screen — the difference between a personal act and one every member sees. */
  destination: 'personal' | 'space';
  schema: TemplateSchema;
  name: string;
  icon: string;
  version: number;
  /** What it will be able to do, one sentence each. Empty for a template that reads nothing. */
  capabilities: string[];
  /** Store paths it names that it will not be allowed to use — the parts that will be inert. */
  blocked: string[];
}

/** What the app in use calls itself. `name` is always set — WE's own when nothing else is. */
export interface AppBrand {
  /** Whether a bundle's brand is showing, rather than WE's. */
  active: boolean;
  /** The bundle it came from, `''` for WE's own. */
  bundleId: string;
  name: string;
  /** The mark, as a URL an image can draw; empty for WE's, whose surfaces draw WE's own mark. */
  mark: string;
  /** The wordmark, the same way. */
  wordmark: string;
  /** The About page, as Markdown; empty for WE's. */
  about: string;
  /** The bundle's own page that "About" opens, by the id it is opened at; empty when it has none. */
  aboutPage: string;
  /** What the app calls some of the host's own things; a word it leaves out is absent. */
  words: BrandWords;
}

/** A space's dataset as a write into it needs it: its id, and the handle its records are written through. */
export type SpaceDataset = Pick<AppDataset, 'id' | 'handle'>;

/** One save of a view, as the log keeps it. See {@link TemplateStore.versionsOf}. */
export interface TemplateVersionEntry {
  id: string;
  /** The template's version counter as this save set it. */
  version: number;
  /** The view as it was saved. */
  schema: TemplateSchema;
  /** Who saved it: their DID. */
  author: string;
  /** When, in milliseconds. */
  at: number;
}

/** Where a template is stored, and what its record says of it. See {@link TemplateStore.storedAt}. */
export interface StoredTemplate {
  dataset: unknown;
  recordId: string;
  /** The record's version: 1 until it is first changed. */
  version: number;
  /** Where the record says it came from — `starter` for a space's copy a starter gave it. */
  origin: string;
}

export interface TemplateStore {
  /** Options for the per-space template override picker, including a "follow the space" entry. */
  templateOverrideOptions: Accessor<{ label: string; value: string }[]>;
  /**
   * Override the template this agent sees in one space; FOLLOW_SPACE follows its default. Private.
   * Applied at once when the space is the one on screen; otherwise when that space is next opened.
   */
  setSpaceTemplateOverride: (templateId: string, spaceUuid?: string) => Promise<void>;
  // State
  spaceTemplates: Accessor<TemplateSchema[]>;
  builtInTemplates: Accessor<TemplateSchema[]>;
  myTemplates: Accessor<TemplateSchema[]>;
  allTemplates: Accessor<TemplateSchema[]>;
  templateManagementList: Accessor<TemplateManagementItem[]>;
  refusedTemplates: Accessor<RefusedTemplate[]>;
  switcherGroups: Accessor<TemplateSwitcherGroup[]>;
  currentSwitcherId: Accessor<string>;
  /**
   * The template on screen, as the renderer draws it — the live document this store holds (see
   * `liveTemplate.ts`). Read inside a reactive scope, it follows what was read.
   */
  currentTemplate: TemplateSchema;
  loading: Accessor<boolean>;
  defaultTemplateId: Accessor<string>;

  // Actions
  updateTemplate: (newTemplate: TemplateSchema) => void;
  replaceTemplate: (newTemplate: TemplateSchema) => void;
  switchTemplate: (newTemplateId: string) => void;
  deleteTemplate: (templateId: string) => Promise<void>;
  /**
   * Write templates into the agent's library under the ids they carry, updating any already there,
   * and mark them installed. How a bundle lands; throws if any write fails. Wiring, not template API.
   */
  writeLibraryTemplates: (templates: TemplateSchema[], origin: string) => Promise<void>;
  /**
   * Write templates into a space — the one on screen, or the joined dataset `datasetId` names — under
   * the ids they carry, updating any already there, so every member has them, as a space's own
   * templates are had. How an app's sections reach a space it is set up in. Throws if any write
   * fails. Wiring, not template API.
   */
  writeSpaceTemplates: (templates: TemplateSchema[], origin: string, datasetId?: string) => Promise<void>;
  /**
   * Give a space its own copy of a template the app has, answering the copy's id — how a starter that
   * names a `template` starts a space on one it may change. Undefined when there is no such template.
   * The dataset is given, not looked up, so a space being made can have its copy before it is listed.
   * Wiring, not template API.
   */
  forkIntoSpace: (templateId: string, dataset: SpaceDataset) => Promise<string | undefined>;
  deleteRefusedTemplate: (recordId: string) => Promise<void>;
  installTemplate: (templateId: string) => Promise<void>;
  uninstallTemplate: (templateId: string) => Promise<void>;
  installFromMarketplace: (marketplaceTemplateId: string) => Promise<void>;
  installToSpace: (marketplaceTemplateId: string) => Promise<void>;
  pendingInstall: Accessor<PendingInstall | null>;
  confirmInstall: () => Promise<void>;
  cancelInstall: () => void;
  toggleInstalled: (templateId: string) => Promise<void>;
  setDefaultTemplate: (templateId: string) => Promise<boolean>;
  /** The app this agent is in — the template WE's chrome is drawn from. See the definition. */
  appTemplate: Accessor<TemplateSchema>;
  /** Its id, for a picker to show as selected. */
  appTemplateId: Accessor<string>;
  /** The apps this agent can be in: WE's own, then their own copies — `{ label, value }` for a we-select. */
  appTemplateOptions: () => { label: string; value: string }[];
  /** Choose the app this agent is in. Theirs alone, kept in their settings. */
  setAppTemplate: (id: string) => Promise<boolean>;
  /**
   * The name, mark and About page the app goes by: WE's, unless the app in use came in a bundle that
   * brings its own. Before anybody has signed in, the app this device last ran. See `bundles/brand.ts`.
   */
  brand: Accessor<AppBrand>;
  /**
   * A bundle's page by the id it is opened at (`coasys--about`), or undefined — for an id no bundle
   * here brings, and for every id in safe mode, since a page is the app's own chrome. A seed bundle's
   * pages are built in; an installed bundle's are in the library, accepted at the app tier.
   */
  bundlePage: (id: string) => TemplateSchema | undefined;
  /**
   * The groups the app in use is drawn with, or `null` for chrome — WE's own app, or one made here.
   * An installed app's is the app tier cut to what was agreed at install, and one from the
   * marketplace gets the space tier. See `bundles/appTier.ts`.
   */
  appGrants: Accessor<readonly CapabilityGroup[] | null>;
  /** The same answer for any template — a bundle's page is drawn with its own bundle's grants. */
  grantsOf: (template: Pick<TemplateSchema, 'source' | '_fromStranger'>) => readonly CapabilityGroup[] | null;
  /** The app's own sign-in screen, accepted at the pre-sign-in tier, or `null` when WE's is in use. */
  appBootScreen: Accessor<SchemaNode | null>;
  /**
   * The app's own space gate, accepted at what the app is drawn with, or `null` when the slot's is in
   * use (WE's, or the seed's). Drawn with the app's bag in place of a space's routes while the space
   * cannot be drawn — see `spaceStore.spaceGate`.
   */
  appSpaceGate: Accessor<SchemaNode | null>;
  /**
   * The app's own space panel, accepted at what the app is drawn with, or `null` when WE's is in use.
   * Drawn with the app's bag in the space-settings dock — see `SpacePanel.tsx`.
   */
  appSpacePanel: Accessor<SchemaNode | null>;
  /**
   * The app's own create-space dialog, accepted at what the app is drawn with, or `null` when WE's is
   * in use. Drawn with the app's bag while a space is being made — see `CreateSpaceDialog.tsx`.
   */
  appCreateSpace: Accessor<SchemaNode | null>;
  saveTemplate: (name: string) => Promise<void>;
  /**
   * Save a schema as a template of its own, in the agent's library or the current space. By default it
   * then becomes the template on screen, which is what forking wants. `activate: false` saves it and
   * leaves the screen alone — what copying a section wants, since the section takes its place in the
   * shell rather than replacing the shell. A template saved beside a built-in it was forked from is
   * named "(yours)" so the two can be told apart; `rename: false` keeps the name, for a copy that
   * replaces its original rather than sitting beside it.
   */
  saveTemplateAs: (
    schema: TemplateSchema,
    destination?: 'root' | 'space',
    options?: { activate?: boolean; rename?: boolean },
  ) => Promise<boolean>;
  publishToSpace: (datasetId: string, spaceName: string) => Promise<boolean>;
  deleteMarketplaceTemplate: (templateId: string) => Promise<void>;
  publishToMarketplace: (options: {
    name: string;
    description: string;
    icon?: string;
    themeId?: string;
    slug?: string;
    screenshots: File[];
  }) => Promise<boolean>;
  persistCurrentTemplate: () => Promise<void>;
  /** Save a template's working copy to its own record, whichever template it is — see the definition. */
  persistTemplate: (template: TemplateSchema) => Promise<void>;
  /**
   * The saves of a view, newest first: every save of a view template appends one (`TemplateVersion`),
   * kept where the view is, so a view of the space has one log that every member reads. Empty for a
   * template that is not a view, or one with no record.
   */
  versionsOf: (template: TemplateSchema) => Promise<TemplateVersionEntry[]>;
  /**
   * Where a template is stored: the dataset holding its record and the record's id. Undefined for one
   * with no record of its own — a built-in, or a copy not yet saved.
   */
  storedAt: (template: TemplateSchema) => StoredTemplate | undefined;
  /**
   * Run something that writes a template's record from outside this store — an agent on the
   * backend — and read the record back afterwards. While it runs, the watch leaves that record alone,
   * so the write is not taken for a change from another device. Answers with what `run` answered and
   * the template as it is now stored, for the caller to put in front of the person.
   */
  writtenElsewhere: <T>(
    template: TemplateSchema,
    run: () => Promise<T>,
  ) => Promise<{ result: T; stored: TemplateSchema | undefined }>;
  /**
   * Whether somebody else's change to the template on screen is applied as it arrives, or offered
   * with an "Update now" notice. Off by default. This agent's own changes, and any change to a
   * template being edited here, always apply. See "Live template sync" in the definition.
   */
  followTemplateUpdates: Accessor<boolean>;
  setFollowTemplateUpdates: (on: boolean) => Promise<void>;
  /**
   * How the editor tells this store whether a template is being edited here, and hears that a
   * change saved elsewhere has just been put into one. Injected: the editor is built on this store.
   */
  provideEditingProbe: (probe: {
    isEditing(template: TemplateSchema): boolean;
    replaced(template: TemplateSchema): void;
  }) => void;
  /**
   * A working copy of a template edited where another draws it — a section inside its shell — as a
   * store, so what draws it updates finely. Opening one twice answers with the same copy.
   */
  openDraft: (template: TemplateSchema) => TemplateSchema;
  /** Replace a draft's contents, as `updateTemplate` does the template on screen. */
  updateDraft: (draft: TemplateSchema, next: TemplateSchema) => void;
  /** Drop a draft: what draws it goes back to the saved template. */
  closeDraft: (draft: TemplateSchema) => void;
  /** The open draft of a template, if it has one — what draws it prefers this. */
  draftOf: (template: { id?: string; _fromSpace?: boolean }) => TemplateSchema | undefined;
  preloadSpaceTemplates: (dataset: AppDataset) => Promise<void>;
  loadSpaceTemplates: (dataset: AppDataset) => Promise<void>;
  clearSpaceTemplates: () => void;
  /**
   * The space on screen has not yet settled which template it renders with.
   *
   * True between a dataset becoming current and its template being applied (or found to be the one
   * already showing) — on a deep link or a reload, the length of a network fetch, during which the
   * agent's own default is on screen standing in for a template it may not be. Anything that would
   * act on *which* template this is waits on it: the section guard read the stand-in's section list,
   * decided a Workshop URL was a section the space did not have, and rewrote the address.
   */
  spaceTemplatePending: Accessor<boolean>;
  /**
   * The dataset whose own record the template store is waiting for — a space joined a moment ago —
   * or null. While it names the space on screen, the host shows that it is loading the space's data
   * rather than a template the space may not use. See `spaceRecordWait.ts`.
   */
  awaitingSpaceRecord: Accessor<string | null>;
  /**
   * True while the space on screen has arrived and no template has been put up for it yet — on a cold
   * start, its templates (or the app's own one for spaces) still being read. The template on screen
   * then is the one before, from another space or the landing page, and the host shows that it is
   * loading rather than drawing the space's address in it. Lowered the moment a template is applied,
   * or when choosing ends.
   */
  choosingSpaceTemplate: Accessor<boolean>;

  /**
   * Whether this tab is in safe mode — WE's own templates and themes in place of what was chosen —
   * and why. Decided before the first template rendered and fixed for the page; see `safeMode.ts`.
   */
  safeMode: Accessor<SafeModeState>;
  /** Leave safe mode, reloading with the templates and themes that were chosen. */
  leaveSafeMode: () => void;
  /**
   * Leave safe mode into another app — WE's own, or another of the agent's. The way out of an app
   * that hides every way out of it, which leaving into it again would only reopen.
   */
  leaveSafeModeInto: (appId: string) => Promise<void>;

  // Loading state
  operationLoading: Accessor<string | null>;

  // Queries
  isBuiltInTemplateId: (templateId: string) => boolean;
  isInstalled: (templateId: string) => boolean;
  getTemplateRecord: (templateId: string) => NewRecord<Template> | undefined;
}

/** What the template store reads off the stores composed before it, and the renderer's live documents. */
export interface TemplateStoreDeps {
  reactivity: ReactivityPort;
  /**
   * The window, whose name and icon follow the app's; the address, storage and clock safe mode is
   * decided and recorded with; the device's memory of the app; and the store's own clock and ids.
   */
  platform: TemplatePlatform;
  toasts: Toasts;
  /**
   * How a template being drawn is held: the renderer adapter's live documents. The template on
   * screen is one, and so is each working copy of a section.
   */
  liveTemplates: LiveTemplates;
  sessionStore: Pick<SessionStore, 'me' | 'ownDids' | 'devTools'>;
  datasetStore: TemplateDatasets;
  routeStore: Pick<RouteStore, 'navigate' | 'segments'>;
  /**
   * The themes the agent has and their default: the theme store's parts built ahead of this store,
   * since entering an app adopts its look. The rest of the theme store is built after, and reads this.
   */
  themes: Pick<ThemeLibrary, 'allThemes'> & Pick<ThemeChoice, 'setDefaultTheme'>;
  /** Which template applies in a space — the part shared with the theme store. */
  appearance: Pick<Appearance, 'lent' | 'spaces' | 'templateFor' | 'overrideOptions'>;
  /**
   * Whether this page is in safe mode: decided once for the composition, before the first store that
   * draws anything is built, and handed to every one that asks — see `safeMode.ts`.
   */
  safe: SafeModeState;
  /** The host's safety prompts, where a marketplace install waits for a person's answer. */
  prompts: Pick<HostPrompts, 'cell'>;
  /** What names mean here, which every save fills a template's `meta.requires` lists from. See `TemplateWritesDeps.names`. */
  names?: () => Partial<NameSources>;
}

/**
 * The store, and what the theme store composed after it reads that is not a member: the first theme
 * the app in use names, which stands in for the agent's default until they choose one.
 */
export interface TemplateStoreWithReads {
  store: TemplateStore;
  appTheme: () => string | undefined;
}

/*
  The parts, in the order they are built: the templates this agent has and the lists drawn from them,
  the template on screen, the app the agent is in, which template a space is shown with, a template
  saved elsewhere reaching this one, and the writes. Each is handed what it reads of the ones before,
  so none reads a part that does not exist yet, whichever port runs the effects.
*/
export function createTemplateStore(deps: TemplateStoreDeps): TemplateStoreWithReads {
  const { reactivity, platform, toasts, sessionStore, datasetStore, routeStore, themes, appearance } = deps;
  const ctx = { reactivity, platform, toasts, sessionStore, datasetStore };

  // The templates this agent has, as copies of their records, and the lists every picker draws.
  const library = createTemplateLibrary(ctx);

  // The template on screen, the one door into it, safe mode, switching and the boot's restore.
  const screen = createTemplateScreen({
    ...ctx,
    liveTemplates: deps.liveTemplates,
    routeStore,
    library,
    safe: deps.safe,
  });

  // The app the agent is in, and its name, mark, sign-in screen and grants.
  const app = createTemplateApp({ ...ctx, themes, library, screen });

  // Which template a space is shown with, and this agent's own override for it.
  const spaceChoice = createTemplateSpaceChoice({ ...ctx, appearance, library, screen, app });

  // A template saved elsewhere reaching this agent as it is saved.
  const sync = createTemplateSync({ ...ctx, library, screen });

  // Every write of a template record.
  const writes = createTemplateWrites({
    ...ctx,
    routeStore,
    library,
    screen,
    app,
    prompts: deps.prompts,
    ...(deps.names ? { names: deps.names } : {}),
  });

  const store: TemplateStore = {
    ...library.members,
    ...screen.members,
    ...app.members,
    ...spaceChoice.members,
    ...sync.members,
    ...writes.members,
    // A getter, so a reader inside a reactive scope follows the live document rather than a copy.
    get currentTemplate() {
      return screen.onScreen();
    },
  };
  return { store, appTheme: app.appTheme };
}
