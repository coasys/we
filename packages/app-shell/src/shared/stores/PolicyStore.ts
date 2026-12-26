/**
 * What `policyStore` offers: who administers a space, its roles and who holds them, the rules in
 * force, and the write check every write is judged by.
 *
 * Three parts under `policy/`, each a factory over the reactivity port: the roles of the space on
 * screen (`roles.ts`), its policy (`policy.ts`), which roles fill each app's slots (`wiring.ts`), and the reading of any space's rules that both the
 * admin answer and the write check use (`writeCheck.ts`). Built after the space store, whose spaces and
 * space on screen it reads; the space store is lent the admin answer for the rows it draws.
 *
 * **What "administers" means** is one function, `administers` in `shared/spaceRoles.ts`: whoever holds
 * the space's `admin` role, or whoever made the space while nobody does; a personal space is its
 * owner's. The UI asks it here, the policy takes its `admin` fact from it (`actorFacts`), and the
 * operations that only an administrator may run check the same thing in their own steps. Whether
 * somebody may change the rules themselves is a separate question with its own answer,
 * `can(Policy.edit)`.
 *
 * People are held to any of this only where the backend enforces a space's rules
 * (`BackendPorts.enforcesSpaceRules`). Elsewhere the roles and rules are kept and shown, and everybody
 * may do anything.
 */
import type { Policy as PolicyDocument } from '@we/backend-shared';
import type { EntityWriteCheck, FlowActionCheck } from '@we/entities';
import type { Accessor } from '@we/reactivity';

import { oneAtATime } from '../oneAtATime';
import type { GovernedSpace, PolicyPreset, PolicyRuleInput, SpacePolicyView } from '../spacePolicy';
import type { RoleView } from '../spaceRoles';
import { deriveSlug } from '../utils';
import type { WiringEntry } from '../wiring';
import { createPolicyContext, type PolicyContext } from './policy/context';
import { createSpacePolicy } from './policy/policy';
import { createPolicyRoles } from './policy/roles';
import { type AppToWire, createPolicyWiring, type WiringView } from './policy/wiring';
import { createSpaceGovernance } from './policy/writeCheck';

export interface PolicyStore {
  /**
   * Whether this agent may change what every member of that space sees, by the id of the space's dataset
   * here (never the `uuid` on its record: that is the creator's id for it) — or `null` while that space's
   * rules have not been read this session. See {@link PolicyStore.governance}.
   */
  canAdministerSpace: (datasetId: string) => boolean | null;
  /** The same, about the space on screen, as something an expression can read. */
  canAdministerCurrentSpace: Accessor<boolean>;
  /**
   * Whether the roles name this agent as who administers the space on screen, whether or not people are
   * held to them: whose app does the shared work that only one should.
   */
  administersCurrentSpace: Accessor<boolean>;
  /**
   * Read a space's rules, and with them whether this agent administers it: the space on screen from
   * its live reads, any other through the write check's own reads, kept a few seconds. What the host
   * asks when something offers the settings of a space that is not on screen.
   */
  governance: (uuid: string) => Promise<GovernedSpace | null>;
  /**
   * Whether this agent may take `action` (`Template.edit`, `TaskBlock.create`) in a space, by its
   * dataset id, on `record` as read — what something asks before it offers a change, such as an
   * agent choosing which tools to hand a model. Not enforcement: the write check judges the write.
   */
  may: (datasetId: string, action: string, record?: Record<string, unknown> | null) => Promise<boolean>;
  /**
   * The same question as a value something drawn can read, for an action not on a record
   * (`Bundle.install`): from the space's rules as last read, and `null` while they have not been read
   * this session. {@link PolicyStore.governance} reads them.
   */
  mayOffer: (datasetId: string, action: string) => boolean | null;
  /**
   * The host's own view, behind `myRoles`, the policy and who administers the space. A template
   * queries the `Role`, `RoleGrant` and `RoleRevocation` records.
   */
  roles: Accessor<RoleView[]>;
  /** The slugs of the roles the viewer holds here. */
  myRoles: Accessor<string[]>;
  /** The space has been asked for its roles. An empty list is otherwise "not fetched yet". */
  rolesLoaded: Accessor<boolean>;
  /**
   * Name a role this community holds — "Moderator" — with the glyph and palette hue it is drawn in,
   * if given. Only whoever administers the space.
   */
  createRole: (config: { name: string; description?: string; icon?: string; color?: string }) => Promise<void>;
  /** Rename a role, change what it says it means, or how it looks. Its slug, which grants hold, stays. */
  updateRole: (
    slug: string,
    updates: { name?: string; description?: string; icon?: string; color?: string },
  ) => Promise<void>;
  /** Give `agent` the role. Only whoever administers the space; holding it already is no change. */
  grantRole: (slug: string, agent: string) => Promise<void>;
  /** Take the role from `agent`. Refused for the last admin — see `cannotRevoke`. */
  revokeRole: (slug: string, agent: string) => Promise<void>;
  /**
   * The space's policy in force — who may do what to its records — as a template reads it:
   * `{ loaded, preset, permissions, frozen, me, roles, sentences }`. Pass it to `can()`.
   */
  policy: Accessor<SpacePolicyView>;
  /** Replace the space's policy with a preset: `open` or `community`. Only whoever may change the rules. */
  setPolicyPreset: (preset: PolicyPreset) => Promise<void>;
  /** Replace the space's policy with `policy`, as a new version. What the assistant's rule changes write. */
  setPolicy: (policy: PolicyDocument) => Promise<void>;
  /** Set who alone may make, change or delete a kind of record, or anything. See `withRule`. */
  setPolicyRule: (rule: PolicyRuleInput) => Promise<void>;
  /** Take out the rule at `index` of `policy.rules`. */
  removePolicyRule: (index: number) => Promise<void>;
  /**
   * Which of the space's roles and kinds of involvement fill each installed app's slots, in the space
   * on screen: one entry per app that declares any, `{ bundle, slots }`, each slot `{ slot, kind, hint,
   * to, uses }` with `to` absent while it is unwired. A template queries the `Wiring` records.
   */
  wirings: Accessor<WiringView[]>;
  /**
   * The wiring setting a space up for an app leaves in force, written as a new version when it changes:
   * what the space wired stays, a new slot is filled by the role or kind of the slot's own name where
   * there is one, and nothing else is guessed. What the bundle store asks before it installs the app's
   * workflows.
   */
  wireApp: (datasetId: string, app: AppToWire) => Promise<{ entries: WiringEntry[]; problems: string[] }>;
  /**
   * Fill one of an app's slots in the space on screen with a role (or, for a part slot, a kind of
   * involvement) by its slug, or leave it unwired with an empty one, and install the app's workflows
   * again to count it. Only whoever may change the wiring (`Wiring.edit`).
   */
  rewire: (bundle: string, slot: string, to: string | null) => Promise<void>;
}

