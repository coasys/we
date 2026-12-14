/**
 * The builder's rows — WE's built-in vocabulary classes and the Policy — were in the space's sidebar and
 * are now an Advanced tab of the space's settings. The sidebar keeps what a member uses: its Social DNA lists Record types, Flows
 * and Templates (which holds the Themes, Views and Blocks), so the Advanced tab holds nothing of those.
 */
import { WE_VOCABULARY } from '@we/template-kit';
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

  it('holds the Social DNA card with every built-in vocabulary class and Policy, and nothing of Templates, Themes or Views', () => {
    for (const word of ['Social DNA', 'Policy', ...WE_VOCABULARY.map((cls) => cls.label)]) {
      expect(panel, word).toContain(`"${word}"`);
    }
    for (const word of ['Space templates', 'New template', 'New theme', 'New view']) {
      expect(panel, word).not.toContain(`"${word}"`);
    }
    expect(panel).not.toContain('"title":"Themes"');
    expect(panel).not.toContain('"title":"Views"');
  });

  // The focus rides in the navigation's query, so it is not set on the page the reader came from.
  it('opens each vocabulary class and the policy on the Social DNA page, by the navigation query', () => {
    for (const cls of WE_VOCABULARY) expect(panel).toContain(`"query":{"dna":"model|${cls.name}"}`);
    expect(panel).toContain('"query":{"dna":"policy"}');
    expect(panel).not.toContain('"$invoke":"navigation.setParam","args":["dna"');
  });

  // The Social DNA page is the open space's: another space being configured is offered to be opened.
  it('offers to open the space when it is not the one on screen', () => {
    expect(panel).toContain('space.id == weApp.spaces.currentDataset.id');
  });
});
