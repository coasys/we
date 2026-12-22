/**
 * The assistant across the app: the person's own conversations and each space's, as many in each
 * place as they start; what came back while they were elsewhere; a question kept to the conversation
 * that asked it; and a reply that keeps to its space when the person leaves it.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { AgentConversationMessage, ConversationReply, ConversationRequest } from '@we/backend-shared';
import { registerCoreBlocks } from '@we/block-shared';
import { type DatasetProxy, getEntity } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ASSISTANT_KIND } from '../src/shared/assistant/assistantConversation';
import type { PlatformStorage } from '../src/shared/platform/port';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import {
  type AssistantStore,
  type AssistantStoreDeps,
  createAssistantStore,
  PERSONAL,
} from '../src/shared/stores/AssistantStore';
import { reactivityPorts } from './support/engines';

type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(d: unknown, data: Record<string, unknown>): Promise<Row>;
    findAll(d: unknown, q?: unknown): Promise<Row[]>;
  };

const datasets: Record<string, DatasetProxy> = {};

beforeAll(() => registerCoreBlocks());

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => 'did:test:me' },
    {
      agent: { id: 'did:test:me', unlocked: true },
      datasets: [
        { id: 'allotment', name: 'Allotment' },
        { id: 'choir', name: 'Choir' },
        { id: 'me', name: 'Me' },
      ],
    },
  );
  for (const id of ['allotment', 'choir', 'me']) datasets[id] = (await ports.lifecycle.get(id))!.handle as DatasetProxy;
  for (const [id, name] of [
    ['allotment', 'Allotment'],
    ['choir', 'Choir'],
  ]) {
    const root = await model('CollectionBlock').create(datasets[id], { kind: 'space', mode: 'feed' });
    await model('Space').create(datasets[id], { name, root: root.id });
  }
});

/** A model whose answers are written by the test, each when it is asked. */
function scripted(
  steps: ((request: ConversationRequest) => Partial<ConversationReply> | Promise<Partial<ConversationReply>>)[],
) {
  const seen: ConversationRequest[] = [];
  const converse = async (request: ConversationRequest): Promise<ConversationReply> => {
    seen.push({ ...request, turns: [...request.turns] });
    const reply = (await steps.shift()?.(request)) ?? { text: 'Done.' };
    const calls = (reply.calls ?? []).map((c, i) => ({ ...c, id: c.id || `call-${seen.length}-${i}` }));
    return { text: reply.text ?? '', calls, finish: calls.length ? 'tool_calls' : 'done' };
  };
  return { converse, seen };
}

