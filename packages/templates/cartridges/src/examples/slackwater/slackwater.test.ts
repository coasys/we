/**
 * Slackwater reads as the validator and the bundle reader read a bundle, and each of its parts stands alone
 * with rows to be drawn with.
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
import { slackwater } from './index.ts';
import { records, shapes } from './model.ts';

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = withEntities(
  buildValidationContext(contextData),
  shapes.map((shape) => shape.name),
);
const bundle = toBundle(slackwater.cartridge);
const asCarried = withBundle(context, bundleNameSources(bundle));
const problemsOf = (template: TemplateSchema, against = context) => {
  const { errors } = validateSemantic(template, against);
  return errors.map((e) => `${template.id}: ${e.path}: ${e.message}`);
};

describe('the Slackwater example', () => {
  it('has valid templates once its shapes are known', () => {
    expect((bundle.templates ?? []).flatMap((template) => problemsOf(template, asCarried))).toEqual([]);
  });

  it('reads as a bundle', () => {
    expect(readBundle(JSON.parse(JSON.stringify(bundle))).problems ?? []).toEqual([]);
  });

  it.each(slackwater.parts.map((part) => [part.id, part] as const))(
    '%s is valid alone, with rows to draw',
    (_, part) => {
      expect(problemsOf(part)).toEqual([]);
      const { sample = {} } = part.meta as { sample?: Record<string, unknown[]> };
      for (const name of Object.keys(part.$queries ?? {}))
        expect(sample[name]?.length, `${part.id} ${name}`).toBeGreaterThan(0);
    },
  );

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
