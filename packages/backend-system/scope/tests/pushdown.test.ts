/**
 * Read push-down: a query's `eq`/`in` on a property goes into the ASK pattern (the call log shows
 * it), and the answer is the same as with push-down off (whole tables hydrated, engine only).
 */
import type { Tree } from '@ad4m-spec/core';
import { getEntity } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { adapterPorts, memoryPorts, type Ports } from './lanes';

const AGENT = 'did:test:me';

interface Finder {
  create(dataset: unknown, data: Record<string, unknown>): Promise<{ id: string }>;
  findAll(dataset: unknown, query?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
}

const plain = (rows: Record<string, unknown>[]) =>
  rows.map((r) => JSON.parse(JSON.stringify({ ...r })) as Record<string, unknown>);

const asks = (log: Tree[]) =>
  log
    .filter((s) => s.symbol === 'ASK')
    .map((s) => String(s.children?.find((c) => c.symbol === 'PATTERN')?.value ?? ''));

const QUERIES: [string, Record<string, unknown>, boolean][] = [
  ['eq on a string', { where: { kind: 'chat' } }, true],
  ['in', { where: { outcome: ['ok', 'failed'] } }, true],
  ['eq on a number', { where: { recordCount: 2 } }, true],
  [
    'eq + sort + limit + offset',
    { where: { kind: 'chat' }, order: { recordCount: 'DESC' }, limit: 2, offset: 1 },
    true,
  ],
  ['eq + a computed conjunct', { where: { kind: 'chat', recordCount: { gt: 1 } } }, true],
  ['eq + select', { where: { outcome: 'ok' }, select: ['kind'] }, true],
  ['no match', { where: { kind: 'none' } }, true],
  ['range only (computed)', { where: { recordCount: { gte: 2 } } }, false],
  ['contains (computed)', { where: { model: { contains: 'GPT' } } }, false],
  ['or (computed)', { where: { OR: [{ kind: 'chat' }, { kind: 'embed' }] } }, false],
  ['no filter (computed)', { order: { createdAt: 'ASC' } }, false],
];

for (const [lane, make] of [
  ['memory-scope', (log: Tree[]) => memoryPorts(AGENT, undefined, { log })],
  ['adapter-ad4m (fake)', (log: Tree[]) => adapterPorts(AGENT, undefined, { log })],
] as [string, (log: Tree[]) => Ports][]) {
  describe(`push-down — ${lane}`, () => {
    it('pushes eq/in into the pattern and answers as the engine alone does', async () => {
      const log: Tree[] = [];
      const ports = make(log);
      const ds = (await ports.lifecycle.create('runs')).handle;
      const { CORE_MANIFEST } = await import('@we/entities/manifest');
      const compiled = ports.schemas.declareInDataset(ds, CORE_MANIFEST, { moduleId: 'core' });
      await ports.schemas.installModules(ds, Object.values(compiled));
      const ModelRun = getEntity('ModelRun') as unknown as Finder;
      const data: [string, string, number, string][] = [
        ['chat', 'ok', 1, 'gpt-4'],
        ['chat', 'failed', 2, 'GPT-5'],
        ['embed', 'ok', 3, 'mini'],
        ['chat', 'ok', 4, 'opus'],
        ['transcribe', 'pending', 2, 'whisper'],
      ];
      for (const [kind, outcome, recordCount, model] of data) {
        await ModelRun.create(ds, { kind, outcome, recordCount, model });
      }

      for (const [label, query, expectPushed] of QUERIES) {
        ports.setPushDown(true);
        log.length = 0;
        const pushed = plain(await ModelRun.findAll(ds, query));
        const pushedAsks = asks(log);
        ports.setPushDown(false);
        log.length = 0;
        const computed = plain(await ModelRun.findAll(ds, query));
        expect(pushed, label).toEqual(computed);
        const narrowed = pushedAsks.some((p) => p.startsWith('/MODELRUN(') && /=/.test(p));
        expect(narrowed, `${label}: pushed? asks=${pushedAsks.join(' ; ')}`).toBe(expectPushed);
        if (expectPushed) expect(pushedAsks, label).toHaveLength(1);
      }
    });
  });
}
