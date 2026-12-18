/**
 * Checking paths the settings page names, on the machine the executor runs on.
 *
 * A path typed into the hosting settings is only a string until something tries to open it —
 * and the thing that tries is the executor, at its next start, where a typo turns into an
 * HTTPS listener that silently never opens. Checking here, before the setting is saved, is
 * the difference between "Certificate file not found" beside the field and a dead port.
 *
 * The renderer passes paths and gets metadata back: exists, is it a file, can this process
 * read it (the executor runs as the same user, so that is its answer too), and — only when
 * asked — does it hold the PEM block its role needs. `contentOk` is a boolean; the file's
 * bytes never cross the boundary, so this is no general file reader. A private key stays
 * private even to this process's replies.
 */
import { open, stat } from 'fs/promises';

/**
 * The PEM marker is read out of at most this much of the file. A certificate or key file is
 * kilobytes; a bigger file is not one, and reading a whole one back to check is the kind of
 * cost a check exists to avoid.
 */
const MAX_SCAN_BYTES = 1024 * 1024;

/** One call checks at most this many paths — the form names three. */
const MAX_FILES = 16;

/** The PEM marker each `expect` kind looks for. */
export const PEM_MARKERS = {
  certificate: '-----BEGIN CERTIFICATE-----',
  'private-key': 'PRIVATE KEY-----',
};

/**
 * One path's answers. A missing file is an answer (`exists: false`), not an error; `error`
 * is for when looking failed — a permission problem, a dead filesystem — because that is
 * also the answer to "can the executor use this".
 */
async function checkOne(path, expect) {
  const check = { path, exists: false, isFile: false, readable: false };
  let stats;
  try {
    stats = await stat(path);
  } catch (err) {
    // ENOENT and ENOTDIR mean "not there"; anything else is trouble seeing it at all.
    if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') check.error = err.message;
    return check;
  }
  check.exists = true;
  check.isFile = stats.isFile();
  if (!check.isFile) return check;

  // Readable is answered by opening it, not by `access(R_OK)`: what the check is for is
  // whether the executor's read will succeed, and the open is the read.
  let handle;
  try {
    handle = await open(path, 'r');
  } catch (err) {
    check.error = err.message;
    return check;
  }
  const marker = PEM_MARKERS[expect];
  try {
    check.readable = true;
    if (marker) {
      const length = Math.min(stats.size, MAX_SCAN_BYTES);
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      // latin1: the marker is ASCII and a binary file must not trip a decoder.
      check.contentOk = buffer.subarray(0, bytesRead).toString('latin1').includes(marker);
    }
  } catch (err) {
    // Opened but the read failed: the executor's read would fail too. Say so in both fields, so
    // a caller that only looks at `contentOk` still sees a failure.
    check.error = err.message;
    if (marker) check.contentOk = false;
  } finally {
    await handle.close().catch(() => {});
  }
  return check;
}

/**
 * Check each of `files`, `{ path, expect? }`, in parallel; one result per request, in the
 * same order. `expect` is one of `PEM_MARKERS`' kinds; anything else asks for no content
 * check. The request list is validated and bounded rather than trusted, as every IPC input.
 */
export async function checkFiles(files) {
  if (!Array.isArray(files)) throw new Error('check-files: a list of { path, expect? } is required');
  return Promise.all(
    files.slice(0, MAX_FILES).map((file) => {
      const path = file && typeof file === 'object' ? file.path : undefined;
      const expect = file && typeof file === 'object' ? file.expect : undefined;
      if (typeof path !== 'string' || path === '') throw new Error('check-files: every entry needs a path');
      return checkOne(path, typeof expect === 'string' ? expect : undefined);
    }),
  );
}
