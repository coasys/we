/**
 * The social DNAs a space can install, as a registry: one entry for every built-in bundle with the
 * bundle's own words, the deployment's starters when the app brings none, and what each includes
 * counted from what it holds.
 */
import {
  appBringsStarters,
  defaultSocialDna,
  type InstalledDesign,
  leadingStarter,
  socialDnaEntry,
  socialDnaList,
  socialDnaOf,
  starterIncludes,
} from '@shared/bundles/socialDna';
import { seedBundlePieces } from '@shared/registries/seedBundles';
import type { SpaceStarter } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const seedStarter: SpaceStarter = { id: 'seed', name: 'Workshop', description: 'A room to work in', icon: 'hammer' };
const appStarter: SpaceStarter = {
  id: 'app',
  name: 'Kit',
  description: 'A starter that is not the bundle’s own line',
  icon: 'dna',
  records: [{ entity: 'TaskState' }],
};
const types = [{ name: 'Goal', manifest: { version: '1', entities: {} } }];
const flows = [{ name: 'Work', entities: ['Goal'], states: [{ name: 'open' }], transitions: [] }];
const builtIn = [
  {
    bundleId: 'coasys',
    name: 'Coasys',
    description: 'Conversations, calls and the work that comes out of them.',
    icon: 'tree-structure',
    starters: [appStarter],
    recordTypes: types,
    workflows: flows,
  },
  {
    bundleId: 'plain',
    name: 'Plain',
    description: 'Only a name and a line.',
    starters: [],
    recordTypes: [],
    workflows: [],
  },
  {
    bundleId: 'project-management',
    name: 'Project management',
    description: 'Goals as a tree, and the work under them.',
    icon: 'kanban',
    starters: [],
    recordTypes: types,
    workflows: flows,
  },
];
const inApp = (bundle?: string) => ({ source: bundle ? { bundle, version: '1', piece: 'app' } : undefined });
const ids = (facts: Parameters<typeof socialDnaList>[0]) => socialDnaList(facts).map((entry) => entry.id);

