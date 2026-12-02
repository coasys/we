/**
 * Who stands where in a space, and what its rules allow: its roles and who holds them, whether this
 * agent administers a space, the policy in force, and the write check every write is judged by. Part
 * of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * Both are read live rather than once: somebody made an admin by another member is owed the controls
 * that come with it now, and a rule an admin changed holds from the next write, not the next space
 * switch. What the records mean is `shared/spaceRoles.ts` and `shared/spacePolicy.ts`.
 *
 * Everything compares persons rather than signing keys — so a role granted to somebody covers every
 * device they speak from. Who I am is the session's one answer (`me.person`, read with `ownDids`);
 * anybody else's key goes through the backend's `PersonPort`.
 */
import { isPolicyRefusal, isRecordExists, SELF_PERSONS, validatePolicy } from '@we/backend-shared';
import {
  type DatasetProxy,
  deriveIdentityId,
  type EntityWriteCheck,
  Policy,
  Role,
  RoleGrant,
  settledIdentityDomain,
  Space,
} from '@we/entities';
import type { SpaceStarter } from '@we/schema-shared';

import { datasetOfHandle } from '../../datasetIdentity';
import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import { oneAtATime } from '../../oneAtATime';
import { perSpace } from '../../perSpace';
import {
  createPolicyCheck,
  type GovernedSpace,
  POLICY_PRESETS,
  policyInForce,
  type PolicyPreset,
  type PolicyVersion,
  policyView,
  presetOf,
  SpaceArriving,
  type SpacePolicyView,
  type SpaceStanding,
} from '../../spacePolicy';
import {
  ADMIN_ROLE,
  ADMIN_ROLE_RECORD,
  administers,
  cannotRevoke,
  type RoleGrantRow,
  type RoleRow,
  rolesOf,
  rolesView,
  type RoleView,
} from '../../spaceRoles';
import { isSpaceSelf, spaceSelfWhere, withSpaceAddress } from '../../spaceSync';
import { isSystemDataset } from '../../systemDatasets';
import { deriveSlug } from '../../utils';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext, SpaceSession } from './context';
import type { SpaceOnScreen } from './onScreen';
import type { SpaceList } from './spaces';
import type { LiveRows } from './types';

export interface SpaceRolesDeps extends SpaceContext {
  spaces: { members: Pick<SpaceList['members'], 'mySpaces'> };
  onScreen: Pick<SpaceOnScreen, 'currentSpace'>;
}

/** The grant records as the store holds them. */
const grantRowsOf = (grants: RoleGrant[]): RoleGrantRow[] =>
  grants.map((g) => ({
    id: g.id,
    role: g.role,
    agent: g.agent,
    createdAt: g.createdAt as RoleGrantRow['createdAt'],
    revokedAt: g.revokedAt,
  }));

/** Spaces other than the one on screen are remembered this long — see `governedElsewhere`. */
const GOVERNED_TTL_MS = 5_000;

/**
 * Who the viewer is, as a person: the session's own answer (`me.person`, from the one read of who this
 * device speaks for), this device's key until it has one, or null with nobody signed in. Never asked
 * of `PersonPort`, which answers for other keys.
 */
const myPerson = (session: Pick<SpaceSession, 'me'>): string | null => {
  const me = session.me();
  return me?.person ?? me?.did ?? null;
};

/**
 * The person a signing key speaks for. One of mine is answered from the session (`myPerson`), so
 * every comparison with me uses the one read of who I am; anybody else's through the backend's
 * `PersonPort`, the key itself on a backend with none.
 */
const personFor = async (
  session: Pick<SpaceSession, 'me' | 'ownDids' | 'backendPorts'>,
  did: string,
): Promise<string> => {
  if (session.ownDids().includes(did)) return myPerson(session) ?? did;
  return (await (session.backendPorts()?.persons ?? SELF_PERSONS).personOf(did)) ?? did;
};

/*
  Roles are written here rather than by a declared operation, and that is the format's rule, not a
  gap: what decides who may write is never written by an operation, so a template cannot reach it
  through one. They follow the operations' slug rule all the same — derived from the name, refused
  when the space holds it — and its identity: a role's id derives from its slug as a vocabulary
  create's does, within the space's own record, so two nodes naming one role at once write one record.
*/
async function createRoleRecord(dataset: DatasetProxy, fields: { slug: string; name: string; description?: string }) {
  const id = await deriveIdentityId('Role', [['slug', fields.slug]], await settledIdentityDomain(dataset));
  try {
    await Role.create(dataset, fields, { id });
  } catch (error) {
    // Made meanwhile, by another node or another press: the role asked for is there.
    if (!isRecordExists(error)) throw error;
  }
}

