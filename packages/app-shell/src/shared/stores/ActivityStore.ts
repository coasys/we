/**
 * ActivityStore — what happened to somebody across every space they are in, for the app around them: the
 * answers, mentions, event answers and reactions `activityMatches.ts` finds in each, as one list.
 *
 * ## Only where the app asks for it
 *
 * An app says `meta.offersActivity`; one that says nothing has no Activity, and then nothing here runs. No
 * space is read and none is watched, and switching to such an app stops what was running. Looking into
 * spaces nobody has open is a cost on every one of them, so it is asked for rather than declined.
 *
 * ## What it costs where it is offered
 *
 * No space is ever polled. Each one is watched by three small live reads — the ids of its newest
 * records, reactions and involvements — and looked through once when the watch opens. A change in any is
 * waited out until the space has been quiet for {@link LULL_MS}, or has been busy for
 * {@link LONGEST_WAIT_MS}, and then that space alone is looked through again: three or four bounded reads
 * naming the fields they use. Spaces are opened and looked through one at a time, so an arrival with
 * many of them does not ask the backend everything at once, and none is opened before the first screen.
 *
 * A space that cannot be read is left out, with a warning, and looked through again when it changes.
 *
 * ## What has been read
 *
 * One read marker per space, in the person's own dataset, under `activityMarkerNode`. Opening Activity
 * moves them all, so the count goes; which rows were new stays marked until it is opened again.
 */
import { CollectionBlock, Involvement, ReadMarker, Signal } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { activityMarkerNode, type ActivityMatch, activityMatches } from '../activityMatches';
import { followLive } from '../followLive';
import { isoOf } from '../interpretation/callExport';
import { oneAtATime } from '../oneAtATime';
import type { PlatformTimers } from '../platform/port';

/** How long a space is quiet before it is looked through again. */
export const LULL_MS = 1500;
/** The longest a space that never goes quiet waits. */
export const LONGEST_WAIT_MS = 10_000;

/** How many of a space's newest records are looked at, and watched for a change. */
const RECENT_READ = 100;
/** How many of the person's own newest records an answer can be to. */
const MINE_READ = 100;
const RSVPS_READ = 50;
/** The most the list holds. */
const SHOWN = 100;

/** A space Activity looks into. */
export interface ActivitySpace {
  /** Its dataset's id. */
  id: string;
  name: string;
  avatar?: string;
  /** Its own collection, which the marker is kept under. */
  root: string;
  handle: unknown;
}

/** One row of Activity, ready to draw. */
export interface ActivityItem extends ActivityMatch {
  spaceId: string;
  spaceName: string;
  spaceAvatar: string;
  /** Whether it had not been seen when Activity was last opened. */
  isNew: boolean;
  /** Whether it happened today, by the person's own clock: what a list groups under Today. */
  today: boolean;
}

export interface ActivityStore {
  /** Whether the app in use has Activity at all. */
  available: Accessor<boolean>;
  /** Whether every space has been looked through once. */
  loaded: Accessor<boolean>;
  /** What happened, across every space, newest first. */
  items: Accessor<ActivityItem[]>;
  /** How many have come since Activity was last opened. */
  unread: Accessor<number>;
  /** Say it has all been seen, as of now. What was new stays marked as new until it is said again. */
  markSeen: () => Promise<void>;
  /** Go to what a row is about, in its space. */
  openItem: (id: string) => Promise<void>;
}

/** Whether an app has Activity: only one that says so. */
export function activityOffered(app: { offersActivity?: boolean } | undefined): boolean {
  return app?.offersActivity === true;
}

export interface ActivityStoreDeps {
  reactivity: ReactivityPort;
  /** Whether the app in use offers one, read live: the person can change app without reloading. */
  offered: () => boolean;
  /** Resolves when work the first screen does not need may start. */
  whenOpen: () => Promise<void>;
  timers: Pick<PlatformTimers, 'setTimeout' | 'clearTimeout'>;
  /** The spaces the person is in, once read; none while signed out. */
  spaces: () => ActivitySpace[];
  /** The person's own dataset, where the markers are. */
  ownDataset: () => unknown;
  ownDids: () => readonly string[];
  mutedDids: () => readonly string[];
  markRead: (node: string, spaceId: string) => Promise<unknown>;
  /** Go to a record in a space. */
  openRecord: (spaceId: string, recordId: string, kind?: string) => Promise<void>;
}

/** A space being watched. */
interface Watched {
  root: string;
  stop: () => void;
}

const RECENT_FIRST = { createdAt: 'DESC' } as const;

