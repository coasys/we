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
 *
 * ## What is waiting on the person
 *
 * Beside what happened, `needs`: moves in a space's workflows the person's agreement counts toward and
 * that they have not answered, and parts somebody else gave them (`activityNeeds.ts`). Where the
 * backend has workflows, each workflow of each space is watched as well — a space has a handful — and a
 * change in one is waited out like any other. A part accepted keeps a read marker of its own, on the
 * involvement, so it stops waiting; "Later" puts a row aside until the app is opened again.
 *
 * ## What the person wants to hear about
 *
 * Their choices, kept where every other personal setting is: in their own dataset, under the
 * `notifications` group — everywhere in `AgentSettings.moduleSettings`, and for one space in that
 * space's `SpacePreference.moduleSettings`. A kind switched off is left out; a space turned down to
 * nothing, or muted for a while, keeps its rows without a dot or a count.
 */
import type { AgentQuery, WorkflowDefinition, WorkflowPort, WorkflowView } from '@we/backend-shared';
import {
  CollectionBlock,
  getEntityForDataset,
  Involvement,
  InvolvementType,
  ReadMarker,
  Signal,
  SpacePreference,
} from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { activityMarkerNode, type ActivityMatch, activityMatches } from '../activityMatches';
import {
  assignedNeeds,
  type NeedMatch,
  type NeedReply,
  stepNeed,
  type StepRuns,
  waitingSteps,
  whoCounts,
} from '../activityNeeds';
import { followLive } from '../followLive';
import { isoOf } from '../interpretation/callExport';
import { oneAtATime } from '../oneAtATime';
import type { PlatformTimers } from '../platform/port';
import { relationId } from '../spaceSync';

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
/** How many involvements naming the person are looked at in a space. */
const PARTS_READ = 50;

/** The group the person's choices about what they hear are kept under. */
export const NOTIFICATIONS = 'notifications';

