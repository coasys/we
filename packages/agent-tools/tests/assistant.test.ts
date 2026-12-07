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
import type { RecordHost } from '../src/core/conversation';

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

const all: AssistantPermissions = { template: true, theme: true, models: true };
const none: AssistantPermissions = { template: false, theme: false, models: false };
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

describe('its instructions', () => {
  it('name the template and theme it builds on, and what the person cannot do', () => {
    const prompt = assistantSystemPrompt({
      name: 'Allotment',
      templateRecordId: 'tpl-1',
      isNew: true,
      may: { template: true, theme: false, models: false },
    });
    expect(prompt).toContain('tpl-1');
    expect(prompt).toContain('brand new');
    expect(prompt).toContain('may not change its look, or add kinds of record to it');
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
