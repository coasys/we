/**
 * The vector files another implementation runs, held to what they say about themselves: each names a
 * JSON Schema beside it and is valid against it, each family's files carry one version, and the
 * family's `CHANGELOG.md` says what that version changed.
 *
 * Every `.json` under a family's folder is held, so a file added there without a schema fails here.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const VECTORS = fileURLToPath(new URL('../vectors/', import.meta.url));

/** The families whose files are self-describing. */
const PORTABLE_FAMILIES = ['policy', 'operations', 'workflows'] as const;

const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

function filesOf(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesOf(join(folder, entry.name))
      : entry.name.endsWith('.json') && !entry.name.endsWith('.schema.json')
        ? [join(folder, entry.name)]
        : [],
  );
}

/** Validate `file` against the schema its `$schema` names, beside it: the paths and messages of what is wrong. */
function schemaErrors(file: string): string[] {
  const vectors = read(file) as { $schema?: unknown };
  if (typeof vectors.$schema !== 'string') return ['names no schema in $schema'];
  const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
  const validate = ajv.compile(read(join(dirname(file), vectors.$schema)) as object);
  if (validate(vectors)) return [];
  return (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
}

/** Every schema of every family, by path. */
const SCHEMAS = PORTABLE_FAMILIES.flatMap((family) =>
  readdirSync(join(VECTORS, family))
    .filter((name) => name.endsWith('.schema.json'))
    .map((name) => join(VECTORS, family, name)),
);

describe('vector schemas', () => {
  it('say the same of what every file shares: the version, the comparison rule, a pointer', () => {
    // Each schema stands alone, so an implementer can take one family's; the shared part is copied, and held equal here.
    const shared = (path: string) => {
      const defs = (read(path) as { $defs: Record<string, unknown> }).$defs;
      return { semver: defs.semver, compare: defs.compare, pointer: defs.pointer };
    };
    const first = shared(SCHEMAS[0]);
    for (const path of SCHEMAS) expect(shared(path), relative(VECTORS, path)).toEqual(first);
  });
});

for (const family of PORTABLE_FAMILIES)
  describe(`${family} vectors`, () => {
    const folder = join(VECTORS, family);
    const files = filesOf(folder);

    it('has vector files', () => expect(files.length).toBeGreaterThan(0));

    for (const file of files)
      it(`${relative(VECTORS, file)} is valid against its schema`, () => {
        expect(schemaErrors(file)).toEqual([]);
      });

    it('carries one version in every file, and says what it changed', () => {
      const versions = new Set(files.map((file) => (read(file) as { version?: unknown }).version));
      expect([...versions]).toHaveLength(1);
      const [version] = versions;
      const changelog = readFileSync(join(folder, 'CHANGELOG.md'), 'utf8');
      expect(changelog).toMatch(new RegExp(`^## ${String(version).replaceAll('.', '\\.')}$`, 'm'));
    });
  });
