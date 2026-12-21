/**
 * How sync of each shared space is going: the light beside it in the spaces list, and the Status
 * section of its settings with the log of the code that syncs it.
 *
 * The light comes from the sync state every dataset ref already carries. One space's status is read
 * at a time: the one whose Status section is open, every 5 seconds, else the space on screen while
 * Settings is open, every 30 seconds. Nothing is read for the other spaces. The log is read every 2
 * seconds while the Status section is open and following. Both stop as soon as their section closes,
 * and a read starts only once the one before it answered. A read lights its space only while that
 * space is read: once the reads stop, the light comes from the sync state again.
 *
 * Each Status section drawn holds a watch on its space, naming the surface it is drawn on — the
 * Settings page or the docked panel — and releases it as it goes. The space watched is one a surface
 * holds while its settings are open for it, the page's first. Drawn is not the same as seen — a
 * docked panel that is folded, put away or covered, by the Settings page too, stays mounted — so the
 * watched space is read only while a surface holding it is in sight. Out of sight, what was read stays
 * for the section to show, and the reads carry on from there once it is back.
 */
import type { DatasetLog, DatasetLogLevel, DatasetStatus } from '@we/backend-shared';
import type { Accessor } from '@we/reactivity';

import type { SpaceContext } from './context';
import {
  logLineText,
  type SpaceStatusGroup,
  type SpaceStatusSummary,
  type SpaceSync,
  type SpaceSyncLight,
  statusGroups,
  statusSummary,
  syncLight,
  syncStateLabel,
} from './statusFormat';

const STATUS_EVERY_MS = 5_000;
const ON_SCREEN_STATUS_EVERY_MS = 30_000;
const LOG_EVERY_MS = 2_000;
/**
 * As many lines, and as many bytes of their text (UTF-8, as the executor counts them), as the
 * backend's own ring holds. Older lines are dropped, and said to be.
 */
const LOG_LINES_KEPT = 2_000;
const LOG_BYTES_KEPT = 512 * 1024;

const utf8 = new TextEncoder();

const LOG_LEVELS: readonly DatasetLogLevel[] = ['error', 'warn', 'info', 'debug', 'trace'];

export interface SpaceStatusView {
  /**
   * `off` with no Status section open; `unavailable` on a backend whose spaces never sync;
   * `loading` before the first read; `failed` when the last read failed, with what an earlier one
   * read still shown; `ready` otherwise.
   */
  phase: 'off' | 'unavailable' | 'loading' | 'failed' | 'ready';
  /** The sync state, for people: "Synced", "Can't sync". */
  state: string;
  light: SpaceSyncLight | '';
  /** The few facts a short account leads with — last and next sync, waiting, received, stored — or null before a read. */
  summary: SpaceStatusSummary | null;
  groups: SpaceStatusGroup[];
}

export interface SpaceLogView {
  /**
   * Whether the log can be shown: false on a backend with no sync log, before the first read of the
   * watched space's log answers, and when this agent may not read it.
   */
  available: boolean;
  level: DatasetLogLevel;
  following: boolean;
  /** Lines were dropped before they were read: the log has a gap. */
  dropped: boolean;
  /** The lines, oldest first, one per line of text. */
  text: string;
}

/** Where a space's settings are drawn: the page in app Settings, or the panel docked beside the space. */
export type SpaceSettingsSurface = 'page' | 'panel';

/** One Status section drawn: the space it is for, and where it is drawn. */
interface Hold {
  id: string;
  surface: SpaceSettingsSurface;
}

export interface SpaceStatusMembers {
  spaceSync: Accessor<Record<string, SpaceSync>>;
  spaceStatus: Accessor<SpaceStatusView>;
  spaceLog: Accessor<SpaceLogView>;
  watchSpaceStatus: (id: string, surface: SpaceSettingsSurface) => void;
  unwatchSpaceStatus: (id: string, surface: SpaceSettingsSurface) => void;
  setSpaceLogLevel: (level: string) => void;
  followSpaceLog: (on: boolean) => void;
  copySpaceLog: () => Promise<void>;
}

export interface SpaceStatusDeps extends SpaceContext {
  /** The space whose settings are open on that surface. Null when none are. */
  settingsOpenFor: (surface: SpaceSettingsSurface) => string | null;
  /** Whether the docked panel can be seen, rather than only being mounted. An open page is in sight. */
  panelInSight: () => boolean;
  /** Whether the Settings view, where the spaces list is, is open. */
  settingsViewOpen: () => boolean;
}

interface StatusRead {
  status?: DatasetStatus;
  failed?: boolean;
}

interface KeptLine {
  /** The line as shown: its time, level and text. */
  text: string;
  /** The bytes of its text alone, as the backend's ring counts them. */
  bytes: number;
}

