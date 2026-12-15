/**
 * What `canAt()` lists and what the writes do agree: every action it lists open is accepted when it
 * is sent, and every action it lists closed is refused with the reason it gave.
 *
 * Against the in-memory backend, the reference, with the host's own checks registered as the app
 * registers them (`createPolicyCheck`, `createFlowCheck`, and the agreement the states ask for through
 * `taskStatusRefusal`), under several sets of rules and for people holding different roles. Each write
 * is made in a world of its own, built the same way, so one write never changes what the next is
 * judged against. A fault in either side — a rule `canAt()` reads differently from the check, an ask
 * it names `propose` where the engine names it `vote` — fails here.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import {
  isPolicyRefusal,
  type MoveResult,
  type Policy,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  type WorkflowDefinition,
  type WorkflowItem,
  type WorkflowPort,
} from '@we/backend-shared';
import {
  getEntity,
  isAppendOnlyEntity,
  registerEntityWriteCheck,
  registerFlowActionCheck,
  registerOperations,
  unregisterOperations,
} from '@we/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { CanAnswer, CanEntry } from '../src/shared/canAt';
import { createCanStanding } from '../src/shared/canStanding';
import type { DeclaredClass } from '../src/shared/kernels/recordCatalog';
import { taskStatusRefusal, type TaskStatusWorkflow } from '../src/shared/kernels/taskStatusWrite';
import { canAt } from '../src/shared/sources/can';
import {
  COMMUNITY_POLICY,
  createFlowCheck,
  createPolicyCheck,
  type GovernedSpace,
  policyView,
  type SpaceStanding,
} from '../src/shared/spacePolicy';
import type { RoleView } from '../src/shared/spaceRoles';

const ANN = 'did:test:ann';
const BOB = 'did:test:bob';
const MO = 'did:test:mo';
const MU = 'did:test:mu';

const role = (slug: string, holders: string[]): RoleView => ({ id: slug, slug, name: slug, description: '', holders });
const STANDING: SpaceStanding = {
  roles: [role('admin', [ANN]), role('moderator', [MO]), role('muted', [MU])],
  creator: ANN,
};

/**
 * Moves into `done` need two, and complete the run by calling an operation that reads the task; into
 * `archived`, a topic somewhere — and there is none; into `signed`, whoever fills an app's `signer`
 * slot, which this space has not wired.
 */
const REVIEW: WorkflowDefinition = {
  name: 'review',
  entities: ['TaskBlock'],
  states: [
    { name: 'draft' },
    { name: 'inReview' },
    {
      name: 'done',
      requires: [{ kind: 'approvals', count: 2 }],
      onComplete: { call: 'can-agrees.finish', args: { task: { $: 'this.id' } } },
    },
    { name: 'archived', requires: [{ kind: 'evidence', entity: 'Topic', min: 1 }] },
    { name: 'signed', requires: [{ kind: 'approvals', count: 1, from: { slot: 'signer' } }] },
  ],
  transitions: [
    { from: 'draft', to: 'inReview' },
    { from: 'inReview', to: 'done' },
    { from: 'inReview', to: 'draft' },
    { from: 'inReview', to: 'archived' },
    { from: 'inReview', to: 'signed' },
  ],
};

/** The task states: entering `done` asks for agreement, so setting it straight is refused. */
const TASK_STATES: TaskStatusWorkflow = {
  status: 'enabled',
  states: [
    { slug: 'todo', name: 'To do', needsAgreement: false },
    { slug: 'doing', name: 'Doing', needsAgreement: false },
    { slug: 'done', name: 'Done', needsAgreement: true },
  ],
};

const admin = { role: 'admin' } as const;
const moderator = { role: 'moderator' } as const;
const muted = { role: 'muted' } as const;

/**
 * Authors may retitle their own, moderators delete, and a mention comes off only a task being done;
 * asking for `done` is the moderators', agreeing anybody's but the muted.
 */
