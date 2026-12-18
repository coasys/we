/**
 * A component fetched when first drawn still draws when the copy that asked for it is replaced
 * before its code arrives — as a template does when its data lands in the middle of a load.
 */
import { onDemand } from '@solid/registries/onDemand';
import { RenderSchema } from '@we/schema-solid';
import { createSignal, ErrorBoundary, For, Show, startTransition, Suspense } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

let dispose: (() => void) | undefined;
afterEach(() => dispose?.());

/** Rows of one on-demand component, its code 30 ms away. */
function rowsOf(load: () => Promise<{ default: (props: { value: number }) => Element }>) {
  const Part = onDemand(load as never) as unknown as (props: { value: number }) => Element;
  const [rows, setRows] = createSignal([{ value: 1 }]);
  const host = document.createElement('div');
  dispose = render(
    () => (
      <Suspense>
        <For each={rows()}>{(row) => <Part value={row.value} />}</For>
      </Suspense>
    ),
    host,
  );
  return { host, setRows };
}

const arrives = async () => {
  await wait(30);
  return { default: (props: { value: number }) => (<b>{props.value}</b>) as Element };
};

describe('a component fetched on demand', () => {
  it('draws when the copy that asked for it is replaced before it arrives', async () => {
    const { host, setRows } = rowsOf(arrives);
    await wait(5);
    setRows([{ value: 2 }]);
    await wait(60);
    expect(host.textContent).toBe('2');
  });

  // A page opened at its own address: its list is filled while the navigation is still settling, so
  // its chart is drawn again before the chart's code is here. With Solid's own `lazy` it never draws.
  it('draws when a template’s list is filled inside a transition', async () => {
    const Chart = onDemand(arrives);
    const [rows, setRows] = createSignal<unknown[]>([[]]);
    const stores = {
      page: {
        get rows() {
          return rows();
        },
      },
    };
    const node = {
      type: '$each',
      props: { items: { $: 'page.rows' }, as: 'units' },
      children: [{ type: 'Chart', props: { value: { $: 'count(units)' } } }],
    };
    const host = document.createElement('div');
    dispose = render(
      () => (
        <Suspense>
          <RenderSchema node={node as never} stores={stores as never} registry={{ Chart } as never} />
        </Suspense>
      ),
      host,
    );
    await wait(5);
    void startTransition(() => setRows([[1, 2, 3]]));
    await wait(100);
    expect(host.textContent).toBe('3');
  });

  it('draws at once once it is here', async () => {
    const { host, setRows } = rowsOf(arrives);
    await wait(60);
    expect(host.textContent).toBe('1');
    setRows([{ value: 2 }, { value: 3 }]);
    expect(host.textContent).toBe('23');
  });

  it('is fetched again by the next copy when it could not be', async () => {
    let tries = 0;
    const Part = onDemand(async () => {
      if (++tries === 1) throw new Error('offline');
      return { default: () => <b>here</b> };
    });
    const [on, setOn] = createSignal(true);
    const host = document.createElement('div');
    dispose = render(
      () => (
        <Show when={on()}>
          <ErrorBoundary fallback="could not load">
            <Suspense>
              <Part />
            </Suspense>
          </ErrorBoundary>
        </Show>
      ),
      host,
    );
    await wait(20);
    expect(host.textContent).toBe('could not load');
    setOn(false);
    setOn(true);
    await wait(20);
    expect(host.textContent).toBe('here');
  });
});
