/**
 * The model registry — the lookup every dynamic model resolution goes through.
 *
 * Its own doc comments describe two failure modes worth pinning: the
 * globalThis keying that makes split-bundle registries impossible, and the
 * `uuid`-not-`id` rule for dataset handles (a handle may carry an unrelated
 * subscription `id` that must not win).
 */
import { isPolicyRefusal, type PolicyRefusal } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  checkEntityWrite,
  type EntityClass,
  entityClassIri,
  getEntity,
  getEntityForDataset,
  getEntityNameByTargetClass,
  getRegisteredEntityNames,
  isAppendOnlyEntity,
  isProtectedEntity,
  registerDynamicEntities,
  registerEntity,
  registerEntityWriteCheck,
  unregisterEntity,
} from '../src/entityRegistry';

class FakeNative {}
class FakeSynth {}
const Native = FakeNative as unknown as EntityClass;
const Synth = FakeSynth as unknown as EntityClass;

describe('global registry', () => {
  it('register → get → unregister round-trips, and getEntity throws on a miss', () => {
    registerEntity('Thing', Native);
    expect(getEntity('Thing')).toBe(Native);
    expect(getRegisteredEntityNames()).toContain('Thing');
    unregisterEntity('Thing');
    expect(() => getEntity('Thing')).toThrow(/not found in registry/);
  });

  it('is keyed on globalThis, so a second copy of the module sees the same state', () => {
    registerEntity('SharedThing', Native);
    const other = (globalThis as never as Record<symbol, Record<string, unknown>>)[Symbol.for('we.models.registry')];
    expect(other.SharedThing).toBe(Native);
    unregisterEntity('SharedThing');
  });
});

describe('getEntityForDataset', () => {
  it('prefers the globally registered native class over a synthesised one', () => {
    registerEntity('Post', Native);
    registerDynamicEntities('uuid-1', { Post: Synth });
    // Native classes carry decorator metadata a SHACL-synthesised class never has.
    expect(getEntityForDataset('Post', { uuid: 'uuid-1' })).toBe(Native);
    unregisterEntity('Post');
  });

  it('falls back to the per-dataset registry for external models', () => {
    registerDynamicEntities('uuid-2', { Channel: Synth });
    expect(getEntityForDataset('Channel', { uuid: 'uuid-2' })).toBe(Synth);
    expect(getEntityForDataset('Channel', { uuid: 'other-uuid' })).toBeUndefined();
  });

  it('reads uuid, never id — a proxy also carries an unrelated subscription id', () => {
    registerDynamicEntities('uuid-3', { Message: Synth });
    expect(getEntityForDataset('Message', { id: 'uuid-3' })).toBeUndefined();
    expect(getEntityForDataset('Message', { uuid: 'uuid-3', id: 'subscription-9' })).toBe(Synth);
  });

  it('returns undefined rather than throwing, so callers can fall back', () => {
    expect(getEntityForDataset('Nothing', undefined)).toBeUndefined();
  });
});

/** A class whose shape has `targetClass`, as a model's generated shape does. */
const classOf = (targetClass: string) =>
  ({ generateSHACL: () => ({ shape: { targetClass } }) }) as unknown as EntityClass;

