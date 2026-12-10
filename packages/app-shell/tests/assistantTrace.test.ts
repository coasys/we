/*
 * The assistant's trace: what a reply did, kept in full and written out to paste — run through the
 * real conversation loop, so what it reads off the loop's turns is what the loop puts there.
 */
import { runAgentConversation, type SessionToolset } from '@we/agent-tools';
import type { ConversationReply, ConversationRequest, ConversationTurn } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { ANSWER_CHARS, createAssistantTrace, KEEP, type TraceStorage } from '../src/shared/assistant/assistantTrace';

function memory(): TraceStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

const may = { template: true, theme: true, models: false, flows: false, policy: false };
const space = { id: 'ds1', name: 'Book Club', isNew: true };

const toolset: SessionToolset = {
  tools: [
    { name: 'template_read', description: '', parameters: {}, writes: false },
    { name: 'template_patch', description: '', parameters: {}, writes: true },
  ],
  call: async (name, args) => {
    if (name === 'template_read') return { text: 'x'.repeat(ANSWER_CHARS + 50) };
    console.warn('template_patch: a node had no type', args);
    return { text: 'Error: The patch did not apply: /routes/0 has no type' };
  },
};

/** A model that reads, patches, then answers. */
function scriptedModel(): (request: ConversationRequest) => Promise<ConversationReply> {
  const replies: ConversationReply[] = [
    { text: 'Let me look.', calls: [{ id: 'k1', name: 'template_read', arguments: {} }], finish: 'tool_calls' },
    {
      text: '',
      calls: [{ id: 'k2', name: 'template_patch', arguments: { ops: [{ op: 'add', path: '/routes/0' }] } }],
      finish: 'tool_calls',
    },
    { text: 'I could not change it.', calls: [], finish: 'done' },
  ];
  let i = 0;
  return () => Promise.resolve(replies[i++]!);
}

async function run(trace = createAssistantTrace(memory()), message = 'm1') {
  const turns: ConversationTurn[] = [
    { role: 'user', text: 'earlier' },
    { role: 'user', text: 'A book club' },
  ];
  const recorder = trace.start({
    message,
    conversation: 'c1',
    request: 'A book club',
    spoken: true,
    before: space,
    may,
    turns,
  });
  recorder.model('Claude — claude-test');
  const result = await runAgentConversation({
    converse: recorder.converse(scriptedModel()),
    system: 'You build spaces.',
    turns,
    toolsets: [toolset],
    mayWrite: true,
    onStep: (index, step) => recorder.step(index, step),
  });
  recorder.finish(result, { ...space, isNew: false, templateRecordId: 't1' });
  return trace;
}

describe('the assistant trace', () => {
  it('writes out each turn, each call with its arguments and its whole answer, and what was logged', async () => {
    const out = (await run()).reply('m1')!;
    expect(out).toContain('**Request (spoken):** A book club');
    expect(out).toContain('**Outcome:** done');
    expect(out).toContain('**Model:** Claude — claude-test');
    expect(out).toContain('**Space after:** "Book Club" (ds1), template record t1');
    expect(out).toContain('**Tools offered (3):**');
    expect(out).toMatch(/### Model turn 1 — [\d.]+s, tool_calls/);
    expect(out).toMatch(/#### template_read — ok, [\d.]+s/);
    expect(out).toMatch(/#### template_patch — error, [\d.]+s/);
    expect(out).toContain('"path": "/routes/0"');
    expect(out).toContain('Error: The patch did not apply: /routes/0 has no type');
    expect(out).toContain('… (50 more characters)');
    expect(out).toContain('[warn] template_patch: a node had no type');
    expect(out).toContain('I could not change it.');
  });

  it('survives a reload, keeps only the last replies, and copies a conversation with its instructions', async () => {
    const storage = memory();
    const trace = createAssistantTrace(storage);
    for (let i = 0; i < KEEP + 2; i++) await run(trace, `m${i}`);
    const again = createAssistantTrace(storage);
    expect(again.has('m0')).toBe(false);
    expect(again.has(`m${KEEP + 1}`)).toBe(true);
    const all = again.conversation('c1')!;
    expect(all).toContain(`# Assistant traces (${KEEP})`);
    expect(all).toContain('You build spaces.');
    expect(again.conversation('other')).toBeNull();
  });

  it('keeps a reply that never finished, as far as it got', async () => {
    const storage = memory();
    const turns: ConversationTurn[] = [{ role: 'user', text: 'A book club' }];
    const recorder = createAssistantTrace(storage).start({
      message: 'm1',
      conversation: 'c1',
      request: 'A book club',
      spoken: false,
      before: space,
      may,
      turns,
    });
    await recorder.converse(scriptedModel())({ system: 's', turns });
    const out = createAssistantTrace(storage).reply('m1')!;
    expect(out).toContain('unfinished (reload or crash?)');
    expect(out).toContain('#### template_read — not run');
  });
});
