import { describe, expect, it } from 'vitest';

import { contextData as CONTEXT_DATA } from '../generated/contextData';
import { buildValidationContext, hostNames, validateSemantic, withBundle } from '../semanticValidation';
import { mergeNameSources, recordTypeNeeds, recordTypesNamedBy, unlistedNames, withRequiredNames } from './recordTypes';

const template = (requires: Record<string, unknown>, body: unknown) => ({
  type: 'Column',
  meta: { name: 't', requires: { contracts: [], ...requires } },
  $queries: {
    sightings: { entity: 'Sighting', where: { species: 'wren', and: [{ seenAt: { gt: 1 } }] }, order: 'seenAt' },
  },
  children: [body],
});

describe('recordTypesNamedBy', () => {
  it('reads types, field reads and field writes from queries and record writes', () => {
    const named = recordTypesNamedBy(
      template(
        {},
        {
          type: 'we-button',
          props: {
            onClick: { $invoke: 'record.create', args: ['Sighting', { species: 'robin', count: 1 }] },
          },
        },
      ),
    );
    const sighting = named.types.get('Sighting')!;
    expect([...sighting.reads].sort()).toEqual(['seenAt', 'species']);
    expect([...sighting.writes].sort()).toEqual(['count', 'species']);
  });

  it('counts a type chosen at run time as generic, naming no type', () => {
    const named = recordTypesNamedBy({ $queries: { any: { entity: { $: 'row.relation.target' } } } });
    expect(named.types.size).toBe(0);
    expect(named.computed).toHaveLength(1);
  });

  it('leaves out a query against another dataset', () => {
    expect(recordTypesNamedBy({ $queries: { x: { entity: 'Channel', dataset: 'flux' } } }).types.size).toBe(0);
  });

  it('reads operations and workflows', () => {
    const named = recordTypesNamedBy({
      a: { $invoke: 'ops.birds.logSighting' },
      b: { $invoke: 'workflows.start', args: ['tasks', {}] },
    });
    expect([...named.operations.keys()]).toEqual(['birds.logSighting']);
    expect([...named.workflows.keys()]).toEqual(['tasks']);
  });
});

describe('recordTypeNeeds', () => {
  const core = { TaskBlock: { iri: 'we://TaskBlock', fields: { status: 'we://status' } } };

  it('resolves a listed built-in, a listed type and their fields; leaves an unlisted one unresolved', () => {
    const t = template(
      { recordTypes: { Sighting: 'https://birds.example/#Sighting', TaskBlock: 'we://TaskBlock' } },
      { $queries: { tasks: { entity: 'TaskBlock', where: { status: 'done' } }, other: { entity: 'Nope' } } },
    );
    const { needs, unresolved } = recordTypeNeeds(t, { core });
    expect(needs.TaskBlock).toEqual({
      iri: 'we://TaskBlock',
      fields: { status: { iri: 'we://status', write: false } },
    });
    expect(needs.Sighting!.iri).toBe('https://birds.example/#Sighting');
    expect(needs.Sighting!.fields.species).toEqual({ iri: 'https://birds.example/#species', write: false });
    expect(unresolved.map((u) => u.name)).toEqual(['Nope']);
  });

  it("takes field IRIs from the template's own bundle where the listed IRI is the bundle's", () => {
    const t = template({ recordTypes: { Sighting: 'we://bundle/birds/Sighting' } }, {});
    const own = { Sighting: { iri: 'we://bundle/birds/Sighting', fields: { species: 'https://schema.org/name' } } };
    expect(recordTypeNeeds(t, { core, own }).needs.Sighting!.fields.species!.iri).toBe('https://schema.org/name');
  });

  it("leaves a bundle's own type unresolved where the template does not list it", () => {
    const own = { Sighting: { iri: 'we://bundle/birds/Sighting', fields: {} } };
    expect(recordTypeNeeds(template({}, {}), { core, own }).unresolved.map((u) => u.name)).toEqual(['Sighting']);
  });
});

