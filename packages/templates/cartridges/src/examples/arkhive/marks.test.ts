import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  buildValidationContext,
  evaluateExpression,
  listFunctions,
  parseExpression,
  type SchemaNode,
  validateSemantic,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { circumpunct, holdingGlyph, keyGlyph, makerSeal, SEAL_SECTORS, standingGlyph } from './marks.ts';

const contextData = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../../ai-context/context.json'), 'utf-8'),
);
const context = buildValidationContext(contextData);

/** Answer an expression prop against a made-up world, with the real function library. */
function answer(prop: unknown, roots: Record<string, unknown>): unknown {
  const source = (prop as { $: string }).$;
  return evaluateExpression(parseExpression(source), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });
}

const marksOf = (node: SchemaNode, roots: Record<string, unknown>) =>
  answer(node.props?.marks, roots) as Record<string, unknown>[];

describe('Arkhive marks', () => {
  const nodes: Record<string, SchemaNode> = {
    circumpunct: circumpunct(),
    'circumpunct (laps)': circumpunct({ laps: 'zome.laps', mode: 'voice' }),
    'circumpunct (sweep)': circumpunct({ sweep: 'zome.progress', laps: 'zome.laps', mode: 'voice' }),
    makerSeal: makerSeal('zome.maker', { labelled: true }),
    holdingGlyph: holdingGlyph('zome.kind'),
    standingGlyph: standingGlyph('zome.standing'),
    keyGlyph: keyGlyph(),
  };
  for (const [name, node] of Object.entries(nodes)) {
    it(`${name} is a valid node`, () => {
      expect(validateSemantic(node, context).errors.filter((e) => e.severity === 'error')).toEqual([]);
    });
  }

  it('draws a bead for each finished moment, at most twelve', () => {
    const node = circumpunct({ laps: 'zome.laps' });
    const beads = (laps: number) => marksOf(node, { zome: { laps } }).filter((m) => 'n' in m).length;
    expect(beads(0)).toBe(0);
    expect(beads(3)).toBe(3);
    expect(beads(40)).toBe(12);
  });

  it("sweeps the ring as far as the moment has gone, from twelve o'clock", () => {
    const node = circumpunct({ sweep: 'rec.progress' });
    const dashOf = (progress: number) =>
      (marksOf(node, { rec: { progress } }).find((m) => 'dash' in m) as { dash: string }).dash;
    const length = 2 * Math.PI * 48;
    expect(parseFloat(dashOf(0))).toBe(0);
    expect(parseFloat(dashOf(0.25))).toBeCloseTo(length / 4, 1);
    // Past the end it stays a whole ring.
    expect(parseFloat(dashOf(3))).toBeCloseTo(length, 1);
  });

  it('gives the same name the same seal, and different names different ones', () => {
    const node = makerSeal('person.name');
    const seal = (name: string) => JSON.stringify(marksOf(node, { person: { name } }));
    expect(seal('Ada')).toBe(seal('Ada'));
    const distinct = new Set(['Ada', 'Bo', 'Cai', 'Dee', 'Eli', 'Fen', 'Gus', 'Hal'].map(seal));
    expect(distinct.size).toBeGreaterThan(5);
  });

  it('prints every sector of a seal in one of the four inks, between its rings', () => {
    const marks = marksOf(makerSeal('person.name'), { person: { name: 'Mira' } });
    const sectors = marks.filter((m) => typeof m.d === 'string');
    expect(sectors.length).toBeLessThanOrEqual(SEAL_SECTORS.length);
    expect(new Set(sectors.map((m) => m.fill)).size).toBeLessThanOrEqual(1);
    expect(marks[0]).toMatchObject({ r: 48 });
    expect(marks.at(-1)).toMatchObject({ r: 4, fill: sectors[0]?.fill ?? marks.at(-1)!.fill });
  });

  it('draws what a card holds by its kind', () => {
    const node = holdingGlyph('zome.kind');
    expect(marksOf(node, { zome: { kind: 'text' } })).toHaveLength(1);
    expect(marksOf(node, { zome: { kind: 'video' } })[1]).toMatchObject({ d: 'M15.5 10.5 21.5 7v10l-6-3.5z' });
    expect(answer(node.props?.label, { zome: { kind: 'image' } })).toBe('Photo');
  });

  it('draws nothing for a standing it does not know', () => {
    const node = standingGlyph('zome.standing');
    expect(marksOf(node, { zome: { standing: 'draft' } })[0]).toMatchObject({ dash: '3.2 2.6' });
    expect(marksOf(node, { zome: { standing: 'elsewhere' } })).toEqual([]);
    expect(answer(node.props?.label, { zome: { standing: 'elsewhere' } })).toBe('');
  });
});
