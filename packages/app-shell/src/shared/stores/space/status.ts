/**
 * How sync of each shared space is going: the light beside it in the spaces list, and the Status
 * section of its settings with the log of the code that syncs it.
 *
 * The light comes from the sync state every dataset ref already carries. One space's status is read
 * at a time: the one whose Status section is open, every 5 seconds, else the space on screen while
 * Settings is open, every 30 seconds. Nothing is read for the other spaces. The log is read every 2
 * seconds while the Status section is open and following. Both stop as soon as their section closes.
 */
import type { DatasetLogLevel, DatasetLogLine, DatasetStatus } from '@we/backend-shared';
import type { Accessor } from '@we/reactivity';

import type { SpaceContext } from './context';
import {
  logLineText,
  type SpaceStatusGroup,
  type SpaceSync,
  type SpaceSyncLight,
  statusGroups,
  syncLight,
  syncStateLabel,
} from './statusFormat';

const STATUS_EVERY_MS = 5_000;
const ON_SCREEN_STATUS_EVERY_MS = 30_000;
const LOG_EVERY_MS = 2_000;
/** As many lines as the backend's own ring holds. Older ones are dropped, and said to be. */
const LOG_LINES_KEPT = 2_000;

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

export interface SpaceStatusMembers {
  spaceSync: Accessor<Record<string, SpaceSync>>;
  spaceStatus: Accessor<SpaceStatusView>;
  spaceLog: Accessor<SpaceLogView>;
  watchSpaceStatus: (id: string) => void;
  setSpaceLogLevel: (level: string) => void;
  followSpaceLog: (on: boolean) => void;
  copySpaceLog: () => Promise<void>;
}

export interface SpaceStatusDeps extends SpaceContext {
  /** The space whose settings are open, in the panel or on the Settings page. Null when none are. */
  settingsOpenFor: () => string | null;
  /** Whether the Settings view, where the spaces list is, is open. */
  settingsViewOpen: () => boolean;
}

interface StatusRead {
  status?: DatasetStatus;
  failed?: boolean;
}

interface LogRead {
  /** The space and level the lines are for. */
  key: string;
  lines: DatasetLogLine[];
  next?: number;
  dropped: boolean;
}

const EMPTY_LOG: LogRead = { key: '', lines: [], dropped: false };

/**
 * Whether this agent may read the watched space's log: '' before the first answer, `open` once a
 * read answered (or failed, and is tried again), `refused` once the backend refused it. Asked again
 * on each watch.
 */
type LogAccess = '' | 'open' | 'refused';

export function createSpaceStatus(deps: SpaceStatusDeps): { members: SpaceStatusMembers } {
  const { reactivity, platform, toasts, sessionStore: session, datasetStore } = deps;
  const { signal, memo, effect, onCleanup, untrack } = reactivity;

  const [watched, setWatched] = signal('');
  const [reads, setReads] = signal<Record<string, StatusRead>>({});
  const [now, setNow] = signal(platform.now());
  const [level, setLevel] = signal<DatasetLogLevel>('info');
  const [following, setFollowing] = signal(true);
  const [log, setLog] = signal<LogRead>(EMPTY_LOG);
  const [access, setAccess] = signal<LogAccess>('');

  /** The space whose Status section is open: '' once its settings close. */
  const watching = memo(() => {
    const id = watched();
    return id && deps.settingsOpenFor() === id ? id : '';
  });
  effect(() => {
    if (watched() && !watching()) setWatched('');
  });

  /** The space on screen, while Settings shows its light, when it syncs. */
  const onScreen = memo(() => {
    const current = datasetStore.currentDataset();
    return deps.settingsViewOpen() && current?.syncState && current.syncState !== 'local' ? current.id : '';
  });

  effect(() => {
    const id = watching() || onScreen();
    const every = watching() ? STATUS_EVERY_MS : ON_SCREEN_STATUS_EVERY_MS;
    const lifecycle = session.lifecycle();
    if (!id || !lifecycle?.status) return;
    let alive = true;
    const settle = (read: StatusRead) => {
      if (!alive) return;
      setReads({ ...untrack(reads), [id]: read });
      setNow(platform.now());
    };
    const read = () => {
      lifecycle.status!(id).then(
        (status) => settle({ status }),
        () => settle({ ...untrack(reads)[id], failed: true }),
      );
    };
    read();
    const timer = platform.timers.setInterval(read, every);
    onCleanup(() => {
      alive = false;
      platform.timers.clearInterval(timer);
    });
  });

  effect(() => {
    const id = watching();
    const minLevel = level();
    const lifecycle = session.lifecycle();
    if (!id || !following() || !lifecycle?.languageLog) return;
    const key = `${id} ${minLevel}`;
    // Carry on from where a pause left off; start again for another space or level.
    if (untrack(log).key !== key) setLog({ ...EMPTY_LOG, key });
    // A refused log is not asked for again until a space is watched anew.
    if (untrack(access) === 'refused') return;
    let alive = true;
    let busy = false;
    const read = () => {
      if (busy) return;
      busy = true;
      lifecycle.languageLog!(id, { after: untrack(log).next, minLevel })
        .then((got) => {
          if (!alive) return;
          if (!got) {
            setAccess('refused');
            platform.timers.clearInterval(timer);
            return;
          }
          setAccess('open');
          const prev = untrack(log);
          const lines = [...prev.lines, ...got.lines];
          const over = lines.length - LOG_LINES_KEPT;
          setLog({
            key,
            lines: over > 0 ? lines.slice(over) : lines,
            next: got.next,
            dropped: prev.dropped || got.dropped || over > 0,
          });
        })
        // A failed read is tried again on the next tick; the lines read so far stay.
        .catch(() => {
          if (alive && !untrack(access)) setAccess('open');
        })
        .finally(() => {
          busy = false;
        });
    };
    read();
    const timer = platform.timers.setInterval(read, LOG_EVERY_MS);
    onCleanup(() => {
      alive = false;
      platform.timers.clearInterval(timer);
    });
  });

  const spaceSync = memo(() => {
    const out: Record<string, SpaceSync> = {};
    for (const ds of datasetStore.datasets()) {
      const status = reads()[ds.id]?.status;
      const state = ds.syncState ?? status?.state;
      const light = syncLight(state, status);
      if (state && light) out[ds.id] = { light, label: syncStateLabel(state, light) };
    }
    return out;
  });

  const spaceStatus = memo<SpaceStatusView>(() => {
    const id = watching();
    const off: SpaceStatusView = { phase: 'off', state: '', light: '', groups: [] };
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
      groups: statusGroups(status, now()),
    };
  });

  const spaceLog = memo<SpaceLogView>(() => ({
    available: !!session.lifecycle()?.languageLog && access() === 'open',
    level: level(),
    following: following(),
    dropped: log().dropped,
    text: log().lines.map(logLineText).join('\n'),
  }));

  return {
    members: {
      spaceSync,
      spaceStatus,
      spaceLog,
      watchSpaceStatus(id) {
        if (id === untrack(watched)) return;
        // Whether the log may be read is asked again on each watch.
        setAccess('');
        // A space chosen anew is followed; set first, so its reads start once, following.
        if (!untrack(following)) setFollowing(true);
        setWatched(id);
      },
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
