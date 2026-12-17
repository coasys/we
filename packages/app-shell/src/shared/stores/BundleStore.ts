/**
 * Apps installed as data: reading a bundle from a file, asking, installing it, setting a space up for
 * it, and removing it.
 *
 * Below every store it writes through — templates, themes, record types, modules, the agent's settings
 * — because an install touches all of them and none of them should have to know what a bundle is.
 * Each lends one entry point (`writeLibraryTemplates`, `writeLibraryTheme`, `addRecordTypes`), classed
 * as wiring, so no template can call them; what a template may call is here, and the one call that
 * writes anything, `confirmInstall`, is answered from a host-drawn prompt.
 *
 * ## What is asked, and of whom
 *
 * A file is the weakest provenance there is — nothing attests to who made it — so the prompt says so,
 * and shows only what was worked out from the bundle's templates (`judgeBundle`), never what the file
 * says about itself. Its record types and sections belong to spaces, and change what a shared space
 * holds for everybody in it, so they go only into spaces whose rules let this agent set them up for an
 * app (`Bundle.install`, admins' under the presets) and only the ones ticked: the
 * prompt lists them, with the one on screen ticked when there is one. Any other is set up later, from
 * Settings, through the same list.
 *
 * A seed's bundles are built in rather than installed (see `seedBundles.ts`), so they are never asked
 * about and cannot be removed — but a space can be set up for one all the same, and it is listed.
 */
import { BUNDLE_INSTALL, type WorkflowDefinition } from '@we/backend-shared';
import { saveFile } from '@we/design-utils';
import { asFileField, BundleListing, decodeJsonFile, encodeJsonFileData } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import {
  type AuthorshipCheck,
  type Bundle,
  type BundleRecordType,
  checkAuthorship,
  type ExampleEntry,
  type ExampleSummary,
  readBundle,
  signWork,
  type TemplateSchema,
} from '@we/schema-shared';

import { inlineBundleAssets } from '../bundles/assets';
import { selectBootSnapshot, writeBootSnapshot } from '../bundles/bootSnapshot';
import { currentProductName } from '../bundles/brand';
import { syncBundleOperations } from '../bundles/bundleOperations';
import { bundlePieces } from '../bundles/bundlePieces';
import { type BundleGrant, grantOf, whatIsNew } from '../bundles/consent';
import { bundleIdOf, type SpaceFacts, spaceToBundle } from '../bundles/exportSpace';
import { liveHostNames } from '../bundles/hostNames';
import {
  type InstalledAuthorship,
  installedEntry,
  installedThemes,
  readInstalledBundles,
  withInstalled,
  withoutInstalled,
} from '../bundles/installedBundles';
import { installBundleWorkflows } from '../bundles/installWorkflows';
import { judgeBundle, modulesNamedBy } from '../bundles/judgeBundle';
import { setUpForApp } from '../bundles/setUpForApp';
import type { SocialDnaEntry } from '../bundles/socialDna';
import { distinctSignal } from '../distinctSignal';
import { type FileTable, isFileToken, type PickedFile } from '../fileTable';
import type { PlatformPort } from '../platform/port';
import { exampleSummaries, loadExamples } from '../registries/examples';
import { moduleRegistry } from '../registries/moduleRegistry';
import { type CatalogPart, catalogParts } from '../registries/partCatalog';
import { seedBundlePieces } from '../registries/seedBundles';
import type { Toasts } from '../toasts';
import { explain } from '../userMessage';
import { type SlotNeed, slotNeedsOf, unwiredOf, wiredWorkflow } from '../wiring';
import type { DatasetStore } from './DatasetStore';
import { createLibraryFlow, type LibraryEntity } from './libraryFlow';
import type { PolicyStore } from './PolicyStore';
import type { HostPrompts } from './prompts';
import type { SessionStore } from './SessionStore';
import type { ShapeStore } from './ShapeStore';
import type { TemplateStore } from './TemplateStore';
import type { ThemeStore } from './ThemeStore';
import type { WorkflowStore } from './WorkflowStore';

/** Bigger than any app has reason to be, small enough that reading one cannot hang the page. */
const MAX_BUNDLE_BYTES = 5 * 1024 * 1024;

/** What the install prompt shows: everything already in the words a person reads. */
export interface PendingBundleInstall {
  name: string;
  icon: string;
  version: string;
  /** Who the file says made it, or empty. Never attested — the prompt says so. */
  author: string;
  fileName: string;
  /**
   * Where it came from and who can be shown to have made it, as one sentence: the file, whether it
   * is signed and by which key, and what that earns it. See `provenanceOf`.
   */
  provenance: string;
  /** The version already installed, when this is an update; empty otherwise. */
  updates: string;
  /**
   * The file is the one the installed version came from, so installing it would change nothing: the
   * prompt says so and offers nothing to press. Decided by content, not by version.
   */
  unchanged: boolean;
  /**
   * On an update, what this version asks for that the installed one was not agreed to — capabilities
   * in the words a person reads, modules by name, record types — each empty when nothing is new. Null
   * on a first install, and on an update of something installed before agreements were recorded,
   * where the whole list is shown as it always was.
   */
  newInVersion: { capabilities: string[]; modules: string[]; recordTypes: string[] } | null;
  /** What it adds, a sentence each. */
  adds: string[];
  capabilities: string[];
  /** References it makes that will be inert here, by path. */
  blocked: string[];
  /** Modules this install turns on for this agent, by name. */
  modulesToTurnOn: string[];
  /** Modules this deployment does not have at all, by id: those parts of the app stay empty. */
  modulesNotInBuild: string[];
  /** "Works only in WE: …" where it names members no other host has; empty otherwise. Never a refusal. */
  weOnly: string;
  recordTypes: string[];
  /** Whether the app needs a space set up for it — it brings record types or sections. */
  needsSpace: boolean;
  /** `ours` — every space opens in the app's own template while it is the app in use; `theirs` — spaces keep theirs. */
  display: 'ours' | 'theirs' | '';
}

