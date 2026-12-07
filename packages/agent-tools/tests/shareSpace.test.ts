/**
 * share_space: the space saved as an app file or shared in the marketplace, through the host, and
 * always asked first — sharing reaches people outside the space.
 */
import { describe, expect, it } from 'vitest';

import { assistantToolsets, createShareToolset, SHARE_SPACE } from '../src';

const may = { template: true, theme: true, models: true, flows: true, policy: true };

describe('share_space', () => {
  it('saves a file or publishes, through the host, with the details given', async () => {
    const published: unknown[] = [];
    const toolset = createShareToolset({
      save: async () => 'Saved as an app.',
      publish: async (details) => {
        published.push(details);
        return 'Shared in the marketplace.';
      },
    });
    expect((await toolset.call(SHARE_SPACE, { where: 'file' })).text).toBe('Saved as an app.');
    expect(
      (await toolset.call(SHARE_SPACE, { where: 'marketplace', name: ' Tool library ', description: '' })).text,
    ).toBe('Shared in the marketplace.');
    expect(published).toEqual([{ name: 'Tool library' }]);
  });

  it('offers only a file without a marketplace, and says what failed', async () => {
    const toolset = createShareToolset({
      save: () => Promise.reject(new Error('the disk is full')),
    });
    const [tool] = toolset.tools;
    expect((tool.parameters as { properties: { where: { enum: string[] } } }).properties.where.enum).toEqual(['file']);
    expect((await toolset.call(SHARE_SPACE, { where: 'marketplace' })).text).toMatch(/^Error: There is no marketplace/);
    expect((await toolset.call(SHARE_SPACE, { where: 'file' })).text).toBe(
      'Error: The space was not shared: the disk is full',
    );
  });

  it('still asks while the space is being set up', () => {
    const toolsets = assistantToolsets({
      data: { describeSpace: async () => '', findRecords: async () => [], readRecord: async () => null } as never,
      share: { save: async () => '', publish: async () => '' },
      may,
      setup: true,
    });
    const tool = toolsets.flatMap((t) => t.tools).find((t) => t.name === SHARE_SPACE);
    expect(tool?.confirm?.({ where: 'marketplace' })).toMatch(/marketplace, for anyone to install/);
  });
});
