/**
 * The spaces this agent holds: the list and the sidebar's rows, making a space, sharing one, joining
 * one, and leaving one. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * It holds `mySpaces`, the record of each space the agent has, which every other part reads. The
 * records are one read across the datasets the agent holds (`readAcross`), each dataset answering
 * for itself: the space on screen is followed live — the same subscription the navigation part's
 * read of it is — and every other space is read once, and again when this agent's own write to its
 * record lands. Either way this agent's operations are drawn on the rows from the moment they are
 * invoked, by the one mechanism every read draws them with. Somebody else's change to a space not on
 * screen arrives when that space is next on screen.
 */
import type {
  AcrossPartSpec,
  AcrossResult,
  DatasetHandle,
  DatasetRef,
  EntityStatic,
  RecordInstance,
} from '@we/backend-shared';
import { isRecordExists, parseServerUrl, readAcross, trace } from '@we/backend-shared';
import { refreshComposition } from '@we/block-shared';
import {
  compressImageToFileData,
  type DatasetProxy,
  dataURIToFileData,
  type FileData,
  getEntityForDataset,
  type IdentityDomain,
  identityIdOf,
  LocationBlock,
  predictedOnce,
  type PredictedWrite,
  Space,
} from '@we/entities';
import type { LivePage, LiveQuery } from '@we/query';
import {
  applyStarterRecords,
  linkSpaceRelations,
  type SpaceStarter,
  splitStarter,
  type StarterAdditions,
  starterMissingFrom,
  starterSettings,
} from '@we/schema-shared';

import { readInstalledBundles } from '../../bundles/installedBundles';
import { installBundleWorkflows } from '../../bundles/installWorkflows';
import { setUpForApp } from '../../bundles/setUpForApp';
import {
  defaultSocialDna,
  leadingStarter,
  type SocialDna,
  socialDnaEntry,
  type SocialDnaFacts,
  socialDnaList,
} from '../../bundles/socialDna';
import { datasetAddressedBy, datasetOfHandle, handleDatasetId } from '../../datasetIdentity';
import { distinctSignal, updatingSignal } from '../../distinctSignal';
import { buildGuestLink } from '../../guestLink';
import { datasetsHoldingSpace, followInParents } from '../../holarchy';
import { hostSlot } from '../../hostSlot';
import { spaceOrder } from '../../kernels/spaceOrder';
import { reportModuleRefusal } from '../../moduleSchemaRefusal';
import { moduleRegistry } from '../../registries/moduleRegistry';
import { seedBundlePieces } from '../../registries/seedBundles';
import { getSeed } from '../../seedRegistry';
import { type SharingPickerOption, sharingPickerOptions } from '../../sharingOptions';
import { writeSpaceLandmark } from '../../spaceLandmarks';
import {
  giveSpaceAddress,
  isHue,
  isSpaceAwaitingRecord,
  isSpaceSelf,
  type LocationData,
  removeSpaceFromParent,
  spaceRootIn,
  spaceRowQuery,
  spaceSelfWhere,
  type SpaceSyncOptions,
  syncSpaceToParent,
  withFields,
  withSpaceAddress,
} from '../../spaceSync';
import { isSystemDataset } from '../../systemDatasets';
import type { AppDataset } from '../DatasetStore';
import { writeStartingPolicy } from '../policy/policy';
import { writeAdminGrant } from '../policy/roles';
import type { RouteStore } from '../RouteStore';
import type { ShapeStore } from '../ShapeStore';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceDataset, TemplateStore } from '../TemplateStore';
import type { SpaceContext } from './context';
import {
  datasetAnswersTo,
  JOIN_RECOVERY_FIRST_POLL_MS,
  JOIN_RECOVERY_MAX_POLL_MS,
  JOIN_RECOVERY_WINDOW_MS,
  JOIN_SLOW_AFTER_MS,
  joinErrorMessage,
  joinTargetOf,
  sharedIdOf,
  transportGaveUp,
} from './joining';
import type { ShareTask, SpaceInput, SpaceInvite, SpaceRow } from './types';

/**
 * Longest edge of a space avatar, in px. The counterpart to `PROFILE_AVATAR_PX` in ProfileStore,
 * for the same reason: `compressImageToFileData` scales to a proportion of the original, which is
 * no bound at all, and a space avatar renders in the sidebar and headers at a few dozen pixels.
 *
 * Cover images are deliberately left uncapped — they render full-bleed, so a ceiling sized for an
 * avatar would visibly soften them.
 */
export const SPACE_AVATAR_PX = 512;

/** The columns of a row of the list of spaces that other jobs answer — see `spaceRows`. */
export type SpaceRowDetails = Pick<SpaceRow, 'canAdminister'>;

/** The pauses an identity create waits through for a space's own record that has not arrived: 3 s in all. */
const DOMAIN_ARRIVAL_WAITS_MS = [200, 400, 800, 1600];

export interface SpaceListDeps extends SpaceContext {
  routeStore: Pick<RouteStore, 'segments' | 'navigate'>;
  templateStore: Pick<TemplateStore, 'appTemplate' | 'preloadSpaceTemplates' | 'forkIntoSpace'>;
  shapeStore: Pick<ShapeStore, 'addRecordTypes'>;
}

