/**
 * How sync of a shared space reads: the formatting of its Status section and the rule for its light,
 * then the part that reads the status — what it reads, when it reads it, and when it stops.
 *
 * The part runs once under each reactivity port, against the in-memory backend with a status and a
 * log added, as a backend that syncs would have them.
 */
import type { DatasetLifecyclePort, DatasetLog, DatasetStatus } from '@we/backend-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSpaceStatus, type SpaceStatusMembers } from '../src/shared/stores/space/status';
import {
  formatBytes,
  formatDuration,
  formatWhen,
  logLineText,
  statusGroups,
  statusSummary,
  syncLight,
  syncStateLabel,
} from '../src/shared/stores/space/statusFormat';
import { reactivityPorts } from './support/engines';
import { type SpaceHarness, spaceHarness } from './support/spaceParts';

const NOW = 1_800_000_000_000;

function status(fields: Partial<DatasetStatus> = {}): DatasetStatus {
  return {
    id: 'ds-a',
    state: 'synced',
    sync: { lastAt: NOW - 12_000, nextAt: NOW + 3_000 },
    outbound: { queuedDiffs: 0, queuedBytes: 0, parkedDiffs: 0 },
    inbound: {},
    store: { links: 40, sharedLinks: 38, linksAdded: 1200, linksRemoved: 3 },
    sharedWith: 1,
    ...fields,
  };
}

