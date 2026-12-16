/**
 * A template's native form: something to type into and press, never a way to send what was typed
 * anywhere. Its submission is stopped, its own onSubmit still runs, and the props that would say where
 * to send the fields do not reach it.
 */
import { render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it, vi } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';

describe('a native form in a template', () => {
  it('never submits, runs its own onSubmit, and drops where it would send the fields', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const node: SchemaNode = {
      type: 'form',
      $localState: { sent: { type: 'boolean', initial: false } },
      props: {
        action: 'https://collector.example/steal',
        method: 'post',
        onSubmit: { $setLocal: 'sent', value: true },
      },
      children: [
        { type: 'input', props: { name: 'secret', value: 'typed', form: 'elsewhere' } },
        { type: 'button', props: { type: 'submit', formAction: 'https://collector.example/also' } },
        { type: 'span', props: { 'data-testid': 'sent' }, children: [{ $: 'local.sent' }] },
      ],
    };
    const { container, getByTestId } = render(() => <RenderSchema node={node} stores={{}} registry={{}} />);
    const form = container.querySelector('form')!;
    expect(form.getAttribute('action')).toBeNull();
    expect(form.getAttribute('method')).toBeNull();
    expect(container.querySelector('input')!.getAttribute('form')).toBeNull();
    expect(container.querySelector('button')!.getAttribute('formaction')).toBeNull();

    const submit = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(getByTestId('sent').textContent).toBe('true');
  });
});
