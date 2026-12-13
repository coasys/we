/**
 * Files named by their hash, as this deployment resolves them: as the URL it serves each at, to draw
 * an example, and as the bytes themselves, to keep a piece of one.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { assetRef, type Bundle, type ExampleEntry } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import {
  ASSET_BASE,
  inlineAssets,
  inlineBundleAssets,
  servedAssets,
  servedAssetUrl,
} from '../src/shared/bundles/assets';
import { servedExample } from '../src/shared/registries/examples';

const bytes = Buffer.from('a picture, or near enough');
const HASH = createHash('sha256').update(bytes).digest('hex');
const DATA = bytes.toString('base64');
const DATA_URL = `data:image/jpeg;base64,${DATA}`;
const URL_ = `/we-assets/${HASH}.jpg`;

/** Reads a served URL from a table of what the deployment serves, counting each read. */
const serving = (served: Record<string, Buffer>) => {
  const reads: string[] = [];
  const read = (url: string) => {
    reads.push(url);
    const file = served[url];
    return file ? Promise.resolve(new Uint8Array(file).buffer) : Promise.reject(new Error(`404 ${url}`));
  };
  return { read, reads };
};

describe('files as this deployment serves them', () => {
  it('serves a file under its hash and extension, and draws a reference as that URL', () => {
    expect(ASSET_BASE).toBe('/we-assets/');
    expect(servedAssetUrl(HASH, 'image/jpeg')).toBe(URL_);
    const value = { src: assetRef(HASH), css: `url(${assetRef(HASH)})`, other: assetRef('c'.repeat(64)) };
    expect(servedAssets(value, { [HASH]: { type: 'image/jpeg', size: bytes.length } })).toEqual({
      src: URL_,
      css: `url(${URL_})`,
      // Not listed: left as it was, for validation to have refused earlier.
      other: assetRef('c'.repeat(64)),
    });
  });
});

describe('files as bytes, to keep', () => {
  it('puts in the bytes from the table when it carries them, without reading anything', async () => {
    const { read, reads } = serving({});
    const inlined = await inlineAssets(
      { src: assetRef(HASH) },
      { [HASH]: { type: 'image/jpeg', size: bytes.length, data: DATA } },
      read,
    );
    expect(inlined).toEqual({ src: DATA_URL });
    expect(reads).toEqual([]);
  });

  it('reads the deployment’s copy, once, for a reference or a URL already drawn', async () => {
    const { read, reads } = serving({ [URL_]: bytes });
    const inlined = await inlineAssets(
      { a: assetRef(HASH), b: `url(${URL_}) no-repeat`, c: URL_ },
      { [HASH]: { type: 'image/jpeg', size: bytes.length } },
      read,
    );
    expect(inlined).toEqual({ a: DATA_URL, b: `url(${DATA_URL}) no-repeat`, c: DATA_URL });
    expect(reads).toEqual([URL_]);
    // A served URL with no table to say its type is known by its extension.
    expect(await inlineAssets({ c: URL_ }, {}, read)).toEqual({ c: DATA_URL });
  });

  it('refuses a reference it has no file for, and a file it cannot read', async () => {
    await expect(inlineAssets({ src: assetRef(HASH) }, {}, serving({}).read)).rejects.toThrow('does not list');
    await expect(
      inlineAssets({ src: assetRef(HASH) }, { [HASH]: { type: 'image/jpeg', size: 1 } }, serving({}).read),
    ).rejects.toThrow('404');
  });

  it('keeps a bundle with its files as bytes, its table gone and its format the lowest that holds it', async () => {
    const bundle = {
      format: 'we-bundle',
      formatVersion: 3,
      id: 'pictures',
      version: '1.0.0',
      name: 'Pictures',
      templates: [{ id: 'shell', props: { src: URL_ } }],
      assets: { [HASH]: { type: 'image/jpeg', size: bytes.length } },
    } as unknown as Bundle;
    const kept = await inlineBundleAssets(bundle, serving({ [URL_]: bytes }).read);
    expect(kept.assets).toBeUndefined();
    expect(kept.formatVersion).toBe(1);
    expect(JSON.stringify(kept)).not.toContain('/we-assets/');
    expect((kept.templates?.[0] as { props?: unknown }).props).toEqual({ src: DATA_URL });
  });
});

describe('the examples, drawn with no space', () => {
  const root = fileURLToPath(new URL('../../../bundles/', import.meta.url));
  const examples = readdirSync(`${root}examples`)
    .filter((name) => name.endsWith('.example.json'))
    .map((name) => JSON.parse(readFileSync(`${root}examples/${name}`, 'utf8')) as ExampleEntry);

  it('ships some example that refers to its files rather than carrying them', () => {
    expect(examples.some((example) => example.assets && Object.keys(example.assets).length)).toBe(true);
  });

  it.each(examples.map((example) => [example.id, example] as const))(
    '%s: every reference becomes a URL of a file this deployment has',
    (_id, example) => {
      const drawn = JSON.stringify(servedExample(example));
      expect(drawn).not.toContain('asset:sha256-');
      for (const [, hash, ext] of drawn.matchAll(/\/we-assets\/([0-9a-f]{64})\.([a-z0-9]+)/g)) {
        expect(existsSync(`${root}assets/${hash}.${ext}`), `${hash}.${ext}`).toBe(true);
      }
    },
  );
});
