/**
 * The holarchy over the spaces the agent holds: which spaces are inside which, putting one inside
 * another, taking one out, and the picture of them all. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * "Inside" is the `Space` record a parent's dataset holds for the space inside it (see
 * `../../holarchy.ts`), so every member of the parent reads it. This part reads every held dataset's
 * `Space` records live, takes the ones that stand for another held space as links, and lays the
 * spaces out. It writes through the same sync the global listing uses, to the parent's own dataset.
 */
import { readAcross } from '@we/backend-shared';
import { Space } from '@we/entities';
import type { LivePage, LiveQuery } from '@we/query';

import {
  type HeldSpace,
  insideLinks,
  layoutHolarchy,
  putInside,
  spacesInside,
  spacesInsideOf,
  STAGE,
  takeOutOf,
  whyNotInside,
} from '../../holarchy';
import { isSpaceSelf } from '../../spaceSync';
import type { AppDataset } from '../DatasetStore';
import type { SpaceContext } from './context';
import type { SpaceRow } from './types';

/** How long the zoom into a space takes, which the holarchy's own transition is as long as. */
export const ENTER_MS = 650;

/**
 * How long the picture stays over the space after the address has changed to it, fading out: the
 * space's canvas is mounted under it, so the hand-over is a fade from the zoomed orb to the canvas,
 * not a cut. The template's own transition is as long as this.
 */
export const HANDOVER_MS = 400;

/** How long `arriving` is set before it clears: long enough for the picture to be drawn once in its zoomed-in state. */
export const ARRIVE_MS = 60;

/** How long a space just made is waited for before it is said not to be held, and how often it is looked for. */
const HELD_WAIT_MS = 5000;
const HELD_POLL_MS = 100;

/** One space on the picture. `id` is the person's own id for it — the `id` of its row in `shell.spaces`. */
export interface HolarchySpace {
  id: string;
  /** Where it sits on the {@link STAGE}, in px. */
  x: number;
  y: number;
  /** Its orb's radius on the stage. */
  r: number;
  /** The spaces it is inside, by row id. */
  insideOf: string[];
  /** The spaces inside it, by row id. */
  inside: string[];
}

/** An "inside" line: `child` is inside `parent`, drawn as three stripes. */
export interface HolarchyLine {
  parent: string;
  child: string;
  paths: [string, string, string];
}

/** What `shell.holarchy` says. */
export interface Holarchy {
  stage: { width: number; height: number };
  spaces: HolarchySpace[];
  lines: HolarchyLine[];
  /** The row id of the space on screen, which is lit when nothing else is pressed; '' where there is none. */
  current: string;
  /** The row id of the space the person is going into, while the zoom runs and the picture fades out over it; '' otherwise. */
  entering: string;
  /**
   * The row id of the space on screen, for the moment after `showHolarchy` — the picture is drawn
   * zoomed in on that space's orb, and settles as this clears; '' otherwise.
   */
  arriving: string;
}

export interface SpaceHolarchyDeps extends SpaceContext {
  /** The person's rows, which say which datasets are spaces. */
  spaceRows: () => SpaceRow[];
  /** Each held space's own record. */
  mySpaces: () => Space[];
  /** Goes to a space, by its row id. */
  navigateToSpace: (id: string) => Promise<void>;
}

