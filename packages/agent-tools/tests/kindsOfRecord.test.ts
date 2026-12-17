/**
 * The kinds of record an agent may use and add to: WE's, the space's own, and a feature's.
 */
import type { EntityManifestEntry, EntityManifestProperty } from '@we/backend-shared';
import { runOperation } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { createDataToolset, type DataToolsetOptions, type ModelDefinition } from '../src/space/dataToolset';

const field = (name: string, extra: Partial<EntityManifestProperty> = {}): EntityManifestProperty => ({
  name,
  predicate: `test://${name}`,
  type: 'string',
  isCollection: false,
  required: false,
  writable: true,
  ...extra,
});
const kind = (name: string, ...properties: EntityManifestProperty[]): EntityManifestEntry => ({
  name,
  targetClass: '',
  properties,
});

const gift = kind('Gift', field('amount'), field('day', { options: [{ value: 'Friday' }, { value: 'Saturday' }] }));
const toolset = (options: Partial<DataToolsetOptions> = {}) =>
  createDataToolset({
    dataset: {},
    invoker: 'did:test:me',
    invoke: runOperation,
    models: [gift],
    featureModels: () => [kind('Poll', field('question'))],
    ...options,
  });
const text = async (tools: ReturnType<typeof toolset>, name: string, args: Record<string, unknown>) =>
  (await tools.call(name, args)).text;

describe('describe_space', () => {
  it('lists a kind a feature brings, and says where each came from', async () => {
    const said = await text(toolset(), 'describe_space', {});
    expect(said).toContain('- Gift (this space’s own)');
    expect(said).toContain('- Poll (from a feature that is on)');
  });

  it('says what a choice may be', async () => {
    expect(await text(toolset(), 'describe_space', { entity: 'Gift' })).toContain('one of Friday, Saturday');
  });
});

describe('extend_model', () => {
  const extending = () => {
    const added: ModelDefinition[] = [];
    const tools = toolset({
      defineModel: () => Promise.resolve('Thing'),
      extendModel: (definition) => {
        added.push(definition);
        return Promise.resolve(definition.name);
      },
    });
    return { added, tools };
  };

  it('adds fields and links to a kind of the space’s own', async () => {
    const { added, tools } = extending();
    const args = {
      name: 'Gift',
      properties: [{ name: 'anonymous', type: 'boolean' }],
      links: [{ name: 'photo', to: 'ImageBlock' }],
    };
    expect(await text(tools, 'extend_model', args)).toMatch(/^Added to Gift: anonymous, photo\./);
    expect(added[0]).toMatchObject({
      name: 'Gift',
      properties: [{ name: 'anonymous' }],
      links: [{ to: 'ImageBlock' }],
    });
  });

  it('refuses a kind the space did not define, and sends define_model here for one it did', async () => {
    const { added, tools } = extending();
    const properties = [{ name: 'x', type: 'text' }];
    expect(await text(tools, 'extend_model', { name: 'TaskBlock', properties })).toMatch(/not one this space defined/);
    expect(await text(tools, 'extend_model', { name: 'Poll', properties })).toMatch(/not one this space defined/);
    expect(await text(tools, 'define_model', { name: 'Gift', properties })).toMatch(/Add to it with extend_model/);
    expect(added).toEqual([]);
  });

  it('is not offered where the host cannot', () => {
    expect(toolset().tools.map((tool) => tool.name)).not.toContain('extend_model');
  });
});

describe('links between records', () => {
  const shelf = kind(
    'Shelf',
    field('title'),
    field('days', { json: true, interpretationHint: 'A list: [1, 4].' }),
    field('books', { type: 'uri', isCollection: true, relatedEntity: 'Book' }),
    field('keeper', { type: 'uri', relatedEntity: 'Person' }),
    field('room', { type: 'uri', relatedEntity: 'Room', reverse: true, reverseOf: 'shelves' }),
    field('comments', { type: 'uri', isCollection: true }),
  );
  const linked = (options: Partial<DataToolsetOptions> = {}) => toolset({ models: [shelf], ...options });

  it('says how each is set, and what a list field holds', async () => {
    const said = await text(linked(), 'describe_space', { entity: 'Shelf' });
    expect(said).toContain('- books: many Book (a link: set the whole list of ids)');
    expect(said).toContain('- keeper: one Person (a link: set its id)');
    expect(said).toContain('- room: one Room (read from the other end: set `shelves` on the Room)');
    expect(said).toContain('- days: a list or an object — A list: [1, 4].');
  });

  it('says who is here, for a field that holds a person', async () => {
    const said = await text(linked({ people: () => [{ id: 'did:a', name: 'Ana' }] }), 'describe_space', {});
    expect(said).toContain('- "Ana": did:a');
  });

  it('refuses a post of a kind that is a record of its own', async () => {
    expect(await text(linked(), 'write_post', { text: 'Which day?', kind: 'poll' })).toContain(
      'make it with create_record and entity "Poll"',
    );
  });

  it('says what a kind of involvement is made with', async () => {
    const said = await text(linked(), 'describe_space', { entity: 'InvolvementType' });
    expect(said).toMatch(/To make one, give create_record: name \(string, required\)/);
  });
});
