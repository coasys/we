/**
 * agentTurns — the editor's chat, as the conversation a backend agent reads.
 *
 * Framework-free, so the part that decides what the agent is told can be tested without the store.
 */
import type { AgentTurn } from '@we/backend-shared';
import { describeDraws, type ViewDraws } from '@we/schema-shared';

/** A chat message as the editor panel holds it. */
export interface PanelMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  status?: 'sending' | 'streaming' | 'sent' | 'error';
}

/**
 * A status line the panel draws around a reply — "✓ Template updated", a warning, a failure. Each is
 * one span with a class, and nothing a person or the model said is written that way.
 */
const STATUS_LINE = /<span class="[^"]*">[^<]*<\/span>/g;

/**
 * The conversation as the agent reads it: what was said, in order, the request last. The panel's
 * own notes, the request already on screen as `sending`, and the reply still being drawn are left
 * out — the first are not what anybody said, the other two are not finished.
 */
export function agentTurns(messages: readonly PanelMessage[], latest: string): AgentTurn[] {
  const turns: AgentTurn[] = [];
  for (const msg of messages) {
    if (msg.role === 'system' || msg.status === 'sending' || msg.status === 'streaming') continue;
    const text = msg.content.replace(STATUS_LINE, '').trim();
    if (text) turns.push({ role: msg.role, text });
  }
  turns.push({ role: 'user', text: latest });
  return turns;
}

/** The template a request is about, as much of it as the request's framing reads. */
interface EditedTemplate {
  meta?: { name?: string; role?: string; draws?: unknown };
}

/**
 * The request as the agent is handed it: what this conversation edits, then what was asked.
 *
 * The agent is told which record the conversation is about and nothing more, so a request worded as
 * a wish — "list the users in the space in this view" — read as a question about the space's data,
 * and was answered from the data with the view left as it was. Saying what is edited, and that a
 * request is a change to it, is what the editor's own loop already does with every request.
 *
 * A view is said to be one, with what it is handed as `subject`, since that is what it starts from
 * and nothing else tells the agent it is not a whole space's interface.
 */
export function framedRequest(template: EditedTemplate, request: string): string {
  const name = template.meta?.name ? `"${template.meta.name}"` : 'on screen';
  const draws = Array.isArray(template.meta?.draws)
    ? (template.meta.draws as ViewDraws[]).filter((entry) => entry && typeof entry === 'object' && entry.subject)
    : [];
  const what =
    template.meta?.role === 'view'
      ? `the view ${name}: one part of a space, drawn where a space template has a view slot` +
        (draws.length ? `, handed ${draws.map(describeDraws).join(' or ')} as \`subject\`` : '') +
        '. It can query anything else it needs'
      : `the template ${name}`;
  /*
    "The request below" read as the latest message alone, so a reply to the agent's own plan — "go
    ahead" — was taken as a request that says nothing, and the agent asked what to change. What is
    asked is the latest message read with the conversation before it.
  */
  return (
    `This conversation edits ${what}. Take what the person asks — this message, read with the ` +
    'conversation before it — as a change to make to it, and make it with the template tools, unless ' +
    `it is plainly a question about the template.\n\n${request}`
  );
}
