import type { OneOfEntry, OperationDefinition } from '@we/backend-shared';

import { deriveRecordId, keySegment } from '../../operations/ids';

/**
 * What a composed document's blocks may be stored as: any block type — WE's own and any a module
 * brings, which no list written here could name. A category, resolved against the registered
 * entities when the operation runs.
 */
const ANY_BLOCK: OneOfEntry = { category: 'blockable' };

/**
 * What a thread's subject may be: anything somebody says something in response to — a post, a
 * block in one, a line in a call, a topic, a claimed relationship. Every one is a node, and so
 * carries `thread`.
 */
export const THREAD_SUBJECTS: OneOfEntry[] = [ANY_BLOCK, 'Relationship', 'Topic'];

/** Where the block create sits in `createPost`'s steps: the forEach's index, then the create's inside it. */
const BLOCKS_STEP = 3;
const BLOCK_CREATE_STEP = 0;

/**
 * The id `core.createPost` gives the block with this key, in the invocation with this id.
 *
 * A composed document's stored blob names each block by its record's id, so a reply to one paragraph
 * can find it, and the host encodes that blob before the operation runs. It can, because an
 * operation's ids are derived from the invocation and the step: the host chooses the invocation id,
 * works out each block's id here, and passes the blob in with the blocks. A test runs the operation
 * and checks the records it made carry exactly these ids.
 *
 * `within` is the path of the call that runs `createPost` inside another operation — `composeCard`'s
 * is `COMPOSE_CARD_POST` — since a called operation's ids derive from where it was called.
 */
export function postBlockId(invocationId: string, key: string, within: readonly string[] = []): Promise<string> {
  return deriveRecordId(invocationId, [...within, String(BLOCKS_STEP), keySegment(key), String(BLOCK_CREATE_STEP)]);
}

/** Where the block create sits in `updatePost`'s steps: the upserts' forEach, then the create inside it. */
const UPSERTS_STEP = 2;
const UPSERT_CREATE_STEP = 1;

/**
 * The id `core.updatePost` gives a block it makes, from the upsert's key, in the invocation with this
 * id — `postBlockId`'s counterpart for an edit, for the same reason: the root's stored document names
 * a block added in the edit before the operation has made it.
 */
export function postEditBlockId(invocationId: string, key: string): Promise<string> {
  return deriveRecordId(invocationId, [String(UPSERTS_STEP), keySegment(key), String(UPSERT_CREATE_STEP)]);
}

/** A stored file field as it compares: its address where the backend reads one, else the file's contents. */
const fileText = (field: string) => `(${field}.data_base64 ?? ${field})`;

/** Whether the root's stored document is no longer the one the author loaded — see `updatePost`. */
const CHANGED_MEANWHILE = `{ changedMeanwhile: !!loaded && ${fileText('stored.editorState')} != ${fileText('loaded.editorState')} }`;

