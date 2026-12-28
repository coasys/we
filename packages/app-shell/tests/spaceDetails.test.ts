/**
 * The space store's details part: the space's own record — the template and theme it opens with,
 * what a chosen picture is stored as, the host's work around `core.updateSpaceMeta` — and its
 * members, read once the first screen is up. The listing that work writes is
 * `spaceSettingsOperations.test.ts`'s.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import type { AgentProfileSummary } from '@we/backend-shared';
import { Space } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSpaceDetails, type SpaceDetails } from '../src/shared/stores/space/details';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    testPredictions.clear();
    vi.restoreAllMocks();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    details: SpaceDetails;
    setOnScreen: Setter<Space | null>;
    openFirstScreen: () => void;
  }

  async function build(personOf: (did: string) => string = (did) => did): Promise<Built> {
    const h = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    await Space.create((await h.datasets.get('ds-a')).handle, { uuid: 'ds-a', name: 'The Allotment' });
    const { reactivity } = h;
    let spaces!: SpaceList;
    let details!: SpaceDetails;
    let setOnScreen!: Setter<Space | null>;
    let openFirstScreen!: () => void;
    disposers.push(
      reactivity.root(() => {
        const [onScreen, writeOnScreen] = reactivity.signal<Space | null>(null);
        const [open, setOpen] = reactivity.signal(false);
        const [profiles] = reactivity.signal<AgentProfileSummary[]>([{ did: ME, name: 'Me' } as AgentProfileSummary]);
        setOnScreen = writeOnScreen;
        openFirstScreen = () => setOpen(true);
        const ctx = { ...h.ctx, firstScreen: { open, whenOpen: () => Promise.resolve() } };
        spaces = createSpaceList({
          openSecurity: () => {},
          ...ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        details = createSpaceDetails({
          ...ctx,
          profileStore: {
            profileFor: (did: string) => profiles().find((p) => p.did === did),
            fetchProfile: () => Promise.resolve(undefined),
            personOf,
          } as never,
          onScreen: { currentSpace: onScreen },
        });
      }),
    );
    await spaces.members.loadSpaces();
    h.datasets.show('ds-a');
    setOnScreen(spaces.heldSpace(await h.datasets.get('ds-a'))!);
    await flush();
    return { h, spaces, details, setOnScreen, openFirstScreen };
  }

  it('lists this agent alone until the first screen is up, then the space’s members', async () => {
    const { details, openFirstScreen } = await build();
    expect(details.members.memberDids()).toEqual([ME]);
    openFirstScreen();
    await flush();
    expect(details.members.memberDids()[0]).toBe(ME);
    expect(details.members.members().map((m) => m.did)).toEqual([ME]);
  });

  it('lists one DID per person, however many of their devices joined', async () => {
    const PERSON = 'did:example:robin';
    const PHONE = 'did:example:robin-phone';
    const LAPTOP = 'did:example:robin-laptop';
    const { h, details, openFirstScreen } = await build((did) => (did === PHONE || did === LAPTOP ? PERSON : did));
    h.ports.lifecycle.members = () => Promise.resolve([PHONE, LAPTOP]);
    openFirstScreen();
    await flush();
    expect(details.members.memberDids()).toEqual([ME, PERSON]);
  });

  it('reads the space on screen’s defaults off its record', async () => {
    const { h, spaces, details, setOnScreen } = await build();
    expect(details.members.spaceDefaultTemplateId()).toBe('');
    const ds = await h.datasets.get('ds-a');
    setOnScreen({ ...spaces.heldSpace(ds)!, defaultTemplateId: 'tpl-garden', defaultThemeId: 'theme-moss' } as Space);
    expect(details.members.spaceDefaultTemplateId()).toBe('tpl-garden');
    expect(details.members.spaceDefaultThemeId()).toBe('theme-moss');
  });

  it('makes a chosen picture into what the record stores, sized for an avatar, and stores nothing', async () => {
    const { h, details } = await build();
    const picture = new File([new Uint8Array([137, 80, 78, 71])], 'me.png', { type: 'image/png' });
    const prepared = await details.members.prepareSpaceImage('avatar', picture);
    expect(prepared).toMatchObject({ name: 'space-image', file_type: 'image/png' });
    expect(typeof prepared.data_base64).toBe('string');
    await expect(details.members.prepareSpaceImage('coverImage', new File(['x'], 'a.txt'))).rejects.toThrow();
    const [stored] = await Space.findAll((await h.datasets.get('ds-a')).handle);
    expect(stored.avatar ?? '').toBe('');
  });

  it('shows a new name and place on the spaces list once core.updateSpaceMeta lands, whoever invoked it', async () => {
    const { h, spaces, details } = await build();
    for (const [name, steps] of Object.entries(details.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    const ds = await h.datasets.get('ds-a');
    const space = spaces.heldSpace(ds)!;
    await h.ctx.runCore('updateSpaceMeta', {
      space: space.id,
      name: 'The Big Allotment',
      location: { latitude: 1, longitude: 2, city: 'Leeds' },
    });
    expect(spaces.heldSpace(ds)).toMatchObject({ name: 'The Big Allotment', location: { city: 'Leeds' } });
    await h.ctx.runCore('updateSpaceMeta', { space: space.id, clearLocation: true });
    expect(spaces.heldSpace(ds)?.location).toBeNull();
  });

  it('installs the place’s shape before a real core.updateSpaceMeta, and not for a preview of one', async () => {
    const { h, spaces, details } = await build();
    for (const [name, steps] of Object.entries(details.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    const ensure = vi.spyOn(h.ports.schemas, 'ensure');
    const ds = await h.datasets.get('ds-a');
    const args = { space: spaces.heldSpace(ds)!.id, location: { latitude: 1, longitude: 2, city: 'Leeds' } };
    // A preview writes nothing, so it installs nothing; its args are still prepared.
    await h.ctx.operations.invoke('core.updateSpaceMeta', args, {
      dataset: ds.handle,
      invoker: ME,
      preview: { key: 'place' },
      previews: h.ctx.operations.previewLayer(),
    });
    expect(ensure).not.toHaveBeenCalled();
    await h.ctx.operations.invoke('core.updateSpaceMeta', args, { dataset: ds.handle, invoker: ME });
    expect(ensure).toHaveBeenCalledTimes(1);
  });
});
