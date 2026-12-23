/**
 * The record RDF vectors: the Records spec's RDF reading (`docs/spec/records/rdf.md`) as recorded
 * cases, made from `recordRdf.ts`.
 *
 * Each case is a record type or a record and the graph it denotes, as canonical N-Quads. A binding
 * that stores RDF reads what it stored back into this graph and is held to the same file (the graph
 * backend's test is `backend-system/ad4m/tests/recordRdfVectors.test.ts`). This test fails when the
 * recorded file no longer matches (`UPDATE_RDF_VECTORS=1` rewrites it; format it with Prettier after).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { EntityManifest } from './manifest';
import type { IriOptions } from './recordIris';
import { type RecordInput, recordTriples, recordTypeTriples, toNQuads } from './recordRdf';

const FILE = join(import.meta.dirname, '../../conformance/vectors/records/rdf.json');

/** The core type every community's model extends, as far as a reading needs it: its IRI. */
const WE_NODE: EntityManifest = {
  version: '1',
  entities: { WeNode: { abstract: true, properties: {}, relations: {} } },
};

interface Case {
  about: string;
  /** The namespace of whoever declared the manifest. */
  fallback: string;
  manifest: EntityManifest;
  /** Core types the manifest names, declared under `we://`. */
  core?: EntityManifest;
  /** The record type to read, or a record and the dataset's base IRI. */
  type?: string;
  record?: RecordInput;
  base?: string;
}

const TASKS: EntityManifest = {
  version: '1',
  entities: {
    Task: {
      description: 'A piece of work somebody took on',
      properties: {
        title: { type: 'string', required: true },
        estimate: { type: 'number', default: 1 },
        done: { type: 'boolean', default: false },
        due: { type: 'datetime', predicate: 'https://schema.org/endDate' },
        meta: { type: 'json' },
        status: { type: 'string', options: ['todo', 'doing', 'done'], default: 'todo' },
        notes: { type: 'string', control: 'textarea' },
        attachment: { type: 'string', format: 'file' },
      },
      relations: {
        subtasks: { target: 'Task', cardinality: 'many', ordered: true },
        parent: { target: 'Task', cardinality: 'one', reverseOf: 'subtasks' },
        parts: { target: '', cardinality: 'many', containment: true },
        about: { target: '', cardinality: 'one', polymorphic: false },
      },
    },
  },
};

const QUESTIONS: EntityManifest = {
  version: '1',
  entities: {
    Question: {
      namespace: 'conv://',
      typed: false,
      properties: { text: { type: 'string', predicate: 'conv://text', required: true } },
      relations: {},
    },
  },
};

