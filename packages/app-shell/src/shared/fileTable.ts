/**
 * The files one composition holds for the operations it invokes.
 *
 * ## Why files are held here
 *
 * An operation sees a file only as `FileData` JSON — its bytes in base64, its name and its type —
 * and its params are closed types, so nothing in the format says "a file". A path that makes that
 * JSON itself before invoking reads, compresses and size-checks the file its own way, and hands the
 * bytes to every template the file passes through on the way. A file control instead hands the file
 * to this table (`hold`, through the document request in
 * `@we/design-utils`' `fileHold`) and reports a **token** — `{ fileToken, name, type, size,
 * preview? }`, plain JSON a template can hold, show and pass on, and nothing to read the bytes with.
 * The composition's invocation adapter (`createOperations`) replaces each token in an invocation's
 * args with the file's `FileData` (`prepareArgs`) for whoever invoked it — a template, a store, a
 * module or an agent — so a file reaches an operation one way.
 *
 * ## What holding does
 *
 * - **Refuses a file too large to store**, at the moment it is picked, so the refusal is said where
 *   it was picked and no invocation is ever made with it (`fileTooLarge`).
 * - **Re-encodes a picture** through the host's codec (`platform.images`), as every image WE stores
 *   is, and keeps the re-encoded copy: that is what the operation is given, and the token's
 *   `preview` is a `data:` URL of it. A picture is drawn from what will be stored, never from the
 *   picked file — no `blob:` URL of a picked file reaches a template. Any other file gets no
 *   preview, and is read when an invocation carrying it is prepared.
 *
 * ## When a held file is let go
 *
 * Only when it can no longer be wanted: an invocation carrying its token **succeeded**
 * (`releaseIn`, called by the adapter after the real run), or the draft holding it was thrown away
 * (`release`, called by the form that discards it). A refused or failed save keeps it, so trying
 * again needs no new pick. A backstop lets go of a file nothing has used for an hour. A token whose
 * file has been let go fails its invocation with "That file is no longer available. Pick it again."
 */
import { type FileToken, isFileToken } from '@we/design-utils';
import { compressImageToFileData, dataURIToFileData, type FileData } from '@we/entities';

import { fileAsDataURI } from './fileDataURI';
import type { PlatformPort } from './platform/port';

export type { FileToken };
export { isFileToken };

/** The largest picture held, before it is re-encoded. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/**
 * The largest file of any other kind held. A file reaches the record as base64, a third larger,
 * inside one JSON request, and the backend's request limit is 10 MB: 7 MB of file is what fits with
 * room for the rest of the write.
 */
export const MAX_FILE_BYTES = 7 * 1024 * 1024;

/** How long a held file nothing has used is kept. */
export const FILE_BACKSTOP_MS = 60 * 60 * 1000;

/** The words a token whose file has been let go fails with. */
export const FILE_UNAVAILABLE = 'That file is no longer available. Pick it again.';

/** A file a token names that this composition no longer holds. */
export class FileUnavailable extends Error {
  constructor() {
    super(FILE_UNAVAILABLE);
    this.name = 'FileUnavailable';
  }
}

/** Whether `error` is a {@link FileUnavailable}. */
export function isFileUnavailable(error: unknown): boolean {
  return error instanceof Error && error.name === 'FileUnavailable';
}

/** How deep in an invocation's args a token is looked for. Args are shallow; this only bounds a walk. */
const MAX_DEPTH = 8;

/** Every token in `value`, to the depth args are walked. */
export function tokensIn(value: unknown, depth = 0): string[] {
  if (depth > MAX_DEPTH || typeof value !== 'object' || value === null) return [];
  if (isFileToken(value)) return [value.fileToken];
  const children = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return children.flatMap((child) => tokensIn(child, depth + 1));
}

/** A picked file, as far as holding one reads it. */
export interface PickedFile extends Blob {
  readonly name: string;
}

