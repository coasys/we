/**
 * $localState's two persistence tiers — `persist` (device) and `syncParam`
 * (URL) — and the precedence between them: URL param > persisted > initial.
 * The routing conventions this implements are
 * docs/architecture/routing-and-view-state.md.
 */
import { render } from '@solidjs/testing-library';
import { markReactive, type SchemaNode } from '@we/schema-shared';
import { createEffect, createSignal } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

const Probe = (props: { value?: unknown; set?: unknown }) => (
  <button data-testid="probe" onClick={() => (props.set as (v: unknown) => void)?.('users')}>
    {String(props.value)}
  </button>
);
const registry: ComponentRegistry = { Probe: Probe as never };

/** A fake $routeParams binding backed by a plain map. */
function fakeRouteParams(initial: Record<string, string> = {}) {
  const params = new Map(Object.entries(initial));
  const calls: Array<{ name: string; value: string | null; push?: boolean }> = [];
  return {
    params,
    calls,
    binding: {
      get: (name: string) => params.get(name),
      set: (name: string, value: string | null, options?: { push?: boolean }) => {
        calls.push({ name, value, push: options?.push });
        if (value === null) params.delete(name);
        else params.set(name, value);
      },
    },
  };
}

function node(field: Record<string, unknown>): SchemaNode {
  return {
    type: 'div',
    $localState: { contentType: { type: 'string', initial: 'posts', ...field } as never },
    children: [
      {
        type: 'Probe',
        props: {
          value: { $: 'local.contentType' },
          set: { $setLocal: 'contentType', value: 'users' } as never,
        },
      },
    ],
  };
}

beforeEach(() => localStorage.clear());

describe("$localState persist (device tier) is the signed-in agent's", () => {
  const mount = (me: unknown) =>
    render(() => (
      <RenderSchema node={node({ persist: 'cards.contentType' })} stores={{ $me: me } as never} registry={registry} />
    ));
  const shown = (r: ReturnType<typeof mount>) => r.container.querySelector('[data-testid="probe"]')!;

  it("reads and writes under the agent's DID, and never reads another agent's entry", () => {
    localStorage.setItem('we-local:did:key:alice:cards.contentType', JSON.stringify('alices'));
    localStorage.setItem('we-local:did:key:bob:cards.contentType', JSON.stringify('bobs'));
    localStorage.setItem('we-local:cards.contentType', JSON.stringify('device'));

    const alice = mount({ did: 'did:key:alice' });
    expect(shown(alice).textContent).toBe('alices');
    (shown(alice) as HTMLButtonElement).click();
    expect(localStorage.getItem('we-local:did:key:alice:cards.contentType')).toBe('"users"');
    expect(localStorage.getItem('we-local:did:key:bob:cards.contentType')).toBe('"bobs"');
    alice.unmount();

    expect(shown(mount(() => ({ did: 'did:key:bob' }))).textContent).toBe('bobs');
    // A third account starts from the declared initial, not from anyone's entry.
    expect(shown(mount({ did: 'did:key:carol' })).textContent).toBe('posts');
  });
});

describe('$localState syncParam (URL tier)', () => {
  it('the URL param wins over the declared initial on mount', () => {
    const route = fakeRouteParams({ type: 'spaces' });
    const { container } = render(() => (
      <RenderSchema node={node({ syncParam: 'type' })} stores={{ $routeParams: route.binding }} registry={registry} />
    ));
    expect(container.querySelector('[data-testid="probe"]')?.textContent).toBe('spaces');
  });

  it('writes the param on change, with the declared push semantics', () => {
    const route = fakeRouteParams();
    const { container } = render(() => (
      <RenderSchema
        node={node({ syncParam: { name: 'type', push: true } })}
        stores={{ $routeParams: route.binding }}
        registry={registry}
      />
    ));
    (container.querySelector('[data-testid="probe"]') as HTMLButtonElement).click();
    expect(route.calls).toEqual([{ name: 'type', value: 'users', push: true }]);
  });

  it('returning to the declared initial removes the param — clean URLs', () => {
    const route = fakeRouteParams({ type: 'users' });
    const reset: SchemaNode = {
      type: 'div',
      $localState: { contentType: { type: 'string', initial: 'posts', syncParam: 'type' } as never },
      children: [
        {
          type: 'Probe',
          props: { value: { $: 'local.contentType' }, set: { $setLocal: 'contentType', value: 'posts' } as never },
        },
      ],
    };
    const { container } = render(() => (
      <RenderSchema node={reset} stores={{ $routeParams: route.binding }} registry={registry} />
    ));
    (container.querySelector('[data-testid="probe"]') as HTMLButtonElement).click();
    expect(route.calls).toEqual([{ name: 'type', value: null, push: false }]);
  });

  it('URL beats persisted, persisted beats initial', () => {
    localStorage.setItem('we-local:cards.contentType', JSON.stringify('templates'));

    // Persisted only → persisted wins over initial.
    const noUrl = fakeRouteParams();
    const first = render(() => (
      <RenderSchema
        node={node({ syncParam: 'type', persist: 'cards.contentType' })}
        stores={{ $routeParams: noUrl.binding }}
        registry={registry}
      />
    ));
    expect(first.container.querySelector('[data-testid="probe"]')?.textContent).toBe('templates');

    // URL present → URL wins over persisted.
    const withUrl = fakeRouteParams({ type: 'spaces' });
    const second = render(() => (
      <RenderSchema
        node={node({ syncParam: 'type', persist: 'cards.contentType' })}
        stores={{ $routeParams: withUrl.binding }}
        registry={registry}
      />
    ));
    expect(second.container.querySelector('[data-testid="probe"]')?.textContent).toBe('spaces');
  });

  it('degrades to plain local state when the host binds no $routeParams', () => {
    const { container } = render(() => (
      <RenderSchema node={node({ syncParam: 'type' })} stores={{}} registry={registry} />
    ));
    const probe = container.querySelector('[data-testid="probe"]') as HTMLButtonElement;
    expect(probe.textContent).toBe('posts');
    probe.click();
    expect(probe.textContent).toBe('users');
  });
});

