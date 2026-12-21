/**
 * How a shared space's sync status reads to a person: the light beside it in the spaces list, and
 * the rows of its Status section. Pure, so each rule is tested on its own.
 */
import type { DatasetLogLine, DatasetStatus, DatasetSyncState } from '@we/backend-shared';

/** The light beside a shared space: all sent and received, something waiting, or sync failing. */
export type SpaceSyncLight = 'synced' | 'waiting' | 'failed';

/** A shared space's light, and what it is doing in words that agree with it. */
export interface SpaceSync {
  light: SpaceSyncLight;
  label: string;
}

/**
 * The light for a space in `state`, given its `status` when it was read. Undefined for a space that
 * does not sync. Red for a state that failed or a last sync that failed; amber while changes wait to
 * be sent, the sync language holds entries back, or the space has not caught up yet; green otherwise.
 */
export function syncLight(state: DatasetSyncState | undefined, status?: DatasetStatus): SpaceSyncLight | undefined {
  // The ref's state follows the backend's events; a status read may be older.
  const now = state ?? status?.state;
  if (!now || now === 'local') return undefined;
  if (now === 'failed') return 'failed';
  if (status?.sync.lastErrorAt && status.sync.lastErrorAt > (status.sync.lastAt ?? 0)) return 'failed';
  if (now !== 'synced') return 'waiting';
  const held = Number(status?.language?.report?.heldEntries ?? 0);
  return (status?.outbound.queuedDiffs ?? 0) > 0 || held > 0 ? 'waiting' : 'synced';
}

const STATE_LABEL: Record<DatasetSyncState, string> = {
  local: 'Only on this device',
  creating: 'Sharing',
  joining: 'Joining',
  syncing: 'Syncing',
  synced: 'Synced',
  failed: "Can't sync",
};

const LIGHT_LABEL: Record<SpaceSyncLight, string> = { synced: 'Synced', waiting: 'Syncing', failed: "Can't sync" };

/**
 * What a space in `state` is doing, in words that agree with its `light`: a synced space with changes
 * waiting is still syncing, and a space whose last sync failed can't sync, whatever its state says.
 * The list says the same.
 */
export const syncStateLabel = (state: DatasetSyncState, light?: SpaceSyncLight): string =>
  light && (state === 'synced' || light === 'failed') ? LIGHT_LABEL[light] : STATE_LABEL[state];

const BRIEF = 160;

/** An error's first line, cut short: a row has room for what went wrong, and the log has the rest. */
function brief(text: string): string {
  const line = text.split('\n', 1)[0].trim();
  return line.length > BRIEF ? `${line.slice(0, BRIEF - 1)}…` : line;
}

const NUMBER = new Intl.NumberFormat('en');

export const formatCount = (n: number): string => NUMBER.format(n);

