import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  assetFileName,
  assetProblems,
  assetRef,
  assetRefsIn,
  assetTypeOfExtension,
  base64Bytes,
  isAssetRef,
  MAX_ASSET_BYTES,
  MAX_ASSETS_BYTES,
  replaceAssetRefs,
} from '../src/assets';
import { bundleFormatVersionFor, readBundle } from '../src/bundle';

const bytes = Buffer.from('a picture, or near enough');
const HASH = createHash('sha256').update(bytes).digest('hex');
const DATA = bytes.toString('base64');
const OTHER = 'b'.repeat(64);

const bundle = (extra: Record<string, unknown> = {}) => ({
  format: 'we-bundle',
  formatVersion: 3,
  id: 'pictures',
  version: '1.0.0',
  name: 'Pictures',
  templates: [
    { id: 'shell', type: 'Image', meta: { name: 'S', description: '', icon: 'x' }, props: { src: assetRef(HASH) } },
  ],
  assets: { [HASH]: { type: 'image/jpeg', size: bytes.length, data: DATA } },
  ...extra,
});

const messages = (problems: { message: string }[]) => problems.map((p) => p.message);

describe('file references', () => {
  it('names a file by its hash, and finds and replaces references anywhere in a value', () => {
    expect(assetRef(HASH)).toBe(`asset:sha256-${HASH}`);
    expect(isAssetRef(assetRef(HASH))).toBe(true);
    expect(isAssetRef(`url(${assetRef(HASH)})`)).toBe(false);
    const value = { a: [assetRef(HASH)], b: { css: `url(${assetRef(OTHER)}) and ${assetRef(HASH)}` }, n: 3 };
    expect(assetRefsIn(value)).toEqual([HASH, OTHER]);
    const replaced = replaceAssetRefs(value, (hash) => (hash === HASH ? '/x.jpg' : undefined));
    expect(replaced).toEqual({ a: ['/x.jpg'], b: { css: `url(${assetRef(OTHER)}) and /x.jpg` }, n: 3 });
    expect(value.a[0]).toBe(assetRef(HASH));
  });

  it('serves a file under its hash and the extension its type is known by', () => {
    expect(assetFileName(HASH, 'image/jpeg')).toBe(`${HASH}.jpg`);
    expect(assetFileName(HASH, 'image/x-unknown')).toBe(`${HASH}.bin`);
    expect(assetTypeOfExtension('woff2')).toBe('font/woff2');
    expect(assetTypeOfExtension('bin')).toBeUndefined();
    expect(base64Bytes(DATA)).toBe(bytes.length);
  });
});

describe('what is wrong with a carrier’s files', () => {
  it('finds nothing wrong with a file that lists and carries what it refers to', () => {
    expect(assetProblems(bundle(), { bytesInFile: true })).toEqual([]);
  });

  it('refuses a reference to a file it does not list', () => {
    const problems = assetProblems(bundle({ name: assetRef(OTHER) }));
    expect(problems).toEqual([
      { path: `assets.${OTHER}`, message: `Refers to a file it does not list (${assetRef(OTHER)})` },
    ]);
  });

  it('refuses a listed file that is not one a bundle may carry, is too large, or does not match its size', () => {
    const at = (entry: unknown) => assetProblems({ assets: { [HASH]: entry } });
    expect(messages(at({ type: 'text/html', size: 1 }))).toEqual(['Not a kind of file a bundle may carry: text/html']);
    expect(messages(at({ type: 'image/png', size: MAX_ASSET_BYTES + 1 }))).toEqual([
      `Larger than a bundle may carry (${MAX_ASSET_BYTES} bytes)`,
    ]);
    expect(messages(at({ type: 'image/png', size: 2, data: DATA }))).toEqual([
      `Holds ${bytes.length} bytes, not the 2 said`,
    ]);
    expect(messages(at({ type: 'image/png', size: 1, data: 'not base64!' }))).toEqual(['The bytes must be base64']);
    expect(messages(at({ type: 'image/png' }))).toEqual(['Needs its size in bytes']);
    expect(messages(assetProblems({ assets: { NOT_A_HASH: { type: 'image/png', size: 1 } } }))).toEqual([
      'A file is listed by its SHA-256, as 64 lowercase hex digits',
    ]);
  });

  it('refuses more than a bundle may carry in all', () => {
    const big = { type: 'video/mp4', size: MAX_ASSET_BYTES };
    const assets = Object.fromEntries(['1', '2', '3', '4', '5'].map((d) => [d.repeat(64), big]));
    expect(messages(assetProblems({ assets }))).toEqual([
      `More than a bundle may carry in all (${MAX_ASSETS_BYTES} bytes)`,
    ]);
  });

  it('asks a shared file to carry its own bytes, and a served one not to', () => {
    const served = bundle({ assets: { [HASH]: { type: 'image/jpeg', size: bytes.length } } });
    expect(messages(assetProblems(served, { bytesInFile: true }))).toEqual(['This file does not carry its bytes']);
    expect(assetProblems(served)).toEqual([]);
  });
});

describe('a bundle with files', () => {
  it('reads one in format 3 and says format 3 for one that has files', () => {
    expect(readBundle(bundle()).problems).toEqual([]);
    const ping = { description: '', steps: [] };
    expect(bundleFormatVersionFor({ assets: { [HASH]: { type: 'image/jpeg', size: 1 } }, operations: { ping } })).toBe(
      3,
    );
    expect(bundleFormatVersionFor({ operations: { ping } })).toBe(2);
    expect(bundleFormatVersionFor({ assets: {} })).toBe(1);
  });

  it('refuses files in an older format, and a file read from elsewhere that leans on a deployment’s copy', () => {
    expect(messages(readBundle(bundle({ formatVersion: 2 })).problems)).toContain('Files need bundle format 3');
    const served = bundle({ assets: { [HASH]: { type: 'image/jpeg', size: bytes.length } } });
    expect(readBundle(served).bundle).toBeNull();
    expect(readBundle(served, { servedAssets: true }).problems).toEqual([]);
  });

  it('refuses a bundle that refers to a file it does not list', () => {
    const read = readBundle(bundle({ assets: undefined, formatVersion: 1 }));
    expect(read.bundle).toBeNull();
    expect(messages(read.problems)).toEqual([`Refers to a file it does not list (${assetRef(HASH)})`]);
  });
});
