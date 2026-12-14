/**
 * What contracts.json must cover: every action of every contract is some case's action, every state
 * member is read by some case, and every contract has cases of its own. A case's action may also be a
 * declared operation — this person's own write, whose reach the case reads. A member added to a contract
 * without a vector fails here, so a second host is never handed a contract part of which nobody has
 * said the behaviour of.
 */
import { CONTRACT_MEMBERS, HOST_CONTRACTS, statusName } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { readContractVectors } from '../src/contracts';

const file = readContractVectors();
const members = HOST_CONTRACTS.flatMap((contract) => contract.members);
const actions = members.filter((m) => m.kind === 'action').map((m) => m.path);
const states = members.filter((m) => m.kind === 'state').map((m) => m.path);
// A state member's read status is observed by its name with `Status` after it.
const observable = [...states, ...states.map(statusName)];

describe('contracts.json covers the contracts', () => {
  it('calls every action of every contract in some case', () => {
    const called = new Set(file.cases.map((c) => c.action).filter(Boolean));
    expect(actions.filter((path) => !called.has(path))).toEqual([]);
  });

  it('reads every state member of every contract in some case', () => {
    const read = new Set(file.cases.flatMap((c) => c.observe));
    expect(states.filter((path) => !read.has(path))).toEqual([]);
  });

  it('has cases for every contract, each naming one that exists', () => {
    const ids = HOST_CONTRACTS.map((p) => p.id);
    expect(new Set(file.cases.map((c) => c.contract))).toEqual(new Set(ids));
  });

  it('names nothing but contract members and declared operations, and only actions as actions', () => {
    const all = new Set(members.map((m) => m.path));
    const operation = (path: string) => /^ops\.[^.]+\.[^.]+$/.test(path);
    for (const c of file.cases) {
      for (const path of [...(c.action ? [c.action] : []), ...(c.setup ?? []).map((s) => s.action)])
        expect(all.has(path) || operation(path), `${c.id}: ${path}`).toBe(true);
      // Somebody else acts by an operation alone: a contract action is this person's.
      if (c.peer) expect(operation(c.peer.action), `${c.id}: ${c.peer.action}`).toBe(true);
      for (const path of c.observe) expect(observable, `${c.id}: ${path}`).toContain(path);
    }
  });

  it('holds the backend only around an action, and reads during it only what is held', () => {
    for (const c of file.cases) {
      const during = (c as { during?: Record<string, unknown> }).during;
      if (c.backend !== 'held') {
        expect(during, c.id).toBeUndefined();
        continue;
      }
      expect(c.action, c.id).toBeTruthy();
      const held = c.observe.filter((path) => CONTRACT_MEMBERS.get(path)?.member.freshness?.own === 'held');
      expect(held.length, `${c.id} reads nothing held`).toBeGreaterThan(0);
      expect(Object.keys(during ?? {}).sort(), c.id).toEqual([...held].sort());
    }
  });

  /*
    An action's own contract's events are what it says it may cause. One recorded beyond them is a
    member list a second host would read as wrong — or a host waking readers it should not. Events of
    other contracts are the action's description's to name (going to a space changes who is here), so
    only the action's own contract is held to its list.
  */
  it('records no event of an action’s own contract that the action does not name', () => {
    for (const c of file.cases) {
      const events = (c as { events?: Record<string, string[]> }).events;
      if (!c.action || !events || !CONTRACT_MEMBERS.has(c.action)) continue;
      const { contract, member } = CONTRACT_MEMBERS.get(c.action)!;
      const stray = (events[contract.id] ?? []).filter((event) => !member.events.includes(event));
      expect(stray, `${c.id}: ${c.action}`).toEqual([]);
    }
  });

  it('gives every case an id of its own', () => {
    const ids = file.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