/** The kinds of thing a person can choose to hear about, each a switch on their Notifications page. */
export const NOTIFICATION_KINDS = ['messages', 'waiting', 'given', 'mention', 'reply', 'events', 'reaction'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Which kinds pop up on this computer unless the person says otherwise: what waits on them, not what is nice to know. */
const ON_COMPUTER_BY_DEFAULT: ReadonlySet<NotificationKind> = new Set(['messages', 'waiting', 'given', 'mention']);

/** How much of a space the person hears: everything, what is for them, or nothing. */
export type SpaceLevel = 'everything' | 'mine' | 'nothing';

/** The person's choices about what they hear, resolved: every kind has an answer. */
export interface NotificationPreferences {
  /** Each kind shows in Activity and its counts. */
  inWe: Record<NotificationKind, boolean>;
  /** Each kind pops up on this computer. */
  onComputer: Record<NotificationKind, boolean>;
  /** Nothing pops up at night. */
  quietHours: boolean;
  /** Keep running in the tray when the window closes, so messages still arrive. */
  whenClosed: boolean;
  /** Who may start a conversation without it waiting as a request: `anyone`, or `spaces` (only people they share one with). */
  whoCanMessage: string;
}

/** One space's level for the person, and whether it is muted for a while now. */
export interface SpaceNotifications {
  level: SpaceLevel;
  /** When a mute for a while ends, as ISO-8601 UTC; '' when it is not muted. */
  mutedUntil: string;
  /** Muted now, by a mute for a while that has not ended. */
  muted: boolean;
}

/** How long a space is muted for: an hour, until the morning, a week; '' to end a mute. */
export type MuteFor = '1h' | 'tomorrow' | 'week' | '';

/** Which of a person's switches a row answers to. */
const KIND_OF: Record<string, NotificationKind> = {
  reply: 'reply',
  mention: 'mention',
  going: 'events',
  maybe: 'events',
  reaction: 'reaction',
  step: 'waiting',
  assigned: 'given',
};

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

/** One thing waiting on the person, ready to draw: as `ActivityItem`, with what it waits for. */
export interface ActivityNeed extends NeedMatch {
  spaceId: string;
  spaceName: string;
  spaceAvatar: string;
  isNew: boolean;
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
  /**
   * Say it has all been seen, as of now. What was new stays marked as new until it is said again.
   * Given a space's dataset id, only that space's: its "Mark all as read". That one is read for
   * good, so the Activity page stops marking its rows as new too.
   */
  markSeen: (spaceId?: string) => Promise<void>;
  /** The spaces, by dataset id, with something in them not yet seen: where "Mark all as read" has work. */
  unseenSpaces: Accessor<string[]>;
  /** Go to what a row is about, in its space: a row of `items` or of `needs`. */
  openItem: (id: string) => Promise<void>;
  /** What is waiting on the person, across every space, newest first. */
  needs: Accessor<ActivityNeed[]>;
  /** Take on a part somebody gave you: it stops waiting. */
  accept: (id: string) => Promise<void>;
  /** Come off a part somebody gave you. */
  decline: (id: string) => Promise<void>;
  /** Put a row of `needs` aside until the app is opened again. */
  later: (id: string) => void;
  /** Agree to the move a step waits on, with a word if there is one. */
  agree: (id: string, note?: string) => Promise<void>;
  /** Vote against the move a step waits on. */
  against: (id: string) => Promise<void>;
  /** Answer the record a row of `needs` is about, in its space, as a reply under it. */
  reply: (id: string, text: string) => Promise<void>;
  /** What the person wants to hear about. */
  preferences: Accessor<NotificationPreferences>;
  /** Change one of those: `inWe.<kind>`, `onComputer.<kind>`, `quietHours`, `whenClosed`, `whoCanMessage`. */
  setPreference: (key: string, value: boolean | string) => Promise<void>;
  /** Each space's level and mute, by its dataset id, for every space the person is in. */
  spaceLevels: Accessor<Record<string, SpaceNotifications>>;
  /** How much of one space the person hears. */
  setSpaceLevel: (spaceId: string, level: SpaceLevel) => Promise<void>;
  /** Mute one space for a while, or end its mute. */
  muteSpace: (spaceId: string, length: MuteFor) => Promise<void>;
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
  /** Wall-clock milliseconds, from the platform: what "today" and a mute's end are measured against. */
  now: () => number;
  /** The spaces the person is in, once read; none while signed out. */
  spaces: () => ActivitySpace[];
  /** The person's own dataset, where the markers are. */
  ownDataset: () => unknown;
  ownDids: () => readonly string[];
  mutedDids: () => readonly string[];
  markRead: (node: string, spaceId: string) => Promise<unknown>;
  /** Go to a record in a space: a `CollectionBlock` unless `entity` says what else. */
  openRecord: (spaceId: string, recordId: string, kind?: string, entity?: string) => Promise<void>;
  /** The backend's workflows, where it has them: what a step waiting on the person is read from. */
  workflows?: () => WorkflowPort | undefined;
  /** Run a core operation in a space's dataset, as the person: a reply, coming off a part. */
  run?: (operation: string, args: Record<string, unknown>, handle: unknown) => Promise<unknown>;
  /** The person's settings everywhere (`AgentSettings.moduleSettings`), as stored. */
  agentSettings?: () => unknown;
  /** Write one of the person's settings everywhere; no value withdraws it. */
  setAgentSetting?: (group: string, key: string, value?: boolean | string) => Promise<unknown>;
  /** Write one of the person's settings for one space; no value withdraws it. */
  setSpaceSetting?: (spaceId: string, group: string, key: string, value?: boolean | string) => Promise<unknown>;
}

/** A space being watched. */
interface Watched {
  root: string;
  stop: () => void;
}

/** What was found in a space: what happened, and what is waiting on the person. */
interface Found {
  matches: ActivityMatch[];
  needs: NeedMatch[];
}

/** A workflow of a space as watched: its definition, and what its watch last said. */
interface WatchedFlow {
  definition: WorkflowDefinition;
  view?: WorkflowView;
}

/** A class a read reaches, by name. */
type Finder = { findAll: (handle: unknown, query: unknown) => Promise<Record<string, unknown>[]> };
const finderOf = (entity: string, handle: unknown): Finder | undefined =>
  getEntityForDataset(entity, handle) as Finder | undefined;

/** Text, or ''. */
const said = (value: unknown): string => (typeof value === 'string' ? value : '');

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

/** The parts somebody else gave the person in one space. */
async function lookForParts(handle: unknown, ownDids: readonly string[]): Promise<NeedMatch[]> {
  if (!ownDids.length) return [];
  const parts = await Involvement.findAll(handle, {
    where: { agent: [...ownDids] },
    properties: ['agent', 'kind', 'note', 'author', 'createdAt'],
    // What each is on, whichever kind of record: a part's relation is untyped, so the read says which.
    include: { node: true },
    order: RECENT_FIRST,
    limit: PARTS_READ,
  });
  const rows = parts as unknown as Record<string, unknown>[];
  if (!rows.some((row) => !ownDids.includes(said(row.author)))) return [];
  const kinds = await InvolvementType.findAll(handle, { properties: ['slug', 'name', 'reflexive'] });
  return assignedNeeds(rows, kinds as unknown as Record<string, unknown>[], ownDids);
}

/**
 * The moves waiting on the person in one space's workflows: who counts toward each is asked of the
 * space once per kind of question, and the records they are about are read with their replies.
 */
async function lookForSteps(
  handle: unknown,
  flows: readonly WatchedFlow[],
  ownDids: readonly string[],
): Promise<NeedMatch[]> {
  const runs: StepRuns[] = flows.flatMap(({ definition, view }) => (view ? [{ definition, items: view.items }] : []));
  // Who counts, asked once per question: whether the person holds it at all, and on which records.
  const questions = new Map<string, AgentQuery>();
  for (const { definition, items } of runs)
    for (const item of items)
      for (const move of item.waiting) {
        const who = whoCounts(definition, move.to);
        if (who) questions.set(JSON.stringify(who), who);
      }
  const held = new Map<string, { any: boolean; records: Set<string> }>();
  await Promise.all(
    [...questions].map(async ([key, query]) => {
      const Model = finderOf(query.entity, handle);
      if (!Model) return held.set(key, { any: false, records: new Set() });
      const rows = await Model.findAll(handle, { where: { ...query.where, [query.agentField]: [...ownDids] } });
      let kept = rows;
      if (query.revokedBy && rows.length) {
        const Revoked = finderOf(query.revokedBy.entity, handle);
        const revoked = Revoked
          ? await Revoked.findAll(handle, { where: { [query.revokedBy.field]: rows.map((row) => String(row.id)) } })
          : [];
        const gone = new Set(revoked.map((row) => relationId(row[query.revokedBy!.field])));
        kept = rows.filter((row) => !gone.has(String(row.id)));
      }
      const field = query.recordField;
      held.set(key, {
        any: kept.length > 0,
        records: new Set(field ? kept.map((row) => relationId(row[field])) : []),
      });
    }),
  );
  const waiting = waitingSteps(runs, ownDids, (who, record) => {
    if (!who) return true;
    const answer = held.get(JSON.stringify(who));
    return Boolean(answer && (who.recordField ? answer.records.has(record) : answer.any));
  });
  if (!waiting.length) return [];
  // The records they are about, each read by the entity its workflow moves, with what was said under it.
  const byEntity = new Map<string, Set<string>>();
  for (const { workflow, item } of waiting) {
    const entities = workflow.entities.length ? workflow.entities : ['CollectionBlock'];
    for (const entity of entities) {
      const ids = byEntity.get(entity) ?? new Set<string>();
      ids.add(item.opened?.record ?? item.record);
      byEntity.set(entity, ids);
    }
  }
  const records = new Map<string, Record<string, unknown>>();
  await Promise.all(
    [...byEntity].map(async ([entity, ids]) => {
      const Model = finderOf(entity, handle);
      if (!Model) return;
      try {
        const rows = await Model.findAll(handle, { where: { id: [...ids] }, include: { responses: true } });
        for (const row of rows)
          if (!records.has(String(row.id))) records.set(String(row.id), { __subjectClass: entity, ...row });
      } catch (error) {
        console.warn(`ActivityStore: could not read the ${entity} records a step is about`, error);
      }
    }),
  );
  return waiting.map((step) => {
    const record = records.get(step.item.opened?.record ?? step.item.record);
    const replies: NeedReply[] = (Array.isArray(record?.responses) ? (record.responses as unknown[]) : [])
      .filter((reply): reply is Record<string, unknown> => Boolean(reply) && typeof reply === 'object')
      .map((reply) => ({
        id: String(reply.id),
        author: said(reply.author),
        at: isoOf(reply.createdAt),
        text: said(reply.textContent),
      }))
      .filter((reply) => reply.text)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return stepNeed(step, record, replies);
  });
}

/** Look through one space: what happened in it for the person, and what in it is waiting on them. */
async function lookThroughAll(
  handle: unknown,
  ownDids: readonly string[],
  flows: readonly WatchedFlow[],
): Promise<Found> {
  const [matches, parts, steps] = await Promise.all([
    lookThrough(handle, ownDids),
    // What waits is beside what happened: one that cannot be read leaves the other standing.
    lookForParts(handle, ownDids).catch((error: unknown) => {
      console.warn('ActivityStore: could not read the parts somebody gave this person', error);
      return [];
    }),
    lookForSteps(handle, flows, ownDids).catch((error: unknown) => {
      console.warn('ActivityStore: could not read the steps waiting on this person', error);
      return [];
    }),
  ]);
  return { matches, needs: [...steps, ...parts] };
}

/** Where a mute for a while ends, from now. */
function muteEnds(length: Exclude<MuteFor, ''>, now: Date): Date {
  if (length === '1h') return new Date(now.getTime() + 3_600_000);
  if (length === 'week') return new Date(now.getTime() + 7 * 86_400_000);
  // Until tomorrow: the morning after, by the person's own clock.
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8);
}

