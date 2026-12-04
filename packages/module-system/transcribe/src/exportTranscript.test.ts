/**
 * The transcript export: a call's lines read through the records kernel, in the order they were
 * said, each named by the host's identities or by DID where nobody has a name, handed to the host's
 * save — named before anything is gathered — and what the save came to said once.
 */
import type { ModuleFile, ModuleSaveOutcome, ModuleStoreDeps, RecordQuery, RecordsKernel } from '@we/module-shared';
import { describe, expect, it, vi } from 'vitest';

import { createTranscriptExport, transcriptFileName } from './exportTranscript';

const ANNA = 'did:key:anna';
const NAMELESS = 'did:key:nameless';

interface Rig {
  run: (callId: string) => Promise<void>;
  saved: { name: string; type: string; text: string | null }[];
  said: string[];
  fetched: string[];
  asked: { entity: string; query?: RecordQuery }[];
}

function rig(
  options: {
    lines?: Record<string, unknown>[];
    outcome?: ModuleSaveOutcome;
    fails?: boolean;
    saveFile?: boolean;
  } = {},
): Rig {
  const saved: Rig['saved'] = [];
  const said: string[] = [];
  const fetched: string[] = [];
  const asked: Rig['asked'] = [];
  const names = new Map<string, string>();
  const find = (entity: string, query?: RecordQuery) => {
    asked.push({ entity, query });
    if (options.fails) return Promise.reject(new Error('backend unreachable'));
    if (entity === 'CollectionBlock') return Promise.resolve([{ id: 'call-1', title: 'Planting / beans' }]);
    return Promise.resolve(options.lines ?? []);
  };
  const deps: Pick<ModuleStoreDeps, 'kernels' | 'identities' | 'notify' | 'saveFile'> = {
    kernels: { records: { find } as unknown as RecordsKernel },
    identities: {
      get: (did) => (names.has(did) ? { name: names.get(did) } : undefined),
      // Anna's profile arrives when asked for, as the cache fills on a fetch.
      fetch: async (did) => {
        fetched.push(did);
        if (did === ANNA) names.set(ANNA, 'Anna');
        if (did === NAMELESS) names.set(NAMELESS, 'Anonymous');
      },
    },
    notify: (tone, message) => said.push(`${tone}: ${message}`),
    ...(options.saveFile === false
      ? {}
      : {
          saveFile: async (file: ModuleFile) => {
            const text = await file.content();
            if (text === null) return 'empty';
            saved.push({ name: file.name, type: file.type, text });
            return options.outcome ?? 'saved';
          },
        }),
  };
  return { run: createTranscriptExport(deps), saved, said, fetched, asked };
}

const LINES = [
  { id: 'b', text: 'Yes, on Friday.', author: NAMELESS, createdAt: 2_000, source: 'typed' },
  {
    id: 'a',
    text: 'Shall we plant the beans?',
    author: ANNA,
    createdAt: 1_000,
    source: 'spoken',
    thread: [{ id: 'r', text: 'Agreed.', author: ANNA, createdAt: 3_000, source: 'spoken' }],
  },
  { id: 'c', text: 'A summary nobody spoke.', author: 'did:key:bot', createdAt: 1_500 },
];

describe('exporting a call’s transcript', () => {
  it('writes the lines and their replies in the order said, each by name or by DID, and says it did', async () => {
    const { run, saved, said, fetched, asked } = rig({ lines: LINES });
    await run('call-1');
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toMatch(/^Planting-beans-.*\.txt$/);
    expect(saved[0].type).toBe('text/plain;charset=utf-8');
    const lines = (saved[0].text ?? '').trim().split('\n');
    expect(lines).toEqual([
      `Anna, ${new Date(1_000).toISOString()}: Shall we plant the beans?`,
      // Somebody with no name: the DID, never the placeholder, since in a file the label is all there is.
      `${NAMELESS}, ${new Date(2_000).toISOString()} (typed): Yes, on Friday.`,
      `Anna, ${new Date(3_000).toISOString()}: Agreed.`,
    ]);
    expect(new Set(fetched)).toEqual(new Set([ANNA, NAMELESS]));
    // The call's own lines, each with its thread, by containment.
    expect(asked.find((a) => a.entity === 'TextBlock')?.query).toEqual({ within: 'call-1', include: { thread: true } });
    expect(said).toEqual(['success: Transcript exported.']);
  });

  it('writes nothing for a call with no lines, and says why', async () => {
    const { run, saved, said } = rig({ lines: [] });
    await run('call-1');
    expect(saved).toEqual([]);
    expect(said).toEqual(['warning: This call has no transcript to export.']);
  });

  it('says nothing when the save is cancelled or handed to the browser', async () => {
    for (const outcome of ['cancelled', 'downloaded'] as const) {
      const { run, said } = rig({ lines: LINES, outcome });
      await run('call-1');
      expect(said).toEqual([]);
    }
  });

  it('does nothing for no call, or on a host with nowhere to save', async () => {
    const none = rig({ lines: LINES });
    await none.run('');
    const nowhere = rig({ lines: LINES, saveFile: false });
    await nowhere.run('call-1');
    expect([...none.asked, ...nowhere.asked]).toEqual([]);
    expect([...none.said, ...nowhere.said]).toEqual([]);
  });

  it('tells the person when the call cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { run, said } = rig({ fails: true });
    await run('call-1');
    expect(said).toEqual(['error: Could not export the transcript.']);
  });

  it('names the file by the call’s title, without its punctuation, stamped', () => {
    const at = new Date('2026-09-14T12:00:00.000Z');
    expect(transcriptFileName('Planting / beans!', at)).toBe('Planting-beans-2026-09-14T12-00-00-000Z.txt');
    expect(transcriptFileName('', at)).toBe('call-transcript-2026-09-14T12-00-00-000Z.txt');
  });
});