/**
 * The `admin` role, when the space has none yet, and its creator's grant of it — see `Role`. Written
 * by the space list at the create press, before anything about the space is read, so it needs only
 * who is signed in: a plain function rather than a member of the roles part.
 */
export async function writeAdminGrant(session: Pick<SpaceSession, 'me'>, dataset: DatasetProxy) {
  const me = myPerson(session);
  if (!me) return;
  const existing = (await Role.findAll(dataset, { where: { slug: ADMIN_ROLE } }).catch(() => [])) as Role[];
  if (!existing.length) await createRoleRecord(dataset, { ...ADMIN_ROLE_RECORD });
  await RoleGrant.create(dataset, { role: ADMIN_ROLE, agent: me });
}

/**
 * The starting policy, written by the space's creator before it is shared — and only by them, as
 * the admin grant is: a member joining later must never write a first version of their own, which
 * would compete with the creator's. A starter's `policy` names the preset.
 *
 * Without one nothing is written, and the space reads as `open`: what every space did before it had
 * a policy. `community` is offered in People rather than chosen for everybody, because some shared
 * work is edited by members who did not make it — a call's interpretation switch, a transcript line
 * from another participant's device, a suggested change to somebody else's record, a board's
 * columns — and `community` keeps editing to a record's author and the space's admins.
 */
export async function writeStartingPolicy(dataset: DatasetProxy, starter: SpaceStarter | undefined): Promise<void> {
  const preset = starter?.policy;
  if (!preset) return;
  await Policy.create(dataset, { document: POLICY_PRESETS[preset].policy });
}

/**
 * The one check every backend asks before a write, made of the rules a space keeps — its policy, and
 * the agreement its task states ask for — asked in order. A refusal of a real write is said here, so
 * a store that swallows its own errors still tells the person why nothing happened. A speculative
 * write (`speculative`) is refused as any write is, and draws nothing, but is not said: the
 * speculation a real run follows would say it a second time, and a preview's was never pressed.
 */
