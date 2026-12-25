/**
 * A `where` naming `author` beside a property, asked of a real executor with none of WE's patches
 * installed.
 *
 * `src/sideBySideAuthor.ts` sends such a read as its per-link half and compares the record's author on
 * the rows. It did so because the executor's record-author half did not finish once a record matched
 * (ad4m-issue:scoped-author-query-hang). Since ad4m#2167 the executor answers the plain read, but slowly:
 * at the filler below, about 1.8 s against about 35 ms for each half alone. So the workaround stays,
 * and this file checks that the plain read answers. Delete the workaround when the plain read answers
 * as fast as the halves.
 *
 * It must not import `createAd4mBackendPorts`, or anything that calls it: that installs the patch on
 * `Ad4mModel`, and the inverted case would then pass for WE's reason. The first case checks it is not
 * there.
 */
import { Ad4mClient, Ad4mModel, Model, type PerspectiveProxy, Property } from '@coasys/ad4m';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

@Model({ name: 'SideBySideAuthor' })
class Reaction extends Ad4mModel {
  @Property({ through: 'authorlive://type' })
  kind?: string;
}

const PATCHED = Symbol.for('we.ad4m.sideBySideAuthor');

/**
 * Links in the perspective that are no reaction's. What the record-author half costs grows with every
 * link the perspective holds, not with the records a query is about, at about the square: in a fresh
 * perspective it answers in milliseconds, at 1,000 links in 0.4 s, at 4,000 in 6 s, and in a space
 * holding WE's schemas it times out at 30 s.
 */
const FILLER = 4_000;

/** How long a read that answers at once may take before it counts as not answering. */
const PROMPT_MS = 2_000;

/** The read's rows, or a rejection once it has taken longer than {@link PROMPT_MS}. */
function promptly<T>(read: Promise<T>): Promise<T> {
  return Promise.race([
    read,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${PROMPT_MS} ms`)), PROMPT_MS)),
  ]);
}

let opened: { client: Ad4mClient; perspective: PerspectiveProxy; agent: string } | undefined;

beforeAll(async () => {
  if (PATCHED in Ad4mModel) throw new Error('Ad4mModel carries the author patch; this file must not install it');
  const { url, token } = inject('ad4mExecutor');
  const client = new Ad4mClient(url, token);
  const agent = (await client.agent.me()).did;
  const perspective = await client.perspective.add(`we-side-by-side-author-${Date.now()}`);
  opened = { client, perspective, agent };
  await Ad4mModel.registerAll(perspective, [Reaction]);
  await Reaction.create(perspective, { kind: 'like' });
  const filler = Array.from({ length: FILLER }, (_, i) => ({
    source: `authorlive://filler/${i % 20}`,
    predicate: 'authorlive://filler',
    target: `authorlive://filler/${i}`,
  }));
  for (let i = 0; i < filler.length; i += 250) await perspective.addLinks(filler.slice(i, i + 250));
}, 180_000);

afterAll(async () => {
  if (!opened) return;
  await opened.client.perspective.remove(opened.perspective.uuid).catch(() => undefined);
  opened.client.close();
});

describe('Ad4mModel, unpatched: `author` beside a property, with a record matching', () => {
  it('runs on the SDK statics, with no author patch installed', () => {
    expect(PATCHED in Ad4mModel).toBe(false);
  });

  it('answers the record author on its own at once', { timeout: 60_000 }, async () => {
    const { perspective, agent } = opened!;
    expect(await promptly(Reaction.findAll(perspective, { where: { author: agent } }))).toHaveLength(1);
  });

  it('answers the per-link author at once', { timeout: 60_000 }, async () => {
    const { perspective, agent } = opened!;
    const rows = await promptly(Reaction.findAll(perspective, { where: { kind: { eq: 'like', author: agent } } }));
    expect(rows).toHaveLength(1);
  });

  // Not `promptly`: the plain read answers, but in about 1.8 s here, near that limit (see the header).
  it('answers the two side by side', { timeout: 60_000 }, async () => {
    const { perspective, agent } = opened!;
    const rows = await Reaction.findAll(perspective, { where: { kind: 'like', author: agent } });
    expect(rows).toHaveLength(1);
  });
});