/** Look through one space: what is in it for whoever goes by `ownDids`. */
async function lookThrough(handle: unknown, ownDids: readonly string[]): Promise<ActivityMatch[]> {
  if (!ownDids.length) return [];
  const [recent, mine] = await Promise.all([
    CollectionBlock.findAll(handle, {
      properties: ['author', 'createdAt', 'kind', 'textContent', 'mentions', 'respondsTo', 'inThread'],
      order: RECENT_FIRST,
      limit: RECENT_READ,
    }),
    CollectionBlock.findAll(handle, {
      // By author alone, which a backend answers from the newest few; a kind beside it reads them all.
      where: { author: [...ownDids] },
      properties: ['author', 'kind', 'title', 'textContent'],
      // The reactions on each, which is all a reaction is found by: there is nothing to read them by alone.
      include: { signals: true },
      order: RECENT_FIRST,
      limit: MINE_READ,
    }),
  ]);
  const hosting = mine.some((row) => row.kind === 'event');
  const rsvps = hosting
    ? await Involvement.findAll(handle, {
        where: { kind: ['going', 'maybe'] },
        properties: ['agent', 'kind', 'node', 'createdAt'],
        order: RECENT_FIRST,
        limit: RSVPS_READ,
      })
    : [];
  const rows = (list: readonly unknown[]) => list as readonly Record<string, unknown>[];
  const matches = activityMatches({ recent: rows(recent), mine: rows(mine), rsvps: rows(rsvps) }, ownDids);
  // What a conversation is about may be older than any row read, or somebody else's: its kind is asked for.
  const unknown = [...new Set(matches.filter((match) => !match.opensKind).map((match) => match.opens))];
  if (!unknown.length) return matches;
  const kinds = new Map(
    (await CollectionBlock.findAll(handle, { where: { id: unknown }, properties: ['kind'] })).map((row) => [
      row.id,
      row.kind,
    ]),
  );
  return matches.map((match) => ({ ...match, opensKind: match.opensKind ?? kinds.get(match.opens) ?? undefined }));
}

