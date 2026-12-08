/**
 * What the loop tells its host while it runs, and what it keeps when it cannot finish: the steps a
 * panel draws as they happen, a stop between calls, and a model that fails after something was
 * already written.
 */
import type { AgentStep, ConversationReply, ConversationRequest } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { runAgentConversation, type SessionToolset } from '../src/core/conversation';

const call = (name: string, args: Record<string, unknown>, id = '') => ({ id, name, arguments: args });

function scripted(steps: ((request: ConversationRequest) => Partial<ConversationReply> | Error)[]) {
  let at = 0;
  return async (request: ConversationRequest): Promise<ConversationReply> => {
    const step = steps[at++];
    const reply = step ? step(request) : { text: 'Done.' };
    if (reply instanceof Error) throw reply;
    request.onText?.(reply.text ?? '');
    const calls = (reply.calls ?? []).map((c, i) => ({ ...c, id: c.id || `call-${at}-${i}` }));
    return { text: reply.text ?? '', calls, finish: reply.finish ?? (calls.length ? 'tool_calls' : 'done') };
  };
}

/** A toolset that writes a note and reads one back, keeping what it wrote. */
function notes(): SessionToolset & { written: string[] } {
  const written: string[] = [];
  return {
    written,
    tools: [
      { name: 'write_note', description: '', parameters: { type: 'object' }, writes: true },
      { name: 'read_note', description: '', parameters: { type: 'object' }, writes: false },
    ],
    call(name, args) {
      if (name === 'write_note') {
        const id = `note-${written.length + 1}`;
        written.push(String(args.text));
        return Promise.resolve({ text: `Wrote ${id}.`, wrote: [{ entity: 'Note', id, change: 'created' }] });
      }
      return Promise.resolve({ text: 'Error: There is no note with that id.' });
    },
  };
}

describe('the loop’s steps', () => {
  it('says each call as it starts and as it ends, in the shape a surface draws steps in', async () => {
    const seen: [number, AgentStep][] = [];
    const result = await runAgentConversation({
      converse: scripted([
        () => ({ calls: [call('write_note', { text: 'Buy seeds' }), call('read_note', { id: 'note-9' })] }),
        () => ({ text: 'Wrote it.' }),
      ]),
      system: '',
      turns: [{ role: 'user', text: 'Note: buy seeds' }],
      toolsets: [notes()],
      mayWrite: true,
      onStep: (index, step) => seen.push([index, step]),
    });

    expect(seen).toEqual([
      [0, { tool: 'write_note', target: undefined, outcome: 'running' }],
      [0, { tool: 'write_note', target: undefined, outcome: 'ok', summary: 'Wrote note-1.', wrote: true }],
      [1, { tool: 'read_note', target: 'note-9', outcome: 'running' }],
      [1, { tool: 'read_note', target: 'note-9', outcome: 'error', error: 'There is no note with that id.' }],
    ]);
    expect(result.toolCalls).toEqual([
      { name: 'write_note', ok: true, args: { text: 'Buy seeds' } },
      { name: 'read_note', ok: false, args: { id: 'note-9' } },
    ]);
  });

  it('marks a call the person declined as refused', async () => {
    const seen: AgentStep[] = [];
    const asking: SessionToolset = {
      tools: [{ name: 'wipe', description: '', parameters: {}, writes: true, confirm: () => 'Wipe everything?' }],
      call: () => Promise.resolve({ text: 'Wiped.' }),
    };
    await runAgentConversation({
      converse: scripted([() => ({ calls: [call('wipe', {})] }), () => ({ text: 'Left it.' })]),
      system: '',
      turns: [{ role: 'user', text: 'wipe' }],
      toolsets: [asking],
      mayWrite: true,
      confirm: () => Promise.resolve(false),
      onStep: (_, step) => seen.push(step),
    });
    expect(seen.at(-1)).toMatchObject({ tool: 'wipe', outcome: 'error', refused: true });
  });

  it('passes what the agent has said so far, earlier replies included', async () => {
    const texts: string[] = [];
    await runAgentConversation({
      converse: scripted([
        () => ({ text: 'Writing it now.', calls: [call('write_note', { text: 'x' })] }),
        () => ({ text: 'Done.' }),
      ]),
      system: '',
      turns: [{ role: 'user', text: 'Note x' }],
      toolsets: [notes()],
      mayWrite: true,
      onText: (so) => texts.push(so),
    });
    expect(texts.at(-1)).toBe('Writing it now.\n\nDone.');
  });
});

describe('a conversation that cannot finish', () => {
  it('stops between calls when told to, answering the calls it never ran', async () => {
    const controller = new AbortController();
    const toolset = notes();
    const seen: AgentStep[] = [];
    const turns: ConversationRequest['turns'] = [{ role: 'user', text: 'Two notes' }];
    const result = await runAgentConversation({
      converse: scripted([
        () => ({ calls: [call('write_note', { text: 'one' }), call('write_note', { text: 'two' })] }),
      ]),
      system: '',
      turns,
      toolsets: [toolset],
      mayWrite: true,
      signal: controller.signal,
      onStep: (_, step) => {
        seen.push(step);
        if (step.outcome === 'ok') controller.abort();
      },
    });

    expect(result.outcome).toBe('cancelled');
    expect(toolset.written).toEqual(['one']);
    expect(result.wrote).toEqual([{ entity: 'Note', id: 'note-1', change: 'created' }]);
    expect(seen.at(-1)).toMatchObject({ tool: 'write_note', outcome: 'stopped' });
    // Each call the model made is answered, so the conversation can carry on later.
    const answered = turns.filter((t) => t.role === 'tool');
    expect(answered).toHaveLength(2);
  });

  it('keeps what was written when the model fails part-way', async () => {
    const result = await runAgentConversation({
      converse: scripted([
        () => ({ calls: [call('write_note', { text: 'kept' })] }),
        () => new Error('The model did not answer within 180s'),
      ]),
      system: '',
      turns: [{ role: 'user', text: 'Note' }],
      toolsets: [notes()],
      mayWrite: true,
    });
    expect(result.outcome).toBe('error');
    expect(result.error).toBe('The model did not answer within 180s');
    expect(result.wrote).toEqual([{ entity: 'Note', id: 'note-1', change: 'created' }]);
  });

  it('reads a failure after a stop as the stop', async () => {
    const controller = new AbortController();
    const result = await runAgentConversation({
      converse: scripted([
        () => {
          controller.abort();
          return new Error('aborted');
        },
      ]),
      system: '',
      turns: [{ role: 'user', text: 'x' }],
      toolsets: [],
      signal: controller.signal,
    });
    expect(result.outcome).toBe('cancelled');
    expect(result.error).toBeUndefined();
  });
});