/** Bytes in decimal units, as a disk reports them: "512 B", "48 MB", "4.3 GB". */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const shown = unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${shown} ${units[unit]}`;
}

/** A time relative to `now`, to the second, as the section refreshes every few seconds: "12 s ago", "in 3 s". */
export function formatWhen(at: number, now: number): string {
  const ms = now - at;
  const s = Math.round(Math.abs(ms) / 1000);
  if (s < 1) return 'now';
  const span =
    s < 60
      ? `${s} s`
      : s < 3600
        ? `${Math.floor(s / 60)} min`
        : s < 86_400
          ? `${Math.floor(s / 3600)} h`
          : `${Math.floor(s / 86_400)} d`;
  return ms > 0 ? `${span} ago` : `in ${span}`;
}

/** How long a call took: "0.4 ms", "35 ms", "1.2 s". */
export function formatDuration(ms: number): string {
  if (ms >= 1000) return `${Math.round(ms / 100) / 10} s`;
  return ms < 10 ? `${Math.round(ms * 10) / 10} ms` : `${Math.round(ms)} ms`;
}

export interface SpaceStatusRow {
  label: string;
  value: string;
}

export interface SpaceStatusGroup {
  title: string;
  rows: SpaceStatusRow[];
}

const when = (at: number | undefined, now: number) => (at === undefined ? 'Not yet' : formatWhen(at, now));

/** `heldEntries` → "Held entries". */
const humanise = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A value of the sync language's own report: a yes or no, a time for a key ending `At`, a count, or its text. */
function reportValue(key: string, value: string | number | boolean, now: number): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return key.endsWith('At') ? formatWhen(value, now) : formatCount(value);
  return value;
}

/** The Status section's groups for `status`, read at `now`: sync, sending, stored, and the sync language. */
export function statusGroups(status: DatasetStatus, now: number): SpaceStatusGroup[] {
  const { sync, outbound, inbound, store, language } = status;
  const groups: SpaceStatusGroup[] = [
    {
      title: 'Sync',
      rows: [
        { label: 'Last sync', value: when(sync.lastAt, now) },
        { label: 'Last received', value: when(inbound.lastDiffAt, now) },
        ...(sync.lastErrorAt !== undefined
          ? [{ label: 'Last failed sync', value: formatWhen(sync.lastErrorAt, now) }]
          : []),
        ...(sync.lastError ? [{ label: 'Error', value: brief(sync.lastError) }] : []),
        ...(sync.nextAt !== undefined ? [{ label: 'Next sync', value: formatWhen(sync.nextAt, now) }] : []),
      ],
    },
    {
      title: 'Sending',
      rows: [
        {
          label: 'Waiting to send',
          value: `${formatCount(outbound.queuedDiffs)} ${outbound.queuedDiffs === 1 ? 'change' : 'changes'}, ${formatBytes(outbound.queuedBytes)}`,
        },
        { label: 'Not sent', value: formatCount(outbound.parkedDiffs) },
        { label: 'Last sent', value: when(outbound.lastCommitAt, now) },
        ...(outbound.lastCommitError ? [{ label: 'Send error', value: brief(outbound.lastCommitError) }] : []),
      ],
    },
    {
      title: 'Stored',
      rows: [
        { label: 'Links', value: formatCount(store.links) },
        { label: 'Shared links', value: formatCount(store.sharedLinks) },
        // Counted from the backend's start, by this device's changes and the members' alike.
        { label: 'Links added since startup', value: formatCount(store.linksAdded) },
        { label: 'Links removed since startup', value: formatCount(store.linksRemoved) },
        { label: 'Accounts on this computer', value: formatCount(status.sharedWith) },
        ...(status.lastActivityAt !== undefined
          ? [{ label: 'Last activity', value: formatWhen(status.lastActivityAt, now) }]
          : []),
      ],
    },
  ];
  if (language) {
    groups.push({
      title: 'Sync language',
      rows: [
        { label: 'Loaded', value: language.loaded ? 'Yes' : 'No' },
        ...(language.heap
          ? [
              {
                label: 'Memory',
                value: `${formatBytes(language.heap.usedBytes)} of ${formatBytes(language.heap.limitBytes)}`,
              },
            ]
          : []),
        ...(language.storageBytes !== undefined
          ? [{ label: 'Storage', value: formatBytes(language.storageBytes) }]
          : []),
        { label: 'Calls', value: `${formatCount(language.calls)}, ${formatCount(language.errors)} failed` },
        { label: 'In progress', value: formatCount(language.inFlight) },
        { label: 'Average call', value: formatDuration(language.meanCallMs) },
        ...Object.entries(language.report ?? {}).map(([key, value]) => ({
          // `lastPullAt` is "Last pull": its value says when.
          label: humanise(typeof value === 'number' && key.endsWith('At') ? key.slice(0, -2) : key),
          value: reportValue(key, value, now),
        })),
        { label: 'Address', value: language.address },
      ],
    });
  }
  return groups;
}

/**
 * The few facts a short account of a space's sync leads with, each in words, `''` where the backend
 * has not said: the panel's sync card, above the full groups.
 */
export interface SpaceStatusSummary {
  /** When it last synced: "12 s ago". */
  lastSync: string;
  /** When it syncs next: "in 3 s". */
  nextSync: string;
  /** What waits to be sent: "Nothing", or "2 changes, 4 KB". */
  waiting: string;
  /** When changes from the other members last arrived: "3 h ago", "Not yet". */
  lastReceived: string;
  /** What is held here: "6,021 links". */
  stored: string;
}

/** The short account of `status`, read at `now`. */
export function statusSummary(status: DatasetStatus, now: number): SpaceStatusSummary {
  const { sync, outbound, inbound, store } = status;
  return {
    lastSync: sync.lastAt === undefined ? '' : formatWhen(sync.lastAt, now),
    nextSync: sync.nextAt === undefined ? '' : formatWhen(sync.nextAt, now),
    waiting:
      outbound.queuedDiffs === 0
        ? 'Nothing'
        : `${formatCount(outbound.queuedDiffs)} ${outbound.queuedDiffs === 1 ? 'change' : 'changes'}, ${formatBytes(outbound.queuedBytes)}`,
    lastReceived: when(inbound.lastDiffAt, now),
    stored: `${formatCount(store.links)} ${store.links === 1 ? 'link' : 'links'}`,
  };
}

/** One log line as it is shown and copied: its time, its level and its text. */
export function logLineText(line: DatasetLogLine): string {
  return `${new Date(line.at).toISOString()} ${line.level.toUpperCase().padEnd(5)} ${line.text}`;
}
