/**
 * The space's conversation with its assistant, stored as WE's ordinary records.
 *
 * One per space: a `CollectionBlock` of kind `assistant`, named by the space's `assistant` landmark,
 * so a template or a later version of the panel finds it the way it finds the space's board. Every
 * message is a `TextBlock` among its `children`; the assistant's carry `generatedBy` a `ModelRun` of
 * kind `assistant` hung off the collection's `runs`, with the steps the reply took in the run's
 * `detail`. That is the editor's chats' layout (`editorChats.ts`), in the space rather than the
 * person's own dataset: the conversation that built a space is part of the space, and its members
 * can read how it came to be.
 *
 * Kept apart from the space's feed on purpose. A feed is for people; a conversation that is mostly
 * one person directing a build would drown it. The data tools leave collections of this kind out of
 * what they list (`CONVERSATION_KINDS`), so the assistant never reads its own transcript back as
 * space content.
 */
import type { AgentConversationMessage, AgentReplyStatus, AgentStep } from '@we/backend-shared';
import { CollectionBlock, type DatasetProxy, generatedRun, ModelRun, Space, TextBlock } from '@we/entities';

import { readSpaceLandmarks, writeSpaceLandmark } from '../spaceLandmarks';

export const ASSISTANT_KIND = 'assistant';
/** The landmark the conversation is found by. */
export const ASSISTANT_LANDMARK = 'assistant';

type Row = Record<string, unknown> & { id: string };

const idOf = (value: unknown): string =>
  typeof value === 'string' ? value : typeof (value as { id?: unknown })?.id === 'string' ? (value as Row).id : '';

const timeOf = (value: unknown): number =>
  typeof value === 'number' ? value : typeof value === 'string' && value ? Date.parse(value) || 0 : 0;

/** The space's conversation, where it has one. */
export async function findConversation(dataset: DatasetProxy): Promise<string | undefined> {
  const named = (await readSpaceLandmarks(dataset))[ASSISTANT_LANDMARK];
  if (named) return named;
  // A landmark that did not land (the space record not read yet) leaves the collection findable.
  const rows = (await CollectionBlock.findAll(dataset, {
    where: { kind: ASSISTANT_KIND },
    order: { createdAt: 'ASC' },
  })) as unknown as Row[];
  return rows[0]?.id;
}

/**
 * The space's conversation, made the first time it is needed, and titled with the question it opens
 * on: what the assistant asked before the person's first word, which `conversationMessages` puts in
 * front as the assistant's line. An emptied conversation takes the question it opens on next.
 */
export async function ensureConversation(dataset: DatasetProxy, title: string): Promise<string> {
  const found = await findConversation(dataset);
  if (found) {
    const held = (await CollectionBlock.findOne(dataset, { where: { id: found } })) as unknown as Row | null;
    const empty = !Array.isArray(held?.children) || held.children.length === 0;
    if (held && empty && held.title !== title) await CollectionBlock.update(dataset, found, { title });
    return found;
  }
  const made = (await CollectionBlock.create(dataset, {
    kind: ASSISTANT_KIND,
    mode: 'feed',
    title,
  })) as unknown as Row;
  const space = (await Space.findAll(dataset)) as unknown as Row[];
  if (space[0]) await writeSpaceLandmark(dataset, space[0].id, ASSISTANT_LANDMARK, made.id);
  return made.id;
}

interface RunDetail {
  steps?: AgentStep[];
}

const STATUSES = new Set<AgentReplyStatus>(['running', 'done', 'failed', 'cancelled', 'interrupted']);

/**
 * The conversation's messages, oldest first, in the port's shape: a reply carries its run's
 * outcome and steps.
 *
 * Asked for rather than read off a held record, as `chatMessages` is: a relation on a held instance
 * is a snapshot of when it was read.
 */
