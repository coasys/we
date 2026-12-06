/**
 * Who administers a space, and the checks every write and every read are judged by. Part of
 * `PolicyStore` — see `../PolicyStore.ts`.
 *
 * All read a space's rules the same way: the space on screen from its live reads, any other space
 * when something needs it, kept a few seconds. "Administers" has one meaning wherever it is asked —
 * `administers` in `shared/spaceRoles.ts`: whoever holds `admin`, or whoever made the space while
 * nobody does — applied only to roles that have been read. A space whose rules have not been read
 * this session has no answer yet, rather than a guess.
 */
import { isPolicyRefusal, SELF_PERSONS } from '@we/backend-shared';
import {
  type DatasetProxy,
  type EntityReadCheck,
  type EntityWriteCheck,
  Policy,
  Role,
  RoleGrant,
  Space,
  storedRead,
} from '@we/entities';
import type { LiveQuery } from '@we/query';

import { datasetOfHandle } from '../../datasetIdentity';
import {
  createPolicyCheck,
  createPolicyReadCheck,
  governedBy,
  type GovernedSpace,
  policyHistory,
  SpaceArriving,
  type SpaceStanding,
} from '../../spacePolicy';
import { administers, rolesView } from '../../spaceRoles';
import { isSpaceAwaitingRecord, isSpaceSelf, spaceSelfWhere, withSpaceAddress } from '../../spaceSync';
import { isSystemDataset } from '../../systemDatasets';
import type { PolicyContext } from './context';
import { readPolicyVersions, type SpacePolicy } from './policy';
import { grantRowsOf, myPerson, type PolicyRoles, STORED_GRANTS } from './roles';

/** Spaces other than the one on screen are remembered this long — see `governedElsewhere`. */
export const GOVERNED_TTL_MS = 5_000;

/**
 * The one check every backend asks before a write, made of the rules a space keeps — its policy, and
 * the agreement its task states ask for — asked in order. A refusal of a real write is said here, so
 * a store that swallows its own errors still tells the person why nothing happened. A speculative
 * write (`speculative`) is refused as any write is, and draws nothing, but is not said: the
 * speculation a real run follows would say it a second time, and a preview's was never pressed.
 */
export function composeWriteCheck(
  toasts: { error: (message: string) => void },
  rules: EntityWriteCheck[],
): EntityWriteCheck {
  return async (write) => {
    try {
      for (const rule of rules) await rule(write);
    } catch (error) {
      if (isPolicyRefusal(error) && !write.speculative) toasts.error(error.message);
      throw error;
    }
  };
}

export interface SpaceGovernanceDeps extends PolicyContext {
  roles: Pick<PolicyRoles, 'roleViews' | 'history' | 'rolesLoaded' | 'authorPerson' | 'personOf'>;
  policy: Pick<SpacePolicy, 'policyLoaded' | 'currentStanding'>;
}