export const CONTENT_OPERATIONS: Record<string, OperationDefinition> = {
  /*
    A composed document — a post, a message, a reply — and its blocks, written as one.

    The host flattens the composer's document before it calls: uploads its files, works out what the
    root stores about the blocks (the encoded document, its plain text, who it mentions) and lists the
    blocks in document order, each naming the planned id of the collection block it sits in (see
    `postBlockId`); a block at the top level names none and goes in the post. That is what lets a
    reader draw the post from its root alone and still reach each block by id.

    Where it goes is one of two places. In a collection — a channel, the space's top level — it is a
    child, kept in the order it arrives. In response to a record it is that record's response and a
    child of nothing, and it is linked from its thread's subject (the first record above that is not
    itself a response, which the host reads and names), so the whole discussion under a post is one
    read. A subject the host could not place leaves the reply unthreaded rather than unwritten: its
    subject's responses still hold it. See docs/architecture/relations.md.
  */
  createPost: {
    description:
      'Write a composed document — a post, a message or a reply — with its blocks, in a collection or in response to a record, threaded under its subject.',
    params: {
      root: {
        type: 'object',
        required: true,
        description:
          'The root’s own fields: kind, mode, and what it stores about its blocks (editorState, textContent), plus where a copy came from.',
      },
      blocks: {
        type: 'list',
        required: true,
        description:
          'The blocks in document order, each { key, entity, fields, parent } — parent the planned id of the collection block it is in, absent at the top level.',
      },
      mentions: { type: 'list', description: 'The DIDs the document mentions.' },
      container: { type: 'string', description: 'The collection it is a child of.' },
      respondsTo: { type: 'string', description: 'The record it answers.' },
      thread: {
        type: 'string',
        description:
          'The subject of the thread it joins — respondsTo, or the first record above it that is not itself a response.',
      },
      threadEntity: { type: 'string', description: 'The thread subject’s entity.' },
      generatedBy: { type: 'string', description: 'The ModelRun that wrote it, when a model did.' },
    },
    errors: {
      twoPlaces: 'A post goes in a collection or answers a record, not both.',
    },
    steps: [
      { check: { condition: { $: '!(container && respondsTo)' }, error: 'twoPlaces' } },
      {
        create: {
          as: 'post',
          entity: 'CollectionBlock',
          fields: {
            $: 'generatedBy ? merge(root, { mentions: mentions ?? [], generatedBy: generatedBy }) : merge(root, { mentions: mentions ?? [] })',
          },
          parent: { id: { $: 'respondsTo' }, relation: 'responses' },
        },
      },
      {
        link: { entity: 'CollectionBlock', id: { $: 'container' }, relation: 'children', target: { $: 'post' } },
        when: { $: 'container' },
      },
      // Index 3 and its create at 0 are what `postBlockId` derives from: keep the two together.
      {
        forEach: {
          in: { $: 'blocks' },
          as: 'block',
          key: { $: 'block.key' },
          steps: [
            {
              create: {
                entity: { $: 'block.entity' },
                oneOf: [ANY_BLOCK],
                fields: { $: 'block.fields' },
                parent: { id: { $: 'block.parent ?? post.id' }, relation: 'children', entity: 'CollectionBlock' },
              },
            },
          ],
        },
      },
      {
        call: {
          operation: 'core.thread',
          args: { record: { $: 'post.id' }, thread: { $: 'thread' }, threadEntity: { $: 'threadEntity' } },
        },
        when: { $: 'respondsTo && thread' },
      },
    ],
    returns: { $: 'post.id' },
  },

  /*
    An edit of a composed document, written as one: the root's stored document, the blocks the author
    changed or added, the order they now sit in, and the blocks the author loaded and took out.

    The host works out the difference before it calls (`planPostEdit` in the block layer), against the
    blocks stored now and the keys the author loaded, so what is here only writes it. A block somebody
    else added while the author was editing is in nobody's list: it keeps its place, after the
    author's (`keep` on the order). A block taken out goes by an own delete, so this never removes
    what somebody else wrote — the host leaves those out of its lists, and says so, rather than have
    the whole edit refused.

    `loaded` is the root's stored document as the author loaded it. A root whose stored document is
    not that any more was saved by somebody else in between: the edit still lands, and the result says
    so, for the host to tell the person. The document, not when the record last changed, because a
    reply or a reaction is a change of the record on some backends, and neither is an edit of the
    text. A file field reads back as its address on one backend and as the file itself on another,
    so it is compared by the address, or by the file's contents.
  */
  updatePost: {
    description:
      'Save an edit of a composed document: its stored text, the blocks changed or added, their order, and the blocks its author took out.',
    params: {
      post: { type: 'string', required: true, description: 'The post, message or reply edited.' },
      root: {
        type: 'object',
        required: true,
        description: 'What the root stores about its blocks now: { editorState, textContent, mentions }.',
      },
      upserts: {
        type: 'list',
        required: true,
        description:
          'Each block changed or added, { id?, key?, entity, fields, parent?, from? }: an id for one that exists (only its changed fields, and `from`, the collection it leaves, when it moved), a key for one made here; parent is the collection it sits in, absent for the post itself.',
      },
      orders: {
        type: 'list',
        description:
          'Each collection whose blocks the author reordered or added to, { id, children }: its blocks in the order wanted. Blocks it leaves out stay, after them.',
      },
      removes: {
        type: 'list',
        description: 'Each block the author loaded and took out, { entity, id }. Only their own.',
      },
      loaded: {
        type: 'object',
        description: 'The root as the author loaded it, { editorState }: its stored document, as the backend reads it.',
      },
    },
    // One edit of a post at a time: each reads the root the last one left.
    serial: { $: "'post ' + post" },
    steps: [
      { find: { as: 'stored', entity: 'CollectionBlock', where: { id: { $: 'post' } }, one: true } },
      {
        update: {
          entity: 'CollectionBlock',
          id: { $: 'post' },
          fields: {
            $: 'merge({ editorState: root.editorState, textContent: root.textContent }, root.mentions ? { mentions: root.mentions } : {})',
          },
        },
      },
      // Index 2 and its create at 1 are what `postEditBlockId` derives from: keep the two together.
      {
        forEach: {
          in: { $: 'upserts' },
          as: 'upsert',
          key: { $: 'upsert.id ?? upsert.key' },
          steps: [
            {
              update: {
                entity: { $: 'upsert.entity' },
                oneOf: [ANY_BLOCK],
                id: { $: 'upsert.id' },
                fields: { $: 'upsert.fields' },
              },
              when: { $: 'upsert.id && count(keys(upsert.fields)) > 0' },
            },
            {
              create: {
                entity: { $: 'upsert.entity' },
                oneOf: [ANY_BLOCK],
                fields: { $: 'upsert.fields' },
                parent: { id: { $: 'upsert.parent ?? post' }, relation: 'children', entity: 'CollectionBlock' },
              },
              when: { $: '!upsert.id' },
            },
            // A block that moved to another collection in the post: out of one and into the other in one step.
            {
              unlink: {
                entity: 'CollectionBlock',
                id: { $: 'upsert.from' },
                relation: 'children',
                target: { $: 'upsert.id' },
                moveTo: { $: 'upsert.parent ?? post' },
              },
              when: { $: 'upsert.id && upsert.from' },
            },
          ],
        },
      },
      {
        forEach: {
          in: { $: 'orders ?? []' },
          as: 'order',
          steps: [
            {
              setRelation: {
                entity: 'CollectionBlock',
                id: { $: 'order.id' },
                relation: 'children',
                targets: { $: 'order.children' },
                keep: true,
              },
            },
          ],
        },
      },
      {
        forEach: {
          in: { $: 'removes ?? []' },
          as: 'removed',
          steps: [
            { delete: { entity: { $: 'removed.entity' }, oneOf: [ANY_BLOCK], id: { $: 'removed.id' }, own: true } },
          ],
        },
      },
    ],
    returns: { $: CHANGED_MEANWHILE },
  },

  /*
    Take back a composed document: its blocks and then the post, each by an own delete — so it is
    not a destructive act, and nobody is asked, when nothing in it is anybody else's.

    Its blocks are named to it (`parts`): a find takes one literal entity, and a post's blocks are
    whichever block types the host registered. A caller that holds them names them; a host names them
    for a caller that holds none, reading them before it runs. A block added since they were read is
    left behind, under nothing.

    It refuses when somebody else has built on the post: a reply to it, somebody on it or on a block
    in it, a reaction to any of them. Those are theirs, and taking the post away takes away what they
    were about. Somebody else is an author none of the invoker's DIDs (`invokerDids`): a reply the
    person wrote on their other device is their own. The finds are the operation's own, so the refusal holds for every caller; the way
    round it is a moderator's delete (`core.deleteRecords`), which is destructive, and asked about.
    Replies are never deleted here: a reply is its replier's.
  */
  deletePost: {
    description:
      'Delete your own post, message or reply, and its blocks — refused when somebody else has replied to it, is on it, or reacted to it.',
    params: {
      post: { type: 'string', required: true, description: 'The post, message or reply.' },
      parts: {
        type: 'list',
        description: 'Its blocks, each { entity, id }; absent or empty, the host reads them before it runs.',
      },
    },
    // Two presses of one delete run one after the other, and the second finds nothing left to do.
    serial: { $: "'post ' + post" },
    errors: {
      othersBuiltOnIt:
        'Others have replied to this, or are on or reacted to something in it. Delete it as a moderator, or ask them first.',
    },
    steps: [
      {
        find: {
          as: 'replies',
          entity: 'CollectionBlock',
          scope: { anchor: 'CollectionBlock', via: 'responses', anchorId: { $: 'post' } },
          where: { author: { not: { $: 'invokerDids' } } },
          limit: 1,
        },
      },
      {
        find: {
          as: 'involved',
          entity: 'Involvement',
          where: {
            node: { $: 'concat([post], (parts ?? []).map(p, p.id))' },
            author: { not: { $: 'invokerDids' } },
          },
          limit: 1,
        },
      },
      { check: { condition: { $: 'count(replies) == 0 && count(involved) == 0' }, error: 'othersBuiltOnIt' } },
      // A reaction hangs off what it reacts to, so each record is asked about its own.
      {
        forEach: {
          in: { $: 'concat([post], (parts ?? []).map(p, p.id))' },
          as: 'node',
          key: { $: 'node' },
          steps: [
            {
              find: {
                as: 'reactions',
                entity: 'Signal',
                scope: { anchor: 'WeNode', via: 'signals', anchorId: { $: 'node' } },
                where: { author: { not: { $: 'invokerDids' } } },
                limit: 1,
              },
            },
            { check: { condition: { $: 'count(reactions) == 0' }, error: 'othersBuiltOnIt' } },
          ],
        },
      },
      {
        forEach: {
          in: { $: 'parts ?? []' },
          as: 'part',
          steps: [{ delete: { entity: { $: 'part.entity' }, oneOf: [ANY_BLOCK], id: { $: 'part.id' }, own: true } }],
        },
      },
      { delete: { entity: 'CollectionBlock', id: { $: 'post' }, own: true } },
    ],
  },

  /*
    Thread a response that is being written: link it from its thread's subject, so the whole
    discussion under a record is one read of that record's `thread`. The response's own link to what
    it answers (`responses`) is the create's parent, made with the record. Which record the subject
    is, and its entity, are the host's to read before the run (`threadSubject`): only a read can say
    what entity an id is. A composed post and a Feed line both thread through here.
  */
  thread: {
    description:
      'Link a response from the subject of the thread it joins, so the whole discussion under a record is one read.',
    params: {
      record: { type: 'string', required: true, description: 'The response.' },
      thread: {
        type: 'string',
        required: true,
        description:
          'The subject of the thread it joins — what it answers, or the first record above that is not itself a response.',
      },
      threadEntity: { type: 'string', required: true, description: 'The subject’s entity.' },
    },
    steps: [
      {
        link: {
          entity: { $: 'threadEntity' },
          oneOf: THREAD_SUBJECTS,
          id: { $: 'thread' },
          relation: 'thread',
          target: { $: 'record' },
        },
      },
    ],
  },
};
