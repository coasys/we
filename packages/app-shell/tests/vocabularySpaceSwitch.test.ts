/**
 * The columns of a space just come on screen are drawn once, in the space's own order — never first
 * in the order the spaces list's row for it held, and then moved. That row is read once for a space
 * not on screen, so it can predate a reorder; the vocabulary takes its order only from the space's
 * own live read, and draws nothing until that read has answered.
 *
 * Composed as the app composes the stores, on the in-memory backend.
 */
import type { LiveQuery, QueryOptions } from '@we/backend-shared';
import { getEntity } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { backendFor, compose, type ContractWorld, neutralContractHost } from './support/contractHost';

const space = (id: string, name: string): NonNullable<ContractWorld['spaces']>[number] => ({
  id,
  name,
  records: [
    { entity: 'TaskState', id: `${id}-todo`, fields: { name: 'To do', slug: 'todo', semantic: 'open' } },
    { entity: 'TaskState', id: `${id}-done`, fields: { name: 'Done', slug: 'done', semantic: 'done' } },
    {
      entity: 'Space',
      id: `space-${id}`,
      fields: { name },
      relations: { taskStates: [`${id}-todo`, `${id}-done`] },
    },
  ],
});

const WORLD: ContractWorld = { me: 'did:me', spaces: [space('garden', 'Garden'), space('bakery', 'Bakery')] };

/** A live query that answers nothing until `gate` opens, then answers as `live` does. */
function held<T>(live: LiveQuery<T>, gate: Promise<void>): LiveQuery<T> {
  return {
    first: gate.then(() => live.first),
    getSnapshot: () => live.getSnapshot(),
    subscribe: (fn) => {
      let stop: (() => void) | undefined;
      let stopped = false;
      void gate.then(() => {
        if (!stopped) stop = live.subscribe(fn);
      });
      return () => {
        stopped = true;
        stop?.();
      };
    },
    dispose: () => live.dispose(),
  };
}

const ids = (rows: unknown): string[] =>
  (Array.isArray(rows) ? rows : []).map((row: string | { id: string }) => (typeof row === 'string' ? row : row.id));

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const open: { dispose: () => void }[] = [];
afterEach(async () => {
  for (const each of open.splice(0)) each.dispose();
  vi.restoreAllMocks();
  await tick(20);
});

describe('a space switch', () => {
  it('draws the columns once, in the order the space’s own read carries, not the listed row’s', async () => {
    const ports = await backendFor(WORLD);
    const env = neutralContractHost.open(['/space/garden']);
    const composed = compose(env, ports);
    open.push(composed);
    const { host } = composed;
    const session = host.stores.sessionStore as unknown as { bootState: () => string };
    await vi.waitFor(() => expect(session.bootState()).toBe('ready'), { timeout: 8000 });
    env.firstScreen.answered();
    env.firstScreen.drawn();

    const spaceStore = host.stores.spaceStore as unknown as {
      taskStates: () => { slug: string }[];
      vocabularyLoaded: () => boolean;
    };
    const slugs = () => spaceStore.taskStates().map((state) => state.slug);
    await vi.waitFor(() => expect(host.untrack(slugs)).toEqual(['todo', 'done']));
    const mySpaces = (
      host.stores.spaceStore as unknown as { mySpaces: () => { name?: string; taskStates?: unknown }[] }
    ).mySpaces;
    await vi.waitFor(() => expect(host.untrack(mySpaces).map((row) => row.name)).toEqual(['Garden', 'Bakery']));

    // Somebody reorders the bakery's states while the garden is on screen: the bakery's listed row,
    // read once, still holds the old order.
    const bakery = (await ports.lifecycle.get('bakery'))!.handle;
    await (
      getEntity('Space') as unknown as { setRelation(h: unknown, id: string, r: string, ids: string[]): Promise<void> }
    ).setRelation(bakery, 'space-bakery', 'taskStates', ['bakery-done', 'bakery-todo']);
    await tick(50);
    const listed = host.untrack(mySpaces).find((row) => row.name === 'Bakery');
    expect(ids(listed?.taskStates)).toEqual(['bakery-todo', 'bakery-done']);

    // The bakery's own read answers only once its states and kinds have: whatever is drawn before it
    // could only have come from somewhere else.
    const SpaceClass = getEntity('Space') as unknown as { query: (...a: unknown[]) => LiveQuery<unknown> };
    const real = SpaceClass.query.bind(SpaceClass);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(SpaceClass, 'query').mockImplementation((handle, options) =>
      (options as QueryOptions)?.where?.uuid === 'bakery' ? held(real(handle, options), gate) : real(handle, options),
    );

    // Every list the board would draw, from here on.
    const drawn: string[][] = [];
    const stop = env.reactivity.root(() => env.reactivity.effect(() => void drawn.push(slugs())));
    open.push({ dispose: stop });

    await (host.bag.navigation.navigateToSpace as (id: string) => Promise<void>)('bakery');
    await tick(200);
    release();
    await vi.waitFor(() => expect(host.untrack(slugs)).toEqual(['done', 'todo']));
    await tick(100);

    // The garden's, empty while the bakery's reads are under way, then the bakery's own order — and
    // nothing in between.
    expect(drawn.filter((list) => list.length)).toEqual([
      ['todo', 'done'],
      ['done', 'todo'],
    ]);
  });
});
