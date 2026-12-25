/**
 * What `spaceStore` offers a template: the spaces the agent holds, the one on screen and how to go to
 * one, what each space runs and shows, its task states and involvements, what it extracts, what
 * people make in it, and what is unread in it.
 *
 * Several jobs over one surface. Each is a part of its own under `space/`, a factory over the
 * reactivity port; this file is the surface they are composed into — which the generated context and
 * the template surface read every `*Store` interface from — and the composition, built once by
 * `composeStores`. Two parts it builds belong to stores composed after it — the task-state workflow
 * (`workflow/taskStateWorkflow.ts`) and what the space extracts (`interpretation/extraction.ts`): each
 * reads the parts here and this surface fronts it, so it is built here and returned in `parts` for the
 * composition to hand on.
 */
import type { SocialDnaEntry } from '@shared/bundles/socialDna';
import type { AgentProfileSummary } from '@we/backend-shared';
import type { EntityWriteCheck, FileData, IdentityDomain, MutedAgent, Space } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { ResolvedView, SlotView, SpaceGate, SpaceStarter, StarterAdditions } from '@we/schema-shared';

import type { CanAgreement } from '../canAt';
import type { FirstScreen } from '../firstScreen';
import type { HostSteps } from '../invokeOperation';
import type { InvolvementTypeView } from '../involvements';
import type { SettingRow, SettingValue } from '../moduleSettings';
import type { ModuleHostServices } from '../registries/moduleHostServices';
import type { ModuleSurface } from '../registries/moduleRegistry';
import { SPACE_SETTINGS_DOCK_ID } from '../registries/shellDocks';
import type { RunStateSource } from '../runStates';
import type { SharingPickerOption } from '../sharingOptions';
import type { SignalOrder } from '../signalOrder';
import type { SpaceAppearance } from '../spaceAppearance';
import type { LocationData } from '../spaceSync';
import { isSpaceSelf } from '../spaceSync';
import type { Toasts } from '../toasts';
import type { AppDataset } from './DatasetStore';
import { createSpaceExtraction, type SpaceExtraction, type SpaceExtractionDeps } from './interpretation/extraction';
import type { SpaceAdministration } from './PolicyStore';
import type { ProfileStore } from './ProfileStore';
import type { ContentHomes } from './RecordStore';
import type { ShapeStore } from './ShapeStore';
import { settingsPageSpace, settingsShown } from './shell/views';
import type { ShellStore } from './ShellStore';
import { createSpaceContent } from './space/content';
import { createSpaceContext, type SpaceContext, type SpaceDatasets, type SpaceSession } from './space/context';
import { createSpaceDetails, type SpaceDetailsDeps } from './space/details';
import { createSpaceHolarchy, type Holarchy } from './space/holarchy';
import { createSpaceInvolvements } from './space/involvements';
import { createSpaceModules, type SpaceModulesDeps } from './space/modules';
import { createSpaceNavigation, type SpaceNavigationDeps } from './space/navigation';
import { createSpaceOnScreen } from './space/onScreen';
import { createSpaceList, type SpaceListDeps } from './space/spaces';
import { createSpaceStatus, type SpaceLogView, type SpaceSettingsSurface, type SpaceStatusView } from './space/status';
import type { SpaceSync } from './space/statusFormat';
import { createSpaceTaskStates } from './space/taskStates';
import type { LauncherRow, SpaceFeatures, SpaceInvite, SpaceRow, TaskStateView, ViewSlotRow } from './space/types';
import { createSpaceUnread } from './space/unread';
import { createSpaceVocabulary } from './space/vocabulary';
import { createSpaceWrites } from './space/writes';
import { createTaskStateWorkflow, type TaskStateWorkflow } from './workflow/taskStateWorkflow';
import type { WorkflowWatches } from './workflow/watches';

