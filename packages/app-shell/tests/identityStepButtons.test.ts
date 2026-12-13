import { evaluateExpression, getFunction, parseExpression } from '@we/schema-shared';
import { settingsTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

/**
 * The buttons in Settings that open an identity change. Pressing one used to spin every one of them
 * ("Enter link", "Link a host or phone" and "Add a bot" together), because each read
 * `identityStore.busy`. Now each spins only for its own change (`identityStore.running`), and all stay
 * off while any change runs.
 */

interface Button {
  label: string;
  loading: string;
  disabled: string;
}

/** Every `we-button` whose spinner reads which identity change runs. */
function stepButtons(node: unknown, found: Button[] = []): Button[] {
  if (Array.isArray(node)) for (const child of node) stepButtons(child, found);
  else if (node && typeof node === 'object') {
    const { type, props, children } = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown };
    const loading = (props?.loading as { $?: unknown } | undefined)?.$;
    if (type === 'we-button' && typeof loading === 'string' && loading.includes('identityStore.running')) {
      found.push({
        label: String((children as unknown[])[0]),
        loading,
        disabled: String((props?.disabled as { $?: unknown }).$),
      });
    }
    for (const value of Object.values(node)) stepButtons(value, found);
  }
  return found;
}

const evaluate = (source: string, running: unknown, request?: { id: string }) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) => {
      if (name === 'identityStore') return { bound: true, value: { running, busy: running !== null } };
      if (name === 'deviceStore') return { bound: true, value: { unlinking: false } };
      if (name === 'request' && request) return { bound: true, value: request };
      return { bound: false, value: undefined };
    },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });

describe('a button that opens an identity change', () => {
  const buttons = stepButtons(settingsTemplate);

  it('covers the Link a device row and the master-key buttons', () => {
    const labels = buttons.map((b) => b.label);
    for (const label of ['Enter link', 'Link a host or phone', 'Add a bot', 'Rotate master key', 'Review']) {
      expect(labels).toContain(label);
    }
  });

  it('spins only for its own change, and every one is off while a change runs', () => {
    const spinning = buttons.filter((b) => evaluate(b.loading, { kind: 'scan-device' }) === true);
    expect(spinning.map((b) => b.label)).toEqual(['Enter link']);
    for (const b of buttons) expect(evaluate(b.disabled, { kind: 'scan-device' })).toBe(true);
  });

  it('spins for none while no change runs', () => {
    for (const b of buttons) expect(evaluate(b.loading, null, { id: 'r1' })).not.toBe(true);
  });

  it('spins a request’s Review only for that request', () => {
    const review = buttons.find((b) => b.label === 'Review')!;
    const answering = { kind: 'answer-request', id: 'r1' };
    expect(evaluate(review.loading, answering, { id: 'r1' })).toBe(true);
    expect(evaluate(review.loading, answering, { id: 'r2' })).toBe(false);
  });
});
