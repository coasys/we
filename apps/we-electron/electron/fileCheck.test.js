import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkFiles } from './fileCheck.js';

const CERT = '-----BEGIN CERTIFICATE-----\nMIIB…\n-----END CERTIFICATE-----\n';
const KEY = '-----BEGIN PRIVATE KEY-----\nMIIE…\n-----END PRIVATE KEY-----\n';

describe('checkFiles', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'file-check-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('answers exists/isFile/readable without ever returning contents', async () => {
    const cert = join(dir, 'fullchain.pem');
    writeFileSync(cert, CERT);
    mkdirSync(join(dir, 'a-directory'));

    const [file, missing, folder] = await checkFiles([
      { path: cert },
      { path: join(dir, 'none.pem') },
      { path: join(dir, 'a-directory') },
    ]);
    expect(file).toMatchObject({ path: cert, exists: true, isFile: true, readable: true });
    expect(file).not.toHaveProperty('contentOk');
    expect(missing).toMatchObject({ exists: false, isFile: false, readable: false });
    expect(missing).not.toHaveProperty('error'); // absent is an answer, not a failure
    expect(folder).toMatchObject({ exists: true, isFile: false, readable: false });
    expect(JSON.stringify([file, missing, folder])).not.toContain('BEGIN');
  });

  it('reads the PEM marker each kind expects, and says what a file is not', async () => {
    const cert = join(dir, 'cert.pem');
    const key = join(dir, 'key.pem');
    const text = join(dir, 'notes.txt');
    writeFileSync(cert, CERT);
    writeFileSync(key, KEY);
    writeFileSync(text, 'just some notes, no PEM block');

    const [c, k, wrong] = await checkFiles([
      { path: cert, expect: 'certificate' },
      { path: key, expect: 'private-key' },
      { path: text, expect: 'certificate' },
    ]);
    expect(c.contentOk).toBe(true);
    expect(k.contentOk).toBe(true);
    expect(wrong).toMatchObject({ readable: true, contentOk: false });
  });

  it('takes every PEM key flavour, not only the unencrypted one', async () => {
    for (const [name, marker] of [
      ['rsa.pem', 'RSA PRIVATE KEY'],
      ['ec.pem', 'EC PRIVATE KEY'],
      ['enc.pem', 'ENCRYPTED PRIVATE KEY'],
    ]) {
      writeFileSync(join(dir, name), `-----BEGIN ${marker}-----\nx\n-----END ${marker}-----\n`);
    }
    const results = await checkFiles(
      ['rsa.pem', 'ec.pem', 'enc.pem'].map((n) => ({ path: join(dir, n), expect: 'private-key' })),
    );
    expect(results.map((r) => r.contentOk)).toEqual([true, true, true]);
  });

  it('reports an unreadable file with the OS reason', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return; // chmod/ACLS differ; root reads all
    const locked = join(dir, 'locked.pem');
    writeFileSync(locked, CERT);
    chmodSync(locked, 0o000);

    const [check] = await checkFiles([{ path: locked }]);
    expect(check).toMatchObject({ exists: true, isFile: true, readable: false });
    expect(check.error).toMatch(/permission denied/i);
  });

  it('names a path it cannot look at, and refuses a malformed request', async () => {
    // A path component that is a file, not a directory: looking at it fails ENOTDIR, which
    // still reads "not there" to the form — the file the path ends in does not exist.
    const blocker = join(dir, 'not-a-dir');
    writeFileSync(blocker, 'x');
    const [check] = await checkFiles([{ path: join(blocker, 'cert.pem') }]);
    expect(check.exists).toBe(false);

    await expect(checkFiles('not-a-list')).rejects.toThrow();
    await expect(checkFiles([{ expect: 'certificate' }])).rejects.toThrow();
    await expect(checkFiles([{ path: '' }])).rejects.toThrow();
  });
});
