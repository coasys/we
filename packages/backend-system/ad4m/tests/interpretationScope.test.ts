/**
 * Which staged suggestions a review surface is shown.
 *
 * A proposal outlives the pass that made it: one nobody accepted or rejected an hour ago is still
 * staged. Unscoped, it arrives in the *next* call's review list looking like something that call
 * has just found — and accepting it commits a record parented to the earlier call, so it is real,
 * correct, and absent from the board of the call the reviewer is sitting in. Both halves of that
 * are invisible from the UI, which is why the narrowing is pinned here rather than described.
 *
 * The executor does the narrowing: the adapter sends it the scope's link (the conversation where one
 * is named, else the collection) and takes back only the overlays on the records that link points to.
 * Nothing is read client-side, which is what keeps the refresh from carrying every overlay of the
 * perspective on each staged change.
 */
import { createAd4mInterpretationPort } from '@we/backend-ad4m';
import { describe, expect, it } from 'vitest';

const CALL = 'we://collection/today';

/**
 * Enough of a `PerspectiveProxy` for `proposals` to run. `interpretationOverlays` answers as the
 * executor does — only what the scope it is given points to — and records the scope it was asked
 * with. `get` records every link read, so a client-side narrowing would show up.
 */
function perspectiveWith(overlaysByScope: Record<string, string[]>, all: string[] = []) {
  const asked: unknown[] = [];
  const queried: { source?: string; predicate?: string }[] = [];
  return {
    asked,
    queried,
    handle: {
      runInterpretation: () => undefined,
      interpretationOverlays: async (scope?: { id: string; predicate: string }) => {
        asked.push(scope);
        const bases = scope ? (overlaysByScope[`${scope.id} ${scope.predicate}`] ?? []) : all;
        return bases.map((base) => ({ base, kind: 'create', inferred: [] }));
      },
      subjectClassesOf: async () => ({}),
      shapes: async () => [],
      get: async (query: { source?: string; predicate?: string }) => {
        queried.push({ source: query.source, predicate: query.predicate });
        return [];
      },
    } as never,
  };
}

const idsOf = async (result: Promise<{ id: string }[]>) => (await result).map((p) => p.id);

describe('proposals, scoped to one conversation', () => {
  const port = createAd4mInterpretationPort();

  it('asks the executor for the collection the call files into, and reads no links itself', async () => {
    const p = perspectiveWith({ [`${CALL} ad4m://has_child`]: ['we://task/mine'] });

    const scoped = await idsOf(port.proposals(p.handle, { parent: { id: CALL, relation: 'children' } }));

    // The predicate containment is stored under here, not the neutral key the caller named it by.
    expect(p.asked).toEqual([{ id: CALL, predicate: 'ad4m://has_child' }]);
    expect(scoped).toEqual(['we://task/mine']);
    expect(p.queried).toEqual([]);
  });

  it('answers with the overlays the executor returns and no others', async () => {
    // A record minted under the call's namespace but with no link is not admitted any more: the
    // executor links what a pass creates in the record's own commit, so the link is the rule.
    const p = perspectiveWith({ [`${CALL} ad4m://has_child`]: [] }, ['we://task/unlinked']);

    const scoped = await idsOf(port.proposals(p.handle, { parent: { id: CALL, relation: 'children' } }));

    expect(scoped).toEqual([]);
  });

  it('sends the conversation, not the shared collection, when one is named', async () => {
    // A space files every call's items into its own collection, so containment there admits every
    // call's suggestions at once. Named as provenance, the call is what narrows.
    const SPACE = 'we://collection/space';
    const p = perspectiveWith({
      [`${CALL} we://extracted`]: ['we://task/from-this-call'],
      [`${SPACE} ad4m://has_child`]: ['we://task/from-this-call', 'we://task/from-another'],
    });

    const scoped = await idsOf(
      port.proposals(p.handle, {
        parent: { id: SPACE, relation: 'children' },
        provenance: { id: CALL, relation: 'extracted' },
      }),
    );

    expect(p.asked).toEqual([{ id: CALL, predicate: 'we://extracted' }]);
    expect(scoped).toEqual(['we://task/from-this-call']);
    expect(p.queried).toEqual([]);
  });

  it('answers for the whole dataset, with no scope sent, when none is given', async () => {
    // The surface that is about a space rather than a call still has its question, and it is this one.
    const p = perspectiveWith({}, ['we://task/anywhere']);

    expect(await idsOf(port.proposals(p.handle))).toEqual(['we://task/anywhere']);
    expect(p.asked).toEqual([undefined]);
    expect(p.queried).toEqual([]);
  });

  it('lists a record whose id is a literal, like any other the executor returns', async () => {
    // The executor lists a literal-id record under its scope too. Nothing here may drop it by shape:
    // no IRI filter and no prefix test on what comes back.
    const LITERAL = 'literal:string:x';
    const p = perspectiveWith({ [`${CALL} ad4m://has_child`]: [LITERAL, 'we://task/mine'] });

    const listed = await port.proposals(p.handle, { parent: { id: CALL, relation: 'children' } });

    expect(listed.map((x) => x.id)).toEqual([LITERAL, 'we://task/mine']);
    const literal = listed.find((x) => x.id === LITERAL)!;
    expect(literal.kind).toBe('create');
    expect(p.queried).toEqual([]);
  });

  it('has no suggestions to show when the executor has none for the scope', async () => {
    const p = perspectiveWith({});

    expect(await port.proposals(p.handle, { parent: { id: CALL, relation: 'children' } })).toEqual([]);
  });
});

/**
 * What a decision about one record is tied to.
 *
 * A pass that connects a new task to an old one stages two records that only make sense together,
 * and the executor decides each alone — rejecting the task deletes every link pointing at it, which
 * cuts an accepted connection down to one end. The review surface can only decide them together if
 * this says which they are.
 */
describe('connections', () => {
  const port = createAd4mInterpretationPort();
  const SOURCE = 'we://relationship_source';
  const TARGET = 'we://relationship_target';

  /** Links as (source, predicate, target), answered for whichever end a query names. */
  function graph(links: [string, string, string][]) {
    return {
      runInterpretation: () => undefined,
      get: async (query: { source?: string; target?: string; predicate?: string }) =>
        links
          .filter(
            ([s, p, t]) =>
              (!query.source || s === query.source) &&
              (!query.target || t === query.target) &&
              (!query.predicate || p === query.predicate),
          )
          .map(([source, predicate, target]) => ({ data: { source, predicate, target } })),
    } as never;
  }

  it('names the ends of a connection, and the connections joining a record', async () => {
    const handle = graph([
      ['link-1', SOURCE, 'task-old'],
      ['link-1', TARGET, 'task-new'],
      ['link-2', SOURCE, 'task-new'],
      ['link-2', TARGET, 'task-other'],
      // Not a connection's end, so not a tie: a card's placement is the canvas's, not a claim.
      ['placement', 'we://placed_node', 'task-new'],
    ]);

    expect(await port.connections!(handle, 'link-1')).toEqual({ ends: ['task-old', 'task-new'], connections: [] });
    const joining = await port.connections!(handle, 'task-new');
    expect(joining.ends).toEqual([]);
    // Either end: `link-1` ends at the task and `link-2` starts from it, and both lose it on a discard.
    expect(joining.connections.map((c) => c.id).sort()).toEqual(['link-1', 'link-2']);
    expect(joining.connections.every((c) => c.entity === 'Relationship')).toBe(true);
  });
});