export interface SpaceStore {
  // State
  memberDids: Accessor<string[]>;
  members: Accessor<AgentProfileSummary[]>;
  spaceDefaultTemplateId: Accessor<string>;
  spaceDefaultThemeId: Accessor<string>;
  currentSpace: Accessor<Space | null>;
  /** All Space models the agent holds, across every joined dataset. */
  mySpaces: Accessor<Space[]>;
  personalSpaces: Accessor<Space[]>;
  /**
   * The person's list of spaces: every joined dataset the agent can act on, space or not, in the
   * order they keep them, with a row for joining the deployment's global space first while it is not
   * joined. What the sidebar, the home page and Settings draw. See {@link SpaceRow}. Templates read
   * it as `shell.spaces`.
   */
  spaces: Accessor<SpaceRow[]>;
  /**
   * How each joined space is reached from outside, and how sharing it is going, by dataset id. See
   * {@link SpaceInvite}. Off the rows of `spaces` and granted only to WE's own chrome, so an app
   * drawing a list of spaces is never handed the link into every one of them.
   */
  spaceInvites: Accessor<Record<string, SpaceInvite>>;
  /**
   * The sync light of each shared space, by dataset id: `synced`, `waiting` or `failed`. None for a
   * space that does not sync. From the state each dataset already carries, and the queue and errors
   * of the one space whose status is read. WE's own chrome only.
   */
  spaceSync: Accessor<Record<string, SpaceSync>>;
  /**
   * The Status section of the space `watchSpaceStatus` names: its phase, its sync state and light,
   * and its groups of `{ label, value }` rows, formatted for people. Read every 5 seconds while that
   * space's settings are open. See {@link SpaceStatusView}.
   */
  spaceStatus: Accessor<SpaceStatusView>;
  /**
   * The log of the code that syncs that space: the level shown, whether it follows (reads new lines
   * every 2 seconds), whether lines were dropped, and the lines as text: the newest 2,000, up to
   * 512 KiB of text. See {@link SpaceLogView}.
   */
  spaceLog: Accessor<SpaceLogView>;
  /**
   * Hold a watch on space `id` for a Status section now drawn on `surface`. `spaceStatus` and
   * `spaceLog` are of a held space whose settings are open on its surface, and are read only while
   * that surface is in sight.
   */
  watchSpaceStatus: (id: string, surface: SpaceSettingsSurface) => void;
  /** Release one watch on `id` from `surface`, as its Status section goes. */
  unwatchSpaceStatus: (id: string, surface: SpaceSettingsSurface) => void;
  /** Show log lines at `level` (`error`, `warn`, `info`, `debug`, `trace`) or more severe. */
  setSpaceLogLevel: (level: string) => void;
  /** Follow the log, or pause it. */
  followSpaceLog: (on: boolean) => void;
  /** Copy the log lines shown to the clipboard. */
  copySpaceLog: () => Promise<void>;
  /**
   * What WE's settings page draws for each held space beyond its row of `spaces`: its modules and
   * sections with both layers' answers, whether the interface seen there has sections, and this
   * agent's overrides, by dataset id. See {@link SpaceFeatures}.
   */
  spaceFeatures: Accessor<Record<string, SpaceFeatures>>;
  /** Keep the person's spaces in a new order, by row id — `shell.reorderSpaces`. Private to them. */
  reorderSpaces: (ids: string[]) => Promise<void>;
  /**
   * The holarchy: the person's spaces laid out as a graph, and the "inside" lines among them, by row
   * id. No space is the root. Templates read it as `shell.holarchy`. See {@link Holarchy}.
   */
  holarchy: Accessor<Holarchy>;
  /** The row ids of the spaces directly inside the space with row id `id`. */
  spacesInside: (id: string) => string[];
  /** The row ids of the spaces the space with row id `id` is directly inside. */
  spacesInsideOf: (id: string) => string[];
  /**
   * Put a space inside another, both by row id: the space's record is written into the parent's
   * dataset, so every member of the parent sees it. Rejects for a space not held, one already inside,
   * or a loop. `weApp.spaces.putSpaceInside`.
   */
  putSpaceInside: (childId: string, parentId: string) => Promise<void>;
  /** Take a space out of another, both by row id; the space itself is untouched. `weApp.spaces.takeSpaceOut`. */
  takeSpaceOut: (childId: string, parentId: string) => Promise<void>;
  /**
   * Go into a space from the holarchy: the zoom runs (`holarchy().entering` names the space), then the
   * address changes to the space and the picture fades out over its canvas. `shell.enterSpace`.
   */
  enterSpace: (id: string) => Promise<void>;
  /**
   * Show the holarchy from the space on screen, as the zoom into it played in reverse:
   * `holarchy().arriving` names the space for a moment, then clears. `shell.showHolarchy`.
   */
  showHolarchy: () => void;
  /**
   * The route points at a space the agent has not joined — settled, not merely unresolved.
   *
   * What a join gate should read. `currentDataset` being null is also true for the first frames of
   * a refresh, so gating on that flashes "Join this Space" at someone already inside.
   */
  routeSpaceUnjoined: Accessor<boolean>;
  /**
   * What stands at the address while the space there cannot be drawn: `join` for a space the agent
   * does not hold, `initialize` for a held dataset that is not a WE space, `pending` while neither is
   * settled, `null` otherwise. The host draws its gate (`core:spaceGate`) in place of the space's
   * routes for the first three; see `spaceGateFor` in `@we/schema-shared`.
   */
  spaceGate: Accessor<SpaceGate>;
  /** `/space/<segment>` for the space on screen, or empty outside one. */
  spacePath: Accessor<string>;
  creatingSpace: Accessor<boolean>;
  /**
   * The space a join is running for right now — its shared id — or `''` when none is.
   *
   * The id rather than a boolean, so a list of spaces can put the spinner on the row being joined
   * instead of on all of them. A gate, which only ever concerns one space, compares it against its
   * own route segment.
   */
  joiningSpace: Accessor<string>;
  /** That join has outlasted {@link JOIN_SLOW_AFTER_MS} and is still going — say so rather than spin. */
  joinSlow: Accessor<boolean>;
  /**
   * The last join failure — which space it was about, and what to say — or null.
   *
   * Carries the space rather than just the message so a gate can tell whether the failure is *its*
   * failure. A bare message follows the user to the next unjoined space they open and reports a
   * problem there that happened somewhere else.
   */
  joinError: Accessor<{ spaceId: string; message: string } | null>;
  /** Name/description/avatar detected from a foreign app's own model (e.g. Flux's Community),
   * for prefilling the "Initialize as WE space" gate. Null once the dataset is a WE space,
   * or if no recognized foreign model is found. */
  foreignSpacePrefill: Accessor<{ name: string; description: string; avatar: string | null } | null>;
  /** Feature modules this *space* has turned on — the community's decision, shared with every
   *  member. Falls back to everything the seed activated when the space has never decided, so
   *  spaces that predate the setting keep the chrome they had. */
  enabledModules: Accessor<string[]>;
  /**
   * The states this community's work moves through: its `TaskState` records, which a new space's
   * starter writes. Ordered by the community's own order, else by what each counts as, then by slug and
   * id. Includes withdrawn states, so a task sitting in one still resolves; use `offeredTaskStates` for
   * anything a person picks from. Empty until the vocabulary has loaded (`vocabularyLoaded`).
   * Templates read it as `vocabulary.taskStates`.
   */
  taskStates: Accessor<TaskStateView[]>;
  /** The same list without the withdrawn ones — what a picker or a new column should offer. */
  offeredTaskStates: Accessor<TaskStateView[]>;
  /**
   * The space's states, its kinds of involvement and its own record — the order — have all answered.
   * An empty list is otherwise "not answered yet".
   */
  vocabularyLoaded: Accessor<boolean>;
  /**
   * The kinds of part a person can have in a record — assigned, reviewing, going, maybe: the space's
   * `InvolvementType` records, which a new space's starter writes. Includes withdrawn kinds, so an
   * involvement somebody still holds resolves; offer `offeredInvolvementKinds` instead. Ordered by
   * what each means, then by slug and id.
   */
  involvementKinds: Accessor<InvolvementTypeView[]>;
  /** The same list without the withdrawn ones — what an assign menu or an RSVP control offers. */
  offeredInvolvementKinds: Accessor<InvolvementTypeView[]>;
  /** Feature modules this *agent* wants available anywhere. Personal; see AgentSettings.installedModules. */
  installedModules: Accessor<string[]>;
  /** Module ids the template on screen mounts components from — derived from the schema, not declared. */
  requiredModules: Accessor<string[]>;
  /** What actually renders here for this agent: registered ∩ installed ∩ enabled, less personal mutes. */
  activeModules: Accessor<string[]>;
  /** Every registered module and whether this agent wants it available anywhere — the global list. */
  /**
   * Every registered module and whether this agent wants it available anywhere — the global list.
   *
   * Includes capability-only modules, flagged `switchable: false`: they are part of what the agent
   * has, but not yet something to decide about. See `moduleSurface`.
   */
  moduleInstallSettings: Accessor<
    {
      id: string;
      name: string;
      description: string;
      icon: string;
      installed: boolean;
      surface: ModuleSurface;
      switchable: boolean;
    }[]
  >;
  /**
   * Launchers for the modules enabled here — what the module rail renders.
   *
   * `concealed` is the launcher's panel being open and out of sight: a background tab of a stack,
   * folded to its bar, or in a lane collapsed to its edge. The rail lights a button only when it is
   * not, because a lit button says "pressing me puts this away" — and pressing one whose panel is
   * concealed brings the panel into sight instead. See `launchModule`.
   */
  moduleLaunchers: Accessor<LauncherRow[]>;
  /**
   * This space's sections, resolved: which view renders at which segment, in the space's own order.
   *
   * Carries the view schemas, because the host builds the route tree out of them. What a template
   * renders a nav strip from is `viewNav`, which is this without the payload.
   */
  spaceViews: Accessor<ResolvedView[]>;
  /**
   * Every view that *could* render here, at its permanent segment — what the host builds routes from.
   *
   * Separate from {@link spaceViews} because the two change on completely different clocks: this one
   * when a view is installed, that one whenever somebody flicks a switch. Building the route table
   * from the switch was what made toggling a section rebuild the whole application.
   */
  routableViews: Accessor<ResolvedView[]>;
  /**
   * Ids of the sections the community has in this space — what a route body is gated on.
   *
   * Not the nav list: that also drops this agent's hidden ones, and hiding a section for yourself
   * must not make its URL refuse you. See `ViewGate`.
   */
  enabledViewIds: Accessor<string[]>;
  /** The same list as a nav strip reads it — one source, so routes and nav cannot disagree. */
  viewNav: Accessor<{ id: string; segment: string; label: string; icon: string; path: string }[]>;
  /**
   * The view slots of the space template on screen: each with the views that fit it and the
   * community's choice. What a switcher and the space's settings list. See `viewSlots.ts`.
   */
  viewSlots: Accessor<ViewSlotRow[]>;
  /** Every view a slot could show here — what the host expands slots with. */
  slotViewPool: Accessor<SlotView[]>;
  /**
   * How a shared space can sync, as picker entries: label, icon and a description per template, and
   * for one syncing through a server, the servers to pick from.
   */
  sharingOptions: Accessor<SharingPickerOption[]>;
  /** The sharing option publishing uses when none is chosen — one of `sharingOptions`. */
  defaultSharing: Accessor<string>;

