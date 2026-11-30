/**
 * How a change to a space's own record is shown where nothing follows it live: on the spaces list's
 * row, and on the space on screen. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * The record's settings are written by operations — the modules and sections a space has, its
 * module settings, what it extracts, its name and place, its defaults and pictures — whoever invokes
 * them. An operation's write is drawn on the space on screen from the moment it is invoked, by the
 * live read of its record; the spaces list's other rows are a cache nothing follows, so the host's
 * work after each of those operations shows what it wrote there (`publishSpaceFields`).
 */
import type { Space } from '@we/entities';

import type { AppDataset } from '../DatasetStore';
import type { SpaceContext } from './context';
import type { SpaceOnScreen } from './onScreen';
import type { SpaceList } from './spaces';

export interface SpaceWritesDeps extends Pick<SpaceContext, 'toasts' | 'isCurrent'> {
  spaces: { members: Pick<SpaceList['members'], 'updateSpaceInCache'> };
  /** The space on screen: what it shows, and showing fields on it. */
  onScreen: Pick<SpaceOnScreen, 'currentSpace' | 'showOnScreen'>;
}

export function createSpaceWrites(deps: SpaceWritesDeps) {
  const { toasts, isCurrent, spaces, onScreen } = deps;
  const { updateSpaceInCache } = spaces.members;

  /**
   * Show fields on the cached row and, when the dataset is on screen, on `currentSpace` — onto the
   * record only when it is that dataset's own, since a switch moves the dataset ahead of the record.
   *
   * Each as a *new* instance: both are plain signals that skip a write of what they hold, so handing
   * back the object just written through notifies nothing and every reader keeps the previous value.
   */
  function publishSpaceFields(ds: AppDataset, fields: Partial<Space>): void {
    updateSpaceInCache(ds, fields);
    if (isCurrent(ds)) onScreen.showOnScreen(ds, fields);
  }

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

  return { publishSpaceFields, reportSpaceSave };
}

export type SpaceWrites = ReturnType<typeof createSpaceWrites>;