const MODERATED: Policy = {
  format: POLICY_FORMAT,
  permissions: [
    { action: 'TaskBlock.edit', by: ['author'], when: { change: { only: ['title'] } } },
    { action: 'TaskBlock.delete', by: [moderator, admin] },
    { action: '*.*.add', by: ['member'], except: [muted] },
    { action: 'TaskBlock.mentions.remove', by: ['member'], when: { record: { status: 'doing' } } },
    { action: 'review.start', by: ['author'] },
    { action: 'review.done.propose', by: [moderator] },
    { action: 'review.done.vote', by: ['member'], except: [muted] },
    { action: '*.*.propose', by: ['member'] },
    { action: POLICY_EDIT, by: [admin] },
  ],
};

const POLICIES: Record<string, Policy> = { community: COMMUNITY_POLICY, moderated: MODERATED };

/** What completing `done` calls: a read of the task, so only `<workflow>.complete` decides whether it lands. */
beforeAll(() =>
  registerOperations('can-agrees', {
    finish: {
      description: 'Read the task that completed.',
      params: { task: { type: 'string', required: true } },
      steps: [{ find: { as: 'task', entity: 'TaskBlock', where: { id: { $: 'task' } }, one: true } }],
    },
  }),
);
afterAll(() => unregisterOperations('can-agrees'));

