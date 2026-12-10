/**
 * The reads `AgentChat` makes off a conversation's messages — kept pure so the "working" state, the
 * capability refusal and the resend text have a testable home outside the component.
 */
import type { AgentConversationMessage, AgentStep } from '@we/backend-shared';

/** The executor's name for a call refused because the session may not reach that dataset. */
export const CAPABILITY_REFUSAL = 'Capability is not matched';

/** A reply is still working — what shows the spinner and swaps Send for Stop. */
export function replyRunning(messages: AgentConversationMessage[]): boolean {
  return messages.some((m) => m.role === 'assistant' && m.status === 'running');
}

/** A stretch of a reply: some of its words, or the steps it took between them. */
export type ReplyPiece = { text: string } | { steps: AgentStep[] };

/**
 * A reply as it happened: its words cut where it stopped to act, and the steps it took there between
 * them. A step without a place (`at`) goes before the words, where every step used to be drawn.
 */
export function replyPieces(text: string, steps: AgentStep[]): ReplyPiece[] {
  const pieces: ReplyPiece[] = [];
  let cursor = 0;
  let run: AgentStep[] | undefined;
  for (const step of steps) {
    const at = Math.min(Math.max(step.at ?? 0, cursor), text.length);
    if (at > cursor) {
      run = undefined;
      pieces.push({ text: text.slice(cursor, at) });
      cursor = at;
    }
    if (!run) pieces.push({ steps: (run = []) });
    run.push(step);
  }
  if (text.slice(cursor).trim()) pieces.push({ text: text.slice(cursor) });
  return pieces;
}

/** What the last turn asked with — the text "Ask in the global chat" resends. */
export function lastAsk(messages: AgentConversationMessage[]): string {
  const users = messages.filter((m) => m.role === 'user');
  return users[users.length - 1]?.text ?? '';
}

/**
 * The question a reply answered — the user message before it in the transcript. "Send again" sits
 * under one reply and resends *its* question, never the last question the window happened to ask.
 */
export function askBefore(messages: AgentConversationMessage[], replyId: string): string {
  const at = messages.findIndex((m) => m.id === replyId);
  for (let i = at - 1; i >= 0; i--) {
    if (messages[i].role === 'user') return messages[i].text;
  }
  return '';
}

/** A dataset id where an error names one — the executor spells them out in refusals. */
const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Whether a refused step reached past the chat's own boundary. In the global chat every refusal is
 * the account's boundary, so it counts. In a space chat only a refusal naming *another*
 * dataset does: a step refused for an agent-wide tool (no uuid, or this space's own) is the
 * boundary being narrower than the tool, not the reply having reached outside the space — and a
 * reply that went on to answer shows no card for it.
 */
function reachedOutside(step: { target?: string; error?: string }, datasetId: string | undefined): boolean {
  if (!datasetId) return true;
  /*
    `target` first — the thing the step aimed at. The error text is a trap: the executor's refusal
    dumps the session's *own* capabilities into it, so the uuid it names is the chat's own
    dataset, never the one it reached for.
  */
  const named = step.target ?? step.error?.match(UUID_IN_TEXT)?.[0];
  return named !== undefined && named.toLowerCase() !== datasetId.toLowerCase();
}

/**
 * The capability refusal the last settled reply ended on, or null. Read off the reply's own
 * `refused` mark — the backend's flag that the reply itself was refused — or a step that reached
 * outside the chat's own dataset. A refused step recovered from inside the space (its reply
 * answered anyway) names nothing foreign and shows no card.
 */
export function refusalOf(messages: AgentConversationMessage[], datasetId?: string): string | null {
  const reply = [...messages].reverse().find((m) => m.role === 'assistant' && m.status && m.status !== 'running');
  if (!reply) return null;
  // The flag is the adapter's word; the error itself is what every adapter wrote before it — read
  // either as the reply itself refused.
  if (reply.refused || (reply.error ?? '').includes(CAPABILITY_REFUSAL)) {
    return reply.error ?? CAPABILITY_REFUSAL;
  }
  const outside = reply.steps?.find((s) => s.refused && reachedOutside(s, datasetId));
  return outside ? (outside.error ?? CAPABILITY_REFUSAL) : null;
}

/**
 * What the refusal card says in plain words. The raw "Capability is not matched" line stays under
 * the card's details row — the person needs the boundary, the error is for whoever is debugging it.
 *
 * `scoped` picks the words: a space chat's refusal is the boundary doing its job, so it names the
 * space it may not leave. A global chat has no such boundary — a refusal there means the account
 * itself may not reach what was asked, and space wording would only misreport it.
 */
export function refusalSentence(spaceName: string | undefined, scoped: boolean): string {
  if (!scoped) {
    return 'The chat was refused access — it reached for something this account may not use.';
  }
  return `This chat can only use ${spaceName?.trim() || 'this space'}. It was refused access to another space.`;
}

/** How a reply that did not finish ended, in the words the chat says it. */
export function unfinishedWords(status: string): string | undefined {
  return (
    {
      failed: 'The reply failed',
      cancelled: 'Stopped',
      interrupted: 'Stopped when the node restarted',
    } as Record<string, string>
  )[status];
}
