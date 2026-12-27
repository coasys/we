/**
 * The space's assistant, against the in-memory backend with the model's replies scripted: the
 * conversation lands in the space as records, a reply's steps are kept on its run, what the space's
 * rules forbid is not offered, and the panel opens itself on a new space once.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { AgentConversationMessage, ConversationReply, ConversationRequest } from '@we/backend-shared';
import { registerCoreBlocks } from '@we/block-shared';
import { asFileField, type DatasetProxy, encodeTemplateFile, getEntity, runOperation, Template } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import type { TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ASSISTANT_KIND } from '../src/shared/assistant/assistantConversation';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { readSpaceLandmarks } from '../src/shared/spaceLandmarks';
import {
  type AssistantStore,
  type AssistantStoreDeps,
  createAssistantStore,
} from '../src/shared/stores/AssistantStore';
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
    deps?: Partial<AssistantStoreDeps>;
  }): AssistantStore {
    let store!: AssistantStore;
    disposers.push(
      port.root(
        () =>
          (store = createAssistantStore({
            reactivity: port,
            timers: createTestPlatform().timers,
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
            ...options.deps,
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
    // The conversation on screen, as the panel sends to: a new one only the first time.
    const ref = store.chatInView() ?? (await store.conversations.create({}));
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

  /** Send, and answer once `ready` holds while the reply is still running. */
  async function askUntil(
    store: AssistantStore,
    text: string,
    ready: () => boolean,
  ): Promise<() => Promise<AgentConversationMessage[]>> {
    // The conversation on screen, as the panel sends to: a new one only the first time.
    const ref = store.chatInView() ?? (await store.conversations.create({}));
    let latest: AgentConversationMessage[] = [];
    const stop = store.conversations.follow(ref, (messages) => (latest = messages));
    await store.conversations.send(ref, text);
    await vi.waitFor(() => expect(ready()).toBe(true), { timeout: 3000 });
    return async () => {
      await vi.waitFor(
        () => {
          expect(latest.at(-1)?.role).toBe('assistant');
          expect(latest.at(-1)?.status).not.toBe('running');
        },
        { timeout: 3000 },
      );
      stop();
      return latest;
    };
  }

  const lastReply = (messages: AgentConversationMessage[]) => messages.filter((m) => m.role === 'assistant').at(-1)!;

  it('keeps the conversation in the space, under its landmark, with the reply’s steps on its run', async () => {
    const { converse } = scripted([
      {
        text: 'On it.',
        calls: [{ id: '', name: 'create_record', arguments: { entity: 'TaskBlock', fields: { title: 'Dig' } } }],
      },
      { text: 'Added a first job.' },
    ]);
    const store = mount({ converse });
    const messages = await ask(store, 'We share an allotment');

    expect(messages.map((m) => [m.role, m.text])).toEqual([
      // The question it opened on, first, as its own line: the request is the answer to it.
      ['assistant', 'What would you like to do in Allotment?'],
      ['user', 'We share an allotment'],
      ['assistant', 'On it.\n\nAdded a first job.'],
    ]);
    // The step, kept where it was taken among the words: after "On it.".
    expect(messages[2]).toMatchObject({ status: 'done', steps: [{ tool: 'create_record', outcome: 'ok', at: 6 }] });

    const [conversation] = await model('CollectionBlock').findAll(dataset, { where: { kind: ASSISTANT_KIND } });
    expect((await readSpaceLandmarks(dataset)).assistant).toBe(conversation.id);
    // What the assistant made says which run made it.
    const [run] = await model('ModelRun').findAll(dataset, { where: { kind: ASSISTANT_KIND } });
    const [task] = await model('TaskBlock').findAll(dataset);
    expect(
      task.generatedBy && (typeof task.generatedBy === 'string' ? task.generatedBy : (task.generatedBy as Row).id),
    ).toBe(run.id);
  });

  /*
    A reply starts with nothing said, and a backend stores no empty text — so the reply had no
    `text` at all until its words arrived, was left out of the conversation, and nothing showed it
    was working.
  */
  it('shows a reply as running while nothing has been said yet', async () => {
    let answer!: (reply: ConversationReply) => void;
    const store = mount({ converse: () => new Promise((resolve) => (answer = resolve)) });
    // The conversation on screen, as the panel sends to: a new one only the first time.
    const ref = store.chatInView() ?? (await store.conversations.create({}));
    let latest: AgentConversationMessage[] = [];
    const stop = store.conversations.follow(ref, (messages) => (latest = messages));
    await store.conversations.send(ref, 'We share an allotment');
    await vi.waitFor(() => expect(latest.at(-1)).toMatchObject({ role: 'assistant', status: 'running' }), {
      timeout: 3000,
    });
    answer({ text: 'Hello.', calls: [], finish: 'done' });
    await vi.waitFor(() => expect(latest.at(-1)).toMatchObject({ text: 'Hello.', status: 'done' }), { timeout: 3000 });
    stop();
  });

  it('gives a later request what was said before', async () => {
    const { converse, seen } = scripted([{ text: 'A shared allotment, then.' }, { text: 'Yes.' }]);
    const store = mount({ converse });
    await ask(store, 'We share an allotment');
    await ask(store, 'Is that right?');
    expect(seen[1].turns.map((t) => (t.role === 'tool' ? 'tool' : `${t.role}: ${t.text}`))).toEqual([
      'assistant: What would you like to do in Allotment?',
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

  it('offers kinds of record, flows and the rules only to someone who administers the space', async () => {
    const hosts: Partial<AssistantStoreDeps> = {
      flows: {
        list: () => [],
        read: () => null,
        needs: () => [],
        save: () => Promise.resolve(),
        remove: () => Promise.resolve(),
      },
      policy: {
        current: () => ({ policy: { format: 1, permissions: [] }, sentences: [], roles: [] }),
        set: () => Promise.resolve(),
      },
    };
    const offeredTo = async (administers: boolean) => {
      const { converse, seen } = scripted([{ text: 'Noted.' }]);
      await ask(mount({ converse, deps: { ...hosts, administers: () => administers } }), 'Track our plots');
      return (seen[0].tools ?? []).map((t) => t.name);
    };
    expect(await offeredTo(true)).toEqual(expect.arrayContaining(['define_model', 'flow_save', 'policy_update']));
    // The policy would let them, but on some backends it does not judge these: administering is asked too.
    const member = await offeredTo(false);
    expect(member).not.toContain('define_model');
    expect(member.some((name) => name.startsWith('flow_') || name.startsWith('policy_'))).toBe(false);
    expect(member).toContain('create_record');
  });

  it('shares the space as an app, in the marketplace only when there is one', async () => {
    let marketplace = false;
    const share: AssistantStoreDeps['share'] = () => ({
      save: () => Promise.resolve('Saved.'),
      ...(marketplace ? { publish: () => Promise.resolve('Shared.') } : {}),
    });
    const whereOffered = async () => {
      const { converse, seen } = scripted([{ text: 'Noted.' }]);
      await ask(mount({ converse, deps: { share } }), 'Share this');
      const tool = (seen[0].tools ?? []).find((t) => t.name === 'share_space');
      return (tool?.parameters as { properties: { where: { enum: string[] } } }).properties.where.enum;
    };
    expect(await whereOffered()).toEqual(['file']);
    marketplace = true;
    expect(await whereOffered()).toEqual(['file', 'marketplace']);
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
  it('docks beside a shell page over a new space, rather than centred under it', async () => {
    const [overlay, setOverlay] = port.signal(false);
    const store = mount({ isNew: () => true, deps: { overlayUp: overlay } });
    await Promise.resolve();
    expect(store.assistantCentred()).toBe(true);
    setOverlay(true);
    expect(store.assistantCentred()).toBe(false);
    expect(store.assistantEdge()).toBe('right');
    setOverlay(false);
    expect(store.assistantCentred()).toBe(true);
  });
  it('is drawn at no edge while this computer hosts, and comes back after', async () => {
    const [hosting, setHosting] = port.signal(false);
    const store = mount({ isNew: () => false, deps: { hosting } });
    store.openAssistant();
    expect(store.assistantEdge()).toBe('right');
    setHosting(true);
    expect(store.assistantEdge()).toBeNull();
    setHosting(false);
    expect(store.assistantEdge()).toBe('right');
  });
  it('never opens where the deployment does not offer it, not even over a new space', async () => {
    const store = mount({ isNew: () => true, deps: { offered: () => false } });
    await Promise.resolve();
    expect(store.assistantOpen()).toBe(false);
    expect(store.assistantCentred()).toBe(false);
    store.openAssistant();
    store.toggleAssistant();
    expect(store.assistantOpen()).toBe(false);
    expect(store.assistantEdge()).toBeNull();
  });

  it('moves aside rather than closing when a reply builds on the new space it opened on', async () => {
    const [isNew, setNew] = port.signal(true);
    const { converse } = scripted([{ text: 'Built it.' }]);
    const store = mount({ isNew, converse });
    await Promise.resolve();
    // Open because the space is new, not because anybody opened it.
    expect(store.assistantCentred()).toBe(true);
    await ask(store, 'A book club');
    // The reply's first build: the space is no longer new.
    setNew(false);
    expect(store.assistantOpen()).toBe(true);
    expect(store.assistantEdge()).toBe('right');
  });

  it('takes back what a reply made, once', async () => {
    const { converse } = scripted([
      { calls: [{ id: '', name: 'create_record', arguments: { entity: 'TaskBlock', fields: { title: 'Dig' } } }] },
      { text: 'Added a job.' },
    ]);
    const store = mount({ converse });
    const reply = lastReply(await ask(store, 'Add a job'));
    expect(store.undoState(reply.id)).toBe('available');
    expect(await model('TaskBlock').findAll(dataset)).toHaveLength(1);

    expect(await store.undoReply(reply.id)).toBe('Put back 1 change.');
    expect(await model('TaskBlock').findAll(dataset)).toHaveLength(0);
    expect(store.undoState(reply.id)).toBe('undone');
    expect(await store.undoReply(reply.id)).toBe('That reply has nothing to undo.');
  });

  it('writes the space’s template through the host, so what it built goes on screen, and its undo too', async () => {
    const template = await Template.create(dataset, {
      name: 'Blank slate',
      slug: 'blank-slate-1',
      origin: 'starter',
      version: 1,
      schema: asFileField(
        encodeTemplateFile({
          id: 'blank-slate-1',
          schemaVersion: 1,
          meta: { name: 'Blank slate', description: 'Empty', icon: 'magic-wand' },
          type: 'Column',
          children: [],
        } as unknown as TemplateSchema),
      ),
    } as never);
    const { converse } = scripted([
      {
        calls: [
          {
            id: '',
            name: 'template_update',
            arguments: { id: template.id, version: 1, patches: [{ targetId: '', node: { props: { bg: 'page' } } }] },
          },
        ],
      },
      { text: 'Coloured it.' },
    ]);
    const writes: { recordId: string; version: unknown }[] = [];
    // The test's own space context, with a template of the space's own and the host's door.
    const withTemplate = mount({
      converse,
      deps: {
        space: {
          dataset: () => ({ id: 'space', handle: dataset }),
          library: () => null,
          name: () => 'Allotment',
          models: () => [],
          templateRecordId: () => template.id,
          themeRecordId: () => undefined,
          isNew: () => true,
          writeTemplate: async (recordId, write) => {
            const result = await write();
            const [row] = (await Template.findAll(dataset, { where: { id: recordId } })) as { version?: unknown }[];
            writes.push({ recordId, version: row?.version });
            return result;
          },
        },
      },
    });
    const reply = lastReply(await ask(withTemplate, 'Colour the page'));
    expect(writes).toEqual([{ recordId: template.id, version: 2 }]);
    await withTemplate.undoReply(reply.id);
    expect(writes.map((w) => w.recordId)).toEqual([template.id, template.id]);
  });

  it('puts a changed record’s fields back as they were', async () => {
    const task = await model('TaskBlock').create(dataset, { title: 'Dig' });
    const { converse } = scripted([
      {
        calls: [
          { id: '', name: 'update_record', arguments: { entity: 'TaskBlock', id: task.id, fields: { title: 'Weed' } } },
        ],
      },
      { text: 'Renamed it.' },
    ]);
    const store = mount({ converse });
    const reply = lastReply(await ask(store, 'Call it weeding'));
    const titleNow = async () => (await model('TaskBlock').findAll(dataset))[0].title;
    expect(await titleNow()).toBe('Weed');
    await store.undoReply(reply.id);
    expect(await titleNow()).toBe('Dig');
  });

  it('undoes the reply before when asked to in words, and not the one asking', async () => {
    const { converse } = scripted([
      { calls: [{ id: '', name: 'create_record', arguments: { entity: 'TaskBlock', fields: { title: 'Dig' } } }] },
      { text: 'Added a job.' },
      { calls: [{ id: '', name: 'undo_last_change', arguments: {} }] },
      { text: 'Taken back.' },
    ]);
    const store = mount({ converse });
    const first = lastReply(await ask(store, 'Add a job'));
    const second = lastReply(await ask(store, 'undo that'));
    expect(second.steps).toMatchObject([{ tool: 'undo_last_change', outcome: 'ok', summary: 'Put back 1 change.' }]);
    expect(await model('TaskBlock').findAll(dataset)).toHaveLength(0);
    expect(store.undoState(first.id)).toBe('undone');
    expect(store.undoState(second.id)).toBeUndefined();
  });

  it('points at a part of the screen, and says so only once the spotlight has found it', async () => {
    const { converse } = scripted([
      { calls: [{ id: '', name: 'point_at', arguments: { target: 'space_settings_button', label: 'Here' } }] },
      { text: 'There.' },
    ]);
    const store = mount({
      converse,
      deps: { pointTargets: () => [{ name: 'space_settings_button', description: 'The gear.' }] },
    });
    const settled = await askUntil(store, 'Where are the settings?', () => store.pointing() !== null);
    expect(store.pointing()).toEqual({ what: { target: 'space_settings_button' }, label: 'Here' });
    store.pointingFound(false);
    await settled();
    expect(store.pointing()).toBeNull();
  });

  it('puts theme cards in front of the person, shows one while hovered, and makes the pick the space’s look', async () => {
    const previewed: (string | null)[] = [];
    const created: { name: string; from?: string }[] = [];
    let spaceTheme: string | undefined = 'dark';
    const { converse } = scripted([
      {
        calls: [
          {
            id: '',
            name: 'offer_choices',
            arguments: {
              question: 'Which look?',
              choices: [
                { label: 'Night', theme: 'dark' },
                { label: 'Woodland', theme: 'forest' },
              ],
            },
          },
        ],
      },
      { text: 'Woodland it is.' },
    ]);
    const store = mount({
      converse,
      deps: {
        themes: () => [
          { id: 'dark', name: 'Dark' },
          { id: 'forest', name: 'Forest' },
        ],
        previewTheme: (id) => previewed.push(id),
        createTheme: (input) => {
          created.push(input);
          spaceTheme = 'mine';
          return Promise.resolve('mine');
        },
        spaceTheme: {
          current: () => spaceTheme,
          set: (id) => {
            spaceTheme = id || undefined;
            return Promise.resolve();
          },
        },
      },
    });
    const settled = await askUntil(store, 'Make it look nice', () => store.pendingChoice() !== null);
    expect(store.pendingChoice()?.choices.map((c) => c.label)).toEqual(['Night', 'Woodland']);
    store.previewChoice(1);
    store.previewChoice(null);
    store.pickChoice(1);
    const messages = await settled();

    expect(previewed).toEqual(['forest', null, null]);
    expect(created).toEqual([{ name: 'Forest', from: 'forest' }]);
    expect(store.pendingChoice()).toBeNull();

    // Undone, the space wears what it wore before.
    await store.undoReply(lastReply(messages).id);
    expect(spaceTheme).toBe('dark');
  });
  it('sends what the mic heard after a quiet spell, marked as spoken, and goes on listening', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let say: ((text: string) => void) | undefined;
      const stop = vi.fn(() => Promise.resolve());
      const { converse, seen } = scripted([{ text: 'Got it.' }]);
      const store = mount({
        converse,
        deps: {
          listen: (handlers) => {
            say = handlers.onText;
            return Promise.resolve({ stop });
          },
        },
      });
      expect(store.canListen()).toBe(true);
      await store.startListening();
      expect(store.listening()).toBe('on');

      say!('we grow');
      say!('vegetables together');
      expect(store.heard()).toBe('we grow vegetables together');
      await vi.advanceTimersByTimeAsync(3000);
      await vi.waitFor(() => expect(seen).toHaveLength(1));
      expect(seen[0].turns.at(-1)).toMatchObject({ role: 'user', text: '(spoken) we grow vegetables together' });
      expect(store.heard()).toBe('');
      expect(store.listening()).toBe('on');

      const [line] = (await model('TextBlock').findAll(dataset)).filter(
        (b) => b.text === 'we grow vegetables together',
      );
      expect(line.source).toBe('spoken');

      store.closeAssistant();
      await vi.waitFor(() => expect(stop).toHaveBeenCalled());
      expect(store.listening()).toBe('off');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why the mic could not listen', async () => {
    const store = mount({
      deps: { listen: () => Promise.reject(new Error('There is no speech model yet.')) },
    });
    await store.startListening();
    expect(store.listening()).toBe('off');
    expect(store.listenError()).toBe('There is no speech model yet.');
  });

  it('offers no mic where the host cannot listen', () => {
    expect(mount({}).canListen()).toBe(false);
  });
});