export function createSpaceHolarchy(deps: SpaceHolarchyDeps) {
  const { reactivity, platform, toasts, sessionStore: session, datasetStore, spaceRows, mySpaces } = deps;
  const { memo, effect, onCleanup } = reactivity;

  const [entering, setEntering] = reactivity.signal('');
  const [arriving, setArriving] = reactivity.signal('');
  const [answers, setAnswers] = reactivity.signal<{
    rows: Readonly<Record<string, readonly Space[]>>;
    listed: Readonly<Record<string, boolean>>;
    failed: Readonly<Record<string, string>>;
  }>({ rows: {}, listed: {}, failed: {} });
  /** Whether anything has asked for the holarchy yet: until then no dataset's records are followed. */
  const [wanted, setWanted] = reactivity.signal(false);
  let asked = false;
  /**
   * Called by every member that reads the "inside" records. The first call starts the reads, a tick
   * later (a write cannot happen inside the memo or effect that asked), so a boot nothing draws the
   * holarchy in opens none of them.
   */
  const want = () => {
    if (asked) return;
    asked = true;
    platform.timers.setTimeout(() => setWanted(true), 0);
  };

  /** Each held space: the datasets that have a record of their own, and are not the system's. */
  const held = memo<{ ds: AppDataset; held: HeldSpace }[]>(() => {
    const rows = new Set(
      spaceRows()
        .filter((r) => r.kind !== 'joinable')
        .map((r) => r.id),
    );
    return datasetStore
      .datasets()
      .filter((ds) => rows.has(ds.id))
      .map((ds) => ({
        ds,
        held: { id: ds.id, sharedId: ds.sharedId, self: mySpaces().find((s) => isSpaceSelf(s, ds)) },
      }))
      .filter((entry) => entry.held.self);
  });

  /*
    Every held space's own `Space` records — its own and the ones inside it — followed live, so a space
    somebody puts inside one this agent holds appears as it lands.
  */
  const across = readAcross<Space>((part): LiveQuery<LivePage<Space>> => Space.query(part.dataset, part.options));
  onCleanup(across.subscribe((snapshot) => snapshot.data && setAnswers(snapshot.data)));
  onCleanup(() => across.dispose());
  effect(() => {
    if (!wanted() || session.bootState() === 'login' || !session.backendPorts()) {
      across.setParts([]);
      return;
    }
    across.setParts(
      held().map(({ ds }) => ({ key: ds.id, dataset: ds.handle, entity: 'Space', options: {}, live: true })),
    );
  });

  const links = memo(() =>
    insideLinks(
      held().map((entry) => entry.held),
      answers().rows,
    ),
  );

  const holarchyNow = memo<Holarchy>(() => {
    const ids = held().map((entry) => entry.held.id);
    const layout = layoutHolarchy(ids, links());
    return {
      stage: { width: STAGE.width, height: STAGE.height },
      spaces: layout.nodes.map((node) => ({
        ...node,
        insideOf: spacesInsideOf(links(), node.id),
        inside: spacesInside(links(), node.id),
      })),
      lines: layout.links,
      current: datasetStore.currentDataset()?.id ?? '',
      entering: entering(),
      arriving: arriving(),
    };
  });

  const handleOf = (id: string) => held().find((entry) => entry.held.id === id);

  /** The spaces directly inside the one with row id `id`. */
  const spacesInsideSpace = (id: string): string[] => (want(), spacesInside(links(), id));
  /** The spaces the one with row id `id` is directly inside. */
  const spacesInsideOfSpace = (id: string): string[] => (want(), spacesInsideOf(links(), id));
  /** The picture of the held spaces; reading it starts following their records. */
  const holarchy = (): Holarchy => (want(), holarchyNow());

  /**
   * Put a space inside another, both by row id: its record is written into the parent's dataset, so
   * every member of the parent sees it. Refused, and said so, for a loop or a space already inside.
   */
  async function putSpaceInside(childId: string, parentId: string): Promise<void> {
    // A space just made is held a moment later, when the list has read its record: wait for that.
    for (let waited = 0; !handleOf(childId) && waited < HELD_WAIT_MS; waited += HELD_POLL_MS)
      await new Promise<void>((resolve) => platform.timers.setTimeout(resolve, HELD_POLL_MS));
    const child = handleOf(childId);
    const parent = handleOf(parentId);
    const schemas = session.backendPorts()?.schemas;
    if (!child?.held.self || !parent || !schemas) {
      toasts.error('That space is not one you hold.');
      throw new Error('putSpaceInside: a space is not held');
    }
    // A loop is judged on every held space's records: have them followed and answered first.
    want();
    for (
      let waited = 0;
      waited < HELD_WAIT_MS &&
      !held().every(({ ds }) => answers().listed[ds.id] || answers().failed[ds.id] !== undefined);
      waited += HELD_POLL_MS
    )
      await new Promise<void>((resolve) => platform.timers.setTimeout(resolve, HELD_POLL_MS));
    /*
      A read that failed or did not answer in time is not an answer of "nothing inside": the loop it would have
      shown is missing from `links()`, and the check below would pass. Without every space's records, refuse.
    */
    const unread = held().filter(({ ds }) => !answers().listed[ds.id]);
    if (unread.length > 0) {
      const unreadMessage =
        'Could not check that this would not make a loop, because some spaces could not be read. Try again in a moment.';
      toasts.error(unreadMessage);
      throw new Error(`putSpaceInside: ${unread.length} held space(s) not read`);
    }
    const why = whyNotInside(links(), childId, parentId);
    if (why) {
      toasts.error(why);
      throw new Error(why);
    }
    try {
      /*
        The space's own record as it is now, not the held snapshot taken before the waits above: a space
        published meanwhile has its address in the record, and a copy written from the snapshot would not.
      */
      const own = child.held.self as Space;
      const record = await Space.findOne(child.ds.handle, { where: { id: own.id } }).catch(() => null);
      await putInside(record ?? own, parent.ds.handle, schemas);
    } catch (error) {
      console.error('SpaceStore: putSpaceInside error', error);
      toasts.error('Could not put the space inside the other.');
      throw error;
    }
  }

  /** Take a space out of another, both by row id: the parent's record of it goes; the space is untouched. */
  async function takeSpaceOut(childId: string, parentId: string): Promise<void> {
    // The space's own record is the one in its own dataset: taking it out of itself would delete it.
    if (childId === parentId) throw new Error('takeSpaceOut: a space is not inside itself');
    const child = handleOf(childId);
    const parent = handleOf(parentId);
    if (!child?.held.self || !parent) throw new Error('takeSpaceOut: a space is not held');
    try {
      await takeOutOf(child.held.self, parent.ds.handle);
    } catch (error) {
      console.error('SpaceStore: takeSpaceOut error', error);
      toasts.error('Could not take the space out.');
      throw error;
    }
  }

  /**
   * Go into a space from the holarchy: the zoom runs for {@link ENTER_MS} (`holarchy().entering` names
   * the space the picture grows), then the address changes to the space. The address cannot change
   * under a running zoom without the picture being replaced by the space, so the hand-over is a cut
   * at the end of the zoom, to a canvas the orb has already grown to the size of.
   */
  async function enterSpace(id: string): Promise<void> {
    if (!handleOf(id) || entering()) return;
    setEntering(id);
    try {
      await new Promise<void>((resolve) => platform.timers.setTimeout(resolve, ENTER_MS));
      await deps.navigateToSpace(id);
      // The picture stays, fading out, over the canvas the address change has mounted.
      await new Promise<void>((resolve) => platform.timers.setTimeout(resolve, HANDOVER_MS));
    } finally {
      setEntering('');
    }
  }

  /**
   * Draw the holarchy zoomed in on the space on screen, then let it settle: the way back from a space,
   * which is the zoom into one played in reverse. `holarchy().arriving` names the space for a moment
   * (long enough for one drawing), and clears, which the picture's transition answers.
   */
  function showHolarchy(): void {
    const here = datasetStore.currentDataset()?.id ?? '';
    if (!here || arriving()) return;
    setArriving(here);
    platform.timers.setTimeout(() => setArriving(''), ARRIVE_MS);
  }

  return {
    members: {
      holarchy,
      showHolarchy,
      spacesInside: spacesInsideSpace,
      spacesInsideOf: spacesInsideOfSpace,
      putSpaceInside,
      takeSpaceOut,
      enterSpace,
    },
  };
}
