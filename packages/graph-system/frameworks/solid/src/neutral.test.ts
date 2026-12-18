/**
 * The graph reports gestures as neutral data and names nobody's writes: what a drag, a drop or an
 * undo means is the template's. A graph file naming a host's store or operation would be the graph
 * deciding it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOTS = ['../src', '../../../core/src', '../../../protocol/src'].map(
  (dir) => new URL(dir + '/', import.meta.url),
);

function sources(dir: URL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(new URL(entry.name + '/', dir))
      : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
        ? [join(dir.pathname, entry.name)]
        : [],
  );
}

describe('graph-system', () => {
  it('names no host store and no declared operation', () => {
    const offending = ROOTS.flatMap(sources).filter((file) =>
      /\b(?:recordStore|spaceStore|ops\.[a-z]+\.[a-z]|core\.(?:placeCard|placeCards|styleCards|clearPlacements|connectRecords))\b/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offending).toEqual([]);
  });
});
