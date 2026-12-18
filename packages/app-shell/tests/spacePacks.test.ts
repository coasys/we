/** The community packs: each one a backend and a space would take, and says what it is for. */
import { packViews, SPACE_PACKS } from '@shared/packs/spacePacks';
import { stepNeeds } from '@shared/workflowViews';
import { validateWorkflowDefinition } from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { starterProblems, starterRecordKey } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

describe('every community pack', () => {
  const vocabulary = { entities: new Set(Object.keys(CORE_MANIFEST.entities)) } as never;

  it.each(SPACE_PACKS.map((pack) => [pack.name, pack] as const))('%s holds only what a space can take', (_, pack) => {
    expect(pack.records.length + pack.workflows.length).toBeGreaterThan(0);
    for (const workflow of pack.workflows) expect(validateWorkflowDefinition(workflow)).toEqual([]);
    expect(starterProblems({ id: pack.id, records: pack.records }, vocabulary)).toEqual([]);
    for (const { entity, fields } of pack.records) {
      // Told apart from one a space already has, or adding the pack twice would write it twice.
      expect(starterRecordKey(entity, fields)).not.toBeNull();
      const declared = CORE_MANIFEST.entities[entity].properties;
      for (const [name, value] of Object.entries(fields ?? {})) {
        expect(Object.keys(declared)).toContain(name);
        const options = declared[name].options;
        if (options) expect(options).toContain(value);
      }
    }
  });

  it('has an id of its own, and no two write the same thing differently', () => {
    expect(new Set(SPACE_PACKS.map((pack) => pack.id)).size).toBe(SPACE_PACKS.length);
    const written = new Map<string, string>();
    for (const { entity, fields } of SPACE_PACKS.flatMap((pack) => pack.records)) {
      const key = starterRecordKey(entity, fields)!;
      expect(written.get(key) ?? JSON.stringify(fields)).toBe(JSON.stringify(fields));
      written.set(key, JSON.stringify(fields));
    }
  });

  it('says what each step takes, in words', () => {
    const consent = packViews(stepNeeds).find((pack) => pack.id === 'pack:consent');
    expect(consent?.steps).toMatchObject([
      { name: 'Proposed', detail: '' },
      { name: 'Agreed', detail: expect.stringMatching(/3 approvals and no objections/) },
    ]);
    // A way out is not a step on the way.
    expect(consent?.otherwise).toBe('Withdrawn');
    const advice = packViews(stepNeeds).find((pack) => pack.id === 'pack:advice');
    expect(advice?.steps[1].detail).toBe('at least 2 comments in response to it');
  });

  it('says which a backend that only counts cannot hold a space to', () => {
    const counting = { requirements: ['approvals', 'evidence', 'runs'] } as never;
    const cannot = packViews(stepNeeds, counting).filter((pack) => pack.cannot);
    expect(cannot.map((pack) => pack.name)).toEqual(['Consent', 'Majority vote', 'From idea to decision']);
    expect(packViews(stepNeeds).some((pack) => pack.cannot)).toBe(false);
  });
});
