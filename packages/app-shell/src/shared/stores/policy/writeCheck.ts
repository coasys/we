/**
 * Who administers a space, and the write check every write is judged by. Part of `PolicyStore` —
 * see `../PolicyStore.ts`.
 *
 * Both read a space's rules the same way: the space on screen from its live reads, any other space
 * when something needs it, kept a few seconds. "Administers" has one meaning wherever it is asked —
 * `administers` in `shared/spaceRoles.ts`: whoever holds `admin`, or whoever made the space while
 * nobody does — applied only to roles that have been read. A space whose rules have not been read
 * this session has no answer yet, rather than a guess.
 *
 * All of it holds people only where the backend says so (`rulesHeld`). Where it does not, every answer
 * here is yes and no write is judged; `administersCurrentSpace` alone still says who the roles name,
 * for the work one person's app does for everybody.
 */
import { isPolicyRefusal } from '@we/backend-shared';
import {
  type DatasetProxy,
  type EntityWriteCheck,
  type FlowActionCheck,
  Role,
  RoleGrant,
  RoleRevocation,
  Space,
} from '@we/entities';

import { datasetOfHandle } from '../../datasetIdentity';
import {
  createFlowCheck,
  createPolicyCheck,
  type GovernedSpace,
  mayIn,
  policyInForce,
  SpaceArriving,
  type SpaceStanding,
} from '../../spacePolicy';
import { administers, rolesView } from '../../spaceRoles';
import { isSpaceAwaitingRecord, isSpaceSelf, spaceSelfWhere, withSpaceAddress } from '../../spaceSync';
import { isSystemDataset } from '../../systemDatasets';
import { type PolicyContext, rulesHeld } from './context';
import { readPolicyVersions, type SpacePolicy } from './policy';
import { grantRowsOf, myPerson, type PolicyRoles } from './roles';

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

/**
 * The flow check as the host registers it: a refusal is said here, as a refused write's is, so a
 * workflow surface that only reads the outcome still tells the person why nothing happened.
 */
export function sayingFlowRefusals(
  toasts: { error: (message: string) => void },
  check: FlowActionCheck,
): FlowActionCheck {
  return async (action) => {
    try {
      await check(action);
    } catch (error) {
      if (isPolicyRefusal(error)) toasts.error(error.message);
      throw error;
    }
  };
}

