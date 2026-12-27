/**
 * A design's `@font-face` files, embedded: each `url(<file>)` the reader can find becomes the file as
 * a `data:` URL, so the theme carries the face rather than fetching it (see `fontFaces.ts`).
 *
 * The tokens reader takes only faces held as `data:` URLs, and a design's stylesheet points at files
 * beside it. Reading the files is the caller's — the CLI resolves them against the stylesheet's own
 * folder — so this stays free of the file system. A file it cannot read, or one larger than a theme
 * may carry, is left as it was and named.
 */
import { MAX_FONT_FACE_BYTES } from './fontFaces';

const FORMATS: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

/** Bytes as base64, in chunks so a 2 MB file does not overflow the argument list. */
function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export interface EmbeddedFonts {
  css: string;
  /** Files left as references, with why. */
  skipped: string[];
}

export function embedFontFiles(css: string, readFile: (path: string) => Uint8Array | undefined): EmbeddedFonts {
  const skipped: string[] = [];
  const embedded = css.replace(/@font-face\s*\{[^}]*\}/g, (rule) =>
    rule.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, _quote: string, path: string) => {
      if (/^(data:|https?:|\/\/)/.test(path)) {
        if (!path.startsWith('data:')) skipped.push(`${path}: a remote file; download it beside the stylesheet`);
        return whole;
      }
      const extension = /\.(\w+)(?:[?#].*)?$/.exec(path)?.[1]?.toLowerCase() ?? '';
      const type = FORMATS[extension];
      if (!type) {
        skipped.push(`${path}: not a font file a theme carries (woff2, woff, ttf, otf)`);
        return whole;
      }
      const bytes = readFile(path.replace(/[?#].*$/, ''));
      if (!bytes) {
        skipped.push(`${path}: not found`);
        return whole;
      }
      if (bytes.length > MAX_FONT_FACE_BYTES) {
        skipped.push(`${path}: larger than the 2 MB a theme carries per face`);
        return whole;
      }
      return `url(data:${type};base64,${base64(bytes)})`;
    }),
  );
  return { css: embedded, skipped };
}
