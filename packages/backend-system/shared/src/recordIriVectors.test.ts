/**
 * The record IRI vectors: the Records spec's naming rule (`docs/spec/records/rdf.md#iris`) as recorded
 * cases, made from `recordIris.ts`.
 *
 * Every backend that stores IRIs has to name a manifest's types and fields the same way, or a
 * template's `requires.recordTypes` means one thing on one backend and another elsewhere. Another
 * implementation cannot import this one, so the two meet in a file: each manifest below, with the
 * author's namespace it was declared under, and every IRI it means. This test fails when the recorded
 * file no longer matches (`UPDATE_IRI_VECTORS=1` rewrites it).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { EntityManifest } from './manifest';
import { manifestIris } from './recordIris';

const FILE = join(import.meta.dirname, '../../conformance/vectors/records/iris.json');

interface Case {
  about: string;
  /** The namespace of whoever declared the manifest. */
  fallback: string;
  manifest: EntityManifest;
}

const CASES: Record<string, Case> = {
  documentNamespace: {
    about: 'A document namespace names every type and every field that declares no predicate.',
    fallback: 'we://module/tasks/',
    manifest: {
      version: '1',
      namespace: 'https://example.org/tasks#',
      entities: {
        Task: {
          properties: { title: { type: 'string' }, due: { type: 'datetime', predicate: 'https://schema.org/endDate' } },
          relations: { subtasks: { target: 'Task', cardinality: 'many' } },
        },
      },
    },
  },
  authorsNamespace: {
    about: "With no namespace in the document, the author's: a module's subtree.",
    fallback: 'we://module/notes/',
    manifest: {
      version: '1',
      entities: { Note: { properties: { viewCount: { type: 'number' } }, relations: {} } },
    },
  },
  typeOverride: {
    about: "A type's own namespace overrides its document's, for the type and its own fields.",
    fallback: 'we://bundle/survey/',
    manifest: {
      version: '1',
      namespace: 'https://example.org/survey#',
      entities: {
        Question: { namespace: 'conv://', properties: { text: { type: 'string' } }, relations: {} },
        Answer: {
          properties: { text: { type: 'string' } },
          relations: { question: { target: 'Question', cardinality: 'one' } },
        },
      },
    },
  },
  inheritance: {
    about: 'An inherited field keeps the IRI of the type that declares it.',
    fallback: 'we://shape/abc/',
    manifest: {
      version: '1',
      entities: {
        Item: { abstract: true, properties: { title: { type: 'string' } }, relations: {} },
        Book: {
          namespace: 'https://books.example/#',
          extends: 'Item',
          properties: { isbn: { type: 'string' } },
          relations: {},
        },
      },
    },
  },
  reverseAndContainment: {
    about: "A reverse relation reads its forward's IRI; containment with no predicate is we://child.",
    fallback: 'we://module/tree/',
    manifest: {
      version: '1',
      entities: {
        Folder: {
          properties: {},
          relations: {
            children: { target: '', cardinality: 'many', containment: true },
            items: { target: 'Doc', cardinality: 'many' },
          },
        },
        Doc: { properties: {}, relations: { folder: { target: 'Folder', cardinality: 'one', reverseOf: 'items' } } },
      },
    },
  },
};

function record() {
  return {
    about:
      'Record type and field IRIs by the Records spec (docs/spec/records/rdf.md#iris): each manifest, the namespace of whoever declared it, and every IRI it means. Made from @we/backend-shared by src/recordIriVectors.test.ts.',
    cases: Object.entries(CASES).map(([name, c]) => ({
      id: `records.iris.${name}`,
      ...c,
      iris: manifestIris(c.manifest, { fallback: c.fallback }),
    })),
  };
}

describe('record IRI vectors', () => {
  it('match the recorded file', () => {
    const made = `${JSON.stringify(record(), null, 2)}\n`;
    if (process.env.UPDATE_IRI_VECTORS) writeFileSync(FILE, made);
    expect(readFileSync(FILE, 'utf8')).toBe(made);
  });
});
