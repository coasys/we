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
  CAPABILITY_GROUPS,
  CONTRACT_HOMES,
  contractHome,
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
