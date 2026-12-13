import { describe, expect, it } from 'vitest';

import { contextData as CONTEXT_DATA } from '../generated/contextData';
import { buildValidationContext, validateSemantic } from '../semanticValidation';
import { recordTypeNeeds, recordTypesNamedBy } from './recordTypes';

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

  it('resolves a built-in, a listed type and its fields; leaves an unknown one unresolved', () => {
    const t = template(
      { recordTypes: { Sighting: 'https://birds.example/#Sighting' } },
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

  it("prefers what the template's own bundle declares", () => {
    const t = template({}, {});
    const own = { Sighting: { iri: 'we://bundle/birds/Sighting', fields: { species: 'https://schema.org/name' } } };
    expect(recordTypeNeeds(t, { core, own }).needs.Sighting!.fields.species!.iri).toBe('https://schema.org/name');
  });
});

describe('meta.requires alias lists in the validator', () => {
  const context = buildValidationContext(CONTEXT_DATA);
  const messages = (schema: unknown) => validateSemantic(schema, context).errors.map((e) => `${e.path}: ${e.message}`);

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
