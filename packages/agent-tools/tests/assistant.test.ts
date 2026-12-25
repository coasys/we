/**
 * The space's assistant, assembled: what it is offered depends on what the person may change, it
 * never reads its own conversation back as space content, and its instructions name the records it
 * builds on.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { ConversationReply, ConversationRequest } from '@we/backend-shared';
import { registerCoreBlocks } from '@we/block-shared';
import { getEntity, runOperation } from '@we/entities';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  ASSISTANT_MAX_MODEL_CALLS,
  type AssistantPermissions,
  assistantSystemPrompt,
  assistantToolsets,
  runAssistant,
} from '../src/assistant/assistant';
import type { RecordHost, SessionToolset } from '../src/core/conversation';

type Row = Record<string, unknown> & { id: string };
type Model = { create(dataset: unknown, data: Record<string, unknown>): Promise<Row> };
const model = (name: string) => getEntity(name) as unknown as Model;

let dataset: unknown;

beforeAll(() => registerCoreBlocks());

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => 'did:test:me' },
    { agent: { id: 'did:test:me', unlocked: true }, datasets: [{ id: 'space', name: 'Allotment' }] },
  );
  dataset = (await ports.lifecycle.get('space'))!.handle;
});

const all: AssistantPermissions = { template: true, theme: true, models: true, flows: true, policy: true };
const none: AssistantPermissions = { template: false, theme: false, models: false, flows: false, policy: false };
const host: RecordHost = {
  read: () => Promise.resolve(undefined),
  write: () => Promise.resolve(),
  create: () => Promise.resolve('new'),
};
const names = (may: AssistantPermissions) =>
  assistantToolsets({
    data: { dataset, invoker: 'did:test:me', invoke: runOperation, defineModel: () => Promise.resolve('Thing') },
    records: host,
    may,
  }).flatMap((t) => t.tools.map((tool) => tool.name));

describe('what the assistant is offered', () => {
  it('offers building tools to someone who may build', () => {
    const offered = names(all);
    expect(offered).toEqual(expect.arrayContaining(['define_model', 'template_update', 'theme_update']));
  });

  it('leaves out what the person may not change', () => {
    const offered = names(none);
    expect(offered).not.toContain('define_model');
    expect(offered.some((n) => n.startsWith('template_') || n.startsWith('theme_'))).toBe(false);
    // The space's records are still theirs to read and add to.
    expect(offered).toEqual(expect.arrayContaining(['find_records', 'create_record']));
  });
});

describe('flows and rules', () => {
  const offered = (may: AssistantPermissions) =>
    assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      may,
      flows: { list: () => Promise.resolve([]), read: () => Promise.resolve(null), save: () => Promise.resolve() },
      policy: {
        read: () => Promise.resolve({ policy: { format: 1, permissions: [] }, sentences: [], roles: [] }),
        update: () => Promise.resolve(),
      },
    }).flatMap((t) => t.tools);

  it('are offered to someone who administers the space, and the rules still ask', () => {
    const tools = offered(all);
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['flow_save', 'policy_update']));
    expect(tools.find((t) => t.name === 'flow_save')?.confirm).toBeUndefined();
    expect(tools.find((t) => t.name === 'policy_update')?.confirm?.({})).toBeTruthy();
  });

  it('are not offered to anybody else', () => {
    expect(offered(none).some((t) => t.name.startsWith('flow_') || t.name.startsWith('policy_'))).toBe(false);
  });
});

describe('building the space', () => {
  const tools = () =>
    assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation, defineModel: () => Promise.resolve('Plot') },
      records: host,
      themes: { createTheme: () => Promise.resolve('theme-1') },
      may: all,
    }).flatMap((t) => t.tools);
  const asks = (name: string, args: Record<string, unknown> = {}) =>
    tools()
      .find((t) => t.name === name)
      ?.confirm?.(args);

  it('builds without asking, and still asks before a delete', () => {
    expect(asks('define_model', { name: 'Plot' })).toBeUndefined();
    expect(asks('theme_create', { name: 'Moss' })).toBeUndefined();
    expect(asks('template_create', { name: 'Plots', place: 'space' })).toBeUndefined();
    expect(asks('delete_record', { entity: 'TaskBlock', id: 'x' })).toBeTruthy();
  });

  it('makes a theme through the host, and offers it only to someone who may change the look', async () => {
    const made: unknown[] = [];
    const sets = assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      themes: { createTheme: (input) => (made.push(input), Promise.resolve('theme-1')) },
      may: all,
    });
    const themes = sets.find((t) => t.tools.some((tool) => tool.name === 'theme_create'))!;
    const answer = await themes.call('theme_create', { name: 'Moss', icon: 'leaf' });
    expect(made).toEqual([{ name: 'Moss', icon: 'leaf' }]);
    expect(answer.wrote).toEqual([{ entity: 'Theme', id: 'theme-1', change: 'created' }]);
    expect(
      assistantToolsets({
        data: { dataset, invoker: 'did:test:me', invoke: runOperation },
        themes: { createTheme: () => Promise.resolve('x') },
        may: none,
      }).some((t) => t.tools.some((tool) => tool.name === 'theme_create')),
    ).toBe(false);
  });

  it('does on screen only what the host lists', async () => {
    const done: [string, string | undefined][] = [];
    const [ui] = assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      ui: {
        actions: [
          {
            name: 'open_space_settings',
            description: 'Opens the settings.',
            arg: { name: 'section', description: 'which', options: ['about', 'people'] },
          },
        ],
        invoke: (action, arg) => (done.push([action, arg]), Promise.resolve('Opened.')),
      },
      may: none,
    }).filter((t) => t.tools.some((tool) => tool.name === 'ui_invoke'));
    expect((await ui.call('ui_invoke', { action: 'open_space_settings', arg: 'people' })).text).toBe('Opened.');
    expect((await ui.call('ui_invoke', { action: 'shellStore.deleteEverything' })).text).toMatch(/^Error/);
    expect((await ui.call('ui_invoke', { action: 'open_space_settings', arg: 'danger' })).text).toMatch(/^Error/);
    expect(done).toEqual([['open_space_settings', 'people']]);
  });
});

describe('its instructions', () => {
  it('name the template and theme it builds on, and what the person cannot do', () => {
    const prompt = assistantSystemPrompt({
      name: 'Allotment',
      templateRecordId: 'tpl-1',
      isNew: true,
      may: { template: true, theme: false, models: false, flows: false, policy: false },
    });
    expect(prompt).toContain('tpl-1');
    expect(prompt).toContain('brand new');
    expect(prompt).toContain('may not change its look, or add kinds of record to it');
  });

  // A space whose template is not its own cannot have its layout changed, and that is not the rules:
  // told it was "for admins", the assistant sent a person who may change everything to the settings.
  it('say a layout that is not the space’s own cannot be changed, without blaming the rules', () => {
    const prompt = assistantSystemPrompt({
      name: 'Book club',
      may: { template: false, theme: true, models: true, flows: true, policy: true },
    });
    expect(prompt).toContain('Its layout cannot be changed from here');
    expect(prompt).not.toContain('may not change its layout');
    expect(prompt).toContain('Never make a broader change in its place');
  });
  it('say whose conversation it is: the person’s own goes with them to the space they are in', () => {
    const space = { name: 'Allotment', may: all };
    expect(assistantSystemPrompt(space)).toContain('You are the assistant of "Allotment"');
    const own = assistantSystemPrompt(space, { personal: true });
    expect(own).toContain('This conversation is theirs');
    expect(own).toContain('They are in "Allotment" now');
  });

  it('say where in the library they are while it is open, and how to help there', () => {
    const space = { name: 'Allotment', may: all };
    expect(assistantSystemPrompt(space)).not.toContain('## The library');
    const there = assistantSystemPrompt(space, { library: 'the page of the Seed swap template' });
    expect(there).toContain('at the page of the Seed swap template');
    expect(there).toContain('open_in_library');
  });

  it('outside any space, offer the way to one rather than a space’s tools', () => {
    const prompt = assistantSystemPrompt(undefined);
    expect(prompt).toContain('They are not in a space right now');
    expect(prompt).not.toContain('## The space');
    const offered = assistantToolsets({ records: host, may: none }).flatMap((t) => t.tools.map((tool) => tool.name));
    expect(offered).toEqual([]);
  });
});

describe('the conversation itself', () => {
  it('is not among the records the assistant reads', async () => {
    await model('CollectionBlock').create(dataset, { kind: 'assistant', name: 'Assistant' });
    const tasks = await model('CollectionBlock').create(dataset, { kind: 'tasks', name: 'Jobs' });

    const seen: ConversationRequest[] = [];
    const replies: Partial<ConversationReply>[] = [
      { calls: [{ id: 'c1', name: 'find_records', arguments: { entity: 'CollectionBlock' } }] },
      { text: 'One collection.' },
    ];
    const result = await runAssistant({
      converse: (request) => {
        seen.push({ ...request, turns: [...request.turns] });
        const reply = replies.shift() ?? { text: '' };
        const calls = reply.calls ?? [];
        return Promise.resolve({ text: reply.text ?? '', calls, finish: calls.length ? 'tool_calls' : 'done' });
      },
      space: { name: 'Allotment', may: all },
      turns: [{ role: 'user', text: 'What is here?' }],
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      may: all,
    });

    expect(result.text).toBe('One collection.');
    const answer = seen[1]!.turns
      .filter((t) => t.role === 'tool')
      .map((t) => t.result)
      .join('\n');
    expect(answer).toContain(tasks.id);
    expect(answer).not.toContain('Assistant');
    expect(ASSISTANT_MAX_MODEL_CALLS).toBeGreaterThan(8);
  });
});

describe('links, through a real backend', () => {
  it('sets a place on a record as it is made, and changes it', async () => {
    const tools = assistantToolsets({ data: { dataset, invoker: 'did:test:me', invoke: runOperation }, may: all });
    const call = (name: string, args: Record<string, unknown>) =>
      tools.find((t) => t.tools.some((tool) => tool.name === name))!.call(name, args);
    const place = async (name: string) => (await model('LocationBlock').create(dataset, { name })).id;
    const [hall, park] = [await place('Hall'), await place('Park')];
    const made = await call('create_record', { entity: 'EventBlock', fields: { title: 'Fair', location: hall } });
    const id = made.wrote![0].id;
    const read = async () => (await call('read_record', { entity: 'EventBlock', id })).text;
    expect(await read()).toContain(hall);

    const changed = await call('update_record', { entity: 'EventBlock', id, fields: { location: park } });
    expect(await read()).toContain(park);
    // Kept as its id, so Undo can write it back.
    expect(changed.wrote![0].before).toEqual({ location: hall });

    const wrong = await call('update_record', { entity: 'EventBlock', id, fields: { location: [park] } });
    expect(wrong.text).toContain('links to one record: give its id');
    const task = await call('create_record', { entity: 'TaskBlock', fields: { title: 'Chairs', partOf: hall } });
    expect(task.text).toContain('is read from the other end');
  });
});

describe('a part put in by name', () => {
  const part = { type: 'Column', schemaVersion: 1, meta: { name: 'Rota', role: 'part' }, children: ['Rota'] };
  const tools = () =>
    assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      records: {
        ...host,
        create: (_entity, properties) => (written.push(JSON.stringify(properties)), Promise.resolve('new')),
      },
      library: {
        readPart: () => Promise.resolve(part),
        find: () => Promise.resolve([]),
        keepPart: () => Promise.resolve(''),
      } as never,
      may: all,
    });
  let written: string[];
  beforeEach(() => void (written = []));

  const id = 'everyday/rota';
  const view = { name: 'Rota', role: 'view', schema: { type: 'Column', children: [{ use: id }] } };
  const creator = (offered: SessionToolset[]) =>
    offered.find((t) => t.tools.some((tool) => tool.name === 'template_create'))!;

  it('is placed without being asked for again, so one found in an earlier reply still works', async () => {
    expect((await creator(tools()).call('template_create', view)).text).not.toContain('There is no part');
  });

  it('says which one there is not', async () => {
    const offered = assistantToolsets({
      data: { dataset, invoker: 'did:test:me', invoke: runOperation },
      records: host,
      library: { readPart: () => Promise.resolve(undefined), find: () => Promise.resolve([]) } as never,
      may: all,
    });
    expect((await creator(offered).call('template_create', view)).text).toContain(`There is no part ${id}`);
  });

  it('is handed over by name, and its JSON is not sent to the model', async () => {
    const offered = tools();
    const of = (name: string) => offered.find((t) => t.tools.some((tool) => tool.name === name))!;
    const answer = await of('use_part').call('use_part', { id: 'everyday/rota', source: 'examples' });
    expect(answer.text).toContain('{"use":"everyday/rota"}');
    expect(answer.text).not.toContain('"type":"Column"');
    const created = await of('template_create').call('template_create', view);
    expect(created.text).not.toContain('There is no part');
  });
});
