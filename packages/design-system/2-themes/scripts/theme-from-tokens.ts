#!/usr/bin/env node
/**
 * A design's tokens.css → a theme, printed as JSON: pnpm theme:from-tokens path/to/tokens.css
 *
 * What it could not take goes to stderr, one line each. See `src/fromTokensCss.ts`.
 */
import { readFileSync } from 'node:fs';

import { themeFromTokensCss } from '../src/fromTokensCss';

const path = process.argv[2];
if (!path) {
  console.error('usage: theme-from-tokens <tokens.css>');
  process.exit(2);
}
const { theme, unread } = themeFromTokensCss(readFileSync(path, 'utf8'));
console.log(JSON.stringify(theme, null, 2));
for (const line of unread) console.error(`not taken: ${line}`);
