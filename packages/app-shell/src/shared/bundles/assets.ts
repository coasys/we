/**
 * The files a bundle or an example refers to by hash (`asset:sha256-…`; see `assets.ts` in
 * @we/schema-shared), as this deployment resolves them.
 *
 * Two answers, for two uses:
 *
 * - **To draw** something the deployment ships — an example's card, its page, its parts, a model
 *   reading it — a reference becomes the URL the deployment serves the file at, and the file is
 *   fetched when something draws it ({@link servedAssets}). The seed's Vite plugin serves exactly
 *   the files its examples refer to, under `we-assets/` (scripts/seed-vite.mjs).
 * - **To keep** something — a bundle installed into the library, a part used in a space — every file
 *   goes in as its bytes, a `data:` URL, as it always has ({@link inlineAssets}). A URL of this
 *   deployment's would draw nothing for a member whose app is served from anywhere else, and a
 *   reference would draw nothing at all.
 */
import {
  ASSET_REF_PREFIX,
  assetFileName,
  assetTypeOfExtension,
  type Bundle,
  type BundleAssets,
  bundleFormatVersionFor,
  replaceAssetRefs,
} from '@we/schema-shared';

/** Defined by the seed's Vite plugin as the app's base followed by `we-assets/`. */
declare const __WE_ASSET_BASE__: string | undefined;

/** Where this deployment serves its examples' files. */
export const ASSET_BASE: string = typeof __WE_ASSET_BASE__ === 'string' ? __WE_ASSET_BASE__ : '/we-assets/';

/** The URL this deployment serves a file at. */
export const servedAssetUrl = (hash: string, type: string): string => ASSET_BASE + assetFileName(hash, type);

/** `value` with each reference the table lists replaced by the URL the deployment serves it at. */
export function servedAssets<T>(value: T, assets: BundleAssets | undefined): T {
  if (!assets) return value;
  return replaceAssetRefs(value, (hash) => (assets[hash] ? servedAssetUrl(hash, assets[hash].type) : undefined));
}

/** How the bytes behind a served URL are read: `fetch` in the app, anything in a test. */
export type ReadServed = (url: string) => Promise<ArrayBuffer>;

const readByFetch: ReadServed = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The file at ${url} could not be read (${response.status})`);
  return response.arrayBuffer();
};

/** A served URL anywhere in a string: this deployment's base, a hash, an extension. */
const servedUrlPattern = () =>
  new RegExp(`${ASSET_BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([0-9a-f]{64})\\.([a-z0-9]+)`, 'g');

/**
 * `value` with every file in it as its bytes: each reference, from the table's own bytes or else the
 * deployment's copy, and each URL of this deployment's served files. Resolves once every file is
 * read; rejects when one cannot be, rather than keeping something that would draw nothing.
 */
export async function inlineAssets<T>(value: T, assets: BundleAssets = {}, read: ReadServed = readByFetch): Promise<T> {
  const text = JSON.stringify(value);
  if (text === undefined || (!text.includes(ASSET_REF_PREFIX) && !text.includes(ASSET_BASE))) return value;

  const inline = new Map<string, string>();
  const want = async (hash: string, type: string, bytes?: string) => {
    if (inline.has(hash)) return;
    const data = bytes ?? toBase64(new Uint8Array(await read(servedAssetUrl(hash, type))));
    inline.set(hash, `data:${type};base64,${data}`);
  };
  for (const match of text.matchAll(/asset:sha256-([0-9a-f]{64})/g)) {
    const listed = assets[match[1]];
    if (!listed) throw new Error(`Refers to a file it does not list (${match[0]})`);
    await want(match[1], listed.type, listed.data);
  }
  for (const match of text.matchAll(servedUrlPattern())) {
    const type = assets[match[1]]?.type ?? assetTypeOfExtension(match[2]) ?? 'application/octet-stream';
    await want(match[1], type, assets[match[1]]?.data);
  }
  const withRefs = replaceAssetRefs(value, (hash) => inline.get(hash));
  // A `data:` URL holds no quote or backslash, so it goes into the JSON text as it is.
  return JSON.parse(
    JSON.stringify(withRefs).replace(servedUrlPattern(), (url, hash: string) => inline.get(hash) ?? url),
  ) as T;
}

/**
 * A bundle as it goes into the library: every file it refers to as its bytes, its table of them gone
 * with nothing left to list, and the lowest format that holds what remains.
 */
export async function inlineBundleAssets(bundle: Bundle, read?: ReadServed): Promise<Bundle> {
  const { assets, ...rest } = bundle;
  if (!assets && !JSON.stringify(rest).includes(ASSET_BASE)) return bundle;
  const inlined = await inlineAssets(rest, assets, read);
  return { ...inlined, formatVersion: bundleFormatVersionFor(inlined) };
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In slices: one call with a whole recording's bytes overflows the argument list.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
