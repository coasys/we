/**
 * A space's rules as People shows them: the presets as cards, the rules grouped by who they are
 * about with the admins' folded to a line, a question before one is taken out that says what that
 * opens up, a sentence to fill in with what it would set, and all of it set aside while the node
 * does not enforce rules.
 *
 * Rendered through the real schema and renderer over the view the store builds.
 */
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RenderSchema } from '@we/schema-solid';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Drawn inside People, so the package exports no node of its own for it.
import { spaceRulesSection } from '../../templates/shell/src/spaces/SpacePeople';
import { COMMUNITY_POLICY, policyView, withRule } from '../src/shared/spacePolicy';
import { rolesView } from '../src/shared/spaceRoles';

afterEach(cleanup);

function renderRules(options: { enforced: boolean; admin: boolean }) {
  const roles = rolesView([], [{ id: 'g1', role: 'admin', agent: 'did:me' }]);
  const policy = withRule(COMMUNITY_POLICY, { what: 'TaskBlock', verb: 'delete', who: 'moderator' });
  const removePolicyRule = vi.fn(async () => undefined);
  const stores = {
    spaceSettings: { policy: policyView(policy, { roles, creator: 'did:me' }, 'did:me', true, options.enforced) },
    recordTypes: { creatable: [{ value: 'TaskBlock', label: 'tasks' }] },
    weApp: { policy: { removePolicyRule, setPolicyRule: vi.fn(), setPolicyPreset: vi.fn() } },
    $sources: { can: () => options.admin },
  };
  const node = {
    type: 'Column',
    $localState: { roles: { type: 'array', initial: [] } },
    children: [spaceRulesSection],
  };
  const { container } = render(() => (
    <RenderSchema node={node as never} stores={stores} registry={chromeComponentRegistry as never} />
  ));
  const text = () => container.textContent ?? '';
  const pressLabelled = (label: string) => {
    const found = [...container.querySelectorAll<HTMLElement>('[aria-label], [role="button"], we-button')].find(
      (el) => el.getAttribute('aria-label') === label || el.textContent?.trim().startsWith(label),
    );
    expect(found, label).toBeDefined();
    found!.click();
  };
  return { text, pressLabelled, removePolicyRule, container };
}

describe("a space's rules", () => {
  it('folds to a line naming the preset in use, and shows the rules on asking', () => {
    const { text, pressLabelled } = renderRules({ enforced: true, admin: true });
    expect(text()).toContain('The space uses rules of its own.');
    expect(text()).not.toContain('Everyone here');
    pressLabelled('Show');
    expect(text()).toContain('Everyone here');
  });

  it('lists the rules by who they are about, the admins’ folded to a count', () => {
    const { text, pressLabelled } = renderRules({ enforced: true, admin: true });
    pressLabelled('Show');
    expect(text()).toContain('Community');
    expect(text()).toContain('Everyone here');
    expect(text()).toContain('Looking after the space');
    // Folded: a count, not the rules under it.
    expect(text()).toMatch(/\d+ permissions/);
    expect(text()).not.toContain('Admins may change these rules.');
  });

  it('asks before a rule goes, saying what taking it out opens up', () => {
    const { text, container, pressLabelled } = renderRules({ enforced: true, admin: true });
    pressLabelled('Show');
    const row = [...container.querySelectorAll<HTMLElement>('we-text')].find(
      (el) => el.textContent === 'Moderators may delete tasks.',
    );
    expect(row, text()).toBeDefined();
    // The row's own button: the nearest one above its sentence.
    let at: HTMLElement | null = row!;
    while (at && !at.querySelector('[title="Take this rule out"]')) at = at.parentElement;
    at!.querySelector<HTMLElement>('[title="Take this rule out"]')!.click();
    expect(text()).toContain('Take this rule out?');
    expect(text()).toContain(
      'Taking it out leaves the general rule: The author, moderators and admins may delete anything.',
    );
  });

  it('shows the rule the sentence would set, and the one it would replace', () => {
    const { text, pressLabelled } = renderRules({ enforced: true, admin: true });
    pressLabelled('Show');
    pressLabelled('Add a rule');
    expect(text()).toContain('Only members will be able to delete anything.');
    expect(text()).toContain('It replaces: The author, moderators and admins may delete anything.');
  });

  it('offers no changes to somebody the rules do not let change them', () => {
    const { text, container, pressLabelled } = renderRules({ enforced: true, admin: false });
    pressLabelled('Show');
    expect(text()).not.toContain('Add a rule');
    expect(container.querySelector('[title="Take this rule out"]')).toBeNull();
  });

  it('says the rules are not enforced yet, and still lets them be set up ahead', () => {
    const { text, pressLabelled } = renderRules({ enforced: false, admin: true });
    expect(text()).toContain('Not enforced yet');
    expect(text()).toContain('start to apply once your node enforces them');
    pressLabelled('Show');
    expect(text()).toContain('Everyone here can do anything for now.');
    expect(text()).toContain('Everyone here');
    expect(text()).toContain('Add a rule');
  });
});