export function createActivityStore(deps: ActivityStoreDeps): ActivityStore {
  const { reactivity, timers, now: clock } = deps;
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
  const [found, setFound] = signal<Record<string, Found>>({});
  const keep = (id: string, what: Found) => setFound({ ...untrack(found), [id]: what });

  const watched = new Map<string, Watched>();
  // One space at a time, whether it is being opened or looked through again.
  const inTurn = oneAtATime();

  function watch(space: ActivitySpace): Watched {
    let current = true;
    let quiet: unknown;
    let longest: unknown;
    let release: (() => void) | undefined;
    /** The space's workflows, by name, and the watches on them. */
    const flows = new Map<string, WatchedFlow>();
    const unwatch: (() => void)[] = [];
    let looked = false;

    const look = async () => {
      if (!current) return;
      try {
        const what = await lookThroughAll(space.handle, untrack(dids), [...flows.values()]);
        if (current) keep(space.id, what);
      } catch (error) {
        if (!current) return;
        console.warn(`ActivityStore: could not look through "${space.name}"`, error);
        // Looked at, and nothing known of it: the list is not held up by one space.
        if (!untrack(found)[space.id]) keep(space.id, { matches: [], needs: [] });
      }
      looked = true;
    };

    /*
      Each of the space's workflows, watched: where its runs stand is what a step waiting on the person
      is read from, and a vote or a move is news. The first answer of each is what the first look reads.
    */
    const watchFlows = async () => {
      const port = deps.workflows?.();
      if (!port) return;
      try {
        for (const { name } of await port.list(space.handle)) {
          if (!current) return;
          const definition = await port.read(space.handle, name);
          if (!definition) continue;
          flows.set(name, { definition });
          const stop = await port.watch(space.handle, name, (view) => {
            const flow = flows.get(name);
            if (flow) flow.view = view;
            if (looked) changed();
          });
          if (current) unwatch.push(stop);
          else stop();
        }
      } catch (error) {
        console.warn(`ActivityStore: could not watch the workflows of "${space.name}"`, error);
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
      await watchFlows();
      await look();
    });

    return {
      root: space.root,
      stop: () => {
        current = false;
        timers.clearTimeout(quiet);
        timers.clearTimeout(longest);
        release?.();
        for (const stop of unwatch.splice(0)) stop();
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
    [
      ...wanted().map((s) => activityMarkerNode(s.root)),
      // A part the person took on is marked as read on the involvement itself.
      ...Object.values(found()).flatMap((what) => what.needs.flatMap((need) => need.involvement ?? [])),
    ]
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

  // ── What the person wants to hear about ────────────────────────────────────────────────────

  const preferences = memo<NotificationPreferences>(() => {
    const stored = (deps.agentSettings?.() as Record<string, Record<string, unknown>> | undefined)?.[NOTIFICATIONS];
    const choice = (key: string, fallback: boolean) => (typeof stored?.[key] === 'boolean' ? stored[key] : fallback);
    const each = (prefix: string, fallback: (kind: NotificationKind) => boolean) =>
      Object.fromEntries(
        NOTIFICATION_KINDS.map((kind) => [kind, choice(`${prefix}.${kind}`, fallback(kind))]),
      ) as Record<NotificationKind, boolean>;
    return {
      inWe: each('inWe', () => true),
      onComputer: each('onComputer', (kind) => ON_COMPUTER_BY_DEFAULT.has(kind)),
      quietHours: choice('quietHours', false),
      whenClosed: choice('whenClosed', false),
      whoCanMessage: typeof stored?.whoCanMessage === 'string' ? stored.whoCanMessage : 'anyone',
    };
  });

  /** Each space's own choices, from the person's preferences for it, by the space's dataset id. */
  const [spaceChoices, setSpaceChoices] = signal<Record<string, Record<string, unknown>>>({});
  effect(() => {
    const own = deps.ownDataset();
    if (!own || !available()) {
      setSpaceChoices({});
      return;
    }
    // The same live read of them the space store makes, so it is one subscription however many ask.
    followLive(reactivity, SpacePreference.query(own, {}), {
      store: 'ActivityStore',
      what: 'what this person wants to hear from each space',
      apply: (rows: SpacePreference[]) =>
        setSpaceChoices(
          Object.fromEntries(
            rows.flatMap((row) => {
              const group = (row.moduleSettings as Record<string, unknown> | undefined)?.[NOTIFICATIONS];
              return group && typeof group === 'object' ? [[row.spaceUuid, group as Record<string, unknown>]] : [];
            }),
          ),
        ),
      stored: { read: () => SpacePreference.findAll(own) },
    });
  });

  /* Now, moved on when the earliest mute for a while ends, so a muted space is heard from again then. */
  const [now, setNow] = signal(clock());
  effect(() => {
    const ends = Object.values(spaceChoices())
      .map((choice) => Date.parse(said(choice.mutedUntil)))
      .filter((at) => Number.isFinite(at) && at > untrack(now));
    if (!ends.length) return;
    const timer = timers.setTimeout(() => setNow(clock()), Math.min(...ends) - clock() + 500);
    onCleanup(() => timers.clearTimeout(timer));
  });

  const spaceLevels = memo<Record<string, SpaceNotifications>>(() => {
    const choices = spaceChoices();
    const at = now();
    return Object.fromEntries(
      deps.spaces().map((space) => {
        const choice = choices[space.id] ?? {};
        const level = said(choice.level);
        const mutedUntil = said(choice.mutedUntil);
        const ends = Date.parse(mutedUntil);
        const muted = Number.isFinite(ends) && ends > at;
        return [
          space.id,
          {
            level: level === 'everything' || level === 'nothing' ? level : 'mine',
            mutedUntil: muted ? mutedUntil : '',
            muted,
          },
        ];
      }),
    );
  });

  /** Whether a space's rows go without a dot or a count: turned down to nothing, or muted now. */
  const hushed = (spaceId: string) => {
    const level = spaceLevels()[spaceId];
    return Boolean(level && (level.level === 'nothing' || level.muted));
  };
  /** Whether the person hears about a kind of row at all. */
  const heard = (kind: string) => {
    const switched = KIND_OF[kind];
    return !switched || preferences().inWe[switched];
  };

  const all = memo(() => {
    const muted = new Set(deps.mutedDids());
    return wanted().flatMap((space) =>
      (found()[space.id]?.matches ?? [])
        .filter((match) => !muted.has(match.author) && heard(match.kind))
        .map((match) => ({ space, node: activityMarkerNode(space.root), match })),
    );
  });

  /*
    Today's date, by the person's clock, moved on at midnight while Activity is offered: which rows
    happened today is a question the list asks again then, not only when something new arrives.
  */
  const dayOf = (iso: string) => new Date(iso).toDateString();
  const [today, setToday] = signal(new Date(clock()).toDateString());
  effect(() => {
    if (!available()) return;
    let timer: unknown;
    const arm = () => {
      const now = new Date(clock());
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = timers.setTimeout(
        () => {
          setToday(new Date(clock()).toDateString());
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
        isNew: !hushed(space.id) && match.at > (seen[node] ?? ''),
        today: dayOf(match.at) === day,
      }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, SHOWN);
  });

  // ── What is waiting on the person ──────────────────────────────────────────────────────────

  /** Rows put aside until the app is opened again. */
  const [setAside, setSetAside] = signal<ReadonlySet<string>>(new Set());

  const waitingAll = memo(() => {
    const muted = new Set(deps.mutedDids());
    const read = markers();
    const aside = setAside();
    return wanted().flatMap((space) =>
      (found()[space.id]?.needs ?? [])
        .filter(
          (need) =>
            !muted.has(need.author) &&
            heard(need.kind) &&
            !aside.has(need.id) &&
            // A part taken on has a marker of its own, and waits no longer.
            !(need.involvement && read[need.involvement]),
        )
        .map((need) => ({ space, node: activityMarkerNode(space.root), need })),
    );
  });

  const needs = memo<ActivityNeed[]>(() => {
    const seen = before() ?? markers();
    return waitingAll()
      .map(({ space, node, need }) => ({
        ...need,
        spaceId: space.id,
        spaceName: space.name,
        spaceAvatar: space.avatar ?? '',
        isNew: !hushed(space.id) && need.at > (seen[node] ?? ''),
      }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  });

  const unseen = memo(() =>
    [
      ...all().map(({ space, node, match }) => ({ space, node, at: match.at })),
      ...waitingAll().map(({ space, node, need }) => ({ space, node, at: need.at })),
    ].filter(({ space, node, at }) => !hushed(space.id) && at > (markers()[node] ?? '')),
  );

  async function markSeen(spaceId?: string): Promise<void> {
    const bySpace = new Map(
      untrack(unseen)
        .filter(({ space }) => spaceId === undefined || space.id === spaceId)
        .map(({ space, node }) => [space.id, node]),
    );
    if (spaceId === undefined) setBefore(untrack(markers));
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
    if (item) return deps.openRecord(item.spaceId, item.opens, item.opensKind);
    const need = untrack(needs).find((row) => row.id === id);
    if (need) await deps.openRecord(need.spaceId, need.opens, need.opensKind, need.entity);
  }

  /** A row of `needs`, with its space's dataset, or nothing. */
  const needOf = (id: string) => {
    const need = untrack(needs).find((row) => row.id === id);
    const space = need && untrack(wanted).find((s) => s.id === need.spaceId);
    return need && space ? { need, space } : undefined;
  };
  async function accept(id: string): Promise<void> {
    const found = needOf(id);
    if (!found?.need.involvement) return;
    await deps
      .markRead(found.need.involvement, found.space.id)
      .catch((error: unknown) => console.error('ActivityStore: could not take that on', error));
  }

  async function decline(id: string): Promise<void> {
    const found = needOf(id);
    if (!found?.need.part || !deps.run) return;
    try {
      await deps.run(
        'core.setOwnInvolvement',
        { node: found.need.opens, kind: found.need.part, on: false },
        found.space.handle,
      );
    } catch (error) {
      console.error('ActivityStore: could not come off that', error);
    }
  }

  function later(id: string): void {
    setSetAside(new Set([...untrack(setAside), id]));
  }

  /** The workflow port and the run a step is about, or nothing. */
  const stepOf = (id: string) => {
    const found = needOf(id);
    const port = deps.workflows?.();
    const { need } = found ?? {};
    if (!found || !port || !need?.workflow || !need.to || !need.run) return undefined;
    return { port, handle: found.space.handle, workflow: need.workflow, run: need.run, to: need.to };
  };

  async function agree(id: string, note?: string): Promise<void> {
    const step = stepOf(id);
    if (!step) return;
    try {
      const result = await step.port.move(step.handle, step.workflow, step.run, step.to, note ? { note } : undefined);
      if (result.outcome === 'refused') console.warn('ActivityStore: that agreement was refused', result);
    } catch (error) {
      console.error('ActivityStore: could not record that agreement', error);
    }
  }

  async function against(id: string): Promise<void> {
    const step = stepOf(id);
    if (!step) return;
    try {
      const result = await step.port.vote(step.handle, step.workflow, step.run, step.to, 'reject');
      if (result.outcome === 'refused') console.warn('ActivityStore: that vote was refused', result);
    } catch (error) {
      console.error('ActivityStore: could not record that vote', error);
    }
  }

  async function reply(id: string, text: string): Promise<void> {
    const found = needOf(id);
    const words = text.trim();
    if (!found || !words || !deps.run) return;
    const { need, space } = found;
    try {
      await deps.run(
        'core.createPost',
        {
          root: { kind: 'reply', mode: 'document', textContent: words },
          blocks: [],
          respondsTo: need.opens,
          thread: need.opens,
          threadEntity: need.entity ?? 'CollectionBlock',
        },
        space.handle,
      );
    } catch (error) {
      console.error('ActivityStore: could not post that reply', error);
    }
  }

  async function setPreference(key: string, value: boolean | string): Promise<void> {
    await deps
      .setAgentSetting?.(NOTIFICATIONS, key, value)
      ?.catch((error: unknown) => console.error('ActivityStore: could not keep that choice', error));
  }

  async function setSpaceLevel(spaceId: string, level: SpaceLevel): Promise<void> {
    await deps
      .setSpaceSetting?.(spaceId, NOTIFICATIONS, 'level', level)
      ?.catch((error: unknown) => console.error('ActivityStore: could not keep that choice', error));
  }

  async function muteSpace(spaceId: string, length: MuteFor): Promise<void> {
    const until = length ? muteEnds(length, new Date(clock())).toISOString() : undefined;
    setNow(clock());
    await deps
      .setSpaceSetting?.(spaceId, NOTIFICATIONS, 'mutedUntil', until)
      ?.catch((error: unknown) => console.error('ActivityStore: could not mute that space', error));
  }

  return {
    available,
    loaded: memo(() => open() && wanted().every((space) => space.id in found())),
    items,
    unread: memo(() => unseen().length),
    markSeen,
    unseenSpaces: memo(() => [...new Set(unseen().map(({ space }) => space.id))]),
    openItem,
    needs,
    accept,
    decline,
    later,
    agree,
    against,
    reply,
    preferences,
    setPreference,
    spaceLevels,
    setSpaceLevel,
    muteSpace,
  };
}
