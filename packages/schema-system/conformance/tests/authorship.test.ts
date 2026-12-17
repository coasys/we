/**
 * Authorship: `authorship.json` re-records to the committed content, and every committed case reads
 * as recorded when checked from the file alone — what a second implementation does.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkAuthorship } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { recordAuthorship } from '../src/authorship';

const VECTORS = join(dirname(fileURLToPath(import.meta.url)), '..', 'vectors');

interface Case {
  id: string;
  work: unknown;
  attested?: boolean;
  expect: { level: string; hash: string; key?: string; problem: boolean };
}
const committed = JSON.parse(readFileSync(join(VECTORS, 'authorship.json'), 'utf8')) as { cases: Case[] };

describe('authorship.json', () => {
  it('re-records to the committed content', async () => {
    expect(JSON.parse(JSON.stringify(await recordAuthorship()))).toEqual(committed);
  });

  for (const c of committed.cases) {
    it(`${c.id} reads as recorded from the file`, async () => {
      const check = await checkAuthorship(c.work, { attested: c.attested });
      expect({
        level: check.level,
        hash: check.hash,
        ...(check.key ? { key: check.key } : {}),
        problem: Boolean(check.problem),
      }).toEqual(c.expect);
    });
  }

  it('covers each level', () => {
    const levels = new Set(committed.cases.map((c) => c.expect.level));
    expect([...levels].sort()).toEqual(['backend-attested', 'signed', 'unverified']);
  });
});
