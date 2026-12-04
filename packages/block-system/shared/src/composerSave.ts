/**
 * The composer's save: a new post, or an edit of one, written through the host's operations with ids
 * planned here.
 *
 * In the block layer rather than inside the composer component, so a host can run it against a real
 * backend in a test without mounting an editor; the composer calls it with its document and what the
 * host lends it (`ComposerWrites`).
 */
import type { ContentDocument } from './content';
import { planPost, type PostLoaded, preparePostEdit, type StateEntry, type StateMove } from './serialization';

/**
 * How a composer writes what it composes: through the host's operations, as the person signed in.
 *
 * A composer writes a post itself rather than handing a template something to pass to an action,
 * because a post's ids are planned before it is written — the stored document names every block by
 * the id it will have — and a template should never hold an invocation id. So the host lends the
 * composer what its save needs, once, as it lends the dataset: the way operations run here, the
 * space's policy, and the space's workflow.
 */
export interface ComposerWrites {
  /**
   * Run a declared operation in the dataset, with the invocation id the composer planned with — as
   * the host runs every one, drawn before it lands, and a failure said to the person once.
   */
  invoke: (
    operation: string,
    args: Record<string, unknown>,
    options: { dataset: unknown; invocationId: string },
  ) => Promise<unknown>;
  /** Whether the person may edit a stored block, under the space's policy. Absent: every block. */
  mayEdit?: (block: { entity: string; id: string; author?: string }) => boolean;
  /** Where a task's state can be written straight away — see `StateEntry`. Absent: wherever it is set. */
  stateEntry?: StateEntry;
  /** Ask for a task's state through the space's workflow, once the save it was held back from has landed. */
  moveState?: (record: string, to: string) => Promise<unknown>;
  /** Tell the person something about their save. */
  say: (message: string, tone: 'warning' | 'error') => void;
}

/** What a save writes: a new post where it goes, or an edit of `post`. */
export interface ComposerTarget {
  /** What a new post is — `'post'`, `'reply'`, `'message'`. */
  kind?: string;
  /** The collection a new post goes in. */
  container?: string;
  /** The record a new post answers. */
  respondsTo?: string;
  /** The post an edit saves over. */
  post?: string;
  /** For an edit: the post as it was loaded (`postLoaded`). Absent: not asked. */
  loaded?: PostLoaded;
}

/** How a save went: the post's id, or what the person was told about why it did not land. */
export type ComposerSaveResult = { saved: string } | { failed: string };

/** What the person is told when edits of blocks somebody else wrote are left out of their save. */
export function withheldMessage(count: number): string {
  return `Your changes to ${count} ${count === 1 ? 'paragraph' : 'paragraphs'} written by others can't be saved in this space.`;
}

/** What the person is told when the post they saved over was changed while they had it open. */
export const CHANGED_MEANWHILE =
  'This post was changed by someone else while you were editing. Your version of anything you both changed was kept.';

/**
 * Save a composer's document.
 *
 * Planned afresh on every call: an invocation id that reached a run is not used again, even by a run
 * that failed, so a retry gets its own id and its own block ids. Before an edit is written the person
 * is told about any change of theirs to somebody else's block that this space will not let them save;
 * after it lands, that the post had changed meanwhile, when it had. A task's state the workflow asks
 * agreement for is held back from the write and asked for once it has landed.
 */
export async function saveComposition(
  dataset: unknown,
  document: ContentDocument,
  target: ComposerTarget,
  writes: ComposerWrites,
): Promise<ComposerSaveResult> {
  let prepared: { name: string; invocationId: string; args: Record<string, unknown>; moves: StateMove[] };
  try {
    if (target.post) {
      const plan = await preparePostEdit(dataset, target.post, document, {
        ...(writes.mayEdit ? { mayEdit: writes.mayEdit } : {}),
        ...(writes.stateEntry ? { stateEntry: writes.stateEntry } : {}),
        ...(target.loaded ? { loaded: target.loaded } : {}),
      });
      if (plan.withheld) writes.say(withheldMessage(plan.withheld), 'warning');
      prepared = { name: 'core.updatePost', ...plan };
    } else {
      const plan = await planPost(dataset, document, {
        kind: target.kind || 'post',
        ...(target.respondsTo
          ? { respondsTo: target.respondsTo }
          : target.container
            ? { container: target.container }
            : {}),
        ...(writes.stateEntry ? { stateEntry: writes.stateEntry } : {}),
      });
      prepared = { name: 'core.createPost', ...plan };
    }
  } catch (error) {
    console.error('The composer could not prepare its save', error);
    const message = error instanceof Error && error.message ? error.message : 'Could not save this.';
    writes.say(message, 'error');
    return { failed: message };
  }

  let result: unknown;
  try {
    result = await writes.invoke(prepared.name, prepared.args, { dataset, invocationId: prepared.invocationId });
  } catch (error) {
    // The host has said why, as it says every failed operation.
    return { failed: error instanceof Error ? error.message : String(error) };
  }
  if ((result as { changedMeanwhile?: unknown } | undefined)?.changedMeanwhile) {
    writes.say(CHANGED_MEANWHILE, 'warning');
  }
  // Each ask says its own outcome; one that fails takes nothing from the save that landed.
  for (const move of prepared.moves) {
    try {
      await writes.moveState?.(move.record, move.to);
    } catch (error) {
      console.error('The composer could not ask for a task’s state', error);
    }
  }
  return { saved: target.post ?? (result as string) };
}
