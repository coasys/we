import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { agentRelationPicker } from './agentRelation.ts';

/** The picker's expressions run as the host runs them: they are strings, and a wrong filter parses as well as a right one. */
const run = (source: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, {} as never),
  } as never);

const ME = 'did:me';
const ANN = 'did:ann';
const HEX = 'did:hex';
const GONE = 'did:gone';
const profiles = [
  { did: ME, name: 'Me Myself' },
  { did: ANN, name: 'Ann' },
  { did: HEX, name: 'Hex', kind: 'bot' },
  { did: GONE, name: 'Gone Girl' },
];
const identity = { memberDids: [ME, ANN, HEX], ownDids: [ME], profiles };

const picker = agentRelationPicker({ entity: 'WorkItem', record: 'item', relation: 'owners' });
const props = picker.props as Record<string, unknown> & { onSelect: { $invoke: string; args: unknown[] } };
const items = (owners: string[]) =>
  run((props.items as { $: string }).$, { identity, item: { id: 'w1', owners } }) as {
    id: string;
    label: string;
    checked: boolean;
  }[];

describe('agentRelationPicker', () => {
  it('lists each human member once, ticks the holders, marks the viewer and never offers a bot', () => {
    expect(items([ANN]).map(({ id, label, checked }) => ({ id, label, checked }))).toEqual([
      { id: ANN, label: 'Ann', checked: true },
      { id: ME, label: 'Me Myself (you)', checked: false },
    ]);
  });

  it('keeps a holder who left, ticked, so the pick can take them off; and still never a bot', () => {
    const rows = items([GONE, HEX]);
    expect(rows.find((row) => row.id === GONE)).toMatchObject({ label: 'Gone Girl', checked: true });
    expect(rows.some((row) => row.id === HEX)).toBe(false);
  });

  it('keeps a held member whose profile has not arrived, as "Someone", so the pick can take them off', () => {
    const NEW = 'did:new';
    const early = { ...identity, memberDids: [ME, ANN, NEW] };
    const rows = run((props.items as { $: string }).$, { identity: early, item: { id: 'w1', owners: [NEW] } }) as {
      id: string;
      label: string;
      checked: boolean;
    }[];
    expect(rows.filter((row) => row.id === NEW)).toEqual([
      expect.objectContaining({ label: 'Someone', checked: true }),
    ]);
    expect(rows.filter((row) => row.id === ANN)).toHaveLength(1);
  });

  it('writes the whole list through record.update: a ticked entry comes off, an unticked one goes on', () => {
    expect(props.onSelect.$invoke).toBe('record.update');
    const [entity, id, fields] = props.onSelect.args as [string, { $: string }, { owners: { $: string } }];
    expect(entity).toBe('WorkItem');
    expect(run(id.$, { item: { id: 'w1' } })).toBe('w1');
    const written = (owners: string[], arg: { id: string; checked: boolean }) =>
      run(fields.owners.$, { item: { owners }, arg });
    expect(written([ANN, HEX], { id: ANN, checked: true })).toEqual([HEX]);
    expect(written([HEX], { id: ANN, checked: false })).toEqual([HEX, ANN]);
    expect(written([ANN], { id: ANN, checked: false })).toEqual([ANN]);
  });
});