export interface InstalledBundleView {
  id: string;
  name: string;
  icon: string;
  version: string;
  /** `file` — this agent installed it; `deployment` — it is built in, and cannot be removed. */
  from: 'file' | 'deployment';
  /** The names of the shapes (record types) it brings, for a space's Social DNA to group them by bundle. */
  shapes: string[];
  /** The names of the flows it brings. */
  flows: string[];
  /**
   * The ids of the views it brings, as they land (`project-management--board`): a view's id in a slot's
   * options, for a space's Social DNA to put each under the bundle that brought it.
   */
  views: string[];
  /**
   * Whether the spaces this agent may set up for it have what the app needs — its record types and
   * sections. `none` when it needs nothing or this agent may set up no space; `done` when every one of them is set up;
   * `available` otherwise.
   */
  setUp: 'done' | 'available' | 'none';
}

/** A space this agent may set up for an app, as the set-up list shows it. */
export interface BundleSpaceChoice {
  id: string;
  name: string;
  avatar: string;
  /** Ticked: it will be set up when the prompt or the picker is confirmed. */
  chosen: boolean;
  /** Already set up for the app in question, so there is nothing to tick. */
  done: boolean;
  /** The space on screen. */
  here: boolean;
}

export interface BundleStore {
  pendingInstall: Accessor<PendingBundleInstall | null>;
  installed: Accessor<InstalledBundleView[]>;
  busy: Accessor<boolean>;
  /** The spaces this agent may set up, for the app the prompt or the picker is about; empty with neither open. */
  spaceChoices: Accessor<BundleSpaceChoice[]>;
  /** The app the set-up picker is open for, or null. */
  setUpPicker: Accessor<{ id: string; name: string; icon: string } | null>;
  installFromFile: (file: unknown) => Promise<void>;
  confirmInstall: () => Promise<void>;
  cancelInstall: () => void;
  toggleSpace: (spaceId: string) => void;
  /**
   * The social DNAs the space on screen can have — the registry the create dialog lists
   * (`spaceStore.socialDna`), each marked `installed` where the space is already set up for it, so
   * the rest get an Add. Empty where the space's rules do not let this agent set it up.
   */
  socialDnaHere: Accessor<(SocialDnaEntry & { installed: boolean })[]>;
  /** Set the space on screen up for a bundle: the set-up picker's path, with that one space ticked. */
  addHere: (bundleId: string) => Promise<void>;
  openSetUp: (bundleId: string) => void;
  closeSetUp: () => void;
  confirmSetUp: () => Promise<void>;
  removeBundle: (bundleId: string) => Promise<void>;
  /**
   * Save the space on screen as an app file someone else can install: its layout, look, kinds of
   * record, flows, and a starter for a space like it. See `bundles/exportSpace.ts`.
   */
  exportSpace: () => Promise<boolean>;
  /**
   * Publish the space on screen to the marketplace as an app, under the id its name gives it —
   * updating this agent's own listing there. Answers whether it was published.
   */
  publishSpace: (options?: { name?: string; description?: string }) => Promise<boolean>;
  /** Raise the install prompt for an app listed in the marketplace, as for one from a file. */
  installFromMarketplace: (listingId: string) => Promise<void>;
  /** What a long marketplace action is doing — `publish-marketplace`, `marketplace-install:<id>` — or null. */
  marketplaceLoading: Accessor<string | null>;
  /** WE's examples this deployment offers, as their cards need them. */
  examples: Accessor<readonly ExampleSummary[]>;
  /**
   * The examples whole — their parts, themes, note and pictures — once they have been read; empty
   * until then. Reading it is what asks for them: they are a module of their own, kept off the app's
   * first load, and the Examples shelf is the first thing that wants one.
   */
  exampleDetails: Accessor<readonly ExampleEntry[]>;
  /**
   * The parts the modules here publish, each opened to draw on a card: the library's Parts shelf shows
   * them beside the examples' parts, and the editor's parts palette offers the same list.
   */
  moduleParts: Accessor<readonly CatalogPart[]>;
  /** Raise the install prompt for an example's design, as for an app from a file. */
  installExample: (exampleId: string) => Promise<void>;
}

