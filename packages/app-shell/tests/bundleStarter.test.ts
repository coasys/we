/**
 * What a new space can start with: the app's starters when it came in a bundle the seed builds in,
 * otherwise the deployment's, then an empty space — and what each one writes, counted from its records.
 */
import { NO_STARTER, spaceStarterChoices, starterIncludes } from '@shared/bundles/bundleStarter';
import type { SpaceStarter } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const seedStarter: SpaceStarter = { id: 'seed', name: 'Workshop' };
const appStarter: SpaceStarter = { id: 'app', name: 'Kit', description: 'A tree and a view', icon: 'dna' };
const builtIn = [
  {
    bundleId: 'coasys',
    name: 'Coasys app',
    brand: { name: 'Coasys' },
    starters: [appStarter],
    recordTypes: [],
    workflows: [],
  },
  { bundleId: 'plain', name: 'Plain', starters: [], recordTypes: [], workflows: [] },
];
const inApp = (bundle?: string) => ({ source: bundle ? { bundle, version: '1', piece: 'app' } : undefined });
const ids = (facts: Parameters<typeof spaceStarterChoices>[0]) => spaceStarterChoices(facts).map((c) => c.id);

describe('what a new space can start with', () => {
  it('leads with the app’s starter, named by its brand, while an app that brings one is in use', () => {
    const [first] = spaceStarterChoices({ app: inApp('coasys'), builtIn, seed: [seedStarter] });
    expect(first).toMatchObject({ id: 'app', name: 'Kit', icon: 'dna', app: 'Coasys', starter: appStarter });
    // In place of the deployment's, not beside it.
    expect(ids({ app: inApp('coasys'), builtIn, seed: [seedStarter] })).toEqual(['app', NO_STARTER]);
  });

  it('leads with the deployment’s in WE’s own app, and in an app that brings none', () => {
    expect(ids({ app: inApp(), builtIn, seed: [seedStarter] })).toEqual(['seed', NO_STARTER]);
    expect(ids({ app: inApp('plain'), builtIn, seed: [seedStarter] })).toEqual(['seed', NO_STARTER]);
  });

  it('leaves out an installed app’s starter — it is somebody else’s, and not asked about yet', () => {
    // An installed app's bundle is never among the seed's, whatever starters it carries.
    expect(ids({ app: inApp('stranger'), builtIn, seed: [seedStarter] })).toEqual(['seed', NO_STARTER]);
  });

  it('says which app a kit came with, so a space made from it is set up for that app', () => {
    const [first] = spaceStarterChoices({ app: inApp('coasys'), builtIn, seed: [seedStarter] });
    expect(first.bundleId).toBe('coasys');
    const [seed] = spaceStarterChoices({ app: inApp(), builtIn, seed: [seedStarter] });
    expect(seed.bundleId).toBeUndefined();
  });

  it('counts the app’s record types and workflows among what its kit includes', () => {
    const types = [{ name: 'Question', manifest: { version: '1', entities: {} } }];
    const flows = [{ name: 'Discuss', entities: ['Question'], states: [{ name: 'raised' }], transitions: [] }];
    const bringing = [{ ...builtIn[0], recordTypes: [...types, { ...types[0], name: 'Position' }], workflows: flows }];
    const [first] = spaceStarterChoices({ app: inApp('coasys'), builtIn: bringing, seed: undefined });
    expect(first.includes).toBe('2 record types · 1 workflow');
  });

  it('leaves out the empty space when a starter already opens on a blank template of the space’s own', () => {
    const blank: SpaceStarter = { id: 'blank', name: 'Blank slate', template: 'blank-slate' };
    expect(ids({ app: inApp(), builtIn, seed: [blank, seedStarter] })).toEqual(['blank', 'seed']);
  });

  it('offers a built-in bundle with no starter of its own, after the default, to set a new space up for it', () => {
    const types = [{ name: 'Goal', manifest: { version: '1', entities: {} } }];
    const flows = [{ name: 'Work', entities: ['Goal'], states: [{ name: 'open' }], transitions: [] }];
    const pm = {
      bundleId: 'project-management',
      name: 'Project management',
      icon: 'kanban',
      starters: [],
      recordTypes: types,
      workflows: flows,
    };
    const facts = { app: inApp('coasys'), builtIn: [...builtIn, pm], seed: [seedStarter] };
    // The default is still the app's kit; the bundle comes after the empty space.
    expect(ids(facts)).toEqual(['app', NO_STARTER, 'bundle:project-management']);
    const choice = spaceStarterChoices(facts).at(-1);
    expect(choice).toMatchObject({
      name: 'Project management',
      icon: 'kanban',
      includes: '1 record type · 1 workflow',
      bundleId: 'project-management',
      starter: undefined,
    });
    // Where WE's own app is in use, the default is still the deployment's starter.
    expect(ids({ ...facts, app: inApp() })[0]).toBe('seed');
    // A bundle that brings nothing to set up is not a choice.
    expect(ids({ ...facts, builtIn })).toEqual(['app', NO_STARTER]);
  });

  it('offers an empty space, last, which applies no starter', () => {
    const choices = spaceStarterChoices({ app: inApp(), builtIn, seed: undefined });
    expect(choices).toHaveLength(1);
    expect(choices[0]).toMatchObject({ id: NO_STARTER, name: 'Empty space', starter: undefined });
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

  it('names an entity it has no word for by the entity', () => {
    expect(starterIncludes({ id: 'kit', records: [{ entity: 'Badge' }, { entity: 'Badge' }] })).toBe('2 Badges');
  });

  it('is empty for a starter that writes nothing', () => {
    expect(starterIncludes({ id: 'settings-only', settings: { autoInterpret: true } })).toBe('');
  });
});