export function composeWriteCheck(
  toasts: Pick<SpaceContext['toasts'], 'error'>,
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

export function createSpaceRoles(deps: SpaceRolesDeps) {
  const { reactivity, platform, toasts, sessionStore: session, datasetStore, spaces, onScreen } = deps;
  const { memo, effect, untrack, batch } = reactivity;
  const { mySpaces } = spaces.members;
  const { currentSpace } = onScreen;

  // The space on screen's roles, as read.
  const [roleRows, setRoleRows] = reactivity.signal<RoleRow[]>([]);
  const [grantRows, setGrantRows] = reactivity.signal<RoleGrantRow[]>([]);
  const [rolesLoaded, setRolesLoaded] = distinctSignal(reactivity, false);
  /** Who made the space on screen, as a person — see `PersonPort`. */
  const [authorPerson, setAuthorPerson] = distinctSignal<string | null>(reactivity, null);
  // The space's policy versions, as read.
  const [policyRows, setPolicyRows] = reactivity.signal<PolicyVersion[]>([]);
  const [policyLoaded, setPolicyLoaded] = distinctSignal(reactivity, false);

  const roleViews = memo<RoleView[]>(() => rolesView(roleRows(), grantRows()));

  /**
   * Whether this agent may change what every member of a space sees.
   *
   * **A UI affordance, not enforcement.** A shared space is one every member can write to; nothing
   * stops another member's client writing a section of its own. This decides whether to *offer* the
   * controls, which is worth doing — an owner should see what is theirs to manage — but it must never
   * be described to the user as protection. The policy, judged at the write check below, is what
   * protects.
   *
   * Answered from the space's roles: whoever holds `admin` administers it, or its creator while nobody
   * does (`administers` in `shared/spaceRoles.ts`). A space's roles are read once it is open, so a
   * space in the list that is not the one on screen still answers by who made it.
   *
   * A predicate rather than an inline `author === me` in each template, because what "may
   * administer" means keeps growing: templates asking the question by name follow it; templates that
   * had compared two DIDs would all need editing.
   */
  function canAdministerSpace(uuid: string): boolean {
    const space = mySpaces().find((s) => s.uuid === uuid);
    if (!space) return false;
    // A personal space has no one else to answer to.
    if (!space.url) return true;
    // The space on screen answers from its roles. Any other space, whose roles are not read until it
    // is opened, answers as it always has: by who made it.
    if (uuid === datasetStore.currentDataset()?.id && rolesLoaded()) {
      return administers(roleViews(), myPerson(session), authorPerson() ?? space.author ?? null);
    }
    // Made from any of my devices.
    return Boolean(space.author && session.ownDids().includes(space.author));
  }

  /**
   * The same question about the space on screen, as a value a schema can read.
   *
   * `canAdministerSpace` is an action, and an expression cannot call one — so every template that
   * wanted to gate a control on "may I change what everyone here sees?" wrote
   * `x.author == me.did` instead. That is a *different* question: it asks who made the row, not who
   * runs the space, and it is why a template installed into a space by one member could not be
   * removed by anybody else, the space's own author included. Asked here, the answer can grow
   * (several admins, roles) without every template being rewritten.
   *
   * A plain accessor rather than a memo: it reads its signals when called, so it is reactive either
   * way, and cheap enough that memoising buys nothing.
   */
  const canAdministerCurrentSpace = (): boolean => {
    const uuid = currentSpace()?.uuid;
    return uuid ? canAdministerSpace(uuid) : false;
  };

  const personOf = (did: string) => personFor(session, did);

  effect(() => {
    const author = currentSpace()?.author;
    if (!author) return setAuthorPerson(null);
    void personOf(author).then((person) => {
      if (currentSpace()?.author === author) setAuthorPerson(person);
    });
  });

  /** The space on screen, when it is one of WE's — the one the roles and the policy are read from. */
  const weSpaceOnScreen = () => {
    const dataset = datasetStore.currentDataset();
    return dataset?.handle && datasetStore.isWeSpace() ? { id: dataset.id, handle: dataset.handle } : undefined;
  };

  /*
    The space's roles and grants, for the space on screen. Not loaded on a failed read: the write
    check then reads the roles itself, and refuses while it can't. A re-read after a change leaves
    them loaded meanwhile.
  */
  const rolesHere = perSpace(reactivity, {
    store: 'SpaceStore',
    what: 'the space’s roles',
    space: weSpaceOnScreen,
    read: (dataset) => Promise.all([Role.findAll(dataset), RoleGrant.findAll(dataset)]),
    apply: ([roles, grants]) => {
      applyRoles(roles);
      applyGrants(grants);
    },
    empty: () => {
      setRoleRows([]);
      setGrantRows([]);
    },
    loaded: setRolesLoaded,
    emptyOnFailure: false,
    quiet: true,
  });
  const reloadRoles = () => rolesHere.reload();

  /** The space's role records, as the store holds them — from a read, or from what a watch pushed. */
  function applyRoles(roles: Role[]): void {
    setRoleRows(roles.map((r) => ({ id: r.id, slug: r.slug, name: r.name, description: r.description })));
  }

  /** The space's grants, likewise. */
  function applyGrants(grants: RoleGrant[]): void {
    setGrantRows(grantRowsOf(grants));
  }

  rolesHere.each(({ handle: dataset }) => {
    batch(() => {
      setRoleRows([]);
      setGrantRows([]);
      setRolesLoaded(false);
    });
    const schemas = session.backendPorts()?.schemas;
    // A space made before roles existed has neither entity installed; `ensure` is the diff-first
    // install the kinds of involvement use.
    const installed = (async () => {
      if (schemas) {
        for (const Model of [Role, RoleGrant]) await schemas.ensure(dataset, Model as never).catch(() => undefined);
      }
    })();
    // A half that is missing would change who administers the space: roles are not loaded without both.
    let halves = 0;
    let both = true;
    const half = (loaded: boolean) => {
      both &&= loaded;
      if (++halves === 2 && both) setRolesLoaded(true);
    };
    /*
      Each watch pushes its own model's records whole, which is all its half of the roles is made of —
      so its first result is the read, and a change is applied from it, the other half left as it is.
      A half is in once its watch opened, or once it was read after its watch failed to open.
    */
    const followHalf = <T>(query: () => LiveRows<T>, read: () => Promise<T[]>, apply: (rows: T[]) => void) =>
      followLive(
        reactivity,
        async (current) => {
          await installed;
          return current() ? query() : undefined;
        },
        { store: 'SpaceStore', what: 'the space’s roles', apply, stored: { read }, settled: half },
      );
    followHalf(
      () => Role.query(dataset, {}) as LiveRows<Role>,
      () => Role.findAll(dataset),
      applyRoles,
    );
    followHalf(
      () => RoleGrant.query(dataset, {}) as LiveRows<RoleGrant>,
      () => RoleGrant.findAll(dataset),
      applyGrants,
    );
  });

  const myRoles = memo<string[]>(() => rolesOf(roleViews(), myPerson(session)));

  /** The open space's dataset, for a change only whoever administers it may make. Throws otherwise. */
  function administeredDataset(what: string): DatasetProxy {
    const p = datasetStore.currentDataset()?.handle;
    if (!p) throw new Error('No space is open');
    if (!canAdministerCurrentSpace()) throw new Error(`Only whoever administers this space can ${what}`);
    return p;
  }

  async function createRole(config: { name: string; description?: string }): Promise<void> {
    const name = config?.name?.trim();
    if (!name) return;
    const p = administeredDataset('name its roles');
    const slug = deriveSlug(name);
    if (!slug) return;
    if (((await Role.findAll(p, { where: { slug } }).catch(() => [])) as Role[]).length) {
      toasts.error('This space already has one called that.');
      return;
    }
    await createRoleRecord(p, { slug, name, description: config.description?.trim() ?? '' });
    await reloadRoles();
  }

  async function updateRole(slug: string, updates: { name?: string; description?: string }): Promise<void> {
    const p = administeredDataset('change its roles');
    const fields = {
      ...(updates?.name?.trim() ? { name: updates.name.trim() } : {}),
      ...(updates?.description !== undefined ? { description: updates.description.trim() } : {}),
    };
    if (!Object.keys(fields).length) return;
    for (const record of (await Role.findAll(p, { where: { slug } }).catch(() => [])) as Role[]) {
      await Role.update(p, record.id, fields);
    }
    await reloadRoles();
  }

  async function grantRole(slug: string, agent: string): Promise<void> {
    if (!slug || !agent) return;
    const p = administeredDataset('give its roles');
    const person = await personOf(agent);
    if (
      roleViews()
        .find((role) => role.slug === slug)
        ?.holders.includes(person)
    )
      return;
    await RoleGrant.create(p, { role: slug, agent: person });
    await reloadRoles();
  }

  async function revokeRole(slug: string, agent: string): Promise<void> {
    if (!slug || !agent) return;
    const p = administeredDataset('take its roles away');
    const person = await personOf(agent);
    const refused = cannotRevoke(roleViews(), slug, person);
    if (refused) {
      toasts.error(refused);
      return;
    }
    // Marked rather than deleted: the policy's history is judged by who held what when. See `RoleGrant`.
    const revokedAt = new Date(platform.now()).toISOString();
    for (const grant of grantRows().filter((g) => g.role === slug && g.agent === person && !g.revokedAt)) {
      await RoleGrant.update(p, grant.id, { revokedAt });
    }
    await reloadRoles();
  }

  /*
    ── Policy ───────────────────────────────────────────────────────────────────────────────────

    The space's rules: who may do what to its records. A version per `Policy` record, the one in
    force worked out by `policyInForce`.

    The same rules are what the write check judges every write by. It is registered here, once,
    because only this store knows which dataset is which space and who holds what in it; every
    backend asks it from its own write path. See `shared/spacePolicy.ts`.
  */
  const currentStanding = (): SpaceStanding => ({
    roles: roleViews(),
    creator: authorPerson() ?? currentSpace()?.author ?? null,
    history: { roles: roleRows(), grants: grantRows() },
  });
  const currentPolicy = memo(() => policyInForce(policyRows(), currentStanding()));
  const currentPolicyView = memo<SpacePolicyView>(() =>
    policyView(currentPolicy(), currentStanding(), myPerson(session), policyLoaded() && rolesLoaded()),
  );

  /** Every version, with its author as a person. Rejects when they cannot be read: no versions is the open policy. */
  async function readPolicyVersions(dataset: DatasetProxy): Promise<PolicyVersion[]> {
    return policyVersionsOf(await Policy.findAll(dataset));
  }

  /** The policy records as versions — from a read, or from what a watch pushed. */
  function policyVersionsOf(rows: Policy[]): Promise<PolicyVersion[]> {
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        document: row.document,
        createdAt: row.createdAt as PolicyVersion['createdAt'],
        author: row.author ? await personOf(row.author) : null,
      })),
    );
  }

  /*
    The space's policy, for the space on screen. Loaded only with the versions in: while they cannot
    be read, the write check reads them itself.
  */
  const policyHere = perSpace(reactivity, {
    store: 'SpaceStore',
    what: 'the space’s policy',
    space: weSpaceOnScreen,
    read: readPolicyVersions,
    apply: setPolicyRows,
    empty: () => setPolicyRows([]),
    loaded: setPolicyLoaded,
    emptyOnFailure: false,
    quiet: true,
  });
  const reloadPolicy = () => policyHere.reload();

  policyHere.each(({ handle: dataset }) => {
    batch(() => {
      setPolicyRows([]);
      setPolicyLoaded(false);
    });
    const schemas = session.backendPorts()?.schemas;
    followLive(
      reactivity,
      async (current) => {
        // A space made before policies existed has the entity uninstalled; see the roles effect above.
        if (schemas) await schemas.ensure(dataset, Policy as never).catch(() => undefined);
        // The query's first result is every version, which is what a read would have given.
        return current() ? Policy.query(dataset, {}) : undefined;
      },
      {
        store: 'SpaceStore',
        what: 'the space’s policy',
        /*
          The pushed rows are every version, whole — the read `reloadPolicy` makes — so a new version is
          applied from them, once its authors are resolved. A later push supersedes an earlier one still
          resolving, and loaded is not told before the newest push's versions are in.
        */
        map: policyVersionsOf,
        // Loaded with the rows: a push after an opening that gave none is how the policy recovers.
        apply: (versions) =>
          batch(() => {
            setPolicyRows(versions);
            setPolicyLoaded(true);
          }),
        /*
          No page of versions reached `policyRows`: the watch failed to open, or the newest page could
          not be turned into versions. An empty list is the open policy, which would judge every write,
          so the stored versions are read instead, and the policy is loaded only once that read is in.
          While they cannot be read, the policy stays not loaded: the write check then reads it for
          each write, and refuses the write when that read fails too.
        */
        stored: { read: () => readPolicyVersions(dataset) },
      },
    );
  });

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
    Spaces other than the one on screen, read when a write reaches one and kept a few seconds — long
    enough that a write of several records reads them once, short enough that a change to another
    space's rules is not held over.
  */
  const governedElsewhere = new Map<string, { at: number; space: Promise<GovernedSpace | null> }>();

  /**
   * A dataset this agent already knows is a space: the space on screen, or one it holds a record of.
   *
   * Never the global discovery space or the marketplace. Both are joined datasets like any other, so
   * with one open it reads as the space on screen, and a listing written there (`listInGlobal`,
   * `syncSpaceToParent`) was refused as still arriving whenever its record was not there yet. They
   * are directories, not a community this agent belongs to; their records are judged by their own
   * `Space` where one is read, and otherwise not judged, as for any dataset not known to be a space.
   */
  function knownSpace(ds: { id: string; sharedId?: string }): boolean {
    const directories = [untrack(datasetStore.globalDataset), untrack(datasetStore.marketplaceDataset)];
    if (directories.some((directory) => directory?.id === ds.id)) return false;
    if (ds.id === datasetStore.currentDataset()?.id && datasetStore.isWeSpace()) return true;
    return untrack(mySpaces).some((space) => isSpaceSelf(space, ds));
  }

  /*
    A read that fails here throws, and the check refuses the write as `unreadable`, as it does for the
    policy: no roles means no admins and the creator's word, so a failed read must not count as none.
    A failed read of the `Space` record refuses too, where the dataset is known to be a space; for any
    other dataset it cannot be told from one that is not a space, and is not judged, as before. So
    does a read that answers with no `Space` record for a known space: that is the record still
    syncing, not a dataset that is not a space, and it is refused as still arriving.

    One space is matched by its local id even once it is shared: the creator's own, in the moment
    between publishing it and writing its address onto its record. That write is the one that makes
    the record match by address, so refusing it would leave the space never matching itself. Only
    the creator's dataset holds a `Space` whose `uuid` is its own id — a joiner's never does, and a
    listed copy in the discovery space names its creator's dataset — so a joiner still waits.
  */
  async function readGovernedSpace(ds: { id: string; sharedId?: string; handle: DatasetProxy }) {
    const read = (where: ReturnType<typeof spaceSelfWhere>) =>
      Space.findAll(ds.handle, { where }).catch((error: unknown) => {
        if (knownSpace(ds)) throw error;
        return [];
      }) as Promise<Space[]>;
    let selves = await read(spaceSelfWhere(ds));
    // Found by its local id, the creator's record lacks its address: it is given it (`withSpaceAddress`).
    if (!selves.length && ds.sharedId) selves = (await read({ uuid: ds.id })).map((s) => withSpaceAddress(ds, s));
    const [self] = selves;
    if (!self) {
      if (knownSpace(ds)) throw new SpaceArriving();
      return null;
    }
    const [roles, grants, versions] = await Promise.all([
      Role.findAll(ds.handle) as Promise<Role[]>,
      RoleGrant.findAll(ds.handle) as Promise<RoleGrant[]>,
      readPolicyVersions(ds.handle),
    ]);
    const grantRows = grantRowsOf(grants);
    const standing: SpaceStanding = {
      roles: rolesView(roles, grantRows),
      creator: self.author ? await personOf(self.author) : null,
      history: { roles, grants: grantRows },
    };
    return { ...standing, policy: policyInForce(versions, standing) };
  }

  /** The space a dataset is, with its rules — `null` for anything that is not a space. */
  async function governedSpace(handle: unknown): Promise<GovernedSpace | null> {
    const ds = datasetOfWrite(handle);
    if (!ds || isSystemDataset(ds.name) || datasetStore.systemDatasetUuids().includes(ds.id)) return null;
    if (ds.id === datasetStore.currentDataset()?.id && policyLoaded() && rolesLoaded() && currentSpace()) {
      return { ...currentStanding(), policy: currentPolicy() };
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

  const policyCheck = createPolicyCheck({
    me: () => Promise.resolve(myPerson(session)),
    personOf,
    space: governedSpace,
  });
  /*
    The check every backend asks before a write, as far as the space's policy goes. The space store
    composes it with the task workflow's agreement rule (`composeWriteCheck`) into the one check the
    composition registers (`wireHost`), which takes it away again when the composition ends — and only it: a newer
    composition's check, registered before this one ends, stays the one asked.
  */
  async function setPolicyPreset(preset: PolicyPreset): Promise<void> {
    const chosen = POLICY_PRESETS[preset];
    if (!chosen) return;
    const p = datasetStore.currentDataset()?.handle;
    if (!p) throw new Error('No space is open');
    if (presetOf(currentPolicy()) === preset) return;
    const problems = validatePolicy(chosen.policy);
    if (problems.length) throw new Error(problems.join(' '));
    // Judged by the write check like any other write: `Policy.edit` under the version in force.
    await Policy.create(p, { document: chosen.policy });
    await reloadPolicy();
  }

  /*
    One change to a role at a time, per role, and one change of preset at a time: each reads what is
    held before it writes — whether the space has the role yet, whether a person already holds it, the
    preset in force — so two quick presses on one role must not both read before either wrote. Roles,
    grants and the policy are never an operation's to write (they are what judges every write), so
    they are queued here, by `oneAtATime`, the way an operation's `serial` key would queue it.
  */
  const queue = oneAtATime();
  const byRole = (slug: string) => `role ${slug}`;

  const members: Pick<
    SpaceStore,
    | 'canAdministerSpace'
    | 'canAdministerCurrentSpace'
    | 'roles'
    | 'myRoles'
    | 'rolesLoaded'
    | 'createRole'
    | 'updateRole'
    | 'grantRole'
    | 'revokeRole'
    | 'policy'
    | 'setPolicyPreset'
  > = {
    canAdministerSpace,
    canAdministerCurrentSpace,
    roles: roleViews,
    myRoles,
    rolesLoaded,
    createRole: (config) => queue(byRole(deriveSlug(config?.name?.trim() ?? '')), () => createRole(config)),
    updateRole: (slug, updates) => queue(byRole(slug), () => updateRole(slug, updates)),
    grantRole: (slug, agent) => queue(byRole(slug), () => grantRole(slug, agent)),
    revokeRole: (slug, agent) => queue(byRole(slug), () => revokeRole(slug, agent)),
    policy: currentPolicyView,
    setPolicyPreset: (preset) => queue('policy', () => setPolicyPreset(preset)),
  };

  return { members, policyCheck };
}

export type SpaceRoles = ReturnType<typeof createSpaceRoles>;