describe.each(reactivityPorts)('the assistant across the app, under %s', (_name, makePort) => {
  let port: ReactivityPort;
  const disposers: (() => void)[] = [];
  let setHere: (id: string | null) => void;

  function mount(options: {
    converse: (r: ConversationRequest) => Promise<ConversationReply>;
    storage?: PlatformStorage;
    deps?: Partial<AssistantStoreDeps>;
  }): AssistantStore {
    let store!: AssistantStore;
    disposers.push(
      port.root(() => {
        const [here, set] = port.signal<string | null>('allotment');
        setHere = set;
        const names: Record<string, string> = { allotment: 'Allotment', choir: 'Choir' };
        store = createAssistantStore({
          reactivity: port,
          timers: createTestPlatform().timers,
          space: {
            dataset: () => {
              const id = here();
              return id ? { id, handle: datasets[id] } : null;
            },
            library: () => datasets.me,
            name: () => names[here() ?? ''] ?? '',
            models: () => [],
            templateRecordId: () => undefined,
            themeRecordId: () => undefined,
            isNew: () => false,
          },
          spaces: () => [
            { id: 'allotment', name: 'Allotment' },
            { id: 'choir', name: 'Choir' },
          ],
          goToSpace: (id) => set(id),
          storage: options.storage ?? createTestPlatform().storage,
          me: () => 'did:test:me',
          converse: () => options.converse,
          operations: { invoke: () => Promise.resolve(undefined as never) },
          defineModel: () => Promise.resolve('Plot'),
          may: () => Promise.resolve(true),
          openRecordRef: () => {},
          ...options.deps,
        });
      }),
    );
    return store;
  }

  beforeEach(() => {
    port = makePort();
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  /** Send in the conversation on screen, as the panel does, and wait for the reply to settle. */
  async function ask(store: AssistantStore, text: string): Promise<AgentConversationMessage[]> {
    const ref = store.chatInView() ?? (await store.conversations.create({}));
    let latest: AgentConversationMessage[] = [];
    const stop = store.conversations.follow(ref, (messages) => (latest = messages));
    await store.conversations.send(ref, text);
    await vi.waitFor(
      () => {
        expect(latest.at(-1)?.role).toBe('assistant');
        expect(latest.at(-1)?.status).not.toBe('running');
      },
      { timeout: 3000 },
    );
    stop();
    return latest;
  }

  it('opens on a new conversation with offered words in its field, taken once and never sent', async () => {
    const { converse, seen } = scripted([]);
    const store = mount({ converse });
    await ask(store, 'Track our plots');
    expect(store.chatInView()).not.toBeNull();
    store.closeAssistant();
    store.openAssistantWith('  Who waters on Tuesdays?  ');
    expect(store.assistantOpen()).toBe(true);
    expect(store.chatInView()).toBeNull();
    expect(store.draftOffered()).toBe('Who waters on Tuesdays?');
    expect(store.takeDraft()).toBe('Who waters on Tuesdays?');
    expect(store.draftOffered()).toBe('');
    expect(store.takeDraft()).toBe('');
    // Only the first question was ever sent.
    expect(seen).toHaveLength(1);
  });

  const kept = async (id: string) =>
    model('CollectionBlock').findAll(datasets[id], { where: { kind: ASSISTANT_KIND } });

  it('keeps a space’s conversations in the space and the person’s own with them, as many as they start', async () => {
    const store = mount({ converse: scripted([]).converse });
    expect(store.place()).toBe('allotment');
    await ask(store, 'Track our plots');
    store.chooseChat(null);
    expect(store.chatInView()).toBeNull();
    await ask(store, 'And a rota');
    expect(await kept('allotment')).toHaveLength(2);
    await vi.waitFor(() => expect(store.chats().map((c) => c.label)).toEqual(['And a rota', 'Track our plots']));

    store.choosePlace(PERSONAL);
    expect(store.place()).toBe(PERSONAL);
    expect(store.chats()).toEqual([]);
    await ask(store, 'What do I have going on?');
    expect(await kept('me')).toHaveLength(1);
    expect(await kept('allotment')).toHaveLength(2);
    expect(store.places().map((p) => [p.id, p.here])).toEqual([
      [PERSONAL, true],
      ['allotment', false],
    ]);
  });

  it('follows the person to another space, and goes there to show that space’s', async () => {
    const store = mount({ converse: scripted([]).converse });
    await ask(store, 'Track our plots');
    setHere('choir');
    expect(store.place()).toBe('choir');
    expect(store.chatInView()).toBeNull();
    store.choosePlace('allotment');
    expect(store.place()).toBe('allotment');
    await vi.waitFor(() => expect(store.chatInView()).not.toBeNull());
  });

  it('marks a reply that ends while another conversation is on screen, for its tab, its place and the way in', async () => {
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    const { converse } = scripted([async () => (await held, { text: 'Plots are in.' })]);
    const store = mount({ converse });
    store.openAssistant();
    const first = await store.conversations.create({});
    await store.conversations.send(first, 'Track our plots');
    await vi.waitFor(() => expect(store.chats()[0]?.busy).toBe(true));
    store.chooseChat(null);
    finish();
    await vi.waitFor(() => expect(store.chats().find((c) => c.ref.id === first.id)?.notice).toBe('unread'));
    expect(store.assistantNotices()).toEqual({ allotment: 'unread' });
    expect(store.assistantNotice()).toBe('unread');

    store.chooseChat(first.id);
    await vi.waitFor(() => expect(store.assistantNotice()).toBeNull());
  });

  it('remembers what is unread on this device, not in the space', async () => {
    const storage = createTestPlatform().storage;
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    const one = mount({ converse: scripted([async () => (await held, { text: 'Done.' })]).converse, storage });
    const ref = await one.conversations.create({});
    await one.conversations.send(ref, 'Track our plots');
    finish();
    await vi.waitFor(() => expect(one.assistantNotices()).toEqual({ allotment: 'unread' }));

    const again = mount({ converse: scripted([]).converse, storage });
    expect(again.assistantNotices()).toEqual({ allotment: 'unread' });
  });

  it('keeps a question to the conversation that asked it', async () => {
    const offer = {
      calls: [
        {
          id: '',
          name: 'offer_choices',
          arguments: { question: 'Which first?', choices: [{ label: 'Plots' }, { label: 'Rota' }] },
        },
      ],
    };
    const { converse } = scripted([() => offer, () => ({ text: 'Plots it is.' })]);
    const store = mount({ converse });
    store.openAssistant();
    const asking = await store.conversations.create({});
    await store.conversations.send(asking, 'Start us off');
    await vi.waitFor(() => expect(store.pendingChoice()?.question).toBe('Which first?'));

    store.chooseChat(null);
    expect(store.pendingChoice()).toBeNull();
    expect(store.chats().find((c) => c.ref.id === asking.id)?.notice).toBe('waiting');
    expect(store.assistantNotices()).toEqual({ allotment: 'waiting' });
    // Not answerable from another conversation.
    store.pickChoice(0);

    store.chooseChat(asking.id);
    expect(store.pendingChoice()?.question).toBe('Which first?');
    store.pickChoice(0);
    await vi.waitFor(() => expect(store.pendingChoice()).toBeNull());
  });

  it('keeps a reply to its space when the person leaves it: the screen is not that space’s any more', async () => {
    const { converse, seen } = scripted([
      () => {
        setHere('choir');
        return { calls: [{ id: '', name: 'point_at', arguments: { target: 'my_settings_button' } }] };
      },
      () => ({ text: 'It is at the foot of the sidebar.' }),
    ]);
    const store = mount({
      converse,
      deps: { pointTargets: () => [{ name: 'my_settings_button', description: 'Settings' }] },
    });
    await ask(store, 'Where are my settings?');
    const answered = seen[1].turns.at(-1);
    expect(answered?.role).toBe('tool');
    expect(JSON.stringify(answered)).toContain('gone to another space');
    expect(store.pointing()).toBeNull();
  });

  it('is told where in the library the person is while it is open over the space', async () => {
    const { converse, seen } = scripted([]);
    let at: string | null = '/examples/theme?id=seed-swap%2Fpaper';
    const store = mount({ converse, deps: { libraryAt: () => at } });
    await ask(store, 'Would this suit us?');
    expect(seen[0].system).toContain('## The library');
    expect(seen[0].system).toContain('the page of a built-in theme (paper)');
    at = null;
    await ask(store, 'And now?');
    expect(seen[1].system).not.toContain('## The library');
  });

  it('outside any space, holds the person’s own conversation with no space’s tools', async () => {
    const { converse, seen } = scripted([]);
    const store = mount({ converse });
    setHere(null);
    expect(store.place()).toBe(PERSONAL);
    await ask(store, 'Take me to the choir');
    expect(await kept('me')).toHaveLength(1);
    const offered = (seen[0].tools ?? []).map((t) => t.name);
    expect(offered).not.toContain('create_record');
    expect(seen[0].system).toContain('not in a space');
  });
});