export interface FileTable {
  /**
   * Hold a picked file and answer its token. Refused — with the words to say where it was picked —
   * when it is over the size it may be stored at, or a picture the codec cannot read.
   */
  hold(file: PickedFile): Promise<FileToken>;
  /**
   * `args` with every token replaced by its file's `FileData`, walked to a bounded depth. Fails with
   * {@link FileUnavailable} for a token this table does not hold. Nothing is let go.
   */
  prepareArgs: (args: Record<string, unknown> | undefined) => Promise<Record<string, unknown> | undefined>;
  /**
   * The picked file a token names, let go of as it is handed over: for host code that reads a file on
   * this page rather than storing it (an app installed from a file). Undefined for a token not held,
   * and for a picture, which is held only as its re-encoded copy.
   */
  take(token: FileToken): PickedFile | undefined;
  /** Let go of every file a token in `value` names — what an invocation that succeeded carried. */
  releaseIn: (value: unknown) => void;
  /** Let go of these files: the draft holding them was thrown away. */
  release(tokens: Iterable<string>): void;
  /** Let go of everything, for a composition being taken down. */
  clear(): void;
}

interface Held {
  /** The picked file, read when an invocation is prepared; absent for a picture, already encoded. */
  file?: PickedFile;
  /** A picture's re-encoded copy, made when it was held. */
  encoded?: FileData;
  backstop: unknown;
}

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

/** One composition's table, on its platform's codec, timers and ids. */
export function createFileTable(platform: Pick<PlatformPort, 'images' | 'timers' | 'randomId'>): FileTable {
  const held = new Map<string, Held>();

  function forget(token: string): void {
    const entry = held.get(token);
    if (!entry) return;
    platform.timers.clearTimeout(entry.backstop);
    held.delete(token);
  }

  async function hold(file: PickedFile): Promise<FileToken> {
    const image = file.type.startsWith('image/');
    const cap = image ? MAX_IMAGE_BYTES : MAX_FILE_BYTES;
    if (file.size > cap)
      throw new Error(
        `${file.name || 'That file'} is ${megabytes(file.size)}. ${image ? 'A picture' : 'A file'} can be at most ${megabytes(cap)}.`,
      );
    let encoded: FileData | undefined;
    if (image) {
      try {
        encoded = await compressImageToFileData(platform.images, file, file.name);
      } catch {
        throw new Error(`${file.name || 'That picture'} could not be read as a picture.`);
      }
    }
    const fileToken = platform.randomId();
    held.set(fileToken, {
      ...(encoded ? { encoded } : { file }),
      backstop: platform.timers.setTimeout(() => forget(fileToken), FILE_BACKSTOP_MS),
    });
    return {
      fileToken,
      name: file.name,
      type: file.type,
      size: file.size,
      ...(encoded ? { preview: `data:${encoded.file_type};base64,${encoded.data_base64}` } : {}),
    };
  }

  async function prepare(value: unknown, depth: number): Promise<unknown> {
    if (depth > MAX_DEPTH || typeof value !== 'object' || value === null) return value;
    if (isFileToken(value)) {
      const entry = held.get(value.fileToken);
      if (!entry) throw new FileUnavailable();
      if (entry.encoded) return entry.encoded;
      return dataURIToFileData(await fileAsDataURI(entry.file!), entry.file!.name);
    }
    if (Array.isArray(value)) return Promise.all(value.map((child) => prepare(child, depth + 1)));
    // Only plain data is walked; anything else an args object carries goes through as it is.
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) return value;
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(async ([key, child]) => [
        key,
        await prepare(child, depth + 1),
      ]),
    );
    return Object.fromEntries(entries) as Record<string, unknown>;
  }

  return {
    hold,
    async prepareArgs(args) {
      // Most invocations carry no file: hand those back as they came, untouched.
      if (!tokensIn(args).length) return args;
      return (await prepare(args, 0)) as Record<string, unknown>;
    },
    take(token) {
      const file = held.get(token.fileToken)?.file;
      if (file) forget(token.fileToken);
      return file;
    },
    releaseIn(value) {
      for (const token of tokensIn(value)) forget(token);
    },
    release(tokens) {
      for (const token of tokens) forget(token);
    },
    clear() {
      for (const token of [...held.keys()]) forget(token);
    },
  };
}
