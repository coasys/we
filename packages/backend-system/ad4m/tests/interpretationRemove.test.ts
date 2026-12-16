/**
 * A suggestion to delete a record: how the adapter reads it, and what accepting or rejecting it asks of
 * the executor.
 *
 * A `remove` overlay names an existing record, its class and the model's reason, and deletes nothing
 * by itself. Accepting it makes the executor delete the record and its links; rejecting it keeps the
 * record. Both go through the same two calls every other suggestion does — there is no separate verb.
 */
import { Literal } from '@coasys/ad4m';
import { createAd4mInterpretationPort } from '@we/backend-ad4m';
import { describe, expect, it } from 'vitest';

import { overlayKind } from '../src/interpretationAdapter';

type Overlay = {
  base: string;
  kind: unknown;
  run: string | null;
  class: string | null;
  reason: string | null;
  inferred: [string, unknown][];
};

function perspectiveWith(overlays: Overlay[], classes: Record<string, string[]> = {}) {
  const calls: { method: 'accept' | 'reject'; base: string; predicate?: string }[] = [];
  const handle = {
    runInterpretation: () => undefined,
    interpretationOverlays: async () => overlays,
    shapes: async () => [],
    get: async () => [],
    subjectClassesOf: async () => classes,
    acceptInterpretation: async (base: string, predicate?: string) => {
      calls.push({ method: 'accept', base, predicate });
      return true;
    },
    rejectInterpretation: async (base: string, predicate?: string) => {
      calls.push({ method: 'reject', base, predicate });
      return true;
    },
  };
  return { handle: handle as never, calls };
}

const removal = (over: Partial<Overlay> = {}): Overlay => ({
  base: 'we://task/1',
  kind: 'remove',
  run: null,
  class: 'TaskBlock',
  reason: 'Said to be a duplicate of the launch task.',
  inferred: [],
  ...over,
});

describe('a suggested removal', () => {
  const port = createAd4mInterpretationPort();

  it('reads the kind as remove, bare or as the executor stores it', () => {
    expect(overlayKind('remove')).toBe('remove');
    expect(overlayKind(Literal.from('remove').toUrl())).toBe('remove');
    expect(overlayKind('create')).toBe('create');
    expect(overlayKind('update')).toBe('update');
  });

  it('is listed with its kind, its class and the reason', async () => {
    const p = perspectiveWith([removal({ kind: Literal.from('remove').toUrl() })], { 'we://task/1': ['TaskBlock'] });

    const proposals = await port.proposals(p.handle);

    expect(proposals).toEqual([
      {
        id: 'we://task/1',
        kind: 'remove',
        entity: 'TaskBlock',
        reason: 'Said to be a duplicate of the launch task.',
        values: {},
      },
    ]);
  });

  it("takes the overlay's own class when the record's class could not be read", async () => {
    const p = perspectiveWith([removal({ class: 'EventBlock' })]);

    const [proposal] = await port.proposals(p.handle);

    expect(proposal.kind).toBe('remove');
    expect(proposal.entity).toBe('EventBlock');
  });

  it('leaves the reason off a suggestion that has none, and off the other kinds', async () => {
    const p = perspectiveWith([
      removal({ reason: null }),
      { ...removal({ base: 'we://task/2', kind: 'create' }), reason: 'ignored' },
    ]);

    const proposals = await port.proposals(p.handle);

    expect(proposals.find((x) => x.id === 'we://task/1')).not.toHaveProperty('reason');
    expect(proposals.find((x) => x.id === 'we://task/2')).not.toHaveProperty('reason');
  });

  it('is accepted with the executor accept on the whole record, which deletes it', async () => {
    const p = perspectiveWith([removal()]);

    await expect(port.accept(p.handle, 'we://task/1')).resolves.toBe(true);

    expect(p.calls).toEqual([{ method: 'accept', base: 'we://task/1', predicate: undefined }]);
  });

  it('is rejected with the executor reject on the whole record, which keeps it', async () => {
    const p = perspectiveWith([removal()]);

    await expect(port.reject(p.handle, 'we://task/1')).resolves.toBe(true);

    expect(p.calls).toEqual([{ method: 'reject', base: 'we://task/1', predicate: undefined }]);
  });
});
