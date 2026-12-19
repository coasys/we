import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The open succeeds and the read fails — an I/O error on a dying disk or network mount. A real
// file cannot be made to do that on demand, so the handle's read is replaced.
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    open: async (...args) => {
      const handle = await actual.open(...args);
      return {
        read: async () => {
          throw new Error('EIO: i/o error, read');
        },
        close: () => handle.close(),
      };
    },
  };
});

const { checkFiles } = await import('./fileCheck.js');

describe('checkFiles when the read fails after the open', () => {
  const dir = mkdtempSync(join(tmpdir(), 'file-check-read-'));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reports the content as not usable, with the error', async () => {
    const cert = join(dir, 'cert.pem');
    writeFileSync(cert, '-----BEGIN CERTIFICATE-----\n');
    const [check] = await checkFiles([{ path: cert, expect: 'certificate' }]);
    expect(check).toMatchObject({ exists: true, isFile: true, readable: true, contentOk: false });
    expect(check.error).toContain('EIO');
  });
});
