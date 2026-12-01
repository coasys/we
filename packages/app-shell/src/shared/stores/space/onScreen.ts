/**
 * The space on screen: its record as last shown, and whether the record shown came from the space's
 * own live read. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * Held apart from the navigation part, which fills it, because most of the other parts need only to
 * read it — the roles, the modules, the task states.
 */
import type { Space } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';

export function createSpaceOnScreen(reactivity: ReactivityPort) {
  const [currentSpace, setCurrentSpace] = reactivity.signal<Space | null>(null);

  /**
   * Space records exactly as the space's own live read delivered them — not the row the spaces list
   * held when the space came on screen. The task states read the state order off a pushed record
   * (the read includes it) rather than reading the record again; a listed row may predate a reorder.
   */
  const pushedSpaces = new WeakSet<Space>();

  /** Show a record the live read delivered, or nothing. Navigation's, which follows the read. */
  function showPushed(space: Space | null): void {
    if (space) pushedSpaces.add(space);
    setCurrentSpace(space);
  }

  /**
   * Show the row the spaces list holds for a space just come on screen, or nothing where it holds
   * none — until the space's own read answers and replaces it. Navigation's, on a switch, so the
   * space's name, pictures and collection are there from the first frame.
   */
  function showSeeded(space: Space | null): void {
    setCurrentSpace(space);
  }

  /** Whether a record is one the live read delivered, rather than the row it was seeded with. */
  const pushedOnScreen = (space: Space): boolean => pushedSpaces.has(space);

  return { currentSpace, showPushed, showSeeded, pushedOnScreen };
}

export type SpaceOnScreen = ReturnType<typeof createSpaceOnScreen>;