interface LogRead {
  /** The space and level the lines are for. */
  key: string;
  lines: KeptLine[];
  dropped: boolean;
}

const EMPTY_LOG: LogRead = { key: '', lines: [], dropped: false };

/** `prev` with the lines `got` read after it, less the oldest ones past the budget. The newest is always kept. */
function appendLog(prev: LogRead, got: DatasetLog): LogRead {
  const lines = [
    ...prev.lines,
    ...got.lines.map((line) => ({ text: logLineText(line), bytes: utf8.encode(line.text).byteLength })),
  ];
  let bytes = lines.reduce((sum, line) => sum + line.bytes, 0);
  let first = 0;
  while (lines.length - first > 1 && (lines.length - first > LOG_LINES_KEPT || bytes > LOG_BYTES_KEPT)) {
    bytes -= lines[first++].bytes;
  }
  return { key: prev.key, lines: lines.slice(first), dropped: prev.dropped || got.dropped || first > 0 };
}

/**
 * Whether this agent may read the watched space's log: '' before the first answer, `open` once a
 * read answered (or failed, and is tried again), `refused` once the backend refused it. Asked again
 * on each watch.
 */
type LogAccess = '' | 'open' | 'refused';

export function createSpaceStatus(deps: SpaceStatusDeps): { members: SpaceStatusMembers } {
  const { reactivity, platform, toasts, sessionStore: session, datasetStore } = deps;
  const { signal, memo, effect, onCleanup, untrack } = reactivity;

  /** One entry per Status section drawn. */
  const [held, setHeld] = signal<readonly Hold[]>([]);
  /** The space being watched: one held by a surface whose settings are open for it, or ''. */
  const [watching, setWatching] = signal('');
  const [reads, setReads] = signal<Record<string, StatusRead>>({});
  const [now, setNow] = signal(platform.now());
  const [level, setLevel] = signal<DatasetLogLevel>('info');
  const [following, setFollowing] = signal(true);
  const [log, setLog] = signal<LogRead>(EMPTY_LOG);
  const [access, setAccess] = signal<LogAccess>('');
  /** Where the next read of the log of `log().key` carries on. Nothing draws it, so it is no signal. */
  let logNext: number | undefined;

  const watch = (id: string, surface: SpaceSettingsSurface) => {
    if (id) setHeld([...untrack(held), { id, surface }]);
  };

  const unwatch = (id: string, surface: SpaceSettingsSurface) => {
    const holds = untrack(held);
    const at = holds.findIndex((hold) => hold.id === id && hold.surface === surface);
    if (at >= 0) setHeld(holds.filter((_, i) => i !== at));
  };

  /** The space whose settings are open on `surface`, if a section drawn there holds it, or ''. */
  const heldOn = (surface: SpaceSettingsSurface) => {
    const holds = held();
    const open = holds.length ? deps.settingsOpenFor(surface) : null;
    return open && holds.some((hold) => hold.id === open && hold.surface === surface) ? open : '';
  };

  // The settings are only read while a section holds a watch. The page is drawn over the panel, so it
  // is asked first.
  effect(() => {
    const next = heldOn('page') || heldOn('panel');
    if (next === untrack(watching)) return;
    if (next) {
      // Whether the log may be read is asked again on each watch.
      setAccess('');
      // A space read anew is followed; set first, so its reads start once, following.
      if (!untrack(following)) setFollowing(true);
    }
    setWatching(next);
  });

  /**
   * Calls `read` now and every `every` ms until the effect that called this ends, one read at a time:
   * a slow read is not overlapped, so an older answer never lands after a newer one. `live` says
   * whether the effect is still on; `stop` ends the reads early.
   */
  const poll = (every: number, read: (live: () => boolean, stop: () => void) => Promise<unknown>) => {
    let alive = true;
    let busy = false;
    const timer = platform.timers.setInterval(() => tick(), every);
    const stop = () => platform.timers.clearInterval(timer);
    const tick = () => {
      if (busy) return;
      busy = true;
      void read(() => alive, stop).finally(() => {
        busy = false;
      });
    };
    tick();
    onCleanup(() => {
      alive = false;
      stop();
    });
  };

  /** The space read for its Status section: the watched one while a section holding it is in sight, or ''. */
  const reading = memo(() => {
    const id = watching();
    return id && (heldOn('page') === id || (deps.panelInSight() && heldOn('panel') === id)) ? id : '';
  });

  /** The space on screen, while Settings shows its light, when it syncs. */
  const onScreen = memo(() => {
    const current = datasetStore.currentDataset();
    return deps.settingsViewOpen() && current?.syncState && current.syncState !== 'local' ? current.id : '';
  });

  effect(() => {
    const id = reading() || onScreen();
    const every = reading() ? STATUS_EVERY_MS : ON_SCREEN_STATUS_EVERY_MS;
    const lifecycle = session.lifecycle();
    // The reads of the space still read, and of the watched one while it is out of sight, stay as the
    // last ones seen. Any other goes.
    const prev = untrack(reads);
    const keep = lifecycle?.status ? [id, watching()] : [];
    const kept = Object.fromEntries(Object.entries(prev).filter(([key]) => keep.includes(key)));
    if (Object.keys(prev).some((key) => !(key in kept))) setReads(kept);
    if (!id || !lifecycle?.status) return;
    poll(every, (live) => {
      const settle = (read: StatusRead) => {
        if (!live()) return;
        setReads({ ...untrack(reads), [id]: read });
        setNow(platform.now());
      };
      return lifecycle.status!(id).then(
        (status) => settle({ status }),
        () => settle({ ...untrack(reads)[id], failed: true }),
      );
    });
  });

  effect(() => {
    const id = reading();
    const minLevel = level();
    const lifecycle = session.lifecycle();
    if (!id || !following() || !lifecycle?.languageLog) return;
    const key = `${id} ${minLevel}`;
    // Carry on from where a pause left off; start again for another space or level.
    if (untrack(log).key !== key) {
      setLog({ ...EMPTY_LOG, key });
      logNext = undefined;
    }
    // A refused log is not asked for again until a space is watched anew.
    if (untrack(access) === 'refused') return;
    poll(LOG_EVERY_MS, (live, stop) =>
      lifecycle.languageLog!(id, { after: logNext, minLevel })
        .then((got) => {
          if (!live()) return;
          if (!got) {
            setAccess('refused');
            stop();
            return;
          }
          if (untrack(access) !== 'open') setAccess('open');
          logNext = got.next;
          const prev = untrack(log);
          // Nothing new leaves the log, and the text drawn from it, as they are.
          if (got.lines.length || (got.dropped && !prev.dropped)) setLog(appendLog(prev, got));
        })
        // A failed read is tried again on the next tick; the lines read so far stay.
        .catch(() => {
          if (live() && !untrack(access)) setAccess('open');
        }),
    );
  });

  const spaceSync = memo(() => {
    const out: Record<string, SpaceSync> = {};
    for (const ds of datasetStore.datasets()) {
      // A read lights its space only while that space is read: one kept for a section out of sight
      // could light it from changes long since sent.
      const stale = ds.id === watching() && ds.id !== reading() && ds.id !== onScreen();
      const status = stale ? undefined : reads()[ds.id]?.status;
      const state = ds.syncState ?? status?.state;
      const light = syncLight(state, status);
      if (state && light) out[ds.id] = { light, label: syncStateLabel(state, light) };
    }
    return out;
  });

  const spaceStatus = memo<SpaceStatusView>(() => {
    const id = watching();
    const off: SpaceStatusView = { phase: 'off', state: '', light: '', summary: null, groups: [] };
    if (!id) return off;
    if (!session.lifecycle()?.status) return { ...off, phase: 'unavailable' };
    const read = reads()[id];
    const status = read?.status;
    if (!status) return { ...off, phase: read?.failed ? 'failed' : 'loading' };
    const sync = spaceSync()[id];
    return {
      phase: read.failed ? 'failed' : 'ready',
      // A space that does not sync has no light, and still says so.
      state: sync?.label ?? syncStateLabel(status.state),
      light: sync?.light ?? '',
      summary: statusSummary(status, now()),
      groups: statusGroups(status, now()),
    };
  });

  const spaceLog = memo<SpaceLogView>(() => {
    // Only the lines of the space and level shown: the log kept from another is not this one's.
    const kept = log().key === `${watching()} ${level()}` ? log() : EMPTY_LOG;
    return {
      available: !!watching() && !!session.lifecycle()?.languageLog && access() === 'open',
      level: level(),
      following: following(),
      dropped: kept.dropped,
      text: kept.lines.map((line) => line.text).join('\n'),
    };
  });

  return {
    members: {
      spaceSync,
      spaceStatus,
      spaceLog,
      watchSpaceStatus: watch,
      unwatchSpaceStatus: unwatch,
      setSpaceLogLevel(next) {
        if ((LOG_LEVELS as readonly string[]).includes(next)) setLevel(next as DatasetLogLevel);
      },
      followSpaceLog: (on) => setFollowing(!!on),
      async copySpaceLog() {
        const text = spaceLog().text;
        if (!text) return;
        if (await platform.copyText(text)) toasts.success('Log copied');
        else toasts.error("Couldn't copy the log");
      },
    },
  };
}