export interface SpaceGovernanceDeps extends PolicyContext {
  roles: Pick<PolicyRoles, 'roleViews' | 'rolesLoaded' | 'authorPerson' | 'personOf'>;
  policy: Pick<SpacePolicy, 'policyLoaded' | 'currentStanding' | 'currentPolicy'>;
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
    only the directories, which are exempt, and a dataset not known as a space that holds another
    app's schema and none of WE's (`isSpaceAwaitingRecord` false: the read fails there for want of
    the `Space` shape) are left unjudged by one. A schema check that fails, or no schema port, refuses, here and below. A read that answers with no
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
      Space.findAll(ds.handle, { where }).catch(async (error: unknown) => {
        if (isDirectory(ds)) return [];
        // Another app's dataset has no `Space` shape, so the read fails there: it is not a space.
        if (!knownSpace(ds) && !(await isSpaceAwaitingRecord(session.backendPorts()?.schemas, ds.handle))) return [];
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
    const [roleRecords, grants, revocations, versions] = await Promise.all([
      Role.findAll(ds.handle) as Promise<Role[]>,
      RoleGrant.findAll(ds.handle) as Promise<RoleGrant[]>,
      RoleRevocation.findAll(ds.handle) as Promise<RoleRevocation[]>,
      readPolicyVersions(ds.handle, personOf),
    ]);
    const grantRows = grantRowsOf(grants, revocations);
    const standing: SpaceStanding = {
      roles: rolesView(roleRecords, grantRows),
      creator: self.author ? await personOf(self.author) : null,
      history: { roles: roleRecords, grants: grantRows },
    };
    return { ...standing, policy: policyInForce(versions, standing) };
  }

  /** The space a dataset is, with its rules — `null` for anything that is not a space. */
  async function governedSpace(handle: unknown): Promise<GovernedSpace | null> {
    const ds = datasetOfWrite(handle);
    if (!ds || isSystemDataset(ds.name) || datasetStore.systemDatasetUuids().includes(ds.id)) return null;
    if (ds.id === datasetStore.currentDataset()?.id && policy.policyLoaded() && roles.rolesLoaded() && currentSpace()) {
      return { ...policy.currentStanding(), policy: policy.currentPolicy() };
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
    by dataset id. Drawn, never used to judge a write: the write check reads through `governedSpace`
    and its few seconds. Whatever offers a space's settings asks again when it opens, so a stale
    answer lasts no longer than one visit.
  */
  const [administeredElsewhere, setAdministeredElsewhere] = reactivity.signal<Record<string, boolean>>({});
  /** The latest read of each space read this session that is not on screen, by dataset id: what `mayOffer` judges by. */
  const [readElsewhere, setReadElsewhere] = reactivity.signal<Record<string, GovernedSpace>>({});

  /**
   * Read a space's rules — the space on screen from its live reads, any other through the write
   * check's own reads and their few seconds — and remember whether this agent administers it.
   */
  async function governance(datasetId: string): Promise<GovernedSpace | null> {
    const ds = untrack(datasetStore.datasets).find((d) => d.id === datasetId);
    if (!ds?.handle) return null;
    const space = await governedSpace(ds.handle);
    if (space) {
      const answer = administers(space.roles, myPerson(session), space.creator);
      const was = untrack(administeredElsewhere);
      if (was[datasetId] !== answer) setAdministeredElsewhere({ ...was, [datasetId]: answer });
      const read = untrack(readElsewhere);
      if (read[datasetId] !== space) setReadElsewhere({ ...read, [datasetId]: space });
    }
    return space;
  }

  /**
   * Whether this agent administers a space — see `administers` — or `null` while its rules have not
   * been read this session.
   *
   * **A UI affordance, not enforcement.** This decides whether to *offer* the controls; the policy,
   * judged at the write check, is what protects.
   *
   * A personal space has nobody else to answer to. The space on screen answers from its live roles,
   * and by who made it until they have been read, so its creator's controls are there at first
   * paint. Any other space answers from its latest read (`governance`), and `null` before one.
   */
  function canAdministerSpace(datasetId: string): boolean | null {
    return administersSpace(datasetId, rulesHeld(session));
  }

  /** The answer above, with the roles held to or not. */
  function administersSpace(datasetId: string, held: boolean): boolean | null {
    // Found through the dataset: a record's own `uuid` is the creator's id for it — see `isSpaceSelf`.
    const ds = datasetStore.datasets().find((d) => d.id === datasetId);
    const space = ds ? mySpaces().find((s) => isSpaceSelf(s, ds)) : undefined;
    if (!space) return false;
    if (!space.url || !held) return true;
    if (datasetId === datasetStore.currentDataset()?.id) {
      if (roles.rolesLoaded())
        return administers(roles.roleViews(), myPerson(session), roles.authorPerson() ?? space.author ?? null);
      // Made from any of my devices.
      return Boolean(space.author && session.ownDids().includes(space.author));
    }
    return administeredElsewhere()[datasetId] ?? null;
  }

  /**
   * The same question about the space on screen, as a value a schema can read.
   *
   * A plain accessor rather than a memo: it reads its signals when called, so it is reactive either
   * way, and cheap enough that memoising buys nothing.
   */
  const canAdministerCurrentSpace = (): boolean => {
    const datasetId = datasetStore.currentDataset()?.id;
    return datasetId && currentSpace() ? canAdministerSpace(datasetId) === true : false;
  };

  /**
   * Whether the space's roles name this agent as who administers the space on screen, whether or not
   * people are held to them. Not for what to offer or allow: for a write that one person's app makes on
   * everybody's behalf, which every member's app would otherwise make at once.
   */
  const administersCurrentSpace = (): boolean => {
    const datasetId = datasetStore.currentDataset()?.id;
    return datasetId && currentSpace() ? administersSpace(datasetId, true) === true : false;
  };

  /**
   * Whether this agent may take `action` in a space, by its dataset id, as a value something drawn can
   * read: from the live reads for the space on screen, from its latest read (`governance`) for any
   * other, and `null` before one — the same answers as `canAdministerSpace`, for any action. A
   * personal space has nobody else to answer to.
   *
   * **Deciding what to offer, not enforcement**: whatever takes the action asks {@link may}, or the
   * write check judges its writes.
   */
  function mayOffer(datasetId: string, action: string): boolean | null {
    const ds = datasetStore.datasets().find((d) => d.id === datasetId);
    const space = ds ? mySpaces().find((s) => isSpaceSelf(s, ds)) : undefined;
    if (!space) return false;
    if (!space.url || !rulesHeld(session)) return true;
    const me = myPerson(session);
    if (datasetId === datasetStore.currentDataset()?.id && policy.policyLoaded() && roles.rolesLoaded())
      return mayIn({ ...policy.currentStanding(), policy: policy.currentPolicy() }, me, action);
    const read = readElsewhere()[datasetId];
    return read ? mayIn(read, me, action) : null;
  }

  /**
   * Whether this agent may take `action` in a space, by its dataset id — what something asks before
   * it offers a change rather than after the write is refused. `record` is the record the action is
   * on, as read (its `author` a signing key); absent for a create. A dataset that is not a space is
   * not judged, so anything may be offered there. A space whose rules cannot be read offers nothing.
   *
   * **Deciding what to offer, not enforcement**: the write check judges the write when it is made.
   */
  async function may(datasetId: string, action: string, record?: Record<string, unknown> | null): Promise<boolean> {
    const ds = untrack(datasetStore.datasets).find((d) => d.id === datasetId);
    if (!ds?.handle) return false;
    if (!rulesHeld(session)) return true;
    const space = await governedSpace(ds.handle).catch(() => undefined);
    if (space === undefined) return false;
    if (space === null) return true;
    const author = typeof record?.author === 'string' && record.author ? await personOf(record.author) : null;
    return mayIn(space, myPerson(session), action, record ? { ...record, author } : null);
  }

  const checkDeps = { me: () => Promise.resolve(myPerson(session)), personOf, space: governedSpace };
  const judgeWrite = createPolicyCheck(checkDeps);
  const judgeFlow = createFlowCheck(checkDeps);
  // Where nobody is held to the rules they are not read either: a rule that cannot be read refuses.
  const policyCheck: EntityWriteCheck = async (write) => {
    if (rulesHeld(session)) await judgeWrite(write);
  };
  const flowCheck: FlowActionCheck = async (flow) => {
    if (rulesHeld(session)) await judgeFlow(flow);
  };

  return {
    governance,
    canAdministerSpace,
    canAdministerCurrentSpace,
    administersCurrentSpace,
    may,
    mayOffer,
    policyCheck,
    flowCheck,
  };
}

export type SpaceGovernance = ReturnType<typeof createSpaceGovernance>;