const CASES: Record<string, Case> = {
  properties: {
    about:
      'Every kind of property: datatypes, required, a default, closed options as an RDF list, a file as an IRI, and a form control as an annotation.',
    fallback: 'we://shape/tasks/',
    manifest: {
      version: '1',
      entities: { Task: { ...TASKS.entities.Task, relations: {} } },
    },
    type: 'Task',
  },
  relations: {
    about:
      'Relations: a target class, cardinality one, an ordered relation, a reverse relation read through sh:inversePath, containment as a sub-property of rec:part, and a declared polymorphism.',
    fallback: 'we://shape/tasks/',
    manifest: {
      version: '1',
      entities: { Task: { ...TASKS.entities.Task, properties: { title: { type: 'string', required: true } } } },
    },
    type: 'Task',
  },
  extendsCore: {
    about: 'A type extending a core type: rdfs:subClassOf and sh:node name its class; inherited fields are its own.',
    fallback: 'we://shape/birds/',
    core: WE_NODE,
    manifest: {
      version: '1',
      entities: {
        Sighting: {
          extends: 'WeNode',
          properties: { species: { type: 'string', required: true } },
          relations: {},
        },
      },
    },
    type: 'Sighting',
  },
  abstractAndAppendOnly: {
    about: 'An abstract type is dash:abstract; an append-only one is rec:appendOnly.',
    fallback: 'we://shape/ledger/',
    manifest: {
      version: '1',
      entities: {
        Entry: { abstract: true, appendOnly: true, properties: { amount: { type: 'number' } }, relations: {} },
      },
    },
    type: 'Entry',
  },
  annotations: {
    about:
      "What a WE manifest says beyond the spec's keys is the shape's rec:annotations, one canonical JSON value: a card's display, extraction, a hint, a vocabulary with its floor of options, identity.",
    fallback: 'we://shape/birds/',
    manifest: {
      version: '1',
      entities: {
        Bird: {
          interpretationHint: 'A bird somebody names',
          extractable: true,
          adoption: 'auto',
          authoring: { fields: ['name', 'state'] },
          display: { title: 'name', fields: ['state'] },
          properties: {
            name: { type: 'string', required: true, identity: true, interpretationHint: 'Which bird' },
            state: { type: 'string', options: ['seen'], vocabulary: 'birdStates' },
          },
          relations: {},
        },
      },
    },
    type: 'Bird',
  },
  untypedVocabulary: {
    about:
      'A type in a vocabulary of its own whose records carry no type statement: the class is its namespace and name, and typed: false is an annotation.',
    fallback: 'we://bundle/conversation/',
    manifest: QUESTIONS,
    type: 'Question',
  },
  record: {
    about:
      'A record: its type, author and times, a literal per property in its datatype, a cleared value denoting nothing, an IRI per member, and an ordered relation also as a sequence.',
    fallback: 'we://shape/tasks/',
    manifest: TASKS,
    base: 'https://example.org/ds/1/',
    record: {
      id: 't1',
      type: 'Task',
      author: 'did:key:z6MkExample',
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-02T10:30:00Z',
      values: {
        title: 'Write the reading',
        estimate: 2.5,
        done: false,
        due: '2026-12-20T17:00:00Z',
        meta: { b: 1, a: [true] },
        status: 'doing',
        notes: '',
        attachment: 'ad4m://file/abc',
        subtasks: ['t2', 't3'],
        parent: 't0',
        parts: ['https://example.org/other/p1'],
      },
    },
  },
  untypedRecord: {
    about: 'A record of a type with no type statement denotes its values and nothing that says what it is.',
    fallback: 'we://bundle/conversation/',
    manifest: QUESTIONS,
    base: 'https://example.org/ds/1/',
    record: { id: 'q1', type: 'Question', values: { text: 'Should we ship?' } },
  },
};

function optionsOf(c: Case): IriOptions {
  return {
    fallback: c.fallback,
    external: (name) => (c.core?.entities[name] ? { manifest: c.core, fallback: 'we://' } : undefined),
  };
}

/** The graph a case denotes, as canonical N-Quads. */
function nquadsOf(c: Case): string[] {
  if (c.record) return toNQuads(recordTriples(c.manifest, c.record, c.base!, optionsOf(c)));
  return toNQuads(recordTypeTriples(c.manifest, c.type!, optionsOf(c)));
}

function record() {
  return {
    about:
      'The Records spec RDF reading (docs/spec/records/rdf.md): each record type or record, the namespace of whoever declared it, and the graph it denotes as canonical N-Quads (one line per triple, default graph, sorted; blank nodes labelled by the field they belong to). Made from @we/backend-shared by src/recordRdfVectors.test.ts.',
    cases: Object.entries(CASES).map(([name, c]) => ({
      id: `records.rdf.${name}`,
      ...c,
      nquads: nquadsOf(c),
    })),
  };
}

describe('record RDF vectors', () => {
  it('match the recorded file', () => {
    const made = record();
    // Compared as data: the file is kept formatted by the repository's formatter, not as written here.
    if (process.env.UPDATE_RDF_VECTORS) writeFileSync(FILE, `${JSON.stringify(made, null, 2)}\n`);
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(made);
  });
});
