/**
 * The AD4M binding names a manifest's types and fields as the Records spec does: each case of the
 * shared IRI vectors (`conformance/vectors/records/iris.json`), compiled here, gives the recorded
 * class namespace and the recorded predicate for every field.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONTAINMENT_PREDICATE, type EntityManifest } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { AD4M_CONTAINMENT_PREDICATE } from '../src/containment';
import { manifestToEntries } from '../src/manifestCompiler';

interface VectorCase {
  id: string;
  fallback: string;
  manifest: EntityManifest;
  iris: { types: Record<string, { iri: string; fields: Record<string, string> }> };
}

const FILE = join(import.meta.dirname, '../../conformance/vectors/records/iris.json');
const { cases } = JSON.parse(readFileSync(FILE, 'utf8')) as { cases: VectorCase[] };

/** AD4M keeps containment under its own predicate; the IRI it stands for is the shared one. */
const neutral = (predicate: string | undefined) =>
  predicate === AD4M_CONTAINMENT_PREDICATE ? CONTAINMENT_PREDICATE : predicate;

describe('record IRI vectors on the AD4M binding', () => {
  for (const c of cases) {
    it(c.id, () => {
      const entries = manifestToEntries(c.manifest, { moduleId: 'vectors', namespace: c.fallback });
      for (const entry of entries) {
        const expected = c.iris.types[entry.name]!;
        expect(`${entry.namespace}${entry.name}`).toBe(expected.iri);
        const got = Object.fromEntries(entry.properties.map((p) => [p.name, neutral(p.predicate)]));
        expect(got).toEqual(expect.objectContaining(expected.fields));
      }
    });
  }
});
