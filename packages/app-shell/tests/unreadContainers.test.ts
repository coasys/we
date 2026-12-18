/**
 * The unread kernel's recorded vectors — what a second host implements its unread dots against —
 * replayed against the kernel, so a change that alters an answer fails here until the vectors are
 * recorded again (`pnpm --filter @we/app-shell record:kernels`) and the diff is reviewed as the
 * behaviour change it is.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { unreadContainerIds, type UnreadContainersInput } from '../src/shared/kernels/unreadContainers';

const vectors = JSON.parse(
  readFileSync(new URL('../src/shared/kernels/vectors/unreadContainers.json', import.meta.url), 'utf8'),
) as { name: string; input: UnreadContainersInput; output: string[] }[];

describe('the unread containers kernel', () => {
  it('has vectors, and no two of the same name', () => {
    expect(vectors.length).toBeGreaterThan(0);
    const names = vectors.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(unreadContainerIds(vector.input)).toEqual(vector.output);
  });

  it('follows the markers alone: marking read changes the answer with no new read of the space', () => {
    const containers = [{ id: 'channel', $latestChild: { createdAt: '2026-09-02T00:00:00Z' } }];
    expect(unreadContainerIds({ containers, markers: [] })).toEqual(['channel']);
    const markers = [{ nodeId: 'channel', lastReadAt: '2026-09-03T00:00:00Z' }];
    expect(unreadContainerIds({ containers, markers })).toEqual([]);
  });
});