  /**
   * The social DNAs a space can install, from the registry (`bundles/socialDna.ts`): each entry is
   * what its bundle says about itself, with what it brings counted (`includes`). Nothing filters the
   * list by what an entry holds. Pass the ticked `id`s to `createSpace`.
   */
  socialDna: Accessor<SocialDnaEntry[]>;
  /**
   * The ids of `socialDna` ticked until somebody ticks otherwise: the app in use, a space made in
   * Coasys being meant to be a Coasys space. A space is the community's, so the create dialog shows
   * them rather than applying them silently.
   */
  defaultSocialDna: Accessor<string[]>;

  // Actions
  /**
   * Create a space and resolve with its id once the local space exists — sharing a shared one
   * follows on the network, reported on `spaceInvites`. It does not navigate: the create dialog goes
   * to the space with `navigateToSpace`, and a caller making one as part of something else need not.
   *
   * `server` is the http(s) address a server sharing option syncs through, '' or absent for its
   * default. One that is not an http(s) address rejects before anything is created.
   *
   * `hue`, a whole degree from 0 to 359, is the hue the space's generated tile and cover are drawn
   * in; absent, or anything else, leaves them in the hue its id gives.
   */
  createSpace: (
    name: string,
    description: string,
    access: 'personal' | 'shared',
    discovery: 'hidden' | 'listed',
    avatarFile?: File,
    coverImageFile?: File,
    location?: LocationData | null,
    sharing?: string,
    server?: string,
    socialDna?: string[],
    hue?: number,
  ) => Promise<string | undefined>;
  /**
   * Share a space that is still local — what retries a share that failed. Uses the sharing option
   * and listing the failed attempt had. Watch `spaceInvites[uuid].sharing` for how it is going.
   */
  shareSpace: (uuid: string) => Promise<void>;
  /**
   * Join a shared dataset. `focus` defaults to true; pass false to join without navigating to it.
   *
   * Rejects when the join could not be completed, so a caller's `onSuccess` means what it says.
   */
  joinSpace: (id: string, focus?: boolean) => Promise<void>;
  initializeAsWeSpace: (name: string, description: string, avatarValue?: File | string | null) => Promise<Space>;
  /** Remove a space: clears its global-discovery listing (when authored by this agent) and
   * removes the backing dataset. */
  removeSpace: (uuid: string) => Promise<void>;
  /** Make sure a container has a board, but only once it holds a task. What extraction calls. */
  ensureBoardFor: (collectionId: string, dataset?: string) => Promise<string>;
  /**
   * DIDs this agent has muted, everywhere. Private, held in the root dataset.
   *
   * A feed filters on this before rendering — `{ $: '!(post.author in identity.mutedDids)' }`. Hiding on
   * this agent's screen only: a shared space is writable by every member, so nothing here
   * removes anything for anyone else.
   */
  mutedDids: Accessor<string[]>;
  /** Full mute records, for a settings list that wants the note as well as the DID. */
  mutedAgents: Accessor<MutedAgent[]>;
  /** Mute or unmute an agent. Positively phrased so a switch can pass `$event.detail` bare. */
  setAgentMuted: (did: string, muted: boolean, description?: string) => Promise<void>;
  /**
   * When this agent last read each node, as `{ nodeId, lastReadAt }` rows.
   *
   * An unread indicator is "latest child newer than this" — the seen-half of the standing-query
   * pattern notifications will generalise. No row means never read, so everything is unread.
   *
   * Read it with `find()` on `nodeId`; a keyed map would not be indexable by a row.
   */
  readMarkers: Accessor<{ nodeId: string; lastReadAt: string }[]>;
  /**
   * Mark a node of the space on screen read as of now. Silent on failure — a lost marker is a stale
   * dot, not an error.
   */
  markRead: (nodeId: string) => Promise<void>;
  /**
   * What the space's record stores for a picture the person chose, sized for the field; for
   * `ops.core.setSpaceImage` to write. Stores nothing itself.
   */
  prepareSpaceImage: (field: 'avatar' | 'coverImage', image: File) => Promise<FileData>;
  /**
   * What each capability that declares settings is currently set to **for this community**, as rows
   * a screen renders directly: the declaration, the resolved value, where it came from, and whether
   * something less specific has forced it.
   *
   * Built from what modules declare rather than from a list anyone maintains, so a module that adds
   * a setting gets a control with nothing to register — the step whose omission is otherwise silent.
   */
  spaceModuleSettings: Accessor<SettingRow[]>;
  /** The same, for this agent in this one space. Private, and the most specific level there is. */
  myModuleSettings: Accessor<SettingRow[]>;
  /** The same, for this agent in every space. Private, and the least specific of the personal two. */
  agentModuleSettings: Accessor<SettingRow[]>;
  /**
   * Set one of this space's module settings for this agent here. Omit `value` to withdraw the
   * opinion: clearing writes **silence**, not a value. Never written to the space, so no other member
   * sees it. The community's own answer is `core.setSpaceModuleSetting`.
   */
  setMyModuleSetting: (group: string, key: string, value?: SettingValue, spaceUuid?: string) => Promise<void>;
  /** The same, for this agent everywhere. */
  setAgentModuleSetting: (group: string, key: string, value?: SettingValue) => Promise<void>;
  /**
   * Whether a new collection here — a call, a channel — starts out interpreted as it grows. A
   * community default, copied onto each collection when it is made; see `autoInterpretFor` for the
   * answer that counts.
   */
  autoInterpret: Accessor<boolean>;
  /**
   * The records this space names by landmark, as name → id: `landmarks.canvas` is the space's canvas. A landmark
   * the space never named is simply absent.
   *
   * The host's own read, for deciding where content made on the space's canvas lives. A template
   * reads the `SpaceLandmark` records with a query instead, which every host answers.
   */
  landmarks: Accessor<Record<string, string>>;
  /** The landmarks have answered for the space on screen: an absent one means "none" rather than "not yet". */
  landmarksLoaded: Accessor<boolean>;
  /**
   * The first screen after boot is up — the Feed's first page drawn, or the screen drawn with no Feed
   * on it; see `shared/firstScreen.ts`. True from then on, and true from the start when nothing held
   * it. For a template's `when` on a read its first screen does not draw (a sidebar's list), so the
   * read starts once that screen is up rather than beside it.
   */
  firstScreenOpen: Accessor<boolean>;
  /**
   * Whether one collection — a call, a channel, the space's own — is interpreted as it grows: its own
   * answer, copied from the space's default when it was made. False until it has been read.
   */
  autoInterpretFor: (collectionId: string) => boolean;
  /**
   * Turn it on or off for one collection, for everyone in it. A call's participants decide for their
   * call; the space collection is the community's, so only somebody who administers the space can.
   */
  setAutoInterpretFor: (collectionId: string, on: boolean) => Promise<void>;
  /** Whether this agent may change what one collection extracts — see `setAutoInterpretFor`. */
  canSetInterpretationFor: (collectionId: string) => boolean;
  /**
   * Which models a new collection here starts out extracting.
   *
   * The middle of three layers: the codebase says what is a *candidate*
   * (`recordStore.interpretable`), this says which of them a new conversation begins with, and
   * each collection then holds its own list, which its participants change. Always intersected with
   * the candidates, so a model since deleted cannot reach a pass and fail it.
   *
   * A community decision, readable by every member; written by `core.setSpaceInterpretation`. Unset
   * falls back to the two classes that were hardcoded before the setting existed, so nothing regresses.
   */
  interpretationTargets: Accessor<string[]>;
  /** Turn a module on or off for this agent everywhere. */
  setModuleInstalled: (moduleId: string, installed: boolean) => Promise<void>;
  /** Show or hide a module for this agent in one space. Private to this agent. */
  setModuleVisible: (moduleId: string, visible: boolean, spaceUuid?: string) => Promise<void>;
  /**
   * Add or remove a section from a space named by its dataset id — `core.setViewEnabled`, for host
   * code that holds a dataset id rather than the space's record (a new space, an app's install). The
   * community's decision: every member sees it.
   */
  setViewEnabled: (viewId: string, enabled: boolean, spaceUuid?: string) => Promise<void>;
  /** Turn on for a whole space the modules an app put into it needs, by dataset id — host code only. */
  enableModules: (moduleIds: readonly string[], spaceUuid: string) => Promise<void>;
  /**
   * Record that a space was set up for an app or kit (`Space.bundles`), by dataset id, and list its views
   * that fill a part of the space in the space's list — host code only.
   */
  noteBundle: (bundleId: string, spaceUuid: string, viewIds?: readonly string[]) => Promise<void>;
  /**
   * The records of an app's starting kit a space does not have, and adding them, by dataset id — host
   * code only. Never its settings, rules or roles, which are the community's once a space exists.
   */
  missingFromKit: (
    starter: SpaceStarter,
    spaceUuid: string,
    options?: StarterAdditions,
  ) => Promise<SpaceStarter | null>;
  addKit: (starter: SpaceStarter, spaceUuid: string, options?: StarterAdditions) => Promise<void>;
  /**
   * What everybody opens a space to, by dataset id: its template, its theme and the sections it shows,
   * in order, every other section switched off. For host code setting a space up; each part is the
   * operation a template would invoke.
   */
  setSpaceLook: (look: { template?: string; theme?: string; views?: string[] }, spaceUuid: string) => Promise<void>;
  /** Set the whole section order at once, by dataset id — `core.reorderViews`, for host code as above. */
  reorderViews: (viewIds: string[], spaceUuid?: string) => Promise<void>;
  /** Show or hide a section for this agent in one space. Private to this agent. */
  setViewVisible: (viewId: string, visible: boolean, spaceUuid?: string) => Promise<void>;
  launchModule: (moduleId: string) => void;
  /**
   * The name of the workflow kept from this space's task states, where they ask for agreement — some
   * state needs more than one approval, names whose approval counts, or asks for something to be there
   * first — and the host has workflows; nothing otherwise. Where there is one, a card dragged into such
   * a state waits rather than moving, and the board shows what it is waiting on.
   */
  taskFlow: Accessor<string | undefined>;
  /**
   * The workflows this space has put away, by name (`Space.archivedWorkflows`). An archived workflow keeps its
   * records, which still show and can still finish, but is not offered for starting on anything new.
   */
  archivedWorkflows: Accessor<string[]>;
  /**
   * For a record in the space on screen, the agreement its kind's state field is held to: the field,
   * what the host knows of which states ask for agreement, and where the workflow is known to have the
   * record. Undefined for a kind with no state field. What the write check judges a write of the state
   * by, lent to `canAt()` so it says which states an edit may not set.
   */
  taskAgreement: (entity: string, record: string) => CanAgreement | undefined;
  /**
   * Where every read of the space on screen fills a governed record's state from: its run in the
   * space's task workflow, which a task's moves go through once any state asks for agreement. The host
   * lays it over the reads a template makes (`runStates.ts`); never a template's to read.
   */
  runStates: RunStateSource;
  navigateToSpace: (spaceId: string, view?: string) => Promise<void>;
  openRecordRef: (ref: string) => Promise<void>;
  /** By record id, the order its reaction types were held in on a press, until the address changes. */
  reactionOrders: Accessor<Record<string, string[]>>;
  /** Hold the order a record's reaction types are drawn in now. See `signalOrder.ts`. */
  holdReactionOrder: (record: string, ids: string[]) => void;
  /** Copy a space's share link to the clipboard. No-op for a space that has none. */
  copyShareLink: (uuid: string) => Promise<void>;
  /** Copy a guest invite link — auto-creates account, auto-joins the space. No-op without a host. */
  copyGuestLink: (uuid: string) => Promise<void>;
  // Boot wiring (used by the boot controller, not by schemas)
  /**
   * Read the Space record of every space the agent holds, for the sidebar and the spaces list, from
   * now on as the dataset list changes. Resolves once each has answered.
   */
  loadSpaces: () => Promise<void>;
  /**
   * Start what opening the space at this address needs — its templates, and its Space record ahead
   * of the other spaces' — for a boot that is about to open it. Resolves when that record has
   * answered, at once for an address that is not a space among these datasets.
   */
  prepareSpaceAt: (path: string, datasets: readonly AppDataset[]) => Promise<void>;

