import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CONTRACT_MEMBERS,
  CONTRACT_NAMESPACES,
  contractMemberNamed,
  HOST_CONTRACTS,
  NEUTRAL_NAMESPACES,
  READ_STATUS_SUFFIX,
  statusName,
  weAppUses,
} from '../src/contracts';

describe('host contracts', () => {
  it('are the thirteen, each versioned', () => {
    expect(HOST_CONTRACTS.map((p) => p.id)).toEqual([
      'navigation',
      'view-state',
      'session',
      'layout',
      'presence',
      'identity',
      'space-settings',
      'appearance',
      'vocabulary',
      'record-types',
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
      'session',
      'layout',
      'presence',
      'identity',
      'spaceSettings',
      'appearance',
      'vocabulary',
      'recordTypes',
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
});

describe('one read status', () => {
  const members = [...CONTRACT_MEMBERS.values()].map(({ member }) => member);
  const names = new Set(members.map((member) => member.path));

  it('has no member whose only job is to say another has answered', () => {
    for (const member of members) {
      expect(member.path.endsWith('Loaded'), member.path).toBe(false);
      // A name ending in `Status` is the read status of the member before it, never a member.
      expect(member.path.endsWith(READ_STATUS_SUFFIX), member.path).toBe(false);
    }
  });

  it('gives every state member a status name no member holds', () => {
    for (const member of members.filter((m) => m.kind === 'state'))
      expect(names.has(statusName(member.path)), statusName(member.path)).toBe(false);
  });

  it('says only of state that it loads', () => {
    for (const member of members.filter((m) => m.loads)) expect(member.kind, member.path).toBe('state');
  });
});

describe("measuring uses of WE's own app contracts", () => {
  const section = { type: 'we-text', children: [{ $: 'weApp.spaces.firstScreenOpen.length' }] };
  const page = {
    type: 'Column',
    children: [
      section,
      { type: 'we-button', props: { onClick: { $invoke: 'weApp.chrome.setCreateSpaceOpen' } } },
      { type: 'we-text', children: [{ $: 'navigation.currentPath' }, { $: 'weApp.nowhere.thing' }] },
    ],
  };

  it('counts every use in one schema, and nothing outside an app contract', () => {
    expect(weAppUses(page)).toEqual([
      { member: 'weApp.chrome.setCreateSpaceOpen', count: 1 },
      { member: 'weApp.spaces.firstScreenOpen', count: 1 },
    ]);
  });

  it('counts a section two schemas hold once, where it is first met, given one seen set', () => {
    const seen = new WeakSet<object>();
    expect(weAppUses(page, { seen })).toHaveLength(2);
    // The section on its own, after the page that embeds it: nothing new.
    expect(weAppUses(section, { seen })).toEqual([]);
  });
});

describe('a contract over data another spec defines', () => {
  const specRoot = resolve(import.meta.dirname, '../../../../docs/spec');
  /** The anchors a Markdown file's headings give, as GitHub spells them. */
  const anchors = (file: string) =>
    new Set(
      [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
        heading
          .toLowerCase()
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .replace(/ /g, '-'),
      ),
    );
  const resolves = (link: string) => {
    const [path, anchor] = link.split('#');
    const file = resolve(specRoot, path);
    return existsSync(file) && (!anchor || anchors(file).has(anchor));
  };

  it('names its spec, and every member names the section that defines it', () => {
    const defined = HOST_CONTRACTS.filter((contract) => contract.definedBy);
    expect(defined.map((contract) => contract.id).sort()).toEqual([
      'record-types',
      'session',
      'vocabulary',
      'workflows',
    ]);
    for (const contract of defined)
      for (const member of contract.members) expect(member.definedBy, member.path).toBeTruthy();
  });

  it('links only to sections that exist', () => {
    for (const contract of HOST_CONTRACTS) {
      if (contract.definedBy) expect(resolves(contract.definedBy), contract.definedBy).toBe(true);
      for (const member of contract.members)
        if (member.definedBy) expect(resolves(member.definedBy), `${member.path} → ${member.definedBy}`).toBe(true);
    }
  });
});
