/**
 * A picked file, handed to the host rather than to whatever is drawn on the page.
 *
 * ## Why a token
 *
 * A file control used to report the `File` it was given, and the template holding the control passed
 * it on to whoever saved it. That put the bytes, and a way to read them, in the hands of every
 * template a file passed through, and left each saving path to read, compress and size-check a file
 * its own way. Now the control asks the host to hold the file and reports what the host answered: a
 * plain object naming the file and carrying an opaque `fileToken`. The bytes stay with the host until
 * an operation invoked with the token reads them, where every caller's arguments are prepared alike.
 *
 * ## How the control reaches the host
 *
 * By asking up the document: {@link requestFileHold} dispatches {@link HOLD_FILE_EVENT}, bubbling
 * and crossing shadow roots, and the host listening above (`answerFileHolds`) puts its answer on the
 * event. A request nobody answers comes back `undefined` — a page with the design system and no host
 * behind it — and the control then reports the file itself, as it always did.
 */

/** A file the host holds, as a pick reports it. Plain data: no `$` key, nothing to call. */
export interface FileToken {
  /** Opaque; meaningful only to the host that minted it, for as long as it holds the file. */
  fileToken: string;
  name: string;
  /** The file's media type, as it was picked (`image/jpeg`), before any re-encoding. */
  type: string;
  /** The picked file's size in bytes, before any re-encoding. */
  size: number;
  /** A picture to draw of it — an image's re-encoded copy as a `data:` URL. Absent for anything else. */
  preview?: string;
}

/** The request a file control dispatches. */
export const HOLD_FILE_EVENT = 'we-hold-file';

/** What a hold request carries, and where the host puts its answer. */
export interface HoldFileRequest {
  file: File;
  /** Set by the host that answers: the held file, or a refusal whose message says why. */
  held?: Promise<FileToken>;
}

/** Whether `value` is a held file's token object. */
export function isFileToken(value: unknown): value is FileToken {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { fileToken?: unknown }).fileToken === 'string'
  );
}

/** Ask the host above `from` to hold `file`. `undefined` when no host answered. */
export function requestFileHold(from: EventTarget, file: File): Promise<FileToken> | undefined {
  const detail: HoldFileRequest = { file };
  from.dispatchEvent(new CustomEvent<HoldFileRequest>(HOLD_FILE_EVENT, { detail, bubbles: true, composed: true }));
  return detail.held;
}

/**
 * Answer every hold request that reaches `root` with `hold`. The first host to answer keeps the
 * request, so a host nested in another answers for what is inside it. Returns its own removal.
 */
export function answerFileHolds(root: EventTarget, hold: (file: File) => Promise<FileToken>): () => void {
  const listener = (event: Event) => {
    const request = (event as CustomEvent<HoldFileRequest>).detail;
    if (!request || request.held) return;
    request.held = hold(request.file);
    event.stopPropagation();
  };
  root.addEventListener(HOLD_FILE_EVENT, listener);
  return () => root.removeEventListener(HOLD_FILE_EVENT, listener);
}