export interface PolicyStoreDeps extends Omit<PolicyContext, 'weSpaceOnScreen'> {
  /**
   * The space whose settings are open while it is not on screen, by dataset id — the page a space
   * list's gear goes to. Its rules are read when it opens, so the page answers who administers it.
   */
  settingsOpenFor?: Accessor<string | null>;
}

/** The store, and the policy half of the write check the composition registers. */
export interface PolicyStoreWithCheck {
  store: PolicyStore;
  policyCheck: EntityWriteCheck;
  /** The check every backend's workflows ask before a start or an ask (`registerFlowActionCheck`). */
  flowCheck: FlowActionCheck;
}

export function createPolicyStore(deps: PolicyStoreDeps): PolicyStoreWithCheck {
  const ctx = createPolicyContext(deps);
  const { reactivity } = ctx;

  // The admin answer reads the parts below, and the role writes ask it: lent once it is built.
  let administersHere: () => boolean = () => false;
  const roles = createPolicyRoles({ ...ctx, administersHere: () => administersHere() });
  const policy = createSpacePolicy({ ...ctx, roles });
  const governance = createSpaceGovernance({ ...ctx, roles, policy });
  administersHere = governance.canAdministerCurrentSpace;
  const wiring = createPolicyWiring(ctx);

  /*
    A space's settings opened while it is not on screen: its rules are read, so the page can say who
    administers it. Asked on every opening, and answered within the write check's few seconds.
  */
  reactivity.effect(() => {
    const uuid = deps.settingsOpenFor?.();
    if (uuid) void governance.governance(uuid).catch(() => undefined);
  });

  /*
    One change to a role at a time, per role, and one change of preset at a time: each reads what is
    held before it writes — whether the space has the role yet, whether a person already holds it, the
    preset in force — so two quick presses on one role must not both read before either wrote. Roles,
    grants and the policy are never an operation's to write (they are what judges every write), so
    they are queued here, by `oneAtATime`, the way an operation's `serial` key would queue it.
  */
  const queue = oneAtATime();
  const byRole = (slug: string) => `role ${slug}`;

  const store: PolicyStore = {
    canAdministerSpace: governance.canAdministerSpace,
    canAdministerCurrentSpace: governance.canAdministerCurrentSpace,
    administersCurrentSpace: governance.administersCurrentSpace,
    governance: governance.governance,
    may: governance.may,
    mayOffer: governance.mayOffer,
    roles: roles.roleViews,
    myRoles: roles.myRoles,
    rolesLoaded: roles.rolesLoaded,
    createRole: (config) => queue(byRole(deriveSlug(config?.name?.trim() ?? '')), () => roles.createRole(config)),
    updateRole: (slug, updates) => queue(byRole(slug), () => roles.updateRole(slug, updates)),
    grantRole: (slug, agent) => queue(byRole(slug), () => roles.grantRole(slug, agent)),
    revokeRole: (slug, agent) => queue(byRole(slug), () => roles.revokeRole(slug, agent)),
    policy: policy.currentPolicyView,
    setPolicyPreset: (preset) => queue('policy', () => policy.setPolicyPreset(preset)),
    // Queued with the presets: each reads the version in force before writing the next.
    setPolicy: (next) => queue('policy', () => policy.setPolicy(next)),
    setPolicyRule: (rule) => queue('policy', () => policy.setPolicyRule(rule)),
    removePolicyRule: (index) => queue('policy', () => policy.removePolicyRule(index)),
    wirings: wiring.wirings,
    // One wiring change per app at a time: each reads the version in force before writing the next.
    wireApp: (datasetId, app) => queue(`wiring ${datasetId} ${app.id}`, () => wiring.wireApp(datasetId, app)),
    rewire: (bundle, slot, to) =>
      queue(`wiring ${ctx.weSpaceOnScreen()?.id ?? ''} ${bundle}`, () => wiring.rewire(bundle, slot, to)),
  };
  return { store, policyCheck: governance.policyCheck, flowCheck: governance.flowCheck };
}

/** The space store's half of what the policy store answers, lent once it is built. */
export type SpaceAdministration = Pick<
  PolicyStore,
  'canAdministerSpace' | 'canAdministerCurrentSpace' | 'administersCurrentSpace'
>;
