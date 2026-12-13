/*
 * Every store a host contract is kept in reaches the bags templates and chrome are drawn with.
 *
 * `TemplateProvider` builds those bags from one object it lists by hand, and a bag fills a contract
 * namespace from whichever of its stores it was given — silently, with no error for a store that is
 * missing. The assistant's store was missing, so `shell.assistantOpen` read as nothing in every
 * template: a button that opens the assistant showed while it was already open, and pressing it,
 * like the rail's Assistant button, did nothing. Read from the source because mounting the provider means
 * composing the whole app, and the list is the thing that goes wrong.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CONTRACT_HOMES } from '../src/shared/registries/templateSurface';

const source = readFileSync(
  fileURLToPath(new URL('../src/frameworks/solid/providers/TemplateProvider.tsx', import.meta.url)),
  'utf8',
);

/** The names in `const stores: Stores = { … }`, the object every bag is built from. */
function listed(): Set<string> {
  const start = source.indexOf('const stores: Stores = {');
  const end = source.indexOf('\n  };', start);
  expect(start, 'TemplateProvider no longer builds `const stores: Stores`').toBeGreaterThan(-1);
  const body = source.slice(start, end);
  return new Set([...body.matchAll(/^\s{4}(\w+)(?:,|:)/gm)].map((match) => match[1]));
}

describe('the stores the template bags are built from', () => {
  it('include every store a host contract is kept in', () => {
    const names = listed();
    const homes = new Set(Object.values(CONTRACT_HOMES).flatMap((stores) => Object.keys(stores)));
    const missing = [...homes].filter((store) => !names.has(store)).sort();
    expect(missing).toEqual([]);
  });
});