describe('the social DNA registry', () => {
  it('lists every built-in bundle, whatever it holds, in the bundle’s own words', () => {
    const list = socialDnaList({ app: inApp(), builtIn, seed: undefined });
    // No filter: a bundle with nothing to install is in the list too.
    expect(list.map((entry) => entry.id)).toEqual(['coasys', 'plain', 'project-management']);
    expect(list[0]).toMatchObject({
      name: 'Coasys',
      description: 'Conversations, calls and the work that comes out of them.',
      icon: 'tree-structure',
      bundleId: 'coasys',
    });
    // Each says what it is itself: no description is written for them.
    expect(list[2].description).toBe('Goals as a tree, and the work under them.');
    expect(new Set(list.map((entry) => entry.description)).size).toBe(list.length);
    expect(list[1]).toMatchObject({ icon: 'package', includes: '' });
  });

  it('counts what an entry includes from its starter, record types and workflows', () => {
    const list = socialDnaList({ app: inApp(), builtIn, seed: undefined });
    expect(list[0].includes).toBe('1 task state · 1 record type · 1 workflow');
    expect(list[2].includes).toBe('1 record type · 1 workflow');
  });

  it('takes the bundle’s first starter, which is what a new space gets from it', () => {
    const second: SpaceStarter = { id: 'second' };
    const list = socialDnaList({
      app: inApp(),
      builtIn: [{ ...builtIn[0], starters: [appStarter, second] }],
      seed: undefined,
    });
    expect(list[0].starter).toBe(appStarter);
  });

  it('lists the deployment’s starters as entries when the app in use brings none', () => {
    const list = socialDnaList({ app: inApp(), builtIn, seed: [seedStarter] });
    expect(list.map((entry) => entry.id)).toEqual(['coasys', 'plain', 'project-management', 'seed']);
    expect(list.at(-1)).toMatchObject({
      name: 'Workshop',
      description: 'A room to work in',
      icon: 'hammer',
      starter: seedStarter,
    });
    expect(list.at(-1)?.bundleId).toBeUndefined();
    expect(ids({ app: inApp('plain'), builtIn, seed: [seedStarter] })).toContain('seed');
  });

  it('leaves the deployment’s starters out when the app in use brings its own: the kit takes their place', () => {
    expect(ids({ app: inApp('coasys'), builtIn, seed: [seedStarter] })).toEqual([
      'coasys',
      'plain',
      'project-management',
    ]);
  });

  it('leaves an installed app out — it is somebody else’s, and never among the seed’s bundles', () => {
    expect(ids({ app: inApp('stranger'), builtIn, seed: undefined })).toEqual([
      'coasys',
      'plain',
      'project-management',
    ]);
  });

  const design = (more: Partial<InstalledDesign> = {}): InstalledDesign => ({
    id: 'commons',
    name: 'Commons',
    icon: 'plant',
    spaceTemplates: ['commons--commons'],
    recordTypes: [],
    ...more,
  });

  it('lists a design this agent installed after the deployment’s own, and never ticks it', () => {
    const installed = [design({ starters: [{ id: 'kit', name: 'Commons kit' }] })];
    const list = socialDnaList({ app: inApp(), builtIn, seed: [seedStarter], installed });
    expect(list.map((entry) => entry.id)).toEqual(['coasys', 'plain', 'project-management', 'seed', 'commons']);
    expect(list.at(-1)).toMatchObject({ name: 'Commons', icon: 'plant', bundleId: 'commons' });
    expect(list.at(-1)?.starter?.id).toBe('commons:kit');
    expect(defaultSocialDna({ app: inApp(), builtIn, seed: [seedStarter], installed }, list)).toEqual(['seed']);
    expect(socialDnaOf(installed[0])).toBe('commons');
  });

  it('leaves the template and theme a design’s kit names by their bundle ids to the copies the space gets', () => {
    const kit = { id: 'kit', settings: { defaultTemplateId: 'own', defaultThemeId: 'look', autoInterpret: true } };
    const list = socialDnaList({
      app: inApp(),
      builtIn,
      seed: [seedStarter],
      installed: [design({ starters: [kit] })],
    });
    expect(list.find((entry) => entry.id === 'commons')?.starter?.settings).toEqual({ autoInterpret: true });
  });

  it('starts a design with no kit as this deployment starts a space, less the template, which is the design’s', () => {
    const seed: SpaceStarter = {
      id: 'seed',
      template: 'blank',
      policy: 'community',
      settings: { defaultThemeId: 'dark', autoInterpret: true },
      records: [{ entity: 'SignalType' }],
    };
    const list = socialDnaList({ app: inApp(), builtIn, seed: [seed], installed: [design()] });
    expect(list.find((entry) => entry.id === 'commons')?.starter).toEqual({
      id: 'commons:commons',
      name: 'Commons',
      description: '',
      icon: 'plant',
      policy: 'community',
      settings: { autoInterpret: true },
      records: [{ entity: 'SignalType' }],
    });
  });

  it('leaves installed designs out where the app in use brings its own kit, and any with no interface', () => {
    expect(ids({ app: inApp('coasys'), builtIn, seed: [seedStarter], installed: [design()] })).not.toContain('commons');
    expect(appBringsStarters({ app: inApp('coasys'), builtIn })).toBe(true);
    expect(appBringsStarters({ app: inApp('plain'), builtIn })).toBe(false);
    const bare = design({ spaceTemplates: undefined });
    expect(ids({ app: inApp(), builtIn, seed: [seedStarter], installed: [bare] })).not.toContain('commons');
    expect(socialDnaOf(bare)).toBeUndefined();
  });

  it('says which entries a space starts as: the ones that give it a template', () => {
    const looks: SpaceStarter = { id: 'looks', name: 'Looks', settings: { defaultTemplateId: 'room' } };
    const carries: SpaceStarter = {
      id: 'carries',
      name: 'Carries',
      template: 'own',
    };
    const design: InstalledDesign = {
      id: 'design',
      name: 'Design',
      icon: 'package',
      spaceTemplates: ['t'],
      recordTypes: [],
    };
    const startsAs = Object.fromEntries(
      socialDnaList({ app: inApp(), builtIn, seed: [seedStarter, looks, carries], installed: [design] }).map(
        (entry) => [entry.id, entry.startsAs],
      ),
    );
    // A kit — records, record types, workflows — is added to whatever the space looks like.
    expect(startsAs).toMatchObject({ coasys: false, plain: false, 'project-management': false, seed: false });
    // A starter naming a template, or carrying one, and an installed design (whose template the space
    // gets a copy of) each give the space its look.
    expect(startsAs).toMatchObject({ looks: true, carries: true, design: true });
  });

  it('marks the entry the app in use came in, and none under an app of no bundle', () => {
    const fromApp = (app: ReturnType<typeof inApp>) =>
      socialDnaList({ app, builtIn, seed: [seedStarter], installed: [] })
        .filter((entry) => entry.fromApp)
        .map((entry) => entry.id);
    expect(fromApp(inApp('coasys'))).toEqual(['coasys']);
    expect(fromApp(inApp())).toEqual([]);
  });

  it('ticks the kits the app’s start comes with', () => {
    const facts = {
      app: inApp('coasys'),
      builtIn: builtIn.map((b) =>
        b.bundleId === 'coasys' ? { ...b, starters: [{ ...b.starters![0], kits: ['project-management'] }] } : b,
      ),
      seed: undefined,
    };
    expect(defaultSocialDna(facts, socialDnaList(facts))).toEqual(['coasys', 'project-management']);
  });

  it('hands a template an entry without what installing it does', () => {
    const [first] = socialDnaList({ app: inApp(), builtIn, seed: undefined });
    const seen = socialDnaEntry(first);
    expect(seen).not.toHaveProperty('starter');
    expect(seen).not.toHaveProperty('bundleId');
    expect(Object.keys(seen).sort()).toEqual([
      'comesWith',
      'contents',
      'counts',
      'description',
      'fromApp',
      'hue',
      'icon',
      'id',
      'includes',
      'name',
      'origin',
      'picture',
      'startsAs',
    ]);
  });

  it('lists what an entry brings: its record types, and its flows with their steps toned by where they sit', () => {
    const [first] = socialDnaList({ app: inApp(), builtIn, seed: undefined });
    expect(first.contents.recordTypes.length).toBe(first.counts.recordTypes);
    expect(first.contents.flows.length).toBe(first.counts.flows);
    const moving = {
      ...builtIn[0],
      workflows: [
        {
          name: 'DesignReview',
          entities: [],
          states: [{ name: 'asked' }, { name: 'in-review' }, { name: 'agreed' }],
          transitions: [
            { from: 'asked', to: 'in-review' },
            { from: 'in-review', to: 'agreed' },
          ],
        },
      ],
    };
    const [flow] = socialDnaList({ app: inApp(), builtIn: [moving], seed: undefined })[0].contents.flows;
    expect(flow.label).toBe('Design review');
    expect(flow.steps).toEqual([
      { label: 'Asked', tone: 'start' },
      { label: 'In review', tone: 'mid' },
      { label: 'Agreed', tone: 'done' },
    ]);
  });

  it('counts what an entry brings as numbers, and draws each in a hue of its own name', () => {
    const list = socialDnaList({ app: inApp(), builtIn, seed: [seedStarter], installed: [] });
    expect(list[0].counts).toEqual({ views: 0, recordTypes: 1, flows: 1 });
    expect(list.at(-1)?.counts).toEqual({ views: 0, recordTypes: 0, flows: 0 });
    expect(list.map((entry) => entry.origin)).toEqual(['built-in', 'built-in', 'built-in', 'built-in']);
    // The same hue on every load, from the id alone.
    expect(socialDnaList({ app: inApp(), builtIn, seed: undefined })[0].hue).toBe(list[0].hue);
  });

  it('is made of the manifests the seed builds in, none of them left out or given another description', () => {
    const list = socialDnaList({ app: inApp(), builtIn: seedBundlePieces, seed: undefined });
    expect(list.map((entry) => entry.id)).toEqual(seedBundlePieces.map((pieces) => pieces.bundleId));
    for (const [index, pieces] of seedBundlePieces.entries()) {
      expect(list[index].name).toBe(pieces.name);
      expect(list[index].description).toBe(pieces.description);
      expect(list[index].description).not.toBe('');
    }
  });
});

