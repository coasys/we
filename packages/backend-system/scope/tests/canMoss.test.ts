/**
 * Round trip (experiment, MOSS-CAN.md): an action a Moss tool declares shows as a template button in
 * WE through `can()`, and pressing it lands back in the Moss pool.
 *
 * The Moss side is ad4m-spec's `scope-moss-semtree` (local branch `data/moss-can`, not published), so
 * this test imports it from the ad4m-spec checkout and skips when that checkout is absent.
 */
import { existsSync } from 'node:fs';

import { get, t, type Tree } from '@ad4m-spec/core';
import { describe, expect, it } from 'vitest';

import { lendScopeCan } from '../../../app-shell/src/shared/scopeCan';
import { envFor } from '../../../schema-system/conformance/src/evalEnv';
import { evaluateExpression, parseExpression } from '../../../schema-system/expressions/src/index';
import { createScopeCan } from '../src/can';

const MOSS = process.env.AD4M_SPEC_MOSS ?? '/home/data/code/ad4m-spec-moss/packages/scope-moss-semtree/src/index.ts';

const POLL = t(
  'SHAPE',
  undefined,
  t('NAME', 'Poll'),
  t('PROPERTY', undefined, t('NAME', 'question'), t('TYPE', 'string'), t('REQUIRED')),
  t('PROPERTY', undefined, t('NAME', 'status'), t('TYPE', 'string')),
);
const op = (name: string, from: string, to: string, by: string) =>
  t(
    'OPERATION',
    undefined,
    t('NAME', name),
    t('ON', 'Poll'),
    t('REQUIRES', `/POLL(STATUS="${from}")`),
    t('BY', by),
    t('ACTION', undefined, t('UPDATE', undefined, t('SET', undefined, t('STATUS', to)))),
  );
const emit = (...ops: Tree[]) => t('EMIT', undefined, ...ops);
const settle = () => new Promise((r) => setTimeout(r, 5));

// What a poll card's button carries: drawn when this is true.
const CLOSE_BUTTON = parseExpression("can({ action: 'Poll.close', record: poll })");
const REOPEN_BUTTON = parseExpression("can({ action: 'Poll.reopen', record: poll })");
const shown = (expr: ReturnType<typeof parseExpression>, poll: unknown) =>
  evaluateExpression(expr, envFor({ context: { poll: poll as never } })) === true;

describe.skipIf(!existsSync(MOSS))('can() from a Moss tool (scope CAN)', () => {
  it('shows the tool-declared button, and pressing it lands in the Moss pool', async () => {
    const { InProcessSemTreeHost, createMossSemtreeScope } = await import(/* @vite-ignore */ MOSS);
    const host = new InProcessSemTreeHost({ matchBy: 'label' });

    // The poll tool: its own shape, its own operations with their guards, its own record.
    const pollTool = createMossSemtreeScope({
      services: host.services('poll-tool'),
      appletId: 'poll-tool',
      agent: 'did:test:alice',
      topic: 'g',
    });
    await pollTool.send(emit(t('CREATE', undefined, POLL)));
    await pollTool.send(emit(t('CREATE', undefined, op('close', 'open', 'closed', 'author'))));
    await pollTool.send(emit(t('CREATE', undefined, op('reopen', 'closed', 'open', 'anyone'))));
    const made = await pollTool.send(
      emit(t('CREATE', undefined, t('SHAPE', 'Poll'), t('QUESTION', 'Lunch?'), t('STATUS', 'open'))),
    );
    const id = String(made.children![0].value);

    // WE's scope on the same group topic: it DESCRIBEs the shape and learns the operations from the bus.
    const weScope = createMossSemtreeScope({
      services: host.services('we'),
      appletId: 'we',
      agent: 'did:test:alice',
      topic: 'g',
    });
    await weScope.send(emit(t('CREATE', undefined, POLL)));

    const can = createScopeCan(() => [weScope]);
    let draws = 0;
    can.onChange(() => draws++);
    lendScopeCan(can);
    try {
      const poll = { id, question: 'Lunch?', status: 'open' };
      // Before the scope has answered, the policy judges (no rule for Poll.close here: hidden).
      expect(shown(CLOSE_BUTTON, poll)).toBe(false);
      await settle();
      expect(draws).toBeGreaterThan(0);
      expect(shown(CLOSE_BUTTON, poll)).toBe(true);
      expect(shown(REOPEN_BUTTON, poll)).toBe(false);
      expect(can.why('Poll.reopen', poll)).toBe('guard-unmet: /POLL(STATUS="closed")');

      // Press it: WE sends the INVOKE the CAN answer named; the poll tool judges it again and publishes.
      const receipt = await can.invoke('Poll.close', poll);
      expect(String(get(receipt, 'PENDING'))).toMatch(/^inv:we\//);
      await settle();
      expect(pollTool.pool.get(id).fields.get('status').values).toEqual(['closed']);
      expect(pollTool.invocations).toEqual([
        expect.objectContaining({ name: 'close', by: 'did:test:alice', outcome: 'RECEIPT' }),
      ]);
      // ...and it comes back: the button goes, the other one comes.
      expect(weScope.pool.get(id).version).toBe(2);
      expect(shown(CLOSE_BUTTON, poll)).toBe(false);
      expect(shown(REOPEN_BUTTON, poll)).toBe(true);

      // An action the scope does not declare stays the policy's (no rule here: false, as before).
      expect(can.answer('Poll.delete', poll)).toBeUndefined();
    } finally {
      lendScopeCan(null);
    }
  });
});