export async function conversationMessages(
  dataset: DatasetProxy,
  conversationId: string,
): Promise<AgentConversationMessage[]> {
  const conversation = (await CollectionBlock.findOne(dataset, {
    where: { id: conversationId },
    include: { children: { polymorphic: true }, runs: true },
  } as never)) as unknown as Row | null;
  if (!conversation) return [];
  const runs = new Map<string, Row>();
  for (const run of Array.isArray(conversation.runs) ? (conversation.runs as unknown[]) : []) {
    if (run && typeof run === 'object' && idOf(run)) runs.set(idOf(run), run as Row);
  }
  /*
    The conversation's lines: a request has its text, and a reply is the one a run wrote. A reply
    starts empty, and an empty text is not stored at all, so a reply that has not said anything yet
    has no `text` — it is still the reply being written, and is what the panel shows as working.
  */
  const children = (Array.isArray(conversation.children) ? (conversation.children as Row[]) : []).filter(
    (child) =>
      child && typeof child === 'object' && ('text' in child || !!generatedRun(child as { generatedBy?: string })),
  );
  const messages = children.map((block) => {
    const by = generatedRun(block as { generatedBy?: string });
    const message: AgentConversationMessage = {
      id: block.id,
      role: by ? 'assistant' : 'user',
      text: typeof block.text === 'string' ? block.text : '',
      createdAt: timeOf(block.createdAt),
    };
    const run = by ? runs.get(by.run) : undefined;
    if (run) {
      const outcome = (typeof run.outcome === 'string' ? run.outcome : 'done') as AgentReplyStatus;
      message.status = STATUSES.has(outcome) ? outcome : 'done';
      if (typeof run.error === 'string' && run.error) message.error = run.error;
      const detail = (run.detail ?? {}) as RunDetail;
      if (Array.isArray(detail.steps)) message.steps = detail.steps;
    }
    return message;
  });
  /*
    The question the conversation opened on, as the assistant's first line: the person's first message
    is an answer to it, and read without it — on screen, or by the model in its history — "a book club"
    is a fragment. Not stored as a message, which would need a run that never ran.
  */
  const opening = typeof conversation.title === 'string' ? conversation.title.trim() : '';
  if (!opening || messages.length === 0) return messages;
  return [
    {
      id: `${conversationId}#opening`,
      role: 'assistant',
      text: opening,
      createdAt: messages[0].createdAt,
      status: 'done',
    },
    ...messages,
  ];
}

const child = (conversationId: string) => ({
  parent: { id: conversationId, relation: 'children', entity: 'CollectionBlock' },
});

/** The person's message, as they said it — `spoken` when it came from their microphone. */
export async function appendRequest(
  dataset: DatasetProxy,
  conversationId: string,
  text: string,
  spoken = false,
): Promise<string> {
  const fields = spoken ? { text, source: 'spoken' } : { text };
  const block = (await TextBlock.create(dataset, fields, child(conversationId))) as unknown as Row;
  return block.id;
}

/**
 * The reply, started: its run, `running`, and an empty message marked with it — so the reply is
 * never seen unmarked, and the run is what the data tools mark the records they make with.
 */
export async function startReply(
  dataset: DatasetProxy,
  conversationId: string,
  model: string,
): Promise<{ run: string; message: string }> {
  const run = (await ModelRun.create(
    dataset,
    { kind: ASSISTANT_KIND, model, trigger: 'manual', outcome: 'running', detail: { steps: [] } },
    { parent: { id: conversationId, relation: 'runs', entity: 'CollectionBlock' } },
  )) as unknown as Row;
  const fields: Record<string, unknown> = { text: '', generatedBy: run.id };
  const block = (await TextBlock.create(dataset, fields, child(conversationId))) as unknown as Row;
  return { run: run.id, message: block.id };
}

/** Where the reply has got to: its words so far, its steps, and how it ended once it has. */
export async function updateReply(
  dataset: DatasetProxy,
  reply: { run: string; message: string },
  state: { text?: string; steps?: AgentStep[]; outcome?: AgentReplyStatus; error?: string; recordCount?: number },
): Promise<void> {
  const run: Record<string, unknown> = {};
  if (state.steps) run.detail = { steps: state.steps };
  if (state.outcome) run.outcome = state.outcome;
  if (state.error !== undefined) run.error = state.error;
  if (state.recordCount !== undefined) run.recordCount = state.recordCount;
  if (Object.keys(run).length) await ModelRun.update(dataset, reply.run, run);
  if (state.text !== undefined) await TextBlock.update(dataset, reply.message, { text: state.text });
}

/** Empty the conversation: its messages and the runs that wrote them. The collection stays. */
export async function clearConversation(dataset: DatasetProxy, conversationId: string): Promise<void> {
  const conversation = (await CollectionBlock.findOne(dataset, {
    where: { id: conversationId },
  })) as unknown as Row | null;
  if (!conversation) return;
  for (const block of Array.isArray(conversation.children) ? (conversation.children as unknown[]) : []) {
    const id = idOf(block);
    if (id) await TextBlock.delete(dataset, id);
  }
  for (const run of Array.isArray(conversation.runs) ? (conversation.runs as unknown[]) : []) {
    const id = idOf(run);
    if (id) await ModelRun.delete(dataset, id);
  }
}
