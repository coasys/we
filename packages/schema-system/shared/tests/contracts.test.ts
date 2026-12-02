import { describe, expect, it } from 'vitest';

import {
  CONTRACT_MEMBERS,
  CONTRACT_NAMESPACES,
  contractMemberNamed,
  HOST_CONTRACTS,
  HOST_ONLY_EQUIVALENTS,
  hostOnlyUses,
  NEUTRAL_NAMESPACES,
} from '../src/contracts';

describe('host contracts', () => {
  it('are the twelve, each versioned', () => {
    expect(HOST_CONTRACTS.map((p) => p.id)).toEqual([
      'navigation',
      'view-state',
      'layout',
      'presence',
      'identity',
      'space-settings',
      'appearance',
      'vocabulary',
      'entities',
      'workflows',
      'history',
      'shell',
    ]);
    for (const contract of HOST_CONTRACTS) expect(contract.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('are drafts at 0.x while WE is the only host providing them', () => {
    // A contract freezes at 1.0.0 when a second host passes its vectors; raising one here is that
    // decision, made on purpose. See the contracts spec, "Versioning".
    for (const contract of HOST_CONTRACTS) expect(contract.version).toMatch(/^0\.\d+\.\d+$/);
  });

  it('are written under namespaces of their own, never a store name', () => {
    expect(HOST_CONTRACTS.map((p) => p.namespace)).toEqual([
      'navigation',
      'viewState',
      'layout',
      'presence',
      'identity',
      'spaceSettings',
      'appearance',
      'vocabulary',
      'entities',
      'workflows',
      'history',
      'shell',
    ]);
    expect(CONTRACT_NAMESPACES.size).toBe(HOST_CONTRACTS.length);
    for (const contract of HOST_CONTRACTS) {
      expect(contract.namespace).toMatch(/^[a-z][a-zA-Z]*$/);
      expect(contract.namespace).not.toMatch(/Store$/);
      expect(NEUTRAL_NAMESPACES.has(contract.namespace)).toBe(false);
      for (const member of contract.members) expect(member.path.split('.')[0], member.path).toBe(contract.namespace);
    }
  });

  /*
    A validator offering the contract name for a store member a template wrote (`contractMemberNamed`)
    finds it by the bare name, so a name two contracts share would point at whichever came first.
  */
  it('give every member a name no other contract uses, so a bare member name finds it', () => {
    const names = HOST_CONTRACTS.flatMap((p) => p.members.map((m) => m.path.split('.')[1]));
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    expect(contractMemberNamed('params')?.path).toBe('navigation.params');
    expect(contractMemberNamed('myMentions')).toBeUndefined();
  });

  it('are plain JSON, since another host reads them as data', () => {
    expect(JSON.parse(JSON.stringify(HOST_CONTRACTS))).toEqual(HOST_CONTRACTS);
  });

  it('hold each member once, in one contract', () => {
    const paths = HOST_CONTRACTS.flatMap((p) => p.members.map((m) => m.path));
    expect(new Set(paths).size).toBe(paths.length);
    expect(CONTRACT_MEMBERS.size).toBe(paths.length);
  });

  it('describe state by its shape and actions by their arguments', () => {
    for (const { member } of CONTRACT_MEMBERS.values()) {
      expect(member.path).toMatch(/^[a-z]\w*\.[a-zA-Z]\w*$/);
      expect(NEUTRAL_NAMESPACES.has(member.path.split('.')[0])).toBe(false);
      if (member.kind === 'state') {
        expect(member.shape, member.path).toBeTruthy();
        expect(member.args, member.path).toBeUndefined();
        expect(member.ambient, member.path).toBeUndefined();
      } else {
        expect(member.args, member.path).toBeDefined();
        expect(member.shape, member.path).toBeUndefined();
      }
    }
  });

  it('say how fresh a state member is in the two words each minimum has, and never of an action', () => {
    for (const { member } of CONTRACT_MEMBERS.values()) {
      if (!member.freshness) continue;
      expect(member.kind, member.path).toBe('state');
      expect(Object.keys(member.freshness).sort(), member.path).toEqual(['own', 'peers']);
      expect(['held', 'landed'], member.path).toContain(member.freshness.own);
      expect(['live', 'on-visit'], member.path).toContain(member.freshness.peers);
    }
  });

  it('name only their own events, and every state member changes through one', () => {
    for (const contract of HOST_CONTRACTS) {
      const events = new Map(contract.events.map((e) => [e.name, e]));
      const own = new Set(contract.members.map((m) => m.path));
      for (const member of contract.members)
        for (const name of member.events) expect(events.has(name), `${member.path} → ${name}`).toBe(true);
      for (const event of contract.events)
        for (const path of event.changes) expect(own.has(path), `${contract.id}.${event.name} → ${path}`).toBe(true);
      for (const member of contract.members.filter((m) => m.kind === 'state')) {
        const announcing = contract.events.filter((e) => e.changes.includes(member.path)).map((e) => e.name);
        expect(announcing.length, `${member.path} has no change event`).toBeGreaterThan(0);
        expect([...member.events].sort(), member.path).toEqual(announcing.sort());
      }
    }
  });

  it('never offer a neutral equivalent for a member a contract holds', () => {
    for (const member of Object.keys(HOST_ONLY_EQUIVALENTS)) expect(CONTRACT_MEMBERS.has(member), member).toBe(false);
  });
});

describe('measuring WE-host-only uses', () => {
  const members = new Map([['spaceStore', new Set(['firstScreenOpen', 'myMentions'])]]);
  const section = { type: 'we-text', children: [{ $: 'spaceStore.firstScreenOpen.length' }] };
  const page = { type: 'Column', children: [section, { type: 'we-text', children: [{ $: 'spaceStore.myMentions' }] }] };

  it('counts every use in one schema', () => {
    expect(hostOnlyUses(page, members)).toEqual([
      { member: 'spaceStore.firstScreenOpen', count: 1 },
      { member: 'spaceStore.myMentions', count: 1 },
    ]);
  });

  it('counts a section two schemas hold once, where it is first met, given one seen set', () => {
    const seen = new WeakSet<object>();
    expect(hostOnlyUses(page, members, { seen }).map((use) => use.member)).toEqual([
      'spaceStore.firstScreenOpen',
      'spaceStore.myMentions',
    ]);
    // The section on its own, after the page that embeds it: nothing new.
    expect(hostOnlyUses(section, members, { seen })).toEqual([]);
  });
});
