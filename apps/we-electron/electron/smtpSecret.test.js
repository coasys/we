import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { saveSmtpPassword, SMTP_PASSWORD_FILE } from './smtpSecret.js';

describe('saveSmtpPassword', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'smtp-secret-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('writes only the fixed file in the account folder, mode 0600, and returns its path', () => {
    const path = saveSmtpPassword(dir, 's3cret');
    expect(path).toBe(join(dir, SMTP_PASSWORD_FILE));
    expect(readFileSync(path, 'utf8')).toBe('s3cret');
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([SMTP_PASSWORD_FILE]);
  });

  it('replaces an existing file and tightens its mode', () => {
    writeFileSync(join(dir, SMTP_PASSWORD_FILE), 'old', { mode: 0o644 });
    const path = saveSmtpPassword(dir, 'new');
    expect(readFileSync(path, 'utf8')).toBe('new');
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([SMTP_PASSWORD_FILE]);
  });

  it.each([[''], [undefined], [42], ['a\nb'], ['a\0b'], ['x'.repeat(4097)]])('refuses %j', (bad) => {
    expect(() => saveSmtpPassword(dir, bad)).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('refuses without an account folder', () => {
    expect(() => saveSmtpPassword('', 'pw')).toThrow();
  });
});
