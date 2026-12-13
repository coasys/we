/**
 * The declaration — what a third party's module looks like when it uses everything at once.
 */
import { validateManifest } from '@we/backend-shared';
import { checkModuleCompatibility, lintModule, moduleCapabilities, storeSurface } from '@we/module-shared';
import { markAction, markState } from '@we/module-shared';
import { describe, expect, it } from 'vitest';

import { pollOptions, tally } from './functions';
import { createModule, pollsModule } from './index';

describe('the polls module', () => {
  it('is backend- and framework-agnostic, and asks for no kernel', () => {
    expect(pollsModule.manifest.requires?.backends).toBeUndefined();
    expect(pollsModule.manifest.requires?.frameworks).toBeUndefined();
    expect(pollsModule.manifest.requires?.kernels).toBeUndefined();
    expect(checkModuleCompatibility(pollsModule, { backend: 'inmemory', framework: 'react' }).compatible).toBe(true);
    expect(checkModuleCompatibility(pollsModule, { backend: 'ad4m', framework: 'solid', kernels: [] }).compatible).toBe(
      true,
    );
  });

  it('declares a valid manifest with a blockable poll that is a node', () => {
    // `WeNode` lives in the host's vocabulary, so it is named as external — as the registry does.
    const result = validateManifest(pollsModule.contributes!.entities!.manifest, { externalEntities: ['WeNode'] });
    expect(result.valid).toBe(true);
    expect(lintModule(pollsModule).problems).toEqual([]);
    expect(pollsModule.contributes!.entities!.manifest.entities.Poll.extends).toBe('WeNode');
    expect(pollsModule.contributes!.entities!.manifest.entities.Poll.blockable).toBe(true);
  });

  it('names a card it publishes for its block, and a view with the right role', () => {
    const { blocks, parts, views } = pollsModule.contributes!;
    expect(parts?.[blocks![0].card]).toBeDefined();
    expect(views![0].meta.role).toBe('view');
    expect(views![0].id).toBe('polls');
    expect(views![0].meta.requires?.modules).toEqual({ polls: '*' });
  });

  it('is described to a person as storage in the space and nothing else alarming', () => {
    expect(moduleCapabilities(pollsModule)).toEqual(['storage:space']);
  });

  it('publishes what its card reads and keeps nothing hidden it does not need to', () => {
    const store = pollsModule.createStore!({
      signal: <T>(initial: T): [() => T, (next: T) => void] => {
        let value = initial;
        return [() => value, (next: T) => void (value = next)];
      },
      state: markState,
      action: markAction,
      selfIds: () => [],
      kernels: {},
    });
    const surface = storeSurface(store);
    expect(surface.vote?.kind).toBe('action');
    expect(surface.voting?.kind).toBe('state');
    expect(surface.revealBeforeVoting?.kind).toBe('state');
    for (const member of Object.values(surface)) expect(member.doc.length).toBeGreaterThan(10);
  });

  it('exports the one factory shape the generated registry imports', () => {
    expect(createModule({ components: {} })).toBe(pollsModule);
  });
});

describe('tally', () => {
  it('gives every declared choice a row, in order, and counts votes under them', () => {
    const rows = tally({
      votes: [{ option: 'tea' }, { option: 'tea' }, { option: 'milk' }],
      options: 'tea, coffee, milk',
    });
    expect(rows.map((r) => [r.option, r.count])).toEqual([
      ['tea', 2],
      ['coffee', 0],
      ['milk', 1],
    ]);
    expect(rows[0].share).toBeCloseTo(2 / 3);
    expect(rows.map((r) => r.leading)).toEqual([true, false, false]);
  });

  it('keeps a vote for a choice the poll no longer offers', () => {
    const rows = tally({ votes: [{ option: 'gone' }], options: 'tea' });
    expect(rows.map((r) => r.option)).toEqual(['tea', 'gone']);
  });

  it('answers with empty rows and zero shares for nothing', () => {
    expect(tally({})).toEqual([]);
    expect(tally({ options: 'a, b' }).every((r) => r.share === 0 && !r.leading)).toBe(true);
    expect(tally({ votes: 'nope', options: ['a'] })[0].count).toBe(0);
  });

  it('splits options from a string or a list', () => {
    expect(pollOptions(' a , b,,c ')).toEqual(['a', 'b', 'c']);
    expect(pollOptions(['a', ' b '])).toEqual(['a', 'b']);
    expect(pollOptions(3)).toEqual([]);
  });
});

