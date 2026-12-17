/**
 * Every starter WE ships writes a to-one relation as one record, never a list. A backend refuses a
 * list for a to-one relation, and a starter's refused record is reported and skipped while the space
 * is made anyway: the Workshop's board went missing from every new space that way, with nothing on
 * screen to say so.
 */
import { seedBundlePieces } from '@shared/registries/seedBundles';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { SpaceStarter } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import weSeed from '../../../we-seed.json';

const starters: [string, SpaceStarter][] = [
  ...((weSeed as { spaceStarters?: SpaceStarter[] }).spaceStarters ?? []).map((starter): [string, SpaceStarter] => [
    `we-seed.json ${starter.id}`,
    starter,
  ]),
  ...seedBundlePieces.flatMap((pieces) =>
    (pieces.starters ?? []).map((starter): [string, SpaceStarter] => [`${pieces.bundleId} ${starter.id}`, starter]),
  ),
];

/** The fields of each core entity that are to-one relations. */
const toOne = (entity: string): string[] =>
  Object.entries(CORE_MANIFEST.entities[entity]?.relations ?? {})
    .filter(([, relation]) => relation.cardinality === 'one')
    .map(([name]) => name);

describe('the starters WE ships', () => {
  it('are there to check', () => {
    expect(starters.length).toBeGreaterThan(0);
  });

  it.each(starters)('%s gives each to-one relation one record, not a list', (_name, starter) => {
    const lists = (starter.records ?? []).flatMap((record) =>
      toOne(record.entity)
        .filter((field) => Array.isArray(record.fields?.[field]))
        .map((field) => `${record.$id ?? record.entity}.${field}`),
    );
    expect(lists).toEqual([]);
  });
});
