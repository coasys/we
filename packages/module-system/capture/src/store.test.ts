/**
 * The store end to end, with the browser replaced: a MediaRecorder that hands out a chunk when told,
 * a clock and an interval the test moves, and kernels that write down what they were asked.
 */
import { type FilePayload, markAction, markState } from '@we/module-shared';
import { buildStore, fakeDeps } from '@we/module-testing';
import { describe, expect, it, vi } from 'vitest';

import { captureModule } from './index';
import { memoryStorage } from './outbox';
import { createCaptureStore, kindOf, recordFor } from './store';

class FakeRecorder {
  static last: FakeRecorder | null = null;
  static isTypeSupported = (t: string) => t === 'audio/webm;codecs=opus';
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: ((e: unknown) => void) | null = null;
  constructor() {
    FakeRecorder.last = this;
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.onstop?.(new Event('stop'));
  }
  speak(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
}

function setup(opts: { online?: boolean } = {}) {
  let clock = 1_000;
  let tick: (() => void) | null = null;
  const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
  const stored: FilePayload[] = [];
  const created: { entity: string; fields: Record<string, unknown>; options: unknown }[] = [];
  const updated: unknown[][] = [];
  const kernels = {
    media: {
      getUserMedia: vi.fn(async () => stream),
      getDisplayMedia: vi.fn(),
      enumerateDevices: vi.fn(async () => []),
      onDeviceChange: vi.fn(),
    },
    files: {
      store: vi.fn(async (file: FilePayload) => {
        stored.push(file);
        return `file://${stored.length}`;
      }),
      fetch: vi.fn(async () => null),
    },
    records: {
      create: vi.fn(async (entity: string, fields: Record<string, unknown>, options: unknown) => {
        created.push({ entity, fields, options });
        return `rec-${created.length}`;
      }),
      update: vi.fn(async (...args: unknown[]) => void updated.push(args)),
    },
  };
  let n = 0;
  const store = createCaptureStore(
    fakeDeps({ state: markState, action: markAction, kernels: kernels as never, datasetUri: () => 'space-1' }),
    {
      storage: memoryStorage(),
      online: () => opts.online ?? true,
      newId: () => `id-${++n}`,
      env: {
        MediaRecorder: FakeRecorder as unknown as typeof MediaRecorder,
        now: () => clock,
        setInterval: ((fn: () => void) => {
          tick = fn;
          return 1;
        }) as unknown as typeof setInterval,
        clearInterval: (() => (tick = null)) as unknown as typeof clearInterval,
      },
    },
  );
  const advance = (ms: number) => {
    clock += ms;
    tick?.();
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { store, kernels, stored, created, updated, advance, settle };
}

describe('capture store', () => {
  it('records, sends, and makes the record the template asked for, in the space it was recorded in', async () => {
    const { store, stored, created, advance, settle } = setup();
    await store.start({
      submit: { parent: { id: 'thread-1', relation: 'children' }, fields: { title: 'A voice note' } },
    });
    expect(store.recording()).toBe(true);
    FakeRecorder.last!.speak('hello ');
    advance(2_500);
    FakeRecorder.last!.speak('there');
    expect(store.elapsedMs()).toBe(2_500);

    await store.send();
    await settle();
    expect(store.recording()).toBe(false);
    expect(stored).toHaveLength(1);
    expect(atob(stored[0].dataBase64)).toBe('hello there');
    expect(stored[0].mimeType).toBe('audio/webm');
    expect(created).toEqual([
      {
        entity: 'AudioBlock',
        fields: { title: 'A voice note', duration: 3, audioUrl: 'file://1' },
        options: { dataset: 'space-1', parent: { id: 'thread-1', relation: 'children' } },
      },
    ]);
    expect(store.items()[0]).toMatchObject({ status: 'landed', recordId: 'rec-1', kind: 'voice' });
  });

  it('keeps nothing when cancelled, or when the press was too short to be a sentence', async () => {
    const { store, stored, advance } = setup();
    await store.start();
    advance(5_000);
    await store.cancel();
    expect(store.items()).toEqual([]);

    await store.start();
    advance(200);
    await store.send();
    expect(store.items()).toEqual([]);
    expect(store.error()).toMatch(/Hold to speak/);
    expect(stored).toEqual([]);
  });

  it('counts the laps of a moment, and stops at the longest a recording may be', async () => {
    const { store, advance, settle, created } = setup();
    await store.start({ momentMs: 90_000, maxMs: 180_000 });
    FakeRecorder.last!.speak('a long story');
    advance(100_000);
    expect(store.laps()).toBe(1);
    expect(store.lapProgress()).toBeCloseTo(10 / 90);
    advance(80_000);
    await settle();
    await settle();
    expect(store.recording()).toBe(false);
    expect(created).toHaveLength(1);
  });

  it('locks: starting locked, or locking while it runs', async () => {
    const { store } = setup();
    await store.start({ locked: true });
    expect(store.locked()).toBe(true);
    await store.cancel();
    await store.start();
    expect(store.locked()).toBe(false);
    store.lock();
    expect(store.locked()).toBe(true);
  });

  it('a press that ends before the microphone is ready keeps nothing, and says it is ready now', async () => {
    const { store, kernels } = setup();
    let allow: () => void = () => {};
    kernels.media.getUserMedia.mockImplementationOnce(
      () => new Promise((resolve) => (allow = () => resolve({ getTracks: () => [] } as unknown as MediaStream))),
    );
    const starting = store.start();
    const sent = store.send();
    allow();
    expect(await starting).toBe(true);
    expect(await sent).toBeNull();
    expect(store.recording()).toBe(false);
    expect(store.items()).toEqual([]);
    expect(store.error()).toMatch(/Ready/);
  });

  it('says why when the microphone is refused', async () => {
    const { store, kernels } = setup();
    kernels.media.getUserMedia.mockRejectedValueOnce(new Error('NotAllowedError'));
    expect(await store.start()).toBe(false);
    expect(store.error()).toMatch(/microphone/);
    expect(store.recording()).toBe(false);
  });

  it('attaches a bar files event, a photo kept as an image and a film as a file', async () => {
    const { store, created, settle } = setup();
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xda])], 'IMG_1.jpg', {
      type: 'image/jpeg',
      lastModified: 0,
    });
    const film = new File(['film'], 'clip.mp4', { type: 'video/mp4' });
    await store.attach({ files: [photo, film] }, { submit: { topLevel: true } });
    await settle();
    expect(created.map((c) => [c.entity, Object.keys(c.fields).sort()])).toEqual([
      ['ImageBlock', ['src']],
      ['FileBlock', ['name', 'url']],
    ]);
    expect(created[0].options).toEqual({ dataset: 'space-1', topLevel: true });
  });

  it('writes the address into a record that exists, when asked to', async () => {
    const { store, updated, created, settle } = setup();
    await store.attach([new File(['p'], 'me.png', { type: 'image/png' })], {
      submit: { update: { entity: 'Profile', id: 'p1', field: 'picture' } },
    });
    await settle();
    expect(created).toEqual([]);
    expect(updated).toEqual([['Profile', 'p1', { picture: 'file://1' }, { dataset: 'space-1' }]]);
  });

  it('waits offline, and the items say so', async () => {
    const { store, stored } = setup({ online: false });
    await store.attach([new File(['x'], 'note.txt', { type: 'text/plain' })]);
    expect(stored).toEqual([]);
    expect(store.waiting()).toBe(1);
    expect(store.items()[0]).toMatchObject({ status: 'queued', kind: 'file' });
  });
});

describe('the module', () => {
  it('reaches only the kernels it named', () => {
    const store = buildStore(
      captureModule,
      fakeDeps({ kernels: { media: {}, files: {}, records: {}, call: {} } as never }),
    );
    expect(store).toHaveProperty('start');
  });
});

describe('kindOf and recordFor', () => {
  it('reads a kind from the type, or the name when a phone left the type out', () => {
    expect(kindOf({ type: '', name: 'IMG.HEIC' })).toBe('photo');
    expect(kindOf({ type: 'audio/mpeg' })).toBe('audio');
    expect(kindOf({ type: 'application/pdf' })).toBe('file');
  });

  it('lets the template choose the entity and the field', () => {
    const r = recordFor({
      id: 'a',
      kind: 'voice',
      mime: 'audio/webm',
      name: 'v',
      size: 1,
      createdAt: 0,
      status: 'uploading',
      progress: 0,
      address: 'file://a',
      submit: { entity: 'Zome', fileField: 'recording', fields: { written: false } },
    });
    expect(r).toEqual({ entity: 'Zome', fields: { written: false, recording: 'file://a' } });
  });
});
