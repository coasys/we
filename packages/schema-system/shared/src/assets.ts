/**
 * Files a bundle or an example carries beside its JSON: pictures, recordings, films and type faces,
 * named by what is in them rather than written out inline.
 *
 * Anywhere a bundle would hold a `data:` URL — a record's picture, a theme's font, a template's
 * image — it may hold a reference instead, `asset:sha256-<64 hex digits>`: the SHA-256 of the file's
 * bytes. The file's type and size sit once in the carrier's `assets` table, keyed by the same hash.
 * Its bytes are either in that table (`data`, base64), which is how a file somebody shares carries
 * them, or beside it where the deployment serves them, which is how WE's own examples ship: the JSON
 * stays small, and a picture is fetched when something draws it.
 *
 * A reference is never a URL. Where the bytes are is the reader's to resolve — a deployment's own
 * served copy for something drawn there, the bytes themselves for something written into a space —
 * so nothing a bundle says can point outside it.
 */
import type { BundleProblem } from './bundle';

/** The prefix every reference starts with. */
export const ASSET_REF_PREFIX = 'asset:sha256-';

/** A reference, anywhere inside a string. Global: reset `lastIndex` or use it through the helpers. */
const ASSET_REF = /asset:sha256-([0-9a-f]{64})/g;

/** The largest file a bundle may carry, in bytes. */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

/** The most all of a bundle's files may come to, in bytes. */
export const MAX_ASSETS_BYTES = 100 * 1024 * 1024;

/** One file, as a carrier's `assets` table lists it. */
export interface BundleAsset {
  /** Its media type: `image/jpeg`, `audio/mpeg`, `font/woff2`. */
  type: string;
  /** Its size in bytes. */
  size: number;
  /** The bytes, base64 with no `data:` prefix — present in a file that carries its own. */
  data?: string;
}

/** A carrier's files, by the hex SHA-256 of each one's bytes. */
export type BundleAssets = Record<string, BundleAsset>;

/** The reference for the file whose SHA-256 is `hash` (64 lowercase hex digits). */
export const assetRef = (hash: string): string => `${ASSET_REF_PREFIX}${hash}`;

/** Whether `value` is exactly one reference. */
export const isAssetRef = (value: unknown): value is string =>
  typeof value === 'string' && /^asset:sha256-[0-9a-f]{64}$/.test(value);

/**
 * The kinds of file a bundle may carry: pictures, sound, film and type. Each is only ever drawn as
 * what it is — an image, a player, a face — where nothing in it runs, an SVG's script included.
 */
export function isAssetType(type: string): boolean {
  return /^(image|audio|video|font)\/[a-z0-9.+-]+$/.test(type);
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'weba',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'font/woff': 'woff',
  'font/woff2': 'woff2',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
};

/**
 * The file name a file is served and stored under: its hash and the extension its type is known by,
 * so a server that guesses a type from a name guesses right.
 */
export function assetFileName(hash: string, type: string): string {
  return `${hash}.${EXTENSIONS[type] ?? 'bin'}`;
}

/** The type a file named by {@link assetFileName} is, from its extension; undefined for one it never writes. */
export function assetTypeOfExtension(ext: string): string | undefined {
  return Object.entries(EXTENSIONS).find(([, known]) => known === ext)?.[0];
}

/** Every reference anywhere in `value`, by hash, in the order first met. */
export function assetRefsIn(value: unknown): string[] {
  const found = new Set<string>();
  walkStrings(value, (text) => {
    for (const match of text.matchAll(ASSET_REF)) found.add(match[1]);
  });
  return [...found];
}

/**
 * `value` with every reference replaced by what `to` answers for its hash: a URL to draw it from, or
 * a `data:` URL holding it. A copy; `value` is left as it was. A hash `to` answers nothing for keeps
 * its reference.
 */
export function replaceAssetRefs<T>(value: T, to: (hash: string) => string | undefined): T {
  return mapStrings(value, (text) =>
    text.includes(ASSET_REF_PREFIX) ? text.replace(ASSET_REF, (ref, hash: string) => to(hash) ?? ref) : text,
  ) as T;
}

/**
 * What is wrong with a carrier's files, each with where: a reference to a file the table does not
 * list, a table entry that is not a file a bundle may carry, one too large, bytes that do not match
 * the size said. With `bytesInFile`, every file must bring its bytes — a file somebody shares cannot
 * lean on a deployment's copy.
 */
export function assetProblems(
  carrier: Record<string, unknown>,
  options: { bytesInFile?: boolean; path?: string } = {},
): BundleProblem[] {
  const problems: BundleProblem[] = [];
  const at = (key: string) => [options.path, 'assets', key].filter(Boolean).join('.');
  const { assets, ...rest } = carrier;
  const table = assets === undefined ? {} : assets;
  if (typeof table !== 'object' || table === null || Array.isArray(table)) {
    return [{ path: at(''), message: 'assets must be a table of files by their SHA-256' }];
  }
  let total = 0;
  for (const [hash, entry] of Object.entries(table as Record<string, unknown>)) {
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      problems.push({ path: at(hash), message: 'A file is listed by its SHA-256, as 64 lowercase hex digits' });
      continue;
    }
    if (typeof entry !== 'object' || entry === null) {
      problems.push({ path: at(hash), message: 'Not a file: needs its type and size' });
      continue;
    }
    const { type, size, data } = entry as Record<string, unknown>;
    if (typeof type !== 'string' || !isAssetType(type))
      problems.push({ path: `${at(hash)}.type`, message: `Not a kind of file a bundle may carry: ${String(type)}` });
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 0)
      problems.push({ path: `${at(hash)}.size`, message: 'Needs its size in bytes' });
    else {
      total += size;
      if (size > MAX_ASSET_BYTES)
        problems.push({ path: at(hash), message: `Larger than a bundle may carry (${MAX_ASSET_BYTES} bytes)` });
    }
    if (data === undefined) {
      if (options.bytesInFile)
        problems.push({ path: `${at(hash)}.data`, message: 'This file does not carry its bytes' });
    } else if (typeof data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
      problems.push({ path: `${at(hash)}.data`, message: 'The bytes must be base64' });
    } else if (typeof size === 'number' && base64Bytes(data) !== size) {
      problems.push({ path: `${at(hash)}.data`, message: `Holds ${base64Bytes(data)} bytes, not the ${size} said` });
    }
  }
  if (total > MAX_ASSETS_BYTES)
    problems.push({ path: at(''), message: `More than a bundle may carry in all (${MAX_ASSETS_BYTES} bytes)` });
  for (const hash of assetRefsIn(rest)) {
    if (!(hash in (table as Record<string, unknown>)))
      problems.push({ path: at(hash), message: `Refers to a file it does not list (${assetRef(hash)})` });
  }
  return problems;
}

/** How many bytes a base64 string holds. */
export function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

function walkStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === 'string') visit(value);
  else if (Array.isArray(value)) for (const item of value) walkStrings(item, visit);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) walkStrings(item, visit);
}

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, map)]));
  return value;
}
