import type { CoreEntityDef } from './defs';

/**
 * One line of a {@link Conversation}, or one reaction to a line, in this person's copy of it.
 *
 * **Who sent it is `from`, not the record's author.** Every record in a person's copy is written by
 * that person, including the lines others sent them, so the author says nothing about who said it.
 *
 * **`key` is the line's own, the same in every copy.** An edit, a deletion or a reaction arrives as a
 * letter naming it, and each side applies it to its own copy of the line. A line arriving twice finds
 * its key already there, and is not written again.
 *
 * A reaction is a record of its own, told from a line by its `reactsTo` (the line's key; `text` the emoji),
 * one per person per emoji, so two people reacting at once never overwrite each other.
 */
export const DirectMessage: CoreEntityDef = {
  base: 'WeNode',
  entity: {
    properties: {
      /** The key of the conversation it is in. */
      conversation: { type: 'string', predicate: 'we://conversation_key', default: '' },
      /** The line's own key, the same in every copy. */
      key: { type: 'string', predicate: 'we://message_key', default: '' },
      /** Who sent it, by DID. */
      from: { type: 'string', predicate: 'we://from', default: '' },
      /** What it says; for a reaction, the emoji. */
      text: { type: 'string', predicate: 'we://text', default: '' },
      /** For a reaction, the key of the line it is on; '' for a line. */
      reactsTo: { type: 'string', predicate: 'we://reacts_to', default: '' },
      /** When its sender sent it, ISO-8601 UTC: the conversation's order. */
      sentAt: { type: 'string', predicate: 'we://sent_at', default: '' },
      /** When its sender last changed it; '' if never. */
      editedAt: { type: 'string', predicate: 'we://edited_at', default: '' },
      /** Whether its sender took it back. Its text is gone; that something was said stays. */
      deleted: { type: 'boolean', predicate: 'we://deleted', default: false },
    },
    relations: {},
  },
};
