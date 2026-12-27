/**
 * GENERATED from src/manifest/Conversation.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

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
@Model({ name: 'Conversation', namespace: 'we://' })
export class Conversation extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Conversation' })
  flag: string = '';

  /** What every copy of this conversation has in common. */
  @Property({ through: 'we://conversation_key' })
  key: string = '';

  /** Everybody in it, by DID, this person included. */
  @Property({ through: 'we://members' })
  members?: unknown;

  /** A group's name, if somebody gave it one; '' for a direct conversation. */
  @Property({ through: 'we://title' })
  title: string = '';

  /**
   * Where this person stands in it. `'joined'`; `'request'`, when somebody they share no space with
   * wrote first and it waits for an answer; `'left'`, when they declined or left it.
   */
  @Property({ through: 'we://conversation_state' })
  state: string = 'joined';

  /**
   * When this copy heard its last line, ISO-8601 UTC, by this person's own clock: the list's order,
   * and what their read marker for it is compared with.
   */
  @Property({ through: 'we://last_at' })
  lastAt: string = '';

  /**
   * When its last line was sent, ISO-8601 UTC, by its sender's clock: the time the list shows
   * beside it. Lines that arrive together (after a sign-in) were said at different times.
   */
  @Property({ through: 'we://last_sent_at' })
  lastSentAt: string = '';

  /** Who sent its last line. */
  @Property({ through: 'we://last_from' })
  lastFrom: string = '';

  /** Its last line, as said. */
  @Property({ through: 'we://last_text' })
  lastText: string = '';
}
