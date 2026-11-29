/**
 * An edit to a property whose predicate holds the word `value`, on a real executor, through the plain
 * model layer with none of WE's patches installed.
 *
 * `src/parameterNames.ts` renames the write's parameter, because the executor substitutes a
 * parameter's name inside the predicate too, and the edit lands under a predicate nothing reads. The
 * core vector `core-upsert-signal-changes` goes through the patch and passes; this file asks the
 * model directly, so it goes red the day a pinned executor substitutes only where a field is the
 * name, which is when the workaround is to be deleted (ad4m-issue:parameter-name-in-predicate).
 *
 * It must not import `createAd4mBackendPorts`, or anything that calls it: that installs the patch on
 * `Ad4mModel.prototype`. The first case checks it is not there.
 */
import { Ad4mClient, Ad4mModel, Model, type PerspectiveProxy, Property } from '@coasys/ad4m';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

@Model({ name: 'ParameterInPredicate' })
class Rated extends Ad4mModel {
  @Property({ through: 'paramlive://value' })
  value?: number;

  @Property({ through: 'paramlive://label' })
  label?: string;
}

const PATCHED = Symbol.for('we.ad4m.parameterNames');

let opened: { client: Ad4mClient; perspective: PerspectiveProxy } | undefined;

beforeAll(async () => {
  if (PATCHED in Ad4mModel.prototype)
    throw new Error('Ad4mModel carries the parameter patch; this file must not install it');
  const { url, token } = inject('ad4mExecutor');
  const client = new Ad4mClient(url, token);
  const perspective = await client.perspective.add(`we-parameter-names-${Date.now()}`);
  opened = { client, perspective };
  await Ad4mModel.registerAll(perspective, [Rated]);
}, 180_000);

afterAll(async () => {
  if (!opened) return;
  await opened.client.perspective.remove(opened.perspective.uuid).catch(() => undefined);
  opened.client.close();
});

/** Create with 1 and `a`, change to 5 and `b`, and read back. */
async function edited() {
  const { perspective } = opened!;
  const made = await Rated.create(perspective, { value: 1, label: 'a' });
  const [read] = await Rated.findAll(perspective, { where: { id: made.id } });
  read.value = 5;
  read.label = 'b';
  await read.save();
  const [after] = await Rated.findAll(perspective, { where: { id: made.id } });
  return after;
}

describe('Ad4mModel, unpatched: an edit to a property stored under a predicate holding `value`', () => {
  it('runs on the SDK prototype, with no parameter patch installed', () => {
    expect(PATCHED in Ad4mModel.prototype).toBe(false);
  });

  it('changes a property whose predicate does not hold it', { timeout: 60_000 }, async () => {
    expect((await edited()).label).toBe('b');
  });

  it.fails(
    'changes the property whose predicate holds it [known gap: the parameter `value` is substituted inside the predicate too, so the edit is written under `paramlive://literal:number:5` (ad4m-issue:parameter-name-in-predicate)]',
    { timeout: 60_000 },
    async () => {
      expect((await edited()).value).toBe(5);
    },
  );
});
