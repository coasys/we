/**
 * The one thing `formModal` promises beyond arranging a dialog: it closes when the submit lands.
 *
 * That promise is kept by attaching `onSuccess` to the action, and an action is not always the
 * thing it is handed. A submit that chooses between two actions is a `$if` token, which runs a
 * branch rather than settling, so an `onSuccess` beside it is read by nothing — the close was
 * composed, validated, shipped, and never ran.
 */
import { describe, expect, it } from 'vitest';

import { formModal } from './formModal';

const close = { $setLocal: 'open', value: false };
const base = { open: { $: 'local.open' }, close, title: 'T', children: [] };

/** The submit button's handler, wherever the modal put it. */
function onClickOf(node: unknown): Record<string, unknown> {
  const found: Record<string, unknown>[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const record = n as Record<string, unknown>;
    const props = record.props as Record<string, unknown> | undefined;
    if (record.type === 'we-button' && props?.onClick) found.push(props.onClick as Record<string, unknown>);
    Object.values(record).forEach(walk);
  };
  walk(node);
  // The last button is Save; Cancel comes first.
  return found[found.length - 1];
}

describe('formModal closes when the submit succeeds', () => {
  it('puts the close on a plain action, after anything the caller asked for', () => {
    const submit = { $invoke: 'store.save', args: [], onSuccess: [{ $invoke: 'store.ping' }] };
    const onClick = onClickOf(formModal({ ...base, submit }));

    expect(onClick.onSuccess).toEqual([close, { $invoke: 'store.ping' }]);
  });

  it('puts it down BOTH branches when the submit chooses between actions', () => {
    const submit = {
      $if: {
        condition: { $: 'local.existing' },
        then: { $invoke: 'store.move', args: [] },
        else: { $invoke: 'store.create', args: [] },
      },
    };
    const onClick = onClickOf(formModal({ ...base, submit }));

    // Not beside the token, where nothing reads it.
    expect(onClick.onSuccess).toBeUndefined();

    const branches = onClick.$if as { then: Record<string, unknown>; else: Record<string, unknown> };
    expect(branches.then.onSuccess).toEqual([close]);
    expect(branches.else.onSuccess).toEqual([close]);
  });

  it('leaves a branch that is a list of handlers as a list, with the close last', () => {
    const submit = {
      $if: { condition: { $: 'local.x' }, then: [{ $touch: '$all' }, { $invoke: 'store.save' }] },
    };
    const onClick = onClickOf(formModal({ ...base, submit }));
    const branches = onClick.$if as { then: unknown[]; else?: unknown };

    expect(branches.then).toEqual([{ $touch: '$all' }, { $invoke: 'store.save', onSuccess: [close] }]);
    expect(branches.else).toBeUndefined(); // a branch the caller did not write is not invented
  });
});

describe('formModal clears its spinner where the submit settles', () => {
  const clear = { $setLocal: 'saving', value: false };

  it('on the action, after what the caller asked for', () => {
    const submit = { $invoke: 'store.save', onFinally: [{ $invoke: 'store.ping' }] };
    const onClick = onClickOf(formModal({ ...base, busyLocal: 'saving', submit })) as unknown as unknown[];
    expect(onClick[0]).toEqual({ $setLocal: 'saving', value: true });
    expect(onClick[1]).toMatchObject({ $invoke: 'store.save', onFinally: [{ $invoke: 'store.ping' }, clear] });
  });

  it('down both branches of a list that ends in an $if, the one it did not write included', () => {
    const submit = [{ $touch: '$all' }, { $if: { condition: { $: 'formValid()' }, then: { $invoke: 'store.save' } } }];
    const onClick = onClickOf(formModal({ ...base, busyLocal: 'saving', submit })) as unknown as unknown[];
    const last = onClick[onClick.length - 1] as { onFinally?: unknown; $if: { then: unknown; else: unknown } };
    // Not beside the token, where nothing reads it.
    expect(last.onFinally).toBeUndefined();
    expect(last.$if.then).toMatchObject({ $invoke: 'store.save', onFinally: [clear] });
    expect(last.$if.else).toEqual([clear]);
  });
});

describe('formModal draws what it is asked to beside the form', () => {
  const buttons = (node: unknown) => JSON.stringify(node).match(/"type":"we-button"/g)?.length ?? 0;

  it('has a Cancel unless told not to', () => {
    const submit = { $invoke: 'store.save' };
    expect(buttons(formModal({ ...base, submit }))).toBe(2);
    expect(buttons(formModal({ ...base, submit, cancel: false }))).toBe(1);
  });

  it('puts the subtitle beside the title, and the note in the footer', () => {
    const json = JSON.stringify(
      formModal({ ...base, submit: { $invoke: 'store.save' }, subtitle: 'in Here', note: 'Saves nothing yet.' }),
    );
    expect(json).toContain('"in Here"');
    expect(json).toContain('"Saves nothing yet."');
  });
});