  // Testing
}

/**
 * The pieces of host state the space store writes and the host's surfaces draw from — each one the
 * app keeps a single copy of, made over the same reactivity port as the stores.
 */
export interface SpaceHostState {
  /** The order each record's reactions were held in on a press, forgotten with the address. */
  signalOrder: SignalOrder;
}

/** What the space store is built from: the port, and what it reads and lends of the stores before it. */
export interface SpaceStoreDeps {
  reactivity: ReactivityPort;
  platform: SpaceContext['platform'];
  toasts: Toasts;
  firstScreen: Pick<FirstScreen, 'open' | 'whenOpen'>;
  sessionStore: SpaceSession;
  datasetStore: SpaceDatasets;
  /** How the composition runs declared operations, and the predictions its reads hold. */
  operations: SpaceContext['operations'];
  profileStore: SpaceDetailsDeps['profileStore'] & Pick<ProfileStore, 'didsOf'>;
  routeStore: SpaceListDeps['routeStore'] & SpaceNavigationDeps['routeStore'];
  shapeStore: SpaceListDeps['shapeStore'] &
    SpaceExtractionDeps['shapeStore'] &
    Partial<Pick<ShapeStore, 'spaceDefined'>>;
  /** The kinds an interpretation pass may write here, which extraction offers. */
  recordStore: SpaceExtractionDeps['recordStore'];
  shellStore: SpaceNavigationDeps['shellStore'] & Pick<ShellStore, 'spaceSettingsOpen' | 'viewRoute'>;
  layoutStore: SpaceModulesDeps['layoutStore'];
  templateStore: SpaceListDeps['templateStore'] &
    SpaceNavigationDeps['templateStore'] &
    SpaceModulesDeps['templateStore'];
  host: SpaceHostState;
  /** The composition's one watch per workflow, which the space's task-state workflow watches through. */
  workflowWatches: Pick<WorkflowWatches, 'hold' | 'views'>;
  /** Who administers each space: the policy store's answer, lent once it is built. */
  administration: Accessor<SpaceAdministration | undefined>;
}

