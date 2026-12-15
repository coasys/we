/**
 * Copying a page from the editor, as the session's host answers it.
 *
 * A slot's page stays as it is for everyone; its copy is a new view, and the reader is shown it in the
 * slot where the page was. A section's copy takes the section's place, so no slot is set.
 */
import { solidReactivity } from '@we/reactivity-solid';
import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { editorSessionHost, type SessionTemplates } from '../src/shared/editorSessionHost';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import type { ForkViewDeps } from '../src/shared/stores/space/forkView';

function setup(opts: { admin?: boolean } = {}) {
  const reactivity = solidReactivity;
  const params: [string, string][] = [];
  const errors: string[] = [];
  const spaceTemplates: TemplateSchema[] = [];
  const fork: ForkViewDeps = {
    space: {
      routableViews: () => [
        {
          id: 'cards',
          segment: 'cards',
          schema: { id: 'cards', type: 'Column', meta: { name: 'Cards', role: 'view' } },
        },
      ],
      slotViewPool: () => [
        {
          id: 'slot:channel',
          schema: { type: 'Column', meta: { name: 'Channel', role: 'view', draws: [{ subject: 'space' }] } },
        },
      ],
      enabledViewIds: () => ['cards'],
      setViewEnabled: async () => {},
      reorderViews: async () => {},
    } as never,
    policy: { canAdministerCurrentSpace: () => opts.admin ?? true },
    dataset: { currentDataset: () => ({ id: 'ds' }) } as never,
    template: {
      spaceTemplates: () => spaceTemplates,
      saveTemplateAs: async (schema: TemplateSchema) => {
        spaceTemplates.push({ ...schema, id: 'made' });
        return true;
      },
    } as never,
  };
  let host!: ReturnType<typeof editorSessionHost>;
  const quiet = () => undefined;
  reactivity.root(() => {
    host = editorSessionHost({
      reactivity,
      platform: createTestPlatform(),
      toasts: { info: quiet, success: quiet, warning: quiet, error: (message: string) => void errors.push(message) },
      firstScreen: { open: () => false },
      sessionStore: { backendPorts: () => null as never },
      datasetStore: {
        currentDataset: () => null,
        currentDatasetEntities: () => [],
        rootDataset: () => null,
        datasets: () => [],
      },
      shapeStore: { spaceDefined: () => [] },
      templateStore: {} as unknown as SessionTemplates,
      routeStore: { setParam: (key: string, value: string | null) => void params.push([key, String(value)]) },
      themes: {} as never,
      editTarget: {} as never,
      fork: () => fork,
    });
  });
  return { host, params, errors, spaceTemplates };
}

describe('the editor host copying a page', () => {
  it('shows the copy of a slot’s page in that slot for this reader, as a new view named after the page', async () => {
    const { host, params, spaceTemplates } = setup();
    expect(await host.forkView!('slot:channel')).toBe('made');
    expect(params).toEqual([['view-channel', 'made']]);
    expect(spaceTemplates[0].meta?.name).toBe('Channel copy');
  });

  it('sets no slot for a section, which takes its own place', async () => {
    const { host, params } = setup();
    expect(await host.forkView!('cards')).toBe('made');
    expect(params).toEqual([]);
  });

  it('sets no slot when the copy is refused, and says why', async () => {
    const { host, params, errors } = setup({ admin: false });
    expect(await host.forkView!('slot:channel')).toBeNull();
    expect(params).toEqual([]);
    expect(errors).toHaveLength(1);
  });
});
