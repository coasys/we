/**
 * undo_last_change — "undo that": take back what the assistant's last reply changed.
 *
 * The host keeps what each reply wrote and how it was before, and puts it back (see `RecordChange`).
 * The tool only asks for it, so "undo that" in the conversation and the Undo button under a reply do
 * the same thing. What cannot be put back is said, not hidden: a kind of record once defined stays,
 * and a deleted record is gone.
 */
import type { SessionToolset } from '../core/conversation';

export const UNDO_LAST_CHANGE = 'undo_last_change';

export interface UndoToolsetOptions {
  /** Undo the latest earlier reply that changed something. Answers what was put back, in a sentence. */
  undoLast(): Promise<string>;
}

export function createUndoToolset(options: UndoToolsetOptions): SessionToolset {
  return {
    tools: [
      {
        name: UNDO_LAST_CHANGE,
        description:
          'Take back what your last reply changed in the space — its layout, its look, the records you made ' +
          'or changed — when the person asks to undo it ("undo that", "put it back"). Earlier replies stay. ' +
          'Say afterwards what was put back, and what could not be.',
        parameters: { type: 'object', properties: {} },
        writes: true,
      },
    ],
    async call() {
      return { text: await options.undoLast() };
    },
  };
}
