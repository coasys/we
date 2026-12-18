import type { CoreEntityDef } from './defs';

/**
 * One conversation with one or more people, as this person keeps it: in their own personal space,
 * where nobody else can read it.
 *
 * **Everybody in it keeps their own copy.** There is no shared place a conversation lives: each line
 * travels to the others as a letter (`LetterboxPort`), and each person writes it into their own copy.
 * So a conversation costs nobody a dataset, and needs nothing from the others to be read again later.
 * Its `key` is what the copies have in common, the same on every side.
 *
 * A direct conversation's key is made from the two people's DIDs, so both sides arrive at the same one
 * without asking; a group's is made once by whoever starts it and travels in every letter.
 *
 * What it last said is kept on it (`lastAt`, `lastFrom`, `lastText`), so the list of conversations is
 * one read rather than one per conversation.
 */
export const Conversation: CoreEntityDef = {
  base: 'WeNode',
  entity: {
    properties: {
      /** What every copy of this conversation has in common. */
      key: { type: 'string', predicate: 'we://conversation_key', default: '' },
      /** Everybody in it, by DID, this person included. */
      members: { type: 'json', predicate: 'we://members' },
      /** A group's name, if somebody gave it one; '' for a direct conversation. */
      title: { type: 'string', predicate: 'we://title', default: '' },
      /**
       * Where this person stands in it. `'joined'`; `'request'`, when somebody they share no space with
       * wrote first and it waits for an answer; `'left'`, when they declined or left it.
       */
      state: { type: 'string', predicate: 'we://conversation_state', default: 'joined' },
      /**
       * When this copy heard its last line, ISO-8601 UTC, by this person's own clock: the list's order,
       * and what their read marker for it is compared with.
       */
      lastAt: { type: 'string', predicate: 'we://last_at', default: '' },
      /**
       * When its last line was sent, ISO-8601 UTC, by its sender's clock: the time the list shows
       * beside it. Lines that arrive together (after a sign-in) were said at different times.
       */
      lastSentAt: { type: 'string', predicate: 'we://last_sent_at', default: '' },
      /** Who sent its last line. */
      lastFrom: { type: 'string', predicate: 'we://last_from', default: '' },
      /** Its last line, as said. */
      lastText: { type: 'string', predicate: 'we://last_text', default: '' },
    },
    relations: {},
  },
};