/**
 * What the space store lends stores composed before it, which cannot read it, and the registries
 * below every store: handed over by the composition (`wireHost`), so every late binding is written
 * in that one place.
 */
export interface SpaceStoreLends {
  /** The spaces' records and this agent's overrides, for the template and theme stores. */
  appearance: SpaceAppearance;
  /** The modules this agent has installed, for the app store's switcher. */
  installedModules: Accessor<string[]>;
  /** Which dataset is on screen, for the shell's instances bound to one. */
  datasetOnScreen: (datasetId: string) => boolean;
  /** Which modules' chrome is live here, for the shell's docks. */
  moduleGate: (moduleId: string) => boolean;
  /** The vocabularies this community owns, for the record layer's pickers. */
  vocabularies: (vocabulary: string) => string[] | undefined;
  /** Where content made on a canvas, or with no other home, lives — for the record store. */
  contentHomes: ContentHomes;
  /** The id of the space on screen's own record, '' when there is none — for the record store. */
  spaceRecord: () => string;
  /** What each module's settings resolve to here, for the module registry. */
  moduleSettings: (group: string) => Record<string, SettingValue>;
  /** What the space lends modules: where the agent is, a board's hook, and keeping a suggestion that asks for agreement. */
  moduleHostServices: ModuleHostServices;
  /**
   * The agreement the space's task states ask for, as a rule of the write check: the composition puts
   * it after the policy store's own (`composeWriteCheck`) and registers the one check every backend asks.
   */
  agreementCheck: EntityWriteCheck;
  /** Takes how a new space is set up for an installed design: the bundle store's, composed after this one. */
  provideDesignSetUp: (setUp: (bundleId: string, spaceId: string) => Promise<string[]>) => unknown;
  /** How a dataset's identity domain is found, for the operations that derive ids within it. */
  identityDomain: (dataset: unknown) => Promise<IdentityDomain>;
  /**
   * The host's work around an operation, by its name, for the composition's invocation adapter: what
   * only this host can do before or after it, done whoever invokes it — see `invokeOperation.ts`.
   */
  hostSteps: Record<string, HostSteps>;
}

