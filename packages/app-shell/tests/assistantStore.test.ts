/**
 * The space's assistant, against the in-memory backend with the model's replies scripted: the
 * conversation lands in the space as records, a reply's steps are kept on its run, what the space's
 * rules forbid is not offered, and the panel opens itself on a new space once.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { AgentConversationMessage, ConversationReply, ConversationRequest } from '@we/backend-shared';
import { registerCoreBlocks } from '@we/block-shared';
import { type DatasetProxy, getEntity, runOperation } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ASSISTANT_KIND } from '../src/shared/assistant/assistantConversation';
import { readSpaceLandmarks } from '../src/shared/spaceLandmarks';
import { type AssistantStore, createAssistantStore } from '../src/shared/stores/AssistantStore';
import { reactivityPorts } from './support/engines';

type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(d: unknown, data: Record<string, unknown>): Promise<Row>;
    findAll(d: unknown, q?: unknown): Promise<Row[]>;
  };

let dataset: DatasetProxy;

beforeAll(() => registerCoreBlocks());

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => 'did:test:me' },
    { agent: { id: 'did:test:me', unlocked: true }, datasets: [{ id: 'space', name: 'Allotment' }] },
  );
  dataset = (await ports.lifecycle.get('space'))!.handle as DatasetProxy;
  const root = await model('CollectionBlock').create(dataset, { kind: 'space', mode: 'feed' });
  await model('Space').create(dataset, { name: 'Allotment', root: root.id });
});

function scripted(steps: Partial<ConversationReply>[]) {
  const seen: ConversationRequest[] = [];
  const converse = (request: ConversationRequest): Promise<ConversationReply> => {
    seen.push({ ...request, turns: [...request.turns] });
    const reply = steps.shift() ?? { text: 'Done.' };
    const calls = (reply.calls ?? []).map((c, i) => ({ ...c, id: c.id || `call-${seen.length}-${i}` }));
    return Promise.resolve({ text: reply.text ?? '', calls, finish: calls.length ? 'tool_calls' : 'done' });
  };
  return { converse, seen };
}

describe.each(reactivityPorts)('assistantStore, under %s', (_name, makePort) => {
  let port: ReactivityPort;
  const disposers: (() => void)[] = [];

  function mount(options: {
    converse?: (r: ConversationRequest) => Promise<ConversationReply>;
    may?: (action: string) => boolean;
    isNew?: () => boolean;
  }): AssistantStore {
    let store!: AssistantStore;
    disposers.push(
      port.root(
        () =>
          (store = createAssistantStore({
            reactivity: port,
            space: {
              dataset: () => ({ id: 'space', handle: dataset }),
              library: () => null,
              name: () => 'Allotment',
              models: () => [],
              templateRecordId: () => undefined,
              themeRecordId: () => undefined,
              isNew: options.isNew ?? (() => false),
            },
            me: () => 'did:test:me',
            converse: () => options.converse,
            operations: { invoke: (name, args, o) => runOperation(name, args ?? {}, o as never) },
            defineModel: () => Promise.resolve('Plot'),
            may: (_ds, action) => Promise.resolve(options.may?.(action) ?? true),
            openRecordRef: () => {},
          })),
      ),
    );
    return store;
  }

  beforeEach(() => {
    port = makePort();
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  /** Send, and wait for the reply to settle. */
  async function ask(store: AssistantStore, text: string): Promise<AgentConversationMessage[]> {
    const ref = await store.conversations.create({});
    let latest: AgentConversationMessage[] = [];
    const stop = store.conversations.follow(ref, (messages) => (latest = messages));
    await store.conversations.send(ref, text);
    await vi.waitFor(
      () => {
        const last = latest.at(-1);
        expect(last?.role).toBe('assistant');
        expect(last?.status).not.toBe('running');
      },
      { timeout: 3000 },
    );
    stop();
    return latest;
  }

  it('keeps the conversation in the space, under its landmark, with the reply’s steps on its run', async () => {
    const { converse } = scripted([
      { calls: [{ id: '', name: 'create_record', arguments: { entity: 'TaskBlock', fields: { title: 'Dig' } } }] },
      { text: 'Added a first job.' },
    ]);
    const store = mount({ converse });
    const messages = await ask(store, 'We share an allotment');

    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'We share an allotment'],
      ['assistant', 'Added a first job.'],
    ]);
    expect(messages[1]).toMatchObject({ status: 'done', steps: [{ tool: 'create_record', outcome: 'ok' }] });

    const [conversation] = await model('CollectionBlock').findAll(dataset, { where: { kind: ASSISTANT_KIND } });
    expect((await readSpaceLandmarks(dataset)).assistant).toBe(conversation.id);
    // What the assistant made says which run made it.
    const [run] = await model('ModelRun').findAll(dataset, { where: { kind: ASSISTANT_KIND } });
    const [task] = await model('TaskBlock').findAll(dataset);
    expect(
      task.generatedBy && (typeof task.generatedBy === 'string' ? task.generatedBy : (task.generatedBy as Row).id),
    ).toBe(run.id);
  });

  it('gives a later request what was said before', async () => {
    const { converse, seen } = scripted([{ text: 'A shared allotment, then.' }, { text: 'Yes.' }]);
    const store = mount({ converse });
    await ask(store, 'We share an allotment');
    await ask(store, 'Is that right?');
    expect(seen[1].turns.map((t) => (t.role === 'tool' ? 'tool' : `${t.role}: ${t.text}`))).toEqual([
      'user: We share an allotment',
      'assistant: A shared allotment, then.',
      'user: Is that right?',
    ]);
  });

  it('does not offer what the space’s rules forbid the person', async () => {
    const { converse, seen } = scripted([{ text: 'Noted.' }]);
    const store = mount({ converse, may: (action) => action !== 'Shape.create' });
    await ask(store, 'Track our plots');
    const offered = (seen[0].tools ?? []).map((t) => t.name);
    expect(offered).toContain('create_record');
    expect(offered).not.toContain('define_model');
  });

  it('opens itself on a new space, and stays closed once closed', async () => {
    const [isNew, setNew] = port.signal(true);
    const store = mount({ isNew });
    await Promise.resolve();
    expect(store.assistantOpen()).toBe(true);
    expect(store.assistantCentred()).toBe(true);
    expect(store.assistantEdge()).toBeNull();
    store.closeAssistant();
    expect(store.assistantOpen()).toBe(false);
    store.openAssistant();
    setNew(false);
    // Built on: it docks at an edge instead.
    expect(store.assistantCentred()).toBe(false);
    expect(store.assistantEdge()).toBe('right');
  });
});
