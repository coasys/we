/**
 * Everyday reads as the validator and the bundle reader read a bundle, and each of its blocks stands
 * alone: it carries its own queries and rows to be drawn with, and every name it draws is declared.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  buildValidationContext,
  bundleNameSources,
  readBundle,
  type TemplateSchema,
  validateSemantic,
  withBundle,
  withEntities,
  withSampleDates,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { toBundle } from '../../cartridge.ts';
import { blocks } from './blocks/index.ts';
import { everyday } from './index.ts';
import { records, shapes } from './model.ts';
import { views } from './views.ts';

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = withEntities(
  buildValidationContext(contextData),
  shapes.map((shape) => shape.name),
);
const bundle = toBundle(everyday.cartridge);
const asCarried = withBundle(context, bundleNameSources(bundle));
const problemsOf = (template: TemplateSchema, against = context) => {
  const { errors } = validateSemantic(template, against);
  return errors.map((e) => `${template.id}: ${e.path}: ${e.message}`);
};

describe('the Everyday kit', () => {
  it('has valid templates once its shapes are known', () => {
    expect((bundle.templates ?? []).flatMap((template) => problemsOf(template, asCarried))).toEqual([]);
  });

  it('reads as a bundle', () => {
    expect(readBundle(JSON.parse(JSON.stringify(bundle))).problems ?? []).toEqual([]);
  });

  it.each(everyday.parts.map((part) => [part.id, part] as const))('%s is valid alone, with rows to draw', (_, part) => {
    expect(problemsOf(part)).toEqual([]);
    const { sample = {} } = part.meta as { sample?: Record<string, unknown[]> };
    for (const name of Object.keys(part.$queries ?? {}))
      expect(sample[name]?.length, `${part.id} ${name}`).toBeGreaterThan(0);
  });

  it('places every block on a page', () => {
    // A page sets its first heading as a title, so a heading's size and level are its own.
    const plain = (node: unknown) =>
      JSON.stringify(node, (key, value: unknown) =>
        ['tag', 'fontSize', 'mdUpProps'].includes(key) ? undefined : value,
      );
    const drawn = plain(views);
    for (const block of blocks) expect(drawn.includes(plain(block.body[0])), block.id).toBe(true);
  });

  it('names only records the sample has, after they are written', () => {
    const written = new Set<string>();
    for (const record of records) {
      for (const target of Object.values(record.relations ?? {}).flat())
        expect(written.has(target as string), `${record.id} names ${String(target)}`).toBe(true);
      written.add(record.id);
    }
  });

  it('leaves no sample date to go stale', () => {
    expect(JSON.stringify(records)).not.toMatch(/"20\d\d-\d\d/);
    expect(JSON.stringify(withSampleDates(records))).not.toContain('"@');
  });
});
