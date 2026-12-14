/**
 * The capture store: one recording at a time, and the outbox everything captured waits in.
 *
 * What a template reaches is `modules.capture.*` — the state a capture bar draws (recording, elapsed,
 * level, the laps of a moment) and the actions its events call (start, lock, send, cancel, attach).
 * The store never decides what record a capture becomes: the template says so with a
 * {@link CaptureSubmit} when it starts a recording or attaches a file, and the store makes that record
 * once the bytes have landed — through the files kernel, which is where a block's own file fields go.
 */
import type { FilesKernel, MediaKernel, ModuleStoreDeps, RecordsKernel } from '@we/module-shared';

import { readPhotoFacts } from './exif';
import {
  type CaptureKind,
  type CaptureSubmit,
  createOutbox,
  indexedDbStorage,
  memoryStorage,
  type OutboxItem,
  type OutboxStorage,
} from './outbox';
import { cleanPhoto } from './photo';
import { extensionFor, type RecorderEnvironment, type RecordingSession, startRecording } from './recorder';

/** How often a recording's bytes so far are written to the device. */
export const KEEP_EVERY_MS = 3000;
/** How many recent levels are kept for a wave to draw. */
const LEVELS = 48;
/** A recording shorter than this was a slip, not a sentence: kept as nothing. */
export const SHORTEST_MS = 600;

/** What a template passes when it starts a recording. All optional. */
export interface StartOptions {
  /** Stop and send when the recording reaches this length. */
  maxMs?: number;
  /** The length of a moment: `laps` counts how many have passed and `lapProgress` how far into this one. */
  momentMs?: number;
  /** Start already locked — hands-free, as a keyboard press does. */
  locked?: boolean;
  /** What record the recording becomes once it lands. */
  submit?: CaptureSubmit;
}

/** What a template passes when it attaches files. */
export interface AttachOptions {
  submit?: CaptureSubmit;
  /** What the files were taken as, when the bar knows (a photo, a film). Read from each file's type otherwise. */
  kind?: CaptureKind;
}

/** The outbox as a template reads it: one row per item, no bytes. */
export type CaptureItem = Pick<
  OutboxItem,
  | 'id'
  | 'kind'
  | 'name'
  | 'mime'
  | 'size'
  | 'status'
  | 'progress'
  | 'createdAt'
  | 'durationMs'
  | 'takenAt'
  | 'place'
  | 'address'
  | 'recordId'
  | 'error'
>;

export interface CaptureStoreOptions {
  storage?: OutboxStorage;
  env?: RecorderEnvironment & { setInterval?: typeof setInterval; clearInterval?: typeof clearInterval };
  /** Whether the device is online. Default `navigator.onLine`. */
  online?: () => boolean;
  newId?: () => string;
}

/** The kind a file is, from its type and name. Phones sometimes leave the type out. */
export function kindOf(file: { type: string; name?: string }): CaptureKind {
  const type = file.type || guessType(file.name ?? '');
  if (type.startsWith('image/')) return 'photo';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return 'file';
}

function guessType(name: string): string {
  if (/\.(jpe?g|png|heic|heif|webp|gif)$/i.test(name)) return 'image/jpeg';
  if (/\.(m4a|mp3|wav|aac|ogg|opus|flac)$/i.test(name)) return 'audio/mp4';
  if (/\.(mp4|mov|webm|m4v)$/i.test(name)) return 'video/mp4';
  return '';
}

/** What a capture becomes when the template names no entity, and the field its file goes in. */
const DEFAULT_ENTITY: Record<CaptureKind, { entity: string; fileField: string }> = {
  voice: { entity: 'AudioBlock', fileField: 'audioUrl' },
  audio: { entity: 'AudioBlock', fileField: 'audioUrl' },
  photo: { entity: 'ImageBlock', fileField: 'src' },
  // A VideoBlock is a link to somewhere that plays it; a film recorded here is a file.
  video: { entity: 'FileBlock', fileField: 'url' },
  file: { entity: 'FileBlock', fileField: 'url' },
};
const FILE_FIELD: Record<string, string> = {
  AudioBlock: 'audioUrl',
  ImageBlock: 'src',
  FileBlock: 'url',
  VideoBlock: 'url',
};

