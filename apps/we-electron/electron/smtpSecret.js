import { randomBytes } from 'crypto';
import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, renameSync, unlinkSync, writeSync } from 'fs';
import { join } from 'path';

/**
 * The one file the SMTP password may be written to, in the account's data folder.
 *
 * The executor's `runtime.setConfig` refuses an inline `smtp_config.password` and takes a
 * `password_file` instead, so the hosting settings need somewhere to put it. The name is fixed so
 * the renderer can only ever cause this one file to be written: it passes a password, never a path.
 */
export const SMTP_PASSWORD_FILE = 'smtp-password';

/** Longest password accepted; anything past this is not a password. */
const MAX_LENGTH = 4096;

/**
 * Write `password` to `<dataPath>/smtp-password` with mode 0600, atomically (temp file in the same
 * folder, fsync, rename), and return the path. Never logs the password.
 */
export function saveSmtpPassword(dataPath, password) {
  if (typeof dataPath !== 'string' || dataPath === '') throw new Error('No account data folder');
  if (typeof password !== 'string' || password.length === 0) throw new Error('The SMTP password is empty');
  if (password.length > MAX_LENGTH) throw new Error('The SMTP password is too long');
  if (/[\r\n\0]/.test(password)) throw new Error('The SMTP password cannot contain line breaks or NUL');

  mkdirSync(dataPath, { recursive: true, mode: 0o700 });
  const target = join(dataPath, SMTP_PASSWORD_FILE);
  const temp = join(dataPath, `.${SMTP_PASSWORD_FILE}.${randomBytes(6).toString('hex')}.tmp`);
  // 'wx': never follow or reuse an existing file at the temp name.
  const fd = openSync(temp, 'wx', 0o600);
  try {
    writeSync(fd, password);
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    try {
      unlinkSync(temp);
    } catch {
      // Best-effort cleanup; preserve the original write/rename error.
    }
    throw err;
  }
  closeSync(fd);
  try {
    chmodSync(temp, 0o600); // the umask can only take bits away, but be explicit
    renameSync(temp, target);
  } catch (err) {
    try {
      unlinkSync(temp);
    } catch {
      // Best-effort cleanup; preserve the original write/rename error.
    }
    throw err;
  }
  return target;
}
