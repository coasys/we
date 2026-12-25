/**
 * Where the agent is: the space on screen and its record — the spaces list's row at once, then
 * followed live; its collection and landmarks; the address a space is reached at, and going to one — from the sidebar, a record
 * reference, a pasted link or the browser's own back and forward. Part of `SpaceStore` — see
 * `../SpaceStore.ts`.
 *
 * Also what lets a module name a space and go to one, and the shell ask which space is on screen:
 * both questions are answered here.
 */
import { trace } from '@we/backend-shared';
import { getEntityForDataset, Space, SpaceLandmark } from '@we/entities';
import type { Accessor } from '@we/reactivity';
import { hasViewsMarker, type SpaceGate, spaceGateFor } from '@we/schema-shared';

import { callParamToWrite } from '../../callOnScreen';
import { datasetAddressedBy } from '../../datasetIdentity';
import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import { addressHref, originOf } from '../../originOf';
import { pageOfPart } from '../../partPage';
import { resolveRecordRef } from '../../recordNavigation';
import type { ModuleHostServices } from '../../registries/moduleHostServices';
import { moduleRegistry } from '../../registries/moduleRegistry';
import { sectionLanding } from '../../sectionLanding';
import { landmarksByName, readSpaceLandmarks } from '../../spaceLandmarks';
import { relationId, spaceRowQuery } from '../../spaceSync';
import { canonicalSpaceId } from '../DatasetStore';
import { queryString } from '../routerState';
import type { RouteStore } from '../RouteStore';
import type { ShellStore } from '../ShellStore';
import type { SpaceStore } from '../SpaceStore';
import type { TemplateStore } from '../TemplateStore';
import type { SpaceContext } from './context';
import { sharedIdOf } from './joining';
import type { SpaceModules } from './modules';
import type { SpaceOnScreen } from './onScreen';
import type { SpaceList } from './spaces';
import type { SpaceRow } from './types';

/** How long a call waits for the space it opens in to settle on its template, and how often it looks. */
const TEMPLATE_WAIT_MS = 5000;
const TEMPLATE_POLL_MS = 50;

export interface SpaceNavigationDeps extends SpaceContext {
  routeStore: Pick<RouteStore, 'segments' | 'currentPath' | 'params' | 'navigate' | 'setParam'>;
  templateStore: Pick<TemplateStore, 'preloadSpaceTemplates' | 'currentTemplate' | 'spaceTemplatePending'>;
  shellStore: Pick<ShellStore, 'activeView' | 'closeView'>;
  spaces: Pick<SpaceList, 'listedRow' | 'onRemoved'>;
  /** The person's list of spaces, which a module asks a space's name and picture of by its address. */
  spaceRows: Accessor<SpaceRow[]>;
  /** The space on screen, which this part fills: from the list's row, then from the live read. */
  onScreen: Pick<SpaceOnScreen, 'currentSpace' | 'showRead' | 'showSeeded'>;
  /** The sections a space has, from the modules-and-views part — read when somebody goes somewhere. */
  modules: Pick<SpaceModules, 'usesViewsFor' | 'installedModules'> & {
    members: Pick<SpaceModules['members'], 'routableViews' | 'spaceViews' | 'enabledViewIds' | 'viewNav'>;
  };
}

