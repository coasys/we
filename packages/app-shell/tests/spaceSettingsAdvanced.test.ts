/**
 * The builder's rows — Built in, Policy, Space templates, Views, Themes — were in the space's sidebar
 * and are now an Advanced tab of the space's settings, with the same actions. The sidebar keeps what a
 * member uses.
 */
import { templateChoice, themeChoice } from '@we/template-kit';
import { spaceSettingsPanel } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

const panel = JSON.stringify(spaceSettingsPanel);

/** The tab bar's labels, in order, as the panel declares them. */
const tabLabels = [
  ...panel.matchAll(/"label":"(About|People|Appearance|Features|Vocabulary|Flows|Advanced|Status)"/g),
].map((m) => m[1]);

describe('the Advanced tab of the space settings', () => {
  it('is a tab, after Flows and before Status, and the flows tab is called Flows', () => {
    const at = (label: string) => tabLabels.indexOf(label);
    expect(at('Flows')).toBeGreaterThanOrEqual(0);
    expect(at('Advanced')).toBeGreaterThan(at('Flows'));
    expect(at('Advanced')).toBeLessThan(at('Status'));
    expect(panel).not.toContain('"label":"Workflows"');
  });

  it('holds Built in, Policy, Space templates, Themes and Views', () => {
    for (const word of ['Built in', 'Policy', 'Space templates', 'Themes', 'Views']) {
      expect(panel, word).toContain(`"${word}"`);
    }
  });

  it('keeps the actions the tree rows had', () => {
    for (const action of [...templateChoice().actions, ...themeChoice().actions]) {
      expect(panel).toContain(JSON.stringify(action.onClick));
    }
    expect(panel).toContain('"$invoke":"shell.startFresh"');
    expect(panel).toContain('"$invoke":"shell.startThemeFork"');
    expect(panel).toContain('"$invoke":"shell.startView"');
    expect(panel).toContain('"$invoke":"shell.editView"');
    // Built in and Policy open the Social DNA page, at its built-in classes and at the policy.
    expect(panel).toContain('"args":["dna","all"]');
    expect(panel).toContain('"args":["dna","policy"]');
  });
});
