/**
 * The AD4M flow port's own logic: compiling a definition, and installing one over what a dataset
 * already holds. Both are pure over the perspective's link surface, so a fake perspective that
 * records what was removed and added is enough to pin them.
 *
 * What the engine then does with the links is the engine's business and is not tested here.
 */
import { type FlowRefusal, FlowTransitionProposal, RpcError, SHACLFlow } from '@coasys/ad4m';
import type { WorkflowDefinition } from '@we/backend-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createAd4mWorkflowPort,
  FLOW_FIRED_BATCH,
  fromShaclFlow,
  isEditable,
  moveRefusal,
  readFired,
  readProposals,
  toShaclFlow,
} from '../src/workflowPort';

interface Stored {
  data: { source: string; predicate?: string; target: string };
}

/** Links in, links out: `get` by source and predicate, `addLinks` and `removeLinks` recorded. */
function fakePerspective(initial: Stored['data'][] = []) {
  let links: Stored[] = initial.map((data) => ({ data }));
  const added: Stored['data'][] = [];
  const removed: Stored['data'][] = [];
  const perspective = {
    async get(query: { source?: string; predicate?: string }) {
      return links.filter(
        (l) =>
          (query.source === undefined || l.data.source === query.source) &&
          (query.predicate === undefined || l.data.predicate === query.predicate),
      );
    },
    async addLinks(next: Stored['data'][]) {
      for (const link of next) {
        const data = { source: link.source, predicate: link.predicate, target: link.target };
        links.push({ data });
        added.push(data);
      }
      return [];
    },
    async removeLinks(gone: Stored[]) {
      const drop = new Set(gone);
      links = links.filter((l) => !drop.has(l));
      removed.push(...gone.map((l) => l.data));
      return [];
    },
  };
  return { perspective, added, removed, all: () => links.map((l) => l.data) };
}

const REVIEWING = { entity: 'Involvement', agentField: 'agent', where: { kind: 'reviewing' }, recordField: 'node' };

const FLOW: WorkflowDefinition = {
  name: 'Tasks',
  entities: ['TaskBlock'],
  states: [
    { name: 'todo' },
    { name: 'done', requires: [{ kind: 'approvals', count: 2 }] },
    { name: 'review', requires: [{ kind: 'approvals', count: 1, from: REVIEWING }] },
    {
      name: 'shipped',
      requires: [
        { kind: 'evidence', entity: 'TextBlock', where: { text: 'release note' }, via: { relation: 'responses' } },
      ],
    },
  ],
  transitions: [
    { from: 'todo', to: 'done' },
    { from: 'done', to: 'todo' },
    { from: 'todo', to: 'review' },
    { from: 'review', to: 'shipped', name: 'ship' },
  ],
};

const rules = (definition: WorkflowDefinition) =>
  Object.fromEntries(toShaclFlow(definition).states.map((s) => [s.name, s.consensusRule ?? null]));