describe('what is ticked until somebody ticks otherwise', () => {
  const defaults = (app: ReturnType<typeof inApp>, seed?: SpaceStarter[]) => {
    const facts = { app, builtIn, seed };
    return defaultSocialDna(facts, socialDnaList(facts));
  };

  it('is the app in use, when it came in a listed bundle that brings a starter', () => {
    expect(defaults(inApp('coasys'), [seedStarter])).toEqual(['coasys']);
  });

  it('adds the deployment’s first starter when the app’s bundle brings none, or there is no bundle', () => {
    expect(defaults(inApp('plain'), [seedStarter])).toEqual(['plain', 'seed']);
    expect(defaults(inApp(), [seedStarter, { id: 'other' }])).toEqual(['seed']);
  });

  it('is nothing for an app that is not listed and a deployment with no starter', () => {
    expect(defaults(inApp('stranger'))).toEqual([]);
    expect(defaults(inApp())).toEqual([]);
  });
});

describe('the starter a space takes from what is ticked', () => {
  it('is none when nothing brings one', () => {
    expect(leadingStarter([])).toBeUndefined();
  });

  it('takes one template, policy and input from the first that names one, and every setting, later winning', () => {
    const a: SpaceStarter = { id: 'a', settings: { x: 1, y: 1 }, input: true };
    const b: SpaceStarter = { id: 'b', settings: { y: 2 }, template: 'blank', policy: 'community', input: false };
    const c: SpaceStarter = { id: 'c', template: 'other', policy: 'open' };
    expect(leadingStarter([a, b, c])).toEqual({
      id: 'a+b+c',
      settings: { x: 1, y: 2 },
      input: true,
      template: 'blank',
      policy: 'community',
    });
    // Records stay with the starters, each written by its own.
    expect(leadingStarter([appStarter])).not.toHaveProperty('records');
  });
});

