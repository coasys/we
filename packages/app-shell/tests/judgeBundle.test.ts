/**
 * What an install screen says about a bundle is worked out from its templates, never read from it.
 */
import { judgeBundle, modulesNamedBy } from '@shared/bundles/judgeBundle';
import { describeCapabilities } from '@shared/templateAcceptance';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { Bundle } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const meta = (name: string, role?: string) => ({ name, description: '', icon: 'x', ...(role ? { role } : {}) });

const species = {
  name: 'Species',
  manifest: {
    version: '1',
    entities: {
      Species: {
        extends: 'WeNode',
        properties: { name: { type: 'string', predicate: 'we://shape/test/name' } },
        relations: {},
      },
    },
  },
};

const bundle = (): Bundle =>
  ({
    format: 'we-bundle',
    formatVersion: 1,
    id: 'field-guide',
    version: '1.0.0',
    name: 'Field guide',
    description: '',
    icon: 'binoculars',
    app: {
      id: 'app',
      type: 'Column',
      meta: meta('Guide', 'app'),
      children: [
        { type: '$part', props: { id: 'host.sidebar' } },
        { type: 'we-text', children: [{ $: 'weApp.templates.appTemplateId' }] },
      ],
    },
    templates: [
      {
        id: 'shell',
        type: 'Column',
        meta: meta('Guide shell'),
        children: [
          { type: '$part', props: { id: 'call.startCallButton' } },
          { type: 'we-text', children: [{ $: 'modules.polls.voting' }] },
        ],
      },
      {
        id: 'map',
        type: 'Column',
        meta: meta('Map', 'view'),
        children: [
          // Named, not declared: a module this build lacks is reported, and its parts draw empty.
          { type: 'we-text', children: [{ $: 'modules.globe.drawsSpace' }] },
          { type: 'we-button', props: { onClick: { $invoke: 'weApp.runtime.trustAgent', args: ['did:x'] } } },
          { type: 'we-text', children: [{ $: 'identity.memberDids' }] },
        ],
      },
    ],
    theme: { id: 'moss', name: 'Moss', overrides: {} },
    recordTypes: [species],
    display: { spaces: 'ours', template: 'shell' },
  }) as unknown as Bundle;

const deps = {
  requiredBy: () => [],
  hasModule: (id: string) => id === 'call' || id === 'polls',
  moduleInstalled: (id: string) => id === 'call',
  moduleName: (id: string) => ({ call: 'Calls', polls: 'Polls' })[id] ?? id,
  vocabulary: {
    WeNode: CORE_MANIFEST.entities.WeNode,
    Space: CORE_MANIFEST.entities.Space,
    LocationBlock: CORE_MANIFEST.entities.LocationBlock,
  },
};

