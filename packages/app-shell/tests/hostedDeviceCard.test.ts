/** The "Add a hosted device" card in Settings > Devices: its fixed notice row, wording and add button. */
import { evaluateExpression, getFunction, parseExpression, type SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { devicesPage } from '../../templates/shell/src/AccountSettingsPages';
import { cloudUsageCard } from '../../templates/shell/src/CloudSettingsPages';

/** Evaluates a `{ $: … }` prop with `weApp` and `local` bound to the given values. */
const evaluate = (prop: unknown, weApp: unknown, local: unknown) =>
  evaluateExpression(parseExpression((prop as { $: string }).$), {
    root: (name: string) =>
      name === 'weApp'
        ? { bound: true, value: weApp }
        : name === 'local'
          ? { bound: true, value: local }
          : { bound: false, value: undefined },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });

const all = (value: unknown, out: SchemaNode[] = []): SchemaNode[] => {
  if (Array.isArray(value)) value.forEach((v) => all(v, out));
  else if (value && typeof value === 'object') {
    if (typeof (value as SchemaNode).type === 'string') out.push(value as SchemaNode);
    Object.values(value).forEach((v) => all(v, out));
  }
  return out;
};
const text = (node: SchemaNode): string => JSON.stringify((node.children ?? []).filter((c) => typeof c === 'string'));
const nodes = all(devicesPage);
const holding = (label: string) =>
  nodes.find(
    (n) =>
      n.type === 'Row' &&
      (n.children ?? []).some((c) => typeof c === 'object' && all(c).some((d) => text(d).includes(label))),
  );

describe('Add a hosted device card', () => {
  it('names the card a hosted device, never a cloud device', () => {
    const strings = JSON.stringify(devicesPage);
    expect(strings).toContain('Add a hosted device');
    expect(strings).not.toContain('Add a cloud device');
    expect(strings).toContain('Keep a copy of your identity on a host you pick or name.');
    expect(strings).toContain('host.example.com');
    expect(strings).toContain("Can't reach the host list. Type an address instead.");
  });

  it('shows a fixed Coasys cloud notice at the top of the picker, with no way to choose it', () => {
    const picker = nodes.find(
      (n) =>
        n.type === 'Column' &&
        Array.isArray(n.children) &&
        n.children.length > 1 &&
        (n.children[0] as SchemaNode).type === 'Row' &&
        JSON.stringify(n.children[0]).includes('Hosting run by Coasys.'),
    )!;
    const first = (picker.children as SchemaNode[])[0];
    const inside = all(first);
    const labels = inside.map(text).join(' ');
    expect(labels).toContain('Coasys cloud');
    expect(labels).toContain('Coming soon');
    expect(labels).toContain('Hosting run by Coasys.');
    expect(inside.find((n) => n.type === 'we-badge')?.props?.tone).toBe('neutral');
    expect(inside.some((n) => n.type === 'we-button')).toBe(false);
    expect(JSON.stringify(first)).not.toMatch(/onClick|\$invoke|\$setLocal/);
    expect(holding('Coasys cloud')).toBeDefined();
  });

  it('says so, with Try again, when the index lists no hosts', () => {
    const drawn = (hostDirectory: unknown) =>
      nodes
        .filter((n) => n.type === '$if' && JSON.stringify(n.props?.condition).includes('hostDirectory.state'))
        .filter((n) => evaluate(n.props?.condition, { devices: { hostDirectory } }, {}) === true)
        .flatMap((n) => all(n.props?.then));
    const empty = drawn({ state: 'listed', hosts: [] });
    expect(empty.map(text).join(' ')).toContain('No hosts are listed yet.');
    expect(empty.some((n) => n.type === 'we-button' && text(n).includes('Try again'))).toBe(true);
    const listed = drawn({ state: 'listed', hosts: [{ address: 'https://host-a.example.com' }] });
    expect(listed.map(text).join(' ')).not.toContain('No hosts are listed yet.');
  });

  it('shows each listed host its address, because a host picks its own name', () => {
    const footnotes = nodes.filter((n) => n.type === 'we-text' && n.props?.variant === 'footnote');
    const address = footnotes.find((n) => JSON.stringify(n.children) === JSON.stringify([{ $: 'listed.address' }]));
    // Wrapped, never cut: a cut long address could show a trusted start and hide the real domain.
    expect(address?.props).toMatchObject({ overflowWrap: 'anywhere' });
    expect(address?.props?.truncate).toBeUndefined();
  });

  it('marks no listed host as run by Coasys: the index does not say so', () => {
    expect(nodes.some((n) => n.type === 'we-badge' && text(n).includes('"Coasys"'))).toBe(false);
  });

  it('keeps the add button disabled while the trimmed address is empty', () => {
    const add = nodes.find((n) => n.type === 'we-button' && text(n).includes('Add a hosted device'))!;
    const disabled = (address: string, busy = false) =>
      evaluate(add.props?.disabled, { keys: { busy } }, { cloudAddress: address });
    expect(disabled('')).toBe(true);
    expect(disabled('   ')).toBe(true);
    expect(disabled('host-a.example.com')).toBe(false);
    expect(disabled('host-a.example.com', true)).toBe(true);
    const input = nodes.find((n) => n.type === 'we-input' && n.props?.label === 'Host address')!;
    expect(input.props?.placeholder).toBe('host.example.com');
  });
});

describe('Look at a host card', () => {
  const hostNodes = all(cloudUsageCard);
  it('opens no host while the trimmed address is empty', () => {
    const view = hostNodes.find((n) => n.type === 'we-button' && text(n).includes('View usage'))!;
    const disabled = (address: string, busy = false) =>
      evaluate(view.props?.disabled, { host: { busy } }, { hostAddress: address });
    expect(disabled('')).toBe(true);
    expect(disabled('  ')).toBe(true);
    expect(disabled('host-a.example.com')).toBe(false);
    expect(disabled('host-a.example.com', true)).toBe(true);
    const input = hostNodes.find((n) => n.type === 'we-input' && n.props?.label === 'Host address')!;
    expect(input.props?.placeholder).toBe('host.example.com');
  });
});
