/**
 * The outbox's promise is that nothing captured is lost before the backend has it. Each test breaks
 * that promise a different way — a reload mid-recording, a reload mid-send, a failed upload, storage
 * that will not take the file — and checks the item is still there, in the right state, and sends
 * exactly once.
 */
import { describe, expect, it, vi } from 'vitest';

import { createOutbox, memoryStorage, type OutboxItem, type OutboxSender, type OutboxStorage } from './outbox';

const item = (id: string, patch: Partial<OutboxItem> = {}): OutboxItem => ({
  id,
  kind: 'voice',
  mime: 'audio/webm',
  name: `${id}.webm`,
  size: 0,
  createdAt: 1,
  status: 'queued',
  progress: 0,
  ...patch,
});

function sender(overrides: Partial<OutboxSender> = {}) {
  const uploads: string[] = [];
  const lands: string[] = [];
  return {
    uploads,
    lands,
    sender: {
      upload: vi.fn(async (i: OutboxItem) => {
        uploads.push(i.id);
        return `file://${i.id}`;
      }),
      land: vi.fn(async (i: OutboxItem) => {
        lands.push(i.id);
        return `rec-${i.id}`;
      }),
      ...overrides,
    } satisfies OutboxSender,
  };
}

function open(storage: OutboxStorage, s: OutboxSender, canSend = () => true) {
  let latest: OutboxItem[] = [];
  const outbox = createOutbox({ storage, sender: s, canSend, onChange: (items) => (latest = items) });
  return { outbox, latest: () => latest };
}

describe('outbox', () => {
  it('sends a queued item, makes its record, and lets the device storage go', async () => {
    const storage = memoryStorage();
    const s = sender();
    const { outbox, latest } = open(storage, s.sender);
    await outbox.add(item('a'), [new Blob(['hello'])]);
    await outbox.flush();

    expect(s.uploads).toEqual(['a']);
    expect(s.lands).toEqual(['a']);
    expect(latest()[0]).toMatchObject({
      status: 'landed',
      progress: 1,
      address: 'file://a',
      recordId: 'rec-a',
      size: 5,
    });
    expect(await storage.items()).toEqual([]);
    expect(await storage.bytes('a')).toBeUndefined();
  });

  it('keeps a recording the page closed on as a draft, and sends it only when asked', async () => {
    const storage = memoryStorage();
    const first = open(storage, sender().sender);
    await first.outbox.add(item('r', { status: 'recording' }), []);
    await first.outbox.keep('r', [new Blob(['half a sentence'])], { durationMs: 4000 });

    // The page reloads: a new outbox over the same storage.
    const s = sender();
    const second = open(storage, s.sender);
    await second.outbox.open();
    await second.outbox.flush();
    expect(second.latest()[0]).toMatchObject({ id: 'r', status: 'draft', durationMs: 4000 });
    expect(s.uploads).toEqual([]);

    await second.outbox.send('r');
    expect(s.uploads).toEqual(['r']);
    expect(second.latest()[0].status).toBe('landed');
  });

  it('after a reload between upload and record, makes the record without uploading again', async () => {
    const storage = memoryStorage();
    // The first page uploaded, and went away before the record was made.
    await storage.put(item('u', { status: 'uploading', address: 'file://u' }));
    await storage.putBytes('u', [new Blob(['x'])]);

    const s = sender();
    const { outbox, latest } = open(storage, s.sender);
    await outbox.open();
    await outbox.flush();
    expect(s.uploads).toEqual([]);
    expect(s.lands).toEqual(['u']);
    expect(latest()[0]).toMatchObject({ status: 'landed', recordId: 'rec-u' });
  });

  it('keeps a failure with its reason, and sends it again when tried', async () => {
    const storage = memoryStorage();
    let fail = true;
    const s = sender({
      upload: async (i) => {
        if (fail) throw new Error('offline');
        return `file://${i.id}`;
      },
    });
    const { outbox, latest } = open(storage, s.sender);
    await outbox.add(item('f'), [new Blob(['y'])]);
    await outbox.flush();
    expect(latest()[0]).toMatchObject({ status: 'failed', error: 'offline' });
    expect((await storage.items())[0].status).toBe('failed');

    fail = false;
    await outbox.flush();
    expect(latest()[0].status).toBe('landed');
  });

  it('waits while sending cannot be tried, and goes when it can', async () => {
    let online = false;
    const s = sender();
    const { outbox, latest } = open(memoryStorage(), s.sender, () => online);
    await outbox.add(item('w'), [new Blob(['z'])]);
    await outbox.flush();
    expect(latest()[0].status).toBe('queued');
    online = true;
    await outbox.flush();
    expect(latest()[0].status).toBe('landed');
  });

  it('never sends one item twice at once', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const s = sender({
      upload: vi.fn(async (i: OutboxItem) => {
        await gate;
        return `file://${i.id}`;
      }),
    });
    const { outbox } = open(memoryStorage(), s.sender);
    await outbox.add(item('once'), [new Blob(['1'])]);
    const both = Promise.all([outbox.flush(), outbox.flush(), outbox.send('once')]);
    release();
    await both;
    expect(s.sender.upload).toHaveBeenCalledTimes(1);
  });

  it('sends from memory what the device storage would not take', async () => {
    const full: OutboxStorage = {
      ...memoryStorage(),
      putBytes: async () => {
        throw new Error('QuotaExceededError');
      },
    };
    const s = sender();
    const { outbox, latest } = open(full, s.sender);
    await outbox.add(item('big', { kind: 'file' }), [new Blob(['lots'])]);
    await outbox.flush();
    expect(s.uploads).toEqual(['big']);
    expect(latest()[0].status).toBe('landed');
  });

  it('a discarded item is gone from the list and the device', async () => {
    const storage = memoryStorage();
    const { outbox, latest } = open(storage, sender().sender, () => false);
    await outbox.add(item('d', { status: 'draft' }), [new Blob(['q'])]);
    await outbox.discard('d');
    expect(latest()).toEqual([]);
    expect(await storage.items()).toEqual([]);
  });
});
