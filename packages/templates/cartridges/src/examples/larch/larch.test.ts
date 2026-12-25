/**
 * Larch House reads as the validator and the bundle reader read a bundle, and each of its parts stands alone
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
import { larch } from './index.ts';
import { FOR_IT, houseDecision, records, runs, shapes } from './model.ts';

type Votes = { for?: string[]; against?: string[]; aside?: string[] };

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = withEntities(
  buildValidationContext(contextData),
  shapes.map((shape) => shape.name),
);
const bundle = toBundle(larch.cartridge);
const asCarried = withBundle(context, bundleNameSources(bundle));
const problemsOf = (template: TemplateSchema, against = context) => {
  const { errors } = validateSemantic(template, against);
  return errors.map((e) => `${template.id}: ${e.path}: ${e.message}`);
};

describe('the Larch House example', () => {
  it('has valid templates once its shapes are known', () => {
    expect((bundle.templates ?? []).flatMap((template) => problemsOf(template, asCarried))).toEqual([]);
  });

  it('reads as a bundle', () => {
    expect(readBundle(JSON.parse(JSON.stringify(bundle))).problems ?? []).toEqual([]);
  });

  it.each(larch.parts.map((part) => [part.id, part] as const))('%s is valid alone, with rows to draw', (_, part) => {
    expect(problemsOf(part)).toEqual([]);
    const { sample = {} } = part.meta as { sample?: Record<string, unknown[]> };
    for (const name of Object.keys(part.$queries ?? {}))
      expect(sample[name]?.length, `${part.id} ${name}`).toBeGreaterThan(0);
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

describe('how the sample house votes', () => {
  const residents = new Set(records.filter(({ entity }) => entity === 'Flat').map(({ fields }) => fields?.resident));

  it.each(runs.map((run) => [run.record, run] as const))('%s has settled only if the rule would', (record, run) => {
    const { for: yes = [], against = [], aside = [] } = run.votes as Votes;
    for (const who of [...yes, ...against, ...aside]) expect(residents).toContain(who);
    const { decidedOn } = records.find(({ id }) => id === record)?.fields ?? {};
    expect(Boolean(decidedOn)).toBe(yes.length >= FOR_IT && against.length === 0);
  });

  it('asks only for what a backend that counts yeses can keep', () => {
    const asked = houseDecision.states.flatMap((state) => state.requires ?? []);
    expect(asked.map((need) => need.kind)).toEqual(['evidence', 'approvals']);
    expect(asked.some((need) => 'rule' in need)).toBe(false);
  });
});
