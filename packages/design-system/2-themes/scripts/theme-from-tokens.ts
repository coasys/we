#!/usr/bin/env node
/**
 * A design's tokens → a theme, printed as JSON:
 *
 *   pnpm theme:from-tokens path/to/tokens.css
 *   pnpm theme:from-tokens path/to/tokens.json [--dark path/to/dark.json | --light path/to/light.json]
 *
 * A stylesheet in WE's own variable names or shadcn's (`--background`, `--primary`, `--radius`), told
 * apart by which it uses; font files an `@font-face` names beside it are embedded first. A `.json`
 * file is a DTCG token file, with the other mode as a second file. What it could not take goes to
 * stderr, one line each. See `src/fromTokensCss.ts`, `src/fromShadcnCss.ts` and `src/fromDtcg.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { embedFontFiles } from '../src/embedFontFiles';
import { themeFromDtcg } from '../src/fromDtcg';
import { isShadcnCss, themeFromShadcnCss } from '../src/fromShadcnCss';
import { themeFromTokensCss, type TokensCssTheme } from '../src/fromTokensCss';

const args = process.argv.slice(2);
const path = args.find((arg, i) => !arg.startsWith('--') && !['--dark', '--light'].includes(args[i - 1] ?? ''));
if (!path) {
  console.error('usage: theme-from-tokens <tokens.css | tokens.json> [--dark other.json | --light other.json]');
  process.exit(2);
}
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;

let read: TokensCssTheme;
if (path.endsWith('.json')) {
  const modeFlag = args.includes('--dark') ? '--dark' : args.includes('--light') ? '--light' : undefined;
  const other = modeFlag ? args[args.indexOf(modeFlag) + 1] : undefined;
  read = themeFromDtcg(
    json(path),
    modeFlag && other ? { mode: modeFlag === '--dark' ? 'dark' : 'light', tokens: json(other) } : undefined,
  );
} else {
  // A face's file beside the stylesheet is carried in the theme, so the design's own type comes with it.
  const folder = dirname(resolve(path));
  const { css, skipped } = embedFontFiles(readFileSync(path, 'utf8'), (file) => {
    const full = resolve(folder, file);
    return existsSync(full) ? readFileSync(full) : undefined;
  });
  for (const line of skipped) console.error(`font not embedded: ${line}`);
  // A stylesheet in shadcn's names is renamed to WE's first.
  read = isShadcnCss(css) ? themeFromShadcnCss(css) : themeFromTokensCss(css);
}
console.log(JSON.stringify(read.theme, null, 2));
for (const line of read.unread) console.error(`${line.includes(' guessed to be ') ? 'guessed' : 'not taken'}: ${line}`);
