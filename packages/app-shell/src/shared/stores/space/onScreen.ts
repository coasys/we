/**
 * The space on screen: its record as last shown. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * Held apart from the navigation part, which fills it, because most of the other parts need only to
 * read it — the roles, the modules, the workflow over the task states.
 */
import type { Space } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';

export function createSpaceOnScreen(reactivity: ReactivityPort) {
  const [currentSpace, setCurrentSpace] = reactivity.signal<Space | null>(null);

  /** Show a record the space's own live read delivered, or nothing. Navigation's, which follows the read. */
  function showRead(space: Space | null): void {
    setCurrentSpace(space);
  }

  /**
   * Show the row the spaces list holds for a space just come on screen, or nothing where it holds
   * none — until the space's own read answers and replaces it. Navigation's, on a switch, so the
   * space's name, pictures and collection are there from the first frame. Record fields only: the
   * order of the space's task states is never read off it (see `./vocabulary.ts`), since the list's
   * row may predate a reorder.
   */
  function showSeeded(space: Space | null): void {
    setCurrentSpace(space);
  }

  return { currentSpace, showRead, showSeeded };
}

export type SpaceOnScreen = ReturnType<typeof createSpaceOnScreen>;