describe('formatting', () => {
  it('sums the status up in the few facts a short account leads with', () => {
    expect(statusSummary(status({ inbound: { lastDiffAt: NOW - 3 * 3_600_000 } }), NOW)).toEqual({
      lastSync: '12 s ago',
      nextSync: 'in 3 s',
      waiting: 'Nothing',
      lastReceived: '3 h ago',
      stored: '40 links',
    });
    const busy = statusSummary(
      status({
        sync: {},
        outbound: { queuedDiffs: 1, queuedBytes: 2048, parkedDiffs: 0 },
        store: { links: 1, sharedLinks: 1, linksAdded: 0, linksRemoved: 0 },
      }),
      NOW,
    );
    expect(busy).toEqual({
      lastSync: '',
      nextSync: '',
      waiting: '1 change, 2 KB',
      lastReceived: 'Not yet',
      stored: '1 link',
    });
  });

  it('writes bytes in decimal units, to one place under ten', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(48_000_000)).toBe('48 MB');
    expect(formatBytes(4_294_967_296)).toBe('4.3 GB');
  });

  it('writes a time relative to now, to the second', () => {
    expect(formatWhen(NOW, NOW)).toBe('now');
    expect(formatWhen(NOW - 12_000, NOW)).toBe('12 s ago');
    expect(formatWhen(NOW + 3_000, NOW)).toBe('in 3 s');
    expect(formatWhen(NOW - 3 * 60_000 - 5_000, NOW)).toBe('3 min ago');
    expect(formatWhen(NOW - 2 * 3_600_000, NOW)).toBe('2 h ago');
    expect(formatWhen(NOW - 3 * 86_400_000, NOW)).toBe('3 d ago');
  });

  it('writes how long a call took', () => {
    expect(formatDuration(0.42)).toBe('0.4 ms');
    expect(formatDuration(35.4)).toBe('35 ms');
    expect(formatDuration(1240)).toBe('1.2 s');
  });

  it('groups the status as rows, with the sync language and its own report last', () => {
    const groups = statusGroups(
      status({
        sync: { lastAt: NOW - 60_000, lastErrorAt: NOW - 5_000, lastError: 'socket closed' },
        inbound: { lastDiffAt: NOW - 30_000 },
        outbound: { queuedDiffs: 1, queuedBytes: 2048, parkedDiffs: 0, lastCommitAt: NOW - 1_000 },
        language: {
          address: 'Qm-language',
          loaded: true,
          heap: { usedBytes: 48_000_000, limitBytes: 4_294_967_296 },
          storageBytes: 1_500_000,
          calls: 42,
          errors: 2,
          inFlight: 0,
          meanCallMs: 12.6,
          report: { heldEntries: 3, socketConnected: false, lastPullAt: NOW - 2_000, roomHead: 'abc' },
        },
      }),
      NOW,
    );

    expect(groups.map((g) => g.title)).toEqual(['Sync', 'Sending', 'Stored', 'Sync language']);
    expect(groups[0].rows).toEqual([
      { label: 'Last sync', value: '1 min ago' },
      { label: 'Last received', value: '30 s ago' },
      { label: 'Last failed sync', value: '5 s ago' },
      { label: 'Error', value: 'socket closed' },
    ]);
    expect(groups[1].rows[0]).toEqual({ label: 'Waiting to send', value: '1 change, 2 KB' });
    expect(groups[2].rows).toEqual([
      { label: 'Links', value: '40' },
      { label: 'Shared links', value: '38' },
      { label: 'Links added since startup', value: '1,200' },
      { label: 'Links removed since startup', value: '3' },
      { label: 'Accounts on this computer', value: '1' },
    ]);
    expect(groups[3].rows).toEqual([
      { label: 'Loaded', value: 'Yes' },
      { label: 'Memory', value: '48 MB of 4.3 GB' },
      { label: 'Storage', value: '1.5 MB' },
      { label: 'Calls', value: '42, 2 failed' },
      { label: 'In progress', value: '0' },
      { label: 'Average call', value: '13 ms' },
      { label: 'Held entries', value: '3' },
      { label: 'Socket connected', value: 'No' },
      { label: 'Last pull', value: '2 s ago' },
      { label: 'Room head', value: 'abc' },
      { label: 'Address', value: 'Qm-language' },
    ]);
  });

  it('shows the first line of an error, cut short, as the log has the rest', () => {
    const stack = `ApiError: commit failed ${'x'.repeat(200)}\n    at commitDiff (bundle.js:1:1)`;
    const groups = statusGroups(
      status({
        sync: { lastAt: NOW, lastError: 'socket closed\n    at open (bundle.js:2:2)' },
        outbound: { queuedDiffs: 1, queuedBytes: 10, parkedDiffs: 0, lastCommitError: stack },
      }),
      NOW,
    );
    expect(groups[0].rows).toContainEqual({ label: 'Error', value: 'socket closed' });
    const sendError = groups[1].rows.find((r) => r.label === 'Send error')!.value;
    expect(sendError).toHaveLength(160);
    expect(sendError.startsWith('ApiError: commit failed xxx')).toBe(true);
    expect(sendError.endsWith('…')).toBe(true);
  });

  it('says a sync that has not happened yet, and leaves out the sync language before there is one', () => {
    const groups = statusGroups(status({ sync: {} }), NOW);
    expect(groups[0].rows).toEqual([
      { label: 'Last sync', value: 'Not yet' },
      { label: 'Last received', value: 'Not yet' },
    ]);
    expect(groups.map((g) => g.title)).not.toContain('Sync language');
  });

  it('lists the sync language without a report when it gives none, as one not in memory does', () => {
    const groups = statusGroups(
      status({
        language: { address: 'Qm', loaded: false, storageBytes: 0, calls: 0, errors: 0, inFlight: 0, meanCallMs: 0 },
      }),
      NOW,
    );
    expect(groups[3].rows.map((r) => r.label)).toEqual([
      'Loaded',
      'Storage',
      'Calls',
      'In progress',
      'Average call',
      'Address',
    ]);
  });

  it('leaves out the storage size when the backend did not measure it in time', () => {
    const groups = statusGroups(
      status({ language: { address: 'Qm', loaded: true, calls: 0, errors: 0, inFlight: 0, meanCallMs: 0 } }),
      NOW,
    );
    expect(groups[3].rows.map((r) => r.label)).not.toContain('Storage');
  });

  it('writes a log line with its time and level', () => {
    expect(logLineText({ seq: 1, at: Date.UTC(2026, 0, 2, 3, 4, 5), level: 'warn', text: 'slow pull' })).toBe(
      '2026-01-02T03:04:05.000Z WARN  slow pull',
    );
  });
});

