/**
 * The space's rules: who may do what to its records. A version per `Policy` record, the one in force
 * worked out by `policyInForce`, read live for the space on screen so a rule an admin changed holds
 * from the next write, not the next space switch. Part of `PolicyStore` — see `../PolicyStore.ts`.
 */
import { type Policy as PolicyDocument, validatePolicy } from '@we/backend-shared';
import { type DatasetProxy, Policy } from '@we/entities';
import type { SpaceStarter } from '@we/schema-shared';

import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import { perSpace } from '../../perSpace';
import {
  POLICY_PRESETS,
  policyChangeProblems,
  policyInForce,
  type PolicyPreset,
  type PolicyRuleInput,
  type PolicyVersion,
  policyView,
  presetOf,
  type SpacePolicyView,
  type SpaceStanding,
  withRule,
} from '../../spacePolicy';
import { type PolicyContext, rulesHeld } from './context';
import { myPerson, type PolicyRoles } from './roles';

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
  if (preset !== 'open' && preset !== 'community') return;
  await Policy.create(dataset, { document: POLICY_PRESETS[preset].policy });
}

/** Every version, with its author as a person. Rejects when they cannot be read: no versions is the open policy. */
export function readPolicyVersions(
  dataset: DatasetProxy,
  personOf: (did: string) => Promise<string>,
): Promise<PolicyVersion[]> {
  return Policy.findAll(dataset).then((rows) => policyVersionsOf(rows, personOf));
}

/** The policy records as versions — from a read, or from what a watch pushed. */
function policyVersionsOf(rows: Policy[], personOf: (did: string) => Promise<string>): Promise<PolicyVersion[]> {
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      document: row.document,
      createdAt: row.createdAt as PolicyVersion['createdAt'],
      author: row.author ? await personOf(row.author) : null,
    })),
  );
}

export interface SpacePolicyDeps extends PolicyContext {
  roles: Pick<PolicyRoles, 'roleViews' | 'roleRows' | 'grantRows' | 'authorPerson' | 'rolesLoaded' | 'personOf'>;
}

export function createSpacePolicy(deps: SpacePolicyDeps) {
  const { reactivity, sessionStore: session, datasetStore, currentSpace, weSpaceOnScreen, roles } = deps;
  const { memo, batch } = reactivity;
  const { personOf } = roles;

  // The space's policy versions, as read.
  const [policyRows, setPolicyRows] = reactivity.signal<PolicyVersion[]>([]);
  const [policyLoaded, setPolicyLoaded] = distinctSignal(reactivity, false);

  /** Who stands where in the space on screen, as its policy judges it. */
  const currentStanding = (): SpaceStanding => ({
    roles: roles.roleViews(),
    creator: roles.authorPerson() ?? currentSpace()?.author ?? null,
    history: { roles: roles.roleRows(), grants: roles.grantRows() },
  });
  const currentPolicy = memo(() => policyInForce(policyRows(), currentStanding(), rulesHeld(session)));
  const currentPolicyView = memo<SpacePolicyView>(() =>
    policyView(
      currentPolicy(),
      currentStanding(),
      myPerson(session),
      policyLoaded() && roles.rolesLoaded(),
      rulesHeld(session),
    ),
  );

  /*
    The space's policy, for the space on screen. Loaded only with the versions in: while they cannot
    be read, the write check reads them itself.
  */
  const policyHere = perSpace(reactivity, {
    store: 'PolicyStore',
    what: 'the space’s policy',
    space: weSpaceOnScreen,
    read: (dataset) => readPolicyVersions(dataset, personOf),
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
        // A space made before policies existed has the entity uninstalled; see the roles part.
        if (schemas) await schemas.ensure(dataset, Policy as never).catch(() => undefined);
        // The query's first result is every version, which is what a read would have given.
        return current() ? Policy.query(dataset, {}) : undefined;
      },
      {
        store: 'PolicyStore',
        what: 'the space’s policy',
        /*
          The pushed rows are every version, whole — the read `reloadPolicy` makes — so a new version is
          applied from them, once its authors are resolved. A later push supersedes an earlier one still
          resolving, and loaded is not told before the newest push's versions are in.
        */
        map: (rows: Policy[]) => policyVersionsOf(rows, personOf),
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
        stored: { read: () => readPolicyVersions(dataset, personOf) },
      },
    );
  });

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

  /**
   * Put `next` in place as a new version, judged like any change to the rules by the version in
   * force. Refused, with the reasons, when it is not a policy the space could keep.
   */
  async function setPolicy(next: PolicyDocument): Promise<void> {
    const p = datasetStore.currentDataset()?.handle;
    if (!p) throw new Error('No space is open');
    const problems = policyChangeProblems(currentPolicy(), next);
    if (problems.length) throw new Error(problems.join(' '));
    await Policy.create(p, { document: next });
    await reloadPolicy();
  }

  return {
    policyLoaded,
    currentStanding,
    currentPolicy,
    currentPolicyView,
    setPolicyPreset,
    setPolicy,
    setPolicyRule: (rule: PolicyRuleInput) => setPolicy(withRule(currentPolicy(), rule)),
    removePolicyRule: (index: number) =>
      setPolicy({ ...currentPolicy(), permissions: currentPolicy().permissions.filter((_, i) => i !== index) }),
  };
}

export type SpacePolicy = ReturnType<typeof createSpacePolicy>;
