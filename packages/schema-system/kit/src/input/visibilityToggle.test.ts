/**
 * The eye that hides one thing for one person. What it must get right: it says it is pressed while
 * hiding, its name says what a press will do, and it stands out only while it hides something.
 */
import { describe, expect, it } from 'vitest';

import { visibilityToggle } from './visibilityToggle.ts';

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };

describe('a visibility toggle', () => {
  const eye = visibilityToggle({
    hidden: { $: '!view.visible' },
    onToggle: { $invoke: 'spaceSettings.setViewVisible', args: [{ $: 'view.id' }] },
  }) as Node;

  it('is a button pressed while the thing is hidden', () => {
    expect(eye.type).toBe('we-button');
    expect(eye.props?.pressed).toEqual({ $: '!view.visible' });
    expect(eye.props?.onClick).toEqual({ $invoke: 'spaceSettings.setViewVisible', args: [{ $: 'view.id' }] });
  });

  it('names what a press does, and shows the slashed eye in a warning colour while hidden', () => {
    expect(eye.props?.label).toEqual({ $: "(!view.visible) ? 'Hidden for you — show' : 'Hide just for me'" });
    expect(eye.props?.color).toEqual({ $: "(!view.visible) ? 'orange-text' : 'text-muted'" });
    expect(eye.children?.[0].props?.name).toEqual({ $: "(!view.visible) ? 'eye-slash' : 'eye'" });
  });

  it('takes its own words and colour, with straight apostrophes made typographic', () => {
    const custom = visibilityToggle({
      hidden: false,
      onToggle: {},
      hideLabel: "Don't show me",
      hiddenColor: 'warning-text',
      disabled: true,
    }) as Node;
    expect(custom.props?.label).toEqual({ $: "(false) ? 'Hidden for you — show' : 'Don’t show me'" });
    expect(custom.props?.color).toEqual({ $: "(false) ? 'warning-text' : 'text-muted'" });
    expect(custom.props?.disabled).toBe(true);
  });
});
