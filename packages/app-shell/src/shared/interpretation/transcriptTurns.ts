/**
 * Reading a collection's children, and the replies to them, back as a transcript — what the host
 * hands interpretation, and what the interpretation log writes out.
 *
 * The read is the host's: the collection's parts by the relation that holds them, each with its
 * thread. Which of those rows are turns, and in what order, is `turnsOf` in `@we/backend-shared`, so
 * a module reading the same rows through its records kernel (the transcript export) gets the same
 * transcript as interpretation is shown.
 */
import { type TranscriptTurn, turnsOf } from '@we/backend-shared';

/** The model statics this needs, narrowed so callers can pass an ORM class without a cast. */
export interface TurnRecord {
  findAll(handle: unknown, options: Record<string, unknown>): Promise<Record<string, unknown>[]>;
}

export interface GatherTurnsDeps {
  /** Resolve an entity name to its model class for the dataset being read. */
  modelFor(entity: string): TurnRecord | undefined;
  /** The dataset handle the models take. */
  handle: unknown;
}

/** Entities whose instances can be a turn. Only TextBlock today; a list so a caller can widen it. */
const DEFAULT_TURN_ENTITIES = ['TextBlock'];

/**
 * Gather a collection's children, and the replies in their threads, as ordered transcript turns —
 * which rows are turns, and their order, is `turnsOf`'s in `@we/backend-shared`.
 */
export async function gatherTranscriptTurns(
  deps: GatherTurnsDeps,
  collectionId: string,
  options: { entities?: string[]; limit?: number } = {},
): Promise<TranscriptTurn[]> {
  const rows: Record<string, unknown>[] = [];
  for (const entity of options.entities ?? DEFAULT_TURN_ENTITIES) {
    const model = deps.modelFor(entity);
    if (!model) continue;
    /*
      Replies come with the lines they answer. A reply is a child of nothing — it is in the `thread`
      of the line it answers (see `completeResponse` in `@we/entities`) — so each line is read with its
      thread, and the two together are everything said in the conversation.
    */
    rows.push(
      ...(await model.findAll(deps.handle, {
        // The collection's own parts, by the relation's name; the backend knows how it stores them.
        parent: { id: collectionId, relation: 'children', entity: 'CollectionBlock' },
        include: { thread: true },
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
      })),
    );
  }
  return turnsOf(rows);
}
