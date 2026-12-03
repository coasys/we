/**
 * A row's record type, named as WE names the class.
 *
 * The executor answers a union read, and a polymorphic member, with the class each row was read as,
 * by its target class IRI. The contract's `__subjectClass` is the entity name a template compares with
 * `'TaskBlock'`. These pin the translation, in both spellings, and that WE's class and another app's
 * class of the same name stay apart. `sparqlRead.test.ts` pins that a read names its rows.
 */
import type { Ad4mModel } from '@coasys/ad4m';
import { getEntityTargetClass, registerDynamicEntities, registerEntity, unregisterEntity } from '@we/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EventBlock, TaskBlock, Topic } from '../src/entities';
import { entityNameOfClass, nameRecordTypes } from '../src/recordTypes';

const MODELS = { TaskBlock, EventBlock, Topic };
const iri = (model: unknown) => getEntityTargetClass(model as never) as string;
const TASK = iri(TaskBlock);
const EVENT = iri(EventBlock);
const TOPIC = iri(Topic);

/** Flux's topic, as a foreign class: registered for one dataset, under its IRI. */
const fluxTopic = { generateSHACL: () => ({ shape: { targetClass: 'flux://Topic' } }) };
const dataset = { uuid: 'p-record-types' };

beforeAll(() => {
  for (const [name, model] of Object.entries(MODELS)) registerEntity(name, model as never);
  registerDynamicEntities(dataset.uuid, { 'flux://Topic': fluxTopic as never });
});
afterAll(() => {
  for (const name of Object.keys(MODELS)) unregisterEntity(name);
  registerDynamicEntities(dataset.uuid, {});
});

describe("WE's classes, by IRI", () => {
  it('each has a target class of its own, and is found by it', () => {
    expect(new Set([TASK, EVENT, TOPIC]).size).toBe(3);
    for (const [name, model] of Object.entries(MODELS)) {
      expect(entityNameOfClass(iri(model))).toBe(name);
      expect((model as unknown as typeof Ad4mModel).queriedAs()).toBe(iri(model));
    }
  });
});

describe('entityNameOfClass', () => {
  it('names a target class, and leaves a name as it is', () => {
    expect(entityNameOfClass(TASK)).toBe('TaskBlock');
    expect(entityNameOfClass('TaskBlock')).toBe('TaskBlock');
  });

  it("names WE's Topic and Flux's Topic apart", () => {
    expect(entityNameOfClass(TOPIC, dataset)).toBe('Topic');
    expect(entityNameOfClass('flux://Topic', dataset)).toBe('flux://Topic');
  });

  it('leaves a class nothing in WE registered as the executor sent it', () => {
    expect(entityNameOfClass('nowhere://Thing', dataset)).toBe('nowhere://Thing');
  });
});

describe('nameRecordTypes', () => {
  it('names every row, its class list, and the members it carries', () => {
    const rows = [
      {
        id: 'a',
        __subjectClass: TASK,
        __subjectClasses: [TASK, TOPIC],
        children: [{ id: 'b', __subjectClass: EVENT }],
        parent: { id: 'c', __subjectClass: 'flux://Topic' },
      },
      { id: 'd', __subjectClass: 'TaskBlock' },
    ];

    nameRecordTypes(rows, dataset);

    expect(rows[0].__subjectClass).toBe('TaskBlock');
    expect(rows[0].__subjectClasses).toEqual(['TaskBlock', 'Topic']);
    expect(rows[0].children?.[0]?.__subjectClass).toBe('EventBlock');
    expect(rows[0].parent?.__subjectClass).toBe('flux://Topic');
    expect(rows[1].__subjectClass).toBe('TaskBlock');
  });

  it('names the members of a row that says no class of its own, and not an instance’s own state', () => {
    // A concrete read (a collection) has no `__subjectClass`; its polymorphic `children` each do.
    const perspective = { uuid: 'p-own-state', __subjectClass: TASK };
    const [row] = nameRecordTypes([
      {
        id: 'col',
        _perspective: perspective,
        children: [{ id: 't', __subjectClass: TASK }],
        cover: { __subjectClass: EVENT },
      },
    ]) as { __subjectClass?: string; children: { __subjectClass: string }[]; cover: { __subjectClass: string } }[];

    expect(row.__subjectClass).toBeUndefined();
    expect(row.children[0].__subjectClass).toBe('TaskBlock');
    expect(row.cover.__subjectClass).toBe('EventBlock');
    expect(perspective.__subjectClass).toBe(TASK);
  });

  it('passes a row with no record type, and a value that is not rows, untouched', () => {
    const rows = [{ id: 'x', title: 'plain' }];
    expect(nameRecordTypes(rows)).toEqual([{ id: 'x', title: 'plain' }]);
    expect(nameRecordTypes(null)).toBeNull();
  });
});
