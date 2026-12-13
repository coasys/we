/**
 * Shared Ground reads as the validator and the bundle reader read a cartridge: every template valid
 * once its own Signature shape is known, every part valid, and the example a bundle with no problems.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  buildValidationContext,
  readBundle,
  type TemplateSchema,
  validateSemantic,
  withEntities,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { toExampleEntry } from '../index.ts';
import { sharedGround } from './index.ts';

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = withEntities(
  buildValidationContext(contextData),
  sharedGround.cartridge.shapes.map((shape) => shape.name),
);

const errorsOf = (template: TemplateSchema) =>
  validateSemantic(template, context)
    .errors.filter((e) => e.severity === 'error')
    .map((e) => `${template.id}: ${e.path}: ${e.message}`);

describe('the Shared Ground example', () => {
  it('has valid templates once its Signature shape is known', () => {
    const { spaceTemplate, views } = sharedGround.cartridge;
    expect([spaceTemplate, ...views].flatMap(errorsOf)).toEqual([]);
  });

  it('has valid parts, each with a sample to draw', () => {
    const parts = sharedGround.parts ?? [];
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(parts.flatMap(errorsOf)).toEqual([]);
    for (const part of parts) expect(part.meta?.sample, part.id).toBeDefined();
  });

  it('reads as a bundle with no problems', () => {
    const entry = toExampleEntry(sharedGround);
    expect(readBundle(JSON.parse(JSON.stringify(entry.bundle))).problems).toEqual([]);
  });

  it('gives each view a segment no built-in section holds', () => {
    // A second view asking for a taken segment is quietly given its id instead, so its links go nowhere.
    expect(sharedGround.cartridge.views.map((view) => view.meta?.segment)).toEqual(['declaration', 'stories']);
  });
});