describe('what a starter includes', () => {
  it('counts what it writes by what each record is, and a collection by its kind', () => {
    const starter: SpaceStarter = {
      id: 'kit',
      records: [
        { entity: 'SignalType' },
        { entity: 'TaskState' },
        { entity: 'TaskState' },
        { entity: 'InvolvementType' },
        { $id: 'canvas', entity: 'CollectionBlock', fields: { kind: 'canvas' }, in: '$root' },
        { $id: 'board', entity: 'CollectionBlock', fields: { kind: 'board' }, in: '$root' },
      ],
    };
    expect(starterIncludes(starter)).toBe('1 reaction · 2 task states · 1 way to be involved · a canvas · a board');
  });

  it('leaves out what sits inside another of its records — a board’s columns are the board', () => {
    const starter: SpaceStarter = {
      id: 'kit',
      records: [
        { $id: 'board', entity: 'CollectionBlock', fields: { kind: 'board' }, in: '$root' },
        { entity: 'CollectionBlock', fields: { kind: 'column' }, in: '$board' },
        { entity: 'CollectionBlock', fields: { kind: 'column' }, in: '$board' },
      ],
    };
    expect(starterIncludes(starter)).toBe('a board');
  });

  it('names topics and kinds of connection in words', () => {
    expect(
      starterIncludes({ id: 'k', records: [{ entity: 'Topic' }, { entity: 'Topic' }, { entity: 'RelationshipType' }] }),
    ).toBe('2 topics · 1 kind of connection');
  });

  it('names an entity it has no word for by the entity', () => {
    expect(starterIncludes({ id: 'kit', records: [{ entity: 'Badge' }, { entity: 'Badge' }] })).toBe('2 Badges');
  });

  it('is empty for a starter that writes nothing', () => {
    expect(starterIncludes({ id: 'settings-only', settings: { autoInterpret: true } })).toBe('');
  });
});
