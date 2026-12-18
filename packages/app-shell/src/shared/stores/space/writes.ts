/**
 * How a failed write to a space's own record is told to the person. Part of `SpaceStore` — see
 * `../SpaceStore.ts`.
 *
 * The record's settings are written by operations — the modules and sections a space has, its
 * module settings, what it extracts, its name and place, its defaults and pictures — whoever invokes
 * them. Each is drawn on every read of the record from the moment it is invoked: the space on
 * screen's live read, and the spaces list's row, which is read again once the write lands (see
 * `spaces.ts`). So nothing here shows a write; only a failure is this part's to say.
 */
import type { SpaceContext } from './context';

export type SpaceWritesDeps = Pick<SpaceContext, 'toasts'>;

export function createSpaceWrites(deps: SpaceWritesDeps) {
  const { toasts } = deps;

  /**
   * How a failed space write is told to the person: logged, and the same toast whatever it was.
   * A setting that reports success without persisting is worse than one that fails visibly,
   * because the setting is a community decision and the next member to open the page sees the old
   * one.
   */
  const reportSpaceSave = (what: string, error: unknown): void => {
    console.error(`SpaceStore: could not persist ${what}`, error);
    toasts.error('Could not save this change for the space.');
  };

  return { reportSpaceSave };
}

export type SpaceWrites = ReturnType<typeof createSpaceWrites>;
