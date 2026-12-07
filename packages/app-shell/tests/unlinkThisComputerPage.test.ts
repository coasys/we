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
      (n) => n.type === 'we-button' && invokes(n, 'deviceStore.unlinkThisComputer'),
    );
    expect(confirm).toHaveLength(1);
    expect(confirm[0].props?.loading).toEqual({ $: 'deviceStore.unlinking' });
    expect(confirm[0].props?.disabled).toEqual({ $: 'deviceStore.unlinking' });
  });

  it.each([
    'deviceStore.rename',
    'deviceStore.unlink',
    'deviceStore.revoke',
    'deviceStore.scanDevice',
    'deviceStore.addDevice',
    'deviceStore.showCode',
    'deviceStore.takeMaster',
    'deviceStore.sendMaster',
    'deviceStore.askMaster',
    'deviceStore.answerRequest',
  ])('disables %s', (method) => {
    const buttons = find(settingsTemplate, (n) => n.type === 'we-button' && invokes(n, method));
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.props?.disabled).toEqual({ $: 'identityStore.busy || deviceStore.unlinking' });
  });

  it('disables the bot buttons that change the key log, like the device ones', () => {
    const add = find(settingsTemplate, (n) => n.type === 'we-button' && invokes(n, 'botStore.addBot'));
    expect(add.length).toBeGreaterThan(0);
    for (const b of add) expect(b.props?.disabled).toEqual({ $: 'identityStore.busy || deviceStore.unlinking' });
    const create = find(settingsTemplate, (n) => n.type === 'we-button' && invokes(n, 'botStore.create'));
    expect(create.length).toBeGreaterThan(0);
    for (const b of create) expect(String((b.props?.disabled as { $: string }).$)).toContain('deviceStore.unlinking');
  });
});

const text = (value: unknown) => JSON.stringify(value);

describe('what unlinking this computer says it does to the master key', () => {
  const confirm = () =>
    find(settingsTemplate, (n) => text(n).includes('Unlink this computer?') && n.type === 'we-modal')[0];

  it('says the key kept here is deleted, and warns when that is the only copy', () => {
    const words = text(confirm());
    expect(words).toContain('Any master key kept here is deleted.');
    expect(words).toContain(
      'This computer has the only copy of your master key, and unlinking deletes it. To keep it, send it to another device and accept it there first.',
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
    expect(shownOn('deviceStore.deleteMasterKey')).toEqual(['deviceStore.masterLeft']);
    const [button] = find(settingsTemplate, (n) => n.type === 'we-button' && invokes(n, 'deviceStore.deleteMasterKey'));
    expect(button.props?.loading).toEqual({ $: 'deviceStore.deletingMaster' });
    expect(button.props?.disabled).toEqual({ $: 'deviceStore.deletingMaster || deviceStore.unlinking' });
    expect(button.children).toEqual(['Delete master key']);
  });

  it('offers to send a master key that did not go', () => {
    expect(shownOn('deviceStore.sendMaster')).toEqual(['deviceStore.masterUnsent']);
  });

  it('offers to finish an identity that is not published yet', () => {
    const words = text(settingsTemplate);
    expect(words).toContain("identityStore.pending ? 'Finish creating your identity' : 'Create your identity'");
    expect(words).toContain("identityStore.pending ? 'Finish' : 'Create identity'");
  });
});