/**
 * Parts of stores composed after this one that the space store builds, because they read its parts
 * and its members front them. The composition hands each to the store it belongs to.
 */
export interface SpaceStoreParts {
  /** The space's task states as a workflow — the workflow store's part, see `workflow/taskStateWorkflow.ts`. */
  taskWorkflow: TaskStateWorkflow;
  /** What the space extracts — the interpretation store's part, see `interpretation/extraction.ts`. */
  extraction: SpaceExtraction;
}

/** The space store, what it lends, and the parts it builds for the stores after it. */
export interface SpaceStoreWithLends {
  store: SpaceStore;
  lends: SpaceStoreLends;
  parts: SpaceStoreParts;
}

/*
  The parts, in the order they are built: the spaces held, how a setting on a space is written, where
  the agent is, who stands where, what a space runs and shows, what it extracts, its task states and
  the workflow over them, who is on what, what is unread, what people make, and the space's own
  record. Each is handed what it
  reads of the ones before. A part reaches a later one only through a function it calls after the
  store is built — never while it is being built, so no part reads one that does not exist yet,
  whichever port runs the effects.
*/
export function createSpaceStore(deps: SpaceStoreDeps): SpaceStoreWithLends {
  const {
    reactivity,
    platform,
    toasts,
    firstScreen,
    sessionStore: session,
    datasetStore,
    profileStore,
    routeStore,
    shapeStore,
    shellStore,
    templateStore,
    host,
  } = deps;
  const ctx = createSpaceContext({
    reactivity,
    platform,
    toasts,
    firstScreen,
    sessionStore: session,
    datasetStore,
    operations: deps.operations,
  });

  /*
    The parts are built in the order they read each other, each taking the narrowest slice of the
    parts before it, so nothing reaches a part that does not exist yet. One need points backwards —
    the spaces list turning on a new space's sections (the modules part's switch) — and it is lent
    explicitly with a `provide*` call once the later part is built.
  */

  // The spaces this agent holds. First: every other part reads the records it holds.
  const spaces = createSpaceList({ ...ctx, routeStore, templateStore, shapeStore });

  // The space on screen, which navigation fills from the live read and most parts only read.
  const onScreen = createSpaceOnScreen(reactivity);

  // How a setting on a space record is written and shown, over the live read while it is saving.
  const writes = createSpaceWrites(ctx);

  // What each space runs and shows, and this agent's own choices about each.
  const modules = createSpaceModules({
    ...ctx,
    templateStore,
    layoutStore: deps.layoutStore,
    spaces,
    onScreen,
    writes,
  });
  spaces.provideViewSwitch((viewId, spaceId) => modules.members.setViewEnabled(viewId, true, spaceId));
  spaces.provideBundleNote((bundleId, spaceId, viewIds) => modules.members.noteBundle(bundleId, spaceId, viewIds));

  /*
    Who administers each space is the policy store's answer, and it is built after this store, over
    the spaces here: lent once it is, and false (or, for a row, not yet known) until then.
  */
  const canAdministerSpace = (datasetId: string) => deps.administration()?.canAdministerSpace(datasetId) ?? null;
  const canAdministerCurrentSpace = () => deps.administration()?.canAdministerCurrentSpace() ?? false;
  const administersCurrentSpace = () => deps.administration()?.administersCurrentSpace() ?? false;

  /*
    The person's list of spaces: a row per joined dataset in their order, its columns answered by each
    job — whether this agent administers the space (the policy store's answer), what it runs and shows and this agent's
    own choices about it (the modules part). A plain list, rebuilt whenever anything in it changes.
    What keeps a row's mount — a half-typed name, the settings page's scroll — is the renderer, which
    keeps the rows of a list by `id`; each row's is its dataset's.
  */
  const spaceRows = reactivity.memo<SpaceRow[]>(() =>
    spaces.spaceRows((id, space) => ({ canAdminister: space ? canAdministerSpace(id) : false })),
  );
  /*
    What WE's settings page draws for each held space beyond the row — its modules and sections, and
    this agent's overrides — by the row's id, so the row carries exactly the contract's fields.
  */
  const spaceFeatures = reactivity.memo<Record<string, SpaceFeatures>>(() => {
    const out: Record<string, SpaceFeatures> = {};
    for (const ds of datasetStore.datasets()) {
      const space = spaces.members.mySpaces().find((s) => isSpaceSelf(s, ds));
      out[ds.id] = modules.listColumns(ds.id, space);
    }
    return out;
  });

  // Where the agent is, and the sections and structure of the space it is in.
  const navigation = createSpaceNavigation({
    ...ctx,
    routeStore,
    templateStore,
    shellStore,
    spaces,
    spaceRows,
    onScreen,
    modules,
  });
  // A join's move into the space it joined — see `focusJoined` in the spaces part.
  spaces.provideSpaceFocus((datasetId) => navigation.members.navigateToSpace(datasetId));

  /*
    What each space extracts, and the extraction runtime modules reach — the interpretation store's
    part, built here because it reads the parts above and the members it fronts are `spaceStore`'s.
    Returned, and handed to the interpretation store by the composition.
  */
  const extraction = createSpaceExtraction({
    ...ctx,
    shapeStore,
    recordStore: deps.recordStore,
    navigation,
    spaces,
    canAdministerCurrentSpace,
  });

  // The words the space has for its work — its task states and kinds of involvement — read live and ordered.
  const vocabulary = createSpaceVocabulary(ctx);

  // The host's work around the task states: what extraction is told, and what their operations are handed.
  const taskStates = createSpaceTaskStates({ ...ctx, vocabulary });

  /*
    The workflow that counts agreement between them — the workflow store's part, built here because it
    compiles this space's states, the boards below draw through it, and the members it fronts are
    `spaceStore`'s. Returned, and handed to the workflow store by the composition.
  */
  const taskWorkflow = createTaskStateWorkflow({
    ...ctx,
    currentSpace: onScreen.currentSpace,
    taskStates: vocabulary.taskStates,
    taskStatesRead: vocabulary.taskStatesRead,
    shapes: shapeStore.spaceDefined,
    administersCurrentSpace,
    watches: deps.workflowWatches,
  });

  // Who is on what in each space, and what each person gave.
  const involvements = createSpaceInvolvements({
    ...ctx,
    signalOrder: host.signalOrder,
    routeStore,
  });

  // What is new to this agent in each space, and who it has muted.
  const unread = createSpaceUnread({ ...ctx, persons: profileStore });

  // What people make in each space: posts, boards and files, and where content with no other home lives.
  const content = createSpaceContent({
    ...ctx,
    navigation,
    vocabulary,
  });

  // Each space's own record — its picture, name and place, defaults, thread mode — and its members.
  const details = createSpaceDetails({ ...ctx, profileStore, onScreen });

  // How sync of each shared space is going, and the Status section of the one whose settings are open.
  const status = createSpaceStatus({
    ...ctx,
    settingsOpenFor: (surface) => {
      if (surface === 'page') return settingsPageSpace(shellStore);
      return shellStore.spaceSettingsOpen() ? (datasetStore.currentDataset()?.id ?? null) : null;
    },
    // The docked panel stays mounted while it is folded, put away, behind another tab or under an
    // overlay (the Settings page included), so it is asked what is drawn of it.
    panelInSight: () => {
      const panel = deps.layoutStore.dockGeometry()[SPACE_SETTINGS_DOCK_ID];
      if (shellStore.activeView() || !panel?.edge) return false;
      return !panel.hidden && !panel.collapsed && !panel.stowed && !panel.awayFaded;
    },
    settingsViewOpen: () => settingsShown(shellStore),
  });

  /*
    The template and theme stores are composed before this one and cannot read it — the appearance
    part they share is lent the spaces' records and this agent's overrides, which it resolves which
    template and theme apply from (see `appearance.ts`). The overrides are this agent's own, written to the root dataset.
    Returned, and handed over by `composeStores`.
  */
  const appearance: SpaceAppearance = {
    spaces: spaces.members.mySpaces,
    spaceFor: spaces.spaceForUuid,
    overrideFor: modules.overrideFor,
    setOverride: (uuid, which, id) =>
      which === 'template'
        ? modules.writeSpacePreference('setSpaceTemplateOverride', uuid, { template: id })
        : modules.writeSpacePreference('setSpaceThemeOverride', uuid, { theme: id }),
  };
  const holarchy = createSpaceHolarchy({
    ...ctx,
    spaceRows,
    mySpaces: spaces.members.mySpaces,
    navigateToSpace: (id) => navigation.members.navigateToSpace(id),
  });
  const store: SpaceStore = {
    ...spaces.members,
    ...navigation.members,
    ...holarchy.members,
    ...modules.members,
    ...extraction.members,
    ...vocabulary.members,
    ...taskWorkflow.members,
    ...involvements.members,
    ...unread.members,
    ...content.members,
    ...details.members,
    ...status.members,
    spaces: spaceRows,
    spaceFeatures,
    reorderSpaces: (ids) =>
      datasetStore.reorderDatasets(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []),
    firstScreenOpen: () => firstScreen.open(),
  };
  return {
    store,
    lends: {
      appearance,
      installedModules: modules.installedModules,
      datasetOnScreen: navigation.datasetOnScreen,
      moduleGate: modules.moduleGate,
      vocabularies: vocabulary.vocabularies,
      contentHomes: content.contentHomes,
      spaceRecord: () => onScreen.currentSpace()?.id ?? '',
      moduleSettings: modules.moduleSettings,
      moduleHostServices: {
        ...navigation.moduleHostServices,
        ...content.moduleHostServices,
        ...taskWorkflow.moduleHostServices,
      },
      agreementCheck: taskWorkflow.agreementCheck,
      provideDesignSetUp: spaces.provideDesignSetUp,
      identityDomain: spaces.identityDomain,
      // Each operation's host work is one part's: the part holding what the work reads.
      hostSteps: {
        ...modules.hostSteps,
        ...extraction.hostSteps,
        ...taskStates.hostSteps,
        ...taskWorkflow.hostSteps,
        ...content.hostSteps,
        ...details.hostSteps,
      },
    },
    parts: { taskWorkflow, extraction },
  };
}
