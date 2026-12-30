/**
 * The space's settings and vocabularies written by their operations — as Settings, a template or an
 * agent invokes them — with the host's work around each registered against it, over the space store
 * composed whole: the spaces list's row for a space not on screen, the discovery listing, the
 * sections and modules a space has before it decides, the kinds of involvement read again, and a
 * write drawn on the space on screen from the moment it is pressed, put back when it fails.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { InvolvementType, RoleGrant, RoleRevocation, Space, TaskState } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InvokeOptions } from '../src/shared/invokeOperation';
import type { PolicyStore } from '../src/shared/stores/PolicyStore';
import { resolveEnabledModules } from '../src/shared/stores/space/enabledModules';
import { createSpaceStore, type SpaceStore, type SpaceStoreLends } from '../src/shared/stores/SpaceStore';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { reactivityPorts } from './support/engines';
import { testOperations, testPredictions } from './support/operations';
import { administrationSlot, policyBeside } from './support/policy';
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
    store: SpaceStore;
    policy: PolicyStore;
    lends: SpaceStoreLends;
    /** Invoke a core operation as Settings does: in the dataset named, as this agent, failures said. */
    op: (
      name: string,
      args: Record<string, unknown>,
      dataset?: string,
      more?: Partial<InvokeOptions>,
    ) => Promise<unknown>;
    record: (dataset: string) => Promise<Space>;
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
      { id: 'ds-global', name: 'we-global' },
    ]);
    for (const id of ['ds-a', 'ds-b']) {
      await Space.create((await h.datasets.get(id)).handle, { uuid: id, name: `Space ${id}` });
    }
    h.datasets.setDirectory('global', 'ds-global');
    const { reactivity, ctx } = h;
    let store!: SpaceStore;
    let lends!: SpaceStoreLends;
    let policy!: PolicyStore;
    disposers.push(
      reactivity.root(() => {
        const slot = administrationSlot(reactivity);
        ({ store, lends } = createSpaceStore({
          operations: testOperations,
          workflowWatches: createWorkflowWatches({
            reactivity,
            sessionStore: ctx.sessionStore,
            datasetStore: ctx.datasetStore,
          }),
          reactivity,
          platform: h.platform,
          toasts: ctx.toasts,
          firstScreen: ctx.firstScreen,
          sessionStore: ctx.sessionStore,
          datasetStore: ctx.datasetStore,
          profileStore: {
            profileFor: () => undefined,
            fetchProfile: () => Promise.resolve(undefined),
            personOf: (did: string) => did,
            didsOf: (did: string) => [did],
          } as never,
          routeStore: {
            segments: () => [],
            currentPath: () => '/',
            params: () => ({}),
            navigate: () => {},
            setParam: () => {},
          },
          shapeStore: {
            addRecordTypes: () => Promise.resolve([]),
            interpretationCandidatesFor: () => Promise.resolve({ candidates: [], installed: [] }),
          } as never,
          recordStore: { interpretable: () => [], entitiesLoaded: () => true },
          shellStore: {
            activeView: () => '',
            closeView: () => {},
            dockGeometry: () => ({}),
            revealDock: () => {},
            toggleModulePanel: () => {},
          } as never,
          layoutStore: {
            dockGeometry: () => ({}),
            revealDock: () => {},
            toggleModulePanel: () => {},
          },
          templateStore: {
            appTemplate: () => ({ type: 'Column' }),
            preloadSpaceTemplates: () => Promise.resolve(),
            currentTemplate: { type: 'Column' },
            allTemplates: () => [],
            draftOf: () => undefined,
            defaultTemplateId: () => '',
          } as never,
          host: {
            signalOrder: { reset: () => {}, orders: () => ({}), hold: () => {} },
          },
          administration: slot.administration,
          emailCheck: () => null,
        }));
        ({ policyStore: policy } = policyBeside(
          {
            reactivity,
            platform: h.platform,
            toasts: ctx.toasts,
            sessionStore: ctx.sessionStore,
            datasetStore: ctx.datasetStore,
          },
          store,
          slot,
        ));
      }),
    );
    // As `wireHost` registers them.
    for (const [name, steps] of Object.entries(lends.hostSteps)) disposers.push(testOperations.hostSteps(name, steps));
    await store.loadSpaces();
    const record = async (dataset: string) =>
      (await Space.findAll((await h.datasets.get(dataset)).handle, { where: { uuid: dataset } }))[0];
    const op = async (name: string, args: Record<string, unknown>, dataset = 'ds-a', more = {}) =>
      testOperations.invoke(`core.${name}`, args, {
        dataset: (await h.datasets.get(dataset)).handle,
        invoker: ME,
        notify: (message) => ctx.toasts.error(message),
        ...more,
      });
    return { h, store, policy, lends, op, record };
  }

  /** The row the list of spaces draws for a dataset. */
  const row = (store: SpaceStore, id: string) => store.spaces().find((entry) => entry.id === id);

  async function enter(h: SpaceHarness, id: string) {
    h.datasets.show(id);
    await flush();
  }

  /** A gate a write waits at before its real run: drawn already, not yet landed. */
  function held() {
    let open!: (fail?: Error) => void;
    const gate = new Promise<void>((resolve, reject) => (open = (fail) => (fail ? reject(fail) : resolve())));
    return { before: () => gate, open };
  }

  it('shows a space’s new name on the spaces list though nothing follows that space, and lists it again', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const bakery = await record('ds-b');
    await op('updateSpaceMeta', { space: bakery.id, discovery: 'listed', name: 'The Bakery' }, 'ds-b');
    expect(row(store, 'ds-b')).toMatchObject({ name: 'The Bakery', discovery: 'listed' });
    const listed = await Space.findAll((await h.datasets.get('ds-global')).handle);
    expect(listed.map((space) => [space.uuid, space.name])).toEqual([['ds-b', 'The Bakery']]);

    // Made hidden, it leaves the listing.
    await op('updateSpaceMeta', { space: bakery.id, discovery: 'hidden' }, 'ds-b');
    expect(await Space.findAll((await h.datasets.get('ds-global')).handle)).toEqual([]);
  });

  it('shows a space’s hue on the spaces list and the listing, and takes it away from both', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const bakery = await record('ds-b');
    await op('updateSpaceMeta', { space: bakery.id, discovery: 'listed' }, 'ds-b');
    expect(row(store, 'ds-b')?.hue).toBeUndefined();

    await op('setSpaceHue', { space: bakery.id, hue: 200 }, 'ds-b');
    expect((await record('ds-b')).hue).toBe(200);
    expect(row(store, 'ds-b')?.hue).toBe(200);
    await vi.waitFor(async () =>
      expect((await Space.findAll((await h.datasets.get('ds-global')).handle)).map((space) => space.hue)).toEqual([
        200,
      ]),
    );

    // No hue takes it away: the row has none, so the space is drawn in the hue its id gives.
    await op('setSpaceHue', { space: bakery.id }, 'ds-b');
    expect(row(store, 'ds-b')?.hue).toBeUndefined();
    expect('hue' in row(store, 'ds-b')!).toBe(false);
    await vi.waitFor(async () => {
      const [listed] = await Space.findAll((await h.datasets.get('ds-global')).handle);
      expect(typeof listed.hue).not.toBe('number');
    });
  });

  it('refuses a hue that is not a whole degree on the wheel, and keeps the one there was', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const allotment = await record('ds-a');
    await op('setSpaceHue', { space: allotment.id, hue: 40 });
    await expect(op('setSpaceHue', { space: allotment.id, hue: 360 })).rejects.toThrow();
    await expect(op('setSpaceHue', { space: allotment.id, hue: 12.5 })).rejects.toThrow();
    expect((await record('ds-a')).hue).toBe(40);
    expect(row(store, 'ds-a')?.hue).toBe(40);
  });

  it('writes a space’s first module list whole from what it has before it decides', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const bakery = await record('ds-b');
    await op('setModuleEnabled', { space: bakery.id, module: 'polls', on: true }, 'ds-b');
    const written = (await record('ds-b')).enabledModules as string[];
    // The fallback came with it: the first switch pinned what was on by default.
    const fallback = resolveEnabledModules(undefined);
    expect(written).toEqual(fallback.includes('polls') ? fallback : [...fallback, 'polls']);
    expect(store.mySpaces().find((space) => space.uuid === 'ds-b')?.enabledModules).toEqual(written);
  });

  it('draws a model ticked for new conversations on the space at once, and puts it back when the write fails', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const allotment = await record('ds-a');
    const gate = held();
    const press = op('setSpaceInterpretation', { space: allotment.id, entity: 'DecisionBlock', on: true }, 'ds-a', {
      before: gate.before,
    });
    await vi.waitFor(() => expect(store.currentSpace()?.extractionTargets).toContain('DecisionBlock'));
    // From the fallback the host knows: the space held no list, and keeps the two it always started with.
    expect(store.currentSpace()?.extractionTargets).toEqual(['TaskBlock', 'EventBlock', 'DecisionBlock']);
    gate.open(new Error('the backend went away'));
    await expect(press).rejects.toThrow('the backend went away');
    await vi.waitFor(() => expect(store.currentSpace()?.extractionTargets).toBeFalsy());
  });

  it('refuses switching interpretation off for a member who does not administer the space', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const allotment = await record('ds-a');
    // Somebody else holds `admin`, so having made the space does not make this person its administrator.
    await RoleGrant.create((await h.datasets.get('ds-a')).handle, { role: 'admin', agent: 'did:test:somebody' });
    await expect(op('setSpaceInterpretation', { space: allotment.id, autoInterpret: false })).rejects.toMatchObject({
      code: 'notAdmin',
    });
    expect(h.toasts.said).toEqual([
      'error: Only whoever administers this space can change how its own conversation is interpreted.',
    ]);
    await RoleGrant.create((await h.datasets.get('ds-a')).handle, { role: 'admin', agent: ME });
    await op('setSpaceInterpretation', { space: allotment.id, autoInterpret: false });
    await vi.waitFor(() => expect(store.autoInterpret()).toBe(false));
  });

  it('draws a new order of the states at once, and puts the old one back when the write fails', async () => {
    const { h, store, op, record } = await build();
    await enter(h, 'ds-a');
    const allotment = await record('ds-a');
    await op('createTaskState', { name: 'To do', semantic: 'open' });
    await op('createTaskState', { name: 'Done', semantic: 'done' });
    await vi.waitFor(() => expect(store.taskStates().map((s) => s.slug)).toEqual(['to-do', 'done']));

    const gate = held();
    const press = op('reorderTaskStates', { space: allotment.id, slugs: ['done', 'to-do'] }, 'ds-a', {
      before: gate.before,
    });
    await vi.waitFor(() => expect(store.taskStates().map((s) => s.slug)).toEqual(['done', 'to-do']));
    gate.open(new Error('the backend went away'));
    await expect(press).rejects.toThrow();
    await vi.waitFor(() => expect(store.taskStates().map((s) => s.slug)).toEqual(['to-do', 'done']));

    await op('reorderTaskStates', { space: allotment.id, slugs: ['done', 'to-do'] });
    await flush();
    expect(store.taskStates().map((s) => s.slug)).toEqual(['done', 'to-do']);
  });

  it('names a state in the space it is invoked in, and tells extraction the states a task may be put in', async () => {
    const { h, store, op } = await build();
    await enter(h, 'ds-a');
    const hints = vi.spyOn(h.ports.schemas, 'setInterpretationHints');
    // No space given — as an agent's create names none: the host reads the space's record.
    await op('createTaskState', { name: 'Doing', semantic: 'active' });
    expect(store.taskStates().map((s) => s.slug)).toEqual(['doing']);
    expect(hints).toHaveBeenCalledWith(expect.anything(), 'TaskBlock', {
      propHints: { 'we://status': expect.stringContaining('"doing"') },
    });
    const handle = (await h.datasets.get('ds-a')).handle;
    expect((await TaskState.findAll(handle)).map((state) => state.slug)).toEqual(['doing']);
  });

  it('sends a member’s rename without the agreement they left as it was, and normalises a requirement', async () => {
    const { h, store, op } = await build();
    await enter(h, 'ds-a');
    const handle = (await h.datasets.get('ds-a')).handle;
    const grant = await RoleGrant.create(handle, { role: 'admin', agent: ME });
    await op('createTaskState', { name: 'Review', semantic: 'active' });
    await op('updateTaskState', { slug: 'review', approvals: 2 });
    await op('addTaskStateEvidence', { slug: 'review', requirement: { entity: 'comment', via: 'responses', min: 1 } });
    await vi.waitFor(() => expect(store.taskStates()[0].evidence).toHaveLength(1));
    // Somebody else made admin, and this person no longer one: having made the space no longer counts.
    await RoleGrant.create(handle, { role: 'admin', agent: 'did:test:somebody' });
    await RoleRevocation.create(handle, { grant: grant.id });

    // As the edit form sends it: every field it shows, the agreement unchanged.
    await op('updateTaskState', {
      slug: 'review',
      name: 'In review',
      approvals: 2,
      approverKind: '',
      evidence: store
        .taskStates()[0]
        .evidence.map((g) => ({ entity: g.entity, where: g.where, via: g.via, min: g.min })),
    });
    expect(store.taskStates()).toMatchObject([{ slug: 'review', name: 'In review', approvals: 2 }]);
    await expect(op('updateTaskState', { slug: 'review', approvals: 3 })).rejects.toMatchObject({ code: 'notAdmin' });
  });

  it('reads the kinds of involvement again once one is named or retired, since nothing follows them', async () => {
    const { h, store, op } = await build();
    await enter(h, 'ds-a');
    await op('createInvolvementType', { name: 'Shepherd', appliesTo: ['TaskBlock', 'EventBlock'] });
    expect(store.involvementKinds().map((kind) => [kind.slug, kind.appliesTo])).toEqual([
      ['shepherd', ['TaskBlock', 'EventBlock']],
    ]);
    const handle = (await h.datasets.get('ds-a')).handle;
    expect((await InvolvementType.findAll(handle))[0].appliesTo).toEqual(['TaskBlock', 'EventBlock']);
    await op('setInvolvementTypeRetired', { slug: 'shepherd', retired: true });
    expect(store.offeredInvolvementKinds()).toEqual([]);
  });

  it('turns on a section of a space named by its dataset, for host code, through the operation', async () => {
    const { h, store, record } = await build();
    await enter(h, 'ds-a');
    await store.setViewEnabled('calendar', true, 'ds-b');
    const written = (await record('ds-b')).enabledViews as string[];
    expect(written).toContain('calendar');
    expect(store.mySpaces().find((space) => space.uuid === 'ds-b')?.enabledViews).toEqual(written);
  });

  it('changes one role at a time, in the order asked', async () => {
    const { h, policy } = await build();
    await enter(h, 'ds-a');
    await RoleGrant.create((await h.datasets.get('ds-a')).handle, { role: 'admin', agent: ME });
    await vi.waitFor(() => expect(policy.canAdministerCurrentSpace()).toBe(true));
    // Two presses before either has written: the second reads what the first left, so one role is made.
    await Promise.all([policy.createRole({ name: 'Steward' }), policy.createRole({ name: 'Steward' })]);
    await flush();
    expect(policy.roles().filter((role) => role.slug === 'steward')).toHaveLength(1);
    expect(h.toasts.said).toEqual(['error: This space already has one called that.']);
  });
});
