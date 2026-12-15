/**
 * The bundles checked in under `bundles/` install cleanly: every template is one this app can draw
 * and every record type is a valid definition against WE's own vocabulary.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { liveHostNames } from '@shared/bundles/hostNames';
import { judgeBundle } from '@shared/bundles/judgeBundle';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { readBundle } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const dir = resolve(import.meta.dirname, '../../../bundles');
const files = readdirSync(dir).filter((name) => name.endsWith('.bundle.json'));

describe.each(files)('%s', (file) => {
  const read = readBundle(JSON.parse(readFileSync(resolve(dir, file), 'utf-8')));

  it('is a bundle', () => {
    expect(read.problems).toEqual([]);
  });

  it('would install with nothing refused, every name its templates use listed and provided', () => {
    const judged = judgeBundle(read.bundle!, {
      requiredBy: () => [],
      hasModule: () => true,
      moduleInstalled: () => true,
      moduleName: (id) => id,
      vocabulary: CORE_MANIFEST.entities,
      names: liveHostNames(() => true),
    });
    expect(judged.refusals).toEqual([]);
  });

  // Before a session there is only `weApp.start`: a base naming anything else would draw nothing there.
  it.skipIf(!read.bundle?.base)('has an app before a session that names nothing past its tier', () => {
    const { app: _app, templates: _templates, pages: _pages, display: _display, ...rest } = read.bundle!;
    const judged = judgeBundle(rest, {
      requiredBy: () => [],
      hasModule: () => true,
      moduleInstalled: () => true,
      moduleName: (id) => id,
      vocabulary: CORE_MANIFEST.entities,
    });
    expect(judged.refusals).toEqual([]);
    expect(judged.blocked).toEqual([]);
    const named = [...JSON.stringify(read.bundle!.base).matchAll(/\bweApp\.(\w+)/g)].map(([, area]) => area);
    expect([...new Set(named)]).toEqual(['start']);
    expect(JSON.stringify(read.bundle!.base)).not.toMatch(/\b[a-z]+Store\./);
  });
});