type Row = Record<string, unknown> & { id: string };
type Model = {
  create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
  update(p: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
  delete(p: unknown, id: string): Promise<void>;
  findAll(p: unknown, query?: Record<string, unknown>): Promise<Row[]>;
  addRelation(p: unknown, id: string, relation: string, target: string): Promise<void>;
  setRelation(p: unknown, id: string, relation: string, ids: string[]): Promise<void>;
};
const model = (name: string) => getEntity(name) as unknown as Model;

/** The records `canAt()` is asked about, by the kind each is. */
const SUBJECTS = [
  { id: 'a-task', entity: 'TaskBlock' },
  { id: 'b-task', entity: 'TaskBlock' },
  { id: 'grant', entity: 'RoleGrant' },
];

/**
 * A space, built the same way every time: Ann's task, not in review; Bob's, in review with Bob's own
 * ask for `done` waiting; a grant; and, from here on, the space's rules judging every write as `viewer`.
 */
async function world(policy: Policy, viewer: string) {
  let self = ANN;
  const ports = createInMemoryBackendPorts(
    { selfId: () => self },
    { agent: { id: ANN, unlocked: true }, datasets: [{ id: 'ds-can', name: 'Can' }] },
  );
  const dataset = (await ports.lifecycle.get('ds-can'))!.handle;
  const workflows = ports.workflows as WorkflowPort;
  await model('TaskBlock').create(dataset, { title: 'Ann’s', status: 'todo' }, { id: 'a-task' });
  await model('TaskBlock').create(dataset, { title: 'Also Ann’s', status: 'todo' }, { id: 'other' });
  await model('TaskBlock').addRelation(dataset, 'a-task', 'mentions', 'other');
  await model('RoleGrant').create(dataset, { role: 'moderator', agent: MO }, { id: 'grant' });
  await workflows.install(dataset, REVIEW);
  self = BOB;
  await model('TaskBlock').create(dataset, { title: 'Bob’s', status: 'todo' }, { id: 'b-task' });
  await model('TaskBlock').addRelation(dataset, 'b-task', 'mentions', 'other');
  await workflows.start(dataset, 'review', 'b-task');
  await workflows.move(dataset, 'review', 'b-task', 'inReview');
  await workflows.move(dataset, 'review', 'b-task', 'done');
  self = viewer;

  const space: GovernedSpace = { ...STANDING, policy };
  const deps = {
    me: () => Promise.resolve(viewer),
    personOf: (did: string) => Promise.resolve(did),
    space: () => Promise.resolve(space),
  };
  const policyCheck = createPolicyCheck(deps);
  const releaseWrites = registerEntityWriteCheck(async (write) => {
    await policyCheck(write);
    // The agreement the states ask for, as the space store's own check judges it.
    if (write.kind !== 'edit' || write.entity !== 'TaskBlock' || typeof write.data?.status !== 'string') return;
    const refusal = taskStatusRefusal({
      action: 'TaskBlock.edit',
      kind: 'edit',
      data: write.data,
      before: (await write.record?.()) ?? null,
      stateField: 'status',
      workflow: TASK_STATES,
      agreed: undefined,
    });
    if (refusal) throw new PolicyRefusal(refusal);
  });
  const releaseFlows = registerFlowActionCheck(createFlowCheck(deps));
  const release = () => {
    releaseWrites();
    releaseFlows();
  };
  return { dataset, workflows, release };
}

/** What `canAt()` answers `viewer` about each subject, from what the world holds. */
async function answers(
  policy: Policy,
  viewer: string,
): Promise<{ subject: (typeof SUBJECTS)[number]; answer: CanAnswer }[]> {
  const { dataset, workflows, release } = await world(policy, viewer);
  try {
    const definition = (await workflows.read(dataset, 'review'))!;
    const items = await new Promise<WorkflowItem[]>((resolve) => {
      void workflows.watch(dataset, 'review', (view) => resolve(view.items)).then((stop) => setTimeout(stop));
    });
    const declared = (name: string, relations: string[]) =>
      ({
        name,
        relations: Object.fromEntries(relations.map((r) => [r, { target: '', many: true }])),
      }) as unknown as DeclaredClass;
    const standing = createCanStanding({
      memo: (compute) => compute,
      declared: () => [declared('TaskBlock', ['mentions']), declared('RoleGrant', [])],
      appendOnly: (entity) => isAppendOnlyEntity(entity, dataset),
      workflows: () => ({
        listed: true,
        workflows: [
          {
            name: 'review',
            label: 'Review',
            definition,
            startable: true,
            items: new Map(items.map((item) => [item.record, item])),
            stateLabel: (s) => s,
          },
        ],
      }),
      agreement: (entity) => (entity === 'TaskBlock' ? { field: 'status', workflow: TASK_STATES } : undefined),
      dids: () => [viewer],
    });
    const host = {
      personOf: (did: string) => did,
      policy: () => policyView(policy, STANDING, viewer, true),
      standing: () => standing,
    };
    const out = [];
    for (const subject of SUBJECTS) {
      const [row] = await model(subject.entity).findAll(dataset, { where: { id: subject.id } });
      const answer = canAt({ record: row, entity: subject.entity, related: { Topic: [] } }, host) as CanAnswer;
      out.push({ subject, answer });
    }
    return out;
  } finally {
    release();
  }
}

/** Why a write was refused, or null when it went ahead. */
async function refusalOf(work: () => Promise<unknown>, completing = false): Promise<string | null> {
  try {
    const result = await work();
    const moved = result as MoveResult | undefined;
    if (moved && typeof moved === 'object' && 'outcome' in moved && moved.outcome === 'refused') return moved.reason;
    // Completing, sent as the ask that agrees the move: refused when the move waits held back. The ask
    // itself was recorded, so as an ask it was accepted.
    if (
      completing &&
      moved &&
      typeof moved === 'object' &&
      'outcome' in moved &&
      moved.outcome === 'waiting' &&
      moved.held
    )
      return moved.held.by === 'policy' ? moved.held.refusal.reason : moved.held.error.code;
    return null;
  } catch (error) {
    if (isPolicyRefusal(error)) return error.refusal.reason;
    throw error;
  }
}

/** Sends what an entry names, in a fresh world, as the viewer. `fields` overrides an edit's change. */
async function send(
  policy: Policy,
  viewer: string,
  subject: (typeof SUBJECTS)[number],
  entry: CanEntry,
  fields?: Record<string, unknown>,
): Promise<string | null> {
  const { dataset, workflows, release } = await world(policy, viewer);
  try {
    const Model = model(subject.entity);
    switch (entry.kind) {
      case 'edit': {
        const rule = entry.send?.params[0]?.rules?.[0];
        const field = rule?.only?.[0] ?? (subject.entity === 'RoleGrant' ? 'role' : 'title');
        const change = fields ?? { [field]: field === 'status' ? 'doing' : 'Changed' };
        return await refusalOf(() => Model.update(dataset, subject.id, change));
      }
      case 'delete':
        return await refusalOf(() => Model.delete(dataset, subject.id));
      case 'add':
        return await refusalOf(() => Model.addRelation(dataset, subject.id, entry.relation!, 'a-task'));
      case 'remove':
        return await refusalOf(() => Model.setRelation(dataset, subject.id, entry.relation!, []));
      case 'start':
        return await refusalOf(() => workflows.start(dataset, entry.workflow!, subject.id));
      case 'propose':
      case 'vote':
        return await refusalOf(() => workflows.move(dataset, entry.workflow!, subject.id, entry.to!));
      case 'complete':
        // Completing rides on the ask that agrees the move.
        return await refusalOf(() => workflows.move(dataset, entry.workflow!, subject.id, entry.to!), true);
      case 'reject':
        return await refusalOf(() => workflows.vote(dataset, entry.workflow!, subject.id, entry.to!, 'reject'));
      default:
        throw new Error(`no write for ${entry.kind}`);
    }
  } finally {
    release();
  }
}

const VIEWERS = { ann: ANN, bob: BOB, mo: MO, mu: MU };

/** Every kind of action and every reason judged across the cases, so a case that stops reaching one is noticed. */
const seen = { kinds: new Set<string>(), reasons: new Set<string>() };

describe('canAt agrees with the writes', () => {
  for (const [policyName, policy] of Object.entries(POLICIES)) {
    for (const [viewerName, viewer] of Object.entries(VIEWERS)) {
      it(`under ${policyName}, for ${viewerName}`, async () => {
        const listed = await answers(policy, viewer);
        let judged = 0;
        for (const { subject, answer } of listed) {
          expect(answer.status.state).toBe('ready');
          expect(answer.pending).toEqual([]);
          for (const entry of answer.actions) {
            const where = `${subject.id} ${entry.name}`;
            expect({ where, refused: await send(policy, viewer, subject, entry) }).toEqual({ where, refused: null });
            seen.kinds.add(entry.kind);
            for (const refused of entry.send?.params[0]?.refused ?? []) {
              seen.reasons.add(refused.why);
              const change = { [refused.field]: refused.value ?? 'something else' };
              expect({ where, change, refused: await send(policy, viewer, subject, entry, change) }).toEqual({
                where,
                change,
                refused: refused.why,
              });
            }
            judged++;
          }
          for (const entry of answer.closed) {
            seen.kinds.add(entry.kind);
            seen.reasons.add(entry.why!);
            const where = `${subject.id} ${entry.name}`;
            expect({ where, refused: await send(policy, viewer, subject, entry) }).toEqual({
              where,
              refused: entry.why,
            });
            judged++;
          }
        }
        // Every subject has something to say: its writes, and the workflow it is or could be in.
        expect(judged).toBeGreaterThan(8);
      });
    }
  }

  it('reached every kind of action and every reason between them', () => {
    expect([...seen.kinds].sort()).toEqual([
      'add',
      'complete',
      'delete',
      'edit',
      'propose',
      'reject',
      'remove',
      'start',
      'vote',
    ]);
    expect([...seen.reasons].sort()).toEqual([
      'append-only',
      'condition',
      'needs-agreement',
      'not-permitted',
      'unmet',
      'unwired',
    ]);
  });

  it('names an ask as the engine does: a vote once somebody else has asked, a proposal from the one who asked', async () => {
    const byOthers = (await answers(COMMUNITY_POLICY, ANN)).find(({ subject }) => subject.id === 'b-task')!.answer;
    expect(byOthers.actions.find((a) => a.to === 'done')).toMatchObject({
      name: 'review.done.vote',
      kind: 'vote',
      counts: { yes: true, agreed: 1, need: 2 },
    });
    const byAsker = (await answers(COMMUNITY_POLICY, BOB)).find(({ subject }) => subject.id === 'b-task')!.answer;
    expect(byAsker.actions.find((a) => a.to === 'done')).toMatchObject({ name: 'review.done.propose', mine: true });
  });
});
