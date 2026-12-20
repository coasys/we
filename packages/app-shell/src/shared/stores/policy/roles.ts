/**
 * Who stands where in a space: its roles and who holds them, for the space on screen, and the changes
 * to them only whoever administers it may make. Part of `PolicyStore` — see `../PolicyStore.ts`.
 *
 * Read live rather than once: somebody made an admin by another member is owed the controls that come
 * with it now. What the records mean is `shared/spaceRoles.ts`.
 *
 * Everything compares persons rather than signing keys — so a role granted to somebody covers every
 * device they speak from. Who I am is the session's one answer (`me.person`, read with `ownDids`);
 * anybody else's key goes through the backend's `PersonPort`.
 */
import { isRecordExists, SELF_PERSONS } from '@we/backend-shared';
import {
  type DatasetProxy,
  deriveIdentityId,
  Role,
  RoleGrant,
  RoleRevocation,
  settledIdentityDomain,
} from '@we/entities';
import type { Accessor } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import { perSpace } from '../../perSpace';
import {
  ADMIN_ROLE,
  ADMIN_ROLE_RECORD,
  cannotRevoke,
  type RoleGrantRow,
  type RoleRevocationRow,
  type RoleRow,
  rolesOf,
  rolesView,
  type RoleView,
  withRevocations,
} from '../../spaceRoles';
import { deriveSlug } from '../../utils';
import type { LiveRows } from '../space/types';
import type { PolicyContext, PolicySession } from './context';

/** The revocation records as the store holds them. */
export const revocationRowsOf = (revocations: RoleRevocation[]): RoleRevocationRow[] =>
  revocations.map((r) => ({ id: r.id, grant: r.grant, createdAt: r.createdAt as RoleRevocationRow['createdAt'] }));

/** The grant records as the store holds them, each with when it was taken back, if it was. */
export const grantRowsOf = (grants: RoleGrant[], revocations: RoleRevocation[]): RoleGrantRow[] =>
  withRevocations(
    grants.map((g) => ({
      id: g.id,
      role: g.role,
      agent: g.agent,
      createdAt: g.createdAt as RoleGrantRow['createdAt'],
    })),
    revocationRowsOf(revocations),
  );

/**
 * Who the viewer is, as a person: the session's own answer (`me.person`, from the one read of who this
 * device speaks for), this device's key until it has one, or null with nobody signed in. Never asked
 * of `PersonPort`, which answers for other keys.
 */
export const myPerson = (session: Pick<PolicySession, 'me'>): string | null => {
  const me = session.me();
  return me?.person ?? me?.did ?? null;
};

/**
 * The person a signing key speaks for. One of mine is answered from the session (`myPerson`), so
 * every comparison with me uses the one read of who I am; anybody else's through the backend's
 * `PersonPort`, the key itself on a backend with none.
 */