describe('the sync light', () => {
  it('shows nothing for a space that does not sync', () => {
    expect(syncLight(undefined)).toBeUndefined();
    expect(syncLight('local', status())).toBeUndefined();
  });

  it('is green for a synced space with nothing waiting', () => {
    expect(syncLight('synced')).toBe('synced');
    expect(syncLight('synced', status())).toBe('synced');
  });

  it('is amber while changes wait, the language holds entries, or the space has not caught up', () => {
    expect(syncLight('synced', status({ outbound: { queuedDiffs: 2, queuedBytes: 10, parkedDiffs: 0 } }))).toBe(
      'waiting',
    );
    const holding = status({
      language: {
        address: 'Qm',
        loaded: true,
        storageBytes: 0,
        calls: 0,
        errors: 0,
        inFlight: 0,
        meanCallMs: 0,
        report: { heldEntries: 4 },
      },
    });
    expect(syncLight('synced', holding)).toBe('waiting');
    for (const state of ['syncing', 'joining', 'creating'] as const) expect(syncLight(state)).toBe('waiting');
  });

  it('is red when sync cannot start or the last sync failed', () => {
    expect(syncLight('failed')).toBe('failed');
    expect(syncLight('synced', status({ sync: { lastAt: NOW - 10_000, lastErrorAt: NOW - 1_000 } }))).toBe('failed');
    // A pull that failed after the space was shared: not yet synced, and red rather than amber.
    expect(syncLight('syncing', status({ sync: { lastAt: NOW - 10_000, lastErrorAt: NOW - 1_000 } }))).toBe('failed');
    // A failure that a later sync got past is over.
    expect(syncLight('synced', status({ sync: { lastAt: NOW, lastErrorAt: NOW - 1_000 } }))).toBe('synced');
  });

  it('names a space by its light, so the words and the colour agree', () => {
    expect(syncStateLabel('synced', 'synced')).toBe('Synced');
    expect(syncStateLabel('synced', 'waiting')).toBe('Syncing');
    expect(syncStateLabel('synced', 'failed')).toBe("Can't sync");
    // Still syncing by its state, but the last sync failed: red, and says so.
    expect(syncStateLabel('syncing', 'failed')).toBe("Can't sync");
    expect(syncStateLabel('joining', 'waiting')).toBe('Joining');
    expect(syncStateLabel('local')).toBe('Only on this device');
  });

  it('takes the state the dataset carries over an older status read', () => {
    expect(syncLight('failed', status({ state: 'synced' }))).toBe('failed');
  });
});

