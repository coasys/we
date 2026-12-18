/**
 * The appearance part the template and theme stores share: which template and which theme an agent
 * sees in a space, and the options of both override pickers, from the one lend the space store makes.
 *
 * Under every engine.
 */
import { AGENT_DEFAULT, FOLLOW_SPACE } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { describe, expect, it } from 'vitest';

import { createAppearance } from '../src/shared/stores/appearance';
import { reactivityPorts } from './support/engines';
import { appearanceOf } from './support/spaceAppearance';

describe.each(reactivityPorts)('the appearance part under %s', (_name, port) => {
  function build(reactivity: ReactivityPort) {
    const [current, setCurrent] = reactivity.signal<{ id: string } | null>({ id: 'space' });
    const appearance = createAppearance({ reactivity, datasetStore: { currentDataset: current as never } });
    const lent = appearanceOf(reactivity, () => [
      { id: 'record', uuid: 'space', defaultTemplateId: 'cards', defaultThemeId: 'ocean' },
    ]);
    return { appearance, lent, setCurrent };
  }

  it('follows every space until the space store lends its records and this agent’s overrides', () => {
    const reactivity = port();
    const { appearance, lent } = build(reactivity);
    expect(appearance.lent()).toBeNull();
    expect(appearance.spaces()).toEqual([]);
    expect(appearance.overrideFor('space')).toEqual({ template: FOLLOW_SPACE, theme: FOLLOW_SPACE });
    expect(appearance.templateFor('space', 'mine')).toBe('');

    appearance.provideSpaceAppearance(lent);
    expect(appearance.spaces().map((space) => space.uuid)).toEqual(['space']);
    expect(appearance.spaceFor('space')?.defaultThemeId).toBe('ocean');
  });

  it('resolves the template a space’s override names: the space’s, this agent’s own, or the one named', async () => {
    const reactivity = port();
    const { appearance, lent } = build(reactivity);
    appearance.provideSpaceAppearance(lent);
    expect(appearance.templateFor('space', 'mine')).toBe('cards');
    await lent.setOverride('space', 'template', AGENT_DEFAULT);
    expect(appearance.templateFor('space', 'mine')).toBe('mine');
    await lent.setOverride('space', 'template', 'channels');
    expect(appearance.templateFor('space', 'mine')).toBe('channels');
  });

  it('builds both pickers the same way, naming what the two leading entries resolve to', () => {
    const reactivity = port();
    const { appearance, lent } = build(reactivity);
    appearance.provideSpaceAppearance(lent);
    const names: Record<string, string> = { cards: 'Cards', mine: 'Mine', ocean: 'Ocean', dark: 'Dark' };
    const nameOf = (id: string) => names[id];

    const templates = appearance.overrideOptions({
      choices: [{ label: 'Cards', value: 'cards' }],
      nameOf,
      spaceDefault: 'defaultTemplateId',
      agentDefault: 'mine',
    });
    expect(templates).toEqual([
      { label: "Use the space's default (Cards)", value: FOLLOW_SPACE },
      { label: 'Use my default (Mine)', value: AGENT_DEFAULT },
      { label: 'Cards', value: 'cards' },
    ]);
    const themes = appearance.overrideOptions({
      choices: [],
      nameOf,
      spaceDefault: 'defaultThemeId',
      agentDefault: 'dark',
    });
    expect(themes.map((option) => option.label)).toEqual(["Use the space's default (Ocean)", 'Use my default (Dark)']);
  });

  it('resolves a space’s theme from what the theme store knows, and says when a pin hides the space’s', async () => {
    const reactivity = port();
    const { appearance, lent } = build(reactivity);
    appearance.provideSpaceAppearance(lent);
    const [onScreen, setOnScreen] = reactivity.signal<{ id?: string; meta?: { themeId?: string } }>({ id: 'cards' });
    const themes = appearance.themes({
      onScreen,
      useTemplateTheme: () => true,
      hasTheme: () => true,
      agentTheme: () => 'dark',
    });
    // The space's default template is on screen, so the theme set beside it holds.
    expect(themes.themeFor('space')).toBe('ocean');
    expect(themes.pinned('space')).toBe(false);
    expect(themes.hiddenBy('space')).toBe('');

    // Another template, suggesting its own: the suggestion wins over a leftover.
    setOnScreen({ id: 'channels', meta: { themeId: 'retro' } });
    expect(themes.themeFor('space')).toBe('retro');

    await lent.setOverride('space', 'theme', 'paper');
    expect(themes.themeFor('space')).toBe('paper');
    expect(themes.pinned('space')).toBe(true);
    expect(themes.hiddenBy('space')).toBe('pin');
  });
});
