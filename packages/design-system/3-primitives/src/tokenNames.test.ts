/**
 * Every token a primitive or component reads exists.
 *
 * A misspelt token is not an error anywhere: `var()` takes its fallback, or none, and the element
 * draws as if no theme were there. `we-drop-zone` read `--we-animation-transition-200`, so its
 * transitions ignored the theme's motion speed and a person's reduced motion; `we-live-cursor` read
 * `--we-z-index-sticky`, which has no fallback, so cursors could sit under the content they point at.
 *
 * Checked against the token stylesheets the tokens package builds, for the token families only: a
 * component's own variables (`--we-drop-zone-ring`), the theme's (`--we-theme-*`) and the roles are
 * written elsewhere, and a name built at runtime (`--we-size-${step}`) cannot be read here.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const DS = path.resolve(import.meta.dirname, '../..');
const TOKEN_FAMILY =
  /^--we-(space|radius|size|font|line-height|letter-spacing|shadow|transition|animation|ease|z|border-width|component-height|avatar-size|duration)-/;

function files(dir: string, test: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && test(e.name))
    .map((e) => path.join(e.parentPath, e.name));
}

const defined = new Set(
  files(path.join(DS, '1-tokens/dist/css'), (n) => n.endsWith('.css')).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/(--we-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
  ),
);

const sources = [path.join(DS, '3-primitives/src'), path.join(DS, '4-components/src')].flatMap((dir) =>
  files(dir, (n) => /\.(tsx?|s?css)$/.test(n) && !n.includes('.test.')),
);

describe('token names', () => {
  it('finds the token stylesheets', () => {
    expect(defined.has('--we-space-200')).toBe(true);
  });

  it('reads only tokens that exist', () => {
    const unknown: string[] = [];
    for (const file of sources) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/var\((--we-[a-z0-9-]*[a-z0-9])[,)\s]/g)) {
        if (TOKEN_FAMILY.test(name) && !defined.has(name)) unknown.push(`${path.relative(DS, file)}: ${name}`);
      }
    }
    expect([...new Set(unknown)]).toEqual([]);
  });
});