export const personFor = async (
  session: Pick<PolicySession, 'me' | 'ownDids' | 'backendPorts'>,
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
async function createRoleRecord(
  dataset: DatasetProxy,
  fields: { slug: string; name: string; description?: string; icon?: string; color?: string },
) {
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
export async function writeAdminGrant(session: Pick<PolicySession, 'me'>, dataset: DatasetProxy) {
  const me = myPerson(session);
  if (!me) return;
  const existing = (await Role.findAll(dataset, { where: { slug: ADMIN_ROLE } }).catch(() => [])) as Role[];
  if (!existing.length) await createRoleRecord(dataset, { ...ADMIN_ROLE_RECORD });
  await RoleGrant.create(dataset, { role: ADMIN_ROLE, agent: me });
}

export interface PolicyRolesDeps extends PolicyContext {
  /** Whether this agent administers the space on screen — the store's one answer, for the role writes. */
  administersHere: Accessor<boolean>;
}

export function createPolicyRoles(deps: PolicyRolesDeps) {
  const { reactivity, toasts, sessionStore: session, currentSpace, weSpaceOnScreen, administersHere } = deps;
  const { memo, batch } = reactivity;

  // The space on screen's roles, as read.
  const [roleRows, setRoleRows] = reactivity.signal<RoleRow[]>([]);
  // The grants and revocations as read; `grantRows` is the two put together.
  const [grantRecords, setGrantRecords] = reactivity.signal<RoleGrant[]>([]);
  const [revocationRecords, setRevocationRecords] = reactivity.signal<RoleRevocation[]>([]);
  const grantRows = memo<RoleGrantRow[]>(() => grantRowsOf(grantRecords(), revocationRecords()));
  const [rolesLoaded, setRolesLoaded] = distinctSignal(reactivity, false);
  /** Who made the space on screen, as a person — see `PersonPort`. */
  const [authorPerson, setAuthorPerson] = distinctSignal<string | null>(reactivity, null);

  const roleViews = memo<RoleView[]>(() => rolesView(roleRows(), grantRows()));
  const personOf = (did: string) => personFor(session, did);

  reactivity.effect(() => {
    const author = currentSpace()?.author;
    if (!author) return setAuthorPerson(null);
    void personOf(author).then((person) => {
      if (currentSpace()?.author === author) setAuthorPerson(person);
    });
  });

  /*
    The space's roles and grants, for the space on screen. Not loaded on a failed read: the write
    check then reads the roles itself, and refuses while it can't. A re-read after a change leaves
    them loaded meanwhile.
  */
  const rolesHere = perSpace(reactivity, {
    store: 'PolicyStore',
    what: 'the space’s roles',
    space: weSpaceOnScreen,
    read: (dataset) =>
      Promise.all([Role.findAll(dataset), RoleGrant.findAll(dataset), RoleRevocation.findAll(dataset)]),
    apply: ([roles, grants, revocations]) => {
      batch(() => {
        applyRoles(roles);
        applyGrants(grants);
        applyRevocations(revocations);
      });
    },
    empty: () => {
      batch(() => {
        setRoleRows([]);
        setGrantRecords([]);
        setRevocationRecords([]);
      });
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
    setGrantRecords(grants);
  }

  /** The space's revocations, likewise. */
  function applyRevocations(revocations: RoleRevocation[]): void {
    setRevocationRecords(revocations);
  }

  rolesHere.each(({ handle: dataset }) => {
    batch(() => {
      setRoleRows([]);
      setGrantRecords([]);
      setRevocationRecords([]);
      setRolesLoaded(false);
    });
    const schemas = session.backendPorts()?.schemas;
    // A space made before roles existed has neither entity installed; `ensure` is the diff-first
    // install the kinds of involvement use.
    const installed = (async () => {
      if (schemas) {
        for (const Model of [Role, RoleGrant, RoleRevocation]) {
          await schemas.ensure(dataset, Model as never).catch(() => undefined);
        }
      }
    })();
    // A part that is missing would change who administers the space: roles are not loaded without all three.
    const PARTS = 3;
    let parts = 0;
    let all = true;
    const settled = (loaded: boolean) => {
      all &&= loaded;
      if (++parts === PARTS && all) setRolesLoaded(true);
    };
    /*
      Each watch pushes its own model's records whole, which is all its part of the roles is made of —
      so its first result is the read, and a change is applied from it, the other parts left as they
      are. A part is in once its watch opened, or once it was read after its watch failed to open.
    */
    const followPart = <T>(query: () => LiveRows<T>, read: () => Promise<T[]>, apply: (rows: T[]) => void) =>
      followLive(
        reactivity,
        async (current) => {
          await installed;
          return current() ? query() : undefined;
        },
        { store: 'PolicyStore', what: 'the space’s roles', apply, stored: { read }, settled },
      );
    followPart(
      () => Role.query(dataset, {}) as LiveRows<Role>,
      () => Role.findAll(dataset),
      applyRoles,
    );
    followPart(
      () => RoleGrant.query(dataset, {}) as LiveRows<RoleGrant>,
      () => RoleGrant.findAll(dataset),
      applyGrants,
    );
    followPart(
      () => RoleRevocation.query(dataset, {}) as LiveRows<RoleRevocation>,
      () => RoleRevocation.findAll(dataset),
      applyRevocations,
    );
  });

  const myRoles = memo<string[]>(() => rolesOf(roleViews(), myPerson(session)));

  /*
    The open space's dataset, for a change only whoever administers it may make. Throws otherwise —
    the friendly message first: the writes are judged by the write check anyway.
  */
  function administeredDataset(what: string): DatasetProxy {
    const p = deps.datasetStore.currentDataset()?.handle;
    if (!p) throw new Error('No space is open');
    if (!administersHere()) throw new Error(`Only whoever administers this space can ${what}`);
    return p;
  }

  /** A role's look, as written: an icon's name and a palette hue, each empty for the host's choice. */
  const look = (config: { icon?: string; color?: string }) => ({
    ...(config.icon !== undefined ? { icon: config.icon.trim() } : {}),
    ...(config.color !== undefined ? { color: config.color.trim() } : {}),
  });

  async function createRole(config: {
    name: string;
    description?: string;
    icon?: string;
    color?: string;
  }): Promise<void> {
    const name = config?.name?.trim();
    if (!name) return;
    const p = administeredDataset('name its roles');
    const slug = deriveSlug(name);
    if (!slug) return;
    if (((await Role.findAll(p, { where: { slug } }).catch(() => [])) as Role[]).length) {
      toasts.error('This space already has one called that.');
      return;
    }
    await createRoleRecord(p, { slug, name, description: config.description?.trim() ?? '', ...look(config) });
    await reloadRoles();
  }

  async function updateRole(
    slug: string,
    updates: { name?: string; description?: string; icon?: string; color?: string },
  ): Promise<void> {
    const p = administeredDataset('change its roles');
    const fields = {
      ...(updates?.name?.trim() ? { name: updates.name.trim() } : {}),
      ...(updates?.description !== undefined ? { description: updates.description.trim() } : {}),
      ...look(updates ?? {}),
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
    // A revocation per grant held, never a change to the grant: the policy's history is judged by who
    // held what when, and both records are append-only. See `RoleRevocation`.
    for (const grant of grantRows().filter((g) => g.role === slug && g.agent === person && !g.revokedAt)) {
      await RoleRevocation.create(p, { grant: grant.id });
    }
    await reloadRoles();
  }

  return {
    roleRows,
    grantRows,
    roleViews,
    rolesLoaded,
    authorPerson,
    myRoles,
    personOf,
    createRole,
    updateRole,
    grantRole,
    revokeRole,
  };
}

export type PolicyRoles = ReturnType<typeof createPolicyRoles>;
