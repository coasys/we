import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { bundleTypeIri, requiredModelProblems, requiredModelsOf } from '../src/shared/bundles/requiredModels';

const held = (space: Record<string, string | undefined>, bundle: Record<string, string> = {}) => ({
  core: new Map([['TaskBlock', 'we://TaskBlock']]),
  space: new Map(Object.entries(space)),
  bundle: new Map(Object.entries(bundle)),
});

describe('requiredModelProblems', () => {
  const required = { Sighting: 'https://birds.example/#Sighting' };

  it('passes when the space holds the type under that IRI, or the app brings it', () => {
    expect(requiredModelProblems(required, held({ Sighting: 'https://birds.example/#Sighting' }))).toEqual([]);
    expect(requiredModelProblems(required, held({}, { Sighting: 'https://birds.example/#Sighting' }))).toEqual([]);
  });

  it('refuses a space without the type, saying which', () => {
    expect(requiredModelProblems(required, held({}))).toEqual([
      'it needs a kind of record called “Sighting” (https://birds.example/#Sighting) that this space does not have',
    ]);
  });

  it('refuses a space whose type of that name is another kind of record', () => {
    const [problem] = requiredModelProblems(required, held({ Sighting: 'we://shape/abc/Sighting' }));
    expect(problem).toContain('a different kind of record (we://shape/abc/Sighting)');
  });

  it('refuses an app whose templates expect another IRI than the type it brings', () => {
    const [problem] = requiredModelProblems(required, held({}, { Sighting: 'we://bundle/x/Sighting' }));
    expect(problem).toContain('it brings “Sighting” as we://bundle/x/Sighting');
  });
});

describe('requiredModelsOf and bundleTypeIri', () => {
  it("collects every template's list", () => {
    const t = (models: Record<string, string>) =>
      ({
        type: 'Row',
        schemaVersion: 2,
        meta: { name: 'x', description: '', icon: '', requires: { models } },
      }) as TemplateSchema;
    expect(requiredModelsOf([t({ A: 'https://a.example/#A' }), undefined, t({ B: 'https://b.example/#B' })])).toEqual({
      A: 'https://a.example/#A',
      B: 'https://b.example/#B',
    });
  });

  it("names a bundle's type under the bundle's namespace unless the manifest names one", () => {
    const manifest = { version: '1', entities: { Sighting: { properties: {}, relations: {} } } };
    expect(bundleTypeIri('birds', { name: 'Sighting', manifest } as never)).toBe('we://bundle/birds/Sighting');
    expect(
      bundleTypeIri('birds', {
        name: 'Sighting',
        manifest: { ...manifest, namespace: 'https://birds.example/#' },
      } as never),
    ).toBe('https://birds.example/#Sighting');
  });
});