export function createSpaceNavigation(deps: SpaceNavigationDeps) {
  const {
    reactivity,
    platform,
    datasetStore,
    routeStore,
    templateStore,
    shellStore,
    spaces,
    spaceRows,
    onScreen,
    modules,
  } = deps;
  const { memo, effect, untrack, batch } = reactivity;

  const { currentSpace, showRead, showSeeded } = onScreen;
  const sections = {
    routableViews: modules.members.routableViews,
    spaceViews: modules.members.spaceViews,
    enabledViewIds: modules.members.enabledViewIds,
    viewNav: modules.members.viewNav,
    usesViewsFor: modules.usesViewsFor,
  };

  /*
    The space on screen's record, whenever the dataset changes: the row the spaces list holds for it
    at once, then the space's own live read — the same question as the list's part for it
    (`spaceRowQuery`), so one subscription at the backend. Shown at once, the space's name, pictures
    and collection are there from the first frame, and the Feed starts from that collection rather
    than waiting for the read. A space the list holds no row for shows nothing until the read answers;
    the space being left is never shown under the new one's address.
  */
  effect(() => {
    const ds = datasetStore.currentDataset();
    if (!ds || !datasetStore.isWeSpace()) {
      showRead(null);
      return;
    }
    untrack(() => showSeeded(spaces.listedRow(ds) ?? null));
    // An operation's write to the record is drawn by this read from the moment it is invoked.
    followLive(reactivity, Space.query(ds.handle, spaceRowQuery(ds)), {
      store: 'SpaceStore',
      what: 'the space on screen',
      apply: (results: Space[]) => showRead(results[0] ?? null),
      /*
        A read that could not open is answered from the stored record, read once. The list's row is
        not enough: its part for the space on screen asks this same question, so when this cannot
        open neither can that, and a space whose part was live from the start has no row to fall back
        on. The read goes on being followed, and its page replaces this when it answers.
      */
      stored: { read: () => Space.findAll(ds.handle, spaceRowQuery(ds)) },
    });
  });

  /*
    ── The space's structure ────────────────────────────────────────────────────────────────────

    Its collection, which is its record's (`Space.root`): read through the relation, and never by
    looking for "the collection of kind space", which is the read a second one would silently split.

    Its landmarks, read on entering the space and followed. Two landmarks of one name are not
    prevented — landmarks are written at creation, by one person — and the newest wins. A landmark
    whose record has since been deleted still reads here; a template reading it finds nothing at that
    id and treats it as absent, which is what it must do for a missing landmark anyway.
  */
  /**
   * The id of the space on screen's collection — the one everything top-level hangs off — off its
   * record, so the list's row from the first frame. '' outside a space, and until its record is there.
   * The host's own: a template reads it off the record, `spaceSettings.currentSpace.root`.
   */
  const spaceRoot = memo(() => relationId(currentSpace()?.root));
  const [spaceLandmarks, setSpaceLandmarks] = reactivity.signal<Record<string, string>>({});
  /**
   * The landmarks have answered for the space on screen. Its own flag, set with them, so a template
   * asking "is there a board?" never hears "no" before they are in.
   */
  const [landmarksLoaded, setLandmarksLoaded] = distinctSignal(reactivity, false);
  /*
    Read on entering the space, then follow its landmarks.

    Read once, a landmark written after entering never arrived: a space entered while its starter was
    still writing showed "make a board" beside the board the starter had just made, and a board a
    peer made reached nobody until they switched space. Task states are followed for the same reason.
  */
  effect(() => {
    const dataset = datasetStore.currentDataset()?.handle;
    const weSpace = datasetStore.isWeSpace();
    setSpaceLandmarks({});
    setLandmarksLoaded(false);
    if (!dataset || !weSpace) return;
    // Its first result is the landmarks as they are now; a change after that is applied as it comes.
    // A watch that never opened has nothing else answering for the landmarks, so they are read once.
    followLive(reactivity, SpaceLandmark.query(dataset, {}), {
      store: 'SpaceStore',
      what: 'the space’s landmarks',
      map: landmarksByName,
      apply: (landmarks) => {
        batch(() => {
          setSpaceLandmarks(landmarks);
          setLandmarksLoaded(true);
        });
      },
      stored: { read: () => readSpaceLandmarks(dataset) },
    });
  });

  /**
   * Where somebody last was in each space this session — the screen and its query — by dataset id.
   *
   * A space's address carries what is being looked at: the workshop names its call in `?call=`, a view
   * its sort and filters. Walking to another space and back must return to that screen and query,
   * not to the space's root — which for a self-routing template redirects to a screen with no query
   * at all. The router remembers a query per path, but under the
   * screen's path, which is not the one a sidebar click asks for.
   *
   * In memory, not persisted: a reload starts from the address, which is what somebody sharing or
   * bookmarking a space meant by it.
   */
  const lastPlaceInSpace = new Map<string, string>();
  effect(() => {
    const segs = routeStore.segments();
    const path = routeStore.currentPath();
    const params = routeStore.params();
    const ds = datasetStore.currentDataset();
    if (!ds || segs[0] !== 'space' || !datasetAddressedBy(ds, segs[1] ?? '')) return;
    const query = new URLSearchParams(params).toString();
    lastPlaceInSpace.set(ds.id, query ? `${path}?${query}` : path);
  });

  async function navigateToSpace(spaceId: string, view?: string): Promise<void> {
    // spaceId may be a local id or a shared id — no shape-guessing needed with refs.
    const ds = datasetStore.datasets().find((d) => datasetAddressedBy(d, spaceId));

    /*
      Back to the space you are standing in, from an overlay in front of it: close the overlay, and go
      nowhere.

      Settings, profile and about are drawn over the space without touching its address, so the space
      is still exactly where it was underneath. Navigating as well sent it to its own root — for a
      self-routing template that is a different screen, and what somebody had selected lives in the
      address it left. The workshop's call is `?call=`, so returning from a profile page dropped the
      call, and every panel about it went blank until it was chosen again.

      Only from an overlay, and only for the space already on screen. Clicking the current space with
      nothing in front of it still goes to its root, which is how the sidebar takes you home, and a
      caller naming a view knows where it wants to be.
    */
    const segs = routeStore.segments();
    if (
      shellStore.activeView() &&
      !view &&
      ds &&
      datasetStore.currentDataset()?.id === ds.id &&
      segs[0] === 'space' &&
      datasetAddressedBy(ds, segs[1] ?? '')
    ) {
      shellStore.closeView();
      return;
    }

    /*
      Switching only when the space is actually changing — the same guard the route effect below
      carries, and missing here.

      Clicking the space you are already in is ordinary: it is how you get back from the settings
      overlay, which leaves the route where it was. Re-switching to it costs a `hasCoreSchema`, an
      `installModules` and a `refreshSpace` round trip for nothing, so it is skipped — which also
      keeps the two navigation paths saying the same thing.
    */
    // Asked before the switch below, which makes every space the current one.
    const arrivingFromHere = Boolean(
      ds && datasetStore.currentDataset()?.id === ds.id && segs[0] === 'space' && datasetAddressedBy(ds, segs[1] ?? ''),
    );
    if (ds && datasetStore.currentDataset()?.id !== ds.id) {
      // Pre-load space templates before switching so the template and data arrive together
      await templateStore.preloadSpaceTemplates(ds);
      await datasetStore.switchDataset(ds.id);
    }
    // If no dataset found, route change alone will show the join gate

    /*
      The section being read, if that is what the segment on screen is.

      Carrying it across is what keeps somebody on About as they walk from space to space, and it
      has to ask whether the segment names a section at all. Two things live at that depth and are
      not sections: a host route (`record`), and a self-routing template's own screen (Workshop's
      `canvas`, Discord's `channel`). Both were carried, and both name a section no space has.

      Against `routableViews` rather than this space's enabled list — the destination decides what
      it has, and gating on the *source's* switches would refuse to carry a section the reader is
      looking at merely because they had hidden it somewhere else.
    */
    const here = segs[0] === 'space' ? (segs[2] ?? '') : '';
    const carried = sections.routableViews().some((v) => v.segment === here) ? here : '';
    /*
      The canonical segment, not the one the caller happened to hold. `spaceId` here may be either
      form — a sidebar row passes the local id, a share link the shared one — and both resolve, so
      without this one space ended up with two addresses depending on how you reached it.
    */
    const base = '/space/' + (ds ? canonicalSpaceId(ds) : spaceId);
    /*
      A section only where the destination HAS sections, and otherwise the space itself — whose own
      index decides, exactly as `switchTemplate` leaves it.

      This said `'about'`, which assumed the space shape of every template. A space whose default is
      a self-routing one — Workshop, Discord — has no `about` route, so entering it from the sidebar
      landed on its catch-all and said "No such page" until you pressed a nav button. It is also the
      last of the four places that spelled a space path by hand; the rest went when `SPACE_ROUTE_PATH`
      became one literal.

      A named `view` is always taken: a caller that asked for one knows what it is asking for, and
      `openRecordRef`'s is a host route rather than a section.
    */
    const section = view ?? (ds && !sections.usesViewsFor(ds.id) ? '' : carried);
    shellStore.closeView();
    /*
      Back where you were in it, when you have been in it this session and are arriving from somewhere
      else — see `lastPlaceInSpace`. Not for the space already on screen, where a click is the way to
      its root; not for a caller naming a view, which knows where it wants to be; and a space not yet
      visited still carries the section across, as above.
    */
    const returning = ds && !view && !arrivingFromHere ? lastPlaceInSpace.get(ds.id) : undefined;
    if (returning) {
      routeStore.navigate(returning);
      broadcastSpaceNavigation(spaceId);
      return;
    }
    routeStore.navigate(section ? `${base}/${section}` : base);
    // Notify embedded app iframes (e.g. Flux) after the dataset has switched
    broadcastSpaceNavigation(spaceId);
  }

  /**
   * Go to whatever a record reference names.
   *
   * One implementation behind three surfaces — this store member, `ModuleDatasetAccess.openRef` for
   * a feature module, and `BlockHostValue.openRef` for an embed inside a composition. All three are
   * the same question, and answering it three times is how the route and the link came to disagree
   * before `RECORD_ROUTE_PATH` was one literal.
   *
   * Four cases, and each is a decision rather than a fallthrough:
   *
   * - **A record** — the space, and its page within it.
   * - **A dataset alone** — the space itself. What a gathered space is: its identity *is* its
   *   dataset, so there is no record to open.
   * - **Relative (`we:./…`)** — resolved against the space on screen, which is what "the dataset
   *   this reference is read in" means. The segment comes off the route rather than from the
   *   dataset, so following an embed cannot silently rewrite a shared space's URL from its CID to
   *   its local id.
   * - **A person** — nothing. An agent has no page yet; a profile route would be a real feature and
   *   is not this one, and navigating somewhere arbitrary would be worse than staying put.
   * - **A system dataset** — nothing. A note kept in the Pocket names the personal space, which is
   *   not a space anyone navigates into: it has no `Space` record, no template and no sidebar row, so
   *   "going there" would land on a shell with nothing in it. The note is already where it is read,
   *   in the notes panel.
   */
  async function openRecordRef(ref: string): Promise<void> {
    const segs = routeStore.segments();
    const here = segs[0] === 'space' ? (segs[1] ?? '') : '';
    const destination = resolveRecordRef(ref, here);
    if (!destination || datasetStore.systemDatasetUuids().includes(destination.datasetId)) return;
    return navigateToSpace(destination.datasetId, destination.view);
  }

  /**
   * Tell the embedded apps which space the agent went to, so one showing a space follows (Flux opens
   * its community for it). Only the apps installed here, each at the origin its registration
   * declares: an embed in a post is a page from anywhere, and the space somebody is in is not its
   * business. `NAVIGATE_PERSPECTIVE` is the message's name on the wire, which the apps listen for.
   */
  function broadcastSpaceNavigation(communityId: string): void {
    const installed = new Set(modules.installedModules());
    const origins = moduleRegistry
      .embeds()
      .filter((embed) => installed.has(embed.id))
      // Resolved against the page, as the frame's `src` is: an app registered at a relative address
      // is served from this origin, and without a base it parsed as nothing and heard nothing.
      .map((embed) => originOf(embed.url, addressHref(platform.location())))
      .filter((origin): origin is string => origin !== null);
    if (origins.length) platform.document.postToFrames({ type: 'NAVIGATE_PERSPECTIVE', communityId }, origins);
  }

  /**
   * The space this route points at is one the agent has not joined — as a settled fact, not a
   * momentary absence.
   *
   * A join gate cannot key off `currentDataset` being null, because that is also true for the first
   * frames of a refresh: the dataset list is still arriving, and then the switch to the matching
   * dataset is itself async. Someone reloading a space they are already in got "Join this Space"
   * flashed at them in the gap.
   *
   * So this is false while the answer is unknown, and a gate reading it renders nothing until there
   * is something true to say. Both halves matter — the list having arrived, and no dataset in it
   * matching the route — because a matching dataset that has not been switched to yet is also not
   * grounds for asking someone to join.
   */
  /**
   * The path a space's own pages hang off — `/space/<segment>`, or empty outside a space.
   *
   * Exists because a template cannot build one. A link to a record has to be absolute (a browser
   * resolves a relative `href` against the current *URL*, which is wrong the moment a section has
   * sub-routes of its own), and the space's segment is not a value a schema can reach: for a shared
   * space it is its shared id, for a personal one the dataset id, and only the URL says
   * which this is.
   *
   * The segment as it currently appears rather than one recomputed from the dataset, so a link
   * built here lands in the same space the reader is already looking at — following the shape
   * `TemplateProvider` itself uses when it redirects to a space's first section.
   */
  const spacePath = memo<string>(() => {
    const segs = routeStore.segments();
    return segs[0] === 'space' && segs[1] ? `/space/${segs[1]}` : '';
  });

  const routeSpaceUnjoined = memo<boolean>(() => {
    const segs = routeStore.segments();
    if (segs[0] !== 'space' || !segs[1]) return false;
    if (!datasetStore.datasetsLoaded()) return false;
    return !datasetStore.datasets().some((d) => datasetAddressedBy(d, segs[1]));
  });

  /*
    What stands at the address while the space there cannot be drawn — the host's gate, and which of
    its two cases, or nothing yet. The rule is `spaceGateFor`'s, so another host draws the same thing
    at the same moment; this only says what WE knows. The dataset on screen is whichever is current,
    as the space's routes draw it: during a switch it is still the last one, which keeps the space
    drawn rather than flashing the gate between two spaces.
  */
  const spaceGate = memo<SpaceGate>(() => {
    const segs = routeStore.segments();
    const current = datasetStore.currentDataset();
    return spaceGateFor({
      segments: segs,
      heldKnown: datasetStore.datasetsLoaded(),
      held: !!segs[1] && datasetStore.datasets().some((d) => datasetAddressedBy(d, segs[1])),
      ...(current ? { onScreen: { weSpace: datasetStore.isWeSpace() } } : {}),
    });
  });

  // Resolve the route segment to a local dataset whenever the route changes.
  // Handles deep links, page refresh, and browser back/forward navigation.
  // For intentional navigation via navigateToSpace, this becomes a no-op
  // (dataset already switched; guard prevents double-call).
  effect(() => {
    const segs = routeStore.segments();
    if (segs[0] !== 'space' || !segs[1]) return;
    const seg = segs[1];

    const ds = datasetStore.datasets().find((d) => datasetAddressedBy(d, seg));
    if (!ds) {
      // Routing policy, not backend dialect: a segment that isn't a local id is treated as a
      // shared link the agent hasn't joined — clear the current dataset so the join gate shows.
      // Local ids (UUIDs, with hyphens) may just be momentarily missing; leave the view alone.
      if (!seg.includes('-')) datasetStore.clearCurrentDataset();
      return;
    }
    const current = untrack(datasetStore.currentDataset);
    if (current?.id === ds.id) return;
    /*
      A switch the address asked for publishes only if the address still asks for it.

      `navigateToSpace` switches the dataset first and navigates second, so for a moment the stores
      describe the new space while the URL still names the old one. A template that redirects its own
      unknown addresses — Workshop's catch-all sends `/space/<old>/about` to `./canvas` — rewrites the
      *old* space's address in that moment, and this effect read the rewrite as the reader asking for
      the old space back. The switch it started was several round trips long; by the time it landed
      the navigate had put the URL on the new space, and it published anyway: the previous space's
      data and template under the current space's URL, with nothing left to match the route and
      nothing to move it — the section guard rightly refuses to correct an address about a space it
      is not reading from.

      So the switch is told how to check, at the last moment, that the URL it was started from is
      still the URL. Untracked, because the check runs inside the switch and not in this effect.
    */
    const stillAddressed = () => {
      const now = untrack(routeStore.segments);
      return now[0] === 'space' && datasetAddressedBy(ds, now[1] ?? '');
    };
    void (async () => {
      const started = platform.elapsed();
      await templateStore.preloadSpaceTemplates(ds);
      // Its own line because the switch waits on it: a space's templates are file-storage reads.
      trace('dataset', 'switch:templates', {
        dataset: ds.id,
        ms: Math.round(platform.elapsed() - started),
        sincePageStartMs: Math.round(platform.elapsed()),
      });
      await datasetStore.switchDataset(ds.id, { stillWanted: stillAddressed });
    })();
  });

  // Prefill data for the "Initialize as WE space" gate — detected from a foreign app's own
  // model (currently just Flux's Community) when the current dataset isn't a WE space yet.
  const [foreignSpacePrefill, setForeignSpacePrefill] = distinctSignal<{
    name: string;
    description: string;
    avatar: string | null;
  } | null>(reactivity, null);

  effect(() => {
    const ds = datasetStore.currentDataset();
    const weSpace = datasetStore.isWeSpace();
    // Force a re-run once the dataset's foreign schemas have been registered — that happens in
    // switchDataset's background pass, strictly before currentDatasetEntities is set, so tracking
    // it here guarantees a second run right when model resolution is ready.
    void datasetStore.currentDatasetEntities();

    if (!ds || weSpace) {
      setForeignSpacePrefill(null);
      return;
    }

    // A foreign app's own model, so WE declares none of it; this is the one read made of it.
    const CommunityClass = getEntityForDataset('Community', ds.handle) as
      | {
          findOne(
            dataset: unknown,
            query: object,
          ): Promise<{ name?: string; description?: string; thumbnail?: string } | null>;
        }
      | undefined;
    if (!CommunityClass) {
      setForeignSpacePrefill(null);
      return;
    }

    CommunityClass.findOne(ds.handle, {})
      .then((instance: { name?: string; description?: string; thumbnail?: string } | null) => {
        if (!instance || untrack(datasetStore.currentDataset)?.id !== ds.id) return;
        setForeignSpacePrefill({
          name: instance.name ?? '',
          description: instance.description ?? '',
          avatar: instance.thumbnail ?? null,
        });
      })
      .catch(() => setForeignSpacePrefill(null));
  });

  /**
   * The uri each dataset the agent has held this session is shared at, by id — what a module holds
   * for it, kept so a removal can still be told in those terms after the dataset has left the list.
   * A plain map: nothing renders from it, and it only grows by what the agent has held.
   */
  const heldUris = new Map<string, string>();
  effect(() => {
    for (const ds of datasetStore.datasets()) if (ds.sharedUri) heldUris.set(ds.id, ds.sharedUri);
  });

  /** Whether a route segment names the space with this shared id: by it, or by the id the space has on this device. */
  const addressedBySpace = (spaceId: string, segment: string | undefined) =>
    segment === spaceId ||
    datasetAddressedBy(
      datasetStore.datasets().find((d) => datasetAddressedBy(d, spaceId)),
      segment,
    );

  /*
    What modules borrow of this part: the space's collection, and the ability to name a space and to
    go to one. Returned, and registered by the composition (`wireHost`).

    Lent from here because this is the store that holds both halves — the names and pictures the
    sidebar renders, and `navigateToSpace`. A module needs them now that its state can outlive the
    space on screen: a call the user has walked away from has to be able to say which space it is in
    and offer the way back, and before that "the space" was always the one being looked at.

    Keyed by uri and normalised through `sharedIdOf`, so a module holding the backend's uri for a space
    and a sidebar row holding its bare shared id are the same space — the comparison this store already has to
    make everywhere else.
  */
  const showCallOnScreen = (recordId: string, datasetUri: string | null) => {
    const value = callParamToWrite({
      segments: routeStore.segments(),
      current: routeStore.params().call || null,
      recordId,
      datasetUri,
      spaceIdOf: sharedIdOf,
      namesSpace: addressedBySpace,
    });
    if (value) routeStore.setParam('call', value);
  };
  const callsInPlace = () => templateStore.currentTemplate?.meta?.callsInPlace === true;
  /**
   * Resolves once the space on screen has settled on its template. A warm arrival shows the space's own
   * template at once and reads this agent's override a moment later, so what `callsInPlace` says before
   * then can be the other template's. Bounded: a template that never settles must not hold a call back.
   */
  const templateSettled = async (): Promise<void> => {
    for (let waited = 0; templateStore.spaceTemplatePending() && waited < TEMPLATE_WAIT_MS; waited += TEMPLATE_POLL_MS)
      await new Promise<void>((resolve) => platform.timers.setTimeout(resolve, TEMPLATE_POLL_MS));
  };
  const moduleHostServices: ModuleHostServices = {
    // The collection, off the space on screen's record — the list's row from the first frame — so
    // the Feed starts from it rather than reading the record again.
    spaceRoot: () => spaceRoot(),
    /*
      The call the address names — published here because this is a store that reads routes and a
      module is not.

      The param rather than anything derived: it is what a reload restores and what a pasted link
      carries, which is the whole reason a module cannot hold this itself. Empty reads as null, so
      "no call named" and "named nothing" are the same answer rather than an empty string a caller
      might act on.
    */
    callOnScreen: () => routeStore.params().call || null,
    // The write half, for the moment this agent joins a call — see `callParamToWrite` for when it
    // writes. Replaces rather than pushes: joining a call is not a page somebody navigated to.
    showCallOnScreen,
    /*
      The call's own page, in the call's space — so starting, joining or going back to a call lands on
      the full-page call. Switches space first where the call is in another one. A template that draws
      the call itself (`meta.callsInPlace`) has no page to go to, so the address only names the call.
    */
    callsInPlace,
    showCallPage: (recordId, datasetUri) => {
      const segs = routeStore.segments();
      const space = datasetUri ? sharedIdOf(datasetUri) : segs[0] === 'space' ? (segs[1] ?? '') : '';
      const callSpace = space || segs[1];
      // The address names the call's space by its shared id or by its id on this device. Asked again
      // after a wait: leaving the space while its template loaded must not be undone by a late answer.
      const inCallSpace = (at = routeStore.segments()) => at[0] === 'space' && addressedBySpace(callSpace, at[1]);
      // The page of the space the address is on, so a later choice of another page can be told from a re-address.
      const pageOf = (at = routeStore.segments()) => at.slice(2).join('/');
      /*
        Whether the address is on the page the call found, or on the one the template itself moved it to.
        A template with sections corrects an address naming no enabled section to its first one as soon
        as it settles (`sectionLanding`, the TemplateProvider's section guard) — nobody chose that, so
        it is not a later choice that the call must yield to. Another page than either is.
      */
      const unmoved = (recorded: string) => {
        const now = pageOf();
        if (now === recorded) return true;
        if (!hasViewsMarker(templateStore.currentTemplate?.routes)) return false;
        const landing = sectionLanding(recorded, {
          routableViews: sections.routableViews(),
          enabledViewIds: sections.enabledViewIds(),
          nav: sections.viewNav(),
        });
        return landing !== null && now === landing;
      };
      const onScreen = inCallSpace(segs);
      const requestedPage = pageOf(segs);
      const page = `record/CollectionBlock?${queryString({ kind: 'call', id: recordId, call: recordId })}`;
      /*
        Which presentation is the call's space's to say, so it is asked after that space is on screen —
        the template read before the switch is the one being left, and a call between a template that
        draws calls in place and one that does not got the other's presentation. Naming the call in the
        address is only done inside the call's own space (`callParamToWrite`) either way.
      */
      if (onScreen) {
        if (!templateStore.spaceTemplatePending()) {
          if (callsInPlace()) return showCallOnScreen(recordId, datasetUri);
          if (!recordId || !space) return;
          void navigateToSpace(space, page);
          return;
        }
        void templateSettled().then(() => {
          // Another page opened meanwhile is the person's later choice: the call does not replace it.
          if (!inCallSpace() || !unmoved(requestedPage)) return;
          if (callsInPlace()) return showCallOnScreen(recordId, datasetUri);
          if (recordId && space) return navigateToSpace(space, page);
        });
        return;
      }
      if (!space) return;
      // Nothing to name, so nothing to go to: only a template that draws calls in place has a call to clear.
      if (!recordId) return callsInPlace() ? showCallOnScreen(recordId, datasetUri) : undefined;
      let arrivedPage = '';
      void navigateToSpace(space)
        .then(() => {
          arrivedPage = pageOf();
        })
        .then(templateSettled)
        .then(() => {
          if (!inCallSpace() || !unmoved(arrivedPage)) return;
          return callsInPlace() ? showCallOnScreen(recordId, datasetUri) : navigateToSpace(space, page);
        });
    },
    /*
      A module's part, on the page of this space that draws it: the template as written, and the
      sections this space's navigation lists — see `pageOfPart`. Fresh: `pageOfPart` answers for the
      page as it draws with nothing in its query, so the address is that page with none. Restoring
      the query last used there could land on another view of that page — a channel or a canvas
      named in the query, which draws something else — or, from that view, not move at all.
    */
    showPart: (part: string) => {
      const base = spacePath();
      if (!base) return false;
      const page = pageOfPart(templateStore.currentTemplate, sections.spaceViews(), part);
      if (page === null) return false;
      routeStore.navigate(page ? `${base}/${page}` : base, { fresh: true });
      return true;
    },
    datasets: {
      get: (uri: string) => {
        const id = sharedIdOf(uri);
        if (!id) return undefined;
        const row = spaceRows().find((r) => r.spaceId === id || r.id === id);
        return row ? { name: row.name, avatar: row.avatar || undefined } : undefined;
      },
      open: (uri: string) => {
        const id = sharedIdOf(uri);
        if (id) void navigateToSpace(id);
      },
      /*
        Removal, as an event, so a module can end what belongs to a dataset that is gone.

        Translated from the dataset id `onDatasetRemoved` reports into the uri a module actually
        holds — a call anchors on `Focus.datasetUri`, which is the dataset's own `sharedUri`, and the
        two are different strings for the same space. By the time the removal is heard the dataset
        has left the list, so the uri is the one remembered while it was held (`heldUris`). A
        personal space has no uri and no module anchors to one, so answering nothing for it is
        right rather than a gap.
      */
      onRemoved: (cb: (datasetUri: string) => void) =>
        spaces.onRemoved((uuid) => {
          const uri = heldUris.get(uuid);
          if (uri) cb(uri);
        }),
      // The host parses the reference and knows where a record's page is; a module holding one
      // should not have to restate either. See `ModuleDatasetAccess.openRef`.
      openRef: (ref: string) => void openRecordRef(ref),
    },
  };

  /*
    Which dataset is on screen, for the shell's instances bound to one — a space chat shows only
    while its space is current. Lent, and handed to the shell by the composition, because
    `ShellStore` is composed before the store that knows.

    A chat is bound to the *local* dataset id, not `Space.uuid` — that field is the creator's own
    local uuid, synced verbatim into every member's copy (see `spaceSelfWhere`). On a joined space it
    names a dataset this device does not hold, so a gate on it would hide the chat of every member but
    the creator, and the chat it did open would pin a session to nobody's dataset.
  */
  const datasetOnScreen = (datasetId: string) => datasetStore.currentDataset()?.id === datasetId;

  const members: Pick<
    SpaceStore,
    | 'currentSpace'
    | 'spacePath'
    | 'routeSpaceUnjoined'
    | 'spaceGate'
    | 'foreignSpacePrefill'
    | 'landmarks'
    | 'landmarksLoaded'
    | 'navigateToSpace'
    | 'openRecordRef'
  > = {
    currentSpace,
    spacePath,
    routeSpaceUnjoined,
    spaceGate,
    foreignSpacePrefill,
    landmarks: spaceLandmarks,
    landmarksLoaded,
    navigateToSpace,
    openRecordRef,
  };

  return { members, root: spaceRoot, moduleHostServices, datasetOnScreen };
}

export type SpaceNavigation = ReturnType<typeof createSpaceNavigation>;
