/**
 * The persona eval's own checks, held to what they claim: every persona is written as the eval
 * expects, and an untouched Blank slate space fails every check — so a pass in the eval is the
 * assistant's doing, not something the space started with. The eval itself needs a model and is
 * run by hand (`pnpm --filter @we/app-shell eval:assistant`).
 */
import { describe, expect, it } from 'vitest';

import { PERSONAS } from '../eval/assistant/personas';
import { blankSlateSpace } from '../eval/assistant/space';

describe('the persona eval', () => {
  it('has five personas, each with core turns and one stretch turn', () => {
    expect(PERSONAS).toHaveLength(5);
    for (const persona of PERSONAS) {
      expect(persona.turns.filter((t) => !t.stretch).length, persona.id).toBeGreaterThan(0);
      expect(persona.turns.filter((t) => t.stretch).length, persona.id).toBeLessThanOrEqual(1);
      for (const turn of persona.turns) expect(turn.checks.length, `${persona.id}: ${turn.say}`).toBeGreaterThan(0);
    }
  });

  it('fails every check on a space nobody has built anything in', async () => {
    const space = await blankSlateSpace();
    const untouched = await space.snapshot({ tools: [], reply: 'Sure.' });
    for (const persona of PERSONAS) {
      for (const turn of persona.turns) {
        for (const check of turn.checks) expect(check.holds(untouched), `${persona.id}: ${check.says}`).toBe(false);
      }
    }
  });

  it('starts from a space a kind of record can be defined in, by the wizard’s own rules', async () => {
    const space = await blankSlateSpace();
    const name = await space.defineModel({ name: 'Book', properties: [{ name: 'title', type: 'string' }] });
    expect(name).toBe('Book');
    const after = await space.snapshot({ tools: ['define_model'], reply: '' });
    expect(after.models).toEqual(['Book']);
  });
});