export function createActivityStore(deps: ActivityStoreDeps): ActivityStore {
  const { reactivity, timers } = deps;
  const { signal, memo, effect, untrack, onCleanup } = reactivity;

  const [open, setOpen] = signal(false);
  void deps.whenOpen().then(() => setOpen(true));

  const available = memo(() => deps.offered());
  /** The spaces to look into: none unless the app in use has Activity. */
  const wanted = memo<ActivitySpace[]>(() => (available() && open() ? deps.spaces().filter((s) => s.root) : []));
  /*
    Who the person is, as text: the list is built afresh whenever the session is read, and only a
    different person is a reason to look through every space again.
  */
  const whose = memo(() => [...deps.ownDids()].join('\n'));
  const dids = () => whose().split('\n').filter(Boolean);

  /** What was found in each space, by its id. A space is here once it has been looked through. */
  const [found, setFound] = signal<Record<string, ActivityMatch[]>>({});
  const keep = (id: string, matches: ActivityMatch[]) => setFound({ ...untrack(found), [id]: matches });

  const watched = new Map<string, Watched>();
  // One space at a time, whether it is being opened or looked through again.
  const inTurn = oneAtATime();

  function watch(space: ActivitySpace): Watched {
    let current = true;
    let quiet: unknown;
    let longest: unknown;
    let release: (() => void) | undefined;

    const look = async () => {
      if (!current) return;
      try {
        const matches = await lookThrough(space.handle, untrack(dids));
        if (current) keep(space.id, matches);
      } catch (error) {
        if (!current) return;
        console.warn(`ActivityStore: could not look through "${space.name}"`, error);
        // Looked at, and nothing known of it: the list is not held up by one space.
        if (!untrack(found)[space.id]) keep(space.id, []);
      }
    };
    const lookAgain = () => {
      timers.clearTimeout(quiet);
      timers.clearTimeout(longest);
      quiet = longest = undefined;
      void inTurn('spaces', look);
    };
    const changed = () => {
      timers.clearTimeout(quiet);
      quiet = timers.setTimeout(lookAgain, LULL_MS);
      longest ??= timers.setTimeout(lookAgain, LONGEST_WAIT_MS);
    };

    void inTurn('spaces', async () => {
      if (!current) return;
      release = reactivity.root(() => {
        const follow = (what: string, query: Parameters<typeof followLive>[1]) =>
          followLive(reactivity, query, {
            store: 'ActivityStore',
            what: `${what} of "${space.name}"`,
            // The page it opens on is what is looked through now; only a later one is news.
            apply: (_rows, initial) => void (initial || changed()),
          });
        follow(
          'the newest records',
          CollectionBlock.query(space.handle, { properties: ['createdAt'], order: RECENT_FIRST, limit: RECENT_READ }),
        );
        // A reaction is a record of its own, and changes none of those it is on.
        follow(
          'the newest reactions',
          Signal.query(space.handle, { properties: ['createdAt'], order: RECENT_FIRST, limit: RSVPS_READ }),
        );
        follow(
          'the newest involvements',
          Involvement.query(space.handle, {
            properties: ['kind', 'createdAt'],
            order: RECENT_FIRST,
            limit: RSVPS_READ,
          }),
        );
      });
      await look();
    });

    return {
      root: space.root,
      stop: () => {
        current = false;
        timers.clearTimeout(quiet);
        timers.clearTimeout(longest);
        release?.();
      },
    };
  }

  function stopAll(): void {
    for (const { stop } of watched.values()) stop();
    watched.clear();
    setFound({});
  }

  // Watch the spaces wanted and no others, leaving alone those already watched.
  effect(() => {
    const spaces = wanted();
    untrack(() => {
      const keepIds = new Set(spaces.map((s) => s.id));
      for (const [id, { stop }] of [...watched]) {
        if (keepIds.has(id)) continue;
        stop();
        watched.delete(id);
        const { [id]: _gone, ...rest } = found();
        setFound(rest);
      }
      for (const space of spaces) if (!watched.has(space.id)) watched.set(space.id, watch(space));
    });
  });
  // Somebody else signed in: nothing found for the last person is theirs.
  let last = untrack(whose);
  effect(() => {
    const now = whose();
    if (now === last) return;
    last = now;
    untrack(() => {
      stopAll();
      for (const space of wanted()) watched.set(space.id, watch(space));
    });
  });
  onCleanup(stopAll);

  // ── How far the person has looked ──────────────────────────────────────────────────────────

  const [markers, setMarkers] = signal<Record<string, string>>({});
  /*
    Compared as text, so a space's record being read again does not open the question again. A list of
    nodes rather than every marker there is: a person has one for every channel they have opened.
  */
  const markerNodes = memo(() =>
    wanted()
      .map((s) => activityMarkerNode(s.root))
      .sort()
      .join('\n'),
  );
  effect(() => {
    const own = deps.ownDataset();
    const nodes = markerNodes().split('\n').filter(Boolean);
    if (!own || !nodes.length) {
      setMarkers({});
      return;
    }
    const asked = { where: { nodeId: nodes } };
    followLive(reactivity, ReadMarker.query(own, asked), {
      store: 'ActivityStore',
      what: 'how far each space’s notices have been read',
      apply: (rows: ReadMarker[]) =>
        setMarkers(Object.fromEntries(rows.map((row) => [row.nodeId, isoOf(row.lastReadAt)]))),
      stored: { read: () => ReadMarker.findAll(own, asked) },
    });
  });

  /** The markers as they stood when Activity was last opened, which the rows' `isNew` is judged by. */
  const [before, setBefore] = signal<Record<string, string> | null>(null);

  // ── What the app draws ─────────────────────────────────────────────────────────────────────

  const all = memo(() => {
    const muted = new Set(deps.mutedDids());
    return wanted().flatMap((space) =>
      (found()[space.id] ?? [])
        .filter((match) => !muted.has(match.author))
        .map((match) => ({ space, node: activityMarkerNode(space.root), match })),
    );
  });

  /*
    Today's date, by the person's clock, moved on at midnight while Activity is offered: which rows
    happened today is a question the list asks again then, not only when something new arrives.
  */
  const dayOf = (iso: string) => new Date(iso).toDateString();
  const [today, setToday] = signal(new Date().toDateString());
  effect(() => {
    if (!available()) return;
    let timer: unknown;
    const arm = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = timers.setTimeout(
        () => {
          setToday(new Date().toDateString());
          arm();
        },
        midnight.getTime() - now.getTime() + 1000,
      );
    };
    arm();
    onCleanup(() => timers.clearTimeout(timer));
  });

  const items = memo<ActivityItem[]>(() => {
    const seen = before() ?? markers();
    const day = today();
    return all()
      .map(({ space, node, match }) => ({
        ...match,
        spaceId: space.id,
        spaceName: space.name,
        spaceAvatar: space.avatar ?? '',
        isNew: match.at > (seen[node] ?? ''),
        today: dayOf(match.at) === day,
      }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, SHOWN);
  });

  const unseen = memo(() => all().filter(({ node, match }) => match.at > (markers()[node] ?? '')));

  async function markSeen(): Promise<void> {
    const bySpace = new Map(untrack(unseen).map(({ space, node }) => [space.id, node]));
    setBefore(untrack(markers));
    await Promise.all(
      [...bySpace].map(([spaceId, node]) =>
        // A lost marker shows a count that is out of date, which is not worth interrupting anybody for.
        deps
          .markRead(node, spaceId)
          .catch((error: unknown) => console.error('ActivityStore: could not say a space has been read', error)),
      ),
    );
  }

  async function openItem(id: string): Promise<void> {
    const item = untrack(items).find((row) => row.id === id);
    if (item) await deps.openRecord(item.spaceId, item.opens, item.opensKind);
  }

  return {
    available,
    loaded: memo(() => open() && wanted().every((space) => space.id in found())),
    items,
    unread: memo(() => unseen().length),
    markSeen,
    openItem,
  };
}
