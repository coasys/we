/**
 * The host contracts, held to the template surface.
 *
 * The contracts are written down twice on purpose: as language-neutral data in `@we/schema-shared`,
 * which another host reads, and as the classification in `templateSurface.ts`, which builds WE's bag.
 * A contract member whose group, kind or `ambient` disagreed with the bag would promise a second host
 * one grant while WE enforced another, so every member must match — classified where
 * `CONTRACT_HOMES` says WE keeps it.
 */
import { CONTRACT_MEMBERS, HOST_CONTRACTS } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import {
  buildTemplateBag,
  CAPABILITY_GROUPS,
  CHROME_TIER,
  CONTRACT_HOMES,
  contractHome,
  STATUS_OF,
  TEMPLATE_SURFACE,
  WE_APP_HOMES,
} from '../src/shared/registries/templateSurface';

const classified = (path: string) => {
  const [namespace, member] = path.split('.');
  const home = contractHome(namespace, member);
  return home ? TEMPLATE_SURFACE[home]?.[member] : undefined;
};

describe('host contracts against the template surface', () => {
  it('home every contract member in exactly one store, and nothing that is not one', () => {
    expect(Object.keys(CONTRACT_HOMES)).toEqual(HOST_CONTRACTS.map((p) => p.namespace));
    const homed = Object.entries(CONTRACT_HOMES).flatMap(([namespace, stores]) =>
      Object.values(stores).flatMap((members) => members.map((member) => `${namespace}.${member}`)),
    );
    expect(new Set(homed).size).toBe(homed.length);
    expect([...homed].sort()).toEqual([...CONTRACT_MEMBERS.keys()].sort());
  });

  it('classify every contract member as the surface does', () => {
    for (const contract of HOST_CONTRACTS) {
      for (const member of contract.members) {
        const spec = classified(member.path);
        expect(spec, `${member.path} is not classified`).toBeDefined();
        expect(spec, `${member.path} is host wiring`).not.toBe('wiring');
        if (!spec || spec === 'wiring') continue;
        expect(member.group in CAPABILITY_GROUPS, `${member.path}: unknown group ${member.group}`).toBe(true);
        expect({ group: member.group, kind: member.kind, ambient: member.ambient ?? false }, member.path).toEqual({
          group: spec.group,
          kind: spec.kind,
          ambient: spec.ambient ?? false,
        });
      }
    }
  });

  it('give an action no more arguments than a template may pass', () => {
    for (const { member } of CONTRACT_MEMBERS.values()) {
      const spec = classified(member.path);
      if (member.kind !== 'action' || !spec || spec === 'wiring' || spec.arity === undefined) continue;
      expect(member.args?.length, member.path).toBeLessThanOrEqual(spec.arity);
    }
  });

  it('home every member a template reaches in exactly one contract, neutral or WE app', () => {
    const homes = new Map<string, string[]>();
    for (const [namespace, stores] of [...Object.entries(CONTRACT_HOMES), ...Object.entries(WE_APP_HOMES)])
      for (const [store, members] of Object.entries(stores))
        for (const member of members)
          homes.set(`${store}.${member}`, [...(homes.get(`${store}.${member}`) ?? []), namespace]);
    for (const [path, namespaces] of homes) {
      const [store, member] = path.split('.');
      expect(namespaces, `${path} is homed more than once`).toHaveLength(1);
      expect(TEMPLATE_SURFACE[store]?.[member], `${path} is not classified`).toBeDefined();
      expect(TEMPLATE_SURFACE[store]?.[member], `${path} is host wiring`).not.toBe('wiring');
    }
    // The record pseudo-store is the data door, reached as record.* by every host.
    for (const [store, members] of Object.entries(TEMPLATE_SURFACE)) {
      if (store === 'record') continue;
      for (const [member, spec] of Object.entries(members))
        if (spec !== 'wiring') expect(homes.has(`${store}.${member}`), `${store}.${member} has no contract`).toBe(true);
    }
  });
});