describe('toShaclFlow', () => {
  it('puts a hidden entry first, so every run begins there, then the states as given', () => {
    const flow = toShaclFlow(FLOW);
    expect(flow.states.map((s) => [s.name, s.value])).toEqual([
      ['_entry', 0],
      ['todo', 1],
      ['done', 2],
      ['review', 3],
      ['shipped', 4],
    ]);
    expect(flow.flowUri).toBe('we://flow/TasksFlow');
  });

  it('lets a record be placed from the entry into any state', () => {
    const fromEntry = toShaclFlow(FLOW)
      .transitions.filter((t) => t.fromState === '_entry')
      .map((t) => t.toState);
    expect(fromEntry).toEqual(['todo', 'done', 'review', 'shipped']);
  });

  it('writes no rule where one vote from anybody is enough — the engine’s own default', () => {
    expect(rules(FLOW)._entry).toBeNull();
    expect(rules(FLOW).todo).toBeNull();
    expect(rules(FLOW).done).toEqual({ n: 2 });
  });

  it('scopes a role to the run’s subject with the engine’s name for it, and sorts the conditions', () => {
    expect(rules(FLOW).review).toEqual({
      n: 1,
      fromRole: { className: 'Involvement', where: { kind: 'reviewing', node: '$flow.base' }, didProperty: 'agent' },
    });
    const text = JSON.stringify(rules(FLOW).review);
    expect(text.indexOf('"kind"')).toBeLessThan(text.indexOf('"node"'));
  });

  it('ties a guard to the record through the predicate its relation is stored under', () => {
    const shipped = toShaclFlow(FLOW).states.find((s) => s.name === 'shipped');
    expect(shipped?.requires).toEqual([
      { className: 'TextBlock', where: { text: 'release note' }, linkedTo: { via: 'we://response', to: 'base' } },
    ]);
  });

  it('refuses a guard tied through a relation read backwards, which the engine cannot follow', () => {
    expect(() =>
      toShaclFlow({
        ...FLOW,
        states: [
          { name: 'todo', requires: [{ kind: 'evidence', entity: 'TextBlock', via: { relation: 'respondsTo' } }] },
        ],
        transitions: [],
      }),
    ).toThrow('read backwards');
  });

  it('compiles one definition to the same bytes every time, so two installs never read as rival rules', () => {
    const a = toShaclFlow(FLOW).toLinks();
    const b = toShaclFlow(structuredClone(FLOW)).toLinks();
    expect(a).toEqual(b);
  });
});

describe('fromShaclFlow', () => {
  it('reads back exactly the definition that was compiled, entry and all hidden', () => {
    expect(fromShaclFlow(toShaclFlow(FLOW))).toEqual(FLOW);
  });

  it('keeps a slot the space has not wired, as a class no record is of, and reads it back by name', () => {
    const unwired: WorkflowDefinition = {
      ...FLOW,
      states: [
        { name: 'todo' },
        { name: 'done', requires: [{ kind: 'approvals', count: 2, from: { slot: 'reviewer' } }] },
      ],
      transitions: [{ from: 'todo', to: 'done' }],
    };
    expect(rules(unwired).done).toEqual({
      n: 2,
      fromRole: { className: 'we://unwired-slot/reviewer', where: {}, didProperty: '' },
    });
    expect(fromShaclFlow(toShaclFlow(unwired))).toEqual(unwired);
    expect(isEditable(toShaclFlow(unwired))).toBe(true);
  });

  it('calls a flow WE wrote editable, and one carrying what the contract cannot hold not', () => {
    expect(isEditable(toShaclFlow(FLOW))).toBe(true);
    const foreign = toShaclFlow(FLOW);
    foreign.addState({ name: 'checked', value: 9, semanticCheck: 'Is it really done?' });
    expect(isEditable(foreign)).toBe(false);
    const elsewhere = new SHACLFlow('Tasks', 'other://flow/');
    for (const state of toShaclFlow(FLOW).states) elsewhere.addState(state);
    expect(isEditable(elsewhere)).toBe(false);
  });
});