describe('tally across one person’s computers', () => {
  const me = ['did:phone', 'did:laptop', 'did:scid:me'];

  it('reads the vote my other computer cast as mine', () => {
    const rows = tally({ votes: [{ id: 'v1', author: 'did:laptop', option: 'tea' }], options: 'tea,coffee', me });
    expect(rows.find((row) => row.mine)?.option).toBe('tea');
    expect(rows.find((row) => row.option === 'tea')?.count).toBe(1);
  });

  it('counts two of mine once, as the newest', () => {
    // A change on one computer whose removal of the other's the space refused: both stand.
    const votes = [
      { id: 'v1', author: 'did:laptop', option: 'tea', createdAt: '2026-11-01T10:00:00.000Z' },
      { id: 'v2', author: 'did:phone', option: 'coffee', createdAt: '2026-11-01T11:00:00.000Z' },
      { id: 'v3', author: 'did:them', option: 'tea', createdAt: '2026-11-01T09:00:00.000Z' },
    ];
    const rows = tally({ votes, options: 'tea,coffee', me });
    expect(rows.map((row) => [row.option, row.count, row.mine])).toEqual([
      ['tea', 1, false],
      ['coffee', 1, true],
    ]);
  });

  it('resolves two of mine written at the same moment the same, whichever is listed first', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const a = { id: 'v1', author: 'did:laptop', option: 'tea', createdAt: at };
    const b = { id: 'v2', author: 'did:phone', option: 'coffee', createdAt: at };
    const forwards = tally({ votes: [a, b], options: 'tea,coffee', me });
    const backwards = tally({ votes: [b, a], options: 'tea,coffee', me });
    expect(forwards).toEqual(backwards);
    // The larger id.
    expect(forwards.find((row) => row.mine)?.option).toBe('coffee');
    expect(forwards.reduce((sum, row) => sum + row.count, 0)).toBe(1);
  });

  it('marks nothing mine for a reader who has not voted, and counts everyone without `me`', () => {
    const votes = [
      { id: 'v1', author: 'did:laptop', option: 'tea' },
      { id: 'v2', author: 'did:phone', option: 'tea' },
    ];
    expect(tally({ votes, options: 'tea', me: ['did:someone-else'] }).some((row) => row.mine)).toBe(false);
    expect(tally({ votes, options: 'tea' })[0].count).toBe(2);
  });
});

describe('tally across everybody’s computers', () => {
  // Ana votes from two computers and both votes stand; Ben votes once. The host knows whose each
  // device is.
  const personOfDevice: Record<string, string> = {
    'did:ana-phone': 'did:scid:ana',
    'did:ana-laptop': 'did:scid:ana',
    'did:ben-desktop': 'did:scid:ben',
  };
  const host = { personOf: (did: string) => personOfDevice[did] ?? did };
  const votes = [
    { id: 'v1', author: 'did:ana-laptop', option: 'tea', createdAt: '2026-11-01T10:00:00.000Z' },
    { id: 'v2', author: 'did:ana-phone', option: 'coffee', createdAt: '2026-11-01T11:00:00.000Z' },
    { id: 'v3', author: 'did:ben-desktop', option: 'tea', createdAt: '2026-11-01T09:00:00.000Z' },
  ];
  const counts = (me: string[]) =>
    tally({ votes, options: 'tea,coffee', me }, host).map((row) => [row.option, row.count]);

  it('counts somebody else’s two computers once, as their newest', () => {
    expect(counts(['did:ben-desktop', 'did:scid:ben'])).toEqual([
      ['tea', 1],
      ['coffee', 1],
    ]);
  });

  it('gives two readers the same totals', () => {
    const asAna = counts(['did:ana-phone', 'did:ana-laptop', 'did:scid:ana']);
    const asBen = counts(['did:ben-desktop', 'did:scid:ben']);
    const asNobody = counts(['did:carol']);
    expect(asBen).toEqual(asAna);
    expect(asNobody).toEqual(asAna);
  });

  it('counts a DID the host knows no person for as its own person', () => {
    const benOnly = { personOf: (did: string) => (did === 'did:ben-desktop' ? 'did:scid:ben' : did) };
    const rows = tally({ votes, options: 'tea,coffee', me: ['did:carol'] }, benOnly);
    expect(rows.map((row) => [row.option, row.count])).toEqual([
      ['tea', 2],
      ['coffee', 1],
    ]);
  });
});
