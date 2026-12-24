/**
 * What a host draws at a space's address when the space cannot be drawn yet — the rule, apart from
 * any host's stores, so a second host draws the same thing at the same moment.
 *
 * A space template is mounted under `/space/<id>`, and it reads the space it is drawn in: its
 * `$query`s go to that space's dataset. Two kinds of space cannot be read that way. One this person
 * does not hold has no dataset here to read, and one held but not made by WE (a dataset another app
 * made) has none of the records a space template is written against. For both the host draws its
 * own gate in place of the space's routes — joining, or setting the space up — and mounts no space
 * template at all, so nothing is asked of a dataset that is not there or not WE's.
 *
 * What is settled first decides, as it always has: a dataset on screen is drawn, as a WE space or
 * through the setting-up gate; failing that, an address no held dataset answers to is a space to
 * join, once the held datasets are known. Until one of those is settled nothing is drawn, rather
 * than a guess — on a reload the dataset list is still arriving, and asking outright flashed "Join
 * this Space" at somebody already inside.
 */
import { SPACE_ROUTE_PATH } from './viewRoutes';

/**
 * What stands at a space's address:
 *
 * - `join` — a space this person does not hold: the host's gate, offering to join it;
 * - `initialize` — a dataset held that is not a WE space: the host's gate, offering to set it up;
 * - `vouches` — a WE space this person joined whose members ask for vouches before they let a newcomer
 *   in, and this person was not let in yet: the host's gate, saying what is missing and offering to ask;
 * - `pending` — neither is settled yet: nothing is drawn;
 * - `null` — not a space's address, or a WE space on screen: the space's routes are drawn.
 */
export type SpaceGate = 'join' | 'initialize' | 'vouches' | 'pending' | null;

/** What the host knows, at the moment it asks. */
export interface SpaceGateInput {
  /** The address, as path segments (`['space', '<id>', …]`). */
  segments: readonly string[];
  /** Whether the datasets this person holds have been read yet. */
  heldKnown: boolean;
  /** Whether a held dataset answers to the address's space id. Read only once `heldKnown`. */
  held: boolean;
  /** The dataset on screen, and whether it is a WE space. Absent while none is. */
  onScreen?: {
    weSpace: boolean;
    /** The space asks for vouches and this person was not let in yet. Absent for a space that asks none. */
    admissionNeeded?: boolean;
  };
}

/** The first segment of a space's address — `space` in `/space/:spaceId`. */
const SPACE_SEGMENT = SPACE_ROUTE_PATH.split('/').filter(Boolean)[0];

/** What stands at the address — see {@link SpaceGate}. */
export function spaceGateFor(input: SpaceGateInput): SpaceGate {
  if (input.segments[0] !== SPACE_SEGMENT || !input.segments[1]) return null;
  if (input.onScreen) {
    if (!input.onScreen.weSpace) return 'initialize';
    return input.onScreen.admissionNeeded ? 'vouches' : null;
  }
  if (input.heldKnown && !input.held) return 'join';
  return 'pending';
}