export function createSpaceGovernance(deps: SpaceGovernanceDeps) {
  const { reactivity, platform, sessionStore: session, datasetStore, mySpaces, currentSpace, roles, policy } = deps;
  const { untrack } = reactivity;
  const { personOf } = roles;

  /** The dataset a write names, among the ones this agent has open. */
  function datasetOfWrite(handle: unknown) {
    const known = [
      ...datasetStore.datasets(),
      datasetStore.rootDataset(),
      datasetStore.personalDataset(),
      datasetStore.testDataset(),
    ].filter((d): d is NonNullable<typeof d> => Boolean(d));
    return datasetOfHandle(known, handle);
  }

  /*
    Spaces other than the one on screen, read when a write reaches one or something offers one's
    settings, and kept a few seconds — long enough that a write of several records reads them once,
    short enough that a change to another space's rules is not held over.
  */
  const governedElsewhere = new Map<string, { at: number; space: Promise<GovernedSpace | null> }>();

  /** The global discovery space or the marketplace. */
  function isDirectory(ds: { id: string }): boolean {
    const directories = [untrack(datasetStore.globalDataset), untrack(datasetStore.marketplaceDataset)];
    return directories.some((directory) => directory?.id === ds.id);
  }

  /**
   * A dataset this agent already knows is a space: the space on screen, or one it holds a record of.
   *
   * Never the global discovery space or the marketplace. Both are joined datasets like any other, so
   * with one open it reads as the space on screen, and a listing written there (`listInGlobal`,
   * `syncSpaceToParent`) was refused as still arriving whenever its record was not there yet. They
   * are directories, not a community this agent belongs to; their records are judged by their own
   * `Space` where one is read, and otherwise not judged, as for any dataset that is not a space.
   */
  function knownSpace(ds: { id: string; sharedId?: string }): boolean {
    if (isDirectory(ds)) return false;
    if (ds.id === datasetStore.currentDataset()?.id && datasetStore.isWeSpace()) return true;
    return untrack(mySpaces).some((space) => isSpaceSelf(space, ds));
  }

  /*
    A read that fails here throws, and the check refuses the write as `unreadable`, as it does for the
    policy: no roles means no admins and the creator's word, so a failed read must not count as none.
    A failed read of the `Space` record refuses too: it does not say the dataset is not a space, so
    only the directories, which are exempt, are left unjudged by one. A read that answers with no
    `Space` record does not say it either: for a known space, or a joined dataset that is not another
    app's (`isSpaceAwaitingRecord`), it is the record still syncing, and it is refused as still
    arriving. A joined space may be unlisted and off screen all that time, with its content already
    in. The dataset on screen as another app's (`isWeSpace` false) is not waiting: WE's schema is in
    it only once somebody is making it a space, and AD4M checks that space's root while its record is
    still staged, where no read sees it.

    One space is matched by its local id even once it is shared: the creator's own, in the moment
    between publishing it and writing its address onto its record. That write is the one that makes
    the record match by address, so refusing it would leave the space never matching itself. Only
    the creator's dataset holds a `Space` whose `uuid` is its own id — a joiner's never does, and a
    listed copy in the discovery space names its creator's dataset — so a joiner still waits.
  */
  async function readGovernedSpace(ds: { id: string; sharedId?: string; handle: DatasetProxy }) {
    const read = (where: ReturnType<typeof spaceSelfWhere>) =>
      Space.findAll(ds.handle, { where }).catch((error: unknown) => {
        if (isDirectory(ds)) return [];
        throw error;
      }) as Promise<Space[]>;
    let selves = await read(spaceSelfWhere(ds));
    // Found by its local id, the creator's record lacks its address: it is given it (`withSpaceAddress`).
    if (!selves.length && ds.sharedId) selves = (await read({ uuid: ds.id })).map((s) => withSpaceAddress(ds, s));
    const [self] = selves;
    if (!self) {
      const joined = Boolean(ds.sharedId) && !isDirectory(ds);
      const another = ds.id === datasetStore.currentDataset()?.id && !datasetStore.isWeSpace();
      const awaited = joined && !another && (await isSpaceAwaitingRecord(session.backendPorts()?.schemas, ds.handle));
      if (knownSpace(ds) || awaited) throw new SpaceArriving();
      return null;
    }
    const [roleRecords, grants, versions] = await Promise.all([
      // As stored: these are what records are judged by, the rule records included.
      Role.findAll(ds.handle, storedRead({})),
      RoleGrant.findAll(ds.handle, STORED_GRANTS),
      readPolicyVersions(ds.handle, personOf),
    ]);
    const grantRows = await grantRowsOf(grants, personOf);
    const standing: SpaceStanding = {
      roles: rolesView(roleRecords, grantRows),
      creator: self.author ? await personOf(self.author) : null,
      history: { roles: roleRecords, grants: grantRows },
    };
    return governedBy(policyHistory(versions, standing), standing);
  }

  /** The dataset a handle names, when it is one that can be a space: not one of the agent's own. */
  function spaceDataset(handle: unknown) {
    const ds = datasetOfWrite(handle);
    if (!ds || isSystemDataset(ds.name) || datasetStore.systemDatasetUuids().includes(ds.id)) return null;
    return ds;
  }

  /** The space a dataset is, with its rules — `null` for anything that is not a space. */
  async function governedSpace(handle: unknown): Promise<GovernedSpace | null> {
    const ds = spaceDataset(handle);
    if (!ds) return null;
    if (ds.id === datasetStore.currentDataset()?.id && policy.policyLoaded() && roles.rolesLoaded() && currentSpace()) {
      return governedBy(roles.history(), policy.currentStanding());
    }
    const cached = governedElsewhere.get(ds.id);
    if (cached && platform.now() - cached.at < GOVERNED_TTL_MS) return cached.space;
    const space = readGovernedSpace(ds);
    // Nothing is remembered about a dataset that is not a space yet: the first record a new space
    // is given is its own `Space`, and every write after it is the space's.
    governedElsewhere.set(ds.id, { at: platform.now(), space });
    // A space whose rules could not be read is read again on the next write, not held as unreadable.
    const forget = () => governedElsewhere.delete(ds.id);
    void space.then((found) => {
      if (!found) forget();
    }, forget);
    return space;
  }

  /*
    The latest answer to "do I administer it?" for each space read this session that is not on screen,
    by dataset id. Drawn, never used to judge: the write and read checks read through `governedSpace`
    and its few seconds. Whatever offers a space's settings asks again when it opens, so a stale
    answer lasts no longer than one visit.
  */
  const [administeredElsewhere, setAdministeredElsewhere] = reactivity.signal<Record<string, boolean>>({});

  /**
   * Read a space's rules — the space on screen from its live reads, any other through the write
   * check's own reads and their few seconds — and remember whether this agent administers it.
   */
  async function governance(uuid: string): Promise<GovernedSpace | null> {
    const ds = untrack(datasetStore.datasets).find((d) => d.id === uuid);
    if (!ds?.handle) return null;
    const space = await governedSpace(ds.handle);
    if (space) {
      const answer = administers(space.roles, myPerson(session), space.creator);
      const was = untrack(administeredElsewhere);
      if (was[uuid] !== answer) setAdministeredElsewhere({ ...was, [uuid]: answer });
    }
    return space;
  }

  /**
   * Whether this agent administers a space — see `administers` — or `null` while its rules have not
   * been read this session.
   *
   * **A UI affordance, not enforcement.** This decides whether to *offer* the controls; the policy,
   * judged at the write check and the read check, is what protects.
   *
   * A personal space has nobody else to answer to. The space on screen answers from its live roles,
   * and by who made it until they have been read, so its creator's controls are there at first
   * paint. Any other space answers from its latest read (`governance`), and `null` before one.
   */
  function canAdministerSpace(uuid: string): boolean | null {
    const space = mySpaces().find((s) => s.uuid === uuid);
    if (!space) return false;
    if (!space.url) return true;
    if (uuid === datasetStore.currentDataset()?.id) {
      if (roles.rolesLoaded())
        return administers(roles.roleViews(), myPerson(session), roles.authorPerson() ?? space.author ?? null);
      // Made from any of my devices.
      return Boolean(space.author && session.ownDids().includes(space.author));
    }
    return administeredElsewhere()[uuid] ?? null;
  }

  /**
   * The same question about the space on screen, as a value a schema can read.
   *
   * A plain accessor rather than a memo: it reads its signals when called, so it is reactive either
   * way, and cheap enough that memoising buys nothing.
   */
  const canAdministerCurrentSpace = (): boolean => {
    const uuid = currentSpace()?.uuid;
    return uuid ? canAdministerSpace(uuid) === true : false;
  };

  const policyCheck = createPolicyCheck({
    me: () => Promise.resolve(myPerson(session)),
    personOf,
    space: governedSpace,
  });

  /*
    Reads are far more frequent than writes, so a dataset that is not a space is remembered as that
    for the same few seconds, here and not for writes: a read it leaves unjudged hides nothing.
  */
  const notSpaces = new WeakMap<object, number>();
  /*
    Live views being judged, by dataset id, and what tells them to judge again: no record they hold
    need change for what it counts as to change. A space's rules are followed as stored while any view
    of it is open, so rules that arrive or change, here or from another device, reach it.
  */
  interface Watched {
    listeners: Set<() => void>;
    changed: () => void;
    stop: () => void;
    /** The timer of a read of the rules that is already due — see `rereadRules`. */
    retry?: unknown;
  }
  const watched = new Map<string, Watched>();

  function followRules(ds: { id: string; handle: DatasetProxy }): Watched {
    const listeners = new Set<() => void>();
    const changed = () => {
      governedElsewhere.delete(ds.id);
      notSpaces.delete(ds.handle as object);
      for (const listener of [...listeners]) listener();
    };
    // The questions the policy store asks of the space on screen, so one subscription each there. The
    // space's own record is followed on screen too: a view may stay open once the space is left.
    const queries: LiveQuery<unknown>[] = [
      Policy.query(ds.handle, storedRead({})),
      RoleGrant.query(ds.handle, STORED_GRANTS),
      Space.query(ds.handle, storedRead({})),
    ];
    // Once when all have answered, rather than once each, and then on every change.
    const unheard = new Set<unknown>(queries);
    for (const query of queries) {
      query.subscribe((snapshot) => {
        if (snapshot.status === 'loading') return;
        unheard.delete(query);
        if (!unheard.size) changed();
      });
    }
    const entry: Watched = {
      listeners,
      changed,
      stop: () => {
        if (entry.retry !== undefined) platform.timers.clearTimeout(entry.retry);
        queries.forEach((query) => query.dispose());
      },
    };
    return entry;
  }
  reactivity.onCleanup(() => {
    for (const entry of watched.values()) entry.stop();
    watched.clear();
  });

  function watchRules(handle: unknown, onChange: () => void): () => void {
    const ds = untrack(() => spaceDataset(handle));
    if (!ds) return () => {};
    let entry = watched.get(ds.id);
    if (!entry) watched.set(ds.id, (entry = followRules(ds)));
    const { listeners, stop } = entry;
    listeners.add(onChange);
    return () => {
      if (!listeners.delete(onChange) || listeners.size) return;
      watched.delete(ds.id);
      stop();
    };
  }

  /*
    A read of the rules that failed may succeed later with nothing new to follow, so the views holding
    records back for it are told to ask again, once the failed answer would no longer be remembered.
  */
  function rereadRules(handle: unknown): void {
    const ds = untrack(() => spaceDataset(handle));
    const entry = ds && watched.get(ds.id);
    if (!entry || entry.retry !== undefined) return;
    entry.retry = platform.timers.setTimeout(() => {
      entry.retry = undefined;
      entry.changed();
    }, GOVERNED_TTL_MS);
  }

  /*
    The space on screen is judged by the store's live reads, which take in a change after the queries
    above have heard it, so its views are told again once they have.
  */
  reactivity.effect(() => {
    policy.policyLoaded();
    roles.rolesLoaded();
    roles.history();
    roles.authorPerson();
    const uuid = currentSpace() && datasetStore.currentDataset()?.id;
    if (uuid) untrack(() => watched.get(uuid)?.changed());
  });

  const judgedBy = createPolicyReadCheck({
    personOf,
    isBot: (did) => (session.backendPorts()?.persons ?? SELF_PERSONS).isBot(did),
    unreadable: rereadRules,
    space: async (handle) => {
      const key = handle as object;
      const asked = notSpaces.get(key);
      if (asked !== undefined && platform.now() - asked < GOVERNED_TTL_MS) return null;
      // A read made inside a computation must not make it follow the store's own signals.
      const space = await untrack(() => governedSpace(handle));
      if (!space) notSpaces.set(key, platform.now());
      return space;
    },
  });
  const readCheck: EntityReadCheck = Object.assign(judgedBy, { watch: watchRules });

  return { governance, canAdministerSpace, canAdministerCurrentSpace, policyCheck, readCheck };
}

export type SpaceGovernance = ReturnType<typeof createSpaceGovernance>;
