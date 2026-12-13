/**
 * The assistant pressing things on the person's screen: an action that begins something with their
 * mic, or takes them somewhere, asks first; one that takes them out of the conversation's place ends
 * the reply, and nothing the model asked for after it runs.
 */
import type { ConversationReply, ConversationRequest } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { runAgentConversation } from '../src/core/conversation';
import { createUiToolset } from '../src/session/ui';

const call = (name: string, args: Record<string, unknown>) => ({ id: '', name, arguments: args });

function scripted(replies: Partial<ConversationReply>[]) {
  let at = 0;
  const seen: ConversationRequest[] = [];
  const converse = (request: ConversationRequest): Promise<ConversationReply> => {
    seen.push(request);
    const reply = replies[at++] ?? { text: 'Done.' };
    const calls = (reply.calls ?? []).map((c, i) => ({ ...c, id: `call-${at}-${i}` }));
    return Promise.resolve({ text: reply.text ?? '', calls, finish: calls.length ? 'tool_calls' : 'done' });
  };
  return { converse, seen };
}

function screen() {
  const invoke = vi.fn((action: string, arg: string | undefined) =>
    Promise.resolve(
      action === 'go_to_space'
        ? { text: `In ${arg}.`, ends: `Here is ${arg}.` }
        : `Did ${action}${arg ? ` ${arg}` : ''}.`,
    ),
  );
  const toolset = createUiToolset({
    actions: [
      {
        name: 'open_panel',
        description: 'Presses a rail button.',
        arg: { name: 'panel', description: 'its id' },
        confirm: (arg) => (arg === 'call' ? 'Start a call?' : undefined),
      },
      { name: 'go_to_space', description: 'Goes to a space.', arg: { name: 'space', description: 'its name' } },
    ],
    invoke,
  });
  return { toolset, invoke };
}

describe('ui_invoke', () => {
  it('says which actions ask first', () => {
    const { toolset } = screen();
    expect(toolset.tools[0]!.description).toContain(
      '`open_panel`: Presses a rail button. Takes `arg`: its id. The person is asked first.',
    );
    expect(toolset.tools[0]!.description).not.toContain(
      'Goes to a space. Takes `arg`: its name. The person is asked first.',
    );
  });

  it('asks before an action that begins something, and does not do it when they say no', async () => {
    const { toolset, invoke } = screen();
    const asked: string[] = [];
    const { converse } = scripted([
      { calls: [call('ui_invoke', { action: 'open_panel', arg: 'call' })] },
      { text: 'Left it.' },
    ]);
    await runAgentConversation({
      converse,
      system: '',
      turns: [{ role: 'user', text: 'start a call' }],
      toolsets: [toolset],
      confirm: (question) => (asked.push(question), Promise.resolve(false)),
    });
    expect(asked).toEqual(['Start a call?']);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('does not ask before one that only shows something', async () => {
    const { toolset, invoke } = screen();
    const confirm = vi.fn(() => Promise.resolve(true));
    const { converse } = scripted([{ calls: [call('ui_invoke', { action: 'open_panel', arg: 'notes' })] }]);
    await runAgentConversation({
      converse,
      system: '',
      turns: [{ role: 'user', text: 'notes' }],
      toolsets: [toolset],
      confirm,
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith('open_panel', 'notes');
  });

  it('ends the reply with an action that takes them elsewhere, running nothing after it', async () => {
    const { toolset, invoke } = screen();
    const { converse, seen } = scripted([
      {
        text: 'Taking you there.',
        calls: [
          call('ui_invoke', { action: 'go_to_space', arg: 'Garden' }),
          call('ui_invoke', { action: 'open_panel', arg: 'notes' }),
        ],
      },
      { text: 'Never asked for.' },
    ]);
    const result = await runAgentConversation({
      converse,
      system: '',
      turns: [{ role: 'user', text: 'go to Garden' }],
      toolsets: [toolset],
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
    expect(result.outcome).toBe('done');
    expect(result.text).toBe('Taking you there.\n\nHere is Garden.');
    expect(result.toolCalls.map((c) => c.ok)).toEqual([true, false]);
  });
});