export function createSpaceList(deps: SpaceListDeps) {
  const {
    reactivity,
    platform,
    toasts,
    firstScreen,
    sessionStore: session,
    datasetStore,
    routeStore,
    templateStore,
    shapeStore,
    runCore,
  } = deps;
  const { memo, effect, untrack, batch, onCleanup } = reactivity;

  /*
    Turning a section on in a new space, for the sections its app brings. The modules part decides
    what a section switch writes, and it reads the spaces this part holds — so it is built after
    this one and lends the switch back through `provideViewSwitch`, reached only at a create press.
  */
  const viewSwitch = hostSlot<(viewId: string, spaceId: string) => Promise<void>>();
  /** The same, for recording what the space was set up for: `modules.noteBundle`. */
  const bundleNote = hostSlot<(bundleId: string, spaceId: string, viewIds: readonly string[]) => Promise<void>>();

  /*
    Setting a new space up for a design this agent installed, answering with what did not go in. The
    bundle store's, which is composed after this one, so the composition lends it back.
  */
  const designSetUp = hostSlot<(bundleId: string, spaceId: string) => Promise<string[]>>();

  /*
    Going to a space, which the navigation part does — built after this one, so lent back through
    `provideSpaceFocus`. A join with `focus` uses it: switching the dataset alone leaves an app whose
    address names the space (Coasys's) drawing the old space's page around the new one.
  */
  const spaceFocus = hostSlot<(datasetId: string) => Promise<void>>();

  /**
   * Bring a joined space on screen. Where the address already names it — the space gate, which joins
   * from the space's own address — the dataset is switched and the address kept, with whatever page
   * and query it carries; anywhere else it is a move into the space, as a sidebar click is.
   */
  async function focusJoined(dataset: { id: string; sharedId?: string; sharedUri?: string }): Promise<void> {
    const segs = routeStore.segments();
    const addressed = segs[0] === 'space' && Boolean(segs[1]) && datasetAnswersTo(dataset, segs[1]);
    const go = spaceFocus.get();
    if (go && !addressed) return go(dataset.id);
    await datasetStore.switchDataset(dataset.id);
  }

  /*
    ── The records ──────────────────────────────────────────────────────────────────────────────

    One part per dataset the agent holds that could be a space — never a system dataset, which holds
    no Space record and has no schema for one. A part asks for the dataset's own record
    (`spaceRowQuery`, the one spelling of that question). The space on screen's part is followed
    live: it is the same pooled subscription as the navigation part's read of it, so it costs
    nothing more. Every other part is read once, and again when `refresh` fires for it: when this
    agent's own write to that record lands, and when the record was repaired. Read once or followed,
    each part is drawn with this agent's operations through the predictions every read draws, so a
    rename shows on the list from the moment it is invoked, and the read after it lands retires it.

    The parts wait for the first screen (`loadSpaces`), as the sidebar's other reads do, except the
    space on screen's and the space a boot is about to open (`prepareSpaceAt`), whose record the
    first screen reads.
  */
  const [listingAll, setListingAll] = distinctSignal(reactivity, false);
  const [opening, setOpening] = reactivity.signal<AppDataset | null>(null);
  const [answers, setAnswers] = reactivity.signal<AcrossResult<Space>>({ rows: {}, listed: {}, failed: {} });

  /** Who wants a part read again, by its key: the once read's own watch (`predictedOnce`'s trigger). */
  const refreshers = new Map<string, Set<() => void>>();
  const refreshTrigger =
    (key: string) =>
    (onChange: () => void): (() => void) => {
      const set = refreshers.get(key) ?? new Set();
      refreshers.set(key, set);
      set.add(onChange);
      return () => void set.delete(onChange);
    };
  /** Read one part again, if it is read once; a followed part already has whatever changed. */
  const refresh = (key: string) => {
    for (const onChange of [...(refreshers.get(key) ?? [])]) onChange();
  };

  const across = readAcross<Space>((part): LiveQuery<LivePage<Space>> =>
    part.live
      ? Space.query(part.dataset, part.options)
      : predictedOnce<Space>(part.entity, part.dataset, part.options, refreshTrigger(part.key)),
  );
  onCleanup(across.subscribe((snapshot) => snapshot.data && setAnswers(snapshot.data)));
  onCleanup(() => across.dispose());

  /** The datasets whose records are read, by key, as they were last set. */
  let partDatasets = new Map<string, AppDataset>();
  effect(() => {
    // Nothing is read for a session that has ended, nor before there is a backend to read.
    if (session.bootState() === 'login' || !session.backendPorts()) {
      partDatasets = new Map();
      across.setParts([]);
      return;
    }
    const current = datasetStore.currentDataset();
    const weSpace = datasetStore.isWeSpace();
    const system = new Set(datasetStore.systemDatasetUuids());
    const candidates = [...(listingAll() ? datasetStore.datasets() : []), opening(), current].filter(
      (ds): ds is AppDataset => Boolean(ds) && !isSystemDataset(ds!.name) && !system.has(ds!.id),
    );
    const byKey = new Map(candidates.map((ds) => [ds.id, ds]));
    // A dataset left since the boot named it is not read on its account.
    if (datasetStore.datasetsLoaded()) {
      const held = new Set(datasetStore.datasets().map((ds) => ds.id));
      for (const key of [...byKey.keys()]) if (key !== current?.id && !held.has(key)) byKey.delete(key);
    }
    partDatasets = byKey;
    const parts: AcrossPartSpec[] = [...byKey.values()].map((ds) => ({
      key: ds.id,
      dataset: ds.handle,
      entity: 'Space',
      options: spaceRowQuery(ds),
      live: ds.id === current?.id && weSpace,
    }));
    untrack(() => across.setParts(parts));
  });

  /** Whether a dataset's part has answered, with its record or without one, or could not be read. */
  const answered = (key: string) => Boolean(answers().listed[key] || answers().failed[key] !== undefined);

  /** Resolve once `test` holds, as the parts answer, or the session has ended. */
  function whenParts(test: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const done = () => session.bootState() === 'login' || test();
      let settled = false;
      let stop: (() => void) | undefined;
      const check = () => {
        if (settled || !untrack(done)) return;
        settled = true;
        stop?.();
        resolve();
      };
      stop = across.subscribe(check);
      if (settled) stop();
      else check();
    });
  }

  /** Resolve once every key `keys()` names has answered. */
  const whenAnswered = (keys: () => readonly string[]) => whenParts(() => keys().every(answered));

  /**
   * Resolve once the list holds the record of dataset `id` as that dataset now names itself — after
   * it was given an address, its part asks for the record by that address — or the part could not
   * be read, or the dataset is not one the list reads.
   */
  const whenListed = (id: string) =>
    whenParts(() => {
      const ds = datasetStore.datasets().find((d) => d.id === id);
      return !ds || !partDatasets.has(id) || Boolean(listedRow(ds)) || answers().failed[id] !== undefined;
    });

  /** The record a dataset's part last answered with, or undefined before it has, or for none. */
  const listedRow = (ds: AppDataset): Space | undefined => {
    const result = answers();
    return result.listed[ds.id] ? result.rows[ds.id]?.find((space) => isSpaceSelf(space, ds)) : undefined;
  };

  /** When a record was made, as a number to order by, whichever way the backend stamps it. */
  const madeAt = (space: Space): number => {
    const at = space.createdAt;
    return typeof at === 'number' ? at : Date.parse(String(at)) || Number(at) || 0;
  };

  /** Each listed part's record, oldest space first. */
  const mySpaces = memo<Space[]>(() => {
    const result = answers();
    return Object.keys(result.rows)
      .filter((key) => result.listed[key])
      .map((key) => result.rows[key][0])
      .filter((space): space is Space => Boolean(space))
      .sort((a, b) => madeAt(a) - madeAt(b));
  });

  /*
    A shared space listed with no record answering to its address. Either it has not synced yet, or
    it is the creator's own record, which the app stopped before giving the address it was shared
    at: that one is found by its local id, given the address — crash recovery, not old data — and
    its part read again. Asked once per dataset handle.
  */
  const repaired = new WeakSet<object>();
  effect(() => {
    const result = answers();
    for (const [key, rows] of Object.entries(result.rows)) {
      const ds = partDatasets.get(key);
      if (!ds?.sharedId || !result.listed[key] || rows.length || repaired.has(ds.handle as object)) continue;
      repaired.add(ds.handle as object);
      void Space.findOne(ds.handle, { where: { uuid: ds.id } })
        .catch(() => null)
        .then(async (own) => {
          if (!own) return;
          await giveSpaceAddress(ds, own);
          refresh(key);
        });
    }
  });

  /*
    This agent's own write to a space's record, once it has landed: the part read once is read again,
    so the read that carries the write is the one that stops drawing it. A listed space whose words or
    picture changed is listed again as it now reads.
  */
  const landedSeen = new Set<string>();
  /** The datasets a create press is still making into spaces: listed by the press, if at all. */
  const making = new Set<string>();
  const spaceWrites = (writes: readonly PredictedWrite[]) =>
    writes.filter(
      (w): w is Extract<PredictedWrite, { kind: 'edit' | 'create' }> =>
        (w.kind === 'edit' || w.kind === 'create') && w.entity === 'Space',
    );
  onCleanup(
    deps.operations.predictions.onChange(() => {
      const present = new Set<string>();
      for (const [key, ds] of partDatasets) {
        for (const prediction of deps.operations.predictions.for(ds.handle)) {
          present.add(prediction.invocationId);
          if (!prediction.landed || landedSeen.has(prediction.invocationId)) continue;
          const written = spaceWrites(prediction.writes);
          if (!written.length) continue;
          landedSeen.add(prediction.invocationId);
          refresh(key);
          /*
            A change to a listed space is listed again; a space just made, or being shared, is listed
            by its maker, once it has the address it is listed under.
          */
          const edits = written.filter((w) => w.kind === 'edit');
          if (!edits.length || making.has(key) || untrack(shares)[key]) continue;
          const space = untrack(() => listedRow(ds));
          const fields = Object.assign({}, ...edits.map((w) => w.fields)) as Partial<Space>;
          if (space && (fields.discovery ?? space.discovery) === 'listed') void listAgain(withFields(space, fields));
        }
      }
      for (const id of [...landedSeen]) if (!present.has(id)) landedSeen.delete(id);
    }),
  );

  /** Put a listed space in global discovery again as it now reads. */
  async function listAgain(space: Space): Promise<void> {
    const globalDs = datasetStore.globalDataset();
    const schemas = session.backendPorts()?.schemas;
    if (!globalDs || !schemas) return;
    await syncSpaceToParent(space, globalDs.handle, schemas).catch((err) =>
      console.error('SpaceStore: listing the space again failed', err),
    );
  }

  /** What the social DNA list is made from, as of now. */
  const socialDnaFacts = (): SocialDnaFacts => ({
    app: templateStore.appTemplate(),
    builtIn: seedBundlePieces,
    seed: getSeed()?.spaceStarters,
    installed: readInstalledBundles(datasetStore.agentSettings()?.installedBundles),
  });
  /** Every social DNA a space can install. See `socialDna.ts`. */
  const socialDnaAll = memo(() => socialDnaList(socialDnaFacts()));
  // What installing one does stays in the store: a template lists entries by id and never handles records.
  const socialDna = memo(() => socialDnaAll().map(socialDnaEntry));
  /** The ids ticked in the create dialog until somebody ticks otherwise. */
  const defaultSocialDnaIds = memo(() => defaultSocialDna(socialDnaFacts(), socialDnaAll()));
  /**
   * The entries a create installs, in the list's order — the default ones for none given, and a refusal
   * for an id that is not in the list.
   */
  const chosenSocialDna = (ids: readonly string[] | undefined): SocialDna[] => {
    const wanted = new Set(ids ?? defaultSocialDnaIds());
    for (const id of wanted)
      if (!socialDnaAll().some((entry) => entry.id === id))
        throw new Error(`${id} is not social DNA a new space can install here.`);
    return socialDnaAll().filter((entry) => wanted.has(entry.id));
  };

  /**
   * A space made with a social DNA ticked is set up for it, as "Set up a space…" would: its record
   * types, then the workflows they move through, then its sections. An empty space gets none of it. A
   * built-in bundle's sections are built in, so nothing is copied for one; an installed design's are
   * copied in. What does not go in is reported and leaves the space as it is: the space exists.
   */
  async function setUpNewSpaceForApp(bundleId: string, spaceId: string, handle: DatasetHandle): Promise<void> {
    const pieces = seedBundlePieces.find((bundle) => bundle.bundleId === bundleId);
    /*
      An installed design's pieces are in this agent's library, so the space is given copies of them
      and opened to them — the bundle store's job, since it knows what an install wrote.
    */
    if (!pieces) {
      const left = await designSetUp.need('SpaceStore: the design set-up (provideDesignSetUp)')(bundleId, spaceId);
      if (left.length) toasts.warning(`The space was made, but not set up whole: ${left[0]}`, 8000);
      return;
    }
    const problems = await setUpForApp({
      addRecordTypes: async () =>
        pieces.recordTypes.length || Object.keys(pieces.requiredRecordTypes).length
          ? shapeStore.addRecordTypes(pieces.bundleId, pieces.recordTypes, spaceId, pieces.requiredRecordTypes)
          : [],
      installWorkflows: () => installBundleWorkflows(session.backendPorts()?.workflows, handle, pieces.workflows),
      finish: async () => {
        for (const view of pieces.views)
          await viewSwitch.need('SpaceStore: the view switch (provideViewSwitch)')(view.id, spaceId);
      },
    });
    if (problems.length) {
      console.warn(`SpaceStore: the new space was not set up for ${pieces.name}`, problems);
      toasts.warning(`The space was made, but not set up for ${pieces.name}: ${problems[0]}`, 8000);
    }
    // Set up whole: the space lists it as its own (`Space.bundles`).
    else
      await bundleNote
        .need('SpaceStore: the bundle note (provideBundleNote)')(
          bundleId,
          spaceId,
          pieces.views.map((view) => view.id),
        )
        .catch((error) => console.warn('SpaceStore: not noted as set up', error));
  }
  const [creatingSpace, setCreatingSpace] = distinctSignal(reactivity, false);
  /**
   * Spaces being shared, or whose share failed, by dataset id — with what the share was asked for,
   * so a retry asks the same. A space leaves the map once it is shared. See `SpaceInvite.sharing`.
   */
  const [shares, , updateShares] = updatingSignal<
    Record<string, { state: 'sharing' | 'failed'; error: string; task: ShareTask }>
  >(reactivity, {});

  const [joiningSpace, setJoiningSpace] = distinctSignal(reactivity, '');
  const [joinSlow, setJoinSlow] = distinctSignal(reactivity, false);
  const [joinError, setJoinError] = distinctSignal<{ spaceId: string; message: string } | null>(reactivity, null);

  /**
   * Joins running right now, keyed by shared id.
   *
   * Two clicks on the same space must not become two joins. The backend deduplicates by looking for
   * a dataset it has already made for that address — which is no help at all while the first join is
   * still *making* one, the window where a second attempt is most likely: it is exactly when the
   * first is slow enough to look stuck. Two joins racing that far apart fork the address into two
   * datasets, and nothing afterwards can tell which one the space is in.
   */
  const joinsInFlight = new Map<string, Promise<void>>();

  // Derived: personal and shared spaces.
  //
  // Shared-ness is read from `url` — the space's global (shared) id, set when its dataset is
  // published — not from the stored `Space.access` field, which records the same fact a second
  // time and can only ever agree or be wrong. `url` is also the fact every backend has, however
  // it implements sharing (a synced dataset, a published branch, an `is_public` row).
  const personalSpaces = memo(() => mySpaces().filter((s) => !s.url));

  /**
   * The link that reaches a space from outside — see {@link SpaceInvite.shareLink}.
   *
   * Built from the dataset's own `sharedId`/`sharedUri` rather than from `Space.url`, so it is right
   * for a joined-but-foreign dataset too, and needs no Space record to exist.
   */
  const shareLinkFor = (ds: AppDataset): string => {
    if (!ds.sharedId) return '';
    const { protocol, origin } = platform.location();
    return protocol.startsWith('http') ? `${origin}/space/${ds.sharedId}` : (ds.sharedUri ?? ds.sharedId);
  };

  /**
   * A guest invite link: `/join/<sharedId>?host=<serverUrl>`.
   *
   * The rule itself is `buildGuestLink`, which the web entry point's parser is the inverse of — a
   * link this app offers has to be one this app would accept. Both halves have to be reachable by
   * whoever *receives* it, which is more than "has a server URL": `session.serverUrl()` is set from
   * the connection for every connector, a local backend included, so the earlier check let a
   * desktop-shaped deployment publish `http://localhost:12000` as an invitation.
   */
  const guestLinkFor = (ds: AppDataset): string => {
    const { protocol, origin } = platform.location();
    if (!protocol.startsWith('http')) return '';
    return buildGuestLink({ origin, serverUrl: session.serverUrl(), sharedId: ds.sharedId });
  };

  /** The Space model behind a dataset id, for resolving what an override falls back to. */
  const spaceForUuid = (uuid: string): Space | undefined => {
    const ds = datasetStore.datasets().find((d) => d.id === uuid);
    return ds ? mySpaces().find((s) => isSpaceSelf(s, ds)) : undefined;
  };

  /**
   * The rows of the person's list of spaces — see `SpaceRow` — in the space order kernel's order:
   * the person's stored order, the system datasets and the marketplace left out, and the
   * deployment's global space first while it is not joined. The list itself is composed where every
   * job's column is to hand (`details`): who administers the space, what it runs and shows, and this
   * agent's own choices about it come from the parts composed after this one.
   */
  function spaceRows(details: (dsId: string, space: Space | undefined) => SpaceRowDetails): SpaceRow[] {
    const held = datasetStore.datasets();
    const byId = new Map(held.map((ds) => [ds.id, ds]));
    const rows = spaceOrder({
      datasets: held.map((ds) => ({ id: ds.id, sharedId: ds.sharedId, system: isSystemDataset(ds.name) })),
      order: datasetStore.agentSettings()?.datasetOrder,
      globalSpace: datasetStore.globalSpaceId() ?? '',
      marketplace: datasetStore.marketplaceId() ?? '',
    });
    return rows.map(({ id, spaceId, joinable }) => {
      const ds = byId.get(id);
      if (joinable || !ds)
        return {
          id,
          spaceId,
          recordId: '',
          // The host's name for its global space until joining it reads the space's own record.
          name: 'WE Discovery',
          description: '',
          avatar: '',
          kind: 'joinable',
          loading: false,
          ...details(id, undefined),
          discovery: 'hidden',
          location: null,
          defaultTemplateId: '',
          defaultThemeId: '',
        };
      const space = mySpaces().find((s) => isSpaceSelf(s, ds));
      return {
        id,
        spaceId,
        recordId: space?.id ?? '',
        // A foreign dataset has no Space record to name it, so the dataset's own name stands in.
        name: space?.name || ds.name,
        description: space?.description ?? '',
        avatar: typeof space?.avatar === 'string' ? space.avatar : '',
        ...(space && isHue(space.hue) && { hue: space.hue }),
        kind: !space ? 'foreign' : space.url ? 'shared' : 'personal',
        loading: !space && !answered(ds.id),
        ...details(id, space),
        discovery: space?.discovery ?? 'hidden',
        location: (space?.location as SpaceRow['location']) ?? null,
        defaultTemplateId: space?.defaultTemplateId ?? '',
        defaultThemeId: space?.defaultThemeId ?? '',
      };
    });
  }

  /** How each joined space is reached from outside, and how sharing it is going, by dataset id. */
  const spaceInvites = memo<Record<string, SpaceInvite>>(() =>
    Object.fromEntries(
      datasetStore.orderedDatasets().map((ds) => [
        ds.id,
        {
          shareLink: shareLinkFor(ds),
          guestLink: guestLinkFor(ds),
          sharing: shares()[ds.id]?.state ?? '',
          shareError: shares()[ds.id]?.error ?? '',
        },
      ]),
    ),
  );

  /**
   * Modules that asked to hear about a removal — see `ModuleDatasetAccess.onRemoved`.
   *
   * A plain set rather than a signal: nothing renders from it, and it is read once per removal.
   */
  const datasetRemovalListeners = new Set<(uuid: string) => void>();

  // A dataset removed from any client takes its Space entry with it — its part goes with the dataset
  // list — and anything a module is holding on its behalf. A call in a space that has just been
  // deleted keeps its camera open and its presence lease heartbeating into a dataset that no longer
  // exists, and only the module can end that.
  onCleanup(
    datasetStore.onDatasetRemoved((uuid) => {
      // Copied first: a module is allowed to forget itself in response, and mutating the set
      // mid-iteration would skip whichever listener came next.
      for (const listener of [...datasetRemovalListeners]) {
        try {
          listener(uuid);
        } catch (error) {
          // One module's failure must not stop the next module hearing about it.
          console.error('SpaceStore: a module threw on dataset removal', error);
        }
      }
    }),
  );

  // Locking the agent ends the session's reads: the parts go, and the list waits for the next first screen.
  effect(() => {
    if (session.bootState() !== 'login') return;
    batch(() => {
      setListingAll(false);
      setOpening(null);
    });
  });

  /**
   * Read the Space record of every dataset the agent holds — the sidebar's and the spaces list's
   * names and pictures — from now on, as the dataset list changes. Resolves once each has answered.
   *
   * A boot calls this once the first screen is up. The space on screen, read as the boot opened it,
   * is already a part and is not read again. The sharing options start beside the reads: they are one
   * call that does not depend on them.
   */
  async function loadSpaces(): Promise<void> {
    void loadSharingOptions();
    setListingAll(true);
    await whenAnswered(() => [...partDatasets.keys()]);
  }

  /**
   * What opening the space at this address needs, for a boot about to open it: its templates, and
   * its record as a part of the list ahead of the others, which the first screen draws from — its
   * name, its template, its collection. Resolves once that part has answered.
   */
  async function prepareSpaceAt(path: string, datasets: readonly AppDataset[]): Promise<void> {
    const [first, segment] = path.split(/[?#]/)[0].split('/').filter(Boolean);
    if (first !== 'space' || !segment) return;
    const ds = datasets.find((d) => datasetAddressedBy(d, segment));
    if (!ds || isSystemDataset(ds.name)) return;
    void templateStore.preloadSpaceTemplates(ds).catch(() => {});
    setOpening(ds);
    await whenAnswered(() => [ds.id]);
  }

  const [sharingOptions, setSharingOptions] = reactivity.signal<SharingPickerOption[]>([]);
  const [defaultSharing, setDefaultSharing] = distinctSignal(reactivity, '');

  async function loadSharingOptions(): Promise<void> {
    // For the share picker, which nobody opens before the first screen is up — see
    // `shared/firstScreen.ts`. Read as it is when it starts, so a session change meanwhile is seen.
    await firstScreen.whenOpen();
    const lifecycle = session.lifecycle();
    if (!lifecycle?.sharingOptions) return;
    try {
      const options = await lifecycle.sharingOptions();
      // The backend lists its default first — what publishing uses unprompted — and the picker
      // keeps that order, so the default is also the first option.
      setDefaultSharing(options[0]?.id ?? '');
      setSharingOptions(sharingPickerOptions(options));
    } catch (e) {
      console.error('SpaceStore: loadSharingOptions error', e);
    }
  }

  /*
    Each space's identity domain, by the local id of the dataset it is: the id of the space's own
    record, which an identity-keyed record (a task state, a role) is derived within. That record is
    written first, reaches every member, and never changes, where the dataset's shared id appears
    only once it is shared: vocabulary seeded before sharing would otherwise take other ids than the
    same slug made after. Noted as a space's record is made, so what is written right after it,
    before the dataset is tracked, finds it; otherwise found from the record held or read. Returned
    as `identityDomain`, and registered by the composition (`wireHost`).
  */
  const domains = new Map<string, string>();

  async function spaceRecordId(ds: AppDataset): Promise<string | null> {
    const find = (where: ReturnType<typeof spaceSelfWhere>) => Space.findOne(ds.handle, { where }).catch(() => null);
    /*
      The creator's own record, found by its local id where its address was never written, names the
      space too — and has to, since the write giving it the address asks for this domain, and would
      otherwise wait out the arrival waits below for a record that is already here.
    */
    const space =
      untrack(mySpaces).find((s) => isSpaceSelf(s, ds)) ??
      (await find(spaceSelfWhere(ds))) ??
      (ds.sharedId ? await find({ uuid: ds.id }).then((own) => (own ? withSpaceAddress(ds, own) : null)) : null);
    // Not kept when there is none: a member who joined may not have the space's record yet.
    if (!space) return null;
    domains.set(ds.id, space.id);
    return space.id;
  }

  async function identityDomain(handle: unknown): Promise<IdentityDomain> {
    const known = [
      ...untrack(datasetStore.datasets),
      untrack(datasetStore.rootDataset),
      untrack(datasetStore.personalDataset),
      untrack(datasetStore.testDataset),
    ].filter((d): d is AppDataset => Boolean(d));
    const ds = datasetOfHandle(known, handle);
    const id = ds?.id ?? handleDatasetId(handle);
    const noted = id ? domains.get(id) : undefined;
    if (noted) return noted;
    // Only a space names itself: a system dataset is none, and one this agent does not hold is unknown.
    if (!ds || isSystemDataset(ds.name) || untrack(datasetStore.systemDatasetUuids).includes(ds.id)) return null;
    const found = await spaceRecordId(ds);
    if (found) return found;
    if (!(await isSpaceAwaitingRecord(session.backendPorts()?.schemas, ds.handle))) return null;
    /*
      A member who joined before the space's record synced. Its record usually lands within moments,
      so the create waits for it, briefly; past that it is refused as arriving rather than derived
      without the domain, which would name another record than every other member's "done".
    */
    for (const ms of DOMAIN_ARRIVAL_WAITS_MS) {
      await new Promise((resolve) => platform.timers.setTimeout(() => resolve(undefined), ms));
      const arrived = await spaceRecordId(ds);
      if (arrived) return arrived;
    }
    return { arriving: true };
  }

  /**
   * A new space's own record, its place and its collection — `core.createSpace`, one transaction, so
   * no space is ever without the collection everything top-level in it hangs off (`Space.root`, read
   * by anything that finds a space's collection, never "the first collection of this kind", which is
   * how a second one would split the space's content). Made with the space's interpretation defaults
   * like any new collection, unless the starter says otherwise about the messages typed outside calls
   * (`input`).
   *
   * Read back, so the callers go on with the record as it is stored — its collection included, which
   * the starter's records are put in. The list reads it for itself once the dataset is tracked.
   */
  async function createSpaceRecord(
    dataset: DatasetProxy,
    space: SpaceInput,
    location: Partial<LocationBlock> | undefined,
    starter: SpaceStarter | undefined,
  ): Promise<Space> {
    const made = await runCore<{ space: string; root: string }>(
      'createSpace',
      {
        fields: space,
        ...(location ? { location } : {}),
        ...(starter?.input !== undefined ? { input: starter.input } : {}),
      },
      dataset,
    );
    // `uuid` is the local id of the dataset being made a space, at both callers.
    if (space.uuid) domains.set(space.uuid, made.space);
    const readBack = await Space.findOne(dataset, { where: { id: made.space }, include: { location: true } });
    // The space exists whatever the read-back says: it answers with what was written.
    return readBack ?? (Object.assign({ id: made.space, root: made.root }, space) as unknown as Space);
  }

  /**
   * What the starter adds to a new space's structure: its records, each contained by the space's
   * collection unless it names another, and a `SpaceLandmark` per landmark. A starter record that
   * fails is reported and skipped: the space and its collection are written, and the person's space
   * exists.
   */
  async function writeSpaceStructure(
    dataset: DatasetProxy,
    space: Space,
    starter?: SpaceStarter,
    known?: ReadonlyMap<string, string>,
    wrote?: Map<string, string>,
  ): Promise<void> {
    const rootId = typeof space.root === 'string' ? space.root : (space.root?.id ?? '');
    const target = {
      rootId,
      spaceId: space.id,
      space: { name: space.name ?? '', description: space.description ?? '' },
      known,
      wrote,
    };
    await applyStarterRecords(starter, target, {
      create: async (entity, fields, parentId) => {
        // Any entity a starter names; the registry answers untyped, but every class has this surface.
        const Model = getEntityForDataset(entity, dataset) as EntityStatic<RecordInstance> | undefined;
        if (!Model) throw new Error(`no ${entity} in this space's schema`);
        /*
          Vocabulary (a task state, a reaction, a kind of involvement) takes the id its operation's
          create would give it, from what it is and within the space's own record: a member later
          making "done", before the space is shared or after, names this record, not a second one.
        */
        const id = await identityIdOf(entity, fields, dataset, space.id);
        try {
          const made = await Model.create(dataset, fields, {
            ...(id ? { id } : {}),
            ...(parentId ? { parent: { id: parentId, relation: 'children', entity: 'CollectionBlock' } } : {}),
          });
          return made.id;
        } catch (error) {
          // A starter naming one identity twice: the record asked for is there.
          if (id && isRecordExists(error)) return id;
          throw error;
        }
      },
      landmark: (name, nodeId) => writeSpaceLandmark(dataset, space.id, name, nodeId),
      linkSpace: (relations) => linkSpaceRelations(Space, dataset, space.id, relations),
      /*
        A post is seeded as the blocks inside it, and its stored document is derived from those here,
        unless the starter wrote one itself. Anything else has nothing to derive.
      */
      compose: async (id, entity, fields) => {
        if (entity !== 'CollectionBlock' || fields.kind !== 'post' || fields.editorState) return;
        await refreshComposition(dataset, id);
      },
    });
  }

  /** The part of a kit a space does not have yet, read from what it holds — see `starterMissingFrom`. */
  async function kitMissing(starter: SpaceStarter, spaceUuid: string, options?: StarterAdditions) {
    const handle = datasetStore.datasets().find((dataset) => dataset.id === spaceUuid)?.handle;
    if (!handle) return null;
    const existing: { id: string; entity: string; fields: Record<string, unknown> }[] = [];
    for (const entity of new Set((starter.records ?? []).map((record) => record.entity))) {
      const Model = getEntityForDataset(entity, handle) as EntityStatic<RecordInstance> | undefined;
      if (!Model) continue;
      // Only the kinds the kit has, so a space's every message is not read to look for a channel.
      const kinds = new Set(
        (starter.records ?? [])
          .filter((record) => record.entity === entity && typeof record.fields?.kind === 'string')
          .map((record) => record.fields!.kind as string),
      );
      const wheres = entity === 'CollectionBlock' && kinds.size ? [...kinds].map((kind) => ({ kind })) : [undefined];
      for (const where of wheres)
        for (const row of await Model.findAll(handle, where ? { where } : {}))
          existing.push({ id: row.id, entity, fields: row as unknown as Record<string, unknown> });
    }
    return { handle, ...starterMissingFrom(starter, existing, options) };
  }

  /** What {@link addKit} would write into a space, to say before it does. */
  async function missingFromKit(
    starter: SpaceStarter,
    spaceUuid: string,
    options?: StarterAdditions,
  ): Promise<SpaceStarter | null> {
    return (await kitMissing(starter, spaceUuid, options))?.starter ?? null;
  }

  /** Add to a space people already use the records of a kit it does not have. Read again at the press. */
  async function addKit(starter: SpaceStarter, spaceUuid: string, options?: StarterAdditions): Promise<void> {
    const missing = await kitMissing(starter, spaceUuid, options);
    if (!missing?.starter.records?.length) return;
    const space = await Space.findOne(missing.handle);
    if (!space) return;
    await writeSpaceStructure(missing.handle, space, missing.starter, missing.known);
  }

  /**
   * Give a new space its own copy of a template and make it the space's default. A failure leaves the
   * space on whatever the starter's settings chose: it exists, and its settings can change it.
   */
  async function startOnOwnTemplate(templateId: string, dataset: SpaceDataset, spaceId: string): Promise<void> {
    try {
      const copy = await templateStore.forkIntoSpace(templateId, dataset);
      if (copy) await Space.update(dataset.handle, spaceId, { defaultTemplateId: copy });
    } catch (error) {
      console.error('SpaceStore: could not give the new space its own template', error);
    }
  }

  async function createSpace(
    name: string,
    description: string,
    access: 'personal' | 'shared',
    discovery: 'hidden' | 'listed',
    avatarFile?: File,
    coverImageFile?: File,
    location?: LocationData | null,
    sharing?: string,
    server?: string,
    socialDnaIds?: string[],
    hue?: number,
  ): Promise<string | undefined> {
    const lifecycle = session.lifecycle();
    if (!lifecycle) return undefined;
    setCreatingSpace(true);
    let made: string | undefined;

    try {
      // Before anything exists, like the server check: an entry that is no longer listed is refused
      // rather than quietly dropped. None ticked is an empty space; none given is the default.
      const chosen = chosenSocialDna(socialDnaIds);
      const starters = chosen.flatMap((entry) => (entry.starter ? [entry.starter] : []));
      // What a space has one of — a template of its own, a policy, the settings — comes from them all.
      const starter = leadingStarter(starters);
      // Sharing follows in the background, so a server it would refuse is caught here, before a
      // space exists that could then only be left unshared.
      if (access === 'shared' && server && !parseServerUrl(server)) {
        throw new Error(`${server} is not an http(s) address.`);
      }

      // Create the dataset
      const spaceRef = await lifecycle.create(name);
      made = spaceRef.id;
      making.add(made);
      const spaceHandle = spaceRef.handle;
      if (access === 'shared' && !lifecycle.publish) throw new Error('This backend cannot publish shared datasets.');

      // Install the space's schemas (the full set, as switchDataset installs)
      const schemas = session.backendPorts()!.schemas;
      await schemas
        .installSpace(spaceHandle, moduleRegistry.moduleSchemas(schemas))
        .catch(reportModuleRefusal('SpaceStore: createSpace'));

      // Process avatar image if provided
      const avatarData = avatarFile
        ? await compressImageToFileData(platform.images, avatarFile, 'space-avatar', SPACE_AVATAR_PX)
        : undefined;

      // Process cover image if provided
      const coverImageData = coverImageFile
        ? await compressImageToFileData(platform.images, coverImageFile, 'space-cover')
        : undefined;

      // Assemble Space + optional location data — used for both own and parent datasets
      const spaceData = {
        uuid: spaceRef.id,
        name,
        description,
        discovery,
        // The deployment's defaults for a new space — template, theme, extraction — are its starter's,
        // not this file's. A seed with none leaves every setting at its declared default.
        ...(starterSettings(starter) as Partial<SpaceInput>),
        ...(avatarData && { avatar: avatarData }),
        ...(coverImageData && { coverImage: coverImageData }),
        // Only a whole degree is a hue: anything else leaves the space in the hue its id gives.
        ...(isHue(hue) && { hue }),
      };
      const locationData = location ?? undefined;

      // Write to own dataset
      const spaceRecord = await createSpaceRecord(spaceHandle, spaceData, locationData, starter);
      trace('space', 'created', { id: spaceRecord.id });

      /*
        Then the starter: the like reaction, the canvas, the landmarks.

        What a new space begins with belongs to the starter, where a deployment that wants different
        defaults can say so without editing this file.
      */
      // A starter's records of its app's own kinds wait until the app is set up here, below.
      const wrote = new Map<string, string>();
      const later: { id: string; records: NonNullable<SpaceStarter['records']> }[] = [];
      for (const own of starters) {
        const split = splitStarter(own, (entity) => !!getEntityForDataset(entity, spaceHandle));
        await writeSpaceStructure(spaceHandle, spaceRecord, split.now, undefined, wrote);
        if (split.later.length) later.push({ id: own.id, records: split.later });
      }
      /*
        Before the space is shared, so it is never shared without somebody who administers it — and
        written only here, by its creator: a member joining later must never write a first admin of
        their own. See `Role`.
      */
      await writeAdminGrant(session, spaceHandle).catch((error) =>
        console.error('SpaceStore: could not make the space’s creator its admin', error),
      );
      // After the grant, since writing the first version is an admin's to do; before sharing, so the
      // space is never shared without it.
      await writeStartingPolicy(spaceHandle, starter).catch((error) =>
        console.error('SpaceStore: could not write the space’s starting policy', error),
      );

      // Track locally so the sidebar updates with the action rather than with the backend's
      // change event (which may lag, or on web may not fire at all). Tracked, the dataset is a part
      // of the list, which reads the record `core.createSpace` wrote.
      /*
        Its own copy of the starter's template, as its default: the space's to change. Before the space
        is tracked, since the list reads its record from then on, and a space not on screen is read once:
        a default named after that read reached the space only when it was next read, so it opened on
        the person's own default instead.
      */
      if (starter?.template) await startOnOwnTemplate(starter.template, spaceRef, spaceRecord.id);
      await datasetStore.trackDataset(spaceRef);
      /*
        The create resolves with the space on the list, so what follows it (opening the space,
        `mySpaces`, the row's kind) reads the record rather than a dataset with no space in it. The
        dataset's part may have opened, and read nothing, before the record was written — the
        backend's added event often lands first — so it is read again, as a share's is.
      */
      refresh(spaceRef.id);
      await whenListed(spaceRef.id);
      // Before sharing, so a member who joins finds the app's record types already there.
      for (const entry of chosen)
        if (entry.bundleId) await setUpNewSpaceForApp(entry.bundleId, spaceRef.id, spaceHandle);
      for (const rest of later) await writeSpaceStructure(spaceHandle, spaceRecord, rest, wrote);

      // Space.create returns relations unhydrated, so the listing is given avatarData,
      // coverImageData and locationData directly rather than reading them back from spaceRecord.
      const listing = discovery === 'listed' ? { locationData, avatarData, coverImageData } : undefined;
      if (access === 'shared') {
        // The person waits for the local space only. Sharing talks to the network, and the
        // listing needs the address sharing mints, so both follow, reported on `spaceInvites`.
        void share(spaceRecord, { sharing, server, listing });
      } else if (listing) {
        await listInGlobal(spaceRecord, listing);
      }
      return spaceRef.id;
    } catch (error) {
      console.error('SpaceStore: createSpace error', error);
      toasts.error('Could not create the space.');
      // The clearest case of the whole class: the create modal chains `onSuccess` to close itself
      // and navigate into the new space, so a swallowed failure closed the form, threw away what
      // the user had typed, and navigated to a space that does not exist.
      throw error;
    } finally {
      if (made) making.delete(made);
      setCreatingSpace(false);
    }
  }

  /** Lists a space in global discovery. A failure is reported and swallowed: the space itself is fine. */
  async function listInGlobal(space: Space, listing?: SpaceSyncOptions): Promise<void> {
    const globalDs = datasetStore.globalDataset();
    if (!globalDs) return;
    await syncSpaceToParent(space, globalDs.handle, session.backendPorts()!.schemas, listing).catch((err) =>
      console.error('SpaceStore: sync space to global failed', err),
    );
  }

  /**
   * Shares a local space: publishes it, then records the address it was published at, then lists
   * it if it is listed — in that order, because the record and the listing carry the address.
   *
   * A failure leaves the space as it was, local and usable, with the error on `spaceInvites` and a
   * toast offering to try again.
   */
  async function share(space: Space, task: ShareTask): Promise<void> {
    const lifecycle = session.lifecycle();
    const uuid = space.uuid;
    if (!lifecycle?.publish || shares()[uuid]?.state === 'sharing') return;
    updateShares((prev) => ({ ...prev, [uuid]: { state: 'sharing', error: '', task } }));
    try {
      // A retry after a later step failed finds the dataset already published: keep its address.
      const sharedId =
        (await lifecycle.get(uuid))?.sharedId ??
        (await lifecycle.publish(uuid, { sharing: task.sharing, server: task.server })).sharedId;
      const ds = datasetStore.datasets().find((d) => d.id === uuid);
      if (ds) {
        await Space.update(ds.handle, space.id, { url: sharedId });
        // The copies it has inside other spaces were written before it had an address: they take it too.
        const record = await Space.findOne(ds.handle, { where: { id: space.id } }).catch(() => null);
        const schemas = session.backendPorts()?.schemas;
        if (record && schemas)
          await followInParents(record, datasetStore.datasets(), uuid, datasetStore.globalDataset()?.id, schemas).catch(
            (err) => console.error('SpaceStore: could not give the space inside its address', err),
          );
      }
      refresh(uuid);
      // Read after the publish rather than patching a ref: a ref taken before it carries no shared
      // address, and the transport for presence and calls is opened from the handle of one that does.
      const ref = await lifecycle.get(uuid);
      if (ref) await datasetStore.trackDataset(ref);
      // Shown as shared once the list reads the record by its address: never as somebody else's.
      await whenListed(uuid);
      /*
        The address on screen, where it names this space by its local id: by the one that travels.
        The space was opened before it had a shared address, so the URL was built from the local
        one, and a link copied from it reached nobody else. Replaced rather than pushed: it is the
        same page, and Back should not lead to its old spelling.
      */
      const segments = routeStore.segments();
      if (sharedId && segments[0] === 'space' && segments[1] === uuid) {
        const rest = segments
          .slice(2)
          .map((s) => `/${s}`)
          .join('');
        routeStore.navigate(`/space/${sharedId}${rest}${platform.location().search}`, { replace: true });
      }
      // Only now does the space show as shared: before this, a failure leaves it retryable. Tracked
      // with its shared id, its part asks for the record by that address, which reads it afresh.
      const shared = withFields(space, { url: sharedId });
      updateShares(({ [uuid]: _done, ...rest }) => rest);
      if (shared.discovery === 'listed') await listInGlobal(shared, task.listing);
    } catch (error) {
      console.error('SpaceStore: sharing a space failed', error);
      const message = error instanceof Error ? error.message : String(error);
      updateShares((prev) => ({ ...prev, [uuid]: { state: 'failed', error: message, task } }));
      toasts.error(`Could not share “${space.name}”. It is here, unshared.`, 8000, {
        label: 'Try again',
        run: () => void shareSpace(uuid),
      });
    }
  }

  async function shareSpace(uuid: string): Promise<void> {
    const space = mySpaces().find((s) => s.uuid === uuid);
    // A share that failed after the record took its address is finished by trying again.
    if (space && (!space.url || shares()[uuid]?.state === 'failed')) await share(space, shares()[uuid]?.task ?? {});
  }

  /**
   * Turns the currently-viewed dataset — which already has some other app's
   * schema installed (another app's community) but not WE's — into a WE space in place.
   * Unlike createSpace, this never creates a new dataset or publishes a new
   * shared dataset: the dataset is already a joined, published one
   * (that's the only way it could be showing in the sidebar), so access is always
   * 'shared' here, not a real user choice.
   */
  async function initializeAsWeSpace(
    name: string,
    description: string,
    avatarValue?: File | string | null,
  ): Promise<Space> {
    const ds = datasetStore.currentDataset();
    if (!ds) throw new Error('SpaceStore: initializeAsWeSpace called with no active dataset');

    // Additive/idempotent — does not remove or touch the dataset's existing foreign schema.
    const initSchemas = session.backendPorts()!.schemas;
    await initSchemas
      .installSpace(ds.handle, moduleRegistry.moduleSchemas(initSchemas))
      .catch(reportModuleRefusal('SpaceStore: initializeAsWeSpace'));

    let avatarData: FileData | undefined;
    if (avatarValue instanceof File) {
      avatarData = await compressImageToFileData(platform.images, avatarValue, 'space-avatar', SPACE_AVATAR_PX);
    } else if (typeof avatarValue === 'string' && avatarValue) {
      // Untouched prefill from the foreign app's own resolved (data-URI) image value —
      // round-tripped back through FILE_STORAGE_LANGUAGE rather than re-compressed.
      avatarData = dataURIToFileData(avatarValue, 'space-avatar');
    }

    // Nobody chooses here — the dialog that turns a dataset into a space has no social DNA list.
    const starters = chosenSocialDna(undefined).flatMap((entry) => (entry.starter ? [entry.starter] : []));
    const starter = leadingStarter(starters);
    const spaceData: SpaceInput = {
      uuid: ds.id,
      url: ds.sharedId,
      name,
      description,
      discovery: 'hidden',
      ...(starterSettings(starter) as Partial<SpaceInput>),
      ...(avatarData && { avatar: avatarData }),
    };

    const spaceRecord = await createSpaceRecord(ds.handle, spaceData, undefined, starter);
    // A space made from a foreign dataset is still a new WE space, so it gets the same structure.
    for (const own of starters) await writeSpaceStructure(ds.handle, spaceRecord, own);

    // Re-run switchDataset on the same uuid rather than hand-duplicating its
    // classes/registerDynamicEntities/manifest refresh: this atomically flips isWeSpace,
    // refreshes the dynamic model registry, and hands this store a new dataset handle
    // so its currentSpace effect re-fires now that a Space instance exists.
    await datasetStore.switchDataset(ds.id);

    return spaceRecord;
  }

  /**
   * Join a shared dataset, and by default go to it.
   *
   * `focus: false` joins without moving — for a caller that only needs the dataset present, not
   * open. The marketplace is that case: its routes name `datasetStore.marketplaceDataset` directly,
   * so it reads fine from wherever you are, and focusing dragged you out of the space you were in
   * while still looking like an overlay above it. Every shell overlay stays a layer over the space
   * underneath; that property is what lets one host space-scoped things at all.
   */
  async function joinSpace(id: string, focus: boolean = true): Promise<void> {
    const lifecycle = session.lifecycle();
    if (!lifecycle?.join) return;
    if (!id || typeof id !== 'string') {
      console.warn('SpaceStore: joinSpace called with invalid id', id);
      return;
    }

    // If already joined locally (by local id, shared id, or full URI), just focus the dataset.
    const existing = datasetStore.datasets().find((d) => datasetAnswersTo(d, id));
    if (existing) {
      if (focus) await focusJoined(existing);
      return;
    }

    // Already joining this one — wait on that rather than starting a second. `focus` is answered
    // here rather than shared with the first caller, because the two can disagree: the marketplace
    // joins without moving you, and a gate for the same space would still owe you the move.
    const key = sharedIdOf(id);
    const inFlight = joinsInFlight.get(key);
    if (inFlight) {
      await inFlight;
      if (focus) {
        const joined = datasetStore.datasets().find((d) => datasetAnswersTo(d, id));
        if (joined) await focusJoined(joined);
      }
      return;
    }

    const run = runJoin(id, key, focus).finally(() => joinsInFlight.delete(key));
    joinsInFlight.set(key, run);
    return run;
  }

  /**
   * Everything a join is for, once the dataset itself exists.
   *
   * Split out because the dataset can arrive two ways — the join call returning it, or the backend
   * finishing a join this client already stopped waiting for — and both owe the app the same work,
   * including after a transport timeout.
   */
  async function finishJoin(joinedRef: DatasetRef, focus: boolean): Promise<void> {
    const joinedHandle = joinedRef.handle;

    // A join returns before the dataset has synced, and until it has it holds none of the
    // space's data — the creator's schema included. Everything below reads it, so wait.
    await session.lifecycle()?.whenSynced?.(joinedRef.id);

    // Install WE's schemas so Space, SignalType, CollectionBlock etc. are queryable
    // immediately. installSpace diffs against the dataset's actual state before writing,
    // so once the dataset has synced this writes only what the creator and earlier joiners
    // have not — never a duplicate copy.
    const joinSchemas = session.backendPorts()!.schemas;
    await joinSchemas
      .installSpace(joinedHandle, moduleRegistry.moduleSchemas(joinSchemas))
      .catch(reportModuleRefusal('SpaceStore: joinSpace'));

    // Track locally so gates derived from the dataset list (marketplaceJoined, the sidebar,
    // the seed-configured global/marketplace slots) update with the join.
    await datasetStore.trackDataset(joinedRef);

    // Tracked, the dataset is a part of the list, which reads its record — or, if it has not synced
    // yet, follows it live once the space is on screen.
    if (focus) await focusJoined(joinedRef);
    trace('space', 'joined', { id: joinedRef.id });
  }

  /**
   * Keep asking the backend whether the dataset turned up, for as long as it is worth asking.
   *
   * The recovery half of a join: see {@link JOIN_RECOVERY_WINDOW_MS} for why a failed call is not a
   * failed join. Asks the backend rather than watching this store's own dataset list, because the
   * store's list is fed by change events, and one sent while the connection was down never reaches
   * it — the backend's list includes that dataset all the same.
   */
  async function waitForJoinedDataset(id: string): Promise<DatasetRef | null> {
    const lifecycle = session.lifecycle();
    if (!lifecycle) return null;

    const deadline = platform.now() + JOIN_RECOVERY_WINDOW_MS;
    let wait = JOIN_RECOVERY_FIRST_POLL_MS;

    while (platform.now() < deadline) {
      await new Promise((resolve) => platform.timers.setTimeout(() => resolve(undefined), wait));
      wait = Math.min(Math.round(wait * 1.5), JOIN_RECOVERY_MAX_POLL_MS);

      const refs = await lifecycle.list().catch(() => null);
      const match = refs?.find((ref) => datasetAnswersTo(ref, id));
      if (match) return match;
    }
    return null;
  }

  /** One join attempt, start to finish. Owns the state a UI watches while it runs. */
  async function runJoin(id: string, key: string, focus: boolean): Promise<void> {
    const lifecycle = session.lifecycle()!;
    setJoinError(null);
    setJoiningSpace(key);
    setJoinSlow(false);
    const slowTimer = platform.timers.setTimeout(() => setJoinSlow(true), JOIN_SLOW_AFTER_MS);

    trace('space', 'join:start', { id });
    try {
      // Ask the backend what it already has before asking it for more. The caller checked this
      // store's dataset list, which is a boot-time snapshot plus whatever change events have landed
      // since — and the case that matters here is the one where neither covers it: a join this
      // client abandoned, finished by the backend while the page was reloading. Joining again there
      // is how one space becomes two.
      const alreadyJoined = (await lifecycle.list().catch(() => null))?.find((ref) => datasetAnswersTo(ref, id));
      if (alreadyJoined) {
        trace('space', 'join:already', { id: alreadyJoined.id });
        await finishJoin(alreadyJoined, focus);
        return;
      }

      let joinedRef: DatasetRef | null = null;
      try {
        // The adapter normalizes bare shared ids to its own URI scheme.
        joinedRef = await lifecycle.join!(joinTargetOf(id));
      } catch (error) {
        // A backend that answered has been believed. Only a call that gave up leaves the question
        // open, and only then is it worth watching for the join to land without us.
        if (!transportGaveUp(error)) throw error;
        joinedRef = await waitForJoinedDataset(id);
        if (!joinedRef) throw error;
        console.warn('SpaceStore: the join call gave up but the backend finished the join anyway', error);
      }
      await finishJoin(joinedRef, focus);
    } catch (error) {
      console.error('SpaceStore: joinSpace error', error);
      setJoinError({ spaceId: key, message: joinErrorMessage(error) });
      // Rethrown rather than swallowed: every caller has an `onSuccess` that navigates somewhere or
      // clears an input, and a swallowed failure fired all of them as though the join had worked.
      throw error;
    } finally {
      platform.timers.clearTimeout(slowTimer);
      setJoiningSpace('');
      setJoinSlow(false);
    }
  }

  async function removeSpace(uuid: string): Promise<void> {
    try {
      const globalDs = datasetStore.globalDataset();
      const myDid = session.me()?.did;
      if (globalDs && myDid) {
        // Only remove from global discovery if the current user (from any of their devices) is the
        // author of that space entry — a peer who joined and later deletes their local copy should not
        // affect the global listing.
        const spaceInGlobal = await Space.findOne(globalDs.handle, { where: { uuid } }).catch(() => null);
        if (spaceInGlobal?.author && session.ownDids().includes(spaceInGlobal.author)) {
          await removeSpaceFromParent(uuid, globalDs.handle).catch((err) =>
            console.error('SpaceStore: removeSpaceFromParent on delete error', err),
          );
        }
      }
      // Its copy in each space it is inside goes too, by the same rule as the global listing: only
      // when the person (from any of their devices) wrote that copy. This is also how a member leaves
      // a shared space, and one member leaving must not take the space out of a parent for everyone.
      const gone = datasetStore.datasets().find((d) => d.id === uuid);
      const record = gone ? await spaceRecord(gone).catch(() => undefined) : undefined;
      if (gone && record) {
        const parents = await datasetsHoldingSpace(record, datasetStore.datasets(), gone.id, globalDs?.id);
        for (const parent of parents) {
          const copy = await Space.findOne(parent.handle, { where: { uuid: record.uuid } }).catch(() => null);
          if (!copy?.author || !session.ownDids().includes(copy.author)) continue;
          await removeSpaceFromParent(record.uuid, parent.handle).catch((err) =>
            console.error('SpaceStore: removeSpaceFromParent on delete error', parent.id, err),
          );
        }
      }
      // Prunes mySpaces via the onDatasetRemoved callback.
      await datasetStore.removeDataset(uuid);
    } catch (error) {
      console.error('SpaceStore: removeSpace error', error);
      toasts.error('Could not remove this space.');
      // Rethrown, for the reason `joinSpace` rethrows: callers chain `onSuccess` off this to close a
      // confirmation and navigate away, and a swallowed failure ran all of it — leaving the user
      // somewhere else, told the space was gone, while it was still there.
      throw error;
    }
  }

  /** The listed `Space` row for a dataset — what a setter writes through, without reading it again. */
  const heldSpace = (ds: AppDataset): Space | undefined => mySpaces().find((s) => isSpaceSelf(s, ds));

  /**
   * The space's record, read when the list is not holding it: a dataset whose record types just
   * changed has its part read again, and for that moment the list has no row for it. For a write that
   * cannot be dropped because of when it was asked for.
   */
  async function spaceRecord(ds: AppDataset): Promise<Space | undefined> {
    const held = untrack(() => heldSpace(ds));
    if (held) return held;
    const id = domains.get(ds.id) ?? (await spaceRecordId(ds));
    return id ? ((await Space.findOne(ds.handle, { where: { id } })) ?? undefined) : undefined;
  }

  /** The collection of the space a dataset is — see `spaceRootIn`. */
  const rootOf = (handle: unknown): Promise<string> =>
    spaceRootIn(handle, untrack(datasetStore.datasets), untrack(mySpaces));

  /**
   * Put a space's share link on the clipboard.
   *
   * Here rather than in a schema because clipboard access is a browser API, and because the failure
   * is worth reporting: a denied clipboard permission is silent otherwise, and the user would be
   * left pasting whatever they had before.
   */
  async function copyShareLink(uuid: string): Promise<void> {
    const ds = untrack(datasetStore.orderedDatasets).find((d) => d.id === uuid);
    const link = ds ? shareLinkFor(ds) : '';
    if (!link) return;
    if (await platform.copyText(link)) toasts.success('Link copied');
    else toasts.error('Could not copy the link');
  }

  /**
   * Copy the guest invite link — the zero-friction entry for someone without an account.
   *
   * The guest link encodes both the space and the host URL, so clicking it connects the guest
   * to the right node and auto-joins the space with no auth UI. Empty when there is no reachable
   * server URL (a local backend).
   */
  async function copyGuestLink(uuid: string): Promise<void> {
    const ds = untrack(datasetStore.orderedDatasets).find((d) => d.id === uuid);
    const link = ds ? guestLinkFor(ds) : '';
    if (!link) {
      toasts.error('Guest links require a hosted node');
      return;
    }
    if (await platform.copyText(link)) toasts.success('Guest invite link copied');
    else toasts.error('Could not copy the link');
  }

  /** Hear of a dataset removed, once its space has left `mySpaces` — see `ModuleDatasetAccess.onRemoved`. */
  function onRemoved(listener: (uuid: string) => void): () => void {
    datasetRemovalListeners.add(listener);
    return () => void datasetRemovalListeners.delete(listener);
  }

  const members: Pick<
    SpaceStore,
    | 'mySpaces'
    | 'personalSpaces'
    | 'spaceInvites'
    | 'creatingSpace'
    | 'joiningSpace'
    | 'joinSlow'
    | 'joinError'
    | 'sharingOptions'
    | 'defaultSharing'
    | 'socialDna'
    | 'defaultSocialDna'
    | 'createSpace'
    | 'shareSpace'
    | 'joinSpace'
    | 'initializeAsWeSpace'
    | 'missingFromKit'
    | 'addKit'
    | 'removeSpace'
    | 'copyShareLink'
    | 'copyGuestLink'
    | 'loadSpaces'
    | 'prepareSpaceAt'
  > = {
    mySpaces,
    personalSpaces,
    spaceInvites,
    creatingSpace,
    joiningSpace,
    joinSlow,
    joinError,
    sharingOptions,
    defaultSharing,
    socialDna,
    defaultSocialDna: defaultSocialDnaIds,
    createSpace,
    shareSpace,
    joinSpace,
    initializeAsWeSpace,
    missingFromKit,
    addKit,
    removeSpace,
    copyShareLink,
    copyGuestLink,
    loadSpaces,
    prepareSpaceAt,
  };

  return {
    members,
    heldSpace,
    spaceRecord,
    spaceForUuid,
    listedRow,
    rootOf,
    spaceRows,
    onRemoved,
    provideViewSwitch: viewSwitch.provide,
    provideBundleNote: bundleNote.provide,
    provideSpaceFocus: spaceFocus.provide,
    provideDesignSetUp: designSetUp.provide,
    identityDomain,
  };
}

export type SpaceList = ReturnType<typeof createSpaceList>;
