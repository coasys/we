/**
 * The AD4M binding stores the Records spec's RDF reading: each record-type case of the shared RDF
 * vectors (`conformance/vectors/records/rdf.json`) is saved the way a space saves a model — compiled,
 * annotated, beside the containment declaration the dataset holds — and what is stored, read by
 * `standardReading.ts`, is the graph the case records.
 *
 * The record cases are not run here: a record's links are written by the executor, so they are
 * checked against a running one, not in a unit test.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SHACLShape } from '@coasys/ad4m';
import { type EntityManifest, shapeNamespace, toNQuads } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { WeNode } from '../src/entities';
import { compileManifest } from '../src/manifestCompiler';
import { CONTAINMENT_DECLARATION } from '../src/sdnaEntities';
import { annotationLinks, type LinkLike } from '../src/shapeCodec';
import { standardTypeTriples } from '../src/standardReading';

interface VectorCase {
  id: string;
  fallback: string;
  manifest: EntityManifest;
  type?: string;
  nquads: string[];
}

const FILE = join(import.meta.dirname, '../../conformance/vectors/records/rdf.json');
const { cases } = JSON.parse(readFileSync(FILE, 'utf8')) as { cases: VectorCase[] };

/** The shape id whose namespace is the case's: a space's own model, or a bundle's type. */
function shapeIdFor(fallback: string, type: string): string {
  const bundle = /^we:\/\/bundle\/([^/]+)\/$/.exec(fallback);
  const id = bundle
    ? `we://shapes/bundle/${bundle[1]}/${type}`
    : `we://shapes/${fallback.replace(/^we:\/\/shape\//, '').replace(/\/$/, '')}`;
  expect(shapeNamespace(id)).toBe(fallback);
  return id;
}

/** What a space holds for a case's type: its shape, and the links a save and a registration write. */
function stored(c: VectorCase) {
  const type = c.type!;
  const shapeId = shapeIdFor(c.fallback, type);
  const classes = compileManifest(c.manifest, {
    moduleId: `shape/${type}`,
    namespace: c.fallback,
    resolveExternal: (name) => (name === 'WeNode' ? (WeNode as never) : undefined),
  });
  const shape = (classes[type] as unknown as { generateSHACL: () => { shape: SHACLShape } }).generateSHACL().shape;
  const own = shape.toLinks() as LinkLike[];
  const input = {
    name: type,
    description: 'A vector',
    icon: 'cube',
    shapeId,
    version: 1,
    forkedFrom: '',
    manifest: c.manifest,
  };
  const holdsParts = own.some((l) => l.target === CONTAINMENT_DECLARATION.source);
  return {
    shape,
    links: [...annotationLinks(input, own), ...(holdsParts ? [{ ...CONTAINMENT_DECLARATION }] : [])],
  };
}

describe('record RDF vectors on the AD4M binding', () => {
  for (const c of cases.filter((c) => c.type)) {
    it(c.id, () => {
      expect(toNQuads(standardTypeTriples(stored(c)))).toEqual(c.nquads);
    });
  }
});
