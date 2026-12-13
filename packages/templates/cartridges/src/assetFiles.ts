/**
 * Takes the files out of what the bundle script writes: every picture, recording, film and type face
 * a cartridge or an example holds as a `data:` URL becomes a file under `bundles/assets/`, named by
 * its SHA-256, and a reference (`asset:sha256-…`) in its place. See `assets.ts` in @we/schema-shared.
 *
 * A cartridge goes on writing `data:` URLs (a file read and encoded where it is used): what it holds
 * is the same either way, and taking the files out is a fact about how the result ships, so it
 * happens once, here, for every cartridge. Small ones stay inline — an icon's worth of SVG costs less
 * written out than fetched — and so does anything that is not a picture, sound, film or face.
 *
 * A theme's own faces and texture stay too, whatever their size: a theme draws nothing it would have to
 * fetch, so those two take only the bytes (`fontFaceProblem` and `textureProblem` in @we/themes),
 * and a URL there would be dropped and the theme drawn in a fallback face.
 *
 * Node only: it hashes with `node:crypto`. Read by the bundle script and by the test that holds the
 * checked-in files to it, never by the app.
 */
import { createHash } from 'node:crypto';

import { assetRef, type BundleAssets, isAssetType } from '@we/schema-shared';

/** Below this many characters a `data:` URL stays where it is. */
export const INLINE_BELOW = 4096;

/** Keys whose values a theme takes only as bytes, left inline wherever they are. */
const CARRIED = new Set(['fontFaces', 'texture']);

/** A file taken out: its bytes and type, by its hash. */
export interface AssetFile {
  type: string;
  bytes: Buffer;
}

/** A base64 `data:` URL inside a longer string (`url(data:…)` in CSS), whose characters never end one early. */
const EMBEDDED = /data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})/g;
/** A whole string that is a `data:` URL, base64 or percent-encoded. */
const WHOLE = /^data:([a-z]+\/[a-z0-9.+-]+)(;charset=[^;,]+)?(;base64)?,([\s\S]*)$/;

/**
 * `value` with its larger `data:` URLs taken out: the copy to write, the table it now refers to, and
 * the files themselves, both by hash. Files already in `files` are reused, so several carriers
 * written in one run share one file each.
 */
export function takeOutAssets<T>(
  value: T,
  files: Map<string, AssetFile> = new Map(),
): { value: T; assets: BundleAssets; files: Map<string, AssetFile> } {
  const assets: BundleAssets = {};
  const keep = (type: string, bytes: Buffer): string => {
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (!files.has(hash)) files.set(hash, { type, bytes });
    assets[hash] = { type, size: bytes.length };
    return assetRef(hash);
  };
  const out = mapStrings(value, (text) => {
    if (text.length < INLINE_BELOW || !text.includes('data:')) return text;
    const whole = WHOLE.exec(text);
    if (whole) {
      const [, type, , base64, payload] = whole;
      if (!isAssetType(type)) return text;
      return keep(type, base64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8'));
    }
    return text.replace(EMBEDDED, (url, type: string, payload: string) =>
      url.length < INLINE_BELOW || !isAssetType(type) ? url : keep(type, Buffer.from(payload, 'base64')),
    );
  });
  return { value: out as T, assets, files };
}

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, CARRIED.has(key) ? item : mapStrings(item, map)]),
    );
  return value;
}
