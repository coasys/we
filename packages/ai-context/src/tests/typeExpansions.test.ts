/**
 * The expansions `cem.ts` keeps by hand for the unions the analyzer leaves opaque, held to the
 * unions themselves. `TextVariant` gained `display` in `@we/primitives`; its copy here did not, and
 * the validator warned on every `variant: 'display'` as a value the component does not take.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { typeExpansions } from '../extractors/cem';

const TYPES = readFileSync(resolve(import.meta.dirname, '../../../design-system/3-primitives/src/types.ts'), 'utf8');

/** The members of `export type <name> = 'a' | 'b' …;` in the primitives' types, or undefined. */
function unionIn(source: string, name: string): string[] | undefined {
  const match = new RegExp(`export type ${name} =([^;]+);`).exec(source);
  if (!match) return undefined;
  const members = match[1]
    .split('|')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return members.every((m) => /^'[^']*'$/.test(m)) ? members : undefined;
}

describe('hand-kept type expansions', () => {
  it('list every value of the union they stand for, and no other', () => {
    let checked = 0;
    for (const [name, expansion] of Object.entries(typeExpansions)) {
      const source = unionIn(TYPES, name);
      if (!source) continue;
      checked++;
      expect(new Set(expansion.split('|').map((p) => p.trim())), name).toEqual(new Set(source));
    }
    // TextVariant at least; a rename that made this check nothing would pass silently otherwise.
    expect(checked).toBeGreaterThan(0);
  });
});