/** What setting a space up needs to know of a bundle, wherever it came from. */
interface SetUpSource {
  id: string;
  name: string;
  views: string[];
  recordTypes: BundleRecordType[];
  /** Every record type its templates list by IRI; the space must hold each the app does not bring. */
  requiredRecordTypes: Record<string, string>;
  /** The workflows its records move through, installed after the record types they are about. */
  workflows: WorkflowDefinition[];
  /** The slots those workflows count by, which the space wires to its own roles as it is set up. */
  slots: SlotNeed[];
  /**
   * Whether its sections have to be copied into the space for everyone in it to have them. An installed
   * app's live in one person's library; a deployment's are built in for every member already.
   */
  copyViews: boolean;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const named = (names: string[]) => names.map((name) => `“${name}”`).join(', ');

/**
 * What the install prompt says of an app's slots: which it has, and the one guess setting a space up
 * makes — a role or kind of involvement of the slot's own name fills it; nothing else is chosen or made.
 */
function slotsSentence(slots: readonly SlotNeed[]): string {
  const roles = slots.filter((slot) => slot.kind === 'role').map((slot) => slot.slot);
  const parts = slots.filter((slot) => slot.kind === 'part').map((slot) => slot.slot);
  const lists = [
    ...(roles.length ? [`${plural(roles.length, 'role', 'roles')} (${named(roles)})`] : []),
    ...(parts.length ? [`${plural(parts.length, 'part', 'parts')} in a record (${named(parts)})`] : []),
  ];
  return (
    `Its workflows count ${lists.join(' and ')} that each space fills with its own: a space’s role or ` +
    `kind of involvement of the same name fills one as it is set up, and the rest wait, under People, for ` +
    `whoever may change which roles fill an app’s slots`
  );
}

/** What a set-up left for People to wire, a sentence: `“reviewer” waits to be wired in “Garden”`. */
const unwiredSentence = (left: readonly { space: string; slots: string[] }[]) =>
  left
    .map(
      ({ space, slots }) =>
        `${named(slots)} ${slots.length === 1 ? 'waits' : 'wait'} to be wired in “${space}” (People)`,
    )
    .join('; ');

/**
 * The picked file, however a control reports it — the token the host holds it under, the file itself,
 * a list of one, or an event carrying any of those. A token's file is taken from the composition's
 * table: an app is read here, on this page, and never stored as a file.
 */
function fileOf(input: unknown, files: Pick<FileTable, 'take'>): PickedFile | null {
  const value = (input as { detail?: unknown } | null)?.detail ?? input;
  const first: unknown = Array.isArray(value) ? value[0] : value;
  if (isFileToken(first)) return files.take(first) ?? null;
  return typeof File !== 'undefined' && first instanceof File ? first : null;
}

/** What the bundle store writes through in the template library: an app's templates, and its choice. */
export type BundleTemplates = Pick<
  TemplateStore,
  'loading' | 'allTemplates' | 'writeLibraryTemplates' | 'writeSpaceTemplates' | 'setAppTemplate' | 'deleteTemplate'
>;

/** What it writes through in the theme library. */
export type BundleThemes = Pick<ThemeStore, 'installedThemes' | 'writeLibraryTheme' | 'deleteTheme'>;

/** A space this agent has, as the set-up list reads it. */
export interface BundleSpaceRow {
  id: string;
  name: string;
  avatar: string;
  kind: string;
}

/** What it reads and writes of the spaces: which this agent has, and the modules and sections on. */
export interface BundleSpaces {
  spaces: Accessor<BundleSpaceRow[]>;
  /** The registry of social DNAs a space can install — what the create dialog lists too. */
  socialDna: Accessor<SocialDnaEntry[]>;
  /** Each held space's sections, with whether each is on, by dataset id. */
  spaceFeatures: Accessor<Record<string, { views: { id: string; enabled: boolean }[] }>>;
  installedModules: Accessor<string[]>;
  setModuleInstalled: (moduleId: string, installed: boolean) => Promise<void>;
  setViewEnabled: (viewId: string, enabled: boolean, spaceUuid?: string) => Promise<void>;
}

export interface BundleStoreDeps {
  reactivity: ReactivityPort;
  toasts: Pick<Toasts, 'success' | 'error'>;
  sessionStore: Pick<SessionStore, 'me' | 'backendPorts' | 'ownDids'>;
  datasetStore: Pick<
    DatasetStore,
    'agentSettings' | 'currentDataset' | 'datasets' | 'updateAgentSettings' | 'marketplaceDataset'
  >;
  templateStore: BundleTemplates;
  themeStore: BundleThemes;
  /** What it reads and writes of a space's models: which it has, and an app's record types added. */
  shapeStore: Pick<ShapeStore, 'spaceDefined' | 'addRecordTypes'>;
  spaceStore: BundleSpaces;
  /**
   * Reads a space's rules, so a space not on screen can say whether this agent may set it up
   * (`mayOffer`), and judges the set-up at the press (`may`).
   */
  policyStore: Pick<PolicyStore, 'governance' | 'may' | 'mayOffer' | 'wireApp'>;
  /**
   * Read again after a space on screen is set up, so the flows an app brought are in the list the
   * sidebar and the pickers read: the list is read when a space is entered, not when one is written.
   */
  workflowStore: Pick<WorkflowStore, 'refreshWorkflows' | 'list' | 'listLoaded'>;
  /** Where the boot snapshot is kept, and the clock an install is dated by. */
  platform: Pick<PlatformPort, 'storage' | 'now' | 'images'>;
  /** The host's safety prompts, where an app read from a file waits for a person's answer. */
  prompts: Pick<HostPrompts, 'cell'>;
  /** The composition's held files, where the file an app is installed from is taken from. */
  files: Pick<FileTable, 'take'>;
  /** The space on screen, read for an export. Absent: nothing can be exported. */
  spaceFacts?: () => SpaceFacts | null;
}

/** An app read from a file and judged, waiting in the host's prompt for a person's answer. */
export interface HeldBundleInstall {
  bundle: Bundle;
  view: PendingBundleInstall;
  /** What confirming agrees to, kept on the install record. */
  grant: BundleGrant;
  /** The file's digest, kept on the install record. */
  digest: string;
  /** Who made it, as far as checking could tell: kept on the install record with the digest. */
  authorship: InstalledAuthorship;
}

/** A key, shortened to what a person can compare by eye: its last eight characters. */
const shortKey = (key: string) => `…${key.slice(-8)}`;

/**
 * The prompt's first sentence: where the app came from, whether anything attests to who made it, and
 * what follows from that, in the host's words. A signature is the one thing a file can carry that a
 * host can check; without one, nothing agreed for this file can follow it to the next, so it runs at
 * the space tier whatever is agreed (`appTier.ts`).
 */
export function provenanceOf(input: {
  fileName: string;
  author: string;
  updates: string;
  check: AuthorshipCheck;
  newAuthor: boolean;
}): string {
  const says = input.author ? ` It says it is by ${input.author}.` : '';
  const had = input.updates ? ` You have version ${input.updates}.` : '';
  const from = `From the file ${input.fileName}.`;
  if (input.check.level === 'signed') {
    const changed = input.newAuthor
      ? ' The version you have was not signed by this key, so everything it asks for is listed as new.'
      : '';
    return `${from} Signed by the key ${shortKey(input.check.key ?? '')}.${says}${had}${changed}`;
  }
  const why = input.check.problem ? ` Its signature does not check: ${input.check.problem}` : ' It is not signed.';
  return `${from}${why}${says} Nothing attests to who made it, so it runs with only what any space template gets.${had}`;
}

export function createBundleStore(deps: BundleStoreDeps): BundleStore {
  const { reactivity, toasts, platform } = deps;
  const { signal, memo, effect, untrack } = reactivity;
  const templateStore = deps.templateStore;
  const themeStore = deps.themeStore;
  const shapeStore = deps.shapeStore;
  const spaceStore = deps.spaceStore;
  const datasetStore = deps.datasetStore;
  const session = deps.sessionStore;

  /*
    Keep what the app somebody is in was drawn with, for the first frame of the next reload — see
    `bundles/bootSnapshot.ts`. Only once the settings and the library have both answered, so a
    snapshot is never written from the stand-in it is itself standing in for; and only when what it
    would write changes, since the template list moves on every space switch. What was last written
    is remembered as its text, the one way a snapshot compares by value.
  */
  let written = '';
  effect(() => {
    const settings = datasetStore.agentSettings();
    if (!settings || templateStore.loading()) return;
    const snapshot = selectBootSnapshot({
      appTemplateId: settings.appTemplateId ?? '',
      installedBundles: readInstalledBundles(settings.installedBundles),
      library: templateStore.allTemplates(),
      installedThemes: themeStore.installedThemes(),
    });
    const did = session.me()?.did;
    const text = `${did ?? ''}\n${JSON.stringify(snapshot)}`;
    if (text === written) return;
    written = text;
    writeBootSnapshot(platform.storage, did, snapshot);
  });

  const [pending, setPending] = deps.prompts.cell('core:bundlePrompt');
  const [busy, setBusy] = distinctSignal(reactivity, false);

  const installedList = () => readInstalledBundles(datasetStore.agentSettings()?.installedBundles);

  /*
    The operations of every app this agent has — built in or installed — under each app's id, and
    only while it is here: an uninstall takes them with it. See `bundleOperations.ts`.
  */
  effect(() =>
    syncBundleOperations([
      ...seedBundlePieces.map((pieces) => ({
        id: pieces.bundleId,
        version: pieces.version,
        operations: pieces.operations,
      })),
      ...installedList(),
    ]),
  );

  const sources = (): SetUpSource[] => [
    ...seedBundlePieces.map((pieces) => ({
      id: pieces.bundleId,
      name: pieces.name,
      views: pieces.views.map((view) => view.id),
      recordTypes: pieces.recordTypes,
      requiredRecordTypes: pieces.requiredRecordTypes,
      workflows: pieces.workflows,
      slots: pieces.slots,
      copyViews: false,
    })),
    ...installedList().map((entry) => ({
      id: entry.id,
      name: entry.name,
      views: entry.views,
      recordTypes: entry.recordTypes,
      requiredRecordTypes: entry.requiredRecordTypes ?? {},
      workflows: entry.workflows ?? [],
      slots: entry.slots ?? [],
      copyViews: true,
    })),
  ];

  const [chosen, setChosen] = signal<string[]>([]);
  const [pickerFor, setPickerFor] = distinctSignal<string | null>(reactivity, null);

  const candidates = memo(() => spaceStore.spaces().filter((row) => row.kind === 'personal' || row.kind === 'shared'));
  /**
   * The spaces whose rules let this agent set them up for an app (`Bundle.install`) — the only ones an
   * app's record types, workflows and sections may go into.
   */
  const spacesYouMaySetUp = memo(() =>
    candidates().filter((row) => deps.policyStore.mayOffer(row.id, BUNDLE_INSTALL) === true),
  );
  /*
    Whether a space not on screen lets this agent set it up is known only once its rules have been
    read, which happens when something offers it — here, when the install prompt opens, for every
    space it could offer. Never at boot.
  */
  effect(() => {
    if (!pending()) return;
    for (const row of untrack(candidates))
      if (untrack(() => deps.policyStore.mayOffer(row.id, BUNDLE_INSTALL)) === null)
        void deps.policyStore.governance(row.id).catch(() => undefined);
  });

  const needsSpace = (source: Pick<SetUpSource, 'recordTypes' | 'views'> & { workflows?: unknown[] }) =>
    source.recordTypes.length > 0 || source.views.length > 0 || (source.workflows?.length ?? 0) > 0;

  /**
   * Whether one space has what a bundle needs. Its sections switched on is the sign, since set-up
   * switches them on last; the space on screen also has its record types checked, which are loaded
   * for it and for no other.
   */
  const isSetUpIn = (source: Pick<SetUpSource, 'recordTypes' | 'views' | 'workflows'>, spaceId: string) => {
    const row = spacesYouMaySetUp().find((r) => r.id === spaceId);
    if (!row) return false;
    const views = spaceStore.spaceFeatures()[row.id]?.views ?? [];
    const enabled = new Set(views.filter((view) => view.enabled).map((view) => view.id));
    if (!source.views.every((id) => enabled.has(id))) return false;
    if (spaceId !== datasetStore.currentDataset()?.id) return source.views.length > 0;
    const shapes = new Set(shapeStore.spaceDefined().map((shape) => shape.name));
    if (!source.recordTypes.every((type) => shapes.has(type.name))) return false;
    // Its flows too, which set-up writes after the types and before the sections: a bundle with neither
    // types nor sections has nothing else to show it was done. Not judged until the list has been read.
    if (!source.workflows.length || !deps.workflowStore.listLoaded()) return true;
    const flows = new Set(deps.workflowStore.list().map((flow) => flow.name));
    return source.workflows.every((workflow) => flows.has(workflow.name));
  };

  const setUpState = (source: SetUpSource): InstalledBundleView['setUp'] => {
    if (!needsSpace(source) || !spacesYouMaySetUp().length) return 'none';
    return spacesYouMaySetUp().every((row) => isSetUpIn(source, row.id)) ? 'done' : 'available';
  };

  const installed = memo<InstalledBundleView[]>(() => [
    ...seedBundlePieces.map((pieces) => ({
      id: pieces.bundleId,
      name: pieces.name,
      icon: pieces.icon,
      version: pieces.version,
      from: 'deployment' as const,
      shapes: pieces.recordTypes.map((type) => type.name),
      flows: pieces.workflows.map((flow) => flow.name),
      views: pieces.views.map((view) => view.id),
      setUp: setUpState(sources().find((s) => s.id === pieces.bundleId)!),
    })),
    ...installedList().map((entry) => ({
      id: entry.id,
      name: entry.name,
      icon: entry.icon,
      version: entry.version,
      from: entry.from,
      shapes: entry.recordTypes.map((type) => type.name),
      flows: (entry.workflows ?? []).map((flow) => flow.name),
      views: entry.views,
      setUp: setUpState(sources().find((s) => s.id === entry.id)!),
    })),
  ]);

  /** What the list is about: the app being installed, or the one the picker was opened for. */
  const subject = (): Pick<SetUpSource, 'recordTypes' | 'views' | 'workflows'> | null => {
    const request = pending();
    if (request) {
      const pieces = bundlePieces(request.bundle);
      // Its workflows too: an app that brings only workflows still has a space to set up.
      return {
        recordTypes: request.bundle.recordTypes ?? [],
        views: pieces.views.map((view) => view.id ?? ''),
        workflows: pieces.workflows,
      };
    }
    const id = pickerFor();
    return id ? (sources().find((s) => s.id === id) ?? null) : null;
  };

  const spaceChoices = memo<BundleSpaceChoice[]>(() => {
    const about = subject();
    if (!about || !needsSpace(about)) return [];
    const ticked = new Set(chosen());
    const here = datasetStore.currentDataset()?.id;
    return spacesYouMaySetUp().map((row) => {
      const done = isSetUpIn(about, row.id);
      return {
        id: row.id,
        name: row.name,
        avatar: row.avatar,
        chosen: !done && ticked.has(row.id),
        done,
        here: row.id === here,
      };
    });
  });

  /** The space on screen, ticked to start with when this agent may set it up: where they asked from. */
  const startingChoice = () => {
    const here = datasetStore.currentDataset()?.id;
    return here && spacesYouMaySetUp().some((row) => row.id === here) ? [here] : [];
  };

  const toggleSpace = (spaceId: string) => {
    const list = untrack(chosen);
    setChosen(list.includes(spaceId) ? list.filter((id) => id !== spaceId) : [...list, spaceId]);
  };

  const settingUp = () => spaceChoices().filter((choice) => choice.chosen);

  async function installFromFile(input: unknown): Promise<void> {
    const file = fileOf(input, deps.files);
    if (!file) return;
    if (file.size > MAX_BUNDLE_BYTES) {
      toasts.error('That file is too large to be an app');
      return;
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(await file.text());
    } catch {
      toasts.error('That file is not an app: it is not JSON');
      return;
    }
    await holdBundle(decoded, file.name, 'That file');
  }

  /**
   * Read an app, judge it, and raise the install prompt for it — from a file or a marketplace
   * listing alike, so a listing grants nothing a file would not. `source` is what the prompt names
   * it by; `what` is how a refusal refers to it.
   */
  /** `served`: a bundle this deployment ships, whose files it serves rather than the file carrying them. */
  async function holdBundle(decoded: unknown, source: string, what: string, served = false): Promise<void> {
    const read = readBundle(decoded, { servedAssets: served });
    if (!read.bundle) {
      const first = read.problems[0];
      console.warn('Not a bundle:', read.problems);
      toasts.error(`${what} is not an app this version of ${currentProductName()} can read — ${first.message}`);
      return;
    }
    const bundle = read.bundle;
    if (seedBundlePieces.some((pieces) => pieces.bundleId === bundle.id)) {
      toasts.error(`“${bundle.name}” is built into this app already`);
      return;
    }

    const judged = judgeBundle(bundle, {
      requiredBy: (schema) => moduleRegistry.requiredBy(schema),
      hasModule: (id) => moduleRegistry.has(id),
      moduleInstalled: (id) => spaceStore.installedModules().includes(id),
      moduleName: (id) => moduleRegistry.get(id)?.definition.manifest.name ?? id,
      /*
        WE's own vocabulary only. Installing writes to this agent's library, not to a space; a record
        type that clashes with something a space already has is that space's question, answered as it
        is set up. Judging it against the space on screen refused a reinstall over its own earlier
        record types, which every space's model list carries once adopted.
      */
      vocabulary: CORE_MANIFEST.entities,
      names: liveHostNames((id) => moduleRegistry.has(id)),
    });
    if (judged.refusals.length) {
      console.warn(`The app “${bundle.name}” cannot be installed:`, judged.refusals);
      toasts.error(`“${bundle.name}” cannot be installed — ${judged.refusals[0]}`);
      return;
    }

    const adds: string[] = [];
    if (judged.adds.app) adds.push(`Its own app, “${judged.adds.app}” — the chrome around every space`);
    if (judged.adds.spaceTemplates.length)
      adds.push(
        `${plural(judged.adds.spaceTemplates.length, 'space template', 'space templates')}: ${named(judged.adds.spaceTemplates)}`,
      );
    if (judged.adds.views.length)
      adds.push(`${plural(judged.adds.views.length, 'view', 'views')}: ${named(judged.adds.views)}`);
    if (judged.adds.pages.length)
      adds.push(`${plural(judged.adds.pages.length, 'page', 'pages')} of its own: ${named(judged.adds.pages)}`);
    if (judged.adds.themes.length)
      adds.push(
        judged.adds.themes.length === 1
          ? `A theme, “${judged.adds.themes[0]}”`
          : `${judged.adds.themes.length} themes: ${named(judged.adds.themes)}`,
      );
    if (judged.adds.workflows.length)
      adds.push(
        `${plural(judged.adds.workflows.length, 'workflow', 'workflows')} its records move through: ${named(judged.adds.workflows)}`,
      );
    const slots = slotNeedsOf(bundle);
    if (slots.length) adds.push(slotsSentence(slots));
    if (judged.adds.brand) adds.push(`Its own name and look: it calls itself “${judged.adds.brand}”`);
    if (judged.adds.bootScreen) adds.push('Its own sign-in screen, around the app’s password field');
    if (judged.adds.base) adds.push('Its own screens before sign-in, shown only in a build that includes this app');
    if (judged.adds.spaceGate) adds.push('Its own screen for a space you have not joined or set up yet');

    const recordTypes = judged.adds.recordTypes;
    const previous = installedList().find((entry) => entry.id === bundle.id);
    const check = await checkAuthorship(bundle);
    const authorship: InstalledAuthorship = { level: check.level, ...(check.key ? { key: check.key } : {}) };
    /*
      The install lock's question: is this the same author as the version installed? Only a signature
      by the key that signed that one says so. Anything else is a new author as far as anybody can
      show, so nothing agreed before is taken as agreed now, and the whole list is shown as new.
    */
    const newAuthor = !!previous && check.level === 'signed' && previous.authorship?.key !== check.key;
    const sameAuthor = !!previous && check.level === 'signed' && previous.authorship?.key === check.key;
    const news = sameAuthor ? whatIsNew(judged, previous.granted) : null;
    const digest = check.hash;
    /*
      Its files go into the library as their bytes, as they always have: a reference, or a URL of
      this deployment's, draws nothing for a member whose app is served from elsewhere. After the
      authorship check, which is over the file as it came.
    */
    let installable: Bundle;
    try {
      installable = await inlineBundleAssets(bundle);
    } catch (error) {
      toasts.error(`${what} could not be read whole — ${explain(error, 'one of its files is missing')}`);
      return;
    }
    setPending({
      bundle: installable,
      grant: grantOf(judged),
      digest,
      authorship,
      view: {
        name: bundle.name,
        icon: bundle.icon || 'app-window',
        version: bundle.version,
        author: bundle.author?.name ?? '',
        fileName: source,
        provenance: provenanceOf({
          fileName: source,
          author: bundle.author?.name ?? '',
          updates: previous?.version ?? '',
          check,
          newAuthor,
        }),
        updates: previous?.version ?? '',
        unchanged: !!previous?.digest && previous.digest === digest,
        newInVersion: news && {
          capabilities: news.capabilities,
          modules: news.modules.map((id) => moduleRegistry.get(id)?.definition.manifest.name ?? id),
          recordTypes: news.recordTypes,
        },
        adds,
        capabilities: judged.capabilities,
        blocked: judged.blocked,
        modulesToTurnOn: judged.modulesToTurnOn.map((module) => module.name),
        modulesNotInBuild: judged.modulesNotInBuild,
        weOnly: judged.weOnly ?? '',
        recordTypes,
        needsSpace: recordTypes.length > 0 || judged.adds.views.length > 0 || judged.adds.workflows.length > 0,
        display: bundle.display?.spaces ?? '',
      },
    });
    setPickerFor(null);
    setChosen(startingChoice());
  }

  async function confirmInstall(): Promise<void> {
    const request = pending();
    // A file the same as the one installed would rewrite everything to what it already is.
    if (!request || busy() || request.view.unchanged) return;
    // Read at the press: the list is about the app the prompt is showing, and goes on changing as
    // the spaces it ticked are set up.
    const spaces = settingUp();
    // An update also refreshes the spaces already set up for it, which nobody can tick again.
    const alreadySetUp = request.view.updates ? spaceChoices().filter((choice) => choice.done) : [];
    const { bundle, view } = request;
    // The prompt stays up, its button spinning, until the install is done: closing it at the press
    // left several seconds of writes with nothing on screen to say anything was happening.
    setBusy(true);
    try {
      const pieces = bundlePieces(bundle);
      // The themes first: a theme record is known by the id it is given, and the templates naming
      // one have to point at that.
      const written = new Map<string, string>();
      for (const theme of pieces.themes) {
        const id = await themeStore.writeLibraryTheme(theme);
        if (id) written.set(theme.id, id);
      }
      const themeRef = (id: string) => written.get(id) ?? id;
      const pointAtTheme = (template: TemplateSchema): TemplateSchema =>
        written.size
          ? {
              ...template,
              meta: {
                ...template.meta,
                ...(template.meta.themeId ? { themeId: themeRef(template.meta.themeId) } : {}),
                ...(template.meta.themeIds ? { themeIds: template.meta.themeIds.map(themeRef) } : {}),
              },
            }
          : template;
      /*
        Each piece carries the install lock — the bundle's hash and, for a signed one, its key — in its
        `source`, so a section copied into a space records there what the space installed.
      */
      const locked = (template: TemplateSchema): TemplateSchema =>
        template.source
          ? {
              ...template,
              source: {
                ...template.source,
                hash: request.digest,
                ...(request.authorship.key ? { key: request.authorship.key } : {}),
              },
            }
          : template;
      await templateStore.writeLibraryTemplates(
        [...(pieces.app ? [pieces.app] : []), ...pieces.spaceTemplates, ...pieces.views, ...pieces.pages].map(
          (template) => locked(pointAtTheme(template)),
        ),
        'bundle',
      );

      for (const id of judgeModulesToTurnOn(bundle)) await spaceStore.setModuleInstalled(id, true);

      const entry = installedEntry(pieces, {
        name: bundle.name,
        icon: view.icon,
        at: new Date(platform.now()).toISOString(),
        granted: request.grant,
        digest: request.digest,
        authorship: request.authorship,
      });
      await datasetStore.updateAgentSettings({
        installedBundles: withInstalled(installedList(), {
          ...entry,
          ...(written.size ? { themes: pieces.themes.map((theme) => themeRef(theme.id)) } : {}),
        }),
      });

      if (pieces.app) await templateStore.setAppTemplate(pieces.app.id);
      const { problems: unset, unwired } = await setUpSpaces(bundle.id, spaces);
      /*
        The views a space was set up with are copies, so without this an update reached the
        installer's own library and no one else: every other member of a space set up for the old
        version went on seeing it. Copying the views again is all an update needs — the record
        types are recognised by where they came from and left alone.
      */
      const source = sources().find((s) => s.id === bundle.id);
      for (const space of source ? alreadySetUp : []) {
        try {
          await copySectionsInto(source!, space.id);
        } catch (error) {
          unset.push(explain(error, `“${space.name}” still has the previous version`));
        }
      }

      const done = view.updates ? `“${bundle.name}” updated to ${bundle.version}` : `“${bundle.name}” installed`;
      if (!unset.length)
        toasts.success(
          spaces.length ? `${done}, and ${spacesAre(spaces)} set up for it${unwired ? ` — ${unwired}` : ''}` : done,
        );
      else toasts.error(`${done}, but ${unset[0]}`);
    } catch (error) {
      toasts.error(explain(error, `Could not install “${bundle.name}”`));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  /** Modules to turn on, asked again at the moment of confirming rather than remembered from the prompt. */
  function judgeModulesToTurnOn(bundle: Bundle): string[] {
    const ids = new Set<string>();
    for (const template of [...(bundle.app ? [bundle.app] : []), ...(bundle.templates ?? [])]) {
      for (const id of [...moduleRegistry.requiredBy(template), ...modulesNamedBy(template)]) ids.add(id);
    }
    return [...ids].filter((id) => moduleRegistry.has(id) && !spaceStore.installedModules().includes(id));
  }

  /** “Garden” is, or 3 spaces are — the subject of a sentence about what was set up. */
  const spacesAre = (spaces: readonly BundleSpaceChoice[]) =>
    spaces.length === 1 ? `“${spaces[0].name}” is` : `${spaces.length} spaces are`;

  /**
   * Set each chosen space up for a bundle, one after another. Resolves with what went wrong, a
   * sentence each, so a caller can say it once; a space that fails leaves the rest to go on.
   */
  async function setUpSpaces(
    bundleId: string,
    spaces: readonly BundleSpaceChoice[],
  ): Promise<{ problems: string[]; unwired: string }> {
    const source = sources().find((s) => s.id === bundleId);
    if (!source) return { problems: [], unwired: '' };
    const problems: string[] = [];
    const left: { space: string; slots: string[] }[] = [];
    for (const space of spaces) {
      try {
        const set = await setUpSpace(source, space.id);
        if (set.problems.length) problems.push(`“${space.name}” was not set up: ${set.problems[0]}`);
        else if (set.unwired.length) left.push({ space: space.name, slots: set.unwired });
      } catch (error) {
        problems.push(explain(error, `“${space.name}” could not be set up`));
      }
    }
    return { problems, unwired: unwiredSentence(left) };
  }

  /*
    A section switched on is a section every member is shown, so every member has to have it: an
    installed app's views are copied into the space, as a space's own templates are stored. From
    this agent's library, which holds the version they installed — so a set-up after an update, or
    the update itself, replaces the copy.
  */
  async function copySectionsInto(source: SetUpSource, spaceId: string): Promise<void> {
    if (!source.copyViews) return;
    const wanted = new Set(source.views);
    const views = templateStore
      .allTemplates()
      .filter((template) => !template._fromSpace && wanted.has(template.id ?? ''));
    if (views.length) await templateStore.writeSpaceTemplates(views, 'bundle', spaceId);
  }

  /**
   * Add a bundle's record types and workflows to one space, copy its sections in, and switch them on —
   * when the space's rules let this agent set it up for an app (`Bundle.install`). Its workflows go in
   * as the space wires the app's slots (`wireApp`); what is left unwired is said back, by slot.
   */
  async function setUpSpace(source: SetUpSource, spaceId: string): Promise<{ problems: string[]; unwired: string[] }> {
    // Judged at the press, under the rules as they stand, whatever the list offered.
    if (!(await deps.policyStore.may(spaceId, BUNDLE_INSTALL)))
      return { problems: ['this space’s rules do not let you set it up for an app'], unwired: [] };
    let unwired: string[] = [];
    // A section reading a record type the space holds under another definition would draw its
    // records as though they were this app's, so a space that refused one gets no sections either.
    const problems = await setUpForApp({
      addRecordTypes: async () =>
        source.recordTypes.length || Object.keys(source.requiredRecordTypes).length
          ? shapeStore.addRecordTypes(source.id, source.recordTypes, spaceId, source.requiredRecordTypes)
          : [],
      installWorkflows: async () => {
        // Wired before the workflows go in, so each counts what fills its slots from its first ask.
        const wiring = source.slots.length
          ? await deps.policyStore.wireApp(spaceId, { id: source.id, slots: source.slots, workflows: source.workflows })
          : { entries: [], problems: [] };
        unwired = unwiredOf(wiring.entries);
        if (wiring.problems.length) console.warn(`The slots of “${source.name}” were not wired:`, wiring.problems);
        return installBundleWorkflows(
          session.backendPorts()?.workflows,
          datasetStore.datasets().find((dataset) => dataset.id === spaceId)?.handle,
          source.workflows.map((workflow) => wiredWorkflow(workflow, wiring.entries)),
        );
      },
      finish: async () => {
        await copySectionsInto(source, spaceId);
        const views = spaceStore.spaceFeatures()[spaceId]?.views ?? [];
        const enabled = new Set(views.filter((view) => view.enabled).map((view) => view.id));
        for (const section of source.views)
          if (!enabled.has(section)) await spaceStore.setViewEnabled(section, true, spaceId);
      },
    });
    // Flows the set-up wrote into the space on screen: its list was read before them.
    if (source.workflows.length && spaceId === datasetStore.currentDataset()?.id)
      await deps.workflowStore.refreshWorkflows();
    if (problems.length) console.warn(`Not setting a space up for “${source.name}”:`, problems);
    return { problems, unwired };
  }

  function openSetUp(bundleId: string): void {
    if (!sources().some((s) => s.id === bundleId)) return;
    setPending(null);
    setPickerFor(bundleId);
    setChosen(startingChoice());
  }

  const socialDnaHere = memo(() => {
    const here = datasetStore.currentDataset()?.id;
    if (!here || !spacesYouMaySetUp().some((row) => row.id === here)) return [];
    // An entry with no bundle behind it (a deployment's starter) is what a new space begins with; there
    // is nothing to set a space that exists up for.
    return spaceStore.socialDna().flatMap((entry) => {
      const source = sources().find((s) => s.id === entry.id);
      return source ? [{ ...entry, installed: isSetUpIn(source, here) }] : [];
    });
  });

  async function addHere(bundleId: string): Promise<void> {
    openSetUp(bundleId);
    // `openSetUp` leaves a picker as it is when the bundle is gone, and confirming that one would set up
    // another app than the one asked for.
    if (pickerFor() !== bundleId) {
      toasts.error('That app is no longer available to add here.');
      return;
    }
    await confirmSetUp();
  }

  async function confirmSetUp(): Promise<void> {
    const bundleId = pickerFor();
    const source = sources().find((s) => s.id === bundleId);
    const spaces = settingUp();
    setPickerFor(null);
    if (!source || !spaces.length) return;
    setBusy(true);
    try {
      const { problems, unwired } = await setUpSpaces(source.id, spaces);
      if (problems.length) toasts.error(problems[0]);
      else toasts.success(`${spacesAre(spaces)} set up for “${source.name}”${unwired ? ` — ${unwired}` : ''}`);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Remove what an install wrote: its app, templates and theme. Never its record types — those hold the
   * records people made with it, in spaces other people share — and never its sections' place in a
   * space, which go quiet on their own once their templates are gone.
   */
  async function removeBundle(bundleId: string): Promise<void> {
    const entry = installedList().find((e) => e.id === bundleId);
    if (!entry) return;
    setBusy(true);
    try {
      for (const id of [...(entry.app ? [entry.app] : []), ...entry.templates]) await templateStore.deleteTemplate(id);
      for (const id of installedThemes(entry)) await themeStore.deleteTheme(id);
      await datasetStore.updateAgentSettings({
        installedBundles: withoutInstalled(installedList(), bundleId),
      });
      toasts.success(`“${entry.name}” removed`);
    } catch (error) {
      toasts.error(explain(error, `Could not remove “${entry.name}”`));
    } finally {
      setBusy(false);
    }
  }

  /**
   * The bundle signed by the person's key where the backend lends one (`BackendPorts.signer`), so a
   * host installing it can show who made it and hold later versions to the same key. Unsigned where
   * there is none, or the signing fails: the file still installs, as unverified, which the install
   * prompt says.
   */
  async function signedForExport(bundle: Bundle): Promise<Bundle> {
    const signer = untrack(() => deps.sessionStore.backendPorts()?.signer);
    if (!signer) return bundle;
    try {
      return await signWork(bundle, signer);
    } catch (error) {
      console.warn('The bundle could not be signed; it goes unsigned:', error);
      return bundle;
    }
  }

  async function exportSpace(): Promise<boolean> {
    const facts = untrack(() => deps.spaceFacts?.() ?? null);
    if (!facts) {
      toasts.error('Open a space to save it as an app');
      return false;
    }
    const exported = spaceToBundle(facts);
    if (!exported.bundle) {
      console.warn('The space could not be exported:', exported.problems);
      toasts.error(`“${facts.name}” could not be saved as an app — ${exported.problems[0]}`);
      return false;
    }
    const bundle = await signedForExport(exported.bundle);
    const outcome = await saveFile({
      name: `${bundle.id}.bundle.json`,
      type: 'application/json',
      content: JSON.stringify(bundle, null, 2),
    });
    if (outcome !== 'saved' && outcome !== 'downloaded') return false;
    toasts.success([`Saved “${facts.name}” as an app.`, ...exported.notes].join(' '));
    return true;
  }

  /*
    The marketplace's listings of apps, through the flow templates and themes are published with: one
    listing per slug, only its author may update it, and its pictures are uploaded before it changes.
    Installing does not go through the flow's own prompt: a listing is read out and held in the app
    install prompt, the one an app from a file waits in.
  */
  const flow = createLibraryFlow<BundleListing, never>({
    reactivity,
    toasts: toasts as Toasts,
    images: platform.images,
    now: () => platform.now(),
    entity: BundleListing as unknown as LibraryEntity<BundleListing>,
    noun: 'app',
    marketplace: () => deps.datasetStore.marketplaceDataset()?.handle,
    space: () => deps.datasetStore.currentDataset()?.handle,
    datasetOf: (id) => deps.datasetStore.datasets().find((d) => d.id === id)?.handle,
    me: () => deps.sessionStore.ownDids(),
    judge: () => ({ refused: 'An app from the marketplace is installed through the app install prompt.' }),
    apply: () => Promise.resolve(),
  });

  async function publishSpace(options: { name?: string; description?: string } = {}): Promise<boolean> {
    const facts = untrack(() => deps.spaceFacts?.() ?? null);
    if (!facts) {
      toasts.error('Open a space to share it as an app');
      return false;
    }
    /*
      The bundle carries the listing's version, as the publish below will number it, so the marketplace
      can tell an install of this publish from one of an earlier publish (and offer the update).
    */
    const marketplace = untrack(() => deps.datasetStore.marketplaceDataset()?.handle);
    const listed = marketplace
      ? await BundleListing.findOne(marketplace, { where: { slug: bundleIdOf(options.name?.trim() || facts.name) } })
      : null;
    const exported = spaceToBundle({
      ...facts,
      version: String(listed ? (listed.version || 1) + 1 : 1),
      ...(options.name?.trim() ? { name: options.name.trim() } : {}),
      ...(options.description?.trim() ? { description: options.description.trim() } : {}),
    });
    if (!exported.bundle) {
      console.warn('The space could not be exported:', exported.problems);
      toasts.error(`“${facts.name}” could not be shared as an app — ${exported.problems[0]}`);
      return false;
    }
    const bundle = await signedForExport(exported.bundle);
    return flow.publish({
      name: bundle.name,
      description: bundle.description,
      icon: bundle.icon,
      slug: bundle.id,
      /*
        The file is the bundle and when it was published: the time makes each publish a new file, which
        a store keeping files by their content needs to accept a republish of the same app. The bundle
        itself is left as it is, so its digest is what an install compares.
      */
      content: {
        bundleId: bundle.id,
        bundle: asFileField(encodeJsonFileData({ bundle, publishedAt: platform.now() }, `${bundle.id}.bundle.json`)),
      },
      screenshots: [],
    });
  }

  async function installFromMarketplace(listingId: string): Promise<void> {
    const marketplace = untrack(() => deps.datasetStore.marketplaceDataset()?.handle);
    if (!marketplace) {
      toasts.error('Marketplace not connected');
      return;
    }
    flow.setOperationLoading(`marketplace-install:${listingId}`);
    try {
      const listing = await BundleListing.findOne(marketplace, { where: { id: listingId } });
      if (!listing) {
        toasts.error('That app is no longer in the marketplace');
        return;
      }
      const file = decodeJsonFile(listing.bundle) as { bundle?: unknown } | undefined;
      await holdBundle(file?.bundle, `${listing.name}, from the marketplace`, `“${listing.name}”`);
    } finally {
      flow.setOperationLoading(null);
    }
  }

  const [exampleDetails, setExampleDetails] = signal<readonly ExampleEntry[]>([]);
  let askedForExamples = false;
  const readExamples = () => {
    if (askedForExamples) return;
    askedForExamples = true;
    loadExamples().then(setExampleDetails, (error: unknown) => {
      askedForExamples = false;
      console.warn('The examples could not be read:', error);
    });
  };

  async function installExample(exampleId: string): Promise<void> {
    flow.setOperationLoading(`example-install:${exampleId}`);
    try {
      const example = (await loadExamples()).find((e) => e.id === exampleId);
      if (!example) {
        toasts.error('That example is not in this version of the app');
        return;
      }
      await holdBundle(example.bundle, `${example.name}, one of the examples`, `“${example.name}”`, true);
    } catch (error) {
      toasts.error(explain(error, 'The example could not be read'));
    } finally {
      flow.setOperationLoading(null);
    }
  }

  const store: BundleStore = {
    pendingInstall: () => pending()?.view ?? null,
    installed,
    busy,
    spaceChoices,
    setUpPicker: () => {
      const id = pickerFor();
      const view = id ? installed().find((entry) => entry.id === id) : undefined;
      return view ? { id: view.id, name: view.name, icon: view.icon } : null;
    },
    installFromFile,
    confirmInstall,
    // Not while installing: closing then would hide the writes, not stop them.
    cancelInstall: () => {
      if (!busy()) setPending(null);
    },
    toggleSpace,
    socialDnaHere,
    addHere,
    openSetUp,
    closeSetUp: () => setPickerFor(null),
    confirmSetUp,
    removeBundle,
    exportSpace,
    publishSpace,
    installFromMarketplace,
    marketplaceLoading: flow.operationLoading,
    examples: () => exampleSummaries,
    exampleDetails: () => {
      readExamples();
      return exampleDetails();
    },
    moduleParts: catalogParts,
    installExample,
  };

  return store;
}
