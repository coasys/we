/**
 * A count's `where` over a relation with no target class, asked of a real executor through the plain
 * model layer, with none of WE's adapter in the way.
 *
 * `src/untypedProjectionWheres.ts` answers such a `where` itself, because the executor resolves its
 * keys through the relation's target class and skips them when there is none, counting every
 * member. The conformance case `queries.reply-total-leaves-calls-out` goes through the adapter and
 * passes; this file asks the executor directly, so it goes red the day a pinned executor resolves the
 * keys against each member's own class, which is when the workaround is to be deleted
 * (coasys/ad4m#1417, item 2).
 */
import { Ad4mClient, Ad4mModel, HasMany, Model, type PerspectiveProxy, Property } from '@coasys/ad4m';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

@Model({ name: 'UntypedWhereNote' })
class Note extends Ad4mModel {
  @Property({ through: 'untypedlive://kind' })
  kind?: string;
}

@Model({ name: 'UntypedWhereCall' })
class Call extends Ad4mModel {
  @Property({ through: 'untypedlive://title' })
  title?: string;
}

@Model({ name: 'UntypedWherePost' })
class Post extends Ad4mModel {
  @Property({ through: 'untypedlive://name' })
  name?: string;

  /** Untyped: replies and calls alike. */
  @HasMany({ through: 'untypedlive://thread' })
  thread?: string[];

  /** The same members, typed. */
  @HasMany(() => Note, { through: 'untypedlive://notes' })
  notes?: string[];
}

let opened: { client: Ad4mClient; perspective: PerspectiveProxy; post: string } | undefined;

beforeAll(async () => {
  const { url, token } = inject('ad4mExecutor');
  const client = new Ad4mClient(url, token);
  const perspective = await client.perspective.add(`we-untyped-where-${Date.now()}`);
  await Ad4mModel.registerAll(perspective, [Note, Call, Post]);
  const r1 = await Note.create(perspective, { kind: 'reply' });
  const r2 = await Note.create(perspective, { kind: 'reply' });
  const other = await Note.create(perspective, { kind: 'aside' });
  const call = await Call.create(perspective, { title: 'about it' });
  const post = await Post.create(perspective, {
    name: 'post',
    thread: [r1.id, r2.id, other.id, call.id],
    notes: [r1.id, r2.id, other.id],
  });
  opened = { client, perspective, post: post.id };
}, 180_000);

afterAll(async () => {
  if (!opened) return;
  await opened.client.perspective.remove(opened.perspective.uuid).catch(() => undefined);
  opened.client.close();
});

const count = async (from: string) => {
  const { perspective, post } = opened!;
  const [row] = (await Post.findAll(perspective, {
    where: { id: post },
    include: { $n: { from, count: true, where: { kind: 'reply' } } },
  } as never)) as unknown as { $n?: number }[];
  return row?.$n;
};

describe("Ad4mModel: a count's where over an untyped relation", () => {
  it('counts by the where over a typed relation', { timeout: 60_000 }, async () => {
    expect(await count('notes')).toBe(2);
  });

  it.fails(
    'counts by the where over an untyped relation [known gap: the where is resolved through a target class the relation does not have, so it is skipped and every member is counted (coasys/ad4m#1417)]',
    { timeout: 60_000 },
    async () => {
      expect(await count('thread')).toBe(2);
    },
  );
});