describe('$localState syncParam and the address changing', () => {
  /*
    A pass's root reads the address while it is set up, to seed a synced field. That read must not
    be what the pass is drawn under: a pass that followed it would be thrown away and drawn again —
    every component in it remounted — whenever any parameter of the address changed.
  */
  it('a change to the address does not remount a pass whose root syncs a field', () => {
    const [params, setParams] = createSignal<Record<string, string>>({ type: 'spaces' });
    const binding = {
      get: (name: string) => params()[name],
      set: (name: string, value: string | null) =>
        setParams((p) => {
          const next = { ...p };
          if (value === null) delete next[name];
          else next[name] = value;
          return next;
        }),
    };
    let mounts = 0;
    const Counted = () => {
      mounts += 1;
      return <span data-testid="counted" />;
    };
    const { container } = render(() => (
      <RenderSchema
        node={{ ...node({ syncParam: 'type' }), children: [{ type: 'Counted' }, ...(node({}).children ?? [])] }}
        stores={{ $routeParams: binding }}
        registry={{ ...registry, Counted: Counted as never }}
      />
    ));
    expect(mounts).toBe(1);
    const counted = container.querySelector('[data-testid="counted"]');

    setParams((p) => ({ ...p, foo: '1' }));
    setParams((p) => ({ ...p, type: 'users' }));

    expect(mounts).toBe(1);
    expect(container.querySelector('[data-testid="counted"]')).toBe(counted);
  });

  /*
    A template's root stays mounted while its pages change. A link to `?shelf=mine` from one of its
    pages left the root's synced field at what it mounted with, so the page drew the other shelf.
  */
  it('follows its parameter when the address changes it, and its initial when the parameter goes', () => {
    const [params, setParams] = createSignal<Record<string, string>>({});
    const binding = {
      get: (name: string) => params()[name],
      set: (name: string, value: string | null) =>
        setParams((p) => {
          const next = { ...p };
          if (value === null) delete next[name];
          else next[name] = value;
          return next;
        }),
    };
    const { container } = render(() => (
      <RenderSchema node={node({ syncParam: 'type' })} stores={{ $routeParams: binding }} registry={registry} />
    ));
    const probe = () => container.querySelector('[data-testid="probe"]')!;
    expect(probe().textContent).toBe('posts');

    setParams({ type: 'spaces' });
    expect(probe().textContent).toBe('spaces');

    // A write's own mirror reads back as the value written.
    (probe() as HTMLButtonElement).click();
    expect(probe().textContent).toBe('users');
    expect(params()).toEqual({ type: 'users' });

    setParams({});
    expect(probe().textContent).toBe('posts');
  });
});

describe('$localState persisted over an expression initial', () => {
  // An object initial can only be written as an expression, which the renderer also follows.
  it('keeps the stored value on mount, and still follows the initial when it changes', async () => {
    localStorage.setItem('we-local:cards.contentType', JSON.stringify('templates'));
    const around: SchemaNode = {
      type: 'div',
      $localState: { fallback: { type: 'string', initial: 'posts' } as never },
      children: [
        { type: 'Probe', props: { value: 'change', set: { $setLocal: 'fallback', value: 'users' } as never } },
        {
          ...node({ initial: { $: 'local.fallback' }, persist: 'cards.contentType' }),
          children: [{ type: 'span', children: [{ $: 'local.contentType' }] }],
        },
      ],
    };
    const { container } = render(() => <RenderSchema node={around} stores={{}} registry={registry} />);
    const shown = () => container.querySelector('span')?.textContent;
    await Promise.resolve();
    expect(shown()).toBe('templates');

    (container.querySelector('[data-testid="probe"]') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(shown()).toBe('users');
  });
});

describe('$localState restored over an initial that changes while mounting', () => {
  // A host's own effect, made before the renderer's, runs before it.
  it('follows a change made before its first effect ran', async () => {
    localStorage.setItem('we-local:cards.contentType', JSON.stringify('templates'));
    const [type, setType] = createSignal('posts');
    const Host = () => {
      createEffect(() => setType('users'));
      return (
        <RenderSchema
          node={node({ initial: { $: 'prefs.type' }, persist: 'cards.contentType' })}
          stores={{ prefs: { type: markReactive(type) } }}
          registry={registry}
        />
      );
    };
    const { container } = render(() => <Host />);
    await Promise.resolve();
    expect(container.querySelector('[data-testid="probe"]')?.textContent).toBe('users');
  });
});