describe('a read status for every state member', () => {
  const homed = (path: string): string | undefined => {
    const at = path.lastIndexOf('.');
    const [namespace, member] = [path.slice(0, at), path.slice(at + 1)];
    const stores = CONTRACT_HOMES[namespace] ?? WE_APP_HOMES[namespace];
    return stores && Object.keys(stores).find((store) => stores[store].includes(member));
  };

  it('learns a member has answered from a store flag no template names', () => {
    for (const [path, [store, flag]] of STATUS_OF) {
      const home = homed(path);
      expect(home, `${path} is not homed`).toBeDefined();
      const member = path.slice(path.lastIndexOf('.') + 1);
      expect(TEMPLATE_SURFACE[home!][member], path).toMatchObject({ kind: 'state' });
      expect(TEMPLATE_SURFACE[store]?.[flag], `${store}.${flag}`).toBe('wiring');
    }
  });

  it('answers later exactly for the neutral members their contract says load', () => {
    const loads = [...CONTRACT_MEMBERS.values()].filter(({ member }) => member.loads).map(({ member }) => member.path);
    const neutral = [...STATUS_OF.keys()].filter((path) => !path.startsWith('weApp.'));
    expect(neutral.sort()).toEqual(loads.sort());
  });

  it('reads loading until the flag turns, ready after, and ready at once for a member WE holds', () => {
    let answered = false;
    const bag = buildTemplateBag(
      {
        recordStore: { declared: () => [], entitiesLoaded: () => answered },
        routeStore: { currentPath: () => '/' },
      },
      { grants: CHROME_TIER },
    ) as Record<string, Record<string, unknown>>;
    expect(bag.recordTypes.declaredStatus).toEqual({ state: 'loading' });
    answered = true;
    expect(bag.recordTypes.declaredStatus).toEqual({ state: 'ready' });
    expect(bag.navigation.currentPathStatus).toEqual({ state: 'ready' });
    // The flag itself is not in the bag, under any name.
    expect(bag.recordTypes).not.toHaveProperty('entitiesLoaded');
  });

  it('reads the status a store keeps, so a failed read says so', () => {
    const failed = { state: 'error', why: 'node unreachable' };
    const bag = buildTemplateBag(
      { workflowStore: { list: () => [], details: () => ({}), listRead: () => failed, listLoaded: () => true } },
      { grants: CHROME_TIER },
    ) as Record<string, Record<string, unknown>>;
    expect(bag.workflows.listStatus).toEqual(failed);
    expect(bag.workflows.detailsStatus).toEqual(failed);
  });
});

describe('reading the hosting index', () => {
  it('holds the host list and the listing at loading until their reads answer', () => {
    const loading = { state: 'loading' };
    const bag = buildTemplateBag(
      { hostingStore: { hosts: () => [], listing: () => null, hostsRead: () => loading, listingRead: () => loading } },
      { grants: ['hosting'] },
    ) as Record<string, Record<string, Record<string, unknown>>>;
    expect(bag.weApp.hosting.hostsStatus).toEqual(loading);
    expect(bag.weApp.hosting.listingStatus).toEqual(loading);
    expect(bag.weApp.hosting).not.toHaveProperty('hostsRead');
    expect(bag.weApp.hosting).not.toHaveProperty('listingRead');
  });
});

describe('choosing a host from the hosting index', () => {
  const groupOf = (member: string) => {
    const spec = TEMPLATE_SURFACE.hostingStore[member];
    return typeof spec === 'object' ? spec.group : undefined;
  };
  const stores = () => ({
    hostingStore: { loadHosts: () => 'read', choose: () => 'enrolling', chooseAddress: () => 'enrolling' },
  });
  const hostingOf = (grants: Parameters<typeof buildTemplateBag>[1]['grants']) =>
    (buildTemplateBag(stores(), { grants }) as Record<string, Record<string, Record<string, unknown>>>).weApp.hosting;

  it('starts an enrolment only for a bag that also holds the devices grant', () => {
    // The same custody flow `devices.addCloudDevice` opens, so the same grant.
    expect(groupOf('choose')).toBe('devices');
    expect(groupOf('chooseAddress')).toBe('devices');
    expect(groupOf('loadHosts')).toBe('hosting');
    const hostingOnly = hostingOf(['hosting']);
    expect(hostingOnly.loadHosts).toBeTypeOf('function');
    expect(hostingOnly.choose).toBeUndefined();
    expect(hostingOnly.chooseAddress).toBeUndefined();
    const both = hostingOf(['hosting', 'devices']);
    expect(both.choose).toBeTypeOf('function');
    expect(both.chooseAddress).toBeTypeOf('function');
  });
});