describe('judging a bundle', () => {
  const judged = judgeBundle(bundle(), deps);

  it('lists what it adds, by name', () => {
    expect(judged.refusals).toEqual([]);
    expect(judged.adds).toEqual({
      app: 'Guide',
      spaceTemplates: ['Guide shell'],
      views: ['Map'],
      pages: [],
      themes: ['Moss'],
      recordTypes: ['Species'],
      operations: [],
      workflows: [],
    });
  });

  describe('its operations', () => {
    const name = (text: unknown) => ({ create: { entity: 'Species', fields: { name: text } } });
    const withOps = (operations: Record<string, unknown>) =>
      ({ ...bundle(), formatVersion: 2, operations }) as unknown as Bundle;

    it('are listed under the bundle’s id, and their writes count towards what it can do', () => {
      const result = judgeBundle(
        withOps({
          spot: { description: 'Name a species.', params: { text: { type: 'string' } }, steps: [name({ $: 'text' })] },
          twice: {
            description: 'Name two.',
            steps: [{ call: { operation: 'field-guide.spot', args: { text: 'a' } } }, name('b')],
          },
          rename: {
            description: 'Rename this space.',
            steps: [{ update: { entity: 'Space', id: 's', fields: { name: 'x' } } }],
          },
        }),
        deps,
      );
      expect(result.refusals).toEqual([]);
      expect(result.adds.operations).toEqual(['field-guide.spot', 'field-guide.twice', 'field-guide.rename']);
      expect(result.groups).toContain('content');
      expect(result.groups).toContain('space-settings');
    });

    it('refuse the bundle when they do not validate', () => {
      const result = judgeBundle(
        withOps({ spot: { description: 'Bad.', steps: [name({ $: 'me.did' }), { call: { operation: 'other.x' } }] } }),
        deps,
      );
      expect(result.refusals).toEqual([
        'Its operations are not valid — operations.spot.steps.0.create.fields.name: "me" is not bound here — an operation reads its params, invoker, invokedAt and what earlier steps named',
        'Its operations are not valid — operations.spot.steps.1.call.operation: no operation "other.x" is known',
      ]);
    });
  });

  it('names the brand and the sign-in screen it brings', () => {
    const branded = {
      ...bundle(),
      brand: { name: 'Field Guide' },
      bootScreen: { type: 'Column', children: [{ type: 'CredentialField', props: { purpose: 'unlock' } }] },
    } as Bundle;
    const result = judgeBundle(branded, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds).toMatchObject({ brand: 'Field Guide', bootScreen: true });
  });

  it('refuses a sign-in screen without the app’s own password field', () => {
    const own = {
      ...bundle(),
      bootScreen: { type: 'Column', children: [{ type: 'we-input', props: { type: 'password' } }] },
    } as Bundle;
    expect(judgeBundle(own, deps).refusals.join(' ')).toMatch(/no password field/);
  });

  it('takes WE’s sign-in form, placed as a part, as the password field it holds', () => {
    const recomposed = {
      ...bundle(),
      bootScreen: { type: 'Column', children: [{ type: '$part', props: { id: 'host.signIn.form' } }] },
    } as Bundle;
    expect(judgeBundle(recomposed, deps).refusals.join(' ')).not.toMatch(/no password field/);
    // Another part is not one: only the form holds the field.
    const other = {
      ...bundle(),
      bootScreen: { type: 'Column', children: [{ type: '$part', props: { id: 'host.signIn.accounts' } }] },
    } as Bundle;
    expect(judgeBundle(other, deps).refusals.join(' ')).toMatch(/no password field/);
  });

  it('judges a space gate of the app’s own as the app, placing WE’s parts for the steps', () => {
    const gated = {
      ...bundle(),
      spaceGate: {
        type: 'Column',
        children: [
          {
            type: '$if',
            props: {
              condition: { $: "weApp.spaces.spaceGate == 'join'" },
              then: { type: '$part', props: { id: 'host.spaceGate.join' } },
              else: { type: '$part', props: { id: 'host.spaceGate.initialize' } },
            },
          },
        ],
      },
    } as Bundle;
    const result = judgeBundle(gated, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds).toMatchObject({ spaceGate: true });
    // Reading which case stands is chrome's, at the app tier: agreed to, and said.
    expect(result.groups).toContain('space-admin');
  });

  it('judges a space panel of the app’s own as the app, placing WE’s settings as a part', () => {
    const panelled = {
      ...bundle(),
      spacePanel: { type: 'Column', children: [{ type: '$part', props: { id: 'host.spacePanel.settings' } }] },
    } as Bundle;
    const result = judgeBundle(panelled, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds).toMatchObject({ spacePanel: true });
  });

  it('judges a create-space dialog of the app’s own as the app, placing WE’s form as a part', () => {
    const own = { ...bundle(), createSpace: { type: '$part', props: { id: 'host.createSpace.form' } } } as Bundle;
    const result = judgeBundle(own, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds).toMatchObject({ createSpace: true });
  });

  it('judges the app at the chrome tier and everything else at the space tier', () => {
    // The app reads the agent's library, which only chrome may; that is granted, and said.
    expect(judged.capabilities.join(' ')).toMatch(/templates/i);
    // A section trusting an agent is past the space tier: admitted, and reported as inert.
    expect(judged.blocked).toContain('weApp.runtime.trustAgent');
    expect(judged.blocked).not.toContain('weApp.templates.appTemplateId');
  });

  it('judges a page at the chrome tier, as the app is, and lists it', () => {
    const { app: _app, templates: _templates, display: _display, ...rest } = bundle();
    const page = (id: string) => ({
      id,
      type: 'Column',
      meta: meta('About', 'page'),
      children: [{ type: 'we-text', children: [{ $: 'weApp.templates.appTemplateId' }] }],
    });
    // The same read, reached by a page and by a space template: only the page is granted it.
    const result = judgeBundle({ ...rest, pages: [page('about')] } as unknown as Bundle, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds.pages).toEqual(['About']);
    expect(result.blocked).not.toContain('weApp.templates.appTemplateId');
    const asShell = { ...page('shell'), meta: meta('Shell') };
    expect(judgeBundle({ ...rest, templates: [asShell] } as unknown as Bundle, deps).blocked).toContain(
      'weApp.templates.appTemplateId',
    );
  });

  const baseScreen = (reads: string[]) => ({
    id: 'base',
    type: 'Column',
    meta: meta('Before sign-in', 'base'),
    children: reads.map(($) => ({ type: 'we-text', children: [{ $ }] })),
  });

  it('judges the screens before a session at their own fixed tier, and says it brings them', () => {
    const base = baseScreen(['weApp.start.stage', 'weApp.start.did', 'weApp.start.devices']);
    const result = judgeBundle({ ...bundle(), base } as unknown as Bundle, deps);
    expect(result.refusals).toEqual([]);
    expect(result.adds.base).toBe(true);
    // Where it connects, the identity's custody and its devices: the three kinds of read it is for.
    for (const read of ['weApp.start.stage', 'weApp.start.did', 'weApp.start.devices']) {
      expect(result.blocked).not.toContain(read);
    }
    expect(result.groups).toEqual(expect.arrayContaining(['session', 'keys', 'devices']));
    // The same read from a space template is past its tier.
    const asShell = { ...base, id: 'shell2', meta: meta('Shell 2') };
    const shells = judgeBundle({ ...bundle(), templates: [asShell] } as unknown as Bundle, deps);
    expect(shells.blocked).toContain('weApp.start.stage');
    expect(shells.adds.base).toBeUndefined();
  });

  it('grants the screens before a session nothing an app has only because somebody signed in', () => {
    // A space's administration and the library: the app's tier holds them, a base's does not.
    const reads = ['weApp.templates.appTemplateId', 'weApp.spaces.spaceGate'];
    const { app: _app, templates: _templates, display: _display, ...rest } = bundle();
    const result = judgeBundle({ ...rest, base: baseScreen(reads) } as unknown as Bundle, deps);
    expect(result.blocked).toEqual(expect.arrayContaining(reads));
    expect(result.groups).not.toContain('library');
    expect(result.groups).not.toContain('space-admin');
    // The same two reads in the app itself are granted.
    const asApp = { ...baseScreen(reads), id: 'app', meta: meta('Guide', 'app') };
    const app = judgeBundle({ ...rest, app: asApp } as unknown as Bundle, deps);
    for (const read of reads) expect(app.blocked).not.toContain(read);
  });

  it('splits modules into those to turn on and those this build does not have', () => {
    expect(judged.modulesToTurnOn).toEqual([{ id: 'polls', name: 'Polls' }]);
    expect(judged.modulesNotInBuild).toEqual(['globe']);
  });

  it("labels a bundle naming WE's own app contracts as needing WE, and installs it", () => {
    expect(judged.refusals).toEqual([]);
    // `weApp.templates.appTemplateId` in the app and `weApp.runtime.trustAgent` in a section.
    expect(judged.weOnly).toBe("Needs WE: uses 2 of WE's own app contracts (runtime, templates)");
    const { app: _app, templates, ...rest } = bundle();
    const neutral = templates!.map((t) => ({
      ...t,
      children: (t.children as { children?: { $?: string }[] }[]).filter(
        (child) => !JSON.stringify(child).includes('weApp.'),
      ),
    }));
    expect(judgeBundle({ ...rest, templates: neutral } as unknown as Bundle, deps).weOnly).toBeUndefined();
  });

  it('refuses a template that declares a module this build does not have, naming it', () => {
    const { app: _app, templates, ...rest } = bundle();
    const declaring = templates!.map((t) =>
      t.id === 'map' ? { ...t, meta: { ...t.meta, requires: { modules: ['globe'] } } } : t,
    );
    const result = judgeBundle({ ...rest, templates: declaring } as unknown as Bundle, deps);
    expect(result.refusals).toEqual([
      '"Map" is not a template this app can draw — "Map" needs the "globe" module, which this deployment does not have',
    ]);
  });

  it('keeps what it found as groups and module ids, for a later version to be compared against', () => {
    expect(describeCapabilities(judged.groups)).toEqual(judged.capabilities);
    // Every module it needs — calls, already on, as well as the two above — since one turned off later
    // must still count as agreed to rather than new.
    expect([...judged.modules].sort()).toEqual(['call', 'globe', 'polls']);
  });

  it('refuses a record type named like one that already exists, or one that does not validate', () => {
    const clash = bundle();
    clash.recordTypes = [{ ...species, name: 'Space', manifest: { version: '1', entities: { Space: {} } } }] as never;
    expect(judgeBundle(clash, deps).refusals.join(' ')).toMatch(/"Space" has the name/);

    const broken = bundle();
    broken.recordTypes = [
      { ...species, manifest: { version: '1', entities: { Species: { extends: 'Nowhere' } } } },
    ] as never;
    expect(judgeBundle(broken, deps).refusals.join(' ')).toMatch(/not a valid definition/);
  });

  it('refuses a template the renderer would not accept', () => {
    const bad = bundle();
    bad.templates![0] = { id: 'shell', type: 'Column', meta: { name: 'Bad' }, children: [42] } as never;
    expect(judgeBundle(bad, deps).refusals.join(' ')).toMatch(/not a template this app can draw/);
  });
});

