import type { OneOfEntry, OperationDefinition, OperationStep } from '@we/backend-shared';

/** Any record type the dataset can write. */
const ANY: OneOfEntry[] = [{ category: 'any' }];

/** The `relations` param `createRecord` and `connectRecords` share. */
export const RELATIONS_PARAM = {
  type: 'list',
  description:
    'The new record’s relations, each { name, many, entries }: entries in order, each an existing { id } or a record made here { key, entity, fields }.',
} as const;

/** A step's entity: a named one as itself, one an expression gives from any record type. */
function entityStep(entity: string | { $: string }, body: Record<string, unknown>) {
  return typeof entity === 'string' ? { entity, ...body } : { entity, oneOf: ANY, ...body };
}

/**
 * The steps that write `relations` onto the record just made: each entry in its order, an existing
 * record by its id and one filled in inline made here first, under the entry's key, so its id derives
 * from where it was made. A to-many takes each entry as a link, in order; a to-one is an edit of the
 * one field, so writing it needs `edit` on the record rather than `add` and `remove`.
 *
 * After the record rather than before, so an inline record is made by the operation that names it
 * and nothing outside has to know its id first.
 */
export function relationSteps(entity: string | { $: string }, id: { $: string }): OperationStep {
  return {
    forEach: {
      in: { $: 'relations ?? []' },
      as: 'rel',
      key: { $: 'rel.name' },
      steps: [
        {
          forEach: {
            in: { $: 'rel.entries' },
            as: 'entry',
            key: { $: 'entry.id ?? entry.key' },
            steps: [
              {
                create: { as: 'inl', entity: { $: 'entry.entity' }, oneOf: ANY, fields: { $: 'entry.fields ?? {}' } },
                when: { $: '!entry.id' },
              },
              {
                link: entityStep(entity, { id, relation: { $: 'rel.name' }, target: { $: 'entry.id ?? inl.id' } }),
                when: { $: 'rel.many' },
              },
              {
                update: entityStep(entity, { id, fields: { $: 'put({}, rel.name, entry.id ?? inl.id)' } }),
                when: { $: '!rel.many' },
              },
            ],
          },
        },
      ],
    },
  } as OperationStep;
}

export const RECORD_OPERATIONS: Record<string, OperationDefinition> = {
  createRecord: {
    description:
      'Make one record of any type, with its relations and any records made inline for them, inside a collection where one is named, placed on a canvas where a point on one is given — and answer with its id.',
    params: {
      entity: { type: 'string', required: true, description: 'Its entity.' },
      fields: {
        type: 'object',
        required: true,
        description: 'Its fields, relations among them as ids: a to-many as a list of ids, a to-one as the one id.',
      },
      relations: RELATIONS_PARAM,
      home: { type: 'string', description: 'The collection it is made inside.' },
      canvas: { type: 'string', description: 'The canvas it is placed on, with at.' },
      at: { type: 'object', description: 'Where on the canvas, { x, y }. Without one it is unplaced, in the tray.' },
    },
    steps: [
      {
        create: {
          as: 'made',
          entity: { $: 'entity' },
          oneOf: ANY,
          fields: { $: 'fields' },
          parent: { id: { $: 'home' }, relation: 'children', entity: 'CollectionBlock' },
        },
      },
      relationSteps({ $: 'entity' }, { $: 'made.id' }),
      /*
        Placed in the same write it is made in, so no canvas sees a record that exists and is nowhere,
        and only where somebody chose a point: a record with no placement is unplaced, parked in the
        tray where a person can see it, which a coordinate nobody chose would dress up as an answer.
      */
      {
        create: {
          entity: 'Placement',
          fields: { nodeType: { $: 'entity' }, x: { $: 'at.x' }, y: { $: 'at.y' }, node: { $: 'made.id' } },
          parent: { id: { $: 'canvas' }, relation: 'children', entity: 'CollectionBlock' },
        },
        when: { $: 'canvas && at' },
      },
    ],
    returns: { $: 'made.id' },
  },

  editRecord: {
    description:
      'Change the named fields of one record of any type, leaving the rest — a relation among them as a list of ids, a to-one as one, and a field cleared by giving it no value.',
    params: {
      entity: { type: 'string', required: true, description: 'Its entity.' },
      id: { type: 'string', required: true, description: 'The record.' },
      fields: { type: 'object', required: true, description: 'The fields to write.' },
    },
    steps: [{ update: { entity: { $: 'entity' }, oneOf: ANY, id: { $: 'id' }, fields: { $: 'fields' } } }],
  },

  reviseRecord: {
    description:
      'Change one record of any type as `editRecord` does, and make the records filled in with it: a picture swapped for a new one, a lesson added to a course.',
    params: {
      entity: { type: 'string', required: true, description: 'Its entity.' },
      id: { type: 'string', required: true, description: 'The record.' },
      fields: { type: 'object', required: true, description: 'The fields to write, as `editRecord` takes them.' },
      relations: RELATIONS_PARAM,
    },
    steps: [
      { update: { entity: { $: 'entity' }, oneOf: ANY, id: { $: 'id' }, fields: { $: 'fields' } } },
      relationSteps({ $: 'entity' }, { $: 'id' }),
    ],
  },

  editRecords: {
    description:
      'Change the named fields of several records of any type as one act — marking a list read, archiving a selection — each { entity, id, fields }, leaving the rest of each record.',
    params: { records: { type: 'list', required: true, description: 'Each { entity, id, fields }.' } },
    steps: [
      {
        forEach: {
          in: { $: 'records' },
          as: 'record',
          steps: [
            {
              update: {
                entity: { $: 'record.entity' },
                oneOf: ANY,
                id: { $: 'record.id' },
                fields: { $: 'record.fields' },
              },
            },
          ],
        },
      },
    ],
  },

  deleteRecords: {
    description: 'Delete several records of any type, for everyone, as one act. Not undoable.',
    params: { records: { type: 'list', required: true, description: 'Each { entity, id }.' } },
    steps: [
      {
        forEach: {
          in: { $: 'records' },
          as: 'record',
          steps: [{ delete: { entity: { $: 'record.entity' }, oneOf: ANY, id: { $: 'record.id' } } }],
        },
      },
    ],
  },

  moveUnder: {
    description:
      'Move a record from one holder to another through a to-many relation the holders declare — off the old list and onto the new in one write, so nobody reads it on neither or on both.',
    params: {
      holder: { type: 'string', required: true, description: 'The holders’ entity.' },
      relation: { type: 'string', required: true, description: 'The relation holding it.' },
      record: { type: 'string', required: true, description: 'The record moved.' },
      from: { type: 'string', description: 'The holder it leaves.' },
      to: { type: 'string', description: 'The holder it joins; absent to take it off and put it nowhere.' },
    },
    steps: [
      // Onto the new holder and off the old as one move, so the record never leaves the graph; with
      // no `from` it only joins.
      {
        unlink: {
          entity: { $: 'holder' },
          oneOf: ANY,
          id: { $: 'from' },
          relation: { $: 'relation' },
          target: { $: 'record' },
          moveTo: { $: 'to' },
        },
        when: { $: 'to && to != from' },
      },
      // Taken off and put nowhere: a removal, and counted as one.
      {
        unlink: {
          entity: { $: 'holder' },
          oneOf: ANY,
          id: { $: 'from' },
          relation: { $: 'relation' },
          target: { $: 'record' },
        },
        when: { $: 'from && !to' },
      },
    ],
  },
};
