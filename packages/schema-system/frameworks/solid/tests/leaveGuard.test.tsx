/**
 * A node's `leaveGuard`, as the renderer hands it to the host: held while the node is mounted, its
 * `when` read in the node's own scope at the moment the host asks, and let go when the node unmounts.
 */
import { fireEvent, render } from '@solidjs/testing-library';
import type { HeldLeaveGuard, SchemaNode } from '@we/schema-shared';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';

function fakeLeaveGuards() {
  const held = new Set<HeldLeaveGuard>();
  return {
    held,
    binding: {
      hold: (guard: HeldLeaveGuard) => {
        held.add(guard);
        return () => held.delete(guard);
      },
    },
  };
}

const form: SchemaNode = {
  type: 'div',
  $localState: { draft: { type: 'string', initial: '' } },
  leaveGuard: { when: { $: "local.draft != ''" }, message: 'Your note is not saved.' },
  children: [
    {
      type: 'input',
      props: { 'data-testid': 'draft', onInput: { $setLocal: 'draft', value: { $: 'event.target.value' } } },
    },
  ],
};

describe('leaveGuard', () => {
  it("holds the guard while mounted, active as the node's own local says", () => {
    const guards = fakeLeaveGuards();
    const { getByTestId } = render(() => (
      <RenderSchema node={form} stores={{ $leaveGuards: guards.binding }} registry={{}} />
    ));
    const [guard] = [...guards.held];
    expect(guards.held.size).toBe(1);
    expect(guard.message).toBe('Your note is not saved.');
    expect(guard.active()).toBe(false);

    const input = getByTestId('draft') as HTMLInputElement;
    input.value = 'half a thought';
    fireEvent.input(input);
    expect(guard.active()).toBe(true);
  });

  it('lets the guard go when the node unmounts', () => {
    const guards = fakeLeaveGuards();
    const [shown, setShown] = createSignal(true);
    const root: SchemaNode = {
      type: '$if',
      props: { condition: { $: 'app.shown' }, then: form },
    };
    render(() => (
      <RenderSchema
        node={root}
        registry={{}}
        stores={{
          $leaveGuards: guards.binding,
          app: {
            get shown() {
              return shown();
            },
          },
        }}
      />
    ));
    expect(guards.held.size).toBe(1);
    setShown(false);
    expect(guards.held.size).toBe(0);
  });

  it('is inert where the host binds nothing', () => {
    expect(() => render(() => <RenderSchema node={form} stores={{}} registry={{}} />)).not.toThrow();
  });
});
