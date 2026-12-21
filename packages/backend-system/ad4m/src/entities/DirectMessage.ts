/**
 * GENERATED from src/manifest/DirectMessage.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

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
@Model({ name: 'DirectMessage', namespace: 'we://' })
export class DirectMessage extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://DirectMessage' })
  flag: string = '';

  /** The key of the conversation it is in. */
  @Property({ through: 'we://conversation_key' })
  conversation: string = '';

  /** The line's own key, the same in every copy. */
  @Property({ through: 'we://message_key' })
  key: string = '';

  /** Who sent it, by DID. */
  @Property({ through: 'we://from' })
  from: string = '';

  /** What it says; for a reaction, the emoji. */
  @Property({ through: 'we://text' })
  text: string = '';

  /** For a reaction, the key of the line it is on; '' for a line. */
  @Property({ through: 'we://reacts_to' })
  reactsTo: string = '';

  /** When its sender sent it, ISO-8601 UTC: the conversation's order. */
  @Property({ through: 'we://sent_at' })
  sentAt: string = '';

  /** When its sender last changed it; '' if never. */
  @Property({ through: 'we://edited_at' })
  editedAt: string = '';

  /** Whether its sender took it back. Its text is gone; that something was said stays. */
  @Property({ through: 'we://deleted', datatype: 'http://www.w3.org/2001/XMLSchema#boolean' })
  deleted: boolean = false;
}
