/**
 * Experiment (SEMTREE-VIEW.md): a semtree VIEW, compiled to a WE template, reads a Moss tool's polls
 * through WE's own scope ports, and its close button (CAN) round-trips through the Moss pool.
 * Imports the Moss adapter from the local ad4m-spec checkout; skipped when it is absent.
 */
import { existsSync } from 'node:fs';

import { get, t } from '@ad4m-spec/core';
import { createMemoryHome, createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
import { describe, expect, it } from 'vitest';

import { lendScopeCan } from '../../../app-shell/src/shared/scopeCan';
import { envFor } from '../../../schema-system/conformance/src/evalEnv';
import { evaluateExpression, parseExpression } from '../../../schema-system/expressions/src/index';
import { createScopeBackendPorts, watchDataset } from '../src/index';
import { POLL_MANIFEST, POLLS_VIEW, startMossPollGroup } from '../src/pollsDemo';
import { compileSemtreeView, parseViewAsk } from '../src/semtreeView';

const MOSS = process.env.AD4M_SPEC_MOSS ?? '/home/data/code/ad4m-spec-moss/packages/scope-moss-semtree/src/index.ts';
const settle = (ms = 10) => new Promise((r) => setTimeout(r, ms));

describe('semtree VIEW → WE template', () => {
  it('compiles ASK to $queries, EACH to $each, CAN to a can() gate, INVOKE to scope.invoke', () => {
    const { template, shape, captures } = compileSemtreeView(POLLS_VIEW);
    expect(shape).toBe('Poll');
    expect(captures).toEqual({ q: 'question', s: 'status', n: 'votes' });
    const route = (template.routes as Record<string, unknown>[])[0];
    expect(route.$queries).toEqual({ rows: { entity: 'Poll', order: { votes: 'desc' }, subscribe: true } });
    const json = JSON.stringify(template);
    expect(json).toContain(`"$each"`);
    expect(json).toContain(`can({ action: 'Poll.close', record: row })`);
    expect(json).toContain(`{"$invoke":"scope.invoke","args":["Poll.close",{"$":"row"}]}`);
    expect(json).toContain(`{"$":"row.question"}`);
  });

  it('refuses what it cannot compile instead of half-compiling', () => {
    expect(() => parseViewAsk('/POLL(VOTES>3)')).toThrow(/not compiled/);
    expect(parseViewAsk('/POLL(<s:STATUS="open">)').where).toEqual({ status: 'open' });
    expect(() =>
      compileSemtreeView(
        t(
          'VIEW',
          undefined,
          t('ASK', undefined, t('SEMTREX', '/POLL(<q:QUESTION>)')),
          t('LAYOUT', undefined, t('BIND', 'zz')),
        ),
      ),
    ).toThrow(/outside an EACH/);
  });
});

describe.skipIf(!existsSync(MOSS))('semtree VIEW over a Moss tool (scope ports)', () => {
  it('reads the polls through WE ports, shows close via CAN, and close round-trips the Moss pool', async () => {
    const moss = await import(/* @vite-ignore */ MOSS);
    const agent = 'did:test:alice';
    const { pollTool, we } = await startMossPollGroup(moss, agent);
    const home = createMemoryHome({ agent, neighbourhoods: createNeighbourhoodRegistry() });
    const ports = createScopeBackendPorts(
      { selfId: () => agent },
      { home: home.scope, scopeFor: () => we as never, entities: null },
    );
    const ds = await ports.lifecycle.create('Moss group');
    const compiled = ports.schemas.declareInDataset(ds.handle, POLL_MANIFEST as never, { moduleId: 'moss' });
    // WE's Moss scope learns the shape (EMIT CREATE SHAPE) and reads the tool's records from the bus.
    await ports.schemas.installModules(ds.handle, Object.values(compiled));
    const { getEntityForDataset } = await import('@we/entities');
    const Poll = getEntityForDataset('Poll', ds.handle as never) as unknown as {
      findAll(d: unknown, q: unknown): Promise<unknown[]>;
    };
    const rows = JSON.parse(JSON.stringify(await Poll.findAll(ds.handle, { order: { votes: 'desc' } }))) as Record<
      string,
      unknown
    >[];
    expect(rows.map((r) => [r.question, r.status, r.votes])).toEqual([
      ['Adopt semtree views?', 'closed', 12],
      ['Lunch at noon?', 'open', 7],
      ['Move the standup to 10:00?', 'open', 4],
    ]);

    // The compiled template's gate, through the real expression engine and can() source.
    const view = compileSemtreeView(POLLS_VIEW);
    const gate = (op: string) => parseExpression(`can({ action: 'Poll.${op}', record: row })`);
    expect(JSON.stringify(view.template)).toContain(`can({ action: 'Poll.close', record: row })`);
    const shown = (op: string, row: unknown) =>
      evaluateExpression(gate(op), envFor({ context: { row: row as never } })) === true;
    lendScopeCan(ports.can);
    try {
      const lunch = rows[1];
      shown('close', lunch); // asks
      await settle();
      expect(shown('close', lunch)).toBe(true);
      expect(shown('reopen', lunch)).toBe(false);
      expect(shown('reopen', rows[0])).toBe(false); // not asked yet
      await settle();
      expect(shown('reopen', rows[0])).toBe(true);

      // What a `subscribe: true` query does: LIVE asks on the Moss scope; a push re-reads.
      let pushes = 0;
      const unwatch = await watchDataset(ds.handle as never, ports.registry, () => pushes++);
      // The button's handler: scope.invoke('Poll.close', row) → the INVOKE the CAN answer carries.
      const receipt = await ports.can.invoke('Poll.close', lunch);
      expect(String(get(receipt, 'PENDING'))).toMatch(/^inv:we\//);
      await settle();
      const toolPool = (pollTool as unknown as { pool: Map<string, { fields: Map<string, { values: unknown[] }> }> })
        .pool;
      expect(toolPool.get(String(lunch.id))!.fields.get('status')!.values).toEqual(['closed']);
      expect(pushes).toBeGreaterThan(0);
      unwatch();
      const after = JSON.parse(JSON.stringify(await Poll.findAll(ds.handle, {}))) as Record<string, unknown>[];
      expect(after.find((r) => r.id === lunch.id)!.status).toBe('closed');
      expect(shown('close', lunch)).toBe(false);
      expect(shown('reopen', lunch)).toBe(true);
    } finally {
      lendScopeCan(null);
    }
  });
});
