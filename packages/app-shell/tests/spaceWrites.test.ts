/**
 * How a change to a space's record is shown where nothing follows it live — on the held record and
 * the space on screen — and how a failed one is said.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { Space } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { createSpaceWrites, type SpaceWrites } from '../src/shared/stores/space/writes';
import { reactivityPorts } from './support/engines';
import { type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const dispose of disposers.splice(0)) dispose();
  });

  async function build(): Promise<{ h: SpaceHarness; spaces: SpaceList; writes: SpaceWrites; shown: string[] }> {
    const h = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    await Space.create((await h.datasets.get('ds-a')).handle, { uuid: 'ds-a', name: 'The Allotment' });
    const shown: string[] = [];
    let spaces!: SpaceList;
    let writes!: SpaceWrites;
    disposers.push(
      h.reactivity.root(() => {
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        writes = createSpaceWrites({
          ...h.ctx,
          spaces,
          onScreen: {
            currentSpace: () => null,
            showOnScreen: (_ds, fields) => void shown.push(JSON.stringify(fields)),
          },
        });
      }),
    );
    await spaces.members.loadSpaces();
    return { h, spaces, writes, shown };
  }

  it('shows fields on the held record and on the space on screen when that is the space', async () => {
    const { h, spaces, writes, shown } = await build();
    const ds = await h.datasets.get('ds-a');
    writes.publishSpaceFields(ds, { threadMode: 'flat' });
    expect(spaces.heldSpace(ds)?.threadMode).toBe('flat');
    // Not on screen: the row alone.
    expect(shown).toEqual([]);
    h.datasets.show('ds-a');
    writes.publishSpaceFields(ds, { threadMode: 'fractal' });
    expect(shown).toEqual(['{"threadMode":"fractal"}']);
  });

  it('says a space write that could not be stored, once, whatever it was', async () => {
    const { h, writes } = await build();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    writes.reportSpaceSave('enabledViews', new Error('disk full'));
    expect(h.toasts.said).toEqual(['error: Could not save this change for the space.']);
  });
});