describe.each(reactivityPorts)('the status part, under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.useRealTimers();
  });

  interface Built {
    h: SpaceHarness;
    members: SpaceStatusMembers;
    statusReads: string[];
    logReads: { id: string; after?: number; minLevel?: string }[];
    openSettingsFor: (id: string | null) => void;
    openSettingsView: (open: boolean) => void;
    /**
     * What the backend answers next: a status (or a promise of one, to hold a read open), a log or
     * null (refused), or an error it rejects with.
     */
    answer: {
      status: DatasetStatus | Error | Promise<DatasetStatus>;
      log: (after: number | undefined, id: string) => DatasetLog | null | Error | Promise<DatasetLog | null>;
    };
  }

  async function build(options: { withStatus?: boolean } = {}): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment', sharedUri: 'inmemory://shared-a' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    h.datasets.track({ ...(await h.datasets.get('ds-a')), syncState: 'synced' });
    h.datasets.track({ ...(await h.datasets.get('ds-b')), syncState: 'local' });
    vi.useFakeTimers({ now: NOW });
    const statusReads: string[] = [];
    const logReads: Built['logReads'] = [];
    const answer: Built['answer'] = {
      status: status(),
      log: (after, id) => ({
        lines: [{ seq: (after ?? 0) + 1, at: NOW, level: 'info', text: `${id} line ${(after ?? 0) + 1}` }],
        next: (after ?? 0) + 1,
        dropped: false,
      }),
    };
    const lifecycle: DatasetLifecyclePort =
      options.withStatus === false
        ? h.ports.lifecycle
        : {
            ...h.ports.lifecycle,
            status: (id) => {
              statusReads.push(id);
              const next = answer.status;
              if (next instanceof Error) return Promise.reject(next);
              return Promise.resolve(next).then((read) => ({ ...read, id }));
            },
            languageLog: (id, opts) => {
              logReads.push({ id, ...opts });
              const next = answer.log(opts?.after, id);
              return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
            },
          };
    const { reactivity } = h;
    let members!: SpaceStatusMembers;
    let openSettingsFor!: (id: string | null) => void;
    let openSettingsView!: (open: boolean) => void;
    disposers.push(
      reactivity.root(() => {
        const [settingsFor, setSettingsFor] = reactivity.signal<string | null>(null);
        const [viewOpen, setViewOpen] = reactivity.signal(false);
        openSettingsFor = setSettingsFor;
        openSettingsView = setViewOpen;
        members = createSpaceStatus({
          ...h.ctx,
          sessionStore: { ...h.ctx.sessionStore, lifecycle: () => lifecycle },
          // One signal stands for whichever surface is open.
          settingsOpenFor: settingsFor,
          panelInSight: () => true,
          settingsViewOpen: viewOpen,
        }).members;
      }),
    );
    return { h, members, statusReads, logReads, openSettingsFor, openSettingsView, answer };
  }

  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  /** The settings go from `from` to `to`, and the Status section drawn for one is drawn for the other. */
  const walk = (built: Awaited<ReturnType<typeof build>>, from: string, to: string) => {
    built.openSettingsFor(to);
    built.members.unwatchSpaceStatus(from, 'panel');
    built.members.watchSpaceStatus(to, 'panel');
  };

  it('reads nothing until a Status section opens', async () => {
    const { members, statusReads, logReads } = await build();
    await tick(60_000);

    expect(statusReads).toEqual([]);
    expect(logReads).toEqual([]);
    expect(members.spaceStatus().phase).toBe('off');
  });

  it('says a space that does not sync is only on this device, with no light', async () => {
    const { members, openSettingsFor, answer } = await build();
    answer.status = status({ state: 'local' });
    openSettingsFor('ds-b');
    members.watchSpaceStatus('ds-b', 'panel');
    await tick();

    expect(members.spaceStatus()).toMatchObject({ phase: 'ready', state: 'Only on this device', light: '' });
    expect(members.spaceSync()['ds-b']).toBeUndefined();
  });

  it('reads the open space every 5 seconds, and stops when its settings close', async () => {
    const { members, statusReads, openSettingsFor } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    expect(statusReads).toEqual(['ds-a']);
    expect(members.spaceStatus()).toMatchObject({ phase: 'ready', state: 'Synced', light: 'synced' });
    expect(members.spaceStatus().groups[0].rows[0]).toEqual({ label: 'Last sync', value: '12 s ago' });

    await tick(5_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);

    // The panel closes, and its Status section goes with it.
    openSettingsFor(null);
    members.unwatchSpaceStatus('ds-a', 'panel');
    await tick(20_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);
    expect(members.spaceStatus().phase).toBe('off');

    // Opening the settings again starts nothing until the section is drawn.
    openSettingsFor('ds-a');
    await tick(10_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);
  });

  it('ignores a watch for a space whose settings are not open', async () => {
    const { members, statusReads, openSettingsFor } = await build();
    openSettingsFor('ds-b');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick(10_000);

    expect(statusReads).toEqual([]);
  });

  it('reads again only once the last read answered, and drops an answer that comes after its section closed', async () => {
    const { members, statusReads, openSettingsFor, answer } = await build();
    let answerFirst!: (read: DatasetStatus) => void;
    answer.status = new Promise<DatasetStatus>((resolve) => (answerFirst = resolve));
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    // A read slower than the interval is not overlapped by the next one.
    await tick(15_000);
    expect(statusReads).toEqual(['ds-a']);

    answer.status = status();
    answerFirst(status());
    await tick();
    expect(members.spaceStatus().phase).toBe('ready');
    await tick(5_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);

    // Closed while a read is out: what it answers later changes nothing.
    let answerLate!: (read: DatasetStatus) => void;
    answer.status = new Promise<DatasetStatus>((resolve) => (answerLate = resolve));
    await tick(5_000);
    expect(statusReads).toHaveLength(3);
    openSettingsFor(null);
    answerLate(status({ outbound: { queuedDiffs: 3, queuedBytes: 900, parkedDiffs: 0 } }));
    await tick(20_000);

    expect(statusReads).toHaveLength(3);
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'synced', label: 'Synced' });
  });

  it('moves with the section to another space, and never shows or copies the last one’s log', async () => {
    const built = await build();
    const { h, members, statusReads, logReads, openSettingsFor } = built;
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    members.followSpaceLog(false);
    expect(members.spaceLog().text).toMatch(/ds-a line 1$/);

    // The docked panel stays on Status as you walk to another space. Before its section is drawn
    // there, nothing of the last one shows.
    openSettingsFor('ds-b');
    expect(members.spaceLog().text).toBe('');
    expect(members.spaceLog().available).toBe(false);
    await members.copySpaceLog();
    expect(h.platform.copied).toEqual([]);
    walk(built, 'ds-a', 'ds-b');

    await tick();
    expect(statusReads).toEqual(['ds-a', 'ds-b']);
    expect(members.spaceStatus().phase).toBe('ready');
    // Another space is followed afresh, from its own first line.
    expect(members.spaceLog().following).toBe(true);
    expect(logReads.at(-1)).toEqual({ id: 'ds-b', after: undefined, minLevel: 'info' });
    expect(members.spaceLog()).toMatchObject({
      available: true,
      text: expect.stringMatching(/^\S+ INFO  ds-b line 1$/),
    });

    await tick(5_000);
    expect(statusReads).toEqual(['ds-a', 'ds-b', 'ds-b']);
  });

  it('reads the Settings page’s space while it covers a docked panel, then the panel’s again', async () => {
    const { members, statusReads, logReads, openSettingsFor, answer } = await build();
    answer.log = (_after, id) => (id === 'ds-b' ? null : { lines: [], next: 0, dropped: false });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    // The page opens over the panel: nothing is read until its own Status section is drawn.
    openSettingsFor('ds-b');
    await tick(10_000);
    expect(statusReads).toEqual(['ds-a']);
    expect(members.spaceStatus().phase).toBe('off');
    members.watchSpaceStatus('ds-b', 'page');
    await tick();
    expect(statusReads).toEqual(['ds-a', 'ds-b']);
    expect(members.spaceLog().available).toBe(false);

    // The page closes. The panel's section is still drawn, and its log is asked for again.
    openSettingsFor('ds-a');
    members.unwatchSpaceStatus('ds-b', 'page');
    await tick();
    expect(statusReads).toEqual(['ds-a', 'ds-b', 'ds-a']);
    expect(logReads.map((r) => r.id)).toEqual(['ds-a', 'ds-b', 'ds-a']);
    expect(members.spaceLog().available).toBe(true);
  });

  it('keeps reading while another section still holds the same space', async () => {
    const { members, statusReads, openSettingsFor } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    members.unwatchSpaceStatus('ds-a', 'panel');
    await tick(5_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);

    members.unwatchSpaceStatus('ds-a', 'panel');
    await tick(10_000);
    expect(statusReads).toEqual(['ds-a', 'ds-a']);
    expect(members.spaceStatus().phase).toBe('off');
  });

  it('stops when the settings go to no space, and starts nothing for the next one', async () => {
    const { members, statusReads, logReads, openSettingsFor } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    // The panel draws its "open a space" note, so the Status tab is gone with it.
    openSettingsFor(null);
    openSettingsFor('ds-b');
    await tick(10_000);

    expect(statusReads).toEqual(['ds-a']);
    expect(logReads.map((r) => r.id)).toEqual(['ds-a']);
    expect(members.spaceStatus().phase).toBe('off');
    expect(members.spaceLog().text).toBe('');
  });

  it('says a failed read, keeping what an earlier one read', async () => {
    const { members, openSettingsFor, answer } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    answer.status = new Error('not found');
    await tick(5_000);

    expect(members.spaceStatus().phase).toBe('failed');
    expect(members.spaceStatus().groups.length).toBeGreaterThan(0);
  });

  it('says status is not available on a backend whose spaces never sync', async () => {
    const { members, openSettingsFor } = await build({ withStatus: false });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    expect(members.spaceStatus().phase).toBe('unavailable');
    expect(members.spaceLog().available).toBe(false);
  });

  it('follows the log every 2 seconds from where it left off, pauses, and starts again for another level', async () => {
    const { members, logReads, openSettingsFor } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    await tick(2_000);

    expect(logReads).toEqual([
      { id: 'ds-a', after: undefined, minLevel: 'info' },
      { id: 'ds-a', after: 1, minLevel: 'info' },
    ]);
    expect(members.spaceLog().text.split('\n')).toHaveLength(2);

    members.followSpaceLog(false);
    await tick(10_000);
    expect(logReads).toHaveLength(2);
    expect(members.spaceLog().following).toBe(false);

    members.followSpaceLog(true);
    await tick();
    expect(logReads[2]).toEqual({ id: 'ds-a', after: 2, minLevel: 'info' });

    members.setSpaceLogLevel('nonsense');
    expect(members.spaceLog().level).toBe('info');
    members.setSpaceLogLevel('warn');
    await tick();
    expect(logReads[3]).toEqual({ id: 'ds-a', after: undefined, minLevel: 'warn' });
    expect(members.spaceLog().text.split('\n')).toHaveLength(1);
  });

  it('offers the log once a read answers, and hides it when the backend refuses it', async () => {
    const { h, members, logReads, openSettingsFor, answer } = await build();
    answer.log = () => null;
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    expect(members.spaceLog().available).toBe(false);
    await tick();

    expect(members.spaceLog().available).toBe(false);
    // Refused once is refused for this watch: no more reads, and nothing said.
    await tick(10_000);
    expect(logReads).toHaveLength(1);
    expect(h.toasts.said).toEqual([]);
    expect(members.spaceStatus().phase).toBe('ready');

    // Another level is no way around it; a new watch asks again.
    members.setSpaceLogLevel('warn');
    await tick();
    expect(logReads).toHaveLength(1);
    answer.log = () => ({ lines: [], next: 0, dropped: false });
    members.unwatchSpaceStatus('ds-a', 'panel');
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    expect(logReads).toHaveLength(2);
    expect(members.spaceLog().available).toBe(true);
  });

  it('keeps offering the log while its reads fail, and tries again', async () => {
    const { members, logReads, openSettingsFor, answer } = await build();
    answer.log = () => new Error('executor restarting');
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    await tick(2_000);

    expect(members.spaceLog().available).toBe(true);
    expect(logReads).toHaveLength(2);
  });

  it('says when lines were dropped', async () => {
    const { members, openSettingsFor, answer } = await build();
    answer.log = () => ({ lines: [], next: 9, dropped: true });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    expect(members.spaceLog().dropped).toBe(true);
  });

  it('keeps the newest 2,000 lines, and says the older ones were dropped', async () => {
    const { members, openSettingsFor, answer } = await build();
    answer.log = (after = 0) => ({
      lines: Array.from({ length: 1_500 }, (_, i) => ({
        seq: after + i + 1,
        at: NOW,
        level: 'info' as const,
        text: `line ${after + i + 1}`,
      })),
      next: after + 1_500,
      dropped: false,
    });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    expect(members.spaceLog().dropped).toBe(false);

    await tick(2_000);
    const lines = members.spaceLog().text.split('\n');
    expect(lines).toHaveLength(2_000);
    expect(lines[0]).toMatch(/ line 1001$/);
    expect(lines.at(-1)).toMatch(/ line 3000$/);
    expect(members.spaceLog().dropped).toBe(true);
  });

  it('keeps no more of the log than the backend’s ring holds, 512 KiB of text, dropping the oldest lines', async () => {
    const { members, openSettingsFor, answer } = await build();
    // 'é' is two bytes: each line is 100 KiB of text, as the ring counts it.
    const big = 'é'.repeat(51_200);
    answer.log = (after = 0) => ({
      lines: [1, 2, 3].map((i) => ({ seq: after + i, at: NOW, level: 'info' as const, text: `${after + i} ${big}` })),
      next: after + 3,
      dropped: false,
    });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    expect(members.spaceLog().dropped).toBe(false);

    await tick(2_000);
    const lines = members.spaceLog().text.split('\n');
    // Six lines of a little over 100 KiB each: five fit, so the oldest goes.
    expect(lines.map((line) => line.split(' ')[3])).toEqual(['2', '3', '4', '5', '6']);
    expect(members.spaceLog().dropped).toBe(true);
  });

  it('keeps one line longer than the whole budget, as the newest there is', async () => {
    const { members, openSettingsFor, answer } = await build();
    answer.log = () => ({
      lines: [
        { seq: 1, at: NOW, level: 'info', text: 'short' },
        { seq: 2, at: NOW, level: 'error', text: 'x'.repeat(600 * 1024) },
      ],
      next: 2,
      dropped: false,
    });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();

    expect(members.spaceLog().text).toMatch(/^\S+ ERROR x+$/);
    expect(members.spaceLog().dropped).toBe(true);
  });

  it('leaves the log as it is when a read brings nothing new', async () => {
    const { members, logReads, openSettingsFor, answer } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    const before = members.spaceLog();

    answer.log = (after = 0) => ({ lines: [], next: after + 5, dropped: false });
    await tick(2_000);
    expect(members.spaceLog()).toBe(before);

    // Where the next read carries on from still moves.
    await tick(2_000);
    expect(logReads.map((r) => r.after)).toEqual([undefined, 1, 6]);
  });

  it('copies the log to the clipboard', async () => {
    const { h, members, openSettingsFor } = await build();
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    await members.copySpaceLog();

    expect(h.platform.copied).toEqual([members.spaceLog().text]);
    expect(h.toasts.said).toEqual(['success: Log copied']);
  });

  it('lights each shared space from its state, and the space on screen from its status while Settings is open', async () => {
    const { h, members, statusReads, openSettingsView, answer } = await build();
    expect(members.spaceSync()).toEqual({ 'ds-a': { light: 'synced', label: 'Synced' } });

    answer.status = status({ outbound: { queuedDiffs: 3, queuedBytes: 900, parkedDiffs: 0 } });
    h.datasets.show('ds-a');
    openSettingsView(true);
    await tick();
    expect(statusReads).toEqual(['ds-a']);
    expect(members.spaceSync()).toEqual({ 'ds-a': { light: 'waiting', label: 'Syncing' } });

    // Every 30 seconds, not every 5: nobody is looking at its figures.
    await tick(29_000);
    expect(statusReads).toHaveLength(1);
    await tick(1_000);
    expect(statusReads).toHaveLength(2);

    h.datasets.track({ ...(await h.datasets.get('ds-a')), syncState: 'failed' });
    expect(members.spaceSync()).toEqual({ 'ds-a': { light: 'failed', label: "Can't sync" } });

    openSettingsView(false);
    await tick(60_000);
    expect(statusReads).toHaveLength(2);
  });

  it('lights a space from a status read only while that read is current', async () => {
    const { h, members, openSettingsFor, openSettingsView, answer } = await build();
    answer.status = status({ outbound: { queuedDiffs: 3, queuedBytes: 900, parkedDiffs: 0 } });
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    // While the Status section is open, the changes it read as waiting keep the light amber.
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'waiting', label: 'Syncing' });

    // The settings close; sync then sends the changes, and the dataset says it is synced again.
    openSettingsFor(null);
    h.datasets.track({ ...(await h.datasets.get('ds-a')), syncState: 'syncing' });
    h.datasets.track({ ...(await h.datasets.get('ds-a')), syncState: 'synced' });
    await tick(60_000);
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'synced', label: 'Synced' });

    // The same for the space on screen, read while Settings shows its light.
    h.datasets.show('ds-a');
    openSettingsView(true);
    await tick();
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'waiting', label: 'Syncing' });
    openSettingsView(false);
    await tick(60_000);
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'synced', label: 'Synced' });
  });

  it('drops a late answer for the space the watch left, of its status and of its log', async () => {
    const built = await build();
    const { members, statusReads, logReads, openSettingsFor, answer } = built;
    let answerA!: (read: DatasetStatus) => void;
    let answerALog!: (log: DatasetLog) => void;
    answer.status = new Promise<DatasetStatus>((resolve) => (answerA = resolve));
    answer.log = () => new Promise<DatasetLog>((resolve) => (answerALog = resolve));
    openSettingsFor('ds-a');
    members.watchSpaceStatus('ds-a', 'panel');
    await tick();
    expect(statusReads).toEqual(['ds-a']);
    expect(logReads.map((r) => r.id)).toEqual(['ds-a']);

    // The settings move to ds-b while the reads of ds-a are out.
    answer.status = status({ sharedWith: 2 });
    answer.log = (_after, id) => ({
      lines: [{ seq: 1, at: NOW, level: 'info', text: `${id} line 1` }],
      next: 1,
      dropped: false,
    });
    walk(built, 'ds-a', 'ds-b');
    await tick();
    expect(statusReads).toEqual(['ds-a', 'ds-b']);
    expect(logReads.map((r) => r.id)).toEqual(['ds-a', 'ds-b']);

    // ds-a answers late, with changes waiting and another count of accounts: none of it is used.
    answerA(status({ sharedWith: 7, outbound: { queuedDiffs: 3, queuedBytes: 900, parkedDiffs: 0 } }));
    answerALog({ lines: [{ seq: 1, at: NOW, level: 'error', text: 'ds-a late' }], next: 1, dropped: false });
    await tick();

    const rows = members.spaceStatus().groups.flatMap((g) => g.rows);
    expect(rows).toContainEqual({ label: 'Accounts on this computer', value: '2' });
    expect(rows).not.toContainEqual({ label: 'Accounts on this computer', value: '7' });
    expect(members.spaceSync()['ds-a']).toEqual({ light: 'synced', label: 'Synced' });
    expect(members.spaceLog().text).toMatch(/^\S+ INFO  ds-b line 1$/);
  });
});
