import { describe, expect, it } from 'vitest';

import type { EntityManifest } from './manifest';
import { classIri, fieldIri, manifestIris } from './recordIris';

const tasks: EntityManifest = {
  version: '1',
  namespace: 'https://example.org/tasks#',
  entities: {
    Item: {
      abstract: true,
      properties: { title: { type: 'string' } },
      relations: {},
    },
    Task: {
      extends: 'Item',
      properties: {
        status: { type: 'string' },
        due: { type: 'datetime', predicate: 'https://schema.org/endDate' },
      },
      relations: {
        subtasks: { target: 'Task', cardinality: 'many' },
        parent: { target: 'Task', cardinality: 'one', reverseOf: 'subtasks' },
        parts: { target: '', cardinality: 'many', containment: true },
      },
    },
    Tag: { namespace: 'conv://', properties: { label: { type: 'string' } }, relations: {} },
  },
};

const opts = { fallback: 'we://module/tasks/' };

describe('record IRIs (Records spec, rdf.md#iris)', () => {
  it('forms a type from its document namespace, or its own', () => {
    expect(classIri(tasks, 'Task', opts)).toBe('https://example.org/tasks#Task');
    expect(classIri(tasks, 'Tag', opts)).toBe('conv://Tag');
  });

  it("falls back to the author's namespace when the document names none", () => {
    const { namespace: _, ...bare } = tasks;
    expect(classIri(bare, 'Task', opts)).toBe('we://module/tasks/Task');
  });

  it('forms a field from the declaring type, unless it declares a predicate', () => {
    expect(fieldIri(tasks, 'Task', 'status', opts)).toBe('https://example.org/tasks#status');
    expect(fieldIri(tasks, 'Task', 'due', opts)).toBe('https://schema.org/endDate');
    expect(fieldIri(tasks, 'Tag', 'label', opts)).toBe('conv://label');
  });

  it('keeps an inherited field under the type that declares it', () => {
    const child: EntityManifest = {
      version: '1',
      namespace: 'https://other.example/#',
      entities: { Chore: { extends: 'Task', properties: {}, relations: {} } },
    };
    const external = (name: string) =>
      tasks.entities[name] ? { manifest: tasks, fallback: opts.fallback } : undefined;
    expect(fieldIri(child, 'Chore', 'title', { fallback: 'x://', external })).toBe('https://example.org/tasks#title');
  });

  it("reads a reverse relation under its forward's IRI, and containment under the shared predicate", () => {
    expect(fieldIri(tasks, 'Task', 'parent', opts)).toBe('https://example.org/tasks#subtasks');
    expect(fieldIri(tasks, 'Task', 'parts', opts)).toBe('we://child');
  });

  it('answers undefined for a field nobody declares', () => {
    expect(fieldIri(tasks, 'Task', 'nope', opts)).toBeUndefined();
  });

  it('lists every type and field, inherited ones included', () => {
    const iris = manifestIris(tasks, opts);
    expect(iris.types.Task!.iri).toBe('https://example.org/tasks#Task');
    expect(iris.types.Task!.fields).toMatchObject({
      title: 'https://example.org/tasks#title',
      status: 'https://example.org/tasks#status',
    });
  });
});
