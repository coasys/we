/**
 * show — "Show me": the one session tool every conversation has. It offers the person a button to
 * what the answer is about, and the client opens it only if they press it.
 *
 * A session tool is one only the person's screen can carry out. The package declares it; the client
 * that holds the conversation does what it asks.
 */
import type { SessionToolset } from '../core/conversation';

export const SHOW = 'show';

/** The one tool every conversation has: offer the person a way to what the answer is about. */
export const showToolset: SessionToolset = {
  tools: [
    {
      name: SHOW,
      description:
        'Offer the person a button that opens a record — what you made, changed or found. It opens ' +
        'only if they press it. Use the record’s entity and id as other tools answered them.',
      parameters: {
        type: 'object',
        properties: {
          entity: { type: 'string', description: 'The record’s entity, e.g. "TaskBlock".' },
          id: { type: 'string', description: 'The record’s id.' },
          label: { type: 'string', description: 'What the button says, e.g. "Open the task".' },
        },
        required: ['entity', 'id', 'label'],
      },
      writes: false,
    },
  ],
  call(_name, args) {
    const entity = typeof args.entity === 'string' ? args.entity : '';
    const id = typeof args.id === 'string' ? args.id : '';
    const label = typeof args.label === 'string' && args.label.trim() ? args.label.trim() : 'Open';
    if (!entity || !id) return Promise.resolve({ text: 'Error: Give the `entity` and `id` of the record to open.' });
    return Promise.resolve({
      text: `The person will be offered "${label}".`,
      actions: [{ kind: 'open', ref: `we:./${entity}/${id}`, label }],
    });
  },
};
