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
    expect(strings).toContain('Keep a copy of your identity on a host. Paste the invite link from its operator.');
    expect(strings).not.toContain("Enter the host's address.");
    expect(strings).toContain('"label":"Address or invite link"');
    expect(strings).toContain('Paste the invite link');
  });

  it('tells a phone how to add a host, and nobody else', () => {
    const line = nodes.find((n) => n.type === 'we-text' && text(n).includes('To add a host, open its invite link'))!;
    expect(line.children).toEqual(['To add a host, open its invite link on this phone or on your computer.']);
    const gate = nodes.find(
      (n) => n.type === '$if' && JSON.stringify(n).includes('To add a host, open its invite link'),
    )!;
    expect(gate.props?.condition).toEqual({ $: "weApp.devices.deviceNoun == 'phone'" });
  });

  it('offers no public list of hosts', () => {
    const strings = JSON.stringify(devicesPage);
    expect(strings).not.toContain('Find a host');
    expect(strings).not.toContain('hostDirectory');
    expect(strings).not.toContain('findHosts');
  });

  it('shows a fixed Coasys cloud notice above the address, with no way to choose it', () => {
    const first = nodes.find((n) => n.type === 'Row' && JSON.stringify(n.children).includes('Hosting run by Coasys.'))!;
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

  it('keeps the add button disabled while the trimmed address is empty', () => {
    const add = nodes.find((n) => n.type === 'we-button' && text(n).includes('Add a hosted device'))!;
    const disabled = (address: string, busy = false) =>
      evaluate(add.props?.disabled, { keys: { busy } }, { cloudAddress: address });
    expect(disabled('')).toBe(true);
    expect(disabled('   ')).toBe(true);
    expect(disabled('host-a.example.com')).toBe(false);
    expect(disabled('host-a.example.com', true)).toBe(true);
    const input = nodes.find((n) => n.type === 'we-input' && n.props?.label === 'Address or invite link')!;
    expect(input.props?.placeholder).toBe('Paste the invite link');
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