describe('the names a template lists', () => {
  const host = {
    recordTypes: { TaskBlock: 'we://TaskBlock' },
    workflows: {},
    operations: { 'core.createRecord': 'we://operations/createRecord' },
  };
  /** The bundle with one more view, writing `requires`, that queries Species and calls `ops` operations. */
  const withView = (requires: Record<string, unknown>, ops: string[] = []) => {
    const b = bundle();
    b.templates!.push({
      id: 'list',
      type: 'Column',
      meta: { ...meta('List', 'view'), requires: { contracts: {}, ...requires } },
      $queries: { species: { entity: 'Species' } },
      children: ops.map((op) => ({
        type: 'we-button',
        props: { onClick: { $invoke: `ops.${op}` } },
        children: ['Go'],
      })),
    } as never);
    return judgeBundle(b, { ...deps, names: host });
  };

  it("refuses a template that uses the bundle's own record type without listing it", () => {
    expect(withView({}).refusals.join(' ')).toMatch(/uses the kind of record “Species” without listing it/);
  });

  it("installs one that lists it at the bundle's IRI, and refuses one listing another", () => {
    expect(withView({ recordTypes: { Species: 'we://bundle/field-guide/Species' } }).refusals).toEqual([]);
    expect(withView({ recordTypes: { Species: 'https://x.example/Species' } }).refusals.join(' ')).toMatch(
      /the app brings it as we:\/\/bundle\/field-guide\/Species/,
    );
  });

  it('installs a listed operation the host provides, and refuses one neither it nor the app does', () => {
    const species = { Species: 'we://bundle/field-guide/Species' };
    expect(
      withView({ recordTypes: species, operations: { 'core.createRecord': 'we://operations/createRecord' } }, [
        'core.createRecord',
      ]).refusals,
    ).toEqual([]);
    expect(
      withView({ recordTypes: species, operations: { 'core.nothing': 'we://operations/nothing' } }, [
        'core.nothing',
      ]).refusals.join(' '),
    ).toMatch(/needs the operation “core.nothing”/);
  });
});

describe('modules a template reaches by name', () => {
  it('finds parts, store reads and declared needs, and never a host part', () => {
    expect(
      modulesNamedBy({
        type: 'Column',
        meta: { requires: { modules: ['globe'] } },
        children: [
          { type: '$part', props: { id: 'host.rail' } },
          { type: '$part', props: { id: 'transcribe.transcriptFeed' } },
          { type: 'we-text', props: { hidden: { $: '!modules.call.active' } } },
        ],
      }).sort(),
    ).toEqual(['call', 'globe', 'transcribe']);
  });

  it('leaves out a module the template does without, so installing it turns nothing on for it', () => {
    expect(
      modulesNamedBy({
        type: 'Column',
        meta: { requires: { modules: ['call'], optionalModules: ['flux'] } },
        children: [
          { type: 'we-text', props: { hidden: { $: '!modules.call.active' } } },
          { type: 'we-text', props: { hidden: { $: '!modules.flux' } } },
        ],
      }),
    ).toEqual(['call']);
  });
});