describe('getEntityNameByTargetClass', () => {
  it('finds a native class by its target class', () => {
    registerEntity('Topic', classOf('we://Topic'));
    expect(getEntityNameByTargetClass('we://Topic')).toBe('Topic');
    unregisterEntity('Topic');
  });

  it("tells WE's class and another app's class of the same name apart", () => {
    // The foreign class is registered under its IRI because WE has a `Topic` of its own.
    registerEntity('Topic', classOf('we://Topic'));
    registerDynamicEntities('uuid-topic', { 'flux://Topic': classOf('flux://Topic') });
    const dataset = { uuid: 'uuid-topic' };

    expect(getEntityNameByTargetClass('we://Topic', dataset)).toBe('Topic');
    expect(getEntityNameByTargetClass('flux://Topic', dataset)).toBe('flux://Topic');
    // Another dataset has no Flux class.
    expect(getEntityNameByTargetClass('flux://Topic', { uuid: 'other' })).toBeUndefined();
    unregisterEntity('Topic');
  });

  it('answers the name a foreign class was registered under, before its `Shape` alias', () => {
    const task = classOf('app://Task');
    registerDynamicEntities('uuid-task', { Task: task, TaskShape: task });
    expect(getEntityNameByTargetClass('app://Task', { uuid: 'uuid-task' })).toBe('Task');
  });

  it("does not give WE's name to a foreign class registered under it before WE's class was", () => {
    // Flux's `Poll` was keyed by its name (and its IRI) while WE had no `Poll`; then the polls
    // module registered WE's own.
    const fluxPoll = classOf('flux://Poll');
    registerDynamicEntities('uuid-poll', { Poll: fluxPoll, 'flux://Poll': fluxPoll });
    registerEntity('Poll', classOf('we://Poll'));
    const dataset = { uuid: 'uuid-poll' };

    expect(getEntityNameByTargetClass('we://Poll', dataset)).toBe('Poll');
    expect(getEntityNameByTargetClass('flux://Poll', dataset)).toBe('flux://Poll');
    unregisterEntity('Poll');
  });

  it('is undefined for a target class nothing registered, and for a class with no shape', () => {
    registerEntity('Broken', Native);
    expect(getEntityNameByTargetClass('nowhere://X')).toBeUndefined();
    unregisterEntity('Broken');
  });
});

describe('governance records, by class', () => {
  it("are WE's own types of those names, registered yet or not", () => {
    for (const name of ['Policy', 'Role', 'RoleGrant', 'RoleRevocation', 'Wiring']) {
      expect(entityClassIri(name)).toBe(`we://${name}`);
      expect(isProtectedEntity(name)).toBe(true);
    }
    registerEntity('Role', classOf('we://Role'));
    expect(isProtectedEntity('Role', { uuid: 'uuid-any' })).toBe(true);
    unregisterEntity('Role');
    expect(isProtectedEntity('TaskBlock')).toBe(false);
  });

  it("are not another app's type that shares a name with one, reached under its own class", () => {
    registerDynamicEntities('uuid-guild', { Role: classOf('https://example.org/guild#Role') });
    const dataset = { uuid: 'uuid-guild' };
    expect(entityClassIri('Role', dataset)).toBe('https://example.org/guild#Role');
    expect(isProtectedEntity('Role', dataset)).toBe(false);
    // Once WE's own is registered, the name is WE's again, as every lookup reads it.
    registerEntity('Role', classOf('we://Role'));
    expect(isProtectedEntity('Role', dataset)).toBe(true);
    unregisterEntity('Role');
  });
});

describe('append-only types', () => {
  class Ledger {
    static appendOnly = true;
  }
  const dataset = { uuid: 'uuid-ledger' };

  it('refuses an edit, a delete and a relation change on one, whatever the host registered', async () => {
    registerEntity('Ledger', Ledger as unknown as EntityClass);
    const asked: string[] = [];
    const release = registerEntityWriteCheck((write) => {
      asked.push(write.kind);
    });
    try {
      for (const [kind, relation] of [['edit'], ['delete'], ['add', 'entries'], ['remove', 'entries']] as const) {
        const refused = await checkEntityWrite({ dataset, entity: 'Ledger', kind, id: 'urn:x', relation }).then(
          () => null,
          (error: unknown) => error,
        );
        expect(isPolicyRefusal(refused)).toBe(true);
        expect((refused as PolicyRefusal).refusal.reason).toBe('append-only');
      }
      // Nothing above was handed to the host's check; a create is.
      expect(asked).toEqual([]);
      await checkEntityWrite({ dataset, entity: 'Ledger', kind: 'create', data: {} });
      expect(asked).toEqual(['create']);
    } finally {
      release();
      unregisterEntity('Ledger');
    }
  });

  it('is read from the class a dataset compiled, and absent everywhere else', () => {
    registerDynamicEntities('uuid-ledger', { Ledger: Ledger as unknown as EntityClass });
    expect(isAppendOnlyEntity('Ledger', dataset)).toBe(true);
    expect(isAppendOnlyEntity('Ledger', { uuid: 'uuid-other' })).toBe(false);
    registerEntity('Plain', Native);
    expect(isAppendOnlyEntity('Plain')).toBe(false);
    unregisterEntity('Plain');
    registerDynamicEntities('uuid-ledger', {});
  });
});