describe('unlistedNames and withRequiredNames', () => {
  const body = {
    $queries: { tasks: { entity: 'TaskBlock' } },
    children: [
      { type: 'we-button', props: { onClick: { $invoke: 'ops.birds.logSighting' } } },
      { type: 'we-button', props: { onClick: { $invoke: 'ops.core.createRecord' } } },
      { type: 'we-button', props: { onClick: { $invoke: 'workflows.start', args: ['review', 'x'] } } },
      { type: 'we-button', props: { onClick: { $setLocal: 'making', value: { entity: '' } } } },
    ],
  };
  const own = {
    recordTypes: { Sighting: 'we://bundle/birds/Sighting' },
    workflows: { review: 'we://bundle/birds/workflows/review' },
    operations: { 'birds.logSighting': 'we://bundle/birds/operations/logSighting' },
  };
  const sources = mergeNameSources(own, hostNames(CONTEXT_DATA));

  it('finds every name the body uses that the lists lack, whoever provides it, and no empty name', () => {
    const unlisted = unlistedNames(template({}, body));
    expect(unlisted.recordTypes.map((u) => u.name).sort()).toEqual(['Sighting', 'TaskBlock']);
    expect(unlisted.workflows.map((u) => u.name)).toEqual(['review']);
    expect(unlisted.operations.map((u) => u.name).sort()).toEqual(['birds.logSighting', 'core.createRecord']);
  });

  it("fills the lists from the bundle's names and WE's, keeping what is written", () => {
    const filled = withRequiredNames(template({ recordTypes: { Other: 'https://x.example/Other' } }, body), sources);
    expect(filled.meta.requires).toMatchObject({
      recordTypes: {
        Other: 'https://x.example/Other',
        Sighting: 'we://bundle/birds/Sighting',
        TaskBlock: 'we://TaskBlock',
      },
      workflows: { review: 'we://bundle/birds/workflows/review' },
      operations: {
        'birds.logSighting': 'we://bundle/birds/operations/logSighting',
        'core.createRecord': 'we://operations/createRecord',
      },
    });
    expect(unlistedNames(filled)).toEqual({ recordTypes: [], workflows: [], operations: [] });
  });

  it('leaves a name no source knows out, and a template without requires as it is', () => {
    const filled = withRequiredNames(template({}, { $queries: { x: { entity: 'Nope' } } }), sources);
    expect(unlistedNames(filled).recordTypes.map((u) => u.name)).toEqual(['Nope']);
    const bare = { type: 'Column', meta: { name: 't' }, $queries: { x: { entity: 'TaskBlock' } } };
    expect(withRequiredNames(bare, sources)).toBe(bare);
  });
});

describe('meta.requires alias lists in the validator', () => {
  const context = buildValidationContext(CONTEXT_DATA);
  const messages = (schema: unknown) => validateSemantic(schema, context).errors.map((e) => `${e.path}: ${e.message}`);

  it('refuses a built-in type the template names and does not list, saying what to add', () => {
    const errs = messages(
      template(
        { recordTypes: { Sighting: 'https://birds.example/#Sighting' } },
        {
          $queries: { tasks: { entity: 'TaskBlock' } },
        },
      ),
    );
    expect(errs.some((e) => e.includes('"TaskBlock"') && e.includes('"TaskBlock": "we://TaskBlock"'))).toBe(true);
  });

  it("refuses a bundle's own type, workflow and operation unlisted, and one listed under another IRI", () => {
    const own = {
      recordTypes: { Sighting: 'we://bundle/birds/Sighting' },
      workflows: {},
      operations: { 'birds.logSighting': 'we://bundle/birds/operations/logSighting' },
    };
    const judged = withBundle(context, own);
    const unlisted = validateSemantic(
      template({}, { type: 'we-button', props: { onClick: { $invoke: 'ops.birds.logSighting' } } }),
      judged,
    ).errors.map((e) => e.message);
    expect(unlisted.some((m) => m.includes('"Sighting": "we://bundle/birds/Sighting"'))).toBe(true);
    expect(unlisted.some((m) => m.includes('"birds.logSighting": "we://bundle/birds/operations/logSighting"'))).toBe(
      true,
    );
    const listed = validateSemantic(
      template({ recordTypes: { Sighting: 'https://elsewhere.example/Sighting' } }, { type: 'Row' }),
      judged,
    ).errors;
    expect(listed.some((e) => e.path === 'meta.requires.recordTypes.Sighting' && e.message.includes('own'))).toBe(true);
  });

  it('lets a template name a type it lists', () => {
    const errs = messages(template({ recordTypes: { Sighting: 'https://birds.example/#Sighting' } }, { type: 'Row' }));
    expect(errs.filter((e) => e.includes('Sighting'))).toEqual([]);
  });

  it('still refuses a type nothing provides', () => {
    expect(messages(template({}, { type: 'Row' })).some((e) => e.includes('Unknown model "Sighting"'))).toBe(true);
  });

  it("refuses an entry whose IRI does not end with the type's name", () => {
    const errs = messages(
      template({ recordTypes: { Sighting: 'https://birds.example/#Observation' } }, { type: 'Row' }),
    );
    expect(errs.some((e) => e.startsWith('meta.requires.recordTypes.Sighting') && e.includes('"Observation"'))).toBe(
      true,
    );
  });

  it('refuses a built-in type listed under another IRI, and an entry that is not an IRI', () => {
    const errs = messages(
      template({ recordTypes: { Sighting: 'not an iri', TaskBlock: 'https://x.example/#TaskBlock' } }, { type: 'Row' }),
    );
    expect(errs.some((e) => e.startsWith('meta.requires.recordTypes.Sighting') && e.includes('not an IRI'))).toBe(true);
    expect(errs.some((e) => e.startsWith('meta.requires.recordTypes.TaskBlock') && e.includes('built-in'))).toBe(true);
  });
});
