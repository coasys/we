/**
 * The Devices page while this computer is being unlinked: the confirm's button is busy and every
 * other device button is disabled, so a second unlink (or a revoke, a rename) cannot be started.
 */
import { settingsTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };

function find(node: unknown, match: (n: Node) => boolean, found: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found));
  else if (node && typeof node === 'object') {
    if (match(node as Node)) found.push(node as Node);
    Object.values(node).forEach((child) => find(child, match, found));
  }
  return found;
}

const invokes = (n: Node, method: string) => (n.props?.onClick as { $invoke?: string } | undefined)?.$invoke === method;

describe('Devices page while this computer is being unlinked', () => {
  it('shows the confirm button busy', () => {
    const confirm = find(
      settingsTemplate,
      (n) => n.type === 'we-button' && invokes(n, 'weApp.devices.unlinkThisComputer'),
    );
    expect(confirm).toHaveLength(1);
    expect(confirm[0].props?.loading).toEqual({ $: 'weApp.devices.unlinking' });
    expect(confirm[0].props?.disabled).toEqual({ $: 'weApp.devices.unlinking' });
  });

  it.each([
    'weApp.devices.rename',
    'weApp.devices.unlink',
    'weApp.devices.revoke',
    'weApp.devices.scanDevice',
    'weApp.devices.addDevice',
    'weApp.devices.addBot',
    'weApp.devices.showCode',
    'weApp.devices.takeMaster',
    'weApp.devices.sendMaster',
    'weApp.devices.askMaster',
    'weApp.devices.answerRequest',
  ])('disables %s', (method) => {
    const buttons = find(settingsTemplate, (n) => n.type === 'we-button' && invokes(n, method));
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.props?.disabled).toEqual({ $: 'weApp.keys.busy || weApp.devices.unlinking' });
  });
});

const text = (value: unknown) => JSON.stringify(value);

describe('what removing this computer says it does to the master key', () => {
  const confirm = () =>
    find(settingsTemplate, (n) => text(n).includes('Remove this computer?') && n.type === 'we-modal')[0];

  it('says the key kept here is deleted, and warns when that is the only copy', () => {
    const words = text(confirm());
    expect(words).toContain('Any master key kept here is deleted.');
    expect(words).toContain(
      'This computer has the only copy of your master key, and removing this computer deletes it. To keep it, send it to another device and accept it there first.',
    );
    expect(words).not.toContain('stays on this computer');
  });
});

describe('the actions that wait for the person', () => {
  /** The condition the card holding the button for `method` is shown on. */
  const shownOn = (method: string) => {
    const cards = find(
      settingsTemplate,
      (n) =>
        n.type === '$if' &&
        (n.props?.then as Node | undefined)?.type === 'Card' &&
        find(n, (b) => b.type === 'we-button' && invokes(b, method)).length > 0,
    );
    return cards.map((card) => (card.props?.condition as { $: string }).$);
  };

  it('offers the delete of a master key left behind, busy while it runs', () => {
    expect(shownOn('weApp.devices.deleteMasterKey')).toEqual(['weApp.devices.masterLeft']);
    const [button] = find(
      settingsTemplate,
      (n) => n.type === 'we-button' && invokes(n, 'weApp.devices.deleteMasterKey'),
    );
    expect(button.props?.loading).toEqual({ $: 'weApp.devices.deletingMaster' });
    expect(button.props?.disabled).toEqual({ $: 'weApp.devices.deletingMaster || weApp.devices.unlinking' });
    expect(button.children).toEqual(['Delete master key']);
  });

  it('offers to send a master key that did not go', () => {
    expect(shownOn('weApp.devices.sendMaster')).toEqual(['weApp.devices.masterUnsent']);
  });

  it('offers to finish an identity that is not published yet', () => {
    const words = text(settingsTemplate);
    expect(words).toContain("weApp.keys.pending ? 'Finish creating your identity' : 'Create your identity'");
    expect(words).toContain("weApp.keys.pending ? 'Finish' : 'Create identity'");
  });
});
