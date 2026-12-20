import { describe, expect, it } from 'vitest';

import { embedFontFiles } from './embedFontFiles';
import { themeFromTokensCss } from './fromTokensCss';

const files: Record<string, Uint8Array> = { 'fonts/inter.woff2': new Uint8Array([1, 2, 3]) };
const read = (path: string) => files[path];

describe('a design’s font files, embedded', () => {
  it('turns a local file into a data: URL the tokens reader carries', () => {
    const { css, skipped } = embedFontFiles(
      `@font-face { font-family: 'Inter'; src: url('fonts/inter.woff2') format('woff2'); font-weight: 400; }`,
      read,
    );
    expect(skipped).toEqual([]);
    expect(themeFromTokensCss(css).theme.fontFaces).toEqual([
      { family: 'Inter', src: 'data:font/woff2;base64,AQID', weight: '400' },
    ]);
  });

  it('names what it leaves as a reference, and touches nothing outside a face', () => {
    const source = `@font-face { font-family: A; src: url(https://x.test/a.woff2); }
      @font-face { font-family: B; src: url(missing.woff2); }
      @font-face { font-family: C; src: url(c.svg); }
      :root { --we-surface-image: url(fonts/inter.woff2); }`;
    const { css, skipped } = embedFontFiles(source, read);
    expect(css).toBe(source);
    expect(skipped).toEqual([
      'https://x.test/a.woff2: a remote file; download it beside the stylesheet',
      'missing.woff2: not found',
      'c.svg: not a font file a theme carries (woff2, woff, ttf, otf)',
    ]);
  });
});
