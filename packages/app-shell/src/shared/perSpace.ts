/**
 * A store's copy of something the space on screen holds — its task states, its kinds of
 * involvement, its roles, its policy — read for that space, and for no other.
 *
 * Every such copy had the same four parts, written out again each time: hold nothing where there is
 * nothing to read (no space open, a dataset that is not one of WE's spaces, no backend yet), and say
 * so; read the space's records; drop an answer that lands after the space it was read for was left,
 * which would otherwise paint one space's rows over the next; and on a read that failed, either empty
 * the copy and answer it, or leave it as it was, which is the difference between a list where empty
 * is an answer (no task states) and one where it is not (an empty policy is the open policy, which
 * would judge every write). They live here, once.
 *
 * Following the space live is the store's own — each follows differently (two halves for the roles,
 * an install first for the task states) — so {@link PerSpace.each} only says when to start: it runs
 * the store's `enter` for each space on screen, inside the effect that owns the follow, so the
 * follow's {@link followLive} is superseded when the space changes, and reads again where there is
 * no space to follow.
 */
import type { ReactivityPort } from '@we/reactivity';

/** The space a copy is read from: its dataset's id, and the handle the records are read through. */
export interface SpaceToRead<H> {
  id: string;
  handle: H;
}

export interface PerSpaceOptions<H, V> {
  /** Who keeps the copy, for the warning: `SpaceStore`. */
  store: string;
  /** What the copy is of, for the warning: `task states`. */
  what: string;
  /**
   * The space there is to read, or `undefined` where there is nothing to read. Read where the copy
   * is read: inside {@link PerSpace.each}'s effect it is what the effect follows.
   */
  space: () => SpaceToRead<H> | undefined;
  /** The space's records, as the copy holds them. */
  read: (handle: H) => Promise<V>;
  /** Take a read's answer — only while the space it was read for is still the one to read. */
  apply: (value: V) => void;
  /** Hold nothing: there is no space to read, or (with `emptyOnFailure`) the read failed. */
  empty: () => void;
  /** Told whether the copy is in: false while a read that is not quiet is under way, true once it is answered. */
  loaded?: (loaded: boolean) => void;
  /**
   * What a read that failed leaves: true empties the copy and answers it, for a list where empty is
   * an answer; false leaves it as it was and unanswered, for one where empty would mean something.
   */
  emptyOnFailure: boolean;
  /** Whether a read leaves the copy loaded while it reads, unless told otherwise. False by default. */
  quiet?: boolean;
}

export interface PerSpace<H> {
  /**
   * Read the copy again for the space to read now. `quiet` leaves it loaded meanwhile — for a re-read
   * after a change, when the list is already on screen and dropping back to "not loaded" would flash
   * every surface gated on it.
   */
  reload: (options?: { quiet?: boolean }) => Promise<void>;
  /**
   * For each space on screen, run `enter` with it — inside an effect, tracked, so whatever `enter`
   * follows is superseded when the space changes — and where there is no space, empty the copy and
   * answer it. Without an `enter`, a space on screen is read.
   */
  each: (enter?: (space: SpaceToRead<H>) => void) => void;
}

export function perSpace<H, V>(
  reactivity: Pick<ReactivityPort, 'effect' | 'untrack' | 'batch'>,
  options: PerSpaceOptions<H, V>,
): PerSpace<H> {
  const { store, what, space, read, apply, empty, loaded, emptyOnFailure } = options;
  const { batch, untrack, effect } = reactivity;

  async function reload({ quiet = options.quiet ?? false }: { quiet?: boolean } = {}): Promise<void> {
    const here = space();
    if (!here) {
      batch(() => {
        empty();
        loaded?.(true);
      });
      return;
    }
    // Still the space to read: the copy is the space on screen's, and an answer for one left is not.
    const still = () => space()?.id === here.id;
    if (!quiet) loaded?.(false);
    try {
      const value = await read(here.handle);
      if (!still()) return;
      batch(() => {
        apply(value);
        loaded?.(true);
      });
    } catch (error) {
      console.warn(`${store}: could not read ${what}`, error);
      if (!emptyOnFailure || !still()) return;
      batch(() => {
        empty();
        loaded?.(true);
      });
    }
  }

  function each(enter?: (space: SpaceToRead<H>) => void): void {
    effect(() => {
      const here = space();
      if (here && enter) enter(here);
      else untrack(() => void reload());
    });
  }

  return { reload, each };
}
