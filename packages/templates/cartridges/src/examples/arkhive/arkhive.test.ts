/**
 * Arkhive reads as the validator and the bundle reader read a cartridge, and its sample tale holds
 * together: every relation names a record that exists, every answer is in its thread, and every
 * record a workflow holds stands in a state that workflow has.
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
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { toBundle } from '../../cartridge.ts';
import { toExampleEntry } from '../index.ts';
import { arkhive } from './index.ts';
import { records, runs, shapes, workflows, zid, ZOMES } from './model.ts';

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = withEntities(
  buildValidationContext(contextData),
  shapes.map((shape) => shape.name),
);

// As the bundle carries them: every name they use listed, the bundle's own included.
const bundle = toBundle(arkhive.cartridge);
const asCarried = withBundle(context, bundleNameSources(bundle));

const errorsOf = (template: TemplateSchema, against = context) =>
  validateSemantic(template, against)
    .errors.filter((e) => e.severity === 'error')
    .map((e) => `${template.id}: ${e.path}: ${e.message}`);

describe('the Arkhive example', () => {
  it('has valid templates once its shapes are known', () => {
    expect((bundle.templates ?? []).flatMap((template) => errorsOf(template, asCarried))).toEqual([]);
  });

  it('names the space it changes by the one id a space has', () => {
    // A read of a field the space does not carry is empty, and the save it was for is refused.
    const reads = JSON.stringify(bundle.templates).match(/currentSpace\.\w*[iI]d\b/g) ?? [];
    expect(reads.length).toBeGreaterThan(0);
    expect([...new Set(reads)]).toEqual(['currentSpace.id']);
  });

  it('reads what was typed or picked from where a field puts it', () => {
    // A field answers with its value in the event's detail; read anywhere else, the words are lost.
    const fields: { type: string; props: Record<string, unknown> }[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const { type, props } = node as { type?: string; props?: Record<string, unknown> };
      if (type && props && ['we-input', 'we-textarea', 'we-select'].includes(type)) fields.push({ type, props });
      Object.values(node).forEach(walk);
    };
    walk(bundle.templates);
    const handlers = fields.flatMap(({ props }) => [props.onInput, props.onChange]).filter(Boolean);
    expect(handlers.length).toBeGreaterThan(4);
    for (const handler of handlers) expect(JSON.stringify(handler)).toContain('event.detail');
    expect(fields.filter(({ props }) => 'onEnter' in props)).toEqual([]);
  });

  it('has valid parts, each with a sample to draw', () => {
    expect(arkhive.parts.flatMap((part) => errorsOf(part))).toEqual([]);
    for (const part of arkhive.parts) expect(part.meta?.sample, part.id).toBeDefined();
  });

  it('reads as a bundle with no problems, carrying its workflows', () => {
    const entry = toExampleEntry(arkhive);
    expect(readBundle(JSON.parse(JSON.stringify(entry.bundle))).problems).toEqual([]);
    expect(entry.bundle.workflows?.map((w) => w.name)).toEqual(['Offer', 'Edit']);
  });

  it('gives each view a segment of its own that no built-in section holds', () => {
    const segments = arkhive.cartridge.views.map((view) => view.meta?.segment as string);
    expect(new Set(segments).size).toBe(segments.length);
    for (const taken of ['about', 'boards', 'calendar', 'cards', 'flux', 'globe', 'graph'])
      expect(segments).not.toContain(taken);
  });

  it('keeps holdings and openings append-only', () => {
    const appendOnly = shapes
      .filter((s) => (Object.values(s.manifest.entities)[0] as { appendOnly?: boolean } | undefined)?.appendOnly)
      .map((s) => s.name);
    expect(appendOnly).toEqual(['Holding', 'Opening']);
  });

  it('names only records that exist, and none twice', () => {
    const ids = new Set(records.map((r) => r.id));
    expect(ids.size).toBe(records.length);
    const dangling = records.flatMap((r) =>
      Object.entries(r.relations ?? {}).flatMap(([relation, targets]) =>
        (Array.isArray(targets) ? targets : [targets])
          .filter((t) => !ids.has(t))
          .map((t) => `${r.id}.${relation} → ${t}`),
      ),
    );
    expect(dangling).toEqual([]);
  });

  it('puts every answer in what it answers and in its thread’s first zome', () => {
    const byId = new Map(records.map((r) => [r.id, r]));
    for (const z of ZOMES.filter((x) => x.answers)) {
      expect(byId.get(zid(z.answers!))?.relations?.responses, z.id).toContain(zid(z.id));
      let root = z;
      while (root.answers) root = ZOMES.find((x) => x.id === root.answers)!;
      expect(byId.get(zid(root.id))?.relations?.thread, z.id).toContain(zid(z.id));
    }
    // A thread deep enough that a card's stamp nests its own stamp, three times over.
    const depth = (id: string): number => {
      const z = ZOMES.find((x) => x.id === id)!;
      return z.answers ? 1 + depth(z.answers) : 0;
    };
    expect(Math.max(...ZOMES.map((z) => depth(z.id)))).toBeGreaterThanOrEqual(3);
  });

  it('stands every zome and edit in a state its workflow has', () => {
    const ids = new Set(records.map((r) => r.id));
    for (const run of runs) {
      const workflow = workflows.find((w) => w.name === run.workflow)!;
      expect(
        workflow.states.map((s) => s.name),
        run.record,
      ).toContain(run.at);
      expect(ids.has(run.record), run.record).toBe(true);
    }
    expect(runs.filter((r) => r.workflow === 'Offer')).toHaveLength(ZOMES.length);
  });

  it('leaves the viewer an answer and an open ask waiting', () => {
    const mine = ZOMES.filter((z) => z.by === 'me').map((z) => z.id);
    expect(ZOMES.some((z) => z.answers && mine.includes(z.answers) && z.by !== 'me')).toBe(true);
    expect(ZOMES.some((z) => z.ask && z.ask.until > '2026-12-14' && z.by !== 'me')).toBe(true);
  });

  it('keeps the tale’s Mementer time from its first day', () => {
    const calendars = arkhive.cartridge.sample.space.calendars as Record<string, { epoch: string }>;
    expect(calendars.mementer.epoch).toBe('2020-01-01');
  });
});
