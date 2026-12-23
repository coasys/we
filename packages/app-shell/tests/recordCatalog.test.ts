/**
 * The record catalog: what can be made, what can be shown, which schema a name means, and how a class
 * nothing in WE describes is shown anyway — its recorded vectors replayed against the kernel, so a change
 * that alters an answer fails here until the vectors are recorded again
 * (`pnpm --filter @we/app-shell record:kernels`) and the diff is reviewed as the behaviour change it is,
 * and the rules it is built from asked directly.
 */
import { readFileSync } from 'node:fs';

import type { EntityManifestEntry, EntitySchema } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  coreCreatables,
  displayableKinds,
  foreignDisplays,
  interpretationCandidatesOf,
  kindSchemaOf,
  recordCatalog,
  type RecordCatalogInput,
  shapeCreatables,
} from '../src/shared/kernels/recordCatalog';
import { imagePropertyOf, inlineEditorFor } from '../src/shared/kernels/recordForm';
import { titleFieldOf } from '../src/shared/shapes/recordDisplay';
import { draftMember, draftToManifest, emptyShapeDraft } from '../src/shared/shapes/shapeDraft';
import { CORE_CATALOG, type SpaceShapeView } from '../src/shared/shapes/spaceShapes';

const vectors = JSON.parse(
  readFileSync(new URL('../src/shared/kernels/vectors/recordCatalog.json', import.meta.url), 'utf8'),
) as { name: string; input: RecordCatalogInput; output: unknown }[];

describe('the recorded vectors', () => {
  it('has no two cases of the same name', () => {
    const names = vectors.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(JSON.parse(JSON.stringify(recordCatalog(vector.input)))).toEqual(vector.output);
  });
});

const schema = (properties: EntitySchema['properties']): EntitySchema =>
  ({ properties, relations: {} }) as EntitySchema;

const shape = (name: string, healthy = true): SpaceShapeView =>
  ({
    id: `shape-${name}`,
    name,
    description: `${name}s seen`,
    icon: '',
    problems: healthy ? [] : ['broken'],
    manifest: { entities: { [name]: schema({ title: { type: 'string' } }) } },
  }) as unknown as SpaceShapeView;

describe('what can be made', () => {
  it('lists the core blocks with a way to make them, sorted by label in code-point order, each saying how', () => {
    const core = coreCreatables(CORE_CATALOG);
    expect(core.length).toBeGreaterThan(3);
    expect(core.map((row) => row.label)).toEqual([...core.map((row) => row.label)].sort());
    expect(core.every((row) => row.group === 'Built in' && (row.via === 'form' || row.via === 'composer'))).toBe(true);
    expect(core.find((row) => row.value === 'TaskBlock')?.via).toBe('form');
  });

  it('lists only the space’s healthy shapes, as forms', () => {
    const rows = shapeCreatables([shape('Sighting'), shape('Broken', false), shape('Alpha')]);
    expect(rows.map((row) => row.value)).toEqual(['Alpha', 'Sighting']);
    expect(rows[1]).toMatchObject({ group: 'This space', icon: 'cube', via: 'form', description: 'Sightings seen' });
  });
});

describe('what can be shown', () => {
  it('adds a connection and every core block to what can be made', () => {
    const shown = displayableKinds(CORE_CATALOG, coreCreatables(CORE_CATALOG)).map((row) => row.value);
    expect(shown).toContain('Relationship');
    expect(shown).toContain('CollectionBlock');
  });

  it('leaves a space’s own model of the same name as it is', () => {
    const own = {
      label: 'Mine',
      value: 'Relationship',
      icon: 'x',
      hue: 'h',
      group: 'This space',
      description: '',
      via: 'form' as const,
    };
    const shown = displayableKinds(CORE_CATALOG, [own]);
    expect(shown.filter((row) => row.value === 'Relationship')).toEqual([own]);
  });
});

describe('which schema a name means', () => {
  it('prefers the space’s own shape over a core entity of the same name', () => {
    const own = { ...shape('TaskBlock') };
    expect(kindSchemaOf(CORE_CATALOG, [own], 'TaskBlock')).toMatchObject({ authorable: true, label: 'TaskBlock' });
    expect(kindSchemaOf(CORE_CATALOG, [], 'TaskBlock')).toMatchObject({ authorable: false });
    expect(kindSchemaOf(CORE_CATALOG, [], 'Nothing')).toBeUndefined();
  });
});

describe('relation targets', () => {
  it('finds a picture by a file property whose name reads as one', () => {
    expect(imagePropertyOf({ photo: { type: 'string', format: 'file' } as never })).toBe('photo');
    expect(imagePropertyOf({ attachment: { type: 'string', format: 'file' } as never })).toBe('');
  });

  it('edits a place on a map and a required picture with the image editor', () => {
    expect(inlineEditorFor('LocationBlock', {})).toBe('location');
    expect(inlineEditorFor('Photo', { src: { type: 'string', format: 'file', required: true } as never })).toBe(
      'image',
    );
    expect(inlineEditorFor('Photo', { src: { type: 'string', format: 'file' } as never })).toBe('');
  });

  it('names a record by its identity property, else its name', () => {
    expect(titleFieldOf(schema({ key: { type: 'string', identity: true } as never, name: { type: 'string' } }))).toBe(
      'key',
    );
    expect(titleFieldOf(schema({ name: { type: 'string' } }))).toBe('name');
  });
});

describe('a class the dataset already had', () => {
  const entry = (name: string): EntityManifestEntry =>
    ({
      name,
      properties: [
        { name: 'title', type: 'string' },
        { name: 'url', type: 'uri' },
        { name: 'owner', type: 'string', relatedEntity: 'Person' },
      ],
    }) as unknown as EntityManifestEntry;

  it('lists its scalar properties, and leaves WE’s own and the ones already shown alone', () => {
    const out = foreignDisplays([entry('Channel'), entry('Space'), entry('Known')], { Known: {} as never });
    expect(Object.keys(out)).toEqual(['Channel']);
    expect(out.Channel.fields.map((field) => field.name)).toEqual(['title', 'url']);
  });
});

describe('what can be interpreted', () => {
  const extractable = (name: string, problems: string[] = []) => {
    const lowered = draftToManifest(
      { ...emptyShapeDraft(), name, extractable: true, members: [draftMember({ name: 'title', required: true })] },
      `${name.toLowerCase()}-uuid`,
    );
    if (!lowered.ok) throw new Error(lowered.errors.join('; '));
    return { name, manifest: lowered.manifest, problems };
  };

  it('offers a space’s extractable model, and not one that could not be adopted', () => {
    // A model that failed adoption is not in the space: a query over the candidates asked for it and
    // was told it is not available.
    const { candidates } = interpretationCandidatesOf(
      CORE_CATALOG,
      [extractable('Sighting'), extractable('Position', ['adoption failed: refused'])],
      [],
      [],
    );
    expect(candidates).toContain('Sighting');
    expect(candidates).not.toContain('Position');
  });

  it('leaves out a model whose adoption rule is never, and keeps one that is auto', () => {
    const withRule = (name: string, adoption: 'auto' | 'never') => {
      const shape = extractable(name);
      return {
        ...shape,
        manifest: { ...shape.manifest, entities: { [name]: { ...shape.manifest.entities[name], adoption } } },
      };
    };
    const { candidates } = interpretationCandidatesOf(
      CORE_CATALOG,
      [withRule('Sighting', 'auto'), withRule('Rumour', 'never'), extractable('Position')],
      [],
      [],
    );
    expect(candidates).toContain('Sighting');
    expect(candidates).toContain('Position');
    expect(candidates).not.toContain('Rumour');
  });
});