/** The record an item becomes: entity, and the fields with the file's address in place. */
export function recordFor(item: OutboxItem): { entity: string; fields: Record<string, unknown> } {
  const submit = item.submit ?? {};
  const fallback = DEFAULT_ENTITY[item.kind];
  const entity = submit.entity ?? fallback.entity;
  const fileField = submit.fileField ?? FILE_FIELD[entity] ?? fallback.fileField;
  const defaults: Record<string, unknown> = {};
  if (entity === 'AudioBlock') {
    defaults.title = item.name;
    if (item.durationMs) defaults.duration = Math.round(item.durationMs / 1000);
  }
  if (entity === 'FileBlock') defaults.name = item.name;
  return { entity, fields: { ...defaults, ...submit.fields, [fileField]: item.address } };
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP) binary += String.fromCharCode(...bytes.subarray(i, i + STEP));
  return btoa(binary);
}

export function createCaptureStore(deps: ModuleStoreDeps, options: CaptureStoreOptions = {}) {
  const { signal, state, action } = deps;
  const kernels = deps.kernels as { media?: MediaKernel; files?: FilesKernel; records?: RecordsKernel };
  const env: NonNullable<CaptureStoreOptions['env']> = options.env ?? globalThis;
  const every = env.setInterval ?? setInterval;
  const stopEvery = env.clearInterval ?? clearInterval;
  const online = options.online ?? (() => (globalThis as { navigator?: Navigator }).navigator?.onLine ?? true);
  const newId = options.newId ?? (() => crypto.randomUUID());

  const [recording, setRecording] = signal(false);
  const [locked, setLocked] = signal(false);
  const [elapsedMs, setElapsed] = signal(0);
  const [level, setLevel] = signal(0);
  const [levels, setLevels] = signal<number[]>([]);
  const [momentMs, setMomentMs] = signal(0);
  const [maxMs, setMaxMs] = signal(0);
  const [items, setItems] = signal<CaptureItem[]>([]);
  const [error, setError] = signal('');

  const view = (list: OutboxItem[]): CaptureItem[] =>
    list.map(
      ({
        id,
        kind,
        name,
        mime,
        size,
        status,
        progress,
        createdAt,
        durationMs,
        takenAt,
        place,
        address,
        recordId,
        error,
      }) => ({
        id,
        kind,
        name,
        mime,
        size,
        status,
        progress,
        createdAt,
        durationMs,
        takenAt,
        place,
        address,
        recordId,
        error,
      }),
    );

  const target = (item: OutboxItem) => (item.dataset ? { dataset: item.dataset } : undefined);

  const outbox = createOutbox({
    storage: options.storage ?? indexedDbStorage() ?? memoryStorage(),
    onChange: (list) => setItems(view(list)),
    canSend: online,
    sender: {
      upload: async (item, blob) => {
        if (!kernels.files) throw new Error('There is nowhere to keep files here.');
        return kernels.files.store(
          { dataBase64: await toBase64(blob), mimeType: item.mime, name: item.name },
          target(item),
        );
      },
      land: async (item) => {
        const submit = item.submit ?? {};
        if (submit.none || !item.address) return null;
        if (!kernels.records) throw new Error('There is nowhere to write records here.');
        if (submit.update) {
          await kernels.records.update(
            submit.update.entity,
            submit.update.id,
            { [submit.update.field]: item.address },
            target(item),
          );
          return submit.update.id;
        }
        const { entity, fields } = recordFor(item);
        const id = await kernels.records.create(entity, fields, {
          ...target(item),
          ...(submit.parent ? { parent: submit.parent } : {}),
          ...(submit.topLevel ? { topLevel: true } : {}),
        });
        if (!id) throw new Error('The record could not be written.');
        return id;
      },
    },
  });

  // ── The recording ───────────────────────────────────────────────────

  let session: RecordingSession | null = null;
  let current: OutboxItem | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let lastKept = 0;
  let startedAt = 0;
  const now = env.now ?? (() => Date.now());

  const reset = () => {
    if (ticker !== undefined) stopEvery(ticker);
    ticker = undefined;
    session = null;
    current = null;
    setRecording(false);
    setLocked(false);
    setElapsed(0);
    setLevel(0);
  };

  /*
    Starting waits on the microphone — the first time, on a person answering the browser's question.
    A bar says send or cancel the moment a finger lifts, which may be before that. So a send or cancel
    that arrives while starting waits for it, and then keeps nothing: the press ended before there was
    anything to record.
  */
  let starting: Promise<boolean> | null = null;

  function start(opts: StartOptions = {}): Promise<boolean> {
    if (session) return Promise.resolve(true);
    starting ??= begin(opts).finally(() => (starting = null));
    return starting;
  }

  async function settleStart(explain: boolean): Promise<boolean> {
    if (!starting) return false;
    const started = await starting;
    if (!started) return true;
    await cancel();
    if (explain) setError('Ready. Now hold to speak.');
    return true;
  }

  async function begin(opts: StartOptions): Promise<boolean> {
    setError('');
    if (!kernels.media) {
      setError('Recording is not available here.');
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await kernels.media.getUserMedia({ audio: { echoCancellation: false, autoGainControl: true } });
    } catch {
      setError('The microphone is needed to record. Allow it in the browser, then try again.');
      return false;
    }
    const id = newId();
    startedAt = now();
    const item: OutboxItem = {
      id,
      kind: 'voice',
      mime: 'audio/webm',
      name: 'Voice',
      size: 0,
      createdAt: startedAt,
      status: 'recording',
      progress: 0,
      takenAt: new Date(startedAt).toISOString(),
      dataset: deps.datasetUri?.() ?? undefined,
      submit: opts.submit,
    };
    try {
      session = startRecording({
        stream,
        env,
        onChunks: (chunks) => {
          if (!current || now() - lastKept < KEEP_EVERY_MS) return;
          lastKept = now();
          void outbox.keep(current.id, chunks, { durationMs: now() - startedAt });
        },
      });
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      setError(e instanceof Error ? e.message : 'Recording could not start.');
      return false;
    }
    item.mime = session.mime;
    item.name = `Voice ${new Date(startedAt).toLocaleString()}.${extensionFor(session.mime)}`;
    current = item;
    lastKept = now();
    await outbox.add(item, []);
    setMomentMs(opts.momentMs ?? 0);
    setMaxMs(opts.maxMs ?? 0);
    setLevels([]);
    setLocked(Boolean(opts.locked));
    setRecording(true);
    ticker = every(() => {
      if (!session) return;
      const elapsed = now() - startedAt;
      const l = session.level();
      setElapsed(elapsed);
      setLevel(l);
      setLevels([...levels().slice(-(LEVELS - 1)), l]);
      if (opts.maxMs && elapsed >= opts.maxMs) void send();
    }, 100);
    return true;
  }

  function lock() {
    if (session) setLocked(true);
  }

  async function send(): Promise<string | null> {
    if (!session && (await settleStart(true))) return null;
    const s = session;
    const item = current;
    if (!s || !item) return null;
    reset();
    const { chunks, mime, durationMs } = await s.stop();
    if (durationMs < SHORTEST_MS) {
      await outbox.discard(item.id);
      setError('Hold to speak, and let go when you are done.');
      return null;
    }
    await outbox.keep(item.id, chunks, {
      mime,
      durationMs,
      status: 'queued',
      size: chunks.reduce((n, c) => n + c.size, 0),
    });
    await outbox.update(item.id, { status: 'queued' });
    void outbox.flush();
    return item.id;
  }

  async function cancel(): Promise<void> {
    if (!session && starting) {
      await settleStart(false);
      return;
    }
    const s = session;
    const item = current;
    reset();
    s?.cancel();
    if (item) await outbox.discard(item.id);
  }

  // ── Files ───────────────────────────────────────────────────────────

  /** Files from a bar's `files` event (`{ files, kind }`), or a plain list of them. */
  async function attach(
    input: { files?: ArrayLike<File>; kind?: CaptureKind } | ArrayLike<File>,
    opts: AttachOptions = {},
  ) {
    const files = Array.from(('files' in input && input.files ? input.files : input) as ArrayLike<File>);
    const given = opts.kind ?? ('kind' in input ? (input as { kind?: CaptureKind }).kind : undefined);
    const ids: string[] = [];
    for (const file of files) {
      const kind = given && given !== 'file' ? given : kindOf(file);
      let blob: Blob = file;
      let mime = file.type || guessType(file.name) || 'application/octet-stream';
      const item: OutboxItem = {
        id: newId(),
        kind,
        mime,
        name: file.name || (kind === 'photo' ? 'photo.jpg' : kind === 'video' ? 'video.mp4' : 'file'),
        size: file.size,
        createdAt: now(),
        status: 'queued',
        progress: 0,
        takenAt: new Date(file.lastModified || now()).toISOString(),
        dataset: deps.datasetUri?.() ?? undefined,
        submit: opts.submit,
      };
      if (kind === 'photo') {
        const facts = readPhotoFacts(await file.arrayBuffer());
        if (facts.takenAt) item.takenAt = facts.takenAt;
        if (facts.place) item.place = facts.place;
        const cleaned = await cleanPhoto(file);
        blob = cleaned.blob;
        item.cleaned = cleaned.cleaned;
        if (cleaned.cleaned) {
          mime = blob.type;
          item.mime = mime;
          item.size = blob.size;
          item.name = item.name.replace(/\.(heic|heif|webp|jpe?g)$/i, '') + (mime === 'image/png' ? '' : '.jpg');
        }
      }
      await outbox.add(item, [blob]);
      ids.push(item.id);
    }
    return ids;
  }

  // ── Starting up ─────────────────────────────────────────────────────

  const ready = outbox.open().then(() => outbox.flush());
  const onOnline = () => void outbox.flush();
  const win = globalThis as {
    addEventListener?: Window['addEventListener'];
    removeEventListener?: Window['removeEventListener'];
  };
  win.addEventListener?.('online', onOnline);
  deps.onDispose?.(() => {
    win.removeEventListener?.('online', onOnline);
    session?.cancel();
    reset();
  });

  const laps = () => (momentMs() > 0 ? Math.floor(elapsedMs() / momentMs()) : 0);
  const lapProgress = () => (momentMs() > 0 ? (elapsedMs() % momentMs()) / momentMs() : 0);
  const waiting = () => items().filter((i) => i.status !== 'landed' && i.status !== 'recording').length;
  const drafts = () => items().filter((i) => i.status === 'draft');

  return {
    /** For tests: settles once the outbox has been read back and anything waiting tried. */
    ready,
    recording: state(recording, 'Whether a voice recording is running.'),
    locked: state(locked, 'Whether the running recording is hands-free: it carries on until sent or cancelled.'),
    elapsedMs: state(elapsedMs, 'How long the running recording has been going, in milliseconds.'),
    level: state(level, 'The microphone level now, 0 to 1.'),
    levels: state(levels, 'The recent levels, oldest first, for a wave to draw.'),
    momentMs: state(momentMs, 'The moment length the running recording was started with, or 0.'),
    maxMs: state(maxMs, 'The length the running recording stops at, or 0 for none.'),
    laps: state(laps, 'How many whole moments the running recording has filled.'),
    lapProgress: state(lapProgress, 'How far into the current moment the recording is, 0 to 1.'),
    items: state(items, 'Everything captured on this device and not yet sent, plus what was sent this session.'),
    waiting: state(waiting, 'How many items are still waiting to be sent.'),
    drafts: state(drafts, 'Recordings that were interrupted and kept, waiting for somebody to send or discard them.'),
    error: state(error, 'Why the last capture could not start or was not kept, in a sentence; empty otherwise.'),
    start: action(start, 'Start recording voice. Options: maxMs, momentMs, locked, submit (the record to make).'),
    // Ambient: a flick up arrives as a pointer move, which is no activation, and locking stores nothing,
    // sends nothing and touches no device the press did not already open.
    lock: action(lock, 'Make the running recording hands-free.', { ambient: true }),
    send: action(send, 'Stop the running recording and send it.'),
    cancel: action(cancel, 'Stop the running recording and keep nothing.'),
    attach: action(attach, 'Send files: a bar files event, or a list of files. Options: submit, kind.'),
    retry: action((id: string) => outbox.send(id), 'Send an item now: a draft, or one that failed.'),
    discard: action((id: string) => outbox.discard(id), 'Remove an item from the device without sending it.'),
  };
}