describe('install', () => {
  it('writes the definition and the name register into an empty dataset', async () => {
    const fake = fakePerspective();
    await createAd4mWorkflowPort().install(fake.perspective as never, FLOW);
    expect(fake.removed).toEqual([]);
    expect(fake.added.length).toBeGreaterThan(0);
    expect(fake.all()).toEqual(
      expect.arrayContaining([
        { source: 'ad4m://self', predicate: 'ad4m://has_flow', target: expect.stringContaining('Tasks') },
        { source: expect.stringContaining('Tasks'), predicate: 'ad4m://flow_uri', target: 'we://flow/TasksFlow' },
      ]),
    );
  });

  it('writes nothing when the dataset already says what the definition says', async () => {
    const fake = fakePerspective();
    const port = createAd4mWorkflowPort();
    await port.install(fake.perspective as never, FLOW);
    fake.added.length = 0;
    await port.install(fake.perspective as never, FLOW);
    expect(fake.added).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('replaces a changed rule rather than adding a second one beside it', async () => {
    const fake = fakePerspective();
    const port = createAd4mWorkflowPort();
    await port.install(fake.perspective as never, FLOW);
    const three: WorkflowDefinition = {
      ...FLOW,
      states: FLOW.states.map((s) =>
        s.name === 'done' ? { ...s, requires: [{ kind: 'approvals' as const, count: 3 }] } : s,
      ),
    };
    await port.install(fake.perspective as never, three);

    const doneRules = fake
      .all()
      .filter((l) => l.source === 'we://flow/Tasks.done' && l.predicate === 'ad4m://consensusRule');
    expect(doneRules).toHaveLength(1);
    expect(decodeURIComponent(doneRules[0].target)).toContain('"n":3');
  });

  it('takes away a state and its moves that the new definition no longer has', async () => {
    const fake = fakePerspective();
    const port = createAd4mWorkflowPort();
    await port.install(fake.perspective as never, FLOW);
    await port.install(fake.perspective as never, {
      ...FLOW,
      states: FLOW.states.filter((s) => s.name !== 'review' && s.name !== 'shipped'),
      transitions: FLOW.transitions.filter((t) => t.to !== 'review' && t.from !== 'review'),
    });
    const sources = new Set(fake.all().map((l) => l.source));
    expect(sources.has('we://flow/Tasks.review')).toBe(false);
    expect(sources.has('we://flow/Tasks.todoToreview')).toBe(false);
    expect(fake.all().some((l) => l.predicate === 'ad4m://hasState' && l.target === 'we://flow/Tasks.review')).toBe(
      false,
    );
  });

  it('never removes a link off the flow that is not part of its definition', async () => {
    const receiptIndex = {
      source: 'we://flow/TasksFlow',
      predicate: 'ad4m://flow/flow_receipt',
      target: 'ad4m://flow/receipt/1',
    };
    const otherWorkflow = { source: 'ad4m://self', predicate: 'ad4m://has_flow', target: 'literal:string:Other' };
    const fake = fakePerspective([receiptIndex, otherWorkflow]);
    await createAd4mWorkflowPort().install(fake.perspective as never, FLOW);
    expect(fake.removed).toEqual([]);
    expect(fake.all()).toEqual(expect.arrayContaining([receiptIndex, otherWorkflow]));
  });
});

describe('installing beside a flow of the same name written another way', () => {
  /** As the Coasys spaces hold the flow installed into them by hand, before WE carried it. */
  const handInstalled = (name = 'Tasks', register = true) => [
    { source: 'conv://TasksFlow', predicate: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', target: 'ad4m://Flow' },
    { source: 'conv://TasksFlow', predicate: 'ad4m://flowName', target: `literal:string:${name}` },
    { source: 'conv://TasksFlow', predicate: 'ad4m://hasState', target: 'conv://Tasks.todo' },
    { source: 'conv://Tasks.todo', predicate: 'ad4m://stateName', target: 'literal:string:todo' },
    ...(register
      ? [
          { source: 'ad4m://self', predicate: 'ad4m://has_flow', target: `literal:string:${name}` },
          { source: `literal:string:${name}`, predicate: 'ad4m://flow_uri', target: 'conv://TasksFlow' },
        ]
      : []),
  ];

  it('is refused, naming the flow already there, and writes nothing', async () => {
    const fake = fakePerspective(handInstalled());
    await expect(createAd4mWorkflowPort().install(fake.perspective as never, FLOW)).rejects.toThrow(
      /already has a workflow named "Tasks".*conv:\/\/TasksFlow/,
    );
    expect(fake.added).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('is refused when only the flow’s own name says it, with no entry in the register', async () => {
    const fake = fakePerspective(handInstalled('Tasks', false));
    await expect(createAd4mWorkflowPort().install(fake.perspective as never, FLOW)).rejects.toThrow(/already has/);
  });

  it('still replaces a register entry that points at a URI holding no flow, which is only stale', async () => {
    const stale = [
      { source: 'ad4m://self', predicate: 'ad4m://has_flow', target: 'literal:string:Tasks' },
      { source: 'literal:string:Tasks', predicate: 'ad4m://flow_uri', target: 'old://TasksFlow' },
    ];
    const fake = fakePerspective(stale);
    await createAd4mWorkflowPort().install(fake.perspective as never, FLOW);
    expect(fake.all().filter((l) => l.predicate === 'ad4m://flow_uri')).toEqual([
      { source: expect.stringContaining('Tasks'), predicate: 'ad4m://flow_uri', target: 'we://flow/TasksFlow' },
    ]);
  });

  it('leaves a flow of another name alone', async () => {
    const fake = fakePerspective(handInstalled('Other'));
    await createAd4mWorkflowPort().install(fake.perspective as never, FLOW);
    expect(fake.removed).toEqual([]);
  });
});

describe('moveRefusal', () => {
  /**
   * A rejection as the app's client throws it: the `RpcError` of the SDK copy bundled in
   * `@coasys/ad4m-connect`, a class other than the one `@coasys/ad4m` exports. Only its shape matches.
   */
  class BundledRpcError extends Error {
    constructor(
      readonly status: number,
      message: string,
      readonly data?: unknown,
    ) {
      super(message);
    }
  }
  /** What the executor sends for a refused move: status 409 and the typed refusal as `data`. */
  const refused = (data: FlowRefusal) => new BundledRpcError(409, 'refused', data);

  it('reads a refusal from its shape, whichever RpcError class carries it', () => {
    const error = refused({ kind: 'guard-unmet', to: 'shipped' });
    expect(error).not.toBeInstanceOf(RpcError);
    expect(moveRefusal(error, 'shipped', 'doing')).toMatchObject({ outcome: 'refused', reason: 'unmet' });
    const imported = new RpcError(409, 'refused', { kind: 'contested', instance: 'ad4m://x', from: 'vote' });
    expect(moveRefusal(imported, 'adopted', 'vote')).toEqual({ outcome: 'stalled', state: 'vote' });
  });

  it('is not a refusal without a kind: a 409 whose data has no string kind', () => {
    expect(moveRefusal(new BundledRpcError(409, 'conflict'), 'done', 'doing')).toBeUndefined();
    expect(moveRefusal(new BundledRpcError(409, 'conflict', { reason: 'x' }), 'done', 'doing')).toBeUndefined();
  });

  it('reads "not reachable from where you asked to go" as already there', () => {
    // The board showed Done; a rule change had the engine re-judge the run into Doing.
    const error = refused({ kind: 'not-reachable', from: 'doing', to: 'doing' });
    expect(moveRefusal(error, 'doing', 'done')).toEqual({ outcome: 'moved', state: 'doing', moves: [] });
  });

  it('reads an unreachable move as not allowed, naming where the record stands — none at the entry', () => {
    expect(moveRefusal(refused({ kind: 'not-reachable', from: 'done', to: 'todo' }), 'todo', 'done')).toEqual({
      outcome: 'refused',
      reason: 'not-allowed',
      state: 'done',
    });
    expect(moveRefusal(refused({ kind: 'not-reachable', from: '_entry', to: 'todo' }), 'todo', null)).toMatchObject({
      state: null,
    });
  });

  it('reads an unmet guard as refused, keeping the state the caller knew', () => {
    const error = refused({ kind: 'guard-unmet', to: 'shipped' });
    expect(moveRefusal(error, 'shipped', 'doing')).toEqual({ outcome: 'refused', reason: 'unmet', state: 'doing' });
  });

  it('reads a contested run as stalled', () => {
    const error = refused({ kind: 'contested', instance: 'ad4m://x', from: 'vote' });
    expect(moveRefusal(error, 'adopted', 'vote')).toEqual({ outcome: 'stalled', state: 'vote' });
  });

  it('reads a timeout as pending', () => {
    const slow = new Error("RPC call 'perspective.proposeFlowTransition' timed out after 30000ms");
    expect(moveRefusal(slow, 'done', 'doing')).toEqual({ outcome: 'pending' });
  });

  it('leaves every other kind of refusal to be thrown', () => {
    const others: FlowRefusal[] = [
      { kind: 'no-instance', instance: 'ad4m://x' },
      { kind: 'no-proposal', proposal: 'ad4m://p' },
      { kind: 'not-terminal', to: 'doing' },
      { kind: 'output-not-instance', output: { className: 'Task', id: 'ad4m://t' }, proposal: null },
      { kind: 'outputs-uncommitted', proposal: 'ad4m://p' },
      { kind: 'outputs-mismatch', proposal: 'ad4m://p', committed: 'a', recomputed: 'b' },
      { kind: 'different-outputs', instance: 'ad4m://x', to: 'done', proposals: ['ad4m://p'] },
      { kind: 'stale-proposal', proposal: 'ad4m://p', leaves: 'a', instance: 'ad4m://x', current: 'b' },
      { kind: 'not-engine-visible', proposal: 'ad4m://p', reason: null },
      { kind: 'evidence-unreproducible', proposal: 'ad4m://p' },
      { kind: 'not-your-proposal', proposal: 'ad4m://p', agent: 'did:key:z' },
    ];
    for (const data of others) expect(moveRefusal(refused(data), 'done', 'doing')).toBeUndefined();
  });

  it('leaves a real failure to be thrown: status 500, no data', () => {
    expect(moveRefusal(new BundledRpcError(500, 'store failed'), 'done', 'doing')).toBeUndefined();
  });

  it('does not read the message: a plain error with the old sentence is not a refusal', () => {
    expect(moveRefusal(new Error('`todo` is not reachable from `done`'), 'todo', 'done')).toBeUndefined();
    expect(moveRefusal(new Error('socket closed'), 'done', 'doing')).toBeUndefined();
  });
});

describe('readFired', () => {
  /** Answers every run asked about, each with one fired proposal named after it. */
  const answering = () =>
    vi.fn(async (instances: string[]) => instances.map((instance) => ({ instance, fired: [`${instance}#p`] })));

  it('asks about every run in one call, not one call per run', async () => {
    const flowFired = answering();
    const fired = await readFired({ flowFired }, ['run-a', 'run-b', 'run-c']);
    expect(flowFired).toHaveBeenCalledTimes(1);
    expect(flowFired).toHaveBeenCalledWith(['run-a', 'run-b', 'run-c']);
    expect([...fired].sort()).toEqual(['run-a#p', 'run-b#p', 'run-c#p']);
  });

  it('splits more runs than the executor takes in one call into batches it accepts', async () => {
    const flowFired = answering();
    const runs = Array.from({ length: FLOW_FIRED_BATCH * 2 + 1 }, (_, i) => `run-${i}`);
    const fired = await readFired({ flowFired }, runs);
    expect(flowFired.mock.calls.map(([batch]) => batch.length)).toEqual([FLOW_FIRED_BATCH, FLOW_FIRED_BATCH, 1]);
    expect(fired.size).toBe(runs.length);
  });

  it('asks nothing when there are no runs, and reads a run with nothing fired as nothing', async () => {
    const flowFired = vi.fn(async (instances: string[]) => instances.map((instance) => ({ instance, fired: [] })));
    expect((await readFired({ flowFired }, [])).size).toBe(0);
    expect(flowFired).not.toHaveBeenCalled();
    expect((await readFired({ flowFired }, ['run-a'])).size).toBe(0);
  });
});

describe('readProposals', () => {
  afterEach(() => vi.restoreAllMocks());

  it('marks a proposal settled only when this agent’s executor recorded it firing', async () => {
    /*
      Two runs, one proposal each: the executor says the first fired and names nothing on the
      second. `settled` is read from that answer and nothing else — there is no link that says it.
    */
    const rows = [
      { id: 'p-fired', flowInstance: 'run-a', fromState: 'todo', toState: 'done', proposer: 'did:a', evidence: [] },
      { id: 'p-open', flowInstance: 'run-b', fromState: 'todo', toState: 'doing', proposer: 'did:b', evidence: [] },
    ];
    vi.spyOn(FlowTransitionProposal, 'findAll').mockResolvedValue(rows as never);
    const flowFired = vi.fn(async (instances: string[]) =>
      instances.map((instance) => ({ instance, fired: instance === 'run-a' ? ['p-fired'] : [] })),
    );
    const perspective = { get: async () => [], flowFired };

    const proposals = await readProposals(perspective as never, [
      { id: 'run-a', subject: 'task-a', state: 'todo' },
      { id: 'run-b', subject: 'task-b', state: 'todo' },
    ]);

    // Both runs asked about in the one call.
    expect(flowFired).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(proposals.map((p) => [p.id, p.settled]))).toEqual({ 'p-fired': true, 'p-open': false });
  });

  describe('a move a conversation suggested', () => {
    const row = (id: string, proposer = 'did:agent') => ({
      id,
      flowInstance: 'run-a',
      fromState: 'todo',
      toState: 'dropped',
      proposer,
      rationale: 'Said to be a duplicate.',
      evidence: [],
    });
    const mark = (source: string, author: string) => ({
      author,
      data: { source, predicate: 'ad4m://flow/proposer_abstains', target: 'literal://string:true' },
    });
    const read = async (rows: unknown[], links: unknown[]) => {
      vi.spyOn(FlowTransitionProposal, 'findAll').mockResolvedValue(rows as never);
      const perspective = {
        get: async (query: { predicate?: string }) =>
          links.filter((l) => (l as { data: { predicate: string } }).data.predicate === query.predicate),
        flowFired: async () => [],
      };
      return readProposals(perspective as never, [{ id: 'run-a', subject: 'task-a', state: 'todo' }]);
    };

    it('has no voters while its proposer abstains, and keeps the reason as the rationale', async () => {
      const [proposal] = await read([row('p1')], [mark('p1', 'did:agent')]);

      expect(proposal.voters).toEqual([]);
      expect(proposal.rationale).toBe('Said to be a duplicate.');
    });

    it('counts a person who accepts it, and not the proposer', async () => {
      const accept = {
        author: 'did:person',
        data: { source: 'p1', predicate: 'ad4m://acceptedBy', target: 'did:person' },
      };

      const [proposal] = await read([row('p1')], [mark('p1', 'did:agent'), accept]);

      expect(proposal.voters).toEqual(['did:person']);
    });

    it('ignores the mark when somebody other than the proposer signed it', async () => {
      const [proposal] = await read([row('p1')], [mark('p1', 'did:other')]);

      expect(proposal.voters).toEqual(['did:agent']);
    });

    it('is an ordinary ask when the proposer did not abstain', async () => {
      const [proposal] = await read([row('p2')], []);

      expect(proposal.voters).toEqual(['did:agent']);
    });
  });
});

describe('watch', () => {
  it('does not read again for a live query that failed to open', async () => {
    const get = vi.fn(async () => []);
    // The SDK's live query when opening fails: `first` rejects and listeners hear an error snapshot.
    const failing = () => {
      const first = Promise.reject(new Error('executor unreachable'));
      return {
        first,
        subscribe(fn: (snapshot: { status: string; initial: boolean }) => void) {
          void first.catch(() => fn({ status: 'error', initial: false }));
          return () => {};
        },
        dispose() {},
      };
    };
    const perspective = { get, liveSparql: failing, onFlowStateChanged: () => () => {} };
    const onChange = vi.fn();
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(createAd4mWorkflowPort().watch!(perspective as never, 'Tasks', onChange)).rejects.toThrow(
      'executor unreachable',
    );
    await new Promise((r) => setTimeout(r, 150));

    // A read that ran would have been warned about, whether or not it got as far as `get`.
    expect(warned.mock.calls.filter((call) => String(call[0]).includes('could not read'))).toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('disposes the live queries that opened, and the flow listener, when another fails to open', async () => {
    let opened = 0;
    const disposed = vi.fn();
    const liveSparql = () => {
      opened += 1;
      // The first opens; every other fails.
      const first = opened === 1 ? Promise.resolve(undefined) : Promise.reject(new Error('executor unreachable'));
      first.catch(() => undefined);
      return { first, subscribe: () => () => {}, dispose: disposed };
    };
    const stopListening = vi.fn();
    const perspective = { liveSparql, onFlowStateChanged: () => stopListening };
    const port = createAd4mWorkflowPort();

    await expect(port.watch!(perspective as never, 'Tasks', vi.fn())).rejects.toThrow('executor unreachable');
    await new Promise((r) => setTimeout(r, 20));

    // Every handle that was made is disposed, the failed ones too, and the listener is removed.
    expect(disposed).toHaveBeenCalledTimes(opened);
    expect(stopListening).toHaveBeenCalledTimes(1);
  });
});
